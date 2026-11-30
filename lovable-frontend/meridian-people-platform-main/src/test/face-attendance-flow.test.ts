import { describe, expect, it, vi } from "vitest";
import { runOnce } from "@/lib/face-attendance-flow";

describe("face attendance single-flight guard", () => {
  it("sends only one verification when the action is triggered twice", async () => {
    const lock = { current: false };
    let resolveRequest!: (value: string) => void;
    const request = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const first = runOnce(lock, request);
    const second = await runOnce(lock, request);

    expect(second).toEqual({ started: false });
    expect(request).toHaveBeenCalledTimes(1);
    resolveRequest("check-in");
    await expect(first).resolves.toEqual({ started: true, value: "check-in" });
    expect(lock.current).toBe(false);
  });

  it("releases the guard after a failed request so the user can retry", async () => {
    const lock = { current: false };
    await expect(
      runOnce(lock, async () => {
        throw new Error("server unavailable");
      }),
    ).rejects.toThrow("server unavailable");
    expect(lock.current).toBe(false);
  });
});
