import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  location: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkLocation', required: true },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  purpose: { type: String, required: true, trim: true, maxlength: 500 },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
}, { timestamps: true });

schema.index({ employee: 1, status: 1, startsAt: 1, endsAt: 1 });
export default mongoose.model('WorkAssignment', schema);
