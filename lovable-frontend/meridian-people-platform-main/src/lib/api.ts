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
  mustChangePassword?: boolean;
};

export type EmployeeRole = "admin" | "hr" | "employee";
export type EmploymentType = "full-time" | "part-time" | "contract" | "internship";

export type BackendEmployee = {
  _id: string;
  employeeId?: string;
  name: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  joiningDate?: string;
  employmentType?: EmploymentType;
  role: EmployeeRole;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  faceEnrolled: boolean;
};

export type EmployeeInput = {
  name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  joiningDate: string;
  employmentType: EmploymentType;
  role: "hr" | "employee";
  isActive?: boolean;
};

export type EmployeeListResponse = {
  items: BackendEmployee[];
  total: number;
  page: number;
  pages: number;
  departments?: string[];
};

export type UsersListFilters = { page?: number; limit?: number; search?: string };
export type BackendUserAccount = {
  id: string;
  name: string;
  email: string;
  role: EmployeeRole;
  isActive: boolean;
  employeeProfile: null | {
    employeeId: string;
    department?: string;
    designation?: string;
    joiningDate?: string;
    employmentType?: EmploymentType;
  };
};
export type UsersListResponse = { items: BackendUserAccount[]; total: number; page: number; pages: number };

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
  list({ page = 1, limit = 20, search, department }: { page?: number; limit?: number; search?: string; department?: string } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search?.trim()) params.set("search", search.trim());
    if (department?.trim()) params.set("department", department.trim());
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

export const usersApi = {
  list({ page = 1, limit = 10, search }: UsersListFilters = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search?.trim()) params.set("search", search.trim());
    return apiRequest<UsersListResponse>(`/users?${params.toString()}`);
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

export { TOKEN_KEY, UNAUTHORIZED_EVENT };
