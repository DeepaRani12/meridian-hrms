import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';

const runIntegration = process.env.RUN_PAYROLL_REVERSAL_TEST === 'true';
const databaseName = `meridian_hrms_phase62_reversal_test_${randomBytes(6).toString('hex')}`;
const jwtSecret = randomBytes(40).toString('hex');
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${databaseName}`;
process.env.JWT_SECRET = jwtSecret;

const { default: mongoose } = await import('mongoose');
const { default: app } = await import('../app.js');
const { default: User } = await import('../models/User.js');
const { default: Payroll } = await import('../models/Payroll.js');
const { default: PayrollRun } = await import('../models/PayrollRun.js');
const { default: PayrollRevision } = await import('../models/PayrollRevision.js');
const { default: PayrollReversal } = await import('../models/PayrollReversal.js');
const { default: AuditEvent } = await import('../models/AuditEvent.js');
const { processPayrollReversal, recoverPayrollReversals } = await import('../services/payrollReversal.js');

const integrationTest = runIntegration ? test : test.skip;
let server; let baseUrl; let admin; let token;
const tokenFor = (user) => jwt.sign({ sub: String(user._id) }, jwtSecret, { expiresIn: '30m' });
const api = (path, init = {}, authToken = token) => fetch(`${baseUrl}/api${path}`, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${authToken}`, ...init.headers } });

describe('isolated durable payroll reversal recovery', () => {
  beforeAll(async () => {
    if (!runIntegration) return;
    if (!databaseName.startsWith('meridian_hrms_phase62_reversal_test_') || databaseName === 'meridian_hrms') throw new Error('Unsafe payroll reversal test database target');
    await mongoose.connect(process.env.MONGO_URI);
    if (mongoose.connection.db.databaseName !== databaseName || mongoose.connection.db.databaseName === 'meridian_hrms') throw new Error('Payroll reversal test connected to an unexpected database');
    await Promise.all([PayrollReversal.init(), PayrollRevision.init(), AuditEvent.init(), PayrollRun.init(), Payroll.init()]);
    [admin] = await User.create([{ name: 'Phase 6.2 Synthetic Admin', email: 'phase62-admin@example.test', password: 'synthetic-only-password', role: 'admin', isActive: true }]);
    token = jwt.sign({ sub: String(admin._id) }, jwtSecret, { expiresIn: '30m' });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (!runIntegration) return;
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      if (mongoose.connection.db.databaseName !== databaseName || !databaseName.startsWith('meridian_hrms_phase62_reversal_test_')) throw new Error('Refusing to drop a non-test database');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 30000);

  async function createFinalizedCase(index) {
    const employee = await User.create({ name: `Reversal Employee ${index}`, email: `phase62-employee-${index}@example.test`, password: 'synthetic-only-password', employeeId: `EMP-PHASE62-${index}`, role: 'employee', isActive: true });
    const month = `2026-${String(index).padStart(2, '0')}`;
    const run = await PayrollRun.create({ month, status: 'finalized', eligibleEmployeeCount: 1, calculatedEmployeeCount: 1, issues: [], finalizedBy: admin.id, finalizedAt: new Date('2026-12-01T10:00:00.000Z') });
    const payroll = await Payroll.create({ employee: employee.id, month, salarySnapshot: { basic: 100000 }, attendanceSummary: { payableDays: 26 }, earnings: [{ name: 'Basic', amount: 100000 }], deductions: [{ name: 'Tax', amount: 1000 }], gross: 100000, baseGross: 100000, totalDeductions: 1000, baseTotalDeductions: 1000, net: 99000, baseNet: 99000, status: 'finalized', finalizedBy: admin.id, finalizedAt: run.finalizedAt });
    return { employee, month, run, payroll };
  }

  integrationTest('recovers idempotently after interruption following every durable step', async () => {
    for (let step = 1; step <= 6; step += 1) {
      const { employee, month, run, payroll } = await createFinalizedCase(step);
      const snapshot = { gross: payroll.gross, totalDeductions: payroll.totalDeductions, net: payroll.net, earnings: payroll.earnings, deductions: payroll.deductions, status: 'finalized', finalizedBy: admin.id, finalizedAt: payroll.finalizedAt };
      const operation = await PayrollReversal.create({ payroll: payroll.id, employee: employee.id, month, revision: 1, reason: `Synthetic interruption at step ${step}`, actor: admin.id, snapshot, requestedAt: new Date('2026-12-02T04:00:00.000Z') });

      await expect(processPayrollReversal(operation.id, { failAfterStep: step })).rejects.toThrow(`Simulated interruption after reversal step ${step}`);
      expect((await api(`/payroll/${payroll.id}/payslip`, {}, tokenFor(employee))).status).toBe(404);
      const mySlips = await api('/payroll/me', {}, tokenFor(employee));
      expect((await mySlips.json()).items.some((item) => String(item._id) === String(payroll.id))).toBe(false);
      await recoverPayrollReversals();

      const [storedOperation, storedPayroll, storedRun, revisions, events] = await Promise.all([
        PayrollReversal.findById(operation.id).lean(),
        Payroll.findById(payroll.id).lean(),
        PayrollRun.findById(run.id).lean(),
        PayrollRevision.find({ payroll: payroll.id }).lean(),
        AuditEvent.find({ idempotencyKey: `payroll-reversal:${operation.id}` }).lean(),
      ]);
      expect(storedOperation).toMatchObject({ status: 'completed', step: 6, reason: `Synthetic interruption at step ${step}` });
      expect(String(storedOperation.actor)).toBe(String(admin.id));
      expect(storedPayroll).toMatchObject({ status: 'reversed', reversalReason: `Synthetic interruption at step ${step}`, gross: 100000, totalDeductions: 1000, net: 99000 });
      expect(String(storedPayroll.reversedBy)).toBe(String(admin.id));
      expect(storedPayroll.reversedAt.toISOString()).toBe('2026-12-02T04:00:00.000Z');
      expect(storedRun.status).toBe('pending');
      expect(storedRun.issues.filter((issue) => issue.operationId === String(operation.id))).toHaveLength(1);
      expect(revisions).toHaveLength(1);
      expect(revisions[0]).toMatchObject({ revision: 1, action: 'reversed', reason: `Synthetic interruption at step ${step}`, snapshot: { gross: 100000, totalDeductions: 1000, net: 99000, status: 'finalized' } });
      expect(String(revisions[0].actor)).toBe(String(admin.id));
      expect(events).toHaveLength(1);

      await expect(processPayrollReversal(operation.id)).resolves.toMatchObject({ status: 'completed' });
      expect(await PayrollRevision.countDocuments({ payroll: payroll.id })).toBe(1);
      expect(await AuditEvent.countDocuments({ idempotencyKey: `payroll-reversal:${operation.id}` })).toBe(1);
    }
  }, 60000);

  integrationTest('serializes concurrent HTTP reversals and prevents repeat reversal', async () => {
    const { payroll } = await createFinalizedCase(7);
    const body = JSON.stringify({ reason: 'Concurrent synthetic reversal' });
    const responses = await Promise.all([1, 2].map(() => api(`/payroll/${payroll.id}/reverse`, { method: 'POST', body })));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 200]);
    expect(await PayrollReversal.countDocuments({ payroll: payroll.id, status: 'completed' })).toBe(1);
    expect(await PayrollRevision.countDocuments({ payroll: payroll.id, action: 'reversed' })).toBe(1);
    expect(await AuditEvent.countDocuments({ action: 'payroll.reversed', entityId: String(payroll.id) })).toBe(1);
    expect(await Payroll.countDocuments({ _id: payroll.id, status: 'reversed', gross: 100000, totalDeductions: 1000, net: 99000 })).toBe(1);
    expect((await api(`/payroll/${payroll.id}/reverse`, { method: 'POST', body })).status).toBe(409);
  }, 60000);
});
