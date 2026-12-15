import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ReportsManagement } from '@/components/meridian/reports-management';
import { TOKEN_KEY } from '@/lib/api';

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'report-test-token');
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/locations')) return json({ items: [{ _id: 'loc-1', name: 'HQ', isActive: true }] });
    if (url.pathname.endsWith('/reports/attendance')) return json({
      rows: [{ employeeId: 'employee-1', name: 'Aarav Sharma', employeeCode: '1001', role: 'employee', department: 'Engineering', present: 18, absent: 1, late: 2, leave: 1, overtimeHours: 0, attendancePercent: 90, scheduledDays: 20, otherLocationPunches: 1 }],
      daily: [{ date: '2026-11-01', present: 1, absent: 0, late: 0, leave: 0, overtimeHours: 0, attendancePercent: 100, scheduledDays: 1 }],
      employeeDaily: url.searchParams.has('trendEmployeeId') ? [{ employeeId: 'employee-1', name: 'Aarav Sharma', department: 'Engineering', daily: [] }] : [],
      departments: ['Engineering'],
    });
    return json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe('ReportsManagement', () => {
  it('filters reports by location and attendance source and displays other-location punch counts', async () => {
    render(<ReportsManagement role="admin" />);
    expect(await screen.findByText('Aarav Sharma · 1001')).toBeInTheDocument();
    const reportRow = screen.getByText('Aarav Sharma · 1001').closest('tr');
    expect(reportRow).not.toBeNull();
    expect(within(reportRow as HTMLElement).getAllByText('1', { selector: 'td' })).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Report location'), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText('Report source'), { target: { value: 'machine' } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input));
      return url.pathname.endsWith('/reports/attendance') && url.searchParams.get('location') === 'loc-1' && url.searchParams.get('source') === 'machine';
    })).toBe(true));
  });
});
