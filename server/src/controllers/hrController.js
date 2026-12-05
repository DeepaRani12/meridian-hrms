import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import Profile from '../models/FaceProfile.js';
import Attempt from '../models/FaceAttemptLog.js';
import { publicUser } from './authController.js';
import { recordAudit } from '../services/auditService.js';
import AttendanceCorrection from '../models/AttendanceCorrection.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import LeaveRequest from '../models/LeaveRequest.js';
import LeavePolicy from '../models/LeavePolicy.js';
import { localDateTimeToUtc } from '../services/timeZone.js';
import { config } from '../config.js';
import { FACE_MATCHING_OPERATIONAL, isFaceProfileUsable } from '../services/faceModel.js';

const fields = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(32).optional(),
  department: z.string().trim().min(2).max(100),
  designation: z.string().trim().min(2).max(100),
  joiningDate: z.string().date(),
  role: z.enum(['hr', 'employee']).optional(),
  isActive: z.boolean().optional(),
});
const createFields = fields.extend({ role: z.enum(['hr', 'employee']).default('employee') });

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phoneKey = (value) => value ? value.replace(/\D/g, '') : undefined;
const localDate = (date = new Date(), timeZone = 'Asia/Kolkata') => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

function employeeId() {
  return `EMP${randomBytes(5).toString('hex').toUpperCase()}`;
}

export async function employees(req, res) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const filter = { role: { $in: ['hr', 'employee'] } };
  if (req.query.active === 'true') filter.isActive = true;
  if (req.query.active === 'false') filter.isActive = false;
  if (['hr', 'employee'].includes(req.query.role)) filter.role = req.query.role;
  if (req.query.department) filter.department = String(req.query.department);
  const q = String(req.query.search || '').trim().slice(0, 100);
  if (q) {
    const expression = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: expression }, { email: expression }, { employeeId: expression }, { department: expression }, { designation: expression }];
  }
  const sortKey = ['name', 'email', 'employeeId', 'department', 'joiningDate', 'createdAt'].includes(req.query.sort) ? req.query.sort : 'createdAt';
  const sortDirection = req.query.direction === 'asc' ? 1 : -1;
  const [items, total, profiles] = await Promise.all([
    User.find(filter).select('-password').sort({ [sortKey]: sortDirection, _id: 1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
    Profile.find({ isActive: true }).select('employee consentVersion modelVersion isActive'),
  ]);
  const profileByEmployee = new Map(profiles.map((profile) => [String(profile.employee), profile]));
  res.json({ items: items.map((user) => {
    const profile = profileByEmployee.get(String(user.id));
    return {
      ...user.toJSON(),
      faceEnrolled: isFaceProfileUsable(profile, config.faceConsentVersion),
      storedFaceProfile: Boolean(profile),
      faceMatchingAvailable: FACE_MATCHING_OPERATIONAL,
    };
  }), total, page, pages: Math.ceil(total / limit) });
}

export async function createEmployee(req, res) {
  const parsed = createFields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Check the employee details and try again' });
  const data = parsed.data;
  const email = data.email.toLowerCase();
  if (await User.exists({ email })) return res.status(409).json({ message: 'An account with this email already exists' });
  const normalizedPhone = phoneKey(data.phone);
  if (normalizedPhone && await User.exists({ phoneKey: normalizedPhone })) return res.status(409).json({ message: 'An account with this phone number already exists' });

  const temporaryPassword = randomBytes(18).toString('base64url');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const user = await User.create({
        ...data,
        email,
        employeeId: employeeId(),
        ...(normalizedPhone ? { phoneKey: normalizedPhone } : {}),
        password: await bcrypt.hash(temporaryPassword, 12),
        mustChangePassword: true,
      });
      await recordAudit({ actor: req.user.id, subject: user.id, action: 'employee.created', entityType: 'user', entityId: String(user.id), metadata: { role: user.role } });
      return res.status(201).json({ user: publicUser(user), temporaryPassword });
    } catch (error) {
      if (error.code === 11000) {
        if (error.keyPattern?.email) return res.status(409).json({ message: 'An account with this email already exists' });
        if (error.keyPattern?.phoneKey) return res.status(409).json({ message: 'An account with this phone number already exists' });
        if (error.keyPattern?.employeeId && attempt < 2) continue;
      }
      throw error;
    }
  }
  return res.status(503).json({ message: 'Could not allocate a unique employee ID; retry the request' });
}

export async function updateEmployee(req, res) {
  const parsed = fields.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid employee details' });
  const current = await User.findOne({ employeeId: req.params.id });
  if (!current || current.role === 'admin') return res.status(404).json({ message: 'Employee not found' });
  if (req.user.role === 'hr' && Object.hasOwn(parsed.data, 'role')) return res.status(403).json({ message: 'Only an Admin may change account roles' });
  if (parsed.data.email) {
    parsed.data.email = parsed.data.email.toLowerCase();
    if (await User.exists({ _id: { $ne: current._id }, email: parsed.data.email })) return res.status(409).json({ message: 'An account with this email already exists' });
  }
  if (Object.hasOwn(parsed.data, 'phone')) {
    const normalizedPhone = phoneKey(parsed.data.phone);
    if (normalizedPhone && await User.exists({ _id: { $ne: current._id }, phoneKey: normalizedPhone })) return res.status(409).json({ message: 'An account with this phone number already exists' });
    parsed.data.phoneKey = normalizedPhone;
  }
  Object.assign(current, parsed.data);
  await current.save();
  await recordAudit({ actor: req.user.id, subject: current.id, action: 'employee.updated', entityType: 'user', entityId: String(current.id), metadata: { changedFields: Object.keys(parsed.data) } });
  return res.json({ user: publicUser(current) });
}

export async function deleteEmployee(req, res) {
  const user = await User.findOne({ employeeId: req.params.id, role: { $in: ['hr', 'employee'] } });
  if (!user) return res.status(404).json({ message: 'Employee not found' });
  user.isActive = false;
  await user.save();
  await recordAudit({ actor: req.user.id, subject: user.id, action: 'employee.deactivated', entityType: 'user', entityId: String(user.id) });
  res.json({ success: true });
}

export async function attendanceList(req, res) {
  const filter = {};
  if (req.query.from || req.query.to) filter.date = { ...(req.query.from ? { $gte: req.query.from } : {}), ...(req.query.to ? { $lte: req.query.to } : {}) };
  if (req.query.employee) filter.employee = req.query.employee;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.method) {
    if (!['face', 'manual', 'device'].includes(req.query.method)) return res.status(400).json({ message: 'Unsupported attendance method filter' });
    filter.$or = [
      { method: req.query.method },
      { checkInMethod: req.query.method },
      { checkOutMethod: req.query.method },
    ];
  }
  const leaveFilter = { status: 'approved' };
  if (filter.employee) leaveFilter.employee = filter.employee;
  if (req.query.to || req.query.from) { leaveFilter.startDate = { ...(req.query.to ? { $lte: req.query.to } : {}) }; leaveFilter.endDate = { ...(req.query.from ? { $gte: req.query.from } : {}) }; }
  const [items, requests, policy] = await Promise.all([
    Attendance.find(filter).select('-checkInCredential -checkOutCredential').populate('employee', 'name employeeId department').sort({ date: -1, checkIn: -1, _id: -1 }).limit(500),
    LeaveRequest.find(leaveFilter).select('employee leaveTypeCode dateBreakdown isPaidAtApproval').populate('employee', 'name employeeId department').sort({ createdAt: -1 }).limit(1000).lean(),
    LeavePolicy.findOne({ key: 'company' }).select('leaveTypes').lean(),
  ]);
  const leaveTypes = new Map((policy?.leaveTypes || []).map((type) => [type.code, type.name]));
  const approvedLeave = requests.flatMap((request) => (request.dateBreakdown || []).filter((day) => Number(day.fraction) > 0 && (!req.query.from || day.date >= req.query.from) && (!req.query.to || day.date <= req.query.to)).map((day) => ({ employee: request.employee, date: day.date, leaveTypeCode: request.leaveTypeCode, leaveTypeName: leaveTypes.get(request.leaveTypeCode) || request.leaveTypeCode, fraction: Number(day.fraction), isPaid: request.isPaidAtApproval ?? Boolean(policy?.leaveTypes?.find((type) => type.code === request.leaveTypeCode)?.isPaid) })));
  res.json({ items, approvedLeave });
}

export async function myAttendance(req, res) {
  const [items, requests, policy] = await Promise.all([
    Attendance.find({ employee: req.user.id }).select('-checkInCredential -checkOutCredential').populate('employee', 'name employeeId department').sort({ date: -1, _id: -1 }).limit(100),
    LeaveRequest.find({ employee: req.user.id, status: 'approved' }).select('leaveTypeCode dateBreakdown isPaidAtApproval').sort({ createdAt: -1 }).limit(300).lean(),
    LeavePolicy.findOne({ key: 'company' }).select('leaveTypes').lean(),
  ]);
  const leaveTypes = new Map((policy?.leaveTypes || []).map((type) => [type.code, type]));
  const approvedLeave = requests.flatMap((request) => (request.dateBreakdown || []).filter((day) => Number(day.fraction) > 0).map((day) => ({ date: day.date, leaveTypeCode: request.leaveTypeCode, leaveTypeName: leaveTypes.get(request.leaveTypeCode)?.name || request.leaveTypeCode, fraction: Number(day.fraction), isPaid: request.isPaidAtApproval ?? Boolean(leaveTypes.get(request.leaveTypeCode)?.isPaid) })));
  res.json({ items, approvedLeave });
}

export async function manualAttendance(req, res) {
  const parsed = z.object({ employeeId: z.string().min(1), date: z.string().date(), checkIn: z.string().datetime().optional(), checkOut: z.string().datetime().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide an employee and valid date/time values' });
  const user = await User.findOne({ employeeId: parsed.data.employeeId, role: { $in: ['hr', 'employee'] }, isActive: true });
  if (!user) return res.status(404).json({ message: 'Active employee not found' });
  const policy = await AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone');
  if (!policy) return res.status(503).json({ message: 'An Admin must configure the company attendance timezone before manual attendance can be recorded' });
  const checkIn = parsed.data.checkIn ? new Date(parsed.data.checkIn) : new Date();
  const checkOut = parsed.data.checkOut ? new Date(parsed.data.checkOut) : undefined;
  if (localDate(checkIn, policy.timeZone) !== parsed.data.date) return res.status(400).json({ message: 'The attendance date must match the check-in date in the configured company timezone' });
  if (checkOut && checkOut <= checkIn) return res.status(400).json({ message: 'Check-out must be later than check-in' });
  try {
    const item = await Attendance.create({ employee: user.id, date: parsed.data.date, checkIn, checkOut, method: 'manual', checkInMethod: 'manual', ...(checkOut ? { checkOutMethod: 'manual' } : {}), workingHours: checkOut ? Math.max(0, (checkOut - checkIn) / 3600000) : 0 });
    await recordAudit({ actor: req.user.id, subject: user.id, action: 'attendance.manual-created', entityType: 'attendance', entityId: String(item.id), metadata: { date: item.date } });
    return res.status(201).json({ item });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Attendance already exists for that employee and date' });
    throw error;
  }
}

export async function createCorrection(req, res) {
  if (req.user.role !== 'employee' || !req.user.employeeId) return res.status(403).json({ message: 'Only an employee account may request a correction for its own attendance' });
  const parsed = z.object({
    date: z.string().date(),
    checkIn: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    checkOut: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    reason: z.string().trim().min(8).max(1000),
  }).refine((data) => data.checkIn || data.checkOut, 'At least one punch time is required').safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a date, at least one requested punch, and a correction reason' });
  const policy = await AttendancePolicy.findOne({ key: 'company', isConfigured: true });
  if (!policy) return res.status(503).json({ message: 'An Admin must configure the company timezone before requesting attendance corrections' });
  let requestedCheckIn;
  let requestedCheckOut;
  try {
    requestedCheckIn = parsed.data.checkIn ? localDateTimeToUtc(parsed.data.date, parsed.data.checkIn, policy.timeZone) : undefined;
    requestedCheckOut = parsed.data.checkOut ? localDateTimeToUtc(parsed.data.date, parsed.data.checkOut, policy.timeZone) : undefined;
  } catch {
    return res.status(400).json({ message: 'The requested local time is invalid for the configured company timezone' });
  }
  const current = await Attendance.findOne({ employee: req.user.id, date: parsed.data.date });
  if (!current && !requestedCheckIn) return res.status(400).json({ message: 'A check-in time is required when no attendance record exists' });
  const checkIn = requestedCheckIn || current?.checkIn;
  const checkOut = requestedCheckOut || current?.checkOut;
  if (checkIn && checkOut && checkOut <= checkIn) return res.status(400).json({ message: 'Check-out must be later than check-in' });
  const item = await AttendanceCorrection.create({ employee: req.user.id, date: parsed.data.date, requestedCheckIn, requestedCheckOut, reason: parsed.data.reason });
  await recordAudit({ actor: req.user.id, subject: req.user.id, action: 'attendance.correction-requested', entityType: 'attendance-correction', entityId: String(item.id), metadata: { date: item.date } });
  res.status(201).json({ item });
}

export async function listMyCorrections(req, res) {
  const items = await AttendanceCorrection.find({ employee: req.user.id }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ items });
}

export async function listCorrections(_req, res) {
  const items = await AttendanceCorrection.find().populate('employee', 'name employeeId department').populate('reviewedBy', 'name role').sort({ createdAt: -1 }).limit(500).lean();
  res.json({ items });
}

export async function decideCorrection(req, res) {
  const parsed = z.object({ decision: z.enum(['approve', 'reject']), reviewNote: z.string().trim().max(1000).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose approve or reject' });
  const correction = await AttendanceCorrection.findOneAndUpdate({ _id: req.params.correctionId, status: 'pending' }, { $set: { status: 'processing', reviewedBy: req.user.id, reviewedAt: new Date() } }, { new: true });
  if (!correction) return res.status(404).json({ message: 'Pending correction not found' });
  if (parsed.data.decision === 'reject') {
    correction.status = 'rejected';
    await correction.save();
    await recordAudit({ actor: req.user.id, subject: correction.employee, action: 'attendance.correction-rejected', entityType: 'attendance-correction', entityId: String(correction.id), metadata: { date: correction.date, note: parsed.data.reviewNote || '' } });
    return res.json({ item: correction });
  }
  const current = await Attendance.findOne({ employee: correction.employee, date: correction.date });
  const before = current ? { checkIn: current.checkIn, checkOut: current.checkOut, workingHours: current.workingHours, status: current.status } : undefined;
  const checkIn = correction.requestedCheckIn || current?.checkIn;
  const checkOut = correction.requestedCheckOut || current?.checkOut;
  if (!checkIn || (checkOut && checkOut <= checkIn)) {
    correction.status = 'pending'; correction.reviewedBy = undefined; correction.reviewedAt = undefined; await correction.save();
    return res.status(409).json({ message: 'The correction no longer forms a valid attendance record' });
  }
  try {
    const updated = current
      ? await Attendance.findOneAndUpdate({ _id: current.id }, { $set: {
        checkIn, checkOut, workingHours: checkOut ? (checkOut - checkIn) / 3600000 : 0,
        ...(correction.requestedCheckIn ? { checkInMethod: 'manual' } : {}),
        ...(correction.requestedCheckOut ? { checkOutMethod: 'manual' } : {}),
        method: 'manual',
      } }, { new: true, runValidators: true })
      : await Attendance.create({ employee: correction.employee, date: correction.date, checkIn, checkOut, checkInMethod: 'manual', ...(checkOut ? { checkOutMethod: 'manual' } : {}), workingHours: checkOut ? (checkOut - checkIn) / 3600000 : 0, method: 'manual', status: 'present' });
    correction.before = before;
    correction.after = { checkIn: updated.checkIn, checkOut: updated.checkOut, workingHours: updated.workingHours, status: updated.status };
    correction.status = 'approved';
    await correction.save();
    await recordAudit({ actor: req.user.id, subject: correction.employee, action: 'attendance.correction-approved', entityType: 'attendance-correction', entityId: String(correction.id), metadata: { date: correction.date, attendanceId: String(updated.id) } });
    return res.json({ item: correction, attendance: updated });
  } catch (error) {
    correction.status = 'pending'; correction.reviewedBy = undefined; correction.reviewedAt = undefined; await correction.save();
    if (error.code === 11000) return res.status(409).json({ message: 'Attendance already exists for this employee and date' });
    throw error;
  }
}

export async function dashboard(req, res) {
  const policy = await AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean();
  const today = policy?.timeZone ? localDate(new Date(), policy.timeZone) : null;
  const [totalEmployees, activeEmployees, presentToday, failedAttemptsToday, recent] = await Promise.all([
    User.countDocuments({ role: 'employee', isActive: true }),
    User.countDocuments({ role: { $in: ['hr', 'employee'] }, isActive: true }),
    today ? Attendance.countDocuments({ date: today }) : Promise.resolve(null),
    Attempt.countDocuments({ success: false, createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }),
    Attendance.find().select('-checkInCredential -checkOutCredential').populate('employee', 'name employeeId department').sort({ date: -1, checkIn: -1 }).limit(8),
  ]);
  res.json({ totalEmployees, activeEmployees, presentToday, attendancePolicyConfigured: Boolean(policy), faceMatchingAvailable: false, faceEnrolled: 0, failedAttemptsToday, recent });
}
