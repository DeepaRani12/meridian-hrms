import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PayrollManagement } from '@/components/meridian/payroll-management';
import { TOKEN_KEY } from '@/lib/api';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'payroll-test-token');
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/payroll/settings')) return json({ settings: { isConfigured: true, standardDailyHours: 8, workingDaysMode: 'fixed', fixedWorkingDays: 26, weeklyOffDays: [0], missingAttendanceTreatment: 'block', deductionsProration: 'full_month', overtimeEnabled: false, overtimeMultiplier: 1, overtimeMinMinutesPerDay: 30, maxOvertimeHoursPerMonth: 0, halfDayDeductionFactor: 0.5, currency: 'INR' } });
    if (path.endsWith('/salary-structures/me')) return json({ items: [] });
    if (path.endsWith('/payroll/me')) return json({ items: [] });
    if (path.endsWith('/salary-structures')) return json({ items: [] });
    if (path.endsWith('/payroll/precheck')) return json({ month: '2026-12', employeeCount: 0, blockedEmployeeCount: 0, counts: {}, items: [] });
    if (path.endsWith('/employees')) return json({ items: [], total: 0, page: 1, pages: 1 });
    if (path.endsWith('/payroll/generate')) return json({ run: { _id: 'run1', month: '2026-12', status: 'calculated', eligibleEmployeeCount: 0, calculatedEmployeeCount: 0, issues: [] }, items: [] });
    if (path === '/api/payroll') return json({ items: [], run: null });
    return json({ items: [], run: null });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('PayrollManagement', () => {
  it('shows policy and salary structure controls to Admin, and calls real monthly generation', async () => {
    render(<PayrollManagement role="admin" />);
    expect(await screen.findByText('Payroll policy')).toBeInTheDocument();
    expect(screen.getByText('Salary structures')).toBeInTheDocument();
    const calculate = screen.getByRole('button', { name: 'Calculate monthly payroll' });
    fireEvent.click(calculate);
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname.endsWith('/payroll/generate') && (init as RequestInit).method === 'POST')).toBe(true));
    expect(await screen.findByText(/Payroll calculation finished/)).toBeInTheDocument();
  });

  it('does not expose policy or salary-structure authoring to HR while allowing payroll generation', async () => {
    render(<PayrollManagement role="hr" />);
    expect(await screen.findByText('Salary structures')).toBeInTheDocument();
    expect(screen.queryByText('Payroll policy')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save salary structure' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calculate monthly payroll' })).toBeEnabled();
  });

  it('shows payroll blockers with links to salary and holiday setup fixes', async () => {
    const navigate = vi.fn();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/payroll/precheck')) return json({
        month: '2026-12', employeeCount: 1, blockedEmployeeCount: 1,
        counts: { missing_structure: 1, missing_holiday_calendar: 1 },
        items: [{
          employee: { _id: 'employee-1', name: 'Aarav Sharma', employeeId: '1001', role: 'employee', department: 'Engineering' },
          blockers: [
            { code: 'missing_structure', message: 'No active salary structure covers this payroll month.', fixPage: 'payroll' },
            { code: 'missing_holiday_calendar', message: 'No active holiday calendar applies to this employee.', fixPage: 'leave' },
          ],
        }],
      });
      if (path.endsWith('/payroll/settings')) return json({ settings: { isConfigured: true, standardDailyHours: 8, workingDaysMode: 'fixed', fixedWorkingDays: 26, weeklyOffDays: [0], missingAttendanceTreatment: 'block', deductionsProration: 'full_month', overtimeEnabled: false, overtimeMultiplier: 1, overtimeMinMinutesPerDay: 30, maxOvertimeHoursPerMonth: 0, halfDayDeductionFactor: 0.5, currency: 'INR' } });
      if (path.endsWith('/salary-structures')) return json({ items: [] });
      if (path.endsWith('/employees')) return json({ items: [], total: 0, page: 1, pages: 1 });
      if (path === '/api/payroll') return json({ items: [], run: null });
      return json({ items: [] });
    });
    render(<PayrollManagement role="hr" onNavigate={navigate} />);
    expect(await screen.findByText('No active salary structure covers this payroll month.')).toBeInTheDocument();
    expect(screen.getByText('No active holiday calendar applies to this employee.')).toBeInTheDocument();
    const fixButtons = screen.getAllByRole('button', { name: 'Fix' });
    fireEvent.click(fixButtons[1]!);
    expect(navigate).toHaveBeenCalledWith('leave');
  });

  it('loads only own salary structures and finalized payslips for an employee', async () => {
    render(<PayrollManagement role="employee" />);
    expect(await screen.findByText('My salary structures')).toBeInTheDocument();
    expect(screen.getByText('No finalized payslips are available.')).toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/salary-structures/me');
    expect(paths).toContain('/api/payroll/me');
    expect(paths).not.toContain('/api/payroll');
  });
});
