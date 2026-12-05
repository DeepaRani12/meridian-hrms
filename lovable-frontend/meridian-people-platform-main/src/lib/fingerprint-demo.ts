import type { ApiUser, BackendEmployee } from "@/lib/api";

export type DemoScanOutcome = "success" | "failure";

export type FingerprintDemoEmployee = {
  id: string;
  employeeId?: string;
  name: string;
  email?: string;
  department?: string;
  designation?: string;
};

export type DemoEnrollment = {
  employeeKey: string;
  status: "enrolled" | "failed";
  updatedAt: string;
};

export type DemoAttendanceRecord = {
  id: string;
  employeeKey: string;
  employeeId?: string;
  employeeName: string;
  department?: string;
  date: string;
  checkIn: string;
  checkOut: string;
  status: "Checked in · simulated" | "Present · simulated";
};

export type DemoScan = {
  id: string;
  employeeKey: string;
  employeeId?: string;
  employeeName: string;
  timestamp: string;
  outcome: DemoScanOutcome;
  result: string;
};

export type FingerprintDemoState = {
  enrollments: DemoEnrollment[];
  attendance: DemoAttendanceRecord[];
  scans: DemoScan[];
};

export type FingerprintSimulationAdapter = {
  enroll: (employee: FingerprintDemoEmployee, outcome: DemoScanOutcome, now?: Date) => Promise<DemoEnrollment>;
  scanAttendance: (
    employee: FingerprintDemoEmployee,
    outcome: DemoScanOutcome,
    existingRecords: DemoAttendanceRecord[],
    now?: Date,
  ) => Promise<{ scan: DemoScan; attendance?: DemoAttendanceRecord }>;
};

export function mapAuthenticatedUserToDemoEmployee(user: ApiUser): FingerprintDemoEmployee {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    ...(user.employeeId ? { employeeId: user.employeeId } : {}),
    ...(user.department ? { department: user.department } : {}),
    ...(user.designation ? { designation: user.designation } : {}),
  };
}

export function mapDirectoryEmployeeToDemoEmployee(employee: BackendEmployee): FingerprintDemoEmployee {
  return {
    id: employee._id,
    name: employee.name,
    email: employee.email,
    ...(employee.employeeId ? { employeeId: employee.employeeId } : {}),
    ...(employee.department ? { department: employee.department } : {}),
    ...(employee.designation ? { designation: employee.designation } : {}),
  };
}

export function createInitialFingerprintDemoState(): FingerprintDemoState {
  return { enrollments: [], attendance: [], scans: [] };
}

const localDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const localTime = (date: Date) => new Intl.DateTimeFormat("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
}).format(date);

const localTimestamp = (date: Date) => new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
}).format(date);

const demoId = (kind: string, now: Date) => `demo-${kind}-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;

export const fingerprintSimulationAdapter: FingerprintSimulationAdapter = {
  async enroll(employee, outcome, now = new Date()) {
    return {
      employeeKey: employee.id,
      status: outcome === "success" ? "enrolled" : "failed",
      updatedAt: localTimestamp(now),
    };
  },

  async scanAttendance(employee, outcome, existingRecords, now = new Date()) {
    const id = demoId("scan", now);
    const timestamp = localTimestamp(now);
    const scan: DemoScan = {
      id,
      employeeKey: employee.id,
      employeeName: employee.name,
      timestamp,
      outcome,
      result: outcome === "success" ? "Simulated match" : "Simulated scan rejected · no attendance recorded",
      ...(employee.employeeId ? { employeeId: employee.employeeId } : {}),
    };

    if (outcome === "failure") return { scan };

    const today = localDate(now);
    const openRecord = existingRecords.find((record) => record.employeeKey === employee.id && record.date === today && !record.checkOut);
    const time = localTime(now);
    if (openRecord) {
      return {
        scan: { ...scan, result: "Simulated check-out" },
        attendance: { ...openRecord, checkOut: time, status: "Present · simulated" },
      };
    }

    return {
      scan: { ...scan, result: "Simulated check-in" },
      attendance: {
        id: demoId("attendance", now),
        employeeKey: employee.id,
        employeeName: employee.name,
        date: today,
        checkIn: time,
        checkOut: "",
        status: "Checked in · simulated",
        ...(employee.employeeId ? { employeeId: employee.employeeId } : {}),
        ...(employee.department ? { department: employee.department } : {}),
      },
    };
  },
};
