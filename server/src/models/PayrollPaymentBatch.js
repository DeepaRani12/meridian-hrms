import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  month: { type: String, required: true, unique: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  mode: { type: String, enum: ['test'], required: true, default: 'test' },
  provider: { type: String, enum: ['razorpay'], required: true },
  status: { type: String, enum: ['created', 'processing', 'reconciled'], default: 'created' },
  payrollRun: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  totals: { employeeCount: { type: Number, required: true }, amountPaise: { type: Number, required: true } },
  reconciledAt: Date,
}, { timestamps: true });

export default mongoose.model('PayrollPaymentBatch', schema);
