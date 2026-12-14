import { describe, expect, it } from '@jest/globals';
import { parseZkAttlog } from './zktecoPushParser.js';

describe('ZKTeco Push Service attendance parser', () => {
  it('parses face, card and PIN punches as device-local timestamps', () => {
    const { rows, rejected } = parseZkAttlog(
      'PIN\tTime\tStatus\tVerify\tWorkcode\tReserved\r\n1001\t2026-12-14 08:00:00\t0\t15\t0\t0\r\n1002\t2026-12-14 17:00:00\t1\t2\t0\t0\r\n1003\t2026-12-14 17:30:00\t1\t0\t0\t0',
      'Asia/Kolkata',
    );
    expect(rejected).toEqual([]);
    expect(rows.map((row) => [row.deviceUserId, row.action, row.verifyType])).toEqual([
      ['1001', 'check-in', 'face'],
      ['1002', 'check-out', 'card'],
      ['1003', 'check-out', 'pin'],
    ]);
    expect(rows[0].deviceTime.toISOString()).toBe('2026-12-14T02:30:00.000Z');
    expect(rows[2].localDate).toBe('2026-12-14');
  });

  it('returns malformed rows for rejection without retaining an unexpected template column', () => {
    const { rows, rejected } = parseZkAttlog('1001\t2026-12-14 08:00:00\t0\t15\t0\t0\tFACE_TEMPLATE_DATA', 'UTC');
    expect(rows).toEqual([]);
    expect(rejected).toEqual([expect.objectContaining({
      deviceUserId: '1001',
      rawLine: '',
      reason: 'Attendance line must contain four to six tab-separated fields.',
    })]);
  });

  it('does not retain template-like data in optional fields', () => {
    const { rows, rejected } = parseZkAttlog('1001\t2026-12-14 08:00:00\t0\t15\t0\tABCD1234+/==', 'UTC');
    expect(rows).toEqual([]);
    expect(rejected[0]).toMatchObject({ rawLine: '', reason: 'Optional attendance fields contain unsupported data.' });
  });

  it('rejects invalid timestamps and oversized request bodies', () => {
    const invalidTime = parseZkAttlog('1001\t2026-99-99 08:00:00\t0\t15', 'UTC');
    expect(invalidTime.rows).toHaveLength(0);
    expect(invalidTime.rejected[0]?.deviceTime).toBeUndefined();
    expect(() => parseZkAttlog(Buffer.alloc(65 * 1024), 'UTC')).toThrow('Attendance payload size is invalid.');
  });

  it('caps the number of records independently of the byte-size limit', () => {
    const row = '1001\t2026-12-14 08:00:00\t0\t15';
    expect(() => parseZkAttlog(Array(501).fill(row).join('\n'), 'UTC')).toThrow('Attendance batch contains too many lines.');
  });
});
