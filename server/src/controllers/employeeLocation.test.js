import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userFindOne: jest.fn(),
  userUpdateMany: jest.fn(),
  locationFindOne: jest.fn(),
  audit: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({
  default: { findOne: mocks.userFindOne, updateMany: mocks.userUpdateMany },
}));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({
  default: { findOne: mocks.locationFindOne },
}));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/AttendanceCorrection.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: {} }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));
jest.unstable_mockModule('../controllers/authController.js', () => ({ publicUser: jest.fn() }));
jest.unstable_mockModule('../services/timeZone.js', () => ({ localDateTimeToUtc: jest.fn() }));
jest.unstable_mockModule('../services/companyTimeZone.js', () => ({ resolveCompanyTimeZone: jest.fn() }));
jest.unstable_mockModule('../services/faceModel.js', () => ({ FACE_MATCHING_OPERATIONAL: false, isFaceProfileUsable: jest.fn() }));
jest.unstable_mockModule('../services/employeeIdService.js', () => ({
  advanceEmployeeCodeCounter: jest.fn(),
  allocateNextEmployeeCode: jest.fn(),
  getEmployeeCodeMigrationPreview: jest.fn(),
}));

const { setDepartmentPrimaryWorkLocation, setPrimaryWorkLocation } = await import('./hrController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

describe('employee primary work location', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.audit.mockResolvedValue({});
    mocks.locationFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ id: 'location-1' }) });
  });

  it('sets one employee location without changing other employee data', async () => {
    const employee = { id: 'employee-1', employeeId: '1001', primaryWorkLocation: null, save: jest.fn().mockResolvedValue(undefined) };
    mocks.userFindOne.mockResolvedValue(employee);
    const res = response();
    await setPrimaryWorkLocation({
      params: { id: 'employee-1' },
      user: { id: 'admin-1' },
      body: { locationId: 'location-1' },
    }, res);

    expect(employee.primaryWorkLocation).toBe('location-1');
    expect(employee.save).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'employee.primary-location-updated' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ employee: expect.objectContaining({ employeeId: '1001' }) }));
  });

  it('requires an active location for individual assignment', async () => {
    mocks.userFindOne.mockResolvedValue({ id: 'employee-1', save: jest.fn() });
    mocks.locationFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
    const res = response();
    await setPrimaryWorkLocation({ params: { id: 'employee-1' }, user: { id: 'admin-1' }, body: { locationId: 'inactive' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('bulk-assigns only active employees in the selected department', async () => {
    mocks.userUpdateMany.mockResolvedValue({ matchedCount: 3, modifiedCount: 2 });
    const res = response();
    await setDepartmentPrimaryWorkLocation({
      user: { id: 'admin-1' },
      body: { department: 'Operations', locationId: 'location-1' },
    }, res);
    expect(mocks.userUpdateMany).toHaveBeenCalledWith(
      { role: { $in: ['hr', 'employee'] }, department: 'Operations', isActive: true },
      { $set: { primaryWorkLocation: 'location-1' } },
    );
    expect(res.json).toHaveBeenCalledWith({ matchedCount: 3, modifiedCount: 2 });
  });
});
