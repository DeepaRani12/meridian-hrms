import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Circle, RefreshCw } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { locationApi, setupApi, type AttendancePolicy, type SetupStatusItem } from '@/lib/api';

const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const explain = (cause: unknown) => cause instanceof Error ? cause.message : 'Could not load company setup.';

export function CompanySettings() {
  const [policy, setPolicy] = useState<AttendancePolicy | null>(null);
  const [items, setItems] = useState<SetupStatusItem[]>([]);
  const [form, setForm] = useState({ timeZone: DEFAULT_TIME_ZONE, attendanceMode: 'office_only' as 'office_only' | 'office_or_approved_outdoor', maxLocationAccuracyMeters: '100', gracePeriodMinutes: '10', standardDailyHours: '8' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [{ policy: current }, status] = await Promise.all([locationApi.policy(), setupApi.status()]);
      setPolicy(current);
      setItems(status.items);
      setForm({
        timeZone: current.timeZone || DEFAULT_TIME_ZONE,
        attendanceMode: current.attendanceMode || 'office_only',
        maxLocationAccuracyMeters: String(current.maxLocationAccuracyMeters ?? 100),
        gracePeriodMinutes: String(current.gracePeriodMinutes ?? 10),
        standardDailyHours: String(current.standardDailyHours ?? 8),
      });
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await locationApi.updatePolicy({
        timeZone: form.timeZone.trim(),
        attendanceMode: form.attendanceMode,
        maxLocationAccuracyMeters: Number(form.maxLocationAccuracyMeters),
        gracePeriodMinutes: Number(form.gracePeriodMinutes),
        standardDailyHours: Number(form.standardDailyHours),
      });
      setNotice('Attendance policy saved.');
      await load();
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-5">
    {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => void load()}>Retry</Button></p>}
    {notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    <section className="rounded-md border border-border bg-card">
      <header className="border-b border-border px-5 py-4">
        <h2 className="font-bold">Company attendance policy</h2>
        <p className="mt-1 text-sm text-muted-foreground">Save the company rules before HR and employees can record attendance.</p>
      </header>
      {loading ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading attendance settings…</p> : <form onSubmit={(event) => void savePolicy(event)} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-2 text-sm font-bold">Company timezone<Input required maxLength={100} value={form.timeZone} onChange={(event) => setForm({ ...form, timeZone: event.target.value })} placeholder={DEFAULT_TIME_ZONE} /></label>
        <label className="grid gap-2 text-sm font-bold">Attendance location rule<select className="meridian-input" required value={form.attendanceMode} onChange={(event) => setForm({ ...form, attendanceMode: event.target.value as typeof form.attendanceMode })}><option value="office_only">Active office locations only</option><option value="office_or_approved_outdoor">Office or approved outdoor assignment</option></select></label>
        <label className="grid gap-2 text-sm font-bold">Maximum GPS accuracy (metres)<Input required type="number" min="10" max="1000" value={form.maxLocationAccuracyMeters} onChange={(event) => setForm({ ...form, maxLocationAccuracyMeters: event.target.value })} /></label>
        <label className="grid gap-2 text-sm font-bold">Arrival grace period (minutes)<Input required type="number" min="0" max="240" value={form.gracePeriodMinutes} onChange={(event) => setForm({ ...form, gracePeriodMinutes: event.target.value })} /></label>
        <label className="grid gap-2 text-sm font-bold">Standard daily hours<Input required type="number" min="1" max="24" step="0.25" value={form.standardDailyHours} onChange={(event) => setForm({ ...form, standardDailyHours: event.target.value })} /></label>
        <div className="flex items-end"><Button disabled={busy}>{busy ? 'Saving…' : policy?.isConfigured ? 'Update attendance policy' : 'Save attendance policy'}</Button></div>
      </form>}
      <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Timezone default: {DEFAULT_TIME_ZONE}. Saving requires at least one active office location. <Link to="/workspace/$role/$page" params={{ role: 'admin', page: 'locations' }} className="font-bold underline">Manage work locations</Link>.</p>
    </section>
    <section className="rounded-md border border-border bg-card">
      <header className="flex items-center justify-between border-b border-border px-5 py-4"><div><h2 className="font-bold">Setup status</h2><p className="mt-1 text-sm text-muted-foreground">A checklist based on saved settings and active assignments.</p></div><Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}><RefreshCw className="size-4" />Refresh</Button></header>
      {loading ? <p role="status" className="p-5 text-sm text-muted-foreground">Checking company setup…</p> : <ul className="divide-y divide-border">{items.map((item) => <li key={item.key} className="flex flex-wrap items-start gap-3 p-4"><span className={`mt-0.5 ${item.complete ? 'text-meridian-green' : 'text-meridian-amber'}`}>{item.complete ? <Check className="size-5" /> : <Circle className="size-5" />}</span><div className="min-w-0 flex-1"><p className="font-semibold">{item.label}</p><p className="mt-1 text-sm text-muted-foreground">{item.detail}</p></div>{!item.complete && <Link to="/workspace/$role/$page" params={{ role: 'admin', page: item.page }} className="text-sm font-bold text-meridian-blue underline">Open</Link>}</li>)}</ul>}
    </section>
  </div>;
}
