import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, apiRequest, TOKEN_KEY, UNAUTHORIZED_EVENT } from "@/lib/api";

describe("authenticated API requests", () => {
  afterEach(() => {
    localStorage.clear();
    Reflect.deleteProperty(window, "desktopInfo");
    vi.unstubAllGlobals();
  });

  it("attaches the stored token as a Bearer header", async () => {
    localStorage.setItem(TOKEN_KEY, "jwt-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/auth/me");

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/me$/),
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer jwt-token");
  });

  it("clears the token and notifies the auth provider on an authenticated 401", async () => {
    localStorage.setItem(TOKEN_KEY, "expired-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Session expired" }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const unauthorized = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorized);

    await expect(apiRequest("/auth/me")).rejects.toMatchObject({ status: 401, message: "Session expired" });

    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(unauthorized).toHaveBeenCalledTimes(1);
    window.removeEventListener(UNAUTHORIZED_EVENT, unauthorized);
  });

  it("routes desktop requests through the preload bridge with the stored JWT", async () => {
    localStorage.setItem(TOKEN_KEY, "desktop-jwt");
    const requestApi = vi.fn().mockResolvedValue({
      status: 200,
      statusText: "OK",
      headers: [["content-type", "application/json"]],
      body: new TextEncoder().encode(JSON.stringify({ ok: true })),
    });
    Object.defineProperty(window, "desktopInfo", {
      configurable: true,
      value: {
        isDesktop: true,
        platform: "win32",
        apiBaseUrl: "https://shashwat-hrms-api-test.onrender.com/api",
        requestApi,
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await apiFetch("https://shashwat-hrms-api-test.onrender.com/api/auth/me", {
      headers: { Authorization: "Bearer desktop-jwt" },
    });

    expect(fetchMock).not.toHaveBeenCalled();
    const request = requestApi.mock.calls[0]?.[0];
    expect(request.url).toBe("https://shashwat-hrms-api-test.onrender.com/api/auth/me");
    expect(request.method).toBe("GET");
    expect(request.headers).toContainEqual(["authorization", "Bearer desktop-jwt"]);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
