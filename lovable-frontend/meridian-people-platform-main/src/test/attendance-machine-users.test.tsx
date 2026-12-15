import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  users: vi.fn(),
  refreshUsers: vi.fn(),
  linkUser: vi.fn(),
  ignoreUser: vi.fn(),
  createEmployeeFromUser: vi.fn(),
  revealCredential: vi.fn(),
  commands: vi.fn(),
  capture: vi.fn(),
  setCapture: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ attendanceMachineApi: mocks }));

import { AttendanceMachineUsers } from '@/components/meridian/attendance-machine-users';

const pendingUser = {
  _id: 'mu-1', machine: 'machine-1', serialNumber: 'JYK8250300141', deviceUserId: '3', name: 'SWATI', cardNumber: '778899', privilege: 0, group: '1',
  credentialPresent: true, firstSeenAt: '2026-12-01T09:00:00Z', lastSeenAt: '2026-12-02T09:00:00Z', status: 'pending',
};
const linkedUser = {
  ...pendingUser, _id: 'mu-2', deviceUserId: '1001', name: 'JATIN', credentialPresent: false, status: 'linked',
  employee: { _id: 'e-1', employeeId: '1001', name: 'Jatin Existing' },
};
const idleCapture = { enabled: false, startedAt: null, expiresAt: null, requestCount: 0, maxRequests: 100, stoppedAt: null, stopReason: '' };
const employees = [{ id: 'e-2', employeeId: '1002', name: 'Aarav Sharma' }];

function userList(overrides: Record<string, unknown> = {}) {
  return { items: [pendingUser, linkedUser], counts: { pending: 1, linked: 1, ignored: 0 }, lastUserSyncAt: '2026-12-02T09:00:00Z', hasReceivedUsers: true, credentialEncryptionConfigured: true, ...overrides };
}

beforeEach(() => {
  mocks.users.mockResolvedValue(userList());
  mocks.commands.mockResolvedValue({ items: [] });
  mocks.capture.mockResolvedValue({ capture: idleCapture, items: [] });
  mocks.refreshUsers.mockResolvedValue({ command: { _id: 'c1', commandId: 7, kind: 'query-users', commandText: 'DATA QUERY USERINFO', status: 'queued', createdAt: '2026-12-02T10:00:00Z' } });
  mocks.setCapture.mockResolvedValue({ capture: { ...idleCapture, enabled: true } });
  mocks.ignoreUser.mockResolvedValue({ item: { ...pendingUser, status: 'ignored' } });
  mocks.linkUser.mockResolvedValue({ item: { ...pendingUser, status: 'linked' }, mappingCreated: true, retry: { attempted: 2, processed: 2, unmapped: 0, rejected: 0, error: 0 } });
  mocks.createEmployeeFromUser.mockResolvedValue({ user: { id: 'e-9', employeeId: '3' }, temporaryPassword: 'temp-once', item: { ...pendingUser, status: 'linked' }, linked: true });
  mocks.revealCredential.mockResolvedValue({ credential: '4321' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AttendanceMachineUsers', () => {
  it('lets HR view users, sync time and the unlinked banner without any management controls', async () => {
    render(<AttendanceMachineUsers machineId="machine-1" role="hr" employees={[]} />);
    expect(await screen.findByText('SWATI')).toBeInTheDocument();
    expect(screen.getByText('Jatin Existing · 1001')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('1 machine user is not linked');
    expect(screen.getByText(/Last user sync:/)).not.toHaveTextContent('Never');
    for (const name of ['Refresh users from machine', 'Start diagnostic capture', 'Create employee', 'Link', 'Ignore', 'View password']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(mocks.commands).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('masks stored machine passwords and never requests them on load', async () => {
    render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    expect(await screen.findByText('SWATI')).toBeInTheDocument();
    expect(screen.getByLabelText('Password stored (hidden)')).toHaveTextContent('••••••');
    expect(screen.getByText('Not received')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('4321');
    expect(mocks.revealCredential).not.toHaveBeenCalled();
  });

  it('reveals a password to Admin only after a reason is given, then hides it again', async () => {
    render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View password' }));
    const form = screen.getByRole('form', { name: 'View password for machine user 3' });
    const submit = within(form).getByRole('button', { name: 'View password' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Reason'), { target: { value: 'Employee locked out of door' } });
    fireEvent.click(submit);
    expect(await screen.findByText('4321')).toBeInTheDocument();
    expect(mocks.revealCredential).toHaveBeenCalledWith('machine-1', 'mu-1', 'Employee locked out of door');
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByText('4321')).not.toBeInTheDocument();
  });

  it('queues a user refresh and toggles diagnostic capture', async () => {
    render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh users from machine' }));
    expect(await screen.findByText(/User list request #7 queued/)).toBeInTheDocument();
    expect(mocks.refreshUsers).toHaveBeenCalledWith('machine-1');

    fireEvent.click(screen.getByRole('button', { name: 'Start diagnostic capture' }));
    await waitFor(() => expect(mocks.setCapture).toHaveBeenCalledWith('machine-1', true));
    expect(await screen.findByText(/Diagnostic capture started/)).toBeInTheDocument();
  });

  it('links, ignores and creates employees through the API', async () => {
    render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
    const linkForm = screen.getByRole('form', { name: 'Link machine user 3' });
    fireEvent.change(within(linkForm).getByLabelText('Employee'), { target: { value: '1002' } });
    fireEvent.click(within(linkForm).getByRole('button', { name: 'Link employee' }));
    await waitFor(() => expect(mocks.linkUser).toHaveBeenCalledWith('machine-1', 'mu-1', { employeeId: '1002', attendanceMode: 'either' }));
    expect(await screen.findByText(/2 stored punch\(es\) processed/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(mocks.ignoreUser).toHaveBeenCalledWith('machine-1', 'mu-1'));

    fireEvent.click(await screen.findByRole('button', { name: 'Create employee' }));
    const createForm = screen.getByRole('form', { name: 'Create employee from machine user 3' });
    expect(within(createForm).getByLabelText('Name')).toHaveValue('SWATI');
    fireEvent.change(within(createForm).getByLabelText('Email'), { target: { value: 'swati@example.test' } });
    fireEvent.change(within(createForm).getByLabelText('Department'), { target: { value: 'Operations' } });
    fireEvent.change(within(createForm).getByLabelText('Designation'), { target: { value: 'Associate' } });
    fireEvent.change(within(createForm).getByLabelText('Joining date'), { target: { value: '2026-12-01' } });
    fireEvent.click(within(createForm).getByRole('button', { name: 'Create employee' }));
    await waitFor(() => expect(mocks.createEmployeeFromUser).toHaveBeenCalledWith('machine-1', 'mu-1', {
      email: 'swati@example.test', role: 'employee', department: 'Operations', designation: 'Associate', joiningDate: '2026-12-01', attendanceMode: 'either', name: 'SWATI',
    }));
    expect(await screen.findByText(/employee code 3 and linked/)).toBeInTheDocument();
  });

  it('recommends a diagnostic capture when the machine has sent no users', async () => {
    mocks.users.mockResolvedValue(userList({ items: [], counts: { pending: 0, linked: 0, ignored: 0 }, lastUserSyncAt: null, hasReceivedUsers: false }));
    render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    expect(await screen.findByText(/has not sent any user information yet/)).toHaveTextContent('diagnostic capture');
    expect(screen.getByText(/Last user sync:/)).toHaveTextContent('Never');
  });

  it('warns Admin when credential encryption is not configured and shows load errors', async () => {
    mocks.users.mockResolvedValueOnce(userList({ credentialEncryptionConfigured: false }));
    const view = render(<AttendanceMachineUsers machineId="machine-1" role="admin" employees={employees} />);
    expect(await screen.findByText(/encryption is not configured/)).toBeInTheDocument();
    view.unmount();

    mocks.users.mockRejectedValueOnce(new Error('Machine users unavailable'));
    render(<AttendanceMachineUsers machineId="machine-1" role="hr" employees={[]} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Machine users unavailable');
  });
});
