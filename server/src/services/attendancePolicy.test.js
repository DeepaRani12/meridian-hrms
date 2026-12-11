import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { policyLean: jest.fn(), activeOffice: jest.fn() };
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: jest.fn(() => ({ lean: mocks.policyLean })) } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { exists: mocks.activeOffice } }));

const { getAttendancePolicyStatus } = await import('./attendancePolicy.js');
const { config } = await import('../config.js');

describe('attendance policy readiness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.policyLean.mockResolvedValue({ key: 'company', isConfigured: true, timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 });
    mocks.activeOffice.mockResolvedValue({ _id: 'office-1' });
  });

  it('accepts Asia/Kolkata when policy fields and an active office are saved', async () => {
    const status = await getAttendancePolicyStatus();
    expect(status.isConfigured).toBe(true);
    expect(status.issues).toEqual([]);
  });

  it('uses ATTENDANCE_TIMEZONE when a saved policy has no timezone', async () => {
    mocks.policyLean.mockResolvedValue({ key: 'company', isConfigured: true, timeZone: '', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 });
    const status = await getAttendancePolicyStatus();
    expect(status.isConfigured).toBe(true);
    expect(status.policy.timeZone).toBe(config.attendanceTimezone);
  });

  it('does not treat an active office as a configured attendance policy', async () => {
    mocks.policyLean.mockResolvedValue(null);
    const status = await getAttendancePolicyStatus();
    expect(status.isConfigured).toBe(false);
    expect(status.issues).toContain('The company attendance policy has not been saved by an Admin.');
    expect(mocks.activeOffice).toHaveBeenCalledWith({ type: 'office', isActive: true });
  });

  it('reports an inactive saved policy separately from a missing office', async () => {
    mocks.policyLean.mockResolvedValue({ key: 'company', isConfigured: false, timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 10, standardDailyHours: 8 });
    mocks.activeOffice.mockResolvedValue(null);
    const status = await getAttendancePolicyStatus();
    expect(status.isConfigured).toBe(false);
    expect(status.issues).toContain('The attendance policy is marked inactive. Save the policy again after confirming an active office location.');
    expect(status.issues).toContain('There is no active office location. Add or reactivate an office location.');
  });

  it('reports incomplete policy fields and rejects invalid timezones', async () => {
    mocks.policyLean.mockResolvedValue({ key: 'company', isConfigured: true, timeZone: 'Mars/Olympus', attendanceMode: null, maxLocationAccuracyMeters: null, gracePeriodMinutes: null, standardDailyHours: null });
    const status = await getAttendancePolicyStatus();
    expect(status.isConfigured).toBe(false);
    expect(status.issues).toContain('The company timezone or ATTENDANCE_TIMEZONE fallback is invalid. Use a supported IANA timezone such as Asia/Kolkata.');
    expect(status.issues).toContain('The attendance mode has not been configured.');
  });
});
