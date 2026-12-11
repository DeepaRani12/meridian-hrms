import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mocks = {
  LeavePolicy: { findOne: jest.fn(), findOneAndUpdate: jest.fn() },
  LeaveRequest: { findById: jest.fn() },
  LeaveBalance: { updateOne: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn() },
  LeaveLedger: { exists: jest.fn(), aggregate: jest.fn(), create: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() },
  LeaveAttachment: {},
  HolidayCalendar: {},
  Holiday: {},
  User: { find: jest.fn(), findById: jest.fn() },
  WorkLocation: {},
  OvertimeRequest: { findOne: jest.fn(), findOneAndUpdate: jest.fn() },
  PayrollSettings: { findOne: jest.fn() },
  AttendancePolicy: {},
  audit: { recordAudit: jest.fn() },
};

for (const model of ['LeavePolicy', 'LeaveRequest', 'LeaveBalance', 'LeaveLedger', 'LeaveAttachment', 'HolidayCalendar', 'Holiday', 'User', 'WorkLocation', 'OvertimeRequest', 'PayrollSettings', 'AttendancePolicy']) {
  jest.unstable_mockModule(`../models/${model}.js`, () => ({ default: mocks[model] }));
}
jest.unstable_mockModule('../services/leaveCalendar.js', () => ({ buildLeaveDateBreakdown: jest.fn() }));
jest.unstable_mockModule('../services/auditService.js', () => mocks.audit);

const { runLeaveAccrual, updateLeavePolicy, decideLeave, decideOvertime } = await import('./workforceController.js');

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

describe('Admin leave policy saving', () => {
  beforeEach(() => jest.clearAllMocks());
  test('automatically records company approval, approver and timestamp', async () => {
    const leaveType = { code: 'cl', name: 'Casual Leave', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true };
    const saved = { approvalStatus: 'company_approved', approvedBy: 'admin-1', approvedAt: new Date(), leaveTypes: [leaveType] };
    mocks.LeavePolicy.findOneAndUpdate.mockResolvedValue(saved);
    mocks.audit.recordAudit.mockResolvedValue({});
    const res = response();
    await updateLeavePolicy({ user: { id: 'admin-1', role: 'admin' }, body: { leaveTypes: [leaveType] } }, res);
    expect(res.statusCode).toBe(200);
    expect(mocks.LeavePolicy.findOneAndUpdate).toHaveBeenCalledWith({ key: 'company' }, expect.objectContaining({ $set: expect.objectContaining({ approvalStatus: 'company_approved', approvedBy: 'admin-1', approvedAt: expect.any(Date) }) }), expect.any(Object));
    expect(res.body.policy).toMatchObject({ approvalStatus: 'company_approved', approvedBy: 'admin-1' });
  });
});

describe('HR request decisions', () => {
  beforeEach(() => jest.clearAllMocks());
  test('HR cannot decide an HR leave request', async () => {
    mocks.LeaveRequest.findById.mockResolvedValue({ id: 'leave-1', employee: 'hr-requester', status: 'pending' });
    mocks.User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ role: 'hr' }) });
    const res = response();
    await decideLeave({ params: { requestId: 'leave-1' }, body: { decision: 'approve' }, user: { id: 'hr-reviewer', role: 'hr' } }, res);
    expect(res.statusCode).toBe(403);
  });
  test('HR cannot decide an HR overtime request or approve their own overtime', async () => {
    mocks.PayrollSettings.findOne.mockResolvedValue({ overtimeEnabled: true });
    mocks.OvertimeRequest.findOne.mockResolvedValue({ id: 'ot-1', employee: 'hr-requester', status: 'pending' });
    mocks.User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ role: 'hr' }) });
    const hrRequest = response();
    await decideOvertime({ params: { requestId: 'ot-1' }, body: { decision: 'approve' }, user: { id: 'hr-reviewer', role: 'hr' } }, hrRequest);
    expect(hrRequest.statusCode).toBe(403);
    mocks.OvertimeRequest.findOne.mockResolvedValue({ id: 'ot-1', employee: 'hr-reviewer', status: 'pending' });
    const selfRequest = response();
    await decideOvertime({ params: { requestId: 'ot-1' }, body: { decision: 'approve' }, user: { id: 'hr-reviewer', role: 'hr' } }, selfRequest);
    expect(selfRequest.statusCode).toBe(403);
    expect(mocks.OvertimeRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
