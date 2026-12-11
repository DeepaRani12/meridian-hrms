import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  profileFindOneAndUpdate: jest.fn(), profileFindOne: jest.fn(), profileDeleteOne: jest.fn(), profileFind: jest.fn(),
  challengeCreate: jest.fn(), challengeFindOneAndUpdate: jest.fn(), attendanceFindOne: jest.fn(),
  policyFindOne: jest.fn(), attemptCreate: jest.fn(), userFindOne: jest.fn(), userFind: jest.fn(), userCount: jest.fn(),
  attendanceList: jest.fn(), profileList: jest.fn(),
  encryptDescriptors: jest.fn(), decryptDescriptors: jest.fn(), matchDescriptor: jest.fn(),
  recordAttendancePunch: jest.fn(), evaluateLocation: jest.fn(), recordAudit: jest.fn(), getPolicyStatus: jest.fn(), resolveFaceEmployee: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { findOne: mocks.userFindOne, find: mocks.userFind, countDocuments: mocks.userCount } }));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: { findOneAndUpdate: mocks.profileFindOneAndUpdate, findOne: mocks.profileFindOne, deleteOne: mocks.profileDeleteOne, find: mocks.profileFind } }));
jest.unstable_mockModule('../models/FaceChallenge.js', () => ({ default: { create: mocks.challengeCreate, findOneAndUpdate: mocks.challengeFindOneAndUpdate } }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: { create: mocks.attemptCreate } }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { findOne: mocks.attendanceFindOne, find: mocks.attendanceList } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../services/faceService.js', () => ({ encryptDescriptors: mocks.encryptDescriptors, decryptDescriptors: mocks.decryptDescriptors, matchDescriptor: mocks.matchDescriptor }));
jest.unstable_mockModule('../services/attendanceService.js', () => ({ attendanceAction: (item) => !item ? 'check-in' : item.checkOut ? null : 'check-out', recordAttendancePunch: mocks.recordAttendancePunch }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.recordAudit }));
jest.unstable_mockModule('../controllers/locationController.js', () => ({ evaluateLocation: mocks.evaluateLocation }));
jest.unstable_mockModule('../services/attendancePolicy.js', () => ({ getAttendancePolicyStatus: mocks.getPolicyStatus }));
jest.unstable_mockModule('../services/faceEligibility.js', () => ({ resolveFaceEmployee: mocks.resolveFaceEmployee }));

const { config } = await import('../config.js');
const { FACE_MODEL_VERSION, enroll, challenge, verifyAttendance, removeMe, summary, validateFaceAttendanceRequest } = await import('./faceController.js');

const employee = { id: '507f1f77bcf86cd799439011', employeeId: 'EMP001', role: 'employee', isActive: true };
const descriptors = Array.from({ length: 5 }, () => Array(128).fill(0.1));
const reqFor = (body = {}) => ({ user: employee, body, ip: '127.0.0.1', get: () => 'test-agent', query: {} });
function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

describe('basic face enrollment and attendance API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    config.faceRecognitionEnabled = true;
    config.faceConsentVersion = 'consent-v1';
    config.challengeTtl = 60;
    mocks.encryptDescriptors.mockReturnValue('encrypted-descriptors');
    mocks.matchDescriptor.mockReturnValue({ matched: true, distance: 0.1 });
    mocks.decryptDescriptors.mockReturnValue(descriptors);
    mocks.profileFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION, descriptors: 'encrypted-descriptors' }) });
    mocks.policyFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ timeZone: 'Asia/Kolkata' }) });
    mocks.getPolicyStatus.mockResolvedValue({ policy: { timeZone: 'Asia/Kolkata' }, issues: [], isConfigured: true });
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: true, employee });
    mocks.attendanceFindOne.mockResolvedValue(null);
    mocks.challengeCreate.mockResolvedValue({ id: '507f1f77bcf86cd799439012', action: 'check-in' });
    mocks.evaluateLocation.mockResolvedValue({ ok: true, evidence: { type: 'office' } });
    mocks.recordAttendancePunch.mockResolvedValue({ action: 'check-in', attendance: { id: 'attendance-1' } });
    mocks.recordAudit.mockResolvedValue({});
    mocks.attemptCreate.mockResolvedValue({});
    const chain = (result) => ({ select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(result) });
    mocks.userFind.mockImplementation(() => chain([]));
    mocks.userCount.mockResolvedValue(0);
    mocks.profileList.mockImplementation(() => chain([]));
    mocks.profileFind.mockImplementation(() => chain([]));
    mocks.attendanceList.mockImplementation(() => chain([]));
  });

  it('returns an HR-scoped paginated summary with no face template fields', async () => {
    const chain = (result) => ({ select: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(result) });
    const user = { _id: '507f1f77bcf86cd799439011', name: 'Employee One', employeeId: 'EMP001', department: 'Ops' };
    const userQuery = chain([user]);
    mocks.userFind.mockReturnValue(userQuery);
    mocks.userCount.mockResolvedValue(1);
    mocks.profileFind.mockImplementation(() => chain([{ employee: user._id, enrolledAt: new Date('2026-01-01'), isActive: true, descriptors: 'secret', consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }]));
    mocks.attendanceList.mockImplementation(() => chain([{ employee: user._id, date: '2026-01-02', checkIn: new Date('2026-01-02T03:00:00Z'), checkOut: null, method: 'face', checkInMethod: 'face', checkOutMethod: null, matchDistance: 0.01 }]));
    const res = response();
    await summary({ user: { role: 'hr' }, query: { from: '2026-01-01', to: '2026-01-31', employee: 'EMP001', page: '2', limit: '5' } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith({ role: 'employee', employeeId: 'EMP001' });
    expect(userQuery.skip).toHaveBeenCalledWith(5);
    const payload = res.json.mock.calls[0][0];
    expect(payload).toMatchObject({ total: 1, page: 2, limit: 5, pages: 1, items: [{ enrolled: true, attendance: [{ date: '2026-01-02', method: 'face' }] }] });
    expect(JSON.stringify(payload)).not.toMatch(/descriptor|consent|distance|template|image/i);
  });

  it('includes HR accounts in Admin summaries and rejects invalid paging', async () => {
    const res = response();
    await summary({ user: { role: 'admin' }, query: { page: '1', limit: '20' } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith({ role: { $in: ['employee', 'hr'] } });
    const invalid = response();
    await summary({ user: { role: 'admin' }, query: { limit: '101' } }, invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
  });

  it('returns 403 for employees attempting to view the face summary', async () => {
    const res = response();
    await summary({ user: { role: 'employee' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.userFind).not.toHaveBeenCalled();
  });

  it('matches the documented face attendance request keys and reports each invalid field without values', () => {
    const valid = { descriptor: descriptors[0], challengeId: '507f1f77bcf86cd799439012', action: 'check-in', location: { latitude: 1, longitude: 2, accuracy: 150_000 } };
    expect(validateFaceAttendanceRequest(valid)).toMatchObject({ success: true });
    for (const [key, label] of [['descriptor', 'face sample'], ['challengeId', 'attendance challenge'], ['action', 'attendance action'], ['location', 'current location']]) {
      const body = { ...valid };
      delete body[key];
      expect(validateFaceAttendanceRequest(body)).toMatchObject({ success: false, fields: expect.arrayContaining([label]) });
    }
    expect(validateFaceAttendanceRequest({ ...valid, challengeId: 'bad-id' }).fields).toContain('attendance challenge');
  });

  it('enrolls five valid samples only after consent and model version validation', async () => {
    const req = reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION });
    const res = response();
    await enroll(req, res);
    expect(mocks.encryptDescriptors).toHaveBeenCalledWith(descriptors);
    expect(mocks.profileFindOneAndUpdate).toHaveBeenCalledWith(
      { employee: employee.id }, expect.objectContaining({ $set: expect.objectContaining({ isActive: true, modelVersion: FACE_MODEL_VERSION }) }),
      expect.objectContaining({ upsert: true, runValidators: true }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('creates an action-bound challenge for the authenticated employee', async () => {
    const challengeRes = response();
    await challenge(reqFor({ action: 'check-in' }), challengeRes);
    expect(mocks.challengeCreate).toHaveBeenCalledWith(expect.objectContaining({ employee: employee.id, action: 'check-in', nonce: expect.any(String), type: expect.stringMatching(/^blink$|^turn_(left|right)$/) }));
    expect(challengeRes.status).toHaveBeenCalledWith(201);
  });

  it('does not consume the challenge when request validation fails', async () => {
    const verifyRes = response();
    await verifyAttendance(reqFor({ descriptor: [0.1], challengeId: 'bad-id', action: 'check-in' }), verifyRes);
    expect(verifyRes.status).toHaveBeenCalledWith(400);
    expect(mocks.challengeFindOneAndUpdate).not.toHaveBeenCalled();
    expect(mocks.recordAttendancePunch).not.toHaveBeenCalled();
  });

  it('verifies a match and records server-owned check-in for the authenticated employee', async () => {
    mocks.challengeFindOneAndUpdate.mockResolvedValue({ id: 'challenge-1' });
    const res = response();
    await verifyAttendance(reqFor({ descriptor: descriptors[0], challengeId: '507f1f77bcf86cd799439012', action: 'check-in', location: { latitude: 1, longitude: 2, accuracy: 20 } }), res);
    expect(mocks.challengeFindOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({ employee: employee.id, used: false }), expect.objectContaining({ $set: { used: true } }), expect.any(Object));
    expect(mocks.matchDescriptor).toHaveBeenCalledWith(descriptors[0], descriptors);
    expect(mocks.recordAttendancePunch).toHaveBeenCalledWith(expect.objectContaining({ employee: employee.id, action: 'check-in', method: 'face' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, action: 'check-in' }));
  });

  it('rejects a non-matching face without writing attendance', async () => {
    mocks.challengeFindOneAndUpdate.mockResolvedValue({ id: 'challenge-1' });
    mocks.matchDescriptor.mockReturnValue({ matched: false, distance: 0.9 });
    const res = response();
    await verifyAttendance(reqFor({ descriptor: descriptors[0], challengeId: '507f1f77bcf86cd799439012', action: 'check-in', location: { latitude: 1, longitude: 2, accuracy: 20 } }), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.recordAttendancePunch).not.toHaveBeenCalled();
  });

  it('rejects replayed or expired challenges without writing attendance', async () => {
    mocks.challengeFindOneAndUpdate.mockResolvedValue(null);
    const res = response();
    await verifyAttendance(reqFor({ descriptor: descriptors[0], challengeId: '507f1f77bcf86cd799439012', action: 'check-in', location: { latitude: 1, longitude: 2, accuracy: 20 } }), res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(mocks.recordAttendancePunch).not.toHaveBeenCalled();
  });

  it('returns a clear disabled response when the environment flag is off', async () => {
    config.faceRecognitionEnabled = false;
    const res = response();
    await enroll(reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }), res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'FACE_RECOGNITION_UNAVAILABLE' }));
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('withdraws consent by deleting the encrypted profile and writing only an audit event', async () => {
    const res = response();
    await removeMe(reqFor(), res);
    expect(mocks.profileDeleteOne).toHaveBeenCalledWith({ employee: employee.id });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'face.consent-withdrawn-and-profile-deleted', subject: employee.id }));
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  it.each(['admin', 'hr'])('does not permit %s to enroll through employee self-enrollment', async (role) => {
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: false, status: 403, code: 'employee-role-required', message: 'Face enrollment and attendance are available only to employee accounts.' });
    const res = response();
    await enroll({ ...reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }), user: { ...employee, role } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects an inactive account with an explicit status reason before accessing face data', async () => {
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: false, status: 403, code: 'inactive-account', message: 'This employee account is inactive. Contact an Admin.' });
    const res = response();
    await enroll(reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'inactive-account' }));
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
