import { afterEach, describe, expect, it, jest } from '@jest/globals';
import PayrollPayment from '../models/PayrollPayment.js';
import { paymentTestInternals } from './paymentController.js';

describe('sandbox payroll payment verification', () => {
  afterEach(() => jest.restoreAllMocks());

  it('converts finalized payroll currency to integer paise at the boundary', () => {
    expect(paymentTestInternals.amountInPaise(100300)).toBe(10030000);
    expect(paymentTestInternals.amountInPaise(100300.05)).toBe(10030005);
    expect(() => paymentTestInternals.amountInPaise(Number.MAX_SAFE_INTEGER)).toThrow();
  });

  it('rejects provider payments with an unrelated order or amount without writing', async () => {
    const update = jest.spyOn(PayrollPayment, 'findOneAndUpdate');
    const payment = { id: 'p1', providerOrderId: 'order_expected', amountPaise: 5000, currency: 'INR' };
    const wrongOrder = await paymentTestInternals.applyVerifiedProviderPayment(payment, { id: 'pay1', order_id: 'order_other', amount: 5000, currency: 'INR', status: 'captured' }, 'admin');
    const wrongAmount = await paymentTestInternals.applyVerifiedProviderPayment(payment, { id: 'pay1', order_id: 'order_expected', amount: 5001, currency: 'INR', status: 'captured' }, 'admin');
    expect(wrongOrder.ok).toBe(false);
    expect(wrongAmount.ok).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it('accepts a captured payment only through an atomic pending-to-paid update', async () => {
    const update = jest.spyOn(PayrollPayment, 'findOneAndUpdate').mockResolvedValue({ id: 'p1' });
    const payment = { id: 'p1', providerOrderId: 'order_expected', amountPaise: 5000, currency: 'INR' };
    const result = await paymentTestInternals.applyVerifiedProviderPayment(payment, { id: 'pay1', order_id: 'order_expected', amount: 5000, currency: 'INR', status: 'captured' }, 'admin');
    expect(result).toEqual({ ok: true, status: 'paid' });
    expect(update).toHaveBeenCalledWith(
      { _id: 'p1', mode: 'test', status: { $in: ['pending', 'processing'] }, providerOrderId: 'order_expected' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'paid', providerPaymentId: 'pay1' }) }),
      { new: true },
    );
  });

  it('does not claim an already-confirmed transition when another result won the race', async () => {
    jest.spyOn(PayrollPayment, 'findOneAndUpdate').mockResolvedValue(null);
    jest.spyOn(PayrollPayment, 'exists').mockResolvedValue(null);
    const payment = { id: 'p1', providerOrderId: 'order_expected', amountPaise: 5000, currency: 'INR' };
    const result = await paymentTestInternals.applyVerifiedProviderPayment(payment, { id: 'pay1', order_id: 'order_expected', amount: 5000, currency: 'INR', status: 'captured' }, 'admin');
    expect(result).toMatchObject({ ok: false });
  });
});
