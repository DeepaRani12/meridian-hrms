import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = {
  userFind: jest.fn(),
  userFindOne: jest.fn(),
  structureFind: jest.fn(),
  structureFindById: jest.fn(),
  structureCreate: jest.fn(),
  audit: jest.fn(),
  buildLeaveDateBreakdown: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({ default: { find: mocks.userFind, findOne: mocks.userFindOne } }));
jest.unstable_mockModule('../models/SalaryStructure.js', () => ({ default: { find: mocks.structureFind, findById: mocks.structureFindById, create: mocks.structureCreate } }));
jest.unstable_mockModule('../services/auditService.js', () => ({ recordAudit: mocks.audit }));
jest.unstable_mockModule('../services/leaveCalendar.js', () => ({ buildLeaveDateBreakdown: mocks.buildLeaveDateBreakdown }));

const { createStructure, endStructure, payrollPrecheck } = await import('./payrollController.js');
const response = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const chain = (value) => {
  const query = { select: jest.fn(() => query), sort: jest.fn(() => query), limit: jest.fn(() => query), lean: jest.fn().mockResolvedValue(value) };
  return query;
};
const employeeId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const payrollEmployee = { _id: employeeId, id: employeeId, employeeId: '1001', name: 'Test Employee', role: 'employee', department: 'Engineering' };

describe('payroll readiness and structure date ranges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocks.userFindOne.mockReturnValue({ select: jest.fn().mockResolvedValue(payrollEmployee) });
    mocks.structureFind.mockReturnValue(chain([]));
    mocks.structureCreate.mockResolvedValue({ id: 'structure-new' });
    mocks.audit.mockResolvedValue({});
    mocks.buildLeaveDateBreakdown.mockResolvedValue({ calendar: { _id: 'calendar' } });
  });

  it('blocks a new structure when an existing open-ended structure overlaps', async () => {
    mocks.structureFind.mockReturnValue(chain([{ _id: 'structure-old', effectiveFrom: new Date('2026-01-01'), effectiveTo: null }]));
    const res = response();
    await createStructure({ body: { employeeId: '1001', basic: 100, hra: 0, professionalTax: 0, overtimeRatePerHour: 0, effectiveFrom: '2026-02-01' }, user: { id: 'admin' } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ existingStructureId: 'structure-old' }));
    expect(mocks.structureCreate).not.toHaveBeenCalled();
  });

  it('allows a new structure after the previous range has been ended', async () => {
    mocks.structureFind.mockReturnValue(chain([{ _id: 'structure-old', effectiveFrom: new Date('2026-01-01'), effectiveTo: new Date('2026-01-31T23:59:59.999Z') }]));
    const res = response();
    await createStructure({ body: { employeeId: '1001', basic: 100, hra: 0, professionalTax: 0, overtimeRatePerHour: 0, effectiveFrom: '2026-02-01' }, user: { id: 'admin' } }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(mocks.structureCreate).toHaveBeenCalled();
  });

  it('rejects end dates that overlap another active structure', async () => {
    const item = { id: 'structure-old', _id: 'structure-old', employee: employeeId, effectiveFrom: new Date('2026-01-01'), isActive: true, save: jest.fn() };
    mocks.structureFindById.mockResolvedValue(item);
    mocks.structureFind.mockReturnValue(chain([{ effectiveFrom: new Date('2026-02-01'), effectiveTo: null }]));
    const res = response();
    await endStructure({ params: { structureId: 'structure-old' }, body: { effectiveTo: '2026-02-10' }, user: { id: 'admin' } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(item.save).not.toHaveBeenCalled();
  });

  it('reports missing structure, overlapping structures and missing holiday calendars per employee', async () => {
    const secondEmployee = { ...payrollEmployee, _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', id: 'bbbbbbbbbbbbbbbbbbbbbbbb', employeeId: '1002', name: 'Second Employee' };
    mocks.userFind.mockReturnValue(chain([payrollEmployee, secondEmployee]));
    mocks.structureFind.mockReturnValue(chain([
      { employee: secondEmployee._id, effectiveFrom: new Date('2026-01-01'), effectiveTo: null },
      { employee: secondEmployee._id, effectiveFrom: new Date('2026-02-01'), effectiveTo: null },
    ]));
    mocks.buildLeaveDateBreakdown.mockRejectedValue(new Error('An active holiday calendar must be configured for the employee department or location'));
    const res = response();
    await payrollPrecheck({ query: { month: '2026-03' }, user: { role: 'admin' } }, res);
    const result = res.json.mock.calls[0][0];
    expect(result).toMatchObject({ employeeCount: 2, blockedEmployeeCount: 2, counts: { missing_structure: 1, overlapping_structures: 1, missing_holiday_calendar: 2 } });
    expect(result.items[0].blockers).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'missing_structure', fixPage: 'payroll' })]));
    expect(result.items[1].blockers).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'overlapping_structures' })]));
  });

  it('limits HR pre-checks to employee-role accounts', async () => {
    mocks.userFind.mockReturnValue(chain([]));
    mocks.structureFind.mockReturnValue(chain([]));
    const res = response();
    await payrollPrecheck({ query: { month: '2026-03' }, user: { role: 'hr' } }, res);
    expect(mocks.userFind).toHaveBeenCalledWith(expect.objectContaining({ role: { $in: ['employee'] } }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ employeeCount: 0, items: [] }));
  });
});
