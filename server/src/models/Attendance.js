import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  checkIn: Date,
  checkOut: Date,
  method: { type: String, enum: ['face', 'manual', 'device'], default: 'manual' },
  checkInMethod: { type: String, enum: ['face', 'manual', 'device'] },
  checkOutMethod: { type: String, enum: ['face', 'manual', 'device'] },
  matchDistance: Number,
  workingHours: { type: Number, default: 0 },
  status: { type: String, enum: ['present', 'half-day', 'absent'], default: 'present' },
  checkInLocation: { type: mongoose.Schema.Types.Mixed },
  checkOutLocation: { type: mongoose.Schema.Types.Mixed },
  checkInCredential: { type: mongoose.Schema.Types.ObjectId, ref: 'DeviceCredential' },
  checkOutCredential: { type: mongoose.Schema.Types.ObjectId, ref: 'DeviceCredential' },
}, { timestamps: true });
schema.index({ employee: 1, date: 1 }, { unique: true });
schema.index({ date: 1 });
schema.index({ 'checkInLocation.workLocation': 1, date: 1 });
schema.index({ 'checkOutLocation.workLocation': 1, date: 1 });
export default mongoose.model('Attendance', schema);
