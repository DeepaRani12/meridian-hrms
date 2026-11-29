import type { WorkspaceRole } from "@/lib/meridian-data";

export function isWorkspaceRole(role: string): role is WorkspaceRole {
  return role === "admin" || role === "hr" || role === "employee";
}

export function canAccessWorkspace(sessionRole: WorkspaceRole, requestedRole: string) {
  return sessionRole === requestedRole;
}

