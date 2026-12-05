import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { WorkspaceApp } from "@/components/meridian/workspace";
import { pageTitles, roleDetails } from "@/lib/meridian-data";
import { useAuth } from "@/lib/auth-context";
import { canAccessWorkspace, isWorkspaceRole } from "@/lib/meridian-session";

export const Route = createFileRoute("/workspace/$role/$page")({
  ssr: false,
  head: ({ params }) => {
    const role = isWorkspaceRole(params.role) ? params.role : "employee";
    const page = pageTitles[params.page] ?? "Workspace";
    const title = `${page} · ${roleDetails[role].label} | Shashwat Hardware HRMS`;
    const description = `${page} in the ${roleDetails[role].label.toLowerCase()} workspace for Shashwat Hardware HRMS.`;
    return { meta: [{ title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] };
  },
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { role, page } = Route.useParams();
  useEffect(() => {
    if (loading) return;
    if (!user) {
      void navigate({ to: "/login", replace: true });
    } else if (user.mustChangePassword) {
      void navigate({ to: "/login", replace: true });
    } else if (!isWorkspaceRole(user.role) || !canAccessWorkspace(user.role, role)) {
      if (isWorkspaceRole(user.role)) {
        void navigate({ to: "/workspace/$role/$page", params: { role: user.role, page: "overview" }, replace: true });
      } else {
        void navigate({ to: "/login", replace: true });
      }
    }
  }, [loading, navigate, role, user]);

  if (loading || !user || user.mustChangePassword || !isWorkspaceRole(user.role) || !canAccessWorkspace(user.role, role)) {
    return <main className="grid min-h-dvh place-items-center bg-background p-6 text-center"><p className="text-muted-foreground">Opening your workspace…</p></main>;
  }
  return <WorkspaceApp role={user.role} user={user} page={page} />;
}
