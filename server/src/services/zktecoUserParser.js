// Parser for ZKTeco ADMS user-information uploads (OPERLOG "USER PIN=..." lines and
// USERINFO-style "PIN=..." lines).
//
// IMPORTANT: the exact wire format produced by the ZAM180 (Push Service 3.0.6S) has not
// yet been confirmed with captured traffic. This parser accepts the documented
// tab-separated key=value layout and a space-separated variant, and must be checked
// against real captures (see server/docs/machine-users.md) before relying on it.
//
// Device field meanings in the ZKTeco push protocol:
//   PIN      -> device user ID (NOT a password)
//   Passwd   -> the user's machine password/PIN credential (may be absent)
//   Card     -> RFID card number
//   Pri      -> privilege (0 = normal user, 14 = administrator on most firmware)
//   Grp      -> group
// Biometric template records (FP, FACE, BIODATA, BIOPHOTO, USERPIC, ... or any line
// carrying TMP/Tmp/Content data) are counted and discarded; they are never returned.

const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_LINE_LENGTH = 8192;
const MAX_USERS = 2000;

const KNOWN_KEYS = ['PIN', 'Name', 'Pri', 'Passwd', 'Password', 'Pwd', 'Card', 'Grp', 'TZ', 'Verify', 'ViceCard', 'Category', 'StartDatetime', 'EndDatetime'];
const KEY_LOOKUP = new Map(KNOWN_KEYS.map((key) => [key.toLowerCase(), key]));
const CREDENTIAL_KEYS = new Set(['passwd', 'password', 'pwd']);
const TEMPLATE_PREFIX = /^(FP|FINGERTMP|FACE|FVEIN|BIODATA|BIOPHOTO|USERPIC|BIO)\b/i;
const TEMPLATE_FIELD = /(^|[\t ])(TMP|Tmp|Template|Content)=/;
const SAFE_DEVICE_USER_ID = /^[A-Za-z0-9._-]{1,80}$/;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function isBiometricTemplateLine(line) {
  return TEMPLATE_PREFIX.test(line.trim()) || TEMPLATE_FIELD.test(line);
}

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

// Split "Key=value" pairs. Tab-separated input is split on tabs (values may contain
// spaces). Otherwise known keys are located by position so that unquoted values with
// spaces (e.g. Name=JATIN SHARMA) stay intact.
function keyValuePairs(body) {
  const pairs = new Map();
  if (body.includes('\t')) {
    for (const part of body.split('\t')) {
      const separator = part.indexOf('=');
      if (separator <= 0) continue;
      const key = KEY_LOOKUP.get(part.slice(0, separator).trim().toLowerCase());
      if (key && !pairs.has(key)) pairs.set(key, unquote(part.slice(separator + 1)));
    }
    return pairs;
  }
  const pattern = new RegExp(`(^|\\s)(${KNOWN_KEYS.join('|')})=`, 'gi');
  const starts = [];
  for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
    starts.push({ key: KEY_LOOKUP.get(match[2].toLowerCase()), keyStart: match.index + match[1].length, valueStart: pattern.lastIndex });
  }
  starts.forEach((entry, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].keyStart : body.length;
    if (!pairs.has(entry.key)) pairs.set(entry.key, unquote(body.slice(entry.valueStart, end)));
  });
  return pairs;
}

function cleanText(value, maxLength) {
  return value.replace(CONTROL_CHARS, '').trim().slice(0, maxLength);
}

function normalizeCard(value) {
  const cleaned = cleanText(value.replace(/^\[|\]$/g, ''), 80);
  return cleaned && !/^0+$/.test(cleaned) ? cleaned : '';
}

export function parseUserLine(rawLine) {
  const line = rawLine.replace(/\r$/, '');
  if (!line.trim()) return { kind: 'empty' };
  if (line.length > MAX_LINE_LENGTH) return { kind: 'invalid', reason: 'line-too-long' };
  if (isBiometricTemplateLine(line)) return { kind: 'template' };
  const body = line.replace(/^\s*USER(INFO)?(\s+|\t)/i, '');
  if (!/^\s*PIN=/i.test(body)) return { kind: 'ignored' };
  const pairs = keyValuePairs(body);
  const deviceUserId = (pairs.get('PIN') || '').trim();
  if (!SAFE_DEVICE_USER_ID.test(deviceUserId)) return { kind: 'invalid', reason: 'invalid-device-user-id' };

  const user = { deviceUserId };
  if (pairs.has('Name')) {
    const name = cleanText(pairs.get('Name'), 120);
    if (name) user.name = name;
  }
  if (pairs.has('Card')) {
    const card = normalizeCard(pairs.get('Card'));
    if (card) user.cardNumber = card;
  }
  if (pairs.has('Pri') && /^\d{1,3}$/.test(pairs.get('Pri').trim())) user.privilege = Number(pairs.get('Pri').trim());
  if (pairs.has('Grp')) {
    const group = cleanText(pairs.get('Grp'), 40);
    if (group) user.group = group;
  }
  for (const [key, value] of pairs) {
    if (!CREDENTIAL_KEYS.has(key.toLowerCase())) continue;
    const credential = value.replace(CONTROL_CHARS, '');
    if (credential && credential.length <= 64) {
      user.credential = credential;
      break;
    }
  }
  return { kind: 'user', user };
}

export function parseZkUserUpload(payload) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload ?? ''), 'utf8');
  if (bytes.length === 0 || bytes.length > MAX_PAYLOAD_BYTES) throw new Error('User payload size is invalid.');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('User payload must be valid UTF-8 text.');
  }
  const byId = new Map();
  const counts = { users: 0, templatesDiscarded: 0, ignored: 0, invalid: 0 };
  for (const line of text.split(/\n/)) {
    const result = parseUserLine(line);
    if (result.kind === 'empty') continue;
    if (result.kind === 'template') { counts.templatesDiscarded += 1; continue; }
    if (result.kind === 'ignored') { counts.ignored += 1; continue; }
    if (result.kind === 'invalid') { counts.invalid += 1; continue; }
    const existing = byId.get(result.user.deviceUserId) || {};
    byId.set(result.user.deviceUserId, { ...existing, ...result.user });
    if (byId.size > MAX_USERS) throw new Error('User payload contains too many users.');
  }
  const users = [...byId.values()];
  counts.users = users.length;
  return { users, counts };
}

export const zktecoUserParserLimits = { maxPayloadBytes: MAX_PAYLOAD_BYTES, maxLineLength: MAX_LINE_LENGTH, maxUsers: MAX_USERS };
