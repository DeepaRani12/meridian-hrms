import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80, unique: true },
  workLocation: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation', required: true },
  timeZone: { type: String, required: true, trim: true, maxlength: 100 },
  modelNote: { type: String, trim: true, maxlength: 1000, default: '' },
  isActive: { type: Boolean, default: true },
  lastSeenAt: { type: Date },
  lastPunchAt: { type: Date },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ workLocation: 1, isActive: 1 });
export default mongoose.model('AttendanceMachine', schema);
