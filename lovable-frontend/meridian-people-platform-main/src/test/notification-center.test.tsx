import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NotificationBell } from '@/components/meridian/notification-center';
import { TOKEN_KEY } from '@/lib/api';

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
let unread = 2;
beforeEach(() => {
  unread = 2; localStorage.setItem(TOKEN_KEY, 'notifications-test-token');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/notifications/unread-count')) return json({ count: unread });
    if (path.endsWith('/notifications/read-all')) { unread = 0; return json({ modified: 2 }); }
    return json({ items: [{ _id: 'n1', title: 'Notice', body: 'Message', audience: 'all', recipients: [], isRead: false, createdAt: new Date().toISOString() }] });
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('notification bell', () => {
  it('shows unread count and refreshes it after mark-all-read', async () => {
    render(<NotificationBell role="employee" />);
    expect(await screen.findByText('2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(screen.queryByText('2')).not.toBeInTheDocument());
  });
});
