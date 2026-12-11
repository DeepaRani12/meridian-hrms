import AttendancePolicy from '../models/AttendancePolicy.js';
import WorkLocation from '../models/WorkLocation.js';
import PayrollSettings from '../models/PayrollSettings.js';
import LeavePolicy from '../models/LeavePolicy.js';
import HolidayCalendar from '../models/HolidayCalendar.js';
import ShiftAssignment from '../models/ShiftAssignment.js';
import User from '../models/User.js';

const placeholderValues = new Set([0, 1, 3]);
const hasRealCoordinates = (location) => Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
  && location.latitude >= -90 && location.latitude <= 90
  && location.longitude >= -180 && location.longitude <= 180
  && !(placeholderValues.has(Math.abs(location.latitude)) && placeholderValues.has(Math.abs(location.longitude)));

export async function status(_req, res) {
  const [attendancePolicy, locations, payrollSettings, leavePolicy, holidayCalendar, employees] = await Promise.all([
    AttendancePolicy.findOne({ key: 'company' }).select('isConfigured').lean(),
    WorkLocation.find({ type: 'office', isActive: true }).select('latitude longitude').lean(),
    PayrollSettings.findOne({ key: 'default' }).select('isConfigured').lean(),
    LeavePolicy.findOne({ key: 'company' }).select('isConfigured approvalStatus').lean(),
    HolidayCalendar.exists({ isActive: true }),
    User.find({ role: 'employee', isActive: true }).select('_id').lean(),
  ]);
  const employeeIds = employees.map((employee) => employee._id);
  const assignments = employeeIds.length ? await ShiftAssignment.find({
    employee: { $in: employeeIds },
    effectiveFrom: { $lte: new Date().toISOString().slice(0, 10) },
    effectiveTo: null,
  }).populate('shift', 'isActive').select('employee shift').lean() : [];
  const assignedIds = new Set(assignments.filter((item) => item.shift?.isActive).map((item) => String(item.employee)));
  const activeLocation = locations.some(hasRealCoordinates);
  const items = [
    { key: 'attendancePolicy', label: 'Attendance policy saved', complete: Boolean(attendancePolicy?.isConfigured), page: 'settings', detail: attendancePolicy?.isConfigured ? 'Punch rules are saved.' : 'Admin needs to save the company attendance policy.' },
    { key: 'location', label: 'Active office location has real coordinates', complete: activeLocation, page: 'locations', detail: activeLocation ? 'At least one active office has valid, non-placeholder coordinates.' : 'Add or edit an active office and enter its real map coordinates.' },
    { key: 'payrollSettings', label: 'Payroll settings saved', complete: Boolean(payrollSettings?.isConfigured), page: 'payroll', detail: payrollSettings?.isConfigured ? 'Payroll rules are saved.' : 'Admin needs to configure payroll settings.' },
    { key: 'leavePolicy', label: 'Leave policy approved', complete: Boolean(leavePolicy?.isConfigured && leavePolicy.approvalStatus === 'company_approved'), page: 'leave', detail: leavePolicy?.isConfigured && leavePolicy.approvalStatus === 'company_approved' ? 'Company approval is recorded.' : 'Admin needs to save and approve the leave policy.' },
    { key: 'holidayCalendar', label: 'Active holiday calendar exists', complete: Boolean(holidayCalendar), page: 'leave', detail: holidayCalendar ? 'An active holiday calendar is available.' : 'Admin needs to create an active holiday calendar.' },
    { key: 'employeeShifts', label: 'Active employees have shifts assigned', complete: employees.length === 0 || assignedIds.size === employees.length, page: 'shifts', detail: employees.length === 0 ? 'No active employee accounts need a shift yet.' : `${assignedIds.size} of ${employees.length} active employees have an active shift assignment.` },
  ];
  return res.json({ items });
}
