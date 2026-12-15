import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  attendanceMachineApi,
  type AttendanceMachineMapping, type DeviceCommandRecord, type MachineUserList, type MachineUserRecord,
  type TrafficCaptureRecord, type TrafficCaptureState,
} from '@/lib/api';

type Role = 'admin' | 'hr';
type EmployeeOption = { id: string; employeeId: string; name: string };
type CreateForm = { name: string; email: string; role: 'employee' | 'hr'; department: string; designation: string; joiningDate: string; phone: string; attendanceMode: AttendanceMachineMapping['attendanceMode'] };
type Panel = { kind: 'create' | 'link' | 'credential'; userId: string } | null;

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : 'The machine user request failed.';
const formatTime = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';
const today = () => new Date().toISOString().slice(0, 10);
const emptyCreate = (name = ''): CreateForm => ({ name, email: '', role: 'employee', department: '', designation: '', joiningDate: today(), phone: '', attendanceMode: 'either' });
const statusLabel: Record<MachineUserRecord['status'], string> = { pending: 'Not linked', linked: 'Linked', ignored: 'Ignored' };
const commandStatusLabel: Record<DeviceCommandRecord['status'], string> = { queued: 'Queued — waiting for the machine to poll', sent: 'Sent to machine', acknowledged: 'Acknowledged by machine', failed: 'Failed' };
const stopReasonLabel: Record<TrafficCaptureState['stopReason'], string> = { '': '', manual: 'stopped manually', 'time-limit': 'stopped after 30 minutes', 'request-limit': 'stopped after the request limit' };

function linkedEmployee(user: MachineUserRecord) {
  if (!user.employee || typeof user.employee === 'string') return '';
  return `${user.employee.name}${user.employee.employeeId ? ` · ${user.employee.employeeId}` : ''}`;
}

export function AttendanceMachineUsers({ machineId, role, employees }: { machineId: string; role: Role; employees: EmployeeOption[] }) {
  const admin = role === 'admin';
  const [data, setData] = useState<MachineUserList | null>(null);
  const [commands, setCommands] = useState<DeviceCommandRecord[]>([]);
  const [capture, setCapture] = useState<TrafficCaptureState | null>(null);
  const [captures, setCaptures] = useState<TrafficCaptureRecord[]>([]);
  const [showCaptures, setShowCaptures] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'' | MachineUserRecord['status']>('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState<Panel>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(emptyCreate());
  const [linkEmployeeId, setLinkEmployeeId] = useState('');
  const [linkMode, setLinkMode] = useState<AttendanceMachineMapping['attendanceMode']>('either');
  const [revealReason, setRevealReason] = useState('');
  const [revealed, setRevealed] = useState<{ userId: string; value: string } | null>(null);

  const load = useCallback(async () => {
    if (!machineId) { setData(null); return; }
    setLoading(true);
    setError('');
    try {
      const [users, commandList, captureState] = await Promise.all([
        attendanceMachineApi.users(machineId),
        admin ? attendanceMachineApi.commands(machineId) : Promise.resolve({ items: [] as DeviceCommandRecord[] }),
        admin ? attendanceMachineApi.capture(machineId) : Promise.resolve(null),
      ]);
      setData(users);
      setCommands(commandList.items);
      setCapture(captureState?.capture || null);
      setCaptures(captureState?.items || []);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [admin, machineId]);

  useEffect(() => {
    setPanel(null); setRevealed(null); setNotice(''); setShowCaptures(false);
    void load();
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true); setError(''); setNotice('');
    try {
      setNotice(await action());
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function openPanel(kind: NonNullable<Panel>['kind'], user: MachineUserRecord) {
    setPanel({ kind, userId: user._id });
    setRevealed(null);
    if (kind === 'create') setCreateForm(emptyCreate(user.name));
    if (kind === 'link') { setLinkEmployeeId(''); setLinkMode('either'); }
    if (kind === 'credential') setRevealReason('');
  }

  const refresh = () => run(async () => {
    const { command } = await attendanceMachineApi.refreshUsers(machineId);
    return `User list request #${command.commandId} queued. The machine receives it the next time it polls the server.`;
  });

  const toggleCapture = (enabled: boolean) => run(async () => {
    await attendanceMachineApi.setCapture(machineId, enabled);
    return enabled ? 'Diagnostic capture started. It stops automatically after 30 minutes or 100 requests.' : 'Diagnostic capture stopped.';
  });

  const ignore = (user: MachineUserRecord) => run(async () => {
    await attendanceMachineApi.ignoreUser(machineId, user._id);
    return `Machine user ${user.deviceUserId} ignored.`;
  });

  function submitLink(event: FormEvent<HTMLFormElement>, user: MachineUserRecord) {
    event.preventDefault();
    void run(async () => {
      const result = await attendanceMachineApi.linkUser(machineId, user._id, { employeeId: linkEmployeeId, attendanceMode: linkMode });
      setPanel(null);
      return `Machine user ${user.deviceUserId} linked. ${result.retry.processed} stored punch(es) processed.`;
    });
  }

  function submitCreate(event: FormEvent<HTMLFormElement>, user: MachineUserRecord) {
    event.preventDefault();
    const { phone, name, ...rest } = createForm;
    void run(async () => {
      const result = await attendanceMachineApi.createEmployeeFromUser(machineId, user._id, {
        ...rest,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      setPanel(null);
      const code = result.user.employeeId ? ` with employee code ${result.user.employeeId}` : '';
      const link = result.linked ? ' and linked to this machine user' : result.linkError ? `. It was not linked: ${result.linkError}` : '. HR accounts are not linked to machine users';
      return `Account created${code}${link}. Temporary password: ${result.temporaryPassword} — share it securely; the user must change it at first login.`;
    });
  }

  function submitReveal(event: FormEvent<HTMLFormElement>, user: MachineUserRecord) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    attendanceMachineApi.revealCredential(machineId, user._id, revealReason)
      .then(({ credential }) => { setRevealed({ userId: user._id, value: credential }); setPanel(null); })
      .catch((cause: unknown) => setError(errorMessage(cause)))
      .finally(() => setBusy(false));
  }

  if (!machineId) return null;

  const items = (data?.items || []).filter((user) => !statusFilter || user.status === statusFilter);
  const pendingCount = data?.counts.pending || 0;
  const latestCommand = commands[0];
  const captureActive = Boolean(capture?.enabled);

  return <section aria-labelledby="machine-users-heading" className="space-y-3 rounded-sm border border-border p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="machine-users-heading" className="font-semibold">Users on this machine</h3>
        <p className="mt-1 text-sm text-muted-foreground">Users the machine has reported to the server. Biometric templates are never stored. Machine passwords are encrypted and are never used as HRMS logins.</p>
        <p className="mt-1 text-xs text-muted-foreground">Last user sync: <strong>{data?.lastUserSyncAt ? formatTime(data.lastUserSyncAt) : 'Never'}</strong></p>
      </div>
      {admin && <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || loading} onClick={() => void refresh()}>Refresh users from machine</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || loading} onClick={() => void toggleCapture(!captureActive)}>{captureActive ? 'Stop diagnostic capture' : 'Start diagnostic capture'}</Button>
      </div>}
    </div>

    {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => void load()}>Retry</Button></p>}
    {notice && <p role="status" className="break-words rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    {data && !data.credentialEncryptionConfigured && admin && <p className="rounded-sm bg-meridian-amber/10 p-3 text-sm text-meridian-amber">Machine credential encryption is not configured on the server. Machine passwords will not be stored until MACHINE_CREDENTIAL_KEY is set.</p>}
    {pendingCount > 0 && <p role="note" className="rounded-sm bg-meridian-amber/10 p-3 text-sm text-meridian-amber">{pendingCount} machine user{pendingCount === 1 ? ' is' : 's are'} not linked to an employee. Their punches stay in review until they are linked.</p>}

    {admin && latestCommand && <p className="text-sm">Latest user list request #{latestCommand.commandId}: <strong>{commandStatusLabel[latestCommand.status]}</strong>{latestCommand.failureReason ? ` (${latestCommand.failureReason})` : ''} · {formatTime(latestCommand.acknowledgedAt || latestCommand.failedAt || latestCommand.sentAt || latestCommand.createdAt)}</p>}
    {admin && capture && <div className="space-y-2 text-sm">
      <p>Diagnostic capture: <strong>{captureActive ? `On — ${capture.requestCount}/${capture.maxRequests} requests, ends ${formatTime(capture.expiresAt)}` : `Off${capture.stopReason ? ` (${stopReasonLabel[capture.stopReason]})` : ''}`}</strong>{captures.length > 0 && <Button type="button" size="sm" variant="link" onClick={() => setShowCaptures(!showCaptures)}>{showCaptures ? 'Hide captured requests' : `View captured requests (${captures.length})`}</Button>}</p>
      {showCaptures && <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>RECEIVED</th><th>REQUEST</th><th>TABLE</th><th>SIZE</th><th>STATUS</th><th>SANITIZED BODY</th></tr></thead><tbody>{captures.map((item) => <tr key={item._id}><td>{formatTime(item.receivedAt)}</td><td>{item.method} {item.path}</td><td>{item.query.table || '—'}</td><td>{item.contentLength} B</td><td>{item.responseStatus ?? '—'}</td><td><pre className="max-h-40 max-w-md overflow-auto whitespace-pre-wrap break-all text-xs">{item.bodyPreview || '—'}</pre></td></tr>)}</tbody></table></div>}
    </div>}

    {loading && !data ? <p role="status" className="text-sm text-muted-foreground">Loading machine users…</p>
      : data && !data.hasReceivedUsers ? <p className="rounded-sm bg-muted/40 p-4 text-sm text-muted-foreground">This machine has not sent any user information yet.{admin ? ' Use “Refresh users from machine”, or start a diagnostic capture and check which requests the machine sends.' : ' Ask an administrator to refresh users or run a diagnostic capture.'}</p>
      : data && <>
        <label className="grid max-w-xs gap-1 text-sm font-semibold">Show<select aria-label="Filter machine users by status" className="meridian-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}><option value="">All ({data.items.length})</option><option value="pending">Not linked ({data.counts.pending})</option><option value="linked">Linked ({data.counts.linked})</option><option value="ignored">Ignored ({data.counts.ignored})</option></select></label>
        <div className="overflow-x-auto"><table className="meridian-table min-w-[900px]"><thead><tr><th>DEVICE USER ID</th><th>NAME</th><th>CARD</th><th>PRIVILEGE / GROUP</th><th>PASSWORD</th><th>STATUS</th><th>FIRST / LAST SEEN</th>{admin && <th />}</tr></thead><tbody>
          {items.map((user) => <tr key={user._id}>
            <td>{user.deviceUserId}</td>
            <td>{user.name || '—'}</td>
            <td>{user.cardNumber || '—'}</td>
            <td>{user.privilege ?? '—'} / {user.group || '—'}</td>
            <td>{user.credentialPresent ? <span aria-label="Password stored (hidden)">{revealed?.userId === user._id ? <code className="rounded bg-muted px-1">{revealed.value}</code> : '••••••'}</span> : <span className="text-muted-foreground">Not received</span>}{revealed?.userId === user._id && <Button type="button" size="sm" variant="link" onClick={() => setRevealed(null)}>Hide</Button>}</td>
            <td>{statusLabel[user.status]}{user.status === 'linked' && linkedEmployee(user) && <p className="text-xs text-muted-foreground">{linkedEmployee(user)}</p>}</td>
            <td><p className="text-xs">{formatTime(user.firstSeenAt)}</p><p className="text-xs text-muted-foreground">{formatTime(user.lastSeenAt)}</p></td>
            {admin && <td><div className="flex flex-wrap gap-1">
              {user.status !== 'linked' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => openPanel('create', user)}>Create employee</Button>}
              {user.status !== 'linked' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => openPanel('link', user)}>Link</Button>}
              {user.status === 'pending' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void ignore(user)}>Ignore</Button>}
              {user.credentialPresent && revealed?.userId !== user._id && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => openPanel('credential', user)}>View password</Button>}
            </div></td>}
          </tr>)}
          {!items.length && <tr><td colSpan={admin ? 8 : 7} className="text-muted-foreground">No machine users match this filter.</td></tr>}
        </tbody></table></div>
      </>}

    {admin && panel && (() => {
      const user = data?.items.find((item) => item._id === panel.userId);
      if (!user) return null;
      const close = <Button type="button" variant="outline" disabled={busy} onClick={() => setPanel(null)}>Cancel</Button>;
      if (panel.kind === 'link') return <form aria-label={`Link machine user ${user.deviceUserId}`} onSubmit={(event) => submitLink(event, user)} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <h4 className="font-semibold sm:col-span-2">Link machine user {user.deviceUserId}{user.name ? ` (${user.name})` : ''} to an employee</h4>
        <label className="grid gap-1 text-sm font-semibold">Employee<select required className="meridian-input" value={linkEmployeeId} onChange={(event) => setLinkEmployeeId(event.target.value)}><option value="">Choose an employee</option>{employees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name} · {employee.employeeId}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">Attendance mode<select className="meridian-input" value={linkMode} onChange={(event) => setLinkMode(event.target.value as typeof linkMode)}><option value="office_machine">Office machine</option><option value="onsite_phone">On-site phone</option><option value="either">Either</option></select></label>
        <div className="flex gap-2 sm:col-span-2"><Button disabled={busy || !linkEmployeeId}>{busy ? 'Linking…' : 'Link employee'}</Button>{close}</div>
      </form>;
      if (panel.kind === 'create') return <form aria-label={`Create employee from machine user ${user.deviceUserId}`} onSubmit={(event) => submitCreate(event, user)} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <h4 className="font-semibold sm:col-span-2">Create an employee from machine user {user.deviceUserId}</h4>
        <p className="text-xs text-muted-foreground sm:col-span-2">A temporary HRMS password is generated. The machine password is never used for HRMS login. The device user ID becomes the employee code when it is numeric and free.</p>
        <label className="grid gap-1 text-sm font-semibold">Name<Input required minLength={2} maxLength={120} value={createForm.name} onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Email<Input required type="email" maxLength={254} value={createForm.email} onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Role<select className="meridian-input" value={createForm.role} onChange={(event) => setCreateForm({ ...createForm, role: event.target.value as CreateForm['role'] })}><option value="employee">Employee</option><option value="hr">HR</option></select></label>
        <label className="grid gap-1 text-sm font-semibold">Department<Input required minLength={2} maxLength={100} value={createForm.department} onChange={(event) => setCreateForm({ ...createForm, department: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Designation<Input required minLength={2} maxLength={100} value={createForm.designation} onChange={(event) => setCreateForm({ ...createForm, designation: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Joining date<Input required type="date" value={createForm.joiningDate} onChange={(event) => setCreateForm({ ...createForm, joiningDate: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Phone (optional)<Input maxLength={32} value={createForm.phone} onChange={(event) => setCreateForm({ ...createForm, phone: event.target.value })} /></label>
        {createForm.role === 'employee' && <label className="grid gap-1 text-sm font-semibold">Attendance mode<select className="meridian-input" value={createForm.attendanceMode} onChange={(event) => setCreateForm({ ...createForm, attendanceMode: event.target.value as CreateForm['attendanceMode'] })}><option value="office_machine">Office machine</option><option value="onsite_phone">On-site phone</option><option value="either">Either</option></select></label>}
        <div className="flex gap-2 sm:col-span-2"><Button disabled={busy}>{busy ? 'Creating…' : 'Create employee'}</Button>{close}</div>
      </form>;
      return <form aria-label={`View password for machine user ${user.deviceUserId}`} onSubmit={(event) => submitReveal(event, user)} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <h4 className="font-semibold sm:col-span-2">View the machine password for {user.deviceUserId}</h4>
        <p className="text-xs text-muted-foreground sm:col-span-2">Viewing a machine password is recorded in the audit log with your reason.</p>
        <label className="grid gap-1 text-sm font-semibold sm:col-span-2">Reason<Input required minLength={5} maxLength={300} value={revealReason} onChange={(event) => setRevealReason(event.target.value)} /></label>
        <div className="flex gap-2 sm:col-span-2"><Button disabled={busy || revealReason.trim().length < 5}>{busy ? 'Checking…' : 'View password'}</Button>{close}</div>
      </form>;
    })()}
  </section>;
}
