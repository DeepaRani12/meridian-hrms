import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceMachine', required: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  deviceUserId: { type: String, required: true, trim: true, maxlength: 80 },
  cardNumber: { type: String, trim: true, maxlength: 80 },
  attendanceMode: { type: String, enum: ['office_machine', 'onsite_phone', 'either'], required: true },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ machine: 1, deviceUserId: 1 }, { unique: true });
schema.index({ machine: 1, employee: 1 }, { unique: true });
export default mongoose.model('AttendanceMachineMapping', schema);
