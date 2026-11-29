import { afterEach, describe, expect, it, vi } from "vitest";
import { attendanceApi, TOKEN_KEY, type BackendAttendance } from "@/lib/api";

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

const sample: BackendAttendance = { _id: "att-1", employee: { _id: "mongo-1", name: "Aarav Sharma", employeeId: "EMP001", department: "Engineering" }, date: "2026-11-26", checkIn: "2026-11-26T03:30:00.000Z", method: "manual", workingHours: 0, status: "present" };

describe("attendance API helpers", () => {
  it("queries the management endpoint with supported filters and the JWT", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [sample] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await attendanceApi.list({ from: "2026-11-01", to: "2026-11-30", employee: "mongo-1", status: "present" });
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/attendance?from=2026-11-01&to=2026-11-30&employee=mongo-1&status=present");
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
});
