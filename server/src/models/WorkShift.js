import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endsNextDay: { type: Boolean, required: true },
  breakMinutes: { type: Number, required: true, min: 0, max: 600 },
  gracePeriodMinutes: { type: Number, required: true, min: 0, max: 240 },
  workDays: { type: [Number], required: true, validate: (values) => values.length > 0 && values.every((value) => Number.isInteger(value) && value >= 0 && value <= 6) },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ isActive: 1, name: 1 });
export default mongoose.model('WorkShift', schema);
