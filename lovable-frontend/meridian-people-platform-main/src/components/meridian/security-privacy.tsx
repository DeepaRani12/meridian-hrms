import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { AuditTrail } from '@/components/meridian/operations-overview';
import { privacyApi, type ApiUser, type CompanyPrivacySettings } from '@/lib/api';

const emptySettings: CompanyPrivacySettings = {
  companyName: '',
  privacyRetentionText: '',
  privacyContactName: '',
  privacyContactEmail: '',
  privacyLastUpdated: null,
};

export function SecurityPrivacyPage({ role }: { role: ApiUser['role'] }) {
  const [settings, setSettings] = useState(emptySettings);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    privacyApi.get().then(({ settings: result }) => {
      if (active) setSettings(result);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'The privacy notice could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  return <div className="space-y-5">
    <section className="space-y-5 rounded-md border border-border bg-card p-5">
      <header><h2 className="text-lg font-bold">Privacy notice{settings.companyName ? ` · ${settings.companyName}` : ''}</h2><p className="mt-1 text-sm text-muted-foreground">A plain-language overview of how workplace information is used.</p></header>
      {error && <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">{error}</p>}
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading company privacy details…</p>}
      <section><h3 className="font-semibold">What data we collect</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">We use your work profile information, attendance times, location checks made during attendance, leave requests and balances, payroll information, and face enrollment data when you choose to enroll.</p></section>
      <section><h3 className="font-semibold">Why we use it</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">We use this information to manage employment, record and verify attendance, administer leave and payroll, protect accounts, and respond to workplace requests.</p></section>
      <section><h3 className="font-semibold">Who can see what</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground"><li>Employees can see their own profile, attendance, leave, payroll and face enrollment status.</li><li>HR can access employee information needed for HR operations and attendance management.</li><li>Admins can manage company records and settings, and can view the security and business audit trail.</li></ul></section>
      <section><h3 className="font-semibold">How long we keep data</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{settings.privacyRetentionText || 'The company has not provided a retention statement yet. Ask an Admin to add the approved retention information.'}</p></section>
      <section><h3 className="font-semibold">Security measures</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">Access is controlled by account roles. Face enrollment data is encrypted when stored. Security and business actions are recorded in an Admin-only audit trail.</p></section>
      <section><h3 className="font-semibold">Your rights</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">You can request access to or correction of your information from the company. You can withdraw face consent and remove your enrollment using <Link to="/workspace/$role/$page" params={{ role, page: 'face' }} className="font-semibold text-meridian-blue underline">“Withdraw consent and delete” in Face attendance</Link>.</p></section>
      <section><h3 className="font-semibold">How to contact the company</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">{settings.privacyContactName || 'Privacy contact not configured'}{settings.privacyContactEmail ? ` · ${settings.privacyContactEmail}` : ''}</p></section>
      <p className="rounded-sm border border-meridian-amber/40 bg-meridian-amber/10 p-3 text-sm font-semibold">This notice is based on Digital Personal Data Protection Act, 2023 principles. Draft for review by the company before use. Not legal advice.</p>
      <p className="text-xs text-muted-foreground">Last updated: {settings.privacyLastUpdated ? new Date(settings.privacyLastUpdated).toLocaleDateString() : 'Not set'}</p>
    </section>

    <section className="space-y-3 rounded-md border border-border bg-card p-5">
      <h2 className="text-lg font-bold">Biometric data</h2>
      <p className="text-sm leading-6 text-muted-foreground">If you choose face enrollment, face data is used only for attendance, stored encrypted, and never shared. Camera frames remain on the device used for enrollment; the HRMS stores encrypted face descriptors.</p>
      <p className="text-sm leading-6 text-muted-foreground">A phone or laptop’s fingerprint, Face ID, or other platform biometric never reaches the server. An attendance terminal’s face templates stay on that machine and are not stored in this HRMS.</p>
      <p className="text-sm leading-6 text-muted-foreground">Face enrollment is optional. You can withdraw consent and delete the stored HRMS face enrollment using the existing action linked above.</p>
    </section>

    {role === 'admin' && <AuditTrail />}
  </div>;
}
