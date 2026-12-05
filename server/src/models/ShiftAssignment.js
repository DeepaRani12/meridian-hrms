import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  shift: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkShift', required: true },
  effectiveFrom: { type: String, required: true },
  effectiveTo: { type: String, default: null },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ employee: 1, effectiveFrom: -1 });
schema.index({ employee: 1 }, { unique: true, partialFilterExpression: { effectiveTo: null } });
schema.index({ shift: 1, effectiveFrom: 1 });
export default mongoose.model('ShiftAssignment', schema);
