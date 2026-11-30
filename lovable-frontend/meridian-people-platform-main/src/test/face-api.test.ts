import { afterEach, describe, expect, it, vi } from "vitest";
import { faceApi, TOKEN_KEY } from "@/lib/api";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("face verification API", () => {
  it("posts the numeric descriptor array and the current challenge id once", async () => {
    localStorage.setItem(TOKEN_KEY, "face-test-token");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ success: true, action: "check-in", distance: 0.2, attendance: {} }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const descriptor = Array.from({ length: 128 }, (_, index) => index / 128);

    await faceApi.verifyAttendance(descriptor, "challenge-current");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/face\/verify-attendance$/);
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer face-test-token");
    expect(JSON.parse(String(options.body))).toEqual({
      descriptor,
      challengeId: "challenge-current",
    });
  });
});
