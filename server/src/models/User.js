import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  employeeId: { type: String, unique: true, sparse: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  mustChangePassword: { type: Boolean, default: false },
  phone: { type: String, trim: true },
  phoneKey: { type: String, unique: true, sparse: true, select: false },
  department: String,
  designation: String,
  joiningDate: Date,
  primaryWorkLocation: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation', default: null, index: true },
  role: { type: String, enum: ['admin', 'hr', 'employee'], default: 'employee' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

export default mongoose.model('User', userSchema);
