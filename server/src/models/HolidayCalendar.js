import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, lowercase: true, unique: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  departments: { type: [String], default: [] },
  locations: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation' }],
  weeklyOffDays: { type: [Number], default: [] },
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ isActive:  1, isDefault: 1 });
export default mongoose.model('HolidayCalendar', schema);
