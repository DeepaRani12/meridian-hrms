import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  machineFindOne: jest.fn(),
  machineUpdateOne: jest.fn(),
  mappingFindOne: jest.fn(),
  eventCreate: jest.fn(),
  eventFindOne: jest.fn(),
  eventUpdateOne: jest.fn(),
  recordAttendancePunch: jest.fn(),
};

jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: { findOne: mocks.machineFindOne, updateOne: mocks.machineUpdateOne } }));
jest.unstable_mockModule('../models/AttendanceMachineMapping.js', () => ({ default: { findOne: mocks.mappingFindOne } }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: { create: mocks.eventCreate, findOne: mocks.eventFindOne, updateOne: mocks.eventUpdateOne } }));
jest.unstable_mockModule('./attendanceService.js', () => ({ recordAttendancePunch: mocks.recordAttendancePunch }));

const { dismissStoredPunch, retryStoredPunch, storeAndProcessPunch } = await import('./zktecoPushService.js');

function query(value) {
  const result = {
    populate: jest.fn(() => result),
    lean: jest.fn(() => Promise.resolve(value)),
  };
  return result;
}

const machine = {
  _id: 'machine-1',
  serialNumber: 'JYK8250300141',
  timeZone: 'Asia/Kolkata',
  workLocation: { _id: 'location-1', type: 'office', isActive: true },
};
const punch = {
  deviceUserId: '1001',
  deviceTime: new Date('2026-12-14T02:30:00.000Z'),
  localDate: '2026-12-14',
  action: 'check-in',
  verifyType: 'face',
  rawLine: '1001\t2026-12-14 08:00:00\t0\t15\t0\t0',
};

beforeEach(() => {
  jest.clearAllMocks();
  mocks.eventCreate.mockImplementation(async (event) => ({ _id: 'event-1', ...event }));
  mocks.eventUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mocks.machineUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mocks.mappingFindOne.mockReturnValue(query({ employee: { _id: 'employee-1', isActive: true, role: 'employee' }, attendanceMode: 'office_machine' }));
  mocks.recordAttendancePunch.mockResolvedValue({ attendance: { _id: 'attendance-1' } });
});

describe('ZKTeco push event processing', () => {
  it('creates shared-path device attendance with device time, timezone and registered location', async () => {
    const result = await storeAndProcessPunch({ machine, punch, serverTime: new Date('2026-12-14T02:31:00.000Z') });
    expect(result).toBe('processed');
    expect(mocks.recordAttendancePunch).toHaveBeenCalledWith(expect.objectContaining({
      employee: 'employee-1',
      date: '2026-12-14',
      action: 'check-in',
      method: 'device',
      now: punch.deviceTime,
      location: expect.objectContaining({ source: 'attendance-machine', workLocation: 'location-1', timeZone: 'Asia/Kolkata' }),
    }));
    expect(mocks.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ rawLine: punch.rawLine, status: 'error' }));
    expect(mocks.eventUpdateOne).toHaveBeenCalledWith({ _id: 'event-1' }, { $set: expect.objectContaining({ status: 'processed', attendance: 'attendance-1' }) });
  });

  it('stores unmapped punches for review without creating attendance', async () => {
    mocks.mappingFindOne.mockReturnValue(query(null));
    const result = await storeAndProcessPunch({ machine, punch });
    expect(result).toBe('unmapped');
    expect(mocks.eventUpdateOne).toHaveBeenCalledWith({ _id: 'event-1' }, { $set: expect.objectContaining({
      status: 'unmapped',
      reason: 'No active employee mapping exists for this device user ID.',
    }) });
    expect(mocks.recordAttendancePunch).not.toHaveBeenCalled();
  });

  it('ignores a duplicate composite key and never calls the attendance writer twice', async () => {
    mocks.eventCreate.mockRejectedValue({ code: 11000 });
    expect(await storeAndProcessPunch({ machine, punch })).toBe('duplicate');
    expect(mocks.recordAttendancePunch).not.toHaveBeenCalled();
    expect(mocks.eventUpdateOne).toHaveBeenCalledWith(
      { serialNumber: machine.serialNumber, deviceUserId: punch.deviceUserId, deviceTime: punch.deviceTime, status: 'processed' },
      { $set: { status: 'duplicate', reason: 'Repeated device delivery ignored; original attendance link retained.' } },
    );
  });

  it('flags drift over five minutes and marks PIN punches lower confidence', async () => {
    const pinPunch = { ...punch, verifyType: 'pin' };
    await storeAndProcessPunch({ machine, punch: pinPunch, serverTime: new Date('2026-12-14T02:35:01.000Z') });
    expect(mocks.eventCreate).toHaveBeenCalledWith(expect.objectContaining({
      clockDrift: true,
      clockDriftMs: 301_000,
      lowConfidence: true,
    }));
  });

  it('retries a previously unmapped record after an employee mapping is added', async () => {
    mocks.eventFindOne.mockReturnValue(query({
      _id: 'event-1',
      machine: 'machine-1',
      deviceUserId: '1001',
      deviceTime: punch.deviceTime,
      verifyType: 'face',
      rawLine: punch.rawLine,
    }));
    mocks.machineFindOne.mockReturnValue(query(machine));

    expect(await retryStoredPunch('event-1')).toEqual({ status: 'processed' });
    expect(mocks.recordAttendancePunch).toHaveBeenCalledWith(expect.objectContaining({ employee: 'employee-1', method: 'device' }));
  });

  it('dismisses only an active review record', async () => {
    expect(await dismissStoredPunch('event-1', 'hr-1')).toBe(true);
    expect(mocks.eventUpdateOne).toHaveBeenCalledWith(
      { _id: 'event-1', status: { $in: ['unmapped', 'rejected', 'error'] }, dismissedAt: null },
      { $set: { dismissedAt: expect.any(Date), dismissedBy: 'hr-1' } },
    );
  });
});
