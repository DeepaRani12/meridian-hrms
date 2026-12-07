import mongoose from 'mongoose';
import { z } from 'zod';
import User from '../models/User.js';
import WorkShift from '../models/WorkShift.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import ShiftChangeRequest from '../models/ShiftChangeRequest.js';
import ShiftChangeDateReservation from '../models/ShiftChangeDateReservation.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import LeaveAttachment from '../models/LeaveAttachment.js';
import { recordAudit } from '../services/auditService.js';
import { notifyEmployeeEvent } from '../services/notificationService.js';

const shiftSchema = z.object({
  name: z.string().trim().min(2).max(100), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endsNextDay: z.boolean(),
  breakMinutes: z.number().int().min(0).max(600), gracePeriodMinutes: z.number().int().min(0).max(240),
  workDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine((days) => new Set(days).size === days.length),
});
const dateSchema = z.string().date();
const requestSchema = z.object({
  requestedShiftId: z.string().regex(/^[a-f\d]{24}$/i), startDate: dateSchema,
  endDate: dateSchema.nullable().optional(), reason: z.string().trim().min(8).max(1000),
  attachmentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});
const decisionSchema = z.object({ decision: z.enum(['approve', 'reject']), remarks: z.string().trim().max(1000).optional() }).superRefine((value, ctx) => {
  if (value.decision === 'reject' && (value.remarks || '').trim().length < 5) ctx.addIssue({ code: 'custom', message: 'Rejection remarks are required' });
});
const dayBefore = (date) => { const value = new Date(`${date}T00:00:00.000Z`); value.setUTCDate(value.getUTCDate() - 1); return value.toISOString().slice(0, 10); };
const dayAfter = (date) => { const value = new Date(`${date}T00:00:00.000Z`); value.setUTCDate(value.getUTCDate() + 1); return value.toISOString().slice(0, 10); };
const dateRange = (start, end) => {
  const result = []; const value = new Date(`${start}T00:00:00.000Z`); const last = new Date(`${end}T00:00:00.000Z`);
  while (value <= last) { result.push(value.toISOString().slice(0, 10)); value.setUTCDate(value.getUTCDate() + 1); }
  return result;
};
const populateRequest = (query) => query.populate('employee', 'name employeeId department').populate('currentShift').populate('requestedShift').populate('reviewedBy', 'name role').populate('attachment', 'originalName contentType');

export async function recoverShiftChangeReservations() {
  const completed = await ShiftChangeRequest.find({ status: { $nin: ['pending', 'processing'] } }).select('_id').lean();
  if (completed.length) await ShiftChangeDateReservation.deleteMany({ request: { $in: completed.map((item) => item._id) } });
  const reservations = await ShiftChangeDateReservation.find().select('request').lean();
  const requestIds = [...new Set(reservations.map((item) => String(item.request)))];
  for (let index = 0; index < requestIds.length; index += 500) {
    const ids = requestIds.slice(index, index + 500);
    const existing = await ShiftChangeRequest.find({ _id: { $in: ids } }).select('_id').lean();
    const existingIds = new Set(existing.map((item) => String(item._id)));
    const orphaned = ids.filter((id) => !existingIds.has(id));
    if (orphaned.length) await ShiftChangeDateReservation.deleteMany({ request: { $in: orphaned } });
  }
}

export async function listShifts(_req, res) { res.json({ items: await WorkShift.find().sort({ isActive: -1, name: 1 }).lean() }); }

export async function listAvailableShiftsForEmployee(req, res) {
  if (req.user.role !== 'employee') return res.status(403).json({ message: 'Only employees may view employee shift options' });
  if (!req.user.employeeId) return res.status(409).json({ message: 'Your employee profile is incomplete. Please contact HR.' });
  const items = await WorkShift.find({ isActive: true })
    .select('name startTime endTime endsNextDay breakMinutes gracePeriodMinutes workDays isActive')
    .sort({ name: 1 }).lean();
  res.json({ items });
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
  if (!mongoose.isValidObjectId(req.params.shiftId)) return res.status(404).json({ message: 'Shift not found' });
  const assigned = await ShiftAssignment.exists({ shift: req.params.shiftId, effectiveTo: null });
  if (assigned) return res.status(409).json({ message: 'End active employee assignments before deactivating this shift' });
  const item = await WorkShift.findByIdAndUpdate(req.params.shiftId, { isActive: false }, { new: true });
  if (!item) return res.status(404).json({ message: 'Shift not found' });
  await recordAudit({ actor: req.user.id, action: 'work-shift.deactivated', entityType: 'work-shift', entityId: String(item.id) });
  res.json({ success: true });
}

export async function createAssignment(req, res) {
  const parsed = z.object({ employeeId: z.string().trim().min(1), shiftId: z.string().trim().min(1), effectiveFrom: dateSchema }).safeParse(req.body);
  if (!parsed.success || !mongoose.isValidObjectId(parsed.data?.shiftId)) return res.status(400).json({ message: 'Provide an employee, shift and effective date' });
  const [employee, shift] = await Promise.all([
    User.findOne({ employeeId: parsed.data.employeeId, role: 'employee', isActive: true }).select('_id'),
    WorkShift.findOne({ _id: parsed.data.shiftId, isActive: true }),
  ]);
  if (!employee || !shift) return res.status(404).json({ message: 'Active employee or shift not found' });
  const current = await ShiftAssignment.findOne({ employee: employee.id, effectiveTo: null }).sort({ effectiveFrom: -1 });
  if (current && parsed.data.effectiveFrom <= current.effectiveFrom) return res.status(409).json({ message: 'New assignment must begin after the current assignment start date' });
  const conflicts = await ShiftAssignment.find({ employee: employee.id, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: parsed.data.effectiveFrom } }] }).select('_id').lean();
  if (conflicts.some((item) => !current || String(item._id) !== String(current.id))) return res.status(409).json({ message: 'The employee has a conflicting scheduled assignment' });
  if (current) {
    if (await ShiftChangeDateReservation.exists({ employee: employee.id, date: { $gte: parsed.data.effectiveFrom }, request: { $exists: true } })) return res.status(409).json({ message: 'A pending shift change request conflicts with this assignment date' });
    current.effectiveTo = dayBefore(parsed.data.effectiveFrom); await current.save();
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
  if (req.user.role !== 'employee') return res.status(403).json({ message: 'Only employees may view their own shift assignments' });
  if (!req.user.employeeId) return res.status(409).json({ message: 'Your employee profile is incomplete. Please contact HR.' });
  const [items, policy] = await Promise.all([
    ShiftAssignment.find({ employee: req.user.id }).populate('shift').sort({ effectiveFrom: -1 }).limit(500).lean(),
    AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean(),
  ]);
  let asOfDate = null;
  if (policy?.timeZone) {
    try { asOfDate = new Intl.DateTimeFormat('en-CA', { timeZone: policy.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { return res.status(503).json({ message: 'The configured company attendance timezone is invalid. Contact an Admin.' }); }
  }
  const currentAssignment = asOfDate
    ? items.find((item) => item.effectiveFrom <= asOfDate && (!item.effectiveTo || item.effectiveTo >= asOfDate)) || null
    : null;
  res.json({ items, currentAssignment, asOfDate, timeZoneConfigured: Boolean(policy?.timeZone) });
}

export async function createShiftChangeRequest(req, res) {
  if (req.user.role !== 'employee') return res.status(403).json({ message: 'Only employees may request their own shift change' });
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success || (parsed.data.endDate && parsed.data.endDate < parsed.data.startDate)) return res.status(400).json({ message: 'Provide a valid requested shift, date range and reason' });
  const endDate = parsed.data.endDate || parsed.data.startDate;
  if (dateRange(parsed.data.startDate, endDate).length > 366) return res.status(400).json({ message: 'A shift request may cover at most 366 days' });
  if (parsed.data.startDate < new Date().toISOString().slice(0, 10)) return res.status(400).json({ message: 'Shift changes cannot be requested for past dates' });
  let request;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const [shift, current] = await Promise.all([
        WorkShift.findOne({ _id: parsed.data.requestedShiftId, isActive: true }).session(session),
        ShiftAssignment.findOne({ employee: req.user.id, effectiveFrom: { $lte: parsed.data.startDate }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: parsed.data.startDate } }] }).sort({ effectiveFrom: -1 }).session(session),
      ]);
      if (!shift || !current) throw Object.assign(new Error('An active requested shift and current assignment for the requested date are required'), { status: 409 });
      if (String(shift.id) === String(current.shift)) throw Object.assign(new Error('Choose a shift different from the current assignment'), { status: 400 });
      const overlap = await ShiftChangeRequest.exists({ employee: req.user.id, status: { $in: ['pending', 'processing', 'approved'] }, startDate: { $lte: endDate }, $or: [{ endDate: null }, { endDate: { $gte: parsed.data.startDate } }] }).session(session);
      if (overlap) throw Object.assign(new Error('Another shift change request or approved change overlaps these dates'), { status: 409 });
      if (parsed.data.attachmentId && !await LeaveAttachment.exists({ _id: parsed.data.attachmentId, owner: req.user.id }).session(session)) throw Object.assign(new Error('The selected attachment is unavailable'), { status: 400 });
      [request] = await ShiftChangeRequest.create([{ employee: req.user.id, currentAssignment: current.id, currentShift: current.shift, requestedShift: shift.id, startDate: parsed.data.startDate, endDate, reason: parsed.data.reason, attachment: parsed.data.attachmentId, decisionHistory: [{ action: 'submitted', actor: req.user.id, at: new Date() }] }], { session });
      await ShiftChangeDateReservation.insertMany(dateRange(parsed.data.startDate, endDate).map((date) => ({ employee: req.user.id, date, request: request.id })), { ordered: true, session });
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: 'A shift request already reserves one or more requested dates' });
    if (/Transaction numbers are only allowed|replica set|mongos/i.test(error.message || '')) return res.status(503).json({ message: 'Safe shift request creation requires a MongoDB replica set; no request was created' });
    throw error;
  } finally { await session.endSession(); }
  await notifyEmployeeEvent({ employee: req.user.id, title: 'Shift change request submitted', message: `Your shift change request for ${request.startDate} is awaiting review.`, category: 'shift', sourceType: 'shift-change', sourceId: request.id, event: 'submitted' });
  const item = await populateRequest(ShiftChangeRequest.findById(request.id)).lean();
  res.status(201).json({ item });
}

export async function listMyShiftChangeRequests(req, res) {
  const items = await populateRequest(ShiftChangeRequest.find({ employee: req.user.id })).sort({ createdAt: -1 }).limit(300).lean();
  res.json({ items });
}

export async function cancelMyShiftChangeRequest(req, res) {
  if (!mongoose.isValidObjectId(req.params.requestId)) return res.status(404).json({ message: 'Pending shift change request not found' });
  let item;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      item = await ShiftChangeRequest.findOneAndUpdate({ _id: req.params.requestId, employee: req.user.id, status: 'pending' }, { $set: { status: 'cancelled' }, $push: { decisionHistory: { action: 'cancelled', actor: req.user.id, at: new Date() } } }, { new: true, session });
      if (!item) throw Object.assign(new Error('Pending shift change request not found'), { status: 404 });
      await ShiftChangeDateReservation.deleteMany({ request: item.id }, { session });
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (/Transaction numbers are only allowed|replica set|mongos/i.test(error.message || '')) return res.status(503).json({ message: 'Safe shift request cancellation requires a MongoDB replica set; no dates were released' });
    throw error;
  } finally { await session.endSession(); }
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'shift-change.cancelled', entityType: 'shift-change-request', entityId: String(item.id) });
  res.json({ item });
}

export async function listShiftChangeRequests(req, res) {
  const filter = {};
  if (['pending', 'approved', 'rejected'].includes(req.query.status)) filter.status = req.query.status;
  if (req.query.employeeId) { const employee = await User.findOne({ employeeId: String(req.query.employeeId), role: 'employee' }).select('_id'); if (!employee) return res.json({ items: [] }); filter.employee = employee.id; }
  if (req.query.department) { const people = await User.find({ role: 'employee', department: String(req.query.department) }).select('_id').lean(); filter.employee = { $in: people.map((person) => person._id) }; }
  if (req.query.shiftId && mongoose.isValidObjectId(req.query.shiftId)) filter.$or = [{ currentShift: req.query.shiftId }, { requestedShift: req.query.shiftId }];
  if (req.query.from || req.query.to) { filter.startDate = {}; if (req.query.from && dateSchema.safeParse(req.query.from).success) filter.startDate.$gte = String(req.query.from); if (req.query.to && dateSchema.safeParse(req.query.to).success) filter.startDate.$lte = String(req.query.to); }
  const items = await populateRequest(ShiftChangeRequest.find(filter)).sort({ createdAt: -1 }).limit(1000).lean();
  res.json({ items });
}

export async function decideShiftChangeRequest(req, res) {
  if (!mongoose.isValidObjectId(req.params.requestId)) return res.status(404).json({ message: 'Pending shift change request not found' });
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose approve or reject and include required rejection remarks' });
  let output;
  if (parsed.data.decision === 'reject') {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        output = await ShiftChangeRequest.findOneAndUpdate({ _id: req.params.requestId, status: 'pending', employee: { $ne: req.user.id } }, { $set: { status: 'rejected', reviewedBy: req.user.id, reviewedAt: new Date(), reviewRemarks: parsed.data.remarks }, $push: { decisionHistory: { action: 'rejected', actor: req.user.id, at: new Date(), remarks: parsed.data.remarks } } }, { new: true, session });
        if (!output) throw Object.assign(new Error('Request is no longer pending or cannot be self-reviewed'), { status: 409 });
        await ShiftChangeDateReservation.deleteMany({ request: output.id }, { session });
      }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      if (/Transaction numbers are only allowed|replica set|mongos/i.test(error.message || '')) return res.status(503).json({ message: 'Safe shift rejection requires a MongoDB replica set; no request state was changed' });
      throw error;
    } finally { await session.endSession(); }
  } else {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const request = await ShiftChangeRequest.findOne({ _id: req.params.requestId, status: 'pending', employee: { $ne: req.user.id } }).session(session);
        if (!request) throw Object.assign(new Error('Request is no longer pending or cannot be self-reviewed'), { status: 409 });
        const base = await ShiftAssignment.findOne({ _id: request.currentAssignment, employee: request.employee, effectiveFrom: { $lte: request.startDate }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: request.startDate } }] }).session(session);
        const target = await WorkShift.findOne({ _id: request.requestedShift, isActive: true }).session(session);
        if (!base || !target || request.startDate <= base.effectiveFrom) throw Object.assign(new Error('The source assignment changed or no longer permits this date range'), { status: 409 });
        const rangeEnd = request.endDate;
        const conflicts = await ShiftAssignment.find({ employee: request.employee, _id: { $ne: base.id }, effectiveFrom: { $lte: rangeEnd }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: request.startDate } }] }).session(session).select('_id').lean();
        if (conflicts.length) throw Object.assign(new Error('An existing scheduled assignment conflicts with the requested dates'), { status: 409 });
        const originalEnd = base.effectiveTo;
        base.effectiveTo = dayBefore(request.startDate); await base.save({ session });
        const changes = await ShiftAssignment.create([{ employee: request.employee, shift: target.id, effectiveFrom: request.startDate, effectiveTo: request.endDate, assignedBy: req.user.id }], { session });
        const appliedAssignments = [changes[0]._id];
        {
          const restoreFrom = dayAfter(request.endDate);
          const next = await ShiftAssignment.findOne({ employee: request.employee, _id: { $ne: base.id }, effectiveFrom: { $gt: request.endDate } }).sort({ effectiveFrom: 1 }).session(session).lean();
          const endCandidates = [originalEnd, next ? dayBefore(next.effectiveFrom) : null].filter(Boolean).sort();
          const restoreTo = endCandidates[0] || null;
          if (!restoreTo || restoreTo >= restoreFrom) {
            const restored = await ShiftAssignment.create([{ employee: request.employee, shift: base.shift, effectiveFrom: restoreFrom, effectiveTo: restoreTo, assignedBy: req.user.id }], { session });
            appliedAssignments.push(restored[0]._id);
          }
        }
        request.status = 'approved'; request.reviewedBy = req.user.id; request.reviewedAt = new Date(); request.reviewRemarks = parsed.data.remarks || ''; request.appliedAssignments = appliedAssignments;
        request.decisionHistory.push({ action: 'approved', actor: req.user.id, at: request.reviewedAt, remarks: request.reviewRemarks }); await request.save({ session });
        await ShiftChangeDateReservation.deleteMany({ request: request.id }).session(session);
        output = request;
      }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      if (error.code === 11000) return res.status(409).json({ message: 'A conflicting shift assignment exists; refresh and review the schedule' });
      if (/Transaction numbers are only allowed|replica set|mongos/i.test(error.message || '')) return res.status(503).json({ message: 'Safe shift approval requires a MongoDB replica set; no assignment was changed' });
      throw error;
    } finally { await session.endSession(); }
  }
  await notifyEmployeeEvent({ employee: output.employee, title: `Shift change request ${output.status}`, message: `Your shift change request for ${output.startDate} was ${output.status}.${output.reviewRemarks ? ` Remarks: ${output.reviewRemarks}` : ''}`, category: 'shift', sourceType: 'shift-change', sourceId: output.id, event: output.status });
  await recordAudit({ actor: req.user.id, subject: output.employee, action: `shift-change.${output.status}`, entityType: 'shift-change-request', entityId: String(output.id), metadata: { reason: output.reviewRemarks || '' } });
  const item = await populateRequest(ShiftChangeRequest.findById(output.id)).lean();
  res.json({ item });
}
