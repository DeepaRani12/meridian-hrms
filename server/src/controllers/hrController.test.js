import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const User = {
  find: jest.fn(),
  countDocuments: jest.fn(),
  distinct: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
};
const Profile = { find: jest.fn() };
const Attendance = {};
const Attempt = {};

jest.unstable_mockModule('../models/User.js', () => ({ default: User }));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: Attendance }));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: Profile }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: Attempt }));
jest.unstable_mockModule('bcryptjs', () => ({ default: { hash: jest.fn().mockResolvedValue('test-hash') } }));

const { createEmployee, employees, users } = await import('./hrController.js');
const { allow } = await import('../middleware/auth.js');

function chain(value) {
  const query = {
    select: jest.fn(() => query),
    sort: jest.fn(() => query),
    skip: jest.fn(() => query),
    limit: jest.fn(() => query),
    lean: jest.fn(() => Promise.resolve(value)),
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
}

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('employee directory API', () => {
  test('lists only valid employee profile IDs and applies server-side department filtering', async () => {
    const employee = { id: 'u-1', toJSON: () => ({ _id: 'u-1', employeeId: 'EMP001', role: 'employee' }) };
    User.find.mockReturnValue(chain([employee]));
    User.countDocuments.mockResolvedValue(1);
    User.distinct.mockResolvedValue(['Engineering']);
    Profile.find.mockReturnValue(chain([]));
    const res = response();

    await employees({ query: { page: '1', limit: '5', department: 'Engineering', search: 'Aarav' } }, res);

    expect(User.find).toHaveBeenCalledWith(expect.objectContaining({
      employeeId: expect.objectContaining({ $type: 'string', $regex: expect.any(RegExp) }),
      department: 'Engineering',
      $or: expect.any(Array),
    }));
    expect(User.countDocuments).toHaveBeenCalledWith(User.find.mock.calls[0][0]);
    expect(res.body.items[0]).toMatchObject({ employeeId: 'EMP001', faceEnrolled: false });
    expect(res.body.departments).toEqual(['Engineering']);
  });
});

describe('Admin users API', () => {
  test('returns real account fields and makes profile membership explicit without selecting passwords', async () => {
    const query = chain([{ _id: 'admin-1', name: 'Sushma', email: 'sushma@example.com', role: 'admin', isActive: true, employeeId: undefined }]);
    User.find.mockReturnValue(query);
    User.countDocuments.mockResolvedValue(1);
    const res = response();

    await users({ query: { page: '1', limit: '10' } }, res);

    expect(query.select).toHaveBeenCalledWith(expect.not.stringContaining('password'));
    expect(res.body.items).toEqual([{ id: 'admin-1', name: 'Sushma', email: 'sushma@example.com', role: 'admin', isActive: true, employeeProfile: null }]);
  });

  test('enforces Admin-only access with the backend role guard', () => {
    const res = response();
    let passed = false;
    allow('admin')({ user: { role: 'hr' } }, res, () => { passed = true; });
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe('Access denied');
  });
});

describe('employee account creation', () => {
  const validInput = {
    name: 'Aarav Sharma',
    email: 'AARAV@example.com',
    phone: '+91 98765 43210',
    department: 'Engineering',
    designation: 'Software Engineer',
    joiningDate: '2025-02-03',
    employmentType: 'full-time',
    role: 'employee',
  };

  test('rejects incomplete or invalid fields before inserting a login account', async () => {
    const res = response();
    await createEmployee({ body: { ...validInput, employmentType: 'temporary-admin', role: 'admin' } }, res);
    expect(res.statusCode).toBe(400);
    expect(User.create).not.toHaveBeenCalled();
  });

  test('creates an employee with a unique ID and forces a password change after first login', async () => {
    User.create.mockImplementation(async (document) => ({
      id: 'u-new', ...document,
    }));
    const res = response();

    await createEmployee({ body: validInput }, res);

    const inserted = User.create.mock.calls[0][0];
    expect(inserted.employeeId).toMatch(/^EMP[A-F0-9]{10}$/);
    expect(inserted.email).toBe('aarav@example.com');
    expect(inserted.password).toBe('test-hash');
    expect(inserted.mustChangePassword).toBe(true);
    expect(inserted.role).toBe('employee');
    expect(res.statusCode).toBe(201);
    expect(res.body.temporaryPassword).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain('test-hash');
  });

  test('retries generated ID collisions and safely rejects duplicate email', async () => {
    const idCollision = Object.assign(new Error('duplicate key'), { code: 11000, keyPattern: { employeeId: 1 } });
    const emailCollision = Object.assign(new Error('duplicate key'), { code: 11000, keyPattern: { email: 1 } });
    User.create.mockRejectedValueOnce(idCollision).mockRejectedValueOnce(emailCollision);
    const res = response();

    await createEmployee({ body: validInput }, res);

    expect(User.create).toHaveBeenCalledTimes(2);
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/email already exists/i);
  });

  test('stops after repeated employee ID collisions without modifying an account', async () => {
    const idCollision = Object.assign(new Error('duplicate key'), { code: 11000, keyPattern: { employeeId: 1 } });
    User.create.mockRejectedValue(idCollision);
    const res = response();

    await createEmployee({ body: validInput }, res);

    expect(User.create).toHaveBeenCalledTimes(3);
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/unique employee ID/i);
  });
});
