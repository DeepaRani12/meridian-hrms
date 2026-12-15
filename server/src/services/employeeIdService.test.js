import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const counter = { value: 0 };
const mocks = {
  userAggregate: jest.fn(),
  userFind: jest.fn(),
  counterUpdate: jest.fn(),
  counterIncrement: jest.fn(),
};

jest.unstable_mockModule('../models/User.js', () => ({
  default: {
    aggregate: mocks.userAggregate,
    find: mocks.userFind,
  },
}));
jest.unstable_mockModule('../models/EmployeeIdCounter.js', () => ({
  default: {
    updateOne: mocks.counterUpdate,
    findOneAndUpdate: mocks.counterIncrement,
  },
}));

const {
  allocateNextEmployeeCode,
  advanceEmployeeCodeCounter,
  buildEmployeeCodeMigrationPlan,
  employeeCodeSequence,
  formatEmployeeCode,
} = await import('./employeeIdService.js');

describe('employee code allocation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    counter.value = 0;
    mocks.userAggregate.mockResolvedValue([]);
    mocks.counterUpdate.mockImplementation(async (_filter, update) => {
      counter.value = Math.max(counter.value, update.$max.value);
    });
    mocks.counterIncrement.mockImplementation(async (_filter, update) => {
      counter.value += update.$inc.value;
      return { value: counter.value };
    });
  });

  it('formats numeric employee IDs and rejects values outside the supported range', () => {
    expect(formatEmployeeCode(1001)).toBe('1001');
    expect(formatEmployeeCode(999999999)).toBe('999999999');
    expect(employeeCodeSequence('0042')).toBe(42);
    expect(employeeCodeSequence('EMP42')).toBeNull();
    expect(() => formatEmployeeCode(1000000000)).toThrow(RangeError);
  });

  it('starts at 1001 and allocates after the highest existing numeric ID', async () => {
    mocks.userAggregate.mockResolvedValue([]);

    await expect(allocateNextEmployeeCode()).resolves.toBe('1001');
    expect(mocks.counterUpdate).toHaveBeenCalledWith(
      { _id: 'employee-code' },
      { $max: { value: 1000 } },
      { upsert: true },
    );
    mocks.userAggregate.mockResolvedValue([{ value: 1009 }]);
    await expect(allocateNextEmployeeCode()).resolves.toBe('1010');
  });

  it('advances the counter when an Admin assigns a higher numeric ID', async () => {
    await advanceEmployeeCodeCounter('1009');

    expect(mocks.counterUpdate).toHaveBeenCalledWith(
      { _id: 'employee-code' },
      { $max: { value: 1009 } },
      { upsert: true },
    );
  });

  it('uses the atomic counter to return unique codes under concurrent requests', async () => {
    const codes = await Promise.all(Array.from({ length: 12 }, () => allocateNextEmployeeCode()));

    expect(new Set(codes).size).toBe(12);
    expect(codes.sort((a, b) => Number(a) - Number(b))).toEqual(Array.from({ length: 12 }, (_, index) => formatEmployeeCode(index + 1001)));
  });

  it('previews legacy employee IDs in joining order with a reverse list', () => {
    const plan = buildEmployeeCodeMigrationPlan([
      { _id: 'later', name: 'Later', role: 'employee', employeeId: 'EMPF969CAC800', joiningDate: '2024-02-01' },
      { _id: 'current', name: 'Already numbered', role: 'employee', employeeId: '1003', joiningDate: '2023-01-01' },
      { _id: 'earlier', name: 'Earlier', role: 'hr', employeeId: 'EMPX123', joiningDate: '2023-06-01' },
    ], 1003);

    expect(plan.mappings.map(({ userId, oldCode, newCode }) => ({ userId, oldCode, newCode }))).toEqual([
      { userId: 'earlier', oldCode: 'EMPX123', newCode: '1004' },
      { userId: 'later', oldCode: 'EMPF969CAC800', newCode: '1005' },
    ]);
    expect(plan.rollback).toEqual([
      { userId: 'earlier', name: 'Earlier', restoreCode: 'EMPX123', codeToRevert: '1004' },
      { userId: 'later', name: 'Later', restoreCode: 'EMPF969CAC800', codeToRevert: '1005' },
    ]);
  });
});
