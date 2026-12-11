import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck, Check, Clock3, Fingerprint, History, LoaderCircle, RefreshCw,
  ShieldAlert, UserRound, Users, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { employeeApi, type ApiUser } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  createInitialFingerprintDemoState, fingerprintSimulationAdapter,
  mapAuthenticatedUserToDemoEmployee, mapDirectoryEmployeeToDemoEmployee,
  type DemoScanOutcome, type FingerprintDemoEmployee, type FingerprintDemoState,
} from "@/lib/fingerprint-demo";

type DemoTab = "overview" | "enrollment" | "attendance" | "history";

const progressLabels = ["Place finger on simulated scanner", "Reading simulated scanner signal", "Checking simulated employee profile"];
const delay = (milliseconds: number) => new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const isManagerRole = (role: ApiUser["role"]) => role === "admin" || role === "hr";

function DemoBadge() {
  return <span className="inline-flex items-center gap-2 rounded-sm border border-meridian-amber/40 bg-meridian-amber/10 px-3 py-2 text-xs font-bold tracking-wide text-foreground">DEMO / SIMULATION — NO REAL FINGERPRINT AUTHENTICATION</span>;
}

function Metric({ label, value, icon: Icon }: { label: string; value: string | number; icon: typeof Users }) {
  return <section className="rounded-md border border-border bg-card p-5"><div className="flex items-start justify-between gap-3"><p className="text-sm text-muted-foreground">{label}</p><span className="grid size-9 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><Icon className="size-4" /></span></div><p className="mt-3 text-2xl font-bold tabular-nums">{value}</p><p className="mt-1 text-xs text-muted-foreground">Simulation data</p></section>;
}

function ScannerVisual({ busy, stage }: { busy: boolean; stage: string }) {
  return <div className="flex flex-col items-center justify-center rounded-md border border-border bg-muted/40 px-5 py-8 text-center">
    <div className={`relative grid size-36 place-items-center rounded-full border-2 ${busy ? "border-meridian-teal" : "border-meridian-blue/30"} bg-card`}>
      {busy && <span className="absolute inset-2 animate-ping rounded-full border border-meridian-teal/40" />}
      <Fingerprint className={`relative size-20 ${busy ? "text-meridian-teal" : "text-meridian-blue"}`} strokeWidth={1.3} />
      {busy && <LoaderCircle className="absolute -right-1 -top-1 size-7 animate-spin rounded-full bg-card p-1 text-meridian-teal" />}
    </div>
    <p className="mt-5 font-bold">{busy ? stage : "Scanner simulation ready"}</p>
    <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">No fingerprint is read. This animation and its outcomes are simulated.</p>
  </div>;
}

function EmployeeSelect({ employees, value, onChange, label }: {
  employees: FingerprintDemoEmployee[];
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return <label className="grid gap-2 text-sm font-bold">{label}<select aria-label={label} className="meridian-input h-11" value={value} onChange={(event) => onChange(event.target.value)}>
    {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employeeId || "Employee ID not assigned"}</option>)}
  </select></label>;
}

function EmptyState({ children }: { children: string }) {
  return <div className="p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

function formatEmployeeId(employee: FingerprintDemoEmployee) {
  return employee.employeeId || "Employee ID not assigned";
}

function ProfileSummary({ employee }: { employee: FingerprintDemoEmployee }) {
  return <div className="rounded-sm border border-border bg-muted/40 p-4">
    <div className="flex items-center gap-2 font-bold"><UserRound className="size-4 text-meridian-blue" />{employee.name}</div>
    <p className="mt-1 text-xs text-muted-foreground">{formatEmployeeId(employee)}</p>
    <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
      <div><dt className="text-muted-foreground">Department</dt><dd className="mt-0.5 font-semibold">{employee.department || "Not provided"}</dd></div>
      <div><dt className="text-muted-foreground">Designation</dt><dd className="mt-0.5 font-semibold">{employee.designation || "Not provided"}</dd></div>
      {employee.email && <div className="sm:col-span-2"><dt className="text-muted-foreground">Email</dt><dd className="mt-0.5 break-all font-semibold">{employee.email}</dd></div>}
    </dl>
  </div>;
}

function StateNotice({ children }: { children: string }) {
  return <div role="status" className="flex items-center gap-3 rounded-md border border-border bg-card p-5 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />{children}</div>;
}

function responseMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to load the employee directory. Please try again.";
}

export function FingerprintDemo() {
  const { user, loading: authLoading } = useAuth();
  const isManager = Boolean(user && isManagerRole(user.role));
  const [tab, setTab] = useState<DemoTab>("overview");
  const [state, setState] = useState<FingerprintDemoState>(() => createInitialFingerprintDemoState());
  const [employees, setEmployees] = useState<FingerprintDemoEmployee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [directoryError, setDirectoryError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<DemoScanOutcome>("success");

  useEffect(() => {
    setState(createInitialFingerprintDemoState());
    setTab("overview");
    setNotice("");
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (authLoading) return () => { active = false; };
    if (!user) {
      setEmployees([]);
      setSelectedEmployeeId("");
      setDirectoryError("");
      setLoadingEmployees(false);
      return () => { active = false; };
    }

    if (user.role === "employee") {
      const ownIdentity = mapAuthenticatedUserToDemoEmployee(user);
      setEmployees([ownIdentity]);
      setSelectedEmployeeId(ownIdentity.id);
      setDirectoryError("");
      setLoadingEmployees(false);
      return () => { active = false; };
    }

    setLoadingEmployees(true);
    setDirectoryError("");
    employeeApi.list({ page: 1, limit: 100 }).then(async (firstPage) => {
      const otherPages = await Promise.all(Array.from(
        { length: Math.max(0, firstPage.pages - 1) },
        (_, index) => employeeApi.list({ page: index + 2, limit: 100 }),
      ));
      const directoryEmployees = [firstPage, ...otherPages]
        .flatMap((page) => page.items)
        .filter((employee) => employee.isActive && employee.role === "employee")
        .map(mapDirectoryEmployeeToDemoEmployee);
      if (!active) return;
      setEmployees(directoryEmployees);
      setSelectedEmployeeId((current) => directoryEmployees.some((item) => item.id === current)
        ? current
        : directoryEmployees[0]?.id ?? "");
    }).catch((error: unknown) => {
      if (active) setDirectoryError(responseMessage(error));
    }).finally(() => {
      if (active) setLoadingEmployees(false);
    });

    return () => { active = false; };
  }, [authLoading, retry, user]);

  const ownIdentity = useMemo(() => user?.role === "employee" ? mapAuthenticatedUserToDemoEmployee(user) : null, [user]);
  const employee = user?.role === "employee"
    ? ownIdentity
    : employees.find((item) => item.id === selectedEmployeeId) ?? employees[0] ?? null;
  const visibleEmployees = user?.role === "employee" ? (ownIdentity ? [ownIdentity] : []) : employees;
  const visibleKeys = new Set(visibleEmployees.map((item) => item.id));
  const visibleEnrollments = state.enrollments.filter((item) => visibleKeys.has(item.employeeKey));
  const visibleAttendance = state.attendance.filter((item) => visibleKeys.has(item.employeeKey));
  const visibleScans = state.scans.filter((item) => visibleKeys.has(item.employeeKey));
  const enrolledKeys = new Set(visibleEnrollments.filter((item) => item.status === "enrolled").map((item) => item.employeeKey));
  const today = localDate(new Date());
  const todayRecords = visibleAttendance.filter((record) => record.date === today);
  const successCount = visibleScans.filter((scan) => scan.outcome === "success").length;
  const failureCount = visibleScans.filter((scan) => scan.outcome === "failure").length;
  const ownEnrollment = employee ? state.enrollments.find((item) => item.employeeKey === employee.id) : undefined;

  const animateScan = useCallback(async (operation: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try {
      for (const label of progressLabels) {
        setStage(label);
        await delay(250);
      }
      await operation();
    } finally {
      setBusy(false);
      setStage("");
    }
  }, []);

  async function runEnrollment(outcome: DemoScanOutcome) {
    if (!employee) return;
    await animateScan(async () => {
      const result = await fingerprintSimulationAdapter.enroll(employee, outcome);
      setState((current) => ({
        ...current,
        enrollments: [result, ...current.enrollments.filter((item) => item.employeeKey !== result.employeeKey)],
      }));
      setNotice(outcome === "success"
        ? `Simulated enrollment completed for ${employee.name}. No fingerprint template was created.`
        : `Simulated enrollment failed for ${employee.name}. No fingerprint was read or stored.`);
      setNoticeTone(outcome);
    });
  }

  async function runAttendance(outcome: DemoScanOutcome) {
    if (!employee) return;
    await animateScan(async () => {
      const result = await fingerprintSimulationAdapter.scanAttendance(employee, outcome, state.attendance);
      setState((current) => ({
        ...current,
        scans: [result.scan, ...current.scans],
        attendance: result.attendance
          ? [result.attendance, ...current.attendance.filter((record) => record.id !== result.attendance?.id)]
          : current.attendance,
      }));
      const displayId = formatEmployeeId(employee);
      setNotice(outcome === "success"
        ? `${employee.name} · ${displayId} · ${result.scan.result} · ${result.scan.timestamp}`
        : `${employee.name} · ${displayId} · Simulated scan rejected · no attendance record created`);
      setNoticeTone(outcome);
    });
  }

  const tabs: { id: DemoTab; label: string; icon: typeof Users }[] = [
    { id: "overview", label: "Dashboard", icon: Users },
    { id: "enrollment", label: "Enrollment", icon: Fingerprint },
    { id: "attendance", label: "Attendance scan", icon: Clock3 },
    { id: "history", label: "Simulation history", icon: History },
  ];

  if (authLoading) return <StateNotice>Restoring your authenticated profile…</StateNotice>;
  if (!user) return <section className="rounded-md border border-border bg-card p-8 text-center"><ShieldAlert className="mx-auto size-8 text-meridian-amber" /><h2 className="mt-3 font-bold">Sign in required</h2><p className="mt-2 text-sm text-muted-foreground">Sign in to view the fingerprint attendance demonstration.</p></section>;
  if (!isManager && user.role !== "employee") return <section className="rounded-md border border-border bg-card p-8 text-center"><ShieldAlert className="mx-auto size-8 text-meridian-amber" /><h2 className="mt-3 font-bold">Access not available</h2></section>;
  if (isManager && loadingEmployees) return <div className="space-y-5"><DemoBadge /><StateNotice>Loading employees from the real Employee Directory…</StateNotice></div>;
  if (isManager && directoryError) return <div className="space-y-5"><DemoBadge /><section role="alert" className="rounded-md border border-meridian-red/30 bg-meridian-red/5 p-5"><h2 className="font-bold">Employee Directory unavailable</h2><p className="mt-2 text-sm">{directoryError}</p><Button className="mt-4" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}><RefreshCw className="size-4" />Retry</Button></section></div>;
  if (!employee && isManager) return <div className="space-y-5"><DemoBadge /><section className="rounded-md border border-border bg-card p-8 text-center"><h2 className="font-bold">No active employees available</h2><p className="mt-2 text-sm text-muted-foreground">Add an active employee in the Employee Directory before demonstrating a scan.</p></section></div>;
  if (!employee) return <StateNotice>Loading your authenticated employee identity…</StateNotice>;

  return <div className="space-y-5">
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-meridian-amber/40 bg-meridian-amber/5 p-4">
      <div><DemoBadge /><p className="mt-2 text-xs leading-5 text-muted-foreground">Simulation only. No fingerprint is captured, matched, saved or sent to an API. Simulated scans never create real attendance records.</p></div>
      <span className="rounded-sm border border-border bg-card px-3 py-2 text-xs font-bold text-muted-foreground">No hardware or vendor SDK connected</span>
    </section>

    <div role="tablist" aria-label="Fingerprint simulation sections" className="flex flex-wrap gap-2 rounded-md border border-border bg-card p-2">
      {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => { setTab(item.id); setNotice(""); }} className={`inline-flex min-h-10 items-center gap-2 rounded-sm px-3 text-sm font-bold transition-colors ${tab === item.id ? "bg-meridian-blue text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}><item.icon className="size-4" />{item.label}</button>)}
    </div>

    {notice && <div role="status" className={`flex items-start gap-3 rounded-md border p-4 text-sm ${noticeTone === "success" ? "border-meridian-green/30 bg-meridian-green/5" : "border-meridian-red/30 bg-meridian-red/5"}`}><span className="mt-0.5">{noticeTone === "success" ? <Check className="size-4 text-meridian-green" /> : <X className="size-4 text-meridian-red" />}</span><p>{notice}</p></div>}

    {tab === "overview" && <div className="space-y-5">
      {isManager ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Simulated enrollments" value={enrolledKeys.size} icon={Users} />
        <Metric label="Today's simulated attendance" value={todayRecords.length} icon={Clock3} />
        <Metric label="Simulated successful scans" value={successCount} icon={BadgeCheck} />
        <Metric label="Simulated failed scans" value={failureCount} icon={ShieldAlert} />
      </div> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="My simulated enrollment" value={ownEnrollment?.status === "enrolled" ? "Simulated enrollment complete" : ownEnrollment ? "Simulated enrollment failed" : "Not enrolled · simulation"} icon={Fingerprint} />
        <Metric label="My simulated attendance today" value={todayRecords.length} icon={Clock3} />
        <Metric label="My successful scans" value={successCount} icon={BadgeCheck} />
        <Metric label="My failed scans" value={failureCount} icon={ShieldAlert} />
      </div>}
      <div className={`grid gap-5 ${isManager ? "xl:grid-cols-2" : "xl:grid-cols-[minmax(280px,0.8fr)_minmax(320px,1.2fr)]"}`}>
        {isManager ? <section className="rounded-md border border-border bg-card">
          <div className="border-b border-border px-5 py-4"><h2 className="font-bold">Enrollment status monitoring</h2><p className="mt-1 text-xs text-muted-foreground">Real Employee Directory identities; simulated statuses only.</p></div>
          <div className="divide-y divide-border">{employees.map((item) => {
            const enrollment = state.enrollments.find((entry) => entry.employeeKey === item.id);
            const enrolled = enrollment?.status === "enrolled";
            return <div key={item.id} className="flex items-center gap-3 px-5 py-3"><span className="grid size-9 place-items-center rounded-full bg-meridian-blue-soft text-xs font-bold text-meridian-blue">{item.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.name}</p><p className="text-xs text-muted-foreground">{formatEmployeeId(item)} · {item.department || "Department not provided"}</p></div><span className={`rounded-sm px-2 py-1 text-[11px] font-bold ${enrolled ? "bg-meridian-green/10 text-meridian-green" : enrollment ? "bg-meridian-red/10 text-meridian-red" : "bg-muted text-muted-foreground"}`}>{enrolled ? "Simulated enrollment complete" : enrollment ? "Simulated enrollment failed" : "Not enrolled · simulation"}</span></div>;
          })}</div>
        </section> : <section className="rounded-md border border-border bg-card p-5"><div className="mb-4"><h2 className="font-bold">My authenticated profile</h2><p className="mt-1 text-xs text-muted-foreground">Identity comes from your signed-in Shashwat Hardware account.</p></div><ProfileSummary employee={employee} /></section>}
        <section className="rounded-md border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h2 className="font-bold">{isManager ? "Recent simulated scans" : "My recent simulated scans"}</h2><p className="mt-1 text-xs text-muted-foreground">No real attendance records are shown here.</p></div><Button size="sm" variant="outline" onClick={() => setTab("attendance")}>Run simulated scan</Button></div>
          {visibleScans.length === 0 ? <EmptyState>No simulated scans yet.</EmptyState> : <div className="divide-y divide-border">{visibleScans.slice(0, 5).map((scan) => <div key={scan.id} className="flex items-center gap-3 px-5 py-3"><span className={`grid size-9 place-items-center rounded-full ${scan.outcome === "success" ? "bg-meridian-green/10 text-meridian-green" : "bg-meridian-red/10 text-meridian-red"}`}>{scan.outcome === "success" ? <Check className="size-4" /> : <X className="size-4" />}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{scan.employeeName} · {formatEmployeeId(employeeFor(visibleEmployees, scan.employeeKey, scan.employeeName, scan.employeeId))}</p><p className="text-xs text-muted-foreground">{scan.result}</p></div><time className="shrink-0 text-[11px] text-muted-foreground">{scan.timestamp}</time></div>)}</div>}
        </section>
      </div>
    </div>}

    {tab === "enrollment" && <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="font-bold">Simulated employee enrollment</h2><p className="mt-1 text-sm text-muted-foreground">{isManager ? "Select an active employee from the real Employee Directory." : "This simulation is scoped to your authenticated account."}</p></div>
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(260px,0.8fr)_minmax(320px,1.2fr)]">
        <div className="space-y-4">{isManager ? <EmployeeSelect employees={employees} value={employee.id} onChange={setSelectedEmployeeId} label="Directory employee" /> : <ProfileSummary employee={employee} />}<div className="rounded-sm bg-muted/60 p-4 text-sm"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Simulated enrollment status</p><p className="mt-2 font-bold">{ownEnrollment?.status === "enrolled" ? "Simulated enrollment complete" : ownEnrollment ? "Simulated enrollment failed" : "Not enrolled · simulation"}</p><p className="mt-1 text-xs text-muted-foreground">{ownEnrollment?.updatedAt ?? "No simulated enrollment action yet"}</p></div>
          <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void runEnrollment("success")}>Simulate successful enrollment</Button><Button disabled={busy} variant="outline" onClick={() => void runEnrollment("failure")}>Simulate failed enrollment</Button></div>
        </div>
        <ScannerVisual busy={busy} stage={stage} />
      </div>
    </section>}

    {tab === "attendance" && <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="font-bold">Simulated fingerprint attendance</h2><p className="mt-1 text-sm text-muted-foreground">A successful scenario toggles between a simulated check-in and check-out. Failure creates no attendance entry.</p></div>
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(260px,0.8fr)_minmax(320px,1.2fr)]">
        <div className="space-y-4">{isManager ? <EmployeeSelect employees={employees} value={employee.id} onChange={setSelectedEmployeeId} label="Attendance selected employee" /> : <ProfileSummary employee={employee} />}<div className="rounded-sm border border-border p-4"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{isManager ? "Selected directory identity" : "Your authenticated identity"}</p><p className="mt-2 font-bold">{employee.name}</p><p className="mt-1 text-sm text-muted-foreground">{formatEmployeeId(employee)} · {employee.department || "Department not provided"}</p></div><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void runAttendance("success")}>Simulate successful scan</Button><Button disabled={busy} variant="outline" onClick={() => void runAttendance("failure")}>Simulate failed scan</Button></div>
        </div>
        <ScannerVisual busy={busy} stage={stage} />
      </div>
      {visibleScans[0] && <div className="border-t border-border p-5"><h3 className="text-sm font-bold">Latest simulated result</h3><div className="mt-3 grid gap-3 rounded-sm bg-muted/50 p-4 sm:grid-cols-2"><p><span className="text-xs text-muted-foreground">Employee</span><span className="block font-bold">{visibleScans[0].employeeName}</span></p><p><span className="text-xs text-muted-foreground">Employee ID</span><span className="block font-bold">{formatEmployeeId(employeeFor(visibleEmployees, visibleScans[0].employeeKey, visibleScans[0].employeeName, visibleScans[0].employeeId))}</span></p><p><span className="text-xs text-muted-foreground">Timestamp</span><span className="block font-bold">{visibleScans[0].timestamp}</span></p><p><span className="text-xs text-muted-foreground">Attendance result</span><span className="block font-bold">{visibleScans[0].result}</span></p></div></div>}
    </section>}

    {tab === "history" && <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="font-bold">{isManager ? "Simulated attendance history" : "My simulated attendance history"}</h2><p className="mt-1 text-sm text-muted-foreground">Local simulated records only; this history is separate from live Attendance Management.</p></div>
      {visibleAttendance.length === 0 ? <EmptyState>No simulated attendance records yet. Run a successful simulated scan to add one.</EmptyState> : <div className="overflow-x-auto"><table className="meridian-table min-w-[700px]"><thead><tr><th>EMPLOYEE</th><th>DATE</th><th>CHECK IN</th><th>CHECK OUT</th><th>STATUS</th><th>RECORD TYPE</th></tr></thead><tbody>{visibleAttendance.map((record) => <tr key={record.id}><td><span className="font-bold">{record.employeeName}</span><span className="ml-2 text-xs text-muted-foreground">{record.employeeId || "Employee ID not assigned"}</span></td><td>{record.date}</td><td>{record.checkIn}</td><td>{record.checkOut || "—"}</td><td>{record.status}</td><td><span className="rounded-sm bg-meridian-amber/10 px-2 py-1 text-xs font-bold">SIMULATION ONLY</span></td></tr>)}</tbody></table></div>}
    </section>}

    <p className="text-center text-xs text-muted-foreground">All enrollment, scan and attendance values on this page are simulated and held in memory only.</p>
  </div>;
}

function employeeFor(employees: FingerprintDemoEmployee[], id: string, name: string, employeeId?: string): FingerprintDemoEmployee {
  return employees.find((item) => item.id === id) ?? { id, name, ...(employeeId ? { employeeId } : {}) };
}
