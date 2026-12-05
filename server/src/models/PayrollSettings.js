import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true },
  isConfigured: { type: Boolean, default: false },
  standardDailyHours: { type: Number, default: 8 },
  workingDaysMode: { type: String, enum: ['calendar_minus_weekly_offs', 'fixed'], default: 'fixed' },
  fixedWorkingDays: { type: Number, default: 26 },
  weeklyOffDays: { type: [Number], default: [0] },
  missingAttendanceTreatment: { type: String, enum: ['block', 'unpaid'], default: null },
  deductionsProration: { type: String, enum: ['full_month', 'pro_rata'], default: null },
  overtimeEnabled: { type: Boolean, default: true },
  overtimeMultiplier: { type: Number, default: 1.5 },
  overtimeMinMinutesPerDay: { type: Number, default: 30 },
  maxOvertimeHoursPerMonth: { type: Number, default: 60 },
  halfDayDeductionFactor: { type: Number, default: 0.5 },
  currency: { type: String, default: 'INR' },
}, { timestamps: true });

export default mongoose.model('PayrollSettings', schema);
