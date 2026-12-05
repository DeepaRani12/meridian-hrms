import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  action: { type: String, required: true, maxlength: 100 },
  outcome: { type: String, enum: ['success', 'failure'], default: 'success' },
  entityType: { type: String, required: true, maxlength: 80 },
  entityId: { type: String, maxlength: 128 },
  idempotencyKey: { type: String, unique: true, sparse: true },
  reasonCode: { type: String, maxlength: 100 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, versionKey: false });

schema.index({ createdAt: -1 });
schema.index({ subject: 1, createdAt: -1 });
export default mongoose.model('AuditEvent', schema);
