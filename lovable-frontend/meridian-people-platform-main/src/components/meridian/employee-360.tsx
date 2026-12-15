import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { employeeApi, locationApi, setupApi, type Employee360Record, type EmployeeSetupReadiness } from '@/lib/api';

type Props = { onNavigate: (page: string) => void };
const RELATED_PAGES: ReadonlyArray<readonly [page: string, label: string]> = [
  ['attendance', 'Attendance'],
  ['leave', 'Leave'],
  ['payroll', 'Payroll'],
  ['shifts', 'Shifts'],
  ['devices', 'Machine mappings'],
  ['locations', 'Locations'],
];
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Unable to load employee management data.';

export function EmployeeSetupReadinessPanel({ onNavigate }: Props) {
  const [data, setData] = useState<EmployeeSetupReadiness | null>(null);
  const [locations, setLocations] = useState<Array<{ _id: string; name: string }>>([]);
  const [location, setLocation] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([locationApi.list(), setupApi.employeeReadiness(location ? { location } : {})])
      .then(([locationResult, readiness]) => {
        if (!active) return;
        setLocations(locationResult.items);
        setData(readiness);
        setError('');
      })
      .catch((cause: unknown) => { if (active) setError(errorText(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [location, retry]);

  return <section className="mb-5 rounded-md border border-border bg-card">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
      <div><h2 className="font-bold">Employees needing setup</h2><p className="mt-1 text-sm text-muted-foreground">Checklist counts are based on current employee records and active configuration.</p></div>
      <label className="grid gap-1 text-sm font-semibold">Location<select aria-label="Filter setup by location" className="meridian-input" value={location} onChange={(event) => setLocation(event.target.value)}><option value="">All locations</option>{locations.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
    </header>
    {error && <p role="alert" className="p-5 text-sm text-meridian-red">{error}<Button size="sm" variant="outline" className="ml-2" onClick={() => setRetry((current) => current + 1)}>Retry</Button></p>}
    {loading ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading setup status…</p> : data && <>
      <div className="grid gap-3 border-b border-border p-5 sm:grid-cols-3">
        <p className="rounded-sm bg-muted/40 p-3 text-sm">Employees checked <strong className="ml-2">{data.employeeCount}</strong></p>
        <p className="rounded-sm bg-meridian-amber/10 p-3 text-sm">Need setup <strong className="ml-2">{data.needsSetupCount}</strong></p>
        <p className="rounded-sm bg-muted/40 p-3 text-sm">Setup checks missing <strong className="ml-2">{Object.values(data.counts).reduce((sum, item) => sum + item.missing, 0)}</strong></p>
      </div>
      {data.items.length === 0 ? <p className="p-5 text-sm text-muted-foreground">No employees need setup for this filter.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>LOCATION</th><th>MISSING ITEMS · FIX</th></tr></thead><tbody>{data.items.map(({ employee, checks }) => <tr key={employee._id}><td><p className="font-semibold">{employee.name}</p><p className="text-xs text-muted-foreground">{employee.employeeId || 'No employee code'}</p></td><td>{employee.department || '—'}</td><td>{typeof employee.primaryWorkLocation === 'object' ? employee.primaryWorkLocation?.name || 'Not assigned' : 'Not assigned'}</td><td><div className="flex flex-wrap gap-2">{checks.filter((check) => !check.complete).map((check) => <Button key={check.key} size="sm" variant="outline" onClick={() => onNavigate(check.page)}>{check.label}</Button>)}</div></td></tr>)}</tbody></table></div>}
    </>}
  </section>;
}

export function Employee360Profile({ employeeId, onNavigate, onBack }: Props & { employeeId: string; onBack: () => void }) {
  const [data, setData] = useState<Employee360Record | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const month = new Date().toISOString().slice(0, 7);
  useEffect(() => {
    let active = true;
    setLoading(true);
    employeeApi.profile360(employeeId, month)
      .then((result) => { if (active) setData(result); })
      .catch((cause: unknown) => { if (active) setError(errorText(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [employeeId, month]);

  if (loading) return <section role="status" className="rounded-md border border-border bg-card p-8 text-center">Loading employee profile…</section>;
  if (error) return <section role="alert" className="rounded-md border border-border bg-card p-5 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={onBack}>Back to employees</Button></section>;
  if (!data) return null;

  const profileLocation = data.employee.primaryWorkLocation;
  const locationName = typeof profileLocation === 'string' ? profileLocation : profileLocation?.name || 'Not assigned';
  return <div className="space-y-5">
    <Button type="button" variant="outline" onClick={onBack}>Back to employees</Button>
    <section className="rounded-md border border-border bg-card">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5"><div><p className="text-xs font-bold uppercase tracking-wide text-meridian-blue">Employee 360</p><h2 className="mt-1 text-xl font-bold">{data.employee.name}</h2><p className="mt-1 text-sm text-muted-foreground">{data.employee.employeeId || 'No employee code'} · {data.employee.department || 'No department'} · {data.employee.designation || 'No designation'}</p></div><span className="rounded-sm bg-muted px-3 py-2 text-sm">{data.employee.isActive ? 'Active' : 'Inactive'}</span></header>
      <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <p className="text-sm">Work location<strong className="mt-1 block">{locationName}</strong>{typeof profileLocation === 'object' && profileLocation && !profileLocation.isActive && <span className="text-xs text-meridian-red">Inactive</span>}</p>
        <p className="text-sm">Current shift<strong className="mt-1 block">{data.shift?.name || 'Not assigned'}</strong></p>
        <p className="text-sm">Attendance mode<strong className="mt-1 block">{data.attendanceMode.replaceAll('_', ' ')}</strong></p>
        <p className="text-sm">Last machine punch<strong className="mt-1 block">{data.lastMachinePunch ? new Date(data.lastMachinePunch.deviceTime).toLocaleString() : 'No machine punch received'}</strong></p>
      </div>
    </section>
    <section className="grid gap-3 sm:grid-cols-4">
      <article className="rounded-md border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Attendance days · {data.month}</p><strong className="mt-2 block text-2xl">{data.attendanceSummary.days}</strong><p className="text-xs text-muted-foreground">{data.attendanceSummary.present} present · {data.attendanceSummary.absent} absent</p></article>
      <article className="rounded-md border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Hours recorded</p><strong className="mt-2 block text-2xl">{data.attendanceSummary.hours}</strong></article>
      <article className="rounded-md border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Salary structure</p><strong className="mt-2 block text-base">{data.salaryStructure ? `Active from ${data.salaryStructure.effectiveFrom.slice(0, 10)}` : 'Missing'}</strong></article>
      <article className="rounded-md border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Latest payroll</p><strong className="mt-2 block text-base">{data.latestPayroll ? `${data.latestPayroll.month} · ${data.latestPayroll.status}` : 'No payroll record'}</strong></article>
    </section>
    <section className="grid gap-5 lg:grid-cols-2">
      <article className="rounded-md border border-border bg-card"><header className="border-b border-border p-4"><h3 className="font-bold">Machine mappings</h3></header>{data.machineMappings.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No active machine mapping.</p> : data.machineMappings.map((mapping) => <div key={mapping._id} className="border-b border-border p-4 text-sm"><p className="font-semibold">{mapping.machine?.name || 'Machine'} · {mapping.machine?.serialNumber || ''}</p><p className="mt-1 text-muted-foreground">Device user ID {mapping.deviceUserId}{mapping.cardNumber ? ` · Card ${mapping.cardNumber}` : ''}</p></div>)}</article>
      <article className="rounded-md border border-border bg-card"><header className="border-b border-border p-4"><h3 className="font-bold">Leave balances</h3></header>{data.leaveBalances.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No leave types are configured.</p> : data.leaveBalances.map((balance) => <p key={balance.leaveTypeCode} className="flex justify-between border-b border-border p-4 text-sm"><span>{balance.name}</span><strong>{balance.balanceDays === null ? 'Not tracked' : `${balance.balanceDays} days`}</strong></p>)}</article>
    </section>
    <section className="rounded-md border border-border bg-card"><header className="border-b border-border p-4"><h3 className="font-bold">Setup checklist</h3></header><div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">{data.setup.map((check) => <div key={check.key} className="flex items-center justify-between gap-2 rounded-sm border border-border p-3 text-sm"><span>{check.complete ? 'Ready' : 'Needs setup'} · {check.label}</span>{!check.complete && <Button size="sm" variant="outline" onClick={() => onNavigate(check.page)}>Fix</Button>}</div>)}</div></section>
    <section className="flex flex-wrap gap-2 rounded-md border border-border bg-card p-4"><span className="self-center text-sm font-semibold">Related records:</span>{RELATED_PAGES.map(([page, label]) => <Button key={page} size="sm" variant="outline" onClick={() => onNavigate(page)}>{label}</Button>)}</section>
  </div>;
}
