import { describe, expect, it } from '@jest/globals';
import crypto from 'node:crypto';
import { getRazorpayTestConfig, RAZORPAY_API_BASE, verifyCheckoutSignature, verifyWebhookSignature } from './razorpayTest.js';

describe('Razorpay test-mode guard and signatures', () => {
  const testConfig = { PAYMENT_MODE: 'test', PAYMENT_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: 'rzp_test_abc123', RAZORPAY_KEY_SECRET: 'test-secret' };

  it('accepts only explicit test mode with a test key ID', () => {
    expect(getRazorpayTestConfig(testConfig)).toMatchObject({ keyId: testConfig.RAZORPAY_KEY_ID, keySecret: testConfig.RAZORPAY_KEY_SECRET });
    expect(getRazorpayTestConfig({ ...testConfig, PAYMENT_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_abc123' })).toBeNull();
    expect(getRazorpayTestConfig({ ...testConfig, RAZORPAY_KEY_ID: 'rzp_live_abc123' })).toBeNull();
    expect(getRazorpayTestConfig({ ...testConfig, PAYMENT_PROVIDER: 'other' })).toBeNull();
    expect(getRazorpayTestConfig({ ...testConfig, RAZORPAY_KEY_SECRET: '' })).toBeNull();
  });

  it('pins requests to the provider API and verifies checkout HMAC in constant-time code', () => {
    expect(RAZORPAY_API_BASE).toBe('https://api.razorpay.com/v1');
    const orderId = 'order_test'; const paymentId = 'pay_test';
    const signature = crypto.createHmac('sha256', testConfig.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
    expect(verifyCheckoutSignature({ orderId, paymentId, signature, secret: testConfig.RAZORPAY_KEY_SECRET })).toBe(true);
    expect(verifyCheckoutSignature({ orderId, paymentId, signature: '0'.repeat(64), secret: testConfig.RAZORPAY_KEY_SECRET })).toBe(false);
    expect(verifyCheckoutSignature({ orderId, paymentId, signature, secret: '' })).toBe(false);
  });

  it('verifies webhook HMAC over raw bytes and rejects malformed inputs', () => {
    const rawBody = Buffer.from('{"event":"payment.captured"}');
    const signature = crypto.createHmac('sha256', testConfig.RAZORPAY_KEY_SECRET).update(rawBody).digest('hex');
    expect(verifyWebhookSignature({ rawBody, signature, secret: testConfig.RAZORPAY_KEY_SECRET })).toBe(true);
    expect(verifyWebhookSignature({ rawBody: Buffer.from(`${rawBody} `), signature, secret: testConfig.RAZORPAY_KEY_SECRET })).toBe(false);
    expect(verifyWebhookSignature({ rawBody: rawBody.toString(), signature, secret: testConfig.RAZORPAY_KEY_SECRET })).toBe(false);
  });
});
