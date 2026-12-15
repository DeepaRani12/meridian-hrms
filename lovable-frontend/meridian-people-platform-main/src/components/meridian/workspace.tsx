import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, CalendarDays, CalendarPlus, Fingerprint, ScanFace,
  ChartNoAxesColumnIncreasing, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp,
  Clock3, Download, FileText, Filter, LayoutDashboard, LogOut, MapPin, Menu, MoreHorizontal, Pencil, UserRoundX,
  Monitor, Search, Settings2, ShieldCheck, Sparkles, Timer, Users, WalletCards, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeridianMark } from "@/components/meridian/brand";
import { useAuth } from "@/lib/auth-context";
import { ApiError, employeeApi, locationApi, notificationApi, type ApiUser, type EmployeeCodeMigrationPreview, type EmployeeInput } from "@/lib/api";
import { canManageEmployee, filterDirectoryEmployees, mapBackendEmployee, toDateInputValue, type DirectoryEmployee } from "@/lib/employee-directory";
import { AttendanceCorrections, AttendanceManagement, EmployeeAttendanceHistory } from "@/components/meridian/attendance";
import { EmployeePortal } from "@/components/meridian/employee-portal";
import { DeviceAttendanceAction, DeviceManagement } from "@/components/meridian/device-authentication";
import { LocationManagement, UserManagement } from "@/components/meridian/management";
import { ManagementOverview } from "@/components/meridian/operations-overview";
import { AccountSettings } from "@/components/meridian/account-settings";
import { WorkforceOperations } from "@/components/meridian/workforce-operations";
import { LeaveManagement } from "@/components/meridian/leave-management";
import { PayrollManagement } from "@/components/meridian/payroll-management";
import { ShiftManagement } from "@/components/meridian/shift-management";
import { NotificationCenter } from "@/components/meridian/notification-center";
import { ReportsManagement } from "@/components/meridian/reports-management";
import { Employee360Profile, EmployeeSetupReadinessPanel } from "@/components/meridian/employee-360";
import { CompanySettings } from "@/components/meridian/company-settings";
import { SecurityPrivacyPage } from "@/components/meridian/security-privacy";
import {
  devices, employees as seedEmployees, formatINR, locations,
  pageTitles, requests as seedRequests, roleDetails, shifts, workspaceNavigation,
  type MeridianEmployee, type MeridianRequest, type WorkspaceRole,
} from "@/lib/meridian-data";

const FingerprintDemo = lazy(() =>
  import("@/components/meridian/fingerprint-demo").then((module) => ({
    default: module.FingerprintDemo,
  })),
);
const FaceRecognition = lazy(() =>
  import("@/components/meridian/face-recognition").then((module) => ({
    default: module.FaceRecognition,
  })),
);

function WorkspaceModuleLoading() {
  return (
    <section className="rounded-md border border-border bg-card p-8 text-center" aria-busy="true">
      <p className="text-sm text-muted-foreground" role="status">
        Loading workspace module…
      </p>
    </section>
  );
}

const iconMap = {
  "layout-dashboard": LayoutDashboard, users: Users, monitor: Monitor, "map-pin": MapPin,
  "shield-check": ShieldCheck, "wallet-cards": WalletCards,
  "chart-no-axes-column-increasing": ChartNoAxesColumnIncreasing, "lock-keyhole": ShieldCheck,
  "settings-2": Settings2, "clock-3": Clock3, "calendar-days": CalendarDays,
  "calendar-clock": CalendarDays, timer: Timer, bell: Bell, "contact-round": Users,
  "calendar-plus": CalendarPlus,
  fingerprint: Fingerprint, "scan-face": ScanFace,
};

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
  const today = new Intl.DateTimeFormat("en-IN", { dateStyle: "full" }).format(new Date());
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-meridian-blue">{roleDetails[role].label}</p><h1 className="text-[30px] font-bold leading-tight text-foreground">{label}</h1><p className="mt-2 text-sm text-muted-foreground">{subtitle ?? (role === "employee" ? "Your workday, at a glance." : "A clear view of your people and operations.")}</p></div><span className="hidden items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-sm text-muted-foreground sm:inline-flex"><CalendarDays className="size-4 text-meridian-blue" />{today}</span></div>;
}

function TrendPanel() {
  const [period, setPeriod] = useState("This week");
  const values = [46, 63, 56, 75, 68, 89, 70];
  return (
    <Panel className="col-span-12 lg:col-span-8">
      <PanelHeading title="Attendance trend" action={<select aria-label="Attendance period" value={period} onChange={(event) => setPeriod(event.target.value)} className="meridian-input h-9 min-h-9 text-xs"><option>This week</option><option>This month</option><option>Last month</option></select>} />
      <div className="px-5 pb-4 pt-5"><div className="mb-4 flex items-end justify-between gap-4"><div><p className="text-3xl font-bold tabular-nums">94.7%</p><p className="mt-1 text-xs text-muted-foreground">Demo attendance · {period.toLowerCase()}</p></div><Badge tone="warning">SIMULATED DATA</Badge></div>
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
    { label: "Present today · simulation", value: "253", change: "89.1% of team", icon: Check, tone: "green" },
    { label: "Absent today · simulation", value: "18", change: "6.3% of team", icon: CalendarDays, tone: "amber" },
    { label: "Requests to review", value: String(requests.filter((item) => item.status === "Pending").length), change: "Needs attention", icon: Activity, tone: "teal" },
  ] : [
    { label: "Total employees", value: "284", change: "+12 this month", icon: Users, tone: "blue" },
    { label: "Present today · simulation", value: "253", change: "+2.4% vs last week", icon: Check, tone: "green" },
    { label: "Absent today · simulation", value: "18", change: "6.3% of team", icon: CalendarDays, tone: "amber" },
    { label: "Attendance rate · simulation", value: "94.7%", change: "+1.8% vs last month", icon: Activity, tone: "teal" },
  ];
  return <><div className="dashboard-grid mb-5">{stats.map((item) => <div key={item.label} className="col-span-6 xl:col-span-3"><StatCard {...item} /></div>)}</div><div className="dashboard-grid"><TrendPanel /><DepartmentPanel />{hr ? <ActionQueue requests={requests} onUpdate={updateRequest} /> : <div className="col-span-12 xl:col-span-7"><ActionQueue requests={requests} onUpdate={updateRequest} /></div>}<ActivityPanel />
    <Panel className="col-span-12"><PanelHeading title="Device health" action={<Link to="/workspace/$role/$page" params={{ role, page: "devices" }} className="text-xs font-bold text-meridian-blue">Manage devices <ArrowRight className="ml-1 inline size-3" /></Link>} /><div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">{[{ name: "Bengaluru HQ", status: "All systems operational", count: "4 devices", tone: "success" }, { name: "Mumbai branch", status: "1 device needs review", count: "3 devices", tone: "warning" }, { name: "Pune branch", status: "Demo integrations only", count: "2 devices", tone: "blue" }].map((item) => <div key={item.name} className="flex items-center gap-3 border-r border-border pr-3 last:border-0"><span className="grid size-10 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><Monitor className="size-5" /></span><div className="min-w-0 flex-1"><p className="font-bold">{item.name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.count}</p></div><Badge tone={item.tone}>{item.status}</Badge></div>)}</div></Panel>
  </div></>;
}

function EmployeeDashboard({ employee, onPunch, clockedIn }: { employee: MeridianEmployee; onPunch: () => void; clockedIn: boolean }) {
  return <>
    <Panel className="mb-5 overflow-hidden"><div className="grid items-center gap-6 bg-meridian-deep p-6 text-white md:grid-cols-[1fr_auto] md:p-8"><div><Badge tone="blue">THURSDAY · 26 NOVEMBER 2026</Badge><h2 className="mt-4 text-2xl font-bold">Good morning, {employee.name.split(" ")[0]}.</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/70">Your {employee.shift.toLowerCase()} is on track. Here’s the day ahead.</p></div><div className="flex flex-wrap items-center gap-3"><div className="min-w-36"><p className="text-xs text-white/60">Today’s attendance · simulation</p><p className="mt-1 font-bold">{clockedIn ? "Simulated clock-in · 08:54" : "No real punch-in connection"}</p></div><Button onClick={onPunch} variant={clockedIn ? "outline" : "default"} className={clockedIn ? "border-white/40 bg-transparent text-white hover:bg-white/10" : "bg-white text-meridian-deep hover:bg-white/90"}>{clockedIn ? "Punch out (simulation)" : "Punch in (simulation)"}<ArrowRight className="size-4" /></Button></div></div></Panel>
    <div className="dashboard-grid mb-5">{[
      { label: "Hours this week", value: "31h 24m", change: "Target · 40 hrs", icon: Clock3, tone: "blue" },
      { label: "Annual leave balance", value: "12 days", change: "of 18 days", icon: CalendarDays, tone: "teal" },
      { label: "Assigned shift", value: "General", change: "09:00 – 18:00", icon: Activity, tone: "amber" },
      { label: "Pending requests", value: "1", change: "Awaiting HR review", icon: FileText, tone: "green" },
    ].map((item) => <div key={item.label} className="col-span-6 xl:col-span-3"><StatCard {...item} /></div>)}</div>
    <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="This week at a glance · simulation" action={<Link to="/workspace/$role/$page" params={{ role: "employee", page: "attendance" }} className="text-xs font-bold text-meridian-blue">Attendance details</Link>} /><div className="overflow-x-auto"><table className="meridian-table min-w-[550px]"><thead><tr><th>DAY</th><th>CHECK IN</th><th>CHECK OUT</th><th>HOURS</th><th>STATUS</th></tr></thead><tbody>{[{ day: "Today · Thu, 26 Nov", in: "08:54", out: "—", hours: "06h 18m", status: "In progress" }, { day: "Wednesday, 25 Nov", in: "08:48", out: "17:56", hours: "08h 08m", status: "Present" }, { day: "Tuesday, 24 Nov", in: "09:06", out: "18:12", hours: "08h 06m", status: "Present" }, { day: "Monday, 23 Nov", in: "08:58", out: "18:07", hours: "08h 09m", status: "Present" }].map((row) => <tr key={row.day}><td className="font-bold">{row.day}</td><td>{row.in}</td><td>{row.out}</td><td>{row.hours}</td><td><Badge tone={row.status === "Present" ? "success" : "blue"}>{row.status}</Badge></td></tr>)}</tbody></table></div></Panel>
      <Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Quick actions" /><div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2">{[{ title: "Apply for leave", page: "leave", icon: CalendarPlus }, { title: "Request correction", page: "attendance", icon: Clock3 }, { title: "View payslip", page: "payslips", icon: WalletCards }, { title: "Check my shifts", page: "shifts", icon: CalendarDays }].map((item) => <Link key={item.page} to="/workspace/$role/$page" params={{ role: "employee", page: item.page }} className="group flex min-h-16 items-center gap-3 rounded-sm border border-border px-3 py-3 transition-colors hover:bg-muted"><span className="grid size-9 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><item.icon className="size-4" /></span><span className="min-w-0 flex-1 text-sm font-bold">{item.title}</span><ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></Link>)}</div></Panel>
      <Panel className="col-span-12"><PanelHeading title="Latest payslip" action={<Link to="/workspace/$role/$page" params={{ role: "employee", page: "payslips" }} className="text-xs font-bold text-meridian-blue">View all payslips</Link>} /><div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-sm bg-meridian-teal/10 text-meridian-teal"><FileText className="size-5" /></span><div><p className="font-bold">October 2026 · Payslip</p><p className="mt-1 text-xs text-muted-foreground">Paid on 31 October 2026</p></div></div><div className="flex items-center gap-6"><div><p className="text-xs text-muted-foreground">Net pay</p><p className="mt-1 text-xl font-bold tabular-nums">{formatINR(employee.salary - 6200)}</p></div><Button variant="outline" asChild><Link to="/workspace/$role/$page" params={{ role: "employee", page: "payslips" }}><Download className="size-4" />Payslip preview</Link></Button></div></div></Panel>
    </div>
  </>;
}

type EmployeeFormValues = {
  employeeId: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  joiningDate: string;
  role: "hr" | "employee";
};

const EMPTY_EMPLOYEE_FORM: EmployeeFormValues = {
  employeeId: "", name: "", email: "", phone: "", department: "", designation: "", joiningDate: "", role: "employee",
};
const DIRECTORY_PAGE_SIZE = 5;
const API_PAGE_SIZE = 100;

async function fetchAllDirectoryEmployees() {
  const first = await employeeApi.list({ page: 1, limit: API_PAGE_SIZE });
  const remaining = await Promise.all(
    Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: API_PAGE_SIZE })),
  );
  return [first, ...remaining].flatMap((result) => result.items.map(mapBackendEmployee));
}

function employeeFormInput(values: EmployeeFormValues, employee?: DirectoryEmployee, actorRole?: WorkspaceRole): EmployeeInput {
  return {
    ...(employee && actorRole === "admin" && values.employeeId.trim().toUpperCase() !== employee.employeeId
      ? { employeeId: values.employeeId.trim().toUpperCase() }
      : {}),
    name: values.name.trim(),
    email: values.email.trim(),
    ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
    ...(values.department.trim() ? { department: values.department.trim() } : {}),
    ...(values.designation.trim() ? { designation: values.designation.trim() } : {}),
    ...(values.joiningDate ? { joiningDate: values.joiningDate } : {}),
    ...(employee?.role === "admin" || (actorRole === "hr" && employee) ? {} : { role: values.role }),
  };
}

export function EmployeeDirectory({ role, query, onNavigate }: { role: WorkspaceRole; query: string; onNavigate: (page: string) => void }) {
  const [department, setDepartment] = useState("All departments");
  const [departmentOptions, setDepartmentOptions] = useState<string[]>([]);
  const [locationFilter, setLocationFilter] = useState("");
  const [workLocations, setWorkLocations] = useState<Array<{ _id: string; name: string }>>([]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<DirectoryEmployee[]>([]);
  const [filteredRows, setFilteredRows] = useState<DirectoryEmployee[]>([]);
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
  const [createdEmployeeCode, setCreatedEmployeeCode] = useState("");
  const [migrationPreview, setMigrationPreview] = useState<EmployeeCodeMigrationPreview | null>(null);
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationError, setMigrationError] = useState("");
  const [profileEmployeeId, setProfileEmployeeId] = useState("");
  const [stableQuery, setStableQuery] = useState(query.trim());
  const directoryCache = useRef<DirectoryEmployee[] | null>(null);
  const filteredMode = department !== "All departments" || Boolean(locationFilter);
  const displayedRows = filteredMode ? filteredRows.slice((page - 1) * DIRECTORY_PAGE_SIZE, page * DIRECTORY_PAGE_SIZE) : rows;
  const shownCount = filteredMode ? filteredRows.length : total;
  const displayedPages = filteredMode ? Math.max(1, Math.ceil(filteredRows.length / DIRECTORY_PAGE_SIZE)) : Math.max(1, pages);

  useEffect(() => {
    const timer = window.setTimeout(() => setStableQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [stableQuery, department, locationFilter]);

  useEffect(() => {
    let active = true;
    if (!canManageEmployee(role, "view")) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    setError("");
    void locationApi.list().then(({ items }) => {
      if (active) setWorkLocations(items);
    }).catch((issue) => {
      if (active) setError(issue instanceof ApiError ? issue.message : "Unable to load work locations.");
    });
    const load = async () => {
      try {
        if (filteredMode) {
          let allEmployees = directoryCache.current;
          if (!allEmployees) {
            allEmployees = await fetchAllDirectoryEmployees();
            if (!active) return;
            directoryCache.current = allEmployees;
            setDepartmentOptions([...new Set(allEmployees.map((item) => item.department?.trim()).filter((item): item is string => Boolean(item)))].sort());
          }
          const matching = filterDirectoryEmployees(allEmployees, stableQuery, department, locationFilter);
          if (!active) return;
          setFilteredRows(matching);
          setTotal(matching.length);
          setPages(Math.max(1, Math.ceil(matching.length / DIRECTORY_PAGE_SIZE)));
        } else {
          const [result, allEmployees] = await Promise.all([
            employeeApi.list({ page, limit: DIRECTORY_PAGE_SIZE, search: stableQuery }),
            directoryCache.current ? Promise.resolve(directoryCache.current) : fetchAllDirectoryEmployees(),
          ]);
          if (!active) return;
          setRows(result.items.map(mapBackendEmployee));
          setTotal(result.total);
          setPages(result.pages);
          if (!directoryCache.current) {
            directoryCache.current = allEmployees;
            setDepartmentOptions([...new Set(allEmployees.map((item) => item.department?.trim()).filter((item): item is string => Boolean(item)))].sort());
          }
        }
      } catch (issue) {
        if (active) setError(issue instanceof ApiError ? issue.message : "Unable to load employees. Please retry.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [role, page, stableQuery, department, locationFilter, filteredMode, refreshKey]);

  const refreshDirectory = () => {
    directoryCache.current = null;
    setPage(1);
    setRefreshKey((current) => current + 1);
  };

  const previewEmployeeCodeMigration = async () => {
    setMigrationLoading(true);
    setMigrationError("");
    try {
      const preview = await employeeApi.previewIdMigration();
      setMigrationPreview(preview);
    } catch (issue) {
      setMigrationError(issue instanceof ApiError ? issue.message : "Unable to load the employee code migration preview.");
    } finally {
      setMigrationLoading(false);
    }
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
      employeeId: employee.employeeId ?? "",
      name: employee.name,
      email: employee.email,
      phone: employee.phone ?? "",
      department: employee.department ?? "",
      designation: employee.designation ?? "",
      joiningDate: toDateInputValue(employee.joiningDate),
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
        await employeeApi.update(editing.employeeId, employeeFormInput(form, editing, role));
        setFormOpen(false);
        refreshDirectory();
      } else {
        const created = await employeeApi.create(employeeFormInput(form, undefined, role));
        setFormOpen(false);
        setPasswordEmployee(created.user.name);
        setCreatedEmployeeCode(created.user.employeeId || "");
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

  if (profileEmployeeId) return <Employee360Profile
    employeeId={profileEmployeeId}
    onNavigate={onNavigate}
    onBack={() => setProfileEmployeeId("")}
  />;

  return <>
    <EmployeeSetupReadinessPanel onNavigate={onNavigate} />
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="flex flex-wrap gap-2"><select aria-label="Filter by department" value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1); }} className="meridian-input h-10 min-h-10 text-sm"><option>All departments</option>{departmentOptions.map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Filter employees by location" value={locationFilter} onChange={(event) => { setLocationFilter(event.target.value); setPage(1); }} className="meridian-input h-10 min-h-10 text-sm"><option value="">All locations</option>{workLocations.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select><Button variant="outline" size="sm" disabled title="Additional filters are not supported by the employee API"><Filter className="size-4" />More filters</Button></div><div className="flex flex-wrap gap-2">{role === "admin" && <Button variant="outline" size="sm" onClick={() => void previewEmployeeCodeMigration()} disabled={migrationLoading}>{migrationLoading ? "Loading preview…" : "Preview code migration"}</Button>}{canManageEmployee(role, "create") && <Button size="sm" onClick={openCreate}><Users className="size-4" />Add employee</Button>}</div></div>
      {migrationError && <p role="alert" className="border-b border-border bg-meridian-red/5 px-5 py-3 text-sm text-meridian-red">{migrationError}</p>}
      {migrationPreview && <section aria-label="Employee code migration preview" className="space-y-3 border-b border-border bg-muted/20 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">Read-only employee code migration preview</h3><p className="mt-1 text-sm text-muted-foreground">No codes are changed by this preview. Existing non-numeric codes are listed in joining order with proposed numeric codes and a rollback list. Obtain explicit approval before any migration is applied.</p></div><Button variant="outline" size="sm" onClick={() => setMigrationPreview(null)}>Close preview</Button></div>{migrationPreview.mappings.length === 0 ? <p className="text-sm text-muted-foreground">No employee codes need migration.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[560px]"><thead><tr><th>EMPLOYEE</th><th>ROLE</th><th>OLD CODE</th><th>PREVIEW CODE</th><th>JOINING DATE</th></tr></thead><tbody>{migrationPreview.mappings.map((item) => <tr key={item.userId}><td>{item.name}</td><td>{item.role}</td><td>{item.oldCode || "No code"}</td><td className="font-semibold">{item.newCode}</td><td>{item.joiningDate ? item.joiningDate.slice(0, 10) : "Not provided"}</td></tr>)}</tbody></table></div>}<details><summary className="cursor-pointer text-sm font-semibold">Rollback list ({migrationPreview.rollback.length})</summary><div className="mt-2 overflow-x-auto"><table className="meridian-table min-w-[480px]"><thead><tr><th>EMPLOYEE</th><th>CODE TO REVERT</th><th>RESTORE CODE</th></tr></thead><tbody>{migrationPreview.rollback.map((item) => <tr key={item.userId}><td>{item.name}</td><td>{item.codeToRevert}</td><td>{item.restoreCode || "No code"}</td></tr>)}</tbody></table></div></details></section>}
      {error && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-meridian-red/5 px-5 py-3"><p role="alert" className="text-sm text-meridian-red">{error}</p><Button variant="outline" size="sm" onClick={refreshDirectory}>Retry</Button></div>}
      {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading employees…</div> : error ? null : displayedRows.length === 0 ? <div className="p-10 text-center"><p className="font-bold">No employees found</p><p className="mt-2 text-sm text-muted-foreground">Try another search or department.</p></div> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>DESIGNATION</th><th>ROLE</th><th>STATUS</th><th></th></tr></thead><tbody>{displayedRows.map((employee) => <tr key={employee._id}><td><div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-meridian-blue-soft text-xs font-bold text-meridian-blue">{employee.initials || "?"}</span><div><p className="font-bold text-foreground">{employee.name}</p><p className="mt-1 text-xs text-muted-foreground">{employee.employeeId || "Employee code unavailable"} · {employee.email}</p></div></div></td><td>{employee.department || "—"}</td><td>{employee.designation || "—"}</td><td><Badge tone="blue">{employee.role}</Badge></td><td><Badge tone={employee.isActive ? "success" : "neutral"}>{employee.isActive ? "Active" : "Inactive"}</Badge></td><td><div className="flex items-center justify-end gap-1">{employee.role === "employee" && employee.employeeId && <Button size="sm" variant="outline" aria-label={`View 360 for ${employee.name}`} onClick={() => setProfileEmployeeId(employee.employeeId || "")}>View 360</Button>}{canManageEmployee(role, "edit") && <Button size="icon" variant="ghost" aria-label={`Edit ${employee.name}`} title={employee.employeeId ? "Edit employee" : "Employee code unavailable; editing is not supported"} disabled={!employee.employeeId} onClick={() => openEdit(employee)}><Pencil className="size-4" /></Button>}{canManageEmployee(role, "deactivate") && <Button size="icon" variant="ghost" aria-label={`Deactivate ${employee.name}`} title={employee.employeeId ? "Deactivate employee" : "Employee code unavailable; deactivation is not supported"} disabled={!employee.employeeId || !employee.isActive} onClick={() => setDeactivateTarget(employee)}><UserRoundX className="size-4" /></Button>}</div></td></tr>)}</tbody></table></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 text-xs text-muted-foreground"><span>Showing {shownCount === 0 ? 0 : (page - 1) * DIRECTORY_PAGE_SIZE + 1}–{Math.min(page * DIRECTORY_PAGE_SIZE, shownCount)} of {shownCount} employees</span><div className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1 || loading || Boolean(error)} onClick={() => setPage((current) => current - 1)}><ChevronLeft /></Button><span className="min-w-12 text-center">{page} / {displayedPages}</span><Button variant="outline" size="icon" aria-label="Next page" disabled={page >= displayedPages || loading || Boolean(error)} onClick={() => setPage((current) => current + 1)}><ChevronRight /></Button></div></div>
    </Panel>

    {formOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="employee-form-title" className="w-full max-w-xl rounded-md border border-border bg-card p-6 shadow-xl"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 id="employee-form-title" className="text-lg font-bold">{editing ? "Edit employee" : "Add employee"}</h2><p className="mt-1 text-sm text-muted-foreground">{editing ? "Blank optional fields are left unchanged." : "Employee creation requires department, designation and joining date."}</p></div><Button variant="ghost" size="icon" aria-label="Close form" onClick={() => setFormOpen(false)}><X /></Button></div><form onSubmit={submitForm} className="grid gap-4 sm:grid-cols-2">{editing && role === "admin" && <div className="grid gap-2 text-sm font-bold sm:col-span-2"><label htmlFor="employee-code">Employee code</label><Input id="employee-code" required minLength={1} maxLength={9} pattern="[0-9]{1,9}" inputMode="numeric" value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value.replace(/\D/g, "") })} /><span className="text-xs font-normal text-muted-foreground">1–9 digits only. Changing the code is audited; existing records remain linked to this employee.</span></div>}<label className="grid gap-2 text-sm font-bold">Full name<Input required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Email address<Input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Phone<Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Department<Input required={!editing} minLength={2} value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Designation<Input required={!editing} minLength={2} value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Joining date<Input required={!editing} type="date" value={form.joiningDate} onChange={(event) => setForm({ ...form, joiningDate: event.target.value })} /></label>{(!editing || (role === "admin" && editing.role !== "admin")) && <label className="grid gap-2 text-sm font-bold">Role<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as "hr" | "employee" })} className="meridian-input"><option value="employee">Employee</option><option value="hr">HR</option></select></label>}{formError && <p role="alert" className="sm:col-span-2 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{formError}</p>}<div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create employee"}</Button></div></form></section></div>}
    {deactivateTarget && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="deactivate-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><h2 id="deactivate-title" className="text-lg font-bold">Deactivate employee?</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{deactivateTarget.name} will be marked inactive. This action does not delete the employee record.</p><div className="mt-6 flex justify-end gap-2"><Button variant="outline" disabled={deactivating} onClick={() => setDeactivateTarget(null)}>Cancel</Button><Button variant="destructive" disabled={deactivating} onClick={() => void confirmDeactivate()}>{deactivating ? "Deactivating…" : "Deactivate"}</Button></div></section></div>}
    {temporaryPassword && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="temporary-password-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><h2 id="temporary-password-title" className="text-lg font-bold">Employee created</h2><p className="mt-2 text-sm text-muted-foreground">Share this employee code and temporary password with {passwordEmployee}. The password will only be shown here once.</p><p className="mt-4 text-sm">Employee code: <strong>{createdEmployeeCode || "Unavailable"}</strong></p><code className="mt-3 block select-all rounded-sm bg-muted p-4 text-center text-base font-bold">{temporaryPassword}</code><div className="mt-6 flex justify-end"><Button onClick={() => { setTemporaryPassword(""); setPasswordEmployee(""); setCreatedEmployeeCode(""); }}>Done</Button></div></section></div>}
  </>;
}

function EmployeePortalModule({ page, employee, clockedIn, onPunch }: { page: string; employee: MeridianEmployee; clockedIn: boolean; onPunch: () => void }) {
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState("Overview");
  if (page === "attendance") return <div className="space-y-5"><EmployeeAttendanceHistory /><section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Attendance correction · simulation only</h2><p className="mt-2 text-sm text-muted-foreground">Correction requests are not connected to a backend endpoint.</p></section></div>;
  if (page === "leave") return <div className="dashboard-grid"><Panel className="col-span-12 xl:col-span-7"><PanelHeading title="Apply for leave" /><form className="grid gap-4 p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}><label className="grid gap-2 text-sm font-bold">Leave type<select className="meridian-input"><option>Annual leave</option><option>Sick leave</option><option>Personal leave</option><option>Unpaid leave</option></select></label><label className="grid gap-2 text-sm font-bold">Days available<Input value="12 days" readOnly className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Start date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">End date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Reason<textarea required rows={3} className="meridian-input" placeholder="Add a short note for your manager" /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Supporting document <Input type="file" className="meridian-input" /></label><div className="sm:col-span-2"><Button type="submit">{submitted ? "Leave request submitted" : "Submit request"}</Button>{submitted && <span className="ml-3 text-sm text-meridian-green">Your request is now awaiting review.</span>}</div></form></Panel><Panel className="col-span-12 xl:col-span-5"><PanelHeading title="Leave balances" /><div className="divide-y divide-border">{[{ name: "Annual leave", remaining: 12, total: 18, tone: "bg-meridian-blue" }, { name: "Sick leave", remaining: 8, total: 10, tone: "bg-meridian-teal" }, { name: "Personal leave", remaining: 2, total: 3, tone: "bg-meridian-amber" }].map((item) => <div key={item.name} className="p-5"><div className="flex justify-between gap-3"><p className="font-bold">{item.name}</p><p className="text-sm"><strong>{item.remaining}</strong><span className="text-muted-foreground"> / {item.total} days</span></p></div><div className="mt-3 h-2 overflow-hidden rounded-sm bg-muted"><div className={`h-full ${item.tone}`} style={{ width: `${item.remaining / item.total * 100}%` }} /></div></div>)}</div></Panel><Panel className="col-span-12"><PanelHeading title="Recent requests" /><div className="overflow-x-auto"><table className="meridian-table min-w-[620px]"><thead><tr><th>LEAVE TYPE</th><th>DATES</th><th>DAYS</th><th>SUBMITTED</th><th>STATUS</th></tr></thead><tbody>{[{ type: "Annual leave", dates: "24–26 Nov 2026", days: "3 days", submitted: "20 Nov 2026", status: "Pending" }, { type: "Personal leave", dates: "12–12 Oct 2026", days: "1 day", submitted: "05 Oct 2026", status: "Approved" }].map((item) => <tr key={item.dates}><td className="font-bold">{item.type}</td><td>{item.dates}</td><td>{item.days}</td><td>{item.submitted}</td><td><Badge tone={item.status === "Pending" ? "warning" : "success"}>{item.status}</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "shifts") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Your assigned shift" /><div className="p-6"><Badge tone="blue">CURRENT ASSIGNMENT</Badge><h2 className="mt-4 text-2xl font-bold">{employee.shift.split(" · ")[0]}</h2><p className="mt-2 text-sm text-muted-foreground">Monday–Friday · 10 minute grace period</p><div className="mt-6 grid grid-cols-2 gap-3"><div className="rounded-sm bg-meridian-surface p-4"><p className="text-xs text-muted-foreground">Start</p><p className="mt-2 text-xl font-bold">09:00 AM</p></div><div className="rounded-sm bg-meridian-surface p-4"><p className="text-xs text-muted-foreground">End</p><p className="mt-2 text-xl font-bold">06:00 PM</p></div></div></div></Panel><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="Weekly schedule" /><div className="grid grid-cols-2 gap-2 p-5 sm:grid-cols-4 lg:grid-cols-7">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, index) => <div key={day} className="rounded-sm border border-border p-3"><p className="text-xs font-bold text-muted-foreground">{day}</p><p className="mt-3 text-sm font-bold">{index < 5 ? "09–18" : "Off"}</p><p className="mt-1 text-[11px] text-muted-foreground">{index < 5 ? "General" : "Weekly off"}</p></div>)}</div></Panel><Panel className="col-span-12"><PanelHeading title="Upcoming shifts" /><div className="overflow-x-auto"><table className="meridian-table min-w-[520px]"><thead><tr><th>DATE</th><th>SHIFT</th><th>TIME</th><th>LOCATION</th><th>STATUS</th></tr></thead><tbody>{["27 Nov", "30 Nov", "01 Dec"].map((date) => <tr key={date}><td>{date} 2026</td><td className="font-bold">General shift</td><td>09:00–18:00</td><td>{employee.location}</td><td><Badge tone="success">Assigned</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "overtime") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-5"><PanelHeading title="Request overtime" /><form className="grid gap-4 p-5" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}><label className="grid gap-2 text-sm font-bold">Date<Input type="date" required className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Hours requested<select className="meridian-input"><option>1 hour</option><option>1.5 hours</option><option>2 hours</option><option>2.5 hours</option><option>3 hours</option></select></label><label className="grid gap-2 text-sm font-bold">Reason<textarea rows={3} required className="meridian-input" placeholder="Why is overtime needed?" /></label><Button type="submit">{submitted ? "Request submitted" : "Submit overtime request"}</Button>{submitted && <p className="text-sm text-meridian-green">Request sent for approval.</p>}<p className="text-xs text-muted-foreground">Overtime earnings are an estimate only. Final calculations follow company policy.</p></form></Panel><Panel className="col-span-12 lg:col-span-7"><PanelHeading title="Overtime earnings preview" /><div className="p-5"><p className="text-xs text-muted-foreground">Estimated rate · 1.5× hourly salary</p><p className="mt-2 text-3xl font-bold">{formatINR(Math.round(employee.salary / 26 / 8 * 1.5))}<span className="ml-2 text-base font-normal text-muted-foreground">per hour</span></p><div className="mt-5 rounded-sm bg-meridian-amber/10 p-4 text-sm leading-6 text-meridian-navy">Demonstration estimate only. Actual overtime calculation requires company payroll rules and backend verification.</div></div></Panel><Panel className="col-span-12"><PanelHeading title="My overtime history" /><div className="overflow-x-auto"><table className="meridian-table min-w-[560px]"><thead><tr><th>DATE</th><th>SHIFT</th><th>REQUESTED</th><th>APPROVED</th><th>EST. EARNINGS</th><th>STATUS</th></tr></thead><tbody>{[{ date: "14 Nov 2026", requested: "2.0 hrs", approved: "2.0 hrs", status: "Approved" }, { date: "03 Nov 2026", requested: "1.5 hrs", approved: "—", status: "Pending" }].map((item) => <tr key={item.date}><td>{item.date}</td><td>General</td><td>{item.requested}</td><td>{item.approved}</td><td>{formatINR(1320)}</td><td><Badge tone={item.status === "Approved" ? "success" : "warning"}>{item.status}</Badge></td></tr>)}</tbody></table></div></Panel></div>;
  if (page === "payslips") return <div className="dashboard-grid"><Panel className="col-span-12"><PanelHeading title="Payslip history" action={<Badge tone="blue">SIMULATED DATA</Badge>} /><div className="overflow-x-auto"><table className="meridian-table min-w-[660px]"><thead><tr><th>PAY PERIOD</th><th>GROSS PAY</th><th>EARNINGS</th><th>DEDUCTIONS</th><th>NET PAY</th><th>STATUS</th><th></th></tr></thead><tbody>{[{ month: "October 2026", gross: employee.salary, bonus: 3000, deductions: 6200, status: "Paid" }, { month: "September 2026", gross: employee.salary, bonus: 0, deductions: 6200, status: "Paid" }, { month: "August 2026", gross: employee.salary, bonus: 2500, deductions: 6200, status: "Paid" }].map((item) => <tr key={item.month}><td className="font-bold">{item.month}</td><td>{formatINR(item.gross)}</td><td>{formatINR(item.bonus)}</td><td>{formatINR(item.deductions)}</td><td className="font-bold">{formatINR(item.gross + item.bonus - item.deductions)}</td><td><Badge tone="success">{item.status}</Badge></td><td><Button size="sm" variant="outline" onClick={() => setTab(item.month)}><FileText className="size-4" />Preview</Button></td></tr>)}</tbody></table></div></Panel>{tab !== "Overview" && <Panel className="col-span-12"><PanelHeading title={`${tab} · Payslip preview`} action={<Button size="sm" variant="outline" onClick={() => setTab("Overview")}><X className="size-4" />Close preview</Button>} /><div className="mx-auto max-w-2xl p-6"><div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5"><div><MeridianMark /><p className="mt-4 text-sm text-muted-foreground">Salary statement · {tab}</p></div><div className="text-right"><Badge tone="success">PAID</Badge><p className="mt-3 font-bold">{employee.name}</p><p className="mt-1 text-xs text-muted-foreground">{employee.id}</p></div></div><div className="grid grid-cols-2 gap-4 py-5 text-sm"><span className="text-muted-foreground">Basic salary</span><strong>{formatINR(employee.salary * 0.5)}</strong><span className="text-muted-foreground">House rent allowance</span><strong>{formatINR(employee.salary * 0.2)}</strong><span className="text-muted-foreground">Other allowances</span><strong>{formatINR(employee.salary * 0.3)}</strong><span className="text-muted-foreground">Total deductions</span><strong>− {formatINR(6200)}</strong></div><div className="flex justify-between rounded-sm bg-meridian-blue-soft p-4 font-bold"><span>Net salary</span><span>{formatINR(employee.salary - 3200)}</span></div><p className="mt-4 text-xs text-muted-foreground">Simulated payslip preview. This is not a statutory payroll document.</p></div></Panel>}</div>;
  if (page === "profile") return <div className="dashboard-grid"><Panel className="col-span-12 lg:col-span-4"><div className="p-6 text-center"><span className="mx-auto grid size-20 place-items-center rounded-full bg-meridian-blue-soft text-2xl font-bold text-meridian-blue">{employee.initials}</span><h2 className="mt-4 text-xl font-bold">{employee.name}</h2><p className="mt-1 text-sm text-muted-foreground">{employee.title}</p><Badge tone="success">{employee.status}</Badge><div className="mt-5 border-t border-border pt-5 text-left text-sm"><p className="text-muted-foreground">Employee ID</p><p className="mt-1 font-bold">{employee.id}</p><p className="mt-4 text-muted-foreground">Department</p><p className="mt-1 font-bold">{employee.department}</p><p className="mt-4 text-muted-foreground">Work location</p><p className="mt-1 font-bold">{employee.location}</p></div></div></Panel><Panel className="col-span-12 lg:col-span-8"><div className="flex gap-1 overflow-x-auto border-b border-border px-4 pt-3">{["Overview", "Personal", "Employment", "Attendance", "Leave", "Payroll", "Documents", "Activity"].map((item) => <Button key={item} variant={tab === item ? "secondary" : "ghost"} size="sm" onClick={() => setTab(item)}>{item}</Button>)}</div><div className="grid gap-x-8 gap-y-6 p-5 sm:grid-cols-2">{[{ label: "Full name", value: employee.name }, { label: "Email address", value: employee.email }, { label: "Phone number", value: "+91 98765 43210" }, { label: "Date of birth", value: "14 March 1995" }, { label: "Emergency contact", value: "+91 98765 12345" }, { label: "Joining date", value: employee.joined }, { label: "Work location", value: employee.location }, { label: "Reporting manager", value: "Rohan Kapoor" }].map((item) => <div key={item.label}><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-1 font-bold">{item.value}</p></div>)}</div><div className="border-t border-border p-5"><Button variant="outline" onClick={() => setSubmitted(!submitted)}><ShieldCheck className="size-4" />{submitted ? "Password change requested" : "Change password"}</Button><p className="mt-3 text-xs text-muted-foreground">Account details shown are sample data for the frontend simulation.</p></div></Panel></div>;
  return <div className="dashboard-grid"><Panel className="col-span-12"><PanelHeading title="Notifications" action={<Button size="sm" variant="outline" onClick={() => setSubmitted(true)}>{submitted ? "All caught up" : "Mark all as read"}</Button>} /><div className="divide-y divide-border">{[{ title: "Leave request approved", description: "Your personal leave request for 12 October was approved.", time: "2 days ago", icon: Check }, { title: "Payslip is ready", description: "Your October 2026 payslip is available to view.", time: "3 weeks ago", icon: WalletCards }, { title: "Shift updated", description: "Your general shift for next week is confirmed.", time: "4 weeks ago", icon: CalendarDays }].map((item) => <div key={item.title} className="flex gap-4 p-5"><span className="grid size-10 shrink-0 place-items-center rounded-sm bg-meridian-blue-soft text-meridian-blue"><item.icon className="size-5" /></span><div className="min-w-0 flex-1"><p className="font-bold">{item.title}</p><p className="mt-1 text-sm text-muted-foreground">{item.description}</p><p className="mt-2 text-xs text-muted-foreground">{item.time}</p></div>{!submitted && <span className="mt-2 size-2 shrink-0 rounded-full bg-meridian-blue" />}</div>)}</div></Panel></div>;
}

function GenericModule({ role, page, query }: { role: WorkspaceRole; page: string; query: string }) {
  const [activeTab, setActiveTab] = useState("Overview");
  const [notice, setNotice] = useState("");
  const title = pageTitles[page] ?? "Workspace";
  if (page === "attendance" || page === "employees" || page === "leave" || page === "shifts" || page === "overtime" || page === "payslips" || page === "profile" || page === "notifications" || page === "devices" || page === "locations" || page === "permissions" || page === "security") return null;
  if (["payroll", "reports", "settings", "shifts", "notifications"].includes(page)) return <section className="rounded-md border border-border bg-card p-8"><h2 className="font-bold">{title} is not configured</h2><p className="mt-2 text-sm text-muted-foreground">This module has no complete, approved backend workflow. No sample records or actions are shown here.</p></section>;
  const rows: { name: string; id: string; detail: string; status: string }[] = page === "devices" ? devices.map((device) => ({ name: device.name, id: device.id, detail: `${device.type} · ${device.location}`, status: device.status })) : page === "locations" ? [{ name: "Bengaluru headquarters", id: "LOC-01", detail: "12th Main Road, Bengaluru", status: "Active" }, { name: "Mumbai branch", id: "LOC-02", detail: "Bandra Kurla Complex, Mumbai", status: "Active" }, { name: "Pune branch", id: "LOC-03", detail: "Hinjawadi, Pune", status: "Active" }] : page === "permissions" ? Object.values(roleDetails).map((item, index) => ({ name: item.person, id: item.email, detail: ["Company Administrator", "HR Manager", "Employee"][index] ?? "Employee", status: "Active" })) : page === "security" ? [{ name: "Successful sign-in", id: "EVT-2874", detail: "Ananya Mehta · Bengaluru · 09:14", status: "Reviewed" }, { name: "Biometric consent record", id: "EVT-2858", detail: "Priya Nair · Stored locally in simulation", status: "Demo" }, { name: "Device pairing attempt", id: "EVT-2847", detail: "Webcam station · Not connected", status: "Attention" }] : page === "payroll" ? seedEmployees.slice(0, 6).map((employee) => ({ name: employee.name, id: employee.id, detail: `${formatINR(employee.salary)} · ${employee.department}`, status: "Ready" })) : [{ name: "Daily attendance report", id: "RPT-019", detail: "Attendance · 26 November 2026", status: "Ready" }, { name: "Overtime summary", id: "RPT-017", detail: "Payroll · November 2026", status: "Ready" }, { name: "Device activity", id: "RPT-014", detail: "Devices · Last 30 days", status: "Ready" }];
  return <div className="dashboard-grid"><Panel className="col-span-12"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="flex flex-wrap gap-1">{(page === "payroll" ? ["Processing", "Salary structures", "Payslips", "Revision history"] : page === "settings" ? ["Company profile", "Working days", "Attendance", "Payroll", "Privacy"] : ["Overview", "Activity", "Configuration"]).map((tab) => <Button key={tab} size="sm" variant={activeTab === tab ? "secondary" : "ghost"} onClick={() => setActiveTab(tab)}>{tab}</Button>)}</div><Button size="sm" onClick={() => setNotice(`${title} updated in this simulation.`)}><Sparkles className="size-4" />{page === "reports" ? "Run report" : page === "payroll" ? "Calculate payroll" : page === "devices" ? "Register device" : page === "locations" ? "Add location" : page === "permissions" ? "Add user" : "Save changes"}</Button></div><div className="grid gap-4 p-5 sm:grid-cols-3">{(page === "payroll" ? [{ label: "Gross payroll", value: formatINR(2284000), tone: "blue" }, { label: "Overtime earnings", value: formatINR(124800), tone: "teal" }, { label: "Estimated net payroll", value: formatINR(1942000), tone: "green" }] : page === "devices" ? [{ label: "Registered devices", value: "9", tone: "blue" }, { label: "Connected", value: "7", tone: "green" }, { label: "Simulated only", value: "2", tone: "amber" }] : page === "locations" ? [{ label: "Active locations", value: "5", tone: "blue" }, { label: "Assigned employees", value: "284", tone: "teal" }, { label: "Geofences", value: "4 configured", tone: "amber" }] : [{ label: "Records this period", value: "284", tone: "blue" }, { label: "Needs attention", value: "6", tone: "amber" }, { label: "Updated", value: "Just now", tone: "green" }]).map((item) => <div key={item.label} className="rounded-sm border border-border p-4"><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-2 text-xl font-bold">{item.value}</p></div>)}</div>{notice && <p className="mx-5 mb-4 text-sm text-meridian-green">{notice}</p>}</Panel>
    <Panel className="col-span-12"><PanelHeading title={page === "devices" ? "Registered devices" : page === "locations" ? "Locations" : page === "permissions" ? "Workspace users" : page === "security" ? "Recent security activity" : page === "payroll" ? "Payroll preview · Simulated" : page === "settings" ? "Company settings" : "Report library"} action={<Badge tone="blue">{page === "payroll" ? "SIMULATED CALCULATION" : page === "devices" ? "INTEGRATION STATUS VISIBLE" : "SIMULATED DATA"}</Badge>} />
      {page === "settings" ? <form className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => { event.preventDefault(); setNotice("Company settings saved locally for this simulation."); }}><label className="grid gap-2 text-sm font-bold">Company name<Input defaultValue="Shashwat Hardware" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Company code<Input defaultValue="MRD-IND" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Corporate email<Input defaultValue="people@meridian.simulation" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Timezone<select className="meridian-input"><option>Asia/Kolkata · IST</option><option>UTC</option></select></label><label className="grid gap-2 text-sm font-bold">Grace period (minutes)<Input type="number" defaultValue="10" min="0" className="meridian-input" /></label><label className="grid gap-2 text-sm font-bold">Payroll cycle<select className="meridian-input"><option>Monthly · Last calendar day</option><option>Monthly · 25th</option></select></label><div className="sm:col-span-2 lg:col-span-3"><Button type="submit">Save settings</Button></div></form> : <div className="overflow-x-auto"><table className="meridian-table min-w-[640px]"><thead><tr><th>{page === "devices" ? "DEVICE" : page === "locations" ? "LOCATION" : page === "reports" ? "REPORT" : "NAME"}</th><th>ID / DETAILS</th><th>TYPE / INFO</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{rows.filter((row) => `${row.name} ${row.id} ${row.detail ?? ""}`.toLowerCase().includes(query.toLowerCase())).map((row) => <tr key={row.id}><td className="font-bold">{row.name}</td><td className="text-xs">{row.id}</td><td>{row.detail}</td><td><Badge tone={row.status === "Online" || row.status === "Active" || row.status === "Ready" ? "success" : row.status === "Simulation only" ? "warning" : "blue"}>{row.status}</Badge></td><td><Button size="sm" variant="outline" onClick={() => setNotice(`${row.name} opened in detail view.`)}>{page === "reports" ? "Preview" : page === "payroll" ? "Review" : "Manage"}</Button></td></tr>)}</tbody></table></div>}
      {page === "payroll" && <div className="border-t border-border px-5 py-4 text-sm text-muted-foreground">All payroll amounts are simulation estimates only. Statutory deductions, authorized adjustments, and wage calculations are not connected to a payroll backend.</div>}
    </Panel>
  </div>;
}

function UnconfiguredModule({ page }: { page: string }) {
  const title = pageTitles[page] ?? "This module";
  return <section className="rounded-md border border-border bg-card p-8">
    <h2 className="font-bold">{title} is not connected yet</h2>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">There is no live backend workflow for this area. Shashwat Hardware does not show sample records or accepting changes here.</p>
  </section>;
}

export function WorkspaceApp({ role, user, page }: { role: WorkspaceRole; user: ApiUser; page: string }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [search, setSearch] = useState("");
  const [attendanceRefresh, setAttendanceRefresh] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const initials = user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  const activePage = pageTitles[page] ? page : "overview";
  useEffect(() => { let active = true; const refreshUnread = () => { void notificationApi.list({ limit: 1 }).then((result) => { if (active) setUnreadNotifications(result.unread); }).catch(() => undefined); }; refreshUnread(); window.addEventListener('hrms:notifications-updated', refreshUnread); return () => { active = false; window.removeEventListener('hrms:notifications-updated', refreshUnread); }; }, [role, activePage]);
  if (isEmployeeWorkspace(role)) return <EmployeePortal user={user} page={activePage} />;
  const navigation = workspaceNavigation[role];
  const pageAvailableToRole = navigation.some((item) => item.page === activePage);
  const searchAvailable = activePage === "employees" || activePage === "attendance" || (role === "hr" && activePage === "overview");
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
      <div className="border-b border-white/10 px-5 py-4"><p className="truncate text-sm font-bold">Shashwat Hardware</p><div className="mt-2 flex items-center gap-2"><Badge tone="blue">{roleDetails[role].label}</Badge><span className="text-[10px] text-white/50">SIGNED IN</span></div></div>
      <nav className="meridian-scrollbar flex-1 overflow-y-auto px-3 py-4" aria-label="Workspace navigation">{navigation.map((item, index) => { const Icon = iconMap[item.icon as keyof typeof iconMap] ?? LayoutDashboard; const showGroup = Boolean(item.group && (index === 0 || navigation[index - 1]?.group !== item.group)); return <div key={item.page}>{showGroup && <p className={`px-3 pb-2 text-[10px] font-bold tracking-[0.1em] text-white/45 ${index === 0 ? "" : "pt-5"}`}>{item.group}</p>}<Link to="/workspace/$role/$page" params={{ role, page: item.page }} onClick={() => setMenuOpen(false)} className={`mb-1 flex min-h-11 items-center gap-3 rounded-sm px-3 py-2 text-sm transition-colors ${activePage === item.page ? "bg-white/10 font-bold text-white" : "text-white/70 hover:bg-white/5 hover:text-white"}`}><Icon className="size-[17px] shrink-0" /><span className="min-w-0 whitespace-normal break-words leading-4">{item.label}</span></Link></div>; })}</nav>
      <div className="border-t border-white/10 p-4"><p className="text-[10px] text-white/45">SHASHWAT HARDWARE HRMS</p></div>
    </aside>
    <div className="min-h-dvh min-w-0 lg:-mt-[100dvh] lg:ml-[260px]"><header className="sticky top-0 z-20 flex h-[72px] items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur-sm md:px-6"><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu /></Button>{searchAvailable && <div className="relative hidden max-w-lg flex-1 md:block"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={activePage === "employees" ? "Search name, email, ID or department" : "Search attendance records"} className="h-10 bg-background pl-10" aria-label={activePage === "employees" ? "Search employees" : "Search attendance records"} /></div>}<div className="ml-auto flex items-center gap-2">
        <div className="relative"><Button variant="ghost" size="icon" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`} asChild><Link to="/workspace/$role/$page" params={{ role, page: "notifications" }} title="Open notifications"><Bell /></Link></Button>{unreadNotifications > 0 && <span aria-hidden="true" className="pointer-events-none absolute -right-1 -top-1 min-w-5 rounded-full bg-meridian-red px-1 text-center text-[10px] font-bold text-white">{unreadNotifications}</span>}</div>
        <div className="relative"><Button variant="ghost" className="h-auto gap-3 px-2 py-1" onClick={() => setProfileOpen(!profileOpen)}><span className="grid size-9 place-items-center rounded-full bg-meridian-blue-soft text-xs font-bold text-meridian-blue">{initials}</span><span className="hidden min-w-0 text-left sm:block"><span className="block max-w-40 truncate text-sm font-bold">{user.name}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{roleDetails[role].label}</span></span><ChevronDown className="hidden size-4 text-muted-foreground sm:block" /></Button>{profileOpen && <div className="absolute right-0 top-12 z-30 w-56 rounded-md border border-border bg-card p-2 shadow-lg"><div className="border-b border-border px-3 py-2"><p className="font-bold">{user.name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{user.email}</p></div><Button variant="ghost" className="mt-2 w-full justify-start" onClick={goToProfile}><Users className="size-4" />My profile</Button><Button variant="ghost" className="w-full justify-start" onClick={goToProfile}><Settings2 className="size-4" />Account settings</Button><Button variant="ghost" className="w-full justify-start text-meridian-red" onClick={() => { setProfileOpen(false); setLogoutOpen(true); }}><LogOut className="size-4" />Log out</Button></div>}</div>
      </div></header>
      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-6 lg:px-8"><PageTitle role={role} page={activePage} />
        {!pageAvailableToRole && <section role="status" className="rounded-md border border-border bg-card p-8"><h2 className="font-bold">{pageTitles[activePage]} is not available in your workspace</h2><p className="mt-2 text-sm text-muted-foreground">Choose a page from the navigation for your account role.</p></section>}
        {pageAvailableToRole && activePage === "overview" && role === "admin" ? <div className="space-y-5">{user.employeeId ? <section className="space-y-5 rounded-md border border-border bg-card p-5"><div><h2 className="font-bold">Your attendance</h2><p className="mt-1 text-sm text-muted-foreground">Punches are recorded only for your authenticated Admin account and its linked employee ID.</p></div><DeviceAttendanceAction onRecorded={() => setAttendanceRefresh((value) => value + 1)} /><EmployeeAttendanceHistory key={attendanceRefresh} /></section> : <p className="rounded-md border border-border bg-card p-5 text-sm text-muted-foreground">Personal attendance is unavailable because this Admin account has no linked employee profile.</p>}<ManagementOverview role="admin" /></div> : null}
        {activePage === "overview" && role === "hr" ? <div className="space-y-5"><section className="space-y-5 rounded-md border border-border bg-card p-5"><div><h2 className="font-bold">Your attendance</h2><p className="mt-1 text-sm text-muted-foreground">Punches are recorded only for your authenticated HR account. Register a device authenticator in My devices first.</p></div><DeviceAttendanceAction onRecorded={() => setAttendanceRefresh((value) => value + 1)} /><EmployeeAttendanceHistory key={attendanceRefresh} /></section><ManagementOverview role="hr" /><AttendanceManagement role="hr" query={search} /></div> : null}
        {activePage === "employees" ? <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">A current directory across all company teams.</p><div className="relative w-full max-w-sm md:hidden"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, ID or department" className="pl-10" /></div></div><EmployeeDirectory role={role} query={search} onNavigate={(targetPage) => void navigate({ to: "/workspace/$role/$page", params: { role, page: targetPage } })} /></> : null}
        {activePage === "devices" ? <DeviceManagement user={user} /> : null}
        {(role === "admin" || role === "hr") && activePage === "locations" ? <LocationManagement role={role} /> : null}
        {activePage === "permissions" && role === "admin" ? <UserManagement /> : null}
        {activePage === "security" ? <SecurityPrivacyPage role={role} /> : null}
        {(role === "admin" || role === "hr") && activePage === "profile" ? <AccountSettings user={user} /> : null}
        {(role === "admin" || role === "hr") && activePage === "payroll" ? <PayrollManagement role={role} onNavigate={(targetPage) => void navigate({ to: "/workspace/$role/$page", params: { role, page: targetPage } })} /> : null}
        {(role === "admin" || role === "hr") && activePage === "shifts" ? <ShiftManagement role={role} /> : null}
        {activePage === "fingerprint" ? (
          <Suspense fallback={<WorkspaceModuleLoading />}>
            <FingerprintDemo />
          </Suspense>
        ) : null}
        {activePage === "face" ? (
          <Suspense fallback={<WorkspaceModuleLoading />}>
            <FaceRecognition user={user} />
          </Suspense>
        ) : null}
        {(role === "admin" || role === "hr") && activePage === "notifications" ? <NotificationCenter role={role} /> : null}
        {(role === "admin" || role === "hr") && activePage === "reports" ? <ReportsManagement role={role} /> : null}
        {role === "admin" && activePage === "settings" ? <CompanySettings /> : null}
        {(role === "admin" || role === "hr") && activePage === "attendance" ? <div className="space-y-5"><AttendanceManagement role={role} query={search} /><AttendanceCorrections role={role} /></div> : null}
        {(role === "admin" || role === "hr") && activePage === "leave" ? <LeaveManagement role={role} userId={user.id} /> : null}
        {(role === "admin" || role === "hr") && activePage === "overtime" ? <WorkforceOperations role={role} page="overtime" userId={user.id} /> : null}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border py-5 text-xs text-muted-foreground"><span>Shashwat Hardware HRMS · Workforce systems</span><span>Unconfigured workflows are clearly identified and do not write sample data.</span></footer>
      </main>
    </div>
    {logoutOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-meridian-deep/55 p-4" role="presentation"><section role="alertdialog" aria-modal="true" aria-labelledby="logout-title" className="w-full max-w-md rounded-md border border-border bg-card p-6 shadow-xl"><div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-sm bg-meridian-amber/15 text-meridian-amber"><LogOut className="size-5" /></span><div><h2 id="logout-title" className="text-lg font-bold">Log out of Shashwat Hardware?</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Your session will end and this workspace will require you to sign in again.</p></div></div><div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setLogoutOpen(false)}>Cancel</Button><Button variant="destructive" onClick={handleLogout}>Log out</Button></div></section></div>}
  </div>;
}

function isEmployeeWorkspace(role: WorkspaceRole): boolean {
  return role === "employee";
}
