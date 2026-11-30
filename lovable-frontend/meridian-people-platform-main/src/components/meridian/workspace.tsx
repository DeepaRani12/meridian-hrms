import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, CalendarDays, CalendarPlus, Fingerprint,
  ChartNoAxesColumnIncreasing, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp,
  Clock3, Download, FileText, Filter, LayoutDashboard, LogOut, MapPin, Menu, MoreHorizontal, Pencil, UserRoundX,
  Monitor, Search, Settings2, ShieldCheck, Sparkles, Timer, Users, WalletCards, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeridianMark } from "@/components/meridian/brand";
import { useAuth } from "@/lib/auth-context";
import { ApiError, employeeApi, usersApi, type ApiUser, type BackendUserAccount, type EmployeeInput, type EmploymentType } from "@/lib/api";
import { canManageEmployee, mapBackendEmployee, toDateInputValue, type DirectoryEmployee } from "@/lib/employee-directory";
import { AttendanceManagement, EmployeeAttendanceHistory } from "@/components/meridian/attendance";
import { FingerprintDemo } from "@/components/meridian/fingerprint-demo";
import {
  devices, employees as seedEmployees, formatINR, locations,
  pageTitles, requests as seedRequests, roleDetails, shifts, workspaceNavigation,
  type MeridianEmployee, type MeridianRequest, type WorkspaceRole,
} from "@/lib/meridian-data";

const iconMap = {
  "layout-dashboard": LayoutDashboard, users: Users, monitor: Monitor, "map-pin": MapPin,
  "shield-check": ShieldCheck, "wallet-cards": WalletCards,
  "chart-no-axes-column-increasing": ChartNoAxesColumnIncreasing, "lock-keyhole": ShieldCheck,
  "settings-2": Settings2, "clock-3": Clock3, "calendar-days": CalendarDays,
  "calendar-clock": CalendarDays, timer: Timer, bell: Bell, "contact-round": Users,
  "calendar-plus": CalendarPlus,
  fingerprint: Fingerprint,
};

function useBrowserList<T>(key: string, seed: T[]) {
  const [items, setItems] = useState(seed);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed)) setItems(parsed as T[]);
      }
    } catch {
      window.localStorage.removeItem(key);
    }
    setHydrated(true);
  }, [key]);
  useEffect(() => {
    if (hydrated) window.localStorage.setItem(key, JSON.stringify(items));
  }, [hydrated, items, key]);
  return [items, setItems] as const;
}

function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  const toneClass = tone === "success" ? "bg-meridian-green/10 text-meridian-green" :
    tone === "warning" ? "bg-meridian-amber/15 text-meridian-amber" :
    tone === "danger" ? "bg-meridian-red/10 text-meridian-red" :
    tone === "blue" ? "bg-meridian-blue-soft text-meridian-blue" :
    "bg-muted text-muted-foreground";
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2.5 py-1 text-xs font-bold ${toneClass}`}>{children}</span>;
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-md border border-border bg-card ${className}`}>{children}</section>;
}

function PanelHeading({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4"><h2 className="text-base font-bold text-foreground">{title}</h2>{action}</div>;
}

function StatCard({ label, value, change, icon: Icon, tone = "blue" }: { label: string; value: string; change: string; icon: typeof Users; tone?: string }) {
  const toneClass = tone === "green" ? "bg-meridian-green/10 text-meridian-green" : tone === "amber" ? "bg-meridian-amber/15 text-meridian-amber" : tone === "teal" ? "bg-meridian-teal/10 text-meridian-teal" : "bg-meridian-blue-soft text-meridian-blue";
  return (
    <Panel className="p-5">
      <div className="flex items-start justify-between gap-3"><p className="text-sm leading-6 text-muted-foreground">{label}</p><span className={`grid size-10 shrink-0 place-items-center rounded-sm ${toneClass}`}><Icon className="size-5" /></span></div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-2"><p className="text-[30px] font-bold leading-tight tabular-nums text-foreground">{value}</p><span className="inline-flex items-center gap-1 text-xs font-bold text-meridian-green"><ArrowUpRight className="size-3.5" />{change}</span></div>
    </Panel>
  );
}

function PageTitle({ role, page, subtitle }: { role: WorkspaceRole; page: string; subtitle?: string }) {
  const label = role === "admin" && page === "overview" ? "Workforce overview" :
    role === "hr" && page === "overview" ? "HR overview" :
    role === "employee" && page === "overview" ? "My dashboard" : pageTitles[page] ?? "Workspace";
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-meridian-blue">{roleDetails[role].label}</p><h1 className="text-[30px] font-bold leading-tight text-foreground">{label}</h1><p className="mt-2 text-sm text-muted-foreground">{subtitle ?? (role === "employee" ? "Your workday, at a glance." : "A clear view of your people and operations.")}</p></div><span className="hidden items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-sm text-muted-foreground sm:inline-flex"><CalendarDays className="size-4 text-meridian-blue" />Thursday, 26 November 2026</span></div>;
}

function TrendPanel() {
  const [period, setPeriod] = useState("This week");
  const values = [46, 63, 56, 75, 68, 89, 70];
  return (
    <Panel className="col-span-12 lg:col-span-8">
      <PanelHeading title="Attendance trend" action={<select aria-label="Attendance period" value={period} onChange={(event) => setPeriod(event.target.value)} className="meridian-input h-9 min-h-9 text-xs"><option>This week</option><option>This month</option><option>Last month</option></select>} />
      <div className="px-5 pb-4 pt-5"><div className="mb-4 flex items-end justify-between gap-4"><div><p className="text-3xl font-bold tabular-nums">94.7%</p><p className="mt-1 text-xs text-muted-foreground">Demo attendance · {period.toLowerCase()}</p></div><Badge tone="warning">DEMO DATA</Badge></div>
        <div className="flex h-40 items-end justify-between gap-2 border-b border-border pb-2" aria-label="Attendance by day" role="img">{values.map((value, index) => <div key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-2"><div className={`w-full max-w-10 rounded-t-sm ${index === 4 ? "bg-meridian-teal" : "bg-meridian-blue/75"}`} style={{ height: `${value}%` }} /><span className="text-[11px] text-muted-foreground">{["M", "T", "W", "T", "F", "S", "S"][index]}</span></div>)}</div>
        <div className="mt-3 flex items-center gap-5 text-xs text-muted-foreground"><span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-meridian-blue" />Present</span><span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-meridian-teal" />Today</span><span className="ml-auto">Updated just now</span></div>
      </div>
    </Panel>
  );
}

function DepartmentPanel() {
  const items = [{ name: "Engineering", count: 84, percent: 78, tone: "bg-meridian-blue" }, { name: "Product", count: 42, percent: 51, tone: "bg-meridian-teal" }, { name: "Customer success", count: 38, percent: 46, tone: "bg-meridian-amber" }, { name: "People & Finance", count: 36, percent: 43, tone: "bg-meridian-green" }];
  return <Panel className="col-span-12 lg:col-span-4"><PanelHeading title="Team distribution" action={<Button size="icon" variant="ghost" aria-label="More team distribution options"><MoreHorizontal /></Button>} /><div className="space-y-5 p-5">{items.map((item) => <div key={item.name}><div className="mb-2 flex items-center justify-between gap-3 text-sm"><span className="truncate text-foreground">{item.name}</span><span className="shrink-0 font-bold tabular-nums">{item.count}</span></div><div className="h-2 overflow-hidden rounded-sm bg-muted"><div className={`h-full ${item.tone}`} style={{ width: `${item.percent}%` }} /></div></div>)}<p className="border-t border-border pt-4 text-xs text-muted-foreground">284 team members across 5 locations</p></div></Panel>;
}

function ActionQueue({ requests, onUpdate }: { requests: MeridianRequest[]; onUpdate: (id: string, status: MeridianRequest["status"]) => void }) {
  const pending = requests.filter((item) => item.status === "Pending");
  return <Panel className="col-span-12 xl:col-span-7"><PanelHeading title="Action centre" action={<Badge tone="warning">{pending.length} need review</Badge>} />
    {pending.length === 0 ? <div className="p-8 text-center text-sm text-muted-foreground">Everything is up to date.</div> : <div className="divide-y divide-border">{pending.map((item) => <div key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-4"><span className={`grid size-10 shrink-0 place-items-center rounded-sm ${item.kind === "Leave" ? "bg-meridian-blue-soft text-meridian-blue" : item.kind === "Attendance" ? "bg-meridian-amber/15 text-meridian-amber" : "bg-meridian-teal/10 text-meridian-teal"}`}>{item.kind === "Leave" ? <CalendarDays className="size-4" /> : item.kind === "Attendance" ? <Clock3 className="size-4" /> : <Timer className="size-4" />}</span><div className="min-w-[150px] flex-1"><p className="font-bold text-foreground">{item.name}</p><p className="mt-1 text-xs text-muted-foreground">{item.detail} · {item.date}</p></div><Badge tone="blue">{item.kind}</Badge><div className="ml-auto flex gap-2"><Button size="sm" variant="outline" onClick={() => onUpdate(item.id, "Rejected")}>Decline</Button><Button size="sm" onClick={() => onUpdate(item.id, "Approved")}><Check className="size-3.5" />Approve</Button></div></div>)}</div>}
  </Panel>;
}

function ActivityPanel() {
  const events = [{ time: "09:17", text: "Arjun Desai checked in", note: "Mumbai · Kiosk 01", tone: "bg-meridian-amber" }, { time: "09:03", text: "Dev Patel checked in", note: "Hyderabad · Web check-in", tone: "bg-meridian-green" }, { time: "08:54", text: "Priya Nair checked in", note: "Bengaluru · Kiosk 02", tone: "bg-meridian-blue" }, { time: "08:42", text: "Maya Iyer checked in", note: "Bengaluru · Kiosk 02", tone: "bg-meridian-teal" }];
  return <Panel className="col-span-12 xl:col-span-5"><PanelHeading title="Recent activity" action={<Link to="/workspace/$role/$page" params={{ role: "admin", page: "attendance" }} className="text-xs font-bold text-meridian-blue">View all</Link>} /><div className="space-y-0 px-5 py-1">{events.map((event) => <div key={event.time} className="flex gap-3 border-b border-border py-4 last:border-0"><span className={`mt-1 size-2 shrink-0 rounded-full ${event.tone}`} /><div className="min-w-0 flex-1"><p className="text-sm font-bold">{event.text}</p><p className="mt-1 text-xs text-muted-foreground">{event.note}</p></div><time className="text-xs tabular-nums text-muted-foreground">{event.time}</time></div>)}</div></Panel>;
}

function ManagementDashboard({ role, requests, updateRequest }: { role: "admin" | "hr"; requests: MeridianRequest[]; updateRequest: (id: string, status: MeridianRequest["status"]) => void }) {
  const hr = role === "hr";
  const stats = hr ? [
    { label: "Total employees", value: "284", change: "+12 this month", icon: Users, tone: "blue" },
    { label: "Present today · demo", value: "253", change: "89.1% of team", icon: Check, tone: "green" },
    { label: "Absent today · demo", value: "18", change: "6.3% of team", icon: CalendarDays, tone: "amber" },
    { label: "Requests to review", value: String(requests.filter((item) => item.status === "Pending").length), change: "Needs attention", icon: Activity, tone: "teal" },
  ] : [
    { label: "Total employees", value: "284", change: "+12 this month", icon: Users, tone: "blue" },
    { label: "Present today · demo", value: "253", change: "+2.4% vs last week", icon: Check, tone: "green" },
    { label: "Absent today · demo", value: "18", change: "6.3% of team", icon: CalendarDays, tone: "amber" },
    { label: "Attendance rate · demo", value: "94.7%", change: "+1.8% vs last month", icon: Activity, tone: "teal" },
  ];
  return <><div className="dashboard-grid mb-5">{stats.map((item) => <div key={item.label} className="col-span-6 xl:col-span-3"><StatCard {...item} /></div>)}</div><div className="dashboard-grid"><TrendPanel /><DepartmentPanel />{hr ? <ActionQueue requests={requests} onUpdate={updateRequest} /> : <div className="col-span-12 xl:col-span-7"><ActionQueue requests={requests} onUpdate={updateRequest} /></div>}<ActivityPanel />
    <Panel className="col-span-12"><PanelHeading title="Device health" action={<Link to="/workspace/$role/$page" params={{ role, page: "devices" }} className="text-xs font-bold text-meridian-blue">Manage devices <ArrowRight className="ml-1 inline size-3" /></Link>} /><div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">{[{ name: "Bengaluru HQ", status: "All systems operational", count: "4 devices", tone: "success" }, { name: "Mumbai branch", status: "1 device needs review", count: "3 devices", tone: "warning" }, { name: "Pune branch", status: "Demo integrations only", count: "2 devices", tone: "blue" }].map((item) => <div key={item.name} className="flex items-center gap-3 border-r border-border pr-3 last:border-0"><span className="grid size-10 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><Monitor className="size-5" /></span><div className="min-w-0 flex-1"><p className="font-bold">{item.name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.count}</p></div><Badge tone={item.tone}>{item.status}</Badge></div>)}</div></Panel>
  </div></>;
}

function EmployeeDashboard({ employee, onPunch, clockedIn }: { employee: MeridianEmployee; onPunch: () => void; clockedIn: boolean }) {
  return <>
    <Panel className="mb-5 overflow-hidden"><div className="grid items-center gap-6 bg-meridian-deep p-6 text-white md:grid-cols-[1fr_auto] md:p-8"><div><Badge tone="blue">THURSDAY · 26 NOVEMBER 2026</Badge><h2 className="mt-4 text-2xl font-bold">Good morning, {employee.name.split(" ")[0]}.</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/70">Your {employee.shift.toLowerCase()} is on track. Here’s the day ahead.</p></div><div className="flex flex-wrap items-center gap-3"><div className="min-w-36"><p className="text-xs text-white/60">Today’s attendance · demo</p><p className="mt-1 font-bold">{clockedIn ? "Simulated clock-in · 08:54" : "No real punch-in connection"}</p></div><Button onClick={onPunch} variant={clockedIn ? "outline" : "default"} className={clockedIn ? "border-white/40 bg-transparent text-white hover:bg-white/10" : "bg-white text-meridian-deep hover:bg-white/90"}>{clockedIn ? "Punch out (demo)" : "Punch in (demo)"}<ArrowRight className="size-4" /></Button></div></div></Panel>
    <div className="dashboard-grid mb-5">{[
      { label: "Hours this week", value: "31h 24m", change: "Target · 40 hrs", icon: Clock3, tone: "blue" },
      { label: "Annual leave balance", value: "12 days", change: "of 18 days", icon: CalendarDays, tone: "teal" },
      { label: "Assigned shift", value: "General", change: "09:00 – 18:00", icon: Activity, tone: "amber" },
      { label: "Pending requests", value: "1", change: "Awaiting HR review", icon: FileText, tone: "green" },
    ].map((item) => <div key={item.label} className="col-span-6 xl:col-span-3"><StatCard {...item} /></div>)}</div>
    <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="This week at a glance · demo" action={<Link to="/workspace/$role/$page" params={{ role: "employee", page: "attendance" }} className="text-xs font-bold text-meridian-blue">Attendance details</Link>} /><div className="overflow-x-auto"><table className="meridian-table min-w-[550px]"><thead><tr><th>DAY</th><th>CHECK IN</th><th>CHECK OUT</th><th>HOURS</th><th>STATUS</th></tr></thead><tbody>{[{ day: "Today · Thu, 26 Nov", in: "08:54", out: "—", hours: "06h 18m", status: "In progress" }, { day: "Wednesday, 25 Nov", in: "08:48", out: "17:56", hours: "08h 08m", status: "Present" }, { day: "Tuesday, 24 Nov", in: "09:06", out: "18:12", hours: "08h 06m", status: "Present" }, { day: "Monday, 23 Nov", in: "08:58", out: "18:07", hours: "08h 09m", status: "Present" }].map((row) => <tr key={row.day}><td className="font-bold">{row.day}</td><td>{row.in}</td><td>{row.out}</td><td>{row.hours}</td><td><Badge tone={row.status === "Present" ? "success" : "blue"}>{row.status}</Badge></td></tr>)}</tbody></table></div></Panel>
      <Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Quick actions" /><div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2">{[{ title: "Apply for leave", page: "leave", icon: CalendarPlus }, { title: "Request correction", page: "attendance", icon: Clock3 }, { title: "View payslip", page: "payslips", icon: WalletCards }, { title: "Check my shifts", page: "shifts", icon: CalendarDays }].map((item) => <Link key={item.page} to="/workspace/$role/$page" params={{ role: "employee", page: item.page }} className="group flex min-h-16 items-center gap-3 rounded-sm border border-border px-3 py-3 transition-colors hover:bg-muted"><span className="grid size-9 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><item.icon className="size-4" /></span><span className="min-w-0 flex-1 text-sm font-bold">{item.title}</span><ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></Link>)}</div></Panel>
      <Panel className="col-span-12"><PanelHeading title="Latest payslip" action={<Link to="/workspace/$role/$page" params={{ role: "employee", page: "payslips" }} className="text-xs font-bold text-meridian-blue">View all payslips</Link>} /><div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-sm bg-meridian-teal/10 text-meridian-teal"><FileText className="size-5" /></span><div><p className="font-bold">October 2026 · Payslip</p><p className="mt-1 text-xs text-muted-foreground">Paid on 31 October 2026</p></div></div><div className="flex items-center gap-6"><div><p className="text-xs text-muted-foreground">Net pay</p><p className="mt-1 text-xl font-bold tabular-nums">{formatINR(employee.salary - 6200)}</p></div><Button variant="outline" asChild><Link to="/workspace/$role/$page" params={{ role: "employee", page: "payslips" }}><Download className="size-4" />Payslip preview</Link></Button></div></div></Panel>
    </div>
  </>;
}

type EmployeeFormValues = {
  name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  joiningDate: string;
  employmentType: EmploymentType | "";
  role: "hr" | "employee";
};

const EMPTY_EMPLOYEE_FORM: EmployeeFormValues = {
  name: "", email: "", phone: "", department: "", designation: "", joiningDate: "", employmentType: "", role: "employee",
};
const DIRECTORY_PAGE_SIZE = 5;

function employeeFormInput(values: EmployeeFormValues, employee?: DirectoryEmployee): Partial<EmployeeInput> {
  return {
    name: values.name.trim(),
    email: values.email.trim(),
    ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
    ...(values.department.trim() ? { department: values.department.trim() } : {}),
    ...(values.designation.trim() ? { designation: values.designation.trim() } : {}),
    ...(values.joiningDate ? { joiningDate: values.joiningDate } : {}),
    ...(values.employmentType ? { employmentType: values.employmentType } : {}),
    ...(employee?.role === "admin" ? {} : { role: values.role }),
  };
}

export function EmployeeDirectory({ role, query }: { role: WorkspaceRole; query: string }) {
  const [department, setDepartment] = useState("All departments");
  const [departmentOptions, setDepartmentOptions] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<DirectoryEmployee[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DirectoryEmployee | null>(null);
  const [form, setForm] = useState<EmployeeFormValues>(EMPTY_EMPLOYEE_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<DirectoryEmployee | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [passwordEmployee, setPasswordEmployee] = useState("");
  const [stableQuery, setStableQuery] = useState(query.trim());
  const displayedRows = rows;
  const shownCount = total;
  const displayedPages = Math.max(1, pages);

  useEffect(() => {
    const timer = window.setTimeout(() => setStableQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [stableQuery, department]);

  useEffect(() => {
    let active = true;
    if (!canManageEmployee(role, "view")) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    setError("");
    const load = async () => {
      try {
        const result = await employeeApi.list({
          page,
          limit: DIRECTORY_PAGE_SIZE,
          search: stableQuery,
          ...(department === "All departments" ? {} : { department }),
        });
        if (!active) return;
        setRows(result.items.map(mapBackendEmployee));
        setTotal(result.total);
        setPages(result.pages);
        setDepartmentOptions(result.departments ?? []);
      } catch (issue) {
        if (active) setError(issue instanceof ApiError ? issue.message : "Unable to load employees. Please retry.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [role, page, stableQuery, department, refreshKey]);

  const refreshDirectory = () => {
    setPage(1);
    setRefreshKey((current) => current + 1);
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_EMPLOYEE_FORM);
    setFormError("");
    setFormOpen(true);
  };

  const openEdit = (employee: DirectoryEmployee) => {
    setEditing(employee);
    setForm({
      name: employee.name,
      email: employee.email,
      phone: employee.phone ?? "",
      department: employee.department ?? "",
      designation: employee.designation ?? "",
      joiningDate: toDateInputValue(employee.joiningDate),
      employmentType: employee.employmentType ?? "",
      role: employee.role === "hr" ? "hr" : "employee",
    });
    setFormError("");
    setFormOpen(true);
  };

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (editing) {
        if (!editing.employeeId) throw new Error("This account has no employee ID and cannot be edited through the employee API.");
        await employeeApi.update(editing.employeeId, employeeFormInput(form, editing));
        setFormOpen(false);
        refreshDirectory();
      } else {
        const created = await employeeApi.create(employeeFormInput(form) as EmployeeInput);
        setFormOpen(false);
        setPasswordEmployee(created.user.name);
        setTemporaryPassword(created.temporaryPassword);
        refreshDirectory();
      }
    } catch (issue) {
      setFormError(issue instanceof ApiError ? issue.message : issue instanceof Error ? issue.message : "Unable to save employee.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeactivate = async () => {
    if (!deactivateTarget?.employeeId || !canManageEmployee(role, "deactivate")) return;
    setDeactivating(true);
    setError("");
    try {
      await employeeApi.deactivate(deactivateTarget.employeeId);
      setDeactivateTarget(null);
      refreshDirectory();
    } catch (issue) {
      setError(issue instanceof ApiError ? issue.message : "Unable to deactivate employee.");
      setDeactivateTarget(null);
    } finally {
      setDeactivating(false);
    }
  };

  if (!canManageEmployee(role, "view")) {
    return <Panel><div className="p-8 text-center"><h2 className="font-bold">Employee directory unavailable</h2><p className="mt-2 text-sm text-muted-foreground">Your account does not have access to the employee directory.</p></div></Panel>;
  }

  return <>
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="flex flex-wrap gap-2"><select aria-label="Filter by department" value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1); }} className="meridian-input h-10 min-h-10 text-sm"><option>All departments</option>{departmentOptions.map((item) => <option key={item}>{item}</option>)}</select><Button variant="outline" size="sm" disabled title="Additional filters are not supported by the employee API"><Filter className="size-4" />More filters</Button></div>{canManageEmployee(role, "create") && <Button size="sm" onClick={openCreate}><Users className="size-4" />Add employee</Button>}</div>
      {error && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-meridian-red/5 px-5 py-3"><p role="alert" className="text-sm text-meridian-red">{error}</p><Button variant="outline" size="sm" onClick={refreshDirectory}>Retry</Button></div>}
      {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading employees…</div> : error ? null : displayedRows.length === 0 ? <div className="p-10 text-center"><p className="font-bold">No employees found</p><p className="mt-2 text-sm text-muted-foreground">Try another search or department.</p></div> : <div className="overflow-x-auto"><table className="meridian-table min-w-[1120px]"><thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>DESIGNATION</th><th>EMPLOYMENT TYPE</th><th>JOINING DATE</th><th>ROLE</th><th>STATUS</th><th></th></tr></thead><tbody>{displayedRows.map((employee) => <tr key={employee._id}><td><div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-meridian-blue-soft text-xs font-bold text-meridian-blue">{employee.initials || "?"}</span><div><p className="font-bold text-foreground">{employee.name}</p><p className="mt-1 text-xs text-muted-foreground">{employee.employeeId || "Employee ID unavailable"} · {employee.email}</p></div></div></td><td>{employee.department || "—"}</td><td>{employee.designation || "—"}</td><td>{employee.employmentType ?? "Not set"}</td><td>{employee.joiningDate ? new Date(employee.joiningDate).toLocaleDateString() : "��y��y�"}</td><td><Badge tone="blue">{employee.role}</Badge></td><td><Badge tone={employee.isActive ? "success" : "neutral"}>{employee.isActive ? "Active" : "Inactive"}</Badge></td><td><div className="flex items-center justify-end gap-1">{canManageEmployee(role, "edit") && <Button size="icon" variant="ghost" aria-label={`Edit ${employee.name}`} title={employee.employeeId ? "Edit employee" : "Employee ID unavailable; editing is not supported"} disabled={!employee.employeeId} onClick={() => openEdit(employee)}><Pencil className="size-4" /></Button>}{canManageEmployee(role, "deactivate") && <Button size="icon" variant="ghost" aria-label={`Deactivate ${employee.name}`} title={employee.employeeId ? "Deactivate employee" : "Employee ID unavailable; deactivation is not supported"} disabled={!employee.employeeId || !employee.isActive} onClick={() => setDeactivateTarget(employee)}><UserRoundX className="size-4" /></Button>}</div></td></tr>)}</tbody></table></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 text-xs text-muted-foreground"><span>Showing {shownCount === 0 ? 0 : (page - 1) * DIRECTORY_PAGE_SIZE + 1}–{Math.min(page * DIRECTORY_PAGE_SIZE, shownCount)} of {shownCount} employees</span><div className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1 || loading || Boolean(error)} onClick={() => setPage((current) => current - 1)}><ChevronLeft /></Button><span className="min-w-12 text-center">{page} / {displayedPages}</span><Button variant="outline" size="icon" aria-label="Next page" disabled={page >= displayedPages || loading || Boolean(error)} onClick={() => setPage((current) => current + 1)}><ChevronRight /></Button></div></div>
    </Panel>

    {formOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="employee-form-title" className="w-full max-w-xl rounded-md border border-border bg-card p-6 shadow-xl"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 id="employee-form-title" className="text-lg font-bold">{editing ? "Edit employee" : "Add employee"}</h2><p className="mt-1 text-sm text-muted-foreground">{editing ? "Blank optional fields are left unchanged." : "Enter the employee details supported by Meridian HRMS."}</p></div><Button variant="ghost" size="icon" aria-label="Close form" onClick={() => setFormOpen(false)}><X /></Button></div><form onSubmit={submitForm} className="grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Full name<Input required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Email address<Input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Phone<Input required={!editing} minLength={7} maxLength={30} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Department<Input required={!editing} maxLength={80} value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Designation<Input required={!editing} maxLength={100} value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Joining date<Input required={!editing} type="date" value={form.joiningDate} onChange={(event) => setForm({ ...form, joiningDate: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Employment type<select required={!editing} value={form.employmentType} onChange={(event) => setForm({ ...form, employmentType: event.target.value as EmploymentType | "" })} className="meridian-input"><option value="">Select type</option><option value="full-time">Full-time</option><option value="part-time">Part-time</option><option value="contract">Contract</option><option value="internship">Internship</option></select></label>{(!editing || editing.role !== "admin") && <label className="grid gap-2 text-sm font-bold">Role<select required={!editing} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as "hr" | "employee" })} className="meridian-input"><option value="employee">Employee</option><option value="hr">HR</option></select></label>}{formError && <p role="alert" className="sm:col-span-2 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{formError}</p>}<div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create employee"}</Button></div></form></section></div>}
    {deactivateTarget && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="deactivate-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><h2 id="deactivate-title" className="text-lg font-bold">Deactivate employee?</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{deactivateTarget.name} will be marked inactive. This action does not delete the employee record.</p><div className="mt-6 flex justify-end gap-2"><Button variant="outline" disabled={deactivating} onClick={() => setDeactivateTarget(null)}>Cancel</Button><Button variant="destructive" disabled={deactivating} onClick={() => void confirmDeactivate()}>{deactivating ? "Deactivating…" : "Deactivate"}</Button></div></section></div>}
    {temporaryPassword && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="temporary-password-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><h2 id="temporary-password-title" className="text-lg font-bold">Employee created</h2><p className="mt-2 text-sm text-muted-foreground">Share this temporary password with {passwordEmployee}. It will only be shown here once.</p><code className="mt-4 block select-all rounded-sm bg-muted p-4 text-center text-base font-bold">{temporaryPassword}</code><div className="mt-6 flex justify-end"><Button onClick={() => { setTemporaryPassword(""); setPasswordEmployee(""); }}>Done</Button></div></section></div>}
  </>;
}

function EmployeePortalModule({ page, employee, clockedIn, onPunch }: { page: string; employee: MeridianEmployee; clockedIn: boolean; onPunch: () => void }) {
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState("Overview");
  if (page === "attendance") return <div className="space-y-5"><EmployeeAttendanceHistory /><section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Attendance correction · demo only</h2><p className="mt-2 text-sm text-muted-foreground">Correction requests are not connected to a backend endpoint.</p></section></div>;
  if (page === "leave") return <div className="dashboard-grid"><Panel className="col-span-12 xl:col-span-7"><PanelHeading title="Apply for leave" /><form className="grid gap-4 p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}><label className="grid gap-2 text-sm font-bold">Leave type<select className="meridian-input"><option>Annual leave</option><option>Sick leave</option><option>Personal leave</option><option>Unpaid leave</option></select></label><label className="grid gap-2 text-sm font-bold">Days available<Input value="12 days" readOnly className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Start date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">End date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Reason<textarea required rows={3} className="meridian-input" placeholder="Add a short note for your manager" /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Supporting document <Input type="file" className="meridian-input" /></label><div className="sm:col-span-2"><Button type="submit">{submitted ? "Leave request submitted" : "Submit request"}</Button>{submitted && <span className="ml-3 text-sm text-meridian-green">Your request is now awaiting review.</span>}</div></form></Panel><Panel className="col-span-12 xl:col-span-5"><PanelHeading title="Leave balances" /><div className="divide-y divide-border">{[{ name: "Annual leave", remaining: 12, total: 18, tone: "bg-meridian-blue" }, { name: "Sick leave", remaining: 8, total: 10, tone: "bg-meridian-teal" }, { name: "Personal leave", remaining: 2, total: 3, tone: "bg-meridian-amber" }].map((item) => <div key={item.name} className="p-5"><div className="flex justify-between gap-3"><p className="font-bold">{item.name}</p><p className="text-sm"><strong>{item.remaining}</strong><span className="text-muted-foreground"> / {item.total} days</span></p></div><div className="mt-3 h-2 overflow-hidden rounded-sm bg-muted"><div className={`h-full ${item.tone}`} style={{ width: `${item.remaining / item.total * 100}%` }} /></div></div>)}</div></Panel><Panel className="col-span-12"><PanelHeading title="Recent requests" /><div className="overflow-x-auto"><table className="meridian-table min-w-[620px]"><thead><tr><th>LEAVE TYPE</th><th>DATES</th><th>DAYS</th><th>SUBMITTED</th><th>STATUS</th></tr></thead><tbody>{[{ type: "Annual leave", dates: "24–26 Nov 2026", days: "3 days", submitted: "20 Nov 2026", status: "Pending" }, { type: "Personal leave", dates: "12–12 Oct 2026", days: "1 day", submitted: "05 Oct 2026", status: "Approved" }].map((item) => <tr key={item.dates}><td className="font-bold">{item.type}</td><td>{item.dates}</td><td>{item.days}</td><td>{item.submitted}</td><td><Badge tone={item.status === "Pending" ? "warning" : "success"}>{item.status}</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "shifts") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Your assigned shift" /><div className="p-6"><Badge tone="blue">CURRENT ASSIGNMENT</Badge><h2 className="mt-4 text-2xl font-bold">{employee.shift.split(" · ")[0]}</h2><p className="mt-2 text-sm text-muted-foreground">Monday–Friday · 10 minute grace period</p><div className="mt-6 grid grid-cols-2 gap-3"><div className="rounded-sm bg-meridian-surface p-4"><p className="text-xs text-muted-foreground">Start</p><p className="mt-2 text-xl font-bold">09:00 AM</p></div><div className="rounded-sm bg-meridian-surface p-4"><p className="text-xs text-muted-foreground">End</p><p className="mt-2 text-xl font-bold">06:00 PM</p></div></div></div></Panel><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="Weekly schedule" /><div className="grid grid-cols-2 gap-2 p-5 sm:grid-cols-4 lg:grid-cols-7">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, index) => <div key={day} className="rounded-sm border border-border p-3"><p className="text-xs font-bold text-muted-foreground">{day}</p><p className="mt-3 text-sm font-bold">{index < 5 ? "09–18" : "Off"}</p><p className="mt-1 text-[11px] text-muted-foreground">{index < 5 ? "General" : "Weekly off"}</p></div>)}</div></Panel><Panel className="col-span-12"><PanelHeading title="Upcoming shifts" /><div className="overflow-x-auto"><table className="meridian-table min-w-[520px]"><thead><tr><th>DATE</th><th>SHIFT</th><th>TIME</th><th>LOCATION</th><th>STATUS</th></tr></thead><tbody>{["27 Nov", "30 Nov", "01 Dec"].map((date) => <tr key={date}><td>{date} 2026</td><td className="font-bold">General shift</td><td>09:00–18:00</td><td>{employee.location}</td><td><Badge tone="success">Assigned</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "overtime") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Request overtime" /><form className="grid gap-4 p-5" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}><label className="grid gap-2 text-sm font-bold">Date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Hours requested<select className="meridian-input"><option>1 hour</option><option>1.5 hours</option><option>2 hours</option><option>2.5 hours</option><option>3 hours</option></select></label><label className="grid gap-2 text-sm font-bold">Reason<textarea rows={3} required className="meridian-input" placeholder="Why is overtime needed?" /></label><Button type="submit">{submitted ? "Request submitted" : "Submit overtime request"}</Button>{submitted && <p className="text-sm text-meridian-green">Request sent for approval.</p>}<p className="text-xs text-muted-foreground">Overtime earnings are an estimate only. Final calculations follow company policy.</p></form></Panel><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="Overtime earnings preview" /><div className="p-5"><p className="text-xs text-muted-foreground">Estimated rate · 1.5× hourly salary</p><p className="mt-2 text-3xl font-bold">{formatINR(Math.round(employee.salary / 26 / 8 * 1.5))}<span className="ml-2 text-base font-normal text-muted-foreground">per hour</span></p><div className="mt-5 rounded-sm bg-meridian-amber/10 p-4 text-sm leading-6 text-meridian-navy">Demonstration estimate only. Actual overtime calculation requires company payroll rules and backend verification.</div></div></Panel><Panel className="col-span-12"><PanelHeading title="My overtime history" /><div className="overflow-x-auto"><table className="meridian-table min-w-[560px]"><thead><tr><th>DATE</th><th>SHIFT</th><th>REQUESTED</th><th>APPROVED</th><th>EST. EARNINGS</th><th>STATUS</th></tr></thead><tbody>{[{ date: "14 Nov 2026", requested: "2.0 hrs", approved: "2.0 hrs", status: "Approved" }, { date: "03 Nov 2026", requested: "1.5 hrs", approved: "—", status: "Pending" }].map((item) => <tr key={item.date}><td>{item.date}</td><td>General</td><td>{item.requested}</td><td>{item.approved}</td><td>{formatINR(1320)}</td><td><Badge tone={item.status === "Approved" ? "success" : "warning"}>{item.status}</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "payslips") return <div className="dashboard-grid"><Panel className="col-span-12"><PanelHeading title="Payslip history" action={<Badge tone="blue">DEMO DATA</Badge>} /><div className="overflow-x-auto"><table className="meridian-table min-w-[660px]"><thead><tr><th>PAY PERIOD</th><th>GROSS PAY</th><th>EARNINGS</th><th>DEDUCTIONS</th><th>NET PAY</th><th>STATUS</th><th></th></tr></thead><tbody>{[{ month: "October 2026", gross: employee.salary, bonus: 3000, deductions: 6200, status: "Paid" }, { month: "September 2026", gross: employee.salary, bonus: 0, deductions: 6200, status: "Paid" }, { month: "August 2026", gross: employee.salary, bonus: 2500, deductions: 6200, status: "Paid" }].map((item) => <tr key={item.month}><td className="font-bold">{item.month}</td><td>{formatINR(item.gross)}</td><td>{formatINR(item.bonus)}</td><td>{formatINR(item.deductions)}</td><td className="font-bold">{formatINR(item.gross + item.bonus - item.deductions)}</td><td><Badge tone="success">{item.status}</Badge></td><td><Button size="sm" variant="outline" onClick={() => setTab(item.month)}><FileText className="size-4" />Preview</Button></td></tr>)}</tbody></table></div></Panel>{tab !== "Overview" && <Panel className="col-span-12"><PanelHeading title={`${tab} · Payslip preview`} action={<Button size="sm" variant="outline" onClick={() => setTab("Overview")}><X className="size-4" />Close preview</Button>} /><div className="mx-auto max-w-2xl p-6"><div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5"><div><MeridianMark /><p className="mt-4 text-sm text-muted-foreground">Salary statement · {tab}</p></div><div className="text-right"><Badge tone="success">PAID</Badge><p className="mt-3 font-bold">{employee.name}</p><p className="mt-1 text-xs text-muted-foreground">{employee.id}</p></div></div><div className="grid grid-cols-2 gap-4 py-5 text-sm"><span className="text-muted-foreground">Basic salary</span><strong>{formatINR(employee.salary * 0.5)}</strong><span className="text-muted-foreground">House rent allowance</span><strong>{formatINR(employee.salary * 0.2)}</strong><span className="text-muted-foreground">Other allowances</span><strong>{formatINR(employee.salary * 0.3)}</strong><span className="text-muted-foreground">Total deductions</span><strong>− {formatINR(6200)}</strong></div><div className="flex justify-between rounded-sm bg-meridian-blue-soft p-4 font-bold"><span>Net salary</span><span>{formatINR(employee.salary - 3200)}</span></div><p className="mt-4 text-xs text-muted-foreground">Simulated payslip preview. This is not a statutory payroll document.</p></div></Panel>}</div>;
  if (page === "profile") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-4"><div className="p-6 text-center"><span className="mx-auto grid size-20 place-items-center rounded-full bg-meridian-blue-soft text-2xl font-bold text-meridian-blue">{employee.initials}</span><h2 className="mt-4 text-xl font-bold">{employee.name}</h2><p className="mt-1 text-sm text-muted-foreground">{employee.title}</p><Badge tone="success">{employee.status}</Badge><div className="mt-5 border-t border-border pt-5 text-left text-sm"><p className="text-muted-foreground">Employee ID</p><p className="mt-1 font-bold">{employee.id}</p><p className="mt-4 text-muted-foreground">Department</p><p className="mt-1 font-bold">{employee.department}</p><p className="mt-4 text-muted-foreground">Work location</p><p className="mt-1 font-bold">{employee.location}</p></div></div></Panel><Panel className="col-span-12 lg:col-span-8"><div className="flex gap-1 overflow-x-auto border-b border-border px-4 pt-3">{["Overview", "Personal", "Employment", "Attendance", "Leave", "Payroll", "Documents", "Activity"].map((item) => <Button key={item} variant={tab === item ? "secondary" : "ghost"} size="sm" onClick={() => setTab(item)}>{item}</Button>)}</div><div className="grid gap-x-8 gap-y-6 p-5 sm:grid-cols-2">{[{ label: "Full name", value: employee.name }, { label: "Email address", value: employee.email }, { label: "Phone number", value: "+91 98765 43210" }, { label: "Date of birth", value: "14 March 1995" }, { label: "Emergency contact", value: "+91 98765 12345" }, { label: "Joining date", value: employee.joined }, { label: "Work location", value: employee.location }, { label: "Reporting manager", value: "Rohan Kapoor" }].map((item) => <div key={item.label}><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-1 font-bold">{item.value}</p></div>)}</div><div className="border-t border-border p-5"><Button variant="outline" onClick={() => setSubmitted(!submitted)}><ShieldCheck className="size-4" />{submitted ? "Password change requested" : "Change password"}</Button><p className="mt-3 text-xs text-muted-foreground">Account details shown are sample data for the frontend demo.</p></div></Panel></div>;
  return <div className="dashboard-grid"><Panel className="col-span-12"><PanelHeading title="Notifications" action={<Button size="sm" variant="outline" onClick={() => setSubmitted(true)}>{submitted ? "All caught up" : "Mark all as read"}</Button>} /><div className="divide-y divide-border">{[{ title: "Leave request approved", description: "Your personal leave request for 12 October was approved.", time: "2 days ago", icon: Check }, { title: "Payslip is ready", description: "Your October 2026 payslip is available to view.", time: "3 weeks ago", icon: WalletCards }, { title: "Shift updated", description: "Your general shift for next week is confirmed.", time: "4 weeks ago", icon: CalendarDays }].map((item) => <div key={item.title} className="flex gap-4 p-5"><span className="grid size-10 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><item.icon className="size-5" /></span><div className="min-w-0 flex-1"><p className="font-bold">{item.title}</p><p className="mt-1 text-sm text-muted-foreground">{item.description}</p><p className="mt-2 text-xs text-muted-foreground">{item.time}</p></div>{!submitted && <span className="mt-2 size-2 shrink-0 rounded-full bg-meridian-blue" />}</div>)}</div></Panel></div>;
}

export function UsersPermissions({ role, query }: { role: WorkspaceRole; query: string }) {
  const [accounts, setAccounts] = useState<BackendUserAccount[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [stableQuery, setStableQuery] = useState(query.trim());

  useEffect(() => {
    const timer = window.setTimeout(() => setStableQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => setPage(1), [stableQuery]);

  useEffect(() => {
    let active = true;
    if (role !== "admin") {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setError("");
    usersApi.list({ page, limit: 10, search: stableQuery })
      .then((result) => {
        if (!active) return;
        setAccounts(result.items);
        setTotal(result.total);
        setPages(Math.max(1, result.pages));
      })
      .catch((issue: unknown) => {
        if (active) setError(issue instanceof ApiError ? issue.message : "Unable to load user accounts. Please retry.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role, page, stableQuery, retry]);

  if (role !== "admin") return <Panel><div className="p-8 text-center"><h2 className="font-bold">User management unavailable</h2><p className="mt-2 text-sm text-muted-foreground">Only a Company Administrator can view user accounts.</p></div></Panel>;

  return <Panel>
    <PanelHeading title="User accounts" action={<Badge tone="success">LIVE ACCOUNT DATA</Badge>} />
    <div className="border-b border-border px-5 py-4 text-sm text-muted-foreground">Login accounts and employee profiles are shown separately. Accounts without an employee profile remain valid and can still sign in.</div>
    {error && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-meridian-red/5 px-5 py-3"><p role="alert" className="text-sm text-meridian-red">{error}</p><Button variant="outline" size="sm" onClick={() => setRetry((current) => current + 1)}>Retry</Button></div>}
    {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading user accounts…</div> : error ? null : accounts.length === 0 ? <div className="p-10 text-center"><p className="font-bold">No user accounts found</p><p className="mt-2 text-sm text-muted-foreground">Try another search.</p></div> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>ACCOUNT</th><th>ROLE</th><th>STATUS</th><th>EMPLOYEE PROFILE</th></tr></thead><tbody>{accounts.map((account) => <tr key={account.id}><td><p className="font-bold">{account.name}</p><p className="mt-1 text-xs text-muted-foreground">{account.email}</p></td><td><Badge tone="blue">{account.role}</Badge></td><td><Badge tone={account.isActive ? "success" : "neutral"}>{account.isActive ? "Active" : "Inactive"}</Badge></td><td>{account.employeeProfile ? <><p className="font-bold">{account.employeeProfile.employeeId}</p><p className="mt-1 text-xs text-muted-foreground">{[account.employeeProfile.department, account.employeeProfile.designation].filter(Boolean).join(" · ") || "Profile details not set"}</p></> : <span className="text-muted-foreground">No employee profile</span>}</td></tr>)}</tbody></table></div>}
    {!loading && !error && total > 0 && <div className="flex items-center justify-between border-t border-border px-5 py-4 text-xs text-muted-foreground"><span>Showing {Math.min((page - 1) * 10 + 1, total)}–{Math.min(page * 10, total)} of {total} accounts</span><div className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Previous users page" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}><ChevronLeft /></Button><span>{page} / {pages}</span><Button variant="outline" size="icon" aria-label="Next users page" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}><ChevronRight /></Button></div></div>}
  </Panel>;
}

function GenericModule({ role, page, query }: { role: WorkspaceRole; page: string; query: string }) {
  const [activeTab, setActiveTab] = useState("Overview");
  const [notice, setNotice] = useState("");
  const title = pageTitles[page] ?? "Workspace";
  if (page === "attendance" || page === "employees" || page === "leave" || page === "shifts" || page === "overtime" || page === "payslips" || page === "profile" || page === "notifications") return null;
  if (page === "permissions") return <UsersPermissions role={role} query={query} />;
  const rows: { name: string; id: string; detail: string; status: string }[] = page === "devices" ? devices.map((device) => ({ name: device.name, id: device.id, detail: `${device.type} · ${device.location}`, status: device.status })) : page === "locations" ? [{ name: "Bengaluru headquarters", id: "LOC-01", detail: "12th Main Road, Bengaluru", status: "Active" }, { name: "Mumbai branch", id: "LOC-02", detail: "Bandra Kurla Complex, Mumbai", status: "Active" }, { name: "Pune branch", id: "LOC-03", detail: "Hinjawadi, Pune", status: "Active" }]  : page === "security" ? [{ name: "Successful sign-in", id: "EVT-2874", detail: "Ananya Mehta · Bengaluru · 09:14", status: "Reviewed" }, { name: "Biometric consent record", id: "EVT-2858", detail: "Priya Nair · Stored locally in demo", status: "Demo" }, { name: "Device pairing attempt", id: "EVT-2847", detail: "Webcam station · Not connected", status: "Attention" }] : page === "payroll" ? seedEmployees.slice(0, 6).map((employee) => ({ name: employee.name, id: employee.id, detail: `${formatINR(employee.salary)} · ${employee.department}`, status: "Ready" })) : [{ name: "Daily attendance report", id: "RPT-019", detail: "Attendance · 26 November 2026", status: "Ready" }, { name: "Overtime summary", id: "RPT-017", detail: "Payroll · November 2026", status: "Ready" }, { name: "Device activity", id: "RPT-014", detail: "Devices · Last 30 days", status: "Ready" }];
  return <div className="dashboard-grid"><Panel className="col-span-12"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="flex flex-wrap gap-1">{(page === "payroll" ? ["Processing", "Salary structures", "Payslips", "Revision history"] : page === "settings" ? ["Company profile", "Working days", "Attendance", "Payroll", "Privacy"] : ["Overview", "Activity", "Configuration"]).map((tab) => <Button key={tab} size="sm" variant={activeTab === tab ? "secondary" : "ghost"} onClick={() => setActiveTab(tab)}>{tab}</Button>)}</div><Button size="sm" onClick={() => setNotice(`${title} updated in this demo.`)}><Sparkles className="size-4" />{page === "reports" ? "Run report" : page === "payroll" ? "Calculate payroll" : page === "devices" ? "Register device" : page === "locations" ? "Add location" : "Save changes"}</Button></div><div className="grid gap-4 p-5 sm:grid-cols-3">{(page === "payroll" ? [{ label: "Gross payroll", value: formatINR(2284000), tone: "blue" }, { label: "Overtime earnings", value: formatINR(124800), tone: "teal" }, { label: "Estimated net payroll", value: formatINR(1942000), tone: "green" }] : page === "devices" ? [{ label: "Registered devices", value: "9", tone: "blue" }, { label: "Connected", value: "7", tone: "green" }, { label: "Simulated only", value: "2", tone: "amber" }] : page === "locations" ? [{ label: "Active locations", value: "5", tone: "blue" }, { label: "Assigned employees", value: "284", tone: "teal" }, { label: "Geofences", value: "4 configured", tone: "amber" }] : [{ label: "Records this period", value: "284", tone: "blue" }, { label: "Needs attention", value: "6", tone: "amber" }, { label: "Updated", value: "Just now", tone: "green" }]).map((item) => <div key={item.label} className="rounded-sm border border-border p-4"><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-2 text-xl font-bold">{item.value}</p></div>)}</div>{notice && <p className="mx-5 mb-4 text-sm text-meridian-green">{notice}</p>}</Panel>
    <Panel className="col-span-12"><PanelHeading title={page === "devices" ? "Registered devices" : page === "locations" ? "Locations" : page === "security" ? "Recent security activity" : page === "payroll" ? "Payroll preview · Simulated" : page === "settings" ? "Company settings" : "Report library"} action={<Badge tone="blue">{page === "payroll" ? "SIMULATED CALCULATION" : page === "devices" ? "INTEGRATION STATUS VISIBLE" : "DEMO DATA"}</Badge>} />
      {page === "settings" ? <form className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => { event.preventDefault(); setNotice("Company settings saved locally for this demo."); }}><label className="grid gap-2 text-sm font-bold">Company name<Input defaultValue="Meridian Technologies" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Company code<Input defaultValue="MRD-IND" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Corporate email<Input defaultValue="people@meridian.demo" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Timezone<select className="meridian-input"><option>Asia/Kolkata · IST</option><option>UTC</option></select></label><label className="grid gap-2 text-sm font-bold">Grace period (minutes)<Input type="number" defaultValue="10" min="0" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Payroll cycle<select className="meridian-input"><option>Monthly · Last calendar day</option><option>Monthly · 25th</option></select></label><div className="sm:col-span-2 lg:col-span-3"><Button type="submit">Save settings</Button></div></form> : <div className="overflow-x-auto"><table className="meridian-table min-w-[640px]"><thead><tr><th>{page === "devices" ? "DEVICE" : page === "locations" ? "LOCATION" : page === "reports" ? "REPORT" : "NAME"}</th><th>ID / DETAILS</th><th>TYPE / INFO</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{rows.filter((row) => `${row.name} ${row.id} ${row.detail ?? ""}`.toLowerCase().includes(query.toLowerCase())).map((row) => <tr key={row.id}><td className="font-bold">{row.name}</td><td className="text-xs">{row.id}</td><td>{row.detail}</td><td><Badge tone={row.status === "Online" || row.status === "Active" || row.status === "Ready" ? "success" : row.status === "Demo only" ? "warning" : "blue"}>{row.status}</Badge></td><td><Button size="sm" variant="outline" onClick={() => setNotice(`${row.name} opened in detail view.`)}>{page === "reports" ? "Preview" : page === "payroll" ? "Review" : "Manage"}</Button></td></tr>)}</tbody></table></div>}
      {page === "payroll" && <div className="border-t border-border px-5 py-4 text-sm text-muted-foreground">All payroll amounts are demonstration estimates only. Statutory deductions, authorized adjustments, and wage calculations are not connected to a payroll backend.</div>}
    </Panel>
  </div>;
}

export function WorkspaceApp({ role, user, page }: { role: WorkspaceRole; user: ApiUser; page: string }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [mockEmployees] = useBrowserList("meridian-demo-employees", seedEmployees);
  const [requests, setRequests] = useBrowserList("meridian-demo-requests", seedRequests);
  const [clockedIn, setClockedIn] = useState(true);
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const initials = user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  const activePage = pageTitles[page] ? page : "overview";
  const employee = mockEmployees.find((item) => role === "employee" && item.id === "MRD-1042") ?? mockEmployees[0];
  const navigation = workspaceNavigation[role];

  if (!employee) return <main className="grid min-h-dvh place-items-center bg-background p-6 text-center"><p className="text-muted-foreground">No demonstration employee record is available.</p></main>;

  const updateRequest = (id: string, status: MeridianRequest["status"]) => {
    setRequests((current) => current.map((item) => item.id === id ? { ...item, status } : item));
  };
  const handleLogout = () => {
    logout();
    setLogoutOpen(false);
    navigate({ to: "/login" });
  };
  const goToProfile = () => {
    setProfileOpen(false);
    navigate({ to: "/workspace/$role/$page", params: { role, page: "profile" } });
  };

  return <div className="min-h-dvh bg-background text-foreground">
    {menuOpen && <button aria-label="Close navigation" className="fixed inset-0 z-30 bg-meridian-deep/50 lg:hidden" onClick={() => setMenuOpen(false)} />}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col bg-meridian-deep text-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-white/10 px-5"><Link to="/workspace/$role/$page" params={{ role, page: "overview" }}><MeridianMark inverse /></Link><Button className="lg:hidden" variant="ghost" size="icon" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X /></Button></div>
      <div className="border-b border-white/10 px-5 py-4"><p className="truncate text-sm font-bold">Meridian Technologies</p><div className="mt-2 flex items-center gap-2"><Badge tone="blue">{roleDetails[role].label}</Badge><span className="text-[10px] text-white/50">SIGNED IN</span></div></div>
      <nav className="meridian-scrollbar flex-1 overflow-y-auto px-3 py-4" aria-label="Workspace navigation">{navigation.map((item, index) => { const Icon = iconMap[item.icon as keyof typeof iconMap] ?? LayoutDashboard; return <div key={item.page}>{item.group && <p className={`px-3 pb-2 text-[10px] font-bold tracking-[0.1em] text-white/45 ${index === 0 ? "" : "pt-5"}`}>{item.group}</p>}<Link to="/workspace/$role/$page" params={{ role, page: item.page }} onClick={() => setMenuOpen(false)} className={`mb-1 flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm transition-colors ${activePage === item.page ? "bg-white/10 font-bold text-white" : "text-white/70 hover:bg-white/5 hover:text-white"}`}><Icon className="size-[17px] shrink-0" /><span className="min-w-0 truncate">{item.label}</span>{item.page === "leave" && role !== "employee" && <span className="ml-auto grid size-5 place-items-center rounded-full bg-meridian-amber text-[10px] font-bold text-meridian-deep">3</span>}</Link></div>; })}</nav>
      <div className="border-t border-white/10 p-4"><Link to="/kiosk" className="flex items-center gap-3 rounded-sm border border-white/15 px-3 py-3 text-sm text-white/75 transition-colors hover:bg-white/5 hover:text-white"><Monitor className="size-4" /><span>Attendance kiosk · demo</span><ArrowUpRight className="ml-auto size-3.5" /></Link><p className="mt-4 text-[10px] text-white/35">MERIDIAN HRMS · DEMO WORKSPACE</p></div>
    </aside>
    <div className="min-h-dvh min-w-0 lg:-mt-[100dvh] lg:ml-[260px]"><header className="sticky top-0 z-20 flex h-[72px] items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur-sm md:px-6"><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu /></Button><div className="relative hidden max-w-lg flex-1 md:block"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={activePage === "employees" ? "Search name, email, ID or department" : "Search people, records or actions"} className="h-10 bg-background pl-10" aria-label="Search workspace" /></div><div className="ml-auto flex items-center gap-2">
        <div className="relative"><Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => { setNotificationsOpen(!notificationsOpen); setProfileOpen(false); }}><Bell /><span className="absolute right-1 top-1 size-2 rounded-full bg-meridian-red ring-2 ring-card" /></Button>{notificationsOpen && <div className="absolute right-0 top-12 z-30 w-[min(20rem,calc(100vw-2rem))] rounded-md border border-border bg-card p-4 shadow-lg"><div className="flex items-center justify-between"><h3 className="font-bold">Notifications</h3><Badge tone="warning">3 new</Badge></div><div className="mt-3 divide-y divide-border">{["Leave request needs review", "Attendance correction submitted", "Device sync completed"].map((item) => <p key={item} className="py-3 text-sm">{item}</p>)}</div><Link to="/workspace/$role/$page" params={{ role, page: role === "admin" ? "security" : "notifications" }} className="text-xs font-bold text-meridian-blue">Open notification centre</Link></div>}</div>
        <Button variant="ghost" size="icon" aria-label="Help and guidance" onClick={() => window.alert("This is a simulated Meridian HRMS workspace.")}><CircleHelp /></Button>
        <div className="relative"><Button variant="ghost" className="h-auto gap-3 px-2 py-1" onClick={() => { setProfileOpen(!profileOpen); setNotificationsOpen(false); }}><span className="grid size-9 place-items-center rounded-full bg-meridian-blue-soft text-xs font-bold text-meridian-blue">{initials}</span><span className="hidden min-w-0 text-left sm:block"><span className="block max-w-40 truncate text-sm font-bold">{user.name}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{roleDetails[role].label}</span></span><ChevronDown className="hidden size-4 text-muted-foreground sm:block" /></Button>{profileOpen && <div className="absolute right-0 top-12 z-30 w-56 rounded-md border border-border bg-card p-2 shadow-lg"><div className="border-b border-border px-3 py-2"><p className="font-bold">{user.name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{user.email}</p></div><Button variant="ghost" className="mt-2 w-full justify-start" onClick={goToProfile}><Users className="size-4" />My profile</Button><Button variant="ghost" className="w-full justify-start" onClick={() => { setProfileOpen(false); navigate({ to: "/workspace/$role/$page", params: { role, page: role === "admin" ? "settings" : "profile" } }); }}><Settings2 className="size-4" />Account settings</Button><Button variant="ghost" className="w-full justify-start text-meridian-red" onClick={() => { setProfileOpen(false); setLogoutOpen(true); }}><LogOut className="size-4" />Log out</Button></div>}</div>
      </div></header>
      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-6 lg:px-8"><PageTitle role={role} page={activePage} />
        {activePage === "overview" && role === "employee" ? <EmployeeDashboard employee={employee} clockedIn={clockedIn} onPunch={() => setClockedIn(!clockedIn)} /> : null}
        {activePage === "overview" && role !== "employee" ? <ManagementDashboard role={role} requests={requests} updateRequest={updateRequest} /> : null}
        {activePage === "employees" ? <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">A current directory across all company teams.</p><div className="relative w-full max-w-sm md:hidden"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, ID or department" className="pl-10" /></div></div><EmployeeDirectory role={role} query={search} /></> : null}
        {activePage === "fingerprint" ? <FingerprintDemo /> : null}
        {role === "employee" && activePage !== "overview" && activePage !== "employees" && activePage !== "fingerprint" ? <EmployeePortalModule page={activePage} employee={employee} clockedIn={clockedIn} onPunch={() => setClockedIn(!clockedIn)} /> : null}
        {activePage !== "overview" && activePage !== "fingerprint" && !(role === "employee" && activePage !== "employees") && activePage !== "employees" ? <GenericModule role={role} page={activePage} query={search} /> : null}
        {role !== "employee" && activePage === "attendance" ? <AttendanceManagement role={role} query={search} /> : null}
        {role !== "employee" && activePage === "leave" ? <ActionQueue requests={requests.filter((item) => item.kind === "Leave")} onUpdate={updateRequest} /> : null}
        {role !== "employee" && activePage === "overtime" ? <ActionQueue requests={requests.filter((item) => item.kind === "Overtime")} onUpdate={updateRequest} /> : null}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border py-5 text-xs text-muted-foreground"><span>Meridian HRMS · Workforce systems</span><span>Attendance records are live; other unfinished workspace modules use demonstration data.</span></footer>
      </main>
    </div>
    {logoutOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="logout-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-sm bg-meridian-amber/15 text-meridian-amber"><LogOut className="size-5" /></span><div><h2 id="logout-title" className="text-lg font-bold">Log out of Meridian?</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Your session will end and this workspace will require you to sign in again.</p></div></div><div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setLogoutOpen(false)}>Cancel</Button><Button variant="destructive" onClick={handleLogout}>Log out</Button></div></section></div>}
  </div>;
}
