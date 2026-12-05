import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import PayrollRevision from '../models/PayrollRevision.js';
import PayrollReversal from '../models/PayrollReversal.js';
import AuditEvent from '../models/AuditEvent.js';

export class PayrollReversalConflict extends Error {
  constructor(message) { super(message); this.status = 409; }
}

function financialSnapshot(payroll) {
  return {
    salarySnapshot: payroll.salarySnapshot,
    attendanceSummary: payroll.attendanceSummary,
    earnings: payroll.earnings,
    deductions: payroll.deductions,
    overtimeHours: payroll.overtimeHours,
    overtimePay: payroll.overtimePay,
    gross: payroll.gross,
    totalDeductions: payroll.totalDeductions,
    net: payroll.net,
    adjustments: payroll.adjustments,
    status: payroll.status,
    finalizedBy: payroll.finalizedBy,
    finalizedAt: payroll.finalizedAt,
  };
}

async function markStep(operation, step) {
  await PayrollReversal.updateOne({ _id: operation._id }, { $max: { step } });
}

async function upsertOnce(Model, filter, insert) {
  try {
    await Model.updateOne(filter, { $setOnInsert: insert }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000 || !await Model.exists(filter)) throw error;
  }
}

async function lockPayrollRun(operation) {
  const run = await PayrollRun.findOne({ month: operation.month });
  if (!run) return;
  if (run.status === 'reversing') return;
  if (!['pending', 'finalized'].includes(run.status)) throw new PayrollReversalConflict('Payroll period is busy; reversal is safely queued for recovery');
  const locked = await PayrollRun.findOneAndUpdate(
    { _id: run._id, status: { $in: ['pending', 'finalized'] } },
    { $set: { status: 'reversing' } },
    { new: true },
  );
  if (!locked) {
    const latest = await PayrollRun.findById(run._id).select('status').lean();
    if (latest?.status !== 'reversing') throw new PayrollReversalConflict('Payroll period is busy; reversal is safely queued for recovery');
  }
}

async function applyStep(operation, step, failAfterStep) {
  if (step === 1) await lockPayrollRun(operation);

  if (step === 2) {
    const changed = await Payroll.findOneAndUpdate(
      { _id: operation.payroll, status: 'finalized' },
      { $set: { status: 'reversing', reversalOperation: operation._id } },
      { new: true },
    );
    if (!changed) {
      const current = await Payroll.findById(operation.payroll).select('status reversalOperation').lean();
      if (!current || !['reversing', 'reversed'].includes(current.status) || String(current.reversalOperation) !== String(operation._id)) {
        throw new PayrollReversalConflict('Payroll record is no longer eligible for this reversal');
      }
    }
  }

  if (step === 3) {
    await upsertOnce(PayrollRevision,
      { reversalOperation: operation._id },
      {
        payroll: operation.payroll,
        reversalOperation: operation._id,
        employee: operation.employee,
        month: operation.month,
        revision: operation.revision,
        action: 'reversed',
        reason: operation.reason,
        actor: operation.actor,
        snapshot: operation.snapshot,
      },
    );
  }

  if (step === 4) {
    await upsertOnce(AuditEvent,
      { idempotencyKey: `payroll-reversal:${operation._id}` },
      {
        idempotencyKey: `payroll-reversal:${operation._id}`,
        actor: operation.actor,
        subject: operation.employee,
        action: 'payroll.reversed',
        entityType: 'payroll',
        entityId: String(operation.payroll),
        metadata: { month: operation.month, reason: operation.reason, operationId: String(operation._id) },
      },
    );
  }

  if (step === 5) {
    const changed = await Payroll.findOneAndUpdate(
      { _id: operation.payroll, status: 'reversing', reversalOperation: operation._id },
      { $set: { status: 'reversed', reversedBy: operation.actor, reversedAt: operation.requestedAt, reversalReason: operation.reason } },
      { new: true },
    );
    if (!changed) {
      const current = await Payroll.findById(operation.payroll).select('status reversalOperation').lean();
      if (!current || current.status !== 'reversed' || String(current.reversalOperation) !== String(operation._id)) {
        throw new PayrollReversalConflict('Payroll reversal state changed unexpectedly');
      }
    }
  }

  if (step === 6) {
    const run = await PayrollRun.findOne({ month: operation.month }).select('_id').lean();
    if (run) {
      const issue = { employee: operation.employee, code: 'PAYROLL_REVERSED', message: `Finalized payroll was reversed by Admin: ${operation.reason}`, operationId: String(operation._id) };
      await PayrollRun.updateOne(
        { _id: run._id, 'issues.operationId': { $ne: String(operation._id) } },
        { $push: { issues: issue } },
      );
      await PayrollRun.updateOne({ _id: run._id }, { $set: { status: 'pending' }, $unset: { finalizedBy: 1, finalizedAt: 1, finalizingBy: 1 } });
      const currentRun = await PayrollRun.findById(run._id).select('issues').lean();
      if (!currentRun?.issues?.some((entry) => entry.operationId === String(operation._id))) throw new Error('Payroll reversal issue was not persisted');
    }
  }

  await markStep(operation, step);
  if (failAfterStep === step) throw new Error(`Simulated interruption after reversal step ${step}`);
}

export async function processPayrollReversal(operationId, { failAfterStep } = {}) {
  let operation = await PayrollReversal.findById(operationId);
  if (!operation) throw new Error('Payroll reversal operation not found');
  if (operation.status === 'completed') return operation;

  for (let step = 1; step <= 6; step += 1) await applyStep(operation, step, failAfterStep);
  operation = await PayrollReversal.findOneAndUpdate(
    { _id: operation._id, status: 'pending' },
    { $set: { status: 'completed', step: 6, completedAt: new Date() } },
    { new: true },
  );
  return operation || PayrollReversal.findById(operationId);
}

export async function beginPayrollReversal({ payrollId, actor, reason, failAfterStep }) {
  let operation = await PayrollReversal.findOne({ payroll: payrollId });
  if (operation?.status === 'completed') throw new PayrollReversalConflict('This payroll has already been reversed');
  if (!operation) {
    const payroll = await Payroll.findById(payrollId);
    if (!payroll) return null;
    if (payroll.status !== 'finalized') throw new PayrollReversalConflict('Only finalized, unpaid payroll can be reversed');
    const revision = await PayrollRevision.countDocuments({ payroll: payroll._id }) + 1;
    try {
      operation = await PayrollReversal.create({
        payroll: payroll._id,
        employee: payroll.employee,
        month: payroll.month,
        revision,
        reason,
        actor,
        snapshot: financialSnapshot(payroll),
        requestedAt: new Date(),
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      operation = await PayrollReversal.findOne({ payroll: payrollId });
      if (!operation) throw error;
      if (operation.status === 'completed') throw new PayrollReversalConflict('This payroll has already been reversed');
    }
  }
  await processPayrollReversal(operation._id, { failAfterStep });
  return Payroll.findById(payrollId);
}

export async function recoverPayrollReversals() {
  const operations = await PayrollReversal.find({ status: 'pending' }).select('_id').sort({ createdAt: 1 }).lean();
  const failures = [];
  for (const operation of operations) {
    try { await processPayrollReversal(operation._id); }
    catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, 'One or more payroll reversal operations could not be recovered');
}
