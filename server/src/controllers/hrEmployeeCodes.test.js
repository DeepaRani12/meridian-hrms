import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userCreate: jest.fn(),
  userFindOne: jest.fn(),
  userExists: jest.fn(),
  userAggregate: jest.fn(),
  userFind: jest.fn(),
  counterUpdate: jest.fn(),
  allocateCode: jest.fn(),
  advanceCodeCounter: jest.fn(),
  migrationPreview: jest.fn(),
  recordAudit: jest.fn(),
  publicUser: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({
  default: {
    create: mocks.userCreate,
    findOne: mocks.userFindOne,
    exists: mocks.userExists,
    aggregate: mocks.userAggregate,
    find: mocks.userFind,
  },
}));
jest.unstable_mockModule('../models/EmployeeIdCounter.js', () => ({
  default: { updateOne: mocks.counterUpdate, findOneAndUpdate: jest.fn() },
}));
jest.unstable_mockModule('../models/Attendance.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/FaceAttemptLog.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/AttendanceCorrection.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/LeaveRequest.js', () => ({ default: {} }));
jest.unstable_mockModule('../models/LeavePolicy.js', () => ({ default: {} }));
jest.unstable_mockModule('../controllers/authController.js', () => ({ publicUser: mocks.publicUser }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.recordAudit }));
jest.unstable_mockModule('../services/timeZone.js', () => ({ localDateTimeToUtc: jest.fn() }));
jest.unstable_mockModule('../services/companyTimeZone.js', () => ({ resolveCompanyTimeZone: jest.fn() }));
jest.unstable_mockModule('../services/faceModel.js', () => ({
  FACE_MATCHING_OPERATIONAL: false,
  isFaceProfileUsable: jest.fn(),
}));
jest.unstable_mockModule('../services/employeeIdService.js', () => ({
  advanceEmployeeCodeCounter: mocks.advanceCodeCounter,
  allocateNextEmployeeCode: mocks.allocateCode,
  getEmployeeCodeMigrationPreview: mocks.migrationPreview,
}));

const { createEmployee, employeeIdMigrationPreview, updateEmployee } = await import('./hrController.js');

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

function employee(code = '1010') {
  return {
    _id: 'employee-object-id',
    id: 'employee-object-id',
    employeeId: code,
    role: 'employee',
    save: jest.fn().mockResolvedValue(undefined),
    toJSON: () => ({ employeeId: code }),
  };
}

describe('employee code controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.userExists.mockResolvedValue(null);
    mocks.recordAudit.mockResolvedValue({});
    mocks.publicUser.mockImplementation((user) => ({ id: user.id, employeeId: user.employeeId }));
    mocks.advanceCodeCounter.mockResolvedValue(undefined);
  });

  it('retries a duplicate allocation and creates with the next sequential code', async () => {
    const created = employee('1002');
    mocks.allocateCode.mockResolvedValueOnce('1001').mockResolvedValueOnce('1002');
    mocks.userCreate
      .mockRejectedValueOnce({ code: 11000, keyPattern: { employeeId: 1 } })
      .mockResolvedValueOnce(created);

    const res = response();
    await createEmployee({
      user: { id: 'admin-id', role: 'admin' },
      body: {
        name: 'A New Hire',
        email: 'new@example.com',
        department: 'Operations',
        designation: 'Analyst',
        joiningDate: '2026-12-01',
        role: 'employee',
      },
    }, res);

    expect(mocks.userCreate.mock.calls.map(([payload]) => payload.employeeId)).toEqual(['1001', '1002']);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('allows only Admin to change a validated code and records an audit event', async () => {
    const current = employee();
    mocks.userFindOne.mockResolvedValue(current);

    const res = response();
    await updateEmployee({
      user: { id: 'admin-id', role: 'admin' },
      params: { id: '1010' },
      body: { employeeId: '1000' },
    }, res);

    expect(current.employeeId).toBe('1000');
    expect(mocks.advanceCodeCounter).toHaveBeenCalledWith('1000');
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'employee.code-updated',
      metadata: expect.objectContaining({ previousCode: '1010', newCode: '1000' }),
    }));
    expect(res.json).toHaveBeenCalledWith({ user: { id: 'employee-object-id', employeeId: '1000' } });
  });

  it('rejects invalid codes, HR edits, and duplicate codes without saving', async () => {
    const current = employee();
    mocks.userFindOne.mockResolvedValue(current);
    let res = response();
    await updateEmployee({
      user: { id: 'admin-id', role: 'admin' },
      params: { id: '1010' },
      body: { employeeId: 'bad-code-1234!' },
    }, res);
    expect(res.status).toHaveBeenCalledWith(400);

    res = response();
    await updateEmployee({
      user: { id: 'hr-id', role: 'hr' },
      params: { id: '1010' },
      body: { employeeId: '1011' },
    }, res);
    expect(res.status).toHaveBeenCalledWith(403);

    mocks.userExists.mockResolvedValueOnce({ _id: 'another-user' });
    res = response();
    await updateEmployee({
      user: { id: 'admin-id', role: 'admin' },
      params: { id: '1010' },
      body: { employeeId: '1011' },
    }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(current.save).not.toHaveBeenCalled();
  });

  it('returns a read-only migration preview to the Admin route handler', async () => {
    const preview = { previewOnly: true, mappings: [], rollback: [] };
    mocks.migrationPreview.mockResolvedValue(preview);
    const res = response();

    await employeeIdMigrationPreview({}, res);

    expect(res.json).toHaveBeenCalledWith(preview);
  });
});
