import { describe, expect, jest, test, beforeEach } from '@jest/globals';

const mocked = {
  HolidayCalendar: { find: jest.fn() },
  Holiday: { find: jest.fn() },
  WorkAssignment: { find: jest.fn() },
};

jest.unstable_mockModule('../models/HolidayCalendar.js', () => ({ default: mocked.HolidayCalendar }));
jest.unstable_mockModule('../models/Holiday.js', () => ({ default: mocked.Holiday }));
jest.unstable_mockModule('../models/WorkAssignment.js', () => ({ default: mocked.WorkAssignment }));

const { buildLeaveDateBreakdown } = await import('./leaveCalendar.js');

function queryResult(value) {
  return { select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) };
}

function setup({ calendars, holidays = [], assignments = [] }) {
  mocked.HolidayCalendar.find.mockReturnValue(queryResult(calendars));
  mocked.Holiday.find.mockReturnValue(queryResult(holidays));
  mocked.WorkAssignment.find.mockReturnValue(queryResult(assignments));
}

describe('leave calendar date calculation', () => {
  beforeEach(() => jest.clearAllMocks());

  test('excludes weekly offs and applicable holidays from requested leave days', async () => {
    const calendar = { _id: 'cal-1', code: 'default', name: 'Default', departments: [], locations: [], weeklyOffDays: [0], isDefault: true, isActive: true };
    setup({ calendars: [calendar], holidays: [{ date: '2026-12-02', name: 'Company holiday', departments: [], locations: [], isActive: true }] });

    const result = await buildLeaveDateBreakdown({ _id: 'employee-1', department: 'Engineering' }, '2026-12-01', '2026-12-03');

    expect(result.requestedDays).toBe(2);
    expect(result.days).toEqual([
      { date: '2026-12-01', kind: 'working', holidayName: undefined, fraction: 1 },
      { date: '2026-12-02', kind: 'holiday', holidayName: 'Company holiday', fraction: 0 },
      { date: '2026-12-03', kind: 'working', holidayName: undefined, fraction: 1 },
    ]);
  });

  test('charges half a day and rejects half-day spans across multiple dates', async () => {
    setup({ calendars: [{ _id: 'cal-1', code: 'default', name: 'Default', departments: [], locations: [], weeklyOffDays: [], isDefault: true, isActive: true }] });
    const result = await buildLeaveDateBreakdown({ _id: 'employee-1' }, '2026-12-01', '2026-12-01', 'half_am');
    expect(result.requestedDays).toBe(0.5);
    await expect(buildLeaveDateBreakdown({ _id: 'employee-1' }, '2026-12-01', '2026-12-02', 'half_pm')).rejects.toThrow('Half-day leave must use one date');
  });

  test('reports missing calendar and rejects impossible calendar dates', async () => {
    setup({ calendars: [] });
    await expect(buildLeaveDateBreakdown({ _id: 'employee-1' }, '2026-12-01', '2026-12-01')).rejects.toThrow('An active holiday calendar must be configured');
    await expect(buildLeaveDateBreakdown({ _id: 'employee-1' }, '2026-02-30', '2026-03-01')).rejects.toThrow('Provide a valid date range');
  });

  test('does not count a holiday scoped to another department', async () => {
    const calendar = { _id: 'cal-1', code: 'default', name: 'Default', departments: [], locations: [], weeklyOffDays: [], isDefault: true, isActive: true };
    setup({ calendars: [calendar], holidays: [{ date: '2026-12-01', name: 'Other team holiday', departments: ['Finance'], locations: [], isActive: true }] });
    const result = await buildLeaveDateBreakdown({ _id: 'employee-1', department: 'Engineering' }, '2026-12-01', '2026-12-01');
    expect(result.requestedDays).toBe(1);
    expect(result.days[0].kind).toBe('working');
  });
});
