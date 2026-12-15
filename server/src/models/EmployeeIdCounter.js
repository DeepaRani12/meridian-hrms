import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true, min: 0, max: 999999999 },
}, { versionKey: false });

export default mongoose.model('EmployeeIdCounter', schema);
