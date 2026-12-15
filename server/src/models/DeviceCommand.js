import mongoose from 'mongoose';

// Commands queued for a biometric machine by an authenticated Admin API request and
// delivered through GET /iclock/getrequest. Only whitelisted command kinds exist;
// command text is never derived from device payloads.
export const DEVICE_COMMAND_KINDS = {
  // Requests the device to upload its user list (USER records). Compatibility with the
  // ZAM180 / Push Service 3.0.6S must be confirmed on the real device.
  'query-users': 'DATA QUERY USERINFO',
};

const schema = new mongoose.Schema({
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceMachine', required: true },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
  commandId: { type: Number, required: true, unique: true, min: 1 },
  kind: { type: String, enum: Object.keys(DEVICE_COMMAND_KINDS), required: true },
  commandText: { type: String, required: true, maxlength: 200 },
  status: { type: String, enum: ['queued', 'sent', 'acknowledged', 'failed'], default: 'queued' },
  // Set only while queued/sent so a unique index prevents duplicate pending commands.
  pendingKey: { type: String, default: undefined },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  sentAt: { type: Date, default: null },
  acknowledgedAt: { type: Date, default: null },
  failedAt: { type: Date, default: null },
  returnCode: { type: Number, default: null },
  failureReason: { type: String, maxlength: 300, default: '' },
  reply: { type: String, maxlength: 500, default: '' },
}, { timestamps: true });

schema.index({ pendingKey: 1 }, { unique: true, sparse: true });
schema.index({ machine: 1, status: 1, createdAt: 1 });

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true, min: 0 },
}, { versionKey: false });

export const DeviceCommandCounter = mongoose.model('DeviceCommandCounter', counterSchema);
export default mongoose.model('DeviceCommand', schema);
