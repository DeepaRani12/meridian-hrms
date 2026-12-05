import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FingerprintDemo } from "@/components/meridian/fingerprint-demo";
import { TOKEN_KEY, type ApiUser, type BackendEmployee } from "@/lib/api";
import {
  createInitialFingerprintDemoState, fingerprintSimulationAdapter,
  mapAuthenticatedUserToDemoEmployee, mapDirectoryEmployeeToDemoEmployee,
} from "@/lib/fingerprint-demo";
import { workspaceNavigation } from "@/lib/meridian-data";
import { useAuth } from "@/lib/auth-context";

vi.mock("@/lib/auth-context", () => ({ useAuth: vi.fn() }));

const employeeAccount: ApiUser = {
  id: "mongo-sushma",
  employeeId: "EMP042",
  name: "Sushma Nair",
  email: "sushma@example.com",
  role: "employee",
  department: "Finance",
  designation: "Analyst",
};

const adminAccount: ApiUser = {
  id: "mongo-admin",
  name: "Avery Admin",
  email: "admin@example.com",
  role: "admin",
};

const directoryEmployees: BackendEmployee[] = [
  { _id: "mongo-sushma", employeeId: "EMP042", name: "Sushma Nair", email: "sushma@example.com", department: "Finance", designation: "Analyst", role: "employee", isActive: true, faceEnrolled: false },
  { _id: "mongo-devika", employeeId: "EMP043", name: "Devika Rao", email: "devika@example.com", department: "Engineering", designation: "Engineer", role: "employee", isActive: true, faceEnrolled: false },
  { _id: "mongo-inactive", employeeId: "EMP044", name: "Inactive Person", email: "inactive@example.com", role: "employee", isActive: false, faceEnrolled: false },
  { _id: "mongo-hr", employeeId: "EMP045", name: "HR Colleague", email: "hr@example.com", role: "hr", isActive: true, faceEnrolled: false },
];

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const useAuthMock = vi.mocked(useAuth);
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, "test-session-token");
  useAuthMock.mockReturnValue({ user: employeeAccount, loading: false, login: vi.fn(), changePassword: vi.fn(), updateProfile: vi.fn(), logout: vi.fn() });
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/employees")) return response({ items: directoryEmployees, total: directoryEmployees.length, page: 1, pages: 1 });
    return response({ message: "Unexpected request" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe("fingerprint attendance demo identity and isolation", () => {
  it("shows the authenticated employee profile and scopes all actions and history to that identity", async () => {
    render(<FingerprintDemo />);

    expect(screen.getByText("SIMULATION MODE — SIMULATED BIOMETRIC SCANNER")).toBeInTheDocument();
    expect(screen.queryByText(/\bDEMO\b|Lovable|Meridian/i)).not.toBeInTheDocument();
    expect(await screen.findByText("My authenticated profile")).toBeInTheDocument();
    expect(screen.getByText("Sushma Nair")).toBeInTheDocument();
    expect(screen.getByText("EMP042")).toBeInTheDocument();
    expect(screen.getByText("Finance")).toBeInTheDocument();
    expect(screen.getByText("Analyst")).toBeInTheDocument();
    expect(screen.getByText("sushma@example.com")).toBeInTheDocument();
    expect(screen.queryByLabelText("Attendance selected employee")).not.toBeInTheDocument();
    expect(screen.queryByText("Devika Rao")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "Attendance scan" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate successful scan" }));
    expect(await screen.findByText(/Sushma Nair · EMP042 · Simulated check-in/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Simulation history" }));
    expect(await screen.findByText("My simulated attendance history")).toBeInTheDocument();
    expect(screen.getByText("Sushma Nair")).toBeInTheDocument();
    expect(screen.queryByText("Devika Rao")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("test-session-token");
    expect(sessionStorage.length).toBe(0);
  });

  it("does not substitute an email address when the authenticated account has no employee ID", () => {
    const userWithoutId = { ...employeeAccount };
    delete userWithoutId.employeeId;
    const mapped = mapAuthenticatedUserToDemoEmployee(userWithoutId);
    expect(mapped.employeeId).toBeUndefined();
    expect(mapped.email).toBe("sushma@example.com");
  });

  it("loads Admin employee choices from the real Employee Directory and excludes inactive and non-employee accounts", async () => {
    useAuthMock.mockReturnValue({ user: adminAccount, loading: false, login: vi.fn(), changePassword: vi.fn(), updateProfile: vi.fn(), logout: vi.fn() });
    render(<FingerprintDemo />);

    expect(await screen.findByText("Enrollment status monitoring")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Enrollment" }));
    const picker = await screen.findByLabelText("Directory employee");
    expect(screen.getByRole("option", { name: /Sushma Nair · EMP042/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Devika Rao · EMP043/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Inactive Person/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /HR Colleague/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Priya Nair")).not.toBeInTheDocument();

    fireEvent.change(picker, { target: { value: "mongo-devika" } });
    fireEvent.click(screen.getByRole("tab", { name: "Enrollment" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate successful enrollment" }));
    expect(await screen.findByText(/Simulated enrollment completed for Devika Rao/)).toBeInTheDocument();

    const employeeListCalls = fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/employees"));
    expect(employeeListCalls.length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.some(([input]) => /\/attendance(?:\/|\?|$)/.test(new URL(String(input)).pathname))).toBe(false);
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "POST")).toBe(false);
  });

  it("allows HR to choose a real employee but uses only demo operations", async () => {
    useAuthMock.mockReturnValue({ user: { ...adminAccount, id: "mongo-hr-login", role: "hr", name: "HR Manager" }, loading: false, login: vi.fn(), changePassword: vi.fn(), updateProfile: vi.fn(), logout: vi.fn() });
    render(<FingerprintDemo />);

    expect(await screen.findByText("Enrollment status monitoring")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Attendance scan" }));
    expect(await screen.findByLabelText("Attendance selected employee")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Attendance selected employee"), { target: { value: "mongo-devika" } });
    fireEvent.click(screen.getByRole("button", { name: "Simulate failed scan" }));
    expect(await screen.findByText(/Devika Rao · EMP043 · Simulated scan rejected/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).pathname.includes("/attendance"))).toBe(false);
    expect(fetchMock.mock.calls.some(([, init]) => ["POST", "PATCH", "DELETE"].includes((init as RequestInit | undefined)?.method ?? ""))).toBe(false);
  });

  it("includes the demo route for employee self-attendance and management roles", () => {
    for (const role of ["admin", "hr", "employee"] as const) {
      expect(workspaceNavigation[role].some((item) => item.page === "fingerprint")).toBe(true);
    }
  });

  it("maps backend employees without substituting email for employeeId", () => {
    const backendEmployeeWithoutId = { ...directoryEmployees[0]! };
    delete backendEmployeeWithoutId.employeeId;
    const employee = mapDirectoryEmployeeToDemoEmployee(backendEmployeeWithoutId);
    expect(employee.id).toBe("mongo-sushma");
    expect(employee.employeeId).toBeUndefined();
    expect(employee.email).toBe("sushma@example.com");
  });

  it("starts with no synthetic employee history and creates check-in/check-out demo entries in memory", async () => {
    const demoState = createInitialFingerprintDemoState();
    const selected = mapAuthenticatedUserToDemoEmployee(employeeAccount);
    const first = await fingerprintSimulationAdapter.scanAttendance(selected, "success", demoState.attendance, new Date(2026, 10, 29, 12, 0));
    expect(first.scan.employeeName).toBe("Sushma Nair");
    expect(first.scan.employeeId).toBe("EMP042");
    expect(first.scan.result).toBe("Simulated check-in");
    expect(first.attendance?.status).toBe("Checked in · simulated");

    const second = await fingerprintSimulationAdapter.scanAttendance(selected, "success", [first.attendance!], new Date(2026, 10, 29, 18, 5));
    expect(second.scan.result).toBe("Simulated check-out");
    expect(second.attendance?.checkOut).toBe("18:05");
    expect(demoState.attendance).toHaveLength(0);
    expect(first.scan).not.toHaveProperty("template");
    expect(first.scan).not.toHaveProperty("descriptor");
  });
});
