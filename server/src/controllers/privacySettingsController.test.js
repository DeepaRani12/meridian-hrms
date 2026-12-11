import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { findOne: jest.fn(), findOneAndUpdate: jest.fn(), audit: jest.fn() };
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.findOne, findOneAndUpdate: mocks.findOneAndUpdate } }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));

const { getPrivacySettings, updatePrivacySettings } = await import('./privacySettingsController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

describe('company privacy settings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mocks.findOneAndUpdate.mockResolvedValue({
      companyName: 'Example Co',
      privacyRetentionText: 'Company-approved retention wording.',
      privacyContactName: 'Privacy contact',
      privacyContactEmail: 'privacy@example.test',
      privacyLastUpdated: new Date('2026-12-01T00:00:00.000Z'),
    });
    mocks.audit.mockResolvedValue({});
  });

  it('returns empty configured fields without inventing a retention period', async () => {
    const res = response();
    await getPrivacySettings({}, res);
    expect(res.json).toHaveBeenCalledWith({ settings: {
      companyName: '',
      privacyRetentionText: '',
      privacyContactName: '',
      privacyContactEmail: '',
      privacyLastUpdated: null,
    } });
  });

  it('saves Admin-edited privacy details in the existing company settings document', async () => {
    const body = {
      companyName: 'Example Co',
      privacyRetentionText: 'Company-approved retention wording.',
      privacyContactName: 'Privacy contact',
      privacyContactEmail: 'privacy@example.test',
    };
    const res = response();
    await updatePrivacySettings({ user: { id: 'admin-1' }, body }, res);
    expect(mocks.findOneAndUpdate).toHaveBeenCalledWith(
      { key: 'company' },
      { $set: { ...body, privacyLastUpdated: expect.any(Date) } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'privacy-notice.updated', entityType: 'company-privacy-settings' }));
    expect(res.json).toHaveBeenCalledWith({ settings: expect.objectContaining({ companyName: 'Example Co', privacyLastUpdated: expect.any(Date) }) });
  });

  it('rejects invalid contact email without saving', async () => {
    const res = response();
    await updatePrivacySettings({ user: { id: 'admin-1' }, body: { companyName: '', privacyRetentionText: '', privacyContactName: '', privacyContactEmail: 'not-an-email' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
