import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';

/** Resolves interrupted finalization deterministically before the API starts serving requests. */
export async function recoverPayrollFinalization() {
  const runs = await PayrollRun.find({ status: 'finalizing' });
  for (const run of runs) {
    const [records, finalized] = await Promise.all([
      Payroll.find({ month: run.month }).select('status finalizedBy finalizedAt').lean(),
      Payroll.find({ month: run.month, status: { $in: ['finalized', 'paid'] } }).select('status finalizedBy finalizedAt').lean(),
    ]);
    const complete = records.length === run.eligibleEmployeeCount && records.every((item) => ['finalized', 'paid'].includes(item.status));
    if (complete) {
      const firstFinalized = finalized.find((item) => item.finalizedBy);
      await PayrollRun.updateOne({ _id: run.id, status: 'finalizing' }, { $set: { status: 'finalized', finalizedBy: firstFinalized?.finalizedBy || run.finalizingBy, finalizedAt: firstFinalized?.finalizedAt || new Date() }, $unset: { finalizingBy: 1 } });
    } else {
      await Payroll.updateMany({ month: run.month, status: 'finalized' }, { $set: { status: 'reviewed' }, $unset: { finalizedBy: 1, finalizedAt: 1 } });
      await PayrollRun.updateOne({ _id: run.id, status: 'finalizing' }, { $set: { status: 'reviewed' }, $unset: { finalizingBy: 1 } });
    }
  }
  await PayrollRun.updateMany({ status: 'adjusting' }, { $set: { status: 'calculated' }, $unset: { reviewedBy: 1, reviewedAt: 1 } });
}
