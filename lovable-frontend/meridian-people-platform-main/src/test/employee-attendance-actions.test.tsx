import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DeviceAttendanceAction } from '@/components/meridian/device-authentication';
import { FaceAttendanceSummary, FaceRecognition } from '@/components/meridian/face-recognition';
import { TOKEN_KEY } from '@/lib/api';

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'test-token');
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: vi.fn() } });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/attendance/policy')) return json({ policy: { isConfigured: true, timeZone: 'Asia/Kolkata', attendanceMode: 'office_only', maxLocationAccuracyMeters: 100, gracePeriodMinutes: 0, standardDailyHours: 8 } });
    if (path.endsWith('/attendance/me')) return json({ items: [{ _id: 'attendance-today', employee: 'self', date: today, checkIn: new Date().toISOString(), method: 'device', workingHours: 0, status: 'present' }] });
    if (path.endsWith('/devices')) return json({ items: [{ id: 'device-1', label: 'Test device', deviceType: 'singleDevice', backedUp: false, createdAt: new Date().toISOString() }] });
    if (path.endsWith('/face/status/me')) return json({ enrolled: false, storedEnrollment: false, available: true, status: 'not-enrolled', enrolledAt: null, consentGivenAt: null, consentVersion: null, currentConsentVersion: '2026-12-01-v1', modelVersion: '@vladmandic/face-api@1.7.15/face-recognition-net' });
    return json({ items: [] });
  }));
});

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe('employee attendance actions', () => {
  it('shows separate actions and enables only the server-state-appropriate punch', async () => {
    render(<DeviceAttendanceAction onRecorded={() => undefined} />);
    const punchIn = await screen.findByRole('button', { name: 'Punch In' });
    const punchOut = screen.getByRole('button', { name: 'Punch Out' });
    expect(punchIn).toBeDisabled();
    expect(punchOut).toBeEnabled();
    expect(screen.getByText('Checked in')).toBeInTheDocument();
  });

  it('keeps punches disabled until the employee registers a device authenticator', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/attendance/policy')) return json({ policy: { isConfigured: true, timeZone: 'Asia/Kolkata' } });
      if (path.endsWith('/attendance/me')) return json({ items: [{ _id: 'attendance-today', employee: 'self', date: today, checkIn: new Date().toISOString(), method: 'device', workingHours: 0, status: 'present' }] });
      return json({ items: [] });
    }));
    render(<DeviceAttendanceAction onRecorded={() => undefined} />);
    expect(await screen.findByText(/Register a device authenticator/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Punch Out' })).toBeDisabled();
  });

  it('offers enrollment and punch actions when the backend reports matching available', async () => {
    const fetchMock = vi.mocked(fetch);
    render(<FaceRecognition user={{ id: 'user-self', name: 'Test Employee', email: 'employee@example.test', employeeId: 'EMP-TEST', role: 'employee' }} />);
    expect(await screen.findByRole('tab', { name: 'Face enrollment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Punch In' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Punch Out' })).toBeDisabled();
    expect(screen.getByText(/do not provide strong protection against replay/)).toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/face/status/me');
    expect(paths.some((path) => path.endsWith('/face/enroll') || path.endsWith('/face/verify-attendance'))).toBe(false);
  });

  it('shows the real enrollment eligibility state on the employee overview', async () => {
    render(<FaceAttendanceSummary />);
    expect(await screen.findByText(/Face enrollment is available from Face attendance/)).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([input]) => new URL(String(input)).pathname.endsWith('/face/status/me'))).toBe(true);
  });

  it('shows the unavailable state only when the backend explicitly disables face matching', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(String(input)).pathname.endsWith('/face/status/me')) return json({ enrolled: false, storedEnrollment: false, available: false, status: 'unavailable', enrolledAt: null, consentGivenAt: null, consentVersion: null, currentConsentVersion: 'v1', modelVersion: 'face-model-v1' });
      return json({ items: [] });
    }));
    render(<FaceRecognition user={{ id: 'user-self', name: 'Test Employee', email: 'employee@example.test', employeeId: 'EMP-TEST', role: 'employee' }} />);
    expect(await screen.findByRole('heading', { name: 'Basic face matching is disabled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Punch In' })).toBeDisabled();
  });
});
