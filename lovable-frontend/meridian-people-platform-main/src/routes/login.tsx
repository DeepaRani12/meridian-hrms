import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeridianMark } from "@/components/meridian/brand";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in | Shashwat Hardware" },
      { name: "description", content: "Sign in to the Shashwat Hardware workforce workspace." },
      { property: "og:title", content: "Sign in | Shashwat Hardware" },
      {
        property: "og:description",
        content: "Sign in to the Shashwat Hardware workforce workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  useEffect(() => {
    window.desktopInfo?.reportDiagnostic({ kind: "component_mount", component: "LoginPage" });
    return () => window.desktopInfo?.reportDiagnostic({ kind: "component_unmount", component: "LoginPage" });
  }, []);
  const { user } = useAuth();
  if (user?.mustChangePassword) return <PasswordChangeForm />;

  return (
    <main className="grid min-h-dvh bg-card lg:grid-cols-[minmax(0,1fr)_minmax(450px,0.9fr)]">
      <section className="relative hidden min-h-dvh flex-col justify-between overflow-hidden bg-meridian-deep p-10 text-white lg:flex xl:p-14">
        <Link to="/" aria-label="Shashwat Hardware home">
          <MeridianMark inverse />
        </Link>
        <div className="relative z-10 max-w-xl">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-meridian-teal">
            SHASHWAT HARDWARE
          </p>
          <h1 className="mt-5 text-[34px] font-bold leading-[1.3]">
            One clear view of your people and operations.
          </h1>
          <p className="mt-4 max-w-lg text-base leading-8 text-white/70">
            Manage your workforce through one secure, connected workspace.
          </p>
          <div className="mt-9 rounded-md border border-white/15 bg-white/5 p-6">
            <div className="flex items-center gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-sm bg-white/10 font-serif text-2xl font-bold text-white">
                S
              </span>
              <div>
                <p className="text-lg font-bold">Shashwat Hardware</p>
                <p className="mt-1 text-sm text-white/60">Human Resources Management</p>
              </div>
            </div>
            <div className="mt-6 border-t border-white/10 pt-5">
              <p className="text-sm font-semibold">A focused workspace for your team</p>
              <p className="mt-2 text-sm leading-6 text-white/65">
                Employee records, attendance, leave, and payroll access are available according to
                your account permissions.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs text-white/55">
          <ShieldCheck className="size-4 text-meridian-teal" />
          Sign in with your Shashwat Hardware account
        </div>
      </section>
      <section className="flex min-h-dvh items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[450px]">
          <Link
            to="/"
            className="mb-10 inline-flex items-center gap-2 text-sm font-bold text-muted-foreground hover:text-primary lg:hidden"
          >
            <ArrowLeft className="size-4" />
            Shashwat Hardware
          </Link>
          <div className="mb-8">
            <div className="mb-9 hidden lg:block">
              <MeridianMark />
            </div>
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-meridian-blue">
              YOUR WORKSPACE
            </p>
            <h2 className="mt-3 text-[30px] font-bold leading-tight">Welcome back.</h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Sign in to access your workforce workspace.
            </p>
          </div>
          <LoginForm />
          <div className="mt-8 border-t border-border pt-6 text-center text-xs leading-5 text-muted-foreground">
            Your role and workspace access are assigned by your Shashwat Hardware account.
          </div>
          <p className="mt-8 text-center text-xs text-muted-foreground">
            <LockKeyhole className="mr-1 inline size-3.5" />
            For password assistance, contact your HR administrator.
          </p>
          {window.desktopInfo && (
            <button
              type="button"
              className="mt-4 w-full text-center text-xs text-muted-foreground underline underline-offset-4"
              onClick={() => void window.desktopInfo?.openLogFolder()}
            >
              Open diagnostics folder
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

function LoginForm() {
  useEffect(() => {
    window.desktopInfo?.reportDiagnostic({ kind: "component_mount", component: "LoginForm" });
    return () => window.desktopInfo?.reportDiagnostic({ kind: "component_unmount", component: "LoginForm" });
  }, []);
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await login(email, password);
      if (user.mustChangePassword) return;
      await navigate({
        to: "/workspace/$role/$page",
        params: { role: user.role, page: "overview" },
      });
    } catch (issue) {
      setError(issue instanceof ApiError ? issue.message : "Unable to sign in. Please try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-5">
      <label className="grid gap-2 text-sm font-bold">
        Email address
        <Input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@company.com"
          className="h-12"
        />
      </label>
      <label className="grid gap-2 text-sm font-bold">
        Password
        <span className="relative">
          <Input
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-12 pr-12"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-1 top-1/2 -translate-y-1/2"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff /> : <Eye />}
          </Button>
        </span>
      </label>
      {error && (
        <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-12 w-full">
        {busy ? "Signing in…" : "Sign in"}
        <ArrowRight className="size-4" />
      </Button>
    </form>
  );
}

function PasswordChangeForm() {
  const navigate = useNavigate();
  const { changePassword } = useAuth();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const submitPasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const changedUser = await changePassword(currentPassword, newPassword);
      await navigate({
        to: "/workspace/$role/$page",
        params: { role: changedUser.role, page: "overview" },
      });
    } catch (issue) {
      setError(issue instanceof ApiError ? issue.message : "Unable to update your password.");
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-5 py-10">
      <section className="w-full max-w-lg rounded-md border border-border bg-card p-6 shadow-sm">
        <MeridianMark />
        <p className="mt-8 text-xs font-bold uppercase tracking-wider text-meridian-blue">
          First sign-in
        </p>
        <h1 className="mt-2 text-2xl font-bold">Set your new password</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A password change is required before you can open the HRMS.
        </p>
        <form onSubmit={(event) => void submitPasswordChange(event)} className="mt-6 grid gap-4">
          <label className="grid gap-2 text-sm font-bold">
            Temporary password
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            New password
            <Input
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <label className="grid gap-2 text-sm font-bold">
            Confirm new password
            <Input
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">
              {error}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Use 12–128 characters with lowercase, uppercase, a number and a symbol.
          </p>
          <Button type="submit" disabled={busy}>
            {busy ? "Updating…" : "Update password"}
            <ArrowRight className="size-4" />
          </Button>
        </form>
      </section>
    </main>
  );
}
