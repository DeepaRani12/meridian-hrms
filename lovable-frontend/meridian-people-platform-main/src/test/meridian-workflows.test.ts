import { describe, expect, it } from "vitest";
import { nextPayrollStage } from "@/lib/meridian-workflows";

describe("Meridian simulated payroll workflow", () => {
  it("allows HR to calculate and submit payroll", () => {
    expect(nextPayrollStage("hr", 1)).toBe(2);
  });

  it("keeps HR from approving payroll after submission", () => {
    expect(nextPayrollStage("hr", 2)).toBe(2);
  });

  it("allows an administrator to approve submitted payroll", () => {
    expect(nextPayrollStage("admin", 2)).toBe(3);
  });

  it("does not allow employees to advance payroll", () => {
    expect(nextPayrollStage("employee", 0)).toBe(0);
  });

  it("does not move beyond the final payslip stage", () => {
    expect(nextPayrollStage("admin", 5)).toBe(5);
  });
});