const configuredApiUrl = import.meta.env["VITE_API_URL"]?.trim();
export const API_BASE_URL = (configuredApiUrl || "http://localhost:5000/api").replace(/\/+$/, "");

const TOKEN_KEY = "hrms-token";
const UNAUTHORIZED_EVENT = "hrms:unauthorized";

export type ApiUser = {
  id: string;
  employeeId?: string;
  name: string;
  email: string;
  role: "admin" | "hr" | "employee";
  department?: string;
  designation?: string;
};

export type EmployeeRole = "admin" | "hr" | "employee";

export type BackendEmployee = {
  _id: string;
  employeeId?: string;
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
};

export type EmployeeInput = {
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

export type EmployeeMutationUser = {
  id: string;
  employeeId?: string;
  name: string;
  email: string;
  role: EmployeeRole;
  department?: string;
  designation?: string;
};

export type AttendanceStatus = "present" | "half-day" | "absent";
export type AttendanceMethod = "face" | "manual";

export type AttendanceEmployeeReference = string | {
  _id: string;
  name: string;
  employeeId?: string;
  department?: string;
};

export type BackendAttendance = {
  _id: string;
  employee: AttendanceEmployeeReference;
  date: string;
  checkIn?: string;
  checkOut?: string;
  method: AttendanceMethod;
  matchDistance?: number;
  workingHours: number;
  status: AttendanceStatus;
  createdAt?: string;
  updatedAt?: string;
};

export type AttendanceListResponse = { items: BackendAttendance[] };

export type FaceChallenge = { challengeId: string; type: "blink" | "turn_left" | "turn_right"; expiresAt: string };
export type FaceAttendanceResult = { success: true; action: "check-in" | "check-out"; distance: number; attendance: BackendAttendance };
export type FaceAttempt = { _id: string; employee?: { _id?: string; name: string; employeeId?: string }; success: boolean; distance?: number; reason?: string; ip?: string; userAgent?: string; createdAt: string };
export type FaceAttemptListResponse = { items: FaceAttempt[]; total: number; page: number; pages: number };

export type AttendanceListFilters = {
  from?: string;
  to?: string;
  employee?: string;
  status?: AttendanceStatus;
};

export type ManualAttendanceInput = {
  employeeId: string;
  date: string;
  checkIn?: string;
  checkOut?: string;
};

export type ManualAttendanceResponse = { item: BackendAttendance };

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
    throw new ApiError("Unable to reach the Meridian server. Check that it is running and try again.", 0);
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
    return apiRequest<{ message: string }>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

export const employeeApi = {
  list({ page = 1, limit = 20, search }: { page?: number; limit?: number; search?: string } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search?.trim()) params.set("search", search.trim());
    return apiRequest<EmployeeListResponse>(`/employees?${params.toString()}`);
  },
  create(input: EmployeeInput) {
    return apiRequest<{ user: EmployeeMutationUser; temporaryPassword: string }>("/employees", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  update(employeeId: string, input: Partial<EmployeeInput>) {
    return apiRequest<{ user: EmployeeMutationUser }>(`/employees/${encodeURIComponent(employeeId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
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
};

export const faceApi = {
  enroll(descriptors: number[][], consent: true, employeeId?: string) {
    return apiRequest<{ success: true; message: string }>("/face/enroll", { method: "POST", body: JSON.stringify({ descriptors, consent, ...(employeeId ? { employeeId } : {}) }) });
  },
  challenge() { return apiRequest<FaceChallenge>("/face/challenge", { method: "POST" }); },
  verifyAttendance(descriptor: number[], challengeId: string) {
    return apiRequest<FaceAttendanceResult>("/face/verify-attendance", { method: "POST", body: JSON.stringify({ descriptor, challengeId }) });
  },
  statusMe() { return apiRequest<{ enrolled: boolean; enrolledAt: string | null }>("/face/status/me"); },
  statusList() { return apiRequest<{ items: Array<BackendEmployee & { enrolled: boolean; enrolledAt: string | null }> }>("/face/status"); },
  remove(employeeId?: string) {
    return apiRequest<{ success: true }>(employeeId ? `/face/enroll/${encodeURIComponent(employeeId)}` : "/face/enroll/me", { method: "DELETE" });
  },
  attempts(page = 1, limit = 20) { return apiRequest<FaceAttemptListResponse>(`/face/attempts?page=${page}&limit=${limit}`); },
};

export { TOKEN_KEY, UNAUTHORIZED_EVENT };
