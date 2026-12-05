import mongoose from 'mongoose';

const snapshotSchema = new mongoose.Schema({ checkIn: Date, checkOut: Date, workingHours: Number, status: String }, { _id: false });
const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  date: { type: String, required: true },
  requestedCheckIn: Date,
  requestedCheckOut: Date,
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  status: { type: String, enum: ['pending', 'processing', 'approved', 'rejected'], default: 'pending', index: true },
  before: snapshotSchema,
  after: snapshotSchema,
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
}, { timestamps: true });

schema.index({ employee: 1, date: 1, status: 1 });
export default mongoose.model('AttendanceCorrection', schema);
