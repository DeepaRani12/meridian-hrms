import HolidayCalendar from '../models/HolidayCalendar.js';
import Holiday from '../models/Holiday.js';
import WorkAssignment from '../models/WorkAssignment.js';

const validDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
};
const eachDate = (start, end) => {
  if (!validDate(start) || !validDate(end) || end < start) throw new Error('Provide a valid date range');
  const dates = [];
  for (let date = new Date(`${start}T00:00:00.000Z`); date <= new Date(`${end}T00:00:00.000Z`); date.setUTCDate(date.getUTCDate() + 1)) dates.push(date.toISOString().slice(0, 10));
  if (dates.length > 93) throw new Error('Leave date ranges cannot exceed 93 calendar days');
  return dates;
};

export async function resolveHolidayCalendar(employee, startDate, endDate) {
  const [calendars, assignments] = await Promise.all([
    HolidayCalendar.find({ isActive: true }).lean(),
    WorkAssignment.find({ employee: employee._id || employee.id, status: 'approved', startsAt: { $lte: new Date(`${endDate}T23:59:59.999Z`) }, endsAt: { $gte: new Date(`${startDate}T00:00:00.000Z`) } }).select('location').lean(),
  ]);
  const locationIds = new Set(assignments.map((item) => String(item.location)));
  const matches = calendars.filter((calendar) => {
    if (calendar.departments?.length && !calendar.departments.includes(employee.department || '')) return false;
    if (calendar.locations?.length && !calendar.locations.some((id) => locationIds.has(String(id)))) return false;
    return true;
  }).sort((left, right) => {
    const score = (item) => (item.locations?.length ? 4 : 0) + (item.departments?.length ? 2 : 0) + (item.isDefault ? 0 : 1);
    return score(right) - score(left);
  });
  return matches[0] || null;
}

export async function buildLeaveDateBreakdown(employee, startDate, endDate, duration = 'full') {
  const dates = eachDate(startDate, endDate);
  if (duration !== 'full' && startDate !== endDate) throw new Error('Half-day leave must use one date');
  const calendar = await resolveHolidayCalendar(employee, startDate, endDate);
  if (!calendar) throw new Error('An active holiday calendar must be configured for the employee department or location');
  const holidays = await Holiday.find({ calendar: calendar._id, isActive: true, date: { $gte: startDate, $lte: endDate } }).lean();
  const assigned = await WorkAssignment.find({ employee: employee._id || employee.id, status: 'approved', startsAt: { $lte: new Date(`${endDate}T23:59:59.999Z`) }, endsAt: { $gte: new Date(`${startDate}T00:00:00.000Z`) } }).select('location startsAt endsAt').lean();
  const days = dates.map((date) => {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const locationsOnDate = assigned.filter((item) => item.startsAt <= new Date(`${date}T23:59:59.999Z`) && item.endsAt >= new Date(`${date}T00:00:00.000Z`)).map((item) => String(item.location));
    const holiday = holidays.find((item) => item.date === date && (!item.departments?.length || item.departments.includes(employee.department || '')) && (!item.locations?.length || item.locations.some((id) => locationsOnDate.includes(String(id)))));
    const kind = holiday ? 'holiday' : (calendar.weeklyOffDays || []).includes(weekday) ? 'weekly_off' : 'working';
    const fraction = kind === 'working' ? (duration === 'full' ? 1 : 0.5) : 0;
    return { date, kind, holidayName: holiday?.name, fraction };
  });
  const requestedDays = days.reduce((total, item) => total + item.fraction, 0);
  if (requestedDays <= 0) throw new Error('The selected date range contains no working days in the applicable calendar');
  return { calendar, days, requestedDays };
}

export function leaveDateRange(value) { return eachDate(value.startDate, value.endDate); }
