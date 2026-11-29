import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Camera, Check, CircleAlert, Clock3, Fingerprint, IdCard, MapPin, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeridianMark } from "@/components/meridian/brand";
import { employees } from "@/lib/meridian-data";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/kiosk")({
  ssr: false,
  head: () => ({ meta: [{ title: "Attendance kiosk | Meridian HRMS" }, { name: "description", content: "Simulated employee attendance kiosk for Meridian HRMS." }, { property: "og:title", content: "Attendance kiosk | Meridian HRMS" }, { property: "og:description", content: "Simulated employee attendance kiosk for Meridian HRMS." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AttendanceKiosk,
});

function AttendanceKiosk() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [employeeId, setEmployeeId] = useState("MRD-1042");
  const [method, setMethod] = useState("Face scan");
  const [state, setState] = useState<"ready" | "scanning" | "verified" | "failed" | "checked-in" | "checked-out">("ready");
  const [time, setTime] = useState("");
  const person = useMemo(() => employees.find((employee) => employee.id.toLowerCase() === employeeId.trim().toLowerCase()), [employeeId]);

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

  if (loading || !user) {
    return <main className="grid min-h-dvh place-items-center bg-meridian-deep p-6 text-center text-white"><p role="status">Checking your Meridian session…</p></main>;
  }

  const beginScan = () => {
    setState("scanning");
    window.setTimeout(() => setState(person ? "verified" : "failed"), 950);
  };
  const reset = () => { setEmployeeId(""); setState("ready"); };
  const complete = (action: "checked-in" | "checked-out") => setState(action);

  return <main className="min-h-dvh bg-meridian-deep text-white"><header className="flex min-h-[76px] items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-8"><MeridianMark inverse /><div className="hidden text-center sm:block"><p className="font-bold">Meridian Technologies</p><p className="mt-1 text-xs text-white/50">Bengaluru headquarters · Main entrance</p></div><div className="text-right"><p className="text-lg font-bold tabular-nums">{time || "--:--:--"}</p><p className="mt-1 text-xs text-white/50">Thursday, 26 November 2026</p></div></header>
    <div className="mx-auto grid min-h-[calc(100dvh-76px)] max-w-[1260px] items-center gap-8 px-5 py-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 lg:px-10"><section><div className="mb-5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-meridian-teal"><ShieldCheck className="size-4" />Attendance kiosk · Demo</div><h1 className="text-[32px] font-bold leading-tight sm:text-[38px]">Check in for your day.</h1><p className="mt-3 max-w-lg text-sm leading-7 text-white/65">Identify yourself to record an attendance event. Every step on this kiosk is simulated.</p><div className="mt-8 grid gap-5 rounded-md border border-white/15 bg-white/5 p-5 sm:p-6"><label className="grid gap-2 text-sm font-bold">Employee ID<Input value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setState("ready"); }} placeholder="e.g. MRD-1042" className="h-12 border-white/20 bg-white/5 text-white placeholder:text-white/35" onKeyDown={(event) => { if (event.key === "Enter") beginScan(); }} /></label><fieldset><legend className="mb-2 text-sm font-bold">Attendance method</legend><div className="grid grid-cols-3 gap-2">{[{ label: "Face scan", icon: Camera }, { label: "Fingerprint", icon: Fingerprint }, { label: "Employee ID", icon: IdCard }].map((item) => <Button key={item.label} type="button" variant={method === item.label ? "secondary" : "outline"} className={`h-auto min-h-14 flex-col gap-1.5 border-white/15 px-2 py-2 text-xs ${method === item.label ? "bg-white text-meridian-deep" : "bg-transparent text-white hover:bg-white/10 hover:text-white"}`} onClick={() => setMethod(item.label)}><item.icon className="size-4" />{item.label}</Button>)}</div></fieldset>
      {state === "ready" && <Button className="h-14 w-full bg-meridian-blue text-base text-white hover:bg-meridian-blue/90" onClick={beginScan}><Camera className="size-5" />Verify identity</Button>}
      {state === "scanning" && <div role="status" className="flex h-14 items-center justify-center gap-3 rounded-sm bg-meridian-blue/20 text-sm font-bold text-white"><span className="size-4 animate-pulse rounded-full bg-meridian-teal" />Checking demo record…</div>}
      {state === "failed" && <div role="alert" className="rounded-sm border border-meridian-red/30 bg-meridian-red/10 p-4"><p className="flex items-center gap-2 font-bold text-white"><CircleAlert className="size-4 text-meridian-red" />Employee not recognized</p><p className="mt-2 text-xs leading-5 text-white/65">Try a sample employee ID such as MRD-1042. No biometric hardware is connected.</p></div>}
      {state === "verified" && <div className="grid gap-3 sm:grid-cols-2"><Button className="h-14 bg-meridian-green text-white hover:bg-meridian-green/90" onClick={() => complete("checked-in")}><Check className="size-5" />Punch in</Button><Button variant="outline" className="h-14 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => complete("checked-out")}><Clock3 className="size-5" />Punch out</Button></div>}
      {(state === "checked-in" || state === "checked-out") && <div role="status" className="rounded-sm border border-meridian-green/35 bg-meridian-green/10 p-4"><p className="flex items-center gap-2 font-bold text-white"><Check className="size-4 text-meridian-green" />{state === "checked-in" ? "Punch-in recorded" : "Punch-out recorded"}</p><p className="mt-2 text-xs text-white/65">{person?.name ?? "Employee"} · {time} IST · Simulated attendance event</p></div>}
      {(state === "failed" || state === "checked-in" || state === "checked-out") && <Button variant="ghost" className="w-full text-white/70 hover:bg-white/10 hover:text-white" onClick={reset}><RotateCcw className="size-4" />Ready for next employee</Button>}</div><Link to="/" className="mt-6 inline-flex items-center gap-2 text-sm text-white/55 hover:text-white"><ArrowLeft className="size-4" />Return to Meridian home</Link></section>
      <section className="grid gap-4"><div className="relative grid min-h-[340px] place-items-center overflow-hidden rounded-md border border-white/15 bg-white/5 p-7 text-center sm:min-h-[440px]"><div className="max-w-sm">{state === "verified" || state === "checked-in" || state === "checked-out" ? <><span className="mx-auto grid size-24 place-items-center rounded-full border-2 border-meridian-green/60 bg-meridian-green/15 text-2xl font-bold text-white">{person?.initials}</span><h2 className="mt-5 text-2xl font-bold">{person?.name}</h2><p className="mt-2 text-sm text-white/60">{person?.id} · {person?.department}</p><span className="mt-4 inline-flex rounded-sm bg-meridian-green/15 px-3 py-1.5 text-xs font-bold text-meridian-green">Identity verified · simulated</span></> : <><span className={`mx-auto grid size-24 place-items-center rounded-sm border border-white/15 bg-meridian-deep ${state === "scanning" ? "text-meridian-teal" : "text-white/70"}`}><Camera className="size-10" /></span><h2 className="mt-5 text-xl font-bold">{state === "scanning" ? "Verifying demo identity" : "Camera preview area"}</h2><p className="mt-2 text-sm leading-6 text-white/55">{method} · no camera permission or biometric data is used</p><p className="mx-auto mt-5 max-w-xs rounded-sm border border-white/10 px-4 py-3 text-xs leading-5 text-white/45">This visual represents a possible integration area only. Facial recognition, liveness, and fingerprint verification are not implemented.</p></>}</div></div><div className="grid grid-cols-3 gap-3">{[{ label: "Location", value: "Bengaluru HQ", icon: MapPin }, { label: "Terminal", value: "Kiosk 02", icon: IdCard }, { label: "Connection", value: "Demo only", icon: ShieldCheck }].map((item) => <div key={item.label} className="rounded-sm border border-white/10 px-3 py-3"><p className="flex items-center gap-2 text-[10px] text-white/45"><item.icon className="size-3.5" />{item.label}</p><p className="mt-2 truncate text-xs font-bold">{item.value}</p></div>)}</div></section>
    </div><p className="px-5 pb-5 text-center text-[10px] text-white/35">MERIDIAN HRMS · SIMULATED KIOSK · NO BIOMETRIC OR HARDWARE INTEGRATION</p>
  </main>;
}
