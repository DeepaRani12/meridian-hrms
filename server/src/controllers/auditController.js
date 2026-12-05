import AuditEvent from '../models/AuditEvent.js';

export async function listAuditEvents(req, res) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const filter = {};
  if (req.query.entityType) filter.entityType = String(req.query.entityType).slice(0, 80);
  if (req.query.outcome === 'failure' || req.query.outcome === 'success') filter.outcome = req.query.outcome;
  const [items, total] = await Promise.all([
    AuditEvent.find(filter).populate('actor', 'name email role employeeId').populate('subject', 'name email role employeeId').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditEvent.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / limit) });
}
