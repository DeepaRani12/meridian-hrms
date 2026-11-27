import mongoose from 'mongoose';
export default mongoose.model('FaceAttemptLog', new mongoose.Schema({ employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, success: { type: Boolean, required: true }, distance: Number, reason: String, ip: String, userAgent: String }, { timestamps: true }));
