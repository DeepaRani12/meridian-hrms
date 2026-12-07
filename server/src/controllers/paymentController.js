import mongoose from 'mongoose';
import { z } from 'zod';
import Payroll from '../models/Payroll.js';
import PayrollRun from '../models/PayrollRun.js';
import PayrollPaymentBatch from '../models/PayrollPaymentBatch.js';
import PayrollPayment from '../models/PayrollPayment.js';
import PaymentWebhookEvent from '../models/PaymentWebhookEvent.js';
import User from '../models/User.js';
import { recordAudit } from '../services/auditService.js';
import { createSandboxOrder, fetchSandboxOrderPayments, fetchSandboxOrdersByReceipt, fetchSandboxPayment, getRazorpayTestConfig, verifyCheckoutSignature, verifyWebhookSignature } from '../services/razorpayTest.js';

const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const paymentConfigProblem = () => !getRazorpayTestConfig();
const amountInPaise = (rupees) => {
  const value = Number(rupees);
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) throw new Error('Finalized payroll amount cannot be represented safely in paise');
  return Math.round(value * 100);
};

async function ensureBatchPayments(batch) {
  const finalized = await Payroll.find({ month: batch.month, status: 'finalized' }).select('_id employee net currency').lean();
  await PayrollPayment.bulkWrite(finalized.map((item) => ({ updateOne: {
    filter: { payroll: item._id },
    update: { $setOnInsert: { batch: batch._id, payroll: item._id, employee: item.employee, amountPaise: amountInPaise(item.net), currency: item.currency || 'INR', provider: 'razorpay', mode: 'test', status: 'pending' } },
    upsert: true,
  } })), { ordered: false });
  if (batch.status === 'processing') await PayrollPaymentBatch.updateOne({ _id: batch._id, status: 'processing' }, { $set: { status: 'created' } });
}

export async function recoverPaymentBatches() {
  const batches = await PayrollPaymentBatch.find({ status: 'processing' }).limit(100).lean();
  for (const batch of batches) await ensureBatchPayments(batch);
}

export async function createPaymentBatch(req, res) {
  const parsed = periodSchema.safeParse(req.body?.month);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a payroll period as YYYY-MM' });
  const run = await PayrollRun.findOne({ month: parsed.data });
  if (!run || run.status !== 'finalized' || run.issues?.length) return res.status(409).json({ message: 'Only a finalized payroll period without unresolved issues may enter the sandbox workflow' });
  const records = await Payroll.find({ month: parsed.data }).select('_id employee net currency status').lean();
  if (!records.length || records.some((item) => item.status !== 'finalized')) return res.status(409).json({ message: 'Every payroll record must be finalized and not previously marked paid before creating this test batch' });
  const currencies = new Set(records.map((item) => item.currency || 'INR'));
  if (currencies.size !== 1) return res.status(409).json({ message: 'A sandbox batch requires one consistent currency across the finalized payroll period' });
  const amountPaise = records.reduce((sum, item) => sum + amountInPaise(item.net), 0);
  if (!Number.isSafeInteger(amountPaise)) return res.status(409).json({ message: 'Payroll total is too large to represent safely in paise' });
  let batch;
  try {
    batch = await PayrollPaymentBatch.create({ month: parsed.data, mode: 'test', provider: 'razorpay', status: 'processing', payrollRun: run.id, createdBy: req.user.id, currency: [...currencies][0], totals: { employeeCount: records.length, amountPaise } });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return res.status(409).json({ message: 'A sandbox payment batch already exists for this payroll period' });
  }
  await ensureBatchPayments(batch);
  await recordAudit({ actor: req.user.id, action: 'payroll.sandbox-batch-created', entityType: 'payroll-payment-batch', entityId: String(batch.id), metadata: { month: batch.month, amountPaise, employeeCount: records.length, mode: 'test' } });
  res.status(201).json({ batch: await getBatchView(batch.id) });
}

async function getBatchView(batchId) {
  const [batch, payments] = await Promise.all([
    PayrollPaymentBatch.findById(batchId).populate('createdBy', 'name role').lean(),
    PayrollPayment.find({ batch: batchId }).populate('employee', 'name employeeId department').sort({ createdAt: 1 }).lean(),
  ]);
  if (!batch) return null;
  const totals = payments.reduce((sum, item) => { sum.totalPaise += item.amountPaise; sum[item.status] = (sum[item.status] || 0) + item.amountPaise; return sum; }, { totalPaise: 0, paid: 0, pending: 0, processing: 0, failed: 0, cancelled: 0, reversed: 0 });
  return { ...batch, payments, totals, sandboxConfigured: !paymentConfigProblem(), notice: 'SANDBOX MODE — NO REAL MONEY OR SALARY TRANSFER' };
}

export async function listPaymentBatches(_req, res) {
  const batches = await PayrollPaymentBatch.find().sort({ createdAt: -1 }).limit(100).select('_id').lean();
  res.json({ items: await Promise.all(batches.map((item) => getBatchView(item._id))) });
}

export async function getPaymentBatch(req, res) {
  if (!mongoose.isValidObjectId(req.params.batchId)) return res.status(404).json({ message: 'Sandbox batch not found' });
  const batch = await getBatchView(req.params.batchId);
  if (!batch) return res.status(404).json({ message: 'Sandbox batch not found' });
  res.json({ batch });
}

export async function createPaymentOrder(req, res) {
  if (!mongoose.isValidObjectId(req.params.paymentId)) return res.status(404).json({ message: 'Sandbox payment not found' });
  if (paymentConfigProblem()) return res.status(503).json({ message: 'Sandbox is disabled until PAYMENT_MODE=test and Razorpay test credentials are configured' });
  const payment = await PayrollPayment.findOne({ _id: req.params.paymentId, mode: 'test', status: { $in: ['pending', 'failed'] } });
  if (!payment) return res.status(409).json({ message: 'Only pending or provider-confirmed failed sandbox payments may start checkout' });
  if (payment.status === 'pending' && payment.providerOrderId) return res.status(409).json({ message: 'A sandbox order already exists; reconcile it before retrying' });
  if (payment.status === 'failed' && !payment.verifiedAt) return res.status(409).json({ message: 'The previous attempt is not provider-confirmed; reconcile it before retrying' });
  const previousAttempt = payment.status === 'failed' && payment.providerOrderId ? { orderId: payment.providerOrderId, ...(payment.providerPaymentId ? { paymentId: payment.providerPaymentId } : {}), status: 'failed', closedAt: payment.verifiedAt } : null;
  const lockFilter = { _id: payment.id, status: payment.status, mode: 'test', orderCreationState: 'idle', ...(payment.status === 'pending' ? { providerOrderId: { $exists: false } } : { verifiedAt: { $ne: null }, providerOrderId: payment.providerOrderId }) };
  const locked = await PayrollPayment.findOneAndUpdate(lockFilter, { $set: { orderCreationState: 'processing', status: 'pending', failureReason: null, verifiedAt: null }, $unset: { providerOrderId: 1, providerPaymentId: 1, transactionReference: 1 }, $push: { ...(previousAttempt ? { orderHistory: previousAttempt } : {}), events: { type: previousAttempt ? 'verified-failure-retry-requested' : 'order-create-requested', status: 'processing', at: new Date(), actor: req.user.id } } }, { new: true });
  if (!locked) return res.status(409).json({ message: 'Another sandbox order operation is already in progress' });
  try {
    const order = await createSandboxOrder({ amountPaise: locked.amountPaise, currency: locked.currency, receipt: String(locked.id), notes: { batchId: String(locked.batch), payrollId: String(locked.payroll), mode: 'test-only' } });
    if (!order?.id || order.amount !== locked.amountPaise || order.currency !== locked.currency) throw Object.assign(new Error('Sandbox provider order did not match the saved payment amount'), { status: 502 });
    locked.providerOrderId = order.id; locked.orderCreationState = 'idle'; locked.events.push({ type: 'order-created', status: 'pending', providerReference: order.id, at: new Date(), actor: req.user.id }); await locked.save();
    await recordAudit({ actor: req.user.id, subject: locked.employee, action: 'payroll.sandbox-order-created', entityType: 'payroll-payment', entityId: String(locked.id), metadata: { amountPaise: locked.amountPaise, mode: 'test' } });
    const provider = getRazorpayTestConfig();
    const employee = await User.findById(locked.employee).select('name email phone').lean();
    res.status(201).json({ checkout: { key: provider.keyId, orderId: order.id, amount: locked.amountPaise, currency: locked.currency, name: 'Shashwat Hardware HRMS', description: `TEST ONLY payroll checkout reference ${locked.id}`, prefill: { name: employee?.name, email: employee?.email } }, notice: 'SANDBOX MODE — THIS IS NOT A SALARY DISBURSEMENT' });
  } catch (error) {
    if (!error.ambiguous) await PayrollPayment.updateOne({ _id: locked.id, orderCreationState: 'processing' }, { $set: { orderCreationState: 'idle', failureReason: 'Sandbox order creation failed; no payment was confirmed' }, $push: { events: { type: 'order-create-failed', status: 'failed', at: new Date(), actor: req.user.id } } });
    return res.status(error.status || 502).json({ message: error.message || 'Sandbox order creation failed' });
  }
}

async function applyVerifiedProviderPayment(payment, providerPayment, actorId) {
  if (!providerPayment || providerPayment.order_id !== payment.providerOrderId || providerPayment.amount !== payment.amountPaise || providerPayment.currency !== payment.currency) return { ok: false, reason: 'Provider payment does not match the saved order, amount and currency' };
  if (providerPayment.status === 'captured') {
    const updated = await PayrollPayment.findOneAndUpdate({ _id: payment.id, mode: 'test', status: { $in: ['pending', 'processing'] }, providerOrderId: payment.providerOrderId }, { $set: { status: 'paid', providerPaymentId: providerPayment.id, transactionReference: providerPayment.id, verifiedAt: new Date(), failureReason: null }, $push: { events: { type: 'provider-captured', status: 'paid', providerReference: providerPayment.id, at: new Date(), actor: actorId } } }, { new: true });
    if (!updated && !(await PayrollPayment.exists({ _id: payment.id, status: 'paid', providerPaymentId: providerPayment.id }))) return { ok: false, reason: 'Payment changed during provider confirmation' };
    return { ok: true, status: 'paid' };
  }
  if (providerPayment.status === 'failed') {
    await PayrollPayment.updateOne({ _id: payment.id, mode: 'test', status: { $in: ['pending', 'processing'] }, providerOrderId: payment.providerOrderId }, { $set: { status: 'failed', providerPaymentId: providerPayment.id, transactionReference: providerPayment.id, verifiedAt: new Date(), failureReason: 'Provider reported a failed sandbox payment' }, $push: { events: { type: 'provider-failed', status: 'failed', providerReference: providerPayment.id, at: new Date(), actor: actorId } } });
    return { ok: true, status: 'failed' };
  }
  await PayrollPayment.updateOne({ _id: payment.id, status: 'pending' }, { $set: { status: 'processing' }, $push: { events: { type: 'provider-status-pending', status: 'processing', providerReference: providerPayment.id, at: new Date(), actor: actorId } } });
  return { ok: true, status: 'processing' };
}

export async function verifyPaymentCheckout(req, res) {
  const parsed = z.object({ razorpay_order_id: z.string().min(1).max(100), razorpay_payment_id: z.string().min(1).max(100), razorpay_signature: z.string().regex(/^[a-f\d]{64}$/i) }).safeParse(req.body);
  if (!parsed.success || !mongoose.isValidObjectId(req.params.paymentId)) return res.status(400).json({ message: 'Provide valid sandbox checkout verification details' });
  const payment = await PayrollPayment.findOne({ _id: req.params.paymentId, providerOrderId: parsed.data.razorpay_order_id, mode: 'test' });
  if (!payment) return res.status(404).json({ message: 'Sandbox order not found' });
  const config = getRazorpayTestConfig(); if (!config) return res.status(503).json({ message: 'Razorpay sandbox is not configured' });
  if (!verifyCheckoutSignature({ orderId: payment.providerOrderId, paymentId: parsed.data.razorpay_payment_id, signature: parsed.data.razorpay_signature, secret: config.keySecret })) return res.status(400).json({ message: 'Sandbox checkout signature verification failed' });
  const providerPayment = await fetchSandboxPayment(parsed.data.razorpay_payment_id);
  const result = await applyVerifiedProviderPayment(payment, providerPayment, req.user.id);
  if (!result.ok) return res.status(409).json({ message: result.reason });
  await recordAudit({ actor: req.user.id, subject: payment.employee, action: `payroll.sandbox-payment-${result.status}`, entityType: 'payroll-payment', entityId: String(payment.id), metadata: { mode: 'test', amountPaise: payment.amountPaise } });
  await notifyPaymentStatus(payment, result.status);
  res.json({ payment: await PayrollPayment.findById(payment.id).select('-events').lean(), notice: 'SANDBOX PAYMENT STATUS ONLY — FINALIZED PAYROLL VALUES ARE UNCHANGED; NO SALARY WAS TRANSFERRED' });
}

async function notifyPaymentStatus(payment, status) {
  const { notifyEmployeeEvent } = await import('../services/notificationService.js');
  await notifyEmployeeEvent({ employee: payment.employee, title: `Sandbox payment ${status}`, message: `Sandbox test flow for payroll ${payment._id} is ${status}. This is not a salary transfer.`, category: 'payroll', sourceType: 'sandbox-payment', sourceId: payment.id, event: status });
}

export async function listMyPayments(req, res) {
  const items = await PayrollPayment.find({ employee: req.user.id }).populate({ path: 'payroll', select: 'month status net currency' }).select('-events -providerOrderId -providerPaymentId -transactionReference').sort({ createdAt: -1 }).limit(100).lean();
  res.json({ items, notice: 'Sandbox records are not salary disbursements' });
}

export async function reconcileBatch(req, res) {
  if (!mongoose.isValidObjectId(req.params.batchId)) return res.status(404).json({ message: 'Sandbox batch not found' });
  if (!getRazorpayTestConfig()) return res.status(503).json({ message: 'Razorpay sandbox is not configured' });
  const batch = await PayrollPaymentBatch.findById(req.params.batchId); if (!batch) return res.status(404).json({ message: 'Sandbox batch not found' });
  const payments = await PayrollPayment.find({ batch: batch.id, mode: 'test' });
  for (const payment of payments) {
    let orderId = payment.providerOrderId;
    if (!orderId && payment.orderCreationState === 'processing') {
      const found = await fetchSandboxOrdersByReceipt(String(payment.id));
      const order = (found?.items || []).find((item) => item.receipt === String(payment.id) && item.amount === payment.amountPaise && item.currency === payment.currency);
      if (order?.id) { payment.providerOrderId = order.id; payment.orderCreationState = 'idle'; payment.events.push({ type: 'order-recovered', status: order.status || 'created', providerReference: order.id, at: new Date(), actor: req.user.id }); await payment.save(); orderId = order.id; }
    }
    if (!orderId) continue;
    if (payment.status === 'paid' || payment.status === 'failed') continue;
    const providerResult = await fetchSandboxOrderPayments(orderId);
    for (const providerPayment of providerResult?.items || []) {
      if (providerPayment.order_id === orderId && providerPayment.amount === payment.amountPaise && providerPayment.currency === payment.currency && ['captured', 'failed', 'authorized'].includes(providerPayment.status)) {
        await applyVerifiedProviderPayment(payment, providerPayment, req.user.id);
      }
    }
  }
  const refreshed = await getBatchView(batch.id);
  const totals = refreshed.totals;
  const complete = refreshed.payments.every((item) => ['paid', 'failed', 'cancelled', 'reversed'].includes(item.status));
  if (complete) { batch.status = 'reconciled'; batch.reconciledAt = new Date(); await batch.save(); }
  await recordAudit({ actor: req.user.id, action: 'payroll.sandbox-batch-reconciled', entityType: 'payroll-payment-batch', entityId: String(batch.id), metadata: { month: batch.month, totals } });
  res.json({ batch: await getBatchView(batch.id), notice: 'SANDBOX RECONCILIATION ONLY — DOES NOT CONFIRM SALARY TRANSFER' });
}

export async function razorpayWebhook(req, res) {
  const config = getRazorpayTestConfig();
  if (!config?.webhookSecret) return res.status(503).json({ message: 'Sandbox webhook verification is not configured' });
  const eventId = req.get('x-razorpay-event-id'); const signature = req.get('x-razorpay-signature');
  if (!eventId || eventId.length > 200 || !verifyWebhookSignature({ rawBody: req.body, signature, secret: config.webhookSecret })) return res.status(400).json({ message: 'Invalid Razorpay sandbox webhook signature or event ID' });
  let payload; try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ message: 'Invalid webhook JSON' }); }
  let event;
  try { event = await PaymentWebhookEvent.create({ providerEventId: eventId, eventType: String(payload.event || 'unknown').slice(0, 100), status: 'processing' }); }
  catch (error) {
    if (error.code !== 11000) throw error;
    event = await PaymentWebhookEvent.findOne({ providerEventId: eventId });
    if (event?.status === 'processed' || event?.status === 'ignored') return res.status(200).json({ received: true, duplicate: true });
    if (!event) return res.status(503).json({ message: 'Webhook event is being recovered; retry delivery' });
  }
  const entity = payload.payload?.payment?.entity;
  if (!entity?.id || !entity.order_id) { event.status = 'ignored'; event.processedAt = new Date(); await event.save(); return res.status(200).json({ received: true, ignored: true }); }
  const payment = await PayrollPayment.findOne({ providerOrderId: entity.order_id, mode: 'test' });
  if (!payment) { event.status = 'ignored'; event.processedAt = new Date(); await event.save(); return res.status(200).json({ received: true, ignored: true }); }
  const providerPayment = await fetchSandboxPayment(entity.id);
  await applyVerifiedProviderPayment(payment, providerPayment, undefined);
  event.payment = payment.id; event.status = 'processed'; event.processedAt = new Date(); await event.save();
  await notifyPaymentStatus(payment, providerPayment.status === 'captured' ? 'paid' : providerPayment.status || 'processing');
  res.status(200).json({ received: true });
}

export const paymentTestInternals = { amountInPaise, applyVerifiedProviderPayment };
