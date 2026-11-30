import { describe, expect, test } from '@jest/globals';
import { calculatePayroll } from './payrollService.js';

const settings = {
  standardDailyHours: 8,
  workingDaysMode: 'fixed',
  fixedWorkingDays: 26,
  weeklyOffDays: [0],
  overtimeEnabled: true,
  overtimeMultiplier: 1.5,
  overtimeMinMinutesPerDay: 30,
  maxOvertimeHoursPerMonth: 60,
  halfDayDeductionFactor: 0.5,
};
const structure = { basic: 30000, hra: 12000, allowances: [{ name: 'Allowance', amount: 3000 }], deductions: [] };

function novemberAttendance() {
  const rows = [];
  for (let day = 1; day <= 30; day++) {
    const date = `2026-11-${String(day).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(2026, 10, day)).getUTCDay();
    if (weekday === 0) continue;
    rows.push({ date, status: 'present', checkIn: new Date(`${date}T03:00:00.000Z`), checkOut: new Date(`${date}T11:00:00.000Z`), workingHours: 8 });
  }
  rows.find((row) => row.date === '2026-11-02').workingHours = 18;
  rows.find((row) => row.date === '2026-11-03').status = 'absent';
  rows.find((row) => row.date === '2026-11-04').status = 'absent';
  rows.find((row) => row.date === '2026-11-05').status = 'half-day';
  return rows;
}

describe('calculatePayroll money precision', () => {
  test('matches worked example using unrounded rates and one final paise rounding', () => {
    const result = calculatePayroll({
      month: '2026-11',
      structure: {
        basic: 30000,
        hra: 12000,
        allowances: [{ name: 'Allowance', amount: 3000 }],
        deductions: [{ name: 'PF', amount: 1800 }, { name: 'PT', amount: 200 }],
      },
      attendance: novemberAttendance().filter((row) => !['2026-11-03', '2026-11-04'].includes(row.date)),
      settings,
    });

    expect(result.gross).toBe(45000);
    expect(result._paise.lop).toBe(432692);
    expect(result.overtimePay).toBe(2163.46);
    expect(result.net).toBe(40836.54);
  });

  test('counts records explicitly marked absent as absent days', () => {
    const result = calculatePayroll({ month: '2026-11', structure, attendance: novemberAttendance(), settings });
    expect(result.attendanceSummary.absentDays).toBe(2);
  });
});

function calculate(attendance = novemberAttendance(), overrides = {}) {
  return calculatePayroll({ month: '2026-11', structure, attendance, settings: { ...settings }, ...overrides });
}

describe('calculatePayroll attendance and overtime rules', () => {
  test('ignores overtime below the daily threshold and counts exactly the threshold', () => {
    const attendance = novemberAttendance();
    attendance.find((row) => row.date === '2026-11-02').workingHours = 8 + 20 / 60;
    attendance.find((row) => row.date === '2026-11-03').workingHours = 8.5;
    const result = calculate(attendance);
    expect(result.overtimeHours).toBe(0.5);
  });

  test('caps monthly overtime and pays no overtime when disabled', () => {
    const attendance = novemberAttendance();
    attendance.slice(0, 8).forEach((row) => { row.workingHours = 18; });
    const capped = calculate(attendance);
    expect(capped.overtimeHours).toBe(60);
    const disabled = calculate(attendance, { settings: { ...settings, overtimeEnabled: false } });
    expect(disabled.overtimeHours).toBe(0);
    expect(disabled.overtimePay).toBe(0);
  });

  test('ignores overtime on a record with a missing check-out and warns', () => {
    const attendance = novemberAttendance();
    const row = attendance.find((item) => item.date === '2026-11-02');
    row.workingHours = 18;
    row.checkOut = undefined;
    const result = calculate(attendance);
    expect(result.overtimeHours).toBe(0);
    expect(result.warnings).toContain('Missing check-out on 2026-11-02; overtime ignored');
  });

  test('does not count weekly offs as absent or overtime days', () => {
    const attendance = novemberAttendance();
    attendance.push({ date: '2026-11-01', status: 'present', checkIn: new Date(), checkOut: new Date(), workingHours: 18 });
    const withOffRecord = calculate(attendance);
    const withoutOffRecord = calculate(novemberAttendance());
    expect(withOffRecord.attendanceSummary.absentDays).toBe(withoutOffRecord.attendanceSummary.absentDays);
    expect(withOffRecord.overtimeHours).toBe(withoutOffRecord.overtimeHours);
  });

  test('pro-rates a mid-month joiner and skips inactive employees or missing structures', () => {
    const attendance = novemberAttendance();
    const joined = calculate(attendance, { joiningDate: '2026-11-16T00:00:00+05:30' });
    expect(joined.gross).toBe(23400);
    expect(calculate(attendance, { isActive: false })).toMatchObject({ skipped: true, reason: 'Employee is inactive' });
    expect(calculatePayroll({ month: '2026-11', structure: null, settings })).toMatchObject({ skipped: true });
  });

  test('clamps a negative net to zero with a warning', () => {
    const result = calculate([], { structure: { basic: 1, hra: 0, allowances: [], deductions: [{ name: 'Deduction', amount: 100 }] } });
    expect(result.net).toBe(0);
    expect(Number.isNaN(result.net)).toBe(false);
    expect(result.warnings).toContain('Net pay was below zero and has been clamped to zero');
  });

  test.each([
    ['2023-02', 28], ['2024-02', 29], ['2026-04', 30], ['2026-11', 30], ['2026-12', 31],
  ])('uses calendar boundaries for %s', (month, days) => {
    const result = calculatePayroll({ month, structure, attendance: [], settings });
    const sundays = Array.from({ length: days }, (_, index) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, index + 1)).getUTCDay()).filter((day) => day === 0).length;
    expect(result.attendanceSummary.absentDays).toBe(days - sundays);
  });

  test('uses the stored Asia/Kolkata business date for attendance near midnight', () => {
    const attendance = [
      { date: '2026-11-02', status: 'present', checkIn: new Date('2026-11-01T18:25:00Z'), checkOut: new Date('2026-11-02T03:00:00Z'), workingHours: 8, method: 'face' },
      { date: '2026-11-03', status: 'present', checkIn: new Date('2026-11-02T18:35:00Z'), checkOut: new Date('2026-11-03T03:00:00Z'), workingHours: 8, method: 'manual' },
    ];
    const result = calculate(attendance);
    expect(result.attendanceSummary.presentDays).toBe(2);
    expect(result.attendanceSummary.absentDays).toBe(23);
  });

  test('sums fractional currency components without sub-paise drift', () => {
    const result = calculate(novemberAttendance(), { structure: { basic: 0.1, hra: 0.2, allowances: [], deductions: [] } });
    expect(result.gross).toBe(0.3);
  });
});
