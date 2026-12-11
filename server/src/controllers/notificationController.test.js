import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mocks = {
  find: jest.fn(), countDocuments: jest.fn(), create: jest.fn(), findOneAndUpdate: jest.fn(), updateMany: jest.fn(), userCount: jest.fn(),
};
jest.unstable_mockModule('../models/Notification.js', () => ({ default: { find: mocks.find, countDocuments: mocks.countDocuments, create: mocks.create, findOneAndUpdate: mocks.findOneAndUpdate, updateMany: mocks.updateMany } }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { countDocuments: mocks.userCount } }));
const { listNotifications, createNotification, unreadCount } = await import('./notificationController.js');
const response = () => ({ code: 200, body: null, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } });

describe('notification targeting and unread counts', () => {
  beforeEach(() => jest.clearAllMocks());
  test('lists only all, role and addressed-user notifications and marks each user state', async () => {
    const query = { sort: jest.fn(), limit: jest.fn(), lean: jest.fn().mockResolvedValue([{ _id: 'n1', readBy: [] }]) };
    query.sort.mockReturnValue(query); query.limit.mockReturnValue(query); mocks.find.mockReturnValue(query);
    const res = response(); await listNotifications({ user: { id: 'employee-id', role: 'employee' } }, res);
    expect(mocks.find).toHaveBeenCalledWith({ $or: [{ audience: 'all' }, { audience: 'employee' }, { audience: 'users', recipients: 'employee-id' }] });
    expect(res.body.items[0].isRead).toBe(false);
  });
  test('rejects employee notification creation', async () => {
    const res = response(); await createNotification({ user: { id: 'employee-id', role: 'employee' }, body: {} }, res);
    expect(res.code).toBe(403); expect(mocks.create).not.toHaveBeenCalled();
  });
  test('counts unread records with a per-user read filter', async () => {
    mocks.countDocuments.mockResolvedValue(3);
    const res = response(); await unreadCount({ user: { id: '507f1f77bcf86cd799439011', role: 'hr' } }, res);
    expect(mocks.countDocuments).toHaveBeenCalledWith(expect.objectContaining({ $or: expect.any(Array), readBy: { $ne: expect.anything() } }));
    expect(res.body).toEqual({ count: 3 });
  });
});
