import mongoose from 'mongoose';
const schema = new mongoose.Schema({ employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, date: { type: String, required: true }, checkIn: Date, checkOut: Date, method: { type: String, enum: ['face','manual'], default: 'manual' }, matchDistance: Number, workingHours: { type: Number, default: 0 }, status: { type: String, enum: ['present','half-day','absent'], default: 'present' } }, { timestamps: true });
schema.index({ employee: 1, date: 1 }, { unique: true });
export default mongoose.model('Attendance', schema);
