import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, MapPin, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, employeeApi, locationApi, userApi, type AttendancePolicy, type ManagedUser, type WorkLocationInput } from '@/lib/api';

const errorMessage = (error: unknown) => error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'The request failed.';

export function UserManagement() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setUsers((await userApi.list()).items); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function changeRole(user: ManagedUser, role: 'hr' | 'employee') {
    if (role === user.role || !window.confirm(`Change ${user.name}'s role to ${role}?`)) return;
    setBusy(user.id); setError(''); setNotice('');
    try { await userApi.updateRole(user.id, role); setNotice(`Role updated for ${user.name}.`); await load(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(''); }
  }

  return <section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><div className="flex items-center gap-2"><ShieldCheck className="size-5 text-meridian-blue" /><h2 className="font-bold">Database-backed accounts</h2></div><p className="mt-1 text-sm text-muted-foreground">Passwords and password hashes are never included. Company Admin accounts are managed separately and cannot be promoted from this screen.</p></header>
    {error && <div role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error} <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button></div>}
    {notice && <p role="status" className="mx-5 mt-4 text-sm text-meridian-green">{notice}</p>}
    {loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading accounts…</p> : users.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No accounts found.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>ACCOUNT</th><th>EMPLOYEE ID</th><th>DEPARTMENT</th><th>ROLE</th><th>STATUS</th><th>ROLE MANAGEMENT</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><p className="font-bold">{user.name}</p><p className="text-xs text-muted-foreground">{user.email}</p></td><td>{user.employeeId || 'No employee profile'}</td><td>{user.department || '—'}</td><td className="capitalize">{user.role}</td><td>{user.isActive ? 'Active' : 'Inactive'}</td><td>{user.role === 'admin' ? <span className="text-xs text-muted-foreground">Administrator account</span> : <select aria-label={`Role for ${user.name}`} disabled={busy === user.id || !user.isActive} className="meridian-input h-9 min-h-9" value={user.role} onChange={(event) => void changeRole(user, event.target.value as 'hr' | 'employee')}><option value="employee">Employee</option><option value="hr">HR</option></select>}</td></tr>)}</tbody></table></div>}
  </section>;
}

type LocationRow = WorkLocationInput & { _id: string; isActive: boolean };
const radiusChoice = (value: string) => ['50', '100', '200'].includes(value) ? value : 'custom';
const mapLink = (latitude: string | number, longitude: string | number) => {
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? `https://www.google.com/maps?q=${lat},${lng}` : '';
};
const placeholderCoordinates = (latitude: number, longitude: number) => [0, 1, 3].includes(latitude) && [0, 1, 3].includes(longitude);

function currentBrowserLocation() {
  if (!window.isSecureContext) return Promise.reject(new Error('Location capture works only on HTTPS or localhost. Open this page securely and try again.'));
  if (!navigator.geolocation) return Promise.reject(new Error('This browser cannot provide your location. Try a phone with location services turned on.'));
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, (cause) => {
      const message = cause.code === 1
        ? 'Location permission was denied. Allow location access in your browser, then try again.'
        : cause.code === 3
          ? 'The location request timed out. Try again outside or on a phone.'
          : 'Your location could not be found. Check device location services and try again.';
      reject(new Error(message));
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

export function LocationManagement({ role }: { role: 'admin' | 'hr' }) {
  const admin = role === 'admin';
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [policy, setPolicy] = useState<AttendancePolicy | null>(null);
  const [employees, setEmployees] = useState<Array<{ _id: string; employeeId?: string; name: string; department?: string; primaryWorkLocation?: string | { _id: string; name: string } | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [location, setLocation] = useState({ name: '', type: 'office' as 'office' | 'client_site', latitude: '', longitude: '', radiusMeters: '100' });
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [editingLocationId, setEditingLocationId] = useState('');
  const [editValues, setEditValues] = useState({ name: '', type: 'office' as 'office' | 'client_site', latitude: '', longitude: '', radiusMeters: '100' });
  const [editAccuracy, setEditAccuracy] = useState<number | null>(null);
  const [policyForm, setPolicyForm] = useState({ timeZone: '', attendanceMode: '' as '' | 'office_only' | 'office_or_approved_outdoor', maxLocationAccuracyMeters: '', gracePeriodMinutes: '', standardDailyHours: '' });
  const [assignment, setAssignment] = useState({ employeeId: '', locationId: '', startsAt: '', endsAt: '', purpose: '' });
  const [assignments, setAssignments] = useState<unknown[]>([]);
  const [primaryLocationEmployee, setPrimaryLocationEmployee] = useState('');
  const [primaryLocationId, setPrimaryLocationId] = useState('');
  const [bulkDepartment, setBulkDepartment] = useState('');
  const [bulkLocationId, setBulkLocationId] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [locationResult, policyResult, assignmentResult] = await Promise.all([locationApi.list(), locationApi.policy(), locationApi.assignments()]);
      setLocations(locationResult.items); setPolicy(policyResult.policy); setAssignments(assignmentResult.items);
      setPolicyForm({ timeZone: policyResult.policy.timeZone ?? '', attendanceMode: policyResult.policy.attendanceMode ?? '', maxLocationAccuracyMeters: String(policyResult.policy.maxLocationAccuracyMeters ?? ''), gracePeriodMinutes: String(policyResult.policy.gracePeriodMinutes ?? ''), standardDailyHours: String(policyResult.policy.standardDailyHours ?? '') });
      {
        const first = await employeeApi.list({ page: 1, limit: 100 });
        const remaining = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: 100 })));
        setEmployees([first, ...remaining].flatMap((result) => result.items).filter((person) => ['employee', 'hr'].includes(person.role) && person.isActive).map((person) => ({
          _id: person._id,
          ...(person.employeeId ? { employeeId: person.employeeId } : {}),
          name: person.name,
          ...(person.department !== undefined ? { department: person.department } : {}),
          ...(person.primaryWorkLocation !== undefined ? { primaryWorkLocation: person.primaryWorkLocation } : {}),
        })));
      }
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }, [role]);
  useEffect(() => { void load(); }, [load]);

  async function captureLocation(target: 'new' | 'edit') {
    setError(''); setNotice('');
    try {
      const position = await currentBrowserLocation();
      const latitude = String(position.coords.latitude);
      const longitude = String(position.coords.longitude);
      if (target === 'new') {
        setLocation((current) => ({ ...current, latitude, longitude }));
        setLocationAccuracy(position.coords.accuracy);
      } else {
        setEditValues((current) => ({ ...current, latitude, longitude }));
        setEditAccuracy(position.coords.accuracy);
      }
    } catch (cause) { setError(errorMessage(cause)); }
  }

  function updateLocationFromDevice(item: LocationRow) {
    selectLocationForEditing(item._id);
    setEditAccuracy(null);
    void captureLocation('edit');
  }

  async function createLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);
    const radiusMeters = Number(location.radiusMeters);
    if (![latitude, longitude, radiusMeters].every(Number.isFinite)) { setError('Capture your location or enter valid coordinates and a radius.'); setBusy(false); return; }
    try {
      await locationApi.create({ name: location.name, type: location.type, latitude, longitude, radiusMeters });
      setLocation({ name: '', type: 'office', latitude: '', longitude: '', radiusMeters: '100' });
      setLocationAccuracy(null);
      setNotice('Location saved.'); await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  function selectLocationForEditing(id: string) {
    setEditingLocationId(id);
    const selected = locations.find((item) => item._id === id);
    setEditValues(selected
      ? { name: selected.name, type: selected.type, latitude: String(selected.latitude), longitude: String(selected.longitude), radiusMeters: String(selected.radiusMeters) }
      : { name: '', type: 'office', latitude: '', longitude: '', radiusMeters: '100' });
    setEditAccuracy(null);
  }

  async function updateLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingLocationId) return;
    const latitude = Number(editValues.latitude);
    const longitude = Number(editValues.longitude);
    const radiusMeters = Number(editValues.radiusMeters);
    if (![latitude, longitude, radiusMeters].every(Number.isFinite)) { setError('Enter valid coordinates and a radius.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await locationApi.update(editingLocationId, { name: editValues.name, type: editValues.type, latitude, longitude, radiusMeters });
      setNotice('Location updated.');
      selectLocationForEditing('');
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function savePolicy(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policyForm.attendanceMode) { setError('Select an attendance mode.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await locationApi.updatePolicy({ timeZone: policyForm.timeZone, attendanceMode: policyForm.attendanceMode, maxLocationAccuracyMeters: Number(policyForm.maxLocationAccuracyMeters), gracePeriodMinutes: Number(policyForm.gracePeriodMinutes), standardDailyHours: Number(policyForm.standardDailyHours) });
      setNotice('Attendance policy configured.'); await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function deactivate(id: string) {
    if (!window.confirm('Deactivate this location? Active employees and machines must be moved first. New attendance will no longer be accepted there.')) return;
    setBusy(true); setError('');
    try { await locationApi.deactivate(id); setNotice('Location deactivated.'); await load(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function savePrimaryLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!primaryLocationEmployee || !primaryLocationId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await employeeApi.setPrimaryLocation(primaryLocationEmployee, primaryLocationId);
      setNotice('Employee primary work location updated.');
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function saveDepartmentPrimaryLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bulkDepartment || !bulkLocationId) return;
    const employeeCount = employees.filter((person) => person.department === bulkDepartment).length;
    if (!window.confirm(`Set the primary work location for ${employeeCount} active ${bulkDepartment} employee(s)?`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await employeeApi.setDepartmentPrimaryLocation(bulkDepartment, bulkLocationId);
      setNotice(`Primary work location updated for ${result.modifiedCount} employee(s).`);
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function createAssignment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await locationApi.createAssignment({ employeeId: assignment.employeeId, locationId: assignment.locationId, startsAt: new Date(assignment.startsAt).toISOString(), endsAt: new Date(assignment.endsAt).toISOString(), purpose: assignment.purpose });
      setNotice('Outdoor work assignment authorized and audited.'); setAssignment({ employeeId: '', locationId: '', startsAt: '', endsAt: '', purpose: '' }); await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <section className="rounded-md border border-border bg-card"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div className="flex items-center gap-2"><MapPin className="size-5 text-meridian-blue" /><h2 className="font-bold">Work locations</h2></div><span className={`rounded-sm px-2 py-1 text-xs font-bold ${policy?.isConfigured ? 'bg-meridian-green/10 text-meridian-green' : 'bg-meridian-amber/15 text-meridian-amber'}`}>{policy?.isConfigured ? 'Attendance policy configured' : 'Attendance punches blocked · policy incomplete'}</span></header>
      {!loading && policy && !policy.isConfigured && <div className="mx-5 mt-4 rounded-sm bg-meridian-amber/10 p-3 text-sm text-meridian-amber"><p>Attendance is blocked until all configuration requirements are met:</p><ul className="mt-1 list-disc pl-5">{(policy.configurationIssues?.length ? policy.configurationIssues : ['The saved attendance policy is incomplete.']).map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}
      {error && <p role="alert" className="m-5 rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}{notice && <p role="status" className="mx-5 mt-4 text-sm text-meridian-green">{notice}</p>}
      {loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading locations…</p> : locations.length === 0 ? <p className="p-6 text-sm text-muted-foreground">No work locations have been configured.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>NAME</th><th>TYPE</th><th>MAP</th><th>RADIUS</th><th>STATUS</th>{admin && <th>ACTIONS</th>}</tr></thead><tbody>{locations.map((item) => <tr key={item._id}><td className="font-bold">{item.name}</td><td>{item.type === 'office' ? 'Office' : 'Client site'}</td><td><a href={mapLink(item.latitude, item.longitude)} target="_blank" rel="noreferrer" className="font-semibold text-meridian-blue underline">Open on map</a>{placeholderCoordinates(item.latitude, item.longitude) && <p className="mt-1 text-xs text-meridian-amber">Check coordinates</p>}</td><td>{item.radiusMeters} m</td><td>{item.isActive ? 'Active' : 'Inactive'}</td>{admin && <td><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => updateLocationFromDevice(item)}>Update to my current location</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => selectLocationForEditing(item._id)}>Edit</Button>{item.isActive && <Button size="sm" variant="outline" disabled={busy} onClick={() => void deactivate(item._id)}>Deactivate</Button>}</div></td>}</tr>)}</tbody></table></div>}
      {admin && <form onSubmit={(event) => void createLocation(event)} className="space-y-4 border-t border-border p-5">
        <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Location name<Input required minLength={2} value={location.name} onChange={(event) => setLocation({ ...location, name: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Type<select className="meridian-input" value={location.type} onChange={(event) => setLocation({ ...location, type: event.target.value as 'office' | 'client_site' })}><option value="office">Office</option><option value="client_site">Client site</option></select></label></div>
        <Button type="button" className="min-h-12 w-full text-base sm:w-auto" disabled={busy} onClick={() => void captureLocation('new')}>Use my current location</Button>
        {locationAccuracy !== null && <div className="space-y-1 text-sm"><p role="status">Location captured. Accuracy about {Math.round(locationAccuracy)} metres</p>{locationAccuracy > 100 && <p className="text-meridian-amber">This reading is not precise. Try again on a phone while standing at the entrance.</p>}<a href={mapLink(location.latitude, location.longitude)} target="_blank" rel="noreferrer" className="font-semibold text-meridian-blue underline">Open in Google Maps</a></div>}
        <details className="rounded-sm border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Advanced: enter coordinates manually</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Latitude<Input required type="number" min="-90" max="90" step="any" value={location.latitude} onChange={(event) => { setLocation({ ...location, latitude: event.target.value }); setLocationAccuracy(null); }} /></label><label className="grid gap-2 text-sm font-bold">Longitude<Input required type="number" min="-180" max="180" step="any" value={location.longitude} onChange={(event) => { setLocation({ ...location, longitude: event.target.value }); setLocationAccuracy(null); }} /></label></div></details>
        <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Location radius<select className="meridian-input" value={radiusChoice(location.radiusMeters)} onChange={(event) => setLocation({ ...location, radiusMeters: event.target.value === 'custom' ? '' : event.target.value })}><option value="50">Small (50 m)</option><option value="100">Standard (100 m)</option><option value="200">Large (200 m)</option><option value="custom">Custom</option></select></label>{radiusChoice(location.radiusMeters) === 'custom' && <label className="grid gap-2 text-sm font-bold">Custom radius (m)<Input required type="number" min="10" max="5000" value={location.radiusMeters} onChange={(event) => setLocation({ ...location, radiusMeters: event.target.value })} /></label>}</div>
        <Button disabled={busy || !location.latitude || !location.longitude}>{busy ? 'Saving…' : 'Add work location'}</Button>
      </form>}
      {admin && locations.length > 0 && <form onSubmit={(event) => void updateLocation(event)} className="grid gap-3 border-t border-border p-5 sm:grid-cols-2 lg:grid-cols-5">
        <label className="grid gap-2 text-sm font-bold sm:col-span-2">Location to edit<select className="meridian-input" value={editingLocationId} onChange={(event) => selectLocationForEditing(event.target.value)}><option value="">Select a location</option>{locations.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.type}</option>)}</select></label>
        {editingLocationId && <>
          <label className="grid gap-2 text-sm font-bold">Name<Input required minLength={2} value={editValues.name} onChange={(event) => setEditValues({ ...editValues, name: event.target.value })} /></label>
          <label className="grid gap-2 text-sm font-bold">Type<select className="meridian-input" value={editValues.type} onChange={(event) => setEditValues({ ...editValues, type: event.target.value as 'office' | 'client_site' })}><option value="office">Office</option><option value="client_site">Client site</option></select></label>
          <div className="space-y-2 sm:col-span-2"><Button type="button" variant="outline" disabled={busy} onClick={() => void captureLocation('edit')}>Use my current location</Button>{editAccuracy !== null && <div className="space-y-1 text-sm"><p role="status">Location captured. Accuracy about {Math.round(editAccuracy)} metres</p>{editAccuracy > 100 && <p className="text-meridian-amber">This reading is not precise. Try again on a phone while standing at the entrance.</p>}<a href={mapLink(editValues.latitude, editValues.longitude)} target="_blank" rel="noreferrer" className="font-semibold text-meridian-blue underline">Open in Google Maps</a></div>}</div>
          <details className="rounded-sm border border-border p-3 sm:col-span-2"><summary className="cursor-pointer text-sm font-semibold">Advanced: enter coordinates manually</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Latitude<Input required type="number" min="-90" max="90" step="any" value={editValues.latitude} onChange={(event) => { setEditValues({ ...editValues, latitude: event.target.value }); setEditAccuracy(null); }} /></label><label className="grid gap-2 text-sm font-bold">Longitude<Input required type="number" min="-180" max="180" step="any" value={editValues.longitude} onChange={(event) => { setEditValues({ ...editValues, longitude: event.target.value }); setEditAccuracy(null); }} /></label></div></details>
          <label className="grid gap-2 text-sm font-bold">Location radius<select className="meridian-input" value={radiusChoice(editValues.radiusMeters)} onChange={(event) => setEditValues({ ...editValues, radiusMeters: event.target.value === 'custom' ? '' : event.target.value })}><option value="50">Small (50 m)</option><option value="100">Standard (100 m)</option><option value="200">Large (200 m)</option><option value="custom">Custom</option></select></label>
          {radiusChoice(editValues.radiusMeters) === 'custom' && <label className="grid gap-2 text-sm font-bold">Custom radius (m)<Input required type="number" min="10" max="5000" value={editValues.radiusMeters} onChange={(event) => setEditValues({ ...editValues, radiusMeters: event.target.value })} /></label>}
          <div className="flex items-end gap-2"><Button disabled={busy}>{busy ? 'Saving…' : 'Save location'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => selectLocationForEditing('')}>Cancel</Button></div>
        </>}
      </form>}
    </section>

    {admin && <section className="rounded-md border border-border bg-card">
      <header className="border-b border-border px-5 py-4"><h2 className="font-bold">Employee primary work locations</h2><p className="mt-1 text-sm text-muted-foreground">Existing employees are not assigned automatically. Set a location for one employee or explicitly apply it to a department.</p></header>
      {locations.filter((item) => item.isActive).length === 0 ? <p className="p-5 text-sm text-muted-foreground">Add an active work location before assigning employees.</p> : <>
        <form onSubmit={(event) => void savePrimaryLocation(event)} className="grid gap-3 border-b border-border p-5 sm:grid-cols-3">
          <label className="grid gap-2 text-sm font-bold">Employee<select required className="meridian-input" value={primaryLocationEmployee} onChange={(event) => setPrimaryLocationEmployee(event.target.value)}><option value="">Select employee</option>{employees.map((person) => <option key={person._id} value={person._id}>{person.name} · {person.employeeId || 'No code'} · {person.department || 'No department'}</option>)}</select></label>
          <label className="grid gap-2 text-sm font-bold">Primary location<select required className="meridian-input" value={primaryLocationId} onChange={(event) => setPrimaryLocationId(event.target.value)}><option value="">Select active location</option>{locations.filter((item) => item.isActive).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
          <div className="flex items-end"><Button disabled={busy || !employees.length}>Set employee location</Button></div>
        </form>
        <form onSubmit={(event) => void saveDepartmentPrimaryLocation(event)} className="grid gap-3 p-5 sm:grid-cols-3">
          <label className="grid gap-2 text-sm font-bold">Department<select required className="meridian-input" value={bulkDepartment} onChange={(event) => setBulkDepartment(event.target.value)}><option value="">Select department</option>{[...new Set(employees.map((person) => person.department).filter((value): value is string => Boolean(value)))].sort().map((department) => <option key={department} value={department}>{department}</option>)}</select></label>
          <label className="grid gap-2 text-sm font-bold">Primary location<select required className="meridian-input" value={bulkLocationId} onChange={(event) => setBulkLocationId(event.target.value)}><option value="">Select active location</option>{locations.filter((item) => item.isActive).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
          <div className="flex items-end"><Button disabled={busy || !bulkDepartment}>Apply to department</Button></div>
        </form>
      </>}
    </section>}

    {admin && <section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><h2 className="font-bold">Attendance policy</h2><p className="mt-1 text-sm text-muted-foreground">Required before device-authenticated attendance is enabled. These are company choices, not prefilled assumptions.</p></header><form onSubmit={(event) => void savePolicy(event)} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3"><label className="grid gap-2 text-sm font-bold">Company timezone<Input required value={policyForm.timeZone} onChange={(event) => setPolicyForm({ ...policyForm, timeZone: event.target.value })} placeholder="e.g. Asia/Kolkata" /></label><label className="grid gap-2 text-sm font-bold">Allowed work mode<select className="meridian-input" required value={policyForm.attendanceMode} onChange={(event) => setPolicyForm({ ...policyForm, attendanceMode: event.target.value as typeof policyForm.attendanceMode })}><option value="">Select policy</option><option value="office_only">Office locations only</option><option value="office_or_approved_outdoor">Office or approved outdoor assignment</option></select></label><label className="grid gap-2 text-sm font-bold">Maximum GPS accuracy (m)<Input required type="number" min="10" max="1000" value={policyForm.maxLocationAccuracyMeters} onChange={(event) => setPolicyForm({ ...policyForm, maxLocationAccuracyMeters: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Arrival grace period (minutes)<Input required type="number" min="0" max="240" value={policyForm.gracePeriodMinutes} onChange={(event) => setPolicyForm({ ...policyForm, gracePeriodMinutes: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Standard daily hours<Input required type="number" min="1" max="24" step="0.25" value={policyForm.standardDailyHours} onChange={(event) => setPolicyForm({ ...policyForm, standardDailyHours: event.target.value })} /></label><div className="flex items-end"><Button disabled={busy}>{busy ? 'Saving…' : policy?.isConfigured ? 'Update policy' : 'Configure policy'}</Button></div></form></section>}

    {(role === 'hr' || admin) && <section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><h2 className="font-bold">Authorize outdoor work</h2><p className="mt-1 text-sm text-muted-foreground">GPS validates proximity to the approved site but is not conclusive proof of physical presence. The employee may punch only inside the approved geofence and time window.</p></header><form onSubmit={(event) => void createAssignment(event)} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3"><label className="grid gap-2 text-sm font-bold">Employee<select required className="meridian-input" value={assignment.employeeId} onChange={(event) => setAssignment({ ...assignment, employeeId: event.target.value })}><option value="">Select employee</option>{employees.map((person) => person.employeeId && <option key={person._id} value={person.employeeId}>{person.name} · {person.employeeId}</option>)}</select></label><label className="grid gap-2 text-sm font-bold">Client site<select required className="meridian-input" value={assignment.locationId} onChange={(event) => setAssignment({ ...assignment, locationId: event.target.value })}><option value="">Select site</option>{locations.filter((item) => item.type === 'client_site' && item.isActive).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label><label className="grid gap-2 text-sm font-bold">Purpose<Input required minLength={5} maxLength={500} value={assignment.purpose} onChange={(event) => setAssignment({ ...assignment, purpose: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Starts<Input required type="datetime-local" value={assignment.startsAt} onChange={(event) => setAssignment({ ...assignment, startsAt: event.target.value })} /></label><label className="grid gap-2 text-sm font-bold">Ends<Input required type="datetime-local" value={assignment.endsAt} onChange={(event) => setAssignment({ ...assignment, endsAt: event.target.value })} /></label><div className="flex items-end"><Button disabled={busy || !employees.length || !locations.some((item) => item.type === 'client_site' && item.isActive)}>{busy ? 'Saving…' : 'Authorize assignment'}</Button></div></form><div className="border-t border-border p-5"><p className="text-sm font-bold">Outdoor assignments</p>{assignments.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No outdoor assignments recorded.</p> : <pre className="mt-3 overflow-auto rounded bg-muted p-3 text-xs">{JSON.stringify(assignments, null, 2)}</pre>}</div></section>}
  </div>;
}
