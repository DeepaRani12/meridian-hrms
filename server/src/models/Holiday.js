import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  calendar: { type: mongoose.Schema.Types.ObjectId, ref: 'HolidayCalendar', required: true, index: true },
  date: { type: String, required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  departments: { type: [String], default: [] },
  locations: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation' }],
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ calendar: 1, date: 1, name: 1 }, { unique: true });
export default mongoose.model('Holiday', schema);
