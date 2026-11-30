import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const User = { findById: jest.fn() };
const bcrypt = {
  compare: jest.fn(),
  hash: jest.fn(),
};
jest.unstable_mockModule('../models/User.js', () => ({ default: User }));
jest.unstable_mockModule('bcryptjs', () => ({ default: bcrypt }));
const { changePassword } = await import('./authController.js');

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

beforeEach(() => jest.clearAllMocks());

describe('temporary password change', () => {
  test('rejects a short replacement for a newly created employee account', async () => {
    const user = { password: 'temporary-hash', mustChangePassword: true, save: jest.fn() };
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });
    const res = response();

    await changePassword({ user: { id: 'employee-1' }, body: { currentPassword: 'temporary', newPassword: '12345678' } }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/12 characters/i);
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(user.save).not.toHaveBeenCalled();
  });

  test('requires a stronger new password for newly created employee accounts and clears the flag', async () => {
    const user = { password: 'temporary-hash', mustChangePassword: true, save: jest.fn() };
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });
    bcrypt.compare.mockResolvedValue(true);
    bcrypt.hash.mockResolvedValue('replacement-hash');
    const res = response();

    await changePassword({ user: { id: 'employee-1' }, body: { currentPassword: 'temporary', newPassword: 'a-safe-new-password' } }, res);

    expect(user.password).toBe('replacement-hash');
    expect(user.mustChangePassword).toBe(false);
    expect(user.save).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  test('preserves the existing eight-character minimum for accounts without a forced change', async () => {
    const user = { password: 'current-hash', mustChangePassword: false, save: jest.fn() };
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });
    bcrypt.compare.mockResolvedValue(true);
    bcrypt.hash.mockResolvedValue('replacement-hash');
    const res = response();

    await changePassword({ user: { id: 'admin-1' }, body: { currentPassword: 'current', newPassword: '12345678' } }, res);

    expect(res.statusCode).toBe(200);
    expect(user.save).toHaveBeenCalledTimes(1);
  });
});
