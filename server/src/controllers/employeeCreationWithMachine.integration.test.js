import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

// Regression: employee/user creation must not depend on a biometric machine being
// registered, connected (ADMS handshake/punch) or mapped.
// Run with: RUN_EMPLOYEE_MACHINE_TEST=true [EMPLOYEE_MACHINE_TEST_MONGO_HOST=127.0.0.1:27017] npm test -- employeeCreationWithMachine
const runIntegration = process.env.RUN_EMPLOYEE_MACHINE_TEST === 'true';
const databasePrefix = 'meridian_hrms_employee_machine_test_';
const databaseName = `${databasePrefix}${randomBytes(6).toString('hex')}`;
const mongoHost = process.env.EMPLOYEE_MACHINE_TEST_MONGO_HOST || '127.0.0.1:27017';
if (!/^(127\.0\.0\.1|localhost):\d{2,5}$/.test(mongoHost)) throw new Error('The employee/machine regression test only runs against a local MongoDB.');
const jwtSecret = randomBytes(40).toString('hex');
process.env.MONGO_URI = `mongodb://${mongoHost}/${databaseName}`;
process.env.JWT_SECRET = jwtSecret;

const [
  { default: mongoose }, { default: app }, { default: User }, { default: AttendanceMachine },
  { default: AttendanceMachineMapping }, { default: Attendance }, { default: RawPunchEvent },
] = await Promise.all([
  import('mongoose'), import('../app.js'), import('../models/User.js'), import('../models/AttendanceMachine.js'),
  import('../models/AttendanceMachineMapping.js'), import('../models/Attendance.js'), import('../models/RawPunchEvent.js'),
]);

const integrationTest = runIntegration ? test : test.skip;
const SERIAL = 'JYK8250300141';
let server; let baseUrl; let admin; let hr; let existingEmployee; let tokens;
let sequence = 0;
const tokenFor = (user) => jwt.sign({ sub: String(user._id) }, jwtSecret, { expiresIn: '30m' });
const api = (path, token, init = {}) => fetch(`${baseUrl}/api${path}`, {
  ...init,
  headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
});
const device = (path, init = {}) => fetch(`${baseUrl}/iclock${path}`, init);
const deviceTimestamp = (date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' }).format(date);

async function createEmployee(token, label) {
  sequence += 1;
  const response = await api('/employees', token, {
    method: 'POST',
    body: JSON.stringify({
      name: `Machine Regression ${label}`,
      email: `machine-regression-${sequence}@example.test`,
      department: 'Operations',
      designation: 'Associate',
      joiningDate: '2026-12-01',
      role: 'employee',
    }),
  });
  return { status: response.status, body: await response.json() };
}

async function expectCreated(token, label) {
  const result = await createEmployee(token, label);
  expect({ label, status: result.status, message: result.body.message }).toEqual({ label, status: 201, message: undefined });
  expect(result.body.user.employeeId).toMatch(/^\d{4,9}$/);
  expect(result.body.temporaryPassword).toEqual(expect.any(String));
  return result.body.user;
}

describe('employee creation is independent of biometric machine state', () => {
  beforeAll(async () => {
    if (!runIntegration) return;
    if (!databaseName.startsWith(databasePrefix)) throw new Error('Unsafe test database target');
    await mongoose.connect(process.env.MONGO_URI);
    if (mongoose.connection.db.databaseName !== databaseName) throw new Error('Connected to an unexpected database');
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    [admin, hr, existingEmployee] = await User.create([
      { name: 'Regression Admin', email: 'machine-regression-admin@example.test', password: 'synthetic-test-only', role: 'admin', isActive: true },
      { name: 'Regression HR', email: 'machine-regression-hr@example.test', password: 'synthetic-test-only', employeeId: 'EMP-LEGACY-HR', department: 'People', designation: 'HR', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'hr', isActive: true },
      { name: 'Existing Employee', email: 'machine-regression-existing@example.test', password: 'synthetic-test-only', employeeId: 'EMP-LEGACY-1', department: 'Operations', designation: 'Analyst', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'employee', isActive: true },
    ]);
    tokens = { admin: tokenFor(admin), hr: tokenFor(hr), employee: tokenFor(existingEmployee) };
  }, 30000);

  afterAll(async () => {
    if (!runIntegration) return;
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      if (!mongoose.connection.db.databaseName.startsWith(databasePrefix)) throw new Error('Refusing to drop a non-test database');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 30000);

  integrationTest('Admin and HR can create employees before, during and after machine registration, connection and mapping', async () => {
    // 1. No machine at all.
    await expectCreated(tokens.admin, 'admin without machine');
    await expectCreated(tokens.hr, 'hr without machine');

    // 2. Machine registered but never connected.
    const locationResponse = await api('/locations', tokens.admin, { method: 'POST', body: JSON.stringify({ name: 'Regression office', type: 'office', latitude: 28.6, longitude: 77.2, radiusMeters: 200 }) });
    expect(locationResponse.status).toBe(201);
    const locationId = (await locationResponse.json()).item._id;
    const machineResponse = await api('/attendance-machines', tokens.admin, { method: 'POST', body: JSON.stringify({ name: 'MiniAC', serialNumber: SERIAL, workLocation: locationId, timeZone: 'Asia/Kolkata' }) });
    expect(machineResponse.status).toBe(201);
    const machineId = (await machineResponse.json()).item._id;
    await expectCreated(tokens.admin, 'admin with registered machine');
    await expectCreated(tokens.hr, 'hr with registered machine');

    // 3. Map the existing employee, then the device connects and pushes a punch.
    const mappingResponse = await api(`/attendance-machines/${machineId}/mappings`, tokens.admin, { method: 'POST', body: JSON.stringify({ employeeId: 'EMP-LEGACY-1', numericDeviceUserId: '1', attendanceMode: 'office_machine' }) });
    expect(mappingResponse.status).toBe(201);
    expect((await device(`/cdata?SN=${SERIAL}&options=all`)).status).toBe(200);
    expect((await device(`/getrequest?SN=${SERIAL}`)).status).toBe(200);
    const pushResponse = await device(`/cdata?SN=${SERIAL}&table=ATTLOG`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `1\t${deviceTimestamp(new Date(Date.now() - 60_000))}\t0\t15\t0\t0\n9999\t${deviceTimestamp(new Date())}\t0\t15\t0\t0\n` });
    expect(pushResponse.status).toBe(200);
    expect(await RawPunchEvent.countDocuments({ serialNumber: SERIAL })).toBe(2);
    expect(await RawPunchEvent.countDocuments({ serialNumber: SERIAL, status: 'unmapped' })).toBe(1);
    expect((await AttendanceMachine.findById(machineId).lean()).lastSeenAt).toBeInstanceOf(Date);

    const before = {
      users: await User.find({}).select('_id employeeId isActive role').sort({ _id: 1 }).lean(),
      mappings: await AttendanceMachineMapping.find({}).lean(),
      attendance: await Attendance.find({}).lean(),
      machine: await AttendanceMachine.findById(machineId).select('serialNumber workLocation isActive').lean(),
    };
    expect(before.attendance).toHaveLength(1);

    // 4. Connected machine with mappings, punches and an unmapped punch in review.
    const adminCreated = await expectCreated(tokens.admin, 'admin with connected machine');
    const hrCreated = await expectCreated(tokens.hr, 'hr with connected machine');
    expect(Number(hrCreated.employeeId)).toBe(Number(adminCreated.employeeId) + 1);

    // 5. Mapping a brand-new employee is an optional, separate step and does not affect further creation.
    const newMapping = await api(`/attendance-machines/${machineId}/mappings`, tokens.admin, { method: 'POST', body: JSON.stringify({ employeeId: adminCreated.employeeId, attendanceMode: 'either' }) });
    expect(newMapping.status).toBe(201);
    await expectCreated(tokens.admin, 'admin after new mapping');
    await expectCreated(tokens.hr, 'hr after new mapping');

    // Existing employees, mappings, attendance and machine configuration are untouched.
    const existingAfter = await User.find({ _id: { $in: before.users.map((user) => user._id) } }).select('_id employeeId isActive role').sort({ _id: 1 }).lean();
    expect(existingAfter).toEqual(before.users);
    const mappingsAfter = await AttendanceMachineMapping.find({ _id: { $in: before.mappings.map((item) => item._id) } }).lean();
    expect(mappingsAfter).toEqual(before.mappings);
    expect(await Attendance.find({}).lean()).toEqual(before.attendance);
    expect(await AttendanceMachine.findById(machineId).select('serialNumber workLocation isActive').lean()).toEqual(before.machine);

    // Employee role remains unauthorized regardless of machine state.
    expect((await createEmployee(tokens.employee, 'employee role')).status).toBe(403);
  }, 60000);
});
