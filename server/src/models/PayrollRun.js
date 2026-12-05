import mongoose from 'mongoose';

const issueSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  employeeId: String,
  employeeName: String,
  code: { type: String, required: true },
  operationId: String,
  message: { type: String, required: true },
  details: { type: [String], default: [] },
}, { _id: false });

const schema = new mongoose.Schema({
  month: { type: String, required: true, unique: true },
  status: { type: String, enum: ['pending', 'calculating', 'calculated', 'reviewed', 'adjusting', 'finalizing', 'finalized', 'reversing'], default: 'pending' },
  eligibleEmployeeCount: { type: Number, default: 0 },
  calculatedEmployeeCount: { type: Number, default: 0 },
  issues: { type: [issueSchema], default: [] },
  calculatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  calculatedAt: Date,
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  finalizedAt: Date,
  finalizingBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

export default mongoose.model('PayrollRun', schema);
