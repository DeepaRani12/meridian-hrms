import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, default: 'company', unique: true },
  isConfigured: { type: Boolean, default: false },
  timeZone: { type: String, default: null },
  attendanceMode: { type: String, enum: ['office_only', 'office_or_approved_outdoor'], default: null },
  maxLocationAccuracyMeters: { type: Number, min: 1, default: null },
  gracePeriodMinutes: { type: Number, min: 0, default: null },
  standardDailyHours: { type: Number, min: 1, max: 24, default: null },
  companyName: { type: String, trim: true, maxlength: 160 },
  privacyRetentionText: { type: String, trim: true, maxlength: 2000 },
  privacyContactName: { type: String, trim: true, maxlength: 120 },
  privacyContactEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
  privacyLastUpdated: { type: Date },
}, { timestamps: true });

export default mongoose.model('AttendancePolicy', schema);
