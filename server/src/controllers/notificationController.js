import { z } from 'zod';
import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import User from '../models/User.js';

const userId = z.string().regex(/^[a-f\d]{24}$/i);
const visibleTo = (user) => ({ $or: [
  { audience: 'all' }, { audience: user.role },
  { audience: 'users', recipients: user.id },
] });

export async function listRecipients(_req, res) {
  const items = await User.find({ isActive: true }).select('name employeeId email role department').sort({ name: 1 }).limit(2000).lean();
  res.json({ items });
}

export async function listNotifications(req, res) {
  const filter = visibleTo(req.user);
  const items = await Notification.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  const userId = String(req.user.id);
  res.json({ items: items.map((item) => ({ ...item, isRead: (item.readBy || []).some((id) => String(id) === userId) })) });
}

export async function unreadCount(req, res) {
  const filter = visibleTo(req.user);
  filter.readBy = { $ne: new mongoose.Types.ObjectId(req.user.id) };
  res.json({ count: await Notification.countDocuments(filter) });
}

export async function createNotification(req, res) {
  if (!['admin', 'hr'].includes(req.user.role)) return res.status(403).json({ message: 'Only Admin and HR may create notifications' });
  const parsed = z.object({ title: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(2000), audience: z.enum(['all', 'hr', 'employee', 'admin', 'users']), recipients: z.array(userId).max(500).default([]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a title (up to 120 characters), message (up to 2,000 characters), and valid audience' });
  const uniqueRecipients = [...new Set(parsed.data.recipients)];
  if ((parsed.data.audience === 'users') !== (uniqueRecipients.length > 0)) return res.status(400).json({ message: 'Choose specific people for a people-only notification, or clear recipients for a role audience' });
  if (uniqueRecipients.length !== parsed.data.recipients.length) return res.status(400).json({ message: 'Remove duplicate recipients' });
  if (uniqueRecipients.length && await User.countDocuments({ _id: { $in: uniqueRecipients }, isActive: true }) !== uniqueRecipients.length) return res.status(400).json({ message: 'Every selected recipient must be an active account' });
  const item = await Notification.create({ title: parsed.data.title, body: parsed.data.body, audience: parsed.data.audience, recipients: uniqueRecipients, createdBy: req.user.id });
  res.status(201).json({ item: { ...item.toObject(), isRead: false } });
}

export async function markRead(req, res) {
  const item = await Notification.findOneAndUpdate({ _id: req.params.notificationId, ...visibleTo(req.user) }, { $addToSet: { readBy: req.user.id } }, { new: true }).lean();
  if (!item) return res.status(404).json({ message: 'Notification not found' });
  res.json({ item: { ...item, isRead: true } });
}

export async function markAllRead(req, res) {
  const result = await Notification.updateMany(visibleTo(req.user), { $addToSet: { readBy: req.user.id } });
  res.json({ modified: result.modifiedCount });
}
