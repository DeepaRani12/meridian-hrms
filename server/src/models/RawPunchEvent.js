import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceMachine', required: true, immutable: true },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80, immutable: true },
  deviceUserId: { type: String, required: true, trim: true, maxlength: 80, immutable: true },
  deviceTime: { type: Date, required: true, immutable: true },
  serverTime: { type: Date, required: true, immutable: true },
  verifyType: { type: String, enum: ['face', 'card', 'pin', 'other'], required: true, immutable: true },
  rawLine: { type: String, maxlength: 2048, default: '', immutable: true },
  status: { type: String, enum: ['processed', 'unmapped', 'duplicate', 'rejected', 'error'], required: true, default: 'error' },
  reason: { type: String, maxlength: 300, default: '' },
  clockDrift: { type: Boolean, required: true, default: false, immutable: true },
  clockDriftMs: { type: Number, required: true, default: 0, immutable: true },
  lowConfidence: { type: Boolean, required: true, default: false, immutable: true },
  attendance: { type: mongoose.Schema.Types.ObjectId, ref: 'Attendance', default: null },
  dismissedAt: { type: Date, default: null },
  dismissedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

schema.index({ serialNumber: 1, deviceUserId: 1, deviceTime: 1 }, { unique: true });
schema.index({ status: 1, dismissedAt: 1, serverTime: -1 });
schema.index({ machine: 1, deviceTime: -1 });
schema.index({ machine: 1, status: 1, dismissedAt: 1, serverTime: 1 });
schema.index({ serialNumber: 1, serverTime: -1 });

export default mongoose.model('RawPunchEvent', schema);
