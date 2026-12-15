import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import AttendanceMachine from '../models/AttendanceMachine.js';
import AttendanceMachineMapping from '../models/AttendanceMachineMapping.js';
import DeviceCommand from '../models/DeviceCommand.js';
import MachineTrafficCapture from '../models/MachineTrafficCapture.js';
import MachineUser from '../models/MachineUser.js';
import User from '../models/User.js';
import { publicUser } from './authController.js';
import { recordAudit } from '../services/auditService.js';
import { CAPTURE_DURATION_MS, CAPTURE_MAX_REQUESTS, effectiveCaptureState } from '../services/iclockTrafficCapture.js';
import { CredentialEncryptionUnavailableError, decryptMachineCredential, isCredentialEncryptionConfigured } from '../services/machineCredentialCrypto.js';
import { expireStaleCommands, PendingCommandExistsError, queueDeviceCommand } from '../services/deviceCommandService.js';
import { retryUnmappedPunchesForUser } from '../services/machineUserService.js';
import { advanceEmployeeCodeCounter, allocateNextEmployeeCode } from '../services/employeeIdService.js';

const objectId = /^[a-f\d]{24}$/i;
const employeeCodePattern = /^\d{1,9}$/;
const attendanceMode = z.enum(['office_machine', 'onsite_phone', 'either']).default('either');
const linkInput = z.object({ employeeId: z.string().trim().min(1).max(80), attendanceMode });
const createEmployeeInput = z.object({
  email: z.string().trim().email().max(254),
  role: z.enum(['hr', 'employee']).default('employee'),
  department: z.string().trim().min(2).max(100),
  designation: z.string().trim().min(2).max(100),
  joiningDate: z.string().date(),
  phone: z.string().trim().max(32).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  attendanceMode,
});
const captureInput = z.object({ enabled: z.boolean() });
const revealInput = z.object({ reason: z.string().trim().min(5).max(300) });
const phoneKey = (value) => value ? value.replace(/\D/g, '') : undefined;
const fail = (res, status, message, extra = {}) => res.status(status).json({ message, ...extra });

// Public projection: never includes encryptedCredential.
const USER_FIELDS = 'machine serialNumber deviceUserId name cardNumber privilege group credentialPresent credentialUpdatedAt firstSeenAt lastSeenAt status employee linkedAt ignoredAt createdAt updatedAt';

async function findMachine(req, res) {
  if (!objectId.test(req.params.machineId)) { fail(res, 404, 'Attendance machine not found.'); return null; }
  const machine = await AttendanceMachine.findById(req.params.machineId).select('_id name serialNumber isActive lastUserSyncAt trafficCapture').lean();
  if (!machine) { fail(res, 404, 'Attendance machine not found.'); return null; }
  return machine;
}

async function findMachineUser(req, res, machine) {
  if (!objectId.test(req.params.userId)) { fail(res, 404, 'Machine user not found.'); return null; }
  // encryptedCredential is select:false on the schema, so it is not loaded here.
  const user = await MachineUser.findOne({ _id: req.params.userId, machine: machine._id });
  if (!user) { fail(res, 404, 'Machine user not found.'); return null; }
  return user;
}

function publicMachineUser(user) {
  const value = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  delete value.encryptedCredential;
  return value;
}

export async function listMachineUsers(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const items = await MachineUser.find({ machine: machine._id }).select(USER_FIELDS)
    .populate('employee', 'employeeId name department isActive').sort({ status: 1, deviceUserId: 1 }).limit(2000).lean();
  const counts = { pending: 0, linked: 0, ignored: 0 };
  for (const item of items) counts[item.status] += 1;
  return res.json({
    items: items.map(publicMachineUser),
    counts,
    lastUserSyncAt: machine.lastUserSyncAt || null,
    hasReceivedUsers: Boolean(machine.lastUserSyncAt) || items.length > 0,
    credentialEncryptionConfigured: isCredentialEncryptionConfigured(),
  });
}

async function linkToEmployee({ machine, machineUser, employee, mode, actor }) {
  const [byDeviceId, byEmployee] = await Promise.all([
    AttendanceMachineMapping.findOne({ machine: machine._id, deviceUserId: machineUser.deviceUserId }).lean(),
    AttendanceMachineMapping.findOne({ machine: machine._id, employee: employee._id }).lean(),
  ]);
  if (byDeviceId && String(byDeviceId.employee) !== String(employee._id)) {
    return { error: [409, 'This device user ID is already mapped to a different employee on this machine.'] };
  }
  if (byEmployee && byEmployee.deviceUserId !== machineUser.deviceUserId) {
    return { error: [409, 'This employee is already mapped to a different device user ID on this machine. Edit the existing mapping instead.'] };
  }
  if (byDeviceId && !byDeviceId.isActive) {
    return { error: [409, 'A matching mapping exists but is inactive. Reactivate it in the machine employee setup first.'] };
  }
  let mappingCreated = false;
  if (!byDeviceId) {
    try {
      const mapping = await AttendanceMachineMapping.create({
        machine: machine._id,
        employee: employee._id,
        deviceUserId: machineUser.deviceUserId,
        ...(machineUser.cardNumber ? { cardNumber: machineUser.cardNumber } : {}),
        attendanceMode: mode,
        createdBy: actor,
      });
      mappingCreated = true;
      await recordAudit({ actor, subject: employee._id, action: 'attendance-machine.mapping-created', entityType: 'attendance-machine-mapping', entityId: String(mapping._id), metadata: { machine: String(machine._id), source: 'machine-user' } });
    } catch (error) {
      if (error?.code === 11000) return { error: [409, 'This device user ID or employee was mapped on this machine by another request. Refresh and try again.'] };
      throw error;
    }
  }
  machineUser.status = 'linked';
  machineUser.employee = employee._id;
  machineUser.linkedAt = new Date();
  machineUser.linkedBy = actor;
  machineUser.ignoredAt = null;
  machineUser.ignoredBy = null;
  await machineUser.save();
  const retry = await retryUnmappedPunchesForUser({ machineId: machine._id, deviceUserId: machineUser.deviceUserId });
  await recordAudit({ actor, subject: employee._id, action: 'machine-user.linked', entityType: 'machine-user', entityId: String(machineUser._id), metadata: { machine: String(machine._id), deviceUserId: machineUser.deviceUserId, mappingCreated, retriedPunches: retry.attempted, processedPunches: retry.processed } });
  return { mappingCreated, retry };
}

export async function linkMachineUser(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const machineUser = await findMachineUser(req, res, machine);
  if (!machineUser) return;
  const parsed = linkInput.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'Choose an employee to link.');
  if (machineUser.status === 'linked') return fail(res, 409, 'This machine user is already linked.');
  const employee = await User.findOne({ employeeId: parsed.data.employeeId, role: 'employee', isActive: true }).select('_id employeeId name').lean();
  if (!employee) return fail(res, 404, 'Choose an active employee with an employee code.');
  const result = await linkToEmployee({ machine, machineUser, employee, mode: parsed.data.attendanceMode, actor: req.user.id });
  if (result.error) return fail(res, ...result.error);
  return res.json({ item: publicMachineUser(machineUser), mappingCreated: result.mappingCreated, retry: result.retry });
}

export async function ignoreMachineUser(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const machineUser = await findMachineUser(req, res, machine);
  if (!machineUser) return;
  if (machineUser.status !== 'pending') return fail(res, 409, 'Only pending machine users can be ignored.');
  machineUser.status = 'ignored';
  machineUser.ignoredAt = new Date();
  machineUser.ignoredBy = req.user.id;
  await machineUser.save();
  await recordAudit({ actor: req.user.id, action: 'machine-user.ignored', entityType: 'machine-user', entityId: String(machineUser._id), metadata: { machine: String(machine._id), deviceUserId: machineUser.deviceUserId } });
  return res.json({ item: publicMachineUser(machineUser) });
}

async function employeeCodeFor(deviceUserId) {
  if (employeeCodePattern.test(deviceUserId) && !await User.exists({ employeeId: deviceUserId })) {
    await advanceEmployeeCodeCounter(deviceUserId);
    return { employeeId: deviceUserId, source: 'device-user-id' };
  }
  return { employeeId: await allocateNextEmployeeCode(), source: 'generated' };
}

// Creates an HRMS employee from a machine user, then links it. The login password is
// a random temporary password (as in normal employee creation) and is never derived
// from any machine credential.
export async function createEmployeeFromMachineUser(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const machineUser = await findMachineUser(req, res, machine);
  if (!machineUser) return;
  if (machineUser.status === 'linked') return fail(res, 409, 'This machine user is already linked.');
  const parsed = createEmployeeInput.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'Provide email, role, department, designation and joining date.');
  const name = parsed.data.name || machineUser.name;
  if (!name || name.length < 2) return fail(res, 400, 'Provide the employee name.');
  const email = parsed.data.email.toLowerCase();
  if (await User.exists({ email })) return fail(res, 409, 'An account with this email already exists');
  const normalizedPhone = phoneKey(parsed.data.phone);
  if (normalizedPhone && await User.exists({ phoneKey: normalizedPhone })) return fail(res, 409, 'An account with this phone number already exists');
  const conflictingMapping = await AttendanceMachineMapping.exists({ machine: machine._id, deviceUserId: machineUser.deviceUserId });
  if (conflictingMapping) return fail(res, 409, 'This device user ID is already mapped on this machine. Link the existing employee instead.');

  const temporaryPassword = randomBytes(18).toString('base64url');
  let user;
  for (let attempt = 0; attempt < 5 && !user; attempt += 1) {
    const code = attempt === 0 ? await employeeCodeFor(machineUser.deviceUserId) : { employeeId: await allocateNextEmployeeCode(), source: 'generated' };
    try {
      user = await User.create({
        name,
        email,
        ...(parsed.data.phone ? { phone: parsed.data.phone, phoneKey: normalizedPhone } : {}),
        department: parsed.data.department,
        designation: parsed.data.designation,
        joiningDate: parsed.data.joiningDate,
        role: parsed.data.role,
        employeeId: code.employeeId,
        password: await bcrypt.hash(temporaryPassword, 12),
        mustChangePassword: true,
      });
      await recordAudit({ actor: req.user.id, subject: user.id, action: 'employee.created', entityType: 'user', entityId: String(user.id), metadata: { role: user.role, source: 'machine-user', machineUser: String(machineUser._id), employeeCodeSource: code.source } });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      if (error.keyPattern?.email) return fail(res, 409, 'An account with this email already exists');
      if (error.keyPattern?.phoneKey) return fail(res, 409, 'An account with this phone number already exists');
      if (!(error.keyPattern?.employeeId || Object.hasOwn(error.keyValue || {}, 'employeeId'))) throw error;
    }
  }
  if (!user) return fail(res, 503, 'Could not allocate a unique employee ID; retry the request');
  const employee = { _id: user._id, employeeId: user.employeeId, name: user.name };
  if (user.role !== 'employee') {
    // HR accounts are not attendance-mapped automatically; keep the machine user pending.
    return res.status(201).json({ user: publicUser(user), temporaryPassword, item: publicMachineUser(machineUser), linked: false });
  }
  const result = await linkToEmployee({ machine, machineUser, employee, mode: parsed.data.attendanceMode, actor: req.user.id });
  if (result.error) return res.status(201).json({ user: publicUser(user), temporaryPassword, item: publicMachineUser(machineUser), linked: false, linkError: result.error[1] });
  return res.status(201).json({ user: publicUser(user), temporaryPassword, item: publicMachineUser(machineUser), linked: true, retry: result.retry });
}

export async function revealMachineUserCredential(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  if (!objectId.test(req.params.userId)) return fail(res, 404, 'Machine user not found.');
  const parsed = revealInput.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'Provide a reason for viewing this machine credential.');
  const machineUser = await MachineUser.findOne({ _id: req.params.userId, machine: machine._id }).select('+encryptedCredential serialNumber deviceUserId credentialPresent').lean();
  if (!machineUser) return fail(res, 404, 'Machine user not found.');
  if (!machineUser.credentialPresent || !machineUser.encryptedCredential) return fail(res, 404, 'No machine credential has been received for this user.');
  let credential;
  try {
    credential = decryptMachineCredential(machineUser.encryptedCredential, { serialNumber: machineUser.serialNumber, deviceUserId: machineUser.deviceUserId });
  } catch (error) {
    await recordAudit({ actor: req.user.id, action: 'machine-user.credential-revealed', entityType: 'machine-user', entityId: String(machineUser._id), outcome: 'failure', reasonCode: error instanceof CredentialEncryptionUnavailableError ? 'encryption-not-configured' : 'decryption-failed', metadata: { machine: String(machine._id), reason: parsed.data.reason } });
    return fail(res, 503, 'The machine credential cannot be decrypted with the current configuration.');
  }
  await recordAudit({ actor: req.user.id, action: 'machine-user.credential-revealed', entityType: 'machine-user', entityId: String(machineUser._id), metadata: { machine: String(machine._id), deviceUserId: machineUser.deviceUserId, reason: parsed.data.reason } });
  res.set('Cache-Control', 'no-store');
  return res.json({ credential });
}

export async function refreshMachineUsers(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  if (!machine.isActive) return fail(res, 409, 'Activate the machine before requesting its users.');
  try {
    const command = await queueDeviceCommand({ machine, kind: 'query-users', createdBy: req.user.id });
    await recordAudit({ actor: req.user.id, action: 'attendance-machine.command-queued', entityType: 'device-command', entityId: String(command._id), metadata: { machine: String(machine._id), kind: 'query-users', commandId: command.commandId } });
    return res.status(202).json({ command: command.toObject() });
  } catch (error) {
    if (error instanceof PendingCommandExistsError) return fail(res, 409, error.message, { command: error.command });
    throw error;
  }
}

export async function listMachineCommands(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  await expireStaleCommands(machine._id);
  const items = await DeviceCommand.find({ machine: machine._id }).select('-pendingKey').sort({ createdAt: -1 }).limit(20).lean();
  return res.json({ items });
}

export async function getTrafficCapture(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const items = await MachineTrafficCapture.find({ machine: machine._id }).sort({ receivedAt: -1 }).limit(CAPTURE_MAX_REQUESTS).lean();
  return res.json({ capture: effectiveCaptureState(machine.trafficCapture), items });
}

export async function setTrafficCapture(req, res) {
  const machine = await findMachine(req, res);
  if (!machine) return;
  const parsed = captureInput.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'Choose whether traffic capture is enabled.');
  const now = new Date();
  const update = parsed.data.enabled
    ? { 'trafficCapture.enabled': true, 'trafficCapture.startedAt': now, 'trafficCapture.expiresAt': new Date(now.getTime() + CAPTURE_DURATION_MS), 'trafficCapture.requestCount': 0, 'trafficCapture.maxRequests': CAPTURE_MAX_REQUESTS, 'trafficCapture.startedBy': req.user.id, 'trafficCapture.stoppedAt': null, 'trafficCapture.stopReason': '' }
    : { 'trafficCapture.enabled': false, 'trafficCapture.stoppedAt': now, 'trafficCapture.stopReason': 'manual' };
  const updated = await AttendanceMachine.findByIdAndUpdate(machine._id, { $set: update }, { new: true }).select('trafficCapture').lean();
  await recordAudit({ actor: req.user.id, action: parsed.data.enabled ? 'attendance-machine.capture-enabled' : 'attendance-machine.capture-disabled', entityType: 'attendance-machine', entityId: String(machine._id) });
  return res.json({ capture: effectiveCaptureState(updated.trafficCapture, now) });
}
