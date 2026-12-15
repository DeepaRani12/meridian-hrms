import { describe, expect, it } from "vitest";
import { attendanceStatusLabel, attendanceStatusTone, formatAttendanceDate, formatAttendanceTime, formatWorkingHours, localDateTimeToIso, mapAttendance } from "@/lib/attendance-data";
import type { RawPunchEventRecord } from "@/lib/api";

describe("attendance mapping and display formatting", () => {
  it("maps populated employee references without inventing unsupported fields", () => {
    expect(mapAttendance({ _id: "a1", employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "EMP001", department: "Engineering" }, date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", method: "face", workingHours: 8.5, status: "half-day" })).toEqual({ id: "a1", employeeName: "Aarav Sharma", employeeId: "EMP001", employeeMongoId: "mongo-1", department: "Engineering", date: "26 Nov 2026", checkIn: "09:00", checkOut: "—", workingHours: "8h 30m", status: "half-day", method: "face", checkInMethod: "face", checkOutMethod: "—", locationCheck: "Not collected", source: "face", flags: [], otherLocation: false, rawPunches: [] });
  });

  it("maps server-provided machine source, review flags, other-location marker and raw punches", () => {
    const rawPunch: RawPunchEventRecord = { _id: "punch-1", machine: { _id: "machine-1", name: "Delhi terminal", serialNumber: "JYK8250300141" }, serialNumber: "JYK8250300141", deviceUserId: "1001", deviceTime: "2026-11-26T03:30:00.000Z", serverTime: "2026-11-26T03:30:02.000Z", verifyType: "face", status: "processed", reason: "", clockDrift: false, clockDriftMs: 2000, lowConfidence: false };
    const mapped = mapAttendance({
      _id: "a3",
      employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "1001", department: "Engineering" },
      date: "2026-11-26",
      checkIn: "2026-11-26T03:30:00.000Z",
      method: "device",
      workingHours: 0,
      status: "present",
      checkInLocation: { type: "office", source: "attendance-machine", workLocation: "location-2", machine: "machine-1" },
      source: "machine",
      flags: { late: true, early: false, missingCheckIn: false, missingCheckOut: true },
      otherLocation: true,
      rawPunches: [rawPunch],
    });
    expect(mapped.source).toBe("machine");
    expect(mapped.flags).toEqual(["Late", "Missing check-out"]);
    expect(mapped.otherLocation).toBe(true);
    expect(mapped.rawPunches).toEqual([rawPunch]);
  });

  it("derives the source from machine location evidence when the server omits it", () => {
    const mapped = mapAttendance({ _id: "a4", employee: "mongo-self", date: "2026-11-26", method: "device", workingHours: 0, status: "present", checkInLocation: { type: "office", source: "attendance-machine" } });
    expect(mapped.source).toBe("machine");
    expect(mapAttendance({ _id: "a5", employee: "mongo-self", date: "2026-11-26", method: "device", workingHours: 0, status: "present" }).source).toBe("phone");
  });

  it("maps unpopulated /me employee references and formats supported values", () => {
    const mapped = mapAttendance({ _id: "a2", employee: "mongo-self", date: "2026-11-27", method: "manual", workingHours: 0, status: "present" });
    expect(mapped.employeeMongoId).toBe("mongo-self");
    expect(mapped.employeeName).toBe("");
    expect(mapped.locationCheck).toBe("Not collected");
    expect(mapped.checkIn).toBe("—");
    expect(formatAttendanceDate("2026-11-27")).toBe("27 Nov 2026");
    expect(localDateTimeToIso("2026-11-27", "09:00", "Asia/Kolkata")).toBe("2026-11-27T03:30:00.000Z");
    expect(localDateTimeToIso("2026-11-27", "09:00", "America/New_York")).toBe("2026-11-27T14:00:00.000Z");
    expect(localDateTimeToIso("2026-11-27", "25:00", "Asia/Kolkata")).toBeUndefined();
    expect(localDateTimeToIso("2026-11-01", "01:30", "America/New_York")).toBeUndefined();
    expect(formatAttendanceTime("not-a-date")).toBe("—");
    expect(formatWorkingHours(9.25)).toBe("9h 15m");
    expect(attendanceStatusLabel("half-day")).toBe("Half day");
    expect(attendanceStatusTone("absent")).toBe("danger");
  });
  it("displays only returned location verification evidence", () => {
    const mapped = mapAttendance({ _id: "a3", employee: "mongo-self", date: "2026-11-27", method: "device", workingHours: 0, status: "present", checkInLocation: { type: "office", distanceMeters: 14, accuracyMeters: 8, evaluatedAt: "2026-11-27T03:30:00.000Z" } });
    expect(mapped.locationCheck).toBe("Office · ±8 m accuracy");
  });
  it("keeps different check-in and check-out authentication methods visible", () => {
    const mapped = mapAttendance({ _id: "a4", employee: "mongo-self", date: "2026-11-27", method: "device", checkInMethod: "face", checkOutMethod: "device", checkIn: "2026-11-27T03:30:00.000Z", checkOut: "2026-11-27T12:00:00.000Z", workingHours: 8.5, status: "present" });
    expect(mapped.checkInMethod).toBe("face");
    expect(mapped.checkOutMethod).toBe("device");
  });
});
