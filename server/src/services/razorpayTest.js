import crypto from 'node:crypto';

export const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

export function getRazorpayTestConfig(env = process.env) {
  if (env.PAYMENT_MODE !== 'test' || env.PAYMENT_PROVIDER !== 'razorpay') return null;
  const keyId = env.RAZORPAY_KEY_ID || '';
  const keySecret = env.RAZORPAY_KEY_SECRET || '';
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(keyId) || !keySecret) return null;
  return { keyId, keySecret, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '' };
}

export function verifyCheckoutSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !secret || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(expected, received);
}

export function verifyWebhookSignature({ rawBody, signature, secret }) {
  if (!Buffer.isBuffer(rawBody) || !secret || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(expected, received);
}

async function razorpayRequest(path, { method = 'GET', body } = {}, fetchImpl = fetch) {
  const config = getRazorpayTestConfig();
  if (!config) throw Object.assign(new Error('Razorpay sandbox is not configured; require test mode and test API credentials'), { status: 503 });
  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
  let response;
  try {
    response = await fetchImpl(`${RAZORPAY_API_BASE}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw Object.assign(new Error('Razorpay sandbox could not be reached; payment state remains unconfirmed'), { status: 502, ambiguous: true });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('Razorpay sandbox rejected the request'), { status: 502, providerStatus: response.status });
  return data;
}

export function createSandboxOrder({ amountPaise, currency, receipt, notes }) {
  return razorpayRequest('/orders', { method: 'POST', body: { amount: amountPaise, currency, receipt, notes, partial_payment: false } });
}

export function fetchSandboxPayment(paymentId) { return razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`); }
export function fetchSandboxOrderPayments(orderId) { return razorpayRequest(`/orders/${encodeURIComponent(orderId)}/payments`); }
export function fetchSandboxOrdersByReceipt(receipt) { return razorpayRequest(`/orders?receipt=${encodeURIComponent(receipt)}`); }
