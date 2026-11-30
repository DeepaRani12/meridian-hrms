import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeridianMark } from "@/components/meridian/brand";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in | Meridian HRMS" }, { name: "description", content: "Sign in to your Meridian workforce workspace." }, { property: "og:title", content: "Sign in | Meridian HRMS" }, { property: "og:description", content: "Sign in to your Meridian workforce workspace." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: LoginPage,
});

function LoginPage() {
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
      if (user.mustChangePassword) {
        await navigate({ to: "/change-password" });
      } else {
        await navigate({ to: "/workspace/$role/$page", params: { role: user.role, page: "overview" } });
      }
    } catch (issue) {
      setError(issue instanceof ApiError ? issue.message : "Unable to sign in. Please try again.");
      setBusy(false);
    }
  };

  return <main className="grid min-h-dvh bg-card lg:grid-cols-[minmax(0,1fr)_minmax(450px,0.9fr)]">
    <section className="relative hidden min-h-dvh flex-col justify-between overflow-hidden bg-meridian-deep p-10 text-white lg:flex xl:p-14">
      <Link to="/" aria-label="Return to Meridian home"><MeridianMark inverse /></Link>
      <div className="relative z-10 max-w-xl"><p className="text-xs font-bold uppercase tracking-[0.12em] text-meridian-teal">MERIDIAN WORKFORCE SYSTEMS</p><h1 className="mt-5 text-[34px] font-bold leading-[1.3]">One clear view of your people and operations.</h1><p className="mt-4 max-w-lg text-base leading-8 text-white/70">A connected workforce, built around the people who make your business work.</p>
        <div className="mt-9 rounded-md border border-white/15 bg-white/5 p-5"><div className="flex items-center justify-between"><div><p className="text-sm font-bold">Workforce overview</p><p className="mt-1 text-xs text-white/55">Sample dashboard preview</p></div><span className="rounded-sm bg-meridian-green/20 px-2.5 py-1 text-xs font-bold text-white">MERIDIAN HRMS</span></div><div className="mt-5 grid grid-cols-3 gap-3"><div className="border-l-2 border-meridian-blue pl-3"><p className="text-2xl font-bold">284</p><p className="mt-1 text-xs text-white/55">Employees</p></div><div className="border-l-2 border-meridian-teal pl-3"><p className="text-2xl font-bold">253</p><p className="mt-1 text-xs text-white/55">Present</p></div><div className="border-l-2 border-meridian-amber pl-3"><p className="text-2xl font-bold">06</p><p className="mt-1 text-xs text-white/55">Approvals</p></div></div><div className="mt-6 flex h-20 items-end gap-2">{[36, 54, 48, 70, 62, 90, 76, 83, 60, 92, 70, 84].map((height, index) => <span key={index} className={`flex-1 rounded-t-sm ${index === 9 ? "bg-meridian-teal" : "bg-meridian-blue/75"}`} style={{ height: `${height}%` }} />)}</div></div>
      </div><div className="flex items-center gap-3 text-xs text-white/55"><ShieldCheck className="size-4 text-meridian-teal" />Sign in with your Meridian account</div>
    </section>
    <section className="flex min-h-dvh items-center justify-center px-5 py-10 sm:px-8"><div className="w-full max-w-[450px]"><Link to="/" className="mb-10 inline-flex items-center gap-2 text-sm font-bold text-muted-foreground hover:text-primary lg:hidden"><ArrowLeft className="size-4" />Meridian home</Link><div className="mb-8"><div className="mb-9 hidden lg:block"><MeridianMark /></div><p className="text-xs font-bold uppercase tracking-[0.1em] text-meridian-blue">YOUR WORKSPACE</p><h2 className="mt-3 text-[30px] font-bold leading-tight">Welcome back.</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">Sign in to access your workforce workspace.</p></div>
      <form onSubmit={submit} className="space-y-5"><label className="grid gap-2 text-sm font-bold">Email address<Input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" className="h-12" /></label><label className="grid gap-2 text-sm font-bold">Password<span className="relative"><Input type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 pr-12" /><Button type="button" variant="ghost" size="icon" aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff /> : <Eye />}</Button></span></label>{error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}<Button type="submit" disabled={busy} className="h-12 w-full">{busy ? "Signing in…" : "Sign in"}<ArrowRight className="size-4" /></Button></form>
      <div className="mt-8 border-t border-border pt-6 text-center text-xs leading-5 text-muted-foreground">Your role and workspace access are assigned by your Meridian account.</div>
      <p className="mt-8 text-center text-xs text-muted-foreground"><LockKeyhole className="mr-1 inline size-3.5" />For password assistance, contact your HR administrator.</p></div></section>
  </main>;
}
