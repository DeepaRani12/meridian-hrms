import mongoose from 'mongoose';

// Sanitized diagnostic metadata for /iclock/* requests, recorded only while an Admin
// has enabled traffic capture for the machine. Bodies are previewed after removing
// credentials and biometric template records. Records expire after 30 days.
const schema = new mongoose.Schema({
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceMachine', required: true },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
  receivedAt: { type: Date, required: true },
  method: { type: String, required: true, maxlength: 10 },
  path: { type: String, required: true, maxlength: 80 },
  query: {
    table: { type: String, maxlength: 40, default: '' },
    options: { type: String, maxlength: 80, default: '' },
    SN: { type: String, maxlength: 80, default: '' },
  },
  contentLength: { type: Number, min: 0, default: 0 },
  bodyPreview: { type: String, maxlength: 2048, default: '' },
  responseStatus: { type: Number, default: null },
}, { versionKey: false });

schema.index({ machine: 1, receivedAt: -1 });
schema.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.model('MachineTrafficCapture', schema);
