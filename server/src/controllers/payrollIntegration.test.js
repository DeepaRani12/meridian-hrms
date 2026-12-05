import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

const runIntegration = process.env.RUN_PHASE61_PAYROLL_TEST === 'true';
const databaseName = `meridian_hrms_phase61_payroll_test_${randomBytes(6).toString('hex')}`;
const jwtSecret = randomBytes(40).toString('hex');
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${databaseName}`;
process.env.JWT_SECRET = jwtSecret;

const [{ default: mongoose }, { default: app }, { default: User }, { default: AttendancePolicy }, { default: HolidayCalendar }, { default: LeaveBalance }, { default: Payroll }, { default: PayrollRun }, { default: PayrollRevision }, { default: AuditEvent }, { default: Attendance }] = await Promise.all([
  import('mongoose'), import('../app.js'), import('../models/User.js'), import('../models/AttendancePolicy.js'), import('../models/HolidayCalendar.js'), import('../models/LeaveBalance.js'), import('../models/Payroll.js'), import('../models/PayrollRun.js'), import('../models/PayrollRevision.js'), import('../models/AuditEvent.js'), import('../models/Attendance.js'),
]);

const integrationTest = runIntegration ? test : test.skip;
let server; let baseUrl; let admin; let hr; let firstEmployee; let secondEmployee; let tokens; let payrollItems;
const tokenFor = (user) => jwt.sign({ sub: String(user._id) }, jwtSecret, { expiresIn: '30m' });
const api = (path, token, init = {}) => fetch(`${baseUrl}/api${path}`, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } });
const type = (code, name, isPaid, balanceTracked) => ({ code, name, isPaid, annualEntitlementDays: isPaid ? 12 : null, monthlyAccrualDays: isPaid ? 1 : 0, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: isPaid ? 12 : null, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked, isStatutory: false, isConfigurable: true, isActive: true });

describe('isolated payroll end-to-end workflow', () => {
  beforeAll(async () => {
    if (!runIntegration) return;
    if (!databaseName.startsWith('meridian_hrms_phase61_payroll_test_') || databaseName === 'meridian_hrms') throw new Error('Unsafe payroll integration database target');
    await mongoose.connect(process.env.MONGO_URI);
    if (mongoose.connection.db.databaseName !== databaseName || mongoose.connection.db.databaseName === 'meridian_hrms') throw new Error('Payroll test connected to an unexpected database');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    [admin, hr, firstEmployee, secondEmployee] = await User.create([
      { name: 'Phase 6.1 Admin', email: 'phase61-admin@example.test', password: 'synthetic-test-only', role: 'admin', isActive: true },
      { name: 'Phase 6.1 HR', email: 'phase61-hr@example.test', password: 'synthetic-test-only', role: 'hr', isActive: true },
      { name: 'Payroll Test One', email: 'phase61-employee-one@example.test', password: 'synthetic-test-only', employeeId: 'EMP-PHASE61-ONE', department: 'Operations', designation: 'Analyst', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'employee', isActive: true },
      { name: 'Payroll Test Two', email: 'phase61-employee-two@example.test', password: 'synthetic-test-only', employeeId: 'EMP-PHASE61-TWO', department: 'Operations', designation: 'Analyst', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'employee', isActive: true },
    ]);
    tokens = { admin: tokenFor(admin), hr: tokenFor(hr), first: tokenFor(firstEmployee), second: tokenFor(secondEmployee) };
    await AttendancePolicy.create({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata' });
    await HolidayCalendar.create({ code: 'phase61-default', name: 'Phase 6.1 test calendar', departments: [], locations: [], weeklyOffDays: [0], isDefault: true, isActive: true, createdBy: admin.id });
    await LeaveBalance.create({ employee: firstEmployee.id, leaveTypeCode: 'cl', year: 2027, balanceDays: 3 });
  }, 30000);

  afterAll(async () => {
    if (!runIntegration) return;
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      if (mongoose.connection.db.databaseName !== databaseName || !databaseName.startsWith('meridian_hrms_phase61_payroll_test_')) throw new Error('Refusing to drop a non-test database');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 30000);

  integrationTest('calculates independent expected pay, finalizes through API, enforces isolation and reverses with audit history', async () => {
    const settings = { standardDailyHours: 8, workingDaysMode: 'fixed', fixedWorkingDays: 26, weeklyOffDays: [0], missingAttendanceTreatment: 'unpaid', deductionsProration: 'full_month', overtimeEnabled: true, overtimeMinMinutesPerDay: 30, maxOvertimeHoursPerMonth: 60, halfDayDeductionFactor: 0.5, currency: 'INR' };
    expect((await api('/payroll/settings', tokens.admin, { method: 'PATCH', body: JSON.stringify(settings) })).status).toBe(200);
    expect((await api('/payroll/settings', tokens.hr, { method: 'PATCH', body: JSON.stringify(settings) })).status).toBe(403);

    const policyPayload = { leaveTypes: [type('cl', 'Casual Leave', true, true), type('lwp', 'Leave Without Pay', false, false)] };
    expect((await api('/leave/policy', tokens.admin, { method: 'PATCH', body: JSON.stringify(policyPayload) })).status).toBe(200);
    expect((await api('/leave/policy/approve', tokens.admin, { method: 'POST', body: JSON.stringify({ reason: 'Approved synthetic policy for isolated test', confirmCompanyApproval: true }) })).status).toBe(200);

    const structure = { basic: 52000, hra: 26000, professionalTax: 200, overtimeRatePerHour: 500, allowances: [{ name: 'Other allowance', amount: 26000 }], deductions: [{ name: 'Configured test deduction', amount: 500 }], effectiveFrom: '2026-01-01' };
    for (const employee of [firstEmployee, secondEmployee]) {
      const response = await api('/salary-structures', tokens.admin, { method: 'POST', body: JSON.stringify({ employeeId: employee.employeeId, ...structure }) });
      expect(response.status).toBe(201);
    }
    expect((await api('/salary-structures', tokens.hr)).status).toBe(200);
    expect((await api('/salary-structures', tokens.first)).status).toBe(403);
    expect((await api('/salary-structures/me', tokens.first)).status).toBe(200);

    const paidLeave = await api('/leave/requests', tokens.first, { method: 'POST', body: JSON.stringify({ leaveTypeCode: 'cl', startDate: '2027-02-02', endDate: '2027-02-02', duration: 'full', reason: 'Synthetic paid leave payroll test' }) });
    expect(paidLeave.status).toBe(201);
    const paidRequest = (await paidLeave.json()).item;
    expect((await api(`/leave/requests/${paidRequest._id}/decision`, tokens.hr, { method: 'POST', body: JSON.stringify({ decision: 'approve', remarks: 'Approved in isolated payroll test' }) })).status).toBe(200);
    const unpaidLeave = await api('/leave/requests', tokens.first, { method: 'POST', body: JSON.stringify({ leaveTypeCode: 'lwp', startDate: '2027-02-03', endDate: '2027-02-03', duration: 'full', reason: 'Synthetic unpaid leave payroll test' }) });
    expect(unpaidLeave.status).toBe(201);
    const unpaidRequest = (await unpaidLeave.json()).item;
    expect((await api(`/leave/requests/${unpaidRequest._id}/decision`, tokens.hr, { method: 'POST', body: JSON.stringify({ decision: 'approve', remarks: 'Approved in isolated payroll test' }) })).status).toBe(200);
    expect((await LeaveBalance.findOne({ employee: firstEmployee.id, leaveTypeCode: 'cl', year: 2027 })).balanceDays).toBe(2);

    const overtime = await api('/overtime/requests', tokens.first, { method: 'POST', body: JSON.stringify({ date: '2027-02-04', hours: 2, reason: 'Synthetic payroll overtime verification' }) });
    expect(overtime.status).toBe(201);
    const overtimeRequest = (await overtime.json()).item;
    expect((await api(`/overtime/requests/${overtimeRequest._id}/decision`, tokens.hr, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) })).status).toBe(200);
    expect((await api('/overtime/requests', tokens.first)).status).toBe(403);

    // Isolated attendance fixtures for every scheduled workday except approved leave days.
    const allWorkDates = [];
    for (let day = 1; day <= 28; day += 1) {
      const date = `2027-02-${String(day).padStart(2, '0')}`;
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue;
      allWorkDates.push(date);
    }
    const workDates = allWorkDates.filter((date) => !['2027-02-02', '2027-02-03'].includes(date));
    expect(workDates).toHaveLength(22);
    expect(allWorkDates).toHaveLength(24);
    const createAttendance = async (employee, dates, overtimeDay) => Attendance.insertMany(dates.map((date) => {
      const checkIn = new Date(`${date}T03:30:00.000Z`);
      const checkOut = new Date(`${date}T${date === overtimeDay ? '13:30' : '11:30'}:00.000Z`);
      return { employee: employee.id, date, checkIn, checkOut, checkInMethod: 'manual', checkOutMethod: 'manual', method: 'manual', workingHours: (checkOut - checkIn) / 3_600_000, status: 'present' };
    }));
    await Promise.all([createAttendance(firstEmployee, workDates, '2027-02-04'), createAttendance(secondEmployee, allWorkDates, null)]);

    const generated = await api('/payroll/generate', tokens.admin, { method: 'POST', body: JSON.stringify({ month: '2027-02' }) });
    expect(generated.status).toBe(200);
    const generatedBody = await generated.json();
    expect(generatedBody.run).toMatchObject({ status: 'calculated', eligibleEmployeeCount: 2, calculatedEmployeeCount: 2, issues: [] });
    payrollItems = generatedBody.items;
    const firstPayroll = payrollItems.find((item) => String(item.employee._id) === String(firstEmployee.id));
    const secondPayroll = payrollItems.find((item) => String(item.employee._id) === String(secondEmployee.id));
    expect(firstPayroll).toBeTruthy();
    expect(secondPayroll).toBeTruthy();

    // Independent expected calculation: 22 present + 1 paid leave = 23 payable;
    // 1 LWP day x 104,000 / 26 = 4,000 LOP; 2 approved OT hours x 500 = 1,000.
    expect(firstPayroll.attendanceSummary).toMatchObject({ eligibleWorkingDays: 24, presentDays: 22, paidLeaveDays: 1, unpaidLeaveDays: 1, payableDays: 23 });
    expect(firstPayroll.overtimeHours).toBe(2);
    expect(firstPayroll.overtimePay).toBe(1000);
    expect(firstPayroll.gross).toBe(105000);
    expect(firstPayroll.totalDeductions).toBe(4700);
    expect(firstPayroll.net).toBe(100300);
    expect(firstPayroll.deductions.find((item) => item.name === 'Loss of pay').amount).toBe(4000);
    expect(firstPayroll.warnings).not.toEqual(expect.arrayContaining([expect.stringContaining('Attendance overlaps approved leave')]));
    expect(secondPayroll.attendanceSummary).toMatchObject({ eligibleWorkingDays: 24, presentDays: 24, paidLeaveDays: 0, unpaidLeaveDays: 0, payableDays: 24 });
    expect(secondPayroll.gross).toBe(104000);
    expect(secondPayroll.totalDeductions).toBe(700);
    expect(secondPayroll.net).toBe(103300);
    expect((await api('/payroll/generate', tokens.first, { method: 'POST', body: JSON.stringify({ month: '2027-02' }) })).status).toBe(403);

    for (const item of payrollItems) expect((await api(`/payroll/${item._id}/review`, tokens.hr, { method: 'POST', body: '{}' })).status).toBe(200);
    const reviewed = await api('/payroll?month=2027-02', tokens.hr);
    expect((await reviewed.json()).run.status).toBe('reviewed');
    expect((await api('/payroll/2027-02/finalize', tokens.hr, { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await api('/payroll/2027-02/finalize', tokens.first, { method: 'POST', body: '{}' })).status).toBe(403);
    const finalized = await api('/payroll/2027-02/finalize', tokens.admin, { method: 'POST', body: '{}' });
    expect(finalized.status).toBe(200);
    expect((await finalized.json()).run.status).toBe('finalized');
    expect((await Payroll.countDocuments({ month: '2027-02', status: 'finalized' }))).toBe(2);
    const finalizedRecords = await Payroll.find({ month: '2027-02', status: 'finalized' }).lean();
    expect(finalizedRecords).toHaveLength(2);
    expect(finalizedRecords.every((item) => String(item.finalizedBy) === String(admin.id) && item.finalizedAt instanceof Date)).toBe(true);
    expect((await api('/payroll/generate', tokens.admin, { method: 'POST', body: JSON.stringify({ month: '2027-02' }) })).status).toBe(409);
    expect((await api(`/payroll/${firstPayroll._id}/review`, tokens.admin, { method: 'POST', body: '{}' })).status).toBe(409);
    expect((await api(`/payroll/${firstPayroll._id}/adjustments`, tokens.admin, { method: 'PATCH', body: JSON.stringify({ reason: 'Attempt after finalization', adjustments: [{ type: 'earning', name: 'Unauthorized edit', amount: 1 }] }) })).status).toBe(409);
    expect((await api(`/payroll/${firstPayroll._id}/adjustments`, tokens.first, { method: 'PATCH', body: JSON.stringify({ reason: 'Attempt employee edit', adjustments: [{ type: 'earning', name: 'Unauthorized edit', amount: 1 }] }) })).status).toBe(403);

    const firstPayslips = await api('/payroll/me', tokens.first);
    expect((await firstPayslips.json()).items.map((item) => item.month)).toContain('2027-02');
    expect((await api(`/payroll/${firstPayroll._id}/payslip`, tokens.first)).status).toBe(200);
    expect((await api(`/payroll/${firstPayroll._id}/payslip`, tokens.second)).status).toBe(404);
    expect((await api(`/payroll/${firstPayroll._id}/payslip`, tokens.hr)).status).toBe(200);

    expect((await api(`/payroll/${firstPayroll._id}/reverse`, tokens.hr, { method: 'POST', body: JSON.stringify({ reason: 'HR cannot reverse payroll' }) })).status).toBe(403);
    expect((await api(`/payroll/${firstPayroll._id}/reverse`, tokens.first, { method: 'POST', body: JSON.stringify({ reason: 'Employee cannot reverse payroll' }) })).status).toBe(403);
    const reversed = await api(`/payroll/${firstPayroll._id}/reverse`, tokens.admin, { method: 'POST', body: JSON.stringify({ reason: 'Approved isolated reversal test' }) });
    expect(reversed.status).toBe(200);
    expect((await reversed.json()).item.status).toBe('reversed');
    const reversedRecord = await Payroll.findById(firstPayroll._id).lean();
    expect(reversedRecord).toMatchObject({
      status: 'reversed',
      gross: firstPayroll.gross,
      totalDeductions: firstPayroll.totalDeductions,
      net: firstPayroll.net,
      reversalReason: 'Approved isolated reversal test',
    });
    expect(String(reversedRecord.reversedBy)).toBe(String(admin.id));
    expect(reversedRecord.reversedAt).toBeInstanceOf(Date);
    expect((await api(`/payroll/${firstPayroll._id}/payslip`, tokens.first)).status).toBe(404);
    const revisions = await api(`/payroll/${firstPayroll._id}/revisions`, tokens.hr);
    expect((await revisions.json()).items).toEqual([expect.objectContaining({ action: 'reversed', reason: 'Approved isolated reversal test', actor: expect.objectContaining({ role: 'admin' }) })]);
    const revisionRecord = await PayrollRevision.findOne({ payroll: firstPayroll._id }).lean();
    expect(revisionRecord).toMatchObject({ action: 'reversed', reason: 'Approved isolated reversal test' });
    expect(String(revisionRecord.actor)).toBe(String(admin.id));
    expect(revisionRecord.createdAt).toBeInstanceOf(Date);
    expect(revisionRecord.snapshot).toMatchObject({ gross: firstPayroll.gross, totalDeductions: firstPayroll.totalDeductions, net: firstPayroll.net, status: 'finalized' });
    const audit = await api('/audit?limit=100', tokens.admin);
    expect((await audit.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'payroll.reversed' }), expect.objectContaining({ action: 'payroll.run-finalized' })]));

    await User.updateOne({ _id: secondEmployee.id }, { $set: { isActive: false } });
    expect((await api('/payroll/me', tokens.second)).status).toBe(401);
    expect((await Payroll.countDocuments({ month: '2027-02', employee: secondEmployee.id, status: 'finalized' }))).toBe(1);
  }, 60000);
});
