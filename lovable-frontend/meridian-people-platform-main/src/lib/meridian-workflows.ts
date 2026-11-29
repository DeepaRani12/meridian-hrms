import type { WorkspaceRole } from "@/lib/meridian-data";

export type PayrollStage = 0 | 1 | 2 | 3 | 4 | 5;

export const payrollWorkflowStages = [
  "Inputs ready",
  "Calculated",
  "Submitted for approval",
  "Approved",
  "Finalized",
  "Payslips generated",
] as const;

export function nextPayrollStage(role: WorkspaceRole, stage: PayrollStage): PayrollStage {
  if (stage >= payrollWorkflowStages.length - 1) return stage;
  if (role === "admin") return (stage + 1) as PayrollStage;
  if (role === "hr" && stage < 2) return (stage + 1) as PayrollStage;
  return stage;
}