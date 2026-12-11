import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  profileFindOneAndUpdate: jest.fn(), profileFindOne: jest.fn(), profileDeleteOne: jest.fn(), profileFind: jest.fn(),
  challengeCreate: jest.fn(), challengeFindOneAndUpdate: jest.fn(), attendanceFindOne: jest.fn(),
  policyFindOne: jest.fn(), attemptCreate: jest.fn(), userFindOne: jest.fn(), userFind: jest.fn(), userCountDocuments: jest.fn(), attendanceFind: jest.fn(),
  encryptDescriptors: jest.fn(), decryptDescriptors: jest.fn(), matchDescriptor: jest.fn(),
  recordAttendancePunch: jest.fn(), evaluateLocation: jest.fn(), recordAudit: jest.fn(), getPolicyStatus: jest.fn(), resolveFaceEmployee: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { findOne: mocks.userFindOne, find: mocks.userFind, countDocuments: mocks.userCountDocuments } }));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: { findOneAndUpdate: mocks.profileFindOneAndUpdate, findOne: mocks.profileFindOne, deleteOne: mocks.profileDeleteOne, find: mocks.profileFind } }));
jest.unstable_mockModule('../models/FaceChallenge.js', () => ({ default: { create: mocks.challengeCreate, findOneAndUpdate: mocks.challengeFindOneAndUpdate } }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: { create: mocks.attemptCreate } }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { findOne: mocks.attendanceFindOne, find: mocks.attendanceFind } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../services/faceService.js', () => ({ encryptDescriptors: mocks.encryptDescriptors, decryptDescriptors: mocks.decryptDescriptors, matchDescriptor: mocks.matchDescriptor }));
jest.unstable_mockModule('../services/attendanceService.js', () => ({ attendanceAction: (item) => !item ? 'check-in' : item.checkOut ? null : 'check-out', recordAttendancePunch: mocks.recordAttendancePunch }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.recordAudit }));
jest.unstable_mockModule('../controllers/locationController.js', () => ({ evaluateLocation: mocks.evaluateLocation }));
jest.unstable_mockModule('../services/attendancePolicy.js', () => ({ getAttendancePolicyStatus: mocks.getPolicyStatus }));
jest.unstable_mockModule('../services/faceEligibility.js', () => ({ resolveFaceEmployee: mocks.resolveFaceEmployee }));

const { config } = await import('../config.js');
const { FACE_MODEL_VERSION, enroll, challenge, verifyAttendance, removeMe, removeEmployee, summary, validateFaceAttendanceRequest } = await import('./faceController.js');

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

  it('does not permit Admin to enroll through employee self-enrollment', async () => {
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: false, status: 403, code: 'employee-role-required', message: 'Face enrollment and attendance are available only to employee accounts.' });
    const res = response();
    await enroll({ ...reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }), user: { ...employee, role: 'admin' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('lets HR enroll only the account resolved from the authenticated identity', async () => {
    const hr = { ...employee, id: '507f1f77bcf86cd799439099', role: 'hr' };
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: true, employee: hr });
    const res = response();
    await enroll({ ...reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION, employeeId: 'EMP-OTHER' }), user: hr }, res);
    expect(mocks.profileFindOneAndUpdate).toHaveBeenCalledWith({ employee: hr.id }, expect.any(Object), expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('returns a plain-language eligibility error when HR has no employee ID', async () => {
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: false, status: 403, code: 'employee-id-missing', message: 'Your active account has no employee ID. Contact an Admin to add one before using face attendance.' });
    const res = response();
    await enroll({ ...reqFor({ descriptors, consent: true, consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION }), user: { ...employee, role: 'hr' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('no employee ID') }));
    expect(mocks.profileFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('lets HR punch through the same self-only face attendance flow', async () => {
    const hr = { ...employee, id: '507f1f77bcf86cd799439099', role: 'hr' };
    mocks.resolveFaceEmployee.mockResolvedValue({ ok: true, employee: hr });
    mocks.challengeFindOneAndUpdate.mockResolvedValue({ id: 'challenge-1' });
    const res = response();
    await verifyAttendance({ ...reqFor({ descriptor: descriptors[0], challengeId: '507f1f77bcf86cd799439012', action: 'check-in', location: { latitude: 1, longitude: 2, accuracy: 20 } }), user: hr }, res);
    expect(mocks.challengeFindOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({ employee: hr.id }), expect.any(Object), expect.any(Object));
    expect(mocks.recordAttendancePunch).toHaveBeenCalledWith(expect.objectContaining({ employee: hr.id, method: 'face', action: 'check-in' }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('denies HR from deleting another user profile', async () => {
    const res = response();
    await removeEmployee({ ...reqFor(), user: { ...employee, role: 'hr' }, params: { employeeId: 'EMP002' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.profileDeleteOne).not.toHaveBeenCalled();
  });

  it('denies employee accounts from the manager summary', async () => {
    const res = response();
    await summary({ ...reqFor(), user: employee }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.userFind).not.toHaveBeenCalled();
  });

  it('scopes HR summary to employees, returns only allowlisted face status and punch fields, and applies filters and pagination', async () => {
    const account = { _id: '507f1f77bcf86cd799439001', name: 'Employee One', employeeId: 'EMP001', department: 'Ops', role: 'employee' };
    const profile = { employee: account._id, isActive: true, enrolledAt: new Date('2026-01-02T00:00:00Z'), consentVersion: 'consent-v1', modelVersion: FACE_MODEL_VERSION, descriptors: 'secret-template' };
    const punch = { employee: account._id, date: '2026-03-01', checkIn: new Date('2026-03-01T03:00:00Z'), checkOut: null, method: 'face', checkInMethod: 'face', distance: 0.01, descriptors: 'secret' };
    const userQuery = { select: jest.fn(), sort: jest.fn(), skip: jest.fn(), limit: jest.fn(), lean: jest.fn() };
    for (const method of ['select', 'sort', 'skip', 'limit']) userQuery[method].mockReturnValue(userQuery);
    userQuery.lean.mockResolvedValue([account]);
    const profileQuery = { select: jest.fn(), lean: jest.fn() };
    profileQuery.select.mockReturnValue(profileQuery); profileQuery.lean.mockResolvedValue([profile]);
    const attendanceQuery = { select: jest.fn(), sort: jest.fn(), lean: jest.fn() };
    attendanceQuery.select.mockReturnValue(attendanceQuery); attendanceQuery.sort.mockReturnValue(attendanceQuery); attendanceQuery.lean.mockResolvedValue([punch]);
    mocks.userFind.mockReturnValue(userQuery);
    mocks.userCountDocuments.mockResolvedValue(3);
    mocks.profileFind.mockReturnValue(profileQuery);
    mocks.attendanceFind.mockReturnValue(attendanceQuery);
    const res = response();
    await summary({ ...reqFor(), user: { ...employee, role: 'hr' }, query: { from: '2026-03-01', to: '2026-03-31', employee: account._id, page: '2', limit: '1' } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith({ role: 'employee', _id: account._id });
    expect(mocks.userCountDocuments).toHaveBeenCalledWith({ role: 'employee', _id: account._id });
    expect(userQuery.skip).toHaveBeenCalledWith(1);
    expect(userQuery.limit).toHaveBeenCalledWith(1);
    expect(mocks.attendanceFind).toHaveBeenCalledWith(expect.objectContaining({ date: { $gte: '2026-03-01', $lte: '2026-03-31' } }));
    const payload = res.json.mock.calls[0][0];
    expect(payload).toMatchObject({ total: 3, page: 2, limit: 1, items: [{ enrolled: true, attendance: [{ date: '2026-03-01', method: 'face', checkInMethod: 'face' }] }] });
    expect(JSON.stringify(payload)).not.toMatch(/descriptor|template|image|distance|consentVersion|modelVersion/i);
    expect(payload.items[0].user).toEqual({ id: account._id, name: 'Employee One', employeeId: 'EMP001', department: 'Ops' });
  });

  it('includes HR users in Admin summary scope', async () => {
    const query = { select: jest.fn(), sort: jest.fn(), skip: jest.fn(), limit: jest.fn(), lean: jest.fn() };
    for (const method of ['select', 'sort', 'skip', 'limit']) query[method].mockReturnValue(query);
    query.lean.mockResolvedValue([]);
    mocks.userFind.mockReturnValue(query);
    mocks.userCountDocuments.mockResolvedValue(0);
    const res = response();
    await summary({ ...reqFor(), user: { ...employee, role: 'admin' }, query: {} }, res);
    expect(mocks.userFind).toHaveBeenCalledWith({ role: { $in: ['employee', 'hr'] } });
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
