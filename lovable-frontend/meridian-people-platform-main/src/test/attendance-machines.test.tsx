import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listMachines: vi.fn(),
  listLocations: vi.fn(),
  policy: vi.fn(),
  mappings: vi.fn(),
  employeeMappings: vi.fn(),
  createMapping: vi.fn(),
  updateMapping: vi.fn(),
  punches: vi.fn(),
  review: vi.fn(),
  retryPunch: vi.fn(),
  dismissPunch: vi.fn(),
  employees: vi.fn(),
  machineUsers: vi.fn(),
  commands: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://hrms.example.test/api',
  attendanceMachineApi: {
    list: mocks.listMachines,
    mappings: mocks.mappings,
    employeeMappings: mocks.employeeMappings,
    createMapping: mocks.createMapping,
    updateMapping: mocks.updateMapping,
    punches: mocks.punches,
    review: mocks.review,
    retryPunch: mocks.retryPunch,
    dismissPunch: mocks.dismissPunch,
    users: mocks.machineUsers,
    commands: mocks.commands,
    capture: mocks.capture,
  },
  employeeApi: { list: mocks.employees },
  locationApi: { list: mocks.listLocations, policy: mocks.policy },
}));

import { AttendanceMachineManagement } from '@/components/meridian/attendance-machines';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function configureMachineData() {
  mocks.listMachines.mockResolvedValue({ items: [{
    _id: 'machine-1',
    name: 'Delhi terminal',
    serialNumber: 'JYK8250300141',
    workLocation: { _id: 'location-1', name: 'Delhi office', type: 'office' },
    timeZone: 'Asia/Kolkata',
    modelNote: 'ZKTeco MiniAC',
    isActive: true,
    status: 'Never connected',
  }] });
  mocks.listLocations.mockResolvedValue({ items: [] });
  mocks.policy.mockResolvedValue({ policy: { timeZone: 'Asia/Kolkata' } });
  mocks.mappings.mockResolvedValue({ items: [] });
  mocks.employeeMappings.mockResolvedValue({ items: [] });
  mocks.punches.mockResolvedValue({ items: [] });
  mocks.review.mockResolvedValue({ items: [] });
  mocks.retryPunch.mockResolvedValue({ status: 'processed' });
  mocks.dismissPunch.mockResolvedValue({ status: 'dismissed' });
  mocks.createMapping.mockResolvedValue({ item: {} });
  mocks.updateMapping.mockResolvedValue({ item: {} });
  mocks.employees.mockResolvedValue({ items: [{ _id: 'employee-1', employeeId: '1001', name: 'Aarav Sharma', role: 'employee', isActive: true }], pages: 1 });
  mocks.machineUsers.mockResolvedValue({ items: [], counts: { pending: 0, linked: 0, ignored: 0 }, lastUserSyncAt: null, hasReceivedUsers: false, credentialEncryptionConfigured: true });
  mocks.commands.mockResolvedValue({ items: [] });
  mocks.capture.mockResolvedValue({ capture: { enabled: false, startedAt: null, expiresAt: null, requestCount: 0, maxRequests: 100, stoppedAt: null, stopReason: '' }, items: [] });
}

describe('attendance machine access', () => {
  it('lets HR view the registry and setup values without edit controls', async () => {
    configureMachineData();
    render(<AttendanceMachineManagement role="hr" />);

    expect(await screen.findByText('Delhi terminal')).toBeInTheDocument();
    expect(screen.getByText('Never connected')).toBeInTheDocument();
    expect(screen.getByText('hrms.example.test')).toBeInTheDocument();
    expect(screen.getByText('ADMS')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add machine' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(mocks.employees).not.toHaveBeenCalled();
  });

  it('lets Admin manage machines and employee mappings', async () => {
    configureMachineData();
    render(<AttendanceMachineManagement role="admin" />);

    expect(await screen.findByRole('button', { name: 'Add machine' })).toBeInTheDocument();
    expect(screen.getByText('Employee setup for machines')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add employee setup' })).toBeEnabled();
    expect(mocks.employees).toHaveBeenCalled();
  });

  it('shows the employee code separately and suggests a numeric device user ID', async () => {
    configureMachineData();
    render(<AttendanceMachineManagement role="admin" />);

    await screen.findByText('Employee setup for machines');
    fireEvent.change(screen.getByLabelText('Employee'), { target: { value: '1001' } });
    expect(screen.getByText(/Employee code:/)).toHaveTextContent('1001');
    expect(screen.getByLabelText(/Device user ID/)).toHaveValue('1001');
    expect(screen.getByLabelText('Numeric device user ID (optional)')).toHaveAttribute('placeholder', 'Suggested: 1');
    fireEvent.click(screen.getByRole('button', { name: 'Use suggestion' }));
    expect(screen.getByLabelText('Numeric device user ID (optional)')).toHaveValue('1');
    fireEvent.click(screen.getByRole('button', { name: 'Add employee setup' }));

    await waitFor(() => expect(mocks.createMapping).toHaveBeenCalledWith(
      'machine-1',
      expect.objectContaining({ employeeId: '1001', deviceUserId: '1001', numericDeviceUserId: '1' }),
    ));
  });

  it('shows real review reasons and lets HR retry the mapped raw punch', async () => {
    configureMachineData();
    mocks.punches.mockResolvedValue({ items: [{
      _id: 'punch-1', machine: 'machine-1', serialNumber: 'JYK8250300141', deviceUserId: '1001',
      deviceTime: '2026-12-14T02:30:00.000Z', serverTime: '2026-12-14T02:30:02.000Z',
      verifyType: 'pin', status: 'unmapped', reason: 'No active employee mapping exists for this device user ID.',
      clockDrift: false, clockDriftMs: 2000, lowConfidence: true,
    }] });
    mocks.review.mockResolvedValue({ items: [{
      _id: 'punch-1', machine: { _id: 'machine-1', name: 'Delhi terminal', serialNumber: 'JYK8250300141' },
      serialNumber: 'JYK8250300141', deviceUserId: '1001', deviceTime: '2026-12-14T02:30:00.000Z',
      serverTime: '2026-12-14T02:30:02.000Z', verifyType: 'pin', status: 'unmapped',
      reason: 'No active employee mapping exists for this device user ID.', clockDrift: false,
      clockDriftMs: 2000, lowConfidence: true,
    }] });
    render(<AttendanceMachineManagement role="hr" />);

    await waitFor(() => expect(screen.getAllByText('No active employee mapping exists for this device user ID.')).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByText(/lower confidence/)).toHaveLength(2));
    await screen.findByRole('button', { name: 'Retry' });
    await screen.findByRole('button', { name: 'Dismiss' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Punch processed successfully.')).toBeInTheDocument();
    expect(mocks.retryPunch).toHaveBeenCalledWith('punch-1');
    expect(mocks.employees).not.toHaveBeenCalled();
  });

  it('warns when a machine location is inactive or has no mapped employees', async () => {
    configureMachineData();
    mocks.listMachines.mockResolvedValue({ items: [{
      _id: 'machine-1',
      name: 'Delhi terminal',
      serialNumber: 'JYK8250300141',
      workLocation: { _id: 'location-1', name: 'Delhi office', type: 'office', isActive: false },
      timeZone: 'Asia/Kolkata',
      isActive: true,
      mappedEmployeeCount: 0,
      status: 'Never connected',
    }] });
    render(<AttendanceMachineManagement role="hr" />);

    expect(await screen.findByText('Work location is inactive')).toBeInTheDocument();
    expect(screen.getByText('No mapped employees')).toBeInTheDocument();
  });

  it('shows all machine mappings for the selected employee', async () => {
    configureMachineData();
    mocks.employeeMappings.mockResolvedValue({ items: [{
      _id: 'mapping-1',
      employee: { _id: 'employee-1', employeeId: '1001', name: 'Aarav Sharma', role: 'employee', isActive: true },
      machine: { _id: 'machine-2', name: 'Mumbai terminal', serialNumber: 'MUM001', workLocation: { _id: 'loc-2', name: 'Mumbai office' } },
      deviceUserId: '9',
      attendanceMode: 'either',
      isActive: true,
      lastPunchAt: '2026-12-14T08:00:00.000Z',
    }] });
    render(<AttendanceMachineManagement role="admin" />);

    fireEvent.change(await screen.findByLabelText('Employee'), { target: { value: '1001' } });

    expect(await screen.findByText(/Mumbai terminal/)).toBeInTheDocument();
    expect(mocks.employeeMappings).toHaveBeenCalledWith('employee-1');
  });

  it('lets Admin map an unmapped punch and immediately retry it', async () => {
    configureMachineData();
    mocks.review.mockResolvedValue({ items: [{
      _id: 'punch-2',
      machine: { _id: 'machine-1', name: 'Delhi terminal', serialNumber: 'JYK8250300141' },
      serialNumber: 'JYK8250300141',
      deviceUserId: '9',
      deviceTime: '2026-12-14T02:30:00.000Z',
      serverTime: '2026-12-14T02:30:02.000Z',
      verifyType: 'face',
      status: 'unmapped',
      reason: 'No active employee mapping exists for this device user ID.',
      clockDrift: false,
      clockDriftMs: 2000,
      lowConfidence: false,
    }] });
    render(<AttendanceMachineManagement role="admin" />);

    const employeeSelect = await screen.findByLabelText('Employee for punch 9');
    fireEvent.change(employeeSelect, { target: { value: '1001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Map & retry' }));

    await waitFor(() => expect(mocks.createMapping).toHaveBeenCalledWith('machine-1', {
      employeeId: '1001',
      deviceUserId: '9',
      attendanceMode: 'either',
    }));
    expect(mocks.retryPunch).toHaveBeenCalledWith('punch-2');
  });
});
