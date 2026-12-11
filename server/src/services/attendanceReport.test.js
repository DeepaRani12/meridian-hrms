import { describe, expect, test } from '@jest/globals';
import { buildAttendanceReportRows } from './attendanceReport.js';

describe('attendance report calculations', () => {
  test('excludes approved leave and holidays, counts half days, lateness and approved overtime', () => {
    const user = { _id: 'user-1', name: 'Test Employee', employeeId: 'E-1', role: 'employee', department: 'Ops' };
    const result = buildAttendanceReportRows({
      users: [user], from: '2026-06-01', to: '2026-06-03', weeklyOffDays: [0], trendEmployeeIds: ['user-1'], timeZone: 'UTC',
      holidays: [{ date: '2026-06-03', departments: [] }],
      assignments: [{ employee: 'user-1', effectiveFrom: '2026-01-01', effectiveTo: null, shift: { workDays: [1, 2, 3], startTime: '09:00', gracePeriodMinutes: 10 } }],
      attendance: [
        { employee: 'user-1', date: '2026-06-01', status: 'present', checkIn: '2026-06-01T09:20:00.000Z' },
        { employee: 'user-1', date: '2026-06-02', status: 'half-day', checkIn: '2026-06-02T08:55:00.000Z' },
      ],
      leaveRequests: [{ employee: 'user-1', status: 'approved', dateBreakdown: [{ date: '2026-06-02', fraction: 0.5 }] }],
      overtimeRequests: [{ employee: 'user-1', status: 'approved', date: '2026-06-01', hours: 2 }],
    });
    expect(result.rows[0]).toMatchObject({ present: 1.5, absent: 0, late: 1, leave: 0.5, overtimeHours: 2, scheduledDays: 1.5, attendancePercent: 100 });
    expect(result.daily).toHaveLength(3);
    expect(result.daily[2]).toMatchObject({ scheduledDays: 0, present: 0, absent: 0 });
    expect(result.employeeDaily[0].daily[0]).toMatchObject({ date: '2026-06-01', late: 1, overtimeHours: 2, attendancePercent: 100 });
  });
});
