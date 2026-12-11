import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  attendanceFindOne: jest.fn(), locationFind: jest.fn(), payrollFindOne: jest.fn(), leaveFindOne: jest.fn(), calendarExists: jest.fn(), userFind: jest.fn(), assignmentFind: jest.fn(),
};
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.attendanceFindOne } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { find: mocks.locationFind } }));
jest.unstable_mockModule('../models/PayrollSettings.js', () => ({ default: { findOne: mocks.payrollFindOne } }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: { findOne: mocks.leaveFindOne } }));
jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: { exists: mocks.calendarExists } }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.assignmentFind } }));
const { status } = await import('./setupController.js');

const chain = (value) => {
  const query = { select: jest.fn(), lean: jest.fn(), populate: jest.fn() };
  query.select.mockReturnValue(query); query.populate.mockReturnValue(query); query.lean.mockResolvedValue(value);
  return query;
};
const response = () => ({ json: jest.fn() });

describe('read-only company setup status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.attendanceFindOne.mockReturnValue(chain({ isConfigured: true }));
    mocks.locationFind.mockReturnValue(chain([{ latitude: 12.9, longitude: 77.6 }]));
    mocks.payrollFindOne.mockReturnValue(chain({ isConfigured: true }));
    mocks.leaveFindOne.mockReturnValue(chain({ isConfigured: true, approvalStatus: 'company_approved' }));
    mocks.calendarExists.mockResolvedValue(true);
    mocks.userFind.mockReturnValue(chain([{ _id: 'employee-1' }]));
    mocks.assignmentFind.mockReturnValue(chain([{ employee: 'employee-1', shift: { isActive: true } }]));
  });

  it('reports configured sections and counts employee shift coverage', async () => {
    const res = response();
    await status({}, res);
    expect(res.json).toHaveBeenCalledWith({ items: expect.arrayContaining([
      expect.objectContaining({ key: 'attendancePolicy', complete: true }),
      expect.objectContaining({ key: 'location', complete: true }),
      expect.objectContaining({ key: 'leavePolicy', complete: true }),
      expect.objectContaining({ key: 'employeeShifts', complete: true }),
    ]) });
  });

  it('flags placeholder coordinates and missing shift assignments', async () => {
    mocks.locationFind.mockReturnValue(chain([{ latitude: 3, longitude: 3 }]));
    mocks.assignmentFind.mockReturnValue(chain([]));
    const res = response();
    await status({}, res);
    const items = res.json.mock.calls[0][0].items;
    expect(items.find((item) => item.key === 'location')).toMatchObject({ complete: false });
    expect(items.find((item) => item.key === 'employeeShifts')).toMatchObject({ complete: false, detail: '0 of 1 active employees have an active shift assignment.' });
  });
});
