import { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "../../lib/api";

type ConnectionState = "checking" | "online" | "offline";

export function DesktopConnectivity() {
  const [state, setState] = useState<ConnectionState>("checking");
  const [attempt, setAttempt] = useState(0);
  const desktopInfo = typeof window === "undefined" ? undefined : window.desktopInfo;

  useEffect(() => {
    if (!desktopInfo?.isDesktop) return;
    const controller = new AbortController();
    let active = true;
    void apiFetch(`${API_BASE_URL}/health`, { signal: controller.signal })
      .then((response) => {
        if (active) setState(response.ok ? "online" : "offline");
      })
      .catch(() => {
        if (active) setState("offline");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, desktopInfo?.isDesktop]);

  if (!desktopInfo?.isDesktop || (state === "online" && !desktopInfo.configError)) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-950 shadow"
    >
      <span>
        {desktopInfo.configError
          ? `Desktop API configuration error: ${desktopInfo.configError}`
          : state === "checking"
            ? "Connecting to HRMS services..."
            : "HRMS services are unavailable. Check your internet connection and try again."}
      </span>
      {state === "offline" && !desktopInfo.configError && (
        <button
          type="button"
          className="rounded border border-amber-800 px-3 py-1 font-medium"
          onClick={() => {
            setState("checking");
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </button>
      )}
    </div>
  );
}
