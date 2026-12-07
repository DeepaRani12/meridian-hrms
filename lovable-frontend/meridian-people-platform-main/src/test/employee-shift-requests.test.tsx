import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShiftManagement } from '@/components/meridian/shift-management';
import { TOKEN_KEY } from '@/lib/api';

const currentShift = { _id: 'shift-current', name: 'Day Shift', startTime: '09:00', endTime: '17:00', endsNextDay: false, breakMinutes: 30, gracePeriodMinutes: 5, workDays: [1, 2, 3, 4, 5], isActive: true };
const requestedShift = { ...currentShift, _id: 'shift-requested', name: 'Evening Shift', startTime: '12:00', endTime: '20:00' };
const assignment = { _id: 'assignment-1', employee: 'employee-1', shift: currentShift, effectiveFrom: '2025-01-01', effectiveTo: null, assignedBy: 'admin-1' };
const requestRecord = (status: 'pending' | 'approved' | 'rejected' | 'cancelled' = 'pending') => ({
  _id: 'shift-request-1', employee: { _id: 'employee-1', name: 'Test Employee', employeeId: 'EMP-TEST' }, currentAssignment: 'assignment-1', currentShift,
  requestedShift, startDate: '2026-12-10', endDate: '2026-12-10', reason: 'Schedule conflict', status,
  decisionHistory: [{ action: 'submitted', actor: 'employee-1', at: '2026-12-01T10:00:00.000Z' }], createdAt: '2026-12-01T10:00:00.000Z',
});
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
let requests: ReturnType<typeof requestRecord>[];

beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'shift-test-token');
  requests = [];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)); const path = url.pathname;
    if (path.endsWith('/shift-assignments/me')) return json({ items: [assignment], currentAssignment: assignment, asOfDate: '2026-12-05', timeZoneConfigured: true });
    if (path.endsWith('/shift-change-requests/me')) return json({ items: requests });
    if (path.endsWith('/shifts/available')) return json({ items: [currentShift, requestedShift] });
    if (path.endsWith('/shift-change-requests') && init?.method === 'POST') {
      const item = requestRecord(); requests = [item]; return json({ item }, 201);
    }
    if (path.endsWith('/shift-change-requests/shift-request-1/cancel')) {
      const item = requestRecord('cancelled'); requests = [item]; return json({ item });
    }
    return json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('employee shift change requests', () => {
  it('opens the request form, uses the current assignment read-only and submits to the employee endpoint', async () => {
    render(<ShiftManagement role="employee" />);
    expect(await screen.findByText('Shift Management')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request Shift Change' }));
    expect(screen.getByLabelText('Current assigned shift')).toHaveValue('Day Shift (09:00-17:00)');
    fireEvent.change(screen.getByLabelText('Requested shift'), { target: { value: requestedShift._id } });
    fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Schedule conflict' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit shift change request' }));
    expect(await screen.findByText(/Shift change request submitted for review/)).toBeInTheDocument();
    expect(await screen.findByText(/Day Shift.*Evening Shift/)).toBeInTheDocument();
    expect(screen.getByText(/Submitted:/)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname === '/api/shift-change-requests' && (init as RequestInit).method === 'POST')).toBe(true));
    const post = fetchMock.mock.calls.find(([input, init]) => new URL(String(input)).pathname === '/api/shift-change-requests' && (init as RequestInit).method === 'POST');
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({ requestedShiftId: requestedShift._id, startDate: '2026-12-10', reason: 'Schedule conflict' });
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).pathname === '/api/shift-assignments/me')).toBe(true);
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).pathname === '/api/shifts/available')).toBe(true);
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).pathname === '/api/shifts')).toBe(false);
    expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname === '/api/shift-change-requests' && !(init as RequestInit | undefined)?.method)).toBe(false);
  });

  it('allows cancelling only pending requests and refreshes history after cancellation', async () => {
    requests = [requestRecord()];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ShiftManagement role="employee" />);
    expect(await screen.findByText('Schedule conflict')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(await screen.findByText('Cancelled', { selector: 'span' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname.endsWith('/shift-change-requests/shift-request-1/cancel') && (init as RequestInit).method === 'POST')).toBe(true);
  });

  it('shows a specific no-assignment state without treating it as authorization failure', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/shift-assignments/me')) return json({ items: [], currentAssignment: null, asOfDate: '2026-12-05', timeZoneConfigured: true });
      if (path.endsWith('/shift-change-requests/me')) return json({ items: [] });
      if (path.endsWith('/shifts/available')) return json({ items: [requestedShift] });
      return json({ items: [] });
    });
    render(<ShiftManagement role="employee" />);
    expect(await screen.findByText('No shift has been assigned to you yet. Please contact HR.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request Shift Change' }));
    expect(screen.getByLabelText('Current assigned shift')).toHaveValue('No shift has been assigned to you yet. Please contact HR.');
  });

  it('shows genuine permission errors without offering a misleading retry action', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/shifts/available')) return json({ message: 'Access denied' }, 403);
      if (path.endsWith('/shift-assignments/me')) return json({ items: [], currentAssignment: null, asOfDate: '2026-12-05', timeZoneConfigured: true });
      if (path.endsWith('/shift-change-requests/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<ShiftManagement role="employee" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('does not have permission');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it.each([
    { status: 401, message: 'Your session has expired or authentication is required.', retry: false },
    { status: 404, message: 'Shift resource not found.', retry: false },
    { status: 500, message: 'Temporary server failure.', retry: true },
  ])('handles HTTP $status distinctly', async ({ status, message, retry }) => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/shifts/available')) return json({ message: status === 401 ? 'Session expired' : message }, status);
      if (path.endsWith('/shift-assignments/me')) return json({ items: [], currentAssignment: null, asOfDate: '2026-12-05', timeZoneConfigured: true });
      if (path.endsWith('/shift-change-requests/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<ShiftManagement role="employee" />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(status === 401 ? 'session has expired' : message);
    expect(Boolean(screen.queryByRole('button', { name: 'Retry' }))).toBe(retry);
    if (status === 401) expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('offers retry when the API cannot be reached', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/shifts/available')) throw new TypeError('offline');
      if (path.endsWith('/shift-assignments/me')) return json({ items: [], currentAssignment: null, asOfDate: '2026-12-05', timeZoneConfigured: true });
      if (path.endsWith('/shift-change-requests/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<ShiftManagement role="employee" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('API is unavailable');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
