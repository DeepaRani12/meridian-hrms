import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  attendanceFindOne: jest.fn(), locationFind: jest.fn(), payrollFindOne: jest.fn(), leaveFindOne: jest.fn(),
  holidayExists: jest.fn(), userFind: jest.fn(), assignmentFind: jest.fn(),
};

jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.attendanceFindOne } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { find: mocks.locationFind } }));
jest.unstable_mockModule('../models/PayrollSettings.js', () => ({ default: { findOne: mocks.payrollFindOne } }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: { findOne: mocks.leaveFindOne } }));
jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: { exists: mocks.holidayExists } }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.assignmentFind } }));

const { status } = await import('./setupController.js');

const query = (value) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
const response = () => ({ json: jest.fn((value) => value) });

describe('company setup status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.attendanceFindOne.mockReturnValue(query({ isConfigured: true }));
    mocks.locationFind.mockReturnValue(query([{ latitude: 19.076, longitude: 72.8777 }]));
    mocks.payrollFindOne.mockReturnValue(query({ isConfigured: true }));
    mocks.leaveFindOne.mockReturnValue(query({ isConfigured: true, approvalStatus: 'company_approved' }));
    mocks.holidayExists.mockResolvedValue({ _id: 'calendar' });
    mocks.userFind.mockReturnValue(query([{ _id: 'employee-1' }]));
    mocks.assignmentFind.mockReturnValue({
      populate: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([{ employee: 'employee-1', shift: { isActive: true } }]),
    });
  });

  it('reports all configured prerequisites as complete', async () => {
    const res = response();
    await status({}, res);
    expect(res.json).toHaveBeenCalledWith({ items: expect.arrayContaining([
      expect.objectContaining({ key: 'attendancePolicy', complete: true }),
      expect.objectContaining({ key: 'location', complete: true }),
      expect.objectContaining({ key: 'employeeShifts', complete: true }),
    ]) });
  });

  it('flags placeholder coordinates and missing employee shifts', async () => {
    mocks.locationFind.mockReturnValue(query([{ latitude: 3, longitude: 3 }]));
    mocks.assignmentFind.mockReturnValue({ populate: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([]) });
    const res = response();
    await status({}, res);
    expect(res.json).toHaveBeenCalledWith({ items: expect.arrayContaining([
      expect.objectContaining({ key: 'location', complete: false }),
      expect.objectContaining({ key: 'employeeShifts', complete: false }),
    ]) });
  });
});
