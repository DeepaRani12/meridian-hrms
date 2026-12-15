import mongoose from 'mongoose';

const componentSchema = new mongoose.Schema({ name: { type: String, required: true, trim: true }, amount: { type: Number, required: true, min: 0 } }, { _id: false });
const schema = new mongoose.Schema({ employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }, basic: { type: Number, required: true, min: 0 }, hra: { type: Number, required: true, min: 0 }, professionalTax: { type: Number, min: 0 }, overtimeRatePerHour: { type: Number, min: 0 }, allowances: { type: [componentSchema], default: [] }, deductions: { type: [componentSchema], default: [] }, effectiveFrom: { type: Date, required: true }, effectiveTo: { type: Date, default: null }, isActive: { type: Boolean, default: true }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true } }, { timestamps: true });
schema.index({ employee: 1, effectiveFrom: -1 });
schema.index({ employee: 1, effectiveTo: 1 });
export default mongoose.model('SalaryStructure', schema);
