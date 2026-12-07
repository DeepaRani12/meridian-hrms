import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  providerEventId: { type: String, required: true, unique: true },
  eventType: { type: String, required: true },
  payment: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollPayment' },
  status: { type: String, enum: ['processing', 'processed', 'ignored'], default: 'processing' },
  receivedAt: { type: Date, default: Date.now },
  processedAt: Date,
}, { versionKey: false });

export default mongoose.model('PaymentWebhookEvent', schema);
