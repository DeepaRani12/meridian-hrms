import { describe, expect, it } from '@jest/globals';
import { DEVICE_COMMAND_KINDS } from '../models/DeviceCommand.js';
import { parseCommandReplies } from './deviceCommandService.js';

describe('device command replies', () => {
  it('parses devicecmd result lines and sanitises the stored reply', () => {
    expect(parseCommandReplies(Buffer.from('ID=12&Return=0&CMD=DATA\nID=13&Return=-1002&CMD=DATA\r\n'))).toEqual([
      { commandId: 12, returnCode: 0, reply: 'ID=12&Return=0&CMD=DATA' },
      { commandId: 13, returnCode: -1002, reply: 'ID=13&Return=-1002&CMD=DATA' },
    ]);
    expect(parseCommandReplies('ID=14&Return=0&Passwd=1234')[0].reply).toBe('ID=14&Return=0&Passwd=[REDACTED]');
  });

  it('ignores lines without a numeric command ID, so device data cannot define commands', () => {
    expect(parseCommandReplies('CMD=DELETE_USERS\nC:1:CLEAR DATA\nID=abc&Return=0')).toEqual([]);
    expect(parseCommandReplies(undefined)).toEqual([]);
  });

  it('only offers a whitelisted read-only user query command', () => {
    expect(DEVICE_COMMAND_KINDS).toEqual({ 'query-users': 'DATA QUERY USERINFO' });
  });
});
