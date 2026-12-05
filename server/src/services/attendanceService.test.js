import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const attendance = {
  findOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
};
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: attendance }));
const { recordAttendancePunch } = await import('./attendanceService.js');

describe('shared attendance punch persistence', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates a face check-in with per-punch method and location', async () => {
    const now = new Date('2026-12-01T04:00:00.000Z');
    attendance.findOne.mockResolvedValue(null);
    attendance.create.mockResolvedValue({ id: 'att-1', checkIn: now });
    const result = await recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-in', method: 'face', now, location: { type: 'office' } });
    expect(attendance.create).toHaveBeenCalledWith(expect.objectContaining({ employee: 'employee-1', date: '2026-12-01', checkIn: now, method: 'face', checkInMethod: 'face', checkInLocation: { type: 'office' } }));
    expect(result.action).toBe('check-in');
  });

  it('updates check-out independently so a different method can be used', async () => {
    const checkIn = new Date('2026-12-01T02:00:00.000Z');
    const now = new Date('2026-12-01T10:00:00.000Z');
    attendance.findOne.mockResolvedValue({ id: 'att-1', checkIn, checkOut: null });
    attendance.findOneAndUpdate.mockResolvedValue({ id: 'att-1', checkOut: now });
    await recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-out', method: 'device', now, credential: 'credential-1' });
    expect(attendance.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'att-1', employee: 'employee-1', date: '2026-12-01' }),
      { $set: expect.objectContaining({ checkOut: now, checkOutMethod: 'device', checkOutCredential: 'credential-1' }) },
      expect.objectContaining({ new: true, runValidators: true }),
    );
  });

  it('rejects duplicate and wrong-state punches', async () => {
    attendance.findOne.mockResolvedValue({ id: 'att-1', checkIn: new Date('2026-12-01T02:00:00Z'), checkOut: null });
    await expect(recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-in', method: 'face', now: new Date('2026-12-01T10:00:00Z') })).rejects.toMatchObject({ status: 409 });
    attendance.findOne.mockResolvedValue({ id: 'att-1', checkIn: new Date('2026-12-01T02:00:00Z'), checkOut: new Date('2026-12-01T10:00:00Z') });
    await expect(recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-out', method: 'face', now: new Date('2026-12-01T11:00:00Z') })).rejects.toMatchObject({ status: 409 });
  });

  it('rejects concurrent duplicate check-ins using the database unique index', async () => {
    attendance.findOne.mockResolvedValue(null);
    attendance.create.mockImplementationOnce(async () => ({ id: 'first' })).mockImplementationOnce(async () => { throw Object.assign(new Error('duplicate'), { code: 11000 }); });
    const punch = () => recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-in', method: 'face', now: new Date('2026-12-01T04:00:00Z') });
    const results = await Promise.allSettled([punch(), punch()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
  });

  it('rejects simultaneous check-outs when the conditional update loses the race', async () => {
    attendance.findOne.mockResolvedValue({ id: 'att-1', checkIn: new Date('2026-12-01T02:00:00Z'), checkOut: null });
    attendance.findOneAndUpdate.mockResolvedValueOnce({ id: 'att-1' }).mockResolvedValueOnce(null);
    const punch = () => recordAttendancePunch({ employee: 'employee-1', date: '2026-12-01', action: 'check-out', method: 'face', now: new Date('2026-12-01T10:00:00Z') });
    const results = await Promise.allSettled([punch(), punch()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });
});
