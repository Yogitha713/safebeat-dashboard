const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSafeBeatService,
  parseNumericPin,
  parseStatusPin,
  redactToken,
  sanitizeBlynkHost,
} = require('../server');

function invokeHandler(service, method, url) {
  return new Promise((resolve, reject) => {
    const headers = {};
    let statusCode = 200;
    const chunks = [];

    const req = { method, url };
    const res = {
      headersSent: false,
      setHeader(name, value) {
        headers[name.toLowerCase()] = value;
      },
      writeHead(code, extraHeaders = {}) {
        statusCode = code;
        this.headersSent = true;
        for (const [k, v] of Object.entries(extraHeaders)) {
          headers[k.toLowerCase()] = v;
        }
      },
      end(chunk) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        resolve({
          statusCode,
          headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      },
    };

    service.handleRequest(req, res).catch(reject);
  });
}

test('unconfigured service returns null pins and empty history without fake values', async () => {
  const service = createSafeBeatService({ token: '' });
  const data = await service.fetchTelemetry();

  assert.equal(data.configured, false);
  assert.equal(data.deviceOnline, false);
  assert.deepEqual(data.pins, { v0: null, v1: null, v2: null, v3: null, v4: null });
  assert.deepEqual(data.history, { heartRate: [], spo2: [] });
  assert.equal(data.error, null);
});

test('fetches Blynk Cloud pins securely and records real history points', async () => {
  const secretToken = 'super-secret-blynk-token-123';
  const requestedUrls = [];

  const mockFetch = async (url) => {
    requestedUrls.push(url);
    if (url.includes('/external/api/get')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ V0: 78, V1: 98, V2: 0, V3: 1, V4: 84 }),
      };
    }
    if (url.includes('/external/api/isHardwareConnected')) {
      return {
        ok: true,
        status: 200,
        text: async () => 'true',
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const service = createSafeBeatService({
    token: secretToken,
    blynkServer: 'https://blr1.blynk.cloud/',
    fetchImpl: mockFetch,
  });

  const data = await service.fetchTelemetry(true);

  assert.equal(data.configured, true);
  assert.equal(data.deviceOnline, true);
  assert.equal(data.serverHost, 'blr1.blynk.cloud');
  assert.equal(data.pins.v0, 78);
  assert.equal(data.pins.v1, 98);
  assert.deepEqual(data.pins.v2, { active: false, raw: '0' });
  assert.deepEqual(data.pins.v3, { active: true, raw: '1' });
  assert.equal(data.pins.v4, 84);
  assert.equal(data.history.heartRate.length, 1);
  assert.equal(data.history.heartRate[0].v, 78);
  assert.equal(data.history.spo2.length, 1);
  assert.equal(data.history.spo2[0].v, 98);
  assert.equal(JSON.stringify(data).includes(secretToken), false);
  assert.ok(requestedUrls.some((u) => u.startsWith('https://blr1.blynk.cloud/external/api/get?')));
});

test('does not pollute history with offline default zero values', async () => {
  const mockFetch = async (url) => {
    if (url.includes('/external/api/get')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ V0: 0, V1: 0, V2: 0, V3: 0, V4: 0 }),
      };
    }
    if (url.includes('/external/api/isHardwareConnected')) {
      return {
        ok: true,
        status: 200,
        text: async () => 'false',
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const service = createSafeBeatService({
    token: 'offline-test-token',
    blynkServer: 'blynk.cloud',
    fetchImpl: mockFetch,
  });

  const data = await service.fetchTelemetry(true);
  assert.equal(data.configured, true);
  assert.equal(data.deviceOnline, false);
  assert.deepEqual(data.history, { heartRate: [], spo2: [] });
});

test('redacts auth token from upstream error messages', async () => {
  const secretToken = 'secret-xyz-999';
  const mockFetch = async (url) => {
    throw new Error(`Failed to fetch ${url}`);
  };

  const service = createSafeBeatService({
    token: secretToken,
    blynkServer: 'blynk.cloud',
    fetchImpl: mockFetch,
  });

  const data = await service.fetchTelemetry(true);
  assert.equal(data.configured, true);
  assert.equal(data.deviceOnline, false);
  assert.ok(data.error);
  assert.equal(data.error.includes(secretToken), false);
  assert.ok(data.error.includes('[REDACTED]'));
});

test('helper parsers handle edge cases cleanly', () => {
  assert.equal(parseNumericPin('72'), 72);
  assert.equal(parseNumericPin(''), null);
  assert.equal(parseNumericPin(null), null);
  assert.deepEqual(parseStatusPin('FALL'), { active: true, raw: 'FALL' });
  assert.deepEqual(parseStatusPin('Safe'), { active: false, raw: 'Safe' });
  assert.equal(sanitizeBlynkHost('https://sgp1.blynk.cloud/dashboard'), 'sgp1.blynk.cloud');
  assert.equal(redactToken('token=abc123 failed', 'abc123'), 'token=[REDACTED] failed');
});

test('HTTP handler serves dashboard, enforces read-only API, and blocks path traversal', async () => {
  const service = createSafeBeatService({ token: '' });

  const indexRes = await invokeHandler(service, 'GET', '/');
  assert.equal(indexRes.statusCode, 200);
  assert.match(indexRes.headers['content-type'], /text\/html/);
  assert.match(indexRes.body, /SafeBeat/);
  assert.equal(indexRes.headers['x-frame-options'], 'DENY');

  const healthRes = await invokeHandler(service, 'GET', '/api/health');
  assert.equal(healthRes.statusCode, 200);
  const healthJson = JSON.parse(healthRes.body);
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.configured, false);

  const telemetryRes = await invokeHandler(service, 'GET', '/api/telemetry');
  assert.equal(telemetryRes.statusCode, 200);
  const telemetryJson = JSON.parse(telemetryRes.body);
  assert.equal(telemetryJson.configured, false);
  assert.deepEqual(telemetryJson.pins, { v0: null, v1: null, v2: null, v3: null, v4: null });

  const postRes = await invokeHandler(service, 'POST', '/api/telemetry');
  assert.equal(postRes.statusCode, 405);

  const cssRes = await invokeHandler(service, 'GET', '/styles.css');
  assert.equal(cssRes.statusCode, 200);
  assert.match(cssRes.headers['content-type'], /text\/css/);

  const jsRes = await invokeHandler(service, 'GET', '/app.js');
  assert.equal(jsRes.statusCode, 200);
  assert.match(jsRes.headers['content-type'], /application\/javascript/);

  const normalizedTraversalRes = await invokeHandler(service, 'GET', '/../server.js');
  assert.equal(normalizedTraversalRes.statusCode, 403);

  const backslashTraversalRes = await invokeHandler(service, 'GET', '/..%5cserver.js');
  assert.equal(backslashTraversalRes.statusCode, 403);

  const missingFileRes = await invokeHandler(service, 'GET', '/missing-file.js');
  assert.equal(missingFileRes.statusCode, 404);
});
