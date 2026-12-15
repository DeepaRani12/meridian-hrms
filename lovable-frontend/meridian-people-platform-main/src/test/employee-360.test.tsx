import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  profile360: vi.fn(),
  employeeReadiness: vi.fn(),
  locations: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  employeeApi: { profile360: mocks.profile360 },
  setupApi: { employeeReadiness: mocks.employeeReadiness },
  locationApi: { list: mocks.locations },
}));

import { Employee360Profile, EmployeeSetupReadinessPanel } from '@/components/meridian/employee-360';

afterEach(() => vi.clearAllMocks());

describe('Employee 360 management UI', () => {
  it('shows readiness counts and quick links for missing setup', async () => {
    mocks.locations.mockResolvedValue({ items: [{ _id: 'loc-1', name: 'HQ' }] });
    mocks.employeeReadiness.mockResolvedValue({
      year: 2026,
      employeeCount: 1,
      needsSetupCount: 1,
      counts: { shift: { label: 'Shifts', missing: 1 } },
      items: [{
        employee: { _id: 'employee-1', employeeId: '1001', name: 'A Person', department: 'Operations', primaryWorkLocation: null },
        checks: [
          { key: 'shift', label: 'Shift assigned', complete: false, page: 'shifts' },
          { key: 'machine', label: 'Machine mapped', complete: true, page: 'devices' },
        ],
      }],
    });
    const navigate = vi.fn();
    render(<EmployeeSetupReadinessPanel onNavigate={navigate} />);

    expect(await screen.findByText('Employees needing setup')).toBeInTheDocument();
    expect(screen.getByText('Need setup')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Shift assigned' }));
    expect(navigate).toHaveBeenCalledWith('shifts');
    expect(mocks.employeeReadiness).toHaveBeenCalledWith({});
  });

  it('shows the 360 summary and routes fixes to existing screens', async () => {
    mocks.profile360.mockResolvedValue({
      employee: {
        _id: 'employee-1', employeeId: '1001', name: 'A Person', email: 'person@example.test',
        department: 'Operations', designation: 'Analyst', role: 'employee', isActive: true,
        faceEnrolled: false, primaryWorkLocation: { _id: 'loc-1', name: 'HQ', type: 'office', isActive: true },
      },
      month: '2026-12',
      shift: { _id: 'shift-1', name: 'Day shift', startTime: '09:00', endTime: '17:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 10, workDays: [1, 2, 3, 4, 5], isActive: true },
      attendanceMode: 'office_machine',
      machineMappings: [],
      lastMachinePunch: null,
      attendanceSummary: { days: 2, present: 2, absent: 0, hours: 16 },
      leaveBalances: [{ leaveTypeCode: 'annual', name: 'Annual', balanceDays: 4, balanceExists: true }],
      salaryStructure: null,
      latestPayroll: { month: '2026-11', status: 'finalized' },
      setup: [{ key: 'salary', label: 'Salary structure active', complete: false, page: 'payroll' }],
    });
    const navigate = vi.fn();
    const onBack = vi.fn();
    render(<Employee360Profile employeeId="1001" onNavigate={navigate} onBack={onBack} />);

    expect(await screen.findByText('Employee 360')).toBeInTheDocument();
    expect(screen.getByText('1001 · Operations · Analyst')).toBeInTheDocument();
    expect(screen.getByText('2026-11 · finalized')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fix' }));
    expect(navigate).toHaveBeenCalledWith('payroll');
    fireEvent.click(screen.getByRole('button', { name: 'Back to employees' }));
    expect(onBack).toHaveBeenCalled();
    await waitFor(() => expect(mocks.profile360).toHaveBeenCalledWith('1001', expect.any(String)));
  });
});
