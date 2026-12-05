import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  credentialId: { type: String, required: true, unique: true },
  publicKey: { type: String, required: true },
  counter: { type: Number, default: 0 },
  transports: { type: [String], default: [] },
  deviceType: { type: String, enum: ['singleDevice', 'multiDevice'], required: true },
  backedUp: { type: Boolean, default: false },
  label: { type: String, required: true, trim: true, maxlength: 80 },
  lastUsedAt: Date,
  revokedAt: Date,
}, { timestamps: true });

schema.index({ employee: 1, revokedAt: 1 });
export default mongoose.model('DeviceCredential', schema);
