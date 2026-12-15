import { z } from 'zod';
import User from '../models/User.js';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import PayrollRevision from '../models/PayrollRevision.js';
import PayrollReversal from '../models/PayrollReversal.js';
import PayrollSettings from '../models/PayrollSettings.js';
import SalaryStructure from '../models/SalaryStructure.js';
import Attendance from '../models/Attendance.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import LeavePolicy from '../models/LeavePolicy.js';
import LeaveRequest from '../models/LeaveRequest.js';
import OvertimeRequest from '../models/OvertimeRequest.js';
import { calculatePayroll } from '../services/payrollService.js';
import { buildPayslipPdf } from '../services/payslipPdf.js';
import { recordAudit } from '../services/auditService.js';
import { buildLeaveDateBreakdown } from '../services/leaveCalendar.js';
import { beginPayrollReversal } from '../services/payrollReversal.js';
import { notifyEmployeeEvent } from '../services/notificationService.js';
import { resolveCompanyTimeZone } from '../services/companyTimeZone.js';
import { config } from '../config.js';

const component = z.object({ name: z.string().trim().min(1).max(100), amount: z.number().finite().min(0).max(1_000_000_000) });
const settingsSchema = z.object({
  standardDailyHours: z.number().finite().min(1).max(24), workingDaysMode: z.enum(['calendar_minus_weekly_offs', 'fixed']), fixedWorkingDays: z.number().int().min(1).max(31),
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7).refine((items) => new Set(items).size === items.length, 'Weekly offs must be unique'),
  missingAttendanceTreatment: z.enum(['block', 'unpaid']), deductionsProration: z.enum(['full_month', 'pro_rata']),
  overtimeEnabled: z.boolean(), overtimeMinMinutesPerDay: z.number().int().min(0).max(1440),
  maxOvertimeHoursPerMonth: z.number().finite().min(0).max(744), halfDayDeductionFactor: z.number().finite().min(0).max(1), currency: z.string().trim().regex(/^[A-Z]{3}$/),
});
const structureSchema = z.object({ employeeId: z.string().trim().min(1), basic: z.number().finite().min(0).max(1_000_000_000), hra: z.number().finite().min(0).max(1_000_000_000), professionalTax: z.number().finite().min(0).max(1_000_000_000), overtimeRatePerHour: z.number().finite().min(0).max(1_000_000_000), allowances: z.array(component).max(50).default([]), deductions: z.array(component).max(50).default([]), effectiveFrom: z.string().date() });
const structureEndDateSchema = z.object({ effectiveTo: z.string().date() });
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const reasonSchema = z.string().trim().min(5).max(1000);
const safeSnapshot = (payroll) => ({ salarySnapshot: payroll.salarySnapshot, attendanceSummary: payroll.attendanceSummary, earnings: payroll.earnings, deductions: payroll.deductions, overtimeHours: payroll.overtimeHours, overtimePay: payroll.overtimePay, gross: payroll.gross, totalDeductions: payroll.totalDeductions, net: payroll.net, adjustments: payroll.adjustments, status: payroll.status });
export const payrollRolesForGenerator = (role) => role === 'admin' ? ['employee', 'hr'] : ['employee'];

export async function getSettings(_req, res) { const item = await PayrollSettings.findOne({ key: 'default' }).lean(); res.json({ settings: item || { isConfigured: false } }); }
export async function updateSettings(req, res) {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Only Admin can configure payroll policy' });
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide explicit payroll workday, missing-attendance, overtime, deduction proration and currency rules' });
  const settings = await PayrollSettings.findOneAndUpdate({ key: 'default' }, { ...parsed.data, isConfigured: true }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true });
  await recordAudit({ actor: req.user.id, action: 'payroll-policy.configured', entityType: 'payroll-settings', entityId: 'default', metadata: { currency: settings.currency, overtimeEnabled: settings.overtimeEnabled } });
  res.json({ settings });
}
export async function listStructures(req, res) {
  const filter = { isActive: true };
  if (req.query.employeeId) { const user = await User.findOne({ employeeId: String(req.query.employeeId), role: 'employee' }).select('_id'); if (!user) return res.status(404).json({ message: 'Employee not found' }); filter.employee = user.id; }
  const items = await SalaryStructure.find(filter).populate('employee', 'name employeeId department').sort({ effectiveFrom: -1 }).limit(1000).lean(); res.json({ items });
}
export async function myStructures(req, res) { const items = await SalaryStructure.find({ employee: req.user.id, isActive: true }).sort({ effectiveFrom: -1 }).limit(100).lean(); res.json({ items }); }
export async function createStructure(req, res) {
  const parsed = structureSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide a valid salary structure, including explicit professional tax and overtime rate values' });
  const user = await User.findOne({ employeeId: parsed.data.employeeId, role: { $in: ['employee', 'hr'] }, isActive: true }).select('_id role'); if (!user) return res.status(404).json({ message: 'Active employee or HR account not found' });
  const effectiveFrom = new Date(`${parsed.data.effectiveFrom}T00:00:00.000Z`);
  const existing = await SalaryStructure.find({ employee: user.id, isActive: true }).select('_id effectiveFrom effectiveTo').lean();
  const conflict = existing.find((item) => new Date(item.effectiveFrom) <= effectiveFrom && (!item.effectiveTo || new Date(item.effectiveTo) >= effectiveFrom)
    || new Date(item.effectiveFrom) > effectiveFrom && (!item.effectiveTo || new Date(item.effectiveTo) >= new Date(item.effectiveFrom)));
  if (conflict) return res.status(409).json({ message: 'An active salary structure overlaps this effective period. End-date the existing structure before saving the new one.', existingStructureId: String(conflict._id) });
  const item = await SalaryStructure.create({ employee: user.id, ...parsed.data, effectiveFrom, createdBy: req.user.id });
  await recordAudit({ actor: req.user.id, subject: user.id, action: 'salary-structure.created', entityType: 'salary-structure', entityId: String(item.id), metadata: { effectiveFrom: parsed.data.effectiveFrom } }); res.status(201).json({ item });
}

export async function endStructure(req, res) {
  const parsed = structureEndDateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid end date for the salary structure' });
  const item = await SalaryStructure.findById(req.params.structureId);
  if (!item || !item.isActive) return res.status(404).json({ message: 'Active salary structure not found' });
  const effectiveTo = new Date(`${parsed.data.effectiveTo}T23:59:59.999Z`);
  if (effectiveTo < item.effectiveFrom) return res.status(400).json({ message: 'The end date must be on or after the salary structure start date' });
  const others = await SalaryStructure.find({ employee: item.employee, isActive: true, _id: { $ne: item._id } }).select('effectiveFrom effectiveTo').lean();
  const overlap = others.some((other) => {
    const otherFrom = new Date(other.effectiveFrom);
    const otherTo = other.effectiveTo ? new Date(other.effectiveTo) : null;
    return otherFrom <= effectiveTo && (!otherTo || otherTo >= item.effectiveFrom);
  });
  if (overlap) return res.status(409).json({ message: 'This end date would overlap another active salary structure. Choose a date before the next structure starts.' });
  item.effectiveTo = effectiveTo;
  await item.save();
  await recordAudit({ actor: req.user.id, subject: item.employee, action: 'salary-structure.end-dated', entityType: 'salary-structure', entityId: String(item.id), metadata: { effectiveTo: parsed.data.effectiveTo } });
  return res.json({ item });
}

export async function payrollPrecheck(req, res) {
  const parsed = monthSchema.safeParse(req.query.month);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a valid payroll month' });
  const [year, monthNumber] = parsed.data.split('-').map(Number);
  const periodStart = `${parsed.data}-01`;
  const periodEnd = `${parsed.data}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, '0')}`;
  const users = await User.find({
    role: { $in: payrollRolesForGenerator(req.user.role) },
    isActive: true,
    employeeId: { $type: 'string', $ne: '' },
  }).select('name employeeId role department joiningDate primaryWorkLocation').sort({ name: 1 }).limit(2000).lean();
  const ids = users.map((user) => user._id);
  const structures = ids.length ? await SalaryStructure.find({ employee: { $in: ids }, isActive: true }).select('employee effectiveFrom effectiveTo').lean() : [];
  const byEmployee = new Map();
  for (const structure of structures) {
    const key = String(structure.employee);
    byEmployee.set(key, [...(byEmployee.get(key) || []), structure]);
  }
  const items = [];
  for (let offset = 0; offset < users.length; offset += 25) {
    const chunk = users.slice(offset, offset + 25);
    const checked = await Promise.all(chunk.map(async (user) => {
      const employeeStructures = byEmployee.get(String(user._id)) || [];
      const blockers = [];
      const effectiveThisMonth = employeeStructures.filter((structure) => {
        const from = new Date(structure.effectiveFrom);
        const to = structure.effectiveTo ? new Date(structure.effectiveTo) : null;
        return from <= new Date(`${periodEnd}T23:59:59.999Z`) && (!to || to >= new Date(`${periodStart}T00:00:00.000Z`));
      });
      if (!effectiveThisMonth.length) blockers.push({ code: 'missing_structure', message: 'No active salary structure covers this payroll month.', fixPage: 'payroll' });
      const overlaps = effectiveThisMonth.some((left, index) => effectiveThisMonth.slice(index + 1).some((right) => {
        const start = Math.max(new Date(left.effectiveFrom).valueOf(), new Date(right.effectiveFrom).valueOf());
        const leftEnd = left.effectiveTo ? new Date(left.effectiveTo).valueOf() : Number.POSITIVE_INFINITY;
        const rightEnd = right.effectiveTo ? new Date(right.effectiveTo).valueOf() : Number.POSITIVE_INFINITY;
        const end = Math.min(leftEnd, rightEnd);
        return start <= end && end >= new Date(`${periodStart}T00:00:00.000Z`).valueOf() && start <= new Date(`${periodEnd}T23:59:59.999Z`).valueOf();
      }));
      if (overlaps) blockers.push({ code: 'overlapping_structures', message: 'Multiple active salary structures overlap during this payroll month.', fixPage: 'payroll' });
      try {
        await buildLeaveDateBreakdown(user, periodStart, periodEnd, 'full');
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('active holiday calendar')) throw error;
        blockers.push({ code: 'missing_holiday_calendar', message: 'No active holiday calendar applies to this employee.', fixPage: 'leave' });
      }
      return { employee: { _id: String(user._id), name: user.name, employeeId: user.employeeId, role: user.role, department: user.department || '' }, blockers };
    }));
    items.push(...checked);
  }
  const counts = items.flatMap((item) => item.blockers).reduce((result, blocker) => ({ ...result, [blocker.code]: (result[blocker.code] || 0) + 1 }), {});
  return res.json({ month: parsed.data, employeeCount: items.length, blockedEmployeeCount: items.filter((item) => item.blockers.length).length, counts, items });
}

async function loadPolicies() {
  const [settings, attendancePolicy, leavePolicy] = await Promise.all([PayrollSettings.findOne({ key: 'default', isConfigured: true }).lean(), AttendancePolicy.findOne({ key: 'company', isConfigured: true }).select('timeZone').lean(), LeavePolicy.findOne({ key: 'company', isConfigured: true }).lean()]);
  const effectiveTimeZone = resolveCompanyTimeZone(attendancePolicy?.timeZone, config.attendanceTimezone);
  const issues = []; if (!settings) issues.push('Payroll settings are missing. Ask Admin to configure payroll settings before generation.'); if (!leavePolicy) issues.push('Leave policy is missing. Ask Admin to configure the company leave policy before generation.');
  if (leavePolicy && leavePolicy.approvalStatus !== 'company_approved') issues.push('Leave policy is still proposed; Admin must record company approval before payroll calculation');
  if (settings && !['block', 'unpaid'].includes(settings.missingAttendanceTreatment)) issues.push('Missing-attendance treatment has not been explicitly configured');
  if (settings && !['full_month', 'pro_rata'].includes(settings.deductionsProration)) issues.push('Fixed-deduction proration has not been explicitly configured');
  try { new Intl.DateTimeFormat('en', { timeZone: effectiveTimeZone }); } catch { issues.push('The configured company attendance timezone and ATTENDANCE_TIMEZONE fallback are invalid.'); }
  return { settings, attendancePolicy: { ...attendancePolicy, timeZone: effectiveTimeZone }, leavePolicy, issues };
}
async function calculateEmployee(employee, month, policies) {
  const { settings, attendancePolicy, leavePolicy } = policies;
  const [year, monthNumber] = month.split('-').map(Number); const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(); const periodEnd = `${month}-${String(lastDay).padStart(2, '0')}`; const periodStart = `${month}-01`;
  const structure = await SalaryStructure.findOne({ employee: employee.id, isActive: true, effectiveFrom: { $lte: new Date(`${periodEnd}T23:59:59.999Z`) }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: new Date(`${periodStart}T00:00:00.000Z`) } }] }).sort({ effectiveFrom: -1 }).lean();
  const problems = []; if (!structure) problems.push('No effective active salary structure'); else { if (!Number.isFinite(structure.professionalTax)) problems.push('Professional tax is missing'); if (!Number.isFinite(structure.overtimeRatePerHour)) problems.push('Overtime rate is missing'); }
  if (!settings || !attendancePolicy?.timeZone || !leavePolicy) return { problems };
  if (problems.length) return { problems };
  const [attendance, approvedLeave, overtime] = await Promise.all([
    Attendance.find({ employee: employee.id, date: { $gte: periodStart, $lte: periodEnd } }).select('date checkIn checkOut workingHours status').lean(),
    LeaveRequest.find({ employee: employee.id, status: 'approved', startDate: { $lte: periodEnd }, endDate: { $gte: periodStart } }).lean(),
    OvertimeRequest.find({ employee: employee.id, status: 'approved', date: { $gte: periodStart, $lte: periodEnd } }).select('date hours').lean(),
  ]);
  const leaveTypes = new Map((leavePolicy.leaveTypes || []).map((item) => [item.code, item])); const leaveForCalculation = [];
  for (const item of approvedLeave) {
    const type = leaveTypes.get(item.leaveTypeCode); if (!type && typeof item.isPaidAtApproval !== 'boolean') return { problems: ['An approved leave type is no longer configured and has no saved paid/unpaid snapshot; reconcile leave history'] };
    let dateBreakdown = item.dateBreakdown || [];
    if (!dateBreakdown.length) {
      try { dateBreakdown = (await buildLeaveDateBreakdown(employee, item.startDate, item.endDate, item.duration || 'full')).days; }
      catch { return { problems: ['An approved historical leave request has no usable date breakdown or holiday calendar'] }; }
    }
    leaveForCalculation.push({ dateBreakdown, isPaid: item.isPaidAtApproval ?? type.isPaid });
  }
  let calendarMonth;
  try { calendarMonth = await buildLeaveDateBreakdown(employee, periodStart, periodEnd, 'full'); }
  catch (error) { return { problems: [error instanceof Error ? error.message : 'Employee holiday calendar is not configured'] }; }
  if (leaveForCalculation.includes(null)) return { problems: ['An approved leave type is no longer configured; reconcile leave history'] };
  const attendanceByDate = new Map(attendance.map((item) => [item.date, item]));
  const approvedOvertimeMinutes = overtime.reduce((total, item) => { const record = attendanceByDate.get(item.date); if (!record?.checkIn || !record?.checkOut) return total; const actualMinutes = Math.max(0, Math.round(Number(record.workingHours || 0) * 60)); const extraMinutes = Math.max(0, actualMinutes - settings.standardDailyHours * 60); return extraMinutes >= settings.overtimeMinMinutesPerDay ? total + Math.min(Math.round(item.hours * 60), extraMinutes) : total; }, 0);
  const payrollSettings = { ...settings, weeklyOffDays: calendarMonth.calendar.weeklyOffDays };
  const nonWorkingDates = calendarMonth.days.filter((day) => day.kind !== 'working').map((day) => day.date);
  const result = calculatePayroll({ month, structure, attendance, settings: payrollSettings, joiningDate: employee.joiningDate, isActive: employee.isActive, timeZone: attendancePolicy.timeZone, approvedLeave: leaveForCalculation, approvedOvertimeMinutes, nonWorkingDates });
  if (result.skipped) return { problems: [result.reason] }; if (result.incomplete) return { problems: [...result.warnings, ...result.incompleteDates.map((date) => `Missing or incomplete attendance on ${date}`)] };
  return { result, structure, problems: [] };
}
function payrollValues(employee, month, calculated, actor) {
  const { result, structure } = calculated;
  return { employee: employee.id, month, salarySnapshot: { basic: structure.basic, hra: structure.hra, professionalTax: structure.professionalTax, overtimeRatePerHour: structure.overtimeRatePerHour, allowances: structure.allowances, deductions: structure.deductions, effectiveFrom: structure.effectiveFrom }, attendanceSummary: result.attendanceSummary, earnings: result.earnings, deductions: result.deductions, overtimeHours: result.overtimeHours, overtimePay: result.overtimePay, gross: result.gross, baseGross: result.gross, totalDeductions: result.totalDeductions, baseTotalDeductions: result.totalDeductions, net: result.net, baseNet: result.net, currency: result.currency, warnings: result.warnings, payableDays: result.attendanceSummary.payableDays, generatedBy: actor, status: 'calculated' };
}
export async function preview(req, res) {
  const parsed = z.object({ month: monthSchema, employeeId: z.string().trim().min(1), reason: reasonSchema.optional() }).safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide a payroll month, employee ID and valid correction reason when recalculating' });
  const employee = await User.findOne({ employeeId: parsed.data.employeeId, isActive: true }); if (!employee) return res.status(404).json({ message: 'Active employee not found' });
  if (employee.role === 'admin') return res.status(403).json({ message: 'Payroll is not available for Admin accounts' });
  if (req.user.role === 'hr' && employee.role !== 'employee') return res.status(403).json({ message: 'HR may create payroll for employee-role users only' });
  if (!['employee', 'hr'].includes(employee.role)) return res.status(404).json({ message: 'Active employee not found' });
  const policies = await loadPolicies(); if (policies.issues.length) return res.status(503).json({ message: policies.issues.join('; ') });
  const prepared = await calculateEmployee(employee, parsed.data.month, policies); if (prepared.problems.length) return res.status(409).json({ message: 'Payroll inputs are incomplete', issues: prepared.problems });
  const existing = await Payroll.findOne({ employee: employee.id, month: parsed.data.month }); if (existing && ['reviewed', 'finalized', 'reversing', 'paid'].includes(existing.status)) return res.status(409).json({ message: 'Reviewed, finalizing or finalized payroll cannot be recalculated through preview' });
  if (existing && !parsed.data.reason) return res.status(409).json({ message: 'A correction reason is required to recalculate an existing payroll record' });
  if (existing) await PayrollRevision.create({ payroll: existing.id, employee: employee.id, month: existing.month, revision: await PayrollRevision.countDocuments({ payroll: existing.id }) + 1, action: 'recalculated', reason: parsed.data.reason, actor: req.user.id, snapshot: safeSnapshot(existing) });
  const values = payrollValues(employee, parsed.data.month, prepared, req.user.id); let item;
  try { if (existing) { Object.assign(existing, values); item = await existing.save(); } else item = await Payroll.create(values); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'Payroll already exists for this employee and period' }); throw error; }
  await recordAudit({ actor: req.user.id, subject: employee.id, action: 'payroll.calculated', entityType: 'payroll', entityId: String(item.id), metadata: { month: item.month } }); res.json({ item });
}
export async function generateRun(req, res) {
  const parsed = z.object({ month: monthSchema }).safeParse(req.body); if (!parsed.success) return res.status(400).json({ message: 'Provide a payroll month as YYYY-MM' });
  const month = parsed.data.month; const policies = await loadPolicies(); const employees = await User.find({ role: { $in: payrollRolesForGenerator(req.user.role) }, isActive: true }).sort({ employeeId: 1 });
  if (employees.length === 0) return res.status(409).json({ message: 'No active employees are eligible for payroll in this period' });
  if (await PayrollReversal.exists({ month, status: 'pending' })) return res.status(409).json({ message: 'A payroll reversal is being recovered for this period; refresh and retry' });
  let run;
  try { run = await PayrollRun.findOneAndUpdate({ month }, { $setOnInsert: { month, status: 'pending', eligibleEmployeeCount: employees.length, calculatedEmployeeCount: 0, issues: [] } }, { upsert: true, new: true, setDefaultsOnInsert: true }); }
  catch (error) { if (error.code !== 11000) throw error; run = await PayrollRun.findOne({ month }); }
  const runLock = await PayrollRun.findOneAndUpdate({ _id: run.id, status: { $nin: ['calculating', 'adjusting', 'finalizing', 'finalized', 'reversing'] } }, { $set: { status: 'calculating' } }, { new: true });
  if (!runLock) return res.status(409).json({ message: 'Payroll period is already calculating, finalizing or finalized' });
  if (await PayrollReversal.exists({ month, status: 'pending' })) { runLock.status = 'pending'; await runLock.save(); return res.status(409).json({ message: 'A payroll reversal is being recovered for this period; refresh and retry' }); }
  const issues = policies.issues.map((message) => ({ code: 'POLICY_MISSING', message })); let count = 0;
  try {
  for (const employee of employees) {
    if (policies.issues.length) break;
    const prepared = await calculateEmployee(employee, month, policies);
    if (prepared.problems.length) { issues.push(...prepared.problems.map((message) => ({ employee: employee.id, employeeName: employee.name, employeeId: employee.employeeId, code: 'INPUT_INCOMPLETE', message }))); continue; }
    const existing = await Payroll.findOne({ employee: employee.id, month });
    if (existing && ['finalized', 'paid'].includes(existing.status)) { issues.push({ employee: employee.id, employeeName: employee.name, employeeId: employee.employeeId, code: 'FINALIZED_RECORD', message: 'Finalized payroll is locked; use the Admin reversal workflow before recalculation' }); continue; }
    if (existing) {
      if (existing.status !== 'reversed') { const parsedReason = reasonSchema.safeParse(req.body.reason); if (!parsedReason.success) { issues.push({ employee: employee.id, employeeName: employee.name, employeeId: employee.employeeId, code: 'REASON_REQUIRED', message: 'A correction reason is required to recalculate an existing record' }); continue; }
        await PayrollRevision.create({ payroll: existing.id, employee: employee.id, month, revision: await PayrollRevision.countDocuments({ payroll: existing.id }) + 1, action: 'recalculated', reason: parsedReason.data, actor: req.user.id, snapshot: safeSnapshot(existing) }); }
      Object.assign(existing, payrollValues(employee, month, prepared, req.user.id)); await existing.save();
    } else {
      try { await Payroll.create(payrollValues(employee, month, prepared, req.user.id)); } catch (error) { if (error.code === 11000) { issues.push({ employee: employee.id, employeeName: employee.name, employeeId: employee.employeeId, code: 'DUPLICATE_GENERATION', message: 'Concurrent generation created this payroll record; refresh and review' }); continue; } throw error; }
    }
    count += 1;
  }
  runLock.status = issues.length ? 'pending' : 'calculated'; runLock.eligibleEmployeeCount = employees.length; runLock.calculatedEmployeeCount = count; runLock.issues = issues; runLock.calculatedBy = req.user.id; runLock.calculatedAt = new Date(); runLock.reviewedBy = undefined; runLock.reviewedAt = undefined; await runLock.save();
  } catch (error) { runLock.status = 'pending'; await runLock.save(); throw error; }
  await recordAudit({ actor: req.user.id, action: 'payroll.run-calculated', entityType: 'payroll-run', entityId: String(runLock.id), metadata: { month, eligibleEmployeeCount: employees.length, calculatedEmployeeCount: count, issueCount: issues.length } });
  const items = await Payroll.find({ month }).populate('employee', 'name employeeId department').sort({ createdAt: -1 }).lean(); res.json({ run: runLock, items });
}
export async function listPayroll(req, res) {
  const parsed = monthSchema.safeParse(req.query.month); if (!parsed.success) return res.status(400).json({ message: 'Provide a payroll month as YYYY-MM' });
  const filter = { month: parsed.data };
  if (req.user.role === 'hr') filter.employee = { $in: await User.find({ role: 'employee' }).distinct('_id') };
  const [items, run] = await Promise.all([Payroll.find(filter).populate('employee', 'name employeeId department role').sort({ createdAt: -1 }).limit(1000).lean(), PayrollRun.findOne({ month: parsed.data }).lean()]); res.json({ items, run });
}
export async function reviewPayroll(req, res) {
  const item = await Payroll.findById(req.params.payrollId); if (!item) return res.status(404).json({ message: 'Payroll record not found' });
  if (req.user.role === 'hr' && await User.exists({ _id: item.employee, role: { $ne: 'employee' } })) return res.status(403).json({ message: 'HR may review payroll for employee-role users only' });
  if (item.status !== 'calculated') return res.status(409).json({ message: 'Only calculated payroll can be reviewed' });
  const reviewedAt = new Date();
  const reviewedItem = await Payroll.findOneAndUpdate({ _id: item.id, status: 'calculated' }, { $set: { status: 'reviewed', reviewedBy: req.user.id, reviewedAt } }, { new: true });
  if (!reviewedItem) return res.status(409).json({ message: 'Payroll record changed while it was being reviewed' });
  const run = await PayrollRun.findOne({ month: item.month }); const records = await Payroll.find({ month: item.month }).select('status').lean();
  if (run && run.issues.length === 0 && records.length === run.eligibleEmployeeCount && records.every((record) => record.status === 'reviewed')) await PayrollRun.findOneAndUpdate({ _id: run.id, status: { $in: ['calculated', 'reviewed'] } }, { $set: { status: 'reviewed', reviewedBy: req.user.id, reviewedAt: new Date() } });
  await recordAudit({ actor: req.user.id, subject: item.employee, action: 'payroll.reviewed', entityType: 'payroll', entityId: String(item.id), metadata: { month: item.month } }); res.json({ item: reviewedItem, run });
}
export async function adjustPayroll(req, res) {
  const parsed = z.object({ reason: reasonSchema, adjustments: z.array(z.object({ type: z.enum(['earning', 'deduction']), name: z.string().trim().min(1).max(100), amount: z.number().finite().min(0).max(1_000_000_000) })).min(1).max(50) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide at least one valid adjustment and a reason of at least five characters' });
  const item = await Payroll.findById(req.params.payrollId); if (!item) return res.status(404).json({ message: 'Payroll record not found' });
  if (req.user.role === 'hr' && await User.exists({ _id: item.employee, role: { $ne: 'employee' } })) return res.status(403).json({ message: 'HR may adjust payroll for employee-role users only' });
  if (!['calculated', 'reviewed'].includes(item.status)) return res.status(409).json({ message: 'Only unfinalized payroll can be adjusted; finalized payroll requires Admin reversal' });
  const run = await PayrollRun.findOne({ month: item.month });
  if (run) {
    const locked = await PayrollRun.findOneAndUpdate({ _id: run.id, status: { $in: ['calculated', 'reviewed'] } }, { $set: { status: 'adjusting' } }, { new: true });
    if (!locked) return res.status(409).json({ message: 'Payroll period is being adjusted, finalized or changed; refresh before retrying' });
  }
  try {
  item.adjustments.push({ reason: parsed.data.reason, changes: parsed.data.adjustments, actor: req.user.id, at: new Date() });
  const allChanges = item.adjustments.flatMap((entry) => entry.changes || []); const earningsAdjust = allChanges.filter((part) => part.type === 'earning'); const deductionAdjust = allChanges.filter((part) => part.type === 'deduction');
  item.earnings = item.earnings.filter((part) => !part.adjustment).concat(earningsAdjust.map((part) => ({ name: part.name, amount: part.amount, adjustment: true })));
  item.deductions = item.deductions.filter((part) => !part.adjustment).concat(deductionAdjust.map((part) => ({ name: part.name, amount: part.amount, adjustment: true })));
  const earningDelta = earningsAdjust.reduce((sum, part) => sum + part.amount, 0); const deductionDelta = deductionAdjust.reduce((sum, part) => sum + part.amount, 0);
  item.gross = Number(item.baseGross) + earningDelta; item.totalDeductions = Number(item.baseTotalDeductions) + deductionDelta; item.net = Math.max(0, item.gross - item.totalDeductions); item.status = 'calculated'; item.reviewedBy = undefined; item.reviewedAt = undefined; await item.save();
  if (run) await PayrollRun.updateOne({ _id: run.id, status: 'adjusting' }, { $set: { status: 'calculated' }, $unset: { reviewedBy: 1, reviewedAt: 1 } });
  await recordAudit({ actor: req.user.id, subject: item.employee, action: 'payroll.adjusted', entityType: 'payroll', entityId: String(item.id), metadata: { month: item.month, reason: parsed.data.reason, adjustmentCount: parsed.data.adjustments.length } }); res.json({ item });
  } catch (error) {
    if (run) await PayrollRun.updateOne({ _id: run.id, status: 'adjusting' }, { $set: { status: 'calculated' }, $unset: { reviewedBy: 1, reviewedAt: 1 } });
    throw error;
  }
}
export async function finalizeRun(req, res) {
  const parsed = monthSchema.safeParse(req.params.month); if (!parsed.success) return res.status(400).json({ message: 'Provide a payroll month as YYYY-MM' });
  const run = await PayrollRun.findOne({ month: parsed.data }); if (!run) return res.status(404).json({ message: 'Payroll run not found' });
  if (run.status !== 'reviewed' || run.issues.length) return res.status(409).json({ message: 'Every eligible employee record must be calculated and reviewed with no unresolved issues before finalization' });
  const locked = await PayrollRun.findOneAndUpdate({ _id: run.id, status: 'reviewed' }, { $set: { status: 'finalizing', finalizingBy: req.user.id } }, { new: true }); if (!locked) return res.status(409).json({ message: 'Payroll run is already being finalized or has changed' });
  try {
    const result = await Payroll.updateMany({ month: run.month, status: 'reviewed' }, { $set: { status: 'finalized', finalizedBy: req.user.id, finalizedAt: new Date() } });
    if (result.modifiedCount !== run.eligibleEmployeeCount) throw new Error('Payroll review set changed during finalization');
    locked.status = 'finalized'; locked.finalizedBy = req.user.id; locked.finalizedAt = new Date(); locked.finalizingBy = undefined; await locked.save();
  } catch (error) { await Payroll.updateMany({ month: run.month, status: 'finalized', finalizedBy: req.user.id }, { $set: { status: 'reviewed' }, $unset: { finalizedBy: 1, finalizedAt: 1 } }); locked.status = 'reviewed'; locked.finalizingBy = undefined; await locked.save(); throw error; }
  await recordAudit({ actor: req.user.id, action: 'payroll.run-finalized', entityType: 'payroll-run', entityId: String(locked.id), metadata: { month: locked.month, count: locked.eligibleEmployeeCount } });
  const finalizedItems = await Payroll.find({ month: locked.month, status: 'finalized' }).select('_id employee month').lean();
  for (const item of finalizedItems) await notifyEmployeeEvent({ employee: item.employee, title: 'Payslip available', message: `Your finalized ${item.month} payroll payslip is available in the employee portal.`, category: 'payroll', sourceType: 'payroll', sourceId: item._id, event: 'finalized' });
  res.json({ run: locked });
}
export async function reversePayroll(req, res) {
  const parsed = reasonSchema.safeParse(req.body?.reason); if (!parsed.success) return res.status(400).json({ message: 'A reversal reason of at least five characters is required' });
  const item = await beginPayrollReversal({ payrollId: req.params.payrollId, actor: req.user.id, reason: parsed.data });
  if (!item) return res.status(404).json({ message: 'Payroll record not found' });
  res.json({ item });
}
export async function payrollRevisions(req, res) {
  const payroll = await Payroll.findById(req.params.payrollId).select('_id employee'); if (!payroll) return res.status(404).json({ message: 'Payroll record not found' });
  if (req.user.role === 'hr' && await User.exists({ _id: payroll.employee, role: { $ne: 'employee' } })) return res.status(403).json({ message: 'HR may view payroll history for employee-role users only' });
  const items = await PayrollRevision.find({ payroll: payroll.id }).populate('actor', 'name employeeId role').sort({ revision: -1 }).limit(100).lean(); res.json({ items });
}
export async function myPayslips(req, res) {
  const pendingReversals = await PayrollReversal.find({ employee: req.user.id, status: 'pending' }).distinct('payroll');
  const items = await Payroll.find({ employee: req.user.id, status: { $in: ['finalized', 'paid'] }, _id: { $nin: pendingReversals } }).sort({ month: -1 }).limit(100).lean();
  res.json({ items });
}
export async function downloadPayslip(req, res) {
  const item = await Payroll.findById(req.params.payrollId).populate('employee', 'name employeeId department designation role'); if (!item) return res.status(404).json({ message: 'Payslip not found' });
  if (await PayrollReversal.exists({ payroll: item.id, status: 'pending' })) return res.status(404).json({ message: 'Payslip is unavailable while its payroll reversal is being completed' });
  if (!['finalized', 'paid'].includes(item.status)) return res.status(404).json({ message: 'Payslip is not available' });
  const ownerId = String(item.employee?._id || item.employee); if (['employee', 'hr'].includes(req.user.role) && ownerId !== String(req.user.id)) return res.status(404).json({ message: 'Payslip not found' });
  if (!['employee', 'hr', 'admin'].includes(req.user.role)) return res.status(403).json({ message: 'Access denied' });
  const pdf = buildPayslipPdf(item); res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="payslip-${item.month}.pdf"`, 'Cache-Control': 'no-store' }); res.send(pdf);
}
