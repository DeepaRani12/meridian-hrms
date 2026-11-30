import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/change-password")({
  ssr: false,
  head: () => ({ meta: [{ title: "Change temporary password | Meridian HRMS" }] }),
  component: ChangeTemporaryPasswordPage,
});

function ChangeTemporaryPasswordPage() {
  const navigate = useNavigate();
  const { user, loading, changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) void navigate({ to: "/login", replace: true });
    else if (!user.mustChangePassword) {
      void navigate({ to: "/workspace/$role/$page", params: { role: user.role, page: "overview" }, replace: true });
    }
  }, [loading, navigate, user]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (newPassword.length < 12) {
      setError("Choose a password with at least 12 characters.");
      return;
    }
    if (newPassword !== confirmation) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      if (user) await navigate({ to: "/workspace/$role/$page", params: { role: user.role, page: "overview" }, replace: true });
    } catch (issue) {
      setError(issue instanceof ApiError ? issue.message : "Unable to update your password. Please try again.");
      setBusy(false);
    }
  };

  if (loading || !user || !user.mustChangePassword) {
    return <main className="grid min-h-dvh place-items-center bg-background p-6"><p role="status" className="text-sm text-muted-foreground">Checking your account…</p></main>;
  }

  return <main className="grid min-h-dvh place-items-center bg-background p-5">
    <section className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-sm sm:p-8">
      <p className="text-xs font-bold uppercase tracking-[0.1em] text-meridian-blue">SECURE YOUR ACCOUNT</p>
      <h1 className="mt-3 text-2xl font-bold">Set a new password</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Your temporary password can only be used to change it. Choose a new password of at least 12 characters to continue.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="grid gap-2 text-sm font-bold">Temporary password<Input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">New password<Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">Confirm new password<Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
        {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Updating password…" : "Update password"}</Button>
      </form>
    </section>
  </main>;
}
