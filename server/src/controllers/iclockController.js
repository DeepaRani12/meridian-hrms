import AttendanceMachine from '../models/AttendanceMachine.js';
import RawPunchEvent from '../models/RawPunchEvent.js';
import { recordAudit } from '../services/auditService.js';
import { dismissStoredPunch, retryStoredPunch, storeAndProcessPunch, storeRejectedPunch } from '../services/zktecoPushService.js';
import { parseZkAttlog } from '../services/zktecoPushParser.js';
import { parseZkUserUpload } from '../services/zktecoUserParser.js';
import { upsertMachineUsers } from '../services/machineUserService.js';
import { recordCommandReplies, takeNextCommand } from '../services/deviceCommandService.js';

const serialPattern = /^[A-Za-z0-9._-]{1,80}$/;
const objectIdPattern = /^[a-f\d]{24}$/i;
const allowedQueryKey = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

function querySerial(req) {
  const entries = Object.entries(req.query || {}).filter(([key]) => key.toLowerCase() === 'sn');
  return entries.length === 1 && typeof entries[0][1] === 'string' ? entries[0][1].trim() : '';
}

function validateQuery(req) {
  const entries = Object.entries(req.query || {});
  if (entries.length > 12) return false;
  for (const [key, value] of entries) {
    if (!allowedQueryKey.test(key) || typeof value !== 'string' || value.length > 128 || !/^[\x20-\x7E]*$/.test(value)) return false;
  }
  return entries.filter(([key]) => key.toLowerCase() === 'sn').length === 1;
}

function safeSerial(value) {
  return String(value || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80).toUpperCase();
}

function logRejectedAttempt(req, serial, reason) {
  console.warn(JSON.stringify({ event: 'iclock.request_rejected', serialNumber: safeSerial(serial), ip: req.ip, reason }));
}

function machineQuery(serialNumber) {
  let query = AttendanceMachine.findOne({ serialNumber });
  if (query?.populate) query = query.populate('workLocation', 'type isActive');
  if (query?.lean) query = query.lean();
  return query;
}

async function activeMachine(req, res) {
  const serial = querySerial(req);
  if (!validateQuery(req) || !serialPattern.test(serial)) {
    logRejectedAttempt(req, serial, 'invalid-or-missing-serial');
    res.status(400).type('text/plain').send('Invalid device request');
    return null;
  }
  const machine = await machineQuery(serial.toUpperCase());
  if (!machine || machine.isActive !== true) {
    logRejectedAttempt(req, serial, machine ? 'inactive-serial' : 'unknown-serial');
    res.status(403).type('text/plain').send('Device not registered');
    return null;
  }
  return machine;
}

function respondOk(res) {
  return res.status(200).type('text/plain').send('OK');
}

export async function handshake(req, res) {
  const machine = await activeMachine(req, res);
  if (!machine) return;
  const now = new Date();
  const updated = await AttendanceMachine.findOneAndUpdate(
    { _id: machine._id, isActive: true },
    { $set: { lastSeenAt: now } },
    { new: true },
  );
  if (!updated) {
    logRejectedAttempt(req, machine.serialNumber, 'inactive-serial');
    return res.status(403).type('text/plain').send('Device not registered');
  }
  return respondOk(res);
}

export async function getRequest(req, res) {
  const machine = await activeMachine(req, res);
  if (!machine) return;
  const command = await takeNextCommand(machine);
  if (command) return res.status(200).type('text/plain').send(command);
  return respondOk(res);
}

export async function deviceCommand(req, res) {
  const machine = await activeMachine(req, res);
  if (!machine) return;
  if (req.method === 'POST' && Buffer.isBuffer(req.body) && req.body.length > 0) {
    await recordCommandReplies(machine, req.body);
  }
  return respondOk(res);
}

const USER_TABLES = new Set(['OPERLOG', 'USERINFO']);

async function receiveUserUpload(req, res, machine, table) {
  let parsed;
  try {
    parsed = parseZkUserUpload(req.body);
  } catch (error) {
    logRejectedAttempt(req, machine.serialNumber, error instanceof Error ? error.message : 'invalid-user-payload');
    return res.status(400).type('text/plain').send('Invalid user payload');
  }
  const stored = parsed.users.length ? await upsertMachineUsers({ machine, users: parsed.users }) : null;
  console.log(JSON.stringify({
    event: 'iclock.user_upload',
    serialNumber: safeSerial(machine.serialNumber),
    table,
    users: parsed.counts.users,
    templatesDiscarded: parsed.counts.templatesDiscarded,
    ignored: parsed.counts.ignored,
    invalid: parsed.counts.invalid,
    created: stored?.created || 0,
    updated: stored?.updated || 0,
    credentialsStored: stored?.credentialsStored || 0,
    credentialsRejected: stored?.credentialsRejected || 0,
  }));
  return respondOk(res);
}

export async function receiveAttlog(req, res) {
  const machine = await activeMachine(req, res);
  if (!machine) return;
  const table = String(req.query.table || '').toUpperCase();
  if (USER_TABLES.has(table)) return receiveUserUpload(req, res, machine, table);
  if (table !== 'ATTLOG') {
    logRejectedAttempt(req, machine.serialNumber, 'unsupported-table');
    return res.status(400).type('text/plain').send('Unsupported table');
  }
  let parsed;
  try {
    parsed = parseZkAttlog(req.body, machine.timeZone);
  } catch (error) {
    logRejectedAttempt(req, machine.serialNumber, error instanceof Error ? error.message : 'invalid-payload');
    return res.status(400).type('text/plain').send('Invalid attendance payload');
  }
  const serverTime = new Date();
  const batch = [
    ...parsed.rows.map((punch) => ({ kind: 'punch', punch })),
    ...parsed.rejected.map((punch) => ({ kind: 'rejected', punch })),
  ].sort((a, b) => {
    const timeA = a.punch.deviceTime?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const timeB = b.punch.deviceTime?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return timeA - timeB;
  });
  for (const item of batch) {
    if (item.kind === 'rejected') {
      if (item.punch.deviceTime && item.punch.deviceUserId) {
        await storeRejectedPunch({ machine, punch: item.punch, serverTime });
      } else {
        logRejectedAttempt(req, machine.serialNumber, `invalid-attendance-line-${item.punch.lineNumber}`);
      }
      continue;
    }
    const result = await storeAndProcessPunch({ machine, punch: item.punch, serverTime });
    if (result === 'duplicate') logRejectedAttempt(req, machine.serialNumber, 'duplicate-attendance-event');
  }
  return respondOk(res);
}

function pageLimit(value, fallback = 30) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d{1,3}$/.test(value)) return null;
  const limit = Number(value);
  return limit >= 1 && limit <= 100 ? limit : null;
}

export async function listMachinePunches(req, res) {
  if (!objectIdPattern.test(req.params.machineId)) return res.status(404).json({ message: 'Attendance machine not found.' });
  const limit = pageLimit(req.query.limit);
  if (!limit) return res.status(400).json({ message: 'Limit must be between 1 and 100.' });
  const machine = await AttendanceMachine.findById(req.params.machineId).select('_id');
  if (!machine) return res.status(404).json({ message: 'Attendance machine not found.' });
  const items = await RawPunchEvent.find({ machine: machine.id })
    .sort({ serverTime: -1 }).limit(limit).select('-rawLine')
    .populate('attendance', '_id date checkIn checkOut').lean();
  return res.json({ items });
}

export async function listPunchReview(req, res) {
  const limit = pageLimit(req.query.limit);
  if (!limit) return res.status(400).json({ message: 'Limit must be between 1 and 100.' });
  const filter = { status: { $in: ['unmapped', 'rejected', 'error'] }, dismissedAt: null };
  if (req.query.location) {
    if (!objectIdPattern.test(String(req.query.location))) return res.status(400).json({ message: 'Location filter must be a valid location ID.' });
    const machineIds = await AttendanceMachine.find({ workLocation: req.query.location }).distinct('_id');
    filter.machine = { $in: machineIds };
  }
  const items = await RawPunchEvent.find(filter)
    .sort({ serverTime: 1 }).limit(limit).select('-rawLine')
    .populate({ path: 'machine', select: 'name serialNumber workLocation', populate: { path: 'workLocation', select: 'name' } }).lean();
  return res.json({ items });
}

export async function retryPunch(req, res) {
  if (!objectIdPattern.test(req.params.eventId)) return res.status(404).json({ message: 'Punch event not found.' });
  const result = await retryStoredPunch(req.params.eventId);
  if (result.status === 'not-found') return res.status(404).json({ message: 'Punch event is no longer available for review.' });
  await recordAudit({ actor: req.user.id, action: 'attendance-machine.punch-retried', entityType: 'raw-punch-event', entityId: req.params.eventId, metadata: { result: result.status } });
  return res.json({ status: result.status });
}

export async function dismissPunch(req, res) {
  if (!objectIdPattern.test(req.params.eventId)) return res.status(404).json({ message: 'Punch event not found.' });
  const dismissed = await dismissStoredPunch(req.params.eventId, req.user.id);
  if (!dismissed) return res.status(404).json({ message: 'Punch event is no longer available for review.' });
  await recordAudit({ actor: req.user.id, action: 'attendance-machine.punch-dismissed', entityType: 'raw-punch-event', entityId: req.params.eventId });
  return res.json({ status: 'dismissed' });
}
