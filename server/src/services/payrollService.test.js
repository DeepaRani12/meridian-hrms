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
  missingAttendanceTreatment: 'unpaid',
  deductionsProration: 'full_month',
  isConfigured: true,
  currency: 'INR',
};
const structure = { basic: 30000, hra: 12000, professionalTax: 200, overtimeRatePerHour: 200, allowances: [{ name: 'Allowance', amount: 3000 }], deductions: [] };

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
        professionalTax: 200,
        overtimeRatePerHour: 200,
        deductions: [{ name: 'PF', amount: 1800 }],
      },
      attendance: novemberAttendance().filter((row) => !['2026-11-03', '2026-11-04'].includes(row.date)),
      settings,
      approvedOvertimeMinutes: 600,
    });

    expect(result.gross).toBe(47000);
    // Exact 2.5 / 26 proration is rounded once to currency paise.
    expect(result._paise.lop).toBe(432692);
    expect(result.overtimePay).toBe(2000);
    expect(result.net).toBe(40673.08);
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
  test('requires explicit policy and salary values instead of inventing defaults', () => {
    expect(calculatePayroll({ month: '2026-11', structure: { basic: 30000, hra: 0, allowances: [], deductions: [] }, settings })).toMatchObject({ skipped: true, reason: 'Professional tax must be explicitly configured, including an intentional zero' });
    expect(calculatePayroll({ month: '2026-11', structure: { ...structure, overtimeRatePerHour: undefined }, settings })).toMatchObject({ skipped: true, reason: 'Overtime rate must be explicitly configured, including an intentional zero' });
    expect(calculatePayroll({ month: '2026-11', structure, settings: { ...settings, isConfigured: false } })).toMatchObject({ skipped: true, reason: 'Payroll policy is not configured' });
  });

  test('blocks missing attendance inputs when policy requires reconciliation and counts approved paid leave', () => {
    const missing = calculatePayroll({ month: '2026-11', structure, attendance: [], settings: { ...settings, missingAttendanceTreatment: 'block' } });
    expect(missing.incomplete).toBe(true);
    expect(missing.incompleteDates.length).toBeGreaterThan(0);
    const leave = calculatePayroll({ month: '2026-11', structure, attendance: novemberAttendance(), settings, approvedLeave: [{ startDate: '2026-11-03', endDate: '2026-11-03', isPaid: true }] });
    expect(leave.attendanceSummary.paidLeaveDays).toBe(1);
    expect(leave.attendanceSummary.absentDays).toBe(1);
  });

  test('applies half-day paid and unpaid leave once and excludes calendar holidays', () => {
    const attendance = [
      { date: '2026-11-02', status: 'present', checkIn: new Date('2026-11-02T03:00:00Z'), checkOut: new Date('2026-11-02T11:00:00Z'), workingHours: 8 },
      { date: '2026-11-03', status: 'absent' },
    ];
    const result = calculatePayroll({
      month: '2026-11', structure, attendance, settings,
      nonWorkingDates: ['2026-11-04'],
      approvedLeave: [
        { isPaid: true, dateBreakdown: [{ date: '2026-11-02', fraction: 0.5 }] },
        { isPaid: false, dateBreakdown: [{ date: '2026-11-03', fraction: 0.5 }] },
      ],
    });
    expect(result.attendanceSummary.paidLeaveDays).toBe(0.5);
    expect(result.attendanceSummary.unpaidLeaveDays).toBe(0.5);
    expect(result.attendanceSummary.presentDays).toBe(0.5);
    expect(result.attendanceSummary.absentDays).toBe(22.5);
    expect(result.attendanceSummary.eligibleWorkingDays).toBe(24);
    expect(result.warnings).toContain('Attendance overlaps approved leave on 2026-11-02; payroll applied the approved leave fraction once');
  });

  test('counts only the manager-approved overtime minutes supplied to payroll', () => {
    const attendance = novemberAttendance();
    attendance.find((row) => row.date === '2026-11-02').workingHours = 18;
    const unapproved = calculate(attendance);
    const result = calculate(attendance, { approvedOvertimeMinutes: 30 });
    expect(unapproved.overtimeHours).toBe(0);
    expect(result.overtimeHours).toBe(0.5);
  });

  test('caps monthly overtime and pays no overtime when disabled', () => {
    const attendance = novemberAttendance();
    attendance.slice(0, 8).forEach((row) => { row.workingHours = 18; });
    const capped = calculate(attendance, { approvedOvertimeMinutes: 90 * 60 });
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
    expect(result.warnings).toContain('Incomplete attendance punches on 2026-11-02; payroll needs reconciliation');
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
    const result = calculate([], { structure: { basic: 1, hra: 0, professionalTax: 0, overtimeRatePerHour: 0, allowances: [], deductions: [{ name: 'Deduction', amount: 100 }] } });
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
    const result = calculate(novemberAttendance(), { structure: { basic: 0.1, hra: 0.2, professionalTax: 0, overtimeRatePerHour: 0, allowances: [], deductions: [] } });
    expect(result.gross).toBe(0.3);
  });
});

function calculateLopExample({ gross = 104000, lopDays, denominator = 26, halfDayDeductionFactor = 0.5 }) {
  const dates = novemberAttendance().map((item) => ({ ...item, status: 'present', workingHours: 8 }));
  const wholeDays = Math.floor(lopDays);
  for (let index = 0; index < wholeDays; index += 1) dates[index].status = 'absent';
  const fraction = lopDays - wholeDays;
  const approvedLeave = fraction > 0 ? [{ isPaid: false, dateBreakdown: [{ date: dates[wholeDays].date, fraction }] }] : [];
  const result = calculatePayroll({
    month: '2026-11',
    structure: { basic: gross, hra: 0, professionalTax: 0, overtimeRatePerHour: 0, allowances: [], deductions: [] },
    attendance: dates,
    settings: { ...settings, fixedWorkingDays: denominator, halfDayDeductionFactor },
    approvedLeave,
  });
  return result;
}

describe('LOP currency precision and reconciliation', () => {
  test('calculates ₹104,000 divided by 26 for one LOP day exactly', () => {
    const result = calculateLopExample({ lopDays: 1 });
    expect(result._paise.lop).toBe(400000);
    expect(result.deductions.find((item) => item.name === 'Loss of pay').amount).toBe(4000);
    expect(result.net).toBe(100000);
  });

  test('supports fractional LOP days without an intermediate six-decimal ratio', () => {
    const result = calculateLopExample({ lopDays: 0.25 });
    expect(result._paise.lop).toBe(100000);
    expect(result.deductions.find((item) => item.name === 'Loss of pay').amount).toBe(1000);
    expect(result.net).toBe(103000);
  });

  test('applies the configured half-day LOP factor', () => {
    const attendance = novemberAttendance().map((item) => ({ ...item, status: 'present', workingHours: 8 }));
    attendance[0].status = 'half-day';
    const result = calculatePayroll({ month: '2026-11', structure: { basic: 104000, hra: 0, professionalTax: 0, overtimeRatePerHour: 0, allowances: [], deductions: [] }, attendance, settings: { ...settings, fixedWorkingDays: 26, halfDayDeductionFactor: 0.5 } });
    expect(result._paise.lop).toBe(200000);
    expect(result.net).toBe(102000);
  });

  test('calculates multiple LOP days from the full salary and denominator', () => {
    const result = calculateLopExample({ lopDays: 3 });
    expect(result._paise.lop).toBe(1200000);
    expect(result.net).toBe(92000);
  });

  test('uses a different configured denominator exactly', () => {
    const result = calculateLopExample({ lopDays: 1, denominator: 30 });
    expect(result._paise.lop).toBe(346667);
    expect(result.deductions.find((item) => item.name === 'Loss of pay').amount).toBe(3466.67);
  });

  test('rounds once at the paise boundary using half-up rounding', () => {
    const result = calculateLopExample({ gross: 0.05, lopDays: 1, denominator: 2 });
    expect(result._paise.lop).toBe(3);
    expect(result.net).toBe(0.02);
  });

  test.each([
    { gross: 104000, lopDays: 1, denominator: 26 },
    { gross: 104000, lopDays: 0.25, denominator: 26 },
    { gross: 104000, lopDays: 1, denominator: 30 },
    { gross: 0.05, lopDays: 1, denominator: 2 },
  ])('reconciles rounded earnings, deductions and net pay for $lopDays LOP day(s)', ({ gross, lopDays, denominator }) => {
    const result = calculateLopExample({ gross, lopDays, denominator });
    const earningsPaise = result.earnings.reduce((sum, part) => sum + Math.round(part.amount * 100), 0);
    const deductionsPaise = result.deductions.reduce((sum, part) => sum + Math.round(part.amount * 100), 0);
    expect(result._paise.gross).toBe(earningsPaise);
    expect(result._paise.totalDeductions).toBe(deductionsPaise);
    expect(result._paise.net).toBe(Math.max(0, earningsPaise - deductionsPaise));
  });
});
