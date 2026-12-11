import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listMachines: vi.fn(),
  listLocations: vi.fn(),
  policy: vi.fn(),
  mappings: vi.fn(),
  employees: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://hrms.example.test/api',
  attendanceMachineApi: { list: mocks.listMachines, mappings: mocks.mappings },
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
});
