import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listMachines: vi.fn(),
  listLocations: vi.fn(),
  policy: vi.fn(),
  mappings: vi.fn(),
  punches: vi.fn(),
  review: vi.fn(),
  retryPunch: vi.fn(),
  dismissPunch: vi.fn(),
  employees: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://hrms.example.test/api',
  attendanceMachineApi: {
    list: mocks.listMachines,
    mappings: mocks.mappings,
    punches: mocks.punches,
    review: mocks.review,
    retryPunch: mocks.retryPunch,
    dismissPunch: mocks.dismissPunch,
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
  mocks.punches.mockResolvedValue({ items: [] });
  mocks.review.mockResolvedValue({ items: [] });
  mocks.retryPunch.mockResolvedValue({ status: 'processed' });
  mocks.dismissPunch.mockResolvedValue({ status: 'dismissed' });
  mocks.employees.mockResolvedValue({ items: [], pages: 1 });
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
});
