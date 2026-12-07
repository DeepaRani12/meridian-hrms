import { describe, expect, test } from '@jest/globals';
import { buildPayslipPdf } from './payslipPdf.js';

describe('buildPayslipPdf', () => {
  test('creates a PDF from a saved payroll snapshot and escapes text', () => {
    const pdf = buildPayslipPdf({
      month: '2026-11', status: 'finalized', currency: 'INR', payableDays: 20, gross: 50000, totalDeductions: 1500, net: 48500,
      _id: 'PAY-TEST-001', employee: { name: 'Employee (Test)', employeeId: 'EMP001', department: 'Engineering', designation: 'Analyst' },
      earnings: [{ name: 'Basic', amount: 40000 }], deductions: [{ name: 'Tax', amount: 1500 }],
    });
    const text = pdf.toString('ascii');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('Shashwat Hardware - PAYSLIP');
    expect(text).toContain('TEST / NOT A REAL PAYMENT');
    expect(text).toContain('Payslip number: SHW-2026-11-PAY-TEST-001');
    expect(text).toContain('Payment status: Not a salary disbursement');
    expect(text).not.toContain('MERIDIAN HRMS');
    expect(text).toContain('Employee \\(Test\\)');
    expect(text).toContain('NET SALARY: INR 48500.00');
    expect(text).toContain('startxref');
  });
});
