import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

const runIntegration = process.env.RUN_LEAVE_DATABASE_TEST === 'true';
const testDatabaseName = `meridian_hrms_phase5_leave_test_${randomBytes(6).toString('hex')}`;
const testJwtSecret = randomBytes(40).toString('hex');
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${testDatabaseName}`;
process.env.JWT_SECRET = testJwtSecret;

const [{ default: mongoose }, { default: app }, { default: User }, { default: LeavePolicy }, { default: AttendancePolicy }, { default: HolidayCalendar }, { default: LeaveBalance }, { default: LeaveLedger }, { default: LeaveRequest }, { default: LeaveDateReservation }, { default: Payroll }, { default: PayrollRun }] = await Promise.all([
  import('mongoose'), import('../app.js'), import('../models/User.js'), import('../models/LeavePolicy.js'), import('../models/AttendancePolicy.js'), import('../models/HolidayCalendar.js'), import('../models/LeaveBalance.js'), import('../models/LeaveLedger.js'), import('../models/LeaveRequest.js'), import('../models/LeaveDateReservation.js'), import('../models/Payroll.js'), import('../models/PayrollRun.js'),
]);
const { recoverLeaveAccounting } = await import('../services/leaveAccounting.js');
const { recoverPayrollFinalization } = await import('../services/payrollRecovery.js');

const integrationTest = runIntegration ? test : test.skip;
let server;
let baseUrl;
let admin;
let hr;
let employee;
let adminToken;
let hrToken;
let employeeToken;
const tokenFor = (user) => jwt.sign({ sub: String(user._id), role: user.role }, testJwtSecret, { expiresIn: '15m' });
const api = (path, token, init = {}) => fetch(`${baseUrl}/api${path}`, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } });

describe('isolated MongoDB leave workflow', () => {
  beforeAll(async () => {
    if (!runIntegration) return;
    if (!testDatabaseName.startsWith('meridian_hrms_phase5_leave_test_') || testDatabaseName === 'meridian_hrms') throw new Error('Unsafe integration test database target');
    await mongoose.connect(process.env.MONGO_URI);
    if (mongoose.connection.db.databaseName !== testDatabaseName) throw new Error('Integration test connected to an unexpected database');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    [admin, hr, employee] = await User.create([
      { name: 'Test Admin', email: 'phase5-admin@example.test', password: 'not-a-login-secret', role: 'admin', isActive: true },
      { name: 'Test HR', email: 'phase5-hr@example.test', password: 'not-a-login-secret', role: 'hr', isActive: true },
      { name: 'Test Employee', email: 'phase5-employee@example.test', password: 'not-a-login-secret', employeeId: 'EMP-PHASE5-TEST', department: 'Operations', designation: 'Analyst', joiningDate: new Date('2025-01-01T00:00:00Z'), role: 'employee', isActive: true },
    ]);
    adminToken = tokenFor(admin); hrToken = tokenFor(hr); employeeToken = tokenFor(employee);
    await AttendancePolicy.create({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata' });
    await LeavePolicy.create({ key: 'company', isConfigured: true, approvalStatus: 'company_approved', approvedBy: admin.id, approvedAt: new Date(), leaveTypes: [{ code: 'cl', name: 'Casual Leave', isPaid: true, annualEntitlementDays: 12, annualAllowanceDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true }] });
    await HolidayCalendar.create({ code: 'default', name: 'Test calendar', departments: [], locations: [], weeklyOffDays: [0], isDefault: true, isActive: true, createdBy: admin.id });
    await LeaveBalance.create({ employee: employee.id, leaveTypeCode: 'cl', year: 2026, balanceDays: 3 });
  }, 20000);

  afterAll(async () => {
    if (!runIntegration) return;
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      if (mongoose.connection.db.databaseName !== testDatabaseName || !testDatabaseName.startsWith('meridian_hrms_phase5_leave_test_')) throw new Error('Refusing to drop a non-test database');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 20000);

  integrationTest('scopes employee leave, prevents overlap, records approval/ledger and exposes approved leave to attendance', async () => {
    const application = await api('/leave/requests', employeeToken, { method: 'POST', body: JSON.stringify({ leaveTypeCode: 'cl', startDate: '2026-12-07', endDate: '2026-12-07', duration: 'full', reason: 'Personal appointment' }) });
    expect(application.status).toBe(201);
    const { item } = await application.json();
    expect(item.requestedDays).toBe(1);
    expect(item.dateBreakdown).toEqual([{ date: '2026-12-07', kind: 'working', fraction: 1 }]);

    const duplicate = await api('/leave/requests', employeeToken, { method: 'POST', body: JSON.stringify({ leaveTypeCode: 'cl', startDate: '2026-12-07', endDate: '2026-12-07', duration: 'full', reason: 'Same date conflict' }) });
    expect(duplicate.status).toBe(409);
    const concurrent = await Promise.all([1, 2].map(() => api('/leave/requests', employeeToken, { method: 'POST', body: JSON.stringify({ leaveTypeCode: 'cl', startDate: '2026-12-08', endDate: '2026-12-08', duration: 'full', reason: 'Concurrent same-day request' }) })));
    expect(concurrent.map((result) => result.status).sort()).toEqual([201, 409]);

    expect((await api('/leave/requests', employeeToken)).status).toBe(403);
    expect((await api('/leave/requests/me', employeeToken)).status).toBe(200);
    expect((await api('/leave/balances', employeeToken)).status).toBe(403);
    expect((await api('/leave/requests', hrToken)).status).toBe(200);

    const decision = await api(`/leave/requests/${item._id}/decision`, hrToken, { method: 'POST', body: JSON.stringify({ decision: 'approve', remarks: 'Reviewed for test' }) });
    expect(decision.status).toBe(200);
    expect((await LeaveBalance.findOne({ employee: employee.id, leaveTypeCode: 'cl', year: 2026 })).balanceDays).toBe(2);
    expect(await LeaveLedger.exists({ idempotencyKey: `leave:${item._id}:approved`, action: 'usage', days: -1 })).toBeTruthy();

    const interruptedId = new mongoose.Types.ObjectId();
    await LeaveRequest.create({ _id: interruptedId, employee: employee.id, leaveTypeCode: 'cl', startDate: '2026-12-09', endDate: '2026-12-09', requestedDays: 1, dateBreakdown: [{ date: '2026-12-09', kind: 'working', fraction: 1 }], reason: 'Recovery workflow test', status: 'pending', accountingState: 'processing', reviewedBy: hr.id, reviewedAt: new Date(), reviewRemarks: 'Approved before simulated process interruption', isPaidAtApproval: true });
    await LeaveBalance.updateOne({ employee: employee.id, leaveTypeCode: 'cl', year: 2026 }, { $inc: { balanceDays: -1 }, $push: { pendingLedgerOperations: { idempotencyKey: `leave:${interruptedId}:approved`, period: '2026-12', action: 'usage', days: -1, reason: 'Approved before simulated process interruption', actor: hr.id, reference: interruptedId } } });
    await LeaveDateReservation.create({ employee: employee.id, date: '2026-12-09', request: interruptedId });
    await recoverLeaveAccounting();
    expect((await LeaveRequest.findById(interruptedId)).status).toBe('approved');
    expect(await LeaveLedger.exists({ idempotencyKey: `leave:${interruptedId}:approved`, days: -1 })).toBeTruthy();
    expect((await LeaveBalance.findOne({ employee: employee.id, leaveTypeCode: 'cl', year: 2026 })).balanceDays).toBe(1);
    expect(await LeaveDateReservation.exists({ request: interruptedId })).toBeFalsy();

    const attendance = await api('/attendance/me', employeeToken);
    const attendanceBody = await attendance.json();
    expect(attendanceBody.items).toHaveLength(0); // Approved leave overlays never fabricate a punch record.
    expect(attendanceBody.approvedLeave).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: '2026-12-07', leaveTypeCode: 'cl', fraction: 1, isPaid: true }),
      expect.objectContaining({ date: '2026-12-09', leaveTypeCode: 'cl', fraction: 1, isPaid: true }),
    ]));
    const manualPayload = { employeeId: employee.employeeId, date: '2026-12-10', checkIn: '2026-12-10T04:00:00.000Z', checkOut: '2026-12-10T12:30:00.000Z' };
    expect((await api('/attendance/manual', hrToken, { method: 'POST', body: JSON.stringify(manualPayload) })).status).toBe(201);
    expect((await api('/attendance/manual', hrToken, { method: 'POST', body: JSON.stringify(manualPayload) })).status).toBe(409);
    expect((await api('/attendance', employeeToken)).status).toBe(403);
    const selfAttendance = await api('/attendance/me', employeeToken);
    expect((await selfAttendance.json()).items).toEqual([expect.objectContaining({ date: '2026-12-10', checkInMethod: 'manual', checkOutMethod: 'manual' })]);
  });

  integrationTest('enforces policy/calendar permissions and permits Admin accrual with duplicate protection', async () => {
    const forbidden = await api('/leave/accruals', employeeToken, { method: 'POST', body: JSON.stringify({ period: '2026-04' }) });
    expect(forbidden.status).toBe(403);
    const policyEdit = { leaveTypes: [{ code: 'cl', name: 'Casual Leave', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true }] };
    expect((await api('/leave/policy', hrToken, { method: 'PATCH', body: JSON.stringify(policyEdit) })).status).toBe(403);
    expect((await api('/leave/calendars', hrToken, { method: 'POST', body: '{}' })).status).toBe(403);
    const savedPolicy = await api('/leave/policy', adminToken, { method: 'PATCH', body: JSON.stringify(policyEdit) });
    expect((await savedPolicy.json()).policy.approvalStatus).toBe('proposed');
    expect((await api('/leave/policy/approve', employeeToken, { method: 'POST', body: JSON.stringify({ reason: 'test', confirmCompanyApproval: true }) })).status).toBe(403);
    const approvedPolicy = await api('/leave/policy/approve', adminToken, { method: 'POST', body: JSON.stringify({ reason: 'Approved in isolated integration test', confirmCompanyApproval: true }) });
    expect((await approvedPolicy.json()).policy.approvalStatus).toBe('company_approved');
    const results = await Promise.all([1, 2].map(() => api('/leave/accruals', adminToken, { method: 'POST', body: JSON.stringify({ period: '2026-04' }) })));
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    const bodies = await Promise.all(results.map((result) => result.json()));
    expect(bodies.reduce((total, item) => total + item.created, 0)).toBe(1);
    expect(await LeaveLedger.countDocuments({ idempotencyKey: `accrual:${employee.id}:cl:2026-04` })).toBe(1);
    expect((await LeaveBalance.findOne({ employee: employee.id, leaveTypeCode: 'cl', year: 2026 })).balanceDays).toBe(2);
    const duplicate = await api('/leave/accruals', adminToken, { method: 'POST', body: JSON.stringify({ period: '2026-04' }) });
    expect(await duplicate.json()).toMatchObject({ created: 0, skipped: 1 });
  });

  integrationTest('partial account and calendar updates do not apply create-time role or policy defaults', async () => {
    const employee = await User.create({ name: 'Partial Update Employee', email: `partial-${randomBytes(4).toString('hex')}@example.test`, password: 'test-only', employeeId: `EMP-PARTIAL-${randomBytes(3).toString('hex').toUpperCase()}`, department: 'Operations', designation: 'Analyst', joiningDate: new Date('2025-01-01T00:00:00Z'), role: 'employee', isActive: true });
    const employeeUpdate = await api(`/employees/${employee.employeeId}`, hrToken, { method: 'PATCH', body: JSON.stringify({ designation: 'Senior Analyst' }) });
    expect(employeeUpdate.status).toBe(200);
    expect((await employeeUpdate.json()).user).toMatchObject({ role: 'employee', designation: 'Senior Analyst' });

    const createdCalendar = await api('/leave/calendars', adminToken, { method: 'POST', body: JSON.stringify({ code: `partial-${randomBytes(4).toString('hex')}`, name: 'Partial update calendar', departments: ['Operations'], weeklyOffDays: [0], isDefault: false }) });
    expect(createdCalendar.status).toBe(201);
    const calendarId = (await createdCalendar.json()).item._id;
    const calendarUpdate = await api(`/leave/calendars/${calendarId}`, adminToken, { method: 'PATCH', body: JSON.stringify({ name: 'Renamed partial update calendar' }) });
    expect(calendarUpdate.status).toBe(200);
    expect((await calendarUpdate.json()).item).toMatchObject({ name: 'Renamed partial update calendar', departments: ['Operations'], locations: [], weeklyOffDays: [0], isDefault: false, isActive: true });

    const createdHoliday = await api('/leave/holidays', adminToken, { method: 'POST', body: JSON.stringify({ calendarId, date: '2026-12-25', name: 'Test holiday', departments: ['Operations'] }) });
    expect(createdHoliday.status).toBe(201);
    const holidayId = (await createdHoliday.json()).item._id;
    const holidayUpdate = await api(`/leave/holidays/${holidayId}`, adminToken, { method: 'PATCH', body: JSON.stringify({ name: 'Renamed test holiday' }) });
    expect(holidayUpdate.status).toBe(200);
    expect((await holidayUpdate.json()).item).toMatchObject({ name: 'Renamed test holiday', departments: ['Operations'], locations: [], isActive: true });
  }, 20000);

  integrationTest('recovers interrupted payroll finalization without leaving a partial finalized run', async () => {
    const secondEmployee = await User.create({ name: 'Second Test Employee', email: 'phase6-second@example.test', password: 'not-a-login-secret', employeeId: 'EMP-PHASE6-SECOND', role: 'employee', isActive: true });
    const month = '2026-11';
    const run = await PayrollRun.create({ month, status: 'finalizing', eligibleEmployeeCount: 2, finalizingBy: admin.id });
    const common = { month, salarySnapshot: { basic: 1000 }, attendanceSummary: {}, gross: 1000, net: 1000, totalDeductions: 0 };
    const [first, second] = await Payroll.create([
      { ...common, employee: employee.id, status: 'finalized', finalizedBy: admin.id, finalizedAt: new Date() },
      { ...common, employee: secondEmployee.id, status: 'reviewed' },
    ]);
    await recoverPayrollFinalization();
    expect((await PayrollRun.findById(run.id)).status).toBe('reviewed');
    expect((await Payroll.findById(first.id)).status).toBe('reviewed');
    expect((await Payroll.findById(second.id)).status).toBe('reviewed');

    await Payroll.updateMany({ _id: { $in: [first.id, second.id] } }, { $set: { status: 'finalized', finalizedBy: admin.id, finalizedAt: new Date() } });
    await PayrollRun.updateOne({ _id: run.id }, { $set: { status: 'finalizing', finalizingBy: admin.id } });
    await recoverPayrollFinalization();
    expect((await PayrollRun.findById(run.id)).status).toBe('finalized');
    expect((await api(`/payroll/${first.id}/payslip`, employeeToken)).status).toBe(200);
    expect((await api(`/payroll/${first.id}/payslip`, tokenFor(secondEmployee))).status).toBe(404);
    expect((await api(`/payroll/${first.id}/payslip`, hrToken)).status).toBe(200);
    expect((await api(`/payroll/${first.id}/payslip`, adminToken)).status).toBe(200);

    await PayrollRun.updateOne({ _id: run.id }, { $set: { status: 'adjusting' } });
    await recoverPayrollFinalization();
    expect((await PayrollRun.findById(run.id)).status).toBe('calculated');

    expect((await api('/auth/me', null)).status).toBe(401);
    expect((await api('/payroll/not-an-object-id/review', adminToken, { method: 'POST', body: '{}' })).status).toBe(400);
  });

  integrationTest('completes isolated employee creation, first login, password change, HR update and deactivation', async () => {
    const created = await api('/employees', adminToken, { method: 'POST', body: JSON.stringify({ name: 'Lifecycle Test Employee', email: 'phase6-lifecycle@example.test', department: 'Operations', designation: 'Analyst', joiningDate: '2026-01-15', role: 'employee' }) });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.user).toMatchObject({ role: 'employee', isActive: true, mustChangePassword: true });
    expect(typeof createdBody.temporaryPassword).toBe('string');
    const employeeId = createdBody.user.employeeId;
    const listed = await api('/users', adminToken);
    const listedUser = (await listed.json()).items.find((user) => user.employeeId === employeeId);
    expect(listedUser).toBeTruthy();
    expect(listedUser).not.toHaveProperty('password');
    expect(listedUser).not.toHaveProperty('passwordHash');

    const login = await api('/auth/login', null, { method: 'POST', body: JSON.stringify({ email: createdBody.user.email, password: createdBody.temporaryPassword }) });
    expect(login.status).toBe(200);
    const loginBody = await login.json();
    expect(loginBody.user.mustChangePassword).toBe(true);
    const temporaryToken = loginBody.token;
    expect((await api('/employees', temporaryToken)).status).toBe(403);
    const changed = await api('/auth/change-password', temporaryToken, { method: 'POST', body: JSON.stringify({ currentPassword: createdBody.temporaryPassword, newPassword: 'Phase6-Test-Only-Passw0rd!' }) });
    expect(changed.status).toBe(200);
    const employeeToken = tokenFor({ _id: loginBody.user.id });
    const current = await api('/auth/me', employeeToken);
    expect((await current.json()).user.mustChangePassword).toBe(false);
    expect((await api('/employees', employeeToken)).status).toBe(403);

    const updated = await api(`/employees/${employeeId}`, hrToken, { method: 'PATCH', body: JSON.stringify({ designation: 'Senior Analyst' }) });
    expect(updated.status).toBe(200);
    expect((await updated.json()).user.designation).toBe('Senior Analyst');
    const deactivated = await api(`/employees/${employeeId}`, hrToken, { method: 'DELETE' });
    expect(deactivated.status).toBe(200);
    expect((await deactivated.json()).success).toBe(true);
    expect((await User.findOne({ employeeId })).isActive).toBe(false);
    expect((await api('/auth/me', employeeToken)).status).toBe(401);
  }, 20000);
});
