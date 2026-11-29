import { describe, expect, it } from "vitest";
import { canAccessWorkspace, isWorkspaceRole } from "@/lib/meridian-session";

describe("authenticated workspace role checks", () => {
  it.each(["admin", "hr", "employee"] as const)("allows a %s account into its matching workspace", (role) => {
    expect(canAccessWorkspace(role, role)).toBe(true);
  });

  it("does not let an employee account open the administrator workspace", () => {
    expect(canAccessWorkspace("employee", "admin")).toBe(false);
  });

  it("recognizes only the three supported workspace roles", () => {
    expect(isWorkspaceRole("admin")).toBe(true);
    expect(isWorkspaceRole("hr")).toBe(true);
    expect(isWorkspaceRole("employee")).toBe(true);
    expect(isWorkspaceRole("kiosk")).toBe(false);
  });
});
