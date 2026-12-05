import { z } from 'zod';
import User from '../models/User.js';
import { publicUser } from './authController.js';
import { recordAudit } from '../services/auditService.js';

const phoneKey = (value) => value ? value.replace(/\D/g, '') : undefined;

export async function getMyProfile(req, res) {
  const user = await User.findById(req.user.id).select('name email employeeId role department designation phone joiningDate isActive mustChangePassword');
  res.json({ user: { ...publicUser(user), phone: user.phone, joiningDate: user.joiningDate, isActive: user.isActive } });
}

export async function updateMyProfile(req, res) {
  const parsed = z.object({ name: z.string().trim().min(2).max(120).optional(), phone: z.string().trim().max(32).optional() }).refine((data) => Object.keys(data).length > 0, 'Provide a profile field to update').safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid name or phone number' });
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: 'Account not found' });
  if (parsed.data.phone !== undefined) {
    const normalized = phoneKey(parsed.data.phone);
    if (normalized && await User.exists({ _id: { $ne: user._id }, phoneKey: normalized })) return res.status(409).json({ message: 'This phone number is already assigned to another account' });
    user.phone = parsed.data.phone || undefined;
    user.phoneKey = normalized;
  }
  if (parsed.data.name) user.name = parsed.data.name;
  await user.save();
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'profile.updated', entityType: 'user', entityId: String(user.id), metadata: { changedFields: Object.keys(parsed.data) } });
  res.json({ user: { ...publicUser(user), phone: user.phone } });
}
