import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  machineCreate: jest.fn(),
  machineFindOne: jest.fn(),
  locationFindOne: jest.fn(),
  policyFindOne: jest.fn(),
  userFindOne: jest.fn(),
  mappingCreate: jest.fn(),
  audit: jest.fn(),
};

jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: { create: mocks.machineCreate, findOne: mocks.machineFindOne } }));
jest.unstable_mockModule('../models/AttendanceMachineMapping.js', () => ({ default: { create: mocks.mappingCreate } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { findOne: mocks.userFindOne } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { findOne: mocks.locationFindOne } }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));

const { createMachine, createMapping } = await import('./attendanceMachineController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const locationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const machineId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const employeeId = 'EMP-01';

describe('attendance machine registry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.locationFindOne.mockResolvedValue({ id: locationId });
    mocks.policyFindOne.mockReturnValue({ lean: jest.fn().mockResolvedValue({ timeZone: 'Asia/Kolkata' }) });
    mocks.machineCreate.mockResolvedValue({ id: machineId, toObject: () => ({ _id: machineId, serialNumber: 'JYK8250300141' }) });
    mocks.machineFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ id: machineId }) });
    mocks.userFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ id: 'cccccccccccccccccccccccc' }) });
    mocks.mappingCreate.mockResolvedValue({ id: 'dddddddddddddddddddddddd' });
    mocks.audit.mockResolvedValue({});
  });

  it('registers a serial once and defaults its time zone from company settings', async () => {
    const res = response();
    await createMachine({
      user: { id: 'admin-1' },
      body: { name: 'Delhi terminal', serialNumber: 'jyk8250300141', workLocation: locationId },
    }, res);
    expect(mocks.machineCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Delhi terminal',
      serialNumber: 'JYK8250300141',
      workLocation: locationId,
      timeZone: 'Asia/Kolkata',
      isActive: true,
    }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('reports a duplicate machine serial as a conflict', async () => {
    mocks.machineCreate.mockRejectedValue({ code: 11000 });
    const res = response();
    await createMachine({
      user: { id: 'admin-1' },
      body: { name: 'Delhi terminal', serialNumber: 'JYK8250300141', workLocation: locationId },
    }, res);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('creates employee mappings with the supplied attendance mode and audits the change', async () => {
    const res = response();
    await createMapping({
      user: { id: 'admin-1' },
      params: { machineId },
      body: { employeeId, deviceUserId: employeeId, cardNumber: 'CARD-4', attendanceMode: 'office_machine' },
    }, res);
    expect(mocks.mappingCreate).toHaveBeenCalledWith(expect.objectContaining({
      machine: machineId,
      deviceUserId: employeeId,
      cardNumber: 'CARD-4',
      attendanceMode: 'office_machine',
    }));
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'attendance-machine.mapping-created' }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('rejects duplicate device user IDs without accepting the duplicate', async () => {
    mocks.mappingCreate.mockRejectedValue({ code: 11000 });
    const res = response();
    await createMapping({
      user: { id: 'admin-1' },
      params: { machineId },
      body: { employeeId, deviceUserId: employeeId, attendanceMode: 'either' },
    }, res);
    expect(res.status).toHaveBeenCalledWith(409);
  });
});
