import LeaveBalance from '../models/LeaveBalance.js';
import LeaveLedger from '../models/LeaveLedger.js';
import LeaveRequest from '../models/LeaveRequest.js';
import LeaveDateReservation from '../models/LeaveDateReservation.js';
import LeavePolicy from '../models/LeavePolicy.js';

async function ensureBalance(employee, leaveTypeCode, year) {
  try {
    await LeaveBalance.updateOne({ employee, leaveTypeCode, year }, { $setOnInsert: { employee, leaveTypeCode, year, balanceDays: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

async function projectPending(balance) {
  let created = false;
  for (const operation of balance.pendingLedgerOperations || []) {
    try {
      const result = await LeaveLedger.updateOne({ idempotencyKey: operation.idempotencyKey }, { $setOnInsert: {
        employee: balance.employee, leaveTypeCode: balance.leaveTypeCode, year: balance.year,
        period: operation.period, action: operation.action, days: operation.days,
        ...(operation.balanceAfter == null ? {} : { balanceAfter: operation.balanceAfter }),
        ...(operation.reference ? { reference: operation.reference } : {}),
        idempotencyKey: operation.idempotencyKey, reason: operation.reason, actor: operation.actor,
      } }, { upsert: true });
      created ||= result.upsertedCount > 0;
    } catch (error) { if (error.code !== 11000) throw error; }
    await LeaveBalance.updateOne({ _id: balance._id }, {
      $pull: { pendingLedgerOperations: { idempotencyKey: operation.idempotencyKey } },
      $addToSet: { appliedLedgerOperationKeys: operation.idempotencyKey },
    });
  }
  return created;
}

/** Atomically changes a balance and leaves a durable, idempotent ledger projection to recover. */
export async function postLeaveBalanceOperation({ employee, leaveTypeCode, year, delta, period, action, idempotencyKey, reason, actor, reference, maxBalanceDays }) {
  const existingLedger = await LeaveLedger.findOne({ idempotencyKey }).lean();
  if (existingLedger) return { applied: false, created: false, item: existingLedger };
  await ensureBalance(employee, leaveTypeCode, year);
  let balance = await LeaveBalance.findOne({ employee, leaveTypeCode, year, 'pendingLedgerOperations.idempotencyKey': idempotencyKey });
  let balanceApplied = false;
  if (!balance) {
    const filter = {
      employee,
      leaveTypeCode,
      year,
      'pendingLedgerOperations.idempotencyKey': { $ne: idempotencyKey },
      appliedLedgerOperationKeys: { $ne: idempotencyKey },
    };
    if (delta < 0) filter.balanceDays = { $gte: -delta };
    if (delta > 0 && maxBalanceDays != null) filter.balanceDays = { $lte: maxBalanceDays - delta };
    balance = await LeaveBalance.findOneAndUpdate(filter, {
      $inc: { balanceDays: delta },
      $push: { pendingLedgerOperations: { idempotencyKey, period, action, days: delta, reason, actor, reference, createdAt: new Date() } },
    }, { new: true });
    balanceApplied = Boolean(balance);
  }
  if (!balance) {
    const committed = await LeaveLedger.findOne({ idempotencyKey }).lean();
    if (committed) return { applied: false, created: false, item: committed };
    return { applied: false, insufficient: true };
  }
  const created = await projectPending(balance);
  const item = await LeaveLedger.findOne({ idempotencyKey }).lean();
  return { applied: balanceApplied, created, item, balance };
}

export async function recoverLeaveAccounting() {
  const balances = await LeaveBalance.find({ 'pendingLedgerOperations.0': { $exists: true } });
  for (const balance of balances) await projectPending(balance);

  const requests = await LeaveRequest.find({ status: 'pending', accountingState: 'processing' });
  for (const request of requests) {
    const policy = await LeavePolicy.findOne({ key: 'company', isConfigured: true }).lean();
    const type = policy?.leaveTypes?.find((item) => item.code === request.leaveTypeCode);
    if (!type) continue; // Keep the operation visible for an Admin to resolve if its policy was removed.
    if (type.balanceTracked) {
      const posted = await LeaveLedger.findOne({ idempotencyKey: `leave:${request.id}:approved` }).lean();
      if (!posted) {
        const result = await postLeaveBalanceOperation({ employee: request.employee, leaveTypeCode: type.code, year: Number(request.startDate.slice(0, 4)), delta: -Number(request.requestedDays), period: request.startDate.slice(0, 7), action: type.isPaid ? 'usage' : 'lwp', idempotencyKey: `leave:${request.id}:approved`, reason: request.reviewRemarks || 'Approved leave usage', actor: request.reviewedBy, reference: request.id });
        if (result.insufficient) { await LeaveRequest.updateOne({ _id: request.id, accountingState: 'processing' }, { $set: { accountingState: 'idle' }, $unset: { reviewedBy: 1, reviewedAt: 1, reviewRemarks: 1, isPaidAtApproval: 1 } }); continue; }
      }
    } else {
      await LeaveLedger.updateOne({ idempotencyKey: `leave:${request.id}:approved` }, { $setOnInsert: { employee: request.employee, leaveTypeCode: type.code, year: Number(request.startDate.slice(0, 4)), period: request.startDate.slice(0, 7), action: type.isPaid ? 'usage' : 'lwp', days: type.isPaid ? 0 : Number(request.requestedDays), reference: request.id, idempotencyKey: `leave:${request.id}:approved`, reason: request.reviewRemarks || 'Approved leave usage', actor: request.reviewedBy } }, { upsert: true });
    }
    await LeaveRequest.updateOne({ _id: request.id, status: 'pending', accountingState: 'processing' }, { $set: { status: 'approved', accountingState: 'idle', isPaidAtApproval: type.isPaid } });
    await LeaveDateReservation.deleteMany({ request: request.id });
  }

  const cancelled = await LeaveRequest.find({ status: 'cancelled' }).select('_id employee leaveTypeCode startDate').lean();
  for (const request of cancelled) await LeaveLedger.updateOne({ idempotencyKey: `leave:${request._id}:cancelled` }, { $setOnInsert: {
    employee: request.employee, leaveTypeCode: request.leaveTypeCode, year: Number(request.startDate.slice(0, 4)), period: request.startDate.slice(0, 7),
    action: 'cancellation', days: 0, reference: request._id, idempotencyKey: `leave:${request._id}:cancelled`, reason: 'Employee cancelled pending leave request', actor: request.employee,
  } }, { upsert: true });

  // Terminal requests must not retain date reservations after a process interruption.
  const terminal = await LeaveRequest.find({ status: { $in: ['approved', 'rejected', 'cancelled'] } }).select('_id').lean();
  if (terminal.length) await LeaveDateReservation.deleteMany({ request: { $in: terminal.map((item) => item._id) } });
}
