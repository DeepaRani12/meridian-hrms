import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LeaveManagement } from '@/components/meridian/leave-management';
import { TOKEN_KEY } from '@/lib/api';

const type = { code: 'cl', name: 'Casual Leave (CL)', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
let policy: { isConfigured: boolean; approvalStatus: 'proposed' | 'company_approved'; approvedBy?: { _id: string; name: string }; approvedAt?: string; leaveTypes: typeof type[] };

beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'leave-test-token');
  policy = { isConfigured: true, approvalStatus: 'proposed', leaveTypes: [type] };
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/leave/policy') && init?.method === 'PATCH') {
      policy = { ...policy, approvalStatus: 'company_approved', approvedBy: { _id: 'admin-1', name: 'Rohan Kapoor' }, approvedAt: '2026-12-01T10:00:00.000Z' };
      return json({ policy });
    }
    if (path.endsWith('/leave/policy')) return json({ policy });
    if (path.endsWith('/leave/calendar/days')) return json({ calendar: { code: 'default', name: 'Default calendar' }, days: [{ date: '2026-12-10', kind: 'working', fraction: 1 }], requestedDays: 1 });
    if (path.endsWith('/leave/requests') && init?.method === 'POST') return json({ item: { _id: 'leave-request-1', requestedDays: 1 } }, 201);
    if (path.endsWith('/leave/requests/me') || path.endsWith('/leave/requests')) return json({ items: [] });
    if (path.endsWith('/leave/balances/me')) return json({ year: 2026, balances: [{ leaveTypeCode: 'cl', name: type.name, isPaid: true, balanceTracked: true, balanceDays: 4, annualEntitlementDays: 12, monthlyAccrualDays: 1 }] });
    if (path.endsWith('/leave/ledger/me')) return json({ items: [] });
    if (path.endsWith('/leave/balances')) return json({ items: [] });
    if (path.endsWith('/leave/calendars')) return json({ items: [] });
    if (path.endsWith('/leave/holidays')) return json({ items: [] });
    if (path.endsWith('/locations')) return json({ items: [] });
    return json({ items: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('LeaveManagement', () => {
  it('loads personal balances and history through employee-scoped endpoints only', async () => {
    render(<LeaveManagement role="employee" />);
    expect(await screen.findByText('My leave balance')).toBeInTheDocument();
    expect(screen.getByText('4 days')).toBeInTheDocument();
    expect(screen.getByText('My leave history')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply for Leave' })).toBeInTheDocument();
    expect(screen.queryByText(/Proposed defaults are not saved yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/PROPOSED POLICY/)).not.toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/leave/requests/me');
    expect(paths).toContain('/api/leave/balances/me');
    expect(paths).not.toContain('/api/leave/requests');
    expect(paths).not.toContain('/api/leave/balances');
    expect(screen.queryByRole('heading', { name: 'Leave policy administration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Holiday calendar administration' })).not.toBeInTheDocument();
  });

  it('saves the Admin-edited policy and reflects company approval recorded by the server', async () => {
    render(<LeaveManagement role="admin" />);
    expect(await screen.findByText('Legacy policy record — approval is still required.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save policy and record company approval' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname === '/api/leave/policy' && (init as RequestInit).method === 'PATCH')).toBe(true));
    const call = fetchMock.mock.calls.find(([input, init]) => new URL(String(input)).pathname === '/api/leave/policy' && (init as RequestInit).method === 'PATCH');
    expect(JSON.parse(String((call?.[1] as RequestInit).body)).leaveTypes[0]).toMatchObject({ code: 'cl', encashmentAllowed: false, carryForwardAllowed: false });
    expect(await screen.findByText('Leave policy saved. Company approval was recorded. This is not a legal compliance certification.')).toBeInTheDocument();
    expect(await screen.findByText(/Approved by Rohan Kapoor on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve policy' })).not.toBeInTheDocument();
  });

  it('keeps the legacy approval action only while the stored policy is proposed', async () => {
    render(<LeaveManagement role="admin" />);
    expect(await screen.findByRole('button', { name: 'Approve policy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save policy and record company approval' })).toBeInTheDocument();
  });

  it('renders server errors with a retry action rather than false empty success', async () => {
    let fail = true;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/leave/policy') && fail) { fail = false; return json({ message: 'Leave service unavailable' }, 503); }
      if (path.endsWith('/leave/policy')) return json({ policy: { isConfigured: true, approvalStatus: 'proposed', leaveTypes: [type] } });
      if (path.endsWith('/leave/requests/me')) return json({ items: [] });
      if (path.endsWith('/leave/balances/me')) return json({ year: 2026, balances: [] });
      if (path.endsWith('/leave/ledger/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<LeaveManagement role="employee" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Leave service unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Apply for Leave' })).toBeInTheDocument();
  });

  it('opens, validates, previews, submits and refreshes a real employee leave request', async () => {
    render(<LeaveManagement role="employee" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Apply for Leave' }));
    fireEvent.change(screen.getByLabelText('Leave type'), { target: { value: 'cl' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Personal appointment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview working days' }));
    expect(await screen.findByText(/1 leave day/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByText(/Leave request submitted for 1 working day/)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname === '/api/leave/requests' && (init as RequestInit).method === 'POST')).toBe(true));
    const post = fetchMock.mock.calls.find(([input, init]) => new URL(String(input)).pathname === '/api/leave/requests' && (init as RequestInit).method === 'POST');
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({ leaveTypeCode: 'cl', startDate: '2026-12-10', endDate: '2026-12-10', reason: 'Personal appointment' });
    expect(fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname === '/api/leave/requests/me').length).toBeGreaterThan(1);
    expect(screen.queryByRole('heading', { name: 'Apply for leave' })).not.toBeInTheDocument();
  });

  it('shows an employee-safe contact HR message and disables applications when no policy exists', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/leave/policy')) return json({ policy: { isConfigured: false, approvalStatus: 'proposed', leaveTypes: [] } });
      if (path.endsWith('/leave/requests/me')) return json({ items: [] });
      if (path.endsWith('/leave/balances/me')) return json({ year: 2026, balances: [] });
      if (path.endsWith('/leave/ledger/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<LeaveManagement role="employee" />);
    expect(await screen.findByText('Your leave policy has not been configured yet. Please contact HR.')).toBeInTheDocument();
    expect(screen.queryByText(/Proposed defaults are not saved yet/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply for Leave' })).toBeDisabled();
  });
});
