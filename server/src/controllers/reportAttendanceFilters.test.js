import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userFind: jest.fn(),
  userExists: jest.fn(),
  attendanceFind: jest.fn(),
  leaveFind: jest.fn(),
  overtimeFind: jest.fn(),
  shiftFind: jest.fn(),
  calendarFind: jest.fn(),
  holidayFind: jest.fn(),
  workAssignmentFind: jest.fn(),
  policyFindOne: jest.fn(),
  buildReport: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind, exists: mocks.userExists } }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { find: mocks.attendanceFind } }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: { find: mocks.leaveFind } }));
jest.unstable_mockModule('../models/OvertimeRequest.js', () => ({ default: { find: mocks.overtimeFind } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.shiftFind } }));
jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: { find: mocks.calendarFind } }));
jest.unstable_mockModule('../models/Holiday.js', () => ({ default: { find: mocks.holidayFind } }));
jest.unstable_mockModule('../models/WorkAssignment.js', () => ({ default: { find: mocks.workAssignmentFind } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../services/attendanceReport.js', () => ({ buildAttendanceReportRows: mocks.buildReport }));

const { attendanceReport } = await import('./reportController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const chain = (value) => {
  const query = {
    select: jest.fn(() => query),
    sort: jest.fn(() => query),
    limit: jest.fn(() => query),
    populate: jest.fn(() => query),
    lean: jest.fn().mockResolvedValue(value),
  };
  return query;
};

describe('attendance report filters', () => {
  const primaryLocation = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const eventLocation = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const employee = { _id: 'cccccccccccccccccccccccc', name: 'Employee', employeeId: '1001', role: 'employee', department: 'Engineering', primaryWorkLocation: primaryLocation };

  beforeEach(() => {
    jest.clearAllMocks();
    mocks.userFind.mockReturnValue(chain([employee]));
    mocks.userExists.mockResolvedValue(true);
    mocks.attendanceFind.mockReturnValue(chain([
      { employee: employee._id, date: '2026-03-03', checkIn: new Date(), status: 'present', method: 'device', checkInLocation: { source: 'attendance-machine', workLocation: eventLocation } },
      { employee: employee._id, date: '2026-03-04', checkIn: new Date(), status: 'present', method: 'device', checkInLocation: { source: 'attendance-machine', workLocation: primaryLocation } },
    ]));
    mocks.leaveFind.mockReturnValue(chain([]));
    mocks.overtimeFind.mockReturnValue(chain([]));
    mocks.shiftFind.mockReturnValue(chain([]));
    mocks.calendarFind.mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    mocks.holidayFind.mockReturnValue(chain([]));
    mocks.workAssignmentFind.mockReturnValue(chain([]));
    mocks.policyFindOne.mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue({ timeZone: 'Asia/Kolkata', gracePeriodMinutes: 0 }) });
    mocks.buildReport.mockImplementation(({ users, attendance }) => ({
      rows: users.map((item) => ({ employeeId: String(item._id), name: item.name, employeeCode: item.employeeId, role: item.role, department: item.department, present: attendance.length, absent: 0, late: 0, leave: 0, overtimeHours: 0, attendancePercent: 100, scheduledDays: attendance.length })),
      daily: [],
      employeeDaily: [],
    }));
  });

  it('filters machine punches by event location and reports cross-primary-location punches', async () => {
    const res = response();
    await attendanceReport({ query: { from: '2026-03-01', to: '2026-03-31', source: 'machine', location: eventLocation }, user: { role: 'admin' } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith(expect.objectContaining({
      role: { $in: ['employee', 'hr'] },
      employeeId: { $type: 'string', $ne: '' },
    }));
    expect(mocks.buildReport.mock.calls[0][0].attendance).toHaveLength(1);
    expect(res.json.mock.calls[0][0].rows[0]).toMatchObject({ employeeId: employee._id, otherLocationPunches: 1 });
  });

  it('rejects invalid source and location filter values', async () => {
    const invalidSource = response();
    await attendanceReport({ query: { from: '2026-03-01', to: '2026-03-31', source: 'unknown' }, user: { role: 'admin' } }, invalidSource);
    expect(invalidSource.status).toHaveBeenCalledWith(400);

    const invalidLocation = response();
    await attendanceReport({ query: { from: '2026-03-01', to: '2026-03-31', location: 'not-an-id' }, user: { role: 'admin' } }, invalidLocation);
    expect(invalidLocation.status).toHaveBeenCalledWith(400);
  });
});
