import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  machineFindOne: jest.fn(),
  machineFindOneAndUpdate: jest.fn(),
  storeAndProcessPunch: jest.fn(),
  storeRejectedPunch: jest.fn(),
  recordAudit: jest.fn(),
};

jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: {
  findOne: mocks.machineFindOne,
  findOneAndUpdate: mocks.machineFindOneAndUpdate,
} }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: {} }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.recordAudit }));
jest.unstable_mockModule('../services/zktecoPushService.js', () => ({
  storeAndProcessPunch: mocks.storeAndProcessPunch,
  storeRejectedPunch: mocks.storeRejectedPunch,
  retryStoredPunch: jest.fn(),
  dismissStoredPunch: jest.fn(),
}));

const { deviceCommand, handshake, receiveAttlog } = await import('./iclockController.js');

function query(value) {
  const result = {
    populate: jest.fn(() => result),
    lean: jest.fn(() => Promise.resolve(value)),
  };
  return result;
}

function response() {
  const res = {
    status: jest.fn(),
    type: jest.fn(),
    send: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.type.mockReturnValue(res);
  return res;
}

const machine = {
  _id: 'machine-1',
  serialNumber: 'JYK8250300141',
  isActive: true,
  timeZone: 'Asia/Kolkata',
  workLocation: { _id: 'location-1', type: 'office', isActive: true },
};

beforeEach(() => {
  jest.clearAllMocks();
  mocks.machineFindOne.mockReturnValue(query(machine));
  mocks.machineFindOneAndUpdate.mockResolvedValue(machine);
  mocks.storeAndProcessPunch.mockResolvedValue('processed');
  mocks.storeRejectedPunch.mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('public ZKTeco iClock receiver', () => {
  it('updates lastSeenAt only after a registered active serial handshake', async () => {
    const res = response();
    await handshake({ query: { SN: 'jyk8250300141' }, ip: '127.0.0.1' }, res);
    expect(mocks.machineFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: machine._id, isActive: true },
      { $set: { lastSeenAt: expect.any(Date) } },
      { new: true },
    );
    expect(res.send).toHaveBeenCalledWith('OK');
  });

  it('rejects unknown and inactive serials while logging no body or payload', async () => {
    const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.machineFindOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query({ ...machine, isActive: false }));
    for (const serial of ['UNKNOWN-1', machine.serialNumber]) {
      const res = response();
      await handshake({ query: { SN: serial }, ip: '127.0.0.1', body: 'SECRET_PAYLOAD' }, res);
      expect(res.status).toHaveBeenCalledWith(403);
    }
    expect(mocks.machineFindOneAndUpdate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.flat().join(' ')).not.toContain('SECRET_PAYLOAD');
  });

  it('processes a late-ordered batch in device timestamp order', async () => {
    const body = [
      '1001\t2026-12-13 17:00:00\t1\t2\t0\t0',
      '1001\t2026-12-13 08:00:00\t0\t15\t0\t0',
    ].join('\r\n');
    const res = response();
    await receiveAttlog({
      query: { SN: machine.serialNumber, table: 'ATTLOG' },
      ip: '127.0.0.1',
      body: Buffer.from(body),
    }, res);
    expect(mocks.storeAndProcessPunch.mock.calls.map(([input]) => input.punch.deviceTime.toISOString())).toEqual([
      '2026-12-13T02:30:00.000Z',
      '2026-12-13T11:30:00.000Z',
    ]);
    expect(res.send).toHaveBeenCalledWith('OK');
    expect(mocks.machineFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('persists invalid but identifiable lines as rejected review events', async () => {
    const res = response();
    await receiveAttlog({
      query: { SN: machine.serialNumber, table: 'ATTLOG' },
      ip: '127.0.0.1',
      body: Buffer.from('1001\t2026-12-14 08:00:00\tinvalid\t15\t0\t0'),
    }, res);
    expect(mocks.storeRejectedPunch).toHaveBeenCalledWith(expect.objectContaining({
      machine,
      punch: expect.objectContaining({ deviceUserId: '1001', reason: 'Punch status must be a numeric code.' }),
    }));
    expect(mocks.storeAndProcessPunch).not.toHaveBeenCalled();
    expect(res.send).toHaveBeenCalledWith('OK');
  });

  it('ignores a duplicate result and rejects unsupported request fields', async () => {
    mocks.storeAndProcessPunch.mockResolvedValueOnce('duplicate');
    const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const res = response();
    await receiveAttlog({
      query: { SN: machine.serialNumber, table: 'ATTLOG' },
      ip: '127.0.0.1',
      body: Buffer.from('1001\t2026-12-14 08:00:00\t0\t15'),
    }, res);
    expect(mocks.storeAndProcessPunch).toHaveBeenCalledTimes(1);
    expect(res.send).toHaveBeenCalledWith('OK');
    const invalid = response();
    await handshake({ query: { SN: machine.serialNumber, unvalidated: 'x'.repeat(129) }, ip: '127.0.0.1' }, invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    expect(log).toHaveBeenCalled();
  });

  it('never executes or echoes device command payloads', async () => {
    const res = response();
    await deviceCommand({
      query: { SN: machine.serialNumber },
      ip: '127.0.0.1',
      body: Buffer.from('CMD=DELETE_USERS'),
    }, res);
    expect(res.send).toHaveBeenCalledWith('OK');
    expect(res.send).not.toHaveBeenCalledWith('CMD=DELETE_USERS');
    expect(mocks.storeAndProcessPunch).not.toHaveBeenCalled();
  });
});
