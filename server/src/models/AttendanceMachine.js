import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80, unique: true },
  workLocation: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation', required: true },
  timeZone: { type: String, required: true, trim: true, maxlength: 100 },
  modelNote: { type: String, trim: true, maxlength: 1000, default: '' },
  isActive: { type: Boolean, default: true },
  lastSeenAt: { type: Date },
  lastPunchAt: { type: Date },
  lastUserSyncAt: { type: Date, default: null },
  trafficCapture: {
    enabled: { type: Boolean, default: false },
    startedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    requestCount: { type: Number, default: 0, min: 0 },
    maxRequests: { type: Number, default: 100, min: 1 },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    stoppedAt: { type: Date, default: null },
    stopReason: { type: String, enum: ['', 'manual', 'time-limit', 'request-limit'], default: '' },
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ workLocation: 1, isActive: 1 });
export default mongoose.model('AttendanceMachine', schema);
