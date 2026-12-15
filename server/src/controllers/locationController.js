import { z } from 'zod';
import AttendancePolicy from '../models/AttendancePolicy.js';
import WorkLocation from '../models/WorkLocation.js';
import WorkAssignment from '../models/WorkAssignment.js';
import User from '../models/User.js';
import AttendanceMachine from '../models/AttendanceMachine.js';
import { recordAudit } from '../services/auditService.js';
import { getAttendancePolicyStatus } from '../services/attendancePolicy.js';
import { config } from '../config.js';

const locationInput = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['office', 'client_site']),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().finite().min(10).max(5000),
  isActive: z.boolean().optional(),
});
const assignmentInput = z.object({
  employeeId: z.string().min(1),
  locationId: z.string().min(1),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  purpose: z.string().trim().min(5).max(500),
});

export async function getPolicy(_req, res) {
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  res.json({
    policy: {
      ...(policy || { key: 'company', timeZone: null, attendanceMode: null, maxLocationAccuracyMeters: null, gracePeriodMinutes: null, standardDailyHours: null }),
      timeZone: policy?.timeZone || config.attendanceTimezone,
      isConfigured,
      configurationIssues: issues,
    },
  });
}

export async function updatePolicy(req, res) {
  const parsed = z.object({
    timeZone: z.string().min(1).max(100),
    attendanceMode: z.enum(['office_only', 'office_or_approved_outdoor']),
    maxLocationAccuracyMeters: z.number().finite().min(10).max(1000),
    gracePeriodMinutes: z.number().finite().int().min(0).max(240),
    standardDailyHours: z.number().finite().min(1).max(24),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide valid attendance policy values' });
  try { new Intl.DateTimeFormat('en', { timeZone: parsed.data.timeZone }); } catch { return res.status(400).json({ message: 'The timezone is not recognized' }); }
  if (!await WorkLocation.exists({ type: 'office', isActive: true })) return res.status(409).json({ message: 'Create an active office location before configuring attendance' });
  const policy = await AttendancePolicy.findOneAndUpdate({ key: 'company' }, { ...parsed.data, isConfigured: true }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
  await recordAudit({ actor: req.user.id, action: 'attendance-policy.updated', entityType: 'attendance-policy', entityId: 'company' });
  res.json({ policy });
}

export async function listLocations(_req, res) {
  const items = await WorkLocation.find().sort({ type: 1, name: 1 });
  res.json({ items });
}

export async function createLocation(req, res) {
  const parsed = locationInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid work location' });
  const item = await WorkLocation.create({ ...parsed.data, createdBy: req.user.id });
  await recordAudit({ actor: req.user.id, action: 'work-location.created', entityType: 'work-location', entityId: String(item.id) });
  res.status(201).json({ item });
}

export async function updateLocation(req, res) {
  const parsed = locationInput.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide valid work location values' });
  const item = await WorkLocation.findByIdAndUpdate(req.params.locationId, parsed.data, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Work location not found' });
  await recordAudit({ actor: req.user.id, action: 'work-location.updated', entityType: 'work-location', entityId: String(item.id) });
  res.json({ item });
}

export async function deactivateLocation(req, res) {
  const item = await WorkLocation.findById(req.params.locationId);
  if (!item) return res.status(404).json({ message: 'Work location not found' });
  if (item.isActive) {
    const [activeMachines, activeEmployees] = await Promise.all([
      AttendanceMachine.countDocuments({ workLocation: item.id, isActive: true }),
      User.countDocuments({ primaryWorkLocation: item.id, isActive: true, role: { $in: ['hr', 'employee'] } }),
    ]);
    if (activeMachines || activeEmployees) {
      return res.status(409).json({
        message: `Cannot deactivate this location while ${activeMachines} active machine(s) and ${activeEmployees} active employee(s) still use it.`,
        activeMachines,
        activeEmployees,
      });
    }
    item.isActive = false;
    await item.save();
  }
  if (item.type === 'office' && !await WorkLocation.exists({ _id: { $ne: item._id }, type: 'office', isActive: true })) {
    await AttendancePolicy.updateOne({ key: 'company' }, { $set: { isConfigured: false } });
  }
  await recordAudit({ actor: req.user.id, action: 'work-location.deactivated', entityType: 'work-location', entityId: String(item.id) });
  res.json({ success: true });
}

export async function createAssignment(req, res) {
  const parsed = assignmentInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid outdoor work assignment' });
  const [employee, location] = await Promise.all([
    User.findOne({ employeeId: parsed.data.employeeId, role: 'employee', isActive: true }),
    WorkLocation.findOne({ _id: parsed.data.locationId, type: 'client_site', isActive: true }),
  ]);
  if (!employee || !location) return res.status(404).json({ message: 'Active employee or client location not found' });
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt) return res.status(400).json({ message: 'Assignment end must follow its start' });
  const item = await WorkAssignment.create({ employee: employee.id, location: location.id, startsAt, endsAt, purpose: parsed.data.purpose, status: 'approved', requestedBy: req.user.id, reviewedBy: req.user.id, reviewedAt: new Date() });
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'outdoor-assignment.approved', entityType: 'work-assignment', entityId: String(item.id) });
  res.status(201).json({ item });
}

export async function listAssignments(req, res) {
  const filter = req.user.role === 'employee' ? { employee: req.user.id } : {};
  const items = await WorkAssignment.find(filter).populate('employee', 'name employeeId department').populate('location', 'name latitude longitude radiusMeters').sort({ startsAt: -1 }).limit(500);
  res.json({ items });
}

export async function evaluateLocation({ employee, latitude, longitude, accuracy, now = new Date() }) {
  const { policy, issues, isConfigured } = await getAttendancePolicyStatus();
  if (!isConfigured) return { ok: false, status: 503, message: issues.join(' ') };
  if (![latitude, longitude, accuracy].every(Number.isFinite) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 || accuracy <= 0) {
    return { ok: false, status: 400, message: 'A valid device location and accuracy are required' };
  }
  if (accuracy > policy.maxLocationAccuracyMeters) return { ok: false, status: 422, message: 'Location accuracy is not sufficient; move to an area with better GPS reception' };

  const locations = await WorkLocation.find({ isActive: true, $or: [{ type: 'office' }, { type: 'client_site' }] });
  const distance = (a, b) => {
    const radians = (deg) => deg * Math.PI / 180;
    const dLat = radians(b.latitude - a.latitude);
    const dLon = radians(b.longitude - a.longitude);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  };
  const point = { latitude, longitude };
  const office = locations.find((location) => location.type === 'office' && distance(point, location) <= location.radiusMeters + accuracy);
  if (office) return { ok: true, evidence: { type: 'office', location: office.id, distanceMeters: Math.round(distance(point, office)), accuracyMeters: Math.round(accuracy), evaluatedAt: now } };
  if (policy.attendanceMode === 'office_or_approved_outdoor') {
    const assignments = await WorkAssignment.find({ employee, status: 'approved', startsAt: { $lte: now }, endsAt: { $gte: now } }).populate('location');
    const assignment = assignments.find((entry) => entry.location?.isActive && distance(point, entry.location) <= entry.location.radiusMeters + accuracy);
    if (assignment) return { ok: true, evidence: { type: 'approved_outdoor', location: assignment.location.id, assignment: assignment.id, distanceMeters: Math.round(distance(point, assignment.location)), accuracyMeters: Math.round(accuracy), evaluatedAt: now } };
  }
  return { ok: false, status: 403, message: 'Attendance is not permitted from this location' };
}
