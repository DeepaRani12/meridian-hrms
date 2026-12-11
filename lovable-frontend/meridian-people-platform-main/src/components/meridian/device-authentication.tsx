import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, LoaderCircle, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApiError, attendanceApi, deviceApi, locationApi, type ApiUser, type AttendancePolicy, type BackendAttendance, type DeviceCredential } from '@/lib/api';
import { authenticateDevice, registerDevice } from '@/lib/device-auth';
import { formatAttendanceTime, formatWorkingHours } from '@/lib/attendance-data';
import { AttendanceMachineManagement } from '@/components/meridian/attendance-machines';

const messageFor = (error: unknown) => error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'The device request failed.';
type CredentialAction = { kind: 'revoke' | 'lost'; item: DeviceCredential };

export function DeviceManagement({ user }: { user: ApiUser }) {
  const [devices, setDevices] = useState<DeviceCredential[]>([]);
  const [allDevices, setAllDevices] = useState<Array<DeviceCredential & { employee: (ApiUser & { _id?: string }) | null; revokedAt?: string }> | null>(null);
  const [label, setLabel] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [credentialAction, setCredentialAction] = useState<CredentialAction | null>(null);
  const [confirmationPassword, setConfirmationPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await deviceApi.list();
      setDevices(result.items);
      if (user.role === 'admin') setAllDevices((await deviceApi.listAll()).items);
    } catch (cause) { setError(messageFor(cause)); }
    finally { setLoading(false); }
  }, [user.role]);
  useEffect(() => { void load(); }, [load]);

  async function enroll(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const { options } = await deviceApi.registrationOptions(password);
      const response = await registerDevice(options);
      await deviceApi.verifyRegistration(response, label);
      setNotice('Device credential registered. Shashwat Hardware stores its public key, not biometric data.');
      setPassword(''); setLabel('');
      await load();
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  function requestRevoke(item: DeviceCredential) {
    setError(''); setNotice(''); setConfirmationPassword('');
    setCredentialAction({ kind: 'revoke', item });
  }

  function reportLost(item: DeviceCredential) {
    if (!window.confirm(`Report ${item.label} as lost and revoke its credential?`)) return;
    setError(''); setNotice(''); setConfirmationPassword('');
    setCredentialAction({ kind: 'lost', item });
  }

  async function confirmCredentialAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentialAction) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (credentialAction.kind === 'lost') await deviceApi.reportLost(credentialAction.item.id, confirmationPassword);
      else await deviceApi.revoke(credentialAction.item.id, confirmationPassword);
      setNotice(credentialAction.kind === 'lost' ? `${credentialAction.item.label} was reported lost and revoked.` : `${credentialAction.item.label} was revoked.`);
      setCredentialAction(null); setConfirmationPassword('');
      await load();
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  async function revokeEmployeeDevice(item: DeviceCredential & { employee: (ApiUser & { employeeId?: string }) | null }) {
    if (!item.employee?.employeeId || !window.confirm(`Revoke ${item.label} for ${item.employee.name}?`)) return;
    setBusy(true); setError('');
    try {
      await deviceApi.revokeEmployee(item.employee.employeeId, item.id);
      setNotice(`${item.label} was revoked.`);
      await load();
    } catch (cause) { setError(messageFor(cause)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    {(user.role === 'admin' || user.role === 'hr') && <AttendanceMachineManagement role={user.role} />}
    <section className="rounded-md border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><div className="flex items-center gap-2"><ShieldCheck className="size-5 text-meridian-blue" /><h2 className="font-bold">My login devices (phone/laptop)</h2></div><p className="mt-1 text-sm text-muted-foreground">Register a phone or laptop to verify your sign-in and attendance. Device biometrics stay on your device.</p></div>
      <form onSubmit={(event) => void enroll(event)} className="grid gap-4 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="grid gap-2 text-sm font-bold">Device name<Input required minLength={1} maxLength={80} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="My phone" /></label>
        <label className="grid gap-2 text-sm font-bold">Confirm account password<Input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <Button type="submit" disabled={busy}><KeyRound className="size-4" />{busy ? 'Registering…' : 'Register device'}</Button>
      </form>
      <p className="px-5 pb-5 text-xs text-muted-foreground">The browser may use biometrics, a device PIN, or another supported authenticator method. A WebAuthn response does not identify the modality.</p>
      {error && <p role="alert" className="mx-5 mb-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}
      {notice && <p role="status" className="mx-5 mb-5 rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
      {loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading registered devices…</p> : error && devices.length === 0 ? <div className="p-8 text-center"><p className="text-sm text-meridian-red">Could not load device authenticators.</p><Button className="mt-3" variant="outline" onClick={() => void load()}>Retry</Button></div> : devices.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No device authenticators are registered for this account.</p> : <ul className="divide-y divide-border">{devices.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-4"><Smartphone className="size-5 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="font-bold">{item.label}</p><p className="mt-1 text-xs text-muted-foreground">Registered {new Date(item.createdAt).toLocaleDateString()} · {item.deviceType === 'singleDevice' ? 'Single-device credential' : 'Multi-device credential'}{item.backedUp ? ' · backed up' : ''}{item.lastUsedAt ? ` · last used ${new Date(item.lastUsedAt).toLocaleString()}` : ' · not yet used'}</p></div><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => reportLost(item)}>Report lost</Button><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => requestRevoke(item)}><Trash2 className="size-4" />Revoke</Button></li>)}</ul>}
    </section>
    {user.role === 'admin' && <section className="rounded-md border border-border bg-card"><div className="border-b border-border px-5 py-4"><h2 className="font-bold">Company device credentials</h2><p className="mt-1 text-sm text-muted-foreground">Admin-only inventory. Revocation affects only the selected credential.</p></div>{loading ? <p className="p-6 text-sm">Loading…</p> : !allDevices?.length ? <p className="p-6 text-sm text-muted-foreground">No credentials are registered.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[720px]"><thead><tr><th>EMPLOYEE</th><th>DEVICE</th><th>TYPE</th><th>STATUS</th><th></th></tr></thead><tbody>{allDevices.map((item) => <tr key={item.id}><td>{item.employee?.name ?? 'Inactive/deleted account'} · {item.employee?.employeeId ?? '—'}</td><td>{item.label}<div className="text-xs text-muted-foreground">Registered {new Date(item.createdAt).toLocaleDateString()}{item.lastUsedAt ? ` · last used ${new Date(item.lastUsedAt).toLocaleString()}` : ''}</div></td><td>{item.deviceType}{item.backedUp ? ' · backed up' : ''}</td><td>{item.revokedAt ? 'Revoked' : 'Active'}</td><td>{!item.revokedAt && item.employee?.employeeId && <Button size="sm" variant="outline" disabled={busy} onClick={() => void revokeEmployeeDevice(item)}>Revoke</Button>}</td></tr>)}</tbody></table></div>}</section>}
    <Dialog open={credentialAction !== null} onOpenChange={(open) => { if (!open && !busy) { setCredentialAction(null); setConfirmationPassword(''); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{credentialAction?.kind === 'lost' ? 'Confirm lost device report' : 'Confirm device revocation'}</DialogTitle><DialogDescription>Enter your account password to revoke “{credentialAction?.item.label}”. This affects only this credential.</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void confirmCredentialAction(event)} className="grid gap-4">
          <label className="grid gap-2 text-sm font-bold">Account password<Input type="password" autoComplete="current-password" required value={confirmationPassword} onChange={(event) => setConfirmationPassword(event.target.value)} /></label>
          <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => { setCredentialAction(null); setConfirmationPassword(''); }}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Revoking…' : 'Confirm revocation'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

export function DeviceAttendanceAction({ onRecorded }: { onRecorded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [policy, setPolicy] = useState<AttendancePolicy | null>(null);
  const [todayRecord, setTodayRecord] = useState<BackendAttendance | null>(null);
  const [credentialCount, setCredentialCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadState = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const [{ policy: currentPolicy }, history, credentials] = await Promise.all([locationApi.policy(), attendanceApi.mine(), deviceApi.list()]);
      setPolicy(currentPolicy);
      setCredentialCount(credentials.items.length);
      const zone = currentPolicy.isConfigured && currentPolicy.timeZone ? currentPolicy.timeZone : 'UTC';
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      setTodayRecord(history.items.find((record) => record.date.slice(0, 10) === today) ?? null);
    } catch (cause) { setLoadError(messageFor(cause)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadState(); }, [loadState]);

  async function punch(expectedAction: 'check-in' | 'check-out') {
    setBusy(true); setError(''); setNotice('');
    try {
      if (!navigator.geolocation) throw new Error('This device does not provide browser location. Contact HR for an approved alternative.');
      const { challengeId, options, action, expiresAt } = await deviceApi.attendanceOptions(expectedAction);
      if (action !== expectedAction) throw new Error('Attendance state changed. Refresh and try again.');
      const response = await authenticateDevice(options);
      const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
      if (Date.now() >= Date.parse(expiresAt)) throw new Error('The attendance challenge expired. Start again.');
      await deviceApi.verifyAttendance(challengeId, response, { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy });
      setNotice(`${action === 'check-in' ? 'Check-in' : 'Check-out'} recorded by Shashwat Hardware.`);
      await loadState();
      onRecorded();
    } catch (cause) {
      if (cause instanceof GeolocationPositionError) setError(cause.code === 1 ? 'Location permission was denied. Allow location access or contact HR for an approved alternative.' : 'Could not obtain a reliable location. Move outdoors or contact HR.');
      else setError(messageFor(cause));
    } finally { setBusy(false); }
  }

  const secureContext = typeof window !== 'undefined' && window.isSecureContext;
  const locationSupported = typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
  const configured = policy?.isConfigured === true && Boolean(policy.timeZone);
  const action: 'check-in' | 'check-out' | null = !todayRecord ? 'check-in' : todayRecord.checkIn && !todayRecord.checkOut ? 'check-out' : null;
  const canPunch = !busy && !loading && !loadError && configured && credentialCount > 0 && locationSupported && secureContext && action !== null;
  return <section className="rounded-md border border-border bg-card p-5">
    <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><h2 className="font-bold">Today’s attendance</h2><p className="mt-1 text-sm text-muted-foreground">The server verifies a signed, one-use device challenge, current attendance state, configured policy and location evidence before saving. GPS can be spoofed and is not proof of physical presence.</p></div>
      <div className="flex flex-wrap gap-2"><Button disabled={!canPunch || action !== 'check-in'} onClick={() => void punch('check-in')}>{busy && action === 'check-in' ? 'Verifying…' : 'Punch In'}</Button><Button variant="outline" disabled={!canPunch || action !== 'check-out'} onClick={() => void punch('check-out')}>{busy && action === 'check-out' ? 'Verifying…' : 'Punch Out'}</Button></div>
    </div>
    {loading && <p role="status" className="mt-3 text-sm text-muted-foreground">Loading today’s attendance and policy…</p>}
    {loadError && <div role="alert" className="mt-3 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red"><p>Could not load attendance status: {loadError}</p><Button className="mt-2" size="sm" variant="outline" onClick={() => void loadState()}>Retry</Button></div>}
    {!loading && !loadError && !configured && <div role="alert" className="mt-3 rounded-sm bg-meridian-amber/10 p-3 text-sm text-meridian-amber"><p>Attendance is unavailable because the company attendance configuration is incomplete:</p><ul className="mt-1 list-disc pl-5">{(policy?.configurationIssues?.length ? policy.configurationIssues : ['The saved attendance policy is not configured. An active office location by itself does not enable attendance.']).map((issue) => <li key={issue}>{issue}</li>)}</ul><p className="mt-1">Contact an Admin to review the policy under Work locations.</p></div>}
    {!loading && !loadError && configured && credentialCount === 0 && <p className="mt-3 rounded-sm bg-meridian-amber/10 p-3 text-sm text-meridian-amber">Register a device authenticator under My devices before punching attendance.</p>}
    {!locationSupported && <p className="mt-3 text-xs text-meridian-amber">This browser does not provide location access required by the configured attendance policy.</p>}
    {!loading && !loadError && configured && todayRecord && <dl className="mt-4 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-3"><div><dt className="text-muted-foreground">Status</dt><dd className="mt-1 font-semibold">{todayRecord.checkOut ? 'Complete' : todayRecord.checkIn ? 'Checked in' : 'Not checked in'}</dd></div><div><dt className="text-muted-foreground">Check-in</dt><dd className="mt-1 font-semibold">{todayRecord.checkIn ? formatAttendanceTime(todayRecord.checkIn, policy.timeZone ?? 'UTC') : '—'}</dd></div><div><dt className="text-muted-foreground">Check-out</dt><dd className="mt-1 font-semibold">{todayRecord.checkOut ? formatAttendanceTime(todayRecord.checkOut, policy.timeZone ?? 'UTC') : 'Not recorded'}</dd></div><div><dt className="text-muted-foreground">Check-in method</dt><dd className="mt-1 font-semibold capitalize">{todayRecord.checkInMethod ?? todayRecord.method}</dd></div><div><dt className="text-muted-foreground">Check-out method</dt><dd className="mt-1 font-semibold capitalize">{todayRecord.checkOut ? todayRecord.checkOutMethod ?? todayRecord.method : '—'}</dd></div>{todayRecord.checkOut && <div><dt className="text-muted-foreground">Working duration</dt><dd className="mt-1 font-semibold">{formatWorkingHours(todayRecord.workingHours)}</dd></div>}<div><dt className="text-muted-foreground">Location verification</dt><dd className="mt-1 font-semibold">{todayRecord.checkOutLocation?.type ? `Check-out · ${todayRecord.checkOutLocation.type}` : todayRecord.checkInLocation?.type ? `Check-in · ${todayRecord.checkInLocation.type}` : 'No location evidence on record'}</dd></div></dl>}
    {configured && todayRecord?.checkOut && <p className="mt-3 text-sm text-muted-foreground">Today’s attendance is complete. Further punches are unavailable.</p>}
    {!secureContext && <p className="mt-3 text-xs text-meridian-amber">Secure context required. Use HTTPS or localhost.</p>}
    {error && <p role="alert" className="mt-3 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-3" size="sm" variant="outline" onClick={() => void loadState()}>Refresh status</Button></p>}
    {notice && <p role="status" className="mt-3 rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
  </section>;
}
