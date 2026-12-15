import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AttendanceMachineActivity } from '@/components/meridian/attendance-machine-activity';
import { AttendanceMachineSetup } from '@/components/meridian/attendance-machine-setup';
import { AttendanceMachineUsers } from '@/components/meridian/attendance-machine-users';
import {
  attendanceMachineApi, employeeApi, locationApi,
  type AttendanceMachineMapping, type AttendanceMachineRecord, type WorkLocationInput,
} from '@/lib/api';

type Role = 'admin' | 'hr';
type Location = WorkLocationInput & { _id: string; isActive: boolean };
type MachineForm = { name: string; serialNumber: string; workLocation: string; timeZone: string; modelNote: string; isActive: boolean };
type MappingForm = { employeeId: string; deviceUserId: string; numericDeviceUserId: string; cardNumber: string; attendanceMode: AttendanceMachineMapping['attendanceMode']; isActive: boolean };

const initialMachine: MachineForm = {
  name: 'ZKTeco MiniAC',
  serialNumber: 'JYK8250300141',
  workLocation: '',
  timeZone: '',
  modelNote: 'Platform ZAM180 · Firmware ZAM180-NF40VA-Ver4.0.9 · Push Service Ver 3.0.6S · Wi-Fi · Face/card/PIN only; no fingerprint sensor',
  isActive: true,
};
const emptyMapping: MappingForm = { employeeId: '', deviceUserId: '', numericDeviceUserId: '', cardNumber: '', attendanceMode: 'either', isActive: true };
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : 'The attendance machine request failed.';
const locationId = (location: AttendanceMachineRecord['workLocation']) => typeof location === 'string' ? location : location._id;
const locationName = (location: AttendanceMachineRecord['workLocation']) => typeof location === 'string' ? 'Work location' : location.name;
const modeLabel = (mode: MappingForm['attendanceMode']) => mode === 'office_machine' ? 'Office machine' : mode === 'onsite_phone' ? 'On-site phone' : 'Either';
function suggestNumericDeviceUserId(mappings: AttendanceMachineMapping[]) {
  const used = new Set(mappings.map(({ deviceUserId }) => /^\d+$/.test(deviceUserId) ? Number(deviceUserId) : null).filter((value): value is number => value !== null));
  let suggestion = 1;
  while (used.has(suggestion)) suggestion += 1;
  return String(suggestion);
}

export function AttendanceMachineManagement({ role }: { role: Role }) {
  const admin = role === 'admin';
  const [machines, setMachines] = useState<AttendanceMachineRecord[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; employeeId: string; name: string }>>([]);
  const [locationFilter, setLocationFilter] = useState('');
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [mappings, setMappings] = useState<AttendanceMachineMapping[]>([]);
  const [employeeMappings, setEmployeeMappings] = useState<AttendanceMachineMapping[]>([]);
  const [machineForm, setMachineForm] = useState<MachineForm>(initialMachine);
  const [mappingForm, setMappingForm] = useState<MappingForm>(emptyMapping);
  const [editingMachineId, setEditingMachineId] = useState('');
  const [editingMappingId, setEditingMappingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [{ items: machineItems }, { items: locationItems }, { policy }] = await Promise.all([
        attendanceMachineApi.list(), locationApi.list(), locationApi.policy(),
      ]);
      setMachines(machineItems);
      setLocations(locationItems);
      setSelectedMachineId((current) => machineItems.some((machine) => machine._id === current) ? current : machineItems[0]?._id || '');
      setMachineForm((current) => ({ ...current, timeZone: current.timeZone || policy.timeZone || 'Asia/Kolkata' }));
      if (admin) {
        const first = await employeeApi.list({ page: 1, limit: 100 });
        const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: 100 })));
        setEmployees([first, ...rest].flatMap((page) => page.items).filter((employee) => employee.role === 'employee' && employee.isActive).map((employee) => ({ id: employee._id, employeeId: employee.employeeId || '', name: employee.name })).filter((employee) => employee.employeeId));
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [admin]);

  const loadMappings = useCallback(async (machineId: string) => {
    if (!machineId) { setMappings([]); return; }
    try {
      setMappings((await attendanceMachineApi.mappings(machineId)).items);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  const loadEmployeeMappings = useCallback(async (employeeObjectId: string) => {
    if (!employeeObjectId) { setEmployeeMappings([]); return; }
    try {
      setEmployeeMappings((await attendanceMachineApi.employeeMappings(employeeObjectId)).items);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadMappings(selectedMachineId); }, [loadMappings, selectedMachineId]);
  useEffect(() => {
    const employee = employees.find((item) => item.employeeId === mappingForm.employeeId);
    void loadEmployeeMappings(employee?.id || '');
  }, [employees, loadEmployeeMappings, mappingForm.employeeId]);

  async function saveMachine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (editingMachineId) await attendanceMachineApi.update(editingMachineId, machineForm);
      else await attendanceMachineApi.create(machineForm);
      setNotice(editingMachineId ? 'Machine details updated.' : 'Attendance machine added.');
      setEditingMachineId('');
      setMachineForm({ ...initialMachine, workLocation: '', timeZone: machineForm.timeZone });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function editMachine(machine: AttendanceMachineRecord) {
    setEditingMachineId(machine._id);
    setMachineForm({
      name: machine.name,
      serialNumber: machine.serialNumber,
      workLocation: locationId(machine.workLocation),
      timeZone: machine.timeZone,
      modelNote: machine.modelNote || '',
      isActive: machine.isActive,
    });
  }

  async function saveMapping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedMachineId) return;
    setBusy(true); setError(''); setNotice('');
    const { cardNumber, ...rest } = mappingForm;
    try {
      if (editingMappingId) {
        await attendanceMachineApi.updateMapping(selectedMachineId, editingMappingId, { ...rest, cardNumber });
      } else {
        await attendanceMachineApi.createMapping(selectedMachineId, { ...rest, ...(cardNumber.trim() ? { cardNumber: cardNumber.trim() } : {}) });
      }
      setNotice(editingMappingId ? 'Employee machine setup updated.' : 'Employee added to this machine.');
      setEditingMappingId('');
      setMappingForm(emptyMapping);
      await loadMappings(selectedMachineId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function editMapping(mapping: AttendanceMachineMapping) {
    setEditingMappingId(mapping._id);
    setMappingForm({
      employeeId: mapping.employee.employeeId,
      deviceUserId: /^\d+$/.test(mapping.deviceUserId) && mapping.deviceUserId !== mapping.employee.employeeId
        ? mapping.employee.employeeId
        : mapping.deviceUserId,
      numericDeviceUserId: /^\d+$/.test(mapping.deviceUserId) && mapping.deviceUserId !== mapping.employee.employeeId
        ? mapping.deviceUserId
        : '',
      cardNumber: mapping.cardNumber || '',
      attendanceMode: mapping.attendanceMode,
      isActive: mapping.isActive,
    });
  }

  const visibleMachines = machines.filter((machine) => !locationFilter || locationId(machine.workLocation) === locationFilter);
  const selectedMachine = visibleMachines.find((machine) => machine._id === selectedMachineId);

  return <section className="space-y-5 rounded-md border border-border bg-card p-5">
    <header><h2 className="text-lg font-bold">Attendance machines</h2><p className="mt-1 text-sm text-muted-foreground">Manage office terminals and connect each machine user ID to an employee. This section does not replace phone or laptop login devices.</p></header>
    {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => void load()}>Retry</Button></p>}
    {notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    <AttendanceMachineSetup machine={selectedMachine} />

    <label className="grid max-w-sm gap-1 text-sm font-semibold">Filter machines by location<select aria-label="Filter machines by location" className="meridian-input" value={locationFilter} onChange={(event) => {
      const nextLocation = event.target.value;
      setLocationFilter(nextLocation);
      const nextMachine = machines.find((machine) => !nextLocation || locationId(machine.workLocation) === nextLocation);
      setSelectedMachineId(nextMachine?._id || '');
    }}><option value="">All locations</option>{locations.map((location) => <option key={location._id} value={location._id}>{location.name}</option>)}</select></label>

    {loading ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading attendance machines…</p> : visibleMachines.length === 0 ? <p className="rounded-sm bg-muted/40 p-4 text-sm text-muted-foreground">No attendance machines are registered for this location.</p> : <div className="overflow-x-auto"><table className="meridian-table min-w-[760px]"><thead><tr><th>MACHINE</th><th>SERIAL</th><th>LOCATION</th><th>STATUS</th><th>LAST PUNCH</th>{admin && <th />}</tr></thead><tbody>{visibleMachines.map((machine) => {
      const locationInactive = typeof machine.workLocation !== 'string' && machine.workLocation.isActive === false;
      const hasNoMappedEmployees = machine.mappedEmployeeCount === 0;
      return <tr key={machine._id}><td><p className="font-semibold">{machine.name}</p><p className="text-xs text-muted-foreground">{machine.isActive ? 'Active' : 'Inactive'} · {machine.timeZone}</p>{hasNoMappedEmployees && <p className="mt-1 text-xs text-meridian-amber">No mapped employees</p>}{locationInactive && <p className="mt-1 text-xs text-meridian-red">Work location is inactive</p>}</td><td>{machine.serialNumber}</td><td>{locationName(machine.workLocation)}</td><td>{machine.status}</td><td>{machine.lastPunchAt ? new Date(machine.lastPunchAt).toLocaleString() : 'Never received'}</td>{admin && <td><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => editMachine(machine)}>Edit</Button></td>}</tr>;
    })}</tbody></table></div>}

    {admin && <form onSubmit={(event) => void saveMachine(event)} className="grid gap-3 rounded-sm border border-border p-4 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">{editingMachineId ? 'Edit attendance machine' : 'Add attendance machine'}</h3>
      <label className="grid gap-1 text-sm font-semibold">Machine name<Input required minLength={2} maxLength={120} value={machineForm.name} onChange={(event) => setMachineForm({ ...machineForm, name: event.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold">Serial number<Input required maxLength={80} value={machineForm.serialNumber} onChange={(event) => setMachineForm({ ...machineForm, serialNumber: event.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold">Work location<select required className="meridian-input" value={machineForm.workLocation} onChange={(event) => setMachineForm({ ...machineForm, workLocation: event.target.value })}><option value="">Choose a work location</option>{locations.filter((location) => location.isActive).map((location) => <option key={location._id} value={location._id}>{location.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm font-semibold">Time zone<Input required maxLength={100} value={machineForm.timeZone} onChange={(event) => setMachineForm({ ...machineForm, timeZone: event.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold sm:col-span-2">Model note<textarea maxLength={1000} rows={2} className="meridian-input" value={machineForm.modelNote} onChange={(event) => setMachineForm({ ...machineForm, modelNote: event.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold">Status<select className="meridian-input" value={machineForm.isActive ? 'active' : 'inactive'} onChange={(event) => setMachineForm({ ...machineForm, isActive: event.target.value === 'active' })}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <div className="flex items-end gap-2"><Button disabled={busy || locations.filter((location) => location.isActive).length === 0}>{busy ? 'Saving…' : editingMachineId ? 'Save machine' : 'Add machine'}</Button>{editingMachineId && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditingMachineId(''); setMachineForm({ ...initialMachine, workLocation: '', timeZone: machineForm.timeZone }); }}>Cancel</Button>}</div>
    </form>}

    <section className="space-y-3 rounded-sm border border-border p-4">
      <div><h3 className="font-semibold">Employee setup for machines</h3><p className="mt-1 text-sm text-muted-foreground">The short employee code is the default device user ID. If this machine only accepts numbers, use the optional numeric ID suggestion. Device IDs must be unique on each machine.</p></div>
      <label className="grid gap-1 text-sm font-semibold">Machine<select className="meridian-input" value={selectedMachineId} onChange={(event) => setSelectedMachineId(event.target.value)}><option value="">Choose a machine</option>{visibleMachines.map((machine) => <option key={machine._id} value={machine._id}>{machine.name} · {machine.serialNumber}</option>)}</select></label>
      {selectedMachine && <div className="overflow-x-auto"><table className="meridian-table min-w-[820px]"><thead><tr><th>EMPLOYEE</th><th>EMPLOYEE CODE</th><th>DEVICE USER ID</th><th>LAST PUNCH</th><th>CARD</th><th>ATTENDANCE MODE</th><th>STATUS</th>{admin && <th />}</tr></thead><tbody>{mappings.map((mapping) => <tr key={mapping._id}><td>{mapping.employee.name}</td><td>{mapping.employee.employeeId}</td><td><span>{mapping.deviceUserId}</span><span className="ml-1 text-xs text-muted-foreground">{mapping.deviceUserId === mapping.employee.employeeId ? '(employee code)' : '(device ID)'}</span></td><td>{mapping.lastPunchAt ? new Date(mapping.lastPunchAt).toLocaleString() : 'Never received'}</td><td>{mapping.cardNumber || '—'}</td><td>{modeLabel(mapping.attendanceMode)}</td><td>{mapping.isActive ? 'Active' : 'Inactive'}</td>{admin && <td><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => editMapping(mapping)}>Edit</Button></td>}</tr>)}{!mappings.length && <tr><td colSpan={admin ? 8 : 7} className="text-muted-foreground">No employee mappings on this machine.</td></tr>}</tbody></table></div>}
      {admin && selectedMachine && <form onSubmit={(event) => void saveMapping(event)} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <h4 className="font-semibold sm:col-span-2">{editingMappingId ? 'Edit employee setup' : 'Add employee to machine'}</h4>
        <label className="grid gap-1 text-sm font-semibold">Employee<select required className="meridian-input" value={mappingForm.employeeId} onChange={(event) => { const employeeId = event.target.value; setMappingForm({ ...mappingForm, employeeId, deviceUserId: employees.find((employee) => employee.employeeId === employeeId)?.employeeId || '', numericDeviceUserId: '' }); }}><option value="">Choose an employee</option>{employees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name} · {employee.employeeId}</option>)}</select></label>
        <p className="text-sm sm:col-span-2">Employee code: <strong>{employees.find((employee) => employee.employeeId === mappingForm.employeeId)?.employeeId || 'Select an employee'}</strong></p>
        {mappingForm.employeeId && <div className="overflow-x-auto sm:col-span-2"><p className="mb-2 text-sm font-semibold">This employee's machine mappings</p>{employeeMappings.length === 0 ? <p className="text-sm text-muted-foreground">No machines mapped yet.</p> : <table className="meridian-table min-w-[600px]"><thead><tr><th>MACHINE</th><th>LOCATION</th><th>DEVICE USER ID</th><th>LAST PUNCH</th><th>STATUS</th></tr></thead><tbody>{employeeMappings.map((mapping) => <tr key={mapping._id}><td>{mapping.machine?.name || 'Machine'} · {mapping.machine?.serialNumber || ''}</td><td>{typeof mapping.machine?.workLocation === 'string' ? mapping.machine.workLocation : mapping.machine?.workLocation?.name || '—'}</td><td>{mapping.deviceUserId}</td><td>{mapping.lastPunchAt ? new Date(mapping.lastPunchAt).toLocaleString() : 'Never received'}</td><td>{mapping.isActive ? 'Active' : 'Inactive'}</td></tr>)}</tbody></table>}</div>}
        <label className="grid gap-1 text-sm font-semibold">Device user ID<Input required maxLength={80} value={mappingForm.deviceUserId} onChange={(event) => setMappingForm({ ...mappingForm, deviceUserId: event.target.value })} /><span className="text-xs font-normal text-muted-foreground">New mappings default to the employee code. Existing device IDs stay unchanged when an employee code is edited.</span></label>
        <div className="grid gap-1 text-sm font-semibold"><label htmlFor="numeric-device-user-id">Numeric device user ID (optional)</label><div className="flex gap-2"><Input id="numeric-device-user-id" inputMode="numeric" pattern="[1-9][0-9]{0,11}" maxLength={12} placeholder={`Suggested: ${suggestNumericDeviceUserId(mappings)}`} value={mappingForm.numericDeviceUserId} onChange={(event) => setMappingForm({ ...mappingForm, numericDeviceUserId: event.target.value })} /><Button type="button" variant="outline" onClick={() => setMappingForm({ ...mappingForm, numericDeviceUserId: suggestNumericDeviceUserId(mappings) })}>Use suggestion</Button></div><p className="text-xs font-normal text-muted-foreground">Leave blank to use the employee code. Numeric IDs are unique per machine.</p></div>
        <label className="grid gap-1 text-sm font-semibold">Card number (optional)<Input maxLength={80} value={mappingForm.cardNumber} onChange={(event) => setMappingForm({ ...mappingForm, cardNumber: event.target.value })} /></label>
        <label className="grid gap-1 text-sm font-semibold">Attendance mode<select className="meridian-input" value={mappingForm.attendanceMode} onChange={(event) => setMappingForm({ ...mappingForm, attendanceMode: event.target.value as MappingForm['attendanceMode'] })}><option value="office_machine">Office machine</option><option value="onsite_phone">On-site phone</option><option value="either">Either</option></select></label>
        {editingMappingId && <label className="grid gap-1 text-sm font-semibold">Status<select className="meridian-input" value={mappingForm.isActive ? 'active' : 'inactive'} onChange={(event) => setMappingForm({ ...mappingForm, isActive: event.target.value === 'active' })}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
        <div className="flex items-end gap-2"><Button disabled={busy}>{busy ? 'Saving…' : editingMappingId ? 'Save employee setup' : 'Add employee setup'}</Button>{editingMappingId && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditingMappingId(''); setMappingForm(emptyMapping); }}>Cancel</Button>}</div>
      </form>}
    </section>
    {selectedMachine && <AttendanceMachineUsers machineId={selectedMachine._id} role={role} employees={employees} />}
    <AttendanceMachineActivity machineId={selectedMachineId} role={role} employees={employees} locations={locations} />
  </section>;
}
