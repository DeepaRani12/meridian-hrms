import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AttendanceManagement, EmployeeAttendanceHistory } from "@/components/meridian/attendance";
import { TOKEN_KEY } from "@/lib/api";

const record = { _id: "att-1", employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "EMP001", department: "Engineering" }, date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", checkOut: "2026-11-26T12:30:00.000Z", method: "manual", workingHours: 9, status: "present" };
const employee = { _id: "mongo-1", employeeId: "EMP001", name: "Aarav Sharma", email: "aarav@example.com", role: "employee", isActive: true, faceEnrolled: false };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, "test-token");
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/attendance/policy")) return json({ policy: { isConfigured: true, timeZone: "Asia/Kolkata" } });
    if (url.pathname.endsWith("/employees")) return json({ items: [employee], total: 1, page: 1, pages: 1 });
    if (url.pathname.endsWith("/attendance/manual")) return json({ item: record }, 201);
    if (url.pathname.endsWith("/attendance/me")) return json({ items: [record] });
    return json({ items: [record] });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe("attendance views", () => {
  it("restricts management view by role and uses Mongo employee _id in list filter", async () => {
    const restrictedFetch = vi.fn();
    vi.stubGlobal("fetch", restrictedFetch);
    render(<AttendanceManagement role="employee" />);
    expect(screen.getByText(/available to Admin and HR/)).toBeInTheDocument();
    expect(restrictedFetch).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", fetchMock);
    render(<AttendanceManagement role="hr" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter employee"), { target: { value: "mongo-1" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes("employee=mongo-1"))).toBe(true));
  });

  it("sends manual attendance with employeeId, confirms only on success and refreshes list", async () => {
    render(<AttendanceManagement role="admin" />);
    await screen.findByText("Aarav Sharma");
    fireEvent.change(screen.getByLabelText("Manual attendance employee"), { target: { value: "EMP001" } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-11-28" } });
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Check-out"), { target: { value: "18:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Record attendance" }));
    expect(await screen.findByText("Manual attendance saved for 2026-11-28.")).toBeInTheDocument();
    const manualCall = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/attendance/manual"));
    const body = JSON.parse(String((manualCall?.[1] as RequestInit).body));
    expect(body.employeeId).toBe("EMP001");
    expect(body).not.toHaveProperty("employeeMongoId");
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/attendance")).length).toBeGreaterThan(1));
  });

  it("shows duplicate response as an error and never shows success", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/attendance/policy")) return json({ policy: { isConfigured: true, timeZone: "Asia/Kolkata" } });
      if (url.pathname.endsWith("/employees")) return json({ items: [employee], total: 1, page: 1, pages: 1 });
      if (url.pathname.endsWith("/attendance/manual")) return json({ message: "Duplicate" }, 409);
      return json({ items: [record] });
    });
    render(<AttendanceManagement role="hr" />);
    await screen.findByText("Aarav Sharma");
    fireEvent.change(screen.getByLabelText("Manual attendance employee"), { target: { value: "EMP001" } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-11-28" } });
    fireEvent.change(screen.getByLabelText("Check-in"), { target: { value: "09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Record attendance" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Attendance already exists");
    expect(screen.queryByText(/Manual attendance saved/)).not.toBeInTheDocument();
  });

  it("shows employee's own endpoint history and handles error retry", async () => {
    let failOnce = true;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/attendance/me") && failOnce) { failOnce = false; return json({ message: "Server unavailable" }, 503); }
      return path.endsWith("/attendance/me") ? json({ items: [record] }) : json({ policy: { isConfigured: true, timeZone: "Asia/Kolkata" } });
    });
    render(<EmployeeAttendanceHistory />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Server unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.endsWith("/attendance/me"))).toHaveLength(2);
  });

  it("renders the loading state before management attendance resolves", async () => {
    let resolveAttendance: ((response: Response) => void) | undefined;
    fetchMock.mockImplementation((input: RequestInfo | URL) => new URL(String(input)).pathname.endsWith("/employees")
      ? Promise.resolve(json({ items: [employee], total: 1, page: 1, pages: 1 }))
      : new URL(String(input)).pathname.endsWith("/attendance/policy")
        ? Promise.resolve(json({ policy: { isConfigured: true, timeZone: "Asia/Kolkata" } }))
        : new Promise<Response>((resolve) => { resolveAttendance = resolve; }));
    render(<AttendanceManagement role="admin" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading attendance");
    resolveAttendance?.(json({ items: [record] }));
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
  });

  it("shows the employee history 100-record cap", async () => {
    fetchMock.mockImplementation(async () => json({ items: Array.from({ length: 100 }, (_, index) => ({ ...record, _id: `mine-${index}` })) }));
    render(<EmployeeAttendanceHistory />);
    expect(await screen.findByText(/latest 100 records/)).toBeInTheDocument();
  });

  it("renders empty management history and exposes server date/status filters", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => new URL(String(input)).pathname.endsWith("/employees") ? json({ items: [], total: 0, page: 1, pages: 0 }) : json({ items: [] }));
    render(<AttendanceManagement role="admin" />);
    expect(await screen.findByText("No attendance records match these filters.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "absent" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes("from=2026-11-01") && String(input).includes("status=absent"))).toBe(true));
  });

  it("warns when the management endpoint returns its 500-record cap", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/employees")) return json({ items: [employee], total: 1, page: 1, pages: 1 });
      return json({ items: Array.from({ length: 500 }, (_, index) => ({ ...record, _id: `att-${index}` })) });
    });
    render(<AttendanceManagement role="admin" />);
    expect(await screen.findByText(/API returned 500 records/)).toBeInTheDocument();
  });

  it('shows approved leave separately from punch records on the employee attendance page', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/attendance/policy')) return json({ policy: { isConfigured: true, timeZone: 'Asia/Kolkata' } });
      if (path.endsWith('/attendance/me')) return json({ items: [], approvedLeave: [{ date: '2026-12-03', leaveTypeCode: 'cl', leaveTypeName: 'Casual Leave', fraction: 0.5, isPaid: true }] });
      return json({ items: [] });
    });
    render(<EmployeeAttendanceHistory />);
    expect(await screen.findByText('Approved leave affecting your attendance')).toBeInTheDocument();
    expect(screen.getByText('Casual Leave')).toBeInTheDocument();
    expect(screen.getByText('Half day')).toBeInTheDocument();
    expect(screen.getByText('Paid leave')).toBeInTheDocument();
  });
});
