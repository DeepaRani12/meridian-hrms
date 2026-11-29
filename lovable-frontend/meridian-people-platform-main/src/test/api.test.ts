import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, TOKEN_KEY, UNAUTHORIZED_EVENT } from "@/lib/api";

describe("authenticated API requests", () => {
  afterEach(() => {
    localStorage.clear();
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
});
