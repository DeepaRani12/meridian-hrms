import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

const User = { findById: jest.fn() };
jest.unstable_mockModule('../models/User.js', () => ({ default: User }));
const { auth } = await import('./auth.js');

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function invoke(method, path) {
  const req = {
    headers: { authorization: `Bearer ${jwt.sign({ sub: 'user-1' }, config.jwtSecret)}` },
    method,
    path,
  };
  const res = response();
  let passed = false;
  await auth(req, res, () => { passed = true; });
  return { req, res, passed };
}

beforeEach(() => {
  jest.clearAllMocks();
  User.findById.mockResolvedValue({ id: 'user-1', isActive: true, mustChangePassword: true });
});

describe('forced temporary-password change', () => {
  test('blocks protected API access until the temporary password is changed', async () => {
    const { res, passed } = await invoke('GET', '/employees');
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/temporary password/i);
  });

  test('allows session restoration and password change so the user can complete the required step', async () => {
    const session = await invoke('GET', '/auth/me');
    const change = await invoke('POST', '/auth/change-password');
    expect(session.passed).toBe(true);
    expect(change.passed).toBe(true);
  });
});
