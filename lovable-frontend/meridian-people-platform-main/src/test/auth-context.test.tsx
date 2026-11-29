import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { TOKEN_KEY } from "@/lib/api";

const account = { id: "u1", name: "Priya Nair", email: "priya@example.com", role: "employee" as const };

function AuthHarness() {
  const { user, loading, login, logout } = useAuth();
  return <div>
    <span>{loading ? "loading" : user?.name ?? "signed out"}</span>
    <button onClick={() => void login("priya@example.com", "secret")}>login</button>
    <button onClick={logout}>logout</button>
  </div>;
}

describe("AuthProvider", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("restores the signed-in user through /auth/me", async () => {
    localStorage.setItem(TOKEN_KEY, "saved-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: account }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<AuthProvider><AuthHarness /></AuthProvider>);

    expect(await screen.findByText("Priya Nair")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/me$/),
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer saved-token");
  });

  it("stores the returned JWT on login and clears it on logout", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: "new-token", user: account }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AuthProvider><AuthHarness /></AuthProvider>);

    fireEvent.click(screen.getByText("login"));
    expect(await screen.findByText("Priya Nair")).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token"));
    fireEvent.click(screen.getByText("logout"));
    expect(await screen.findByText("signed out")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
