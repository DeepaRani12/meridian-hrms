import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userFind: jest.fn(),
  userFindOne: jest.fn(),
  shiftFind: jest.fn(),
  shiftFindOne: jest.fn(),
  mappingFind: jest.fn(),
  attendanceFind: jest.fn(),
  holidayFind: jest.fn(),
  leaveBalanceFind: jest.fn(),
  leavePolicyFindOne: jest.fn(),
  salaryFind: jest.fn(),
  salaryFindOne: jest.fn(),
  payrollFindOne: jest.fn(),
  punchFind: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind, findOne: mocks.userFindOne } }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { find: mocks.attendanceFind } }));
jest.unstable_mockModule('../models/AttendanceMachineMapping.js', () => ({ default: { find: mocks.mappingFind } }));
jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: { find: mocks.holidayFind } }));
jest.unstable_mockModule('../models/LeaveBalance.js', () => ({ default: { find: mocks.leaveBalanceFind } }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: { findOne: mocks.leavePolicyFindOne } }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/Payroll.js', () => ({ default: { findOne: mocks.payrollFindOne } }));
jest.unstable_mockModule('../models/SalaryStructure.js', () => ({ default: { find: mocks.salaryFind, findOne: mocks.salaryFindOne } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.shiftFind, findOne: mocks.shiftFindOne } }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: { find: mocks.punchFind } }));

const { employee360, employeeSetupChecks, listSetupReadiness } = await import('./employeeManagementController.js');

function chain(value) {
  const query = {};
  for (const method of ['select', 'populate', 'sort', 'limit']) query[method] = jest.fn(() => query);
  query.lean = jest.fn().mockResolvedValue(value);
  return query;
}

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

describe('employee setup readiness and 360 profile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('marks all six readiness checks complete only when their employee-specific prerequisites exist', () => {
    const employee = { _id: 'employee-1', department: 'Engineering', primaryWorkLocation: { _id: 'location-1', isActive: true } };
    const state = {
      shifts: [{ employee: 'employee-1' }],
      mappings: [{ employee: 'employee-1' }],
      salaries: [{ employee: 'employee-1' }],
      calendars: [{ departments: ['Engineering'], locations: ['location-1'] }],
      balances: [{ employee: 'employee-1', year: 2026 }],
    };

    expect(employeeSetupChecks(employee, state, 2026).every((item) => item.complete)).toBe(true);
    expect(employeeSetupChecks(employee, { ...state, mappings: [] }, 2026).find((item) => item.key === 'machine')?.complete).toBe(false);
    expect(employeeSetupChecks({ ...employee, primaryWorkLocation: { _id: 'location-1', isActive: false } }, state, 2026).find((item) => item.key === 'location')?.complete).toBe(false);
  });

  it('returns only employees needing setup and exposes per-check counts with location filtering', async () => {
    const employee = { _id: 'employee-1', employeeId: '1001', name: 'A Person', department: 'Operations', primaryWorkLocation: null };
    mocks.userFind.mockReturnValue(chain([employee]));
    mocks.shiftFind.mockReturnValue(chain([]));
    mocks.mappingFind.mockReturnValue(chain([]));
    mocks.salaryFind.mockReturnValue(chain([]));
    mocks.holidayFind.mockReturnValue(chain([]));
    mocks.leaveBalanceFind.mockReturnValue(chain([]));
    const res = response();

    await listSetupReadiness({ query: { location: 'aaaaaaaaaaaaaaaaaaaaaaaa', department: 'Operations' } }, res);

    expect(mocks.userFind).toHaveBeenCalledWith(expect.objectContaining({
      role: 'employee',
      isActive: true,
      primaryWorkLocation: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      department: 'Operations',
    }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      employeeCount: 1,
      needsSetupCount: 1,
      items: [expect.objectContaining({ employee, checks: expect.arrayContaining([expect.objectContaining({ key: 'shift', complete: false })]) })],
    }));
  });

  it('aggregates an employee profile without exposing other user roles to HR', async () => {
    const employee = {
      _id: 'employee-1',
      employeeId: '1001',
      name: 'A Person',
      department: 'Operations',
      primaryWorkLocation: { _id: 'location-1', name: 'HQ', isActive: true },
    };
    mocks.userFindOne.mockReturnValue(chain(employee));
    mocks.shiftFindOne.mockReturnValue(chain(null));
    mocks.mappingFind.mockReturnValue(chain([]));
    mocks.attendanceFind.mockReturnValue(chain([{ status: 'present', workingHours: 8 }]));
    mocks.leavePolicyFindOne.mockReturnValue(chain({ leaveTypes: [{ code: 'annual', name: 'Annual', isActive: true, balanceTracked: true }] }));
    mocks.leaveBalanceFind.mockReturnValue(chain([]));
    mocks.salaryFindOne.mockReturnValue(chain(null));
    mocks.payrollFindOne.mockReturnValue(chain(null));
    mocks.shiftFind.mockReturnValue(chain([]));
    mocks.salaryFind.mockReturnValue(chain([]));
    mocks.holidayFind.mockReturnValue(chain([]));
    mocks.punchFind.mockReturnValue(chain([]));
    const res = response();

    await employee360({ params: { employeeId: '1001' }, query: { month: '2026-12' }, user: { role: 'hr' } }, res);

    expect(mocks.userFindOne).toHaveBeenCalledWith({ employeeId: '1001', role: { $in: ['employee'] } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      attendanceMode: 'onsite_phone',
      attendanceSummary: { days: 1, present: 1, absent: 0, hours: 8 },
      lastMachinePunch: null,
      latestPayroll: null,
      setup: expect.arrayContaining([expect.objectContaining({ key: 'location', complete: true })]),
    }));
  });
});
