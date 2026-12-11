import { randomUUID } from 'node:crypto';
import Notification from '../models/Notification.js';
import ShiftChangeRequest from '../models/ShiftChangeRequest.js';
import LeaveRequest from '../models/LeaveRequest.js';
import Payroll from '../models/Payroll.js';

export async function notifyUsers({ recipients, title, message, category = 'general', priority = 'normal', sourceType, sourceId, idempotencyKey, createdBy }) {
  const ids = [...new Set((recipients || []).map((item) => String(item)).filter(Boolean))];
  if (!ids.length) return 0;
  const operations = ids.map((recipient) => ({ updateOne: {
    filter: { idempotencyKey: `${idempotencyKey}:${recipient}` },
    update: { $setOnInsert: { recipient, title, message, category, priority, sourceType, sourceId: String(sourceId || ''), createdBy, idempotencyKey: `${idempotencyKey}:${recipient}`, startsAt: new Date() } },
    upsert: true,
  } }));
  try {
    const result = await Notification.bulkWrite(operations, { ordered: false });
    return result.upsertedCount || 0;
  } catch (error) {
    if (error.code === 11000 || error.writeErrors?.every((item) => item.code === 11000)) return 0;
    throw error;
  }
}

export async function notifyEmployeeEvent({ employee, title, message, category, sourceType, sourceId, event }) {
  return notifyUsers({ recipients: [employee], title, message, category, sourceType, sourceId, idempotencyKey: `${sourceType}:${sourceId}:${event}` });
}

export async function createAnnouncement({ recipients, title, message, category, priority, audience, startsAt, expiresAt, createdBy }) {
  const announcementGroup = randomUUID();
  const ids = [...new Set(recipients.map(String))];
  await Notification.bulkWrite(ids.map((recipient) => ({ insertOne: { document: {
    recipient, title, message, category, priority, audience, isAnnouncement: true, announcementGroup,
    idempotencyKey: `announcement:${announcementGroup}:${recipient}`, createdBy,
    startsAt: startsAt || new Date(), expiresAt: expiresAt || null,
  } } })), { ordered: false });
  return announcementGroup;
}

/** Recreate deterministic workflow inbox events if a process stopped after the source action committed. */
export async function recoverWorkflowNotifications() {
  const leave = await LeaveRequest.find({ status: { $in: ['pending', 'approved', 'rejected'] } }).select('employee leaveTypeCode startDate status reviewRemarks').lean();
  for (const item of leave) {
    await notifyEmployeeEvent({ employee: item.employee, title: 'Leave request submitted', message: `${item.leaveTypeCode.toUpperCase()} leave from ${item.startDate} was submitted.`, category: 'leave', sourceType: 'leave', sourceId: item._id, event: 'submitted' });
    if (item.status !== 'pending') await notifyEmployeeEvent({ employee: item.employee, title: `Leave request ${item.status}`, message: `${item.leaveTypeCode.toUpperCase()} leave from ${item.startDate} was ${item.status}.${item.reviewRemarks ? ` Remarks: ${item.reviewRemarks}` : ''}`, category: 'leave', sourceType: 'leave', sourceId: item._id, event: item.status });
  }
  const shifts = await ShiftChangeRequest.find({ status: { $in: ['pending', 'approved', 'rejected'] } }).select('employee startDate status reviewRemarks').lean();
  for (const item of shifts) {
    await notifyEmployeeEvent({ employee: item.employee, title: 'Shift change request submitted', message: `Your shift change request for ${item.startDate} was submitted.`, category: 'shift', sourceType: 'shift-change', sourceId: item._id, event: 'submitted' });
    if (item.status !== 'pending') await notifyEmployeeEvent({ employee: item.employee, title: `Shift change request ${item.status}`, message: `Your shift change request for ${item.startDate} was ${item.status}.${item.reviewRemarks ? ` Remarks: ${item.reviewRemarks}` : ''}`, category: 'shift', sourceType: 'shift-change', sourceId: item._id, event: item.status });
  }
  const finalized = await Payroll.find({ status: { $in: ['finalized', 'paid'] } }).select('employee month').lean();
  for (const item of finalized) await notifyEmployeeEvent({ employee: item.employee, title: 'Payslip available', message: `Your finalized ${item.month} payroll payslip is available in the employee portal.`, category: 'payroll', sourceType: 'payroll', sourceId: item._id, event: 'finalized' });
}
