import { describe, expect, it } from '@jest/globals';
import { formatDateInTimeZone, localDateTimeToUtc } from './timeZone.js';

describe('company timezone conversion', () => {
  it('converts company-local values to UTC without assuming India time', () => {
    expect(localDateTimeToUtc('2026-11-27', '09:00', 'Asia/Kolkata').toISOString()).toBe('2026-11-27T03:30:00.000Z');
    expect(localDateTimeToUtc('2026-11-27', '09:00', 'America/New_York').toISOString()).toBe('2026-11-27T14:00:00.000Z');
  });

  it('derives the company work date in the configured timezone', () => {
    expect(formatDateInTimeZone(new Date('2026-11-27T03:30:00.000Z'), 'Asia/Kolkata')).toBe('2026-11-27');
    expect(formatDateInTimeZone(new Date('2026-11-27T03:30:00.000Z'), 'America/New_York')).toBe('2026-11-26');
  });

  it('rejects invalid or daylight-saving gap local timestamps', () => {
    expect(() => localDateTimeToUtc('2026-02-30', '09:00', 'Asia/Kolkata')).toThrow();
    expect(() => localDateTimeToUtc('2026-03-08', '02:30', 'America/New_York')).toThrow();
    expect(() => localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York')).toThrow();
  });
});
