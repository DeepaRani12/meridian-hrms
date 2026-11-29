import { describe, expect, it } from "vitest";
import { attendanceStatusLabel, attendanceStatusTone, formatAttendanceDate, formatAttendanceTime, formatWorkingHours, mapAttendance } from "@/lib/attendance-data";

describe("attendance mapping and display formatting", () => {
  it("maps populated employee references without inventing unsupported fields", () => {
    expect(mapAttendance({ _id: "a1", employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "EMP001", department: "Engineering" }, date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", method: "face", workingHours: 8.5, status: "half-day" })).toEqual({ id: "a1", employeeName: "Aarav Sharma", employeeId: "EMP001", employeeMongoId: "mongo-1", department: "Engineering", date: "26 Nov 2026", checkIn: "09:00", checkOut: "—", workingHours: "8h 30m", status: "half-day", method: "face" });
  });

  it("maps unpopulated /me employee references and formats supported values", () => {
    const mapped = mapAttendance({ _id: "a2", employee: "mongo-self", date: "2026-11-27", method: "manual", workingHours: 0, status: "present" });
    expect(mapped.employeeMongoId).toBe("mongo-self");
    expect(mapped.employeeName).toBe("");
    expect(mapped.checkIn).toBe("—");
    expect(formatAttendanceDate("2026-11-27")).toBe("27 Nov 2026");
    expect(formatAttendanceTime("not-a-date")).toBe("—");
    expect(formatWorkingHours(9.25)).toBe("9h 15m");
    expect(attendanceStatusLabel("half-day")).toBe("Half day");
    expect(attendanceStatusTone("absent")).toBe("danger");
  });
});
