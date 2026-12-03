const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { createFrontendConfig } = require('../src/config/frontend');

const appPath = path.resolve(__dirname, '../app.js');
const configPath = path.resolve(__dirname, '../src/config/frontend.js');
const schedulingControllerPath = path.resolve(__dirname, '../src/controllers/schedulingController.js');

function withEnvironment(values, callback) {
  const names = ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'FRONTEND_URL', 'FRONTEND_ALLOWED_ORIGINS'];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, values);
  delete require.cache[appPath];
  delete require.cache[configPath];
  delete require.cache[schedulingControllerPath];

  return Promise.resolve().then(callback).finally(() => {
    delete require.cache[appPath];
    delete require.cache[configPath];
    delete require.cache[schedulingControllerPath];
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  });
}

async function withAppServer(values, callback) {
  return withEnvironment(values, async () => {
    const app = require('../app');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    try { await callback(server); }
    finally { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
  });
}

function requestOrigin(server, origin, { method = 'GET', accessControlRequestMethod, accessControlRequestHeaders } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Origin: origin };
    if (accessControlRequestMethod) headers['Access-Control-Request-Method'] = accessControlRequestMethod;
    if (accessControlRequestHeaders) headers['Access-Control-Request-Headers'] = accessControlRequestHeaders;
    const request = http.request({
      host: '127.0.0.1', port: server.address().port, path: '/health-check', method, headers,
    }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.headers));
    });
    request.on('error', reject);
    request.end();
  });
}

test('production requires FRONTEND_URL and fails with a clear startup error', async (t) => {
  assert.throws(
    () => createFrontendConfig({ NODE_ENV: 'production' }),
    /FRONTEND_URL is required in production/,
  );
  await withEnvironment({ NODE_ENV: 'production' }, async () => {
    assert.throws(() => require('../app'), /FRONTEND_URL is required in production/);
  });
});

test('production accepts a valid HTTPS frontend origin and allows no other CORS origin', async (t) => {
  const config = createFrontendConfig({ NODE_ENV: 'production', FRONTEND_URL: 'https://care.example.test/' });
  assert.equal(config.frontendUrl, 'https://care.example.test');
  assert.deepEqual(config.allowedOrigins, ['https://care.example.test']);

  await withAppServer({ NODE_ENV: 'production', FRONTEND_URL: 'https://care.example.test' }, async (server) => {
    const allowed = await requestOrigin(server, 'https://care.example.test');
    const rejected = await requestOrigin(server, 'https://unapproved.example.test');
    const preflight = await requestOrigin(server, 'https://care.example.test', {
      method: 'OPTIONS', accessControlRequestMethod: 'POST', accessControlRequestHeaders: 'authorization,content-type',
    });
    assert.equal(allowed['access-control-allow-origin'], 'https://care.example.test');
    assert.equal(rejected['access-control-allow-origin'], undefined);
    assert.equal(preflight['access-control-allow-origin'], 'https://care.example.test');
    assert.match(preflight['access-control-allow-methods'], /POST/);
    assert.match(preflight['access-control-allow-headers'], /authorization/i);
    assert.match(preflight['access-control-allow-headers'], /content-type/i);
  });
});

test('production rejects invalid, insecure, and path-bearing frontend URLs', () => {
  for (const FRONTEND_URL of ['http://care.example.test', 'https://care.example.test/profile', 'not-a-url', 'https://localhost']) {
    assert.throws(() => createFrontendConfig({ NODE_ENV: 'production', FRONTEND_URL }));
  }
});

test('local development defaults to Vite localhost and accepts explicitly configured loopback origins', async () => {
  const config = createFrontendConfig({ NODE_ENV: 'development' });
  assert.equal(config.frontendUrl, 'http://localhost:5173');
  assert.deepEqual(config.allowedOrigins, ['http://localhost:5173']);

  await withAppServer({
    NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:5173',
    FRONTEND_ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
  }, async (server) => {
    const canonical = await requestOrigin(server, 'http://localhost:5173');
    const additionalLocal = await requestOrigin(server, 'http://127.0.0.1:5173');
    assert.equal(canonical['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(additionalLocal['access-control-allow-origin'], 'http://127.0.0.1:5173');
  });
});

test('booking intake links use the configured frontend origin', async () => {
  await withEnvironment({ NODE_ENV: 'production', FRONTEND_URL: 'https://care.example.test' }, async () => {
    const schedulingService = require('../src/services/schedulingService');
    const notificationService = require('../src/services/notificationService');
    const controller = require('../src/controllers/schedulingController');
    const oldBook = schedulingService.book;
    const oldBookingConfirmed = notificationService.bookingConfirmed;
    schedulingService.book = async () => ({
      _id: 'session-test-id', therapist_id: 'therapist-test-id', client_name: 'Test Client',
      start_at_utc: new Date('2030-01-01T10:00:00.000Z'), end_at_utc: new Date('2030-01-01T10:30:00.000Z'),
      duration_minutes: 30, timezone: 'UTC', therapist_timezone: 'UTC', status: 'booked', intakeToken: 'intake-test-token',
    });
    notificationService.bookingConfirmed = async () => undefined;
    try {
      const response = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
      };
      await controller.postBooking({ body: {} }, response);
      assert.equal(response.statusCode, 201);
      assert.equal(response.body.appointment.intakeUrl, 'https://care.example.test/intake/intake-test-token');
    } finally {
      schedulingService.book = oldBook;
      notificationService.bookingConfirmed = oldBookingConfirmed;
    }
  });
});
