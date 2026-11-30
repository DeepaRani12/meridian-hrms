import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { UsersPermissions } from "@/components/meridian/workspace";
import { TOKEN_KEY } from "@/lib/api";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("database-backed Users & Permissions", () => {
  it("loads real account records, including an admin without an employee profile", async () => {
    localStorage.setItem(TOKEN_KEY, "admin-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{ id: "u-admin", name: "Sushma", email: "sushma@example.com", role: "admin", isActive: true, employeeProfile: null }],
      total: 1,
      page: 1,
      pages: 1,
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<UsersPermissions role="admin" query="" />);

    expect(await screen.findByText("Sushma")).toBeInTheDocument();
    expect(screen.getByText("No employee profile")).toBeInTheDocument();
    expect(screen.queryByText("Ananya Mehta")).not.toBeInTheDocument();
    expect(screen.queryByText("Rohan Kapoor")).not.toBeInTheDocument();
    expect(screen.queryByText("Priya Nair")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add user" })).not.toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/users?");
    expect(new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get("Authorization")).toBe("Bearer admin-token");
  });

  it("does not request user accounts for HR", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<UsersPermissions role="hr" query="" />);

    expect(await screen.findByText("Only a Company Administrator can view user accounts.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
