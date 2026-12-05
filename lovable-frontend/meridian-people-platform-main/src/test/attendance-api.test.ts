import { afterEach, describe, expect, it, vi } from "vitest";
import { attendanceApi, deviceApi, faceApi, TOKEN_KEY, type BackendAttendance } from "@/lib/api";

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

const sample: BackendAttendance = { _id: "att-1", employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "EMP001", department: "Engineering" }, date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", method: "manual", workingHours: 0, status: "present" };

describe("attendance API helpers", () => {
  it("queries the management endpoint with supported filters and the JWT", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [sample] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await attendanceApi.list({ from: "2026-11-01", to: "2026-11-30", employee: "mongo-1", status: "present", method: "device" });
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/attendance?from=2026-11-01&to=2026-11-30&employee=mongo-1&status=present&method=device");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer jwt");
  });

  it("uses only the authenticated user's /me history route", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [sample] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await attendanceApi.mine();
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/attendance\/me$/);
    expect(result.items).toEqual([sample]);
  });

  it("posts manual attendance using employeeId and preserves duplicate status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ item: sample }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const payload = { employeeId: "EMP001", date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", checkOut: "2026-11-26T12:30:00.000Z" };
    await attendanceApi.createManual(payload);
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/attendance\/manual$/);
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual(payload);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Duplicate attendance" }), { status: 409 }));
    await expect(attendanceApi.createManual(payload)).rejects.toMatchObject({ status: 409, message: "Duplicate attendance" });
  });

  it("binds device challenge creation to the requested punch action", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ challengeId: "challenge", options: {}, action: "check-out", expiresAt: "2026-11-30T12:00:00Z" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await deviceApi.attendanceOptions("check-out");
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/attendance\/device\/options$/);
    expect(JSON.parse(String(options.body))).toEqual({ action: "check-out" });
  });

  it("sends only consented model descriptors for the authenticated employee face enrollment", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, enrolled: true, enrolledAt: "2026-12-01T03:00:00Z", consentVersion: "v1", modelVersion: "model-v1" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const payload = { descriptors: Array.from({ length: 5 }, () => Array(128).fill(0.1)), consent: true as const, consentVersion: "v1", modelVersion: "model-v1" };
    await faceApi.enroll(payload);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/face\/enroll$/);
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer jwt");
    expect(JSON.parse(String(options.body))).toEqual(payload);
  });

  it("sends action-bound face challenge and authenticated punch payload", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ challengeId: "507f1f77bcf86cd799439012", action: "check-out", type: "turn_left", expiresAt: "2026-12-01T03:00:00Z" }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, action: "check-out", serverTimestamp: "2026-12-01T03:00:00Z", attendance: sample }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await faceApi.challenge("check-out");
    const descriptor = Array(128).fill(0.2);
    const location = { latitude: 12, longitude: 77, accuracy: 10 };
    await faceApi.verifyAttendance({ descriptor, challengeId: "507f1f77bcf86cd799439012", action: "check-out", location });
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ action: "check-out" });
    expect(JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body))).toEqual({ descriptor, challengeId: "507f1f77bcf86cd799439012", action: "check-out", location });
    expect(new Headers((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).get("Authorization")).toBe("Bearer jwt");
  });
});
