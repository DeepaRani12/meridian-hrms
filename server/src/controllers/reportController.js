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
const reportSource = z.enum(['machine', 'face', 'phone', 'manual']);
const locationId = z.string().regex(/^[a-f\d]{24}$/i);
const recordSource = (item) => {
  const machine = item.checkInLocation?.source === 'attendance-machine' || item.checkOutLocation?.source === 'attendance-machine';
  if (machine) return 'machine';
  const methods = [item.checkInMethod, item.checkOutMethod, item.method].filter(Boolean);
  if (methods.includes('face')) return 'face';
  if (methods.includes('device')) return 'phone';
  return 'manual';
};
const eventLocation = (evidence) => evidence?.workLocation || evidence?.location;
const locationMatches = (evidence, location) => {
  const value = eventLocation(evidence);
  return String(value?._id || value || '') === String(location);
};
export async function attendanceReport(req, res) {
  const parsed = z.object({ from: date, to: date, department: z.string().trim().max(100).optional(), trendEmployeeId: z.string().regex(/^[a-f\d]{24}$/i).optional(), source: reportSource.optional(), location: locationId.optional() }).safeParse(req.query);
  if (!parsed.success || parsed.data.to < parsed.data.from) return res.status(400).json({ message: 'Provide a valid start and end date' });
  const days = (new Date(`${parsed.data.to}T00:00:00Z`) - new Date(`${parsed.data.from}T00:00:00Z`)) / 86400000;
  if (days > 365) return res.status(400).json({ message: 'Report date ranges cannot exceed 366 days' });
  const userFilter = {
    role: { $in: req.user.role === 'hr' ? ['employee'] : ['employee', 'hr'] },
    employeeId: { $type: 'string', $ne: '' },
    ...(parsed.data.department ? { department: parsed.data.department } : {}),
  };
  if (parsed.data.trendEmployeeId && !await User.exists({ _id: parsed.data.trendEmployeeId, ...userFilter })) return res.status(404).json({ message: 'Employee report not found' });
  let users = await User.find(userFilter).select('name employeeId role department primaryWorkLocation').sort({ name: 1 }).limit(2000).lean();
  const ids = users.map((item) => item._id);
  const [attendance, leaveRequests, overtimeRequests, assignments, calendars, workAssignments, policy] = await Promise.all([
    Attendance.find({ employee: { $in: ids }, date: { $gte: parsed.data.from, $lte: parsed.data.to } }).select('employee date checkIn checkOut workingHours status method checkInMethod checkOutMethod checkInLocation checkOutLocation').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: 'approved', startDate: { $lte: parsed.data.to }, endDate: { $gte: parsed.data.from } }).select('employee startDate endDate dateBreakdown status').lean(),
    OvertimeRequest.find({ employee: { $in: ids }, status: 'approved', date: { $gte: parsed.data.from, $lte: parsed.data.to } }).select('employee date hours status').lean(),
    ShiftAssignment.find({ employee: { $in: ids }, effectiveFrom: { $lte: parsed.data.to }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: parsed.data.from } }] }).populate('shift', 'startTime gracePeriodMinutes workDays').lean(),
    HolidayCalendar.find({ isActive: true }).lean(),
    WorkAssignment.find({ employee: { $in: ids }, status: 'approved', startsAt: { $lte: new Date(`${parsed.data.to}T23:59:59.999Z`) }, endsAt: { $gte: new Date(`${parsed.data.from}T00:00:00.000Z`) } }).select('employee location startsAt endsAt').lean(),
    AttendancePolicy.findOne({ key: 'company' }).select('timeZone gracePeriodMinutes').lean(),
  ]);
  let filteredAttendance = attendance;
  if (parsed.data.source) filteredAttendance = filteredAttendance.filter((item) => recordSource(item) === parsed.data.source);
  if (parsed.data.location) filteredAttendance = filteredAttendance.filter((item) => locationMatches(item.checkInLocation, parsed.data.location) || locationMatches(item.checkOutLocation, parsed.data.location));
  if (parsed.data.location) {
    const employeeIdsAtLocation = new Set(filteredAttendance.map((item) => String(item.employee)));
    users = users.filter((user) => String(user.primaryWorkLocation?._id || user.primaryWorkLocation || '') === parsed.data.location || employeeIdsAtLocation.has(String(user._id)));
  }
  const visibleEmployeeIds = new Set(users.map((item) => String(item._id)));
  filteredAttendance = filteredAttendance.filter((item) => visibleEmployeeIds.has(String(item.employee)));
  const visibleLeaveRequests = leaveRequests.filter((item) => visibleEmployeeIds.has(String(item.employee)));
  const visibleOvertimeRequests = overtimeRequests.filter((item) => visibleEmployeeIds.has(String(item.employee)));
  const visibleAssignments = assignments.filter((item) => visibleEmployeeIds.has(String(item.employee)));
  const visibleWorkAssignments = workAssignments.filter((item) => visibleEmployeeIds.has(String(item.employee)));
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
    const locationOn = (date) => visibleWorkAssignments.filter((item) => String(item.employee) === id && item.startsAt <= new Date(`${date}T23:59:59.999Z`) && item.endsAt >= new Date(`${date}T00:00:00.000Z`)).map((item) => String(item.location));
    cal.holidays = holidays.filter((item) => String(item.calendar) === String(cal.calendarId) && (!item.departments?.length || item.departments.includes(user.department || '')) && (!item.locations?.length || item.locations.some((location) => locationOn(item.date).includes(String(location))))).map((item) => ({ date: item.date }));
  }
  const report = buildAttendanceReportRows({ users, attendance: filteredAttendance, leaveRequests: visibleLeaveRequests, overtimeRequests: visibleOvertimeRequests, assignments: visibleAssignments, calendarsByEmployee, trendEmployeeIds: parsed.data.trendEmployeeId ? [parsed.data.trendEmployeeId] : [], companyGraceMinutes: policy?.gracePeriodMinutes || 0, timeZone: policy?.timeZone || config.attendanceTimezone, from: parsed.data.from, to: parsed.data.to });
  const primaryLocationByEmployee = new Map(users.map((user) => [String(user._id), String(user.primaryWorkLocation?._id || user.primaryWorkLocation || '')]));
  const otherLocationCount = new Map();
  for (const item of filteredAttendance) {
    if (recordSource(item) !== 'machine') continue;
    const primary = primaryLocationByEmployee.get(String(item.employee));
    const eventLocations = [eventLocation(item.checkInLocation), eventLocation(item.checkOutLocation)].filter(Boolean);
    if (primary && eventLocations.some((location) => String(location?._id || location) !== primary)) {
      const key = String(item.employee);
      otherLocationCount.set(key, (otherLocationCount.get(key) || 0) + 1);
    }
  }
  const rows = report.rows.map((row) => ({ ...row, otherLocationPunches: otherLocationCount.get(row.employeeId) || 0 }));
  res.json({ ...report, rows, range: { from: parsed.data.from, to: parsed.data.to }, departments: [...new Set(users.map((item) => item.department).filter(Boolean))].sort() });
}
