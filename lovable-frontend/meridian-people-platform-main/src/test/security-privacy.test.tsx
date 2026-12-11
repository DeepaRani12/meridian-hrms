import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, useParams } from '@tanstack/react-router';
import type { ApiUser } from '@/lib/api';

const mocks = vi.hoisted(() => ({ privacyGet: vi.fn(), auditList: vi.fn() }));
vi.mock('@/lib/api', () => ({
  privacyApi: { get: mocks.privacyGet },
  auditApi: { list: mocks.auditList },
}));

import { SecurityPrivacyPage } from '@/components/meridian/security-privacy';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function renderPage(role: ApiUser['role']) {
  const rootRoute = createRootRoute();
  const securityRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/workspace/$role/$page',
    component: () => {
      const params = useParams({ from: '/workspace/$role/$page' });
      return <SecurityPrivacyPage role={params.role as ApiUser['role']} />;
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([securityRoute]),
    history: createMemoryHistory({ initialEntries: [`/workspace/${role}/security`] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
}

describe('security and privacy page visibility', () => {
  it.each(['employee', 'hr'] as const)('shows the notice but not the audit trail to %s', async (role) => {
    mocks.privacyGet.mockResolvedValue({ settings: { companyName: 'Example Co', privacyRetentionText: '', privacyContactName: '', privacyContactEmail: '', privacyLastUpdated: null } });
    renderPage(role);

    expect(await screen.findByRole('heading', { name: 'Privacy notice · Example Co' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Biometric data' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Security and business audit trail' })).not.toBeInTheDocument();
    expect(mocks.auditList).not.toHaveBeenCalled();
  });

  it('shows the existing audit trail after the notice to Admin only', async () => {
    mocks.privacyGet.mockResolvedValue({ settings: { companyName: '', privacyRetentionText: '', privacyContactName: '', privacyContactEmail: '', privacyLastUpdated: null } });
    mocks.auditList.mockResolvedValue({ items: [], total: 0, page: 1, pages: 0 });
    await renderPage('admin');

    expect(await screen.findByRole('heading', { name: 'Security and business audit trail' })).toBeInTheDocument();
    expect(screen.getByText('What data we collect')).toBeInTheDocument();
    expect(mocks.auditList).toHaveBeenCalled();
  });
});
