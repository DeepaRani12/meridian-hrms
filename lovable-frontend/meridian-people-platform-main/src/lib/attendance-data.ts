import type { AttendanceEmployeeReference, BackendAttendance, AttendanceStatus } from "@/lib/api";

export type AttendanceDisplayRecord = {
  id: string;
  employeeName: string;
  employeeId: string;
  employeeMongoId: string;
  department: string;
  date: string;
  checkIn: string;
  checkOut: string;
  workingHours: string;
  status: AttendanceStatus;
  method: string;
};

function employeeFields(employee: AttendanceEmployeeReference) {
  if (typeof employee === "string") {
    return { employeeMongoId: employee, employeeName: "", employeeId: "", department: "" };
  }
  return {
    employeeMongoId: employee._id,
    employeeName: employee.name,
    employeeId: employee.employeeId ?? "",
    department: employee.department ?? "",
  };
}

export function formatAttendanceDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export function formatAttendanceTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(date);
}

export function formatWorkingHours(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return "—";
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function mapAttendance(record: BackendAttendance): AttendanceDisplayRecord {
  return {
    id: record._id,
    ...employeeFields(record.employee),
    date: formatAttendanceDate(record.date),
    checkIn: formatAttendanceTime(record.checkIn),
    checkOut: formatAttendanceTime(record.checkOut),
    workingHours: formatWorkingHours(record.workingHours),
    status: record.status,
    method: record.method,
  };
}

export function attendanceStatusLabel(status: AttendanceStatus): string {
  return status === "half-day" ? "Half day" : status.replace(/^./, (letter) => letter.toUpperCase());
}

export function attendanceStatusTone(status: AttendanceStatus): "success" | "warning" | "danger" {
  return status === "present" ? "success" : status === "half-day" ? "warning" : "danger";
}
