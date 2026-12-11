import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { userFind: jest.fn(), notificationFind: jest.fn(), countDocuments: jest.fn(), announcement: jest.fn(), audit: jest.fn() };
jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind } }));
jest.unstable_mockModule('../models/Notification.js', () => ({ default: { find: mocks.notificationFind, countDocuments: mocks.countDocuments, aggregate: jest.fn() } }));
jest.unstable_mockModule('../services/notificationService.js', () => ({ createAnnouncement: mocks.announcement }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));
const { createCompanyAnnouncement } = await import('./notificationController.js');

const response = () => ({ code: 200, body: null, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } });
const usersQuery = (items) => ({ select: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(items) });
const announcementRequest = (audience, additions = {}) => ({
  user: { id: 'admin-1', role: 'admin' },
  body: { title: 'Policy update', message: 'The company policy has been updated.', category: 'company', priority: 'normal', audience, ...additions },
});

describe('deployment-test announcement targeting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.announcement.mockResolvedValue('group-1');
    mocks.audit.mockResolvedValue({});
  });

  it.each([
    ['all', { isActive: true, role: 'employee' }],
    ['hr', { isActive: true, role: 'hr' }],
    ['employee', { isActive: true, role: 'employee' }],
    ['admin', { isActive: true, role: 'admin' }],
  ])('targets active accounts for audience %s', async (audience, expectedFilter) => {
    mocks.userFind.mockReturnValue(usersQuery([{ _id: 'user-1' }]));
    const res = response();
    await createCompanyAnnouncement(announcementRequest(audience), res);
    expect(mocks.userFind).toHaveBeenCalledWith(expectedFilter);
    expect(mocks.announcement).toHaveBeenCalledWith(expect.objectContaining({ audience, recipients: ['user-1'] }));
    expect(res.code).toBe(201);
  });

  it('targets specific user IDs and rejects inactive or unknown recipients', async () => {
    mocks.userFind.mockReturnValueOnce(usersQuery([{ _id: '507f1f77bcf86cd799439011' }]));
    const res = response();
    await createCompanyAnnouncement(announcementRequest('specific', { userIds: ['507f1f77bcf86cd799439011'] }), res);
    expect(mocks.userFind).toHaveBeenCalledWith({ isActive: true, _id: { $in: ['507f1f77bcf86cd799439011'] } });
    expect(mocks.announcement).toHaveBeenCalledWith(expect.objectContaining({ audience: 'specific' }));

    mocks.userFind.mockReturnValueOnce(usersQuery([]));
    const rejected = response();
    await createCompanyAnnouncement(announcementRequest('specific', { userIds: ['507f1f77bcf86cd799439011'] }), rejected);
    expect(rejected.code).toBe(400);
    expect(mocks.announcement).toHaveBeenCalledTimes(1);
  });
});
