import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  leaveTypeCode: { type: String, required: true, lowercase: true, trim: true },
  year: { type: Number, required: true },
  balanceDays: { type: Number, required: true, default: 0, min: 0 },
  pendingLedgerOperations: { type: [mongoose.Schema.Types.Mixed], default: [] },
  appliedLedgerOperationKeys: { type: [String], default: [] },
  updatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

schema.index({ employee: 1, leaveTypeCode: 1, year: 1 }, { unique: true });
export default mongoose.model('LeaveBalance', schema);
