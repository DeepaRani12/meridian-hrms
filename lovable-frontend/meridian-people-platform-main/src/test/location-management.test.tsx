import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listLocations: vi.fn(),
  policy: vi.fn(),
  assignments: vi.fn(),
  employees: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  employeeApi: { list: mocks.employees },
  locationApi: {
    list: mocks.listLocations,
    policy: mocks.policy,
    assignments: mocks.assignments,
    create: mocks.create,
    update: vi.fn(),
    updatePolicy: vi.fn(),
    deactivate: vi.fn(),
    createAssignment: vi.fn(),
  },
}));

import { LocationManagement } from '@/components/meridian/management';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function configureEmptyLocations() {
  mocks.listLocations.mockResolvedValue({ items: [] });
  mocks.policy.mockResolvedValue({ policy: { isConfigured: false, timeZone: 'Asia/Kolkata', attendanceMode: null, maxLocationAccuracyMeters: null, gracePeriodMinutes: null, standardDailyHours: null, configurationIssues: [] } });
  mocks.assignments.mockResolvedValue({ items: [] });
  mocks.employees.mockResolvedValue({ items: [], pages: 1 });
}

describe('admin work location setup', () => {
  it('captures high-accuracy coordinates and warns when reported accuracy is over 100 metres', async () => {
    configureEmptyLocations();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 28.6139, longitude: 77.209, accuracy: 135 } as GeolocationCoordinates,
    } as GeolocationPosition));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    render(<LocationManagement role="admin" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Use my current location' }));

    expect(await screen.findByText('Location captured. Accuracy about 135 metres')).toBeInTheDocument();
    expect(screen.getByText('This reading is not precise. Try again on a phone while standing at the entrance.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Google Maps' })).toHaveAttribute('href', 'https://www.google.com/maps?q=28.6139,77.209');
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    expect(screen.getByText('Advanced: enter coordinates manually').closest('details')).not.toHaveAttribute('open');
  });

  it('provides a plain HTTPS requirement and does not request geolocation on an insecure page', async () => {
    configureEmptyLocations();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    render(<LocationManagement role="admin" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Use my current location' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Location capture works only on HTTPS or localhost.'));
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });
});
