import { z } from 'zod';
import User from '../models/User.js';
import WorkShift from '../models/WorkShift.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import { recordAudit } from '../services/auditService.js';

const shiftSchema = z.object({
  name: z.string().trim().min(2).max(100),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endsNextDay: z.boolean(),
  breakMinutes: z.number().int().min(0).max(600),
  gracePeriodMinutes: z.number().int().min(0).max(240),
  workDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine((days) => new Set(days).size === days.length),
});

export async function listShifts(_req, res) {
  res.json({ items: await WorkShift.find().sort({ isActive: -1, name: 1 }).lean() });
}

export async function createShift(req, res) {
  const parsed = shiftSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid schedule and explicit overnight setting' });
  if (parsed.data.startTime === parsed.data.endTime && !parsed.data.endsNextDay) return res.status(400).json({ message: 'A same-time start and end must be explicitly marked as overnight' });
  const item = await WorkShift.create({ ...parsed.data, createdBy: req.user.id });
  await recordAudit({ actor: req.user.id, action: 'work-shift.created', entityType: 'work-shift', entityId: String(item.id), metadata: { name: item.name, endsNextDay: item.endsNextDay } });
  res.status(201).json({ item });
}

export async function deactivateShift(req, res) {
  const assigned = await ShiftAssignment.exists({ shift: req.params.shiftId, effectiveTo: null });
  if (assigned) return res.status(409).json({ message: 'End active employee assignments before deactivating this shift' });
  const item = await WorkShift.findByIdAndUpdate(req.params.shiftId, { isActive: false }, { new: true });
  if (!item) return res.status(404).json({ message: 'Shift not found' });
  await recordAudit({ actor: req.user.id, action: 'work-shift.deactivated', entityType: 'work-shift', entityId: String(item.id) });
  res.json({ success: true });
}

export async function createAssignment(req, res) {
  const parsed = z.object({ employeeId: z.string().trim().min(1), shiftId: z.string().trim().min(1), effectiveFrom: z.string().date() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide an employee, shift and effective date' });
  const [employee, shift] = await Promise.all([
    User.findOne({ employeeId: parsed.data.employeeId, role: 'employee', isActive: true }).select('_id'),
    WorkShift.findOne({ _id: parsed.data.shiftId, isActive: true }),
  ]);
  if (!employee || !shift) return res.status(404).json({ message: 'Active employee or shift not found' });
  const current = await ShiftAssignment.findOne({ employee: employee.id, effectiveTo: null }).sort({ effectiveFrom: -1 });
  if (current) {
    if (parsed.data.effectiveFrom <= current.effectiveFrom) return res.status(409).json({ message: 'New assignment must begin after the current assignment start date' });
    const priorDate = new Date(`${parsed.data.effectiveFrom}T00:00:00.000Z`);
    priorDate.setUTCDate(priorDate.getUTCDate() - 1);
    current.effectiveTo = priorDate.toISOString().slice(0, 10);
    await current.save();
  }
  let item;
  try { item = await ShiftAssignment.create({ employee: employee.id, shift: shift.id, effectiveFrom: parsed.data.effectiveFrom, assignedBy: req.user.id }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'A current shift assignment already exists; retry after refreshing' }); throw error; }
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'work-shift.assigned', entityType: 'shift-assignment', entityId: String(item.id), metadata: { shiftId: String(shift.id), effectiveFrom: item.effectiveFrom } });
  res.status(201).json({ item });
}

export async function listAssignments(req, res) {
  const filter = req.user.role === 'employee' ? { employee: req.user.id } : {};
  const items = await ShiftAssignment.find(filter).populate('employee', 'name employeeId department').populate('shift').populate('assignedBy', 'name role').sort({ effectiveFrom: -1 }).limit(2000).lean();
  res.json({ items });
}

export async function myAssignments(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  const items = await ShiftAssignment.find({ employee: req.user.id, effectiveFrom: { $lte: today }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: today } }] }).populate('shift').sort({ effectiveFrom: -1 }).limit(100).lean();
  res.json({ items });
}
