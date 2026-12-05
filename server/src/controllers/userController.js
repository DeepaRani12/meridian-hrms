import User from '../models/User.js';
import { publicUser } from './authController.js';
import { recordAudit } from '../services/auditService.js';

export async function listUsers(_req, res) {
  const items = await User.find().select('-password -phoneKey').sort({ createdAt: -1, _id: 1 });
  res.json({ items: items.map((user) => ({ ...publicUser(user), isActive: user.isActive, createdAt: user.createdAt })) });
}

export async function updateRole(req, res) {
  const { role } = req.body || {};
  if (!['hr', 'employee'].includes(role)) return res.status(400).json({ message: 'Role must be HR or employee' });
  const user = await User.findById(req.params.userId);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (user.role === 'admin') return res.status(403).json({ message: 'Administrator roles cannot be changed through this endpoint' });
  if (String(user._id) === String(req.user._id)) return res.status(409).json({ message: 'You cannot change your own role' });
  user.role = role;
  await user.save();
  await recordAudit({ actor: req.user.id, subject: user.id, action: 'user.role-updated', entityType: 'user', entityId: String(user.id), metadata: { role } });
  res.json({ user: publicUser(user) });
}
