const paise = (amount) => Math.round(Number(amount || 0) * 100);
const rupees = (amount) => amount / 100;

function roundRatio(numerator, denominator) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  return Number((n + d / 2n) / d);
}

function gcd(left, right) {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

function rational(numerator, denominator = 1n) {
  let n = BigInt(numerator);
  let d = BigInt(denominator);
  if (d < 0n) { n = -n; d = -d; }
  const divisor = gcd(n, d);
  return { n: n / divisor, d: d / divisor };
}

function decimalRational(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) throw new TypeError('Payroll fraction must be finite');
  const match = String(numeric).match(/^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  if (!match) throw new TypeError('Payroll fraction is invalid');
  const sign = match[1] === '-' ? -1n : 1n;
  let numerator = BigInt(`${match[2]}${match[3] || ''}`) * sign;
  const scale = (match[3] || '').length - Number(match[4] || 0);
  let denominator = 1n;
  if (scale > 0) denominator = 10n ** BigInt(scale);
  else if (scale < 0) numerator *= 10n ** BigInt(-scale);
  return rational(numerator, denominator);
}

function addRational(left, right) {
  return rational(left.n * right.d + right.n * left.d, left.d * right.d);
}

function proratePaise(amountPaise, fraction) {
  return roundRatio(BigInt(amountPaise) * fraction.n, fraction.d);
}

function monthDay(date, timeZone = 'UTC') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function calculatePayroll({ month, structure, attendance = [], settings, joiningDate, isActive = true, timeZone = 'UTC', approvedLeave = [], approvedOvertimeMinutes = 0, nonWorkingDates = [] }) {
  if (!isActive) return { skipped: true, reason: 'Employee is inactive' };
  if (!structure) return { skipped: true, reason: 'No salary structure is effective for this month' };
  if (!Number.isFinite(Number(structure.professionalTax))) return { skipped: true, reason: 'Professional tax must be explicitly configured, including an intentional zero' };
  if (!Number.isFinite(Number(structure.overtimeRatePerHour))) return { skipped: true, reason: 'Overtime rate must be explicitly configured, including an intentional zero' };
  if (!settings?.isConfigured) return { skipped: true, reason: 'Payroll policy is not configured' };
  if (!['block', 'unpaid'].includes(settings.missingAttendanceTreatment)) return { skipped: true, reason: 'Missing-attendance treatment must be explicitly configured' };
  if (!['full_month', 'pro_rata'].includes(settings.deductionsProration)) return { skipped: true, reason: 'Fixed-deduction proration must be explicitly configured' };
  if (!['fixed', 'calendar_minus_weekly_offs'].includes(settings.workingDaysMode) || !Number.isFinite(Number(settings.standardDailyHours)) || !Number.isFinite(Number(settings.fixedWorkingDays)) || !/^[A-Z]{3}$/.test(settings.currency || '')) return { skipped: true, reason: 'Payroll working-day, hours and currency configuration is incomplete' };

  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const weeklyOffs = new Set(settings.weeklyOffDays || []);
  const holidayDates = new Set(nonWorkingDates);
  const businessDays = Array.from({ length: daysInMonth }, (_, index) => {
    const day = new Date(Date.UTC(year, mon - 1, index + 1));
    return { date: `${year}-${String(mon).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`, weekday: day.getUTCDay() };
  }).filter(({ date, weekday }) => !weeklyOffs.has(weekday) && !holidayDates.has(date));
  const joined = joiningDate ? monthDay(new Date(joiningDate), timeZone) : null;
  const eligibleDays = businessDays.filter(({ date }) => !joined || date >= joined);
  const attendanceByDate = new Map(attendance.map((item) => [item.date, item]));
  const leaveByDate = new Map();
  for (const leave of approvedLeave) {
    const dates = Array.isArray(leave.dateBreakdown) ? leave.dateBreakdown.filter((item) => Number(item.fraction) > 0) : (() => {
      const output = []; const start = new Date(`${leave.startDate}T00:00:00.000Z`); const end = new Date(`${leave.endDate}T00:00:00.000Z`);
      for (const cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) output.push({ date: cursor.toISOString().slice(0, 10), fraction: 1 });
      return output;
    })();
    for (const entry of dates) {
      const date = entry.date;
      const previous = leaveByDate.get(date);
      const next = { isPaid: Boolean(leave.isPaid), fraction: Math.min(1, Number(entry.fraction)) };
      if (!previous || (!next.isPaid && previous.isPaid)) leaveByDate.set(date, next);
    }
  }

  const warnings = [];
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let missingAttendanceDays = 0;
  let lopEquivalentDays = rational(0n);
  const incompleteDates = [];
  for (const { date } of eligibleDays) {
    const item = attendanceByDate.get(date);
    const leave = leaveByDate.get(date);
    if (leave && !leave.isPaid) lopEquivalentDays = addRational(lopEquivalentDays, decimalRational(leave.fraction));
    if (!item) {
      const leaveFraction = leave?.fraction || 0;
      if (leave?.isPaid) paidLeaveDays += leaveFraction;
      else if (leave) unpaidLeaveDays += leaveFraction;
      const uncoveredFraction = Math.max(0, 1 - leaveFraction);
      if (settings.missingAttendanceTreatment === 'unpaid') {
        absentDays += uncoveredFraction;
        lopEquivalentDays = addRational(lopEquivalentDays, decimalRational(uncoveredFraction));
      }
      else if (uncoveredFraction > 0) {
        missingAttendanceDays += 1;
        incompleteDates.push(date);
      }
      continue;
    }
    if (item.status === 'absent') {
      const leaveFraction = leave?.fraction || 0;
      if (leave?.isPaid) paidLeaveDays += leaveFraction;
      else if (leave) unpaidLeaveDays += leaveFraction;
      const uncoveredFraction = Math.max(0, 1 - leaveFraction);
      absentDays += uncoveredFraction;
      lopEquivalentDays = addRational(lopEquivalentDays, decimalRational(uncoveredFraction));
      continue;
    }
    if (item.status === 'half-day') {
      if (leave?.fraction) {
        const workFraction = Math.max(0, 1 - leave.fraction);
        presentDays += Math.min(0.5, workFraction);
        if (leave.isPaid) paidLeaveDays += leave.fraction; else unpaidLeaveDays += leave.fraction;
      } else {
        halfDays += 1;
        lopEquivalentDays = addRational(lopEquivalentDays, decimalRational(settings.halfDayDeductionFactor));
      }
      continue;
    }
    if (item.status === 'present') {
      if (!item.checkIn || !item.checkOut) {
        incompleteDates.push(date);
        warnings.push(`Incomplete attendance punches on ${date}; payroll needs reconciliation`);
      } else if (leave?.fraction) {
        const workedFraction = Math.max(0, 1 - leave.fraction);
        presentDays += workedFraction;
        if (leave.isPaid) paidLeaveDays += leave.fraction; else unpaidLeaveDays += leave.fraction;
        warnings.push(`Attendance overlaps approved leave on ${date}; payroll applied the approved leave fraction once`);
      } else presentDays += 1;
    } else {
      incompleteDates.push(date);
      warnings.push(`Unsupported attendance status on ${date}; payroll needs reconciliation`);
    }
  }

  if (missingAttendanceDays) warnings.push(`${missingAttendanceDays} working day(s) have neither attendance nor approved leave; choose an explicit absence policy or reconcile the records`);
  const denominator = settings.workingDaysMode === 'fixed' ? Number(settings.fixedWorkingDays) : businessDays.length;
  if (!Number.isFinite(denominator) || denominator <= 0) return { skipped: true, reason: 'Payroll working-day divisor is invalid' };
  const eligibleFraction = rational(BigInt(eligibleDays.length), BigInt(Math.max(1, businessDays.length)));
  const payableDays = presentDays + halfDays * (1 - Number(settings.halfDayDeductionFactor)) + paidLeaveDays;

  const basic = paise(structure.basic);
  const hra = paise(structure.hra);
  const allowanceComponents = (structure.allowances || []).map((part) => ({ name: part.name, amount: paise(part.amount) }));
  const fullBaseGross = basic + hra + allowanceComponents.reduce((sum, part) => sum + part.amount, 0);
  const eligibleBasic = proratePaise(basic, eligibleFraction);
  const eligibleHra = proratePaise(hra, eligibleFraction);
  const eligibleAllowances = allowanceComponents.map((part) => ({ name: part.name, amount: proratePaise(part.amount, eligibleFraction) }));
  const baseEarnings = eligibleBasic + eligibleHra + eligibleAllowances.reduce((sum, part) => sum + part.amount, 0);
  const lop = proratePaise(fullBaseGross, rational(lopEquivalentDays.n, lopEquivalentDays.d * BigInt(denominator)));
  const fixedFraction = settings.deductionsProration === 'pro_rata' ? eligibleFraction : rational(eligibleDays.length ? 1n : 0n);
  const professionalTax = proratePaise(paise(structure.professionalTax), fixedFraction);
  const otherDeductions = (structure.deductions || []).map((part) => ({
    name: part.name,
    amount: proratePaise(paise(part.amount), fixedFraction),
  }));
  const fixedDeductionTotal = professionalTax + otherDeductions.reduce((sum, part) => sum + part.amount, 0);

  const approvedMinutes = settings.overtimeEnabled ? Math.max(0, Number(approvedOvertimeMinutes) || 0) : 0;
  const cappedMinutes = Math.min(approvedMinutes, Number(settings.maxOvertimeHoursPerMonth) * 60);
  const overtimePay = roundRatio(cappedMinutes * paise(structure.overtimeRatePerHour), 60);
  const totalDeductions = fixedDeductionTotal + lop;
  const gross = baseEarnings + overtimePay;
  const netBeforeClamp = gross - totalDeductions;
  if (netBeforeClamp < 0) warnings.push('Net pay was below zero and has been clamped to zero');

  const deductions = [
    { name: 'Professional tax', amount: rupees(professionalTax) },
    ...otherDeductions.map((part) => ({ name: part.name, amount: rupees(part.amount) })),
    { name: 'Loss of pay', amount: rupees(lop) },
  ];
  const earnings = [
    { name: 'Basic', amount: rupees(eligibleBasic) },
    { name: 'HRA', amount: rupees(eligibleHra) },
    ...eligibleAllowances.map((part) => ({ name: part.name, amount: rupees(part.amount) })),
    ...(overtimePay ? [{ name: 'Overtime', amount: rupees(overtimePay) }] : []),
  ];
  return {
    skipped: false,
    incomplete: incompleteDates.length > 0,
    incompleteDates,
    attendanceSummary: { presentDays, halfDays, absentDays, paidLeaveDays, unpaidLeaveDays, payableDays, missingAttendanceDays, eligibleWorkingDays: eligibleDays.length, workingDays: denominator },
    earnings,
    deductions,
    overtimeHours: cappedMinutes / 60,
    overtimePay: rupees(overtimePay),
    gross: rupees(gross),
    totalDeductions: rupees(totalDeductions),
    net: rupees(Math.max(0, netBeforeClamp)),
    currency: settings.currency,
    warnings,
    _paise: { gross, lop, fixedDeductions: fixedDeductionTotal, overtimePay, totalDeductions, net: Math.max(0, netBeforeClamp) },
  };
}

export { paise };
