import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Bell, CalendarDays, Clock3, KeyRound, LayoutDashboard, LockKeyhole, LogOut, ScanFace, Smartphone, Timer, UserRound, WalletCards } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AttendanceCorrections, EmployeeAttendanceHistory } from '@/components/meridian/attendance';
import { DeviceAttendanceAction, DeviceManagement } from '@/components/meridian/device-authentication';
import { useAuth } from '@/lib/auth-context';
import { authApi, notificationApi, type ApiUser } from '@/lib/api';
import { pageTitles } from '@/lib/meridian-data';
import { FaceAttendanceSummary, FaceRecognition } from '@/components/meridian/face-recognition';
import { SecurityPrivacyPage } from '@/components/meridian/security-privacy';
import { WorkforceOperations } from '@/components/meridian/workforce-operations';
import { LeaveManagement } from '@/components/meridian/leave-management';
import { PayrollManagement } from '@/components/meridian/payroll-management';
import { ShiftManagement } from '@/components/meridian/shift-management';
import { NotificationCenter } from '@/components/meridian/notification-center';

// Employee-facing production shell uses only the authenticated account response and real APIs.
export function EmployeePortal({ user, page }: { user: ApiUser; page: string }) {
  const navigate = useNavigate();
  const { logout, updateProfile } = useAuth();
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [attendanceVersion, setAttendanceVersion] = useState(0);
  const [profileName, setProfileName] = useState(user.name);
  const [profilePhone, setProfilePhone] = useState(user.phone ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const title = pageTitles[page] ?? 'My workspace';

  useEffect(() => { let active = true; const refresh = () => { void notificationApi.list({ limit: 1 }).then((result) => { if (active) setUnreadNotifications(result.unread); }).catch(() => undefined); }; refresh(); window.addEventListener('hrms:notifications-updated', refresh); return () => { active = false; window.removeEventListener('hrms:notifications-updated', refresh); }; }, [page]);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPasswordError(''); setPasswordNotice('');
    if (newPassword !== confirmPassword) { setPasswordError('The new passwords do not match.'); return; }
    setSavingPassword(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setPasswordNotice('Password updated.');
    } catch (cause) { setPasswordError(cause instanceof Error ? cause.message : 'Password could not be changed.'); }
    finally { setSavingPassword(false); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPasswordError(''); setPasswordNotice(''); setSavingProfile(true);
    try {
      await updateProfile({ name: profileName, phone: profilePhone });
      setPasswordNotice('Profile updated.');
    } catch (cause) { setPasswordError(cause instanceof Error ? cause.message : 'Profile could not be updated.'); }
    finally { setSavingProfile(false); }
  }

  const nav = [
    { label: 'Overview', page: 'overview', icon: LayoutDashboard },
    { label: 'My attendance', page: 'attendance', icon: Clock3 },
    { label: 'Face enrollment', page: 'face', icon: ScanFace },
    { label: 'My devices', page: 'devices', icon: Smartphone },
    { label: 'My profile', page: 'profile', icon: UserRound },
    { label: 'My leave and balance', page: 'leave', icon: CalendarDays },
    { label: 'Shifts', page: 'shifts', icon: CalendarDays },
    { label: 'Overtime', page: 'overtime', icon: Timer },
    { label: 'Payslips', page: 'payslips', icon: WalletCards },
    { label: 'Notifications', page: 'notifications', icon: Bell },
    { label: 'Security & privacy', page: 'security', icon: LockKeyhole },
  ];
  const pageAvailableToRole = nav.some((item) => item.page === page) || page === 'fingerprint';

  return <div className="min-h-dvh bg-background text-foreground lg:flex">
    <aside className="flex w-full flex-col bg-meridian-deep p-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:w-[260px] lg:shrink-0 lg:p-5">
      <Link to="/" className="mb-5 inline-flex"><span className="text-lg font-bold">Shashwat Hardware HRMS</span></Link>
      <div className="mb-4 border-b border-white/15 pb-4"><p className="truncate font-bold">{user.name}</p><p className="mt-1 truncate text-xs text-white/60">{user.employeeId || user.email}</p></div>
      <nav className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Employee workspace">{nav.map(({ label, page: target, icon: Icon }) => <Link key={target} to="/workspace/$role/$page" params={{ role: 'employee', page: target }} className={`flex min-h-10 shrink-0 items-center gap-2 rounded-sm px-3 text-sm ${page === target ? 'bg-white/15 font-bold' : 'text-white/75 hover:bg-white/10'}`}><Icon className="size-4" />{label}{target === 'notifications' && unreadNotifications > 0 && <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-bold text-meridian-deep">{unreadNotifications}</span>}</Link>)}</nav>
      <Button className="mt-4 justify-start text-white" variant="ghost" onClick={() => { logout(); void navigate({ to: '/login' }); }}><LogOut className="size-4" />Log out</Button>
    </aside>
    <main className="mx-auto w-full max-w-6xl p-4 md:p-8">
      <header className="mb-6 border-b border-border pb-5"><p className="text-xs font-bold uppercase tracking-wider text-meridian-blue">Employee workspace</p><h1 className="mt-2 text-2xl font-bold">{title}</h1></header>
      {!pageAvailableToRole && <section role="status" className="rounded-md border border-border bg-card p-8"><h2 className="font-bold">{title} is not available in your workspace</h2><p className="mt-2 text-sm text-muted-foreground">Choose a page from the navigation for your account role.</p></section>}
      {page === 'overview' && <div className="space-y-5"><section className="rounded-md border border-border bg-card p-6"><h2 className="text-xl font-bold">Welcome, {user.name}</h2><p className="mt-2 text-sm text-muted-foreground">{[user.designation, user.department, user.employeeId].filter(Boolean).join(' · ') || 'Employee account'}</p><p className="mt-3 text-sm text-muted-foreground">Attendance and account details below come from your Shashwat Hardware account.</p></section><section aria-label="Employee work actions" className="grid gap-3 sm:grid-cols-3"><Link to="/workspace/$role/$page" params={{ role: 'employee', page: 'leave' }} className="rounded-md border border-border bg-card p-5 transition-colors hover:border-meridian-blue"><strong>Leave Management</strong><span className="mt-2 block text-sm text-muted-foreground">Apply for Leave · view balances and requests</span></Link><Link to="/workspace/$role/$page" params={{ role: 'employee', page: 'shifts' }} className="rounded-md border border-border bg-card p-5 transition-colors hover:border-meridian-blue"><strong>Shift Management</strong><span className="mt-2 block text-sm text-muted-foreground">Request Shift Change · view request history</span></Link><Link to="/workspace/$role/$page" params={{ role: 'employee', page: 'notifications' }} className="rounded-md border border-border bg-card p-5 transition-colors hover:border-meridian-blue"><strong>Notifications</strong><span className="mt-2 block text-sm text-muted-foreground">View updates and HR decisions</span></Link></section><DeviceAttendanceAction onRecorded={() => setAttendanceVersion((value) => value + 1)} /><FaceAttendanceSummary /><EmployeeAttendanceHistory key={attendanceVersion} /></div>}
      {page === 'attendance' && <div className="space-y-5"><DeviceAttendanceAction onRecorded={() => setAttendanceVersion((value) => value + 1)} /><EmployeeAttendanceHistory key={attendanceVersion} /><AttendanceCorrections role="employee" /></div>}
      {page === 'devices' && <DeviceManagement user={user} />}
      {page === 'face' && <FaceRecognition user={user} />}
      {page === 'leave' && <LeaveManagement role="employee" />}
      {page === 'overtime' && <WorkforceOperations role="employee" page="overtime" />}
      {page === 'payslips' && <PayrollManagement role="employee" />}
      {page === 'shifts' && <ShiftManagement role="employee" />}
      {page === 'profile' && <div className="space-y-5"><section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Account information</h2><dl className="mt-4 grid gap-4 sm:grid-cols-2">{[['Email', user.email], ['Employee code', user.employeeId], ['Department', user.department], ['Designation', user.designation], ['Role', user.role]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold">{value || 'Not provided'}</dd></div>)}</dl><form onSubmit={(event) => void saveProfile(event)} className="mt-5 grid gap-4 border-t border-border pt-5 sm:max-w-xl"><label className="grid gap-2 text-sm font-bold">Name<Input required minLength={2} maxLength={120} value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Phone<Input maxLength={32} value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} /></label><Button disabled={savingProfile}>{savingProfile ? 'Saving…' : 'Save profile'}</Button></form></section><section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Change password</h2><form onSubmit={(event) => void changePassword(event)} className="mt-4 grid gap-4 sm:max-w-xl"><label className="grid gap-2 text-sm font-bold">Current password<Input type="password" required autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">New password<Input type="password" required minLength={12} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Confirm new password<Input type="password" required minLength={12} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{passwordError && <p role="alert" className="text-sm text-meridian-red">{passwordError}</p>}{passwordNotice && <p role="status" className="text-sm text-meridian-green">{passwordNotice}</p>}<Button disabled={savingPassword}><KeyRound className="size-4" />{savingPassword ? 'Saving…' : 'Update password'}</Button></form></section></div>}
      {page === 'notifications' && <NotificationCenter role="employee" />}
      {page === 'security' && <SecurityPrivacyPage role="employee" />}
      {page === 'fingerprint' && <section className="rounded-md border border-border bg-card p-8"><h2 className="font-bold">Device authentication is available in My devices and My attendance</h2><p className="mt-2 text-sm text-muted-foreground">This route does not capture fingerprints. Your phone’s platform authenticator may use biometrics or another device method.</p></section>}
    </main>
  </div>;
}
