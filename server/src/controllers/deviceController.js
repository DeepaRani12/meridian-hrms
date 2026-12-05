import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import DeviceCredential from '../models/DeviceCredential.js';
import DeviceChallenge from '../models/DeviceChallenge.js';
import Attendance from '../models/Attendance.js';
import User from '../models/User.js';
import { config } from '../config.js';
import { recordAudit } from '../services/auditService.js';
import { attendanceAction, recordAttendancePunch } from '../services/attendanceService.js';
import { evaluateLocation } from './locationController.js';
import { getAttendancePolicyStatus } from '../services/attendancePolicy.js';

const ttl = 5 * 60 * 1000;
const options = { rpID: config.webauthnRpId, expectedRPID: config.webauthnRpId, expectedOrigin: config.webauthnOrigins, requireUserVerification: true };
const dateInZone = (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const canSelfAttend = (user) => ['employee', 'hr', 'admin'].includes(user?.role) && Boolean(user?.employeeId);

async function confirmPassword(req, res) {
  const parsed = z.object({ currentPassword: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Confirm your account password to manage devices' });
    return false;
  }
  const authUser = await User.findById(req.user.id).select('+password');
  if (!authUser || !await bcrypt.compare(parsed.data.currentPassword, authUser.password)) {
    res.status(403).json({ message: 'Account password confirmation failed' });
    return false;
  }
  return true;
}

export async function registrationOptions(req, res) {
  if (!await confirmPassword(req, res)) return;
  const existing = await DeviceCredential.find({ employee: req.user.id, revokedAt: { $exists: false } }).select('credentialId transports');
  const registrationOptions = await generateRegistrationOptions({
    rpName: config.webauthnRpName,
    rpID: config.webauthnRpId,
    userName: req.user.email,
    userDisplayName: req.user.name,
    userID: new TextEncoder().encode(String(req.user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map((credential) => ({ id: credential.credentialId, transports: credential.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await DeviceChallenge.create({ employee: req.user.id, purpose: 'registration', challenge: registrationOptions.challenge, expiresAt: new Date(Date.now() + ttl) });
  res.json({ options: registrationOptions });
}

export async function verifyRegistration(req, res) {
  const parsed = z.object({ response: z.record(z.unknown()), label: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide an authenticator response and device name' });
  const challenge = await DeviceChallenge.findOne({ employee: req.user.id, purpose: 'registration', consumedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
  if (!challenge) return res.status(400).json({ message: 'Registration challenge expired; start again' });
  const claimed = await DeviceChallenge.findOneAndUpdate({ _id: challenge.id, employee: req.user.id, purpose: 'registration', consumedAt: null, expiresAt: { $gt: new Date() } }, { $set: { consumedAt: new Date() } }, { new: true });
  if (!claimed) return res.status(409).json({ message: 'Registration challenge was already used' });
  try {
    const verification = await verifyRegistrationResponse({ response: parsed.data.response, expectedChallenge: challenge.challenge, ...options });
    if (!verification.verified || !verification.registrationInfo?.userVerified) return res.status(403).json({ message: 'Authenticator user verification was not confirmed' });
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const record = await DeviceCredential.create({
      employee: req.user.id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports || [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      label: parsed.data.label,
    });
    await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'device.registered', entityType: 'device-credential', entityId: String(record.id), metadata: { deviceType: record.deviceType, backedUp: record.backedUp } });
    return res.status(201).json({ item: { id: record.id, label: record.label, deviceType: record.deviceType, backedUp: record.backedUp, createdAt: record.createdAt } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'This authenticator is already registered to an account' });
    return res.status(400).json({ message: 'Authenticator registration could not be verified' });
  }
}

export async function listDevices(req, res) {
  const items = await DeviceCredential.find({ employee: req.user.id, revokedAt: { $exists: false } }).select('label deviceType backedUp lastUsedAt createdAt').sort({ createdAt: -1 });
  res.json({ items: items.map((item) => ({ id: item.id, label: item.label, deviceType: item.deviceType, backedUp: item.backedUp, lastUsedAt: item.lastUsedAt, createdAt: item.createdAt })) });
}

export async function listAllDevices(_req, res) {
  const items = await DeviceCredential.find().populate('employee', 'employeeId name email role isActive').select('employee label deviceType backedUp lastUsedAt createdAt revokedAt').sort({ createdAt: -1 }).limit(2000);
  res.json({ items: items.map((item) => ({ id: item.id, employee: item.employee, label: item.label, deviceType: item.deviceType, backedUp: item.backedUp, lastUsedAt: item.lastUsedAt, createdAt: item.createdAt, revokedAt: item.revokedAt })) });
}

export async function revokeDevice(req, res) {
  if (!await confirmPassword(req, res)) return;
  const item = await DeviceCredential.findOneAndUpdate({ _id: req.params.deviceId, employee: req.user.id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }, { new: true });
  if (!item) return res.status(404).json({ message: 'Active device not found' });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'device.revoked', entityType: 'device-credential', entityId: String(item.id) });
  res.json({ success: true });
}

export async function reportLostDevice(req, res) {
  if (!await confirmPassword(req, res)) return;
  const item = await DeviceCredential.findOneAndUpdate(
    { _id: req.params.deviceId, employee: req.user.id, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
    { new: true },
  );
  if (!item) return res.status(404).json({ message: 'Active device not found' });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'device.reported-lost-and-revoked', entityType: 'device-credential', entityId: String(item.id) });
  return res.json({ success: true });
}

export async function revokeEmployeeDevice(req, res) {
  const item = await DeviceCredential.findOne({ _id: req.params.deviceId, revokedAt: { $exists: false } });
  if (!item) return res.status(404).json({ message: 'Active device not found' });
  const user = await User.findOne({ employeeId: req.params.employeeId, role: { $in: ['employee', 'hr'] } });
  if (!user || String(item.employee) !== String(user.id)) return res.status(404).json({ message: 'Active device not found' });
  item.revokedAt = new Date();
  await item.save();
  await recordAudit({ actor: req.user.id, subject: user.id, action: 'device.revoked-by-admin', entityType: 'device-credential', entityId: String(item.id) });
  res.json({ success: true });
}

export async function attendanceOptions(req, res) {
  if (!canSelfAttend(req.user)) return res.status(403).json({ message: 'Only an active account with a linked employee ID can punch its own attendance' });
  const parsed = z.object({ action: z.enum(['check-in', 'check-out']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose Punch In or Punch Out to continue' });
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  if (!isConfigured) return res.status(503).json({ message: issues.join(' ') });
  const credentials = await DeviceCredential.find({ employee: req.user.id, revokedAt: { $exists: false } }).select('credentialId transports');
  if (!credentials.length) return res.status(403).json({ message: 'Register a device authenticator before attendance' });
  const now = new Date();
  const date = dateInZone(now, policy.timeZone);
  const current = await Attendance.findOne({ employee: req.user.id, date });
  const action = attendanceAction(current);
  if (!action) return res.status(409).json({ message: 'Attendance is already complete for this workday' });
  if (action !== parsed.data.action) return res.status(409).json({ message: `Attendance state requires ${action === 'check-in' ? 'Punch In' : 'Punch Out'}; refresh and try again` });
  const requestOptions = await generateAuthenticationOptions({
    rpID: config.webauthnRpId,
    allowCredentials: credentials.map((credential) => ({ id: credential.credentialId, transports: credential.transports })),
    userVerification: 'required',
  });
  const challenge = await DeviceChallenge.create({ employee: req.user.id, purpose: 'attendance', challenge: requestOptions.challenge, action, expiresAt: new Date(Date.now() + ttl) });
  res.json({ challengeId: challenge.id, options: requestOptions, action, expiresAt: challenge.expiresAt.toISOString() });
}

export async function verifyAttendance(req, res) {
  if (!canSelfAttend(req.user)) return res.status(403).json({ message: 'Only an active account with a linked employee ID can punch its own attendance' });
  const parsed = z.object({ challengeId: z.string().min(1), response: z.record(z.unknown()), location: z.object({ latitude: z.number(), longitude: z.number(), accuracy: z.number() }) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide the authenticator assertion and current location' });
  const challenge = await DeviceChallenge.findOne({ _id: parsed.data.challengeId, employee: req.user.id, purpose: 'attendance', consumedAt: null, expiresAt: { $gt: new Date() } });
  if (!challenge) return res.status(400).json({ message: 'Attendance challenge expired or was already used' });
  const credentialId = String(parsed.data.response.id || '');
  const credential = await DeviceCredential.findOne({ employee: req.user.id, credentialId, revokedAt: { $exists: false } });
  if (!credential) return res.status(403).json({ message: 'This device is not registered to your account' });
  const claimed = await DeviceChallenge.findOneAndUpdate({ _id: challenge.id, employee: req.user.id, credentialId: null, purpose: 'attendance', consumedAt: null, expiresAt: { $gt: new Date() } }, { $set: { consumedAt: new Date(), credentialId } }, { new: true });
  if (!claimed) return res.status(409).json({ message: 'Attendance challenge was already used' });
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: parsed.data.response,
      expectedChallenge: challenge.challenge,
      ...options,
      credential: { id: credential.credentialId, publicKey: Buffer.from(credential.publicKey, 'base64url'), counter: credential.counter, transports: credential.transports },
    });
  } catch {
    await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'attendance.device-verification-failed', entityType: 'attendance', outcome: 'failure', reasonCode: 'invalid-assertion' });
    return res.status(403).json({ message: 'Device verification failed' });
  }
  if (!verification.verified || !verification.authenticationInfo.userVerified) return res.status(403).json({ message: 'Device user verification was not confirmed' });

  const now = new Date();
  const location = await evaluateLocation({ employee: req.user.id, ...parsed.data.location, now });
  if (!location.ok) return res.status(location.status).json({ message: location.message });
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  if (!isConfigured) return res.status(503).json({ message: issues.join(' ') });
  const date = dateInZone(now, policy.timeZone);
  let saved;
  try {
    ({ attendance: saved } = await recordAttendancePunch({
      employee: req.user.id, date, action: challenge.action, method: 'device', now,
      location: location.evidence, credential: credential.id,
    }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
  await DeviceCredential.updateOne({ _id: credential.id, counter: credential.counter }, { $set: { counter: verification.authenticationInfo.newCounter, backedUp: verification.authenticationInfo.credentialBackedUp, lastUsedAt: now } });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: `attendance.${challenge.action}.device`, entityType: 'attendance', entityId: String(saved.id), metadata: { credential: String(credential.id), locationType: location.evidence.type } });
  res.json({ success: true, action: challenge.action, attendance: saved });
}
