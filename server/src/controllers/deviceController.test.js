import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const modelMocks = {
  attendanceFindOne: jest.fn(),
  policyFindOne: jest.fn(),
  credentialFind: jest.fn(),
  challengeCreate: jest.fn(),
  generateOptions: jest.fn(),
  getPolicyStatus: jest.fn(),
};

jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { findOne: modelMocks.attendanceFindOne } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: modelMocks.policyFindOne } }));
jest.unstable_mockModule('../models/DeviceCredential.js', () => ({ default: { find: modelMocks.credentialFind } }));
jest.unstable_mockModule('../models/DeviceChallenge.js', () => ({ default: { create: modelMocks.challengeCreate } }));
jest.unstable_mockModule('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: modelMocks.generateOptions,
  generateRegistrationOptions: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
  verifyRegistrationResponse: jest.fn(),
}));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: jest.fn() }));
jest.unstable_mockModule('../controllers/locationController.js', () => ({ evaluateLocation: jest.fn() }));
jest.unstable_mockModule('../services/attendancePolicy.js', () => ({ getAttendancePolicyStatus: modelMocks.getPolicyStatus }));

const { attendanceOptions, canSelfAttend } = await import('./deviceController.js');

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

describe('device attendance action binding', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    modelMocks.policyFindOne.mockResolvedValue({ timeZone: 'Asia/Kolkata' });
    modelMocks.getPolicyStatus.mockResolvedValue({ policy: { timeZone: 'Asia/Kolkata' }, issues: [], isConfigured: true });
    modelMocks.credentialFind.mockReturnValue({ select: jest.fn().mockResolvedValue([{ credentialId: 'credential-1', transports: [] }]) });
    modelMocks.generateOptions.mockResolvedValue({ challenge: 'server-challenge' });
    modelMocks.challengeCreate.mockResolvedValue({ id: 'challenge-1', expiresAt: new Date(Date.now() + 300_000) });
  });

  it('allows self-attendance only for supported roles with a linked employee ID', () => {
    expect(canSelfAttend({ role: 'employee', employeeId: 'EMP001' })).toBe(true);
    expect(canSelfAttend({ role: 'hr', employeeId: 'HR001' })).toBe(true);
    expect(canSelfAttend({ role: 'admin', employeeId: 'ADM001' })).toBe(true);
    expect(canSelfAttend({ role: 'admin' })).toBe(false);
    expect(canSelfAttend({ role: 'unknown', employeeId: 'EMP001' })).toBe(false);
  });

  it('requires a selected check-in or check-out action', async () => {
    const res = response();
    await attendanceOptions({ user: { role: 'employee', employeeId: 'EMP001', id: 'user-1' }, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(modelMocks.challengeCreate).not.toHaveBeenCalled();
  });

  it('rejects Punch Out when the backend state requires Punch In', async () => {
    modelMocks.attendanceFindOne.mockResolvedValue(null);
    const res = response();
    await attendanceOptions({ user: { role: 'employee', employeeId: 'EMP001', id: 'user-1' }, body: { action: 'check-out' } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ message: 'Attendance state requires Punch In; refresh and try again' });
    expect(modelMocks.challengeCreate).not.toHaveBeenCalled();
  });

  it('creates a short-lived challenge bound to the backend-required action', async () => {
    modelMocks.attendanceFindOne.mockResolvedValue({ checkIn: new Date(), checkOut: null });
    const res = response();
    await attendanceOptions({ user: { role: 'employee', employeeId: 'EMP001', id: 'user-1' }, body: { action: 'check-out' } }, res);
    expect(modelMocks.challengeCreate).toHaveBeenCalledWith(expect.objectContaining({ employee: 'user-1', purpose: 'attendance', action: 'check-out' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ challengeId: 'challenge-1', action: 'check-out' }));
  });

  it('allows HR to create a device attendance challenge only for the authenticated HR account', async () => {
    modelMocks.attendanceFindOne.mockResolvedValue(null);
    const res = response();
    await attendanceOptions({ user: { role: 'hr', employeeId: 'HR001', id: 'hr-account-id' }, body: { action: 'check-in' } }, res);
    expect(modelMocks.attendanceFindOne).toHaveBeenCalledWith({ employee: 'hr-account-id', date: expect.any(String) });
    expect(modelMocks.challengeCreate).toHaveBeenCalledWith(expect.objectContaining({ employee: 'hr-account-id', action: 'check-in' }));
  });

  it('allows Admin self-attendance only when the authenticated account has a linked employee ID', async () => {
    modelMocks.attendanceFindOne.mockResolvedValue(null);
    const allowed = response();
    await attendanceOptions({ user: { role: 'admin', employeeId: 'ADM001', id: 'admin-account-id' }, body: { action: 'check-in' } }, allowed);
    expect(modelMocks.attendanceFindOne).toHaveBeenCalledWith({ employee: 'admin-account-id', date: expect.any(String) });
    expect(modelMocks.challengeCreate).toHaveBeenCalledWith(expect.objectContaining({ employee: 'admin-account-id', action: 'check-in' }));
  });

  it('rejects Admin self-attendance when no employee profile is linked', async () => {
    const res = response();
    await attendanceOptions({ user: { role: 'admin', id: 'admin-account-id' }, body: { action: 'check-in' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(modelMocks.challengeCreate).not.toHaveBeenCalled();
  });
});
