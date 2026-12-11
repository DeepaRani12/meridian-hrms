import AttendancePolicy from '../models/AttendancePolicy.js';
import WorkLocation from '../models/WorkLocation.js';
import { config } from '../config.js';

const validTimeZone = (timeZone) => {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
};

/** Read the same persisted policy and active-office prerequisites used by all attendance methods. */
export async function getAttendancePolicyStatus() {
  const [policy, hasActiveOffice] = await Promise.all([
    AttendancePolicy.findOne({ key: 'company' }).lean(),
    WorkLocation.exists({ type: 'office', isActive: true }),
  ]);
  const issues = [];
  const effectiveTimeZone = policy?.timeZone || config.attendanceTimezone;

  if (!policy) {
    issues.push('The company attendance policy has not been saved by an Admin.');
  } else {
    if (!policy.isConfigured) issues.push('The attendance policy is marked inactive. Save the policy again after confirming an active office location.');
    if (!validTimeZone(effectiveTimeZone)) issues.push('The company timezone or ATTENDANCE_TIMEZONE fallback is invalid. Use a supported IANA timezone such as Asia/Kolkata.');
    if (!['office_only', 'office_or_approved_outdoor'].includes(policy.attendanceMode)) issues.push('The attendance mode has not been configured.');
    if (!Number.isFinite(policy.maxLocationAccuracyMeters) || policy.maxLocationAccuracyMeters < 10) issues.push('The maximum GPS accuracy has not been configured.');
    if (!Number.isInteger(policy.gracePeriodMinutes) || policy.gracePeriodMinutes < 0) issues.push('The arrival grace period has not been configured.');
    if (!Number.isFinite(policy.standardDailyHours) || policy.standardDailyHours < 1 || policy.standardDailyHours > 24) issues.push('Standard daily hours have not been configured.');
  }
  if (!hasActiveOffice) issues.push('There is no active office location. Add or reactivate an office location.');

  return { policy: policy ? { ...policy, timeZone: effectiveTimeZone } : policy, issues, isConfigured: Boolean(policy?.isConfigured && issues.length === 0) };
}
