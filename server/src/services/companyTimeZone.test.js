import { describe, expect, test } from '@jest/globals';
import { resolveCompanyTimeZone } from './companyTimeZone.js';

describe('resolveCompanyTimeZone', () => {
  test('uses a saved company timezone when present', () => {
    expect(resolveCompanyTimeZone(' Europe/Paris ')).toBe('Europe/Paris');
  });

  test('uses the configured fallback when the saved timezone is empty', () => {
    expect(resolveCompanyTimeZone('', 'Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(resolveCompanyTimeZone(null, 'America/Chicago')).toBe('America/Chicago');
  });
});
