import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mocks = {
  LeavePolicy: { findOne: jest.fn() },
  LeaveRequest: {},
  LeaveBalance: { updateOne: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn() },
  LeaveLedger: { exists: jest.fn(), aggregate: jest.fn(), create: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() },
  LeaveAttachment: {},
  HolidayCalendar: {},
  Holiday: {},
  User: { find: jest.fn() },
  WorkLocation: {},
  OvertimeRequest: {},
  PayrollSettings: {},
  AttendancePolicy: {},
  audit: { recordAudit: jest.fn() },
};

for (const model of ['LeavePolicy', 'LeaveRequest', 'LeaveBalance', 'LeaveLedger', 'LeaveAttachment', 'HolidayCalendar', 'Holiday', 'User', 'WorkLocation', 'OvertimeRequest', 'PayrollSettings', 'AttendancePolicy']) {
  jest.unstable_mockModule(`../models/${model}.js`, () => ({ default: mocks[model] }));
}
jest.unstable_mockModule('../services/leaveCalendar.js', () => ({ buildLeaveDateBreakdown: jest.fn() }));
jest.unstable_mockModule('../services/auditService.js', () => mocks.audit);

const { runLeaveAccrual } = await import('./workforceController.js');

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

describe('leave accrual controller', () => {
  beforeEach(() => jest.clearAllMocks());

  test('grants annual-only entitlement on the first approved-policy accrual run of the year', async () => {
    const policy = { approvalStatus: 'company_approved', leaveTypes: [{ code: 'pat', name: 'Paternity Leave', isPaid: true, isActive: true, balanceTracked: true, annualEntitlementDays: 5, monthlyAccrualDays: 0, maxBalanceDays: 5 }] };
    mocks.LeavePolicy.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(policy) });
    mocks.User.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: 'employee-1' }]) }) });
    mocks.LeaveLedger.exists.mockResolvedValue(false);
    mocks.LeaveLedger.aggregate.mockResolvedValue([]);
    mocks.LeaveBalance.updateOne.mockResolvedValue({});
    mocks.LeaveBalance.findOne.mockImplementation((filter) => Object.hasOwn(filter, 'pendingLedgerOperations.idempotencyKey') ? Promise.resolve(null) : Promise.resolve({ _id: 'balance-1', id: 'balance-1', balanceDays: 0 }));
    mocks.LeaveBalance.findOneAndUpdate.mockImplementation((_filter, update) => Promise.resolve({ _id: 'balance-1', id: 'balance-1', balanceDays: 5, pendingLedgerOperations: [update.$push.pendingLedgerOperations] }));
    mocks.LeaveLedger.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mocks.LeaveLedger.updateOne.mockResolvedValue({ upsertedCount: 1 });
    mocks.audit.recordAudit.mockResolvedValue({});
    const res = response();

    await runLeaveAccrual({ body: { period: '2026-04' }, user: { id: 'admin-1' } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ period: '2026-04', created: 1, employees: 1 });
    expect(mocks.LeaveLedger.updateOne).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'annual-accrual:employee-1:pat:2026' }), expect.objectContaining({ $setOnInsert: expect.objectContaining({ action: 'accrual', days: 5, reason: 'Configured annual leave grant' }) }), { upsert: true });
  });

  test('does not write a duplicate monthly accrual when its idempotency key exists', async () => {
    const policy = { approvalStatus: 'company_approved', leaveTypes: [{ code: 'cl', name: 'Casual Leave', isPaid: true, isActive: true, balanceTracked: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, maxBalanceDays: 12 }] };
    mocks.LeavePolicy.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(policy) });
    mocks.User.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: 'employee-1' }]) }) });
    mocks.LeaveLedger.exists.mockResolvedValue(true);
    mocks.audit.recordAudit.mockResolvedValue({});
    const res = response();

    await runLeaveAccrual({ body: { period: '2026-04' }, user: { id: 'admin-1' } }, res);

    expect(res.body).toMatchObject({ created: 0, skipped: 1 });
    expect(mocks.LeaveBalance.findOne).not.toHaveBeenCalled();
    expect(mocks.LeaveLedger.updateOne).not.toHaveBeenCalled();
  });
});
