import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ApiError, attendanceApi, employeeApi, type ApiUser, type AttendanceStatus, type BackendAttendance, type BackendEmployee } from "@/lib/api";
import { attendanceStatusLabel, attendanceStatusTone, mapAttendance, type AttendanceDisplayRecord } from "@/lib/attendance-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Role = ApiUser["role"];
const MANAGE_ROLES: Role[] = ["admin", "hr"];

function AttendanceBadge({ record }: { record: AttendanceDisplayRecord }) {
  const tone = attendanceStatusTone(record.status);
  const color = tone === "success" ? "bg-meridian-green/10 text-meridian-green" : tone === "warning" ? "bg-meridian-amber/15 text-meridian-amber" : "bg-meridian-red/10 text-meridian-red";
  return <span className={`inline-flex rounded-sm px-2.5 py-1 text-xs font-bold ${color}`}>{attendanceStatusLabel(record.status)}</span>;
}

function AttendanceTable({ records }: { records: AttendanceDisplayRecord[] }) {
  return <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>DATE</th><th>CHECK IN</th><th>CHECK OUT</th><th>HOURS</th><th>STATUS</th><th>METHOD</th></tr></thead><tbody>{records.map((row) => <tr key={row.id}><td className="font-bold">{row.employeeName || "Employee"}{row.employeeId && <span className="ml-2 text-xs text-muted-foreground">{row.employeeId}</span>}</td><td>{row.department || "—"}</td><td>{row.date}</td><td>{row.checkIn}</td><td>{row.checkOut}</td><td>{row.workingHours}</td><td><AttendanceBadge record={row} /></td><td className="capitalize">{row.method}</td></tr>)}</tbody></table></div>;
}

function responseMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The attendance request failed. Please try again.";
}

function asIsoAtIndiaTime(date: string, time: string): string | undefined {
  if (!date || !time) return undefined;
  const value = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
}

export function AttendanceManagement({ role, query = "" }: { role: Role; query?: string }) {
  const [records, setRecords] = useState<BackendAttendance[]>([]);
  const [employees, setEmployees] = useState<BackendEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [employeesError, setEmployeesError] = useState("");
  const [retry, setRetry] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [employeeMongoId, setEmployeeMongoId] = useState("");
  const [status, setStatus] = useState<"" | AttendanceStatus>("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [date, setDate] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await attendanceApi.list({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(employeeMongoId ? { employee: employeeMongoId } : {}), ...(status ? { status } : {}) });
      setRecords(response.items);
    } catch (cause) {
      setError(responseMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [employeeMongoId, from, status, to]);

  useEffect(() => { if (MANAGE_ROLES.includes(role)) void load(); }, [load, role, retry, refresh]);

  useEffect(() => {
    if (!MANAGE_ROLES.includes(role)) return;
    let alive = true;
    employeeApi.list({ page: 1, limit: 100 }).then(async (first) => {
      const pages = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: 100 })));
      if (alive) setEmployees([first, ...pages].flatMap((result) => result.items).filter((employee) => employee.isActive));
    }).catch((cause: unknown) => {
      if (alive) setEmployeesError(responseMessage(cause));
    });
    return () => { alive = false; };
  }, [role]);

  const mapped = useMemo(() => records.map(mapAttendance), [records]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return mapped;
    return mapped.filter((record) => `${record.employeeName} ${record.employeeId} ${record.department} ${record.date} ${record.status}`.toLowerCase().includes(term));
  }, [mapped, query]);

  async function submitManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setSuccess("");
    if (!selectedEmployeeId || !date || !checkIn) {
      setFormError("Select an employee, date and check-in time.");
      return;
    }
    const checkInIso = asIsoAtIndiaTime(date, checkIn);
    const checkOutIso = checkOut ? asIsoAtIndiaTime(date, checkOut) : undefined;
    if (!checkInIso || (checkOut && !checkOutIso)) {
      setFormError("Enter valid check-in and check-out times.");
      return;
    }
    if (checkOutIso && new Date(checkOutIso) <= new Date(checkInIso)) {
      setFormError("Check-out must be later than check-in.");
      return;
    }
    setSaving(true);
    try {
      const result = await attendanceApi.createManual({ employeeId: selectedEmployeeId, date, checkIn: checkInIso, ...(checkOutIso ? { checkOut: checkOutIso } : {}) });
      setSuccess(`Manual attendance saved for ${date}.`);
      setCheckIn("");
      setCheckOut("");
      setRefresh((value) => value + 1);
      void result.item;
    } catch (cause) {
      setFormError(cause instanceof ApiError && cause.status === 409 ? "Attendance already exists for this employee and date." : responseMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  if (!MANAGE_ROLES.includes(role)) return <section className="rounded-md border border-border bg-card p-8 text-center"><h2 className="font-bold">Directory access required</h2><p className="mt-2 text-sm text-muted-foreground">Attendance management is available to Admin and HR accounts.</p></section>;

  return <div className="space-y-5">
    <section className="rounded-md border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><h2 className="text-base font-bold">Attendance management</h2><span className="text-xs text-muted-foreground">Showing at most 500 records. Narrow the date range for older records.</span></div>
      <div className="grid gap-3 border-b border-border p-5 sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid gap-2 text-xs font-bold">From date<Input aria-label="From date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="grid gap-2 text-xs font-bold">To date<Input aria-label="To date" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <label className="grid gap-2 text-xs font-bold">Employee<select aria-label="Filter employee" className="meridian-input" value={employeeMongoId} onChange={(event) => setEmployeeMongoId(event.target.value)}><option value="">All employees</option>{employees.map((employee) => <option key={employee._id} value={employee._id}>{employee.name} · {employee.employeeId ?? employee._id}</option>)}</select>{employeesError && <span className="font-normal text-meridian-red">Employee options: {employeesError}</span>}</label>
        <label className="grid gap-2 text-xs font-bold">Status<select aria-label="Filter status" className="meridian-input" value={status} onChange={(event) => setStatus(event.target.value as "" | AttendanceStatus)}><option value="">All statuses</option><option value="present">Present</option><option value="half-day">Half day</option><option value="absent">Absent</option></select></label>
      </div>
      {error && <div className="m-5 rounded-sm bg-meridian-red/10 p-4 text-sm text-meridian-red" role="alert"><p>{error}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
      {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading attendance…</div> : error ? null : visible.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">No attendance records match these filters.</div> : <><AttendanceTable records={visible} />{records.length >= 500 && <p className="border-t border-border px-5 py-3 text-xs text-meridian-amber">The API returned 500 records. Results may be capped; use a narrower date range.</p>}</>}
    </section>
    <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="text-base font-bold">Add manual attendance</h2><p className="mt-1 text-sm text-muted-foreground">Submit a check-in and optional check-out for an employee.</p></div>
      <form onSubmit={(event) => void submitManual(event)} className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-2 text-sm font-bold">Employee<select aria-label="Manual attendance employee" required className="meridian-input" value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)}><option value="">Select employee</option>{employees.map((employee) => employee.employeeId ? <option key={employee._id} value={employee.employeeId}>{employee.name} · {employee.employeeId}</option> : null)}</select></label>
        <label className="grid gap-2 text-sm font-bold">Date<Input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">Check-in<Input required type="time" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">Check-out<Input type="time" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} /></label>
        <div className="flex items-end"><Button type="submit" disabled={saving || employees.length === 0}>{saving ? "Submitting…" : "Record attendance"}</Button></div>
        {formError && <p role="alert" className="sm:col-span-2 xl:col-span-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{formError}</p>}
        {success && <p role="status" className="sm:col-span-2 xl:col-span-5 text-sm text-meridian-green">{success}</p>}
      </form>
    </section>
  </div>;
}

export function EmployeeAttendanceHistory() {
  const [records, setRecords] = useState<BackendAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    attendanceApi.mine().then((result) => { if (active) setRecords(result.items); }).catch((cause: unknown) => { if (active) setError(responseMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);
  const mapped = useMemo(() => records.map(mapAttendance), [records]);
  return <section className="rounded-md border border-border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h2 className="text-base font-bold">My attendance history</h2><p className="mt-1 text-xs text-muted-foreground">Records returned for your authenticated account only.</p></div><span className="text-xs text-muted-foreground">Maximum 100 records</span></div>
    {error && <div role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-4 text-sm text-meridian-red">{error}<Button className="ml-3" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading your attendance…</div> : error ? null : mapped.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">No attendance records found.</div> : <><AttendanceTable records={mapped} />{records.length === 100 && <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Showing the latest 100 records returned by the server.</p>}</>}
  </section>;
}
