import { localDateTimeToUtc } from './timeZone.js';

const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_LINES = 500;
const MAX_LINE_LENGTH = 2048;
const MAX_FIELD_LENGTH = 80;

const safeDeviceUserId = (value) => /^[A-Za-z0-9._-]{1,80}$/.test(value);
const isValidLocalDateTime = (value) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value);

function parseDeviceTime(value, timeZone) {
  if (!isValidLocalDateTime(value)) throw new Error('Device time must use YYYY-MM-DD HH:mm:ss.');
  const [date, time] = value.split(' ');
  const second = Number(time.slice(-2));
  if (second > 59) throw new Error('Device seconds are invalid.');
  const minuteInstant = localDateTimeToUtc(date, `${time.slice(0, 5)}`, timeZone);
  return { deviceTime: new Date(minuteInstant.getTime() + second * 1000), localDate: date };
}

function verifyType(value) {
  const normalized = value.trim().toUpperCase();
  if (normalized === 'FACE' || normalized === '15') return 'face';
  if (normalized === 'CARD' || normalized === '2') return 'card';
  if (['PIN', 'PASSWORD', '0', '3'].includes(normalized)) return 'pin';
  return 'other';
}

function identityCandidate(fields, timeZone) {
  if (!fields || !safeDeviceUserId(fields[0] || '')) return null;
  try {
    const time = parseDeviceTime(fields[1] || '', timeZone);
    return { deviceUserId: fields[0], ...time };
  } catch {
    return null;
  }
}

function parseLine(rawLine, timeZone) {
  if (rawLine.length > MAX_LINE_LENGTH) throw new Error('Attendance line exceeds the supported length.');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(rawLine)) throw new Error('Attendance line contains unsupported control characters.');
  const fields = rawLine.split('\t');
  if (fields.length < 4 || fields.length > 6) throw new Error('Attendance line must contain four to six tab-separated fields.');
  if (fields.some((field) => field.length > MAX_FIELD_LENGTH)) throw new Error('Attendance field exceeds the supported length.');
  const candidate = identityCandidate(fields, timeZone);
  if (!candidate) throw new Error('Device user ID or local timestamp is invalid.');
  if (!/^\d{1,2}$/.test(fields[2])) throw new Error('Punch status must be a numeric code.');
  const statusCode = Number(fields[2]);
  if (statusCode > 15) throw new Error('Punch status code is unsupported.');
  if (!/^(?:\d{1,3}|FACE|CARD|PIN|PASSWORD)$/i.test(fields[3]) || (/^\d+$/.test(fields[3]) && Number(fields[3]) > 255)) {
    throw new Error('Verification type is invalid.');
  }
  for (const field of fields.slice(4)) {
    if (!/^[A-Za-z0-9._-]{0,80}$/.test(field)) throw new Error('Optional attendance fields contain unsupported data.');
  }
  return {
    ...candidate,
    statusCode,
    action: statusCode === 0 ? 'check-in' : statusCode === 1 ? 'check-out' : null,
    verifyType: verifyType(fields[3]),
    rawLine,
  };
}

export function parseZkAttlog(payload, timeZone) {
  // The exact Push Service 3.0.6S wire format must be confirmed against the real ZAM180.
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload ?? ''), 'utf8');
  if (bytes.length === 0 || bytes.length > MAX_PAYLOAD_BYTES) throw new Error('Attendance payload size is invalid.');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Attendance payload must be valid UTF-8 text.');
  }
  if (text.includes('\u0000')) throw new Error('Binary and template payloads are not accepted.');
  const lines = text.split(/\r?\n/);
  if (lines.length > MAX_LINES * 2 + 2) throw new Error('Attendance batch contains too many lines.');
  const recordCount = lines.filter((line, index) => line && !(index === 0 && /^PIN\tTIME\tSTATUS\tVERIFY(?:\t|$)/i.test(line))).length;
  if (recordCount > MAX_LINES) throw new Error('Attendance batch contains too many lines.');
  const rows = [];
  const rejected = [];
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    if (!rawLine) continue;
    if (index === 0 && /^PIN\tTIME\tSTATUS\tVERIFY(?:\t|$)/i.test(rawLine)) continue;
    try {
      rows.push(parseLine(rawLine, timeZone));
    } catch (error) {
      const fields = rawLine.length <= MAX_LINE_LENGTH ? rawLine.split('\t') : [];
      rejected.push({
        ...identityCandidate(fields, timeZone),
        reason: error instanceof Error ? error.message : 'Attendance line is invalid.',
        rawLine: fields.length <= 6
          && fields.every((field) => field.length <= MAX_FIELD_LENGTH)
          && fields.slice(4).every((field) => /^[A-Za-z0-9._-]{0,80}$/.test(field))
          && /^[\x20-\x7E\t]*$/.test(rawLine) ? rawLine : '',
        lineNumber: index + 1,
      });
    }
  }
  if (rows.length === 0 && rejected.length === 0) throw new Error('Attendance payload contains no records.');
  return { rows, rejected };
}

export const zktecoPushLimits = { maxPayloadBytes: MAX_PAYLOAD_BYTES, maxLines: MAX_LINES, maxLineLength: MAX_LINE_LENGTH };
