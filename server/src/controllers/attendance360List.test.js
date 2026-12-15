import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  attendanceFind: jest.fn(),
  rawPunchFind: jest.fn(),
  shiftFind: jest.fn(),
  leaveRequestFind: jest.fn(),
  leavePolicyFindOne: jest.fn(),
  attendancePolicyFindOne: jest.fn(),
  resolveTimeZone: jest.fn(),
};

jest.unstable_mockModule('../models/Attendance.js', () => ({ default: { find: mocks.attendanceFind } }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: { find: mocks.rawPunchFind } }));
jest.unstable_mockModule('../models/ShiftAssignment.js', () => ({ default: { find: mocks.shiftFind } }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: { find: mocks.leaveRequestFind } }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: { findOne: mocks.leavePolicyFindOne } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.attendancePolicyFindOne } }));
jest.unstable_mockModule('../services/companyTimeZone.js', () => ({ resolveCompanyTimeZone: mocks.resolveTimeZone }));

const { attendanceList } = await import('./hrController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const chain = (value) => {
  const query = { select: jest.fn(() => query), populate: jest.fn(() => query), sort: jest.fn(() => query), limit: jest.fn(() => query), lean: jest.fn().mockResolvedValue(value) };
  return query;
};

describe('employee attendance detail', () => {
  const attendanceId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const machineId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const eventLocationId = 'cccccccccccccccccccccccc';
  const employeeId = 'dddddddddddddddddddddddd';
  const record = {
    _id: attendanceId,
    employee: { _id: employeeId, name: 'Employee', employeeId: '1001', department: 'Engineering', primaryWorkLocation: { _id: 'eeeeeeeeeeeeeeeeeeeeeeee', name: 'Primary office' } },
    date: '2026-03-01',
    checkIn: new Date('2026-03-01T03:45:00.000Z'),
    checkOut: new Date('2026-03-01T11:30:00.000Z'),
    method: 'device',
    checkInMethod: 'device',
    checkOutMethod: 'device',
    checkInLocation: { source: 'attendance-machine', machine: machineId, workLocation: eventLocationId },
    checkOutLocation: { source: 'attendance-machine', machine: machineId, workLocation: eventLocationId },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mocks.attendanceFind.mockReturnValue(chain([record]));
    mocks.rawPunchFind.mockReturnValue(chain([{ _id: 'raw-1', attendance: attendanceId, serialNumber: 'MACHINE-1', deviceUserId: '1001', deviceTime: record.checkIn, verifyType: 'face', rawLine: '1001\\t2026-03-01 08:45:00\\tface', machine: { _id: machineId, name: 'Terminal', serialNumber: 'MACHINE-1' } }]));
    mocks.shiftFind.mockReturnValue({ populate: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ employee: employeeId, effectiveFrom: '2026-01-01', effectiveTo: null, shift: { startTime: '09:00', endTime: '18:00', gracePeriodMinutes: 10 } }]) }) });
    mocks.leaveRequestFind.mockReturnValue(chain([]));
    mocks.leavePolicyFindOne.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ leaveTypes: [] }) }) });
    mocks.attendancePolicyFindOne.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ timeZone: 'Asia/Kolkata' }) }) });
    mocks.resolveTimeZone.mockReturnValue('Asia/Kolkata');
  });

  it('filters machine attendance and includes late, early, other-location and original-punch details', async () => {
    const res = response();
    await attendanceList({ query: { from: '2026-03-01', to: '2026-03-31', source: 'machine', machine: machineId, location: eventLocationId } }, res);
    const filter = mocks.attendanceFind.mock.calls[0][0];
    expect(filter.$and).toEqual(expect.arrayContaining([
      expect.objectContaining({ $or: expect.arrayContaining([expect.objectContaining({ 'checkInLocation.machine': machineId })]) }),
      expect.objectContaining({ $or: expect.arrayContaining([expect.objectContaining({ 'checkInLocation.workLocation': eventLocationId })]) }),
      expect.objectContaining({ $or: expect.arrayContaining([expect.objectContaining({ 'checkInLocation.source': 'attendance-machine' })]) }),
    ]));
    expect(res.json.mock.calls[0][0].items[0]).toMatchObject({
      source: 'machine',
      otherLocation: true,
      flags: { late: true, early: true, missingCheckIn: false, missingCheckOut: false },
      rawPunches: [expect.objectContaining({ rawLine: '1001\\t2026-03-01 08:45:00\\tface' })],
    });
  });

  it('rejects invalid location filters', async () => {
    const res = response();
    await attendanceList({ query: { location: 'invalid' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.attendanceFind).not.toHaveBeenCalled();
  });
});
