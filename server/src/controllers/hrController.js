import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import Profile from '../models/FaceProfile.js';
import Attempt from '../models/FaceAttemptLog.js';
import { publicUser } from './authController.js';

const employmentTypes = ['full-time', 'part-time', 'contract', 'internship'];
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid joining date');

const employeeFields = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  phone: z.string().trim().min(7).max(30).regex(/^[+()\d.\-\s]+$/),
  department: z.string().trim().min(1).max(80),
  designation: z.string().trim().min(1).max(100),
  joiningDate: dateOnly,
  employmentType: z.enum(employmentTypes),
  role: z.enum(['hr', 'employee']),
});

const employeeUpdateFields = employeeFields.partial().extend({ isActive: z.boolean().optional() });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  department: z.string().trim().max(80).optional(),
});
const usersQuery = listQuery.omit({ department: true });

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const validEmployeeId = /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/;

function employeeProfileFilter() {
  // The existing sparse unique index permits account-only users to omit this field.
  return { employeeId: { $type: 'string', $regex: validEmployeeId } };
}

function buildSearchFilter(search, fields) {
  if (!search) return {};
  const expression = new RegExp(escapeRegex(search), 'i');
  return { $or: fields.map((field) => ({ [field]: expression })) };
}

function safeUserAccount(user) {
  const hasEmployeeProfile = typeof user.employeeId === 'string' && validEmployeeId.test(user.employeeId);
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: Boolean(user.isActive),
    employeeProfile: hasEmployeeProfile ? {
      employeeId: user.employeeId,
      department: user.department,
      designation: user.designation,
      joiningDate: user.joiningDate,
      employmentType: user.employmentType,
    } : null,
  };
}

export async function users(req, res) {
  const parsed = usersQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid user list filters' });
  const { page, limit, search = '' } = parsed.data;
  const filter = buildSearchFilter(search, ['name', 'email', 'employeeId']);
  const [accounts, total] = await Promise.all([
    User.find(filter).select('_id name email role isActive employeeId department designation joiningDate employmentType').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ items: accounts.map(safeUserAccount), total, page, pages: Math.ceil(total / limit) });
}

export async function employees(req, res) {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid employee list filters' });
  const { page, limit, search = '', department } = parsed.data;
  const filter = {
    ...employeeProfileFilter(),
    ...buildSearchFilter(search, ['name', 'email', 'employeeId', 'department', 'designation']),
    ...(department ? { department } : {}),
  };
  const [items, total, profiles, departments] = await Promise.all([
    User.find(filter).select('_id employeeId name email phone department designation joiningDate employmentType role isActive createdAt updatedAt').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
    Profile.find({ isActive: true }).select('employee'),
    User.distinct('department', employeeProfileFilter()),
  ]);
  const enrolled = new Set(profiles.map((profile) => String(profile.employee)));
  res.json({
    items: items.map((user) => ({ ...user.toJSON(), faceEnrolled: enrolled.has(String(user.id)) })),
    total,
    page,
    pages: Math.ceil(total / limit),
    departments: departments.filter((value) => typeof value === 'string' && value.trim()).sort(),
  });
}

function generatedEmployeeId() {
  return `EMP${randomBytes(5).toString('hex').toUpperCase()}`;
}

export async function createEmployee(req, res) {
  const parsed = employeeFields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid name, email, phone, department, designation, joining date, employment type and role.' });

  const temporaryPassword = randomBytes(18).toString('base64url');
  const password = await bcrypt.hash(temporaryPassword, 12);
  const data = parsed.data;

  // MongoDB's existing sparse unique employeeId index is the concurrency safeguard.
  // Retry only a rare generated-ID collision; email conflicts are reported safely.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const user = await User.create({
        ...data,
        employeeId: generatedEmployeeId(),
        password,
        mustChangePassword: true,
        isActive: true,
      });
      return res.status(201).json({ user: publicUser(user), temporaryPassword });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const duplicateFields = Object.keys(error.keyPattern ?? error.keyValue ?? {});
      if (duplicateFields.includes('employeeId') && attempt < 2) continue;
      if (duplicateFields.includes('email')) return res.status(409).json({ message: 'An account with this email already exists' });
      if (duplicateFields.includes('employeeId')) return res.status(409).json({ message: 'A unique employee ID could not be allocated. Please retry.' });
      return res.status(409).json({ message: 'An employee account conflicts with an existing record' });
    }
  }
  return res.status(409).json({ message: 'A unique employee ID could not be allocated. Please retry.' });
}

export async function updateEmployee(req, res) {
  const parsed = employeeUpdateFields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid employee details' });
  const user = await User.findOneAndUpdate({ employeeId: req.params.id }, parsed.data, { new: true, runValidators: true }).select('-password');
  if (!user) return res.status(404).json({ message: 'Employee not found' });
  res.json({ user });
}

export async function deleteEmployee(req, res) {
  const user = await User.findOneAndUpdate({ employeeId: req.params.id }, { isActive: false }, { new: true });
  if (!user) return res.status(404).json({ message: 'Employee not found' });
  res.json({ success: true });
}

const dateInZone = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export async function attendanceList(req, res) {
  const filter = {};
  if (req.query.from || req.query.to) filter.date = { ...(req.query.from ? { $gte: req.query.from } : {}), ...(req.query.to ? { $lte: req.query.to } : {}) };
  if (req.query.employee) filter.employee = req.query.employee;
  if (req.query.status) filter.status = req.query.status;
  const items = await Attendance.find(filter).populate('employee', 'name employeeId department').sort({ date: -1, checkIn: -1 }).limit(500);
  res.json({ items });
}

export async function myAttendance(req, res) {
  const items = await Attendance.find({ employee: req.user.id }).sort({ date: -1 }).limit(100);
  res.json({ items });
}

export async function manualAttendance(req, res) {
  const parsed = z.object({ employeeId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), checkIn: z.string().optional(), checkOut: z.string().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide an employee and valid date' });
  const user = await User.findOne({ employeeId: parsed.data.employeeId });
  if (!user) return res.status(404).json({ message: 'Employee not found' });
  try {
    const checkIn = parsed.data.checkIn ? new Date(parsed.data.checkIn) : new Date();
    const checkOut = parsed.data.checkOut ? new Date(parsed.data.checkOut) : undefined;
    const item = await Attendance.create({ employee: user.id, date: parsed.data.date, checkIn, checkOut, method: 'manual', workingHours: checkOut ? Math.max(0, (checkOut - checkIn) / 3600000) : 0 });
    res.status(201).json({ item });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Attendance already exists for that date' });
    throw error;
  }
}

export async function dashboard(req, res) {
  const today = dateInZone();
  const [totalEmployees, presentToday, faceEnrolled, failedAttemptsToday, recent] = await Promise.all([
    User.countDocuments({ role: 'employee', isActive: true }),
    Attendance.countDocuments({ date: today }),
    Profile.countDocuments({ isActive: true }),
    Attempt.countDocuments({ success: false, createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }),
    Attendance.find().populate('employee', 'name employeeId').sort({ date: -1 }).limit(8),
  ]);
  res.json({ totalEmployees, presentToday, faceEnrolled, failedAttemptsToday, recent });
}
