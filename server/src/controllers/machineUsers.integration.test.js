import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';

// End-to-end checks for machine user discovery, credential protection, device commands,
// diagnostic capture and employee search against a real, throwaway local MongoDB.
// Run with: RUN_MACHINE_USERS_TEST=true [MACHINE_USERS_TEST_MONGO_HOST=127.0.0.1:27017] npm test -- machineUsers
// The device traffic here is simulated; it does not prove compatibility with a real ZAM180.
const runIntegration = process.env.RUN_MACHINE_USERS_TEST === 'true';
const databasePrefix = 'meridian_hrms_machine_users_test_';
const databaseName = `${databasePrefix}${randomBytes(6).toString('hex')}`;
const mongoHost = process.env.MACHINE_USERS_TEST_MONGO_HOST || '127.0.0.1:27017';
if (!/^(127\.0\.0\.1|localhost):\d{2,5}$/.test(mongoHost)) throw new Error('The machine user integration test only runs against a local MongoDB.');
const jwtSecret = randomBytes(40).toString('hex');
process.env.MONGO_URI = `mongodb://${mongoHost}/${databaseName}`;
process.env.JWT_SECRET = jwtSecret;
process.env.MACHINE_CREDENTIAL_KEY = randomBytes(32).toString('hex');
const configuredCredentialKey = process.env.MACHINE_CREDENTIAL_KEY;

const [
  { default: mongoose }, { default: app }, { default: User }, { default: AttendanceMachine }, { default: AttendanceMachineMapping },
  { default: MachineUser }, { default: DeviceCommand }, { default: MachineTrafficCapture }, { default: RawPunchEvent }, { default: Attendance }, { default: AuditEvent },
] = await Promise.all([
  import('mongoose'), import('../app.js'), import('../models/User.js'), import('../models/AttendanceMachine.js'), import('../models/AttendanceMachineMapping.js'),
  import('../models/MachineUser.js'), import('../models/DeviceCommand.js'), import('../models/MachineTrafficCapture.js'), import('../models/RawPunchEvent.js'), import('../models/Attendance.js'), import('../models/AuditEvent.js'),
]);

const integrationTest = runIntegration ? test : test.skip;
const SERIAL = 'JYK8250300141';
const TEMPLATE = 'TEMPLATE-BYTES-MUST-NEVER-BE-STORED';
let server; let baseUrl; let tokens; let existingEmployee; let machineId; let logSpy; let warnSpy;
const tokenFor = (user) => jwt.sign({ sub: String(user._id) }, jwtSecret, { expiresIn: '30m' });
const api = async (path, token, init = {}) => {
  const response = await fetch(`${baseUrl}/api${path}`, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } });
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null, headers: response.headers };
};
const device = async (path, init = {}) => {
  const response = await fetch(`${baseUrl}/iclock${path}`, init);
  return { status: response.status, text: await response.text() };
};
const upload = (table, lines) => device(`/cdata?SN=${SERIAL}&table=${table}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `${lines.join('\n')}\n` });
const deviceTimestamp = (date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' }).format(date);
const waitFor = async (check) => { for (let attempt = 0; attempt < 50; attempt += 1) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 20)); } throw new Error('Condition not met'); };

describe('machine user discovery and credential protection', () => {
  beforeAll(async () => {
    if (!runIntegration) return;
    if (!databaseName.startsWith(databasePrefix)) throw new Error('Unsafe test database target');
    await mongoose.connect(process.env.MONGO_URI);
    if (mongoose.connection.db.databaseName !== databaseName) throw new Error('Connected to an unexpected database');
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    logSpy = jest.spyOn(console, 'log');
    warnSpy = jest.spyOn(console, 'warn');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const [admin, hr, employee] = await User.create([
      { name: 'Machine Admin', email: 'machine-admin@example.test', password: 'synthetic-test-only', role: 'admin', isActive: true },
      { name: 'Machine HR', email: 'machine-hr@example.test', password: 'synthetic-test-only', employeeId: '1002', department: 'People', designation: 'HR', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'hr', isActive: true },
      { name: 'Jatin Existing', email: 'jatin.existing@example.test', password: 'synthetic-test-only', employeeId: '1001', department: 'Engineering', designation: 'Engineer', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'employee', isActive: true },
    ]);
    existingEmployee = employee;
    tokens = { admin: tokenFor(admin), hr: tokenFor(hr), employee: tokenFor(employee) };
    const location = await api('/locations', tokens.admin, { method: 'POST', body: JSON.stringify({ name: 'Office', type: 'office', latitude: 28.6, longitude: 77.2, radiusMeters: 200 }) });
    const machine = await api('/attendance-machines', tokens.admin, { method: 'POST', body: JSON.stringify({ name: 'ZAM180', serialNumber: SERIAL, workLocation: location.body.item._id, timeZone: 'Asia/Kolkata' }) });
    machineId = machine.body.item._id;
  }, 60000);

  afterAll(async () => {
    if (!runIntegration) return;
    logSpy?.mockRestore(); warnSpy?.mockRestore();
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      if (!mongoose.connection.db.databaseName.startsWith(databasePrefix)) throw new Error('Refusing to drop a non-test database');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 60000);

  integrationTest('discovers users, protects credentials, links, ignores, creates employees and keeps ATTLOG working', async () => {
    const usersBefore = await User.countDocuments();
    // An unmapped punch from device user 1 arrives before anyone is linked.
    const punchTime = deviceTimestamp(new Date(Date.now() - 5 * 60_000));
    expect((await upload('ATTLOG', [`1\t${punchTime}\t0\t15\t0\t0`])).status).toBe(200);
    const unmapped = await RawPunchEvent.findOne({ serialNumber: SERIAL, deviceUserId: '1' }).lean();
    expect(unmapped.status).toBe('unmapped');

    // The device uploads its users, including a fingerprint template that must be discarded.
    expect((await upload('OPERLOG', [
      'USER PIN=1\tName=JATIN SHARMA\tPri=0\tPasswd=1234\tCard=445566\tGrp=1',
      `FP PIN=1\tFID=6\tSize=1184\tValid=1\tTMP=${TEMPLATE}`,
      'USER PIN=2\tName=DEVILAL JAKHAR\tPri=0\tPasswd=\tCard=\tGrp=1',
      'USER PIN=3\tName=SWATI\tPri=0\tPasswd=9876\tGrp=1',
    ])).status).toBe(200);
    let stored = await MachineUser.find({ serialNumber: SERIAL }).select('+encryptedCredential').sort({ deviceUserId: 1 }).lean();
    expect(stored.map((user) => [user.deviceUserId, user.name, user.status, user.credentialPresent])).toEqual([
      ['1', 'JATIN SHARMA', 'pending', true], ['2', 'DEVILAL JAKHAR', 'pending', false], ['3', 'SWATI', 'pending', true],
    ]);
    expect(stored[0].cardNumber).toBe('445566');
    const rawDocuments = JSON.stringify(await mongoose.connection.db.collection('machineusers').find({}).toArray());
    for (const secret of ['1234', '9876', TEMPLATE]) expect(rawDocuments).not.toContain(secret);
    expect(await User.countDocuments()).toBe(usersBefore);
    expect((await AttendanceMachine.findById(machineId).lean()).lastUserSyncAt).toBeInstanceOf(Date);

    // Repeated upload: idempotent, empty/missing credentials never overwrite stored ones.
    const firstCiphertext = stored[0].encryptedCredential;
    expect((await upload('OPERLOG', ['USER PIN=1\tName=JATIN SHARMA\tPasswd=\tCard=445566', 'USER PIN=3\tGrp=2'])).status).toBe(200);
    stored = await MachineUser.find({ serialNumber: SERIAL }).select('+encryptedCredential').sort({ deviceUserId: 1 }).lean();
    expect(stored).toHaveLength(3);
    expect(stored[0].encryptedCredential).toBe(firstCiphertext);
    expect(stored[2]).toEqual(expect.objectContaining({ name: 'SWATI', group: '2', credentialPresent: true }));
    await expect(MachineUser.create({ machine: machineId, serialNumber: SERIAL, deviceUserId: '1', firstSeenAt: new Date(), lastSeenAt: new Date() })).rejects.toMatchObject({ code: 11000 });

    // Listing: Admin and HR can view; no credential material is ever returned.
    for (const token of [tokens.admin, tokens.hr]) {
      const list = await api(`/attendance-machines/${machineId}/users`, token);
      expect(list.status).toBe(200);
      expect(list.body.counts).toEqual({ pending: 3, linked: 0, ignored: 0 });
      expect(list.body.hasReceivedUsers).toBe(true);
      for (const secret of ['1234', '9876', 'encryptedCredential', 'v1:']) expect(list.text).not.toContain(secret);
    }
    expect((await api(`/attendance-machines/${machineId}/users`, tokens.employee)).status).toBe(403);
    expect((await api(`/attendance-machines/${machineId}/users`)).status).toBe(401);
    const userOne = (await MachineUser.findOne({ serialNumber: SERIAL, deviceUserId: '1' }).lean())._id;
    const userTwo = (await MachineUser.findOne({ serialNumber: SERIAL, deviceUserId: '2' }).lean())._id;
    const userThree = (await MachineUser.findOne({ serialNumber: SERIAL, deviceUserId: '3' }).lean())._id;

    // HR (and employees) cannot manage machine users, credentials, commands or capture.
    for (const token of [tokens.hr, tokens.employee]) {
      expect((await api(`/attendance-machines/${machineId}/users/${userOne}/credential`, token, { method: 'POST', body: JSON.stringify({ reason: 'support request' }) })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/users/refresh`, token, { method: 'POST' })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/users/${userOne}/link`, token, { method: 'POST', body: JSON.stringify({ employeeId: '1001' }) })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/users/${userTwo}/ignore`, token, { method: 'POST' })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/users/${userThree}/create-employee`, token, { method: 'POST', body: JSON.stringify({}) })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/capture`, token)).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/capture`, token, { method: 'PUT', body: JSON.stringify({ enabled: true }) })).status).toBe(403);
      expect((await api(`/attendance-machines/${machineId}/commands`, token)).status).toBe(403);
    }
    expect((await api(`/attendance-machines/${machineId}/users/${userOne}/credential`, null, { method: 'POST', body: JSON.stringify({ reason: 'support request' }) })).status).toBe(401);

    // Explicit Admin reveal: requires a reason, is audited without the value, not cached.
    expect((await api(`/attendance-machines/${machineId}/users/${userOne}/credential`, tokens.admin, { method: 'POST', body: JSON.stringify({}) })).status).toBe(400);
    const reveal = await api(`/attendance-machines/${machineId}/users/${userOne}/credential`, tokens.admin, { method: 'POST', body: JSON.stringify({ reason: 'Employee forgot machine PIN' }) });
    expect(reveal.status).toBe(200);
    expect(reveal.body).toEqual({ credential: '1234' });
    expect(reveal.headers.get('cache-control')).toBe('no-store');
    const revealAudit = await AuditEvent.findOne({ action: 'machine-user.credential-revealed', entityId: String(userOne) }).lean();
    expect(revealAudit.outcome).toBe('success');
    expect(JSON.stringify(revealAudit)).not.toContain('1234');
    expect((await api(`/attendance-machines/${machineId}/users/${userTwo}/credential`, tokens.admin, { method: 'POST', body: JSON.stringify({ reason: 'Employee forgot machine PIN' }) })).status).toBe(404);

    // Missing encryption configuration: credential is rejected, user record still stored.
    delete process.env.MACHINE_CREDENTIAL_KEY;
    expect((await upload('OPERLOG', ['USER PIN=4\tName=NEW PERSON\tPasswd=5555'])).status).toBe(200);
    const userFour = await MachineUser.findOne({ serialNumber: SERIAL, deviceUserId: '4' }).select('+encryptedCredential').lean();
    expect(userFour).toEqual(expect.objectContaining({ credentialPresent: false, encryptedCredential: null }));
    expect(JSON.stringify(await mongoose.connection.db.collection('machineusers').find({}).toArray())).not.toContain('5555');
    expect((await api(`/attendance-machines/${machineId}/users/${userOne}/credential`, tokens.admin, { method: 'POST', body: JSON.stringify({ reason: 'Employee forgot machine PIN' }) })).status).toBe(503);
    process.env.MACHINE_CREDENTIAL_KEY = configuredCredentialKey;

    // Pending -> linked: mapping created and the earlier unmapped punch is processed.
    const link = await api(`/attendance-machines/${machineId}/users/${userOne}/link`, tokens.admin, { method: 'POST', body: JSON.stringify({ employeeId: '1001', attendanceMode: 'office_machine' }) });
    expect(link.status).toBe(200);
    expect(link.body).toEqual(expect.objectContaining({ mappingCreated: true, retry: expect.objectContaining({ attempted: 1, processed: 1 }) }));
    expect(link.body.item.status).toBe('linked');
    const relinked = await RawPunchEvent.findById(unmapped._id).lean();
    expect(relinked).toEqual(expect.objectContaining({ status: 'processed', rawLine: unmapped.rawLine, deviceTime: unmapped.deviceTime, serverTime: unmapped.serverTime }));
    expect(await Attendance.countDocuments({ employee: existingEmployee._id })).toBe(1);
    expect(await AttendanceMachineMapping.countDocuments({ machine: machineId, deviceUserId: '1', employee: existingEmployee._id })).toBe(1);
    expect((await api(`/attendance-machines/${machineId}/users/${userOne}/link`, tokens.admin, { method: 'POST', body: JSON.stringify({ employeeId: '1001' }) })).status).toBe(409);

    // Pending -> ignored; linked users cannot be ignored.
    const ignored = await api(`/attendance-machines/${machineId}/users/${userTwo}/ignore`, tokens.admin, { method: 'POST' });
    expect(ignored.status).toBe(200);
    expect(ignored.body.item.status).toBe('ignored');
    expect((await api(`/attendance-machines/${machineId}/users/${userOne}/ignore`, tokens.admin, { method: 'POST' })).status).toBe(409);

    // Create employee from machine user 3: device ID becomes the code; login password is random.
    const created = await api(`/attendance-machines/${machineId}/users/${userThree}/create-employee`, tokens.admin, { method: 'POST', body: JSON.stringify({ email: 'swati@example.test', role: 'employee', department: 'Operations', designation: 'Associate', joiningDate: '2026-12-01' }) });
    expect(created.status).toBe(201);
    expect(created.body).toEqual(expect.objectContaining({ linked: true, temporaryPassword: expect.any(String) }));
    expect(created.body.user).toEqual(expect.objectContaining({ name: 'SWATI', employeeId: '3' }));
    expect(created.body.temporaryPassword).not.toBe('9876');
    expect(created.text).not.toContain('9876');
    const swati = await User.findOne({ email: 'swati@example.test' }).select('+password').lean();
    expect(swati.mustChangePassword).toBe(true);
    expect(await bcrypt.compare('9876', swati.password)).toBe(false);
    // User 4's device ID is generated instead when the code is already taken.
    await User.create({ name: 'Code Four', email: 'code4@example.test', password: 'synthetic-test-only', employeeId: '4', department: 'Ops', designation: 'Ops', joiningDate: new Date('2026-01-01T00:00:00Z'), role: 'employee' });
    const userFourId = (await MachineUser.findOne({ serialNumber: SERIAL, deviceUserId: '4' }).lean())._id;
    const generated = await api(`/attendance-machines/${machineId}/users/${userFourId}/create-employee`, tokens.admin, { method: 'POST', body: JSON.stringify({ email: 'new.person@example.test', role: 'employee', department: 'Operations', designation: 'Associate', joiningDate: '2026-12-01' }) });
    expect(generated.status).toBe(201);
    expect(generated.body.user.employeeId).not.toBe('4');
    expect(Number(generated.body.user.employeeId)).toBeGreaterThanOrEqual(1003);

    // ATTLOG processing still works for the newly linked users.
    expect((await upload('ATTLOG', [`3\t${deviceTimestamp(new Date(Date.now() - 60_000))}\t0\t15\t0\t0`])).status).toBe(200);
    expect((await RawPunchEvent.findOne({ serialNumber: SERIAL, deviceUserId: '3' }).lean()).status).toBe('processed');
  }, 120000);

  integrationTest('queues Admin-only user refresh commands and tracks their status', async () => {
    const refresh = await api(`/attendance-machines/${machineId}/users/refresh`, tokens.admin, { method: 'POST' });
    expect(refresh.status).toBe(202);
    expect(refresh.body.command).toEqual(expect.objectContaining({ status: 'queued', commandText: 'DATA QUERY USERINFO' }));
    const { commandId } = refresh.body.command;
    expect((await api(`/attendance-machines/${machineId}/users/refresh`, tokens.admin, { method: 'POST' })).status).toBe(409);

    // Device payloads cannot create commands.
    const commandsBefore = await DeviceCommand.countDocuments();
    expect((await device(`/devicecmd?SN=${SERIAL}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'C:999:CLEAR DATA\nCMD=DELETE_USERS' })).status).toBe(200);
    expect((await upload('OPERLOG', ['USER PIN=9\tName=C:1:CLEAR DATA'])).status).toBe(200);
    expect(await DeviceCommand.countDocuments()).toBe(commandsBefore);

    const poll = await device(`/getrequest?SN=${SERIAL}`);
    expect(poll).toEqual({ status: 200, text: `C:${commandId}:DATA QUERY USERINFO\n` });
    expect((await DeviceCommand.findOne({ commandId }).lean()).status).toBe('sent');
    expect(await device(`/getrequest?SN=${SERIAL}`)).toEqual({ status: 200, text: 'OK' });
    expect((await device(`/devicecmd?SN=${SERIAL}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `ID=${commandId}&Return=0&CMD=DATA\n` })).status).toBe(200);
    expect(await DeviceCommand.findOne({ commandId }).lean()).toEqual(expect.objectContaining({ status: 'acknowledged', returnCode: 0, reply: `ID=${commandId}&Return=0&CMD=DATA` }));

    // A device error reply marks the command failed.
    const second = await api(`/attendance-machines/${machineId}/users/refresh`, tokens.admin, { method: 'POST' });
    expect(second.status).toBe(202);
    expect((await device(`/getrequest?SN=${SERIAL}`)).text).toBe(`C:${second.body.command.commandId}:DATA QUERY USERINFO\n`);
    await device(`/devicecmd?SN=${SERIAL}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `ID=${second.body.command.commandId}&Return=-1002&CMD=DATA\n` });
    expect((await DeviceCommand.findOne({ commandId: second.body.command.commandId }).lean())).toEqual(expect.objectContaining({ status: 'failed', returnCode: -1002 }));

    const commands = await api(`/attendance-machines/${machineId}/commands`, tokens.admin);
    expect(commands.body.items.map((item) => item.status)).toEqual(['failed', 'acknowledged']);
  }, 60000);

  integrationTest('captures sanitized device traffic only while enabled and stops at its limits', async () => {
    expect((await api(`/attendance-machines/${machineId}/capture`, tokens.admin)).body.capture.enabled).toBe(false);
    await device(`/getrequest?SN=${SERIAL}`);
    expect(await MachineTrafficCapture.countDocuments()).toBe(0);

    const enabled = await api(`/attendance-machines/${machineId}/capture`, tokens.admin, { method: 'PUT', body: JSON.stringify({ enabled: true }) });
    expect(enabled.body.capture).toEqual(expect.objectContaining({ enabled: true, requestCount: 0, maxRequests: 100 }));
    const expiresIn = new Date(enabled.body.capture.expiresAt).getTime() - new Date(enabled.body.capture.startedAt).getTime();
    expect(expiresIn).toBe(30 * 60 * 1000);
    await upload('OPERLOG', ['USER PIN=7\tName=CAPTURED\tPasswd=4242\tCard=1', `FACE PIN=7\tTMP=${TEMPLATE}`]);
    await device(`/getrequest?SN=${SERIAL}`);
    await waitFor(async () => await MachineTrafficCapture.countDocuments() === 2);
    const captured = await api(`/attendance-machines/${machineId}/capture`, tokens.admin);
    expect(captured.body.items.map((item) => [item.method, item.path, item.query.table])).toEqual([['GET', '/iclock/getrequest', ''], ['POST', '/iclock/cdata', 'OPERLOG']]);
    for (const secret of ['4242', TEMPLATE]) expect(captured.text).not.toContain(secret);
    expect(captured.text).toContain('Passwd=[REDACTED]');

    // Time limit: an expired session records nothing and switches itself off.
    await AttendanceMachine.updateOne({ _id: machineId }, { $set: { 'trafficCapture.expiresAt': new Date(Date.now() - 1000) } });
    await device(`/getrequest?SN=${SERIAL}`);
    await waitFor(async () => (await AttendanceMachine.findById(machineId).lean()).trafficCapture.enabled === false);
    expect((await AttendanceMachine.findById(machineId).lean()).trafficCapture.stopReason).toBe('time-limit');
    expect(await MachineTrafficCapture.countDocuments()).toBe(2);

    // Request limit: the 100th request is captured, then capture stops.
    await api(`/attendance-machines/${machineId}/capture`, tokens.admin, { method: 'PUT', body: JSON.stringify({ enabled: true }) });
    await AttendanceMachine.updateOne({ _id: machineId }, { $set: { 'trafficCapture.requestCount': 99 } });
    await device(`/getrequest?SN=${SERIAL}`);
    await waitFor(async () => (await AttendanceMachine.findById(machineId).lean()).trafficCapture.enabled === false);
    await device(`/getrequest?SN=${SERIAL}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const machine = await AttendanceMachine.findById(machineId).lean();
    expect(machine.trafficCapture).toEqual(expect.objectContaining({ enabled: false, requestCount: 100, stopReason: 'request-limit' }));
    expect(await MachineTrafficCapture.countDocuments()).toBe(3);

    const disabled = await api(`/attendance-machines/${machineId}/capture`, tokens.admin, { method: 'PUT', body: JSON.stringify({ enabled: false }) });
    expect(disabled.body.capture).toEqual(expect.objectContaining({ enabled: false, stopReason: 'manual' }));
  }, 60000);

  integrationTest('searches employees on the server with case-insensitive partial matching and pagination', async () => {
    const search = (query) => api(`/employees?${new URLSearchParams(query)}`, tokens.hr);
    const byCode = (await search({ search: '100' })).body.items.map((item) => item.employeeId);
    expect(byCode).toEqual(expect.arrayContaining(['1001', '1002']));
    expect(byCode.every((code) => code.includes('100'))).toBe(true);
    expect((await search({ search: 'sWaT' })).body.items.map((item) => item.name)).toEqual(['SWATI']);
    expect((await search({ search: 'JATIN.EXISTING@EXAMPLE' })).body.items.map((item) => item.employeeId)).toEqual(['1001']);
    expect((await search({ search: 'operat' })).body.total).toBe(2);
    const pageOne = await search({ search: 'example.test', limit: '2', page: '1', sort: 'email', direction: 'asc' });
    const pageTwo = await search({ search: 'example.test', limit: '2', page: '2', sort: 'email', direction: 'asc' });
    expect(pageOne.body.total).toBe(pageTwo.body.total);
    expect(pageOne.body.pages).toBe(Math.ceil(pageOne.body.total / 2));
    expect(pageOne.body.items.map((item) => item._id)).not.toEqual(expect.arrayContaining(pageTwo.body.items.map((item) => item._id)));
    expect((await search({ department: 'Operations', search: 'swa' })).body.items.map((item) => item.name)).toEqual(['SWATI']);
    expect((await search({ department: 'operations' })).body.total).toBe(2);
    expect((await search({ department: 'Operat' })).body.total).toBe(0);
    expect((await api('/employees/departments', tokens.hr)).body.items).toEqual(expect.arrayContaining(['Engineering', 'Operations', 'People']));
    for (const response of [pageOne, pageTwo]) for (const secret of ['1234', '9876', 'encryptedCredential', 'password']) expect(response.text).not.toContain(secret);
  }, 60000);

  integrationTest('never wrote credentials or template data to server logs', async () => {
    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls].map((call) => call.map(String).join(' ')).join('\n');
    expect(logged).toContain('"event":"iclock.request"');
    for (const secret of ['1234', '9876', '5555', '4242', TEMPLATE]) expect(logged).not.toContain(secret);
  });
});
