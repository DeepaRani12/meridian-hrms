import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { workforceApi, type ApiUser, type LeaveRequestRecord, type LeaveType, type OvertimeRequestRecord } from '@/lib/api';

const explain = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';
type Page = 'leave' | 'overtime';

export function WorkforceOperations({ role, page, userId }: { role: ApiUser['role']; page: Page; userId?: string }) {
  const management = role === 'admin' || role === 'hr';
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [policyConfigured, setPolicyConfigured] = useState(false);
  const [leaveItems, setLeaveItems] = useState<LeaveRequestRecord[]>([]);
  const [overtimeItems, setOvertimeItems] = useState<OvertimeRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typePaid, setTypePaid] = useState(true);
  const [leaveForm, setLeaveForm] = useState({ leaveTypeCode: '', startDate: '', endDate: '', reason: '' });
  const [overtimeForm, setOvertimeForm] = useState({ date: '', hours: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      if (page === 'leave') {
        const [policy, requests] = await Promise.all([workforceApi.leavePolicy(), management ? workforceApi.leaveRequests() : workforceApi.myLeave()]);
        setPolicyConfigured(policy.policy.isConfigured); setLeaveTypes(policy.policy.leaveTypes); setLeaveItems(requests.items);
      } else {
        setOvertimeItems((management ? await workforceApi.overtimeRequests() : await workforceApi.myOvertime()).items);
      }
    } catch (cause) { setError(explain(cause)); }
    finally { setLoading(false); }
  }, [management, page]);
  useEffect(() => { void load(); }, [load, retry]);

  async function saveLeavePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { const result = await workforceApi.updateLeavePolicy([...leaveTypes, { code: typeCode, name: typeName, isPaid: typePaid, annualEntitlementDays: null, monthlyAccrualDays: 0, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: null, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: typePaid, isStatutory: false, isConfigurable: true, isActive: true }]); setLeaveTypes(result.policy.leaveTypes); setPolicyConfigured(true); setTypeCode(''); setTypeName(''); setNotice('Leave types saved. Leave balances and accrual remain unconfigured.'); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await workforceApi.requestLeave(leaveForm); setNotice('Leave request submitted for review.'); setLeaveForm({ leaveTypeCode: '', startDate: '', endDate: '', reason: '' }); await load(); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function submitOvertime(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await workforceApi.requestOvertime({ date: overtimeForm.date, hours: Number(overtimeForm.hours), reason: overtimeForm.reason }); setNotice('Overtime request submitted for approval.'); setOvertimeForm({ date: '', hours: '', reason: '' }); await load(); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function decide(id: string, decision: 'approve' | 'reject') {
    setBusy(true); setError(''); setNotice('');
    try { if (page === 'leave') await workforceApi.decideLeave(id, decision); else await workforceApi.decideOvertime(id, decision); setNotice(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`); await load(); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
    {notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    {page === 'leave' && management && role === 'admin' && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Company leave types</h2><p className="mt-1 text-sm text-muted-foreground">Configure permitted leave categories and paid status. Annual balance accrual and holiday calendars are not implemented.</p>{leaveTypes.length > 0 && <ul className="my-3 list-inside list-disc text-sm">{leaveTypes.map((item) => <li key={item.code}>{item.name} · {item.isPaid ? 'paid' : 'unpaid'}</li>)}</ul>}<form onSubmit={(event) => void saveLeavePolicy(event)} className="mt-4 grid gap-3 sm:grid-cols-4"><label className="grid gap-1 text-xs font-bold">Code<Input required pattern="[a-z0-9_-]{2,40}" value={typeCode} onChange={(event) => setTypeCode(event.target.value)} /></label><label className="grid gap-1 text-xs font-bold">Name<Input required minLength={2} value={typeName} onChange={(event) => setTypeName(event.target.value)} /></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={typePaid} onChange={(event) => setTypePaid(event.target.checked)} />Paid leave</label><div className="flex items-end"><Button disabled={busy}>Add leave type</Button></div></form></section>}
    {!loading && page === 'leave' && !policyConfigured && <p className="rounded-md border border-meridian-amber/30 bg-meridian-amber/10 p-4 text-sm">Leave requests are blocked until an Admin configures the leave types.</p>}
    {!loading && page === 'leave' && !management && policyConfigured && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Request leave</h2><form onSubmit={(event) => void submitLeave(event)} className="mt-4 grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Leave type<select className="meridian-input" required value={leaveForm.leaveTypeCode} onChange={(event) => setLeaveForm({ ...leaveForm, leaveTypeCode: event.target.value })}><option value="">Select type</option>{leaveTypes.map((type) => <option key={type.code} value={type.code}>{type.name} · {type.isPaid ? 'paid' : 'unpaid'}</option>)}</select></label><label className="grid gap-2 text-sm font-bold">Start date<Input required type="date" value={leaveForm.startDate} onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">End date<Input required type="date" value={leaveForm.endDate} onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Reason<textarea required minLength={8} maxLength={1000} className="meridian-input min-h-20" value={leaveForm.reason} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} /></label><div><Button disabled={busy}>Submit leave request</Button></div></form></section>}
    {page === 'overtime' && role !== 'admin' && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Request overtime</h2><p className="mt-1 text-sm text-muted-foreground">{role === 'hr' ? 'HR overtime requests are reviewed by Admin.' : 'Overtime requests are reviewed by HR or Admin.'} Requests require a configured company overtime policy.</p><form onSubmit={(event) => void submitOvertime(event)} className="mt-4 grid gap-3 sm:grid-cols-3"><label className="grid gap-2 text-sm font-bold">Date<Input required type="date" value={overtimeForm.date} onChange={(event) => setOvertimeForm({ ...overtimeForm, date: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Hours<Input required type="number" min="0.25" max="24" step="0.25" value={overtimeForm.hours} onChange={(event) => setOvertimeForm({ ...overtimeForm, hours: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold sm:col-span-3">Reason<textarea required minLength={8} maxLength={1000} className="meridian-input min-h-20" value={overtimeForm.reason} onChange={(event) => setOvertimeForm({ ...overtimeForm, reason: event.target.value })} /></label><div><Button disabled={busy}>Submit overtime request</Button></div></form></section>}
    <section className="rounded-md border border-border bg-card"><header className="border-b border-border p-5"><h2 className="font-bold">{page === 'leave' ? management ? 'Leave requests' : 'My leave requests' : management ? 'Overtime requests' : 'My overtime requests'}</h2>{page === 'leave' && <p className="mt-1 text-xs text-muted-foreground">At most 1,000 requests are returned for management and 200 for an employee.</p>}</header>{loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading requests…</p> : page === 'leave' ? leaveItems.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No leave requests found.</p> : <div className="divide-y divide-border">{leaveItems.map((item) => { const name = typeof item.employee === 'string' ? '' : `${item.employee.name} · ${item.employee.employeeId ?? ''}`; return <article key={item._id} className="flex flex-wrap items-start gap-3 p-5"><div className="min-w-[180px] flex-1"><p className="font-bold">{name || item.leaveTypeCode}<span className="font-normal text-muted-foreground"> · {item.startDate} – {item.endDate}</span></p><p className="mt-1 text-sm text-muted-foreground">{item.reason}</p></div><span className="rounded-sm bg-muted px-2 py-1 text-xs font-bold capitalize">{item.status}</span>{management && item.status === 'pending' && <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(item._id, 'reject')}>Reject</Button><Button size="sm" disabled={busy} onClick={() => void decide(item._id, 'approve')}>Approve</Button></div>}</article>; })}</div> : overtimeItems.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No overtime requests found.</p> : <div className="divide-y divide-border">{overtimeItems.map((item) => { const name = typeof item.employee === 'string' ? '' : `${item.employee.name} · ${item.employee.employeeId ?? ''}`; const mine = String(typeof item.employee === 'string' ? item.employee : item.employee._id) === String(userId); return <article key={item._id} className="flex flex-wrap items-start gap-3 p-5"><div className="min-w-[180px] flex-1"><p className="font-bold">{name || item.date}<span className="font-normal text-muted-foreground"> · {item.date} · {item.hours}h</span></p><p className="mt-1 text-sm text-muted-foreground">{item.reason}</p></div><span className="rounded-sm bg-muted px-2 py-1 text-xs font-bold capitalize">{item.status}</span>{management && !(role === 'hr' && mine) && item.status === 'pending' && <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(item._id, 'reject')}>Reject</Button><Button size="sm" disabled={busy} onClick={() => void decide(item._id, 'approve')}>Approve</Button></div>}</article>; })}</div>}</section>
  </div>;
}
