import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userFind: jest.fn(),
  userCount: jest.fn(),
  attendanceFind: jest.fn(),
  machineFind: jest.fn(),
  rawPunchFind: jest.fn(),
  mappingFind: jest.fn(),
  shiftFind: jest.fn(),
  locationFind: jest.fn(),
  holidayCalendarFind: jest.fn(),
  holidayFind: jest.fn(),
  leaveBalanceFind: jest.fn(),
  salaryFind: jest.fn(),
  leaveRequestFind: jest.fn(),
  workAssignmentFind: jest.fn(),
  policyFindOne: jest.fn(),
  attemptCount: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind, countDocuments: mocks.userCount } }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { find: mocks.attendanceFind } }));
jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: { find: mocks.machineFind } }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: { find: mocks.rawPunchFind } }));
jest.unstable_mockModule('../models/AttendanceMachineMapping.js', () => ({ default: { find: mocks.mappingFind } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.shiftFind } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { find: mocks.locationFind } }));
jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: { find: mocks.holidayCalendarFind } }));
jest.unstable_mockModule('../models/Holiday.js', () => ({ default: { find: mocks.holidayFind } }));
jest.unstable_mockModule('../models/LeaveBalance.js', () => ({ default: { find: mocks.leaveBalanceFind } }));
jest.unstable_mockModule('../models/SalaryStructure.js', () => ({ default: { find: mocks.salaryFind } }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: { find: mocks.leaveRequestFind } }));
jest.unstable_mockModule('../models/WorkAssignment.js', () => ({ default: { find: mocks.workAssignmentFind } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: { countDocuments: mocks.attemptCount } }));

const { dashboard } = await import('./hrController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const chain = (value) => {
  const query = { select: jest.fn(() => query), populate: jest.fn(() => query), sort: jest.fn(() => query), limit: jest.fn(() => query), lean: jest.fn().mockResolvedValue(value) };
  return query;
};

describe('location-aware management dashboard', () => {
  const locationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const employeeId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const machineId = 'cccccccccccccccccccccccc';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const employee = { _id: employeeId, name: 'Employee', employeeId: '1001', role: 'employee', department: 'Engineering', isActive: true, primaryWorkLocation: { _id: locationId, name: 'HQ', isActive: true } };

  beforeEach(() => {
    jest.clearAllMocks();
    mocks.policyFindOne.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ timeZone: 'Asia/Kolkata' }) }) });
    mocks.userFind.mockReturnValue(chain([employee]));
    mocks.userCount.mockResolvedValue(1);
    mocks.attendanceFind.mockReturnValue(chain([{ employee: employeeId, date: today, checkIn: new Date(), checkOut: new Date(), workingHours: 8, status: 'present' }]));
    mocks.machineFind.mockReturnValue(chain([
      { _id: machineId, name: 'Online terminal', isActive: true, lastSeenAt: new Date(), workLocation: { _id: locationId, name: 'HQ', isActive: true } },
      { _id: 'dddddddddddddddddddddddd', name: 'Offline terminal', isActive: true, lastSeenAt: new Date(Date.now() - 10 * 60_000), workLocation: { _id: locationId, name: 'HQ', isActive: true } },
    ]));
    mocks.rawPunchFind.mockReturnValue(chain([{ machine: machineId }]));
    mocks.mappingFind.mockReturnValue(chain([]));
    mocks.shiftFind.mockReturnValue(chain([{ employee: employeeId, effectiveFrom: '2020-01-01', effectiveTo: null, shift: { startTime: '09:00', gracePeriodMinutes: 10, workDays: [0, 1, 2, 3, 4, 5, 6] } }]));
    mocks.locationFind.mockReturnValue({ sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: locationId, name: 'HQ', isActive: true }]) }) });
    mocks.holidayCalendarFind.mockReturnValue({ lean: jest.fn().mockResolvedValue([{ _id: 'calendar-1', departments: [], locations: [], weeklyOffDays: [], isDefault: true, isActive: true }]) });
    mocks.holidayFind.mockReturnValue(chain([]));
    mocks.leaveBalanceFind.mockReturnValue(chain([]));
    mocks.salaryFind.mockReturnValue(chain([]));
    mocks.leaveRequestFind.mockReturnValue(chain([]));
    mocks.workAssignmentFind.mockReturnValue(chain([]));
    mocks.attemptCount.mockResolvedValue(0);
  });

  it('returns real machine, review, setup and primary-location attendance summaries', async () => {
    const res = response();
    await dashboard({ query: {} }, res);
    const result = res.json.mock.calls[0][0];
    expect(result).toMatchObject({
      machinesOnline: 1,
      machinesOffline: 1,
      unmappedPunchesInReview: 1,
      employeesNeedingSetup: 1,
      locationSummaries: [{
        location: { _id: locationId, name: 'HQ' },
        employeeCount: 1,
        machinesOnline: 1,
        machinesOffline: 1,
        presentToday: 1,
        absentToday: 0,
      }],
    });
  });

  it('filters dashboard machine and employee summaries by the selected primary location', async () => {
    const res = response();
    await dashboard({ query: { location: locationId } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith(expect.objectContaining({ primaryWorkLocation: locationId }));
    expect(res.json.mock.calls[0][0].locationId).toBe(locationId);
  });

  it('rejects malformed location filters', async () => {
    const res = response();
    await dashboard({ query: { location: 'bad' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.userFind).not.toHaveBeenCalled();
  });
});
