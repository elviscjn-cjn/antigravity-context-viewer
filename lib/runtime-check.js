'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { getStateDir } = require('./asar-engine');
const { discoverAntigravityCdp, createCdpClient, parseExplicitPort } = require('./local-api');

const DEFAULT_PROBE_TIMEOUT_MS = 3000;
const MIN_PROBE_TIMEOUT_MS = 300;
const MAX_PROBE_TIMEOUT_MS = 15000;
const MAX_RUNTIME_PROBE_CACHE_ENTRIES = 64;
const DEFAULT_RUNTIME_CACHE_TTL_MS = 30000;
const MAX_RUNTIME_CACHE_TTL_MS = 300000;

const _runtimeProbeCache = new Map();
const _runtimeProbeStats = {
  hits: 0,
  misses: 0,
  timeouts: 0,
  expirations: 0,
  evictions: 0
};

function clampTimeoutMs(value, fallbackMs = DEFAULT_PROBE_TIMEOUT_MS) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallbackMs;
  return Math.max(MIN_PROBE_TIMEOUT_MS, Math.min(MAX_PROBE_TIMEOUT_MS, Math.floor(n)));
}

function resolveCacheTtlMs(options = {}) {
  const raw = options.cacheTtlMs !== undefined ? options.cacheTtlMs : options.ttlMs;
  if (raw === undefined || raw === null) return DEFAULT_RUNTIME_CACHE_TTL_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_RUNTIME_CACHE_TTL_MS;
  return Math.min(MAX_RUNTIME_CACHE_TTL_MS, Math.floor(n));
}

function resolveNowMs(options = {}) {
  if (typeof options.now === 'function') {
    const val = Number(options.now());
    if (Number.isFinite(val)) return val;
  }
  return Date.now();
}

function buildRuntimeEnvSignature(envObj = process.env) {
  if (!envObj || typeof envObj !== 'object') return '';
  const pathEnv = String(envObj.PATH || envObj.Path || '');
  const pathExt = String(envObj.PATHEXT || envObj.PathExt || '');
  const virtualEnv = String(envObj.VIRTUAL_ENV || '');
  const condaPrefix = String(envObj.CONDA_PREFIX || '');
  const pythonHome = String(envObj.PYTHONHOME || '');
  return `${pathEnv}\u0001${pathExt}\u0001${virtualEnv}\u0001${condaPrefix}\u0001${pythonHome}`;
}

function cloneProbeResult(entry, cachedFlag) {
  if (!entry || typeof entry !== 'object') return entry;
  return {
    ...entry,
    ...(Array.isArray(entry.args) ? { args: [...entry.args] } : {}),
    ...(entry.parsed && typeof entry.parsed === 'object' ? { parsed: { ...entry.parsed } } : {}),
    cached: Boolean(cachedFlag)
  };
}

function getValidBoundedProbeCache(key, nowMs, ttlMs) {
  if (!_runtimeProbeCache.has(key)) return null;
  const record = _runtimeProbeCache.get(key);
  if (!record || typeof record !== 'object') {
    _runtimeProbeCache.delete(key);
    return null;
  }
  const effectiveExpiresAt = Math.min(record.expiresAtMs, record.cachedAtMs + ttlMs);
  if (ttlMs <= 0 || nowMs >= effectiveExpiresAt) {
    _runtimeProbeCache.delete(key);
    _runtimeProbeStats.expirations += 1;
    return null;
  }
  // 命中时刷新 LRU 位置
  _runtimeProbeCache.delete(key);
  _runtimeProbeCache.set(key, record);
  return record.value;
}

function setBoundedProbeCache(key, value, nowMs = Date.now(), ttlMs = DEFAULT_RUNTIME_CACHE_TTL_MS) {
  if (ttlMs <= 0) return;
  if (_runtimeProbeCache.has(key)) {
    _runtimeProbeCache.delete(key);
  } else if (_runtimeProbeCache.size >= MAX_RUNTIME_PROBE_CACHE_ENTRIES) {
    const oldest = _runtimeProbeCache.keys().next().value;
    if (oldest !== undefined) {
      _runtimeProbeCache.delete(oldest);
      _runtimeProbeStats.evictions += 1;
    }
  }
  _runtimeProbeCache.set(key, {
    value: cloneProbeResult(value, false),
    cachedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs
  });
}

function clearRuntimeProbeCache({ resetStats = false } = {}) {
  _runtimeProbeCache.clear();
  if (resetStats) {
    _runtimeProbeStats.hits = 0;
    _runtimeProbeStats.misses = 0;
    _runtimeProbeStats.timeouts = 0;
    _runtimeProbeStats.expirations = 0;
    _runtimeProbeStats.evictions = 0;
  }
}

function clearRuntimeCheckCacheForTest({ resetStats = true } = {}) {
  clearRuntimeProbeCache({ resetStats });
}

function getRuntimeProbeCacheStats() {
  return {
    ..._runtimeProbeStats,
    size: _runtimeProbeCache.size,
    maxEntries: MAX_RUNTIME_PROBE_CACHE_ENTRIES,
    defaultTtlMs: DEFAULT_RUNTIME_CACHE_TTL_MS
  };
}

function getRuntimeCheckCacheStats() {
  return getRuntimeProbeCacheStats();
}

function parseVersionTuple(rawText) {
  const m = String(rawText || '').trim().match(/(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3] || 0)
  };
}

function isSupportedNodeVersionTuple(parsed, minMajor = 22, minMinor = 4) {
  if (!parsed) return false;
  if (parsed.major > minMajor) return true;
  if (parsed.major < minMajor) return false;
  return parsed.minor >= minMinor;
}

/**
 * 执行带 windowsHide: true 与超时保护的系统运行时版本探测，并建立短 TTL（默认 30000ms）有界记忆化缓存。
 */
function probeRuntimeCommandVersion(command, args = ['--version'], options = {}) {
  const cmd = String(command || '').trim();
  const argList = Array.isArray(args) ? args.map((a) => String(a)) : ['--version'];
  const platform = options.platform || process.platform;
  const envObj = options.env || process.env;
  const envSig = buildRuntimeEnvSignature(envObj);
  const timeoutMs = clampTimeoutMs(options.timeoutMs, DEFAULT_PROBE_TIMEOUT_MS);
  const ttlMs = resolveCacheTtlMs(options);
  const nowMs = resolveNowMs(options);
  const bypassCache = options.bypassCache === true;
  const spawnSyncFn = typeof options._spawnSync === 'function' ? options._spawnSync : spawnSync;
  const cacheKey = `${platform}|${cmd}|${argList.join('\u0000')}|${envSig}`;

  if (!cmd) {
    return {
      ok: false,
      command: '',
      args: argList,
      version: null,
      parsed: null,
      output: '',
      timedOut: false,
      cached: false,
      error: 'empty_command'
    };
  }

  if (!bypassCache) {
    const cached = getValidBoundedProbeCache(cacheKey, nowMs, ttlMs);
    if (cached) {
      _runtimeProbeStats.hits += 1;
      return cloneProbeResult(cached, true);
    }
  }

  _runtimeProbeStats.misses += 1;
  let res = null;
  try {
    res = spawnSyncFn(cmd, argList, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: envObj
    });
  } catch (err) {
    const timedOut = Boolean(err && err.code === 'ETIMEDOUT');
    if (timedOut) _runtimeProbeStats.timeouts += 1;
    const failed = {
      ok: false,
      command: cmd,
      args: argList,
      version: null,
      parsed: null,
      output: '',
      timedOut,
      cached: false,
      error: err?.message || String(err)
    };
    if (!bypassCache && !timedOut && options.cacheFailures !== false) {
      setBoundedProbeCache(cacheKey, failed, nowMs, ttlMs);
    }
    return cloneProbeResult(failed, false);
  }

  const timedOut = Boolean(res && res.error && res.error.code === 'ETIMEDOUT');
  if (timedOut) _runtimeProbeStats.timeouts += 1;
  const rawOut = `${String(res?.stdout || '')}\n${String(res?.stderr || '')}`.trim();
  const parsed = parseVersionTuple(rawOut);
  const ok = Boolean(res && !res.error && res.status === 0 && parsed);
  const version = parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : null;

  const entry = {
    ok,
    command: cmd,
    args: argList,
    version,
    parsed,
    output: rawOut,
    timedOut,
    cached: false,
    error: ok ? null : (timedOut ? 'timeout' : String(res?.error?.message || res?.stderr || `exit_${res?.status ?? 'unknown'}`).trim())
  };

  if (!bypassCache && !timedOut && (ok || options.cacheFailures !== false)) {
    setBoundedProbeCache(cacheKey, entry, nowMs, ttlMs);
  }
  return cloneProbeResult(entry, false);
}

/**
 * 检测可用 Node.js 运行时版本。
 * 在独立 Node 进程且未指定自定义可执行路径时直接复用 process.version，避免重复创建子进程。
 */
function detectNodeRuntimeVersion(options = {}) {
  const isElectron = options._isElectron !== undefined
    ? Boolean(options._isElectron)
    : Boolean(process.versions && process.versions.electron);
  const customExe = typeof options.executable === 'string' && options.executable.trim()
    ? options.executable.trim()
    : '';

  if (!customExe && !isElectron && options.forceSubprocess !== true && process.version) {
    const parsed = parseVersionTuple(process.version);
    const version = parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : null;
    return {
      ok: Boolean(parsed),
      executable: process.execPath,
      version,
      parsed,
      supported: isSupportedNodeVersionTuple(parsed),
      source: 'process',
      cached: true,
      timedOut: false,
      error: null
    };
  }

  const targetExe = customExe || (options.platform === 'win32' ? 'node.exe' : 'node');
  const probed = probeRuntimeCommandVersion(targetExe, ['-v'], options);
  return {
    ok: probed.ok,
    executable: targetExe,
    version: probed.version,
    parsed: probed.parsed,
    supported: probed.ok && isSupportedNodeVersionTuple(probed.parsed),
    source: 'subprocess',
    cached: probed.cached,
    timedOut: probed.timedOut,
    error: probed.error
  };
}

/**
 * 检测可用 Python 3 运行时版本，所有子进程调用显式携带 windowsHide: true 与超时保护，并按短 TTL（默认 30000ms）缓存探测结果。
 */
function detectPythonRuntimeVersion(options = {}) {
  const platform = options.platform || process.platform;
  const envObj = options.env || process.env;
  const envSig = buildRuntimeEnvSignature(envObj);
  const customExe = typeof options.executable === 'string' && options.executable.trim()
    ? options.executable.trim()
    : '';
  const ttlMs = resolveCacheTtlMs(options);
  const nowMs = resolveNowMs(options);
  const bypassCache = options.bypassCache === true;
  const compositeKey = `python-detect|${platform}|${customExe}|${envSig}`;

  if (!bypassCache) {
    const cached = getValidBoundedProbeCache(compositeKey, nowMs, ttlMs);
    if (cached) {
      _runtimeProbeStats.hits += 1;
      return cloneProbeResult(cached, true);
    }
  }

  const candidates = customExe
    ? [[customExe, ['--version']]]
    : (platform === 'win32'
      ? [['python', ['--version']], ['py', ['-3', '--version']], ['python3', ['--version']]]
      : [['python3', ['--version']], ['python', ['--version']]]);

  let anyTimedOut = false;
  let lastError = 'python_not_found';
  for (const [cmd, args] of candidates) {
    const probed = probeRuntimeCommandVersion(cmd, args, options);
    if (probed.timedOut) anyTimedOut = true;
    if (probed.ok && probed.parsed && probed.parsed.major >= 3) {
      const found = {
        ok: true,
        executable: cmd,
        args,
        version: probed.version,
        parsed: probed.parsed,
        cached: false,
        timedOut: false,
        error: null
      };
      if (!bypassCache) {
        setBoundedProbeCache(compositeKey, found, nowMs, ttlMs);
      }
      return cloneProbeResult(found, false);
    }
    if (probed.error) lastError = probed.error;
  }

  const notFound = {
    ok: false,
    executable: null,
    args: [],
    version: null,
    parsed: null,
    cached: false,
    timedOut: anyTimedOut,
    error: anyTimedOut ? 'timeout' : lastError
  };
  if (!bypassCache && !anyTimedOut && options.cacheFailures !== false) {
    setBoundedProbeCache(compositeKey, notFound, nowMs, ttlMs);
  }
  return cloneProbeResult(notFound, false);
}

function inspectSystemRuntimes(options = {}) {
  return {
    platform: options.platform || process.platform,
    node: detectNodeRuntimeVersion(options),
    python: detectPythonRuntimeVersion(options)
  };
}

async function runCdpRuntimeCheck(argv = process.argv) {
  if (argv.includes('--runtime')) {
    console.log(JSON.stringify(inspectSystemRuntimes(), null, 2));
    return;
  }
  const portIdx = argv.indexOf('--port');
  const explicitPort = portIdx >= 0 ? parseExplicitPort(argv[portIdx + 1]) : null;
  const cdp = await discoverAntigravityCdp(explicitPort ? { port: explicitPort } : {});
  const pages = Array.isArray(cdp.pages) ? cdp.pages : [];
  if (pages.length !== 1) throw new Error('Expected exactly one Antigravity page');
  const client = await createCdpClient(pages[0].webSocketDebuggerUrl, { timeoutMs: 5000 });
  const evaluate = (expression) => client.evaluateValue(expression, { timeoutMs: 10000 });
  const protocol = (method, params) => client.call(method, params, 10000);
  try {
    if (argv.includes('--install-live')) {
      const stateDir = getStateDir();
      const livePath = fs.existsSync(path.join(stateDir, '.live-session.json'))
        ? path.join(stateDir, '.live-session.json')
        : path.join(__dirname, '.live-session.json');
      if (fs.existsSync(livePath)) {
        const live = JSON.parse(fs.readFileSync(livePath, 'utf8'));
        const pageOrigin = new URL(pages[0].url).origin;
        if (live.origin === pageOrigin || (Array.isArray(live.origins) && live.origins.includes(pageOrigin))) {
          await evaluate('window.__AGContextMeterLive=' + JSON.stringify({ port: live.port, token: live.token, origin: pageOrigin, origins: live.origins || [live.origin] }));
        }
      }
      const source = ['meter-core.js', 'meter-renderer.js'].map(file => fs.readFileSync(path.join(__dirname, file), 'utf8')).join('\n');
      await evaluate(source);
    }
    console.log(JSON.stringify(await evaluate(`(()=>{const s=window.__AGContextMeter?.snapshot();return {version:window.__AGContextMeter?.version,route:s?.route,latest:s?.latest,scanError:s?.scanError,scanBusy:s?.scanBusy,session:s?.scan?.session?{steps:s.scan.session.steps,characters:s.scan.session.total.chars,range:[s.scan.session.total.low,s.scan.session.total.high],attachments:s.scan.session.attachments.length,unknownFiles:s.scan.session.unknownFiles}:null,badge:document.getElementById('ag-context-meter')?.shadowRoot?.getElementById('amount').textContent,widgets:document.querySelectorAll('#ag-context-meter').length}})()`), null, 2));
    if (argv.includes('--capture-widget')) {
      const rect = await evaluate(`(()=>{const p=document.getElementById('ag-context-meter').shadowRoot.getElementById('panel');const wasHidden=p.hidden;p.hidden=false;const r=p.getBoundingClientRect();return {wasHidden,x:r.x,y:r.y,width:r.width,height:r.height}})()`);
      await new Promise(resolve => setTimeout(resolve, 240));
      try {
        const shot = await protocol('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const outPath = process.env.AG_PREVIEW_PATH || path.join(getStateDir(), 'v2-preview.png');
        fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
        console.log('Widget preview saved to ' + outPath);
      } finally { if (rect.wasHidden) await evaluate("document.getElementById('ag-context-meter').shadowRoot.getElementById('panel').hidden=true"); }
    }
  } finally {
    client.close();
  }
}

if (require.main === module) {
  runCdpRuntimeCheck(process.argv).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_RUNTIME_CACHE_TTL_MS,
  MAX_RUNTIME_PROBE_CACHE_ENTRIES,
  parseVersionTuple,
  probeRuntimeCommandVersion,
  detectNodeRuntimeVersion,
  detectPythonRuntimeVersion,
  inspectSystemRuntimes,
  clearRuntimeProbeCache,
  clearRuntimeCheckCacheForTest,
  getRuntimeProbeCacheStats,
  getRuntimeCheckCacheStats,
  runCdpRuntimeCheck
};
