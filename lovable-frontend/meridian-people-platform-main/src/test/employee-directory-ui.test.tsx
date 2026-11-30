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
  employmentType: "full-time" | "part-time" | "contract" | "internship";
  isActive: boolean;
  faceEnrolled: boolean;
};

const startingEmployees: TestEmployee[] = [
  { _id: "u1", employeeId: "EMP001", name: "Aarav Sharma", email: "aarav@example.com", department: "Engineering", designation: "Engineer", role: "employee", employmentType: "full-time", isActive: true, faceEnrolled: false },
  { _id: "u2", employeeId: "EMP002", name: "Maya Iyer", email: "maya@example.com", department: "People", designation: "People Partner", role: "hr", employmentType: "full-time", isActive: true, faceEnrolled: true },
  { _id: "u3", employeeId: "EMP003", name: "Dev Patel", email: "dev@example.com", department: "Engineering", designation: "QA Engineer", role: "employee", employmentType: "contract", isActive: true, faceEnrolled: false },
  { _id: "u4", employeeId: "EMP004", name: "Aisha Khan", email: "aisha@example.com", department: "Customer success", designation: "Account Lead", role: "employee", employmentType: "full-time", isActive: true, faceEnrolled: false },
  { _id: "u5", employeeId: "EMP005", name: "Kabir Shah", email: "kabir@example.com", department: "Finance", designation: "Analyst", role: "employee", employmentType: "part-time", isActive: true, faceEnrolled: false },
  { _id: "u6", employeeId: "EMP006", name: "Nikhil Rao", email: "nikhil@example.com", department: "Product", designation: "Product Analyst", role: "employee", employmentType: "full-time", isActive: true, faceEnrolled: false },
  { _id: "u7", employeeId: "EMP007", name: "Ishita Bose", email: "ishita@example.com", department: "Operations", designation: "Operations Manager", role: "employee", employmentType: "internship", isActive: true, faceEnrolled: false },
];

let records: TestEmployee[];
let fetchMock: ReturnType<typeof vi.fn>;

function listPayload(url: URL) {
  const search = (url.searchParams.get("search") ?? "").toLowerCase();
  const department = url.searchParams.get("department");
  const filtered = records.filter((item) => (!department || item.department === department) && (!search || `${item.name} ${item.email} ${item.employeeId} ${item.department}`.toLowerCase().includes(search)));
  const page = Number(url.searchParams.get("page") ?? 1);
  const limit = Number(url.searchParams.get("limit") ?? 20);
  return { items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, page, pages: Math.ceil(filtered.length / limit), departments: [...new Set(records.map((item) => item.department))] };
}

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  records = structuredClone(startingEmployees);
  localStorage.setItem(TOKEN_KEY, "test-token");
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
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
    render(<EmployeeDirectory role="admin" query="" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading employees");
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.queryByText("Location")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Nikhil Rao")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("page") === "2")).toBe(true);
  });

  it("uses backend search and supports exact department filtering across the fetched directory", async () => {
    const view = render(<EmployeeDirectory role="hr" query="" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    view.rerender(<EmployeeDirectory role="hr" query="Maya" />);
    expect(await screen.findByText("Maya Iyer")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("search") === "Maya")).toBe(true));

    view.rerender(<EmployeeDirectory role="hr" query="" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter by department" }), { target: { value: "Engineering" } });
    expect(await screen.findByText("Dev Patel")).toBeInTheDocument();
    expect(screen.queryByText("Maya Iyer")).not.toBeInTheDocument();
  });

  it("shows a clear load error and retries", async () => {
    fetchMock.mockImplementation(async () => response({ message: "Employee service unavailable" }, 503));
    render(<EmployeeDirectory role="admin" query="" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Employee service unavailable");
    const previousCalls = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(previousCalls));
  });

  it("creates an employee and displays the returned temporary password once", async () => {
    render(<EmployeeDirectory role="admin" query="" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add employee" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "New Hire" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "new@example.com" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "+91 98765 43210" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "Engineering" } });
    fireEvent.change(screen.getByLabelText("Designation"), { target: { value: "Engineer" } });
    fireEvent.change(screen.getByLabelText("Joining date"), { target: { value: "2026-01-15" } });
    fireEvent.change(screen.getByLabelText("Employment type"), { target: { value: "full-time" } });
    fireEvent.click(screen.getByRole("button", { name: "Create employee" }));

    expect(await screen.findByText("generated-once")).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find(([input, init]) => String(input).endsWith("/employees") && (init as RequestInit).method === "POST");
    expect(createCall).toBeDefined();
    expect(JSON.parse((createCall?.[1] as RequestInit).body as string)).toMatchObject({ name: "New Hire", email: "new@example.com", role: "employee", employmentType: "full-time" });
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input, init]) => new URL(String(input)).pathname.endsWith("/employees") && (init as RequestInit).method !== "POST").length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("generated-once")).not.toBeInTheDocument();
  });

  it("edits by employeeId and refreshes the displayed row", async () => {
    render(<EmployeeDirectory role="hr" query="" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Aarav Sharma" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Aarav S." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Aarav S.")).toBeInTheDocument();
    const patchCall = fetchMock.mock.calls.find(([input, init]) => (init as RequestInit).method === "PATCH");
    expect(String(patchCall?.[0])).toMatch(/\/employees\/EMP001$/);
  });

  it("confirms admin deactivation and refreshes to the inactive status", async () => {
    render(<EmployeeDirectory role="admin" query="" />);
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deactivate Aarav Sharma" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("does not delete the employee record");
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByText("Inactive")).toBeInTheDocument();
    const deleteCall = fetchMock.mock.calls.find(([, init]) => (init as RequestInit).method === "DELETE");
    expect(String(deleteCall?.[0])).toMatch(/\/employees\/EMP001$/);
  });

  it("allows HR to create and edit but does not show deactivation controls", async () => {
    render(<EmployeeDirectory role="hr" query="" />);
    expect(await screen.findByRole("button", { name: "Add employee" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Aarav Sharma" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deactivate Aarav Sharma" })).not.toBeInTheDocument();
  });

  it("denies employees without calling the API", async () => {
    render(<EmployeeDirectory role="employee" query="" />);
    expect(await screen.findByText("Employee directory unavailable")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Add employee" })).not.toBeInTheDocument();
  });
});
