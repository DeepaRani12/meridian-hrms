import type { BackendEmployee, EmployeeRole } from "@/lib/api";

export type DirectoryEmployee = BackendEmployee & {
  initials: string;
  displayId: string;
};

export function mapBackendEmployee(employee: BackendEmployee): DirectoryEmployee {
  const initials = employee.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();

  return {
    ...employee,
    initials,
    displayId: employee.employeeId || employee._id,
  };
}

export function filterDirectoryEmployees(
  employees: DirectoryEmployee[],
  search: string,
  department: string,
): DirectoryEmployee[] {
  const query = search.trim().toLocaleLowerCase();
  return employees.filter((employee) => {
    const matchesDepartment = department === "All departments" || employee.department === department;
    const haystack = [employee.name, employee.email, employee.employeeId, employee.department, employee.designation]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    return matchesDepartment && (!query || haystack.includes(query));
  });
}

export function canManageEmployee(role: EmployeeRole, action: "view" | "create" | "edit" | "deactivate") {
  if (role === "employee") return false;
  return action !== "deactivate" || role === "admin";
}

export function toDateInputValue(value?: string): string {
  if (!value) return "";
  const datePart = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : "";
}
