import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  payroll: { type: mongoose.Schema.Types.ObjectId, ref: 'Payroll', required: true, index: true },
  reversalOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollReversal' },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  month: { type: String, required: true },
  revision: { type: Number, required: true },
  action: { type: String, enum: ['recalculated', 'reversed'], required: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ payroll: 1, revision: 1 }, { unique: true });
schema.index({ reversalOperation: 1 }, { unique: true, sparse: true });
export default mongoose.model('PayrollRevision', schema);
