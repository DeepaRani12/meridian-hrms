const paise = (amount) => Math.round(Number(amount || 0) * 100);
const rupees = (amount) => amount / 100;
const HALF_FACTOR_SCALE = 10000;

function roundRatio(numerator, denominator) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  return Number((n + d / 2n) / d);
}

function monthDay(date, timeZone = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function calculatePayroll({ month, structure, attendance = [], settings, joiningDate, isActive = true }) {
  if (!isActive) return { skipped: true, reason: 'Employee is inactive' };
  if (!structure) return { skipped: true, reason: 'No salary structure is effective for this month' };
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const weeklyOffs = new Set(settings.weeklyOffDays || [0]);
  const businessDays = Array.from({ length: daysInMonth }, (_, index) => {
    const day = new Date(Date.UTC(year, mon - 1, index + 1));
    return { day, date: `${year}-${String(mon).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`, weekday: day.getUTCDay() };
  }).filter(({ weekday }) => !weeklyOffs.has(weekday));
  const joined = joiningDate ? monthDay(new Date(joiningDate)) : null;
  const eligibleDays = businessDays.filter(({ date }) => !joined || date >= joined);
  const attendanceByDate = new Map(attendance.map((item) => [item.date, item]));
  const warnings = [];
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let overtimeMinutes = 0;
  for (const { date } of eligibleDays) {
    const item = attendanceByDate.get(date);
    if (!item) { absentDays++; continue; }
    if (item.status === 'half-day') halfDays++;
    else if (item.status === 'absent') absentDays++;
    else if (item.status === 'present') presentDays++;
    if (!item.checkIn || !item.checkOut) {
      if (item.checkIn && !item.checkOut) warnings.push(`Missing check-out on ${date}; overtime ignored`);
      continue;
    }
    const hours = Math.max(0, Number(item.workingHours || 0));
    const minutes = Math.max(0, Math.round((hours - settings.standardDailyHours) * 60));
    if (settings.overtimeEnabled && minutes >= settings.overtimeMinMinutesPerDay) overtimeMinutes += minutes;
  }
  const workingDays = settings.workingDaysMode === 'fixed' ? settings.fixedWorkingDays : businessDays.length;
  const basic = paise(structure.basic);
  const hra = paise(structure.hra);
  const allowancePaise = (structure.allowances || []).reduce((sum, part) => sum + paise(part.amount), 0);
  const fixedDeductions = (structure.deductions || []).reduce((sum, part) => sum + paise(part.amount), 0);
  const gross = basic + hra + allowancePaise;
  const proratedGross = roundRatio(gross * eligibleDays.length, Math.max(1, businessDays.length));
  const halfFactor = Math.round(settings.halfDayDeductionFactor * HALF_FACTOR_SCALE);
  const lopUnits = absentDays * HALF_FACTOR_SCALE + halfDays * halfFactor;
  const lop = roundRatio(gross * lopUnits, Math.max(1, workingDays) * HALF_FACTOR_SCALE);
  const cappedMinutes = Math.min(overtimeMinutes, settings.maxOvertimeHoursPerMonth * 60);
  const multiplier = Math.round(settings.overtimeMultiplier * HALF_FACTOR_SCALE);
  const overtimePay = roundRatio(
    cappedMinutes * basic * multiplier,
    60 * Math.max(1, workingDays) * settings.standardDailyHours * HALF_FACTOR_SCALE,
  );
  const netBeforeClamp = proratedGross - lop + overtimePay - fixedDeductions;
  if (netBeforeClamp < 0) warnings.push('Net pay was below zero and has been clamped to zero');
  return {
    skipped: false,
    attendanceSummary: { presentDays, halfDays, absentDays, workingDays: eligibleDays.length },
    earnings: [{ name: 'Basic', amount: rupees(basic) }, { name: 'HRA', amount: rupees(hra) }, ...(structure.allowances || [])],
    deductions: [...(structure.deductions || []), { name: 'Loss of pay', amount: rupees(lop) }],
    overtimeHours: cappedMinutes / 60,
    overtimePay: rupees(overtimePay),
    gross: rupees(proratedGross),
    net: rupees(Math.max(0, netBeforeClamp)),
    warnings,
    _paise: { gross: proratedGross, lop, fixedDeductions, overtimePay },
  };
}

export { paise };
