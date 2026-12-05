import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  credentialId: String,
  purpose: { type: String, enum: ['registration', 'attendance'], required: true },
  challenge: { type: String, required: true },
  action: { type: String, enum: ['check-in', 'check-out'] },
  expiresAt: { type: Date, required: true },
  consumedAt: Date,
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ employee: 1, purpose: 1, consumedAt: 1 });
export default mongoose.model('DeviceChallenge', schema);
