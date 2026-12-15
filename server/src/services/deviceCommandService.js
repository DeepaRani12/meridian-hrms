import DeviceCommand, { DEVICE_COMMAND_KINDS, DeviceCommandCounter } from '../models/DeviceCommand.js';

export const SENT_COMMAND_TIMEOUT_MS = 10 * 60 * 1000;
const REPLY_LIMIT = 500;

async function nextCommandId() {
  const counter = await DeviceCommandCounter.findOneAndUpdate(
    { _id: 'device-command' },
    { $inc: { value: 1 } },
    { new: true, upsert: true },
  );
  return counter.value;
}

// Marks commands that were delivered but never acknowledged as failed so they do not
// block new requests forever.
export async function expireStaleCommands(machineId, now = new Date()) {
  await DeviceCommand.updateMany(
    { machine: machineId, status: 'sent', sentAt: { $lte: new Date(now.getTime() - SENT_COMMAND_TIMEOUT_MS) } },
    { $set: { status: 'failed', failedAt: now, failureReason: 'The machine did not acknowledge the command in time.' }, $unset: { pendingKey: 1 } },
  );
}

export class PendingCommandExistsError extends Error {
  constructor(command) {
    super('A user refresh is already pending for this machine.');
    this.name = 'PendingCommandExistsError';
    this.command = command;
  }
}

// Only called from authenticated Admin API handlers. The command text comes from the
// fixed whitelist, never from request or device data.
export async function queueDeviceCommand({ machine, kind, createdBy, now = new Date() }) {
  const commandText = DEVICE_COMMAND_KINDS[kind];
  if (!commandText) throw new TypeError('Unsupported device command.');
  await expireStaleCommands(machine._id, now);
  const pendingKey = `${machine._id}:${kind}`;
  const pending = await DeviceCommand.findOne({ pendingKey }).lean();
  if (pending) throw new PendingCommandExistsError(pending);
  try {
    return await DeviceCommand.create({
      machine: machine._id,
      serialNumber: machine.serialNumber,
      commandId: await nextCommandId(),
      kind,
      commandText,
      status: 'queued',
      pendingKey,
      createdBy,
    });
  } catch (error) {
    if (error?.code === 11000 && error.keyPattern?.pendingKey) throw new PendingCommandExistsError(await DeviceCommand.findOne({ pendingKey }).lean());
    throw error;
  }
}

// Delivers queued commands to the polling device, oldest first, one per poll.
export async function takeNextCommand(machine, now = new Date()) {
  await expireStaleCommands(machine._id, now);
  const command = await DeviceCommand.findOneAndUpdate(
    { machine: machine._id, status: 'queued' },
    { $set: { status: 'sent', sentAt: now } },
    { sort: { createdAt: 1, commandId: 1 }, new: true },
  ).lean();
  return command ? `C:${command.commandId}:${command.commandText}\n` : null;
}

function sanitizeReply(line) {
  return line.replace(/\b(Passwd|Password|Pwd)=[^&\t\r\n]*/gi, '$1=[REDACTED]').replace(/[^\x20-\x7E]/g, '').slice(0, REPLY_LIMIT);
}

// Parses devicecmd results ("ID=12&Return=0&CMD=DATA", one per line) and updates only
// commands that were sent to this machine. Device data never creates commands.
export function parseCommandReplies(body) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : '';
  return text.split(/\r?\n/).filter(Boolean).slice(0, 100).map((line) => {
    const params = new URLSearchParams(line.trim());
    const id = params.get('ID');
    const returnCode = params.get('Return');
    return {
      commandId: id && /^\d{1,12}$/.test(id) ? Number(id) : null,
      returnCode: returnCode && /^-?\d{1,6}$/.test(returnCode) ? Number(returnCode) : null,
      reply: sanitizeReply(line),
    };
  }).filter((item) => item.commandId !== null);
}

export async function recordCommandReplies(machine, body, now = new Date()) {
  const replies = parseCommandReplies(body);
  let updated = 0;
  for (const reply of replies) {
    const failed = reply.returnCode === null || reply.returnCode < 0;
    const result = await DeviceCommand.updateOne(
      { machine: machine._id, commandId: reply.commandId, status: { $in: ['sent', 'queued'] } },
      {
        $set: failed
          ? { status: 'failed', failedAt: now, returnCode: reply.returnCode, reply: reply.reply, failureReason: 'The machine reported an error for this command.' }
          : { status: 'acknowledged', acknowledgedAt: now, returnCode: reply.returnCode, reply: reply.reply },
        $unset: { pendingKey: 1 },
      },
    );
    updated += result.modifiedCount || 0;
  }
  return { received: replies.length, updated };
}
