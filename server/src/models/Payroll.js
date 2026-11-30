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
  adjustments: { type: [mongoose.Schema.Types.Mixed], default: [] },
  status: { type: String, enum: ['draft', 'finalized', 'paid'], default: 'draft' },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  finalizedAt: Date,
  paidAt: Date,
  warnings: { type: [String], default: [] },
}, { timestamps: true });
schema.index({ employee: 1, month: 1 }, { unique: true });
schema.index({ month: 1 });
schema.index({ status: 1 });
export default mongoose.model('Payroll', schema);
