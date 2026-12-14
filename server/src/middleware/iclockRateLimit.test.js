import { afterEach, describe, expect, it } from '@jest/globals';
import express from 'express';
import { createIclockRateLimiters } from './iclockRateLimit.js';

const servers = [];
async function startServer(options) {
  const app = express();
  app.set('trust proxy', 1);
  const limits = createIclockRateLimiters(options);
  app.get('/iclock/cdata', limits.byIp, limits.bySerial, (_req, res) => res.send('OK'));
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}/iclock/cdata`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

describe('iClock request rate limits', () => {
  it('limits requests per client IP across serial numbers', async () => {
    const url = await startServer({ windowMs: 60_000, ipLimit: 1, serialLimit: 10 });
    expect((await fetch(`${url}?SN=SERIAL-A`)).status).toBe(200);
    expect((await fetch(`${url}?SN=SERIAL-B`)).status).toBe(429);
  });

  it('limits requests per serial across client IPs', async () => {
    const url = await startServer({ windowMs: 60_000, ipLimit: 10, serialLimit: 1 });
    expect((await fetch(`${url}?SN=SERIAL-A`, { headers: { 'X-Forwarded-For': '192.0.2.10' } })).status).toBe(200);
    expect((await fetch(`${url}?SN=SERIAL-A`, { headers: { 'X-Forwarded-For': '192.0.2.11' } })).status).toBe(429);
  });
});
