import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { policyUpdate: jest.fn(), activeOffice: jest.fn(), audit: jest.fn(), locationFindById: jest.fn(), machineCount: jest.fn(), employeeCount: jest.fn(), policyUpdateMany: jest.fn() };
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOneAndUpdate: mocks.policyUpdate, updateOne: mocks.policyUpdateMany } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { exists: mocks.activeOffice, findById: mocks.locationFindById } }));
jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: { countDocuments: mocks.machineCount } }));
jest.unstable_mockModule('../models/WorkAssignment.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { countDocuments: mocks.employeeCount } }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));

const { deactivateLocation, updatePolicy } = await import('./locationController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

describe('attendance policy configuration endpoint', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.activeOffice.mockResolvedValue({ _id: 'office-1' });
    mocks.policyUpdate.mockResolvedValue({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata' });
    mocks.audit.mockResolvedValue({});
    mocks.employeeCount.mockResolvedValue(0);
    mocks.machineCount.mockResolvedValue(0);
    mocks.policyUpdateMany.mockResolvedValue({});
  });

  it('persists the exact frontend policy payload and accepts Asia/Kolkata', async () => {
    const req = {
      user: { id: 'admin-1' },
      body: { timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 },
    };
    const res = response();
    await updatePolicy(req, res);
    expect(mocks.activeOffice).toHaveBeenCalledWith({ type: 'office', isActive: true });
    expect(mocks.policyUpdate).toHaveBeenCalledWith(
      { key: 'company' },
      { ...req.body, isConfigured: true },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    expect(res.json).toHaveBeenCalledWith({ policy: expect.objectContaining({ isConfigured: true, timeZone: 'Asia/Kolkata' }) });
  });

  it('does not persist or activate a policy without an active office', async () => {
    mocks.activeOffice.mockResolvedValue(null);
    const res = response();
    await updatePolicy({ user: { id: 'admin-1' }, body: { timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(mocks.policyUpdate).not.toHaveBeenCalled();
  });

  it('blocks location deactivation while active employees or machines use it', async () => {
    const item = { id: 'location-1', isActive: true, type: 'office', save: jest.fn() };
    mocks.locationFindById.mockResolvedValue(item);
    mocks.machineCount.mockResolvedValue(1);
    mocks.employeeCount.mockResolvedValue(2);
    const res = response();

    await deactivateLocation({ params: { locationId: 'location-1' }, user: { id: 'admin-1' } }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ activeMachines: 1, activeEmployees: 2 }));
    expect(item.save).not.toHaveBeenCalled();
  });
});
