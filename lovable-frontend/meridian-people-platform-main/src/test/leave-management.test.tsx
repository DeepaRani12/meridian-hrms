import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LeaveManagement } from '@/components/meridian/leave-management';
import { TOKEN_KEY } from '@/lib/api';

const type = { code: 'cl', name: 'Casual Leave (CL)', isPaid: true, annualEntitlementDays: 12, monthlyAccrualDays: 1, carryForwardAllowed: false, carryForwardLimitDays: 0, encashmentAllowed: false, encashmentLimitDays: 0, maxBalanceDays: 12, minNoticeDays: 0, attachmentRequired: false, requiresApproval: true, balanceTracked: true, isStatutory: false, isConfigurable: true, isActive: true };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
let savedPolicy = false;

beforeEach(() => {
  savedPolicy = false;
  localStorage.setItem(TOKEN_KEY, 'leave-test-token');
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/leave/policy')) { if (init?.method === 'PATCH') savedPolicy = true; return json({ policy: { isConfigured: true, approvalStatus: savedPolicy ? 'company_approved' : 'proposed', leaveTypes: [type] } }); }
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
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/leave/requests/me');
    expect(paths).toContain('/api/leave/balances/me');
    expect(paths).not.toContain('/api/leave/requests');
    expect(paths).not.toContain('/api/leave/balances');
    expect(screen.queryByRole('heading', { name: 'Leave policy administration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Holiday calendar administration' })).not.toBeInTheDocument();
  });

  it('saves the Admin-edited policy through the authenticated API and auto-approves it', async () => {
    render(<LeaveManagement role="admin" />);
    expect(await screen.findByText('Policy is awaiting company approval')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save and approve policy' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => new URL(String(input)).pathname === '/api/leave/policy' && (init as RequestInit).method === 'PATCH')).toBe(true));
    const call = fetchMock.mock.calls.find(([input, init]) => new URL(String(input)).pathname === '/api/leave/policy' && (init as RequestInit).method === 'PATCH');
    expect(JSON.parse(String((call?.[1] as RequestInit).body)).leaveTypes[0]).toMatchObject({ code: 'cl', encashmentAllowed: false, carryForwardAllowed: false });
    expect(await screen.findByText('Leave policy saved and approved by Admin.')).toBeInTheDocument();
    expect(await screen.findByText(/Approved by Admin/)).toBeInTheDocument();
  });

  it('renders server errors with a retry action rather than false empty success', async () => {
    let fail = true;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/leave/policy') && fail) { fail = false; return json({ message: 'Leave service unavailable' }, 503); }
      if (path.endsWith('/leave/policy')) return json({ policy: { isConfigured: true, approvalStatus: 'company_approved', leaveTypes: [type] } });
      if (path.endsWith('/leave/requests/me')) return json({ items: [] });
      if (path.endsWith('/leave/balances/me')) return json({ year: 2026, balances: [] });
      if (path.endsWith('/leave/ledger/me')) return json({ items: [] });
      return json({ items: [] });
    });
    render(<LeaveManagement role="employee" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Leave service unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Apply for leave')).toBeInTheDocument();
  });
});
