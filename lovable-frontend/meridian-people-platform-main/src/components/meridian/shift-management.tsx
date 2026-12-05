import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { employeeApi, shiftApi, type ApiUser, type BackendEmployee, type ShiftAssignmentRecord, type WorkShiftRecord } from '@/lib/api';

const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const explain = (error: unknown) => error instanceof Error ? error.message : 'Schedule operation failed.';

export function ShiftManagement({ role }: { role: ApiUser['role'] }) {
  const employeeMode = role === 'employee';
  const [shifts, setShifts] = useState<WorkShiftRecord[]>([]);
  const [assignments, setAssignments] = useState<ShiftAssignmentRecord[]>([]);
  const [employees, setEmployees] = useState<BackendEmployee[]>([]);
  const [form, setForm] = useState({ name: '', startTime: '', endTime: '', endsNextDay: false, breakMinutes: '', gracePeriodMinutes: '', workDays: [1, 2, 3, 4, 5] as number[] });
  const [assignment, setAssignment] = useState({ employeeId: '', shiftId: '', effectiveFrom: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      if (employeeMode) setAssignments((await shiftApi.myAssignments()).items);
      else {
        const [shiftResult, assignmentResult, firstEmployees] = await Promise.all([shiftApi.list(), shiftApi.assignments(), employeeApi.list({ page: 1, limit: 100 })]);
        const pages = await Promise.all(Array.from({ length: Math.max(0, firstEmployees.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: 100 })));
        setShifts(shiftResult.items); setAssignments(assignmentResult.items); setEmployees([firstEmployees, ...pages].flatMap((result) => result.items).filter((item) => item.role === 'employee' && item.isActive));
      }
    } catch (cause) { setError(explain(cause)); }
    finally { setLoading(false); }
  }, [employeeMode]);
  useEffect(() => { void load(); }, [load, retry]);
  async function saveShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await shiftApi.create({ ...form, breakMinutes: Number(form.breakMinutes), gracePeriodMinutes: Number(form.gracePeriodMinutes) });
      setNotice('Shift schedule saved. Existing records retain their assigned schedule version.');
      setForm({ name: '', startTime: '', endTime: '', endsNextDay: false, breakMinutes: '', gracePeriodMinutes: '', workDays: [1, 2, 3, 4, 5] }); await load();
    } catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function assignShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await shiftApi.assign(assignment); setNotice('Shift assignment saved. Any active assignment is ended on the prior calendar day.'); setAssignment({ employeeId: '', shiftId: '', effectiveFrom: '' }); await load(); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  async function deactivate(id: string) {
    if (!window.confirm('Deactivate this shift definition? Historical assignments are retained.')) return;
    setBusy(true); setError('');
    try { await shiftApi.deactivate(id); setNotice('Shift deactivated.'); await load(); }
    catch (cause) { setError(explain(cause)); }
    finally { setBusy(false); }
  }
  const activeShifts = shifts.filter((item) => item.isActive);
  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}{notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    {!employeeMode && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Shift definitions</h2><p className="mt-1 text-sm text-muted-foreground">Configure the exact local work schedule, overnight transition, break duration, weekday set and grace period.</p>{role === 'admin' || role === 'hr' ? <form onSubmit={(event) => void saveShift(event)} className="mt-4 grid gap-3 sm:grid-cols-4"><label className="grid gap-1 text-xs font-bold">Name<Input required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label className="grid gap-1 text-xs font-bold">Start<Input required type="time" value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} /></label><label className="grid gap-1 text-xs font-bold">End<Input required type="time" value={form.endTime} onChange={(event) => setForm({ ...form, endTime: event.target.value })} /></label><label className="grid gap-1 text-xs font-bold">Break minutes<Input required type="number" min="0" max="600" value={form.breakMinutes} onChange={(event) => setForm({ ...form, breakMinutes: event.target.value })} /></label><label className="grid gap-1 text-xs font-bold">Grace minutes<Input required type="number" min="0" max="240" value={form.gracePeriodMinutes} onChange={(event) => setForm({ ...form, gracePeriodMinutes: event.target.value })} /></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.endsNextDay} onChange={(event) => setForm({ ...form, endsNextDay: event.target.checked })} />Ends next day</label><fieldset className="sm:col-span-2"><legend className="text-xs font-bold">Work days</legend><div className="mt-2 flex flex-wrap gap-2">{week.map((day, index) => <label key={day} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={form.workDays.includes(index)} onChange={(event) => setForm({ ...form, workDays: event.target.checked ? [...form.workDays, index] : form.workDays.filter((item) => item !== index) })} />{day}</label>)}</div></fieldset><div className="flex items-end"><Button disabled={busy}>Create shift</Button></div></form> : null}</section>}
    {!employeeMode && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Assign employees</h2><form onSubmit={(event) => void assignShift(event)} className="mt-4 grid gap-3 sm:grid-cols-4"><label className="grid gap-1 text-xs font-bold">Employee<select required className="meridian-input" value={assignment.employeeId} onChange={(event) => setAssignment({ ...assignment, employeeId: event.target.value })}><option value="">Select employee</option>{employees.map((item) => item.employeeId && <option key={item._id} value={item.employeeId}>{item.name} · {item.employeeId}</option>)}</select></label><label className="grid gap-1 text-xs font-bold">Shift<select required className="meridian-input" value={assignment.shiftId} onChange={(event) => setAssignment({ ...assignment, shiftId: event.target.value })}><option value="">Select shift</option>{activeShifts.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label><label className="grid gap-1 text-xs font-bold">Effective from<Input required type="date" value={assignment.effectiveFrom} onChange={(event) => setAssignment({ ...assignment, effectiveFrom: event.target.value })} /></label><div className="flex items-end"><Button disabled={busy || activeShifts.length === 0}>Assign shift</Button></div></form></section>}
    <section className="rounded-md border border-border bg-card"><header className="border-b border-border p-5"><h2 className="font-bold">{employeeMode ? 'My shift assignments' : 'Shift assignments'}</h2></header>{loading ? <p role="status" className="p-8 text-center">Loading schedules…</p> : assignments.length === 0 && activeShifts.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No shift definitions or assignments exist.</p> : <><div className="divide-y divide-border">{assignments.map((item) => { const person = typeof item.employee === 'string' ? '' : `${item.employee.name} · ${item.employee.employeeId ?? ''}`; const shift = item.shift; return <article key={item._id} className="flex flex-wrap items-center gap-3 p-5"><div className="min-w-[200px] flex-1"><p className="font-bold">{person || shift.name}</p><p className="mt-1 text-sm text-muted-foreground">{shift.name} · {shift.startTime}–{shift.endTime}{shift.endsNextDay ? ' next day' : ''} · break {shift.breakMinutes}m · grace {shift.gracePeriodMinutes}m</p><p className="mt-1 text-xs text-muted-foreground">{week.filter((_, index) => shift.workDays.includes(index)).join(', ')} · {item.effectiveFrom}{item.effectiveTo ? ` to ${item.effectiveTo}` : ' · current'}</p></div></article>; })}</div>{!employeeMode && <div className="border-t border-border p-5"><h3 className="font-bold">Defined shifts</h3>{shifts.filter((item) => item.isActive).map((item) => <div key={item._id} className="flex items-center gap-3 border-b border-border py-3"><span className="flex-1">{item.name} · {item.startTime}–{item.endTime}{item.endsNextDay ? ' next day' : ''}</span><Button size="sm" variant="outline" disabled={busy} onClick={() => void deactivate(item._id)}>Deactivate</Button></div>)}</div>}</>}</section>
  </div>;
}
