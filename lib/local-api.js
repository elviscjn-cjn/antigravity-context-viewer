'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const { getAppDataDir, isIsolatedTestPath } = require('./asar-engine');

const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)$/i;

const HANS_CANDIDATE_PORTS = [58321, 58322, 58323, 58324, 58325];

function normalizeLoopbackHost(rawHost) {
  if (typeof rawHost !== 'string') return null;
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed) return null;
  const unwrapped = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed;
  if (unwrapped === '127.0.0.1') return '127.0.0.1';
  if (unwrapped === 'localhost') return 'localhost';
  if (unwrapped === '::1' || unwrapped === '0:0:0:0:0:0:0:1' || /^(?:0{1,4}:){7}0{0,3}1$/.test(unwrapped)) {
    return '::1';
  }
  return null;
}

function formatLoopbackUrlHost(host) {
  return host === '::1' ? '[::1]' : host;
}

function buildDualStackOriginList(protocol, port, primaryHost = '127.0.0.1', allowDualStack = true) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return [];
  const normHost = normalizeLoopbackHost(primaryHost) || '127.0.0.1';
  const hosts = [normHost];
  if (allowDualStack) {
    if (normHost === '::1') {
      hosts.push('127.0.0.1');
    } else if (normHost === '127.0.0.1') {
      hosts.push('::1');
    } else {
      hosts.push('127.0.0.1', '::1');
    }
  }
  const origins = [];
  for (const h of hosts) {
    const origin = normalizeLoopbackOrigin(`${protocol}//${formatLoopbackUrlHost(h)}:${port}`);
    if (origin && !origins.includes(origin)) origins.push(origin);
  }
  return origins;
}

function buildCounterpartLoopbackOrigins(rawOrigin, allowDualStack = true) {
  const norm = normalizeLoopbackOrigin(rawOrigin);
  if (!norm) return [];
  if (!allowDualStack) return [norm];
  try {
    const parsed = new URL(norm);
    const port = Number(parsed.port);
    const host = normalizeLoopbackHost(parsed.hostname) || '127.0.0.1';
    return buildDualStackOriginList(parsed.protocol, port, host, true);
  } catch {
    return [norm];
  }
}

function isLoopbackConnectFallbackError(err) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  if (code === 'ERR_HTTP_RESPONSE_TOO_LARGE') return false;
  if (err instanceof SyntaxError) return false;
  const msg = String(err.message || '');
  if (/^HTTP \d{3}\b/i.test(msg)) return false;
  if (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'EADDRNOTAVAIL' ||
    code === 'EACCES' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === 'EAI_AGAIN' ||
    code === 'ENOTFOUND'
  ) {
    return true;
  }
  return /timeout|refused|unreachable/i.test(msg);
}

function normalizeLoopbackOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return null;
  try {
    const parsed = new URL(rawOrigin.trim());
    const origin = parsed.origin;
    const m = origin.match(LOOPBACK_ORIGIN_RE);
    if (!m) return null;
    const port = Number(m[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return origin;
  } catch {
    return null;
  }
}

function parseExplicitPort(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

function inspectDevToolsActivePort(options = {}) {
  const portFile = path.join(getAppDataDir(options), 'Antigravity', 'DevToolsActivePort');
  try {
    const raw = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { exists: true, valid: false, port: null, error: null };
    }
    return { exists: true, valid: true, port, error: null };
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { exists: false, valid: false, port: null, error: null };
    }
    return { exists: false, valid: false, port: null, error };
  }
}

function getDevToolsActivePort(options = {}) {
  const info = inspectDevToolsActivePort(options);
  return info.valid ? info.port : null;
}

function getCandidateCdpPorts(options = {}) {
  const ports = [];
  const add = p => {
    const valid = parseExplicitPort(p);
    if (valid && !ports.includes(valid)) ports.push(valid);
  };

  const explicit = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT);
  if (explicit) {
    add(explicit);
    if (options.strictPort === true) return ports;
  }

  const inIsolatedTest =
    Boolean(options && (options.appDataDir || options.homeDir || options.platform)) ||
    process.env.AG_METER_TEST_MODE === '1' ||
    isIsolatedTestPath(process.env.APPDATA) ||
    isIsolatedTestPath(process.env.AG_METER_STATE_DIR);

  if (!inIsolatedTest && options.includeCandidatePorts !== false) {
    for (const p of HANS_CANDIDATE_PORTS) add(p);
  }

  const activePort = getDevToolsActivePort(options);
  if (activePort) add(activePort);

  return ports;
}

async function requestViaSessionFetch(sessionFetch, url, body, token, timeoutMs = 20000) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  if (controller && timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(new Error('Local API timeout')), timeoutMs);
    timer?.unref?.();
  }
  try {
    const res = await sessionFetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body
        ? {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-codeium-csrf-token': token
          }
        : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...(controller ? { signal: controller.signal } : {})
    });
    const text = typeof res?.text === 'function' ? await res.text() : '';
    const status = Number(res?.status);
    if (status === 200) return text;
    throw new Error(`HTTP ${status}: ${String(text || '').slice(0, 200)}`);
  } catch (err) {
    if (err && (err.name === 'AbortError' || /Local API timeout/i.test(String(err.message || '')))) {
      throw new Error('Local API timeout');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const _keepAliveHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8, rejectUnauthorized: false });
const _keepAliveHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 8 });

const READ_ONLY_LS_METHODS = new Set([
  'GetAllCascadeTrajectories',
  'GetCascadeTrajectory',
  'GetCascadeTrajectorySteps',
  'GetSidecars',
  'GetUserStatus',
  'RetrieveUserQuotaSummary',
  'GetModelConfigs',
  'GetWorkingDirectories'
]);

function createReadHotPathCache(options = {}) {
  const defaultTtlMs = Math.max(0, Number(options.defaultTtlMs ?? options.ttlMs ?? 250) || 0);
  const maxEntries = Math.max(4, Number(options.maxEntries) || 64);
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const cache = new Map();
  const inFlight = new Map();
  let epoch = 0;
  let cacheHits = 0;
  let coalescedHits = 0;
  let misses = 0;
  let invalidations = 0;

  const pruneCache = (nowMs) => {
    for (const [k, entry] of cache.entries()) {
      if (!entry || entry.expiresAt <= nowMs) {
        cache.delete(k);
      }
    }
    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  };

  const getOrLoad = (key, producer, callOpts = {}) => {
    const cacheKey = String(key || '');
    const bypassCache = callOpts.bypassCache === true;
    const ttlMs = callOpts.ttlMs !== undefined
      ? Math.max(0, Number(callOpts.ttlMs) || 0)
      : defaultTtlMs;
    const nowMs = nowFn();

    if (!bypassCache && ttlMs > 0) {
      const hit = cache.get(cacheKey);
      if (hit) {
        if (hit.expiresAt > nowMs) {
          cacheHits += 1;
          return Promise.resolve(hit.value);
        }
        cache.delete(cacheKey);
      }
    }

    const existingFlight = !bypassCache ? inFlight.get(cacheKey) : null;
    if (existingFlight && existingFlight.epoch === epoch) {
      coalescedHits += 1;
      return existingFlight.promise;
    }

    misses += 1;
    const startEpoch = epoch;
    const promise = Promise.resolve()
      .then(() => producer())
      .then((value) => {
        if (
          epoch === startEpoch &&
          ttlMs > 0 &&
          value !== undefined &&
          value !== null &&
          value.cacheable !== false
        ) {
          const ts = nowFn();
          cache.set(cacheKey, { value, expiresAt: ts + ttlMs });
          if (cache.size > maxEntries) {
            pruneCache(ts);
          }
        }
        return value;
      })
      .finally(() => {
        const cur = inFlight.get(cacheKey);
        if (cur && cur.promise === promise) {
          inFlight.delete(cacheKey);
        }
      });

    if (!bypassCache) {
      inFlight.set(cacheKey, { promise, epoch: startEpoch });
    }
    return promise;
  };

  const invalidate = (keyOrPrefix) => {
    if (keyOrPrefix === undefined || keyOrPrefix === null || keyOrPrefix === '') {
      invalidateAll();
      return;
    }
    const prefix = String(keyOrPrefix);
    epoch += 1;
    invalidations += 1;
    for (const k of Array.from(cache.keys())) {
      if (k === prefix || k.startsWith(prefix)) cache.delete(k);
    }
    for (const k of Array.from(inFlight.keys())) {
      if (k === prefix || k.startsWith(prefix)) inFlight.delete(k);
    }
  };

  const invalidateAll = () => {
    epoch += 1;
    invalidations += 1;
    cache.clear();
    inFlight.clear();
  };

  const dispose = () => {
    epoch += 1;
    cache.clear();
    inFlight.clear();
  };

  const getStats = () => ({
    size: cache.size,
    inFlightSize: inFlight.size,
    epoch,
    cacheHits,
    coalescedHits,
    misses,
    invalidations
  });

  return {
    getOrLoad,
    invalidate,
    invalidateAll,
    dispose,
    getStats
  };
}

const DEFAULT_MAX_HTTP_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_CDP_WS_HANDSHAKE_BYTES = 64 * 1024;
const MAX_CDP_WS_FRAME_BYTES = 64 * 1024 * 1024;

function createProtocolLimitError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function parseCdpWsFrameHeader(buf, maxFrameBytes) {
  if (buf.length < 2) return { ready: false };
  const secondByte = buf[1];
  const isMasked = (secondByte & 0x80) !== 0;
  const rawLen = secondByte & 0x7f;
  const maskLen = isMasked ? 4 : 0;
  if (rawLen < 126) {
    if (rawLen > maxFrameBytes) {
      return {
        ready: true,
        error: createProtocolLimitError(
          `CDP WebSocket frame length ${rawLen} exceeded maximum limit (${maxFrameBytes} bytes)`,
          'ERR_WS_FRAME_TOO_LARGE'
        )
      };
    }
    return { ready: true, payloadLen: rawLen, headerLen: 2, isMasked, maskLen };
  }
  if (rawLen === 126) {
    if (buf.length < 4) return { ready: false };
    const payloadLen = buf.readUInt16BE(2);
    if (payloadLen > maxFrameBytes) {
      return {
        ready: true,
        error: createProtocolLimitError(
          `CDP WebSocket frame length ${payloadLen} exceeded maximum limit (${maxFrameBytes} bytes)`,
          'ERR_WS_FRAME_TOO_LARGE'
        )
      };
    }
    return { ready: true, payloadLen, headerLen: 4, isMasked, maskLen };
  }
  if (buf.length < 10) return { ready: false };
  const bigLen = buf.readBigUInt64BE(2);
  if ((buf[2] & 0x80) !== 0 || bigLen < 0n || bigLen > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      ready: true,
      error: createProtocolLimitError(
        `Invalid CDP WebSocket 64-bit frame length: ${bigLen.toString()}`,
        'ERR_WS_INVALID_FRAME_LENGTH'
      )
    };
  }
  const payloadLen = Number(bigLen);
  if (!Number.isSafeInteger(payloadLen) || payloadLen < 0) {
    return {
      ready: true,
      error: createProtocolLimitError(
        `Invalid CDP WebSocket 64-bit frame length: ${bigLen.toString()}`,
        'ERR_WS_INVALID_FRAME_LENGTH'
      )
    };
  }
  if (payloadLen > maxFrameBytes) {
    return {
      ready: true,
      error: createProtocolLimitError(
        `CDP WebSocket frame length ${payloadLen} exceeded maximum limit (${maxFrameBytes} bytes)`,
        'ERR_WS_FRAME_TOO_LARGE'
      )
    };
  }
  return { ready: true, payloadLen, headerLen: 10, isMasked, maskLen };
}

function request(url, body, token, timeoutMs = 20000, requestOptions = null) {
  if (typeof requestOptions?.sessionFetch === 'function') {
    return requestViaSessionFetch(requestOptions.sessionFetch, url, body, token, timeoutMs);
  }
  const maxResponseBytes = (
    Number.isSafeInteger(requestOptions?.maxResponseBytes) && requestOptions.maxResponseBytes > 0
  ) ? requestOptions.maxResponseBytes : DEFAULT_MAX_HTTP_RESPONSE_BYTES;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const isHttps = url.startsWith('https:');
    const req = (isHttps ? https : http).request(
      url,
      {
        agent: isHttps ? _keepAliveHttpsAgent : _keepAliveHttpAgent,
        rejectUnauthorized: false,
        method: body ? 'POST' : 'GET',
        headers: body
          ? {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': token
            }
          : {}
      },
      response => {
        const chunks = [];
        let totalBytes = 0;
        response.on('data', chunk => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > maxResponseBytes) {
            const err = createProtocolLimitError(
              `Local API response exceeded maximum size limit (${maxResponseBytes} bytes)`,
              'ERR_HTTP_RESPONSE_TOO_LARGE'
            );
            finish(err);
            response.destroy(err);
            req.destroy(err);
            return;
          }
          chunks.push(buf);
        });
        response.on('error', err => finish(err));
        response.on('aborted', () => finish(new Error('Local API response aborted')));
        response.on('end', () => {
          if (settled) return;
          const text = Buffer.concat(chunks, totalBytes).toString('utf8');
          if (response.statusCode === 200) {
            finish(null, text);
          } else {
            finish(new Error(`HTTP ${response.statusCode}: ${text.slice(0, 200)}`));
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Local API timeout')));
    req.on('error', err => finish(err));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

function startSingleHostJsonListRequest(hostname, port, timeoutMs, maxResponseBytes, onConnected) {
  let req = null;
  let settled = false;
  let connectedNotified = false;
  const notifyConnected = () => {
    if (connectedNotified) return;
    connectedNotified = true;
    if (typeof onConnected === 'function') onConnected();
  };
  const promise = new Promise((resolve, reject) => {
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const family = hostname === '::1' ? 6 : (hostname === '127.0.0.1' ? 4 : undefined);
    req = http.get(
      {
        hostname,
        port,
        path: '/json/list',
        agent: false,
        ...(family ? { family } : {})
      },
      res => {
        notifyConnected();
        const chunks = [];
        let totalBytes = 0;
        res.on('data', chunk => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > maxResponseBytes) {
            const err = createProtocolLimitError(
              `CDP /json/list response exceeded maximum size limit (${maxResponseBytes} bytes)`,
              'ERR_HTTP_RESPONSE_TOO_LARGE'
            );
            finish(err);
            res.destroy(err);
            req.destroy(err);
            return;
          }
          chunks.push(buf);
        });
        res.on('error', err => finish(err));
        res.on('aborted', () => finish(new Error('CDP /json/list response aborted')));
        res.on('end', () => {
          if (settled) return;
          if (res.statusCode !== 200) {
            return finish(new Error(`HTTP ${res.statusCode}`));
          }
          try {
            const text = Buffer.concat(chunks, totalBytes).toString('utf8');
            const parsed = JSON.parse(text);
            finish(null, Array.isArray(parsed) ? parsed : []);
          } catch (e) {
            finish(e);
          }
        });
      }
    );
    req.on('socket', sock => {
      if (!sock) return;
      if (!sock.connecting && !sock.pending) {
        notifyConnected();
      } else {
        sock.once('connect', notifyConnected);
      }
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('CDP port probe timeout')));
    req.on('error', err => finish(err));
  });
  const abort = () => {
    if (settled) return;
    settled = true;
    try {
      req?.destroy();
    } catch {}
  };
  return { promise, abort };
}

function resolveFetchJsonListHosts(options = null) {
  if (options && (options.host !== undefined || options.hostname !== undefined)) {
    const rawExplicit = options.host !== undefined ? options.host : options.hostname;
    if (rawExplicit !== null && rawExplicit !== '') {
      const explicitHost = normalizeLoopbackHost(String(rawExplicit));
      if (!explicitHost) {
        return { error: new Error('仅允许连接本机回环 CDP 地址') };
      }
      if (options.dualStack === true || options.fallbackLoopback === true) {
        const secondary = explicitHost === '::1' ? '127.0.0.1' : '::1';
        return { hosts: explicitHost === 'localhost' ? ['localhost', '127.0.0.1', '::1'] : [explicitHost, secondary] };
      }
      return { hosts: [explicitHost] };
    }
  }
  if (Array.isArray(options?.hosts) && options.hosts.length > 0) {
    const list = [];
    for (const item of options.hosts) {
      const h = normalizeLoopbackHost(String(item || ''));
      if (!h) return { error: new Error('仅允许连接本机回环 CDP 地址') };
      if (!list.includes(h)) list.push(h);
    }
    if (list.length > 0) return { hosts: list };
  }
  return { hosts: ['127.0.0.1', '::1'] };
}

function fetchJsonList(port, timeoutMs = 1500, options = null) {
  const maxResponseBytes = (
    Number.isSafeInteger(options?.maxResponseBytes) && options.maxResponseBytes > 0
  ) ? options.maxResponseBytes : DEFAULT_MAX_HTTP_RESPONSE_BYTES;
  const resolved = resolveFetchJsonListHosts(options);
  if (resolved.error) {
    return Promise.reject(resolved.error);
  }
  const hosts = resolved.hosts;
  if (hosts.length === 1) {
    return startSingleHostJsonListRequest(hosts[0], port, timeoutMs, maxResponseBytes, null).promise;
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let staggerTimer = null;
    const attempts = new Array(hosts.length).fill(null);
    const errors = new Array(hosts.length).fill(null);
    let completedCount = 0;
    let startedCount = 0;

    const clearStagger = () => {
      if (staggerTimer) {
        clearTimeout(staggerTimer);
        staggerTimer = null;
      }
    };

    const abortOthers = exceptIdx => {
      for (let i = 0; i < attempts.length; i++) {
        if (i !== exceptIdx && attempts[i]) {
          attempts[i].abort();
        }
      }
    };

    const finishOk = (idx, value) => {
      if (settled) return;
      settled = true;
      clearStagger();
      abortOthers(idx);
      resolve(value);
    };

    const finishErr = err => {
      if (settled) return;
      settled = true;
      clearStagger();
      abortOthers(-1);
      reject(err);
    };

    const launchAttempt = idx => {
      if (settled || idx >= hosts.length || attempts[idx]) return;
      startedCount += 1;
      const attempt = startSingleHostJsonListRequest(
        hosts[idx],
        port,
        timeoutMs,
        maxResponseBytes,
        idx === 0 ? clearStagger : null
      );
      attempts[idx] = attempt;
      attempt.promise.then(
        val => finishOk(idx, val),
        err => {
          if (settled) return;
          errors[idx] = err;
          completedCount += 1;
          if (!isLoopbackConnectFallbackError(err)) {
            finishErr(err);
            return;
          }
          if (idx + 1 < hosts.length && !attempts[idx + 1]) {
            clearStagger();
            launchAttempt(idx + 1);
            return;
          }
          if (completedCount >= hosts.length) {
            finishErr(errors[0] || err);
          }
        }
      );
    };

    launchAttempt(0);
    if (!settled && hosts.length > 1) {
      const staggerMs = Math.min(200, Math.max(40, Math.floor((Number(timeoutMs) || 1500) / 4)));
      staggerTimer = setTimeout(() => {
        staggerTimer = null;
        if (!settled && startedCount < hosts.length) {
          launchAttempt(1);
        }
      }, staggerMs);
      staggerTimer?.unref?.();
    }
  });
}

async function probeAntigravityOrigin(origin, timeoutMs = 1200) {
  try {
    const html = await request(origin + '/', null, null, timeoutMs);
    return /window\.__APP_CONFIG__\s*=/.test(String(html || '')) ? 'antigravity' : 'other_http';
  } catch (err) {
    if (String(err?.message || '').startsWith('HTTP ')) {
      return 'other_http';
    }
    return 'unreachable';
  }
}

async function discoverAntigravityCdp(options = {}) {
  const explicit = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT);
  const inIsolatedTest =
    Boolean(options && (options.appDataDir || options.homeDir || options.platform)) ||
    process.env.AG_METER_TEST_MODE === '1' ||
    isIsolatedTestPath(process.env.APPDATA) ||
    isIsolatedTestPath(process.env.AG_METER_STATE_DIR);

  const portFileInfo = inspectDevToolsActivePort(options);
  if (portFileInfo.error) {
    throw portFileInfo.error;
  }

  const candidatePorts = [];
  const addPort = p => {
    const valid = parseExplicitPort(p);
    if (valid && !candidatePorts.includes(valid)) candidatePorts.push(valid);
  };

  if (explicit) {
    addPort(explicit);
  }
  if (!explicit || options.strictPort !== true) {
    if (portFileInfo.valid) addPort(portFileInfo.port);
    if (!inIsolatedTest && options.includeCandidatePorts !== false) {
      for (const p of HANS_CANDIDATE_PORTS) addPort(p);
    }
  }

  if (candidatePorts.length === 0) {
    if (portFileInfo.exists && !portFileInfo.valid) {
      throw new Error('Antigravity 本地连接信息无效，请重新打开客户端');
    }
    throw new Error('Antigravity 本地连接尚未就绪，请稍后重试');
  }

  const timeoutMs = options.timeoutMs || 1500;
  let anyPortResponded = false;
  let firstRespondedPort = null;
  let devToolsRespondedPort = null;

  for (const port of candidatePorts) {
    try {
      const fetchOpts = {};
      if (options.host !== undefined) fetchOpts.host = options.host;
      if (options.hostname !== undefined) fetchOpts.hostname = options.hostname;
      if (options.hosts !== undefined) fetchOpts.hosts = options.hosts;
      if (options.maxResponseBytes !== undefined) fetchOpts.maxResponseBytes = options.maxResponseBytes;
      const allPages = await fetchJsonList(port, timeoutMs, fetchOpts);
      anyPortResponded = true;
      if (!firstRespondedPort) firstRespondedPort = port;
      if (portFileInfo.valid && port === portFileInfo.port) {
        devToolsRespondedPort = port;
      }
      const matchedPages = allPages.filter(
        item => item && item.type === 'page' && Boolean(normalizeLoopbackOrigin(item.url))
      );
      if (matchedPages.length > 0) {
        if (matchedPages.length > 1) {
          const uniqueOrigins = Array.from(
            new Set(matchedPages.map(item => normalizeLoopbackOrigin(item?.url)).filter(Boolean))
          );
          const originKinds = new Map();
          const probeTimeoutMs = Math.min(timeoutMs, 1200);
          await Promise.all(
            uniqueOrigins.map(async origin => {
              originKinds.set(origin, await probeAntigravityOrigin(origin, probeTimeoutMs));
            })
          );
          const hasAntigravity = uniqueOrigins.some(origin => originKinds.get(origin) === 'antigravity');
          if (hasAntigravity) {
            const filtered = matchedPages.filter(
              item => originKinds.get(normalizeLoopbackOrigin(item?.url)) !== 'other_http'
            );
            const prioritized = [
              ...filtered.filter(item => originKinds.get(normalizeLoopbackOrigin(item?.url)) === 'antigravity'),
              ...filtered.filter(item => originKinds.get(normalizeLoopbackOrigin(item?.url)) !== 'antigravity')
            ];
            return {
              port,
              page: prioritized[0],
              pages: prioritized,
              allPages
            };
          }
        }
        return {
          port,
          page: matchedPages[0],
          pages: matchedPages,
          allPages
        };
      }
    } catch {
    }
  }

  if (anyPortResponded) {
    const err = new Error('未找到 Antigravity 主窗口，请等待窗口加载后重试');
    err.code = 'NO_PAGE_TARGETS';
    err.cdpPort = devToolsRespondedPort || firstRespondedPort;
    err.fromDevToolsPortFile = Boolean(devToolsRespondedPort);
    throw err;
  }
  if (portFileInfo.exists && !portFileInfo.valid) {
    throw new Error('Antigravity 本地连接信息无效，请重新打开客户端');
  }
  throw new Error('Antigravity 本地连接尚未就绪，请稍后重试');
}

function connectCdpWebSocket(wsUrl, options = {}) {
  let parsed;
  try {
    parsed = new URL(wsUrl);
  } catch {
    return Promise.reject(new Error(`Invalid WebSocket URL: ${wsUrl}`));
  }
  const isWs = parsed.protocol === 'ws:';
  const isWss = parsed.protocol === 'wss:';
  const normalizedHostname = String(parsed.hostname || '').toLowerCase();
  const normLoopback = normalizeLoopbackHost(normalizedHostname);
  if ((!isWs && !isWss) || !normLoopback) {
    return Promise.reject(new Error('仅允许连接本机回环 CDP WebSocket 地址'));
  }
  const port = Number(parsed.port || (isWss ? 443 : 80));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new Error('无效的本机 CDP 端口'));
  }
  const hostHeader = normLoopback === '::1'
    ? `[::1]:${port}`
    : `${normLoopback}:${port}`;
  const reqPath = (parsed.pathname || '/') + (parsed.search || '');
  const totalTimeoutMs = options.timeoutMs || 5000;
  const maxHandshakeBytes = (
    Number.isSafeInteger(options.maxHandshakeBytes) && options.maxHandshakeBytes > 0
  ) ? options.maxHandshakeBytes : MAX_CDP_WS_HANDSHAKE_BYTES;
  const maxFrameBytes = (
    Number.isSafeInteger(options.maxFrameBytes) && options.maxFrameBytes > 0
  ) ? options.maxFrameBytes : MAX_CDP_WS_FRAME_BYTES;

  const netConnectFn = typeof options._netConnect === 'function'
    ? options._netConnect
    : (targetPort, targetHost) => net.connect(targetPort, targetHost);
  const tlsConnectFn = typeof options._tlsConnect === 'function'
    ? options._tlsConnect
    : (tlsOpts) => tls.connect(tlsOpts);

  const connectSingleHost = (connectHost, attemptTimeoutMs) => new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');

    const socket = isWss
      ? tlsConnectFn({ host: connectHost, port, rejectUnauthorized: false })
      : netConnectFn(port, connectHost);
    let handshakeDone = false;
    let handshakeSettled = false;
    let buffer = Buffer.alloc(0);
    let closed = false;
    let closeEmitted = false;
    let closeDestroyTimer = null;

    const listeners = {
      message: [],
      close: [],
      error: []
    };

    const emit = (type, arg) => {
      const list = listeners[type] ? listeners[type].slice() : [];
      for (const fn of list) {
        try {
          fn(arg);
        } catch {}
      }
    };

    let fragmentedOpcode = 0;
    let fragmentedChunks = [];
    let fragmentedBytes = 0;
    const pendingChunks = [];
    let pendingBytes = 0;

    const clearInternalBuffers = () => {
      buffer = Buffer.alloc(0);
      pendingChunks.length = 0;
      pendingBytes = 0;
      fragmentedOpcode = 0;
      fragmentedChunks = [];
      fragmentedBytes = 0;
    };

    const clearCloseDestroyTimer = () => {
      if (closeDestroyTimer) {
        clearTimeout(closeDestroyTimer);
        closeDestroyTimer = null;
      }
    };

    const cleanupListeners = () => {
      listeners.message.length = 0;
      listeners.close.length = 0;
      listeners.error.length = 0;
    };

    const emitCloseOnce = () => {
      closed = true;
      clearCloseDestroyTimer();
      clearInternalBuffers();
      if (closeEmitted) return;
      closeEmitted = true;
      emit('close');
      cleanupListeners();
    };

    const failHandshake = err => {
      clearTimeout(timer);
      closed = true;
      clearCloseDestroyTimer();
      clearInternalBuffers();
      cleanupListeners();
      try { socket.destroy(); } catch {}
      if (!handshakeSettled) {
        handshakeSettled = true;
        reject(err);
      }
    };

    const failRuntime = err => {
      if (closed) return;
      closed = true;
      clearCloseDestroyTimer();
      clearInternalBuffers();
      emit('error', err);
      emitCloseOnce();
      try { socket.destroy(); } catch {}
    };

    const timer = setTimeout(() => {
      if (!handshakeDone) {
        failHandshake(new Error('CDP WebSocket handshake timeout'));
      }
    }, attemptTimeoutMs);
    timer?.unref?.();

    function sendFrame(opcode, payloadBuf) {
      if (closed || socket.destroyed) return;
      const mask = crypto.randomBytes(4);
      const len = payloadBuf.length;
      let header;
      if (len < 126) {
        header = Buffer.alloc(6);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | len;
        mask.copy(header, 2);
      } else if (len < 65536) {
        header = Buffer.alloc(8);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(len, 2);
        mask.copy(header, 4);
      } else {
        header = Buffer.alloc(14);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 127;
        header.writeBigUInt64BE(BigInt(len), 2);
        mask.copy(header, 10);
      }
      const masked = Buffer.alloc(len);
      for (let i = 0; i < len; i++) {
        masked[i] = payloadBuf[i] ^ mask[i & 3];
      }
      socket.write(Buffer.concat([header, masked]));
    }

    function processFrames() {
      while (!closed && buffer.length >= 2) {
        const firstByte = buffer[0];
        const fin = (firstByte & 0x80) !== 0;
        const opcode = firstByte & 0x0f;
        const frameMeta = parseCdpWsFrameHeader(buffer, maxFrameBytes);
        if (!frameMeta.ready) return;
        if (frameMeta.error) {
          failRuntime(frameMeta.error);
          return;
        }
        const { payloadLen, headerLen: offset, isMasked, maskLen } = frameMeta;
        if (opcode === 0x0 && fragmentedOpcode !== 0 && fragmentedBytes + payloadLen > maxFrameBytes) {
          failRuntime(createProtocolLimitError(
            `CDP WebSocket fragmented message length ${fragmentedBytes + payloadLen} exceeded maximum limit (${maxFrameBytes} bytes)`,
            'ERR_WS_FRAME_TOO_LARGE'
          ));
          return;
        }
        if (buffer.length < offset + maskLen + payloadLen) return;

        let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (isMasked) {
          const mask = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }
        buffer = buffer.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x8) {
          try {
            if (!closed && !socket.destroyed) sendFrame(0x8, Buffer.alloc(0));
          } catch {}
          closed = true;
          try { socket.end(); } catch {}
          emitCloseOnce();
          return;
        } else if (opcode === 0x9) {
          sendFrame(0x0a, payload);
        } else if (opcode === 0x0a) {
        } else if (opcode === 0x1 || opcode === 0x2) {
          if (fragmentedChunks.length > 0 || fragmentedOpcode !== 0) {
            fragmentedOpcode = 0;
            fragmentedChunks = [];
            fragmentedBytes = 0;
          }
          if (fin) {
            emit('message', { data: payload.toString('utf8') });
          } else {
            fragmentedOpcode = opcode;
            fragmentedChunks = [payload];
            fragmentedBytes = payload.length;
          }
        } else if (opcode === 0x0 && fragmentedOpcode !== 0) {
          fragmentedBytes += payload.length;
          if (fragmentedBytes > maxFrameBytes) {
            failRuntime(createProtocolLimitError(
              `CDP WebSocket fragmented message length ${fragmentedBytes} exceeded maximum limit (${maxFrameBytes} bytes)`,
              'ERR_WS_FRAME_TOO_LARGE'
            ));
            return;
          }
          fragmentedChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragmentedChunks, fragmentedBytes);
            fragmentedOpcode = 0;
            fragmentedChunks = [];
            fragmentedBytes = 0;
            emit('message', { data: full.toString('utf8') });
          }
        }
      }
    }

    const wsClient = {
      send(data) {
        if (closed || socket.destroyed) {
          throw new Error('CDP WebSocket is closed');
        }
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
        sendFrame(0x1, buf);
      },
      close() {
        if (closed) return;
        try {
          sendFrame(0x8, Buffer.alloc(0));
        } catch {}
        closed = true;
        clearInternalBuffers();
        try { socket.end(); } catch {}
        clearCloseDestroyTimer();
        closeDestroyTimer = setTimeout(() => {
          closeDestroyTimer = null;
          if (!socket.destroyed) socket.destroy();
        }, 100);
        closeDestroyTimer?.unref?.();
      },
      addEventListener(type, fn) {
        if (listeners[type] && typeof fn === 'function' && !closeEmitted) {
          listeners[type].push(fn);
        }
      },
      removeEventListener(type, fn) {
        const arr = listeners[type];
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      isClosed() {
        return closed || socket.destroyed;
      }
    };

    socket.on(isWss ? 'secureConnect' : 'connect', () => {
      const reqLines = [
        `GET ${reqPath} HTTP/1.1`,
        `Host: ${hostHeader}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        '\r\n'
      ];
      socket.write(reqLines.join('\r\n'));
    });

    const flushPendingChunks = () => {
      if (pendingChunks.length === 0) return;
      buffer = buffer.length > 0
        ? Buffer.concat([buffer, ...pendingChunks], buffer.length + pendingBytes)
        : (pendingChunks.length === 1 ? pendingChunks[0] : Buffer.concat(pendingChunks, pendingBytes));
      pendingChunks.length = 0;
      pendingBytes = 0;
    };

    socket.on('data', chunk => {
      if (closed) return;
      pendingChunks.push(chunk);
      pendingBytes += chunk.length;
      if (!handshakeDone) {
        flushPendingChunks();
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          if (buffer.length > maxHandshakeBytes) {
            failHandshake(createProtocolLimitError(
              `CDP WebSocket handshake header exceeded maximum size limit (${maxHandshakeBytes} bytes)`,
              'ERR_WS_HANDSHAKE_TOO_LARGE'
            ));
          }
          return;
        }
        if (headerEnd > maxHandshakeBytes) {
          failHandshake(createProtocolLimitError(
            `CDP WebSocket handshake header exceeded maximum size limit (${maxHandshakeBytes} bytes)`,
            'ERR_WS_HANDSHAKE_TOO_LARGE'
          ));
          return;
        }
        const headerText = buffer.subarray(0, headerEnd).toString('utf8');
        buffer = buffer.subarray(headerEnd + 4);
        clearTimeout(timer);

        const firstLine = headerText.split('\r\n')[0] || '';
        if (!firstLine.includes('101')) {
          return failHandshake(new Error(`CDP WebSocket handshake failed: ${firstLine}`));
        }
        const acceptMatch = headerText.match(/Sec-WebSocket-Accept:\s*([^\r\n]+)/i);
        if (!acceptMatch || acceptMatch[1].trim() !== expectedAccept) {
          return failHandshake(new Error('CDP WebSocket invalid Sec-WebSocket-Accept'));
        }
        handshakeDone = true;
        if (!handshakeSettled) {
          handshakeSettled = true;
          resolve(wsClient);
        }
        if (buffer.length > 0) processFrames();
      } else {
        if (buffer.length === 0 && pendingChunks.length === 1) {
          buffer = pendingChunks[0];
          pendingChunks.length = 0;
          pendingBytes = 0;
          processFrames();
          return;
        }
        if (buffer.length >= 2) {
          const frameMeta = parseCdpWsFrameHeader(buffer, maxFrameBytes);
          if (frameMeta.error) {
            failRuntime(frameMeta.error);
            return;
          }
          if (frameMeta.ready) {
            const firstOpcode = buffer[0] & 0x0f;
            if (firstOpcode === 0x0 && fragmentedOpcode !== 0 && fragmentedBytes + frameMeta.payloadLen > maxFrameBytes) {
              failRuntime(createProtocolLimitError(
                `CDP WebSocket fragmented message length ${fragmentedBytes + frameMeta.payloadLen} exceeded maximum limit (${maxFrameBytes} bytes)`,
                'ERR_WS_FRAME_TOO_LARGE'
              ));
              return;
            }
            if (frameMeta.payloadLen > 0 && buffer.length + pendingBytes < frameMeta.headerLen + frameMeta.maskLen + frameMeta.payloadLen) {
              return;
            }
          }
        }
        flushPendingChunks();
        processFrames();
      }
    });

    socket.on('error', err => {
      clearTimeout(timer);
      if (!handshakeDone) {
        failHandshake(err);
      } else {
        emit('error', err);
      }
    });

    socket.on('close', () => {
      clearTimeout(timer);
      if (!handshakeDone) {
        failHandshake(new Error('CDP WebSocket closed before handshake completed'));
      } else {
        emitCloseOnce();
      }
    });
  });

  const connectHosts = normLoopback === 'localhost'
    ? (options.dualStack === false ? ['127.0.0.1'] : ['127.0.0.1', '::1'])
    : (options.dualStack === true
      ? (normLoopback === '::1' ? ['::1', '127.0.0.1'] : ['127.0.0.1', '::1'])
      : [normLoopback === '::1' ? '::1' : '127.0.0.1']);

  if (connectHosts.length === 1) {
    return connectSingleHost(connectHosts[0], totalTimeoutMs);
  }

  return (async () => {
    const startedAt = Date.now();
    let primaryErr = null;
    let lastErr = null;
    for (let i = 0; i < connectHosts.length; i += 1) {
      const elapsed = Date.now() - startedAt;
      const remaining = Math.max(50, totalTimeoutMs - elapsed);
      const hasNext = i + 1 < connectHosts.length;
      const sliceMs = hasNext
        ? Math.max(50, Math.min(remaining, Math.ceil(totalTimeoutMs * 0.6)))
        : remaining;
      try {
        return await connectSingleHost(connectHosts[i], sliceMs);
      } catch (err) {
        if (!primaryErr) primaryErr = err;
        lastErr = err;
        const code = String(err?.code || '');
        if (code === 'ERR_WS_HANDSHAKE_TOO_LARGE' || code === 'ERR_WS_FRAME_TOO_LARGE') {
          throw err;
        }
      }
    }
    if (
      primaryErr &&
      String(primaryErr.message || '').startsWith('CDP WebSocket handshake failed:') &&
      isLoopbackConnectFallbackError(lastErr)
    ) {
      throw primaryErr;
    }
    throw lastErr || primaryErr || new Error('CDP WebSocket connection failed');
  })();
}

async function createCdpClient(wsUrl, options = {}) {
  const ws = await connectCdpWebSocket(wsUrl, options);
  let seq = 0;
  let closed = false;
  let closeNotified = false;
  const pending = new Map();
  const eventListeners = new Set();
  const closeListeners = new Set();

  const onMessage = event => {
    if (closed) return;
    try {
      const msg = JSON.parse(event.data);
      if (msg && msg.id && pending.has(msg.id)) {
        const item = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(item.timer);
        if (msg.error) {
          item.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          item.resolve(msg.result);
        }
      } else if (msg && !msg.id && msg.method && eventListeners.size > 0) {
        for (const fn of Array.from(eventListeners)) {
          try { fn(msg); } catch {}
        }
      }
    } catch {}
  };

  const cleanupOnClose = () => {
    closed = true;
    for (const [, item] of pending) {
      clearTimeout(item.timer);
      try { item.reject(new Error('CDP connection closed')); } catch {}
    }
    pending.clear();
    if (!closeNotified) {
      closeNotified = true;
      for (const fn of Array.from(closeListeners)) {
        try { fn(); } catch {}
      }
    }
    eventListeners.clear();
    closeListeners.clear();
    try { ws.removeEventListener?.('message', onMessage); } catch {}
    try { ws.removeEventListener?.('close', onClose); } catch {}
    try { ws.removeEventListener?.('error', onError); } catch {}
  };

  const onClose = () => {
    cleanupOnClose();
  };

  const onError = () => {
  };

  ws.addEventListener('message', onMessage);
  ws.addEventListener('close', onClose);
  ws.addEventListener('error', onError);

  return {
    ws,
    onEvent(fn) {
      if (typeof fn !== 'function' || closed) return () => {};
      eventListeners.add(fn);
      return () => { eventListeners.delete(fn); };
    },
    onClose(fn) {
      if (typeof fn !== 'function' || closed) return () => {};
      closeListeners.add(fn);
      return () => { closeListeners.delete(fn); };
    },
    call(method, params = {}, callTimeoutMs = 8000) {
      if (closed || (typeof ws.isClosed === 'function' && ws.isClosed())) {
        return Promise.reject(new Error('CDP connection closed'));
      }
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            reject(new Error(`CDP call timeout: ${method}`));
          }
        }, callTimeoutMs);
        timer?.unref?.();
        pending.set(id, { resolve, reject, timer });
        try {
          ws.send(JSON.stringify({ id, method, params }));
        } catch (sendErr) {
          clearTimeout(timer);
          pending.delete(id);
          reject(sendErr);
        }
      });
    },
    evaluate(expression, opts = {}) {
      return this.call(
        'Runtime.evaluate',
        {
          expression,
          returnByValue: opts.returnByValue !== false,
          awaitPromise: opts.awaitPromise !== false
        },
        opts.timeoutMs || 8000
      );
    },
    async evaluateValue(expression, opts = {}) {
      const res = await this.evaluate(expression, opts);
      if (res && res.exceptionDetails) {
        const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'CDP eval exception';
        throw new Error(desc);
      }
      return res?.result?.value;
    },
    getPendingCount() {
      return pending.size;
    },
    isClosed() {
      return closed;
    },
    close() {
      cleanupOnClose();
      try { ws.close(); } catch {}
    }
  };
}

function isIsolatedLocalApiOptions(options = {}) {
  return (
    Boolean(options && (options.appDataDir || options.homeDir || options.daemonDir || options.platform)) ||
    process.env.AG_METER_TEST_MODE === '1' ||
    isIsolatedTestPath(process.env.APPDATA) ||
    isIsolatedTestPath(process.env.AG_METER_STATE_DIR)
  );
}

function defaultIsPidAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function resolveExplicitLoopbackHostOption(options = {}) {
  const hasExplicit = Boolean(options && (options.host !== undefined || options.hostname !== undefined));
  if (!hasExplicit) return { hasExplicit: false, host: null, valid: true };
  const raw = options.host !== undefined ? options.host : options.hostname;
  if (raw === null || raw === '') return { hasExplicit: false, host: null, valid: true };
  const host = normalizeLoopbackHost(String(raw));
  return { hasExplicit: true, host, valid: Boolean(host) };
}

function extractDaemonRawHost(raw) {
  if (!raw || typeof raw !== 'object') return null;
  for (const key of ['host', 'hostname', 'listenHost', 'bindHost', 'address']) {
    const val = raw[key];
    if (typeof val !== 'string' || !val.trim()) continue;
    const trimmed = val.trim();
    if (trimmed === '::' || trimmed === '[::]') return '::1';
    const norm = normalizeLoopbackHost(trimmed);
    if (norm) return norm;
  }
  for (const key of ['httpsOrigin', 'httpOrigin', 'origin', 'baseUrl']) {
    const normOrigin = normalizeLoopbackOrigin(raw[key]);
    if (normOrigin) {
      try {
        const parsed = new URL(normOrigin);
        const norm = normalizeLoopbackHost(parsed.hostname);
        if (norm) return norm;
      } catch {}
    }
  }
  return null;
}

function discoverLiveDaemonHubs(options = {}) {
  if (options?.allowDaemonFallback === false) return [];
  const inIsolatedTest = isIsolatedLocalApiOptions(options);
  if (inIsolatedTest && !options?.daemonDir && !options?.homeDir) return [];
  const explicitOpt = resolveExplicitLoopbackHostOption(options);
  if (explicitOpt.hasExplicit && !explicitOpt.valid) return [];
  const allowDualStack = options?.dualStack !== false;
  const homeDir = options?.homeDir || os.homedir();
  const daemonDir = options?.daemonDir || path.join(homeDir, '.gemini', 'antigravity', 'daemon');
  const isPidAlive = typeof options?.isPidAlive === 'function' ? options.isPidAlive : defaultIsPidAlive;
  const out = [];
  try {
    if (!fs.existsSync(daemonDir)) return out;
    const files = fs.readdirSync(daemonDir);
    for (const name of files) {
      const isHubFile = /^hub_.*\.json$/i.test(name);
      const isLsFile = /^ls_.*\.json$/i.test(name);
      if (!isHubFile && !isLsFile) continue;
      const filePath = path.join(daemonDir, name);
      try {
        const st = fs.statSync(filePath);
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const pid = Number(raw?.pid);
        const httpsPort = Number(raw?.httpsPort);
        const httpPort = Number(raw?.httpPort);
        const csrfToken = typeof raw?.csrfToken === 'string' ? raw.csrfToken.trim() : '';
        if (!csrfToken || !isPidAlive(pid)) continue;
        const primaryHost = explicitOpt.host || extractDaemonRawHost(raw) || '127.0.0.1';
        const httpsOrigins = buildDualStackOriginList('https:', httpsPort, primaryHost, allowDualStack);
        const httpOrigins = buildDualStackOriginList('http:', httpPort, primaryHost, allowDualStack);
        const httpsOrigin = httpsOrigins[0] || null;
        const httpOrigin = httpOrigins[0] || null;
        const primaryOrigin = httpsOrigin || httpOrigin;
        if (!primaryOrigin) continue;
        const candidateOrigins = [];
        for (const o of [...httpsOrigins, ...httpOrigins]) {
          if (o && !candidateOrigins.includes(o)) candidateOrigins.push(o);
        }
        out.push({
          origin: primaryOrigin,
          origins: candidateOrigins,
          httpsOrigin,
          httpOrigin,
          httpsPort: httpsOrigin ? httpsPort : null,
          httpPort: httpOrigin ? httpPort : null,
          csrfToken,
          pid,
          filePath,
          kind: isHubFile ? 'hub' : 'ls',
          mtimeMs: Number(st.mtimeMs) || 0
        });
      } catch {}
    }
  } catch {}
  out.sort((a, b) => (b.mtimeMs - a.mtimeMs) || ((b.kind === 'hub' ? 1 : 0) - (a.kind === 'hub' ? 1 : 0)) || ((b.httpsPort || 0) - (a.httpsPort || 0)));
  return out;
}

function loadHostAuthBootstrap(options = {}) {
  if (options?.authBootstrap === null) return null;
  const inIsolatedTest = isIsolatedLocalApiOptions(options);
  if (inIsolatedTest && !options?.authBootstrap) return null;
  const explicitOpt = resolveExplicitLoopbackHostOption(options);
  if (explicitOpt.hasExplicit && !explicitOpt.valid) return null;
  const allowDualStack = options?.dualStack !== false;
  let mod = options?.authBootstrap || null;
  if (!mod) {
    try {
      mod = require('./authBootstrap');
    } catch {
      return null;
    }
  }
  if (!mod || typeof mod !== 'object') return null;
  let activeOrigin = null;
  let modHost = null;
  try {
    if (typeof mod.getActiveLsHost === 'function') {
      modHost = normalizeLoopbackHost(String(mod.getActiveLsHost() || ''));
    }
  } catch {}
  try {
    if (typeof mod.getActiveLsBaseUrl === 'function') {
      const baseOrigin = normalizeLoopbackOrigin(mod.getActiveLsBaseUrl());
      if (baseOrigin) {
        if (explicitOpt.host) {
          const parsedBase = new URL(baseOrigin);
          const basePort = Number(parsedBase.port);
          activeOrigin = buildDualStackOriginList(parsedBase.protocol, basePort, explicitOpt.host, false)[0] || baseOrigin;
        } else {
          activeOrigin = baseOrigin;
        }
      }
    }
  } catch {}
  if (!activeOrigin) {
    try {
      if (typeof mod.getActiveLsPort === 'function') {
        const port = Number(mod.getActiveLsPort());
        if (Number.isInteger(port) && port >= 1 && port <= 65535) {
          const host = explicitOpt.host || modHost || '127.0.0.1';
          activeOrigin = normalizeLoopbackOrigin(`https://${formatLoopbackUrlHost(host)}:${port}`);
        }
      }
    } catch {}
  }
  let token = '';
  try {
    if (typeof mod.getActiveLsCsrfToken === 'function') {
      token = String(mod.getActiveLsCsrfToken() || '').trim();
    }
  } catch {}
  if (!activeOrigin || !token) return null;
  const origins = buildCounterpartLoopbackOrigins(activeOrigin, allowDualStack);
  return { origin: activeOrigin, origins, csrfToken: token };
}

function isSameLoopbackEndpoint(rawOriginA, rawOriginB) {
  const normA = normalizeLoopbackOrigin(rawOriginA);
  const normB = normalizeLoopbackOrigin(rawOriginB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  try {
    const uA = new URL(normA);
    const uB = new URL(normB);
    return uA.protocol === uB.protocol && uA.port === uB.port;
  } catch {
    return false;
  }
}

function resolveAuthBootstrapForOrigin(rawOrigin, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin) return null;
  const auth = loadHostAuthBootstrap(options);
  if (!auth || !isSameLoopbackEndpoint(auth.origin, safeOrigin)) return null;
  return auth.csrfToken;
}

function resolveDaemonHubForOrigin(rawOrigin, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin) return null;
  const hubs = discoverLiveDaemonHubs(options);
  for (const hub of hubs) {
    if (isSameLoopbackEndpoint(hub.httpsOrigin, safeOrigin) || isSameLoopbackEndpoint(hub.httpOrigin, safeOrigin)) {
      return hub.csrfToken;
    }
  }
  return null;
}

function resolveCapturedCsrfForOrigin(rawOrigin, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin || !options || typeof options !== 'object') return null;
  if (typeof options.getCapturedCsrfToken === 'function') {
    try {
      const dynamicToken = String(options.getCapturedCsrfToken(safeOrigin) || '').trim();
      if (dynamicToken) return dynamicToken;
    } catch {}
  }
  if (typeof options.capturedCsrfToken === 'string') {
    const staticToken = options.capturedCsrfToken.trim();
    if (staticToken) {
      if (options.capturedCsrfOrigin !== undefined && options.capturedCsrfOrigin !== null) {
        const expectedOrigin = normalizeLoopbackOrigin(options.capturedCsrfOrigin);
        if (expectedOrigin !== safeOrigin) return null;
      }
      return staticToken;
    }
  }
  return null;
}

function resolveOriginCsrfToken(rawOrigin, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
  if (!safeOrigin) return null;
  const sidecarEnv = resolveSidecarEnvLsConnection(options);
  if (sidecarEnv && Array.isArray(sidecarEnv.origins) && sidecarEnv.origins.includes(safeOrigin) && sidecarEnv.csrfToken) {
    return sidecarEnv.csrfToken;
  }
  return (
    resolveAuthBootstrapForOrigin(safeOrigin, options) ||
    resolveDaemonHubForOrigin(safeOrigin, options) ||
    resolveCapturedCsrfForOrigin(safeOrigin, options) ||
    null
  );
}

async function extractAppConfigViaCdp(page) {
  if (!page || !page.webSocketDebuggerUrl) return null;
  let client;
  try {
    client = await createCdpClient(page.webSocketDebuggerUrl, { timeoutMs: 3000 });
    const res = await client.call(
      'Runtime.evaluate',
      {
        expression:
          '(() => { try { const cfg = window.__APP_CONFIG__; const direct = typeof cfg?.csrfToken === "string" ? cfg.csrfToken.trim() : ""; let stored = ""; try { stored = String(window.localStorage?.getItem?.("agy_session_csrf_token") || "").trim(); } catch {} if (!stored) { try { stored = String(window.sessionStorage?.getItem?.("agy_session_csrf_token") || "").trim(); } catch {} } if (!cfg && !stored) return null; return { hasConfig: Boolean(cfg || stored), csrfToken: direct || stored }; } catch (e) { return null; } })()',
        returnByValue: true
      },
      3000
    );
    return res?.result?.value || null;
  } catch {
    return null;
  } finally {
    if (client) client.close();
  }
}

const DEFAULT_ORIGIN_PROBE_TIMEOUT_MS = 2500;

async function connectOrigin(rawOrigin, page = null, origins = null, extraMeta = {}, options = {}) {
  const origin = normalizeLoopbackOrigin(rawOrigin);
  if (!origin) {
    throw new Error('非法的本机回环页面地址');
  }
  const mergedMeta = { ...(extraMeta || {}), ...(options || {}) };
  const requestOpts = typeof mergedMeta.sessionFetch === 'function'
    ? { sessionFetch: mergedMeta.sessionFetch }
    : null;
  const rawProbeTimeout = Number(mergedMeta.probeTimeoutMs);
  const probeTimeoutMs = Number.isFinite(rawProbeTimeout) && rawProbeTimeout > 0
    ? rawProbeTimeout
    : DEFAULT_ORIGIN_PROBE_TIMEOUT_MS;

  const resolveAuth = async (resolveOpts = {}) => {
    let hasConfig = false;
    let token = '';
    let htmlFetchErr = null;
    try {
      const html = await request(origin + '/', null, null, probeTimeoutMs, requestOpts);
      const config = html.match(/window\.__APP_CONFIG__\s*=\s*(\{.*?\})\s*;/s);
      if (config) {
        hasConfig = true;
        const parsedCfg = JSON.parse(config[1]);
        token = typeof parsedCfg?.csrfToken === 'string' ? parsedCfg.csrfToken.trim() : '';
      }
    } catch (err) {
      htmlFetchErr = err;
    }

    if ((!hasConfig || !token) && page && page.webSocketDebuggerUrl) {
      const cdpCfg = await extractAppConfigViaCdp(page);
      if (cdpCfg && cdpCfg.hasConfig) {
        hasConfig = true;
        const cdpToken = typeof cdpCfg.csrfToken === 'string' ? cdpCfg.csrfToken.trim() : '';
        if (cdpToken) token = cdpToken;
      }
    }

    const canUseHostAuthFallback = !htmlFetchErr || /^HTTP 40[13]\b/.test(String(htmlFetchErr.message || ''));
    const canUseExplicitOriginAuth = canUseHostAuthFallback || /^HTTP 404\b/.test(String(htmlFetchErr?.message || ''));
    if (!token && canUseHostAuthFallback) {
      const bootstrapToken = resolveAuthBootstrapForOrigin(origin, mergedMeta);
      if (bootstrapToken) {
        token = bootstrapToken;
        hasConfig = true;
      }
    }
    if (!token && canUseHostAuthFallback) {
      const daemonToken = resolveDaemonHubForOrigin(origin, mergedMeta);
      if (daemonToken) {
        token = daemonToken;
        hasConfig = true;
      }
    }
    if (!token && canUseHostAuthFallback) {
      const capturedToken = resolveCapturedCsrfForOrigin(origin, mergedMeta);
      if (capturedToken) {
        token = capturedToken;
        hasConfig = true;
      }
    }
    if ((!token || resolveOpts.forceRefresh === true) && canUseHostAuthFallback && typeof mergedMeta.refreshCapturedCsrfToken === 'function') {
      try {
        const refreshedCaptured = String((await mergedMeta.refreshCapturedCsrfToken(origin)) || '').trim();
        if (refreshedCaptured) {
          token = refreshedCaptured;
          hasConfig = true;
        }
      } catch {}
    }
    if ((!token || resolveOpts.forceRefresh === true) && canUseExplicitOriginAuth && typeof mergedMeta.resolveCsrfToken === 'function') {
      try {
        const resolvedToken = await mergedMeta.resolveCsrfToken(origin);
        const cleanResolved = typeof resolvedToken === 'string' ? resolvedToken.trim() : '';
        if (cleanResolved) {
          token = cleanResolved;
          hasConfig = true;
        }
      } catch {}
    }
    if (!token && canUseExplicitOriginAuth && typeof mergedMeta.csrfToken === 'string' && mergedMeta.csrfToken.trim()) {
      token = mergedMeta.csrfToken.trim();
      hasConfig = true;
    }

    if (!hasConfig && !token && htmlFetchErr) {
      throw htmlFetchErr;
    }
    if (!hasConfig) {
      throw new Error('Antigravity 本地连接信息尚未就绪，请稍后重试');
    }
    if (!token) {
      throw new Error('Antigravity 本地鉴权信息尚未就绪，请稍后重试');
    }
    return token;
  };

  let activeToken = await resolveAuth();
  const inFlightReadCalls = new Map();

  const tagLocalLsCsrfError = (err, explicitStatus = 0) => {
    if (!err || typeof err !== 'object') return err;
    const status = explicitStatus
      || Number(/^HTTP (\d{3})\b/.exec(String(err?.message || ''))?.[1])
      || Number(err.status)
      || 0;
    if (status === 401 || status === 403) {
      if (!err.status) err.status = status;
      err.authSource = 'local_ls_csrf';
    }
    return err;
  };

  const refreshLocalLsCsrfToken = async () => {
    if (typeof mergedMeta.onCapturedCsrfRejected === 'function') {
      try { mergedMeta.onCapturedCsrfRejected(origin); } catch {}
    }
    let refreshed = '';
    try {
      refreshed = await resolveAuth({ forceRefresh: true });
    } catch {}
    if (refreshed && refreshed !== activeToken) {
      activeToken = refreshed;
      return true;
    }
    return false;
  };

  const executeLsRpc = async (method, body) => {
    const endpoint = `${origin}/exa.language_server_pb.LanguageServerService/${method}`;
    try {
      return JSON.parse(await request(endpoint, body, activeToken, 20000, requestOpts));
    } catch (err) {
      if (/^HTTP 40[13]\b/.test(String(err?.message || ''))) {
        const rotated = await refreshLocalLsCsrfToken();
        if (rotated) {
          try {
            return JSON.parse(await request(endpoint, body, activeToken, 20000, requestOpts));
          } catch (retryErr) {
            throw tagLocalLsCsrfError(retryErr);
          }
        }
        throw tagLocalLsCsrfError(err);
      }
      throw err;
    }
  };

  const callLs = async (method, body) => {
    if (!READ_ONLY_LS_METHODS.has(method)) {
      inFlightReadCalls.clear();
      return executeLsRpc(method, body);
    }
    let bodyKey = '';
    try {
      bodyKey = body === undefined ? '' : JSON.stringify(body);
    } catch {
      return executeLsRpc(method, body);
    }
    const flightKey = `${method}:${bodyKey}`;
    const existing = inFlightReadCalls.get(flightKey);
    if (existing) return existing;
    const promise = executeLsRpc(method, body).finally(() => {
      if (inFlightReadCalls.get(flightKey) === promise) {
        inFlightReadCalls.delete(flightKey);
      }
    });
    inFlightReadCalls.set(flightKey, promise);
    return promise;
  };

  let conversationService = 'product.v1.ConversationService';
  const callQuotaAutoStart = async (method, body, timeoutMs = 7000) => {
    const quotaRead = ['GetUserStatus', 'RetrieveUserQuotaSummary'].includes(method);
    if (!quotaRead && !['CreateConversation', 'ListConversations', 'GetConversation', 'DeleteConversation'].includes(method)) {
      throw new Error('unsupported_quota_method');
    }
    const isolated = requestOpts && {
      sessionFetch: (url, init) => requestOpts.sessionFetch(url, { ...init, redirect: 'error' })
    };
    const invoke = async service => {
      const endpoint = origin + '/' + service + '/' + method;
      try {
        const raw = await request(endpoint, body || {}, activeToken, timeoutMs, isolated);
        return JSON.parse(raw || '{}');
      } catch (error) {
        let finalError = error;
        let status = Number(/^HTTP (\d{3})\b/.exec(finalError?.message)?.[1]) || 0;
        if (status === 401 || status === 403) {
          const rotated = await refreshLocalLsCsrfToken();
          if (rotated) {
            try {
              const retryRaw = await request(endpoint, body || {}, activeToken, timeoutMs, isolated);
              return JSON.parse(retryRaw || '{}');
            } catch (retryError) {
              finalError = retryError;
              status = Number(/^HTTP (\d{3})\b/.exec(finalError?.message)?.[1]) || 0;
            }
          }
        }
        const wrapped = Object.assign(new Error('quota_rpc_failed'), { status });
        if (status === 401 || status === 403) {
          wrapped.authSource = 'local_ls_csrf';
        }
        throw wrapped;
      }
    };
    if (quotaRead) return invoke('exa.language_server_pb.LanguageServerService');
    try {
      return await invoke(conversationService);
    } catch (error) {
      if (method !== 'ListConversations' || ![404, 501].includes(error.status)
          || conversationService !== 'product.v1.ConversationService') throw error;
      conversationService = 'jetski.product.v1.ConversationService';
      return invoke(conversationService);
    }
  };

  return {
    origin,
    page,
    ...(mergedMeta.port ? { port: mergedMeta.port } : {}),
    ...(Array.isArray(mergedMeta.pages) ? { pages: mergedMeta.pages } : {}),
    origins: Array.isArray(origins) && origins.length ? origins : [origin],
    call: callLs,
    rpc: callLs,
    callQuotaAutoStart
  };
}

function resolveSidecarEnvLsConnection(options = {}) {
  const hasExplicitEnv = Boolean(
    options
    && options.env
    && typeof options.env === 'object'
    && options.env !== process.env
  );
  if (isIsolatedLocalApiOptions(options) && options.useSidecarEnv !== true && !hasExplicitEnv) return null;
  const env = hasExplicitEnv ? options.env : process.env;
  const rawAddr = String(env?.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = String(env?.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!rawAddr || !csrf || rawAddr === 'test.invalid') return null;
  const hasProto = /^https?:\/\//i.test(rawAddr);
  const candidates = hasProto
    ? [normalizeLoopbackOrigin(rawAddr)].filter(Boolean)
    : [normalizeLoopbackOrigin(`http://${rawAddr}`), normalizeLoopbackOrigin(`https://${rawAddr}`)].filter(Boolean);
  if (candidates.length === 0) return null;
  return { origins: candidates, csrfToken: csrf };
}

async function connect(options = {}) {
  if (
    options &&
    options.origin !== undefined &&
    options.origin !== null &&
    String(options.origin).trim() !== ''
  ) {
    const explicitOrigin = normalizeLoopbackOrigin(options.origin);
    if (!explicitOrigin) {
      throw new Error('非法的本机回环页面地址');
    }
    return connectOrigin(explicitOrigin, null, [explicitOrigin], options);
  }
  const hasExplicitPort = Boolean(parseExplicitPort(options?.port ?? process.env.AG_CDP_PORT));
  if (!hasExplicitPort && options?.strictPort !== true) {
    const sidecarEnv = resolveSidecarEnvLsConnection(options);
    if (sidecarEnv) {
      for (const envOrigin of sidecarEnv.origins) {
        try {
          return await connectOrigin(envOrigin, null, [envOrigin], {
            ...options,
            csrfToken: sidecarEnv.csrfToken
          });
        } catch {}
      }
    }
    const bootstrapAuth = loadHostAuthBootstrap(options);
    if (bootstrapAuth && bootstrapAuth.origin) {
      const bootstrapOrigins = Array.isArray(bootstrapAuth.origins) && bootstrapAuth.origins.length > 0
        ? bootstrapAuth.origins
        : [bootstrapAuth.origin];
      for (const candOrigin of bootstrapOrigins) {
        try {
          return await connectOrigin(candOrigin, null, bootstrapOrigins, options);
        } catch {}
      }
    }
  }
  let cdpInfo = null;
  let cdpErr = null;
  try {
    cdpInfo = await discoverAntigravityCdp(options);
  } catch (err) {
    cdpErr = err;
  }
  if (cdpInfo) {
    const { port, page, pages } = cdpInfo;
    const candidatePages = Array.isArray(pages) && pages.length ? pages : [page];
    const origins = Array.from(
      new Set(candidatePages.map(item => normalizeLoopbackOrigin(item?.url)).filter(Boolean))
    );
    let lastError = null;
    for (const cand of candidatePages) {
      const targetOrigin = normalizeLoopbackOrigin(cand?.url);
      if (!targetOrigin) continue;
      try {
        return await connectOrigin(targetOrigin, cand, origins, { ...options, port, pages });
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('Antigravity 本地连接信息尚未就绪，请稍后重试');
  }

  if (options?.strictPort !== true) {
    const bootstrapAuth = loadHostAuthBootstrap(options);
    if (bootstrapAuth && bootstrapAuth.origin) {
      const bootstrapOrigins = Array.isArray(bootstrapAuth.origins) && bootstrapAuth.origins.length > 0
        ? bootstrapAuth.origins
        : [bootstrapAuth.origin];
      for (const candOrigin of bootstrapOrigins) {
        try {
          return await connectOrigin(candOrigin, null, bootstrapOrigins, options);
        } catch {}
      }
    }
    const liveHubs = discoverLiveDaemonHubs(options);
    if (liveHubs.length > 0) {
      const hubOrigins = Array.from(
        new Set(
          liveHubs.flatMap(h => (Array.isArray(h.origins) && h.origins.length > 0 ? h.origins : [h.origin])).filter(Boolean)
        )
      );
      for (const hub of liveHubs) {
        const candOrigins = Array.isArray(hub.origins) && hub.origins.length > 0 ? hub.origins : [hub.origin];
        for (const candOrigin of candOrigins) {
          if (!candOrigin) continue;
          try {
            return await connectOrigin(candOrigin, null, hubOrigins, options);
          } catch {}
        }
      }
    }
  }

  throw cdpErr || new Error('Antigravity 本地连接信息尚未就绪，请稍后重试');
}

const HOST_THEME_ENUM_MAP = Object.freeze({
  auto: { enumName: 'THEME_MODE_INHERIT', enumCode: 1, mode: 'auto' },
  inherit: { enumName: 'THEME_MODE_INHERIT', enumCode: 1, mode: 'auto' },
  light: { enumName: 'THEME_MODE_LIGHT', enumCode: 2, mode: 'light' },
  dark: { enumName: 'THEME_MODE_DARK', enumCode: 3, mode: 'dark' }
});

function normalizeHostThemeValue(raw) {
  if (raw === 2 || raw === '2' || raw === 'light' || raw === 'THEME_MODE_LIGHT') {
    return HOST_THEME_ENUM_MAP.light;
  }
  if (raw === 3 || raw === '3' || raw === 'dark' || raw === 'THEME_MODE_DARK') {
    return HOST_THEME_ENUM_MAP.dark;
  }
  return HOST_THEME_ENUM_MAP.auto;
}

function getHostConfigJsonPath(options = {}) {
  if (options && typeof options.configPath === 'string' && options.configPath.trim()) {
    return path.resolve(options.configPath.trim());
  }
  const home = (options && options.homeDir) || os.homedir();
  return path.join(home, '.gemini', 'config', 'config.json');
}

function getHostPluginsDirPath(options = {}) {
  if (options && typeof options.pluginsDir === 'string' && options.pluginsDir.trim()) {
    return path.resolve(options.pluginsDir.trim());
  }
  if (options?.configPath) return path.join(path.dirname(getHostConfigJsonPath(options)), 'plugins');
  const home = (options && options.homeDir) || os.homedir();
  return path.join(home, '.gemini', 'config', 'plugins');
}

function getDefaultHostAppStoragePath(options = {}) {
  if (options && options.appStoragePath === false) return null;
  if (options && typeof options.appStoragePath === 'string' && options.appStoragePath.trim()) {
    return path.resolve(options.appStoragePath.trim());
  }
  if (options && (options.configPath || options.homeDir || options.pluginsDir)) {
    if (typeof options.homeDir === 'string' && options.homeDir.trim()) {
      const h = path.resolve(options.homeDir.trim());
      if (process.platform === 'win32') return path.join(h, 'AppData', 'Roaming', 'Antigravity', 'app_storage.json');
      if (process.platform === 'darwin') return path.join(h, 'Library', 'Application Support', 'Antigravity', 'app_storage.json');
      return path.join(h, '.config', 'Antigravity', 'app_storage.json');
    }
    return null;
  }
  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'Antigravity', 'app_storage.json');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Antigravity', 'app_storage.json');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Antigravity', 'app_storage.json');
}

function stripJsoncToStrictJson(rawText) {
  const src = String(rawText || '');
  let noComments = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      noComments += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      noComments += ch;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      if (i < src.length) noComments += '\n';
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 1;
      continue;
    }
    noComments += ch;
  }

  let out = '';
  inStr = false;
  esc = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j++;
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseJsoncSafe(rawText) {
  const cleaned = stripJsoncToStrictJson(rawText).trim();
  if (!cleaned) return null;
  return JSON.parse(cleaned);
}

function parseCssAngleDeg(rawAngle) {
  const s = String(rawAngle || '').trim().toLowerCase();
  if (!s || s === 'none') return 0;
  const m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/);
  if (!m) return NaN;
  const v = Number(m[1]);
  const unit = m[2] || 'deg';
  if (unit === 'rad') return (v * 180) / Math.PI;
  if (unit === 'grad') return v * 0.9;
  if (unit === 'turn') return v * 360;
  return v;
}

function parseCssAlphaValue(rawAlpha) {
  if (rawAlpha === undefined || rawAlpha === null || String(rawAlpha).trim() === '') return 1;
  const s = String(rawAlpha).trim();
  if (s === 'none') return 0;
  if (s.endsWith('%')) {
    const pct = Number(s.slice(0, -1));
    return Number.isFinite(pct) ? pct / 100 : NaN;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function clampByteHex(v) {
  const c = Math.max(0, Math.min(255, Math.round(Number.isFinite(v) ? v : 0)));
  return c.toString(16).padStart(2, '0');
}

function hslSeedToHex(hDeg, sPct, lPct) {
  const hn = ((hDeg % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, sPct)) / 100;
  const ln = Math.max(0, Math.min(100, lPct)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hn < 60) { r1 = c; g1 = x; }
  else if (hn < 120) { r1 = x; g1 = c; }
  else if (hn < 180) { g1 = c; b1 = x; }
  else if (hn < 240) { g1 = x; b1 = c; }
  else if (hn < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return `#${clampByteHex((r1 + m) * 255)}${clampByteHex((g1 + m) * 255)}${clampByteHex((b1 + m) * 255)}`;
}

function oklchSeedToHex(rawL, rawC, rawH) {
  const lStr = String(rawL || '').trim();
  const cStr = String(rawC || '').trim();
  const hStr = String(rawH || '').trim().toLowerCase();
  const L = lStr === 'none'
    ? 0
    : (lStr.endsWith('%') ? Number(lStr.slice(0, -1)) / 100 : Number(lStr));
  const C = cStr === 'none'
    ? 0
    : (cStr.endsWith('%') ? (Number(cStr.slice(0, -1)) / 100) * 0.4 : Number(cStr));
  if (!Number.isFinite(L) || !Number.isFinite(C)) return null;
  let a = 0;
  let b = 0;
  if (hStr && hStr !== 'none' && C > 0) {
    const hDeg = parseCssAngleDeg(hStr);
    if (!Number.isFinite(hDeg)) return null;
    const hRad = (hDeg * Math.PI) / 180;
    a = C * Math.cos(hRad);
    b = C * Math.sin(hRad);
  }
  return oklabSeedToHex(L, a, b);
}

function oklabSeedToHex(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;
  const rLin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const gLin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bLin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
  const toSrgb = (lin) => {
    const cl = Math.max(0, Math.min(1, lin));
    return cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
  };
  return `#${clampByteHex(toSrgb(rLin) * 255)}${clampByteHex(toSrgb(gLin) * 255)}${clampByteHex(toSrgb(bLin) * 255)}`;
}

function normalizeHostThemeSeedColor(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!s || /^transparent$/i.test(s)) return null;
  const cleanHex = s.replace(/^#/, '');
  if (/^[0-9a-fA-F]{3,4}$/.test(cleanHex) && s.startsWith('#')) {
    if (cleanHex.length === 4) {
      const a = parseInt(cleanHex[3] + cleanHex[3], 16) / 255;
      if (a <= 0.01) return null;
    }
    const r = cleanHex[0] + cleanHex[0];
    const g = cleanHex[1] + cleanHex[1];
    const b = cleanHex[2] + cleanHex[2];
    return `#${r}${g}${b}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(cleanHex) && s.startsWith('#')) {
    if (cleanHex.length === 8) {
      const a = parseInt(cleanHex.slice(6, 8), 16) / 255;
      if (a <= 0.01) return null;
    }
    return `#${cleanHex.slice(0, 6)}`.toLowerCase();
  }
  const mRgb = s.match(/^rgba?\(\s*([+-]?[\d.]+%?)\s*(?:,|\s)\s*([+-]?[\d.]+%?)\s*(?:,|\s)\s*([+-]?[\d.]+%?)(?:\s*[,/]\s*([+-]?[\d.]+%?|none))?\s*\)$/i);
  if (mRgb) {
    const alpha = parseCssAlphaValue(mRgb[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    const parseCh = (raw) => (raw.endsWith('%') ? (Number(raw.slice(0, -1)) / 100) * 255 : Number(raw));
    const r = parseCh(mRgb[1]), g = parseCh(mRgb[2]), b = parseCh(mRgb[3]);
    if (![r, g, b].every(Number.isFinite)) return null;
    return `#${clampByteHex(r)}${clampByteHex(g)}${clampByteHex(b)}`;
  }
  const mHsl = s.match(/^hsla?\(\s*([^\s,/]+)\s*(?:,|\s)\s*([+-]?[\d.]+)%?\s*(?:,|\s)\s*([+-]?[\d.]+)%?(?:\s*[,/]\s*([+-]?[\d.]+%?|none))?\s*\)$/i);
  if (mHsl) {
    const alpha = parseCssAlphaValue(mHsl[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    const hDeg = parseCssAngleDeg(mHsl[1]);
    const sat = Number(mHsl[2]);
    const lig = Number(mHsl[3]);
    if (![hDeg, sat, lig].every(Number.isFinite)) return null;
    return hslSeedToHex(hDeg, sat, lig);
  }
  const lab = s.match(/^oklab\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i);
  if (lab) {
    if (!(parseCssAlphaValue(lab[4]) > 0.01)) return null;
    const channels = lab.slice(1, 4).map((value, i) => value.endsWith('%') && value.length > 1
      ? Number(value.slice(0, -1)) * (i === 0 ? 0.01 : 0.004) : Number(value));
    return channels.every(Number.isFinite) ? oklabSeedToHex(...channels) : null;
  }
  const mOklch = s.match(/^oklch\(\s*([^\s,/]+)\s+([^\s,/]+)\s+([^\s,/)]+)(?:\s*\/\s*([^\s)]+))?\s*\)$/i);
  if (mOklch) {
    const alpha = parseCssAlphaValue(mOklch[4]);
    if (Number.isNaN(alpha) || alpha <= 0.01) return null;
    return oklchSeedToHex(mOklch[1], mOklch[2], mOklch[3]);
  }
  return null;
}

function computeSeedHexLuminance(hex) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const num = parseInt(hex.slice(1), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function normalizePresetMatchKey(str) {
  return String(str || '').trim().toLowerCase().replace(/\.jsonc?$/i, '').replace(/[\s_-]+/g, '-');
}

function extractSeedsFromPluginThemeObj(themeObj, modeKind = 'dark') {
  if (!themeObj || typeof themeObj !== 'object') return null;
  const modeSpecific = modeKind === 'light'
    ? (themeObj.seedsLight || themeObj.lightSeeds || themeObj.light?.seeds || themeObj.seeds?.light)
    : (themeObj.seedsDark || themeObj.darkSeeds || themeObj.dark?.seeds || themeObj.seeds?.dark);
  const baseSeeds = (modeSpecific && typeof modeSpecific === 'object')
    ? modeSpecific
    : ((themeObj.seeds && typeof themeObj.seeds === 'object' && !Array.isArray(themeObj.seeds)) ? themeObj.seeds : null);
  const colorsTbl = (themeObj.colors && typeof themeObj.colors === 'object') ? themeObj.colors : null;
  const pick = (...vals) => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
  };
  return {
    background: pick(baseSeeds?.background, themeObj.background, colorsTbl?.['editor.background'], colorsTbl?.['panel.background']),
    foreground: pick(baseSeeds?.foreground, themeObj.foreground, colorsTbl?.['editor.foreground'], colorsTbl?.['foreground']),
    foregroundOverride: pick(baseSeeds?.foregroundOverride, themeObj.foregroundOverride),
    card: pick(baseSeeds?.card, themeObj.card, baseSeeds?.cardStrong, themeObj.cardStrong, colorsTbl?.['editorWidget.background'], colorsTbl?.['dropdown.background'], colorsTbl?.['menu.background']),
    sidebar: pick(baseSeeds?.sidebar, themeObj.sidebar, baseSeeds?.sidebarStrong, themeObj.sidebarStrong, colorsTbl?.['sideBar.background']),
    border: pick(baseSeeds?.border, themeObj.border, baseSeeds?.borderStrong, themeObj.borderStrong, colorsTbl?.['panel.border'], colorsTbl?.['sideBar.border'], colorsTbl?.['contrastBorder']),
    cardBorder: pick(baseSeeds?.cardBorder, themeObj.cardBorder, baseSeeds?.cardBorderStrong, themeObj.cardBorderStrong, colorsTbl?.['editorWidget.border'], colorsTbl?.['dropdown.border'], colorsTbl?.['menu.border']),
    primary: pick(baseSeeds?.primary, themeObj.primary, colorsTbl?.['button.background'], colorsTbl?.['focusBorder']),
    primaryForegroundOverride: pick(baseSeeds?.primaryForegroundOverride, themeObj.primaryForegroundOverride, baseSeeds?.primaryForeground, themeObj.primaryForeground, colorsTbl?.['button.foreground'])
  };
}

const HOST_THEME_FILE_CACHE_MAX = 256;
const HOST_THEME_DIR_CACHE_MAX = 128;
const HOST_THEME_SCAN_CACHE_MAX = 64;
const HOST_THEME_CONFIG_CACHE_MAX = 32;

const _hostThemeJsoncFileCache = new Map();
const _hostThemeDirEntriesCache = new Map();
const _hostThemePluginScanCache = new Map();
const _hostThemeConfigCache = new Map();
const _hostThemeCacheStats = {
  configHits: 0,
  configMisses: 0,
  pluginScanHits: 0,
  pluginScanMisses: 0,
  fileHits: 0,
  fileMisses: 0,
  fileReads: 0,
  dirHits: 0,
  dirMisses: 0,
  dirReads: 0
};

function _lruCacheSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
  map.set(key, value);
  return value;
}

function _lruCacheGet(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function getHostThemeCacheStats() {
  return { ..._hostThemeCacheStats };
}

function resetHostThemeCacheForTest() {
  _hostThemeJsoncFileCache.clear();
  _hostThemeDirEntriesCache.clear();
  _hostThemePluginScanCache.clear();
  _hostThemeConfigCache.clear();
  for (const k of Object.keys(_hostThemeCacheStats)) _hostThemeCacheStats[k] = 0;
}

function _statFingerprint(targetPath, useLstat = true) {
  if (!targetPath) return null;
  try {
    const fn = useLstat ? fs.lstatSync : fs.statSync;
    const st = fn(targetPath, { bigint: true });
    return {
      isFile: st.isFile(),
      isDirectory: st.isDirectory(),
      size: Number(st.size),
      fp: `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    try {
      const fn = useLstat ? fs.lstatSync : fs.statSync;
      const st = fn(targetPath);
      return {
        isFile: st.isFile(),
        isDirectory: st.isDirectory(),
        size: Number(st.size),
        fp: `${st.ino || 0}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`
      };
    } catch {
      return null;
    }
  }
}

function _cloneJsonValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch {}
  }
  if (Array.isArray(value)) {
    return value.map((item) => _cloneJsonValue(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = _cloneJsonValue(v);
  }
  return out;
}

function _readJsoncFileCached(filePath, { useLstat = true, maxBytes = Infinity } = {}) {
  const meta = _statFingerprint(filePath, useLstat);
  if (!meta || !meta.isFile) {
    _hostThemeJsoncFileCache.delete(filePath);
    return { ok: false, exists: Boolean(meta), meta, parsed: null };
  }
  if (meta.size > maxBytes) {
    return { ok: false, exists: true, oversized: true, meta, parsed: null };
  }
  const hit = _lruCacheGet(_hostThemeJsoncFileCache, filePath);
  if (hit && hit.fp === meta.fp) {
    _hostThemeCacheStats.fileHits += 1;
    return { ok: true, exists: true, meta, parsed: _cloneJsonValue(hit.parsed), cached: true };
  }
  _hostThemeCacheStats.fileMisses += 1;
  _hostThemeCacheStats.fileReads += 1;
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = parseJsoncSafe(raw);
  _lruCacheSet(_hostThemeJsoncFileCache, filePath, { fp: meta.fp, size: meta.size, parsed }, HOST_THEME_FILE_CACHE_MAX);
  return { ok: true, exists: true, meta, parsed: _cloneJsonValue(parsed), cached: false };
}

function _readDirEntriesCached(dirPath, { withFileTypes = false, filterRegex = null } = {}) {
  const cacheKey = `${withFileTypes ? 'ft' : 'nm'}|${filterRegex ? filterRegex.source : ''}|${dirPath}`;
  const meta = _statFingerprint(dirPath, true);
  if (!meta || !meta.isDirectory) {
    _hostThemeDirEntriesCache.delete(cacheKey);
    return null;
  }
  const hit = _lruCacheGet(_hostThemeDirEntriesCache, cacheKey);
  if (hit && hit.fp === meta.fp) {
    _hostThemeCacheStats.dirHits += 1;
    return { meta, entries: hit.entries, cached: true };
  }
  _hostThemeCacheStats.dirMisses += 1;
  _hostThemeCacheStats.dirReads += 1;
  let entries;
  if (withFileTypes) {
    const raw = fs.readdirSync(dirPath, { withFileTypes: true });
    raw.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    entries = raw.map(d => ({ name: d.name, isDir: d.isDirectory() }));
  } else {
    entries = fs.readdirSync(dirPath);
    if (filterRegex) entries = entries.filter(name => filterRegex.test(name));
    entries.sort();
  }
  _lruCacheSet(_hostThemeDirEntriesCache, cacheKey, { fp: meta.fp, entries }, HOST_THEME_DIR_CACHE_MAX);
  return { meta, entries, cached: false };
}

function _cloneSeedBag(bag) {
  return bag && typeof bag === 'object' ? { ...bag } : bag;
}

function _cloneThemeConfigResult(res) {
  if (!res || typeof res !== 'object') return res;
  return {
    ...res,
    seedsDark: _cloneSeedBag(res.seedsDark),
    seedsLight: _cloneSeedBag(res.seedsLight)
  };
}

function _validatePluginScanEntry(entry) {
  if (!entry) return false;
  const rootMeta = _statFingerprint(entry.pluginsDir, true);
  const curRootFp = rootMeta && rootMeta.isDirectory ? rootMeta.fp : null;
  if (curRootFp !== entry.rootDirFp) return false;
  if (curRootFp === null) return true;
  for (const [dirPath, expectedFp] of entry.themeDirFps) {
    const m = _statFingerprint(dirPath, true);
    const curFp = m && m.isDirectory ? m.fp : null;
    if (curFp !== expectedFp) return false;
  }
  for (const [filePath, expectedFp] of entry.fileFps) {
    const m = _statFingerprint(filePath, true);
    const curFp = m && m.isFile ? m.fp : null;
    if (curFp !== expectedFp) return false;
  }
  return true;
}

function findPluginPresetThemeSeeds(userSettings, pluginsDir, plugins) {
  const wanted = new Map();
  for (const mode of ['dark', 'light']) {
    const preset = (mode === 'dark' ? userSettings.customThemeSeedsDark : userSettings.customThemeSeedsLight)?.preset;
    const key = typeof preset === 'string' && normalizePresetMatchKey(preset);
    if (key) wanted.set(mode, key);
  }
  const found = {};
  if (!wanted.size || !pluginsDir) return { found, scanKey: '', themeFilesSig: '' };

  const disabledPlugins = plugins && typeof plugins === 'object'
    ? Object.keys(plugins).filter(k => plugins[k]?.enabled === false).sort().join(',')
    : '';
  const scanKey = `${pluginsDir}|${wanted.get('dark') || ''}|${wanted.get('light') || ''}|${disabledPlugins}`;
  const cachedScan = _lruCacheGet(_hostThemePluginScanCache, scanKey);
  if (cachedScan && _validatePluginScanEntry(cachedScan)) {
    _hostThemeCacheStats.pluginScanHits += 1;
    return {
      found: {
        ...(cachedScan.found.dark ? { dark: { ...cachedScan.found.dark } } : {}),
        ...(cachedScan.found.light ? { light: { ...cachedScan.found.light } } : {})
      },
      scanKey,
      themeFilesSig: cachedScan.themeFilesSig
    };
  }
  _hostThemeCacheStats.pluginScanMisses += 1;

  const rootDirRead = _readDirEntriesCached(pluginsDir, { withFileTypes: true });
  if (!rootDirRead) {
    const missingSig = 'missing-plugins-dir';
    _lruCacheSet(_hostThemePluginScanCache, scanKey, {
      pluginsDir,
      rootDirFp: null,
      themeDirFps: new Map(),
      fileFps: new Map(),
      themeFilesSig: missingSig,
      found: {}
    }, HOST_THEME_SCAN_CACHE_MAX);
    return { found, scanKey, themeFilesSig: missingSig };
  }
  const pluginsOnDisk = rootDirRead.entries;
  const themeDirFps = new Map();
  const fileFps = new Map();
  const matchedFileFps = [];

  let directories = 0;
  let inspected = 0;
  let bytesLeft = 8 * 1024 * 1024;
  let abortedByLimit = false;
  for (const dir of pluginsOnDisk) {
    if (!dir.isDir || plugins?.[dir.name]?.enabled === false) continue;
    if (++directories > 128) break;
    const themeDir = path.join(pluginsDir, dir.name, 'themes');
    const dirRead = _readDirEntriesCached(themeDir, { withFileTypes: false, filterRegex: /\.jsonc?$/i });
    if (!dirRead) {
      themeDirFps.set(themeDir, null);
      continue;
    }
    themeDirFps.set(themeDir, dirRead.meta.fp);
    for (const name of dirRead.entries) {
      if (++inspected > 512) {
        abortedByLimit = true;
        break;
      }
      const file = path.join(themeDir, name);
      let fileRead;
      try {
        fileRead = _readJsoncFileCached(file, { useLstat: true, maxBytes: Math.min(64 * 1024, bytesLeft) });
      } catch {
        continue;
      }
      if (fileRead.meta) fileFps.set(file, fileRead.meta.isFile ? fileRead.meta.fp : null);
      if (!fileRead.ok) continue;
      bytesLeft -= fileRead.meta.size;
      const parsed = fileRead.parsed;
      if (!parsed || typeof parsed !== 'object') continue;
      const entries = Array.isArray(parsed.themes) ? [...parsed.themes, parsed] : [parsed];
      for (const theme of entries) {
        if (!theme || typeof theme !== 'object') continue;
        const kind = String(theme.mode || parsed.mode || '').trim().toLowerCase();
        const labels = [theme.id, theme.name, theme.label, theme.preset];
        const keys = labels.filter(v => typeof v === 'string').map(normalizePresetMatchKey).filter(Boolean);
        for (const [mode, key] of wanted) {
          if ((kind === 'light' || kind === 'dark') && kind !== mode) continue;
          const explicit = keys.includes(key);
          if (!explicit && (found[mode] || theme !== parsed || normalizePresetMatchKey(name) !== key)) continue;
          const seeds = extractSeedsFromPluginThemeObj(theme, mode);
          if (!Object.values(seeds).some(normalizeHostThemeSeedColor)) continue;
          found[mode] = seeds;
          matchedFileFps.push(`${mode}:${file}:${fileRead.meta.fp}`);
          if (explicit) wanted.delete(mode);
        }
        if (!wanted.size) break;
      }
      if (!wanted.size) break;
    }
    if (!wanted.size || abortedByLimit) break;
  }
  const themeFilesSig = matchedFileFps.join('|');
  _lruCacheSet(_hostThemePluginScanCache, scanKey, {
    pluginsDir,
    rootDirFp: rootDirRead.meta.fp,
    themeDirFps,
    fileFps,
    themeFilesSig,
    found: {
      ...(found.dark ? { dark: { ...found.dark } } : {}),
      ...(found.light ? { light: { ...found.light } } : {})
    }
  }, HOST_THEME_SCAN_CACHE_MAX);
  return { found, scanKey, themeFilesSig };
}

function buildNormalizedThemeSeedBag(rawUserSeeds, pluginSeeds) {
  const src = (rawUserSeeds && typeof rawUserSeeds === 'object') ? rawUserSeeds : {};
  const pickNorm = (...values) => {
    for (const value of values) {
      const color = normalizeHostThemeSeedColor(value);
      if (color) return color;
    }
    return null;
  };
  const pickBorder = (...values) => {
    for (const value of values) {
      const color = normalizeHostThemeSeedColor(value);
      if (!color) continue;
      const raw = value.trim();
      if (/^#(?:[\da-f]{4}|[\da-f]{8})$/i.test(raw)) return raw.toLowerCase();
      const alpha = raw.match(/(?:\/|^(?:rgba?|hsla?)\([^,]+,[^,]+,[^,]+,)\s*([+\d.]+%?)\s*\)$/i);
      const opacity = parseCssAlphaValue(alpha?.[1]);
      return opacity < 1 ? color + clampByteHex(opacity * 255) : color;
    }
    return null;
  };
  const fgOverride = pickNorm(src.foregroundOverride, pluginSeeds?.foregroundOverride);
  const fgBase = pickNorm(src.foreground, pluginSeeds?.foreground);
  return {
    preset: typeof src.preset === 'string' && src.preset.trim() ? src.preset.trim() : null,
    background: pickNorm(src.background, pluginSeeds?.background),
    foreground: fgOverride || fgBase || null,
    foregroundOverride: fgOverride,
    primary: pickNorm(src.primary, pluginSeeds?.primary),
    primaryForegroundOverride: pickNorm(src.primaryForegroundOverride, src.primaryForeground, pluginSeeds?.primaryForegroundOverride),
    card: pickNorm(src.card, src.cardStrong, pluginSeeds?.card),
    sidebar: pickNorm(src.sidebar, src.sidebarStrong, pluginSeeds?.sidebar),
    border: pickBorder(src.border, src.borderStrong, pluginSeeds?.border),
    cardBorder: pickBorder(src.cardBorder, src.cardBorderStrong, pluginSeeds?.cardBorder)
  };
}

function applyAppStorageBackgroundFallback(seedsDark, seedsLight, options = {}) {
  if (seedsDark.background && seedsLight.background) return { checked: false, storagePath: null, storageFp: null };
  const storagePath = getDefaultHostAppStoragePath(options);
  if (!storagePath) return { checked: true, storagePath: null, storageFp: null };
  try {
    const fileRead = _readJsoncFileCached(storagePath, { useLstat: false });
    const storageFp = fileRead.meta ? fileRead.meta.fp : null;
    if (!fileRead.ok || !fileRead.parsed) return { checked: true, storagePath, storageFp };
    const parsed = fileRead.parsed;
    const hubBg = normalizeHostThemeSeedColor(parsed?.hubSurfaceBackgroundColor);
    if (!hubBg) return { checked: true, storagePath, storageFp };
    const lum = computeSeedHexLuminance(hubBg);
    if (lum == null) return { checked: true, storagePath, storageFp };
    if (lum <= 0.5 && !seedsDark.background) {
      seedsDark.background = hubBg;
      seedsDark.backgroundSource = 'app_storage';
    } else if (lum > 0.5 && !seedsLight.background) {
      seedsLight.background = hubBg;
      seedsLight.backgroundSource = 'app_storage';
    }
    return { checked: true, storagePath, storageFp };
  } catch {
    return { checked: true, storagePath, storageFp: null };
  }
}

function normalizeHostConversationWidthValue(raw) {
  if (raw === 2 || raw === '2') return 'narrow';
  if (raw === 1 || raw === '1') return 'default';
  if (raw === 3 || raw === '3') return 'wide';
  if (raw === 4 || raw === '4') return 'full';
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CONVERSATION_WIDTH_NARROW' || s === 'NARROW') return 'narrow';
  if (s === 'CONVERSATION_WIDTH_WIDE' || s === 'WIDE') return 'wide';
  if (s === 'CONVERSATION_WIDTH_FULL' || s === 'FULL') return 'full';
  if (s === 'CONVERSATION_WIDTH_DEFAULT' || s === 'DEFAULT') return 'default';
  return 'default';
}

function _readHostThemeModeLight(options = {}) {
  const cfgPath = getHostConfigJsonPath(options);
  const pluginsDir = getHostPluginsDirPath(options);
  const storagePath = getDefaultHostAppStoragePath(options) || '';
  const cfgMeta = _statFingerprint(cfgPath, false);
  const curCfgFp = cfgMeta && cfgMeta.isFile ? cfgMeta.fp : null;
  const cacheKey = `${cfgPath}|${pluginsDir || ''}|${storagePath}`;
  const cachedCfg = _lruCacheGet(_hostThemeConfigCache, cacheKey);
  if (cachedCfg && cachedCfg.cfgFp === curCfgFp) {
    return cachedCfg.result.mode;
  }
  if (!curCfgFp) return 'auto';
  try {
    const fileRead = _readJsoncFileCached(cfgPath, { useLstat: false });
    const us = fileRead.parsed?.userSettings && typeof fileRead.parsed.userSettings === 'object'
      ? fileRead.parsed.userSettings
      : {};
    return normalizeHostThemeValue(us.themeMode).mode;
  } catch {
    return 'auto';
  }
}

function readHostThemeConfig(options = {}) {
  const cfgPath = getHostConfigJsonPath(options);
  const pluginsDir = getHostPluginsDirPath(options);
  const storagePath = getDefaultHostAppStoragePath(options) || '';
  const cacheKey = `${cfgPath}|${pluginsDir || ''}|${storagePath}`;
  try {
    const cfgMeta = _statFingerprint(cfgPath, false);
    const curCfgFp = cfgMeta && cfgMeta.isFile ? cfgMeta.fp : null;
    const cached = _lruCacheGet(_hostThemeConfigCache, cacheKey);
    if (cached && cached.cfgFp === curCfgFp) {
      let storageValid = true;
      if (cached.storageChecked && cached.storagePath) {
        const stMeta = _statFingerprint(cached.storagePath, false);
        storageValid = (stMeta && stMeta.isFile ? stMeta.fp : null) === cached.storageFp;
      }
      let pluginValid = true;
      if (storageValid && cached.pluginScanKey) {
        const scanEntry = _hostThemePluginScanCache.get(cached.pluginScanKey);
        pluginValid = Boolean(scanEntry && _validatePluginScanEntry(scanEntry));
      }
      if (storageValid && pluginValid) {
        _hostThemeCacheStats.configHits += 1;
        return _cloneThemeConfigResult(cached.result);
      }
    }
    _hostThemeCacheStats.configMisses += 1;

    if (!curCfgFp) {
      const seedsDark = buildNormalizedThemeSeedBag(null);
      const seedsLight = buildNormalizedThemeSeedBag(null);
      const fb = applyAppStorageBackgroundFallback(seedsDark, seedsLight, options);
      const result = {
        ok: true,
        exists: false,
        configPath: cfgPath,
        mode: 'auto',
        rawThemeMode: 'THEME_MODE_INHERIT',
        conversationWidth: 'default',
        rawConversationWidth: null,
        hasExplicitConversationWidth: false,
        accentDark: null,
        accentLight: null,
        seedsDark,
        seedsLight,
        themeFilesSig: `missing|${fb.storageFp || ''}`
      };
      _lruCacheSet(_hostThemeConfigCache, cacheKey, {
        cfgFp: null,
        storageChecked: fb.checked,
        storagePath: fb.storagePath,
        storageFp: fb.storageFp,
        pluginScanKey: '',
        result
      }, HOST_THEME_CONFIG_CACHE_MAX);
      return _cloneThemeConfigResult(result);
    }
    const cfgRead = _readJsoncFileCached(cfgPath, { useLstat: false });
    const parsed = (cfgRead.ok && cfgRead.parsed && typeof cfgRead.parsed === 'object') ? cfgRead.parsed : {};
    const us = parsed.userSettings && typeof parsed.userSettings === 'object' ? parsed.userSettings : {};
    const norm = normalizeHostThemeValue(us.themeMode);
    const conversationWidth = normalizeHostConversationWidthValue(us.conversationWidth);
    const pluginRes = findPluginPresetThemeSeeds(us, pluginsDir, parsed.plugins);
    const pluginSeeds = pluginRes.found;
    const seedsDark = buildNormalizedThemeSeedBag(us.customThemeSeedsDark, pluginSeeds.dark);
    const seedsLight = buildNormalizedThemeSeedBag(us.customThemeSeedsLight, pluginSeeds.light);
    const fb = applyAppStorageBackgroundFallback(seedsDark, seedsLight, options);
    const rawDarkPrimary = typeof us.customThemeSeedsDark?.primary === 'string' && us.customThemeSeedsDark.primary.trim()
      ? us.customThemeSeedsDark.primary
      : (seedsDark.primary || null);
    const rawLightPrimary = typeof us.customThemeSeedsLight?.primary === 'string' && us.customThemeSeedsLight.primary.trim()
      ? us.customThemeSeedsLight.primary
      : (seedsLight.primary || null);
    const result = {
      ok: true,
      exists: true,
      configPath: cfgPath,
      mode: norm.mode,
      rawThemeMode: typeof us.themeMode === 'string' ? us.themeMode : norm.enumName,
      conversationWidth,
      rawConversationWidth: us.conversationWidth ?? null,
      hasExplicitConversationWidth: us.conversationWidth != null,
      accentDark: rawDarkPrimary,
      accentLight: rawLightPrimary,
      seedsDark,
      seedsLight,
      themeFilesSig: `${curCfgFp}|${pluginRes.themeFilesSig}|${fb.storageFp || ''}`
    };
    _lruCacheSet(_hostThemeConfigCache, cacheKey, {
      cfgFp: curCfgFp,
      storageChecked: fb.checked,
      storagePath: fb.storagePath,
      storageFp: fb.storageFp,
      pluginScanKey: pluginRes.scanKey,
      result
    }, HOST_THEME_CONFIG_CACHE_MAX);
    return _cloneThemeConfigResult(result);
  } catch (err) {
    return {
      ok: false,
      exists: fs.existsSync(cfgPath),
      configPath: cfgPath,
      mode: 'auto',
      rawThemeMode: null,
      conversationWidth: 'default',
      rawConversationWidth: null,
      hasExplicitConversationWidth: false,
      accentDark: null,
      accentLight: null,
      seedsDark: null,
      seedsLight: null,
      error: err?.message || '读取宿主主题配置失败'
    };
  }
}

async function _statFingerprintAsync(targetPath, useLstat = true) {
  if (!targetPath) return null;
  const fn = useLstat ? fs.promises.lstat : fs.promises.stat;
  try {
    const st = await fn(targetPath, { bigint: true });
    return {
      isFile: st.isFile(),
      isDirectory: st.isDirectory(),
      size: Number(st.size),
      fp: `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    try {
      const st = await fn(targetPath);
      return {
        isFile: st.isFile(),
        isDirectory: st.isDirectory(),
        size: Number(st.size),
        fp: `${st.ino || 0}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`
      };
    } catch {
      return null;
    }
  }
}

async function _readJsoncFileCachedAsync(filePath, { useLstat = true, maxBytes = Infinity } = {}) {
  const meta = await _statFingerprintAsync(filePath, useLstat);
  if (!meta || !meta.isFile) {
    _hostThemeJsoncFileCache.delete(filePath);
    return { ok: false, exists: Boolean(meta), meta, parsed: null };
  }
  if (meta.size > maxBytes) {
    return { ok: false, exists: true, oversized: true, meta, parsed: null };
  }
  const hit = _lruCacheGet(_hostThemeJsoncFileCache, filePath);
  if (hit && hit.fp === meta.fp) {
    _hostThemeCacheStats.fileHits += 1;
    return { ok: true, exists: true, meta, parsed: _cloneJsonValue(hit.parsed), cached: true };
  }
  _hostThemeCacheStats.fileMisses += 1;
  _hostThemeCacheStats.fileReads += 1;
  const raw = await fs.promises.readFile(filePath, 'utf8');
  const parsed = parseJsoncSafe(raw);
  _lruCacheSet(_hostThemeJsoncFileCache, filePath, { fp: meta.fp, size: meta.size, parsed }, HOST_THEME_FILE_CACHE_MAX);
  return { ok: true, exists: true, meta, parsed: _cloneJsonValue(parsed), cached: false };
}

async function _readDirEntriesCachedAsync(dirPath, { withFileTypes = false, filterRegex = null } = {}) {
  const cacheKey = `${withFileTypes ? 'ft' : 'nm'}|${filterRegex ? filterRegex.source : ''}|${dirPath}`;
  const meta = await _statFingerprintAsync(dirPath, true);
  if (!meta || !meta.isDirectory) {
    _hostThemeDirEntriesCache.delete(cacheKey);
    return null;
  }
  const hit = _lruCacheGet(_hostThemeDirEntriesCache, cacheKey);
  if (hit && hit.fp === meta.fp) {
    _hostThemeCacheStats.dirHits += 1;
    return { meta, entries: hit.entries, cached: true };
  }
  _hostThemeCacheStats.dirMisses += 1;
  _hostThemeCacheStats.dirReads += 1;
  let entries;
  if (withFileTypes) {
    const raw = await fs.promises.readdir(dirPath, { withFileTypes: true });
    raw.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    entries = raw.map(d => ({ name: d.name, isDir: d.isDirectory() }));
  } else {
    entries = await fs.promises.readdir(dirPath);
    if (filterRegex) entries = entries.filter(name => filterRegex.test(name));
    entries.sort();
  }
  _lruCacheSet(_hostThemeDirEntriesCache, cacheKey, { fp: meta.fp, entries }, HOST_THEME_DIR_CACHE_MAX);
  return { meta, entries, cached: false };
}

async function _validatePluginScanEntryAsync(entry) {
  if (!entry) return false;
  const rootMeta = await _statFingerprintAsync(entry.pluginsDir, true);
  const curRootFp = rootMeta && rootMeta.isDirectory ? rootMeta.fp : null;
  if (curRootFp !== entry.rootDirFp) return false;
  if (curRootFp === null) return true;
  for (const [dirPath, expectedFp] of entry.themeDirFps) {
    const m = await _statFingerprintAsync(dirPath, true);
    const curFp = m && m.isDirectory ? m.fp : null;
    if (curFp !== expectedFp) return false;
  }
  for (const [filePath, expectedFp] of entry.fileFps) {
    const m = await _statFingerprintAsync(filePath, true);
    const curFp = m && m.isFile ? m.fp : null;
    if (curFp !== expectedFp) return false;
  }
  return true;
}

async function findPluginPresetThemeSeedsAsync(userSettings, pluginsDir, plugins) {
  const wanted = new Map();
  for (const mode of ['dark', 'light']) {
    const preset = (mode === 'dark' ? userSettings.customThemeSeedsDark : userSettings.customThemeSeedsLight)?.preset;
    const key = typeof preset === 'string' && normalizePresetMatchKey(preset);
    if (key) wanted.set(mode, key);
  }
  const found = {};
  if (!wanted.size || !pluginsDir) return { found, scanKey: '', themeFilesSig: '' };

  const disabledPlugins = plugins && typeof plugins === 'object'
    ? Object.keys(plugins).filter(k => plugins[k]?.enabled === false).sort().join(',')
    : '';
  const scanKey = `${pluginsDir}|${wanted.get('dark') || ''}|${wanted.get('light') || ''}|${disabledPlugins}`;
  const cachedScan = _lruCacheGet(_hostThemePluginScanCache, scanKey);
  if (cachedScan && await _validatePluginScanEntryAsync(cachedScan)) {
    _hostThemeCacheStats.pluginScanHits += 1;
    return {
      found: {
        ...(cachedScan.found.dark ? { dark: { ...cachedScan.found.dark } } : {}),
        ...(cachedScan.found.light ? { light: { ...cachedScan.found.light } } : {})
      },
      scanKey,
      themeFilesSig: cachedScan.themeFilesSig
    };
  }
  _hostThemeCacheStats.pluginScanMisses += 1;

  const rootDirRead = await _readDirEntriesCachedAsync(pluginsDir, { withFileTypes: true });
  if (!rootDirRead) {
    const missingSig = 'missing-plugins-dir';
    _lruCacheSet(_hostThemePluginScanCache, scanKey, {
      pluginsDir,
      rootDirFp: null,
      themeDirFps: new Map(),
      fileFps: new Map(),
      themeFilesSig: missingSig,
      found: {}
    }, HOST_THEME_SCAN_CACHE_MAX);
    return { found, scanKey, themeFilesSig: missingSig };
  }
  const pluginsOnDisk = rootDirRead.entries;
  const themeDirFps = new Map();
  const fileFps = new Map();
  const matchedFileFps = [];
  let directories = 0;
  let inspected = 0;
  let bytesLeft = 8 * 1024 * 1024;
  let abortedByLimit = false;
  for (const dir of pluginsOnDisk) {
    if (!dir.isDir || plugins?.[dir.name]?.enabled === false) continue;
    if (++directories > 128) break;
    const themeDir = path.join(pluginsDir, dir.name, 'themes');
    const dirRead = await _readDirEntriesCachedAsync(themeDir, { withFileTypes: false, filterRegex: /\.jsonc?$/i });
    if (!dirRead) {
      themeDirFps.set(themeDir, null);
      continue;
    }
    themeDirFps.set(themeDir, dirRead.meta.fp);
    for (const name of dirRead.entries) {
      if (++inspected > 512) {
        abortedByLimit = true;
        break;
      }
      const file = path.join(themeDir, name);
      let fileRead;
      try {
        fileRead = await _readJsoncFileCachedAsync(file, { useLstat: true, maxBytes: Math.min(64 * 1024, bytesLeft) });
      } catch {
        continue;
      }
      if (fileRead.meta) fileFps.set(file, fileRead.meta.isFile ? fileRead.meta.fp : null);
      if (!fileRead.ok) continue;
      bytesLeft -= fileRead.meta.size;
      const parsed = fileRead.parsed;
      if (!parsed || typeof parsed !== 'object') continue;
      const entries = Array.isArray(parsed.themes) ? [...parsed.themes, parsed] : [parsed];
      for (const theme of entries) {
        if (!theme || typeof theme !== 'object') continue;
        const kind = String(theme.mode || parsed.mode || '').trim().toLowerCase();
        const labels = [theme.id, theme.name, theme.label, theme.preset];
        const keys = labels.filter(v => typeof v === 'string').map(normalizePresetMatchKey).filter(Boolean);
        for (const [mode, key] of wanted) {
          if ((kind === 'light' || kind === 'dark') && kind !== mode) continue;
          const explicit = keys.includes(key);
          if (!explicit && (found[mode] || theme !== parsed || normalizePresetMatchKey(name) !== key)) continue;
          const seeds = extractSeedsFromPluginThemeObj(theme, mode);
          if (!Object.values(seeds).some(normalizeHostThemeSeedColor)) continue;
          found[mode] = seeds;
          matchedFileFps.push(`${mode}:${file}:${fileRead.meta.fp}`);
          if (explicit) wanted.delete(mode);
        }
        if (!wanted.size) break;
      }
      if (!wanted.size) break;
    }
    if (!wanted.size || abortedByLimit) break;
  }
  const themeFilesSig = matchedFileFps.join('|');
  _lruCacheSet(_hostThemePluginScanCache, scanKey, {
    pluginsDir,
    rootDirFp: rootDirRead.meta.fp,
    themeDirFps,
    fileFps,
    themeFilesSig,
    found: {
      ...(found.dark ? { dark: { ...found.dark } } : {}),
      ...(found.light ? { light: { ...found.light } } : {})
    }
  }, HOST_THEME_SCAN_CACHE_MAX);
  return { found, scanKey, themeFilesSig };
}

async function applyAppStorageBackgroundFallbackAsync(seedsDark, seedsLight, options = {}) {
  if (seedsDark.background && seedsLight.background) return { checked: false, storagePath: null, storageFp: null };
  const storagePath = getDefaultHostAppStoragePath(options);
  if (!storagePath) return { checked: true, storagePath: null, storageFp: null };
  try {
    const fileRead = await _readJsoncFileCachedAsync(storagePath, { useLstat: false });
    const storageFp = fileRead.meta ? fileRead.meta.fp : null;
    if (!fileRead.ok || !fileRead.parsed) return { checked: true, storagePath, storageFp };
    const parsed = fileRead.parsed;
    const hubBg = normalizeHostThemeSeedColor(parsed?.hubSurfaceBackgroundColor);
    if (!hubBg) return { checked: true, storagePath, storageFp };
    const lum = computeSeedHexLuminance(hubBg);
    if (lum == null) return { checked: true, storagePath, storageFp };
    if (lum <= 0.5 && !seedsDark.background) {
      seedsDark.background = hubBg;
      seedsDark.backgroundSource = 'app_storage';
    } else if (lum > 0.5 && !seedsLight.background) {
      seedsLight.background = hubBg;
      seedsLight.backgroundSource = 'app_storage';
    }
    return { checked: true, storagePath, storageFp };
  } catch {
    return { checked: true, storagePath, storageFp: null };
  }
}

async function readHostThemeConfigAsync(options = {}) {
  const cfgPath = getHostConfigJsonPath(options);
  const pluginsDir = getHostPluginsDirPath(options);
  const storagePath = getDefaultHostAppStoragePath(options) || '';
  const cacheKey = `${cfgPath}|${pluginsDir || ''}|${storagePath}`;
  let curCfgFp = null;
  try {
    const cfgMeta = await _statFingerprintAsync(cfgPath, false);
    curCfgFp = cfgMeta && cfgMeta.isFile ? cfgMeta.fp : null;
    const cached = _lruCacheGet(_hostThemeConfigCache, cacheKey);
    if (cached && cached.cfgFp === curCfgFp) {
      let storageValid = true;
      if (cached.storageChecked && cached.storagePath) {
        const stMeta = await _statFingerprintAsync(cached.storagePath, false);
        storageValid = (stMeta && stMeta.isFile ? stMeta.fp : null) === cached.storageFp;
      }
      let pluginValid = true;
      if (storageValid && cached.pluginScanKey) {
        const scanEntry = _hostThemePluginScanCache.get(cached.pluginScanKey);
        pluginValid = Boolean(scanEntry && await _validatePluginScanEntryAsync(scanEntry));
      }
      if (storageValid && pluginValid) {
        _hostThemeCacheStats.configHits += 1;
        return _cloneThemeConfigResult(cached.result);
      }
    }
    _hostThemeCacheStats.configMisses += 1;

    if (!curCfgFp) {
      const seedsDark = buildNormalizedThemeSeedBag(null);
      const seedsLight = buildNormalizedThemeSeedBag(null);
      const fb = await applyAppStorageBackgroundFallbackAsync(seedsDark, seedsLight, options);
      const result = {
        ok: true,
        exists: false,
        configPath: cfgPath,
        mode: 'auto',
        rawThemeMode: 'THEME_MODE_INHERIT',
        conversationWidth: 'default',
        rawConversationWidth: null,
        hasExplicitConversationWidth: false,
        accentDark: null,
        accentLight: null,
        seedsDark,
        seedsLight,
        themeFilesSig: `missing|${fb.storageFp || ''}`
      };
      _lruCacheSet(_hostThemeConfigCache, cacheKey, {
        cfgFp: null,
        storageChecked: fb.checked,
        storagePath: fb.storagePath,
        storageFp: fb.storageFp,
        pluginScanKey: '',
        result
      }, HOST_THEME_CONFIG_CACHE_MAX);
      return _cloneThemeConfigResult(result);
    }
    const cfgRead = await _readJsoncFileCachedAsync(cfgPath, { useLstat: false });
    const parsed = (cfgRead.ok && cfgRead.parsed && typeof cfgRead.parsed === 'object') ? cfgRead.parsed : {};
    const us = parsed.userSettings && typeof parsed.userSettings === 'object' ? parsed.userSettings : {};
    const norm = normalizeHostThemeValue(us.themeMode);
    const conversationWidth = normalizeHostConversationWidthValue(us.conversationWidth);
    const pluginRes = await findPluginPresetThemeSeedsAsync(us, pluginsDir, parsed.plugins);
    const pluginSeeds = pluginRes.found;
    const seedsDark = buildNormalizedThemeSeedBag(us.customThemeSeedsDark, pluginSeeds.dark);
    const seedsLight = buildNormalizedThemeSeedBag(us.customThemeSeedsLight, pluginSeeds.light);
    const fb = await applyAppStorageBackgroundFallbackAsync(seedsDark, seedsLight, options);
    const rawDarkPrimary = typeof us.customThemeSeedsDark?.primary === 'string' && us.customThemeSeedsDark.primary.trim()
      ? us.customThemeSeedsDark.primary
      : (seedsDark.primary || null);
    const rawLightPrimary = typeof us.customThemeSeedsLight?.primary === 'string' && us.customThemeSeedsLight.primary.trim()
      ? us.customThemeSeedsLight.primary
      : (seedsLight.primary || null);
    const result = {
      ok: true,
      exists: true,
      configPath: cfgPath,
      mode: norm.mode,
      rawThemeMode: typeof us.themeMode === 'string' ? us.themeMode : norm.enumName,
      conversationWidth,
      rawConversationWidth: us.conversationWidth ?? null,
      hasExplicitConversationWidth: us.conversationWidth != null,
      accentDark: rawDarkPrimary,
      accentLight: rawLightPrimary,
      seedsDark,
      seedsLight,
      themeFilesSig: `${curCfgFp}|${pluginRes.themeFilesSig}|${fb.storageFp || ''}`
    };
    _lruCacheSet(_hostThemeConfigCache, cacheKey, {
      cfgFp: curCfgFp,
      storageChecked: fb.checked,
      storagePath: fb.storagePath,
      storageFp: fb.storageFp,
      pluginScanKey: pluginRes.scanKey,
      result
    }, HOST_THEME_CONFIG_CACHE_MAX);
    return _cloneThemeConfigResult(result);
  } catch (err) {
    return {
      ok: false,
      exists: Boolean(curCfgFp || fs.existsSync(cfgPath)),
      configPath: cfgPath,
      mode: 'auto',
      rawThemeMode: null,
      conversationWidth: 'default',
      rawConversationWidth: null,
      hasExplicitConversationWidth: false,
      accentDark: null,
      accentLight: null,
      seedsDark: null,
      seedsLight: null,
      error: err?.message || '读取宿主主题配置失败'
    };
  }
}

const _hostThemeWriteLanes = new Map();

async function _writeHostThemeModeDirect(spec, options = {}) {
  const previousMode = _readHostThemeModeLight(options);
  const callRpc = async (body) => {
    if (typeof options._callRpc === 'function') {
      return await options._callRpc('JetboxWriteState', body);
    }
    const api = await connect({
      ...(options.origin ? { origin: options.origin } : {}),
      ...(options.port ? { port: options.port } : {})
    });
    return await api.call('JetboxWriteState', body);
  };

  let rpcErr = null;
  let rpcRes = null;
  try {
    rpcRes = await callRpc({
      userConfig: {
        userSettings: {
          themeMode: spec.enumName
        }
      }
    });
  } catch (e1) {
    try {
      rpcRes = await callRpc({
        userConfig: {
          userSettings: {
            themeMode: spec.enumCode
          }
        }
      });
    } catch (e2) {
      rpcErr = e2 || e1;
    }
  }
  if (rpcErr) {
    return {
      ok: false,
      reason: 'host_theme_rpc_failed',
      mode: previousMode,
      previousMode,
      targetMode: spec.mode,
      error: rpcErr?.message || '同步宿主主题失败'
    };
  }
  const after = await readHostThemeConfigAsync(options);
  return {
    ok: true,
    mode: after.ok && after.exists ? after.mode : spec.mode,
    targetMode: spec.mode,
    enumName: spec.enumName,
    previousMode,
    verifiedOnDisk: Boolean(after.ok && after.exists && after.mode === spec.mode),
    accentDark: after.accentDark || null,
    accentLight: after.accentLight || null,
    seedsDark: after.seedsDark || null,
    seedsLight: after.seedsLight || null,
    themeFilesSig: after.themeFilesSig || null,
    rpcResult: rpcRes || {}
  };
}

async function writeHostThemeMode(targetMode, options = {}) {
  const key = String(targetMode || '').trim().toLowerCase();
  const spec = HOST_THEME_ENUM_MAP[key];
  if (!spec) {
    return { ok: false, reason: 'invalid_theme_mode', error: `不支持的主题模式: ${targetMode}` };
  }
  const rawLaneKey = String(options.origin || options.port || options.configPath || 'default').trim();
  const laneKey = rawLaneKey.replace(/\/+$/, '') || 'default';
  let lane = _hostThemeWriteLanes.get(laneKey);
  if (!lane) {
    lane = { inFlight: null, activeMode: null, pending: null };
    _hostThemeWriteLanes.set(laneKey, lane);
  }

  if (lane.inFlight) {
    if (lane.activeMode === spec.mode && !lane.pending) {
      return await lane.inFlight;
    }
    if (lane.pending && lane.pending.spec.mode === spec.mode) {
      return await new Promise((resolve, reject) => {
        lane.pending.resolvers.push(resolve);
        lane.pending.rejecters.push(reject);
      });
    }
    if (lane.pending) {
      const prev = lane.pending;
      lane.pending = null;
      for (const resolvePrev of prev.resolvers) {
        try {
          resolvePrev({ ok: true, stale: true, coalesced: true, mode: prev.spec.mode, targetMode: prev.spec.mode });
        } catch { }
      }
    }
    if (lane.activeMode === spec.mode) {
      return await lane.inFlight;
    }
    return await new Promise((resolve, reject) => {
      lane.pending = { spec, options, resolvers: [resolve], rejecters: [reject] };
    });
  }

  const runDirect = async (curSpec, curOpts) => {
    lane.activeMode = curSpec.mode;
    const p = _writeHostThemeModeDirect(curSpec, curOpts);
    lane.inFlight = p;
    let res = null;
    let firstErr = null;
    let hasFirstErr = false;
    try {
      res = await p;
    } catch (err) {
      firstErr = err;
      hasFirstErr = true;
    } finally {
      if (lane.inFlight === p) {
        lane.inFlight = null;
        lane.activeMode = null;
      }
    }
    try {
      while (lane.pending) {
        const next = lane.pending;
        lane.pending = null;
        if (res?.ok && next.spec.mode === curSpec.mode) {
          for (const r of next.resolvers) { try { r({ ...res, idempotent: true }); } catch { } }
          continue;
        }
        lane.activeMode = next.spec.mode;
        const nextPromise = _writeHostThemeModeDirect(next.spec, next.options);
        lane.inFlight = nextPromise;
        let nextRes = null;
        let nextErr = null;
        let hasNextErr = false;
        try {
          nextRes = await nextPromise;
        } catch (err) {
          nextErr = err;
          hasNextErr = true;
        } finally {
          if (lane.inFlight === nextPromise) {
            lane.inFlight = null;
            lane.activeMode = null;
          }
        }
        if (hasNextErr) {
          for (const rej of (next.rejecters || [])) { try { rej(nextErr); } catch { } }
          res = null;
          curSpec = next.spec;
        } else {
          res = nextRes;
          curSpec = next.spec;
          for (const r of next.resolvers) { try { r(nextRes); } catch { } }
        }
      }
    } finally {
      if (!lane.inFlight && !lane.pending) {
        _hostThemeWriteLanes.delete(laneKey);
      }
    }
    if (hasFirstErr) throw firstErr;
    return res;
  };

  return await runDirect(spec, options);
}

module.exports = {
  request,
  fetchJsonList,
  DEFAULT_MAX_HTTP_RESPONSE_BYTES,
  DEFAULT_ORIGIN_PROBE_TIMEOUT_MS,
  MAX_CDP_WS_HANDSHAKE_BYTES,
  MAX_CDP_WS_FRAME_BYTES,
  connect,
  connectOrigin,
  _readJsoncFileCached,
  _readJsoncFileCachedAsync,
  createReadHotPathCache,
  loadHostAuthBootstrap,
  resolveOriginCsrfToken,
  resolveAuthBootstrapForOrigin,
  resolveDaemonHubForOrigin,
  resolveCapturedCsrfForOrigin,
  discoverLiveDaemonHubs,
  isSameLoopbackEndpoint,
  normalizeLoopbackOrigin,
  READ_ONLY_LS_METHODS,
  parseExplicitPort,
  getAppDataDir,
  getDevToolsActivePort,
  getCandidateCdpPorts,
  discoverAntigravityCdp,
  connectCdpWebSocket,
  createCdpClient,
  HANS_CANDIDATE_PORTS,
  HOST_THEME_ENUM_MAP,
  normalizeHostThemeValue,
  stripJsoncToStrictJson,
  parseJsoncSafe,
  normalizeHostThemeSeedColor,
  readHostThemeConfig,
  readHostThemeConfigAsync,
  getHostThemeCacheStats,
  resetHostThemeCacheForTest,
  normalizeHostConversationWidthValue,
  writeHostThemeMode
};
