import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ManagementOverview } from '@/components/meridian/operations-overview';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function installReportResponse(daily: Array<{ date: string; present: number; absent: number; late: number; leave: number; overtimeHours: number; attendancePercent: number; scheduledDays: number }>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/dashboard')) return new Response(JSON.stringify({
      totalEmployees: 4, activeEmployees: 4, presentToday: 2, attendancePolicyConfigured: true,
      faceEnrolled: 0, failedAttemptsToday: 0, recent: [],
      locationId: null, machinesOnline: 2, machinesOffline: 1, unmappedPunchesInReview: 4, employeesNeedingSetup: 3,
      locations: [{ _id: 'loc-1', name: 'HQ', isActive: true }],
      locationSummaries: [{ location: { _id: 'loc-1', name: 'HQ' }, employeeCount: 4, machinesOnline: 2, machinesOffline: 1, presentToday: 3, absentToday: 1 }],
    }));
    if (path.endsWith('/attendance/policy')) return new Response(JSON.stringify({ policy: { isConfigured: true, timeZone: 'UTC' } }));
    if (path.endsWith('/reports/attendance')) return new Response(JSON.stringify({ rows: [], daily, employeeDaily: [], departments: [], range: { from: daily[0]?.date, to: daily[0]?.date } }));
    throw new Error(`Unexpected API request: ${path}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ManagementOverview attendance breakdown', () => {
  it('renders real daily totals returned by the attendance report', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    installReportResponse([{ date: today, present: 6, absent: 2, late: 1, leave: 1.5, overtimeHours: 0, attendancePercent: 75, scheduledDays: 10 }]);
    render(<ManagementOverview role="admin" />);

    const present = await screen.findByText('Present', { selector: 'p' });
    expect(within(present.closest('article') as HTMLElement).getByText('6')).toBeInTheDocument();
    expect(within(screen.getByText('Absent', { selector: 'p' }).closest('article') as HTMLElement).getByText('2')).toBeInTheDocument();
    expect(within(screen.getByText('Late arrivals', { selector: 'p' }).closest('article') as HTMLElement).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByText('On leave', { selector: 'p' }).closest('article') as HTMLElement).getByText('1.5')).toBeInTheDocument();
    expect(screen.getByText('Attendance records today (all statuses)')).toBeInTheDocument();
    expect(screen.getByText('Machines online')).toBeInTheDocument();
    expect(within(screen.getByText('Active staff accounts', { selector: 'p' }).closest('article') as HTMLElement).getByText('4')).toBeInTheDocument();
    expect(screen.getByText('TODAY ABSENT')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('HQ')).toBeInTheDocument();
  });

  it('shows an empty state instead of inventing attendance totals when the report has no day data', async () => {
    installReportResponse([]);
    render(<ManagementOverview role="hr" />);

    expect(await screen.findByText('No scheduled attendance data is available for today.')).toBeInTheDocument();
    expect(screen.queryByText('Present', { selector: 'p' })).not.toBeInTheDocument();
  });

  it('filters live dashboard counts and location summaries by the selected location', async () => {
    const fetchMock = installReportResponse([]);
    render(<ManagementOverview role="admin" />);
    await screen.findByText('Per-location summary');
    fireEvent.change(screen.getByLabelText('Dashboard location'), { target: { value: 'loc-1' } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get('location') === 'loc-1')).toBe(true));
  });
});
