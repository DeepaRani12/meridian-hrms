import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  originalName: { type: String, required: true, maxlength: 180 },
  contentType: { type: String, enum: ['application/pdf', 'image/jpeg', 'image/png'], required: true },
  data: { type: Buffer, required: true, select: false },
  sha256: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false });

export default mongoose.model('LeaveAttachment', schema);
