import { z } from 'zod';
import AttendancePolicy from '../models/AttendancePolicy.js';
import { recordAudit } from '../services/auditService.js';

const privacyInput = z.object({
  companyName: z.string().trim().max(160),
  privacyRetentionText: z.string().trim().max(2000),
  privacyContactName: z.string().trim().max(120),
  privacyContactEmail: z.string().trim().max(254).refine((value) => !value || z.email().safeParse(value).success),
});

export async function getPrivacySettings(_req, res) {
  const settings = await AttendancePolicy.findOne({ key: 'company' }).lean();
  res.json({
    settings: {
      companyName: settings?.companyName || '',
      privacyRetentionText: settings?.privacyRetentionText || '',
      privacyContactName: settings?.privacyContactName || '',
      privacyContactEmail: settings?.privacyContactEmail || '',
      privacyLastUpdated: settings?.privacyLastUpdated || null,
    },
  });
}

export async function updatePrivacySettings(req, res) {
  const parsed = privacyInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter valid privacy notice details and a valid contact email.' });
  const privacyLastUpdated = new Date();
  const settings = await AttendancePolicy.findOneAndUpdate(
    { key: 'company' },
    { $set: { ...parsed.data, privacyLastUpdated } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await recordAudit({ actor: req.user.id, action: 'privacy-notice.updated', entityType: 'company-privacy-settings', entityId: 'company' });
  res.json({
    settings: {
      companyName: settings.companyName || '',
      privacyRetentionText: settings.privacyRetentionText || '',
      privacyContactName: settings.privacyContactName || '',
      privacyContactEmail: settings.privacyContactEmail || '',
      privacyLastUpdated: settings.privacyLastUpdated,
    },
  });
}
