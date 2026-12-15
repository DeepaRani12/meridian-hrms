import AttendanceMachine from '../models/AttendanceMachine.js';
import MachineTrafficCapture from '../models/MachineTrafficCapture.js';
import { isBiometricTemplateLine } from './zktecoUserParser.js';

export const CAPTURE_DURATION_MS = 30 * 60 * 1000;
export const CAPTURE_MAX_REQUESTS = 100;
const PREVIEW_LIMIT = 2048;
const CREDENTIAL_VALUE = /\b(Passwd|Password|Pwd)(\s*=\s*)("[^"]*"|'[^']*'|[^\t\r\n&]*)/gi;
const SERIAL = /^[A-Za-z0-9._-]{1,80}$/;

function queryValue(query, name) {
  const entry = Object.entries(query || {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  const value = typeof entry?.[1] === 'string' ? entry[1] : '';
  return value.replace(/[^\x20-\x7E]/g, '').slice(0, 80);
}

// Removes biometric template records and credential values from a request body.
// The ZKTeco "PIN=" field is the device user ID, not a credential, and is kept.
export function sanitizeIclockBody(body) {
  if (!body || (Buffer.isBuffer(body) && body.length === 0)) return '';
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : '';
  return text
    .slice(0, PREVIEW_LIMIT * 4)
    .split(/\n/)
    .map((line) => (isBiometricTemplateLine(line) ? '[biometric template record removed]' : line.replace(CREDENTIAL_VALUE, '$1$2[REDACTED]')))
    .join('\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, PREVIEW_LIMIT);
}

export function requestSummary(req, res) {
  const lengthHeader = Number(req.headers?.['content-length']);
  const bodyLength = Buffer.isBuffer(req.body) ? req.body.length : 0;
  return {
    method: req.method,
    path: String(req.originalUrl || req.path || '').split('?')[0].slice(0, 80),
    table: queryValue(req.query, 'table'),
    options: queryValue(req.query, 'options'),
    sn: queryValue(req.query, 'SN'),
    contentLength: Number.isFinite(lengthHeader) && lengthHeader >= 0 ? lengthHeader : bodyLength,
    status: res?.statusCode ?? null,
  };
}

// One concise line per iClock request. Never includes the body.
export function iclockLogLine(summary) {
  return JSON.stringify({
    event: 'iclock.request',
    method: summary.method,
    path: summary.path,
    table: summary.table || '-',
    sn: summary.sn || '-',
    contentLength: summary.contentLength,
    status: summary.status,
  });
}

// Atomically claims one capture slot. Returns the machine when this request may be
// captured; disables capture when its time or request limit has been reached.
export async function claimCaptureSlot(serialNumber, now = new Date()) {
  const claimed = await AttendanceMachine.findOneAndUpdate(
    {
      serialNumber,
      'trafficCapture.enabled': true,
      'trafficCapture.expiresAt': { $gt: now },
      $expr: { $lt: ['$trafficCapture.requestCount', { $ifNull: ['$trafficCapture.maxRequests', CAPTURE_MAX_REQUESTS] }] },
    },
    { $inc: { 'trafficCapture.requestCount': 1 } },
    { new: true },
  ).select('_id serialNumber trafficCapture').lean();
  if (claimed) {
    const limit = claimed.trafficCapture.maxRequests || CAPTURE_MAX_REQUESTS;
    if (claimed.trafficCapture.requestCount >= limit) {
      await AttendanceMachine.updateOne(
        { _id: claimed._id, 'trafficCapture.enabled': true },
        { $set: { 'trafficCapture.enabled': false, 'trafficCapture.stoppedAt': now, 'trafficCapture.stopReason': 'request-limit' } },
      );
    }
    return claimed;
  }
  await AttendanceMachine.updateOne(
    { serialNumber, 'trafficCapture.enabled': true, 'trafficCapture.expiresAt': { $lte: now } },
    { $set: { 'trafficCapture.enabled': false, 'trafficCapture.stoppedAt': now, 'trafficCapture.stopReason': 'time-limit' } },
  );
  return null;
}

export async function recordIclockRequest(req, res) {
  const summary = requestSummary(req, res);
  console.log(iclockLogLine(summary));
  if (!SERIAL.test(summary.sn)) return;
  const machine = await claimCaptureSlot(summary.sn.toUpperCase());
  if (!machine) return;
  await MachineTrafficCapture.create({
    machine: machine._id,
    serialNumber: machine.serialNumber,
    receivedAt: new Date(),
    method: summary.method,
    path: summary.path,
    query: { table: summary.table, options: summary.options, SN: summary.sn },
    contentLength: summary.contentLength,
    bodyPreview: sanitizeIclockBody(req.body),
    responseStatus: summary.status,
  });
}

// Express middleware: records after the response is sent so device handling is never delayed.
export function iclockTrafficRecorder(req, res, next) {
  res.on('finish', () => {
    recordIclockRequest(req, res).catch((error) => {
      console.error(JSON.stringify({ event: 'iclock.capture_failed', name: error?.name || 'Error' }));
    });
  });
  next();
}

export function effectiveCaptureState(trafficCapture, now = new Date()) {
  const capture = trafficCapture || {};
  const expired = Boolean(capture.enabled && capture.expiresAt && new Date(capture.expiresAt) <= now);
  const limitReached = Boolean(capture.enabled && (capture.requestCount || 0) >= (capture.maxRequests || CAPTURE_MAX_REQUESTS));
  const enabled = Boolean(capture.enabled) && !expired && !limitReached;
  return {
    enabled,
    startedAt: capture.startedAt || null,
    expiresAt: capture.expiresAt || null,
    requestCount: capture.requestCount || 0,
    maxRequests: capture.maxRequests || CAPTURE_MAX_REQUESTS,
    stoppedAt: capture.stoppedAt || null,
    stopReason: expired ? 'time-limit' : limitReached ? 'request-limit' : capture.stopReason || '',
  };
}
