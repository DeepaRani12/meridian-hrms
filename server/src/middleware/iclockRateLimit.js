import rateLimit from 'express-rate-limit';

function serialKey(req) {
  const entries = Object.entries(req.query || {});
  const serial = entries.find(([key]) => key.toLowerCase() === 'sn')?.[1];
  if (typeof serial === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(serial.trim())) return `serial:${serial.trim().toUpperCase()}`;
  return 'serial:missing';
}

export function createIclockRateLimiters({ windowMs = 60_000, ipLimit = 120, serialLimit = 30 } = {}) {
  const common = { windowMs, standardHeaders: true, legacyHeaders: false, handler: (_req, res) => res.status(429).type('text/plain').send('Rate limit exceeded') };
  return {
    byIp: rateLimit({ ...common, limit: ipLimit }),
    bySerial: rateLimit({ ...common, limit: serialLimit, keyGenerator: serialKey }),
  };
}

export const iclockRateLimiters = createIclockRateLimiters();
