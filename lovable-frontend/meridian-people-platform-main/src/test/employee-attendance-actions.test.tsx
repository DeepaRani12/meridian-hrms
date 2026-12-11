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
    expect(screen.getByText('Record check-in and check-out with your face.')).toBeInTheDocument();
    expect(screen.getByText(/do not provide strong protection against replay/)).toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/face/status/me');
    expect(paths.some((path) => path.endsWith('/face/enroll') || path.endsWith('/face/verify-attendance'))).toBe(false);
  });

  it('gives HR self-service face actions and an employee-only summary view', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/face/status/me')) return json({ enrolled: false, storedEnrollment: false, available: true, status: 'not-enrolled', enrolledAt: null, consentGivenAt: null, consentVersion: null, currentConsentVersion: 'v1', modelVersion: 'face-model-v1' });
      if (path.endsWith('/face/summary')) return json({ available: true, total: 1, page: 1, limit: 20, pages: 1, items: [{ user: { id: 'employee-1', name: 'Employee One', employeeId: 'EMP-1', department: 'Ops' }, enrolled: true, enrolledAt: '2026-01-02T00:00:00Z', attendance: [{ date: '2026-03-01', checkIn: '2026-03-01T03:00:00Z', checkOut: null, method: 'face', checkInMethod: 'face', checkOutMethod: null }] }] });
      return json({ items: [] });
    }));
    const fetchMock = vi.mocked(fetch);
    render(<FaceRecognition user={{ id: 'hr-self', name: 'HR User', email: 'hr@example.test', employeeId: 'HR-1', role: 'hr' }} />);
    expect(await screen.findByRole('tab', { name: 'Face enrollment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Punch In' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Employee face status' })).toBeInTheDocument();
    await screen.getByRole('tab', { name: 'Employee face status' }).click();
    expect(await screen.findByText(/Employee One/)).toBeInTheDocument();
    expect(screen.getByText(/Face enrollment: Yes/)).toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toContain('/api/face/summary');
    expect(paths).toContain('/api/face/status/me');
  });

  it('keeps Admin in the manager view without self-service enrollment tabs', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/face/summary')) return json({ available: true, total: 1, page: 1, limit: 20, pages: 1, items: [{ user: { id: 'hr-1', name: 'HR User', employeeId: 'HR-1', department: 'People' }, enrolled: false, enrolledAt: null, attendance: [] }] });
      return json({ items: [] });
    }));
    render(<FaceRecognition user={{ id: 'admin-self', name: 'Admin User', email: 'admin@example.test', role: 'admin' }} />);
    expect(await screen.findByRole('heading', { name: 'Employee face enrollment and attendance' })).toBeInTheDocument();
    expect(screen.getByText(/HR User/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Face enrollment' })).not.toBeInTheDocument();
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
