import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema({
  type: { type: String, required: true },
  status: { type: String, required: true },
  providerReference: String,
  note: { type: String, maxlength: 500 },
  at: { type: Date, required: true, default: Date.now },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { _id: false });

const schema = new mongoose.Schema({
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollPaymentBatch', required: true, index: true },
  payroll: { type: mongoose.Schema.Types.ObjectId, ref: 'Payroll', required: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amountPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  provider: { type: String, enum: ['razorpay'], required: true },
  mode: { type: String, enum: ['test'], required: true },
  status: { type: String, enum: ['pending', 'processing', 'paid', 'failed', 'cancelled', 'reversed'], default: 'pending' },
  providerOrderId: { type: String, sparse: true, unique: true },
  providerPaymentId: { type: String, sparse: true, unique: true },
  orderHistory: { type: [{ orderId: { type: String, required: true }, paymentId: String, status: { type: String, required: true }, closedAt: { type: Date, required: true } }], default: [] },
  transactionReference: String,
  verifiedAt: Date,
  failureReason: { type: String, maxlength: 500 },
  orderCreationState: { type: String, enum: ['idle', 'processing'], default: 'idle' },
  events: { type: [eventSchema], default: [] },
}, { timestamps: true });

schema.index({ payroll: 1 }, { unique: true });
schema.index({ batch: 1, status: 1 });
schema.index({ employee: 1, createdAt: -1 });
export default mongoose.model('PayrollPayment', schema);
