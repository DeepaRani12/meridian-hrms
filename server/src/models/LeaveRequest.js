import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  leaveTypeCode: { type: String, required: true, trim: true, lowercase: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  duration: { type: String, enum: ['full', 'half_am', 'half_pm'], default: 'full' },
  requestedDays: { type: Number, min: 0, required: true, default: 0 },
  dateBreakdown: { type: [mongoose.Schema.Types.Mixed], default: [] },
  attachment: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveAttachment' },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
  accountingState: { type: String, enum: ['idle', 'processing'], default: 'idle', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  isPaidAtApproval: { type: Boolean },
  reviewRemarks: { type: String, trim: true, maxlength: 1000 },
  decisionHistory: { type: [{ action: { type: String, enum: ['submitted', 'approved', 'rejected', 'cancelled'], required: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, at: { type: Date, required: true }, remarks: { type: String, trim: true, maxlength: 1000, default: '' } }], default: [] },
  cancelledAt: Date,
}, { timestamps: true });

schema.index({ employee: 1, startDate: 1, endDate: 1 });
export default mongoose.model('LeaveRequest', schema);
