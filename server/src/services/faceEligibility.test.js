import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { query: jest.fn(), select: jest.fn() };
jest.unstable_mockModule('../models/User.js', () => ({ default: { findById: mocks.query } }));
const { resolveFaceEmployee } = await import('./faceEligibility.js');

describe('authenticated face employee eligibility', () => {
  const active = { id: 'account-1', employeeId: 'EMP772C80A46E', role: 'employee', isActive: true };
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.query.mockReturnValue({ select: mocks.select });
    mocks.select.mockResolvedValue(active);
  });

  it('resolves the active employee from the authenticated account ID', async () => {
    const result = await resolveFaceEmployee({ id: active.id, employeeId: 'CLIENT-CANNOT-OVERRIDE' });
    expect(mocks.query).toHaveBeenCalledWith(active.id);
    expect(mocks.select).toHaveBeenCalledWith('employeeId role isActive');
    expect(result).toEqual({ ok: true, employee: active });
  });

  it('rejects an inactive employee account', async () => {
    mocks.select.mockResolvedValue({ ...active, isActive: false });
    await expect(resolveFaceEmployee({ id: active.id })).resolves.toMatchObject({ ok: false, code: 'inactive-account', status: 403 });
  });

  it('rejects an account explicitly deactivated by Employee Directory', async () => {
    mocks.select.mockResolvedValue({ ...active, isActive: false });
    const result = await resolveFaceEmployee({ id: active.id });
    expect(result.message).toContain('account is inactive');
  });

  it('rejects a missing account and an account without a valid employee ID', async () => {
    mocks.select.mockResolvedValue(null);
    await expect(resolveFaceEmployee({ id: 'deleted-account' })).resolves.toMatchObject({ ok: false, code: 'account-not-found', status: 401 });
    mocks.select.mockResolvedValue({ ...active, employeeId: '' });
    await expect(resolveFaceEmployee({ id: active.id })).resolves.toMatchObject({ ok: false, code: 'employee-id-missing', status: 403 });
  });

  it('allows an active HR account with its own employee ID', async () => {
    const hrAccount = { ...active, role: 'hr' };
    mocks.select.mockResolvedValue(hrAccount);
    await expect(resolveFaceEmployee({ id: active.id, employeeId: 'SPOOFED' })).resolves.toEqual({ ok: true, employee: hrAccount });
    expect(mocks.query).toHaveBeenCalledWith(active.id);
  });

  it('rejects Admin from employee self-enrollment', async () => {
    const admin = { ...active, role: 'admin' };
    mocks.select.mockResolvedValue(admin);
    await expect(resolveFaceEmployee({ id: active.id })).resolves.toMatchObject({ ok: false, code: 'employee-role-required', status: 403 });
  });

  it('gives HR a clear error when the authenticated account has no employee ID', async () => {
    mocks.select.mockResolvedValue({ ...active, role: 'hr', employeeId: '' });
    await expect(resolveFaceEmployee({ id: active.id })).resolves.toMatchObject({ ok: false, code: 'employee-id-missing', status: 403, message: expect.stringContaining('employee ID') });
  });
});
