import { describe, expect, it } from '@jest/globals';
import { isBiometricTemplateLine, parseUserLine, parseZkUserUpload } from './zktecoUserParser.js';

describe('ZKTeco user-information parser', () => {
  it('parses the space-separated example without confusing ID, card and password', () => {
    expect(parseUserLine('USER PIN=1 Name=JATIN SHARMA Pri=0 Card=123456 Grp=1 Passwd=1234')).toEqual({
      kind: 'user',
      user: { deviceUserId: '1', name: 'JATIN SHARMA', privilege: 0, cardNumber: '123456', group: '1', credential: '1234' },
    });
  });

  it('parses tab-separated OPERLOG and USERINFO lines, keeping device user IDs as strings', () => {
    expect(parseUserLine('USER PIN=0007\tName=DEVILAL JAKHAR\tPri=14\tPasswd=\tCard=[0000000000]\tGrp=1\tTZ=0000000100000000\tVerify=0').user)
      .toEqual({ deviceUserId: '0007', name: 'DEVILAL JAKHAR', privilege: 14, group: '1' });
    expect(parseUserLine('PIN=3\tName=SWATI\tPri=0\tPasswd=9876\tCard=55443322').user)
      .toEqual({ deviceUserId: '3', name: 'SWATI', privilege: 0, cardNumber: '55443322', credential: '9876' });
  });

  it('supports quoted values', () => {
    expect(parseUserLine('USER PIN="12" Name="SWATI K" Card="998877" Passwd="45 67"').user)
      .toEqual({ deviceUserId: '12', name: 'SWATI K', cardNumber: '998877', credential: '45 67' });
  });

  it('handles missing optional fields and does not invent a credential', () => {
    const { user } = parseUserLine('USER PIN=42');
    expect(user).toEqual({ deviceUserId: '42' });
    expect(Object.hasOwn(user, 'credential')).toBe(false);
    expect(parseUserLine('USER PIN=43\tName=\tPasswd=\tCard=0').user).toEqual({ deviceUserId: '43' });
  });

  it('accepts Password and Pwd spellings as the machine credential', () => {
    expect(parseUserLine('USER PIN=5\tPassword=1111').user.credential).toBe('1111');
    expect(parseUserLine('USER PIN=6\tPwd=2222').user.credential).toBe('2222');
  });

  it('rejects unsafe device user IDs and ignores unrelated operation lines', () => {
    expect(parseUserLine('USER PIN=../etc Name=X').kind).toBe('invalid');
    expect(parseUserLine('OPLOG 4\t0\t2026-12-15 09:00:00\t0\t0\t0\t0').kind).toBe('ignored');
  });

  it('recognises and discards biometric template records', () => {
    for (const line of [
      'FP PIN=1\tFID=6\tSize=1184\tValid=1\tTMP=TV1TUzIxAAAD',
      'FACE PIN=1\tFID=0\tSIZE=2048\tVALID=1\tTMP=AAAABBBB',
      'BIODATA Pin=1\tNo=0\tIndex=0\tValid=1\tType=9\tTmp=QUJD',
      'BIOPHOTO PIN=1\tFileName=1.jpg\tSize=10\tContent=/9j/4AAQ',
      'USERPIC PIN=1\tFileName=1.jpg\tSize=10\tContent=/9j/4AAQ',
    ]) {
      expect(isBiometricTemplateLine(line)).toBe(true);
      expect(parseUserLine(line)).toEqual({ kind: 'template' });
    }
  });

  it('parses a mixed upload, merges repeated users and returns no template data', () => {
    const payload = [
      'USER PIN=1\tName=JATIN SHARMA\tPri=0\tPasswd=1234\tCard=123456\tGrp=1',
      'FP PIN=1\tFID=6\tSize=1184\tValid=1\tTMP=SECRET-TEMPLATE-DATA',
      'USER PIN=2\tName=DEVILAL JAKHAR\tPri=0\tPasswd=\tCard=\tGrp=1',
      'USER PIN=3\tName=SWATI\tPri=0\tGrp=1',
      'USER PIN=1\tName=JATIN SHARMA\tCard=123456',
      'OPLOG 4\t0\t2026-12-15 09:00:00\t0\t0\t0\t0',
      '',
    ].join('\r\n');
    const result = parseZkUserUpload(Buffer.from(payload));
    expect(result.counts).toEqual({ users: 3, templatesDiscarded: 1, ignored: 1, invalid: 0 });
    expect(result.users.map((user) => user.deviceUserId)).toEqual(['1', '2', '3']);
    expect(result.users[0]).toEqual({ deviceUserId: '1', name: 'JATIN SHARMA', privilege: 0, credential: '1234', cardNumber: '123456', group: '1' });
    expect(JSON.stringify(result)).not.toContain('SECRET-TEMPLATE-DATA');
  });

  it('rejects empty, oversized and non-UTF-8 payloads', () => {
    expect(() => parseZkUserUpload(Buffer.alloc(0))).toThrow('User payload size is invalid.');
    expect(() => parseZkUserUpload(Buffer.alloc(64 * 1024 + 1, 0x41))).toThrow('User payload size is invalid.');
    expect(() => parseZkUserUpload(Buffer.from([0xff, 0xfe, 0x00]))).toThrow('User payload must be valid UTF-8 text.');
  });
});
