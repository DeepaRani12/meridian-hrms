import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  month: { type: String, required: true },
  salarySnapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  attendanceSummary: { type: mongoose.Schema.Types.Mixed, required: true },
  earnings: { type: [mongoose.Schema.Types.Mixed], default: [] },
  deductions: { type: [mongoose.Schema.Types.Mixed], default: [] },
  overtimeHours: { type: Number, default: 0 },
  overtimePay: { type: Number, default: 0 },
  gross: { type: Number, default: 0 },
  net: { type: Number, default: 0 },
  baseGross: { type: Number, default: 0 },
  baseTotalDeductions: { type: Number, default: 0 },
  baseNet: { type: Number, default: 0 },
  adjustments: { type: [mongoose.Schema.Types.Mixed], default: [] },
  payableDays: { type: Number, default: 0 },
  totalDeductions: { type: Number, default: 0 },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: ['pending', 'calculated', 'reviewed', 'finalized', 'reversing', 'reversed', 'paid', 'draft'], default: 'calculated' },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  finalizedAt: Date,
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reversedAt: Date,
  reversalReason: String,
  reversalOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollReversal' },
  paidAt: Date,
  warnings: { type: [String], default: [] },
}, { timestamps: true });
schema.index({ employee: 1, month: 1 }, { unique: true });
schema.index({ month: 1 });
schema.index({ status: 1 });
export default mongoose.model('Payroll', schema);
