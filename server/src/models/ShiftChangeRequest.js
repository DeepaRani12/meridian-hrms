import mongoose from 'mongoose';

const decisionSchema = new mongoose.Schema({
  action: { type: String, enum: ['submitted', 'approved', 'rejected', 'cancelled'], required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, required: true },
  remarks: { type: String, trim: true, maxlength: 1000, default: '' },
}, { _id: false });

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  currentAssignment: { type: mongoose.Schema.Types.ObjectId, ref: 'ShiftAssignment', required: true },
  currentShift: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkShift', required: true },
  requestedShift: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkShift', required: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  attachment: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveAttachment' },
  status: { type: String, enum: ['pending', 'processing', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  reviewRemarks: { type: String, trim: true, maxlength: 1000 },
  decisionHistory: { type: [decisionSchema], default: [] },
  appliedAssignments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ShiftAssignment' }],
}, { timestamps: true });

schema.index({ employee: 1, startDate: 1, endDate: 1 });
schema.index({ status: 1, startDate: 1 });
export default mongoose.model('ShiftChangeRequest', schema);
