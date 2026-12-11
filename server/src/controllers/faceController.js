import { randomInt, randomBytes } from 'node:crypto';
import { z } from 'zod';
import User from '../models/User.js';
import Profile from '../models/FaceProfile.js';
import Challenge from '../models/FaceChallenge.js';
import Attempt from '../models/FaceAttemptLog.js';
import Attendance from '../models/Attendance.js';
import { config } from '../config.js';
import { decryptDescriptors, encryptDescriptors, matchDescriptor } from '../services/faceService.js';
import { recordAttendancePunch, attendanceAction } from '../services/attendanceService.js';
import { recordAudit } from '../services/auditService.js';
import { FACE_MODEL_VERSION, isFaceMatchingOperational, isFaceProfileUsable } from '../services/faceModel.js';
import { evaluateLocation } from './locationController.js';
import { getAttendancePolicyStatus } from '../services/attendancePolicy.js';
import { resolveFaceEmployee } from '../services/faceEligibility.js';

// This version identifies the recognition network bundled with @vladmandic/face-api.
// It is a basic matcher only. It does not perform liveness or presentation-attack detection.
export { FACE_MODEL_VERSION };

const descriptor = z.array(z.number().finite().min(-2).max(2)).length(128);
const samples = z.array(descriptor).length(5);
const locationInput = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().positive(),
});
const faceAttendanceInput = z.object({
  descriptor,
  challengeId: z.string().regex(/^[\da-f]{24}$/i),
  action: z.enum(['check-in', 'check-out']),
  location: locationInput,
});
const inputLabels = { descriptor: 'face sample', challengeId: 'attendance challenge', action: 'attendance action', location: 'current location' };
export function validateFaceAttendanceRequest(body) {
  const parsed = faceAttendanceInput.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data, fields: [] }
    : { success: false, fields: [...new Set(parsed.error.issues.map((issue) => inputLabels[String(issue.path[0])] || 'request data'))] };
}
const matchingUnavailable = (res) => res.status(503).json({
  message: 'Basic face matching is disabled by FACE_RECOGNITION_ENABLED. Use device attendance or an HR-approved exception.',
  code: 'FACE_RECOGNITION_UNAVAILABLE',
});
async function requireActiveEmployee(req, res) {
  const eligibility = await resolveFaceEmployee(req.user);
  if (!eligibility.ok) {
    res.status(eligibility.status).json({ message: eligibility.message, code: eligibility.code });
    return null;
  }
  return eligibility.employee;
}
const dateInZone = (date, timeZone) => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

async function logAttempt(req, { employeeId = req.user.id, success, reason }) {
  // Store operational metadata only; never persist descriptors, images, or similarity scores.
  await Attempt.create({ employee: employeeId, success, reason, ip: req.ip, userAgent: req.get('user-agent') });
  await recordAudit({
    actor: employeeId,
    subject: employeeId,
    action: success ? 'face.verification-succeeded' : 'face.verification-failed',
    entityType: 'face-verification',
    outcome: success ? 'success' : 'failure',
    reasonCode: reason,
  });
}

function consistentSamples(values) {
  return values.every((sample, index) => {
    const peers = values.filter((_value, peerIndex) => peerIndex !== index);
    return matchDescriptor(sample, peers).matched;
  });
}

export async function enroll(req, res) {
  const employee = await requireActiveEmployee(req, res);
  if (!employee) return;
  if (!isFaceMatchingOperational()) return matchingUnavailable(res);
  const parsed = z.object({
    descriptors: samples,
    consent: z.literal(true),
    consentVersion: z.string().min(1).max(80),
    modelVersion: z.literal(FACE_MODEL_VERSION),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Consent and five valid face samples from the supported model are required' });
  if (parsed.data.consentVersion !== config.faceConsentVersion) {
    return res.status(409).json({ message: 'The consent notice has changed. Reload the page and review it again.' });
  }
  if (!consistentSamples(parsed.data.descriptors)) {
    return res.status(422).json({ message: 'The samples are too different to enroll. Retake all five samples in steady lighting.' });
  }

  const now = new Date();
  await Profile.findOneAndUpdate(
    { employee: employee.id },
    {
      $set: {
        employee: employee.id,
        descriptors: encryptDescriptors(parsed.data.descriptors),
        consentGivenAt: now,
        consentVersion: config.faceConsentVersion,
        modelVersion: FACE_MODEL_VERSION,
        enrolledAt: now,
        isActive: true,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await recordAudit({ actor: employee.id, subject: employee.id, action: 'face.enrolled', entityType: 'face-profile', metadata: { consentVersion: config.faceConsentVersion, modelVersion: FACE_MODEL_VERSION } });
  return res.status(201).json({ success: true, enrolled: true, enrolledAt: now, consentVersion: config.faceConsentVersion, modelVersion: FACE_MODEL_VERSION });
}

export async function removeMe(req, res) {
  const profile = await Profile.findOne({ employee: req.user.id }).select('consentVersion modelVersion');
  await Profile.deleteOne({ employee: req.user.id });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'face.consent-withdrawn-and-profile-deleted', entityType: 'face-profile', metadata: { consentVersion: profile?.consentVersion || null, modelVersion: profile?.modelVersion || null } });
  return res.json({ success: true });
}

export async function removeEmployee(req, res) {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Only an Admin can delete another person\'s face profile.' });
  const employee = await User.findOne({ employeeId: req.params.employeeId, role: { $in: ['employee', 'hr'] } });
  if (!employee) return res.status(404).json({ message: 'Employee not found' });
  const profile = await Profile.findOne({ employee: employee.id }).select('consentVersion modelVersion');
  await Profile.deleteOne({ employee: employee.id });
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'face.profile-deleted-by-manager', entityType: 'face-profile', metadata: { consentVersion: profile?.consentVersion || null, modelVersion: profile?.modelVersion || null } });
  return res.json({ success: true });
}

export async function statusMe(req, res) {
  const employee = await requireActiveEmployee(req, res);
  if (!employee) return;
  const profile = await Profile.findOne({ employee: employee.id }).select('enrolledAt isActive consentGivenAt consentVersion modelVersion');
  const compatible = isFaceProfileUsable(profile, config.faceConsentVersion);
  return res.json({
    enrolled: Boolean(isFaceMatchingOperational() && compatible),
    storedEnrollment: Boolean(profile?.isActive),
    available: isFaceMatchingOperational(),
    status: !isFaceMatchingOperational() ? 'unavailable' : compatible ? 'active' : profile?.isActive ? 're-enrollment-required' : 'not-enrolled',
    enrolledAt: profile?.enrolledAt || null,
    consentGivenAt: profile?.consentGivenAt || null,
    consentVersion: profile?.consentVersion || null,
    currentConsentVersion: config.faceConsentVersion,
    modelVersion: FACE_MODEL_VERSION,
  });
}

export async function statusList(_req, res) {
  const users = await User.find({ role: 'employee' }).select('name email employeeId department isActive');
  const profiles = await Profile.find().select('employee enrolledAt consentVersion modelVersion isActive');
  const map = new Map(profiles.map((profile) => [String(profile.employee), profile]));
  const items = users.map((user) => {
    const profile = map.get(String(user.id));
    const compatible = isFaceProfileUsable(profile, config.faceConsentVersion);
    return {
      ...user.toJSON(),
      enrolled: Boolean(isFaceMatchingOperational() && compatible),
      storedEnrollment: Boolean(profile?.isActive),
      available: isFaceMatchingOperational(),
      status: !isFaceMatchingOperational() ? 'unavailable' : compatible ? 'active' : profile?.isActive ? 're-enrollment-required' : 'not-enrolled',
      enrolledAt: profile?.enrolledAt || null,
    };
  });
  return res.json({ available: isFaceMatchingOperational(), items });
}

const validReportDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isObjectId = (value) => /^[\da-f]{24}$/i.test(value);

/** Role-scoped face status and face-only attendance; response fields are allowlisted. */
export async function summary(req, res) {
  const role = req.user?.role;
  if (!['admin', 'hr'].includes(role)) return res.status(403).json({ message: 'Only Admin and HR accounts can view face attendance summaries.' });

  const { from, to } = req.query;
  const employee = typeof req.query.employee === 'string' ? req.query.employee.trim() : '';
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  if ((from !== undefined && !validReportDate(from)) || (to !== undefined && !validReportDate(to)) || (from && to && from > to) || employee.length > 100) {
    return res.status(400).json({ message: 'Provide a valid date range using YYYY-MM-DD.' });
  }
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ message: 'Page must be positive and page size must be between 1 and 100.' });
  }

  const userFilter = { role: role === 'admin' ? { $in: ['employee', 'hr'] } : 'employee' };
  if (employee) userFilter[isObjectId(employee) ? '_id' : 'employeeId'] = employee;
  const [users, total] = await Promise.all([
    User.find(userFilter).select('_id name employeeId department').sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(userFilter),
  ]);
  const userIds = users.map((user) => user._id);
  const [profiles, punches] = userIds.length ? await Promise.all([
    Profile.find({ employee: { $in: userIds } }).select('employee enrolledAt consentVersion modelVersion isActive').lean(),
    Attendance.find({
      employee: { $in: userIds },
      $or: [{ method: 'face' }, { checkInMethod: 'face' }, { checkOutMethod: 'face' }],
      ...(from || to ? { date: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {}),
    }).select('employee date checkIn checkOut method checkInMethod checkOutMethod').sort({ date: -1, checkIn: -1, _id: -1 }).lean(),
  ]) : [[], []];

  const profilesByUser = new Map(profiles.map((profile) => [String(profile.employee), profile]));
  const punchesByUser = new Map();
  for (const punch of punches) {
    const key = String(punch.employee);
    if (!punchesByUser.has(key)) punchesByUser.set(key, []);
    punchesByUser.get(key).push({
      date: punch.date,
      checkIn: punch.checkIn || null,
      checkOut: punch.checkOut || null,
      method: punch.method,
      checkInMethod: punch.checkInMethod || null,
      checkOutMethod: punch.checkOutMethod || null,
    });
  }
  const items = users.map((user) => {
    const profile = profilesByUser.get(String(user._id));
    return {
      user: { id: String(user._id), name: user.name, employeeId: user.employeeId || null, department: user.department || null },
      enrolled: Boolean(isFaceMatchingOperational() && isFaceProfileUsable(profile, config.faceConsentVersion)),
      enrolledAt: profile?.enrolledAt || null,
      attendance: punchesByUser.get(String(user._id)) || [],
    };
  });
  return res.json({ available: isFaceMatchingOperational(), items, total, page, limit, pages: Math.ceil(total / limit) });
}

export async function challenge(req, res) {
  const employee = await requireActiveEmployee(req, res);
  if (!employee) return;
  if (!isFaceMatchingOperational()) return matchingUnavailable(res);
  const parsed = z.object({ action: z.enum(['check-in', 'check-out']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose Punch In or Punch Out' });

  const profile = await Profile.findOne({ employee: employee.id, isActive: true }).select('consentVersion modelVersion');
  if (!profile || profile.consentVersion !== config.faceConsentVersion || profile.modelVersion !== FACE_MODEL_VERSION) {
    return res.status(403).json({ message: 'Enroll or renew your face profile before using face attendance' });
  }
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  if (!isConfigured) return res.status(503).json({ message: issues.join(' ') });
  const date = dateInZone(new Date(), policy.timeZone);
  const current = await Attendance.findOne({ employee: employee.id, date });
  const required = attendanceAction(current);
  if (!required) return res.status(409).json({ message: 'Attendance is already complete for this workday' });
  if (required !== parsed.data.action) return res.status(409).json({ message: `Attendance state requires ${required === 'check-in' ? 'Punch In' : 'Punch Out'}; refresh and try again` });

  const expiresAt = new Date(Date.now() + Math.max(15, Math.min(config.challengeTtl, 180)) * 1000);
  const livenessTypes = ['blink', 'turn_left', 'turn_right'];
  const item = await Challenge.create({
    employee: employee.id,
    type: livenessTypes[randomInt(livenessTypes.length)],
    action: parsed.data.action,
    nonce: randomBytes(32).toString('base64url'),
    expiresAt,
  });
  return res.status(201).json({ challengeId: item.id, action: item.action, type: item.type, expiresAt: expiresAt.toISOString() });
}

export async function verifyAttendance(req, res) {
  const employee = await requireActiveEmployee(req, res);
  if (!employee) return;
  if (!isFaceMatchingOperational()) return matchingUnavailable(res);
  const parsed = validateFaceAttendanceRequest(req.body);
  if (!parsed.success) return res.status(400).json({ message: `Invalid face attendance request: ${parsed.fields.join(', ')} is missing or invalid.`, fields: parsed.fields });

  const now = new Date();
  const challengeDoc = await Challenge.findOneAndUpdate(
    { _id: parsed.data.challengeId, employee: employee.id, type: { $in: ['blink', 'turn_left', 'turn_right'] }, action: parsed.data.action, used: false, expiresAt: { $gt: now } },
    { $set: { used: true } },
    { new: true },
  );
  if (!challengeDoc) {
    await logAttempt(req, { success: false, reason: 'challenge-expired-or-replayed' });
    return res.status(409).json({ message: 'The attendance challenge expired, was already used, or does not match this action. Start again.' });
  }

  const profile = await Profile.findOne({ employee: employee.id, isActive: true }).select('+descriptors consentVersion modelVersion');
  if (!profile || profile.consentVersion !== config.faceConsentVersion || profile.modelVersion !== FACE_MODEL_VERSION) {
    await logAttempt(req, { success: false, reason: 'profile-inactive-or-incompatible' });
    return res.status(403).json({ message: 'Your active face enrollment is unavailable. Review consent and enroll again.' });
  }

  let match;
  try {
    match = matchDescriptor(parsed.data.descriptor, decryptDescriptors(profile.descriptors));
  } catch {
    await logAttempt(req, { success: false, reason: 'profile-could-not-be-read' });
    return res.status(503).json({ message: 'Face matching is temporarily unavailable. Use device attendance or an HR-approved exception.' });
  }
  if (!match.matched) {
    await logAttempt(req, { success: false, reason: 'face-mismatch' });
    return res.status(403).json({ success: false, message: 'Face did not match the enrolled profile. Try again in steady lighting.' });
  }
  if (process.env.NODE_ENV !== 'production') {
    console.info('face.match.distance', { distance: Number(match.distance.toFixed(4)), threshold: config.faceThreshold });
  }

  const location = await evaluateLocation({ employee: employee.id, ...parsed.data.location, now });
  if (!location.ok) {
    await logAttempt(req, { success: false, reason: 'location-policy-rejected' });
    return res.status(location.status).json({ message: location.message });
  }
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  if (!isConfigured) return res.status(503).json({ message: issues.join(' ') });
  const date = dateInZone(now, policy.timeZone);
  let result;
  try {
    result = await recordAttendancePunch({ employee: employee.id, date, action: parsed.data.action, method: 'face', now, location: location.evidence });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }

  await logAttempt(req, { employeeId: employee.id, success: true, reason: result.action });
  await recordAudit({ actor: employee.id, subject: employee.id, action: `attendance.${result.action}.face`, entityType: 'attendance', entityId: String(result.attendance.id), metadata: { locationType: location.evidence.type, modelVersion: FACE_MODEL_VERSION } });
  return res.json({ success: true, action: result.action, serverTimestamp: now.toISOString(), attendance: result.attendance });
}

export async function attempts(req, res) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const filter = {};
  if (req.query.success === 'false') filter.success = false;
  const [items, total] = await Promise.all([
    Attempt.find(filter).select('-distance -ip -userAgent').populate('employee', 'name employeeId').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Attempt.countDocuments(filter),
  ]);
  return res.json({ items, total, page, pages: Math.ceil(total / limit) });
}
