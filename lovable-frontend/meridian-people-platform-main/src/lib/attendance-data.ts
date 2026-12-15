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
  checkInMethod: string;
  checkOutMethod: string;
  locationCheck: string;
  source: string;
  flags: string[];
  otherLocation: boolean;
  rawPunches: NonNullable<BackendAttendance['rawPunches']>;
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

export function formatAttendanceTime(value?: string, timeZone = "Asia/Kolkata"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(date);
}

export function formatWorkingHours(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return "—";
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function mapAttendance(record: BackendAttendance, timeZone = "Asia/Kolkata"): AttendanceDisplayRecord {
  const locationEvidence = [record.checkInLocation, record.checkOutLocation].filter(Boolean);
  const locationCheck = locationEvidence.length
    ? locationEvidence.map((item) => `${item?.type === "approved_outdoor" ? "Approved outdoor" : "Office"} · ±${item?.accuracyMeters} m accuracy`).join(" / ")
    : record.method === "device" ? "No location evidence" : "Not collected";
  return {
    id: record._id,
    ...employeeFields(record.employee),
    date: formatAttendanceDate(record.date),
    checkIn: formatAttendanceTime(record.checkIn, timeZone),
    checkOut: formatAttendanceTime(record.checkOut, timeZone),
    workingHours: formatWorkingHours(record.workingHours),
    status: record.status,
    method: record.method,
    checkInMethod: record.checkInMethod ?? record.method,
    checkOutMethod: record.checkOut ? (record.checkOutMethod ?? record.method) : "—",
    locationCheck,
    source: record.source || (record.checkInLocation?.source === 'attendance-machine' || record.checkOutLocation?.source === 'attendance-machine' ? 'machine' : record.method === 'device' ? 'phone' : record.method),
    flags: [
      ...(record.flags?.late ? ['Late'] : []),
      ...(record.flags?.early ? ['Early departure'] : []),
      ...(record.flags?.missingCheckIn ? ['Missing check-in'] : []),
      ...(record.flags?.missingCheckOut ? ['Missing check-out'] : []),
    ],
    otherLocation: record.otherLocation || false,
    rawPunches: record.rawPunches || [],
  };
}

export function localDateTimeToIso(dateText: string, timeText: string, timeZone: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || !/^\d{2}:\d{2}$/.test(timeText)) return undefined;
  const [year, month, day] = dateText.split("-").map(Number);
  const [hour, minute] = timeText.split(":").map(Number);
  if (year === undefined || month === undefined || day === undefined || hour === undefined || minute === undefined) return undefined;
  const target = Date.UTC(year, month - 1, day, hour, minute);
  if (hour > 23 || minute > 59) return undefined;
  const normalizedDate = new Date(target);
  if (normalizedDate.getUTCFullYear() !== year || normalizedDate.getUTCMonth() + 1 !== month || normalizedDate.getUTCDate() !== day) return undefined;
  let candidate = target;
  try {
    for (let iteration = 0; iteration < 4; iteration += 1) {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(candidate));
      const values: Record<string, string> = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      const observed = Date.UTC(Number(values["year"]), Number(values["month"]) - 1, Number(values["day"]), Number(values["hour"]), Number(values["minute"]));
      const delta = target - observed;
      candidate += delta;
      if (delta === 0) {
        const verified = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(candidate));
        const result: Record<string, string> = Object.fromEntries(verified.map(({ type, value }) => [type, value]));
        const format = (instant: number) => {
          const fields = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
          const local: Record<string, string> = Object.fromEntries(fields.map(({ type, value }) => [type, value]));
          return `${local["year"]}-${local["month"]}-${local["day"]}T${local["hour"]}:${local["minute"]}`;
        };
        if (`${result["year"]}-${result["month"]}-${result["day"]}T${result["hour"]}:${result["minute"]}` !== `${dateText}T${timeText}`) return undefined;
        if ([-120, -90, -60, -30, 30, 60, 90, 120].some((offset) => format(candidate + offset * 60_000) === `${dateText}T${timeText}`)) return undefined;
        return new Date(candidate).toISOString();
      }
    }
  } catch { return undefined; }
  return undefined;
}

export function attendanceStatusLabel(status: AttendanceStatus): string {
  return status === "half-day" ? "Half day" : status.replace(/^./, (letter) => letter.toUpperCase());
}

export function attendanceStatusTone(status: AttendanceStatus): "success" | "warning" | "danger" {
  return status === "present" ? "success" : status === "half-day" ? "warning" : "danger";
}
