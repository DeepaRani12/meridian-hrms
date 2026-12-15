import { z } from 'zod';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import AttendanceMachineMapping from '../models/AttendanceMachineMapping.js';
import HolidayCalendar from '../models/HolidayCalendar.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeavePolicy from '../models/LeavePolicy.js';
import LeaveRequest from '../models/LeaveRequest.js';
import Payroll from '../models/Payroll.js';
import SalaryStructure from '../models/SalaryStructure.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import RawPunchEvent from '../models/RawPunchEvent.js';

const monthFormat = /^\d{4}-(0[1-9]|1[0-2])$/;
const objectIdFormat = /^[a-f\d]{24}$/i;
const pageForCheck = {
  shift: 'shifts',
  machine: 'devices',
  salary: 'payroll',
  holiday: 'leave',
  leaveBalance: 'leave',
  location: 'locations',
};
const today = () => new Date().toISOString().slice(0, 10);
const sameId = (left, right) => String(left?._id || left || '') === String(right?._id || right || '');

function matchingCalendar(calendar, employee) {
  if (calendar.departments?.length && !calendar.departments.includes(employee.department || '')) return false;
  const locationId = employee.primaryWorkLocation?._id || employee.primaryWorkLocation;
  if (calendar.locations?.length && !locationId) return false;
  return !calendar.locations?.length || calendar.locations.some((id) => sameId(id, locationId));
}

export function employeeSetupChecks(employee, state, year) {
  const hasShift = state.shifts.some((item) => sameId(item.employee, employee._id));
  const hasMachine = state.mappings.some((item) => sameId(item.employee, employee._id));
  const hasSalary = state.salaries.some((item) => sameId(item.employee, employee._id));
  const hasHoliday = state.calendars.some((calendar) => matchingCalendar(calendar, employee));
  const hasBalance = state.balances.some((item) => sameId(item.employee, employee._id) && item.year === year);
  const activeLocation = employee.primaryWorkLocation?.isActive === true;
  return [
    { key: 'shift', label: 'Shift assigned', complete: hasShift, page: pageForCheck.shift },
    { key: 'machine', label: 'Machine mapped', complete: hasMachine, page: pageForCheck.machine },
    { key: 'salary', label: 'Salary structure active', complete: hasSalary, page: pageForCheck.salary },
    { key: 'holiday', label: 'Holiday calendar available', complete: hasHoliday, page: pageForCheck.holiday },
    { key: 'leaveBalance', label: 'Leave balance exists', complete: hasBalance, page: pageForCheck.leaveBalance },
    { key: 'location', label: 'Primary work location active', complete: activeLocation, page: pageForCheck.location },
  ];
}

export async function setupState(employees, currentDate = today()) {
  const employeeIds = employees.map((employee) => employee._id);
  const year = Number(currentDate.slice(0, 4));
  const [shifts, mappings, salaries, calendars, balances] = employeeIds.length
    ? await Promise.all([
      ShiftAssignment.find({ employee: { $in: employeeIds }, effectiveFrom: { $lte: currentDate }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: currentDate } }] }).select('employee').lean(),
      AttendanceMachineMapping.find({ employee: { $in: employeeIds }, isActive: true }).select('employee').lean(),
      SalaryStructure.find({ employee: { $in: employeeIds }, isActive: true, effectiveFrom: { $lte: new Date(`${currentDate}T23:59:59.999Z`) } }).select('employee').lean(),
      HolidayCalendar.find({ isActive: true }).lean(),
      LeaveBalance.find({ employee: { $in: employeeIds }, year }).select('employee year').lean(),
    ])
    : [[], [], [], [], []];
  return { year, shifts, mappings, salaries, calendars, balances };
}

export async function listSetupReadiness(req, res) {
  const parsed = setupReadinessQuerySchema.safeParse(req.query);
  if (!parsed.success || (parsed.data.location && !objectIdFormat.test(parsed.data.location))) {
    return res.status(400).json({ message: 'Provide a valid location and department filter.' });
  }
  const locationId = parsed.data.location || '';
  const department = parsed.data.department?.trim() || '';
  const filter = { role: 'employee', isActive: true };
  if (locationId) filter.primaryWorkLocation = locationId;
  if (department) filter.department = department;
  const employees = await User.find(filter).select('_id employeeId name department primaryWorkLocation').populate('primaryWorkLocation', 'name isActive').sort({ name: 1 }).lean();
  const state = await setupState(employees);
  const rows = employees.map((employee) => ({
    employee,
    checks: employeeSetupChecks(employee, state, state.year),
  }));
  const needsSetup = rows.filter((row) => row.checks.some((check) => !check.complete));
  const counts = Object.fromEntries([
    ['shift', 'Shifts'],
    ['machine', 'Machine mappings'],
    ['salary', 'Salary structures'],
    ['holiday', 'Holiday calendars'],
    ['leaveBalance', 'Leave balances'],
    ['location', 'Primary locations'],
  ].map(([key, label]) => [key, { label, missing: rows.filter((row) => row.checks.some((check) => check.key === key && !check.complete)).length }]));
  return res.json({ year: state.year, employeeCount: rows.length, needsSetupCount: needsSetup.length, counts, items: needsSetup });
}

export async function employee360(req, res) {
  const month = typeof req.query.month === 'string' && monthFormat.test(req.query.month)
    ? req.query.month
    : new Date().toISOString().slice(0, 7);
  if (req.query.month && !monthFormat.test(String(req.query.month))) return res.status(400).json({ message: 'Month must use YYYY-MM format.' });
  const allowedRoles = req.user.role === 'admin' ? ['employee', 'hr'] : ['employee'];
  const employee = await User.findOne({ employeeId: String(req.params.employeeId), role: { $in: allowedRoles } })
    .select('employeeId name email phone department designation joiningDate isActive primaryWorkLocation')
    .populate('primaryWorkLocation', 'name type isActive')
    .lean();
  if (!employee) return res.status(404).json({ message: 'Employee profile not found.' });
  const employeeId = employee._id;
  const periodStart = `${month}-01`;
  const nextMonth = new Date(`${month}-01T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const periodEnd = new Date(nextMonth.getTime() - 86400000).toISOString().slice(0, 10);
  const [assignment, mappings, attendance, leavePolicy, leaveRows, salary, payroll] = await Promise.all([
    ShiftAssignment.findOne({ employee: employeeId, effectiveFrom: { $lte: today() }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: today() } }] }).populate('shift').sort({ effectiveFrom: -1 }).lean(),
    AttendanceMachineMapping.find({ employee: employeeId, isActive: true }).populate({ path: 'machine', select: 'name serialNumber workLocation', populate: { path: 'workLocation', select: 'name isActive' } }).sort({ createdAt: -1 }).lean(),
    Attendance.find({ employee: employeeId, date: { $gte: periodStart, $lte: periodEnd } }).select('date checkIn checkOut method checkInMethod checkOutMethod workingHours status').sort({ date: 1 }).lean(),
    LeavePolicy.findOne({ key: 'company' }).select('leaveTypes').lean(),
    LeaveBalance.find({ employee: employeeId, year: Number(month.slice(0, 4)) }).lean(),
    SalaryStructure.findOne({ employee: employeeId, isActive: true, effectiveFrom: { $lte: new Date(`${periodEnd}T23:59:59.999Z`) } }).sort({ effectiveFrom: -1 }).lean(),
    Payroll.findOne({ employee: employeeId }).sort({ month: -1 }).select('month status').lean(),
  ]);
  const punchMatches = mappings.filter((mapping) => mapping.machine?._id).map((mapping) => ({ machine: mapping.machine._id, deviceUserId: mapping.deviceUserId }));
  const punches = punchMatches.length
    ? await RawPunchEvent.find({ $or: punchMatches })
      .sort({ deviceTime: -1 }).limit(1).populate('machine', 'name serialNumber').lean()
    : [];
  const balances = (leavePolicy?.leaveTypes || []).filter((item) => item.isActive).map((type) => {
    const balance = leaveRows.find((row) => row.leaveTypeCode === type.code);
    return {
      leaveTypeCode: type.code,
      name: type.name,
      balanceDays: type.balanceTracked ? Number(balance?.balanceDays || 0) : null,
      balanceExists: Boolean(balance),
    };
  });
  const setup = await setupState([employee]);
  const readinessChecks = employeeSetupChecks(employee, setup, setup.year);
  const mappedModes = [...new Set(mappings.map((mapping) => mapping.attendanceMode))];
  return res.json({
    employee,
    month,
    shift: assignment?.shift || null,
    attendanceMode: mappedModes.length === 0 ? 'onsite_phone' : mappedModes.length === 1 ? mappedModes[0] : 'either',
    machineMappings: mappings,
    lastMachinePunch: punches[0] || null,
    attendanceSummary: {
      days: attendance.length,
      present: attendance.filter((item) => item.status === 'present' || item.status === 'half-day').length,
      absent: attendance.filter((item) => item.status === 'absent').length,
      hours: Math.round(attendance.reduce((total, item) => total + Number(item.workingHours || 0), 0) * 100) / 100,
    },
    leaveBalances: balances,
    salaryStructure: salary,
    latestPayroll: payroll,
    setup: readinessChecks,
  });
}

export const setupReadinessQuerySchema = z.object({
  location: z.string().max(80).optional(),
  department: z.string().trim().max(100).optional(),
});
