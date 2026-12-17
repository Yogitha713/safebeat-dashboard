const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_DIR = path.resolve(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const ACTIVE_WORDS = new Set([
  '1',
  'true',
  'yes',
  'on',
  'fall',
  'detected',
  'emergency',
  'alert',
  'active',
  'critical',
  'triggered',
  'sos',
]);

const INACTIVE_WORDS = new Set([
  '0',
  'false',
  'no',
  'off',
  'normal',
  'safe',
  'ok',
  'clear',
  'none',
  'inactive',
]);

/**
 * Loads key=value pairs from a local .env file without overriding existing environment variables.
 */
function loadEnvFile(envPath = path.resolve(__dirname, '.env')) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Sanitizes the configured Blynk server hostname so only a valid host is used.
 */
function sanitizeBlynkHost(rawServer) {
  const cleaned = String(rawServer || 'blynk.cloud')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .trim();
  if (!cleaned || !/^[a-zA-Z0-9.-]+$/.test(cleaned)) {
    return 'blynk.cloud';
  }
  return cleaned;
}

/**
 * Parses a numeric pin reading safely without fabricating values.
 */
function parseNumericPin(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }
  const num = Number(rawValue);
  return Number.isFinite(num) ? num : null;
}

/**
 * Normalizes a digital/status pin (such as V2 Fall Detection or V3 Emergency Status).
 */
function parseStatusPin(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }
  const str = String(rawValue).trim();
  if (!str) return null;
  const lower = str.toLowerCase();

  if (ACTIVE_WORDS.has(lower)) {
    return { active: true, raw: str };
  }
  if (INACTIVE_WORDS.has(lower)) {
    return { active: false, raw: str };
  }
  const asNum = Number(str);
  if (Number.isFinite(asNum)) {
    return { active: asNum > 0, raw: str };
  }
  return { active: null, raw: str };
}

/**
 * Strips any occurrence of the secret token from error strings before logging or returning.
 */
function redactToken(message, token) {
  const text = String(message || 'Upstream Blynk Cloud request failed');
  if (!token) return text;
  return text.split(token).join('[REDACTED]');
}

/**
 * Creates the SafeBeat HTTP request handler and telemetry service.
 */
function createSafeBeatService(options = {}) {
  const getConfig = () => {
    const token = String(
      options.token !== undefined ? options.token : process.env.BLYNK_AUTH_TOKEN || ''
    ).trim();
    const server = sanitizeBlynkHost(
      options.blynkServer !== undefined ? options.blynkServer : process.env.BLYNK_SERVER
    );
    const cacheTtlMs = Math.max(
      1000,
      Number(options.cacheTtlMs ?? process.env.CACHE_TTL_MS ?? 3000) || 3000
    );
    const maxHistoryPoints = Math.max(
      10,
      Number(options.maxHistoryPoints ?? process.env.MAX_HISTORY_POINTS ?? 120) || 120
    );
    return { token, server, cacheTtlMs, maxHistoryPoints };
  };

  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const state = {
    cachedAt: 0,
    inFlight: null,
    lastPayload: null,
    history: {
      heartRate: [],
      spo2: [],
    },
  };

  function appendHistory(key, value, timestamp, maxPoints) {
    if (value === null || value === undefined) return;
    const list = state.history[key];
    list.push({ t: timestamp, v: value });
    if (list.length > maxPoints) {
      list.splice(0, list.length - maxPoints);
    }
  }

  async function fetchBlynkJson(url, token) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json, text/plain' },
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        let detail = `Blynk API returned HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(text);
          if (parsed && parsed.error && parsed.error.message) {
            detail = parsed.error.message;
          }
        } catch {
          // Keep generic HTTP status detail
        }
        const err = new Error(redactToken(detail, token));
        err.statusCode = response.status;
        throw err;
      }
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Fetches individual pins when batch lookup fails due to a single unconfigured virtual pin.
   */
  async function fetchPinsIndividually(server, token) {
    const pinNames = ['V0', 'V1', 'V2', 'V3', 'V4'];
    const result = {};
    let anySucceeded = false;
    let lastError = null;

    await Promise.all(
      pinNames.map(async (pin) => {
        const url = `https://${server}/external/api/get?token=${encodeURIComponent(token)}&${pin}`;
        try {
          const data = await fetchBlynkJson(url, token);
          if (data && typeof data === 'object' && pin in data) {
            result[pin] = data[pin];
          } else {
            result[pin] = data;
          }
          anySucceeded = true;
        } catch (err) {
          result[pin] = null;
          lastError = err;
        }
      })
    );

    if (!anySucceeded && lastError) {
      throw lastError;
    }
    return result;
  }

  async function fetchTelemetry(force = false) {
    const { token, server, cacheTtlMs, maxHistoryPoints } = getConfig();

    if (!token) {
      return {
        configured: false,
        deviceOnline: false,
        serverHost: server,
        updatedAt: null,
        pins: {
          v0: null,
          v1: null,
          v2: null,
          v3: null,
          v4: null,
        },
        history: {
          heartRate: [],
          spo2: [],
        },
        error: null,
      };
    }

    const now = Date.now();
    if (!force && state.lastPayload && now - state.cachedAt < cacheTtlMs) {
      return state.lastPayload;
    }

    if (state.inFlight) {
      return state.inFlight;
    }

    state.inFlight = (async () => {
      try {
        const encodedToken = encodeURIComponent(token);
        const batchUrl = `https://${server}/external/api/get?token=${encodedToken}&V0&V1&V2&V3&V4`;
        const statusUrl = `https://${server}/external/api/isHardwareConnected?token=${encodedToken}`;

        const [pinsRaw, onlineRaw] = await Promise.all([
          fetchBlynkJson(batchUrl, token).catch(async (err) => {
            if (err && err.statusCode === 400 && !/invalid token/i.test(err.message)) {
              return fetchPinsIndividually(server, token);
            }
            throw err;
          }),
          fetchBlynkJson(statusUrl, token).catch(() => false),
        ]);

        const timestamp = new Date().toISOString();
        const v0 = parseNumericPin(pinsRaw?.V0);
        const v1 = parseNumericPin(pinsRaw?.V1);
        const v2 = parseStatusPin(pinsRaw?.V2);
        const v3 = parseStatusPin(pinsRaw?.V3);
        const v4 = parseNumericPin(pinsRaw?.V4);

        const deviceOnline = onlineRaw === true || String(onlineRaw).trim().toLowerCase() === 'true';

        // Only record history samples when the hardware is online and reporting valid non-zero sensor readings
        if (deviceOnline) {
          if (v0 !== null && v0 > 0) {
            appendHistory('heartRate', v0, timestamp, maxHistoryPoints);
          }
          if (v1 !== null && v1 > 0) {
            appendHistory('spo2', v1, timestamp, maxHistoryPoints);
          }
        }

        const payload = {
          configured: true,
          deviceOnline,
          serverHost: server,
          updatedAt: timestamp,
          pins: { v0, v1, v2, v3, v4 },
          history: {
            heartRate: [...state.history.heartRate],
            spo2: [...state.history.spo2],
          },
          error: null,
        };

        state.lastPayload = payload;
        state.cachedAt = Date.now();
        return payload;
      } catch (err) {
        const safeMessage = redactToken(err?.message, token);
        const errorPayload = {
          configured: true,
          deviceOnline: false,
          serverHost: server,
          updatedAt: state.lastPayload?.updatedAt || null,
          pins: state.lastPayload?.pins || {
            v0: null,
            v1: null,
            v2: null,
            v3: null,
            v4: null,
          },
          history: {
            heartRate: [...state.history.heartRate],
            spo2: [...state.history.spo2],
          },
          error: safeMessage,
        };
        state.cachedAt = Date.now();
        return errorPayload;
      } finally {
        state.inFlight = null;
      }
    })();

    return state.inFlight;
  }

  function applySecurityHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    );
  }

  function sendJson(res, statusCode, body) {
    applySecurityHeaders(res);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  async function handleRequest(req, res) {
    applySecurityHeaders(res);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    let rawPathname;
    try {
      rawPathname = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      sendJson(res, 400, { error: 'Bad request' });
      return;
    }

    if (rawPathname.includes('\\') || rawPathname.split('/').includes('..')) {
      sendJson(res, 403, { error: 'Forbidden' });
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(parsedUrl.pathname);

    if (pathname === '/api/health') {
      const { token, server } = getConfig();
      sendJson(res, 200, {
        ok: true,
        configured: Boolean(token),
        serverHost: server,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (pathname === '/api/telemetry') {
      const data = await fetchTelemetry(false);
      sendJson(res, 200, data);
      return;
    }

    // Serve static files strictly from PUBLIC_DIR
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(PUBLIC_DIR, relativePath);

    if (resolvedPath !== PUBLIC_DIR && !resolvedPath.startsWith(PUBLIC_DIR + path.sep)) {
      sendJson(res, 403, { error: 'Forbidden' });
      return;
    }

    fs.readFile(resolvedPath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT' || err.code === 'EISDIR') {
          sendJson(res, 404, { error: 'Not found' });
          return;
        }
        sendJson(res, 500, { error: 'Internal server error' });
        return;
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(content);
      }
    });
  }

  return {
    handleRequest,
    fetchTelemetry,
    getConfig,
  };
}

function startServer() {
  loadEnvFile();
  const service = createSafeBeatService();
  const port = Number(process.env.PORT || 3000);
  const pollIntervalMs = Number(process.env.POLL_INTERVAL_MS ?? 5000);

  const server = http.createServer((req, res) => {
    service.handleRequest(req, res).catch(() => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: 'Internal server error' }));
    });
  });

  let poller = null;
  if (Number.isFinite(pollIntervalMs) && pollIntervalMs >= 1000) {
    poller = setInterval(() => {
      const { token } = service.getConfig();
      if (token) {
        service.fetchTelemetry(true).catch(() => {});
      }
    }, pollIntervalMs);
    poller.unref();
  }

  server.listen(port, () => {
    const { token, server: blynkHost } = service.getConfig();
    console.log(`SafeBeat dashboard listening on http://localhost:${port}`);
    console.log(
      token
        ? `Blynk Cloud integration configured (host: ${blynkHost})`
        : 'Blynk Cloud integration NOT configured yet (set BLYNK_AUTH_TOKEN in .env)'
    );
  });

  return { server, poller, service };
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createSafeBeatService,
  loadEnvFile,
  parseNumericPin,
  parseStatusPin,
  redactToken,
  sanitizeBlynkHost,
  startServer,
};
