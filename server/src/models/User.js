import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  // A non-empty employeeId marks membership in the Employee Directory.
  // Administrator-only accounts may omit it.
  employeeId: { type: String, trim: true, match: /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/, unique: true, sparse: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  mustChangePassword: { type: Boolean, default: false },
  phone: String,
  department: String,
  designation: String,
  joiningDate: Date,
  employmentType: { type: String, enum: ['full-time', 'part-time', 'contract', 'internship'] },
  role: { type: String, enum: ['admin', 'hr', 'employee'], default: 'employee' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

export default mongoose.model('User', userSchema);
