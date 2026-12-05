import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  leaveTypeCode: { type: String, required: true, lowercase: true, trim: true },
  year: { type: Number, required: true },
  period: { type: String, required: true },
  action: { type: String, enum: ['accrual', 'usage', 'cancellation', 'adjustment', 'lwp', 'carry_forward'], required: true },
  days: { type: Number, required: true },
  balanceAfter: { type: Number, min: 0 },
  reference: { type: mongoose.Schema.Types.ObjectId },
  idempotencyKey: { type: String, required: true, unique: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ employee: 1, leaveTypeCode: 1, year: 1, createdAt: -1 });
export default mongoose.model('LeaveLedger', schema);
