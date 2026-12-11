import { describe, expect, test } from '@jest/globals';
import { resolveCompanyTimeZone } from './companyTimeZone.js';

describe('company attendance timezone fallback', () => {
  test('uses policy timezone when present and ATTENDANCE_TIMEZONE fallback when empty', () => {
    expect(resolveCompanyTimeZone('Europe/Paris', 'Asia/Kolkata')).toBe('Europe/Paris');
    expect(resolveCompanyTimeZone('', 'Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(resolveCompanyTimeZone(null, 'America/Chicago')).toBe('America/Chicago');
  });
});
