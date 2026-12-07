import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { employeeApi, notificationApi, type ApiUser, type BackendEmployee, type NotificationRecord } from '@/lib/api';

const categories: NotificationRecord['category'][] = ['general', 'leave', 'shift', 'attendance', 'payroll', 'holiday', 'company'];
const explain = (error: unknown) => error instanceof Error ? error.message : 'Notifications could not be loaded.';

export function NotificationCenter({ role }: { role: ApiUser['role'] }) {
  const manager = role === 'admin' || role === 'hr';
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [announcements, setAnnouncements] = useState<Array<{ _id: string; title: string; category: string; priority: string; startsAt: string; recipients: number }>>([]);
  const [employees, setEmployees] = useState<BackendEmployee[]>([]);
  const [unread, setUnread] = useState(0);
  const [category, setCategory] = useState('');
  const [read, setRead] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [audience, setAudience] = useState<'all' | 'selected' | 'department' | 'role'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [department, setDepartment] = useState('');
  const [audienceRole, setAudienceRole] = useState<ApiUser['role']>('employee');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [notificationResult, announcementResult] = await Promise.all([
        notificationApi.list({ limit: 100, ...(category ? { category } : {}), ...(read === 'all' ? {} : { read: read === 'read' }) }),
        manager ? notificationApi.announcements() : Promise.resolve({ items: [] }),
      ]);
      setItems(notificationResult.items); setUnread(notificationResult.unread); setAnnouncements(announcementResult.items);
    } catch (cause) { setError(explain(cause)); }
    finally { setLoading(false); }
  }, [category, read, manager]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!manager) return;
    let alive = true;
    void employeeApi.list({ page: 1, limit: 100 }).then(async (first) => {
      const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => employeeApi.list({ page: index + 2, limit: 100 })));
      if (alive) setEmployees([first, ...rest].flatMap((page) => page.items).filter((item) => item.role === 'employee' && item.isActive));
    }).catch((cause) => { if (alive) setError(explain(cause)); });
    return () => { alive = false; };
  }, [manager]);

  async function markRead(item: NotificationRecord) {
    if (item.readAt) return;
    try { await notificationApi.markRead(item._id); await load(); if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:notifications-updated')); } catch (cause) { setError(explain(cause)); }
  }
  async function markAllRead() {
    setBusy(true); setError('');
    try { await notificationApi.markAllRead(); await load(); setNotice('All available notifications were marked as read.'); if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:notifications-updated')); }
    catch (cause) { setError(explain(cause)); } finally { setBusy(false); }
  }
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await notificationApi.createAnnouncement({
        title: String(form.get('title') || ''), message: String(form.get('message') || ''),
        category: String(form.get('category') || 'company') as NotificationRecord['category'],
        priority: String(form.get('priority') || 'normal') as NotificationRecord['priority'], audience,
        ...(audience === 'selected' ? { employeeIds: selectedIds } : {}),
        ...(audience === 'department' ? { departments: [department] } : {}),
        ...(audience === 'role' ? { roles: [audienceRole] } : {}),
        ...(form.get('startsAt') ? { startsAt: new Date(String(form.get('startsAt'))).toISOString() } : {}),
        ...(form.get('expiresAt') ? { expiresAt: new Date(String(form.get('expiresAt'))).toISOString() } : {}),
      });
      setNotice(`Announcement published to ${result.announcement.recipientCount} active account(s).`); formElement.reset(); setSelectedIds([]); await load();
    } catch (cause) { setError(explain(cause)); } finally { setBusy(false); }
  }

  const departments = [...new Set(employees.map((item) => item.department).filter((value): value is string => Boolean(value)))].sort();
  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}<Button className="ml-2" size="sm" variant="outline" onClick={() => void load()}>Retry</Button></div>}
    {notice && <p role="status" className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green">{notice}</p>}
    {manager && <section className="rounded-md border border-border bg-card p-5"><h2 className="font-bold">Publish company announcement</h2><p className="mt-1 text-sm text-muted-foreground">In-app delivery only. Email, SMS and push delivery are not configured.</p><form onSubmit={(event) => void publish(event)} className="mt-4 grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-xs font-bold">Title<Input name="title" required minLength={3} maxLength={160} /></label><label className="grid gap-1 text-xs font-bold">Category<select name="category" className="meridian-input" defaultValue="company">{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="grid gap-1 text-xs font-bold">Priority<select name="priority" className="meridian-input" defaultValue="normal"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></label><label className="grid gap-1 text-xs font-bold">Audience<select className="meridian-input" value={audience} onChange={(event) => setAudience(event.target.value as typeof audience)}><option value="all">All active employees</option><option value="selected">Selected employees</option><option value="department">Department</option><option value="role">Role</option></select></label>
      {audience === 'selected' && <label className="grid gap-1 text-xs font-bold sm:col-span-2">Employees<select multiple className="meridian-input min-h-28" value={selectedIds} onChange={(event) => setSelectedIds(Array.from(event.target.selectedOptions, (option) => option.value))}>{employees.map((person) => person.employeeId && <option key={person._id} value={person.employeeId}>{person.name} · {person.employeeId}</option>)}</select></label>}
      {audience === 'department' && <label className="grid gap-1 text-xs font-bold">Department<select className="meridian-input" value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">Select department</option>{departments.map((item) => <option key={item}>{item}</option>)}</select></label>}
      {audience === 'role' && <label className="grid gap-1 text-xs font-bold">Role<select className="meridian-input" value={audienceRole} onChange={(event) => setAudienceRole(event.target.value as ApiUser['role'])}><option value="employee">Employee</option><option value="hr">HR</option><option value="admin">Admin</option></select></label>}
      <label className="grid gap-1 text-xs font-bold sm:col-span-2">Message<textarea name="message" required minLength={5} maxLength={4000} className="meridian-input min-h-24" /></label><label className="grid gap-1 text-xs font-bold">Start at (optional)<Input name="startsAt" type="datetime-local" /></label><label className="grid gap-1 text-xs font-bold">Expires at (optional)<Input name="expiresAt" type="datetime-local" /></label><Button disabled={busy || (audience === 'selected' && selectedIds.length === 0) || (audience === 'department' && !department)}>{busy ? 'Publishing…' : 'Publish announcement'}</Button></form></section>}
    {manager && <section className="rounded-md border border-border bg-card"><header className="border-b border-border p-5"><h2 className="font-bold">Recent announcements</h2></header>{announcements.length === 0 ? <p className="p-5 text-sm text-muted-foreground">No announcements have been published.</p> : announcements.map((item) => <article key={item._id} className="border-b border-border p-4"><strong>{item.title}</strong><p className="mt-1 text-xs text-muted-foreground">{item.category} · {item.priority} · {item.recipients} recipient(s) · {new Date(item.startsAt).toLocaleString()}</p></article>)}</section>}
    <section className="rounded-md border border-border bg-card"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5"><div><h2 className="font-bold">{manager ? 'In-app notifications' : 'My notifications'}</h2><p className="mt-1 text-xs text-muted-foreground">{unread} unread</p></div><div className="flex flex-wrap gap-2"><select aria-label="Filter notification category" className="meridian-input" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Filter read state" className="meridian-input" value={read} onChange={(event) => setRead(event.target.value)}><option value="all">All status</option><option value="false">Unread</option><option value="true">Read</option></select><Button size="sm" variant="outline" disabled={busy || unread === 0} onClick={() => void markAllRead()}>Mark all read</Button></div></header>{loading ? <p role="status" className="p-8 text-center">Loading notifications…</p> : items.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No notifications match these filters.</p> : items.map((item) => <article key={item._id} className={`flex flex-wrap items-start gap-3 border-b border-border p-5 ${item.readAt ? '' : 'bg-meridian-blue-soft/20'}`}><span className="min-w-0 flex-1"><strong>{item.title}</strong><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{item.message}</p><p className="mt-2 text-xs text-muted-foreground">{item.category} · {item.priority} · {new Date(item.createdAt).toLocaleString()}{item.expiresAt ? ` · expires ${new Date(item.expiresAt).toLocaleString()}` : ''}</p></span>{!item.readAt && <Button size="sm" variant="outline" onClick={() => void markRead(item)}>Mark read</Button>}</article>)}</section>
  </div>;
}
