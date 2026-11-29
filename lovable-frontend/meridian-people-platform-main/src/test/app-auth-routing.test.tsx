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
});
