import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import os from 'node:os';
import mongoose from 'mongoose';

const previousDirectory = process.cwd();
process.chdir(os.tmpdir()); // Ensure this test cannot load the developer's server/.env.
Object.assign(process.env, {
  NODE_ENV: 'production',
  CLIENT_URL: 'https://shashwat-hrms-test-web.onrender.com',
  CORS_ORIGINS: 'https://shashwat-hrms-test-web.onrender.com',
  DESKTOP_CORS_ORIGIN: 'app://hrms',
  WEBAUTHN_RP_ID: 'shashwat-hrms-test-web.onrender.com',
  WEBAUTHN_ORIGINS: 'https://shashwat-hrms-test-web.onrender.com',
  MONGO_URI: '',
});
const { default: app } = await import('./app.js');
const { config } = await import('./config.js');

let server;
let apiOrigin;
beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  apiOrigin = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.chdir(previousDirectory);
});

describe('Render test deployment HTTP policy', () => {
  it('does not fall back to the local meridian_hrms database in production', () => {
    expect(config.mongoUri).toBe('');
  });

  it('allows only the configured HTTPS frontend origin', async () => {
    const allowed = await fetch(`${apiOrigin}/api/health`, { headers: { Origin: 'https://shashwat-hrms-test-web.onrender.com' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://shashwat-hrms-test-web.onrender.com');

    const localhost = await fetch(`${apiOrigin}/api/health`, { headers: { Origin: 'http://localhost:8080' } });
    expect(localhost.status).toBe(403);
    expect(localhost.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('allows the exact desktop origin and Authorization preflight', async () => {
    const response = await fetch(`${apiOrigin}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'app://hrms',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('app://hrms');
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
    expect(response.headers.get('access-control-allow-headers')).toContain('Authorization');
  });

  it('does not allow another custom origin', async () => {
    const response = await fetch(`${apiOrigin}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'app://untrusted',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('reports unavailable until MongoDB is connected', async () => {
    const response = await fetch(`${apiOrigin}/api/health`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable', database: 'disconnected' });
  });
});
