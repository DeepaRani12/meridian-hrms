import { z } from 'zod';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { createAnnouncement } from '../services/notificationService.js';
import { recordAudit } from '../services/auditService.js';

const categories = ['general', 'leave', 'shift', 'attendance', 'payroll', 'holiday', 'company'];
const announcementSchema = z.object({
  title: z.string().trim().min(3).max(160), message: z.string().trim().min(5).max(4000),
  category: z.enum(categories), priority: z.enum(['normal', 'important', 'urgent']),
  audience: z.enum(['all', 'hr', 'employee', 'admin', 'specific', 'selected', 'department', 'role']),
  userIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(1000).optional(),
  employeeIds: z.array(z.string().trim().min(1)).max(1000).optional(),
  departments: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  roles: z.array(z.enum(['admin', 'hr', 'employee'])).max(3).optional(),
  startsAt: z.string().datetime().optional(), expiresAt: z.string().datetime().nullable().optional(),
});

export async function listMyNotifications(req, res) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 30));
  const filter = { recipient: req.user.id, startsAt: { $lte: new Date() }, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] };
  if (categories.includes(req.query.category)) filter.category = req.query.category;
  if (req.query.read === 'true') filter.readAt = { $ne: null };
  if (req.query.read === 'false') filter.readAt = null;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: req.user.id, readAt: null, startsAt: { $lte: new Date() }, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }),
  ]);
  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), unread });
}

export async function markNotificationRead(req, res) {
  if (!mongoose.isValidObjectId(req.params.notificationId)) return res.status(404).json({ message: 'Notification not found' });
  const item = await Notification.findOneAndUpdate({ _id: req.params.notificationId, recipient: req.user.id }, { $set: { readAt: new Date() } }, { new: true });
  if (!item) return res.status(404).json({ message: 'Notification not found' });
  res.json({ item });
}

export async function markAllNotificationsRead(req, res) {
  const result = await Notification.updateMany({ recipient: req.user.id, readAt: null, startsAt: { $lte: new Date() } }, { $set: { readAt: new Date() } });
  res.json({ updated: result.modifiedCount });
}

export async function createCompanyAnnouncement(req, res) {
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a title, message, category, priority and valid audience details' });
  const { audience, employeeIds = [], userIds = [], departments = [], roles = [], startsAt, expiresAt } = parsed.data;
  if ((['selected', 'specific'].includes(audience) && (audience === 'specific' ? userIds.length === 0 : employeeIds.length === 0)) || (audience === 'department' && departments.length === 0) || (audience === 'role' && roles.length === 0)) return res.status(400).json({ message: 'Choose at least one recipient for the selected audience' });
  if (expiresAt && startsAt && expiresAt <= startsAt) return res.status(400).json({ message: 'Expiry must be after the publication time' });
  const filter = { isActive: true };
  // Keep the existing all-employees announcement meaning intact.
  if (audience === 'all') filter.role = 'employee';
  if (audience === 'hr') filter.role = 'hr';
  if (audience === 'employee') filter.role = 'employee';
  if (audience === 'admin') filter.role = 'admin';
  if (audience === 'selected') { filter.role = 'employee'; filter.employeeId = { $in: [...new Set(employeeIds)] }; }
  if (audience === 'specific') filter._id = { $in: [...new Set(userIds)] };
  if (audience === 'department') { filter.role = 'employee'; filter.department = { $in: [...new Set(departments)] }; }
  if (audience === 'role') filter.role = { $in: [...new Set(roles)] };
  const recipients = await User.find(filter).select('_id').limit(5000).lean();
  if (audience === 'specific' && recipients.length !== new Set(userIds).size) return res.status(400).json({ message: 'One or more selected accounts do not exist or are inactive.' });
  if (!recipients.length) return res.status(409).json({ message: 'The selected audience has no active accounts' });
  const group = await createAnnouncement({ recipients: recipients.map((item) => item._id), title: parsed.data.title, message: parsed.data.message, category: parsed.data.category, priority: parsed.data.priority, audience, startsAt: startsAt ? new Date(startsAt) : new Date(), expiresAt: expiresAt ? new Date(expiresAt) : null, createdBy: req.user.id });
  await recordAudit({ actor: req.user.id, action: 'announcement.created', entityType: 'announcement', entityId: group, metadata: { category: parsed.data.category, priority: parsed.data.priority, audience, recipientCount: recipients.length } });
  res.status(201).json({ announcement: { id: group, title: parsed.data.title, recipientCount: recipients.length, startsAt: startsAt || new Date().toISOString(), expiresAt: expiresAt || null } });
}

export async function listAnnouncements(_req, res) {
  const items = await Notification.aggregate([
    { $match: { isAnnouncement: true } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$announcementGroup', title: { $first: '$title' }, message: { $first: '$message' }, category: { $first: '$category' }, priority: { $first: '$priority' }, startsAt: { $first: '$startsAt' }, expiresAt: { $first: '$expiresAt' }, createdAt: { $first: '$createdAt' }, recipients: { $sum: 1 } } },
    { $sort: { createdAt: -1 } }, { $limit: 200 },
  ]);
  res.json({ items });
}
