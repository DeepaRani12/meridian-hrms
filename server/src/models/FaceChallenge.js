import mongoose from 'mongoose';
const schema = new mongoose.Schema({ employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, type: { type: String, enum: ['blink','turn_left','turn_right'], required: true }, nonce: { type: String, required: true }, expiresAt: { type: Date, required: true }, used: { type: Boolean, default: false } }, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model('FaceChallenge', schema);
