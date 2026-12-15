import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ApiError, attendanceApi, attendanceMachineApi, employeeApi, locationApi, type ApiUser, type AttendanceCorrection, type AttendanceMachineRecord, type AttendanceMethod, type AttendanceSource, type AttendanceStatus, type BackendAttendance, type BackendEmployee, type LeaveAttendanceEntry } from "@/lib/api";
import { attendanceStatusLabel, attendanceStatusTone, localDateTimeToIso, mapAttendance, type AttendanceDisplayRecord } from "@/lib/attendance-data";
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
  return <div className="overflow-x-auto"><table className="meridian-table min-w-[1180px]"><thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>DATE</th><th>CHECK IN</th><th>CHECK OUT</th><th>HOURS</th><th>STATUS</th><th>SOURCE</th><th>FLAGS</th><th>LOCATION</th><th>ORIGINAL PUNCHES</th></tr></thead><tbody>{records.map((row) => <tr key={row.id}><td className="font-bold">{row.employeeName || "Employee"}{row.employeeId && <span className="ml-2 text-xs text-muted-foreground">{row.employeeId}</span>}</td><td>{row.department || "—"}</td><td>{row.date}</td><td>{row.checkIn}</td><td>{row.checkOut}</td><td>{row.workingHours}</td><td><AttendanceBadge record={row} /></td><td className="capitalize">{row.source}</td><td>{row.flags.length ? <span className="text-meridian-amber">{row.flags.join(', ')}</span> : '—'}</td><td>{row.otherLocation && <strong className="mr-1 text-meridian-amber">Other location · </strong>}{row.locationCheck}</td><td>{row.rawPunches.length ? <details><summary className="cursor-pointer font-semibold">{row.rawPunches.length} raw punch{row.rawPunches.length === 1 ? '' : 'es'}</summary><ul className="mt-2 grid gap-2">{row.rawPunches.map((punch) => <li key={punch._id} className="max-w-sm text-xs"><p>{punch.serialNumber} · device user {punch.deviceUserId} · {punch.deviceTime}</p><code className="mt-1 block whitespace-pre-wrap break-all">{punch.rawLine || `${punch.deviceTime} · ${punch.verifyType}`}</code></li>)}</ul></details> : '—'}</td></tr>)}</tbody></table></div>;
}

function ApprovedLeaveTable({ entries }: { entries: LeaveAttendanceEntry[] }) {
  return <div className="overflow-x-auto"><table className="meridian-table min-w-[620px]"><thead><tr><th>EMPLOYEE</th><th>DATE</th><th>LEAVE TYPE</th><th>DURATION</th><th>PAYROLL</th></tr></thead><tbody>{entries.map((entry, index) => <tr key={`${entry.employee?._id || 'me'}-${entry.date}-${entry.leaveTypeCode}-${index}`}><td>{entry.employee?.name || 'You'}{entry.employee?.employeeId && <span className="ml-2 text-xs text-muted-foreground">{entry.employee.employeeId}</span>}</td><td>{entry.date}</td><td>{entry.leaveTypeName}</td><td>{entry.fraction === 0.5 ? 'Half day' : `${entry.fraction} day`}</td><td>{entry.isPaid ? 'Paid leave' : 'Unpaid leave'}</td></tr>)}</tbody></table></div>;
}

function responseMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The attendance request failed. Please try again.";
}

export function AttendanceManagement({ role, query = "" }: { role: Role; query?: string }) {
  const [records, setRecords] = useState<BackendAttendance[]>([]);
  const [approvedLeave, setApprovedLeave] = useState<LeaveAttendanceEntry[]>([]);
  const [employees, setEmployees] = useState<BackendEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [employeesError, setEmployeesError] = useState("");
  const [retry, setRetry] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState("");
  const [employeeMongoId, setEmployeeMongoId] = useState("");
  const [status, setStatus] = useState<"" | AttendanceStatus>("");
  const [method, setMethod] = useState<"" | AttendanceMethod>("");
  const [source, setSource] = useState<"" | AttendanceSource>("");
  const [location, setLocation] = useState("");
  const [machine, setMachine] = useState("");
  const [locations, setLocations] = useState<Array<{ _id: string; name: string; isActive: boolean }>>([]);
  const [machines, setMachines] = useState<AttendanceMachineRecord[]>([]);
  const [filterOptionsError, setFilterOptionsError] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [date, setDate] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  useEffect(() => { if (MANAGE_ROLES.includes(role)) locationApi.policy().then(({ policy }) => setTimeZone(policy.isConfigured ? policy.timeZone : null)).catch(() => setTimeZone(null)); }, [role]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await attendanceApi.list({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(employeeMongoId ? { employee: employeeMongoId } : {}), ...(status ? { status } : {}), ...(method ? { method } : {}), ...(source ? { source } : {}), ...(location ? { location } : {}), ...(machine ? { machine } : {}) });
      setRecords(response.items);
      setApprovedLeave(response.approvedLeave || []);
    } catch (cause) {
      setError(responseMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [employeeMongoId, from, location, machine, method, source, status, to]);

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

  useEffect(() => {
    if (!MANAGE_ROLES.includes(role)) return;
    Promise.all([locationApi.list(), attendanceMachineApi.list()])
      .then(([locationResult, machineResult]) => {
        setLocations(locationResult.items);
        setMachines(machineResult.items);
      })
      .catch((cause: unknown) => setFilterOptionsError(responseMessage(cause)));
  }, [role]);

  const mapped = useMemo(() => records.map((record) => mapAttendance(record, timeZone ?? "Asia/Kolkata")), [records, timeZone]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return mapped;
    return mapped.filter((record) => `${record.employeeName} ${record.employeeId} ${record.department} ${record.date} ${record.status}`.toLowerCase().includes(term));
  }, [mapped, query]);
  const visibleLeave = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return approvedLeave;
    return approvedLeave.filter((entry) => `${entry.employee?.name || ''} ${entry.employee?.employeeId || ''} ${entry.employee?.department || ''} ${entry.date} ${entry.leaveTypeName}`.toLowerCase().includes(term));
  }, [approvedLeave, query]);

  async function submitManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setSuccess("");
    if (!selectedEmployeeId || !date || !checkIn) {
      setFormError("Select an employee, date and check-in time.");
      return;
    }
    if (!timeZone) { setFormError("Configure the company attendance timezone before recording manual attendance."); return; }
    const checkInIso = localDateTimeToIso(date, checkIn, timeZone);
    const checkOutIso = checkOut ? localDateTimeToIso(date, checkOut, timeZone) : undefined;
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
      <div className="grid gap-3 border-b border-border p-5 sm:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-2 text-xs font-bold">Month<Input aria-label="Attendance month" type="month" value={month} onChange={(event) => { const selected = event.target.value; setMonth(selected); if (selected) { const lastDay = new Date(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0).getDate(); setFrom(`${selected}-01`); setTo(`${selected}-${String(lastDay).padStart(2, '0')}`); } }} /></label>
        <label className="grid gap-2 text-xs font-bold">From date<Input aria-label="From date" type="date" value={from} onChange={(event) => { setMonth(''); setFrom(event.target.value); }} /></label>
        <label className="grid gap-2 text-xs font-bold">To date<Input aria-label="To date" type="date" value={to} onChange={(event) => { setMonth(''); setTo(event.target.value); }} /></label>
        <label className="grid gap-2 text-xs font-bold">Employee<select aria-label="Filter employee" className="meridian-input" value={employeeMongoId} onChange={(event) => setEmployeeMongoId(event.target.value)}><option value="">All employees</option>{employees.map((employee) => <option key={employee._id} value={employee._id}>{employee.name} · {employee.employeeId ?? employee._id}</option>)}</select>{employeesError && <span className="font-normal text-meridian-red">Employee options: {employeesError}</span>}</label>
        <label className="grid gap-2 text-xs font-bold">Status<select aria-label="Filter status" className="meridian-input" value={status} onChange={(event) => setStatus(event.target.value as "" | AttendanceStatus)}><option value="">All statuses</option><option value="present">Present</option><option value="half-day">Half day</option><option value="absent">Absent</option></select></label>
        <label className="grid gap-2 text-xs font-bold">Source<select aria-label="Filter source" className="meridian-input" value={source} onChange={(event) => setSource(event.target.value as "" | AttendanceSource)}><option value="">All sources</option><option value="machine">Machine</option><option value="face">Face</option><option value="phone">Phone</option><option value="manual">Manual</option></select></label>
        <label className="grid gap-2 text-xs font-bold">Location<select aria-label="Filter attendance by location" className="meridian-input" value={location} onChange={(event) => setLocation(event.target.value)}><option value="">All locations</option>{locations.map((item) => <option key={item._id} value={item._id}>{item.name}{item.isActive ? '' : ' · inactive'}</option>)}</select></label>
        <label className="grid gap-2 text-xs font-bold">Machine<select aria-label="Filter attendance by machine" className="meridian-input" value={machine} onChange={(event) => setMachine(event.target.value)}><option value="">All machines</option>{machines.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.serialNumber}</option>)}</select></label>
        <label className="grid gap-2 text-xs font-bold">Method<select aria-label="Filter method" className="meridian-input" value={method} onChange={(event) => setMethod(event.target.value as "" | AttendanceMethod)}><option value="">All methods</option><option value="device">Device</option><option value="face">Face</option><option value="manual">Manual</option></select></label>
      </div>
      {filterOptionsError && <p role="alert" className="border-b border-border px-5 py-3 text-xs text-meridian-red">Location and machine filters could not be loaded: {filterOptionsError}</p>}
      {error && <div className="m-5 rounded-sm bg-meridian-red/10 p-4 text-sm text-meridian-red" role="alert"><p>{error}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
      {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading attendance…</div> : error ? null : visible.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">No attendance records match these filters.</div> : <><AttendanceTable records={visible} />{records.length >= 500 && <p className="border-t border-border px-5 py-3 text-xs text-meridian-amber">The API returned 500 records. Results may be capped; use a narrower date range.</p>}</>}
    </section>
    <section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><h2 className="font-bold">Approved leave affecting attendance and payroll</h2><p className="mt-1 text-xs text-muted-foreground">Approved leave is shown separately from punch records; pending requests do not appear here.</p></header>{visibleLeave.length ? <ApprovedLeaveTable entries={visibleLeave} /> : <p className="p-6 text-sm text-muted-foreground">No approved leave entries match these filters.</p>}</section>
    <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="text-base font-bold">Add manual attendance</h2><p className="mt-1 text-sm text-muted-foreground">Submit a check-in and optional check-out for an employee.</p></div>
      <form onSubmit={(event) => void submitManual(event)} className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-2 text-sm font-bold">Employee<select aria-label="Manual attendance employee" required className="meridian-input" value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)}><option value="">Select employee</option>{employees.map((employee) => employee.employeeId ? <option key={employee._id} value={employee.employeeId}>{employee.name} · {employee.employeeId}</option> : null)}</select></label>
        <label className="grid gap-2 text-sm font-bold">Date<Input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">Check-in<Input required type="time" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} /></label>
        <label className="grid gap-2 text-sm font-bold">Check-out<Input type="time" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} /></label>
        <div className="flex items-end"><Button type="submit" disabled={saving || employees.length === 0 || !timeZone}>{saving ? "Submitting…" : "Record attendance"}</Button></div>
        {!timeZone && <p className="sm:col-span-2 xl:col-span-5 text-sm text-meridian-amber">Manual entry is unavailable until an Admin configures the company attendance timezone.</p>}
        {formError && <p role="alert" className="sm:col-span-2 xl:col-span-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{formError}</p>}
        {success && <p role="status" className="sm:col-span-2 xl:col-span-5 text-sm text-meridian-green">{success}</p>}
      </form>
    </section>
  </div>;
}

export function EmployeeAttendanceHistory() {
  const [records, setRecords] = useState<BackendAttendance[]>([]);
  const [approvedLeave, setApprovedLeave] = useState<LeaveAttendanceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [timeZone, setTimeZone] = useState("Asia/Kolkata");
  useEffect(() => { locationApi.policy().then(({ policy }) => { if (policy.isConfigured && policy.timeZone) setTimeZone(policy.timeZone); }).catch(() => undefined); }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    attendanceApi.mine().then((result) => { if (active) { setRecords(result.items); setApprovedLeave(result.approvedLeave || []); } }).catch((cause: unknown) => { if (active) setError(responseMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);
  const mapped = useMemo(() => records.map((record) => mapAttendance(record, timeZone ?? "Asia/Kolkata")), [records, timeZone]);
  return <section className="rounded-md border border-border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h2 className="text-base font-bold">My attendance history</h2><p className="mt-1 text-xs text-muted-foreground">Records returned for your authenticated account only.</p></div><span className="text-xs text-muted-foreground">Maximum 100 records</span></div>
    {error && <div role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-4 text-sm text-meridian-red">{error}<Button className="ml-3" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {loading ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Loading your attendance…</div> : error ? null : mapped.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">No attendance records found.</div> : <><AttendanceTable records={mapped} />{records.length === 100 && <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Showing the latest 100 records returned by the server.</p>}</>}
    <div className="border-t border-border"><header className="px-5 py-4"><h3 className="font-bold">Approved leave affecting your attendance</h3><p className="mt-1 text-xs text-muted-foreground">Approved leave is separate from punch records and is included in payroll calculation.</p></header>{approvedLeave.length ? <ApprovedLeaveTable entries={approvedLeave} /> : <p className="px-5 pb-5 text-sm text-muted-foreground">No approved leave entries.</p>}</div>
  </section>;
}

export function AttendanceCorrections({ role }: { role: Role }) {
  const [items, setItems] = useState<AttendanceCorrection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const canReview = role === 'admin' || role === 'hr';
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = canReview ? await attendanceApi.corrections() : await attendanceApi.myCorrections(); setItems(result.items); }
    catch (cause) { setError(responseMessage(cause)); }
    finally { setLoading(false); }
  }, [canReview]);
  useEffect(() => { void refresh(); }, [refresh, retry]);

  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice(""); setSaving(true);
    try {
      await attendanceApi.requestCorrection({ date, ...(checkIn ? { checkIn } : {}), ...(checkOut ? { checkOut } : {}), reason });
      setNotice('Correction request submitted for review.'); setReason(''); setCheckIn(''); setCheckOut(''); void refresh();
    } catch (cause) { setError(responseMessage(cause)); }
    finally { setSaving(false); }
  }
  async function decide(id: string, decision: 'approve' | 'reject') {
    setError('');
    try { await attendanceApi.decideCorrection(id, decision); setNotice(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`); await refresh(); }
    catch (cause) { setError(responseMessage(cause)); }
  }
  return <section className="rounded-md border border-border bg-card">
    <div className="border-b border-border px-5 py-4"><h2 className="font-bold">{canReview ? 'Attendance correction requests' : 'Request an attendance correction'}</h2><p className="mt-1 text-xs text-muted-foreground">Requests are saved for authorized review; approval updates the attendance record and creates an audit event.{canReview ? ' The API returns at most 500 requests.' : ''}</p></div>
    {error && <div role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {notice && <p role="status" className="mx-5 mt-4 text-sm text-meridian-green">{notice}</p>}
    {!canReview && <form onSubmit={(event) => void request(event)} className="grid gap-3 border-b border-border p-5 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Attendance date<Input type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Requested check-in<Input type="time" value={checkIn} onChange={(event) => setCheckIn(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Requested check-out<Input type="time" value={checkOut} onChange={(event) => setCheckOut(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Reason<textarea required minLength={8} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} className="meridian-input min-h-20" /></label><div><Button disabled={saving || (!checkIn && !checkOut)}>{saving ? 'Submitting…' : 'Submit for review'}</Button></div></form>}
    {loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading requests…</p> : items.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No attendance correction requests.</p> : <div className="divide-y divide-border">{items.map((item) => { const employee = typeof item.employee === 'string' ? '' : `${item.employee.name} · ${item.employee.employeeId ?? ''}`; return <article key={item._id} className="flex flex-wrap items-start gap-3 p-5"><div className="min-w-[180px] flex-1"><p className="font-bold">{employee || item.date} <span className="font-normal text-muted-foreground">· {item.date}</span></p><p className="mt-1 text-sm text-muted-foreground">{item.reason}</p><p className="mt-1 text-xs text-muted-foreground">Requested: {item.requestedCheckIn ? new Date(item.requestedCheckIn).toLocaleTimeString() : '—'} to {item.requestedCheckOut ? new Date(item.requestedCheckOut).toLocaleTimeString() : '—'}</p></div><span className="rounded-sm bg-muted px-2 py-1 text-xs font-bold capitalize">{item.status}</span>{canReview && item.status === 'pending' && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void decide(item._id, 'reject')}>Reject</Button><Button size="sm" onClick={() => void decide(item._id, 'approve')}>Approve</Button></div>}</article>; })}</div>}
  </section>;
}
