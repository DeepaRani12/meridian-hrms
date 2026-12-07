import { randomBytes } from 'node:crypto';
import os from 'node:os';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { APPROVED_SHIFT_TEST_DATABASE, assertApprovedTestDatabase, assertReplicaSetTransactionCapability, captureEmptyTestDatabaseState, cleanupApprovedTestDatabase, parseApprovedTestMongoUri, runApprovedTestDatabaseWrite } from '../utils/isolatedTestDatabase.js';

const enabled = process.env.RUN_PENDING_MODULE_DATABASE_TEST === 'true';
const testMongo = enabled ? parseApprovedTestMongoUri(process.env.HRMS_TEST_MONGO_URI) : null;
const databaseName = APPROVED_SHIFT_TEST_DATABASE;
const jwtSecret = randomBytes(40).toString('hex');
const priorDirectory = process.cwd();
// Prevent dotenv in the backend config from loading server/.env in this test process.
process.chdir(os.tmpdir());
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = testMongo?.uri || `mongodb://127.0.0.1:1/${databaseName}`;
process.env.JWT_SECRET = jwtSecret;
process.env.PAYMENT_MODE = 'disabled';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;

const [mongooseModule, appModule, userModule, notificationModule, paymentBatchModule, paymentModule, payrollModule, payrollRunModule, shiftModule, assignmentModule, shiftRequestModule, reservationModule, attendancePolicyModule] = await Promise.all([
  import('mongoose'), import('../app.js'), import('../models/User.js'), import('../models/Notification.js'),
  import('../models/PayrollPaymentBatch.js'), import('../models/PayrollPayment.js'), import('../models/Payroll.js'),
  import('../models/PayrollRun.js'), import('../models/WorkShift.js'), import('../models/ShiftAssignment.js'),
  import('../models/ShiftChangeRequest.js'), import('../models/ShiftChangeDateReservation.js'), import('../models/AttendancePolicy.js'),
]);
const mongoose = mongooseModule.default;
const app = appModule.default;
const User = userModule.default;
const Notification = notificationModule.default;
const PayrollPaymentBatch = paymentBatchModule.default;
const PayrollPayment = paymentModule.default;
const Payroll = payrollModule.default;
const PayrollRun = payrollRunModule.default;
const WorkShift = shiftModule.default;
const ShiftAssignment = assignmentModule.default;
const ShiftChangeRequest = shiftRequestModule.default;
const ShiftChangeDateReservation = reservationModule.default;
const AttendancePolicy = attendancePolicyModule.default;
const DATABASE_TEST_TIMEOUT_MS = 25_000;
const dbTest = (name, run) => (enabled ? test : test.skip)(name, run, DATABASE_TEST_TIMEOUT_MS);
const tokenFor = (user) => jwt.sign({ sub: String(user._id), role: user.role }, jwtSecret, { expiresIn: '15m' });

let server;
let baseUrl;
let admin;
let hr;
let employee;
let otherEmployee;
let payroll;
let databaseHasWrites = false;
let databaseBaseline = null;
const guardedWrite = (write) => runApprovedTestDatabaseWrite(mongoose.connection, async () => { databaseHasWrites = true; return write(); });
const api = (path, token, init = {}) => {
  assertApprovedTestDatabase(mongoose.connection);
  if (!['GET', 'HEAD', 'OPTIONS'].includes((init.method || 'GET').toUpperCase())) databaseHasWrites = true;
  return fetch(`${baseUrl}/api${path}`, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } });
};

describe('pending modules integration in an isolated database', () => {
  beforeAll(async () => {
    if (!enabled) return;
    const requestedDb = parseApprovedTestMongoUri(process.env.HRMS_TEST_MONGO_URI);
    if (requestedDb.databaseName !== databaseName) throw new Error('Unsafe pending-modules integration database target.');
    try { await mongoose.connect(requestedDb.uri, { autoIndex: false, autoCreate: false }); }
    catch { throw new Error('Could not connect to the approved isolated MongoDB test database.'); }
    assertApprovedTestDatabase(mongoose.connection);
    try {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      assertReplicaSetTransactionCapability(hello);
    } catch {
      await mongoose.disconnect().catch(() => {});
      throw new Error('The approved test MongoDB URI must connect to a transaction-capable replica set. No test data was written.');
    }
    databaseBaseline = await captureEmptyTestDatabaseState(mongoose.connection);
    await Promise.all(Object.values(mongoose.models).map((model) => guardedWrite(() => model.createIndexes())));
    [admin, hr, employee, otherEmployee] = await guardedWrite(() => User.create([
      { name: 'Phase 7 Test Admin', email: 'phase7-admin@example.test', password: 'not-used', role: 'admin', isActive: true },
      { name: 'Phase 7 Test HR', email: 'phase7-hr@example.test', password: 'not-used', role: 'hr', isActive: true },
      { name: 'Phase 7 Test Employee', email: 'phase7-employee@example.test', password: 'not-used', employeeId: 'EMP-PHASE7-A', role: 'employee', isActive: true },
      { name: 'Phase 7 Other Employee', email: 'phase7-other@example.test', password: 'not-used', employeeId: 'EMP-PHASE7-B', role: 'employee', isActive: true },
    ]));
    await guardedWrite(() => AttendancePolicy.create({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await guardedWrite(() => PayrollRun.create({ month: '2026-01', status: 'finalized', eligibleEmployeeCount: 1, calculatedEmployeeCount: 1, issues: [], finalizedBy: admin.id, finalizedAt: new Date() }));
    [payroll] = await guardedWrite(() => Payroll.create([{ employee: employee.id, month: '2026-01', salarySnapshot: { basic: 1000 }, attendanceSummary: { payableDays: 20 }, earnings: [{ name: 'Basic', amount: 1000 }], deductions: [], gross: 1000, net: 1000, totalDeductions: 0, currency: 'INR', status: 'finalized', finalizedBy: admin.id, finalizedAt: new Date() }]));
  }, 20000);

  afterAll(async () => {
    if (!enabled) { process.chdir(priorDirectory); return; }
    try {
      if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      if (mongoose.connection.readyState === 1 && databaseHasWrites && databaseBaseline) {
        await cleanupApprovedTestDatabase(mongoose.connection, databaseBaseline);
      }
    } finally {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect().catch(() => {});
      process.chdir(priorDirectory);
    }
  }, 20000);

  dbTest('creates recipient-scoped announcements and prevents cross-employee notification access', async () => {
    const adminResponse = await api('/announcements', tokenFor(admin), { method: 'POST', body: JSON.stringify({ title: 'Phase 7 Notice', message: 'Test-only announcement for synthetic accounts.', category: 'company', priority: 'normal', audience: 'all' }) });
    expect(adminResponse.status).toBe(201);
    expect((await api('/announcements', tokenFor(hr))).status).toBe(200);
    expect((await api('/announcements', tokenFor(employee))).status).toBe(403);
    const myListResponse = await api('/notifications', tokenFor(employee));
    const myList = await myListResponse.json();
    expect(myList.items).toHaveLength(1);
    expect(myList.unread).toBe(1);
    const otherList = await (await api('/notifications', tokenFor(otherEmployee))).json();
    expect(otherList.items).toHaveLength(1);
    expect(otherList.items[0].recipient).toBe(String(otherEmployee.id));
    const deniedRead = await api(`/notifications/${myList.items[0]._id}/read`, tokenFor(otherEmployee), { method: 'PATCH' });
    expect(deniedRead.status).toBe(404);
    const read = await api(`/notifications/${myList.items[0]._id}/read`, tokenFor(employee), { method: 'PATCH' });
    expect(read.status).toBe(200);
    expect((await read.json()).item.readAt).toBeTruthy();
    expect(await Notification.countDocuments({ recipient: employee.id })).toBe(1);
    expect(await Notification.countDocuments({ recipient: admin.id })).toBe(0);
  });

  dbTest('restricts sandbox batches by role, preserves the finalized payroll snapshot and fails checkout closed without test credentials', async () => {
    expect((await api('/payroll-payment-batches', tokenFor(hr), { method: 'POST', body: JSON.stringify({ month: '2026-01' }) })).status).toBe(403);
    expect((await api('/payroll-payment-batches', tokenFor(employee), { method: 'POST', body: JSON.stringify({ month: '2026-01' }) })).status).toBe(403);
    const created = await api('/payroll-payment-batches', tokenFor(admin), { method: 'POST', body: JSON.stringify({ month: '2026-01' }) });
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.batch.sandboxConfigured).toBe(false);
    expect(body.batch.totals).toMatchObject({ totalPaise: 100000, pending: 100000, paid: 0 });
    expect((await api('/payroll-payment-batches', tokenFor(admin), { method: 'POST', body: JSON.stringify({ month: '2026-01' }) })).status).toBe(409);
    const payment = await PayrollPayment.findOne({ payroll: payroll.id });
    expect(payment.amountPaise).toBe(100000);
    expect((await api(`/payroll-payments/${payment.id}/order`, tokenFor(admin), { method: 'POST', body: '{}' })).status).toBe(503);
    expect((await Payroll.findById(payroll.id)).toObject()).toMatchObject({ status: 'finalized', net: 1000 });
    const otherPayments = await (await api('/payments/me', tokenFor(otherEmployee))).json();
    const employeePayments = await (await api('/payments/me', tokenFor(employee))).json();
    expect(otherPayments.items).toEqual([]);
    expect(employeePayments.items).toMatchObject([{ amountPaise: 100000, mode: 'test' }]);
  });

  dbTest('creates and rejects a shift request atomically on the validated replica set', async () => {
    const shift = await guardedWrite(() => WorkShift.create({ name: 'Phase 7 Test Shift', startTime: '09:00', endTime: '17:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 5, workDays: [1, 2, 3, 4, 5], createdBy: admin.id }));
    const otherShift = await guardedWrite(() => WorkShift.create({ name: 'Phase 7 Alternate Shift', startTime: '10:00', endTime: '18:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 5, workDays: [1, 2, 3, 4, 5], createdBy: admin.id }));
    const assignment = await guardedWrite(() => ShiftAssignment.create({ employee: employee.id, shift: shift.id, effectiveFrom: '2025-01-01', assignedBy: admin.id }));
    const nextDay = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const submitted = await api('/shift-change-requests', tokenFor(employee), { method: 'POST', body: JSON.stringify({ requestedShiftId: otherShift.id, startDate: nextDay, endDate: null, reason: 'Synthetic test schedule request' }) });
    expect(submitted.status).toBe(201);
    const { item } = await submitted.json();
    expect(await ShiftChangeDateReservation.countDocuments({ request: item._id })).toBe(1);
    const rejected = await api(`/shift-change-requests/${item._id}/decision`, tokenFor(hr), { method: 'POST', body: JSON.stringify({ decision: 'reject', remarks: 'Test rejection reason' }) });
    expect(rejected.status).toBe(200);
    expect(await ShiftChangeDateReservation.countDocuments({ request: item._id })).toBe(0);
    expect((await ShiftChangeRequest.findById(item._id)).status).toBe('rejected');
    expect(await ShiftAssignment.exists({ employee: employee.id, shift: otherShift.id, effectiveFrom: nextDay })).toBeFalsy();
    expect((await api('/shift-change-requests', tokenFor(employee))).status).toBe(403);
  });

  dbTest('enforces employee-scoped shift reads and role permissions through the API', async () => {
    const unassigned = await guardedWrite(() => User.create({ name: 'Phase 7 Unassigned Employee', email: 'phase7-unassigned@example.test', password: 'not-used', employeeId: 'EMP-PHASE7-C', role: 'employee', isActive: true }));
    const noEmployeeId = await guardedWrite(() => User.create({ name: 'Phase 7 Incomplete Employee', email: 'phase7-incomplete@example.test', password: 'not-used', role: 'employee', isActive: true }));

    expect((await api('/shifts', tokenFor(employee))).status).toBe(403);
    expect((await api('/shift-assignments', tokenFor(employee))).status).toBe(403);
    expect((await api('/shift-change-requests', tokenFor(employee))).status).toBe(403);
    expect((await api('/shifts', tokenFor(employee), { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await api('/shift-assignments', tokenFor(employee), { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await api('/shift-change-requests', null)).status).toBe(401);

    const noOptions = await api('/shifts/available', tokenFor(unassigned));
    expect(noOptions.status).toBe(200);
    expect((await noOptions.json()).items.every((item) => item.isActive && !Object.hasOwn(item, 'createdBy'))).toBe(true);
    const noAssignmentResponse = await api('/shift-assignments/me', tokenFor(unassigned));
    expect(noAssignmentResponse.status).toBe(200);
    expect(await noAssignmentResponse.json()).toMatchObject({ items: [], currentAssignment: null, timeZoneConfigured: true });
    expect((await api('/shifts/available', tokenFor(noEmployeeId))).status).toBe(409);
    expect((await api('/shift-assignments/me', tokenFor(noEmployeeId))).status).toBe(409);

    const shiftResponse = await api('/shifts', tokenFor(admin), { method: 'POST', body: JSON.stringify({ name: 'Phase 7 API Day Shift', startTime: '09:00', endTime: '17:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 5, workDays: [1, 2, 3, 4, 5] }) });
    expect(shiftResponse.status).toBe(201);
    const { item: shift } = await shiftResponse.json();
    const alternateResponse = await api('/shifts', tokenFor(admin), { method: 'POST', body: JSON.stringify({ name: 'Phase 7 API Alternate Shift', startTime: '10:00', endTime: '18:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 5, workDays: [1, 2, 3, 4, 5] }) });
    expect(alternateResponse.status).toBe(201);
    const { item: alternateShift } = await alternateResponse.json();
    const assignmentResponse = await api('/shift-assignments', tokenFor(hr), { method: 'POST', body: JSON.stringify({ employeeId: unassigned.employeeId, shiftId: shift._id, effectiveFrom: '2020-01-01' }) });
    expect(assignmentResponse.status).toBe(201);
    await guardedWrite(() => ShiftAssignment.create([
      { employee: unassigned.id, shift: shift._id, effectiveFrom: '2019-01-01', effectiveTo: '2019-12-31', assignedBy: admin.id },
      { employee: unassigned.id, shift: shift._id, effectiveFrom: '2099-01-01', effectiveTo: '2099-12-31', assignedBy: admin.id },
    ]));
    const otherAssignmentResponse = await api('/shift-assignments', tokenFor(admin), { method: 'POST', body: JSON.stringify({ employeeId: otherEmployee.employeeId, shiftId: shift._id, effectiveFrom: '2020-01-01' }) });
    expect(otherAssignmentResponse.status).toBe(201);

    const ownAssignmentsResponse = await api('/shift-assignments/me', tokenFor(unassigned));
    expect(ownAssignmentsResponse.status).toBe(200);
    const ownAssignments = await ownAssignmentsResponse.json();
    expect(ownAssignments.items).toHaveLength(3);
    expect(ownAssignments.items.map((item) => item.effectiveFrom)).toEqual(expect.arrayContaining(['2019-01-01', '2020-01-01', '2099-01-01']));
    expect(ownAssignments.items[0].employee).toBe(String(unassigned.id));
    expect(ownAssignments.currentAssignment.effectiveFrom).toBe('2020-01-01');
    expect(ownAssignments.asOfDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const otherAssignments = await (await api('/shift-assignments/me', tokenFor(otherEmployee))).json();
    expect(otherAssignments.items).toHaveLength(1);
    expect(otherAssignments.items[0].employee).toBe(String(otherEmployee.id));
    expect((await api('/shift-assignments', tokenFor(hr))).status).toBe(200);
    const employeeOptions = await (await api('/shifts/available', tokenFor(unassigned))).json();
    expect(employeeOptions.items).toEqual(expect.arrayContaining([expect.objectContaining({ _id: shift._id, name: shift.name })]));
    expect(employeeOptions.items.every((item) => !Object.hasOwn(item, 'createdBy'))).toBe(true);

    const requestedDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const requestWrite = await api('/shift-change-requests', tokenFor(unassigned), { method: 'POST', body: JSON.stringify({ employeeId: otherEmployee.employeeId, requestedShiftId: alternateShift._id, startDate: requestedDate, reason: 'Synthetic shift request test' }) });
    expect(requestWrite.status).toBe(201);
    const { item: request } = await requestWrite.json();
    expect(request.employee._id).toBe(String(unassigned.id));
    const mine = await (await api('/shift-change-requests/me', tokenFor(unassigned))).json();
    expect(mine.items.map((item) => item._id)).toContain(request._id);
    const theirs = await (await api('/shift-change-requests/me', tokenFor(otherEmployee))).json();
    expect(theirs.items.map((item) => item._id)).not.toContain(request._id);
    expect((await api(`/shift-change-requests/${request._id}/decision`, tokenFor(unassigned), { method: 'POST', body: JSON.stringify({ decision: 'approve' }) })).status).toBe(403);
    const approval = await api(`/shift-change-requests/${request._id}/decision`, tokenFor(hr), { method: 'POST', body: JSON.stringify({ decision: 'approve', remarks: 'Isolated integration approval' }) });
    expect(approval.status).toBe(200);
    expect((await approval.json()).item.status).toBe('approved');
    expect(await ShiftAssignment.exists({ employee: unassigned.id, shift: alternateShift._id, effectiveFrom: requestedDate })).toBeTruthy();
    expect(await Notification.exists({ recipient: unassigned.id, category: 'shift', sourceId: request._id })).toBeTruthy();
  });
});
