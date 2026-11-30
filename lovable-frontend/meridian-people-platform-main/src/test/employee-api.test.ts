import { afterEach, describe, expect, it, vi } from "vitest";
import { employeeApi, TOKEN_KEY, usersApi } from "@/lib/api";

describe("employee API helpers", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("requests a paginated, searched employee list with the JWT", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], total: 0, page: 2, pages: 0, departments: ["People"] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await employeeApi.list({ page: 2, limit: 5, search: "Maya Iyer", department: "People" });

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/employees?page=2&limit=5&search=Maya+Iyer&department=People");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer jwt-token");
  });

  it("sends the create body and returns the generated temporary password response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: { id: "mongo-1", employeeId: "EMP001", name: "Maya Iyer", email: "maya@example.com", role: "employee" }, temporaryPassword: "one-time" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const input = { name: "Maya Iyer", email: "maya@example.com", phone: "+91 98765 43210", department: "People", designation: "People Partner", joiningDate: "2025-02-03", employmentType: "full-time" as const, role: "employee" as const };

    const result = await employeeApi.create(input);

    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/employees$/), expect.objectContaining({ method: "POST" }));
    expect(JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string)).toEqual(input);
    expect(result.temporaryPassword).toBe("one-time");
  });

  it("lists users using the protected users API and supports search pagination", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], total: 1, page: 1, pages: 1 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await usersApi.list({ page: 1, limit: 10, search: "Sushma" });

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/users?page=1&limit=10&search=Sushma");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer jwt-token");
  });

  it("patches and deactivates by encoded employeeId", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: "mongo-1", employeeId: "EMP/001", name: "Aarav Sharma", email: "aarav@example.com", role: "employee" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await employeeApi.update("EMP/001", { name: "Aarav S." });
    await employeeApi.deactivate("EMP/001");

    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/employees\/EMP%2F001$/);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH" });
    expect(JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string)).toEqual({ name: "Aarav S." });
    expect(fetchMock.mock.calls[1]?.[0]).toMatch(/\/employees\/EMP%2F001$/);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: "DELETE" });
  });
});
