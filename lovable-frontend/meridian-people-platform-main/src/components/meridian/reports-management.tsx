import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { locationApi, reportApi, type ApiUser, type AttendanceReportDay, type AttendanceReportRow, type AttendanceSource } from '@/lib/api';

const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;
const csv = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;

function groupTrend(items: AttendanceReportDay[], groupBy: 'day' | 'week' | 'month' | 'year') {
  const grouped = new Map<string, { date: string; present: number; scheduled: number }>();
  for (const item of items) {
    let key = item.date;
    if (groupBy === 'month') key = item.date.slice(0, 7);
    if (groupBy === 'year') key = item.date.slice(0, 4);
    if (groupBy === 'week') {
      const date = new Date(`${item.date}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      key = date.toISOString().slice(0, 10);
    }
    const point = grouped.get(key) || { date: key, present: 0, scheduled: 0 };
    point.present += item.present;
    point.scheduled += item.scheduledDays;
    grouped.set(key, point);
  }
  return [...grouped.values()].map((item) => ({
    date: item.date,
    attendancePercent: item.scheduled ? Math.round(item.present / item.scheduled * 10000) / 100 : 0,
  }));
}

export function ReportsManagement({ role }: { role: Extract<ApiUser['role'], 'admin' | 'hr'> }) {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [department, setDepartment] = useState('');
  const [location, setLocation] = useState('');
  const [source, setSource] = useState<'' | AttendanceSource>('');
  const [locations, setLocations] = useState<Array<{ _id: string; name: string; isActive: boolean }>>([]);
  const [rows, setRows] = useState<AttendanceReportRow[]>([]);
  const [daily, setDaily] = useState<AttendanceReportDay[]>([]);
  const [employeeDaily, setEmployeeDaily] = useState<AttendanceReportDay[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [groupBy, setGroupBy] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [departments, setDepartments] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const result = await reportApi.attendance(from, to, department || undefined, undefined, { ...(source ? { source } : {}), ...(location ? { location } : {}) });
      setRows(result.rows);
      setDaily(result.daily);
      setDepartments(result.departments);
      const firstEmployee = result.rows[0]?.employeeId || '';
      setSelectedEmployee(firstEmployee);
      if (firstEmployee) {
        const trend = await reportApi.attendance(from, to, department || undefined, firstEmployee, { ...(source ? { source } : {}), ...(location ? { location } : {}) });
        setEmployeeDaily(trend.employeeDaily[0]?.daily || []);
      } else {
        setEmployeeDaily([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Report could not be loaded.');
    } finally {
      setBusy(false);
    }
  }, [from, to, department, location, source]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    locationApi.list().then(({ items }) => { if (active) setLocations(items); }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Locations could not be loaded.'); });
    return () => { active = false; };
  }, []);

  async function selectEmployee(employeeId: string) {
    setSelectedEmployee(employeeId);
    if (!employeeId) {
      setEmployeeDaily([]);
      return;
    }
    try {
      const result = await reportApi.attendance(from, to, department || undefined, employeeId, { ...(source ? { source } : {}), ...(location ? { location } : {}) });
      setEmployeeDaily(result.employeeDaily[0]?.daily || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Employee trend could not be loaded.');
    }
  }

  const totals = useMemo(() => rows.reduce((sum, row) => ({
    present: sum.present + row.present,
    absent: sum.absent + row.absent,
    late: sum.late + row.late,
    leave: sum.leave + row.leave,
    overtimeHours: sum.overtimeHours + row.overtimeHours,
    scheduled: sum.scheduled + row.scheduledDays,
  }), { present: 0, absent: 0, late: 0, leave: 0, overtimeHours: 0, scheduled: 0 }), [rows]);
  const percent = totals.scheduled ? Math.round(totals.present / totals.scheduled * 10000) / 100 : 0;
  const trend = useMemo(() => groupTrend(daily, groupBy), [daily, groupBy]);
  const selectedTrend = useMemo(() => groupTrend(employeeDaily, groupBy), [employeeDaily, groupBy]);

  function exportCsv() {
    const heading = ['Employee', 'Employee ID', 'Role', 'Department', 'Present days', 'Absent days', 'Late arrivals', 'Leave days', 'Approved overtime hours', 'Attendance %', 'Scheduled days', 'Other-location machine punches'];
    const data = rows.map((row) => [row.name, row.employeeCode, row.role, row.department, row.present, row.absent, row.late, row.leave, row.overtimeHours, row.attendancePercent, row.scheduledDays, row.otherLocationPunches || 0]);
    const contents = [heading, ...data].map((line) => line.map(csv).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-report-${from}-${to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const chart = (points: ReturnType<typeof groupTrend>, label: string) => {
    const firstDate = points[0]?.date;
    const lastDate = points[points.length - 1]?.date;
    return <div className="overflow-x-auto">
    <div className="flex h-48 min-w-max items-end gap-1 border-b border-border px-1" role="img" aria-label={`${label} attendance percentage`}>
      {points.map((point) => <div key={point.date} className="flex h-full w-8 flex-col justify-end" title={`${point.date}: ${point.attendancePercent}%`}>
        <div className="w-full rounded-t-sm bg-meridian-blue" style={{ height: `${Math.max(point.attendancePercent ? 2 : 0, Math.min(100, point.attendancePercent))}%` }} />
      </div>)}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">{firstDate && lastDate ? `${firstDate} – ${lastDate}` : 'No scheduled attendance in this range'}</p>
  </div>;
  };

  return <div className="space-y-5">
    {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => void load()}>Retry</Button></p>}
    <section className="grid gap-3 rounded-md border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-6">
      <label className="grid gap-2 text-sm font-semibold">From<Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="grid gap-2 text-sm font-semibold">To<Input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label className="grid gap-2 text-sm font-semibold">Department<select className="meridian-input" value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">All departments</option>{departments.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="grid gap-2 text-sm font-semibold">Location<select aria-label="Report location" className="meridian-input" value={location} onChange={(event) => setLocation(event.target.value)}><option value="">All locations</option>{locations.map((item) => <option key={item._id} value={item._id}>{item.name}{item.isActive ? '' : ' · inactive'}</option>)}</select></label>
      <label className="grid gap-2 text-sm font-semibold">Source<select aria-label="Report source" className="meridian-input" value={source} onChange={(event) => setSource(event.target.value as '' | AttendanceSource)}><option value="">All sources</option><option value="machine">Machine</option><option value="face">Face</option><option value="phone">Phone</option><option value="manual">Manual</option></select></label>
      <div className="flex items-end gap-2"><Button disabled={busy || from > to} onClick={() => void load()}>{busy ? 'Loading…' : 'Run report'}</Button><Button variant="outline" disabled={!rows.length} onClick={exportCsv}>Export CSV</Button></div>
    </section>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {[
        ['Present days', totals.present], ['Absent days', totals.absent], ['Late arrivals', totals.late],
        ['Leave days', totals.leave], ['Overtime hours', totals.overtimeHours.toFixed(1)], ['Attendance', `${percent}%`],
      ].map(([label, value]) => <article key={String(label)} className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-xl font-bold">{value}</p></article>)}
    </section>
    <section className="rounded-md border border-border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-bold">Attendance trend</h2><p className="mt-1 text-sm text-muted-foreground">Attendance percentage excludes approved leave, weekly days off and holidays.</p></div>
        <div className="flex flex-wrap gap-2"><label className="grid gap-1 text-xs font-semibold">View<select className="meridian-input" value={groupBy} onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}><option value="week">Weekly</option><option value="month">Monthly</option><option value="year">Yearly</option><option value="day">Daily</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Employee trend<select className="meridian-input" value={selectedEmployee} onChange={(event) => void selectEmployee(event.target.value)}><option value="">Select employee</option>{rows.map((item) => <option key={item.employeeId} value={item.employeeId}>{item.name} · {item.department || 'No department'}</option>)}</select></label></div>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2"><div><h3 className="mb-2 text-sm font-semibold">Company-wide</h3>{chart(trend, `${groupBy} company`)}</div><div><h3 className="mb-2 text-sm font-semibold">Selected employee</h3>{chart(selectedTrend, `${groupBy} employee`)}</div></div>
    </section>
    <section className="overflow-hidden rounded-md border border-border bg-card">
      <header className="border-b border-border p-5"><h2 className="font-bold">{role === 'admin' ? 'People report' : 'Employee report'}</h2><p className="mt-1 text-sm text-muted-foreground">Accounts without employee profiles are excluded. Punches from another primary location are flagged.</p></header>
      <div className="overflow-x-auto"><table className="meridian-table min-w-[1080px]"><thead><tr><th>PERSON</th><th>ROLE</th><th>DEPARTMENT</th><th>PRESENT</th><th>ABSENT</th><th>LATE</th><th>LEAVE</th><th>OT HOURS</th><th>ATTENDANCE</th><th>OTHER-LOCATION PUNCHES</th></tr></thead><tbody>{rows.map((row) => <tr key={row.employeeId}><td>{row.name} · {row.employeeCode}</td><td className="capitalize">{row.role}</td><td>{row.department || '—'}</td><td>{row.present}</td><td>{row.absent}</td><td>{row.late}</td><td>{row.leave}</td><td>{row.overtimeHours.toFixed(1)}</td><td>{row.attendancePercent}%</td><td>{row.otherLocationPunches || 0}</td></tr>)}</tbody></table></div>
      {!busy && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No people match the selected range and filters.</p>}
    </section>
  </div>;
}
