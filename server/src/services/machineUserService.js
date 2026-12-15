import AttendanceMachine from '../models/AttendanceMachine.js';
import AttendanceMachineMapping from '../models/AttendanceMachineMapping.js';
import MachineUser from '../models/MachineUser.js';
import RawPunchEvent from '../models/RawPunchEvent.js';
import { CredentialEncryptionUnavailableError, encryptMachineCredential } from './machineCredentialCrypto.js';
import { retryStoredPunch } from './zktecoPushService.js';

// Stores user records reported by a machine. Idempotent per serial number + device
// user ID. Never creates employees or accounts. Missing fields never overwrite stored
// values, and a credential is replaced only by a new non-empty credential.
export async function upsertMachineUsers({ machine, users, now = new Date() }) {
  const result = { received: users.length, created: 0, updated: 0, credentialsStored: 0, credentialsRejected: 0 };
  for (const user of users) {
    const set = { machine: machine._id, lastSeenAt: now };
    if (user.name) set.name = user.name;
    if (user.cardNumber) set.cardNumber = user.cardNumber;
    if (Number.isInteger(user.privilege)) set.privilege = user.privilege;
    if (user.group) set.group = user.group;
    if (user.credential) {
      try {
        set.encryptedCredential = encryptMachineCredential(user.credential, { serialNumber: machine.serialNumber, deviceUserId: user.deviceUserId });
        set.credentialPresent = true;
        set.credentialUpdatedAt = now;
        result.credentialsStored += 1;
      } catch (error) {
        if (!(error instanceof CredentialEncryptionUnavailableError)) throw error;
        result.credentialsRejected += 1;
      }
    }
    const filter = { serialNumber: machine.serialNumber, deviceUserId: user.deviceUserId };
    const existing = await MachineUser.exists(filter);
    if (existing) {
      await MachineUser.updateOne(filter, { $set: set });
      result.updated += 1;
      continue;
    }
    const mapping = await AttendanceMachineMapping.findOne({ machine: machine._id, deviceUserId: user.deviceUserId, isActive: true }).select('employee').lean();
    try {
      await MachineUser.create({
        ...filter,
        ...set,
        firstSeenAt: now,
        status: mapping ? 'linked' : 'pending',
        employee: mapping?.employee || null,
        linkedAt: mapping ? now : null,
      });
      result.created += 1;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      // A concurrent upload created the record first; apply this upload as an update.
      await MachineUser.updateOne(filter, { $set: set });
      result.updated += 1;
    }
  }
  if (result.credentialsRejected) {
    console.warn(JSON.stringify({ event: 'machine-user.credential_rejected', serialNumber: machine.serialNumber, count: result.credentialsRejected, reason: 'encryption-not-configured' }));
  }
  await AttendanceMachine.updateOne({ _id: machine._id }, { $set: { lastUserSyncAt: now } });
  return result;
}

// Retries this machine user's unmapped punches in original device-time order.
// Original raw punch records are kept; each retry updates only its processing status.
export async function retryUnmappedPunchesForUser({ machineId, deviceUserId }) {
  const events = await RawPunchEvent.find({ machine: machineId, deviceUserId, status: 'unmapped', dismissedAt: null })
    .sort({ deviceTime: 1 }).select('_id').limit(500).lean();
  const summary = { attempted: events.length, processed: 0, unmapped: 0, rejected: 0, error: 0 };
  for (const event of events) {
    const { status } = await retryStoredPunch(event._id);
    if (Object.hasOwn(summary, status)) summary[status] += 1;
  }
  return summary;
}
