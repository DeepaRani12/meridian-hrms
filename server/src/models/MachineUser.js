import mongoose from 'mongoose';

// A user record reported by a biometric machine. Never stores biometric templates.
// The optional machine PIN/password credential is stored only as AES-256-GCM
// ciphertext and is excluded from queries and JSON output by default.
const schema = new mongoose.Schema({
  machine: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceMachine', required: true },
  serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
  deviceUserId: { type: String, required: true, trim: true, maxlength: 80 },
  name: { type: String, trim: true, maxlength: 120, default: '' },
  cardNumber: { type: String, trim: true, maxlength: 80, default: '' },
  privilege: { type: Number, min: 0, max: 255, default: null },
  group: { type: String, trim: true, maxlength: 40, default: '' },
  encryptedCredential: { type: String, maxlength: 512, default: null, select: false },
  credentialPresent: { type: Boolean, default: false },
  credentialUpdatedAt: { type: Date, default: null },
  firstSeenAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  status: { type: String, enum: ['pending', 'linked', 'ignored'], default: 'pending' },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  linkedAt: { type: Date, default: null },
  linkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  ignoredAt: { type: Date, default: null },
  ignoredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, {
  timestamps: true,
  toJSON: { transform: (_doc, value) => { delete value.encryptedCredential; return value; } },
  toObject: { transform: (_doc, value) => { delete value.encryptedCredential; return value; } },
});

schema.index({ serialNumber: 1, deviceUserId: 1 }, { unique: true });
schema.index({ machine: 1, status: 1, deviceUserId: 1 });

export default mongoose.model('MachineUser', schema);
