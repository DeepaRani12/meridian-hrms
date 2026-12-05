import { useState, type FormEvent } from 'react';
import { KeyRound, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authApi, type ApiUser } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export function AccountSettings({ user }: { user: ApiUser }) {
  const { updateProfile } = useAuth();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await updateProfile({ name, phone }); setNotice('Profile updated.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Profile could not be updated.'); }
    finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    if (newPassword !== confirmPassword) { setError('New passwords do not match.'); setBusy(false); return; }
    try { await authApi.changePassword(currentPassword, newPassword); setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setNotice('Password updated.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Password could not be changed.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5"><section className="rounded-md border border-border bg-card"><header className="border-b border-border px-5 py-4"><h2 className="flex items-center gap-2 font-bold"><UserRound className="size-4" />Account information</h2><p className="mt-1 text-sm text-muted-foreground">This account is not an employee profile unless it has been assigned one in the directory.</p></header><div className="grid gap-4 p-5 sm:grid-cols-2">{[['Email', user.email], ['Role', user.role], ['Employee ID', user.employeeId], ['Department', user.department], ['Designation', user.designation]].map(([label, value]) => <div key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold">{value || 'Not assigned'}</p></div>)}</div><form onSubmit={(event) => void saveProfile(event)} className="grid gap-4 border-t border-border p-5 sm:max-w-2xl sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Name<Input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Phone<Input maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} /></label><div className="sm:col-span-2"><Button disabled={busy}>Save profile</Button></div></form></section><section className="rounded-md border border-border bg-card p-5"><h2 className="flex items-center gap-2 font-bold"><KeyRound className="size-4" />Change password</h2><form onSubmit={(event) => void changePassword(event)} className="mt-4 grid gap-4 sm:max-w-2xl"><label className="grid gap-2 text-sm font-bold">Current password<Input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">New password<Input required minLength={12} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Confirm new password<Input required minLength={12} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label><div><Button disabled={busy}>Update password</Button></div></form></section>{error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}{notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}</div>;
}
