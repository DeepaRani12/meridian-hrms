import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { policyUpdate: jest.fn(), activeOffice: jest.fn(), audit: jest.fn() };
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOneAndUpdate: mocks.policyUpdate } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { exists: mocks.activeOffice } }));
jest.unstable_mockModule('../models/WorkAssignment.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/User.js', () => ({ default: {} }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));

const { updatePolicy } = await import('./locationController.js');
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
});
