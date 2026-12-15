import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, LoaderCircle, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { auditApi, dashboardApi, locationApi, reportApi, type AttendanceReportDay, type AuditEvent } from '@/lib/api';
import { mapAttendance } from '@/lib/attendance-data';

const explain = (error: unknown) => error instanceof Error ? error.message : 'Unable to load this report.';
const formatCount = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function ManagementOverview({ role }: { role: 'admin' | 'hr' }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof dashboardApi.overview>> | null>(null);
  const [location, setLocation] = useState('');
  const [timeZone, setTimeZone] = useState('Asia/Kolkata');
  const [todayAttendance, setTodayAttendance] = useState<AttendanceReportDay | null>(null);
  const [attendanceBreakdownMessage, setAttendanceBreakdownMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setTodayAttendance(null); setAttendanceBreakdownMessage('');
    const load = async () => {
      try {
        const [result, response] = await Promise.all([dashboardApi.overview(location || undefined), locationApi.policy()]);
        if (!active) return;
        setData(result);
        setLocations(result.locations);
        const configuredTimeZone = response.policy.isConfigured ? response.policy.timeZone : null;
        if (!configuredTimeZone) {
          setAttendanceBreakdownMessage('Configure the company attendance policy to view scheduled attendance counts.');
          return;
        }
        setTimeZone(configuredTimeZone);
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: configuredTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        try {
          const report = await reportApi.attendance(today, today, undefined, undefined, location ? { location } : {});
          if (active) setTodayAttendance(report.daily.find((item) => item.date === today) ?? null);
        } catch (cause: unknown) {
          if (active) setAttendanceBreakdownMessage(`Attendance breakdown unavailable: ${explain(cause)}`);
        }
      } catch (cause: unknown) {
        if (active) setError(explain(cause));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [location, retry]);
  const [locations, setLocations] = useState<Array<{ _id: string; name: string; isActive: boolean }>>([]);
  return <div className="dashboard-grid"><section className="col-span-12 rounded-md border border-border bg-card"><header className="border-b border-border p-5"><h2 className="font-bold">{role === 'hr' ? 'HR workforce summary' : 'Live workforce summary'}</h2><p className="mt-1 text-sm text-muted-foreground">Values come from authorized Express and MongoDB records. Metrics without configured policy are omitted.</p></header>
    {error && <div role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-4 text-sm text-meridian-red">{error}<Button className="ml-3" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {loading ? <p role="status" className="p-10 text-center text-sm text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading workforce summary…</p> : !error && data && <><div className="flex flex-wrap items-end gap-3 border-b border-border px-5 pb-5"><label className="grid gap-1 text-sm font-semibold">Location<select aria-label="Dashboard location" className="meridian-input min-w-56" value={location} onChange={(event) => setLocation(event.target.value)}><option value="">All locations</option>{locations.map((item) => <option key={item._id} value={item._id}>{item.name}{item.isActive ? '' : ' · inactive'}</option>)}</select></label></div><div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-4">{[
      { label: 'Active staff accounts', value: data.activeEmployees, icon: Users },
      { label: data.attendancePolicyConfigured ? 'Attendance records today (all statuses)' : 'Attendance records · timezone not configured', value: data.presentToday ?? '—', icon: Activity },
      { label: data.faceMatchingAvailable ? 'Usable face-match profiles' : 'Usable face profiles · unavailable', value: data.faceMatchingAvailable ? data.faceEnrolled : 0, icon: Users },
      { label: 'Failed face attempts · last 24h', value: data.failedAttemptsToday, icon: AlertTriangle },
      { label: 'Machines online', value: data.machinesOnline, icon: Activity },
      { label: 'Machines offline', value: data.machinesOffline, icon: AlertTriangle },
      { label: 'Unmapped punches in review', value: data.unmappedPunchesInReview, icon: AlertTriangle },
      { label: 'Employees needing setup', value: data.employeesNeedingSetup, icon: Users },
    ].map(({ label, value, icon: Icon }) => <article key={label} className="rounded-sm border border-border p-4"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">{label}</p><Icon className="size-4 text-meridian-blue" /></div><p className="mt-2 text-2xl font-bold tabular-nums">{value}</p></article>)}</div><div className="border-t border-border p-5"><h3 className="font-bold">Today&apos;s attendance breakdown</h3><p className="mt-1 text-xs text-muted-foreground">Computed from real attendance, configured work schedules, and approved leave. Day totals can be fractional.</p>{attendanceBreakdownMessage ? <p role="status" className="mt-3 text-sm text-muted-foreground">{attendanceBreakdownMessage}</p> : !todayAttendance || todayAttendance.scheduledDays === 0 ? <p role="status" className="mt-3 text-sm text-muted-foreground">No scheduled attendance data is available for today.</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      { label: 'Present', value: todayAttendance.present },
      { label: 'Absent', value: todayAttendance.absent },
      { label: 'Late arrivals', value: todayAttendance.late },
      { label: 'On leave', value: todayAttendance.leave },
    ].map((item) => <article key={item.label} className="rounded-sm border border-border p-4"><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{formatCount(item.value)}</p></article>)}</div>}</div><div className="border-t border-border p-5"><h3 className="font-bold">Per-location summary</h3>{data.locationSummaries.length === 0 ? <p role="status" className="mt-3 text-sm text-muted-foreground">No active work locations have summary data.</p> : <div className="mt-3 overflow-x-auto"><table className="meridian-table min-w-[820px]"><thead><tr><th>LOCATION</th><th>EMPLOYEES</th><th>MACHINES ONLINE</th><th>MACHINES OFFLINE</th><th>TODAY PRESENT</th><th>TODAY ABSENT</th></tr></thead><tbody>{data.locationSummaries.map((item) => <tr key={item.location._id}><td className="font-semibold">{item.location.name}</td><td>{item.employeeCount}</td><td>{item.machinesOnline}</td><td>{item.machinesOffline}</td><td>{item.presentToday === null ? '—' : formatCount(item.presentToday)}</td><td>{item.absentToday === null ? '—' : formatCount(item.absentToday)}</td></tr>)}</tbody></table></div>}</div><div className="border-t border-border p-5"><h3 className="font-bold">Recent attendance records</h3>{data.recent.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No attendance records are available.</p> : <div className="mt-3 overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>EMPLOYEE</th><th>DATE</th><th>CHECK IN</th><th>CHECK OUT</th><th>CHECK-IN METHOD</th><th>CHECK-OUT METHOD</th></tr></thead><tbody>{data.recent.map((raw) => { const item = mapAttendance(raw, timeZone); return <tr key={item.id}><td>{item.employeeName} · {item.employeeId || '—'}</td><td>{item.date}</td><td>{item.checkIn}</td><td>{item.checkOut}</td><td className="capitalize">{item.checkInMethod}</td><td className="capitalize">{item.checkOutMethod}</td></tr>; })}</tbody></table></div>}</div></>}
    <p className="border-t border-border px-5 py-4 text-xs text-muted-foreground">Payroll totals and other workflow metrics are omitted unless their company rules or live workflows are configured.</p>
  </section></div>;
}

export function AuditTrail() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setEvents((await auditApi.list()).items); }
    catch (cause) { setError(explain(cause)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load, retry]);
  return <section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><h2 className="font-bold">Security and business audit trail</h2><p className="mt-1 text-sm text-muted-foreground">Admin-only events from persisted HRMS operations.</p></header>{error && <div role="alert" className="m-5 bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button size="sm" variant="outline" className="ml-3" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}{loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading audit events…</p> : events.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No audit events have been recorded.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>TIME</th><th>ACTOR</th><th>ACTION</th><th>SUBJECT</th><th>RESULT</th></tr></thead><tbody>{events.map((event) => <tr key={event._id}><td>{new Date(event.createdAt).toLocaleString()}</td><td>{event.actor?.name ?? 'System'}</td><td>{event.action}</td><td>{event.subject?.name ?? event.entityId ?? event.entityType}</td><td>{event.outcome}</td></tr>)}</tbody></table></div>}</section>;
}
