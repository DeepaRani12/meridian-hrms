import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  descriptors: { type: String, required: true, select: false },
  consentGivenAt: { type: Date, required: true },
  consentVersion: { type: String, required: true },
  modelVersion: { type: String, required: true },
  enrolledAt: { type: Date, default: Date.now },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

export default mongoose.model('FaceProfile', schema);
