import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({ meta: [{ title: "Shashwat Hardware | HRMS" }] }),
  component: ApplicationEntry,
});

function ApplicationEntry() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (user) {
      void navigate({
        to: "/workspace/$role/$page",
        params: { role: user.role, page: "overview" },
        replace: true,
      });
    } else {
      void navigate({ to: "/login", replace: true });
    }
  }, [loading, navigate, user]);

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-center">
      <p className="text-muted-foreground" role="status">Opening Shashwat Hardware HRMS…</p>
    </main>
  );
}
