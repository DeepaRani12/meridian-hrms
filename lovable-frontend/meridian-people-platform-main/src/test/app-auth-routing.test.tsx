import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { TOKEN_KEY } from "@/lib/api";

const account = {
  id: "admin-1",
  name: "Avery Admin",
  email: "avery@example.com",
  role: "admin" as const,
};

async function renderRouter(path: string) {
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}

describe("authenticated application routing", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("keeps login inputs mounted and focused across controlled value updates", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await renderRouter("/login");
    const email = screen.getByLabelText("Email address") as HTMLInputElement;
    const password = screen.getByLabelText("Password") as HTMLInputElement;

    email.focus();
    for (const value of ["a", "a@", "a@b", "a@b.test"]) {
      fireEvent.change(email, { target: { value } });
      expect(document.activeElement).toBe(email);
      expect(email.value).toBe(value);
    }

    password.focus();
    for (const value of ["x", "xy", "xyz", "xyz123"]) {
      fireEvent.change(password, { target: { value } });
      expect(document.activeElement).toBe(password);
      expect(password.value).toBe(value);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps login inputs editable while the authentication request is pending", async () => {
    let finishLogin!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finishLogin = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    await renderRouter("/login");
    const email = screen.getByLabelText("Email address") as HTMLInputElement;
    const password = screen.getByLabelText("Password") as HTMLInputElement;

    fireEvent.change(email, { target: { value: "avery@example.com" } });
    fireEvent.change(password, { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: /signing in/i })).toBeDisabled();
    expect(email).not.toBeDisabled();
    expect(password).not.toBeDisabled();

    email.focus();
    fireEvent.change(email, { target: { value: "avery+typed@example.com" } });
    expect(document.activeElement).toBe(email);
    expect(email.value).toBe("avery+typed@example.com");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    password.focus();
    fireEvent.change(password, { target: { value: "edited-while-pending" } });
    expect(document.activeElement).toBe(password);
    expect(password.value).toBe("edited-while-pending");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finishLogin(new Response(JSON.stringify({ token: "cycle-token", user: account }), { status: 200 }));
    expect(await screen.findByRole("heading", { name: "Workforce overview" })).toBeInTheDocument();
  });

  it("supports repeated login and logout cycles", async () => {
    let loginCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/login")) {
        loginCount += 1;
        return new Response(JSON.stringify({ token: `cycle-token-${loginCount}`, user: account }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: "Unexpected request" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const router = await renderRouter("/login");

    for (let cycle = 1; cycle <= 2; cycle += 1) {
      fireEvent.change(screen.getByLabelText("Email address"), { target: { value: account.email } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: `password-${cycle}` } });
      fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
      expect(await screen.findByRole("heading", { name: "Workforce overview" })).toBeInTheDocument();
      expect(localStorage.getItem(TOKEN_KEY)).toBe(`cycle-token-${cycle}`);

      fireEvent.click(screen.getByRole("button", { name: /avery admin/i }));
      fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
      fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
      expect(await screen.findByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
      await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
      expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    }
    expect(loginCount).toBe(2);
  });

  it("redirects a logged-out root visit to the real login page", async () => {
    const router = await renderRouter("/");

    expect(await screen.findByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("redirects a logged-out user away from a protected workspace route", async () => {
    const router = await renderRouter("/workspace/admin/overview");

    expect(await screen.findByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("restores a saved JWT session at root and opens the authenticated dashboard", async () => {
    localStorage.setItem(TOKEN_KEY, "saved-token");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: account }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const router = await renderRouter("/");

    expect(await screen.findByRole("heading", { name: "Workforce overview" })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/workspace/admin/overview"));
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/me$/),
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
  });

  it("logs in through the backend API and logs back out to login", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: "new-token", user: account }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const router = await renderRouter("/login");

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: account.email } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "real-password" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("heading", { name: "Workforce overview" })).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/login$/),
      expect.objectContaining({ method: "POST" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /avery admin/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));

    expect(await screen.findByRole("heading", { name: "Welcome back." })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it("shows unavailable reports without fabricated report rows", async () => {
    localStorage.setItem(TOKEN_KEY, "saved-token");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) return new Response(JSON.stringify({ user: account }), { status: 200 });
      if (url.endsWith("/dashboard")) return new Response(JSON.stringify({ totalEmployees: 0, activeEmployees: 0, presentToday: null, attendancePolicyConfigured: false, faceEnrolled: 0, failedAttemptsToday: 0, recent: [] }), { status: 200 });
      if (url.endsWith("/attendance/policy")) return new Response(JSON.stringify({ policy: { isConfigured: false } }), { status: 200 });
      if (url.includes("/reports/attendance")) return new Response(JSON.stringify({ rows: [], daily: [], employeeDaily: [], departments: [], range: { from: "2026-06-01", to: "2026-06-01" } }), { status: 200 });
      if (url.includes("/notifications")) return new Response(JSON.stringify(url.endsWith("unread-count") ? { count: 0 } : { items: [] }), { status: 200 });
      return new Response(JSON.stringify({ message: "Not configured for this test" }), { status: 503 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await renderRouter("/workspace/admin/overview");

    fireEvent.click(await screen.findByRole("link", { name: "Reports & analytics" }));
    expect(await screen.findByRole("heading", { name: "Attendance trend" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "People report" })).toBeInTheDocument();
  });
});
