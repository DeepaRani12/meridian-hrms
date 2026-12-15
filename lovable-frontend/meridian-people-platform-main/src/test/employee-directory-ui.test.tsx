import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TOKEN_KEY } from "@/lib/api";
import { EmployeeDirectory } from "@/components/meridian/workspace";

type TestEmployee = {
  _id: string;
  employeeId: string;
  name: string;
  email: string;
  phone?: string;
  department: string;
  designation: string;
  role: "hr" | "employee";
  isActive: boolean;
  faceEnrolled: boolean;
  primaryWorkLocation?: string;
};

const HQ_LOCATION = "aaaaaaaaaaaaaaaaaaaaaaaa";
const SOUTH_LOCATION = "bbbbbbbbbbbbbbbbbbbbbbbb";
const startingEmployees: TestEmployee[] = [
  { _id: "u1", employeeId: "EMP001", name: "Aarav Sharma", email: "aarav@example.com", department: "Engineering", designation: "Engineer", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: HQ_LOCATION },
  { _id: "u2", employeeId: "EMP002", name: "Maya Iyer", email: "maya@example.com", department: "People", designation: "People Partner", role: "hr", isActive: true, faceEnrolled: true, primaryWorkLocation: SOUTH_LOCATION },
  { _id: "u3", employeeId: "EMP003", name: "Dev Patel", email: "dev@example.com", department: "Engineering", designation: "QA Engineer", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: HQ_LOCATION },
  { _id: "u4", employeeId: "EMP004", name: "Aisha Khan", email: "aisha@example.com", department: "Customer success", designation: "Account Lead", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: SOUTH_LOCATION },
  { _id: "u5", employeeId: "EMP005", name: "Kabir Shah", email: "kabir@example.com", department: "Finance", designation: "Analyst", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: HQ_LOCATION },
  { _id: "u6", employeeId: "EMP006", name: "Nikhil Rao", email: "nikhil@example.com", department: "Product", designation: "Product Analyst", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: SOUTH_LOCATION },
  { _id: "u7", employeeId: "EMP007", name: "Ishita Bose", email: "ishita@example.com", department: "Operations", designation: "Operations Manager", role: "employee", isActive: true, faceEnrolled: false, primaryWorkLocation: HQ_LOCATION },
];

let records: TestEmployee[];
let fetchMock: ReturnType<typeof vi.fn>;

function listPayload(url: URL) {
  const search = (url.searchParams.get("search") ?? "").toLowerCase();
  const location = url.searchParams.get("location");
  const department = (url.searchParams.get("department") ?? "").toLowerCase();
  const filtered = records.filter((item) => (!location || item.primaryWorkLocation === location) && (!department || item.department.toLowerCase() === department) && (!search || `${item.name} ${item.email} ${item.employeeId} ${item.department}`.toLowerCase().includes(search)));
  const page = Number(url.searchParams.get("page") ?? 1);
  const limit = Number(url.searchParams.get("limit") ?? 20);
  return { items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, page, pages: Math.ceil(filtered.length / limit) };
}

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  records = structuredClone(startingEmployees);
  localStorage.setItem(TOKEN_KEY, "test-token");
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/employees/id-migration-preview")) {
      return response({
        previewOnly: true,
        highestExistingSequence: 6,
        mappings: [{ userId: "u-old", name: "Old Code", role: "employee", joiningDate: "2021-03-01", oldCode: "LEGACY-A", newCode: "1001" }],
        rollback: [{ userId: "u-old", name: "Old Code", restoreCode: "LEGACY-A", codeToRevert: "1001" }],
      });
    }
    if (url.pathname.endsWith("/employees/departments")) return response({ items: [...new Set(records.map((item) => item.department))].sort() });
    if (url.pathname.endsWith("/locations")) return response({ items: [{ _id: HQ_LOCATION, name: "HQ", isActive: true }, { _id: SOUTH_LOCATION, name: "South", isActive: true }] });
    if (url.pathname.endsWith("/employees") && init.method === "POST") {
      const body = JSON.parse(String(init.body)) as Omit<TestEmployee, "_id" | "employeeId" | "isActive" | "faceEnrolled">;
      const created: TestEmployee = { ...body, _id: "u8", employeeId: "EMP008", isActive: true, faceEnrolled: false };
      records.push(created);
      return response({ user: { id: created._id, employeeId: created.employeeId, name: created.name, email: created.email, role: created.role, department: created.department, designation: created.designation }, temporaryPassword: "generated-once" }, 201);
    }
    if (url.pathname.endsWith("/employees") && init.method !== "POST") return response(listPayload(url));
    const employeeId = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
    const record = records.find((item) => item.employeeId === employeeId);
    if (!record) return response({ message: "Employee not found" }, 404);
    if (init.method === "PATCH") {
      Object.assign(record, JSON.parse(String(init.body)));
      return response({ user: { id: record._id, employeeId: record.employeeId, name: record.name, email: record.email, role: record.role, department: record.department, designation: record.designation } });
    }
    if (init.method === "DELETE") {
      record.isActive = false;
      return response({ success: true });
    }
    return response({ message: "Unexpected request" }, 405);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("EmployeeDirectory", () => {
  it("shows loading and then backend records, and paginates using the API page", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(screen.getByText("Loading employees…")).toBeInTheDocument();
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter setup by location" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Nikhil Rao")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("page") === "2")).toBe(true);
  });

  it("uses backend search and sends department filtering to the server", async () => {
    const view = render(<EmployeeDirectory role="hr" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    view.rerender(<EmployeeDirectory role="hr" query="Maya" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Maya Iyer")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("search") === "Maya")).toBe(true));

    view.rerender(<EmployeeDirectory role="hr" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    await screen.findByRole("option", { name: "Engineering" });
    fireEvent.change(screen.getByRole("combobox", { name: "Filter by department" }), { target: { value: "Engineering" } });
    expect(await screen.findByText("Dev Patel")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Maya Iyer")).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("department") === "Engineering")).toBe(true);
  });

  it("never downloads the whole directory to search or filter", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter employees by location" }), { target: { value: SOUTH_LOCATION } });
    expect(await screen.findByText("Maya Iyer")).toBeInTheDocument();
    const listCalls = fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter((url) => url.pathname.endsWith("/employees"));
    expect(listCalls.every((url) => url.searchParams.get("limit") === "5")).toBe(true);
    expect(listCalls.some((url) => url.searchParams.get("location") === SOUTH_LOCATION)).toBe(true);
    expect(fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/employees/departments"))).toHaveLength(1);
  });

  it("filters the employee directory by primary work location", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter employees by location" }), { target: { value: SOUTH_LOCATION } });

    expect(await screen.findByText("Maya Iyer")).toBeInTheDocument();
    expect(screen.queryByText("Aarav Sharma")).not.toBeInTheDocument();
  });

  it("shows a clear load error and retries", async () => {
    fetchMock.mockImplementation(async () => response({ message: "Employee service unavailable" }, 503));
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findAllByText("Employee service unavailable", { exact: true })).not.toHaveLength(0);
    const previousCalls = fetchMock.mock.calls.length;
    const employeeAlert = screen.getAllByRole("alert").find((alert) => alert.textContent?.includes("Employee service unavailable"));
    const retryButton = employeeAlert?.querySelector("button");
    expect(retryButton).not.toBeNull();
    fireEvent.click(retryButton as HTMLButtonElement);
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(previousCalls));
  });

  it("creates an employee and displays the returned temporary password once", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    const listReads = () => fetchMock.mock.calls.filter(([input, init]) => new URL(String(input)).pathname.endsWith("/employees") && (init as RequestInit).method !== "POST").length;
    const readsBeforeCreate = listReads();
    fireEvent.click(screen.getByRole("button", { name: "Add employee" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "New Hire" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "new@example.com" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "Engineering" } });
    fireEvent.change(screen.getByLabelText("Designation"), { target: { value: "Engineer" } });
    fireEvent.change(screen.getByLabelText("Joining date"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Create employee" }));

    expect(await screen.findByText("generated-once")).toBeInTheDocument();
    expect(screen.getByText("EMP008")).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find(([input, init]) => String(input).endsWith("/employees") && (init as RequestInit).method === "POST");
    expect(createCall).toBeDefined();
    expect(JSON.parse((createCall?.[1] as RequestInit).body as string)).toMatchObject({ name: "New Hire", email: "new@example.com", role: "employee" });
    await waitFor(() => expect(listReads()).toBeGreaterThan(readsBeforeCreate));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("generated-once")).not.toBeInTheDocument();
  });

  it("edits by employeeId and refreshes the displayed row", async () => {
    render(<EmployeeDirectory role="hr" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Aarav Sharma" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Aarav S." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Aarav S.")).toBeInTheDocument();
    const patchCall = fetchMock.mock.calls.find(([input, init]) => (init as RequestInit).method === "PATCH");
    expect(String(patchCall?.[0])).toMatch(/\/employees\/EMP001$/);
    expect(JSON.parse((patchCall?.[1] as RequestInit).body as string)).not.toHaveProperty("role");
  });

  it("allows Admin to edit a unique numeric employee code", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Aarav Sharma" }));
    fireEvent.change(screen.getByLabelText("Employee code"), { target: { value: "code009" } });
    expect(screen.getByLabelText("Employee code")).toHaveValue("009");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(records[0]?.employeeId).toBe("009"));
    const patchCall = fetchMock.mock.calls.find(([input, init]) => (init as RequestInit).method === "PATCH");
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({ employeeId: "009" });
  });

  it("shows a read-only migration preview and rollback list to Admin", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview code migration" }));

    const preview = await screen.findByRole("region", { name: "Employee code migration preview" });
    expect(preview).toHaveTextContent("LEGACY-A");
    expect(preview).toHaveTextContent("1001");
    expect(screen.getByText("Rollback list (1)")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => ["POST", "PATCH"].includes((init as RequestInit).method || ""))).toBe(false);
  });

  it("confirms admin deactivation and refreshes to the inactive status", async () => {
    render(<EmployeeDirectory role="admin" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deactivate Aarav Sharma" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("does not delete the employee record");
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByText("Inactive")).toBeInTheDocument();
    const deleteCall = fetchMock.mock.calls.find(([, init]) => (init as RequestInit).method === "DELETE");
    expect(String(deleteCall?.[0])).toMatch(/\/employees\/EMP001$/);
  });

  it("allows HR to create, edit and deactivate employees", async () => {
    render(<EmployeeDirectory role="hr" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Add employee" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Aarav Sharma" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deactivate Aarav Sharma" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Aarav Sharma" }));
    expect(screen.queryByLabelText("Employee code")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Preview code migration" })).not.toBeInTheDocument();
  });

  it("denies employees without calling the API", async () => {
    render(<EmployeeDirectory role="employee" query="" onNavigate={vi.fn()} />);
    expect(await screen.findByText("Employee directory unavailable")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Add employee" })).not.toBeInTheDocument();
  });
});
