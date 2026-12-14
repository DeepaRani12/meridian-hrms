import AttendanceMachine from '../models/AttendanceMachine.js';
import AttendanceMachineMapping from '../models/AttendanceMachineMapping.js';
import RawPunchEvent from '../models/RawPunchEvent.js';
import { recordAttendancePunch } from './attendanceService.js';

const publicReason = (error) => error?.status && typeof error.message === 'string'
  ? error.message.slice(0, 300)
  : 'Attendance processing failed. Retry or dismiss this event.';

async function updateEvent(eventId, updates) {
  await RawPunchEvent.updateOne({ _id: eventId }, { $set: updates });
}

function findMachineById(machineId) {
  let query = AttendanceMachine.findOne({ _id: machineId, isActive: true });
  if (query?.populate) query = query.populate('workLocation', 'type isActive');
  if (query?.lean) query = query.lean();
  return query;
}

function findMapping(machineId, deviceUserId) {
  let query = AttendanceMachineMapping.findOne({ machine: machineId, deviceUserId, isActive: true });
  if (query?.populate) query = query.populate('employee', '_id isActive role');
  if (query?.lean) query = query.lean();
  return query;
}

async function processStoredEvent(event, machine, parsedPunch) {
  if (!parsedPunch.action) {
    await updateEvent(event._id, { status: 'rejected', reason: 'Punch status is not a supported check-in or check-out action.' });
    return 'rejected';
  }
  const mapping = await findMapping(machine._id, event.deviceUserId);
  if (!mapping) {
    await updateEvent(event._id, { status: 'unmapped', reason: 'No active employee mapping exists for this device user ID.' });
    return 'unmapped';
  }
  if (mapping.attendanceMode === 'onsite_phone') {
    await updateEvent(event._id, { status: 'rejected', reason: 'This employee mapping is restricted to on-site phone attendance.' });
    return 'rejected';
  }
  if (!mapping.employee || mapping.employee.isActive !== true || mapping.employee.role !== 'employee') {
    await updateEvent(event._id, { status: 'rejected', reason: 'The mapped account is inactive or is not an employee.' });
    return 'rejected';
  }
  if (!machine.workLocation || (typeof machine.workLocation === 'object' && machine.workLocation.isActive !== true)) {
    await updateEvent(event._id, { status: 'rejected', reason: 'The registered work location is inactive or unavailable.' });
    return 'rejected';
  }
  try {
    const result = await recordAttendancePunch({
      employee: mapping.employee._id,
      date: parsedPunch.localDate,
      action: parsedPunch.action,
      method: 'device',
      now: event.deviceTime,
      location: {
        type: machine.workLocation?.type || 'office',
        source: 'attendance-machine',
        workLocation: String(machine.workLocation?._id || machine.workLocation),
        machine: String(machine._id),
        serialNumber: machine.serialNumber,
        timeZone: machine.timeZone,
      },
    });
    await updateEvent(event._id, { status: 'processed', reason: '', attendance: result.attendance._id || result.attendance.id });
    await AttendanceMachine.updateOne({ _id: machine._id }, { $max: { lastPunchAt: event.deviceTime } });
    return 'processed';
  } catch (error) {
    const status = error?.status === 409 || error?.status === 429 ? 'rejected' : 'error';
    await updateEvent(event._id, { status, reason: publicReason(error) });
    return status;
  }
}

export async function storeAndProcessPunch({ machine, punch, serverTime = new Date() }) {
  const clockDriftMs = Math.abs(serverTime.getTime() - punch.deviceTime.getTime());
  let event;
  try {
    event = await RawPunchEvent.create({
      machine: machine._id,
      serialNumber: machine.serialNumber,
      deviceUserId: punch.deviceUserId,
      deviceTime: punch.deviceTime,
      serverTime,
      verifyType: punch.verifyType,
      rawLine: punch.rawLine,
      status: 'error',
      reason: 'Processing has not completed.',
      clockDrift: clockDriftMs > 5 * 60_000,
      clockDriftMs,
      lowConfidence: punch.verifyType === 'pin',
    });
  } catch (error) {
    if (error?.code === 11000) {
      await RawPunchEvent.updateOne(
        { serialNumber: machine.serialNumber, deviceUserId: punch.deviceUserId, deviceTime: punch.deviceTime, status: 'processed' },
        { $set: { status: 'duplicate', reason: 'Repeated device delivery ignored; original attendance link retained.' } },
      );
      return 'duplicate';
    }
    throw error;
  }
  return processStoredEvent(event, machine, punch);
}

export async function storeRejectedPunch({ machine, punch, serverTime = new Date() }) {
  if (!punch.deviceUserId || !punch.deviceTime) return false;
  const clockDriftMs = Math.abs(serverTime.getTime() - punch.deviceTime.getTime());
  try {
    await RawPunchEvent.create({
      machine: machine._id,
      serialNumber: machine.serialNumber,
      deviceUserId: punch.deviceUserId,
      deviceTime: punch.deviceTime,
      serverTime,
      verifyType: 'other',
      rawLine: punch.rawLine || '',
      status: 'rejected',
      reason: punch.reason,
      clockDrift: clockDriftMs > 5 * 60_000,
      clockDriftMs,
      lowConfidence: false,
    });
    return true;
  } catch (error) {
    if (error?.code === 11000) return false;
    throw error;
  }
}

export async function retryStoredPunch(eventId) {
  let query = RawPunchEvent.findOne({ _id: eventId, status: { $in: ['unmapped', 'rejected', 'error'] }, dismissedAt: null });
  if (query?.lean) query = query.lean();
  const event = await query;
  if (!event) return { status: 'not-found' };
  const machine = await findMachineById(event.machine);
  if (!machine) {
    await updateEvent(event._id, { status: 'error', reason: 'The registered machine is inactive or no longer available.' });
    return { status: 'error' };
  }
  const punch = {
    deviceUserId: event.deviceUserId,
    deviceTime: event.deviceTime,
    localDate: new Intl.DateTimeFormat('en-CA', { timeZone: machine.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(event.deviceTime),
    action: event.rawLine.split('\t')[2] === '0' ? 'check-in' : event.rawLine.split('\t')[2] === '1' ? 'check-out' : null,
    verifyType: event.verifyType,
  };
  await updateEvent(event._id, { dismissedAt: null, dismissedBy: null, status: 'error', reason: 'Retry in progress.' });
  const status = await processStoredEvent(event, machine, punch);
  return { status };
}

export async function dismissStoredPunch(eventId, userId) {
  const result = await RawPunchEvent.updateOne(
    { _id: eventId, status: { $in: ['unmapped', 'rejected', 'error'] }, dismissedAt: null },
    { $set: { dismissedAt: new Date(), dismissedBy: userId } },
  );
  return result.modifiedCount === 1;
}
