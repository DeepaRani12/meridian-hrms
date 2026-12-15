const configuredApiUrl = import.meta.env["VITE_API_URL"]?.trim();
if (import.meta.env.PROD && !configuredApiUrl) {
  throw new Error("VITE_API_URL must be configured for a production frontend build.");
}
const developmentApiUrl = import.meta.env.DEV ? "http://localhost:5000/api" : "";
export const API_BASE_URL = (configuredApiUrl || developmentApiUrl).replace(/\/+$/, "");

const TOKEN_KEY = "hrms-token";
const UNAUTHORIZED_EVENT = "hrms:unauthorized";

export type ApiUser = {
  id: string;
  employeeId?: string;
  name: string;
  email: string;
  phone?: string;
  role: "admin" | "hr" | "employee";
  department?: string;
  designation?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
};

export type ManagedUser = ApiUser & { isActive: boolean; createdAt: string };
export type AuditEvent = {
  _id: string;
  actor?: Pick<ApiUser, 'id' | 'name' | 'email' | 'role' | 'employeeId'>;
  subject?: Pick<ApiUser, 'id' | 'name' | 'email' | 'role' | 'employeeId'>;
  action: string;
  outcome: 'success' | 'failure';
  entityType: string;
  entityId?: string;
  reasonCode?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
};

export type EmployeeRole = "admin" | "hr" | "employee";

export type BackendEmployee = {
  _id: string;
  employeeId?: string;
  primaryWorkLocation?: string | { _id: string; name: string } | null;
  name: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  joiningDate?: string;
  role: EmployeeRole;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  faceEnrolled: boolean;
  storedFaceProfile?: boolean;
  faceMatchingAvailable?: boolean;
};

export type EmployeeInput = {
  employeeId?: string;
  name: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  joiningDate?: string;
  role?: "hr" | "employee";
  isActive?: boolean;
};

export type EmployeeListResponse = {
  items: BackendEmployee[];
  total: number;
  page: number;
  pages: number;
};
export type EmployeeSetupCheck = { key: string; label: string; complete: boolean; page: string };
export type EmployeeSetupReadiness = {
  year: number;
  employeeCount: number;
  needsSetupCount: number;
  counts: Record<string, { label: string; missing: number }>;
  items: Array<{ employee: BackendEmployee & { primaryWorkLocation?: { _id: string; name: string; isActive: boolean } | null }; checks: EmployeeSetupCheck[] }>;
};
export type Employee360Record = {
  employee: BackendEmployee & { primaryWorkLocation?: { _id: string; name: string; type: 'office' | 'client_site'; isActive: boolean } | null };
  month: string;
  shift: WorkShiftRecord | null;
  attendanceMode: 'office_machine' | 'onsite_phone' | 'either';
  machineMappings: AttendanceMachineMapping[];
  lastMachinePunch: RawPunchEventRecord | null;
  attendanceSummary: { days: number; present: number; absent: number; hours: number };
  leaveBalances: Array<{ leaveTypeCode: string; name: string; balanceDays: number | null; balanceExists: boolean }>;
  salaryStructure: SalaryStructureRecord | null;
  latestPayroll: { month: string; status: PayrollRecord['status'] } | null;
  setup: EmployeeSetupCheck[];
};

export type EmployeeMutationUser = {
  id: string;
  employeeId?: string;
  name: string;
  email: string;
  role: EmployeeRole;
  department?: string;
  designation?: string;
};

export type EmployeeCodeMigrationPreview = {
  previewOnly: true;
  highestExistingSequence: number;
  mappings: Array<{
    userId: string;
    name: string;
    role: "hr" | "employee";
    joiningDate: string | null;
    oldCode: string | null;
    newCode: string;
  }>;
  rollback: Array<{
    userId: string;
    name: string;
    restoreCode: string | null;
    codeToRevert: string;
  }>;
};

export type AttendanceStatus = "present" | "half-day" | "absent";
export type AttendanceMethod = "face" | "manual" | "device";

export type AttendanceEmployeeReference = string | {
  _id: string;
  name: string;
  employeeId?: string;
  department?: string;
  primaryWorkLocation?: string | { _id: string; name: string } | null;
};
export type AttendanceLocationEvidence = {
  type: 'office' | 'approved_outdoor';
  distanceMeters?: number;
  accuracyMeters?: number;
  evaluatedAt?: string;
  source?: string;
  machine?: string | { _id: string; name?: string; serialNumber?: string };
  workLocation?: string | { _id: string; name?: string };
  location?: string | { _id: string; name?: string };
};
export type AttendanceSource = 'machine' | 'face' | 'phone' | 'manual';

export type BackendAttendance = {
  _id: string;
  employee: AttendanceEmployeeReference;
  date: string;
  checkIn?: string;
  checkOut?: string;
  method: AttendanceMethod;
  checkInMethod?: AttendanceMethod;
  checkOutMethod?: AttendanceMethod;
  matchDistance?: number;
  workingHours: number;
  status: AttendanceStatus;
  checkInLocation?: AttendanceLocationEvidence;
  checkOutLocation?: AttendanceLocationEvidence;
  source?: AttendanceSource;
  flags?: { late: boolean; early: boolean; missingCheckIn: boolean; missingCheckOut: boolean };
  otherLocation?: boolean;
  rawPunches?: Array<RawPunchEventRecord & { rawLine?: string; machine?: string | { _id: string; name: string; serialNumber: string } }>;
  createdAt?: string;
  updatedAt?: string;
};

export type LeaveAttendanceEntry = { date: string; leaveTypeCode: string; leaveTypeName: string; fraction: number; isPaid: boolean; employee?: Pick<BackendEmployee, '_id' | 'name' | 'employeeId' | 'department'> };
export type AttendanceListResponse = { items: BackendAttendance[]; approvedLeave?: LeaveAttendanceEntry[] };
export type AttendanceCorrection = {
  _id: string;
  employee: string | { _id: string; name: string; employeeId?: string; department?: string };
  date: string;
  requestedCheckIn?: string;
  requestedCheckOut?: string;
  reason: string;
  status: 'pending' | 'processing' | 'approved' | 'rejected';
  before?: { checkIn?: string; checkOut?: string; workingHours?: number; status?: AttendanceStatus };
  after?: { checkIn?: string; checkOut?: string; workingHours?: number; status?: AttendanceStatus };
  createdAt: string;
};

export type LeaveType = { code: string; name: string; isPaid: boolean; annualEntitlementDays: number | null; annualAllowanceDays?: number | null; monthlyAccrualDays: number; carryForwardAllowed: boolean; carryForwardLimitDays: number; encashmentAllowed: boolean; encashmentLimitDays: number; maxBalanceDays: number | null; minNoticeDays: number; attachmentRequired: boolean; requiresApproval: boolean; balanceTracked: boolean; isStatutory: boolean; isConfigurable: boolean; isActive: boolean };
export type LeavePolicyRecord = {
  isConfigured: boolean;
  approvalStatus: 'proposed' | 'company_approved';
  approvedBy?: string | { _id?: string; name: string } | null;
  approvedAt?: string | null;
  proposalNotice?: string;
  leaveTypes: LeaveType[];
};
export type LeaveRequestRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; leaveTypeCode: string; startDate: string; endDate: string; duration: 'full' | 'half_am' | 'half_pm'; requestedDays: number; dateBreakdown: Array<{ date: string; kind: 'working' | 'weekly_off' | 'holiday'; holidayName?: string; fraction: number }>; attachment?: string | { _id: string; originalName: string; contentType: string }; reason: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; reviewedBy?: { name: string; role: string }; reviewRemarks?: string; createdAt: string };
export type LeaveBalanceRecord = { leaveTypeCode: string; name: string; isPaid: boolean; balanceTracked: boolean; balanceDays: number | null; annualEntitlementDays: number | null; monthlyAccrualDays: number };
export type LeaveLedgerRecord = { _id: string; employee: string; leaveTypeCode: string; year: number; period: string; action: 'accrual' | 'usage' | 'cancellation' | 'adjustment' | 'lwp' | 'carry_forward'; days: number; balanceAfter?: number; reference?: string; reason: string; actor: string; createdAt: string };
export type LeaveCalendarRecord = { _id: string; code: string; name: string; departments: string[]; locations: Array<string | { _id: string; name: string }>; weeklyOffDays: number[]; isDefault: boolean; isActive: boolean };
export type HolidayRecord = { _id: string; calendar: string | { _id: string; code: string; name: string }; date: string; name: string; departments: string[]; locations: Array<string | { _id: string; name: string }>; isActive: boolean };
export type OvertimeRequestRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; date: string; hours: number; reason: string; status: 'pending' | 'approved' | 'rejected'; createdAt: string };
export type PayrollSettings = { isConfigured: boolean; standardDailyHours?: number; workingDaysMode?: 'calendar_minus_weekly_offs' | 'fixed'; fixedWorkingDays?: number; weeklyOffDays?: number[]; missingAttendanceTreatment?: 'block' | 'unpaid'; deductionsProration?: 'full_month' | 'pro_rata'; overtimeEnabled?: boolean; overtimeMultiplier?: number; overtimeMinMinutesPerDay?: number; maxOvertimeHoursPerMonth?: number; halfDayDeductionFactor?: number; currency?: string };
export type PayrollComponent = { name: string; amount: number };
export type SalaryStructureRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string }; basic: number; hra: number; professionalTax?: number; overtimeRatePerHour?: number; allowances: PayrollComponent[]; deductions: PayrollComponent[]; effectiveFrom: string; effectiveTo?: string | null; isActive: boolean };
export type PayrollRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; month: string; salarySnapshot: Record<string, unknown>; attendanceSummary: Record<string, number>; earnings: Array<PayrollComponent & { adjustment?: boolean }>; deductions: Array<PayrollComponent & { adjustment?: boolean }>; adjustments?: Array<{ reason: string; changes: Array<{ type: 'earning' | 'deduction'; name: string; amount: number }>; actor: string; at: string }>; overtimeHours: number; overtimePay: number; gross: number; totalDeductions?: number; payableDays?: number; currency?: string; net: number; status: 'pending' | 'calculated' | 'reviewed' | 'finalized' | 'reversed' | 'paid' | 'draft'; warnings: string[] };
export type PayrollRunIssue = { employee?: string; employeeId?: string; employeeName?: string; code: string; message: string };
export type PayrollRun = { _id: string; month: string; status: 'pending' | 'calculating' | 'calculated' | 'reviewed' | 'finalizing' | 'finalized'; eligibleEmployeeCount: number; calculatedEmployeeCount: number; issues: PayrollRunIssue[]; calculatedAt?: string; reviewedAt?: string; finalizedAt?: string };
export type PayrollPrecheck = {
  month: string;
  employeeCount: number;
  blockedEmployeeCount: number;
  counts: Record<string, number>;
  items: Array<{
    employee: { _id: string; name: string; employeeId: string; role: 'employee' | 'hr'; department: string };
    blockers: Array<{ code: string; message: string; fixPage: string }>;
  }>;
};
export type PayrollRevisionRecord = { _id: string; month: string; revision: number; action: 'recalculated' | 'reversed'; reason: string; actor: string | { name: string; role: ApiUser['role']; employeeId?: string }; snapshot: Record<string, unknown>; createdAt: string };
export type WorkShiftRecord = { _id: string; name: string; startTime: string; endTime: string; endsNextDay: boolean; breakMinutes: number; gracePeriodMinutes: number; workDays: number[]; isActive: boolean };
export type ShiftAssignmentRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; shift: WorkShiftRecord; effectiveFrom: string; effectiveTo?: string | null };
export type MyShiftAssignmentsResponse = { items: ShiftAssignmentRecord[]; currentAssignment: ShiftAssignmentRecord | null; asOfDate: string | null; timeZoneConfigured: boolean };
export type ShiftChangeRequestRecord = { _id: string; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; currentAssignment: string; currentShift: WorkShiftRecord; requestedShift: WorkShiftRecord; startDate: string; endDate?: string | null; reason: string; attachment?: string | { _id: string; originalName: string; contentType: string }; status: 'pending' | 'processing' | 'approved' | 'rejected' | 'cancelled'; reviewedBy?: { name: string; role: string }; reviewedAt?: string; reviewRemarks?: string; decisionHistory: Array<{ action: string; actor: string | { name: string; role: string }; at: string; remarks?: string }> ; createdAt: string };
export type NotificationRecord = { _id: string; title: string; message: string; category: 'general' | 'leave' | 'shift' | 'attendance' | 'payroll' | 'holiday' | 'company'; priority: 'normal' | 'important' | 'urgent'; isAnnouncement: boolean; readAt: string | null; startsAt: string; expiresAt?: string | null; createdAt: string };
export type PaymentStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'reversed';
export type SandboxPayment = { _id: string; payroll: string | { _id: string; month: string; status: string; net: number; currency: string }; employee: string | { _id: string; name: string; employeeId?: string; department?: string }; amountPaise: number; currency: string; status: PaymentStatus; mode: 'test'; provider: 'razorpay'; providerOrderId?: string; providerPaymentId?: string; transactionReference?: string; verifiedAt?: string; failureReason?: string; events?: Array<{ type: string; status: string; note?: string; at: string }> };
export type SandboxPaymentBatch = { _id: string; month: string; mode: 'test'; provider: 'razorpay'; status: string; currency: string; totals: { totalPaise: number; paid: number; pending: number; processing: number; failed: number; cancelled: number; reversed: number }; payments: SandboxPayment[]; sandboxConfigured: boolean; notice: string; createdAt: string };

export type FaceAction = "check-in" | "check-out";
  export type FaceChallenge = { challengeId: string; action: FaceAction; type: "blink" | "turn_left" | "turn_right"; expiresAt: string };
export type FaceStatus = { enrolled: boolean; storedEnrollment?: boolean; available?: boolean; status: "active" | "re-enrollment-required" | "not-enrolled" | "unavailable"; enrolledAt: string | null; consentGivenAt: string | null; consentVersion: string | null; currentConsentVersion: string; modelVersion: string };
export type FaceAttendanceResult = { success: true; action: FaceAction; serverTimestamp: string; attendance: BackendAttendance };
export type FaceAttempt = { _id: string; employee?: { _id?: string; name: string; employeeId?: string }; success: boolean; reason?: string; createdAt: string };
export type FaceStatusEmployee = BackendEmployee & { enrolled: boolean; storedEnrollment?: boolean; available?: boolean; status: FaceStatus["status"]; enrolledAt: string | null };
export type FaceSummaryAttendance = { date: string; checkIn: string | null; checkOut: string | null; method: AttendanceMethod; checkInMethod: AttendanceMethod | null; checkOutMethod: AttendanceMethod | null };
export type FaceSummaryEmployee = { user: { id: string; name: string; employeeId: string | null; department: string | null }; enrolled: boolean; enrolledAt: string | null; attendance: FaceSummaryAttendance[] };
export type FaceSummaryResponse = { available: boolean; items: FaceSummaryEmployee[]; total: number; page: number; limit: number; pages: number };
export type FaceAttemptListResponse = { items: FaceAttempt[]; total: number; page: number; pages: number };

export type AttendanceListFilters = {
  from?: string;
  to?: string;
  employee?: string;
  status?: AttendanceStatus;
  method?: AttendanceMethod;
  source?: AttendanceSource;
  machine?: string;
  location?: string;
};

export type ManualAttendanceInput = {
  employeeId: string;
  date: string;
  checkIn?: string;
  checkOut?: string;
};

export type ManualAttendanceResponse = { item: BackendAttendance };

export type DeviceCredential = {
  id: string;
  label: string;
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
  lastUsedAt?: string;
  createdAt: string;
};

export type AttendancePolicy = {
  isConfigured: boolean;
  configurationIssues?: string[];
  timeZone: string | null;
  attendanceMode: "office_only" | "office_or_approved_outdoor" | null;
  maxLocationAccuracyMeters: number | null;
  gracePeriodMinutes: number | null;
  standardDailyHours: number | null;
};

export type CompanyPrivacySettings = {
  companyName: string;
  privacyRetentionText: string;
  privacyContactName: string;
  privacyContactEmail: string;
  privacyLastUpdated: string | null;
};

export type AttendanceMachineRecord = {
  _id: string;
  name: string;
  serialNumber: string;
  workLocation: string | { _id: string; name: string; type: 'office' | 'client_site'; isActive?: boolean };
  timeZone: string;
  modelNote: string;
  isActive: boolean;
  lastSeenAt?: string;
  lastPunchAt?: string;
  lastUserSyncAt?: string | null;
  mappedEmployeeCount?: number;
  status: string;
};

export type AttendanceMachineMapping = {
  _id: string;
  employee: { _id: string; employeeId: string; name: string; department?: string; role: ApiUser['role']; isActive: boolean };
  deviceUserId: string;
  cardNumber?: string;
  attendanceMode: 'office_machine' | 'onsite_phone' | 'either';
  isActive: boolean;
  lastPunchAt?: string | null;
  machine?: { _id: string; name: string; serialNumber: string; workLocation?: string | { _id: string; name: string } };
};
export type RawPunchEventRecord = {
  _id: string;
  machine: string | { _id: string; name: string; serialNumber: string; workLocation?: string | { _id: string; name: string } };
  serialNumber: string;
  deviceUserId: string;
  deviceTime: string;
  serverTime: string;
  verifyType: 'face' | 'card' | 'pin' | 'other';
  status: 'processed' | 'unmapped' | 'duplicate' | 'rejected' | 'error';
  reason: string;
  clockDrift: boolean;
  clockDriftMs: number;
  lowConfidence: boolean;
  rawLine?: string;
  attendance?: string | { _id: string; date: string; checkIn?: string; checkOut?: string } | null;
  dismissedAt?: string | null;
};

export type WorkLocationInput = {
  name: string;
  type: "office" | "client_site";
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive?: boolean;
};
export type SetupStatusItem = { key: string; label: string; complete: boolean; page: string; detail: string };
export type AttendanceReportRow = { employeeId: string; name: string; employeeCode: string; role: ApiUser['role']; department: string; present: number; absent: number; late: number; leave: number; overtimeHours: number; attendancePercent: number; scheduledDays: number; otherLocationPunches?: number };
export type AttendanceReportDay = { date: string; present: number; absent: number; late: number; leave: number; overtimeHours: number; attendancePercent: number; scheduledDays: number };

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export function getStoredToken(): string | null {
  return typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY);
}

export function storeToken(token: string): void {
  if (typeof window !== "undefined") window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window !== "undefined") window.localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { authenticated?: boolean } = {},
): Promise<T> {
  const authenticated = options.authenticated ?? true;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const token = authenticated ? getStoredToken() : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Unable to reach the Shashwat Hardware server. Check that it is running and try again.", 0);
  }

  if (response.status === 401 && authenticated) {
    clearStoredToken();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null && "message" in payload && typeof payload.message === "string"
        ? payload.message
        : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export const authApi = {
  async login(email: string, password: string) {
    return apiRequest<{ token: string; user: ApiUser }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) },
      { authenticated: false },
    );
  },
  me() {
    return apiRequest<{ user: ApiUser }>("/auth/me");
  },
  changePassword(currentPassword: string, newPassword: string) {
    return apiRequest<{ message: string; user: ApiUser }>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

export const profileApi = {
  update(input: { name?: string; phone?: string }) {
    return apiRequest<{ user: ApiUser & { phone?: string } }>("/profile/me", { method: "PATCH", body: JSON.stringify(input) });
  },
};

export const employeeApi = {
  list({ page = 1, limit = 20, search, location, department }: { page?: number; limit?: number; search?: string; location?: string; department?: string } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search?.trim()) params.set("search", search.trim());
    if (location?.trim()) params.set("location", location.trim());
    if (department?.trim()) params.set("department", department.trim());
    return apiRequest<EmployeeListResponse>(`/employees?${params.toString()}`);
  },
  departments() {
    return apiRequest<{ items: string[] }>("/employees/departments");
  },
  create(input: EmployeeInput) {
    return apiRequest<{ user: EmployeeMutationUser; temporaryPassword: string }>("/employees", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  previewIdMigration() {
    return apiRequest<EmployeeCodeMigrationPreview>("/employees/id-migration-preview");
  },
  update(employeeId: string, input: Partial<EmployeeInput>) {
    return apiRequest<{ user: EmployeeMutationUser }>(`/employees/${encodeURIComponent(employeeId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },
  setPrimaryLocation(employeeObjectId: string, locationId: string) {
    return apiRequest<{ employee: Pick<BackendEmployee, '_id' | 'employeeId' | 'primaryWorkLocation'> }>(`/employees/${encodeURIComponent(employeeObjectId)}/primary-location`, {
      method: 'PATCH',
      body: JSON.stringify({ locationId }),
    });
  },
  setDepartmentPrimaryLocation(department: string, locationId: string) {
    return apiRequest<{ matchedCount: number; modifiedCount: number }>('/employees/primary-location/department', {
      method: 'PUT',
      body: JSON.stringify({ department, locationId }),
    });
  },
  profile360(employeeId: string, month?: string) {
    const query = month ? `?month=${encodeURIComponent(month)}` : '';
    return apiRequest<Employee360Record>(`/employees/${encodeURIComponent(employeeId)}/360${query}`);
  },
  deactivate(employeeId: string) {
    return apiRequest<{ success: true }>(`/employees/${encodeURIComponent(employeeId)}`, {
      method: "DELETE",
    });
  },
};

export const attendanceApi = {
  list(filters: AttendanceListFilters = {}) {
    const params = new URLSearchParams();
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (filters.employee) params.set("employee", filters.employee);
    if (filters.status) params.set("status", filters.status);
    if (filters.method) params.set("method", filters.method);
    if (filters.source) params.set("source", filters.source);
    if (filters.machine) params.set("machine", filters.machine);
    if (filters.location) params.set("location", filters.location);
    const query = params.size ? `?${params.toString()}` : "";
    return apiRequest<AttendanceListResponse>(`/attendance${query}`);
  },
  mine() {
    return apiRequest<AttendanceListResponse>("/attendance/me");
  },
  createManual(input: ManualAttendanceInput) {
    return apiRequest<ManualAttendanceResponse>("/attendance/manual", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  requestCorrection(input: { date: string; checkIn?: string; checkOut?: string; reason: string }) {
    return apiRequest<{ item: AttendanceCorrection }>('/attendance/corrections', { method: 'POST', body: JSON.stringify(input) });
  },
  myCorrections() { return apiRequest<{ items: AttendanceCorrection[] }>('/attendance/corrections/me'); },
  corrections() { return apiRequest<{ items: AttendanceCorrection[] }>('/attendance/corrections'); },
  decideCorrection(id: string, decision: 'approve' | 'reject', reviewNote?: string) {
    return apiRequest<{ item: AttendanceCorrection; attendance?: BackendAttendance }>(`/attendance/corrections/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, ...(reviewNote ? { reviewNote } : {}) }) });
  },
};

export const faceApi = {
  enroll(input: { descriptors: number[][]; consent: true; consentVersion: string; modelVersion: string }) {
    return apiRequest<{ success: true; enrolled: true; enrolledAt: string; consentVersion: string; modelVersion: string }>("/face/enroll", { method: "POST", body: JSON.stringify(input) });
  },
  challenge(action: FaceAction) { return apiRequest<FaceChallenge>("/face/challenge", { method: "POST", body: JSON.stringify({ action }) }); },
  verifyAttendance(input: { descriptor: number[]; challengeId: string; action: FaceAction; location: { latitude: number; longitude: number; accuracy: number } }) {
    return apiRequest<FaceAttendanceResult>("/face/verify-attendance", { method: "POST", body: JSON.stringify(input) });
  },
  statusMe() { return apiRequest<FaceStatus>("/face/status/me"); },
  statusList() { return apiRequest<{ available: boolean; items: FaceStatusEmployee[] }>("/face/status"); },
  summary(filters: { from?: string; to?: string; employee?: string; page?: number; limit?: number } = {}) { const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== undefined && value !== '') as Array<[string, string]>); return apiRequest<FaceSummaryResponse>(`/face/summary${params.size ? `?${params}` : ''}`); },
  remove(employeeId?: string) {
    return apiRequest<{ success: true }>(employeeId ? `/face/enroll/${encodeURIComponent(employeeId)}` : "/face/enroll/me", { method: "DELETE" });
  },
  attempts(page = 1, limit = 20) { return apiRequest<FaceAttemptListResponse>(`/face/attempts?page=${page}&limit=${limit}`); },
};

export const userApi = {
  list() { return apiRequest<{ items: ManagedUser[] }>("/users"); },
  updateRole(userId: string, role: "hr" | "employee") {
    return apiRequest<{ user: ApiUser }>(`/users/${encodeURIComponent(userId)}/role`, { method: "PATCH", body: JSON.stringify({ role }) });
  },
};

export const deviceApi = {
  registrationOptions(currentPassword: string) {
    return apiRequest<{ options: Record<string, unknown> }>("/devices/webauthn/registration-options", { method: "POST", body: JSON.stringify({ currentPassword }) });
  },
  verifyRegistration(response: Record<string, unknown>, label: string) {
    return apiRequest<{ item: DeviceCredential }>("/devices/webauthn/registration-verify", { method: "POST", body: JSON.stringify({ response, label }) });
  },
  list() { return apiRequest<{ items: DeviceCredential[] }>("/devices"); },
  revoke(deviceId: string, currentPassword: string) {
    return apiRequest<{ success: true }>(`/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE", body: JSON.stringify({ currentPassword }) });
  },
  reportLost(deviceId: string, currentPassword: string) {
    return apiRequest<{ success: true }>(`/devices/${encodeURIComponent(deviceId)}/report-lost`, { method: "POST", body: JSON.stringify({ currentPassword }) });
  },
  listAll() { return apiRequest<{ items: Array<DeviceCredential & { employee: ApiUser | null; revokedAt?: string }> }>("/admin/devices"); },
  revokeEmployee(employeeId: string, deviceId: string) {
    return apiRequest<{ success: true }>(`/admin/devices/${encodeURIComponent(employeeId)}/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
  },
  attendanceOptions(action: "check-in" | "check-out") {
    return apiRequest<{ challengeId: string; options: Record<string, unknown>; action: "check-in" | "check-out"; expiresAt: string }>("/attendance/device/options", { method: "POST", body: JSON.stringify({ action }) });
  },
  verifyAttendance(challengeId: string, response: Record<string, unknown>, location: { latitude: number; longitude: number; accuracy: number }) {
    return apiRequest<{ success: true; action: "check-in" | "check-out"; attendance: BackendAttendance }>("/attendance/device/verify", { method: "POST", body: JSON.stringify({ challengeId, response, location }) });
  },
};

export const locationApi = {
  policy() { return apiRequest<{ policy: AttendancePolicy }>("/attendance/policy"); },
  updatePolicy(policy: Omit<AttendancePolicy, "isConfigured">) {
    return apiRequest<{ policy: AttendancePolicy }>("/attendance/policy", { method: "PATCH", body: JSON.stringify(policy) });
  },
  list() { return apiRequest<{ items: Array<WorkLocationInput & { _id: string; isActive: boolean }> }>("/locations"); },
  create(input: WorkLocationInput) { return apiRequest<{ item: WorkLocationInput & { _id: string } }>("/locations", { method: "POST", body: JSON.stringify(input) }); },
  update(id: string, input: Partial<WorkLocationInput>) { return apiRequest<{ item: WorkLocationInput & { _id: string; isActive: boolean } }>(`/locations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) }); },
  deactivate(id: string) { return apiRequest<{ success: true }>(`/locations/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  assignments() { return apiRequest<{ items: unknown[] }>("/work-assignments"); },
  createAssignment(input: { employeeId: string; locationId: string; startsAt: string; endsAt: string; purpose: string }) {
    return apiRequest<{ item: unknown }>("/work-assignments", { method: "POST", body: JSON.stringify(input) });
  },
};

export const privacyApi = {
  get() { return apiRequest<{ settings: CompanyPrivacySettings }>('/company/privacy'); },
  update(settings: Omit<CompanyPrivacySettings, 'privacyLastUpdated'>) {
    return apiRequest<{ settings: CompanyPrivacySettings }>('/company/privacy', { method: 'PATCH', body: JSON.stringify(settings) });
  },
};

export const attendanceMachineApi = {
  list() { return apiRequest<{ items: AttendanceMachineRecord[] }>('/attendance-machines'); },
  create(input: { name: string; serialNumber: string; workLocation: string; timeZone: string; modelNote: string; isActive: boolean }) {
    return apiRequest<{ item: AttendanceMachineRecord }>('/attendance-machines', { method: 'POST', body: JSON.stringify(input) });
  },
  update(id: string, input: Partial<{ name: string; serialNumber: string; workLocation: string; timeZone: string; modelNote: string; isActive: boolean }>) {
    return apiRequest<{ item: AttendanceMachineRecord }>(`/attendance-machines/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
  },
  mappings(id: string) { return apiRequest<{ items: AttendanceMachineMapping[] }>(`/attendance-machines/${encodeURIComponent(id)}/mappings`); },
  employeeMappings(id: string) { return apiRequest<{ items: AttendanceMachineMapping[] }>(`/attendance-machines/employees/${encodeURIComponent(id)}/mappings`); },
  createMapping(id: string, input: { employeeId: string; deviceUserId?: string; numericDeviceUserId?: string; cardNumber?: string; attendanceMode: AttendanceMachineMapping['attendanceMode'] }) {
    return apiRequest<{ item: AttendanceMachineMapping }>(`/attendance-machines/${encodeURIComponent(id)}/mappings`, { method: 'POST', body: JSON.stringify(input) });
  },
  updateMapping(machineId: string, mappingId: string, input: Partial<{ employeeId: string; deviceUserId: string; numericDeviceUserId: string; cardNumber: string; attendanceMode: AttendanceMachineMapping['attendanceMode']; isActive: boolean }>) {
    return apiRequest<{ item: AttendanceMachineMapping }>(`/attendance-machines/${encodeURIComponent(machineId)}/mappings/${encodeURIComponent(mappingId)}`, { method: 'PATCH', body: JSON.stringify(input) });
  },
  punches(id: string, limit = 30) {
    return apiRequest<{ items: RawPunchEventRecord[] }>(`/attendance-machines/${encodeURIComponent(id)}/punches?limit=${limit}`);
  },
  review(limit = 50, location?: string) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (location) params.set('location', location);
    return apiRequest<{ items: RawPunchEventRecord[] }>(`/attendance-machines/review?${params.toString()}`);
  },
  retryPunch(id: string) {
    return apiRequest<{ status: RawPunchEventRecord['status'] }>(`/attendance-machines/events/${encodeURIComponent(id)}/retry`, { method: 'POST' });
  },
  dismissPunch(id: string) {
    return apiRequest<{ status: 'dismissed' }>(`/attendance-machines/events/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
  },
  users(machineId: string) {
    return apiRequest<MachineUserList>(`/attendance-machines/${encodeURIComponent(machineId)}/users`);
  },
  refreshUsers(machineId: string) {
    return apiRequest<{ command: DeviceCommandRecord }>(`/attendance-machines/${encodeURIComponent(machineId)}/users/refresh`, { method: 'POST' });
  },
  linkUser(machineId: string, userId: string, input: { employeeId: string; attendanceMode?: AttendanceMachineMapping['attendanceMode'] }) {
    return apiRequest<{ item: MachineUserRecord; mappingCreated: boolean; retry: MachineUserRetrySummary }>(`/attendance-machines/${encodeURIComponent(machineId)}/users/${encodeURIComponent(userId)}/link`, { method: 'POST', body: JSON.stringify(input) });
  },
  ignoreUser(machineId: string, userId: string) {
    return apiRequest<{ item: MachineUserRecord }>(`/attendance-machines/${encodeURIComponent(machineId)}/users/${encodeURIComponent(userId)}/ignore`, { method: 'POST' });
  },
  createEmployeeFromUser(machineId: string, userId: string, input: MachineUserEmployeeInput) {
    return apiRequest<{ user: EmployeeMutationUser; temporaryPassword: string; item: MachineUserRecord; linked: boolean; linkError?: string; retry?: MachineUserRetrySummary }>(`/attendance-machines/${encodeURIComponent(machineId)}/users/${encodeURIComponent(userId)}/create-employee`, { method: 'POST', body: JSON.stringify(input) });
  },
  revealCredential(machineId: string, userId: string, reason: string) {
    return apiRequest<{ credential: string }>(`/attendance-machines/${encodeURIComponent(machineId)}/users/${encodeURIComponent(userId)}/credential`, { method: 'POST', body: JSON.stringify({ reason }) });
  },
  commands(machineId: string) {
    return apiRequest<{ items: DeviceCommandRecord[] }>(`/attendance-machines/${encodeURIComponent(machineId)}/commands`);
  },
  capture(machineId: string) {
    return apiRequest<{ capture: TrafficCaptureState; items: TrafficCaptureRecord[] }>(`/attendance-machines/${encodeURIComponent(machineId)}/capture`);
  },
  setCapture(machineId: string, enabled: boolean) {
    return apiRequest<{ capture: TrafficCaptureState }>(`/attendance-machines/${encodeURIComponent(machineId)}/capture`, { method: 'PUT', body: JSON.stringify({ enabled }) });
  },
};

export type MachineUserRecord = {
  _id: string;
  machine: string;
  serialNumber: string;
  deviceUserId: string;
  name: string;
  cardNumber: string;
  privilege: number | null;
  group: string;
  credentialPresent: boolean;
  credentialUpdatedAt?: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  status: 'pending' | 'linked' | 'ignored';
  employee?: string | { _id: string; employeeId?: string; name: string; department?: string; isActive?: boolean } | null;
  linkedAt?: string | null;
  ignoredAt?: string | null;
};

export type MachineUserList = {
  items: MachineUserRecord[];
  counts: Record<MachineUserRecord['status'], number>;
  lastUserSyncAt: string | null;
  hasReceivedUsers: boolean;
  credentialEncryptionConfigured: boolean;
};

export type MachineUserRetrySummary = { attempted: number; processed: number; unmapped: number; rejected: number; error: number };

export type MachineUserEmployeeInput = {
  email: string;
  role: 'hr' | 'employee';
  department: string;
  designation: string;
  joiningDate: string;
  name?: string;
  phone?: string;
  attendanceMode?: AttendanceMachineMapping['attendanceMode'];
};

export type DeviceCommandRecord = {
  _id: string;
  commandId: number;
  kind: 'query-users';
  commandText: string;
  status: 'queued' | 'sent' | 'acknowledged' | 'failed';
  createdAt: string;
  sentAt?: string | null;
  acknowledgedAt?: string | null;
  failedAt?: string | null;
  returnCode?: number | null;
  failureReason?: string;
  reply?: string;
};

export type TrafficCaptureState = {
  enabled: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  requestCount: number;
  maxRequests: number;
  stoppedAt: string | null;
  stopReason: '' | 'manual' | 'time-limit' | 'request-limit';
};

export type TrafficCaptureRecord = {
  _id: string;
  receivedAt: string;
  method: string;
  path: string;
  query: { table: string; options: string; SN: string };
  contentLength: number;
  bodyPreview: string;
  responseStatus: number | null;
};

export const dashboardApi = {
  overview(location?: string) {
    const query = location ? `?location=${encodeURIComponent(location)}` : '';
    return apiRequest<{
      totalEmployees: number;
      activeEmployees: number;
      presentToday: number | null;
      attendancePolicyConfigured: boolean;
      faceMatchingAvailable?: boolean;
      faceEnrolled: number;
      failedAttemptsToday: number;
      recent: BackendAttendance[];
      locationId: string | null;
      machinesOnline: number;
      machinesOffline: number;
      unmappedPunchesInReview: number;
      employeesNeedingSetup: number;
      locations: Array<{ _id: string; name: string; isActive: boolean }>;
      locationSummaries: Array<{
        location: { _id: string; name: string };
        employeeCount: number;
        machinesOnline: number;
        machinesOffline: number;
        presentToday: number | null;
        absentToday: number | null;
      }>;
    }>(`/dashboard${query}`);
  },
};

export const setupApi = {
  status() { return apiRequest<{ items: SetupStatusItem[] }>("/setup/status"); },
  employeeReadiness(filters: { location?: string; department?: string } = {}) {
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => Boolean(value)) as Array<[string, string]>);
    return apiRequest<EmployeeSetupReadiness>(`/employees/setup-readiness${params.size ? `?${params}` : ''}`);
  },
};

export const reportApi = {
  attendance(from: string, to: string, department?: string, trendEmployeeId?: string, filters: { source?: AttendanceSource; location?: string } = {}) {
    const params = new URLSearchParams({ from, to });
    if (department) params.set("department", department);
    if (trendEmployeeId) params.set("trendEmployeeId", trendEmployeeId);
    if (filters.source) params.set('source', filters.source);
    if (filters.location) params.set('location', filters.location);
    return apiRequest<{
      rows: AttendanceReportRow[];
      daily: AttendanceReportDay[];
      employeeDaily: Array<{ employeeId: string; name: string; department: string; daily: AttendanceReportDay[] }>;
      departments: string[];
      range: { from: string; to: string };
    }>(`/reports/attendance?${params}`);
  },
};

export const auditApi = {
  list(page = 1, limit = 50) {
    return apiRequest<{ items: AuditEvent[]; total: number; page: number; pages: number }>(`/audit?page=${page}&limit=${limit}`);
  },
};

export const workforceApi = {
  leavePolicy() { return apiRequest<{ policy: { isConfigured: boolean; leaveTypes: LeaveType[] } }>('/leave/policy'); },
  updateLeavePolicy(leaveTypes: LeaveType[]) { return apiRequest<{ policy: { isConfigured: boolean; leaveTypes: LeaveType[] } }>('/leave/policy', { method: 'PATCH', body: JSON.stringify({ leaveTypes }) }); },
  requestLeave(input: { leaveTypeCode: string; startDate: string; endDate: string; reason: string }) { return apiRequest<{ item: LeaveRequestRecord }>('/leave/requests', { method: 'POST', body: JSON.stringify(input) }); },
  myLeave() { return apiRequest<{ items: LeaveRequestRecord[] }>('/leave/requests/me'); },
  leaveRequests() { return apiRequest<{ items: LeaveRequestRecord[] }>('/leave/requests'); },
  decideLeave(id: string, decision: 'approve' | 'reject') { return apiRequest<{ item: LeaveRequestRecord }>(`/leave/requests/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }); },
  requestOvertime(input: { date: string; hours: number; reason: string }) { return apiRequest<{ item: OvertimeRequestRecord }>('/overtime/requests', { method: 'POST', body: JSON.stringify(input) }); },
  myOvertime() { return apiRequest<{ items: OvertimeRequestRecord[] }>('/overtime/requests/me'); },
  overtimeRequests() { return apiRequest<{ items: OvertimeRequestRecord[] }>('/overtime/requests'); },
  decideOvertime(id: string, decision: 'approve' | 'reject') { return apiRequest<{ item: OvertimeRequestRecord }>(`/overtime/requests/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }); },
};

async function leaveFileRequest(path: string, init: RequestInit): Promise<Response> {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } });
  if (response.status === 401) { clearStoredToken(); if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)); }
  if (!response.ok) { const body = await response.json().catch(() => null) as { message?: string } | null; throw new Error(body?.message || `Request failed with status ${response.status}`); }
  return response;
}

export const leaveApi = {
  policy() { return apiRequest<{ policy: LeavePolicyRecord }>('/leave/policy'); },
  savePolicy(leaveTypes: LeaveType[]) { return apiRequest<{ policy: LeavePolicyRecord }>('/leave/policy', { method: 'PATCH', body: JSON.stringify({ leaveTypes }) }); },
  approvePolicy(reason: string) { return apiRequest<{ policy: LeavePolicyRecord }>('/leave/policy/approve', { method: 'POST', body: JSON.stringify({ reason, confirmCompanyApproval: true }) }); },
  previewDays(startDate: string, endDate: string, duration: 'full' | 'half_am' | 'half_pm' = 'full') { const query = new URLSearchParams({ startDate, endDate, duration }); return apiRequest<{ calendar: { code: string; name: string; weeklyOffDays: number[] }; days: LeaveRequestRecord['dateBreakdown']; requestedDays: number }>(`/leave/calendar/days?${query}`); },
  async uploadAttachment(file: File) { const response = await leaveFileRequest('/leave/attachments', { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': file.name.replace(/[^\x20-\x7E]/g, '_') }, body: file }); return response.json() as Promise<{ attachment: { _id: string; originalName: string; contentType: string } }>; },
  async downloadAttachment(id: string) { return (await leaveFileRequest(`/leave/attachments/${encodeURIComponent(id)}`, {})).blob(); },
  request(input: { leaveTypeCode: string; startDate: string; endDate: string; duration: 'full' | 'half_am' | 'half_pm'; reason: string; attachmentId?: string }) { return apiRequest<{ item: LeaveRequestRecord }>('/leave/requests', { method: 'POST', body: JSON.stringify(input) }); },
  myRequests() { return apiRequest<{ items: LeaveRequestRecord[] }>('/leave/requests/me'); },
  requests() { return apiRequest<{ items: LeaveRequestRecord[] }>('/leave/requests'); },
  cancel(id: string) { return apiRequest<{ item: LeaveRequestRecord }>(`/leave/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' }); },
  decide(id: string, decision: 'approve' | 'reject', remarks?: string) { return apiRequest<{ item: LeaveRequestRecord }>(`/leave/requests/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, ...(remarks ? { remarks } : {}) }) }); },
  myBalance() { return apiRequest<{ year: number; balances: LeaveBalanceRecord[]; ledger: LeaveLedgerRecord[] }>('/leave/balances/me'); },
  balances(employeeId?: string) { return apiRequest<{ items: Array<{ employee: Pick<BackendEmployee, '_id' | 'name' | 'employeeId' | 'department'>; year: number; balances: LeaveBalanceRecord[] }> }>(`/leave/balances${employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : ''}`); },
  myLedger() { return apiRequest<{ items: LeaveLedgerRecord[] }>('/leave/ledger/me'); },
  ledger(employeeId: string) { return apiRequest<{ items: LeaveLedgerRecord[] }>(`/leave/balances/${encodeURIComponent(employeeId)}/ledger`); },
  adjust(employeeId: string, input: { leaveTypeCode: string; year: number; days: number; reason: string }) { return apiRequest('/leave/balances/' + encodeURIComponent(employeeId) + '/adjustments', { method: 'POST', body: JSON.stringify(input) }); },
  accrue(period: string) { return apiRequest<{ period: string; created: number; skipped: number; employees: number }>('/leave/accruals', { method: 'POST', body: JSON.stringify({ period }) }); },
  calendars() { return apiRequest<{ items: LeaveCalendarRecord[] }>('/leave/calendars'); },
  createCalendar(input: Omit<LeaveCalendarRecord, '_id'>) { return apiRequest<{ item: LeaveCalendarRecord }>('/leave/calendars', { method: 'POST', body: JSON.stringify(input) }); },
  updateCalendar(id: string, input: Partial<Omit<LeaveCalendarRecord, '_id'>>) { return apiRequest<{ item: LeaveCalendarRecord }>(`/leave/calendars/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }); },
  deactivateCalendar(id: string) { return apiRequest(`/leave/calendars/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
  holidays(calendarId?: string) { return apiRequest<{ items: HolidayRecord[] }>(`/leave/holidays${calendarId ? `?calendarId=${encodeURIComponent(calendarId)}` : ''}`); },
  createHoliday(input: { calendarId: string; date: string; name: string; departments: string[]; locations: string[] }) { return apiRequest<{ item: HolidayRecord }>('/leave/holidays', { method: 'POST', body: JSON.stringify(input) }); },
  updateHoliday(id: string, input: Partial<{ date: string; name: string; departments: string[]; locations: string[]; isActive: boolean }>) { return apiRequest<{ item: HolidayRecord }>(`/leave/holidays/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }); },
  deactivateHoliday(id: string) { return apiRequest(`/leave/holidays/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
};

export const payrollApi = {
  settings() { return apiRequest<{ settings: PayrollSettings }>('/payroll/settings'); },
  updateSettings(input: Omit<PayrollSettings, 'isConfigured'>) { return apiRequest<{ settings: PayrollSettings }>('/payroll/settings', { method: 'PATCH', body: JSON.stringify(input) }); },
  structures(employeeId?: string) { return apiRequest<{ items: SalaryStructureRecord[] }>(`/salary-structures${employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : ''}`); },
  myStructures() { return apiRequest<{ items: SalaryStructureRecord[] }>('/salary-structures/me'); },
  createStructure(input: { employeeId: string; basic: number; hra: number; professionalTax: number; overtimeRatePerHour: number; allowances: PayrollComponent[]; deductions: PayrollComponent[]; effectiveFrom: string }) { return apiRequest<{ item: SalaryStructureRecord }>('/salary-structures', { method: 'POST', body: JSON.stringify(input) }); },
  endStructure(id: string, effectiveTo: string) { return apiRequest<{ item: SalaryStructureRecord }>(`/salary-structures/${encodeURIComponent(id)}/end-date`, { method: 'PATCH', body: JSON.stringify({ effectiveTo }) }); },
  precheck(month: string) { return apiRequest<PayrollPrecheck>(`/payroll/precheck?month=${encodeURIComponent(month)}`); },
  preview(month: string, employeeId: string) { return apiRequest<{ item: PayrollRecord }>('/payroll/preview', { method: 'POST', body: JSON.stringify({ month, employeeId }) }); },
  generate(month: string, reason?: string) { return apiRequest<{ run: PayrollRun; items: PayrollRecord[] }>('/payroll/generate', { method: 'POST', body: JSON.stringify({ month, ...(reason ? { reason } : {}) }) }); },
  list(month: string) { return apiRequest<{ items: PayrollRecord[]; run: PayrollRun | null }>(`/payroll?month=${encodeURIComponent(month)}`); },
  review(id: string) { return apiRequest<{ item: PayrollRecord; run: PayrollRun | null }>(`/payroll/${encodeURIComponent(id)}/review`, { method: 'POST' }); },
  adjust(id: string, reason: string, adjustments: Array<{ type: 'earning' | 'deduction'; name: string; amount: number }>) { return apiRequest<{ item: PayrollRecord }>(`/payroll/${encodeURIComponent(id)}/adjustments`, { method: 'PATCH', body: JSON.stringify({ reason, adjustments }) }); },
  finalize(month: string) { return apiRequest<{ run: PayrollRun }>(`/payroll/${encodeURIComponent(month)}/finalize`, { method: 'POST' }); },
  reverse(id: string, reason: string) { return apiRequest<{ item: PayrollRecord }>(`/payroll/${encodeURIComponent(id)}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }); },
  revisions(id: string) { return apiRequest<{ items: PayrollRevisionRecord[] }>(`/payroll/${encodeURIComponent(id)}/revisions`); },
  myPayslips() { return apiRequest<{ items: PayrollRecord[] }>('/payroll/me'); },
  async payslip(id: string): Promise<Blob> {
    const token = getStoredToken(); const response = await fetch(`${API_BASE_URL}/payroll/${encodeURIComponent(id)}/payslip`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (response.status === 401) { clearStoredToken(); if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)); }
    if (!response.ok) { const payload = await response.json().catch(() => null) as { message?: string } | null; throw new Error(payload?.message || `Request failed with status ${response.status}`); }
    return response.blob();
  },
};

export const shiftApi = {
  list() { return apiRequest<{ items: WorkShiftRecord[] }>('/shifts'); },
  availableForEmployee() { return apiRequest<{ items: WorkShiftRecord[] }>('/shifts/available'); },
  create(input: Omit<WorkShiftRecord, '_id' | 'isActive'>) { return apiRequest<{ item: WorkShiftRecord }>('/shifts', { method: 'POST', body: JSON.stringify(input) }); },
  deactivate(id: string) { return apiRequest<{ success: true }>(`/shifts/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
  assignments() { return apiRequest<{ items: ShiftAssignmentRecord[] }>('/shift-assignments'); },
  myAssignments() { return apiRequest<MyShiftAssignmentsResponse>('/shift-assignments/me'); },
  assign(input: { employeeId: string; shiftId: string; effectiveFrom: string }) { return apiRequest<{ item: ShiftAssignmentRecord }>('/shift-assignments', { method: 'POST', body: JSON.stringify(input) }); },
  myChangeRequests() { return apiRequest<{ items: ShiftChangeRequestRecord[] }>('/shift-change-requests/me'); },
  changeRequests(filters: { status?: string; employeeId?: string; department?: string; shiftId?: string; from?: string; to?: string } = {}) { const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => Boolean(value)) as Array<[string, string]>); return apiRequest<{ items: ShiftChangeRequestRecord[] }>(`/shift-change-requests${query.size ? `?${query}` : ''}`); },
  requestChange(input: { requestedShiftId: string; startDate: string; endDate?: string | null; reason: string; attachmentId?: string }) { return apiRequest<{ item: ShiftChangeRequestRecord }>('/shift-change-requests', { method: 'POST', body: JSON.stringify(input) }); },
  cancelChange(id: string) { return apiRequest<{ item: ShiftChangeRequestRecord }>(`/shift-change-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' }); },
  decideChange(id: string, decision: 'approve' | 'reject', remarks?: string) { return apiRequest<{ item: ShiftChangeRequestRecord }>(`/shift-change-requests/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, ...(remarks ? { remarks } : {}) }) }); },
};

export const notificationApi = {
  list(filters: { page?: number; limit?: number; category?: string; read?: boolean } = {}) { const params = new URLSearchParams(); for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') params.set(key, String(value)); return apiRequest<{ items: NotificationRecord[]; total: number; page: number; pages: number; unread: number }>(`/notifications${params.size ? `?${params}` : ''}`); },
  markRead(id: string) { return apiRequest<{ item: NotificationRecord }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }); },
  markAllRead() { return apiRequest<{ updated: number }>('/notifications/read-all', { method: 'POST' }); },
  announcements() { return apiRequest<{ items: Array<{ _id: string; title: string; message: string; category: string; priority: string; startsAt: string; expiresAt?: string; createdAt: string; recipients: number }> }>('/announcements'); },
  createAnnouncement(input: { title: string; message: string; category: NotificationRecord['category']; priority: NotificationRecord['priority']; audience: 'all' | 'hr' | 'employee' | 'admin' | 'specific' | 'selected' | 'department' | 'role'; userIds?: string[]; employeeIds?: string[]; departments?: string[]; roles?: ApiUser['role'][]; startsAt?: string; expiresAt?: string | null }) { return apiRequest<{ announcement: { id: string; title: string; recipientCount: number; startsAt: string; expiresAt?: string | null } }>('/announcements', { method: 'POST', body: JSON.stringify(input) }); },
};

export const paymentApi = {
  myPayments() { return apiRequest<{ items: SandboxPayment[]; notice: string }>('/payments/me'); },
  batches() { return apiRequest<{ items: SandboxPaymentBatch[] }>('/payroll-payment-batches'); },
  createBatch(month: string) { return apiRequest<{ batch: SandboxPaymentBatch }>('/payroll-payment-batches', { method: 'POST', body: JSON.stringify({ month }) }); },
  batch(id: string) { return apiRequest<{ batch: SandboxPaymentBatch }>(`/payroll-payment-batches/${encodeURIComponent(id)}`); },
  reconcile(id: string) { return apiRequest<{ batch: SandboxPaymentBatch; notice: string }>(`/payroll-payment-batches/${encodeURIComponent(id)}/reconcile`, { method: 'POST' }); },
  createOrder(paymentId: string) { return apiRequest<{ checkout: { key: string; orderId: string; amount: number; currency: string; name: string; description: string; prefill: { name?: string; email?: string } }; notice: string }>(`/payroll-payments/${encodeURIComponent(paymentId)}/order`, { method: 'POST' }); },
  verify(paymentId: string, payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) { return apiRequest<{ payment: SandboxPayment; notice: string }>(`/payroll-payments/${encodeURIComponent(paymentId)}/verify`, { method: 'POST', body: JSON.stringify(payload) }); },
};

export { TOKEN_KEY, UNAUTHORIZED_EVENT };
