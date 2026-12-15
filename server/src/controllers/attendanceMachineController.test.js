import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  machineCreate: jest.fn(),
  machineFindOne: jest.fn(),
  machineFind: jest.fn(),
  machineFindById: jest.fn(),
  locationFindOne: jest.fn(),
  policyFindOne: jest.fn(),
  userFindOne: jest.fn(),
  mappingCreate: jest.fn(),
  mappingFind: jest.fn(),
  mappingCount: jest.fn(),
  punchAggregate: jest.fn(),
  audit: jest.fn(),
};

jest.unstable_mockModule('../models/AttendanceMachine.js', () => ({ default: { create: mocks.machineCreate, findOne: mocks.machineFindOne, find: mocks.machineFind, findById: mocks.machineFindById } }));
jest.unstable_mockModule('../models/AttendanceMachineMapping.js', () => ({ default: { create: mocks.mappingCreate, find: mocks.mappingFind, countDocuments: mocks.mappingCount } }));
jest.unstable_mockModule('../models/AttendancePolicy.js', () => ({ default: { findOne: mocks.policyFindOne } }));
jest.unstable_mockModule('../models/User.js', () => ({ default: { findOne: mocks.userFindOne } }));
jest.unstable_mockModule('../models/WorkLocation.js', () => ({ default: { findOne: mocks.locationFindOne } }));
jest.unstable_mockModule('../models/RawPunchEvent.js', () => ({ default: { aggregate: mocks.punchAggregate } }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));

const { createMachine, createMapping, listEmployeeMappings, listMachines, listMappings } = await import('./attendanceMachineController.js');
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
    mocks.userFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ id: 'cccccccccccccccccccccccc', employeeId }) });
    mocks.mappingCreate.mockResolvedValue({ id: 'dddddddddddddddddddddddd' });
    mocks.mappingCount.mockResolvedValue(0);
    mocks.punchAggregate.mockResolvedValue([]);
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

  it('uses the employee code by default and supports an optional numeric device ID', async () => {
    let res = response();
    await createMapping({
      user: { id: 'admin-1' },
      params: { machineId },
      body: { employeeId, attendanceMode: 'either' },
    }, res);
    expect(mocks.mappingCreate).toHaveBeenLastCalledWith(expect.objectContaining({ deviceUserId: employeeId }));
    expect(res.status).toHaveBeenCalledWith(201);

    res = response();
    await createMapping({
      user: { id: 'admin-1' },
      params: { machineId },
      body: { employeeId, deviceUserId: employeeId, numericDeviceUserId: '4', attendanceMode: 'either' },
    }, res);
    expect(mocks.mappingCreate).toHaveBeenLastCalledWith(expect.objectContaining({ deviceUserId: '4' }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('rejects non-positive or non-numeric optional device IDs', async () => {
    const res = response();
    await createMapping({
      user: { id: 'admin-1' },
      params: { machineId },
      body: { employeeId, deviceUserId: employeeId, numericDeviceUserId: '0', attendanceMode: 'either' },
    }, res);
    expect(mocks.mappingCreate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('warns consumers when a machine has no active employee mappings', async () => {
    const query = { populate: jest.fn(), sort: jest.fn(), lean: jest.fn() };
    query.populate.mockReturnValue(query);
    query.sort.mockReturnValue(query);
    query.lean.mockResolvedValue([{ _id: machineId, lastSeenAt: null, workLocation: { name: 'HQ', isActive: false } }]);
    mocks.machineFind.mockReturnValue(query);
    const res = response();

    await listMachines({}, res);

    expect(mocks.mappingCount).toHaveBeenCalledWith({ machine: machineId, isActive: true });
    expect(res.json).toHaveBeenCalledWith({ items: [expect.objectContaining({ mappedEmployeeCount: 0, workLocation: { name: 'HQ', isActive: false } })] });
  });

  it('includes the last received punch for each machine mapping', async () => {
    const machineQuery = { select: jest.fn().mockResolvedValue({ id: machineId, _id: machineId }) };
    mocks.machineFindById.mockReturnValue(machineQuery);
    const mappingsQuery = { populate: jest.fn(), sort: jest.fn(), lean: jest.fn() };
    mappingsQuery.populate.mockReturnValue(mappingsQuery);
    mappingsQuery.sort.mockReturnValue(mappingsQuery);
    mappingsQuery.lean.mockResolvedValue([{ _id: 'mapping-1', deviceUserId: '4' }]);
    mocks.mappingFind.mockReturnValue(mappingsQuery);
    mocks.punchAggregate.mockResolvedValue([{ _id: '4', lastPunchAt: new Date('2026-12-14T08:00:00Z') }]);
    const res = response();

    await listMappings({ params: { machineId } }, res);

    expect(res.json).toHaveBeenCalledWith({ items: [expect.objectContaining({ deviceUserId: '4', lastPunchAt: new Date('2026-12-14T08:00:00Z') })] });
  });

  it('returns an employee mapping list across machines', async () => {
    mocks.userFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ id: 'cccccccccccccccccccccccc' }) });
    const items = [{ _id: 'mapping-1', deviceUserId: '4', machine: { _id: 'machine-1', name: 'HQ terminal' } }];
    const mappingsQuery = { populate: jest.fn(), sort: jest.fn(), lean: jest.fn() };
    mappingsQuery.populate.mockReturnValue(mappingsQuery);
    mappingsQuery.sort.mockReturnValue(mappingsQuery);
    mappingsQuery.lean.mockResolvedValue(items);
    mocks.mappingFind.mockReturnValue(mappingsQuery);
    mocks.punchAggregate.mockResolvedValue([]);
    const res = response();

    await listEmployeeMappings({ params: { employeeId: 'cccccccccccccccccccccccc' } }, res);

    expect(mocks.mappingFind).toHaveBeenCalledWith({ employee: 'cccccccccccccccccccccccc' });
    expect(res.json).toHaveBeenCalledWith({ items: [expect.objectContaining({ _id: 'mapping-1', lastPunchAt: null })] });
  });
});
