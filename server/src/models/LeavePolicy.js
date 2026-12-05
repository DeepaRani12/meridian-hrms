import mongoose from 'mongoose';

const typeSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  isPaid: { type: Boolean, required: true },
  annualEntitlementDays: { type: Number, min: 0, max: 366, default: null },
  annualAllowanceDays: { type: Number, min: 0, max: 366, default: null },
  monthlyAccrualDays: { type: Number, min: 0, max: 31, default: 0 },
  carryForwardAllowed: { type: Boolean, default: false },
  carryForwardLimitDays: { type: Number, min: 0, max: 366, default: 0 },
  encashmentAllowed: { type: Boolean, default: false },
  encashmentLimitDays: { type: Number, min: 0, max: 366, default: 0 },
  maxBalanceDays: { type: Number, min: 0, max: 732, default: null },
  minNoticeDays: { type: Number, min: 0, max: 366, default: 0 },
  attachmentRequired: { type: Boolean, default: false },
  requiresApproval: { type: Boolean, default: true },
  balanceTracked: { type: Boolean, default: true },
  isStatutory: { type: Boolean, default: false },
  isConfigurable: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
}, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, default: 'company', unique: true },
  isConfigured: { type: Boolean, default: false },
  approvalStatus: { type: String, enum: ['proposed', 'company_approved'], default: 'proposed' },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedAt: Date,
  leaveTypes: { type: [typeSchema], default: [] },
}, { timestamps: true });

export default mongoose.model('LeavePolicy', schema);
