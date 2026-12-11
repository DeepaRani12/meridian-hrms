import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 4000 },
  category: { type: String, enum: ['general', 'leave', 'shift', 'attendance', 'payroll', 'holiday', 'company'], required: true },
  priority: { type: String, enum: ['normal', 'important', 'urgent'], default: 'normal' },
  audience: { type: String, enum: ['all', 'hr', 'employee', 'admin', 'specific', 'selected', 'department', 'role'] },
  isAnnouncement: { type: Boolean, default: false, index: true },
  announcementGroup: { type: String },
  sourceType: { type: String, maxlength: 60 },
  sourceId: { type: String, maxlength: 80 },
  idempotencyKey: { type: String, required: true, unique: true, maxlength: 200 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  startsAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ recipient: 1, startsAt: -1 });
schema.index({ recipient: 1, readAt: 1, startsAt: -1 });
schema.index({ announcementGroup: 1, recipient: 1 });
export default mongoose.model('Notification', schema);
