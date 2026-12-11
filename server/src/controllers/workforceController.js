import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import LeavePolicy from '../models/LeavePolicy.js';
import LeaveRequest from '../models/LeaveRequest.js';
import LeaveDateReservation from '../models/LeaveDateReservation.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveLedger from '../models/LeaveLedger.js';
import LeaveAttachment from '../models/LeaveAttachment.js';
import HolidayCalendar from '../models/HolidayCalendar.js';
import Holiday from '../models/Holiday.js';
import User from '../models/User.js';
import WorkLocation from '../models/WorkLocation.js';
import OvertimeRequest from '../models/OvertimeRequest.js';
import PayrollSettings from '../models/PayrollSettings.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import ShiftChangeRequest from '../models/ShiftChangeRequest.js';
import { buildLeaveDateBreakdown } from '../services/leaveCalendar.js';
import { recordAudit } from '../services/auditService.js';
import { postLeaveBalanceOperation } from '../services/leaveAccounting.js';
import { notifyEmployeeEvent } from '../services/notificationService.js';

const proposedTypes = [
  { code: 'cl', name: 'Casual Leave (CL)', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true },
  { code: 'sl', name: 'Sick Leave (SL)', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true },
  { code: 'el', name: 'Earned Leave (EL)', isPaid: true, annualEntitlementDays: 15, monthlyAccrualDays: 1.25, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 15, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true },
  { code: 'pat', name: 'Paternity Leave', isPaid: true, annualEntitlementDays: 5, monthlyAccrualDays: 0, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 5, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true },
  { code: 'mat', name: 'Maternity Leave', isPaid: true, annualEntitlementDays: null, monthlyAccrualDays: 0, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: null, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: false, isStatutory: true, isConfigurable: true, isActive: true },
  { code: 'lwp', name: 'Leave Without Pay (LWP)', isPaid: false, annualEntitlementDays: null, monthlyAccrualDays: 0, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: null, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: false, isStatutory: false, isConfigurable: true, isActive: true },
];
const typeSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_-]{2,40}$/), name: z.string().trim().min(2).max(100), isPaid: z.boolean(),
  annualEntitlementDays: z.number().finite().min(0).max(366).nullable(), monthlyAccrualDays: z.number().finite().min(0).max(31),
  carryForwardAllowed: z.boolean(), carryForwardLimitDays: z.number().finite().min(0).max(366), encashmentAllowed: z.boolean(), encashmentLimitDays: z.number().finite().min(0).max(366), maxBalanceDays: z.number().finite().min(0).max(732).nullable(),
  minNoticeDays: z.number().int().min(0).max(366), attachmentRequired: z.boolean(), requiresApproval: z.boolean(), balanceTracked: z.boolean(), isStatutory: z.boolean(), isConfigurable: z.boolean(), isActive: z.boolean(),
}).superRefine((type, ctx) => {
  if (type.carryForwardAllowed && type.carryForwardLimitDays <= 0) ctx.addIssue({ code: 'custom', message: 'Carry-forward requires a positive limit' });
  if (type.encashmentAllowed && type.encashmentLimitDays <= 0) ctx.addIssue({ code: 'custom', message: 'Encashment requires a positive configured limit' });
  if (!type.isPaid && type.balanceTracked) ctx.addIssue({ code: 'custom', message: 'Unpaid leave types cannot use a paid leave balance' });
});
const dateSchema = z.string().date();
const parseError = (error) => error instanceof Error ? error.message : 'Request could not be completed';
const yearOf = (date) => Number(date.slice(0, 4));
const safeName = (name) => String(name || 'attachment').replace(/[\\/\r\n\0]/g, '_').slice(0, 180);
async function companyCalendarYear() {
  const policy = await AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean();
  try { return Number(new Intl.DateTimeFormat('en', { timeZone: policy?.timeZone || 'UTC', year: 'numeric' }).format(new Date())); }
  catch { return new Date().getUTCFullYear(); }
}

export async function getLeavePolicy(_req, res) {
  const policy = await LeavePolicy.findOne({ key: 'company' }).populate('approvedBy', 'name').lean();
  if (!policy) return res.json({ policy: { isConfigured: false, approvalStatus: 'proposed', proposalNotice: 'Initial values are proposed settings pending company approval; statutory compliance has not been determined.', leaveTypes: proposedTypes } });
  const leaveTypes = (policy.leaveTypes || []).map((item) => ({ ...item, annualEntitlementDays: item.annualEntitlementDays ?? item.annualAllowanceDays ?? null, monthlyAccrualDays: item.monthlyAccrualDays ?? 0, carryForwardAllowed: item.carryForwardAllowed ?? false, carryForwardLimitDays: item.carryForwardLimitDays ?? 0, encashmentAllowed: item.encashmentAllowed ?? false, encashmentLimitDays: item.encashmentLimitDays ?? 0, maxBalanceDays: item.maxBalanceDays ?? null, minNoticeDays: item.minNoticeDays ?? 0, attachmentRequired: item.attachmentRequired ?? false, requiresApproval: item.requiresApproval ?? true, balanceTracked: item.balanceTracked ?? Boolean(item.isPaid), isStatutory: item.isStatutory ?? false, isConfigurable: item.isConfigurable ?? true, isActive: item.isActive ?? true }));
  res.json({ policy: { ...policy, approvalStatus: policy.approvalStatus || 'proposed', leaveTypes } });
}
export async function updateLeavePolicy(req, res) {
  const parsed = z.array(typeSchema).min(1).max(40).refine((items) => new Set(items.map((item) => item.code.toLowerCase())).size === items.length, 'Leave type codes must be unique').safeParse(req.body?.leaveTypes);
  if (!parsed.success) return res.status(400).json({ message: 'Provide valid unique leave types and explicit policy settings' });
  const approvedAt = new Date();
  const policy = await LeavePolicy.findOneAndUpdate({ key: 'company' }, { $set: { isConfigured: true, approvalStatus: 'company_approved', approvedBy: req.user.id, approvedAt, leaveTypes: parsed.data.map((item) => ({ ...item, code: item.code.toLowerCase(), annualAllowanceDays: item.annualEntitlementDays })) }, $unset: { proposalNotice: 1 } }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true });
  await recordAudit({ actor: req.user.id, action: 'leave-policy.saved-approved', entityType: 'leave-policy', entityId: 'company', metadata: { leaveTypeCount: policy.leaveTypes.length, approvalStatus: policy.approvalStatus } });
  res.json({ policy });
}
export async function approveLeavePolicy(req, res) {
  const parsed = z.object({ reason: z.string().trim().min(5).max(1000), confirmCompanyApproval: z.literal(true) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Confirm company approval and provide an audit reason' });
  const policy = await LeavePolicy.findOneAndUpdate({ key: 'company', isConfigured: true }, { $set: { approvalStatus: 'company_approved', approvedBy: req.user.id, approvedAt: new Date() } }, { new: true });
  if (!policy) return res.status(409).json({ message: 'Save a proposed leave policy before approving it' });
  await recordAudit({ actor: req.user.id, action: 'leave-policy.company-approved', entityType: 'leave-policy', entityId: 'company', metadata: { reason: parsed.data.reason } });
  res.json({ policy });
}

export async function createLeaveAttachment(req, res) {
  const buffer = req.body;
  const contentType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return res.status(400).json({ message: 'Upload a PDF, JPEG or PNG attachment' });
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(contentType)) return res.status(415).json({ message: 'Only PDF, JPEG and PNG attachments are accepted' });
  const magicValid = contentType === 'application/pdf' ? buffer.subarray(0, 5).toString() === '%PDF-' : contentType === 'image/jpeg' ? buffer[0] === 0xff && buffer[1] === 0xd8 : buffer[0] === 0x89 && buffer.subarray(1, 4).toString() === 'PNG';
  if (!magicValid) return res.status(400).json({ message: 'File content does not match its declared type' });
  const attachment = await LeaveAttachment.create({ owner: req.user.id, originalName: safeName(req.headers['x-file-name']), contentType, data: buffer, sha256: crypto.createHash('sha256').update(buffer).digest('hex') });
  res.status(201).json({ attachment: { _id: attachment.id, originalName: attachment.originalName, contentType: attachment.contentType } });
}
export async function downloadLeaveAttachment(req, res) {
  const attachment = await LeaveAttachment.findById(req.params.attachmentId).select('+data');
  if (!attachment) return res.status(404).json({ message: 'Attachment not found' });
  const owned = String(attachment.owner) === String(req.user.id);
  const linkedToAccessibleRequest = ['admin', 'hr'].includes(req.user.role) && (await LeaveRequest.exists({ attachment: attachment.id }) || await ShiftChangeRequest.exists({ attachment: attachment.id }));
  if (!owned && !linkedToAccessibleRequest) return res.status(404).json({ message: 'Attachment not found' });
  res.set({ 'Content-Type': attachment.contentType, 'Content-Disposition': `attachment; filename="${safeName(attachment.originalName)}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(attachment.data);
}

export async function previewLeaveDays(req, res) {
  const parsed = z.object({ startDate: dateSchema, endDate: dateSchema, duration: z.enum(['full', 'half_am', 'half_pm']).default('full') }).safeParse(req.query);
  if (!parsed.success || parsed.data.endDate < parsed.data.startDate) return res.status(400).json({ message: 'Provide a valid leave date range' });
  try { const result = await buildLeaveDateBreakdown(req.user, parsed.data.startDate, parsed.data.endDate, parsed.data.duration); res.json({ calendar: { code: result.calendar.code, name: result.calendar.name, weeklyOffDays: result.calendar.weeklyOffDays }, days: result.days, requestedDays: result.requestedDays }); }
  catch (error) { res.status(409).json({ message: parseError(error) }); }
}
async function balancesFor(employee) {
  const year = await companyCalendarYear();
  const [policy, rows, ledger] = await Promise.all([LeavePolicy.findOne({ key: 'company' }).lean(), LeaveBalance.find({ employee: employee._id, year }).lean(), LeaveLedger.find({ employee: employee._id, year }).sort({ createdAt: -1 }).limit(200).lean()]);
  const balances = (policy?.leaveTypes || []).filter((item) => item.isActive).map((type) => {
    const row = rows.find((item) => item.leaveTypeCode === type.code);
    return { leaveTypeCode: type.code, name: type.name, isPaid: type.isPaid, balanceTracked: type.balanceTracked, balanceDays: type.balanceTracked ? Number(row?.balanceDays || 0) : null, annualEntitlementDays: type.annualEntitlementDays, monthlyAccrualDays: type.monthlyAccrualDays };
  });
  return { year, balances, ledger };
}
export async function myLeaveBalance(req, res) { res.json(await balancesFor(req.user)); }
export async function listLeaveBalances(req, res) {
  const filter = { role: 'employee', isActive: true };
  if (req.query.employeeId) { const found = await User.findOne({ employeeId: String(req.query.employeeId), role: 'employee' }); if (!found) return res.status(404).json({ message: 'Employee not found' }); filter._id = found.id; }
  const year = await companyCalendarYear();
  const [employees, policy, rows] = await Promise.all([User.find(filter).select('name employeeId department').sort({ employeeId: 1 }).limit(1000).lean(), LeavePolicy.findOne({ key: 'company' }).lean(), LeaveBalance.find({ year }).lean()]);
  const items = employees.map((employee) => ({ employee, year, balances: (policy?.leaveTypes || []).filter((type) => type.isActive).map((type) => ({ leaveTypeCode: type.code, name: type.name, isPaid: type.isPaid, balanceTracked: type.balanceTracked, balanceDays: type.balanceTracked ? Number(rows.find((row) => String(row.employee) === String(employee._id) && row.leaveTypeCode === type.code)?.balanceDays || 0) : null, annualEntitlementDays: type.annualEntitlementDays, monthlyAccrualDays: type.monthlyAccrualDays })) }));
  res.json({ items });
}
export async function myLeaveLedger(req, res) { res.json({ items: await LeaveLedger.find({ employee: req.user.id }).sort({ createdAt: -1 }).limit(300).lean() }); }
export async function employeeLeaveLedger(req, res) {
  const employee = await User.findOne({ employeeId: String(req.params.employeeId), role: 'employee' }).select('_id'); if (!employee) return res.status(404).json({ message: 'Employee not found' });
  res.json({ items: await LeaveLedger.find({ employee: employee.id }).sort({ createdAt: -1 }).limit(500).lean() });
}

export async function createLeaveRequest(req, res) {
  if (!['employee', 'hr'].includes(req.user.role)) return res.status(403).json({ message: 'Employees and HR may submit their own leave requests' });
  const parsed = z.object({ leaveTypeCode: z.string().trim().min(2).max(40), startDate: dateSchema, endDate: dateSchema, duration: z.enum(['full', 'half_am', 'half_pm']).default('full'), reason: z.string().trim().min(8).max(1000), attachmentId: z.string().regex(/^[a-f\d]{24}$/i).optional() }).safeParse(req.body);
  if (!parsed.success || parsed.data.endDate < parsed.data.startDate) return res.status(400).json({ message: 'Provide a leave type, valid dates, duration and reason' });
  if (yearOf(parsed.data.startDate) !== yearOf(parsed.data.endDate)) return res.status(400).json({ message: 'Submit separate leave requests for dates in different calendar years so each annual balance is accounted correctly' });
  const policy = await LeavePolicy.findOne({ key: 'company', isConfigured: true }).lean(); if (!policy) return res.status(503).json({ message: 'Admin must save the proposed leave policy first' });
  const type = policy.leaveTypes.find((item) => item.code === parsed.data.leaveTypeCode.toLowerCase() && item.isActive); if (!type) return res.status(400).json({ message: 'Choose an active leave type configured by the company' });
  if (!type.requiresApproval && policy.approvalStatus !== 'company_approved') return res.status(409).json({ message: 'Automatic approval is unavailable until the proposed leave policy is company approved' });
  const timezone = await AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean();
  let today = new Date().toISOString().slice(0, 10); if (timezone?.timeZone) today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone.timeZone }).format(new Date());
  if (parsed.data.startDate < today && type.minNoticeDays > 0) return res.status(400).json({ message: 'This leave type does not permit a past start date under its configured notice rule' });
  const minStart = new Date(`${today}T00:00:00.000Z`); minStart.setUTCDate(minStart.getUTCDate() + type.minNoticeDays); const earliest = minStart.toISOString().slice(0, 10);
  if (parsed.data.startDate < earliest) return res.status(400).json({ message: `This leave type requires at least ${type.minNoticeDays} days of notice` });
  if (type.attachmentRequired && !parsed.data.attachmentId) return res.status(400).json({ message: 'An attachment is required for this leave type' });
  if (parsed.data.attachmentId) { const attachment = await LeaveAttachment.findOne({ _id: parsed.data.attachmentId, owner: req.user.id }); if (!attachment) return res.status(400).json({ message: 'The selected attachment is unavailable' }); }
  let breakdown;
  try { breakdown = await buildLeaveDateBreakdown(req.user, parsed.data.startDate, parsed.data.endDate, parsed.data.duration); }
  catch (error) { return res.status(409).json({ message: parseError(error) }); }
  const existing = await LeaveRequest.find({ employee: req.user.id, status: { $in: ['pending', 'approved'] }, startDate: { $lte: parsed.data.endDate }, endDate: { $gte: parsed.data.startDate } }).select('dateBreakdown startDate endDate').lean();
  const newWorking = new Set(breakdown.days.filter((day) => day.fraction > 0).map((day) => day.date));
  const overlapping = existing.some((request) => request.dateBreakdown?.length ? request.dateBreakdown.some((day) => day.fraction > 0 && newWorking.has(day.date)) : true);
  if (overlapping) return res.status(409).json({ message: 'A pending or approved leave request overlaps a working date in this range' });
  if (type.balanceTracked) {
    const year = yearOf(parsed.data.startDate); const balance = await LeaveBalance.findOne({ employee: req.user.id, leaveTypeCode: type.code, year }).lean();
    const pending = await LeaveRequest.aggregate([{ $match: { employee: req.user._id, leaveTypeCode: type.code, status: 'pending', startDate: { $regex: `^${year}-` } } }, { $group: { _id: null, days: { $sum: '$requestedDays' } } }]);
    const available = Number(balance?.balanceDays || 0) - Number(pending[0]?.days || 0);
    if (available + 1e-8 < breakdown.requestedDays) return res.status(409).json({ message: `Insufficient ${type.name} balance. Available: ${Math.max(0, available)} day(s); requested: ${breakdown.requestedDays}.` });
  }
  const requestId = new mongoose.Types.ObjectId();
  const item = await LeaveRequest.create({ _id: requestId, employee: req.user.id, leaveTypeCode: type.code, startDate: parsed.data.startDate, endDate: parsed.data.endDate, duration: parsed.data.duration, requestedDays: breakdown.requestedDays, dateBreakdown: breakdown.days, attachment: parsed.data.attachmentId, reason: parsed.data.reason, decisionHistory: [{ action: 'submitted', actor: req.user.id, at: new Date() }] });
  try {
    await LeaveDateReservation.init();
    await LeaveDateReservation.insertMany([...newWorking].map((date) => ({ employee: req.user.id, date, request: requestId })), { ordered: true });
  } catch (error) {
    await Promise.all([LeaveDateReservation.deleteMany({ request: requestId }), LeaveRequest.deleteOne({ _id: requestId })]);
    if (error.code === 11000 || error.writeErrors?.some((item) => item.code === 11000)) return res.status(409).json({ message: 'A pending or approved leave request already reserves one or more working dates in this range' });
    throw error;
  }
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'leave.requested', entityType: 'leave-request', entityId: String(item.id), metadata: { leaveTypeCode: item.leaveTypeCode, startDate: item.startDate, endDate: item.endDate, requestedDays: item.requestedDays } });
  if (!type.requiresApproval) {
    item.accountingState = 'processing'; item.reviewedBy = req.user.id; item.reviewedAt = new Date(); item.reviewRemarks = 'Automatically approved by configured leave policy'; item.isPaidAtApproval = type.isPaid; await item.save();
    const result = await approveItem(item, type, req.user.id, 'Automatically approved by configured leave policy');
    if (result.error) { await LeaveRequest.updateOne({ _id: item.id, accountingState: 'processing' }, { $set: { accountingState: 'idle' }, $unset: { reviewedBy: 1, reviewedAt: 1, reviewRemarks: 1, isPaidAtApproval: 1 } }); return res.status(result.status).json({ message: result.error }); }
    item.status = 'approved'; item.accountingState = 'idle'; item.decisionHistory.push({ action: 'approved', actor: req.user.id, at: item.reviewedAt, remarks: item.reviewRemarks }); await item.save();
    await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'leave.automatically-approved', entityType: 'leave-request', entityId: String(item.id), metadata: { leaveTypeCode: item.leaveTypeCode, requestedDays: item.requestedDays } });
  }
  await notifyEmployeeEvent({ employee: item.employee, title: 'Leave request submitted', message: `Your ${type.name} request for ${item.startDate} was submitted.`, category: 'leave', sourceType: 'leave', sourceId: item.id, event: 'submitted' });
  if (item.status === 'approved') await notifyEmployeeEvent({ employee: item.employee, title: 'Leave request approved', message: `Your ${type.name} request for ${item.startDate} was approved.`, category: 'leave', sourceType: 'leave', sourceId: item.id, event: 'approved' });
  res.status(201).json({ item });
}
export async function listMyLeave(req, res) { res.json({ items: await LeaveRequest.find({ employee: req.user.id }).populate('attachment', 'originalName contentType').sort({ startDate: -1, createdAt: -1 }).limit(300).lean() }); }
export async function listLeave(_req, res) { res.json({ items: await LeaveRequest.find().populate('employee', 'name employeeId department').populate('reviewedBy', 'name role').populate('attachment', 'originalName contentType').sort({ createdAt: -1 }).limit(1000).lean() }); }
async function approveItem(item, type, actorId, remarks) {
  const units = Number(item.requestedDays || 0); const year = yearOf(item.startDate);
  if (type.balanceTracked) {
    const result = await postLeaveBalanceOperation({ employee: item.employee, leaveTypeCode: type.code, year, delta: -units, period: item.startDate.slice(0, 7), action: type.isPaid ? 'usage' : 'lwp', idempotencyKey: `leave:${item.id}:approved`, reason: remarks || 'Approved leave usage', actor: actorId, reference: item.id });
    if (result.insufficient) return { status: 409, error: `Insufficient ${type.name} balance to approve this request` };
  } else {
    const days = type.isPaid ? 0 : units;
    await LeaveLedger.updateOne({ idempotencyKey: `leave:${item.id}:approved` }, { $setOnInsert: { employee: item.employee, leaveTypeCode: type.code, year, period: item.startDate.slice(0, 7), action: type.isPaid ? 'usage' : 'lwp', days, reference: item.id, idempotencyKey: `leave:${item.id}:approved`, reason: remarks || (type.isPaid ? 'Approved leave usage' : 'Approved leave without pay'), actor: actorId } }, { upsert: true });
  }
  return {};
}
export async function decideLeave(req, res) {
  const parsed = z.object({ decision: z.enum(['approve', 'reject']), remarks: z.string().trim().max(1000).optional() }).superRefine((value, ctx) => { if (value.decision === 'reject' && (value.remarks || '').trim().length < 5) ctx.addIssue({ code: 'custom', message: 'Rejection remarks are required' }); }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose approve or reject and provide optional remarks' });
  const item = await LeaveRequest.findById(req.params.requestId); if (!item || item.status !== 'pending') return res.status(404).json({ message: 'Pending leave request not found' });
  if (String(item.employee) === String(req.user.id)) return res.status(403).json({ message: 'You cannot approve or reject your own leave request' });
  const requester = await User.findById(item.employee).select('role');
  if (requester?.role === 'hr' && req.user.role !== 'admin') return res.status(403).json({ message: 'Only Admin may decide HR leave requests' });
  const policy = await LeavePolicy.findOne({ key: 'company', isConfigured: true }); if (!policy) return res.status(503).json({ message: 'Leave policy is not configured by an Admin' });
  const type = policy.leaveTypes.find((entry) => entry.code === item.leaveTypeCode); if (!type) return res.status(409).json({ message: 'The leave type is no longer configured; resolve the policy history first' });
  if (parsed.data.decision === 'approve' && policy.approvalStatus !== 'company_approved') return res.status(409).json({ message: 'The proposed leave policy must receive explicit company approval before requests can be approved' });
  const status = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
  const reviewedAt = new Date();
  const updated = await LeaveRequest.findOneAndUpdate({ _id: item.id, status: 'pending', $or: [{ accountingState: 'idle' }, { accountingState: { $exists: false } }] }, { $set: { ...(status === 'approved' ? { accountingState: 'processing' } : { status }), reviewedBy: req.user.id, reviewedAt, reviewRemarks: parsed.data.remarks || '', ...(status === 'approved' ? { isPaidAtApproval: type.isPaid } : {}) }, $push: { decisionHistory: { action: status, actor: req.user.id, at: reviewedAt, remarks: parsed.data.remarks || '' } } }, { new: true });
  if (!updated) return res.status(409).json({ message: 'This leave request was already reviewed' });
  if (status === 'approved') {
    const result = await approveItem(updated, type, req.user.id, parsed.data.remarks || 'Approved by HR/Admin');
    if (result.error) { await LeaveRequest.updateOne({ _id: updated.id, status: 'pending', accountingState: 'processing', reviewedBy: req.user.id }, { $set: { accountingState: 'idle' }, $unset: { reviewedBy: 1, reviewedAt: 1, reviewRemarks: 1, isPaidAtApproval: 1 } }); return res.status(result.status).json({ message: result.error }); }
    updated.status = 'approved'; updated.accountingState = 'idle'; await updated.save();
    await LeaveDateReservation.deleteMany({ request: item.id });
  } else await LeaveDateReservation.deleteMany({ request: item.id });
  await recordAudit({ actor: req.user.id, subject: item.employee, action: `leave.${status}`, entityType: 'leave-request', entityId: String(item.id), metadata: { startDate: item.startDate, endDate: item.endDate, requestedDays: item.requestedDays, remarks: parsed.data.remarks || '' } });
  await notifyEmployeeEvent({ employee: item.employee, title: `Leave request ${status}`, message: `Your ${type.name} request for ${item.startDate} was ${status}.${parsed.data.remarks ? ` Remarks: ${parsed.data.remarks}` : ''}`, category: 'leave', sourceType: 'leave', sourceId: item.id, event: status });
  res.json({ item: updated });
}
export async function cancelMyLeave(req, res) {
  const cancelledAt = new Date();
  const item = await LeaveRequest.findOneAndUpdate({ _id: req.params.requestId, employee: req.user.id, status: 'pending' }, { $set: { status: 'cancelled', cancelledAt }, $push: { decisionHistory: { action: 'cancelled', actor: req.user.id, at: cancelledAt } } }, { new: true });
  if (!item) return res.status(404).json({ message: 'Pending leave request not found for this account' });
  await LeaveDateReservation.deleteMany({ request: item.id });
  await LeaveLedger.create({ employee: req.user.id, leaveTypeCode: item.leaveTypeCode, year: yearOf(item.startDate), period: item.startDate.slice(0, 7), action: 'cancellation', days: 0, reference: item.id, idempotencyKey: `leave:${item.id}:cancelled`, reason: 'Employee cancelled pending leave request', actor: req.user.id });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'leave.cancelled', entityType: 'leave-request', entityId: String(item.id), metadata: { startDate: item.startDate, endDate: item.endDate } });
  res.json({ item });
}

export async function runLeaveAccrual(req, res) {
  const parsed = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide an accrual period as YYYY-MM' });
  const policy = await LeavePolicy.findOne({ key: 'company', isConfigured: true }).lean(); if (!policy || policy.approvalStatus !== 'company_approved') return res.status(409).json({ message: 'Admin must save and explicitly approve the leave policy before accrual' });
  const [year, month] = parsed.data.period.split('-').map(Number); const employees = await User.find({ role: { $in: ['employee', 'hr'] }, isActive: true }).select('_id').lean(); let created = 0; let skipped = 0;
  for (const employee of employees) for (const type of policy.leaveTypes.filter((item) => item.isActive && item.balanceTracked && item.isPaid)) {
    const monthlyAccrual = Number(type.monthlyAccrualDays || 0);
    const monthlyKey = `accrual:${employee._id}:${type.code}:${parsed.data.period}`;
    if (monthlyAccrual > 0 && await LeaveLedger.exists({ idempotencyKey: monthlyKey })) { skipped += 1; continue; }
    const accruedThisYear = await LeaveLedger.aggregate([{ $match: { employee: employee._id, leaveTypeCode: type.code, year, action: { $in: ['accrual', 'carry_forward'] } } }, { $group: { _id: null, days: { $sum: '$days' } } }]);
    const annualGrant = monthlyAccrual === 0 && Number(type.annualEntitlementDays || 0) > Number(accruedThisYear[0]?.days || 0);
    if (monthlyAccrual <= 0 && !annualGrant) continue;
    const key = annualGrant ? `annual-accrual:${employee._id}:${type.code}:${year}` : monthlyKey;
    if (annualGrant && await LeaveLedger.exists({ idempotencyKey: key })) { skipped += 1; continue; }
    const grantAmount = annualGrant ? Number(type.annualEntitlementDays) : monthlyAccrual;
    const annualRemaining = type.annualEntitlementDays == null ? grantAmount : Math.max(0, type.annualEntitlementDays - Number(accruedThisYear[0]?.days || 0));
    const currentBalance = await LeaveBalance.findOne({ employee: employee._id, leaveTypeCode: type.code, year });
    const capRemaining = type.maxBalanceDays == null ? grantAmount : Math.max(0, type.maxBalanceDays - Number(currentBalance?.balanceDays || 0));
    const amount = Math.min(grantAmount, annualRemaining, capRemaining);
    if (amount <= 0) {
      await LeaveLedger.updateOne({ idempotencyKey: key }, { $setOnInsert: { employee: employee._id, leaveTypeCode: type.code, year, period: parsed.data.period, action: 'accrual', days: 0, balanceAfter: Number(currentBalance?.balanceDays || 0), idempotencyKey: key, reason: annualGrant ? 'Annual entitlement already fully credited or capped' : 'Monthly accrual capped by configured policy', actor: req.user.id } }, { upsert: true }); skipped += 1;
      continue;
    }
    const posted = await postLeaveBalanceOperation({ employee: employee._id, leaveTypeCode: type.code, year, delta: amount, period: parsed.data.period, action: 'accrual', idempotencyKey: key, reason: annualGrant ? 'Configured annual leave grant' : 'Configured monthly leave accrual', actor: req.user.id, maxBalanceDays: type.maxBalanceDays });
    if (posted.created) created += 1; else skipped += 1;
  }
  if (month === 1) {
    for (const employee of employees) for (const type of policy.leaveTypes.filter((item) => item.isActive && item.balanceTracked && item.carryForwardAllowed && item.carryForwardLimitDays > 0)) {
      const key = `carry:${employee._id}:${type.code}:${year}`; if (await LeaveLedger.exists({ idempotencyKey: key })) continue;
      const previous = await LeaveBalance.findOne({ employee: employee._id, leaveTypeCode: type.code, year: year - 1 }).lean(); const amount = Math.min(Number(previous?.balanceDays || 0), type.carryForwardLimitDays);
      const current = await LeaveBalance.findOne({ employee: employee._id, leaveTypeCode: type.code, year }).lean();
      const credit = Math.min(amount, type.maxBalanceDays == null ? amount : Math.max(0, type.maxBalanceDays - Number(current?.balanceDays || 0)));
      if (credit > 0) await postLeaveBalanceOperation({ employee: employee._id, leaveTypeCode: type.code, year, delta: credit, period: parsed.data.period, action: 'carry_forward', idempotencyKey: key, reason: 'Configured annual carry-forward', actor: req.user.id, maxBalanceDays: type.maxBalanceDays });
      else await LeaveLedger.updateOne({ idempotencyKey: key }, { $setOnInsert: { employee: employee._id, leaveTypeCode: type.code, year, period: parsed.data.period, action: 'carry_forward', days: 0, balanceAfter: Number(current?.balanceDays || 0), idempotencyKey: key, reason: 'No eligible balance could be carried forward under the configured limits', actor: req.user.id } }, { upsert: true });
    }
  }
  await recordAudit({ actor: req.user.id, action: 'leave.accrual-run', entityType: 'leave-accrual', entityId: parsed.data.period, metadata: { created, skipped, employeeCount: employees.length } }); res.json({ period: parsed.data.period, created, skipped, employees: employees.length });
}
export async function adjustLeaveBalance(req, res) {
  const parsed = z.object({ leaveTypeCode: z.string().trim().min(2).max(40), year: z.number().int().min(2000).max(2200), days: z.number().finite().min(-366).max(366).refine((value) => value !== 0), reason: z.string().trim().min(5).max(1000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a leave type, year, non-zero adjustment and reason' });
  const employee = await User.findOne({ employeeId: req.params.employeeId, role: 'employee', isActive: true }); if (!employee) return res.status(404).json({ message: 'Active employee not found' });
  const type = await LeavePolicy.findOne({ key: 'company' }).then((policy) => policy?.leaveTypes.find((item) => item.code === parsed.data.leaveTypeCode)); if (!type?.balanceTracked || !type.isPaid) return res.status(400).json({ message: 'This leave type does not have a tracked paid balance' });
  const idempotencyKey = `adjust:${employee.id}:${type.code}:${crypto.randomUUID()}`;
  const posted = await postLeaveBalanceOperation({ employee: employee.id, leaveTypeCode: type.code, year: parsed.data.year, delta: parsed.data.days, period: `${parsed.data.year}-adjustment`, action: 'adjustment', idempotencyKey, reason: parsed.data.reason, actor: req.user.id, maxBalanceDays: type.maxBalanceDays });
  if (posted.insufficient) return res.status(409).json({ message: parsed.data.days < 0 ? 'Adjustment would make the leave balance negative' : 'Adjustment would exceed the configured maximum balance' });
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'leave.balance-adjusted', entityType: 'leave-ledger', entityId: String(posted.item.id), metadata: { leaveTypeCode: type.code, year: parsed.data.year, days: parsed.data.days, reason: parsed.data.reason } }); res.json({ item: posted.item, balance: posted.balance });
}

const calendarFields = z.object({ code: z.string().trim().regex(/^[a-z0-9_-]{2,40}$/), name: z.string().trim().min(2).max(120), departments: z.array(z.string().trim().min(1).max(100)).max(100), locations: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(100), weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7).refine((items) => new Set(items).size === items.length), isDefault: z.boolean(), isActive: z.boolean() });
const calendarSchema = calendarFields.extend({ departments: calendarFields.shape.departments.default([]), locations: calendarFields.shape.locations.default([]), isDefault: z.boolean().default(false), isActive: z.boolean().default(true) });
const calendarUpdateSchema = calendarFields.partial();
const holidayFields = z.object({ calendarId: z.string().regex(/^[a-f\d]{24}$/i), date: dateSchema, name: z.string().trim().min(2).max(120), departments: z.array(z.string().trim().min(1).max(100)).max(100), locations: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(100), isActive: z.boolean() });
const holidaySchema = holidayFields.extend({ departments: holidayFields.shape.departments.default([]), locations: holidayFields.shape.locations.default([]), isActive: z.boolean().default(true) });
const holidayUpdateSchema = holidayFields.omit({ calendarId: true }).partial();
export async function listHolidayCalendars(_req, res) { res.json({ items: await HolidayCalendar.find().populate('locations', 'name').sort({ isDefault: -1, name: 1 }).lean() }); }
export async function createHolidayCalendar(req, res) {
  const parsed = calendarSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide a valid calendar, departments, locations and weekly offs' });
  if (parsed.data.locations.length && await WorkLocation.countDocuments({ _id: { $in: parsed.data.locations }, isActive: true }) !== parsed.data.locations.length) return res.status(400).json({ message: 'Every selected location must be active' });
  try {
    if (await HolidayCalendar.exists({ code: parsed.data.code.toLowerCase() })) return res.status(409).json({ message: 'Calendar code is already in use' });
    if (parsed.data.isDefault) await HolidayCalendar.updateMany({ isDefault: true }, { $set: { isDefault: false } });
    const item = await HolidayCalendar.create({ ...parsed.data, code: parsed.data.code.toLowerCase(), createdBy: req.user.id }); await recordAudit({ actor: req.user.id, action: 'holiday-calendar.created', entityType: 'holiday-calendar', entityId: String(item.id), metadata: { code: item.code } }); res.status(201).json({ item });
  } catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'Calendar code is already in use' }); throw error; }
}
export async function updateHolidayCalendar(req, res) {
  const parsed = calendarUpdateSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide valid calendar changes' });
  if (!await HolidayCalendar.exists({ _id: req.params.calendarId })) return res.status(404).json({ message: 'Holiday calendar not found' });
  if (parsed.data.code && await HolidayCalendar.exists({ code: parsed.data.code.toLowerCase(), _id: { $ne: req.params.calendarId } })) return res.status(409).json({ message: 'Calendar code is already in use' });
  if (parsed.data.locations?.length && await WorkLocation.countDocuments({ _id: { $in: parsed.data.locations }, isActive: true }) !== parsed.data.locations.length) return res.status(400).json({ message: 'Every selected location must be active' });
  if (parsed.data.isDefault) await HolidayCalendar.updateMany({ isDefault: true, _id: { $ne: req.params.calendarId } }, { $set: { isDefault: false } });
  const item = await HolidayCalendar.findByIdAndUpdate(req.params.calendarId, { $set: { ...parsed.data, ...(parsed.data.code ? { code: parsed.data.code.toLowerCase() } : {}) } }, { new: true, runValidators: true }); if (!item) return res.status(404).json({ message: 'Holiday calendar not found' });
  await recordAudit({ actor: req.user.id, action: 'holiday-calendar.updated', entityType: 'holiday-calendar', entityId: String(item.id), metadata: { changes: Object.keys(parsed.data) } }); res.json({ item });
}
export async function deactivateHolidayCalendar(req, res) {
  const item = await HolidayCalendar.findByIdAndUpdate(req.params.calendarId, { $set: { isActive: false, isDefault: false } }, { new: true }); if (!item) return res.status(404).json({ message: 'Holiday calendar not found' });
  await recordAudit({ actor: req.user.id, action: 'holiday-calendar.deactivated', entityType: 'holiday-calendar', entityId: String(item.id) }); res.json({ item });
}
export async function listHolidays(req, res) {
  const query = {}; if (req.query.calendarId) query.calendar = String(req.query.calendarId); if (req.query.from || req.query.to) query.date = { ...(req.query.from ? { $gte: String(req.query.from) } : {}), ...(req.query.to ? { $lte: String(req.query.to) } : {}) };
  res.json({ items: await Holiday.find(query).populate('calendar', 'code name').populate('locations', 'name').sort({ date: 1 }).limit(1000).lean() });
}
export async function createHoliday(req, res) {
  const parsed = holidaySchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide a valid holiday date, name and calendar' });
  const calendar = await HolidayCalendar.findOne({ _id: parsed.data.calendarId, isActive: true }); if (!calendar) return res.status(404).json({ message: 'Active holiday calendar not found' });
  if (parsed.data.locations.length && await WorkLocation.countDocuments({ _id: { $in: parsed.data.locations }, isActive: true }) !== parsed.data.locations.length) return res.status(400).json({ message: 'Every selected location must be active' });
  try { const item = await Holiday.create({ ...parsed.data, calendar: calendar.id, createdBy: req.user.id }); await recordAudit({ actor: req.user.id, action: 'holiday.created', entityType: 'holiday', entityId: String(item.id), metadata: { calendar: calendar.code, date: item.date } }); res.status(201).json({ item }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'This named holiday already exists on the selected calendar and date' }); throw error; }
}
export async function updateHoliday(req, res) {
  const parsed = holidayUpdateSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide valid holiday changes' });
  if (parsed.data.locations?.length && await WorkLocation.countDocuments({ _id: { $in: parsed.data.locations }, isActive: true }) !== parsed.data.locations.length) return res.status(400).json({ message: 'Every selected location must be active' });
  const item = await Holiday.findByIdAndUpdate(req.params.holidayId, { $set: parsed.data }, { new: true, runValidators: true }); if (!item) return res.status(404).json({ message: 'Holiday not found' });
  await recordAudit({ actor: req.user.id, action: 'holiday.updated', entityType: 'holiday', entityId: String(item.id), metadata: { changes: Object.keys(parsed.data) } }); res.json({ item });
}
export async function deactivateHoliday(req, res) {
  const item = await Holiday.findByIdAndUpdate(req.params.holidayId, { $set: { isActive: false } }, { new: true }); if (!item) return res.status(404).json({ message: 'Holiday not found' });
  await recordAudit({ actor: req.user.id, action: 'holiday.deactivated', entityType: 'holiday', entityId: String(item.id) }); res.json({ item });
}

export async function createOvertimeRequest(req, res) {
  if (!['employee', 'hr'].includes(req.user.role)) return res.status(403).json({ message: 'Employees and HR may submit their own overtime requests' });
  const parsed = z.object({ date: dateSchema, hours: z.number().finite().min(0.25).max(24), reason: z.string().trim().min(8).max(1000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid date, requested hours and reason' });
  const policy = await PayrollSettings.findOne({ key: 'default', isConfigured: true }); if (!policy || !policy.overtimeEnabled) return res.status(503).json({ message: 'The company has not configured an overtime request policy' });
  const item = await OvertimeRequest.create({ employee: req.user.id, ...parsed.data }); await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'overtime.requested', entityType: 'overtime-request', entityId: String(item.id), metadata: { date: item.date, hours: item.hours } }); res.status(201).json({ item });
}
export async function listMyOvertime(req, res) { res.json({ items: await OvertimeRequest.find({ employee: req.user.id }).sort({ date: -1, createdAt: -1 }).limit(200).lean() }); }
export async function listOvertime(_req, res) { res.json({ items: await OvertimeRequest.find().populate('employee', 'name employeeId department').populate('reviewedBy', 'name role').sort({ createdAt: -1 }).limit(1000).lean() }); }
export async function decideOvertime(req, res) {
  const parsed = z.object({ decision: z.enum(['approve', 'reject']) }).safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Choose approve or reject' });
  const policy = await PayrollSettings.findOne({ key: 'default', isConfigured: true }); if (!policy || !policy.overtimeEnabled) return res.status(503).json({ message: 'The company has not configured an overtime request policy' });
  const pending = await OvertimeRequest.findOne({ _id: req.params.requestId, status: 'pending' }); if (!pending) return res.status(404).json({ message: 'Pending overtime request not found' });
  if (String(pending.employee) === String(req.user.id)) return res.status(403).json({ message: 'You cannot approve or reject your own overtime request' });
  const requester = await User.findById(pending.employee).select('role');
  if (requester?.role === 'hr' && req.user.role !== 'admin') return res.status(403).json({ message: 'Only Admin may decide HR overtime requests' });
  const item = await OvertimeRequest.findOneAndUpdate({ _id: pending.id, status: 'pending' }, { $set: { status: parsed.data.decision === 'approve' ? 'approved' : 'rejected', reviewedBy: req.user.id, reviewedAt: new Date() } }, { new: true }); if (!item) return res.status(404).json({ message: 'Pending overtime request not found' });
  await recordAudit({ actor: req.user.id, subject: item.employee, action: `overtime.${parsed.data.decision === 'approve' ? 'approved' : 'rejected'}`, entityType: 'overtime-request', entityId: String(item.id), metadata: { date: item.date, hours: item.hours } }); res.json({ item });
}
