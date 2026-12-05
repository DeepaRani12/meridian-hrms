import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  payroll: { type: mongoose.Schema.Types.ObjectId, ref: 'Payroll', required: true, unique: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  month: { type: String, required: true, index: true },
  revision: { type: Number, required: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  status: { type: String, enum: ['pending', 'completed'], default: 'pending', index: true },
  step: { type: Number, enum: [0, 1, 2, 3, 4, 5, 6], default: 0 },
  requestedAt: { type: Date, required: true, default: Date.now },
  completedAt: Date,
}, { timestamps: true });

schema.index({ month: 1, status: 1 });
export default mongoose.model('PayrollReversal', schema);
