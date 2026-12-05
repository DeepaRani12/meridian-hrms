import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Camera, Check, CircleAlert, Clock3, Fingerprint, IdCard, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MeridianMark } from "@/components/meridian/brand";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/kiosk")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Attendance kiosk simulation | Shashwat Hardware" },
    { name: "description", content: "A simulated attendance workflow. It does not verify identity or write attendance records." },
    { property: "og:title", content: "Attendance kiosk simulation | Shashwat Hardware" },
    { property: "og:description", content: "A simulated attendance workflow with no biometric or attendance integration." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: AttendanceKiosk,
});

type KioskState = "ready" | "scanning" | "verified" | "failed" | "checked-in" | "checked-out";

function AttendanceKiosk() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [method, setMethod] = useState("Account");
  const [state, setState] = useState<KioskState>("ready");
  const [time, setTime] = useState("");
  const kioskDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(new Date());

  useEffect(() => {
    if (!loading && !user) void navigate({ to: "/login", replace: true });
  }, [loading, navigate, user]);

  useEffect(() => {
    if (loading || !user) return;
    const update = () => setTime(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }).format(new Date()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [loading, user]);

  if (loading || !user) return <main className="grid min-h-dvh place-items-center bg-meridian-deep p-6 text-center text-white"><p role="status">Checking your Shashwat Hardware session…</p></main>;

  const person = {
    name: user.name,
    id: user.employeeId || "No employee profile",
    department: user.department || "Department not assigned",
    initials: user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase(),
  };
  const beginScan = () => {
    setState("scanning");
    window.setTimeout(() => setState(user.employeeId ? "verified" : "failed"), 950);
  };
  const reset = () => setState("ready");
  const complete = (action: "checked-in" | "checked-out") => setState(action);

  return <main className="min-h-dvh bg-meridian-deep text-white">
    <header className="flex min-h-[76px] items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-8">
      <MeridianMark inverse />
      <div className="hidden text-center sm:block"><p className="font-bold">Shashwat Hardware</p><p className="mt-1 text-xs text-white/50">Attendance workflow simulation</p></div>
      <div className="text-right"><p className="text-lg font-bold tabular-nums">{time || "--:--:--"}</p><p className="mt-1 text-xs text-white/50">{kioskDate}</p></div>
    </header>
    <div className="mx-auto grid min-h-[calc(100dvh-76px)] max-w-[1260px] items-center gap-8 px-5 py-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 lg:px-10">
      <section>
        <div className="mb-5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-meridian-teal"><ShieldCheck className="size-4" />Attendance workflow · Simulation</div>
        <h1 className="text-[32px] font-bold leading-tight sm:text-[38px]">Check in for your day.</h1>
        <p className="mt-3 max-w-lg text-sm leading-7 text-white/65">This screen demonstrates an attendance flow using the currently authenticated account. It does not verify identity or write attendance records.</p>
        <div className="mt-8 grid gap-5 rounded-md border border-white/15 bg-white/5 p-5 sm:p-6">
          <div className="rounded-sm border border-white/10 p-4"><p className="text-xs text-white/50">Authenticated account</p><p className="mt-2 font-bold">{person.name}</p><p className="mt-1 text-xs text-white/60">{person.id} · {person.department}</p></div>
          <fieldset><legend className="mb-2 text-sm font-bold">Simulated verification method</legend><div className="grid grid-cols-3 gap-2">{[{ label: "Face", icon: Camera }, { label: "Fingerprint", icon: Fingerprint }, { label: "Account", icon: IdCard }].map((item) => <Button key={item.label} type="button" variant={method === item.label ? "secondary" : "outline"} className={`h-auto min-h-14 flex-col gap-1.5 border-white/15 px-2 py-2 text-xs ${method === item.label ? "bg-white text-meridian-deep" : "bg-transparent text-white hover:bg-white/10 hover:text-white"}`} onClick={() => { setMethod(item.label); setState("ready"); }}><item.icon className="size-4" />{item.label}</Button>)}</div></fieldset>
          {state === "ready" && <Button className="h-14 w-full bg-meridian-blue text-base text-white hover:bg-meridian-blue/90" onClick={beginScan}><ShieldCheck className="size-5" />Run simulation</Button>}
          {state === "scanning" && <div role="status" className="flex h-14 items-center justify-center gap-3 rounded-sm bg-meridian-blue/20 text-sm font-bold text-white"><span className="size-4 animate-pulse rounded-full bg-meridian-teal" />Running simulated check…</div>}
          {state === "failed" && <div role="alert" className="rounded-sm border border-meridian-amber/30 bg-meridian-amber/10 p-4"><p className="flex items-center gap-2 font-bold text-white"><CircleAlert className="size-4 text-meridian-amber" />Employee profile required</p><p className="mt-2 text-xs leading-5 text-white/65">This account has no linked employee ID. No identity was verified and no attendance record was created.</p></div>}
          {state === "verified" && <div className="grid gap-3 sm:grid-cols-2"><Button className="h-14 bg-meridian-green text-white hover:bg-meridian-green/90" onClick={() => complete("checked-in")}><Check className="size-5" />Simulate punch in</Button><Button variant="outline" className="h-14 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => complete("checked-out")}><Clock3 className="size-5" />Simulate punch out</Button></div>}
          {(state === "checked-in" || state === "checked-out") && <div role="status" className="rounded-sm border border-meridian-green/35 bg-meridian-green/10 p-4"><p className="flex items-center gap-2 font-bold text-white"><Check className="size-4 text-meridian-green" />{state === "checked-in" ? "Punch-in simulated" : "Punch-out simulated"}</p><p className="mt-2 text-xs text-white/65">{person.name} · {time} IST · Simulation only; no attendance record was written.</p></div>}
          {(state === "failed" || state === "checked-in" || state === "checked-out") && <Button variant="ghost" className="w-full text-white/70 hover:bg-white/10 hover:text-white" onClick={reset}><RotateCcw className="size-4" />Reset simulation</Button>}
        </div>
        <Link to="/" className="mt-6 inline-flex items-center gap-2 text-sm text-white/55 hover:text-white"><ArrowLeft className="size-4" />Return to Shashwat Hardware</Link>
      </section>
      <section className="grid gap-4"><div className="relative grid min-h-[340px] place-items-center overflow-hidden rounded-md border border-white/15 bg-white/5 p-7 text-center sm:min-h-[440px]"><div className="max-w-sm">
        {state === "verified" || state === "checked-in" || state === "checked-out" ? <><span className="mx-auto grid size-24 place-items-center rounded-full border-2 border-meridian-green/60 bg-meridian-green/15 text-2xl font-bold text-white">{person.initials}</span><h2 className="mt-5 text-2xl font-bold">{person.name}</h2><p className="mt-2 text-sm text-white/60">{person.id} · {person.department}</p><span className="mt-4 inline-flex rounded-sm bg-meridian-green/15 px-3 py-1.5 text-xs font-bold text-meridian-green">Simulation result · no identity verification</span></> : <><span className={`mx-auto grid size-24 place-items-center rounded-sm border border-white/15 bg-meridian-deep ${state === "scanning" ? "text-meridian-teal" : "text-white/70"}`}><ShieldCheck className="size-10" /></span><h2 className="mt-5 text-xl font-bold">{state === "scanning" ? "Simulating verification" : "Attendance simulation"}</h2><p className="mt-2 text-sm leading-6 text-white/55">{method} · no camera, biometric data or attendance API is used</p><p className="mx-auto mt-5 max-w-xs rounded-sm border border-white/10 px-4 py-3 text-xs leading-5 text-white/45">No biometric verification, hardware integration or attendance writing is implemented here.</p></>}</div></div><div className="grid grid-cols-3 gap-3">{[{ label: "Location", value: "Not configured" }, { label: "Terminal", value: "Simulation" }, { label: "Connection", value: "No attendance API" }].map((item) => <div key={item.label} className="rounded-sm border border-white/10 px-3 py-3"><p className="text-[10px] text-white/45">{item.label}</p><p className="mt-2 truncate text-xs font-bold">{item.value}</p></div>)}</div></section>
    </div>
    <p className="px-5 pb-5 text-center text-[10px] text-white/35">SHASHWAT HARDWARE · SIMULATION ONLY · NO BIOMETRIC OR ATTENDANCE INTEGRATION</p>
  </main>;
}
