const datesBetween = (from, to) => {
  const dates = [];
  for (const cursor = new Date(`${from}T00:00:00.000Z`); cursor <= new Date(`${to}T00:00:00.000Z`); cursor.setUTCDate(cursor.getUTCDate() + 1)) dates.push(cursor.toISOString().slice(0, 10));
  return dates;
};
const localMinutes = (value, timeZone) => {
  if (!value) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return get('hour') * 60 + get('minute');
};

export function buildAttendanceReportRows({ users, attendance, leaveRequests, overtimeRequests, assignments, holidays, calendarsByEmployee = {}, trendEmployeeIds = [], weeklyOffDays = [], companyGraceMinutes = 0, timeZone = 'Asia/Kolkata', from, to }) {
  const dates = datesBetween(from, to);
  const daily = dates.map((date) => ({ date, present: 0, absent: 0, late: 0, leave: 0, overtimeHours: 0, attendancePercent: 0, scheduledDays: 0 }));
  const dailyByDate = new Map(daily.map((item) => [item.date, item]));
  const employeeDaily = [];
  const rows = users.map((user) => {
    const id = String(user._id || user.id);
    const employeeCalendar = calendarsByEmployee[id];
    const hasApplicableCalendar = employeeCalendar ? Boolean(employeeCalendar.calendarId) : true;
    const applicableWeeklyOffDays = employeeCalendar?.weeklyOffDays ?? weeklyOffDays;
    const applicableHolidays = employeeCalendar?.holidays ?? holidays;
    const records = attendance.filter((item) => String(item.employee) === id);
    const leaveDays = new Map();
    for (const request of leaveRequests.filter((item) => String(item.employee) === id && item.status === 'approved')) {
      for (const day of request.dateBreakdown || []) if (day.fraction > 0) leaveDays.set(day.date, Math.min(1, (leaveDays.get(day.date) || 0) + Number(day.fraction)));
      if (!request.dateBreakdown?.length) for (const date of dates.filter((day) => day >= request.startDate && day <= request.endDate)) leaveDays.set(date, 1);
    }
    const approvedOvertimeHours = overtimeRequests.filter((item) => String(item.employee) === id && item.status === 'approved').reduce((total, item) => total + Number(item.hours || 0), 0);
    let present = 0; let absent = 0; let late = 0; let leave = 0; let scheduled = 0;
    const personDaily = [];
    for (const date of dates) {
      const assignment = assignments.filter((item) => String(item.employee) === id && item.effectiveFrom <= date && (!item.effectiveTo || item.effectiveTo >= date)).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
      const shift = assignment?.shift;
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const isHoliday = applicableHolidays.some((item) => item.date === date);
      const isWorkDay = isHoliday ? false : shift ? shift.workDays.includes(weekday) : hasApplicableCalendar && !applicableWeeklyOffDays.includes(weekday);
      const personDay = { date, present: 0, absent: 0, late: 0, leave: 0, overtimeHours: 0, scheduledDays: 0, attendancePercent: 0 };
      if (!isWorkDay) { personDaily.push(personDay); continue; }
      const dayTotal = dailyByDate.get(date);
      const leaveFraction = Math.min(1, leaveDays.get(date) || 0); leave += leaveFraction; dayTotal.leave += leaveFraction; personDay.leave = leaveFraction;
      if (leaveFraction >= 1) { personDaily.push(personDay); continue; }
      scheduled += 1 - leaveFraction; dayTotal.scheduledDays += 1 - leaveFraction; personDay.scheduledDays = 1 - leaveFraction;
      const record = records.find((item) => item.date === date);
      if (!record || record.status === 'absent') { absent += 1 - leaveFraction; dayTotal.absent += 1 - leaveFraction; personDay.absent = 1 - leaveFraction; personDaily.push(personDay); continue; }
      const attendedFraction = record.status === 'half-day' ? 0.5 : 1;
      present += attendedFraction; dayTotal.present += attendedFraction; personDay.present = attendedFraction;
      if (record.checkIn && shift?.startTime) {
        const start = Number(shift.startTime.slice(0, 2)) * 60 + Number(shift.startTime.slice(3, 5));
        const grace = Number.isFinite(shift.gracePeriodMinutes) ? shift.gracePeriodMinutes : companyGraceMinutes;
        if (localMinutes(record.checkIn, timeZone) > start + grace) { late += 1; dayTotal.late += 1; personDay.late = 1; }
      }
      personDaily.push(personDay);
    }
    for (const item of overtimeRequests.filter((record) => String(record.employee) === id && record.status === 'approved')) { const day = dailyByDate.get(item.date); if (day) day.overtimeHours += Number(item.hours || 0); const personDay = personDaily.find((entry) => entry.date === item.date); if (personDay) personDay.overtimeHours += Number(item.hours || 0); }
    if (trendEmployeeIds.includes(id)) employeeDaily.push({ employeeId: id, name: user.name, department: user.department || '', daily: personDaily.map((item) => ({ ...item, attendancePercent: item.scheduledDays ? Math.round(item.present / item.scheduledDays * 10000) / 100 : 0 })) });
    return { employeeId: id, name: user.name, employeeCode: user.employeeId || '', role: user.role, department: user.department || '', present, absent, late, leave, overtimeHours: approvedOvertimeHours, attendancePercent: scheduled ? Math.round((present / scheduled) * 10000) / 100 : 0, scheduledDays: scheduled };
  });
  for (const day of daily) day.attendancePercent = day.scheduledDays ? Math.round((day.present / day.scheduledDays) * 10000) / 100 : 0;
  return { rows, dates, daily, employeeDaily };
}
