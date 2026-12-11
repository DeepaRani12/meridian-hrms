import { describe, expect, test } from '@jest/globals';
import { payrollRolesForGenerator } from '../controllers/payrollController.js';

describe('payroll generation roles', () => {
  test('Admin generation includes HR and employee accounts while HR generation includes employees only', () => {
    expect(payrollRolesForGenerator('admin')).toEqual(['employee', 'hr']);
    expect(payrollRolesForGenerator('hr')).toEqual(['employee']);
  });
});
