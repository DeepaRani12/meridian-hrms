import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import RawPunchEvent from '../models/RawPunchEvent.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import AttendanceMachine from '../models/AttendanceMachine.js';
import Profile from '../models/FaceProfile.js';
import Attempt from '../models/FaceAttemptLog.js';
import { publicUser } from './authController.js';
import { recordAudit } from '../services/auditService.js';
import AttendanceCorrection from '../models/AttendanceCorrection.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import HolidayCalendar from '../models/HolidayCalendar.js';
import LeaveRequest from '../models/LeaveRequest.js';
import LeavePolicy from '../models/LeavePolicy.js';
import WorkLocation from '../models/WorkLocation.js';
import WorkAssignment from '../models/WorkAssignment.js';
import Holiday from '../models/Holiday.js';
import { localDateTimeToUtc } from '../services/timeZone.js';
import { resolveCompanyTimeZone } from '../services/companyTimeZone.js';
import { config } from '../config.js';
import { buildAttendanceReportRows } from '../services/attendanceReport.js';
import { employeeSetupChecks, setupState } from './employeeManagementController.js';
import { FACE_MATCHING_OPERATIONAL, isFaceProfileUsable } from '../services/faceModel.js';
import {
  advanceEmployeeCodeCounter,
  allocateNextEmployeeCode,
  getEmployeeCodeMigrationPreview,
} from '../services/employeeIdService.js';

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
const employeeCode = z.string().trim().regex(/^\d{1,9}$/);
const updateFields = fields.partial().extend({ employeeId: employeeCode.optional() });

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phoneKey = (value) => value ? value.replace(/\D/g, '') : undefined;
const sameId = (left, right) => String(left?._id || left || '') === String(right?._id || right || '');
const localDate = (date = new Date(), timeZone = 'Asia/Kolkata') => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const localMinutes = (date, timeZone) => {
  if (!date) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(date));
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return value('hour') * 60 + value('minute');
};
const rawEvidenceLocation = (evidence) => evidence?.workLocation?._id || evidence?.workLocation || evidence?.location?._id || evidence?.location || null;
const isMachineRecord = (record) => record.checkInLocation?.source === 'attendance-machine' || record.checkOutLocation?.source === 'attendance-machine';
const attendanceSource = (record) => {
  if (isMachineRecord(record)) return 'machine';
  const methods = [record.checkInMethod, record.checkOutMethod, record.method].filter(Boolean);
  if (methods.includes('face')) return 'face';
  if (methods.includes('device')) return 'phone';
  return 'manual';
};

export async function employees(req, res) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const filter = { role: { $in: ['hr', 'employee'] } };
  if (req.query.active === 'true') filter.isActive = true;
  if (req.query.active === 'false') filter.isActive = false;
  if (['hr', 'employee'].includes(req.query.role)) filter.role = req.query.role;
  const departmentFilter = String(req.query.department || '').trim().slice(0, 100);
  if (departmentFilter) filter.department = new RegExp(`^\\s*${escapeRegex(departmentFilter)}\\s*$`, 'i');
  if (req.query.location) {
    if (!/^[a-f\d]{24}$/i.test(String(req.query.location))) return res.status(400).json({ message: 'Location filter must be a valid location ID' });
    filter.primaryWorkLocation = String(req.query.location);
  }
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

// Distinct department names for the directory filter, so the browser does not need
// to download every employee to build the list.
export async function employeeDepartments(_req, res) {
  const values = await User.distinct('department', { role: { $in: ['hr', 'employee'] } });
  const items = [...new Set(values.filter((value) => typeof value === 'string').map((value) => value.trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right));
  return res.json({ items });
}

export async function employeeIdMigrationPreview(_req, res) {
  return res.json(await getEmployeeCodeMigrationPreview());
}

export async function setPrimaryWorkLocation(req, res) {
  const parsed = z.object({ locationId: z.string().trim().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a valid primary work location' });
  const [employee, location] = await Promise.all([
    User.findOne({ _id: req.params.id, role: { $in: ['hr', 'employee'] } }),
    WorkLocation.findOne({ _id: parsed.data.locationId, isActive: true }).select('_id name'),
  ]);
  if (!employee) return res.status(404).json({ message: 'Employee not found' });
  if (!location) return res.status(404).json({ message: 'Choose an active work location' });
  employee.primaryWorkLocation = location.id;
  await employee.save();
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'employee.primary-location-updated', entityType: 'user', entityId: String(employee.id), metadata: { locationId: location.id } });
  return res.json({ employee: { _id: employee.id, employeeId: employee.employeeId, primaryWorkLocation: location } });
}

export async function setDepartmentPrimaryWorkLocation(req, res) {
  const parsed = z.object({
    department: z.string().trim().min(1).max(100),
    locationId: z.string().trim().min(1),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a department and active work location' });
  const location = await WorkLocation.findOne({ _id: parsed.data.locationId, isActive: true }).select('_id');
  if (!location) return res.status(404).json({ message: 'Choose an active work location' });
  const result = await User.updateMany(
    { role: { $in: ['hr', 'employee'] }, department: parsed.data.department, isActive: true },
    { $set: { primaryWorkLocation: location.id } },
  );
  await recordAudit({ actor: req.user.id, action: 'employee.primary-location-bulk-updated', entityType: 'user', metadata: { department: parsed.data.department, locationId: location.id, matchedCount: result.matchedCount, modifiedCount: result.modifiedCount } });
  return res.json({ matchedCount: result.matchedCount, modifiedCount: result.modifiedCount });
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
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let allocatedEmployeeId;
    try {
      allocatedEmployeeId = await allocateNextEmployeeCode();
    } catch (error) {
      if (error instanceof RangeError) return res.status(503).json({ message: error.message });
      throw error;
    }
    try {
      const user = await User.create({
        ...data,
        email,
        employeeId: allocatedEmployeeId,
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
        if (error.keyPattern?.employeeId || Object.hasOwn(error.keyValue || {}, 'employeeId')) {
          if (attempt < 4) continue;
          return res.status(503).json({ message: 'Could not allocate a unique employee ID; retry the request' });
        }
      }
      throw error;
    }
  }
  return res.status(503).json({ message: 'Could not allocate a unique employee ID; retry the request' });
}

export async function updateEmployee(req, res) {
  const parsed = updateFields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid employee details' });
  const current = await User.findOne({ employeeId: req.params.id });
  if (!current || current.role === 'admin') return res.status(404).json({ message: 'Employee not found' });
  if (req.user.role === 'hr' && Object.hasOwn(parsed.data, 'role')) return res.status(403).json({ message: 'Only an Admin may change account roles' });
  if (Object.hasOwn(parsed.data, 'employeeId') && req.user.role !== 'admin') return res.status(403).json({ message: 'Only an Admin may change employee codes' });
  const previousEmployeeId = current.employeeId;
  const employeeCodeChanged = Object.hasOwn(parsed.data, 'employeeId') && parsed.data.employeeId !== previousEmployeeId;
  if (employeeCodeChanged) {
    const duplicate = await User.exists({
      _id: { $ne: current._id },
      employeeId: { $regex: `^${escapeRegex(parsed.data.employeeId)}$`, $options: 'i' },
    });
    if (duplicate) return res.status(409).json({ message: 'That employee code is already in use' });
    await advanceEmployeeCodeCounter(parsed.data.employeeId);
  }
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
  try {
    await current.save();
  } catch (error) {
    if (employeeCodeChanged && (error.keyPattern?.employeeId || Object.hasOwn(error.keyValue || {}, 'employeeId'))) {
      return res.status(409).json({ message: 'That employee code is already in use' });
    }
    throw error;
  }
  await recordAudit({
    actor: req.user.id,
    subject: current.id,
    action: employeeCodeChanged ? 'employee.code-updated' : 'employee.updated',
    entityType: 'user',
    entityId: String(current.id),
    metadata: {
      changedFields: Object.keys(parsed.data),
      ...(employeeCodeChanged ? { previousCode: previousEmployeeId, newCode: current.employeeId } : {}),
    },
  });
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
  const allowedSources = ['machine', 'face', 'phone', 'manual'];
  const objectId = /^[a-f\d]{24}$/i;
  if (req.query.source && !allowedSources.includes(String(req.query.source))) return res.status(400).json({ message: 'Unsupported attendance source filter' });
  if (req.query.machine && !objectId.test(String(req.query.machine))) return res.status(400).json({ message: 'Machine filter must be a valid machine ID' });
  if (req.query.location && !objectId.test(String(req.query.location))) return res.status(400).json({ message: 'Location filter must be a valid location ID' });
  const filters = [];
  if (req.query.from || req.query.to) filters.push({ date: { ...(req.query.from ? { $gte: String(req.query.from) } : {}), ...(req.query.to ? { $lte: String(req.query.to) } : {}) } });
  if (req.query.employee) filters.push({ employee: req.query.employee });
  if (req.query.status) filters.push({ status: req.query.status });
  if (req.query.method) {
    if (!['face', 'manual', 'device'].includes(req.query.method)) return res.status(400).json({ message: 'Unsupported attendance method filter' });
    filters.push({ $or: [
      { method: req.query.method },
      { checkInMethod: req.query.method },
      { checkOutMethod: req.query.method },
    ] });
  }
  if (req.query.machine) filters.push({ $or: [{ 'checkInLocation.machine': req.query.machine }, { 'checkOutLocation.machine': req.query.machine }] });
  if (req.query.location) filters.push({ $or: [
    { 'checkInLocation.workLocation': req.query.location }, { 'checkOutLocation.workLocation': req.query.location },
    { 'checkInLocation.location': req.query.location }, { 'checkOutLocation.location': req.query.location },
  ] });
  const machineEvidence = [{ 'checkInLocation.source': 'attendance-machine' }, { 'checkOutLocation.source': 'attendance-machine' }];
  const deviceEvidence = [{ method: 'device' }, { checkInMethod: 'device' }, { checkOutMethod: 'device' }];
  if (req.query.source === 'machine') filters.push({ $or: machineEvidence });
  if (req.query.source === 'phone') filters.push({ $and: [{ $or: deviceEvidence }, { $nor: machineEvidence }] });
  if (req.query.source === 'face' || req.query.source === 'manual') {
    const method = req.query.source;
    filters.push({ $or: [{ method }, { checkInMethod: method }, { checkOutMethod: method }] });
  }
  const filter = filters.length ? { $and: filters } : {};
  const leaveFilter = { status: 'approved' };
  if (req.query.employee) leaveFilter.employee = req.query.employee;
  if (req.query.to || req.query.from) { leaveFilter.startDate = { ...(req.query.to ? { $lte: req.query.to } : {}) }; leaveFilter.endDate = { ...(req.query.from ? { $gte: req.query.from } : {}) }; }
  const [items, requests, leavePolicy] = await Promise.all([
    Attendance.find(filter).select('-checkInCredential -checkOutCredential').populate({ path: 'employee', select: 'name employeeId department primaryWorkLocation', populate: { path: 'primaryWorkLocation', select: 'name' } }).sort({ date: -1, checkIn: -1, _id: -1 }).limit(500).lean(),
    LeaveRequest.find(leaveFilter).select('employee leaveTypeCode dateBreakdown isPaidAtApproval').populate('employee', 'name employeeId department').sort({ createdAt: -1 }).limit(1000).lean(),
    LeavePolicy.findOne({ key: 'company' }).select('leaveTypes').lean(),
  ]);
  const ids = items.map((item) => item._id);
  const itemDates = items.map((item) => item.date).sort();
  const shiftRangeStart = String(req.query.from || itemDates[0] || localDate());
  const shiftRangeEnd = String(req.query.to || itemDates[itemDates.length - 1] || localDate());
  const [rawPunches, shifts] = await Promise.all([
    ids.length ? RawPunchEvent.find({ attendance: { $in: ids } }).select('attendance machine serialNumber deviceUserId deviceTime verifyType rawLine').populate('machine', 'name serialNumber').sort({ deviceTime: 1 }).lean() : [],
    items.length ? ShiftAssignment.find({
      employee: { $in: [...new Set(items.map((item) => String(item.employee?._id)).filter(Boolean))] },
      effectiveFrom: { $lte: shiftRangeEnd },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: shiftRangeStart } }],
    }).populate('shift', 'startTime endTime gracePeriodMinutes').lean() : [],
  ]);
  const policy = await AttendancePolicy.findOne({ key: 'company' }).select('timeZone').lean();
  const timeZone = resolveCompanyTimeZone(policy?.timeZone, config.attendanceTimezone);
  const rawByAttendance = new Map();
  for (const punch of rawPunches) {
    const key = String(punch.attendance);
    rawByAttendance.set(key, [...(rawByAttendance.get(key) || []), punch]);
  }
  const enrichedItems = items.map((item) => {
    const employee = item.employee;
    const employeeId = String(employee?._id || '');
    const assignment = shifts.filter((entry) => String(entry.employee) === employeeId && entry.effectiveFrom <= item.date && (!entry.effectiveTo || entry.effectiveTo >= item.date)).sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
    const startMinutes = assignment?.shift?.startTime ? Number(assignment.shift.startTime.slice(0, 2)) * 60 + Number(assignment.shift.startTime.slice(3, 5)) : null;
    const endMinutes = assignment?.shift?.endTime ? Number(assignment.shift.endTime.slice(0, 2)) * 60 + Number(assignment.shift.endTime.slice(3, 5)) : null;
    const checkInMinutes = localMinutes(item.checkIn, timeZone);
    const checkOutMinutes = localMinutes(item.checkOut, timeZone);
    const primaryLocation = employee?.primaryWorkLocation?._id || employee?.primaryWorkLocation;
    const eventLocations = [rawEvidenceLocation(item.checkInLocation), rawEvidenceLocation(item.checkOutLocation)].filter(Boolean);
    return {
      ...item,
      source: attendanceSource(item),
      flags: {
        late: startMinutes !== null && checkInMinutes !== null && checkInMinutes > startMinutes + (assignment.shift.gracePeriodMinutes || 0),
        early: endMinutes !== null && checkOutMinutes !== null && checkOutMinutes < endMinutes,
        missingCheckIn: !item.checkIn,
        missingCheckOut: !item.checkOut,
      },
      otherLocation: Boolean(isMachineRecord(item) && primaryLocation && eventLocations.some((location) => String(location) !== String(primaryLocation))),
      rawPunches: rawByAttendance.get(String(item._id)) || [],
    };
  });
  const leaveTypes = new Map((leavePolicy?.leaveTypes || []).map((type) => [type.code, type.name]));
  const approvedLeave = requests.flatMap((request) => (request.dateBreakdown || []).filter((day) => Number(day.fraction) > 0 && (!req.query.from || day.date >= req.query.from) && (!req.query.to || day.date <= req.query.to)).map((day) => ({ employee: request.employee, date: day.date, leaveTypeCode: request.leaveTypeCode, leaveTypeName: leaveTypes.get(request.leaveTypeCode) || request.leaveTypeCode, fraction: Number(day.fraction), isPaid: request.isPaidAtApproval ?? Boolean(leavePolicy?.leaveTypes?.find((type) => type.code === request.leaveTypeCode)?.isPaid) })));
  res.json({ items: enrichedItems, approvedLeave });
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
  const timeZone = resolveCompanyTimeZone(policy?.timeZone, config.attendanceTimezone);
  const checkIn = parsed.data.checkIn ? new Date(parsed.data.checkIn) : new Date();
  const checkOut = parsed.data.checkOut ? new Date(parsed.data.checkOut) : undefined;
  if (localDate(checkIn, timeZone) !== parsed.data.date) return res.status(400).json({ message: 'The attendance date must match the check-in date in the company timezone' });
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
  const timeZone = resolveCompanyTimeZone(policy?.timeZone, config.attendanceTimezone);
  let requestedCheckIn;
  let requestedCheckOut;
  try {
    requestedCheckIn = parsed.data.checkIn ? localDateTimeToUtc(parsed.data.date, parsed.data.checkIn, timeZone) : undefined;
    requestedCheckOut = parsed.data.checkOut ? localDateTimeToUtc(parsed.data.date, parsed.data.checkOut, timeZone) : undefined;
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
  const locationId = req.query.location ? String(req.query.location) : '';
  if (locationId && !/^[a-f\d]{24}$/i.test(locationId)) return res.status(400).json({ message: 'Location filter must be a valid location ID' });
  const policy = await AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean();
  const today = policy?.timeZone ? localDate(new Date(), policy.timeZone) : null;
  const profileFilter = { role: 'employee', isActive: true, ...(locationId ? { primaryWorkLocation: locationId } : {}) };
  const [locations, profiles, machines, calendars, attendance, leaveRequests, rawUnmapped] = await Promise.all([
    WorkLocation.find().sort({ name: 1 }).lean(),
    User.find(profileFilter).select('_id employeeId name role department joiningDate primaryWorkLocation').populate('primaryWorkLocation', 'name isActive').sort({ name: 1 }).limit(2000).lean(),
    AttendanceMachine.find().populate('workLocation', 'name isActive').sort({ name: 1 }).lean(),
    today ? HolidayCalendar.find({ isActive: true }).lean() : Promise.resolve([]),
    today ? Attendance.find({ date: today }).select('employee date checkIn checkOut workingHours status').lean() : Promise.resolve([]),
    today ? LeaveRequest.find({ status: 'approved', startDate: { $lte: today }, endDate: { $gte: today } }).select('employee startDate endDate dateBreakdown status').lean() : Promise.resolve([]),
    RawPunchEvent.find({ status: 'unmapped', dismissedAt: null }).select('machine').lean(),
  ]);
  const profileIds = profiles.map((employee) => employee._id);
  const [assignments, workAssignments] = today && profileIds.length ? await Promise.all([
    ShiftAssignment.find({ employee: { $in: profileIds }, effectiveFrom: { $lte: today }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: today } }] }).populate('shift', 'startTime gracePeriodMinutes workDays').lean(),
    WorkAssignment.find({ employee: { $in: profileIds }, status: 'approved', startsAt: { $lte: new Date(`${today}T23:59:59.999Z`) }, endsAt: { $gte: new Date(`${today}T00:00:00.000Z`) } }).select('employee location startsAt endsAt').lean(),
  ]) : [[], []];
  const machinesForLocation = machines.filter((machine) => !locationId || sameId(machine.workLocation, locationId));
  const activeMachines = machinesForLocation.filter((machine) => machine.isActive);
  const isOnline = (machine) => Boolean(machine.lastSeenAt && Date.now() - new Date(machine.lastSeenAt).getTime() < 5 * 60 * 1000);
  const machinesOnline = activeMachines.filter(isOnline).length;
  const machinesOffline = activeMachines.length - machinesOnline;
  const machineById = new Map(machines.map((machine) => [String(machine._id), machine]));
  const unmappedPunchesInReview = rawUnmapped.filter((item) => {
    const machine = machineById.get(String(item.machine));
    return Boolean(machine && (!locationId || sameId(machine.workLocation, locationId)));
  }).length;
  const setup = await setupState(profiles, today || undefined);
  const employeesNeedingSetup = profiles.filter((employee) => employeeSetupChecks(employee, setup, setup.year).some((check) => !check.complete)).length;
  const attendanceForProfiles = attendance.filter((item) => profileIds.some((id) => sameId(id, item.employee)));
  let attendanceRows = [];
  if (today && profiles.length) {
    const calendarsByEmployee = {};
    const applicableCalendarIds = new Set();
    for (const employee of profiles) {
      const id = String(employee._id);
      const assignmentLocations = workAssignments.filter((item) => sameId(item.employee, employee._id)).map((item) => String(item.location));
      const primaryLocation = employee.primaryWorkLocation?._id || employee.primaryWorkLocation;
      const locationIds = new Set([...assignmentLocations, ...(primaryLocation ? [String(primaryLocation)] : [])]);
      const calendar = calendars.filter((item) => (!item.departments?.length || item.departments.includes(employee.department || '')) && (!item.locations?.length || item.locations.some((location) => locationIds.has(String(location))))).sort((left, right) => ((right.locations?.length ? 4 : 0) + (right.departments?.length ? 2 : 0) + (right.isDefault ? 0 : 1)) - ((left.locations?.length ? 4 : 0) + (left.departments?.length ? 2 : 0) + (left.isDefault ? 0 : 1)))[0];
      calendarsByEmployee[id] = { calendarId: calendar?._id, weeklyOffDays: calendar?.weeklyOffDays || [] };
      if (calendar) applicableCalendarIds.add(String(calendar._id));
    }
    const holidays = applicableCalendarIds.size ? await Holiday.find({ calendar: { $in: [...applicableCalendarIds] }, isActive: true, date: today }).select('calendar date departments locations').lean() : [];
    for (const employee of profiles) {
      const id = String(employee._id);
      const calendar = calendarsByEmployee[id];
      const primaryLocation = employee.primaryWorkLocation?._id || employee.primaryWorkLocation;
      const locationsOnDate = [...new Set([...workAssignments.filter((item) => sameId(item.employee, employee._id)).map((item) => String(item.location)), ...(primaryLocation ? [String(primaryLocation)] : [])])];
      calendar.holidays = holidays.filter((item) => String(item.calendar) === String(calendar.calendarId) && (!item.departments?.length || item.departments.includes(employee.department || '')) && (!item.locations?.length || item.locations.some((location) => locationsOnDate.includes(String(location))))).map((item) => ({ date: item.date }));
    }
    const report = buildAttendanceReportRows({
      users: profiles,
      attendance: attendanceForProfiles,
      leaveRequests: leaveRequests.filter((item) => profileIds.some((id) => sameId(id, item.employee))),
      overtimeRequests: [],
      assignments,
      calendarsByEmployee,
      companyGraceMinutes: policy.gracePeriodMinutes || 0,
      timeZone: policy.timeZone,
      from: today,
      to: today,
    });
    attendanceRows = report.rows;
  }
  const locationSummaries = locations.filter((location) => location.isActive && (!locationId || String(location._id) === locationId)).map((location) => {
    const employeesAtLocation = profiles.filter((employee) => sameId(employee.primaryWorkLocation, location._id));
    const machinesAtLocation = machines.filter((machine) => machine.isActive && sameId(machine.workLocation, location._id));
    const online = machinesAtLocation.filter(isOnline).length;
    const reportsAtLocation = attendanceRows.filter((row) => employeesAtLocation.some((employee) => String(employee._id) === row.employeeId));
    return {
      location: { _id: String(location._id), name: location.name },
      employeeCount: employeesAtLocation.length,
      machinesOnline: online,
      machinesOffline: machinesAtLocation.length - online,
      presentToday: today ? reportsAtLocation.reduce((total, row) => total + row.present, 0) : null,
      absentToday: today ? reportsAtLocation.reduce((total, row) => total + row.absent, 0) : null,
    };
  });
  const [activeEmployees, failedAttemptsToday, recent] = await Promise.all([
    User.countDocuments({ role: { $in: ['hr', 'employee'] }, isActive: true, ...(locationId ? { primaryWorkLocation: locationId } : {}) }),
    Attempt.countDocuments({ success: false, createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }, ...(locationId ? { employee: { $in: profileIds } } : {}) }),
    Attendance.find({ employee: { $in: profileIds } }).select('-checkInCredential -checkOutCredential').populate('employee', 'name employeeId department').sort({ date: -1, checkIn: -1 }).limit(8).lean(),
  ]);
  res.json({
    totalEmployees: profiles.length,
    activeEmployees,
    presentToday: today ? attendanceForProfiles.length : null,
    attendancePolicyConfigured: Boolean(policy),
    faceMatchingAvailable: false,
    faceEnrolled: 0,
    failedAttemptsToday,
    recent,
    locationId: locationId || null,
    machinesOnline,
    machinesOffline,
    unmappedPunchesInReview,
    employeesNeedingSetup,
    locationSummaries,
    locations: locations.map(({ _id, name, isActive }) => ({ _id: String(_id), name, isActive })),
  });
}
