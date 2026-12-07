import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  request: { type: mongoose.Schema.Types.ObjectId, ref: 'ShiftChangeRequest', required: true },
}, { timestamps: true });

schema.index({ employee: 1, date: 1 }, { unique: true });
schema.index({ request: 1 });
export default mongoose.model('ShiftChangeDateReservation', schema);
