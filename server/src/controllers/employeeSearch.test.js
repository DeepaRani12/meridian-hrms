import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mocks = { find: jest.fn(), countDocuments: jest.fn(), distinct: jest.fn(), profileFind: jest.fn() };
let lastQuery;

jest.unstable_mockModule('../models/User.js', () => ({
  default: { find: mocks.find, countDocuments: mocks.countDocuments, distinct: mocks.distinct },
}));
jest.unstable_mockModule('../models/FaceProfile.js', () => ({ default: { find: mocks.profileFind } }));

const { employeeDepartments, employees } = await import('./hrController.js');

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  mocks.find.mockImplementation((filter) => {
    lastQuery = { filter, select: jest.fn(), sort: jest.fn(), skip: jest.fn(), limit: jest.fn() };
    lastQuery.select.mockReturnValue(lastQuery);
    lastQuery.sort.mockReturnValue(lastQuery);
    lastQuery.skip.mockReturnValue(lastQuery);
    lastQuery.limit.mockResolvedValue([{ id: 'u1', toJSON: () => ({ _id: 'u1', name: 'Swati' }) }]);
    return lastQuery;
  });
  mocks.countDocuments.mockResolvedValue(45);
  mocks.profileFind.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });
});

describe('employee directory search', () => {
  it('searches code, name, email and department case-insensitively on the server', async () => {
    const res = response();
    await employees({ query: { search: 'sWaT', page: '1', limit: '20' } }, res);
    const { $or } = lastQuery.filter;
    for (const field of ['employeeId', 'name', 'email', 'department']) {
      const clause = $or.find((item) => item[field]);
      expect(clause[field]).toBeInstanceOf(RegExp);
      expect(clause[field].flags).toContain('i');
      expect(clause[field].test('xxSWATIxx')).toBe(true);
    }
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ total: 45, page: 1, pages: 3 }));
  });

  it('matches partial employee codes and escapes regular-expression characters', async () => {
    await employees({ query: { search: '100' } }, response());
    expect(lastQuery.filter.$or.find((item) => item.employeeId).employeeId.test('1001')).toBe(true);
    await employees({ query: { search: 'a.b(' } }, response());
    const name = lastQuery.filter.$or.find((item) => item.name).name;
    expect(name.test('A.B(')).toBe(true);
    expect(name.test('axb(')).toBe(false);
  });

  it('paginates search results on the server and combines department and location filters', async () => {
    await employees({ query: { search: 'eng', page: '3', limit: '10', department: ' R&D (East) ', location: 'a'.repeat(24) } }, response());
    expect(lastQuery.skip).toHaveBeenCalledWith(20);
    expect(lastQuery.limit).toHaveBeenCalledWith(10);
    expect(lastQuery.filter).toEqual(expect.objectContaining({ primaryWorkLocation: 'a'.repeat(24) }));
    const department = lastQuery.filter.department;
    expect(department).toBeInstanceOf(RegExp);
    expect(department.test('r&d (east)')).toBe(true);
    expect(department.test(' R&D (East)  ')).toBe(true);
    expect(department.test('R&D (East) Ops')).toBe(false);
    expect(department.test('RD East')).toBe(false);
    expect(mocks.countDocuments).toHaveBeenCalledWith(lastQuery.filter);
  });

  it('never selects login passwords', async () => {
    await employees({ query: {} }, response());
    expect(lastQuery.select).toHaveBeenCalledWith('-password');
  });

  it('returns distinct, trimmed department names without loading employees', async () => {
    mocks.distinct.mockResolvedValue(['Sales ', 'Engineering', '', null, 'Sales']);
    const res = response();
    await employeeDepartments({}, res);
    expect(mocks.distinct).toHaveBeenCalledWith('department', { role: { $in: ['hr', 'employee'] } });
    expect(res.json).toHaveBeenCalledWith({ items: ['Engineering', 'Sales'] });
  });
});
