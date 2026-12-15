import { describe, expect, it } from "vitest";
import type { BackendEmployee } from "@/lib/api";
import { canManageEmployee, filterDirectoryEmployees, mapBackendEmployee } from "@/lib/employee-directory";

const backendRecord: BackendEmployee = {
  _id: "mongo-1",
  employeeId: "EMP001",
  name: "Aarav Sharma",
  email: "aarav@example.com",
  phone: "9876543210",
  department: "Engineering",
  designation: "Software Engineer",
  joiningDate: "2025-02-03T00:00:00.000Z",
  role: "employee",
  isActive: true,
  faceEnrolled: false,
};

describe("backend employee mapping", () => {
  it("keeps backend fields and derives initials without adding mock HR fields", () => {
    const mapped = mapBackendEmployee(backendRecord);
    expect(mapped).toMatchObject({
      _id: "mongo-1",
      employeeId: "EMP001",
      displayId: "EMP001",
      name: "Aarav Sharma",
      initials: "AS",
      department: "Engineering",
      designation: "Software Engineer",
    });
    expect(mapped).not.toHaveProperty("salary");
    expect(mapped).not.toHaveProperty("location");
    expect(mapped).not.toHaveProperty("shift");
  });

  it("uses the Mongo id only for display when employeeId is absent", () => {
    const { employeeId: _employeeId, ...recordWithoutEmployeeId } = backendRecord;
    const mapped = mapBackendEmployee(recordWithoutEmployeeId);
    expect(mapped.displayId).toBe("mongo-1");
  });

  it("filters by backend-supported text fields and exact department", () => {
    const records = [backendRecord, { ...backendRecord, _id: "mongo-2", employeeId: "EMP002", name: "Maya Iyer", department: "People", designation: "People Partner" }].map(mapBackendEmployee);
    expect(filterDirectoryEmployees(records, "software", "All departments").map((item) => item.employeeId)).toEqual(["EMP001"]);
    expect(filterDirectoryEmployees(records, "", "People").map((item) => item.employeeId)).toEqual(["EMP002"]);
    const [first, second] = records;
    if (!first || !second) throw new Error("Expected two mapped directory records");
    expect(filterDirectoryEmployees([
      { ...first, primaryWorkLocation: "location-1" },
      { ...second, primaryWorkLocation: "location-2" },
    ], "", "All departments", "location-2").map((item) => item.employeeId)).toEqual(["EMP002"]);
  });
});

describe("employee directory permissions", () => {
  it.each(["admin", "hr"] as const)("allows %s to view, create, and edit", (role) => {
    expect(canManageEmployee(role, "view")).toBe(true);
    expect(canManageEmployee(role, "create")).toBe(true);
    expect(canManageEmployee(role, "edit")).toBe(true);
  });

  it("allows Admin and HR to deactivate and gives employees no directory access", () => {
    expect(canManageEmployee("admin", "deactivate")).toBe(true);
    expect(canManageEmployee("hr", "deactivate")).toBe(true);
    for (const action of ["view", "create", "edit", "deactivate"] as const) {
      expect(canManageEmployee("employee", action)).toBe(false);
    }
  });
});
