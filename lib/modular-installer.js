'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const DEFAULT_FILE_HASH_CACHE_MAX = 256;
const DEFAULT_SYNTAX_CACHE_MAX = 64;
const DEFAULT_STALE_TMP_MAX_AGE_MS = 15 * 60 * 1000;

function normalizeCacheFilePath(filePath, platform = process.platform) {
  const resolved = path.resolve(String(filePath || ''));
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function createBoundedFileHashCache({ maxEntries = DEFAULT_FILE_HASH_CACHE_MAX } = {}) {
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : DEFAULT_FILE_HASH_CACHE_MAX;
  const store = new Map();
  const stats = {
    hits: 0,
    misses: 0,
    bypasses: 0,
    invalidations: 0,
    evictions: 0
  };

  function setEntry(key, entry) {
    if (store.has(key)) {
      store.delete(key);
    } else if (store.size >= limit) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) {
        store.delete(oldestKey);
        stats.evictions += 1;
      }
    }
    store.set(key, entry);
  }

  function computeSha256(filePath, options = {}) {
    const rawFs = options.rawFs || fs;
    const bypassCache = options.bypassCache === true;
    const useCache = options.useCache !== false;
    const resolved = path.resolve(String(filePath || ''));
    const cacheKey = normalizeCacheFilePath(resolved, options.platform || process.platform);

    if (bypassCache || !useCache) {
      stats.bypasses += 1;
      const hash = crypto.createHash('sha256').update(rawFs.readFileSync(resolved)).digest('hex');
      if (useCache && options.refreshCache !== false) {
        try {
          const st = rawFs.statSync(resolved);
          setEntry(cacheKey, {
            path: resolved,
            size: st.size,
            mtimeMs: st.mtimeMs,
            statSig: `${st.size}:${st.mtimeMs}`,
            hash
          });
        } catch {
          if (store.delete(cacheKey)) stats.invalidations += 1;
        }
      }
      return hash;
    }

    let st = null;
    try {
      st = rawFs.statSync(resolved);
    } catch {
      st = null;
    }
    if (st) {
      const statSig = `${st.size}:${st.mtimeMs}`;
      const cached = store.get(cacheKey);
      if (cached && cached.statSig === statSig) {
        store.delete(cacheKey);
        store.set(cacheKey, cached);
        stats.hits += 1;
        return cached.hash;
      }
      const hash = crypto.createHash('sha256').update(rawFs.readFileSync(resolved)).digest('hex');
      stats.misses += 1;
      setEntry(cacheKey, {
        path: resolved,
        size: st.size,
        mtimeMs: st.mtimeMs,
        statSig,
        hash
      });
      return hash;
    }

    stats.misses += 1;
    return crypto.createHash('sha256').update(rawFs.readFileSync(resolved)).digest('hex');
  }

  function invalidate(filePath, options = {}) {
    if (!filePath) return false;
    const cacheKey = normalizeCacheFilePath(filePath, options.platform || process.platform);
    const deleted = store.delete(cacheKey);
    if (deleted) stats.invalidations += 1;
    return deleted;
  }

  function clear({ resetStats = false } = {}) {
    store.clear();
    if (resetStats) {
      stats.hits = 0;
      stats.misses = 0;
      stats.bypasses = 0;
      stats.invalidations = 0;
      stats.evictions = 0;
    }
  }

  function getStats() {
    return { ...stats, size: store.size, maxEntries: limit };
  }

  return {
    computeSha256,
    invalidate,
    clear,
    getStats,
    size: () => store.size
  };
}

const sharedFileHashCache = createBoundedFileHashCache({ maxEntries: DEFAULT_FILE_HASH_CACHE_MAX });

function computeFileSha256Cached(filePath, options = {}) {
  return sharedFileHashCache.computeSha256(filePath, options);
}

function invalidateFileSha256Cache(filePath, options = {}) {
  return sharedFileHashCache.invalidate(filePath, options);
}

const DEFAULT_INSTALLER_TMP_MARKER_RE = /(?:^|\.)(?:ag-(?:install|restore|patch|asar|context-meter|modular)|context-meter-tmp)[.-]/i;
const ALLOWED_TEMP_SUFFIXES = new Set(['.tmp', '.partial', '.asar']);
const MIN_SAFE_TMP_MAX_AGE_MS = 1000;

function isInstallerOwnedTempName(name, prefixes, lowerSuffix, allowCustomPrefix = false) {
  if (!name || typeof name !== 'string') return false;
  const lowerName = name.toLowerCase();
  if (lowerName === 'app.asar' || lowerName.endsWith('-base.asar') || lowerName.endsWith('.bak')) {
    return false;
  }
  if (prefixes.length > 0) {
    if (!prefixes.some((p) => name.startsWith(p))) return false;
    if (lowerSuffix === '.asar' || !allowCustomPrefix) {
      return DEFAULT_INSTALLER_TMP_MARKER_RE.test(name);
    }
    return true;
  }
  return (lowerSuffix === '.tmp' || lowerSuffix === '.partial') && DEFAULT_INSTALLER_TMP_MARKER_RE.test(name);
}

function cleanupStaleTempFiles(dirPath, options = {}) {
  const result = { scanned: 0, removed: 0, skippedActive: 0, failed: 0, removedFiles: [] };
  if (!dirPath) return result;
  const rawFs = options.rawFs || fs;
  const prefixes = Array.isArray(options.prefixes)
    ? options.prefixes.filter((p) => typeof p === 'string' && p.trim().length > 0)
    : [];
  const suffix = typeof options.suffix === 'string' ? options.suffix.trim() : '.tmp';
  const lowerSuffix = suffix.toLowerCase();
  if (!suffix || !suffix.startsWith('.') || !ALLOWED_TEMP_SUFFIXES.has(lowerSuffix)) {
    return result;
  }
  if (lowerSuffix === '.asar' && prefixes.length === 0) {
    return result;
  }

  const rawMaxAge = options.maxAgeMs;
  let maxAgeMs = DEFAULT_STALE_TMP_MAX_AGE_MS;
  if (rawMaxAge !== undefined && rawMaxAge !== null && Number.isFinite(Number(rawMaxAge))) {
    const numAge = Number(rawMaxAge);
    if (numAge === 0 && options.allowZeroMaxAge === true) {
      maxAgeMs = 0;
    } else if (numAge >= MIN_SAFE_TMP_MAX_AGE_MS) {
      maxAgeMs = numAge;
    }
  }
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const maxDeletes = Number.isInteger(options.maxDeletes) && options.maxDeletes > 0 ? options.maxDeletes : 64;

  let entries;
  try {
    entries = rawFs.readdirSync(dirPath);
  } catch {
    return result;
  }

  const statFn = typeof rawFs.lstatSync === 'function'
    ? rawFs.lstatSync.bind(rawFs)
    : rawFs.statSync.bind(rawFs);

  for (const name of entries) {
    if (result.removed >= maxDeletes) break;
    if (typeof name !== 'string' || !name.endsWith(suffix)) continue;
    if (!isInstallerOwnedTempName(name, prefixes, lowerSuffix, options.allowCustomPrefix === true)) continue;
    result.scanned += 1;
    const fullPath = path.join(dirPath, name);
    try {
      const st = statFn(fullPath);
      if (!st || typeof st.isFile !== 'function' || !st.isFile()) continue;
      if (typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()) continue;
      const mtimeMs = Number.isFinite(Number(st.mtimeMs))
        ? Number(st.mtimeMs)
        : (st.mtime instanceof Date ? st.mtime.getTime() : NaN);
      if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) {
        result.skippedActive += 1;
        continue;
      }
      const ageMs = nowMs - mtimeMs;
      if (ageMs < maxAgeMs) {
        result.skippedActive += 1;
        continue;
      }
      if (maxAgeMs > 0 && (name.includes(`.${process.pid}.`) || name.includes(`-${process.pid}-`))) {
        result.skippedActive += 1;
        continue;
      }
      rawFs.unlinkSync(fullPath);
      result.removed += 1;
      result.removedFiles.push(fullPath);
    } catch {
      result.failed += 1;
    }
  }
  return result;
}

const DEFAULT_SNAPSHOT_RETENTION_LIMIT = 5;
const SNAPSHOT_FILE_RE = /^app-.+-(?:preinstall|prerestore)-.+\.asar$/i;

function pruneSnapshotsDir(snapshotDir, options = {}) {
  const result = { scanned: 0, kept: 0, removed: 0, failed: 0, removedFiles: [] };
  if (!snapshotDir || typeof snapshotDir !== 'string') return result;
  if (path.basename(snapshotDir).toLowerCase() !== 'snapshots') return result;
  const rawFs = options.rawFs || fs;
  const envMax = Number(process.env.AG_METER_MAX_SNAPSHOTS);
  const rawLimit = options.maxKeep !== undefined ? Number(options.maxKeep) : envMax;
  const maxKeep = Number.isInteger(rawLimit) && rawLimit >= 1 ? rawLimit : DEFAULT_SNAPSHOT_RETENTION_LIMIT;
  const keepNorm = typeof options.keepPath === 'string' && options.keepPath.trim()
    ? path.resolve(options.keepPath).toLowerCase()
    : '';

  let entries;
  try {
    entries = rawFs.readdirSync(snapshotDir);
  } catch {
    return result;
  }

  const statFn = typeof rawFs.lstatSync === 'function'
    ? rawFs.lstatSync.bind(rawFs)
    : rawFs.statSync.bind(rawFs);

  const candidates = [];
  for (const name of entries) {
    if (typeof name !== 'string' || !SNAPSHOT_FILE_RE.test(name)) continue;
    const fullPath = path.join(snapshotDir, name);
    try {
      const st = statFn(fullPath);
      if (!st || typeof st.isFile !== 'function' || !st.isFile()) continue;
      if (typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()) continue;
      const mtimeMs = Number.isFinite(Number(st.mtimeMs))
        ? Number(st.mtimeMs)
        : (st.mtime instanceof Date ? st.mtime.getTime() : 0);
      result.scanned += 1;
      candidates.push({
        fullPath,
        norm: path.resolve(fullPath).toLowerCase(),
        mtimeMs,
        name
      });
    } catch {
      result.failed += 1;
    }
  }

  candidates.sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.name.localeCompare(a.name));

  let keptCount = 0;
  for (const item of candidates) {
    const isProtected = keepNorm && item.norm === keepNorm;
    if (isProtected || keptCount < maxKeep) {
      keptCount += 1;
      continue;
    }
    try {
      rawFs.unlinkSync(item.fullPath);
      result.removed += 1;
      result.removedFiles.push(item.fullPath);
    } catch {
      result.failed += 1;
    }
  }
  result.kept = keptCount;
  return result;
}

const TAGS = {
  PROXY_START: '// --- Antigravity Proxy NoTun Injection Start ---',
  PROXY_END: '// --- Antigravity Proxy NoTun Injection End ---',
  CHINESE_START: '// --- Antigravity Chinese Localization Injection Start ---',
  CHINESE_END: '// --- Antigravity Chinese Localization Injection End ---',
  METER_UTILS_START: '// --- Antigravity Context Meter utils Injection Start ---',
  METER_UTILS_END: '// --- Antigravity Context Meter utils Injection End ---',
  METER_PRELOAD_START: '// --- Antigravity Context Meter preload Injection Start ---',
  METER_PRELOAD_END: '// --- Antigravity Context Meter preload Injection End ---',
  CUSTOM_MODELS_LS_PRELUDE_START: '// --- Antigravity Custom Models LS Prelude Start ---',
  CUSTOM_MODELS_LS_PRELUDE_END: '// --- Antigravity Custom Models LS Prelude End ---',
  CUSTOM_MODELS_LS_START: '// --- Antigravity Custom Models LS Injection Start ---',
  CUSTOM_MODELS_LS_END: '// --- Antigravity Custom Models LS Injection End ---',
  CUSTOM_MODELS_LS_SELF_RESTART_MARK: '/* AG_CV_PLANNED_RESTART */'
};

function createBoundedSyntaxCache({ maxEntries = DEFAULT_SYNTAX_CACHE_MAX } = {}) {
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : DEFAULT_SYNTAX_CACHE_MAX;
  const store = new Map();
  const stats = {
    hits: 0,
    misses: 0,
    compilations: 0,
    syntaxErrors: 0,
    bypasses: 0,
    evictions: 0
  };

  function setValidEntry(cacheKey) {
    if (store.has(cacheKey)) {
      store.delete(cacheKey);
    } else if (store.size >= limit) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) {
        store.delete(oldestKey);
        stats.evictions += 1;
      }
    }
    store.set(cacheKey, true);
  }

  function inspect(code, filename = 'script.js', options = {}) {
    if (typeof code !== 'string') {
      stats.misses += 1;
      stats.syntaxErrors += 1;
      const typeErr = new TypeError('JavaScript source code must be a string');
      return { ok: false, cached: false, error: typeErr, message: typeErr.message };
    }
    const bypassCache = options && options.bypassCache === true;
    const digest = crypto.createHash('sha256').update(code).digest('hex');
    const cacheKey = `${code.length}:${digest}`;

    if (!bypassCache && store.has(cacheKey)) {
      store.delete(cacheKey);
      store.set(cacheKey, true);
      stats.hits += 1;
      return { ok: true, cached: true, error: null, message: null };
    }

    if (bypassCache) {
      stats.bypasses += 1;
    } else {
      stats.misses += 1;
    }
    stats.compilations += 1;

    try {
      new vm.Script(code, { filename: String(filename || 'script.js') });
      setValidEntry(cacheKey);
      return { ok: true, cached: false, error: null, message: null };
    } catch (err) {
      stats.syntaxErrors += 1;
      store.delete(cacheKey);
      return {
        ok: false,
        cached: false,
        error: err,
        message: err && err.message ? err.message : String(err)
      };
    }
  }

  function validate(code, filename = 'script.js', options = {}) {
    const res = inspect(code, filename, options);
    if (!res.ok && options && options.throwOnError === true) {
      throw res.error;
    }
    return res.ok;
  }

  function clear({ resetStats = false } = {}) {
    store.clear();
    if (resetStats) {
      stats.hits = 0;
      stats.misses = 0;
      stats.compilations = 0;
      stats.syntaxErrors = 0;
      stats.bypasses = 0;
      stats.evictions = 0;
    }
    return getStats();
  }

  function getStats() {
    return {
      ...stats,
      size: store.size,
      maxEntries: limit
    };
  }

  return {
    validate,
    inspect,
    clear,
    getStats,
    size: () => store.size
  };
}

const sharedSyntaxCache = createBoundedSyntaxCache({ maxEntries: DEFAULT_SYNTAX_CACHE_MAX });

function validateSyntax(code, filename = 'script.js', options = {}) {
  return sharedSyntaxCache.validate(code, filename, options);
}

function inspectSyntax(code, filename = 'script.js', options = {}) {
  return sharedSyntaxCache.inspect(code, filename, options);
}

function getSyntaxCacheStats() {
  return sharedSyntaxCache.getStats();
}

function clearSyntaxCacheForTest() {
  return sharedSyntaxCache.clear({ resetStats: true });
}

function generateProxyUtilsCode(cfg = {}) {
  const defaultEnabled = cfg.enabled === true;
  const rawDefaultUrl = String(cfg.proxyUrl || '').trim().replace(/^([a-zA-Z0-9+.-]+:\/\/[^/?#]+)\/+$/, '$1');
  const proxyUrl = defaultEnabled && rawDefaultUrl ? rawDefaultUrl : null;
  const rawBypass = cfg.bypassList !== undefined && cfg.bypassList !== null
    ? cfg.bypassList
    : (cfg.noProxy !== undefined && cfg.noProxy !== null ? cfg.noProxy : 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,<local>');
  const bypassList = String(rawBypass).trim();
  return `\n${TAGS.PROXY_START}
try {
  const _fs = require('fs');
  const _path = require('path');
  const _os = require('os');
  const _electron = require('electron');

  let _proxyUrl = ${JSON.stringify(proxyUrl)};
  let _noProxy = ${JSON.stringify(bypassList)};
  let _matchedCfgPath = null;
  const _normalizeUrl = (v) => {
    let s = String(v || '').trim();
    if (!s) return '';
    const km = s.match(/^(https?|socks5h?):\\/*([^\\s/].*)$/i);
    if (km) s = km[1].toLowerCase() + '://' + km[2];
    else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(s) && /^(?:[^@\\s/:]+(?::[^@\\s/]*)?@)?(?:\\[[0-9a-fA-F:]+\\]|[A-Za-z0-9.-]+):(\\d+)\\/?$/.test(s)) {
      s = 'http://' + s;
    }
    return s.replace(/^([a-zA-Z0-9+.-]+:\\/\\/[^/?#]+)\\/+$/, '$1');
  };

  const _localApp = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || _path.join(_os.homedir(), 'AppData', 'Local'))
    : (process.platform === 'darwin'
      ? _path.join(_os.homedir(), 'Library', 'Application Support')
      : (process.env.XDG_STATE_HOME || _path.join(_os.homedir(), '.local', 'state')));

  const _cfgCandidates = [];
  if (process.env.ANTIGRAVITY_PROXY_CONFIG && process.env.ANTIGRAVITY_PROXY_CONFIG.trim()) {
    _cfgCandidates.push(_path.resolve(process.env.ANTIGRAVITY_PROXY_CONFIG.trim()));
  }
  if (process.env.AG_METER_STATE_DIR && process.env.AG_METER_STATE_DIR.trim()) {
    const _stateDir = _path.resolve(process.env.AG_METER_STATE_DIR.trim());
    _cfgCandidates.push(
      _path.join(_stateDir, 'modules.json'),
      _path.join(_stateDir, 'proxy.json')
    );
  }
  _cfgCandidates.push(
    _path.join(_localApp, 'AntigravityContextMeter', 'modules.json'),
    _path.join(_localApp, 'AntigravityContextMeter', 'proxy.json'),
    _path.join(_localApp, 'AntigravityProxyNoTun', 'config.json')
  );

  const _launcherBypassed = process.env.AG_METER_PROXY_BYPASSED === '1';
  const _launcherBypassReason = _launcherBypassed ? String(process.env.AG_METER_PROXY_BYPASS_REASON || '').trim() : '';
  const _launcherOverride = (!_launcherBypassed && process.env.AG_METER_NO_TUN_LAUNCH === '1')
    ? _normalizeUrl(process.env.HTTPS_PROXY || process.env.HTTP_PROXY)
    : '';
  // Consume one-shot launcher markers so Electron app.relaunch() child processes re-probe saved proxy on restart.
  if (_launcherBypassed) {
    try { delete process.env.AG_METER_PROXY_BYPASSED; } catch {}
    try { delete process.env.AG_METER_PROXY_BYPASS_REASON; } catch {}
  }
  if (process.env.AG_METER_NO_TUN_LAUNCH === '1') {
    try { delete process.env.AG_METER_NO_TUN_LAUNCH; } catch {}
  }
  if (_launcherOverride) {
    _proxyUrl = _launcherOverride;
    _noProxy = process.env.NO_PROXY || '';
  }
  for (const _p of (_launcherBypassed || _launcherOverride) ? [] : _cfgCandidates) {
    if (_fs.existsSync(_p)) {
      const _isUnified = _path.basename(_p) === 'modules.json';
      try {
        const _rawText = _fs.readFileSync(_p, 'utf8');
        if (!_rawText || !_rawText.trim()) {
          if (_isUnified) { _proxyUrl = null; _matchedCfgPath = _p; break; }
          continue;
        }
        const _d = JSON.parse(_rawText);
        const _pCfg = (_d && _d.modules && _d.modules.proxy) ? _d.modules.proxy : _d;
        _matchedCfgPath = _p;
        if (!_pCfg || _pCfg.enabled === false) { _proxyUrl = null; break; }
        if (_isUnified && _pCfg.enabled !== true) { _proxyUrl = null; break; }
        const _candUrl = _normalizeUrl(_pCfg.proxyUrl || _pCfg.httpProxy || '');
        if (_candUrl) _proxyUrl = _candUrl;
        else if (_isUnified) { _proxyUrl = null; break; }
        const _rawNoProxy = Object.prototype.hasOwnProperty.call(_pCfg, 'bypassList')
          ? _pCfg.bypassList
          : _pCfg.noProxy;
        if (_rawNoProxy !== undefined && _rawNoProxy !== null) {
          _noProxy = String(_rawNoProxy).trim();
        }
        break;
      } catch (_cfgErr) {
        if (_isUnified) {
          _proxyUrl = null;
          _matchedCfgPath = _p;
          console.warn('[ProxyNoTun] modules.json parse failed; fail-closed without fallback:', _cfgErr);
          break;
        }
      }
    }
  }

  // Standard edition direct launch (not via pre-probed launcher): probe saved proxy before applying.
  let _probeBypassed = false;
  let _probeBypassReason = null;
  let _bypassedProxyRedacted = null;
  if (_proxyUrl && !_launcherOverride && !_launcherBypassed) {
    const _rawCandidateRedacted = _proxyUrl.replace(/\\/\\/[^/@\\s]+@/, '//');
    try {
      const _cp = require('child_process');
      const _stateBase = _matchedCfgPath ? _path.dirname(_matchedCfgPath) : _path.join(_localApp, 'AntigravityContextMeter');
      const _statusFile = _path.join(_stateBase, 'launch-proxy-status.json');
      const _writeStatusAtomic = (_payload) => {
        try {
          const _dir = _path.dirname(_statusFile);
          const _base = _path.basename(_statusFile);
          _fs.mkdirSync(_dir, { recursive: true });
          let _rand = '';
          try {
            _rand = require('crypto').randomBytes(6).toString('hex');
          } catch {
            _rand = Math.random().toString(16).slice(2, 14);
          }
          const _tmp = _path.join(_dir, '.' + _base + '.' + process.pid + '.' + Date.now() + '.' + _rand + '.tmp');
          let _written = false;
          let _renamed = false;
          try {
            _fs.writeFileSync(_tmp, JSON.stringify(_payload, null, 2) + '\\n', 'utf8');
            _written = true;
            _fs.renameSync(_tmp, _statusFile);
            _renamed = true;
          } finally {
            if (_written && !_renamed) {
              try { _fs.unlinkSync(_tmp); } catch {}
            }
          }
        } catch {}
      };
      const _probeCandidates = [
        ...(typeof __dirname === 'string' && __dirname ? [
          _path.join(__dirname, 'launch-proxy-probe.js'),
          _path.join(__dirname, 'lib', 'launch-proxy-probe.js'),
          _path.join(__dirname, '..', 'lib', 'launch-proxy-probe.js')
        ] : []),
        _path.join(_stateBase, 'launchers', 'launch-proxy-probe.js')
      ];
      const _probeScript = _probeCandidates.find((p) => { try { return _fs.existsSync(p); } catch { return false; } }) || '';
      let _probeOk = false;
      let _bypassReason = 'proxy_probe_unavailable';
      if (_probeScript) {
        const _probeEnv = Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' });
        const _pr = _cp.spawnSync(process.execPath, [
          _probeScript,
          '--url', _proxyUrl,
          '--max-wait', '900',
          '--status-file', _statusFile,
          '--entry', 'standard-main'
        ], { encoding: 'utf8', timeout: 1200, windowsHide: true, env: _probeEnv });
        if (_pr && _pr.status === 0) {
          _probeOk = true;
        } else {
          let _parsedReason = '';
          try {
            const _parsed = JSON.parse(String((_pr && _pr.stdout) || '').trim());
            if (_parsed && _parsed.reason) _parsedReason = String(_parsed.reason);
          } catch {}
          if (_parsedReason) {
            _bypassReason = _parsedReason;
          } else if (_pr && _pr.error && _pr.error.code === 'ETIMEDOUT') {
            _bypassReason = 'proxy_probe_timeout';
          }
          if (!_pr || _pr.status !== 2) {
            _writeStatusAtomic({ ts: Date.now(), bypassed: true, reason: _bypassReason, proxyUrlRedacted: _rawCandidateRedacted, suggestedProxyUrl: null, entry: 'standard-main', elapsedMs: 0, attempts: 1 });
          }
        }
      } else {
        _writeStatusAtomic({ ts: Date.now(), bypassed: true, reason: _bypassReason, proxyUrlRedacted: _rawCandidateRedacted, suggestedProxyUrl: null, entry: 'standard-main', elapsedMs: 0, attempts: 1 });
      }
      if (!_probeOk) {
        _proxyUrl = null;
        _probeBypassed = true;
        _probeBypassReason = _bypassReason;
        _bypassedProxyRedacted = _rawCandidateRedacted;
      }
    } catch (_probeErr) {
      _proxyUrl = null;
      _probeBypassed = true;
      _probeBypassReason = 'proxy_probe_unavailable';
      _bypassedProxyRedacted = _rawCandidateRedacted;
    }
  }

  let _chromiumProxy = null;
  let _noProxyChromium = '';
  if (_proxyUrl) {
    // Go language_server 仅支持 http / https / socks5，拒绝 socks5h；统一转为 socks5:// 兼顾 Chromium 与 language_server
    _proxyUrl = _normalizeUrl(_proxyUrl).replace(/^socks5h:\\/\\//i, 'socks5://');
    _chromiumProxy = _proxyUrl;
    const _cleanTokens = String(_noProxy || '')
      .split(/[,;\\s]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .filter(s => s.toLowerCase() !== '<-loopback>');
    // 非空绕过列表统一补齐本地回环地址，防止宿主系统代理或本地语言服务器/上下文代理误走代理；
    // 用户显式清空 bypassList 时尊重原样并清除残留 NO_PROXY（Chromium 默认已绕过本地回环）
    if (_cleanTokens.length > 0) {
      const _seenTok = new Set(_cleanTokens.map(s => s.toLowerCase()));
      for (const _mb of ['localhost', '127.0.0.1', '::1']) {
        if (!_seenTok.has(_mb)) {
          _cleanTokens.unshift(_mb);
          _seenTok.add(_mb);
        }
      }
    }
    _noProxy = _cleanTokens.join(',');
    // Chromium 的 proxy-bypass-list / proxyBypassRules 使用分号分隔，不能沿用 NO_PROXY 的逗号写法
    _noProxyChromium = _cleanTokens.join(';');
    for (const _k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
      process.env[_k] = _proxyUrl;
    }
    if (_noProxy) {
      process.env['NO_PROXY'] = _noProxy;
      process.env['no_proxy'] = _noProxy;
    } else {
      delete process.env['NO_PROXY'];
      delete process.env['no_proxy'];
    }
    process.env['NODE_USE_ENV_PROXY'] = '1';

    if (_electron && _electron.app && _electron.app.commandLine) {
      try {
        _electron.app.commandLine.appendSwitch('proxy-server', _chromiumProxy);
        if (_noProxyChromium) {
          _electron.app.commandLine.appendSwitch('proxy-bypass-list', _noProxyChromium);
        }
      } catch {}
    }

    const _applySessionProxy = (_sess) => {
      try {
        if (_sess && typeof _sess.setProxy === 'function') {
          _sess.setProxy({
            proxyRules: _chromiumProxy,
            proxyBypassRules: _noProxyChromium
          }).catch(() => {});
        }
      } catch {}
    };

    if (_electron && _electron.app && typeof _electron.app.on === 'function') {
      try {
        _electron.app.on('session-created', (_sess) => {
          _applySessionProxy(_sess);
        });
      } catch {}
    }

    if (_electron && _electron.app && typeof _electron.app.whenReady === 'function') {
      _electron.app.whenReady().then(() => {
        try {
          if (_electron.session && _electron.session.defaultSession) {
            _applySessionProxy(_electron.session.defaultSession);
          }
          if (_electron.session && typeof _electron.session.fromPartition === 'function') {
            _applySessionProxy(_electron.session.fromPartition('persist:hub-browser-anonymous'));
          }
        } catch {}
      }).catch(() => {});
    }
  }

  try {
    globalThis.__AG_PROXY_BOOT_INFO__ = {
      injectedAtStartup: true,
      active: Boolean(_proxyUrl),
      bypassed: Boolean(_launcherBypassed || _probeBypassed),
      bypassReason: _launcherBypassed ? (_launcherBypassReason || 'proxy_port_unreachable') : (_probeBypassed ? _probeBypassReason : null),
      bypassedProxyRedacted: _bypassedProxyRedacted,
      proxyUrl: _proxyUrl || null,
      chromiumProxyUrl: _chromiumProxy || null,
      bypassList: typeof _noProxy === 'string' ? _noProxy : '',
      configPath: _matchedCfgPath,
      recordedAt: new Date().toISOString()
    };
  } catch {}
} catch (_pErr) {
  console.warn('[ProxyNoTun] Injection init warning:', _pErr);
}
${TAGS.PROXY_END}\n`;
}

function generateMeterUtilsCode() {
  const storageFallbackLine = '    if (storageManager) globalThis.__agDefaultStorageManager = storageManager; else if (globalThis.__agDefaultStorageManager) storageManager = globalThis.__agDefaultStorageManager;';
  const hookLine = '    require("./meter-main").installContextMeter(win);\n';
  return {
    headerProxyHook: `try { require("./meter-main").ensureProxyEnvironment(process.env); } catch {}`,
    nodeWrapperHook: `\n    try { require("./meter-main").ensureProxyEnvironment(env); } catch {}`,
    storageFallback: `\n${storageFallbackLine}`,
    menuBarOption: `\n        autoHideMenuBar: true,`,
    windowLoadHook: `${TAGS.METER_UTILS_START}\n${hookLine}${TAGS.METER_UTILS_END}\n`,
    hubUrlGuard: `\n    try { url = await require("./meter-main").resolveStaleHubUrlBeforeLoad(url, win); } catch {}`,
    focusHook: `\n        try { require("./meter-main").installContextMeter(wins[0]); require("./meter-main").ensureMeterInjected(wins[0], { force: false, softEvent: true, trigger: 'focus-hook' }); } catch {}`,
    createHook: `\n        try { require("./meter-main").installContextMeter(_mWin); require("./meter-main").ensureMeterInjected(_mWin, { force: true, trigger: 'create-hook' }); } catch {}`
  };
}

let _cachedMainWorldDecoratorScript = null;

function generateMainWorldDecoratorScript() {
  if (_cachedMainWorldDecoratorScript !== null) return _cachedMainWorldDecoratorScript;
  _cachedMainWorldDecoratorScript = `(function(){
  try{
    if(globalThis.__agMeterClientDecoratorBootstrapped)return;
    globalThis.__agMeterClientDecoratorBootstrapped=true;
    var prevDec=typeof globalThis.__JETSKI_LS_CLIENT_DECORATOR__==="function"?globalThis.__JETSKI_LS_CLIENT_DECORATOR__:null;
    var wrappedSet=typeof WeakSet==="function"?new WeakSet():null;
    var proxyCache=typeof WeakMap==="function"?new WeakMap():null;
    var boundMethodCache=typeof WeakMap==="function"?new WeakMap():null;
    globalThis.__JETSKI_LS_CLIENT_DECORATOR__=function(client){
      if(!client||(typeof client!=="object"&&typeof client!=="function"))return client;
      if((wrappedSet&&wrappedSet.has(client))||client.__agMeterWrappedClient)return client;
      if(proxyCache&&proxyCache.has(client))return proxyCache.get(client);
      var target=client;
      if(prevDec){try{var out=prevDec(client);if(out)target=out;}catch(e){}}
      if(!target||(typeof target!=="object"&&typeof target!=="function"))return target;
      if(typeof target.getUserStatus==="function"||typeof target.sendUserCascadeMessage==="function"){try{globalThis.__AG_METER_HOST_LS_CLIENT__=target;}catch(_eCli){}}
      if((wrappedSet&&wrappedSet.has(target))||target.__agMeterWrappedClient)return target;
      if(proxyCache&&proxyCache.has(target)){
        var cachedTargetProxy=proxyCache.get(target);
        if(client!==target)proxyCache.set(client,cachedTargetProxy);
        return cachedTargetProxy;
      }
      if(typeof target.sendUserCascadeMessage!=="function")return target;
      var origSend=target.sendUserCascadeMessage;
      var reportMemoryFallback=function(api,phase,err){
        var errName=err&&err.name?String(err.name).slice(0,80):"Error";
        var errMsg=err&&err.message?String(err.message).slice(0,240):String(err||"unknown").slice(0,240);
        try{
          if(api&&typeof api.probeDiag==="function"){
            var p=api.probeDiag({event:"standalone_memory_inject_fallback",phase:String(phase||"unknown"),errorName:errName,errorMessage:errMsg});
            if(p&&typeof p.catch==="function")p.catch(function(){});
          }
        }catch(_logErr){}
        try{
          if(typeof console!=="undefined"&&typeof console.warn==="function"){
            console.warn("[ContextMeter] Standalone memory injection fallback ("+String(phase||"unknown")+"):",errName,errMsg);
          }
        }catch(_warnErr){}
      };
      var isMemoryInjectEncodeError=function(err){
        if(!err)return false;
        var name=String(err.name||"");
        var msg=String(err.message||err||"");
        if(name==="ConnectError"||name==="AbortError")return false;
        if(/failed to fetch|network|aborted|canceled|cancelled|timeout/i.test(msg))return false;
        if(name==="ForeignFieldError"||name==="FieldValueInvalidError"||name==="FieldListRangeError")return true;
        if(name==="TypeError")return true;
        return /cannot use field|cannot encode|PromptSectionCustomizationConfig|CustomPromptSection|PromptSection|\$typeName/i.test(msg);
      };
      var dispatchSend=function(req,opts,fallbackReq,api){
        var receiver=this;
        var dispatchToken=null;
        try{
          var hook=globalThis.__AG_METER_ON_SEND_MESSAGE__;
          if(typeof hook==="function"){dispatchToken=hook(req,"client_object")||null;}
        }catch(hookErr){}
        var notifyResult=function(ok,err,val){
          try{if(dispatchToken&&dispatchToken.dispatchId&&typeof globalThis.__AG_METER_ON_SEND_RESULT__==="function"){globalThis.__AG_METER_ON_SEND_RESULT__(dispatchToken.dispatchId,ok,err,val);}}catch(_eRes){}
        };
        var invoke=function(payload,canFallback){
          var res;
          try{
            res=origSend.call(receiver,payload,opts);
          }catch(syncErr){
            if(canFallback&&fallbackReq&&fallbackReq!==payload&&isMemoryInjectEncodeError(syncErr)){
              reportMemoryFallback(api,"dispatch_sync",syncErr);
              return invoke(fallbackReq,false);
            }
            notifyResult(false,syncErr);
            throw syncErr;
          }
          if(res&&typeof res.then==="function"){
            return res.then(function(val){
              notifyResult(true,null,val);
              return val;
            },function(err){
              if(canFallback&&fallbackReq&&fallbackReq!==payload&&isMemoryInjectEncodeError(err)){
                reportMemoryFallback(api,"dispatch_encode",err);
                return invoke(fallbackReq,false);
              }
              notifyResult(false,err);
              throw err;
            });
          }
          notifyResult(true,null,res);
          return res;
        };
        return invoke(req,Boolean(fallbackReq&&fallbackReq!==req));
      };
      // Only a positively identified local No Project conversation receives scoped standalone notes when enabled.
      var wrappedSend=function(req,opts){
        if(globalThis.__AG_METER_STANDALONE_MEMORY_ENABLED__!==true)return dispatchSend.call(this,req,opts,null,null);
        var api=globalThis.contextMeterAPI;
        if(!api||typeof api.projectMemory!=="function"||!req||!req.cascadeId)return dispatchSend.call(this,req,opts,null,api);
        var receiver=this, timer=null, settled=false;
        var finish=function(memory){
          if(settled)return;
          settled=true;
          if(timer){clearTimeout(timer);timer=null;}
          var nextReq=req;
          try{
            if(memory&&Array.isArray(memory.notes)&&(memory.guide||memory.notes.length)){
              var isProtoV2=Boolean(req&&typeof req.$typeName==="string"&&req.$typeName);
              var config=req.cascadeConfig||{}, planner=config.plannerConfig||{}, custom=planner.promptSectionCustomizationConfig||{};
              var content=["Saved preferences for this local workspace. Current user instructions take precedence.",memory.guide||""].concat(memory.notes).join("\\n");
              var section=isProtoV2
                ? {promptSection:{title:"local_project_memory",content:content},placement:{case:"insertAfterSection",value:"user_rules"}}
                : {promptSection:{title:"local_project_memory",content:content},insertAfterSection:"user_rules"};
              var nextCustom=Object.assign({},custom,{addPromptSections:(custom.addPromptSections||[]).concat([section])});
              var nextPlanner=Object.assign({},planner,{promptSectionCustomizationConfig:nextCustom});
              var nextConfig=Object.assign({},config,{plannerConfig:nextPlanner});
              nextReq=Object.assign({},req,{cascadeConfig:nextConfig});
              if(isProtoV2){
                delete nextCustom.$typeName;
                delete nextPlanner.$typeName;
                delete nextConfig.$typeName;
                delete nextReq.$typeName;
              }
            }
          }catch(_eMem){
            reportMemoryFallback(api,"build",_eMem);
            nextReq=req;
          }
          return dispatchSend.call(receiver,nextReq,opts,nextReq!==req?req:null,api);
        };
        return new Promise(function(resolve,reject){
          var deliver=function(memory){
            if(settled)return;
            try{Promise.resolve(finish(memory)).then(resolve,reject);}catch(err){reject(err);}
          };
          if(typeof setTimeout==="function"){timer=setTimeout(function(){deliver(null);},300);}
          Promise.resolve().then(function(){
            return api.projectMemory({action:"standalone-prompt",conversation:req.cascadeId});
          }).then(function(memory){deliver(memory);},function(){deliver(null);});
        });
      };
      var methodCache=null;
      if(boundMethodCache){
        methodCache=boundMethodCache.get(target)||null;
        if(!methodCache){
          methodCache=new WeakMap();
          boundMethodCache.set(target,methodCache);
        }
      }
      var proxy=new Proxy(target,{
        get:function(obj,prop){
          if(prop==="__agMeterWrappedClient")return true;
          if(prop==="sendUserCascadeMessage")return wrappedSend;
          var v=Reflect.get(obj,prop,obj);
          if(typeof v!=="function")return v;
          if(obj===target&&methodCache){
            var cachedBound=methodCache.get(v);
            if(!cachedBound){
              cachedBound=v.bind(obj);
              methodCache.set(v,cachedBound);
            }
            return cachedBound;
          }
          return v.bind(obj);
        }
      });
      if(wrappedSet)wrappedSet.add(proxy);
      if(proxyCache){
        proxyCache.set(target,proxy);
        if(client!==target)proxyCache.set(client,proxy);
        proxyCache.set(proxy,proxy);
      }
      return proxy;
    };
    globalThis.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator=prevDec;
  }catch(e){}
})();`;
  return _cachedMainWorldDecoratorScript;
}

function generateMeterPreloadCode() {
  const mainWorldScriptLiteral = JSON.stringify(generateMainWorldDecoratorScript());
  return `\n${TAGS.METER_PRELOAD_START}
// Context Meter v2: narrow read-only conversation scan API + cold-start main-world decorator bootstrap
try {
  if (typeof electron_1 !== "undefined" && electron_1.webFrame && typeof electron_1.webFrame.executeJavaScript === "function") {
    var _agDecPromise = electron_1.webFrame.executeJavaScript(${mainWorldScriptLiteral}, false);
    if (_agDecPromise && typeof _agDecPromise.catch === "function") { _agDecPromise.catch(function(){}); }
  }
} catch (_agDecErr) {}
electron_1.contextBridge.exposeInMainWorld("contextMeterAPI", { getRuntimeInfo: () => electron_1.ipcRenderer.invoke("context-meter:runtime-info"), getAutoGuardStatus: () => electron_1.ipcRenderer.invoke("context-meter:autoguard-status"), applyAutoGuard: (opts) => electron_1.ipcRenderer.invoke("context-meter:autoguard-apply", opts), disableAutoGuard: () => electron_1.ipcRenderer.invoke("context-meter:autoguard-disable"), restoreAutoGuard: (opts) => electron_1.ipcRenderer.invoke("context-meter:autoguard-restore", opts && opts.force === true ? { force: true } : {}), probeDiag: (payload) => electron_1.ipcRenderer.invoke("context-meter:diag-probe", payload), scan: (id, force) => electron_1.ipcRenderer.invoke("context-meter:scan", id, force === true), getTurnState: (id) => electron_1.ipcRenderer.invoke("context-meter:turn-state", id), quotaAutoStartAction: (opts) => electron_1.ipcRenderer.invoke("context-meter:quota-autostart-action", opts), getTokenHistory: (force, knownRevision, knownAccountKey) => electron_1.ipcRenderer.invoke("context-meter:token-history", force === true, typeof knownRevision === "string" ? knownRevision : null, typeof knownAccountKey === "string" ? knownAccountKey : null), getSessionTimeline: (id, opts) => electron_1.ipcRenderer.invoke("context-meter:session-timeline", id, opts), getQuota: (opts) => electron_1.ipcRenderer.invoke("context-meter:get-quota", opts), getQuotaLedger: (opts) => electron_1.ipcRenderer.invoke("context-meter:get-quota-ledger", opts), syncOverlay: (opts) => electron_1.ipcRenderer.invoke("context-meter:sync-overlay", opts), recordCalls: (calls) => electron_1.ipcRenderer.invoke("context-meter:record-calls", calls), recordTaskQuota: (payload) => electron_1.ipcRenderer.invoke("context-meter:record-task-quota", payload), syncDailyUsageCompare: (payload) => electron_1.ipcRenderer.invoke("context-meter:sync-daily-usage-compare", payload), getConnectorNames: () => electron_1.ipcRenderer.invoke("context-meter:connector-names"), personalInstructions: (payload) => electron_1.ipcRenderer.invoke("context-meter:personal-instructions", payload), projectMemory: (payload) => electron_1.ipcRenderer.invoke("context-meter:project-memory", payload), getSettings: (opts) => electron_1.ipcRenderer.invoke("context-meter:get-settings", opts), saveSettings: (payload) => electron_1.ipcRenderer.invoke("context-meter:save-settings", payload), getStarBadgeStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:star-badge-status", opts), verifyStarBadge: (payload) => electron_1.ipcRenderer.invoke("context-meter:star-badge-verify", payload), getCommunitySubmitStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:community-submit-status", opts), startCommunityGithubAuth: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-auth-start", payload), pollCommunityGithubAuth: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-auth-poll", payload), cancelCommunityGithubAuth: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-auth-cancel", payload), disconnectCommunityGithubAuth: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-auth-disconnect", payload), submitCommunityIssue: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-submit-issue", payload), submitCommunityPr: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-submit-pr", payload), getCommunityLoungeFeed: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-lounge-feed", payload), postCommunityLoungeComment: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-lounge-comment", payload), uploadCommunityImage: (payload) => electron_1.ipcRenderer.invoke("context-meter:community-upload-image", payload), launchCli: (opts) => electron_1.ipcRenderer.invoke("context-meter:launch-cli", opts), checkUpdate: (opts) => electron_1.ipcRenderer.invoke("context-meter:check-update", opts), applyUpdate: (opts) => electron_1.ipcRenderer.invoke("context-meter:apply-update", opts), openExternal: (url) => electron_1.ipcRenderer.invoke("context-meter:open-external", url), getContextUnlockStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:context-unlock-status", opts), applyContextUnlock: (opts) => electron_1.ipcRenderer.invoke("context-meter:context-unlock-apply", opts), restoreContextUnlock: (opts) => electron_1.ipcRenderer.invoke("context-meter:context-unlock-restore", opts), getCloudCodeContextStatus: () => electron_1.ipcRenderer.invoke("context-meter:cloudcode-context-status"), saveCloudCodeContextConfig: (payload) => electron_1.ipcRenderer.invoke("context-meter:cloudcode-context-save", payload), customModels: (payload) => electron_1.ipcRenderer.invoke("context-meter:custom-models", payload), getSwarmSessionStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:swarm-session-status", typeof opts === "string" ? { conversationId: opts } : opts), restartHost: () => electron_1.ipcRenderer.invoke("context-meter:restart-host"), getEnhanceStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:enhance-status", opts), applyEnhancePatch: (payload) => electron_1.ipcRenderer.invoke("context-meter:enhance-apply", payload), restoreAllEnhance: (opts) => electron_1.ipcRenderer.invoke("context-meter:enhance-restore", opts), restartLanguageServers: () => electron_1.ipcRenderer.invoke("context-meter:restart-language-servers"), getRehydrateStatus: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-status"), applyRehydrate: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-apply"), disableRehydrate: () => electron_1.ipcRenderer.invoke("context-meter:rehydrate-disable"), restoreRehydrate: (opts) => electron_1.ipcRenderer.invoke("context-meter:rehydrate-restore", opts && opts.force === true ? { force: true } : {}), installRehydratePython: (opts) => electron_1.ipcRenderer.invoke("context-meter:rehydrate-install-python", opts), getAntiSilenceNudgeStatus: () => electron_1.ipcRenderer.invoke("context-meter:anti-silence-nudge-status"), applyAntiSilenceNudge: () => electron_1.ipcRenderer.invoke("context-meter:anti-silence-nudge-apply"), disableAntiSilenceNudge: () => electron_1.ipcRenderer.invoke("context-meter:anti-silence-nudge-disable"), getModulesStatus: () => electron_1.ipcRenderer.invoke("context-meter:modules-status"), toggleModule: (name, enable, opts) => electron_1.ipcRenderer.invoke("context-meter:toggle-module", name, enable, opts), testProxy: (url) => electron_1.ipcRenderer.invoke("context-meter:test-proxy", url), getAccountsOverview: () => electron_1.ipcRenderer.invoke("context-meter:accounts-overview"), accountsAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-action", payload), syncPricing: (opts) => electron_1.ipcRenderer.invoke("context-meter:sync-pricing", opts), openDashboardBrowser: (opts) => electron_1.ipcRenderer.invoke("context-meter:open-dashboard-browser", opts), predictNextPrompt: (payload) => electron_1.ipcRenderer.invoke("context-meter:predict-next-prompt", payload), translateWorkSteps: (payload) => electron_1.ipcRenderer.invoke("context-meter:translate-work-steps", payload), syncWorkStepsRule: (payload) => electron_1.ipcRenderer.invoke("context-meter:sync-work-steps-rule", payload), getHostGuardStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:host-guard-status", opts), hostGuardAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:host-guard-action", payload), hostTheme: (payload) => electron_1.ipcRenderer.invoke("context-meter:host-theme", payload), hostInstallPath: (payload) => electron_1.ipcRenderer.invoke("context-meter:host-install-path", payload), getSessionExportMeta: (payload) => electron_1.ipcRenderer.invoke("context-meter:export-session-meta", payload), exportSession: (payload) => electron_1.ipcRenderer.invoke("context-meter:export-session", payload), exportLedger: (payload) => electron_1.ipcRenderer.invoke("context-meter:export-ledger", payload), revealLocalFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:reveal-local-file", payload), readContextItem: (itemId) => electron_1.ipcRenderer.invoke("context-meter:read-context-item", typeof itemId === "string" ? { itemId } : itemId), revealContextItem: (itemId) => electron_1.ipcRenderer.invoke("context-meter:reveal-context-item", typeof itemId === "string" ? { itemId } : itemId), readSessionFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:read-session-file", payload), getPluginState: (opts) => electron_1.ipcRenderer.invoke("context-meter:get-plugin-state", opts), stageNativeContextMenu: (payload) => electron_1.ipcRenderer.send("context-meter:stage-native-context-menu", payload), onNativeContextMenuAction: (cb) => { if (typeof cb !== "function") return () => {}; const h = (_e, data) => { try { cb(data); } catch {} }; electron_1.ipcRenderer.on("context-meter:native-context-menu-action", h); return () => { try { electron_1.ipcRenderer.removeListener("context-meter:native-context-menu-action", h); } catch {} }; }, windowDragAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:window-drag-action", payload), openLocalFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:open-local-file", payload), probeLocalHtml: (payload) => electron_1.ipcRenderer.invoke("context-meter:probe-local-html", payload), openContextItem: (payload, mode) => electron_1.ipcRenderer.invoke("context-meter:open-context-item", typeof payload === "string" ? { itemId: payload, mode: typeof mode === "string" ? mode : "default" } : (payload || {})), workspaceFs: (payload) => electron_1.ipcRenderer.invoke("context-meter:workspace-fs", payload), readWorkspaceFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:read-workspace-file", payload), writeWorkspaceFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:write-workspace-file", payload), composerDrafts: (payload) => electron_1.ipcRenderer.invoke("context-meter:composer-drafts", payload), listSiblingMedia: (payload) => electron_1.ipcRenderer.invoke("context-meter:list-sibling-media", payload), readLocalMedia: (payload) => electron_1.ipcRenderer.invoke("context-meter:read-local-media", payload), visualExplainConfig: (payload) => electron_1.ipcRenderer.invoke("context-meter:visual-explain-config", payload), visualExplainEnv: (payload) => electron_1.ipcRenderer.invoke("context-meter:visual-explain-env", payload), sessionBatchAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-batch-action", payload), getSessionStorageStats: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-storage-stats", payload), reclaimSessionStorage: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-storage-reclaim", payload), querySessionSearch: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-search-query", payload), sessionTagsAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-tags-action", payload), sessionBookmarksAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:session-bookmarks-action", payload), openCodeSnippetInEditor: (payload) => electron_1.ipcRenderer.invoke("context-meter:code-snippet-open-editor", payload), configBackupSync: (route, body) => electron_1.ipcRenderer.invoke("context-meter:config-backup-sync", typeof route === "object" && route !== null ? route : { route: String(route || ""), body: body && typeof body === "object" ? body : {} }), windowDragMove: (payload) => electron_1.ipcRenderer.send("context-meter:window-drag-move", payload) });
try {
  if (typeof process !== "undefined" && process.isMainFrame && typeof location !== "undefined" && (location.hostname === "127.0.0.1" || location.hostname === "localhost")) {
    try {
      const _cvIcons = require("./model-icons");
      if (_cvIcons && typeof _cvIcons.installModelIcons === "function") {
        _cvIcons.installModelIcons(_cvIcons.MODEL_ICON_SPRITE, () => {
          try { return electron_1.ipcRenderer.sendSync("context-meter:custom-model-labels-sync") || []; } catch { return []; }
        });
      }
    } catch (_cvIconErr) {}
    try {
      const _cvRoles = electron_1.ipcRenderer.sendSync("context-meter:custom-role-ids-sync");
      if (_cvRoles && ((Array.isArray(_cvRoles.orchestrators) && _cvRoles.orchestrators.length > 0) || (Array.isArray(_cvRoles.executors) && _cvRoles.executors.length > 0))) {
        const _cvPicker = require("./role-picker").installRolePicker;
        if (typeof _cvPicker === "function") {
          if (electron_1.contextBridge && typeof electron_1.contextBridge.executeInMainWorld === "function") {
            electron_1.contextBridge.executeInMainWorld({ func: _cvPicker, args: [_cvRoles] });
          } else if (electron_1.webFrame && typeof electron_1.webFrame.executeJavaScript === "function") {
            electron_1.webFrame.executeJavaScript("(" + _cvPicker.toString() + ")(" + JSON.stringify(_cvRoles) + ")", false).catch(function(){});
          }
        }
      }
    } catch (_cvRoleErr) {}
  }
} catch (_cvPreloadErr) {}
${TAGS.METER_PRELOAD_END}\n`;
}

function generateChinesePreloadCode(dictContent, runtimeContent) {
  return `\n${TAGS.CHINESE_START}
(function() {
  try {
    // 默认 fail-closed：未确认明确开启时不执行汉化
    var _i18nConfig = { enabled: false, language: 'en', brandTitle: 'english' };
    var _resolved = false;
    try {
      if (typeof electron_1 !== 'undefined' && electron_1.ipcRenderer && typeof electron_1.ipcRenderer.sendSync === 'function') {
        var _syncCfg = electron_1.ipcRenderer.sendSync('context-meter:get-chinese-config-sync');
        if (_syncCfg && typeof _syncCfg === 'object' && _syncCfg.resolved !== false) {
          _i18nConfig.enabled = _syncCfg.enabled === true && _syncCfg.language !== 'en';
          _i18nConfig.language = _syncCfg.language || (_i18nConfig.enabled ? 'zh-CN' : 'en');
          _i18nConfig.brandTitle = _syncCfg.brandTitle || 'english';
          _resolved = true;
        }
      }
    } catch(ipcErr) {}
    try {
      if (typeof electron_1 !== 'undefined' && electron_1.ipcRenderer && typeof electron_1.ipcRenderer.on === 'function') {
        electron_1.ipcRenderer.on('context-meter:brand-title-changed', function(_e, newBrand) {
          try {
            _i18nConfig.brandTitle = newBrand || 'english';
            if (typeof window !== 'undefined' && typeof window.__AGY_RUN_FULL_SCAN__ === 'function') {
              window.__AGY_RUN_FULL_SCAN__();
            }
          } catch(e) {}
        });
      }
    } catch(ipcErr2) {}
    var _fs = typeof require === 'function' ? (function() { try { return require('fs'); } catch(e) { return null; } })() : null;
    var _path = typeof require === 'function' ? (function() { try { return require('path'); } catch(e) { return null; } })() : null;
    var _os = typeof require === 'function' ? (function() { try { return require('os'); } catch(e) { return null; } })() : null;
    if (_fs && _path && _os) {
      var _stateOverride = (typeof process !== 'undefined' && process && process.env && process.env.AG_METER_STATE_DIR)
        ? String(process.env.AG_METER_STATE_DIR).trim()
        : '';
      var _localApp = process.platform === 'win32'
        ? (process.env.LOCALAPPDATA || _path.join(_os.homedir(), 'AppData', 'Local'))
        : (process.platform === 'darwin'
          ? _path.join(_os.homedir(), 'Library', 'Application Support')
          : (process.env.XDG_STATE_HOME || _path.join(_os.homedir(), '.local', 'state')));
      var _cfgP = _stateOverride
        ? _path.join(_path.resolve(_stateOverride), 'modules.json')
        : _path.join(_localApp, 'AntigravityContextMeter', 'modules.json');
      if (!_resolved && _fs.existsSync(_cfgP)) {
        try {
          var _c = JSON.parse(_fs.readFileSync(_cfgP, 'utf8'));
          var _ch = _c && _c.modules && _c.modules.chinese ? _c.modules.chinese : null;
          if (_ch) {
            _i18nConfig.enabled = _ch.enabled === true && _ch.language !== 'en';
            _i18nConfig.language = _ch.language || (_i18nConfig.enabled ? 'zh-CN' : 'en');
            _i18nConfig.brandTitle = _ch.brandTitle || 'english';
            _resolved = true;
            if (((_c && _c.modules && _c.modules.chinese && _c.modules.chinese.enabled === false) || !_i18nConfig.enabled) && _i18nConfig.brandTitle === 'english') {
              return;
            }
          }
        } catch(e) {
          _resolved = false;
        }
      }
    }
    if (!_resolved || (!_i18nConfig.enabled && _i18nConfig.brandTitle === 'english')) {
      return;
    }

    var _dictData = ${dictContent.trim()};
    if (typeof window !== 'undefined') {
      window.__AGY_I18N_CONFIG__ = _i18nConfig;
      window.__AGY_I18N_DATA__ = _dictData;
    }
    if (typeof globalThis !== 'undefined') {
      globalThis.__AGY_I18N_CONFIG__ = _i18nConfig;
      globalThis.__AGY_I18N_DATA__ = _dictData;
    }
    ${runtimeContent}
  } catch(e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[AGY-i18n] Runtime Injection Error:', e);
    }
  }
})();
${TAGS.CHINESE_END}\n`;
}

function escapeRegExpLiteral(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanUtilsSource(source) {
  if (!source || typeof source !== 'string') return source;
  let code = source;

  const proxyRegex = new RegExp(`\\r?\\n?[ \\t]*${escapeRegExpLiteral(TAGS.PROXY_START)}[\\s\\S]*?${escapeRegExpLiteral(TAGS.PROXY_END)}\\r?\\n?`, 'g');
  code = code.replace(proxyRegex, '\n');

  const meterRegex = new RegExp(`\\r?\\n?[ \\t]*${escapeRegExpLiteral(TAGS.METER_UTILS_START)}[\\s\\S]*?${escapeRegExpLiteral(TAGS.METER_UTILS_END)}\\r?\\n?`, 'g');
  code = code.replace(meterRegex, '\n');

  code = code
    .replace(/\s*try\s*\{\s*require\(["']\.\/meter-main["']\)\.ensureProxyEnvironment\(process\.env\);?\s*\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\}\r?\n?/g, '')
    .replace(/\s*try\s*\{\s*require\(["']\.\/meter-main["']\)\.ensureProxyEnvironment\(env\);?\s*\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\}\r?\n?/g, '')
    .replace(/\r?\n[ \t]*if\s*\(\s*storageManager\s*\)\s*globalThis\.__agDefaultStorageManager\s*=\s*storageManager;\s*else\s+if\s*\(\s*globalThis\.__agDefaultStorageManager\s*\)\s*storageManager\s*=\s*globalThis\.__agDefaultStorageManager;?[ \t]*/g, '')
    .replace(/[ \t]*(?:try\s*\{\s*)?require\(["']\.\/meter-main["']\)\.installContextMeter\(\s*win\s*\);?(?:\s*\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\})?[ \t]*\r?\n?/g, '')
    .replace(/\r?\n?[ \t]*try\s*\{\s*url\s*=\s*await\s*require\(["']\.\/meter-main["']\)\.resolveStaleHubUrlBeforeLoad\([^)]*\);?\s*\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\}[ \t]*\r?\n?/g, '')
    .replace(/\r?\n?[ \t]*try\s*\{\s*require\(["']\.\/meter-main["']\)\.installContextMeter\(\s*wins\[0\]\s*\);[\s\S]*?\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\}/g, '')
    .replace(/\b(?:const|let|var)\s+_mWin\s*=\s*(createWindow\([^;\r\n]*\));?\s*try\s*\{\s*require\(["']\.\/meter-main["']\)\.installContextMeter\(\s*_mWin\s*\);[\s\S]*?\}\s*catch\s*(?:\([^)]*\))?\s*\{\s*\}/g, '$1;');

  code = code.replace(/\r?\n[ \t]*autoHideMenuBar\s*:\s*true\s*,?[ \t]*(?=\r?\n|$)/g, '');
  code = code.replace(/(titleBarStyle\s*:\s*["']hidden["']\s*,\s*)autoHideMenuBar\s*:\s*true\s*,\s*/g, '$1');

  return code;
}

function cleanPreloadSource(source) {
  if (!source || typeof source !== 'string') return source;
  let code = source;

  const chineseRegex = new RegExp(`\\n?\\s*${TAGS.CHINESE_START}[\\s\\S]*?${TAGS.CHINESE_END}\\n?`, 'g');
  code = code.replace(chineseRegex, '\n');

  const meterRegex = new RegExp(`\\n?\\s*${TAGS.METER_PRELOAD_START}[\\s\\S]*?${TAGS.METER_PRELOAD_END}\\n?`, 'g');
  code = code.replace(meterRegex, '\n');

  const legacyMeterRegex = /\r?\n?\/\/ Context Meter v2: narrow read-only conversation scan API\r?\nelectron_1\.contextBridge\.exposeInMainWorld\("contextMeterAPI",\s*\{[\s\S]*?\}\);\r?\n?/g;
  code = code.replace(legacyMeterRegex, '\n');

  return code;
}

const LEGACY_WINDOW_LOAD_MARKER = '    void win.loadURL(url);';
const HUB_WINDOW_LOAD_RE = /^[ \t]+(?:(?:void|await)[ \t]+)?(?:loadHubWindowUrl|[\w$]+\.loadHubWindowUrl|\(0,\s*[\w$.]+\.loadHubWindowUrl\))\(\s*win\s*,\s*url(?:\s*,(?:[^)\r\n]*|\s*\{[^{}();]*\}))?\s*\);[ \t]*\r?$/gm;
const CREATE_WINDOW_LOAD_URL_RE = /^[ \t]+(?:void|await)[ \t]+win\.loadURL\(\s*url\s*\);[ \t]*\r?$/gm;

function extractCreateWindowSpan(source) {
  if (!source || typeof source !== 'string') return null;
  const sigMatch = /\bfunction\s+createWindow\s*\([^)]*\)\s*\{/.exec(source);
  if (!sigMatch) return null;
  const bodyStart = sigMatch.index + sigMatch[0].length;
  let depth = 1;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = bodyStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++; }
      continue;
    }
    if (escaped) { escaped = false; continue; }
    if (inSingle || inDouble || inTemplate) {
      if (ch === '\\') { escaped = true; continue; }
      if (inSingle && ch === '\'') inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === '`') inTemplate = false;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (ch === '\'') { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '`') { inTemplate = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return { start: bodyStart, end: i };
    }
  }
  return null;
}

function inspectWindowLoadAnchors(cleanUtils) {
  if (!cleanUtils || typeof cleanUtils !== 'string') {
    return { target: null, status: 'missing', count: 0 };
  }
  const matches = [];

  let legacyPos = cleanUtils.indexOf(LEGACY_WINDOW_LOAD_MARKER);
  while (legacyPos !== -1) {
    matches.push({ kind: 'legacy', index: legacyPos, match: LEGACY_WINDOW_LOAD_MARKER });
    legacyPos = cleanUtils.indexOf(LEGACY_WINDOW_LOAD_MARKER, legacyPos + LEGACY_WINDOW_LOAD_MARKER.length);
  }

  HUB_WINDOW_LOAD_RE.lastIndex = 0;
  let m;
  while ((m = HUB_WINDOW_LOAD_RE.exec(cleanUtils)) !== null) {
    matches.push({ kind: 'hub_loader_v234', index: m.index, match: m[0] });
  }

  if (matches.length === 1) {
    return { target: matches[0], status: 'unique', count: 1 };
  }
  if (matches.length > 1) {
    return { target: null, status: 'ambiguous', count: matches.length };
  }

  const span = extractCreateWindowSpan(cleanUtils);
  if (span) {
    const body = cleanUtils.slice(span.start, span.end);
    const scopedMatches = [];
    CREATE_WINDOW_LOAD_URL_RE.lastIndex = 0;
    let sm;
    while ((sm = CREATE_WINDOW_LOAD_URL_RE.exec(body)) !== null) {
      scopedMatches.push({
        kind: 'create_window_load_url',
        index: span.start + sm.index,
        match: sm[0]
      });
    }
    if (scopedMatches.length === 1) {
      return { target: scopedMatches[0], status: 'unique', count: 1 };
    }
    if (scopedMatches.length > 1) {
      return { target: null, status: 'ambiguous', count: scopedMatches.length };
    }
  }

  return { target: null, status: 'missing', count: 0 };
}

function findWindowLoadHookTarget(cleanUtils) {
  return inspectWindowLoadAnchors(cleanUtils).target;
}

function injectWindowLoadHook(utilsCode, windowLoadHook) {
  const target = findWindowLoadHookTarget(utilsCode);
  if (!target) {
    throw new Error('未找到唯一的宿主窗口加载锚点 (createWindow loadURL/loadHubWindowUrl)，中止写入以保护宿主环境。');
  }
  return utilsCode.slice(0, target.index) + windowLoadHook + utilsCode.slice(target.index);
}

function diagnoseCleanStructure(cleanUtils) {
  if (!cleanUtils || typeof cleanUtils !== 'string') {
    return { ok: false, stage: 'empty_source', reason: 'dist/utils.js 内容为空或不可读' };
  }
  if (
    cleanUtils.includes('installContextMeter') ||
    cleanUtils.includes(TAGS.PROXY_START) ||
    cleanUtils.includes(TAGS.METER_UTILS_START) ||
    cleanUtils.includes('resolveStaleHubUrlBeforeLoad')
  ) {
    return { ok: false, stage: 'residual_plugin_trace', reason: '清洗后仍残留旧版插件注入标记' };
  }
  const setupNodeMarker = 'function setupNodeWrapper(env) {';
  if (!cleanUtils.includes(setupNodeMarker)) {
    return { ok: false, stage: 'missing_setup_node_wrapper', reason: '未找到 setupNodeWrapper(env) 宿主入口函数' };
  }
  const anchorInfo = inspectWindowLoadAnchors(cleanUtils);
  if (!anchorInfo.target) {
    if (anchorInfo.status === 'ambiguous') {
      return {
        ok: false,
        stage: 'ambiguous_window_load_anchor',
        reason: `发现多个窗口加载锚点候选（共 ${anchorInfo.count} 处），存在注入歧义`
      };
    }
    return {
      ok: false,
      stage: 'missing_window_load_anchor',
      reason: '未找到唯一的 createWindow 窗口加载调用（loadURL / loadHubWindowUrl）'
    };
  }
  if (!validateSyntax(cleanUtils, 'dist/utils.js')) {
    return { ok: false, stage: 'syntax_error', reason: '清洗后的 dist/utils.js JavaScript 语法校验失败' };
  }
  return { ok: true, stage: 'ok', anchorKind: anchorInfo.target.kind, reason: 'ok' };
}

function generateCustomModelsLsPreludeCode() {
  return `    ${TAGS.CUSTOM_MODELS_LS_PRELUDE_START}
    let _cvEndpoint = null;
    try {
      _cvEndpoint = await require("./meter-main").resolveCustomModelsLsEndpointIfEnabled();
    } catch (_cvPreErr) {}
    ${TAGS.CUSTOM_MODELS_LS_PRELUDE_END}`;
}

function generateCustomModelsLsCode() {
  return `        ${TAGS.CUSTOM_MODELS_LS_START}
        try {
          if (_cvEndpoint && typeof _cvEndpoint === "string" && /^http:\\/\\/127\\.0\\.0\\.1:\\d+$/.test(_cvEndpoint)) {
            if (!args.includes("--inference_api_server_url")) {
              args.push("--inference_api_server_url", _cvEndpoint);
            }
            for (const _cvKey of ["--cloud_code_endpoint", "--api_server_url"]) {
              const _cvIdx = args.indexOf(_cvKey);
              if (_cvIdx >= 0 && _cvIdx + 1 < args.length) args[_cvIdx + 1] = _cvEndpoint;
            }
          }
        } catch (_cvLsErr) {}
        ${TAGS.CUSTOM_MODELS_LS_END}`;
}

function cleanLanguageServerSource(source) {
  if (!source || typeof source !== 'string') return source;
  const pairs = [
    [TAGS.CUSTOM_MODELS_LS_PRELUDE_START, TAGS.CUSTOM_MODELS_LS_PRELUDE_END],
    [TAGS.CUSTOM_MODELS_LS_START, TAGS.CUSTOM_MODELS_LS_END]
  ];
  let out = source;
  for (const [sTag, eTag] of pairs) {
    const escapedStart = sTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedEnd = eTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\r?\\n?[ \\t]*${escapedStart}[\\s\\S]*?${escapedEnd}[ \\t]*(?=\\r?\\n|$)`, 'g');
    out = out.replace(re, '');
  }
  out = out.replace(
    /const isSelfRestart = \(code === LS_RESTART_EXIT_CODE && !signal\) \|\| \(Boolean\(global\.__AG_METER_PLANNED_LS_RESTART__\) && \(\(global\.__AG_METER_PLANNED_LS_RESTART__ = false\), true\)\); \/\* AG_CV_PLANNED_RESTART \*\//g,
    'const isSelfRestart = code === LS_RESTART_EXIT_CODE && !signal;'
  );
  return out;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'new',
  'await',
  'yield',
  'else',
  'do'
]);

function isRegexAllowedBeforeSlash(source, slashIdx) {
  let i = slashIdx - 1;
  while (i >= 0 && /\s/.test(source[i])) i -= 1;
  if (i < 0) return true;
  const prev = source[i];
  if ('([{,;:=!&|?+-*%^~<>'.includes(prev)) return true;
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let start = i;
    while (start > 0 && /[A-Za-z0-9_$]/.test(source[start - 1])) start -= 1;
    const word = source.slice(start, i + 1);
    return REGEX_PRECEDING_KEYWORDS.has(word);
  }
  return false;
}

function advanceLexicalSkip(source, i, limitEnd, state) {
  const ch = source[i];
  const next = i + 1 < limitEnd ? source[i + 1] : '';
  if (state.inLineComment) {
    if (ch === '\n') state.inLineComment = false;
    return i + 1;
  }
  if (state.inBlockComment) {
    if (ch === '*' && next === '/') {
      state.inBlockComment = false;
      return i + 2;
    }
    return i + 1;
  }
  if (state.inRegex) {
    if (state.escaped) {
      state.escaped = false;
      return i + 1;
    }
    if (ch === '\\') {
      state.escaped = true;
      return i + 1;
    }
    if (ch === '[') {
      state.inRegexClass = true;
      return i + 1;
    }
    if (ch === ']') {
      state.inRegexClass = false;
      return i + 1;
    }
    if (ch === '/' && !state.inRegexClass) {
      state.inRegex = false;
      return i + 1;
    }
    if (ch === '\n') {
      state.inRegex = false;
      state.inRegexClass = false;
    }
    return i + 1;
  }
  if (state.inSingle || state.inDouble) {
    if (state.escaped) {
      state.escaped = false;
      return i + 1;
    }
    if (ch === '\\') {
      state.escaped = true;
      return i + 1;
    }
    if (state.inSingle && ch === '\'') state.inSingle = false;
    else if (state.inDouble && ch === '"') state.inDouble = false;
    return i + 1;
  }
  if (state.inTemplate) {
    if (state.escaped) {
      state.escaped = false;
      return i + 1;
    }
    if (ch === '\\') {
      state.escaped = true;
      return i + 1;
    }
    if (ch === '`') {
      state.inTemplate = false;
      return i + 1;
    }
    if (ch === '$' && next === '{') {
      state.inTemplate = false;
      state.templateExprDepthStack.push(0);
      return i + 2;
    }
    return i + 1;
  }
  if (ch === '/' && next === '/') {
    state.inLineComment = true;
    return i + 2;
  }
  if (ch === '/' && next === '*') {
    state.inBlockComment = true;
    return i + 2;
  }
  if (ch === '\'') {
    state.inSingle = true;
    return i + 1;
  }
  if (ch === '"') {
    state.inDouble = true;
    return i + 1;
  }
  if (ch === '`') {
    state.inTemplate = true;
    return i + 1;
  }
  if (ch === '/' && isRegexAllowedBeforeSlash(source, i)) {
    state.inRegex = true;
    state.inRegexClass = false;
    return i + 1;
  }
  if (state.templateExprDepthStack.length > 0) {
    if (ch === '{') {
      state.templateExprDepthStack[state.templateExprDepthStack.length - 1] += 1;
      return i + 1;
    }
    if (ch === '}') {
      const top = state.templateExprDepthStack[state.templateExprDepthStack.length - 1];
      if (top === 0) {
        state.templateExprDepthStack.pop();
        state.inTemplate = true;
        return i + 1;
      }
      state.templateExprDepthStack[state.templateExprDepthStack.length - 1] = top - 1;
      return i + 1;
    }
  }
  return -1;
}

function createLexicalState() {
  return {
    inSingle: false,
    inDouble: false,
    inTemplate: false,
    inLineComment: false,
    inBlockComment: false,
    inRegex: false,
    inRegexClass: false,
    escaped: false,
    templateExprDepthStack: []
  };
}

function findMatchingDelimiterIndex(source, openIndex, openChar, closeChar, limitEnd = source.length) {
  if (openIndex < 0 || openIndex >= limitEnd || source[openIndex] !== openChar) return -1;
  const state = createLexicalState();
  let depth = 1;
  let i = openIndex + 1;
  while (i < limitEnd) {
    const skipped = advanceLexicalSkip(source, i, limitEnd, state);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    const ch = source[i];
    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function findCodeMatchInSpan(source, start, end, stickyPattern) {
  const state = createLexicalState();
  let i = start;
  while (i < end) {
    const skipped = advanceLexicalSkip(source, i, end, state);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    if (state.templateExprDepthStack.length === 0) {
      stickyPattern.lastIndex = i;
      const m = stickyPattern.exec(source);
      if (m && m.index === i && i + m[0].length <= end) {
        const prevChar = i > start ? source[i - 1] : '';
        if (!prevChar || !/[A-Za-z0-9_$]/.test(prevChar)) {
          return { index: i, match: m };
        }
      }
    }
    i += 1;
  }
  return null;
}

function injectCustomModelsLsHook(source) {
  if (!source || typeof source !== 'string') return { source, injected: false };
  const cleaned = cleanLanguageServerSource(source);
  const fnHeadMatch = /\basync\s+function\s+startLanguageServer\s*\(/.exec(cleaned);
  if (!fnHeadMatch) return { source: cleaned, injected: false };
  const openParenIdx = fnHeadMatch.index + fnHeadMatch[0].length - 1;
  const closeParenIdx = findMatchingDelimiterIndex(cleaned, openParenIdx, '(', ')');
  if (closeParenIdx < 0) return { source: cleaned, injected: false };
  let fnOpenBraceIdx = closeParenIdx + 1;
  while (fnOpenBraceIdx < cleaned.length && /\s/.test(cleaned[fnOpenBraceIdx])) {
    fnOpenBraceIdx += 1;
  }
  if (cleaned[fnOpenBraceIdx] !== '{') return { source: cleaned, injected: false };
  const fnBodyStart = fnOpenBraceIdx + 1;
  const fnCloseBraceIdx = findMatchingDelimiterIndex(cleaned, fnOpenBraceIdx, '{', '}');
  if (fnCloseBraceIdx < 0) return { source: cleaned, injected: false };

  const argsDecl = findCodeMatchInSpan(cleaned, fnBodyStart, fnCloseBraceIdx, /(?:const|let|var)\s+args\s*=\s*\[/y);
  if (!argsDecl) return { source: cleaned, injected: false };
  const arrayOpenIdx = argsDecl.index + argsDecl.match[0].length - 1;
  const arrayCloseIdx = findMatchingDelimiterIndex(cleaned, arrayOpenIdx, '[', ']', fnCloseBraceIdx);
  if (arrayCloseIdx < 0) return { source: cleaned, injected: false };

  let argsClosePos = arrayCloseIdx + 1;
  let semiProbe = argsClosePos;
  while (semiProbe < fnCloseBraceIdx && (cleaned[semiProbe] === ' ' || cleaned[semiProbe] === '\t')) {
    semiProbe += 1;
  }
  if (semiProbe < fnCloseBraceIdx && cleaned[semiProbe] === ';') {
    argsClosePos = semiProbe + 1;
  }

  const spawnMatch = findCodeMatchInSpan(cleaned, fnBodyStart, fnCloseBraceIdx, /spawnCmd\b/y);
  if (spawnMatch && argsClosePos > spawnMatch.index) return { source: cleaned, injected: false };

  const nl = cleaned.includes('\r\n') ? '\r\n' : '\n';
  const preludeBlock = nl + generateCustomModelsLsPreludeCode().replace(/\n/g, nl);
  const argsBlock = nl + generateCustomModelsLsCode().replace(/\n/g, nl);

  const withArgs = cleaned.slice(0, argsClosePos) + argsBlock + cleaned.slice(argsClosePos);
  let next = withArgs.slice(0, fnBodyStart) + preludeBlock + withArgs.slice(fnBodyStart);
  next = next.replace(
    'const isSelfRestart = code === LS_RESTART_EXIT_CODE && !signal;',
    'const isSelfRestart = (code === LS_RESTART_EXIT_CODE && !signal) || (Boolean(global.__AG_METER_PLANNED_LS_RESTART__) && ((global.__AG_METER_PLANNED_LS_RESTART__ = false), true)); /* AG_CV_PLANNED_RESTART */'
  );
  if (!validateSyntax(next, 'dist/languageServer.js')) {
    return { source: cleaned, injected: false };
  }
  return { source: next, injected: true };
}

function verifyCleanStructure(cleanUtils) {
  return diagnoseCleanStructure(cleanUtils).ok;
}

module.exports = {
  TAGS,
  DEFAULT_FILE_HASH_CACHE_MAX,
  DEFAULT_SYNTAX_CACHE_MAX,
  DEFAULT_STALE_TMP_MAX_AGE_MS,
  DEFAULT_SNAPSHOT_RETENTION_LIMIT,
  normalizeCacheFilePath,
  createBoundedFileHashCache,
  sharedFileHashCache,
  computeFileSha256Cached,
  invalidateFileSha256Cache,
  cleanupStaleTempFiles,
  pruneSnapshotsDir,
  createBoundedSyntaxCache,
  sharedSyntaxCache,
  validateSyntax,
  inspectSyntax,
  getSyntaxCacheStats,
  clearSyntaxCacheForTest,
  generateProxyUtilsCode,
  generateMeterUtilsCode,
  generateMainWorldDecoratorScript,
  generateMeterPreloadCode,
  generateChinesePreloadCode,
  generateCustomModelsLsCode,
  cleanUtilsSource,
  cleanPreloadSource,
  cleanLanguageServerSource,
  injectCustomModelsLsHook,
  findWindowLoadHookTarget,
  injectWindowLoadHook,
  diagnoseCleanStructure,
  verifyCleanStructure
};
