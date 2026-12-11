import { z } from 'zod';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import AttendancePolicy from '../models/AttendancePolicy.js';
import LeaveRequest from '../models/LeaveRequest.js';
import OvertimeRequest from '../models/OvertimeRequest.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import HolidayCalendar from '../models/HolidayCalendar.js';
import Holiday from '../models/Holiday.js';
import WorkAssignment from '../models/WorkAssignment.js';
import { config } from '../config.js';
import { buildAttendanceReportRows } from '../services/attendanceReport.js';

const date = z.string().date();
export async function attendanceReport(req, res) {
  const parsed = z.object({ from: date, to: date, department: z.string().trim().max(100).optional(), trendEmployeeId: z.string().regex(/^[a-f\d]{24}$/i).optional() }).safeParse(req.query);
  if (!parsed.success || parsed.data.to < parsed.data.from) return res.status(400).json({ message: 'Provide a valid start and end date' });
  const days = (new Date(`${parsed.data.to}T00:00:00Z`) - new Date(`${parsed.data.from}T00:00:00Z`)) / 86400000;
  if (days > 365) return res.status(400).json({ message: 'Report date ranges cannot exceed 366 days' });
  const userFilter = { ...(req.user.role === 'hr' ? { role: 'employee' } : {}), ...(parsed.data.department ? { department: parsed.data.department } : {}) };
  if (parsed.data.trendEmployeeId && req.user.role === 'hr' && !await User.exists({ _id: parsed.data.trendEmployeeId, role: 'employee' })) return res.status(404).json({ message: 'Employee report not found' });
  if (parsed.data.trendEmployeeId && req.user.role === 'admin' && !await User.exists({ _id: parsed.data.trendEmployeeId })) return res.status(404).json({ message: 'Account report not found' });
  const users = await User.find(userFilter).select('name employeeId role department').sort({ name: 1 }).limit(2000).lean();
  const ids = users.map((item) => item._id);
  const [attendance, leaveRequests, overtimeRequests, assignments, calendars, workAssignments, policy] = await Promise.all([
    Attendance.find({ employee: { $in: ids }, date: { $gte: parsed.data.from, $lte: parsed.data.to } }).select('employee date checkIn checkOut workingHours status').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: 'approved', startDate: { $lte: parsed.data.to }, endDate: { $gte: parsed.data.from } }).select('employee startDate endDate dateBreakdown status').lean(),
    OvertimeRequest.find({ employee: { $in: ids }, status: 'approved', date: { $gte: parsed.data.from, $lte: parsed.data.to } }).select('employee date hours status').lean(),
    ShiftAssignment.find({ employee: { $in: ids }, effectiveFrom: { $lte: parsed.data.to }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: parsed.data.from } }] }).populate('shift', 'startTime gracePeriodMinutes workDays').lean(),
    HolidayCalendar.find({ isActive: true }).lean(),
    WorkAssignment.find({ employee: { $in: ids }, status: 'approved', startsAt: { $lte: new Date(`${parsed.data.to}T23:59:59.999Z`) }, endsAt: { $gte: new Date(`${parsed.data.from}T00:00:00.000Z`) } }).select('employee location startsAt endsAt').lean(),
    AttendancePolicy.findOne({ key: 'company' }).select('timeZone gracePeriodMinutes').lean(),
  ]);
  const calendarsByEmployee = {};
  const applicableCalendarIds = new Set();
  for (const user of users) {
    const employeeId = String(user._id);
    const locationIds = new Set(workAssignments.filter((item) => String(item.employee) === employeeId).map((item) => String(item.location)));
    const calendar = calendars.filter((item) => (!item.departments?.length || item.departments.includes(user.department || '')) && (!item.locations?.length || item.locations.some((location) => locationIds.has(String(location))))).sort((left, right) => ((right.locations?.length ? 4 : 0) + (right.departments?.length ? 2 : 0) + (right.isDefault ? 0 : 1)) - ((left.locations?.length ? 4 : 0) + (left.departments?.length ? 2 : 0) + (left.isDefault ? 0 : 1)))[0];
    calendarsByEmployee[employeeId] = { calendarId: calendar?._id, weeklyOffDays: calendar?.weeklyOffDays || [] };
    if (calendar) applicableCalendarIds.add(String(calendar._id));
  }
  const holidays = applicableCalendarIds.size ? await Holiday.find({ calendar: { $in: [...applicableCalendarIds] }, isActive: true, date: { $gte: parsed.data.from, $lte: parsed.data.to } }).select('calendar date departments locations').lean() : [];
  for (const user of users) {
    const id = String(user._id); const cal = calendarsByEmployee[id];
    const locationOn = (date) => workAssignments.filter((item) => String(item.employee) === id && item.startsAt <= new Date(`${date}T23:59:59.999Z`) && item.endsAt >= new Date(`${date}T00:00:00.000Z`)).map((item) => String(item.location));
    cal.holidays = holidays.filter((item) => String(item.calendar) === String(cal.calendarId) && (!item.departments?.length || item.departments.includes(user.department || '')) && (!item.locations?.length || item.locations.some((location) => locationOn(item.date).includes(String(location))))).map((item) => ({ date: item.date }));
  }
  const report = buildAttendanceReportRows({ users, attendance, leaveRequests, overtimeRequests, assignments, calendarsByEmployee, trendEmployeeIds: parsed.data.trendEmployeeId ? [parsed.data.trendEmployeeId] : [], companyGraceMinutes: policy?.gracePeriodMinutes || 0, timeZone: policy?.timeZone || config.attendanceTimezone, from: parsed.data.from, to: parsed.data.to });
  res.json({ ...report, range: { from: parsed.data.from, to: parsed.data.to }, departments: [...new Set(users.map((item) => item.department).filter(Boolean))].sort() });
}
