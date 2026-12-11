import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mocks = { userFindOne: jest.fn(), userExists: jest.fn(), settingsFindOne: jest.fn(), attendanceFindOne: jest.fn(), leaveFindOne: jest.fn(), payrollFindById: jest.fn() };
jest.unstable_mockModule('../models/User.js', () => ({ default: { findOne: mocks.userFindOne, exists: mocks.userExists } }));
jest.unstable_mockModule('../models/PayrollSettings.js', () => ({ default: { findOne: mocks.settingsFindOne } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.attendanceFindOne } }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: { findOne: mocks.leaveFindOne } }));
jest.unstable_mockModule('../models/Payroll.js', () => ({ default: { findById: mocks.payrollFindById } }));
const { preview, reviewPayroll, adjustPayroll } = await import('./payrollController.js');
const response = () => ({ code: 200, body: null, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } });

describe('HR payroll role guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.settingsFindOne.mockReturnValue({ lean: async () => ({ isConfigured: true, missingAttendanceTreatment: 'block', deductionsProration: 'full_month' }) });
    mocks.attendanceFindOne.mockReturnValue({ select() { return this; }, lean: async () => ({ timeZone: 'Asia/Kolkata' }) });
    mocks.leaveFindOne.mockReturnValue({ lean: async () => ({ isConfigured: true, approvalStatus: 'company_approved', leaveTypes: [] }) });
  });
  test('HR cannot create payroll for an HR-role user', async () => {
    mocks.userFindOne.mockResolvedValue({ id: 'hr-target', role: 'hr', isActive: true });
    const res = response(); await preview({ user: { id: 'hr-actor', role: 'hr' }, body: { month: '2026-06', employeeId: 'HR-01' } }, res);
    expect(res.code).toBe(403); expect(mocks.userFindOne).toHaveBeenCalledWith({ employeeId: 'HR-01', isActive: true });
  });
  test('HR cannot review or adjust a payroll record owned by HR/Admin', async () => {
    mocks.payrollFindById.mockResolvedValue({ id: 'payroll-1', employee: 'hr-target', status: 'calculated' });
    mocks.userExists.mockResolvedValue(true);
    const reviewed = response(); await reviewPayroll({ params: { payrollId: 'payroll-1' }, user: { id: 'actor', role: 'hr' } }, reviewed);
    const adjusted = response(); await adjustPayroll({ params: { payrollId: 'payroll-1' }, user: { id: 'actor', role: 'hr' }, body: { reason: 'Valid reason', adjustments: [{ type: 'earning', name: 'Bonus', amount: 10 }] } }, adjusted);
    expect(reviewed.code).toBe(403); expect(adjusted.code).toBe(403);
  });
});
