import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import os from 'node:os';
import jwt from 'jsonwebtoken';

const secret = 'mocked-in-memory-test-secret-with-adequate-length';
const users = {
  admin: { id: 'admin', role: 'admin', isActive: true, mustChangePassword: false },
  hr: { id: 'hr', role: 'hr', isActive: true, mustChangePassword: false },
  employee: { id: 'employee', role: 'employee', isActive: true, mustChangePassword: false },
};
const mocks = {
  userFindById: jest.fn((id) => Promise.resolve(users[id])),
  machineFindOne: jest.fn(),
  machineFindOneAndUpdate: jest.fn(),
  eventFind: jest.fn(),
  storeAndProcess: jest.fn(),
  storeRejected: jest.fn(),
  retry: jest.fn(),
  dismiss: jest.fn(),
  audit: jest.fn(),
  takeNextCommand: jest.fn(() => Promise.resolve(null)),
  recordCommandReplies: jest.fn(() => Promise.resolve({ received: 0, updated: 0 })),
  queueDeviceCommand: jest.fn(),
};
const testMachine = {
  _id: 'machine-1',
  serialNumber: 'JYK8250300141',
  isActive: true,
  timeZone: 'Asia/Kolkata',
  workLocation: { _id: 'location-1', type: 'office', isActive: true },
};

const previousDirectory = process.cwd();
process.chdir(os.tmpdir());
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = secret;
jest.unstable_mockModule('./models/User.js', () => ({ default: { findById: mocks.userFindById } }));
jest.unstable_mockModule('./models/AttendanceMachine.js', () => ({ default: {
  findOne: mocks.machineFindOne,
  findOneAndUpdate: mocks.machineFindOneAndUpdate,
} }));
jest.unstable_mockModule('./models/RawPunchEvent.js', () => ({ default: { find: mocks.eventFind } }));
jest.unstable_mockModule('./services/zktecoPushService.js', () => ({
  storeAndProcessPunch: mocks.storeAndProcess,
  storeRejectedPunch: mocks.storeRejected,
  retryStoredPunch: mocks.retry,
  dismissStoredPunch: mocks.dismiss,
}));
jest.unstable_mockModule('./services/auditService.js', () => ({ recordAudit: mocks.audit }));
jest.unstable_mockModule('./services/deviceCommandService.js', () => ({
  takeNextCommand: mocks.takeNextCommand,
  recordCommandReplies: mocks.recordCommandReplies,
  queueDeviceCommand: mocks.queueDeviceCommand,
  expireStaleCommands: jest.fn(),
  PendingCommandExistsError: class PendingCommandExistsError extends Error {},
}));
jest.unstable_mockModule('./services/iclockTrafficCapture.js', () => ({
  iclockTrafficRecorder: (_req, _res, next) => next(),
  effectiveCaptureState: jest.fn(),
  CAPTURE_DURATION_MS: 1800000,
  CAPTURE_MAX_REQUESTS: 100,
}));

const { default: app } = await import('./app.js');
let server;
let origin;

function token(role) {
  return jwt.sign({ sub: role }, secret, { expiresIn: '1m' });
}

function query(value) {
  const result = {
    sort: jest.fn(() => result),
    limit: jest.fn(() => result),
    select: jest.fn(() => result),
    populate: jest.fn(() => result),
    lean: jest.fn(() => Promise.resolve(value)),
  };
  result.select = jest.fn(() => result);
  return result;
}

beforeAll(async () => {
  mocks.machineFindOne.mockReturnValue(query(testMachine));
  mocks.machineFindOneAndUpdate.mockResolvedValue(testMachine);
  mocks.storeAndProcess.mockResolvedValue('processed');
  mocks.storeRejected.mockResolvedValue(true);
  mocks.eventFind.mockReturnValue(query([]));
  mocks.retry.mockResolvedValue({ status: 'processed' });
  mocks.dismiss.mockResolvedValue(true);
  mocks.audit.mockResolvedValue({});
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  process.chdir(previousDirectory);
});

describe('attendance machine review route permissions', () => {
  it('allows Admin and HR to read reviews and retry a punch, but rejects employee access', async () => {
    for (const role of ['admin', 'hr']) {
      const review = await fetch(`${origin}/api/attendance-machines/review`, { headers: { Authorization: `Bearer ${token(role)}` } });
      expect(review.status).toBe(200);
      const retry = await fetch(`${origin}/api/attendance-machines/events/aaaaaaaaaaaaaaaaaaaaaaaa/retry`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token(role)}` },
      });
      expect(retry.status).toBe(200);
    }

    const employeeReview = await fetch(`${origin}/api/attendance-machines/review`, { headers: { Authorization: `Bearer ${token('employee')}` } });
    const employeeRetry = await fetch(`${origin}/api/attendance-machines/events/aaaaaaaaaaaaaaaaaaaaaaaa/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token('employee')}` },
    });
    expect(employeeReview.status).toBe(403);
    expect(employeeRetry.status).toBe(403);
    expect(mocks.retry).toHaveBeenCalledTimes(2);
  });

  it('mounts public handshake and ATTLOG endpoints before JSON parsing and keeps lastSeen handshake-only', async () => {
    const handshake = await fetch(`${origin}/iclock/cdata?SN=${testMachine.serialNumber}`);
    expect(handshake.status).toBe(200);
    expect(await handshake.text()).toBe('OK');
    expect(mocks.machineFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: testMachine._id, isActive: true },
      { $set: { lastSeenAt: expect.any(Date) } },
      { new: true },
    );

    const punch = await fetch(`${origin}/iclock/cdata?SN=${testMachine.serialNumber}&table=ATTLOG`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '1001\t2026-12-14 08:00:00\t0\t15\t0\t0',
    });
    expect(punch.status).toBe(200);
    expect(mocks.storeAndProcess).toHaveBeenCalledWith(expect.objectContaining({
      machine: testMachine,
      punch: expect.objectContaining({ deviceUserId: '1001', action: 'check-in' }),
    }));
    expect(mocks.machineFindOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('acks polling without running payload commands and enforces the raw body cap', async () => {
    const poll = await fetch(`${origin}/iclock/getrequest?SN=${testMachine.serialNumber}`);
    expect(poll.status).toBe(200);
    expect(await poll.text()).toBe('OK');
    const command = await fetch(`${origin}/iclock/devicecmd?SN=${testMachine.serialNumber}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'CMD=DELETE_USERS',
    });
    expect(command.status).toBe(200);
    expect(await command.text()).toBe('OK');
    expect(mocks.storeAndProcess).toHaveBeenCalledTimes(1);
    // Device payloads may only report results; they never queue commands.
    expect(mocks.recordCommandReplies).toHaveBeenCalledWith(testMachine, Buffer.from('CMD=DELETE_USERS'));
    expect(mocks.queueDeviceCommand).not.toHaveBeenCalled();

    const oversized = await fetch(`${origin}/iclock/cdata?SN=${testMachine.serialNumber}&table=ATTLOG`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'x'.repeat(65 * 1024),
    });
    expect(oversized.status).toBe(413);
  });
});
