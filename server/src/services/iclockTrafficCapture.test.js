import { describe, expect, it } from '@jest/globals';
import { effectiveCaptureState, iclockLogLine, requestSummary, sanitizeIclockBody } from './iclockTrafficCapture.js';

describe('iClock diagnostic capture sanitising', () => {
  it('redacts credentials and removes biometric template records from body previews', () => {
    const body = Buffer.from([
      'USER PIN=1\tName=JATIN SHARMA\tPri=0\tPasswd=1234\tCard=778899',
      'USER PIN=2 Name=SWATI Password=9999 Grp=1',
      'USER PIN=3\tPwd="77 88"',
      'FP PIN=1\tFID=6\tSize=1184\tValid=1\tTMP=TEMPLATEDATA',
      'BIODATA Pin=1\tTmp=MORETEMPLATE',
      'FACE PIN=1\tTMP=FACETEMPLATE',
    ].join('\n'));
    const preview = sanitizeIclockBody(body);
    for (const secret of ['1234', '9999', '77 88', 'TEMPLATEDATA', 'MORETEMPLATE', 'FACETEMPLATE']) expect(preview).not.toContain(secret);
    expect(preview).toContain('Passwd=[REDACTED]');
    expect(preview).toContain('Password=[REDACTED]');
    expect(preview).toContain('[biometric template record removed]');
    // The device user ID (PIN=) is an identifier, not a credential, and stays visible for diagnosis.
    expect(preview).toContain('USER PIN=1');
    expect(preview).toContain('Card=778899');
  });

  it('limits preview size and tolerates empty or non-buffer bodies', () => {
    expect(sanitizeIclockBody(Buffer.alloc(0))).toBe('');
    expect(sanitizeIclockBody(undefined)).toBe('');
    expect(sanitizeIclockBody({})).toBe('');
    expect(sanitizeIclockBody(Buffer.from('A'.repeat(20000))).length).toBe(2048);
  });

  it('writes one concise log line with no body or credential content', () => {
    const req = {
      method: 'POST',
      path: '/cdata',
      query: { SN: 'JYK8250300141', table: 'OPERLOG', Stamp: '9999' },
      headers: { 'content-length': '64' },
      body: Buffer.from('USER PIN=1\tPasswd=1234\nFP PIN=1\tTMP=TEMPLATE'),
    };
    const summary = requestSummary(req, { statusCode: 200 });
    const line = iclockLogLine(summary);
    expect(JSON.parse(line)).toEqual({ event: 'iclock.request', method: 'POST', path: '/cdata', table: 'OPERLOG', sn: 'JYK8250300141', contentLength: 64, status: 200 });
    expect(line).not.toContain('1234');
    expect(line).not.toContain('TEMPLATE');
    expect(line.split('\n')).toHaveLength(1);
  });

  it('reports capture as stopped after 30 minutes or 100 requests', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    const active = { enabled: true, startedAt: new Date('2026-12-15T09:45:00Z'), expiresAt: new Date('2026-12-15T10:15:00Z'), requestCount: 5, maxRequests: 100 };
    expect(effectiveCaptureState(active, now)).toEqual(expect.objectContaining({ enabled: true, stopReason: '' }));
    expect(effectiveCaptureState({ ...active, expiresAt: new Date('2026-12-15T09:59:59Z') }, now)).toEqual(expect.objectContaining({ enabled: false, stopReason: 'time-limit' }));
    expect(effectiveCaptureState({ ...active, requestCount: 100 }, now)).toEqual(expect.objectContaining({ enabled: false, stopReason: 'request-limit' }));
    expect(effectiveCaptureState(undefined, now)).toEqual(expect.objectContaining({ enabled: false, requestCount: 0, maxRequests: 100 }));
  });
});
