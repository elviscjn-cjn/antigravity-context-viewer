'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const util = require('node:util');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const { URL } = require('node:url');

const pbkdf2Async = util.promisify(crypto.pbkdf2);

const CONFIG_BACKUP_SCHEMA = 'ag-config-backup/v1';
const KDF_ALGORITHM = 'pbkdf2-sha256';
const KDF_ITERATIONS = 210000;
const KDF_KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const CIPHER_ALGORITHM = 'aes-256-gcm';
const ENVELOPE_AAD = Buffer.from(CONFIG_BACKUP_SCHEMA, 'utf8');

const SYNC_SETTINGS_FILENAME = 'config-sync-settings.json';
const SYNC_BACKUP_FILENAME = 'antigravity-context-viewer-backup.json';
const SNAPSHOTS_DIRNAME = 'config-backups';
const MAX_ROLLING_SNAPSHOTS = 10;
const MAX_BUNDLE_BYTES = 768 * 1024;
const MAX_COMPOSER_DRAFTS_BYTES = 64 * 1024;
const DEFAULT_HTTP_TIMEOUT_MS = 20000;
const DEFAULT_HTTP_HARD_TIMEOUT_MS = 30000;
const DEFAULT_AUTOSYNC_DEBOUNCE_MS = 2000;
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const DEFAULT_RENAME_RETRY_DELAYS_MS = [12, 28, 60];
const DEFAULT_REAL_FS_RENAME_RETRY_DELAYS_MS = [15, 35, 80, 160, 300, 500];
const CONFIG_SYNC_SLEEP_BUF = typeof SharedArrayBuffer === 'function'
  ? new Int32Array(new SharedArrayBuffer(4))
  : null;

const SESSION_STATUS_SYNC_VALID_VALUES = new Set([
  'draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'
]);
const SESSION_STATUS_SYNC_VALID_AUTO_REASONS = new Set([
  'running', 'awaiting_user_action', 'bg_completed_unread', 'completed', 'error_blocked', 'user_canceled', 'paused_resume'
]);
const SESSION_STATUS_SYNC_CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const SESSION_STATUS_SYNC_VERSION_RE = /^[0-9A-Za-z._-]{1,32}$/;
const SESSION_STATUS_SYNC_FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'default',
  ...Object.getOwnPropertyNames(Object.prototype).map((k) => String(k).toLowerCase())
]);

function normalizeSessionStatusSyncKey(rawId) {
  if (typeof rawId !== 'string' && typeof rawId !== 'number') return '';
  const rawStr = String(rawId);
  if (SESSION_STATUS_SYNC_CONTROL_CHAR_RE.test(rawStr)) return '';
  const sid = rawStr.trim();
  if (!sid || sid.length > 160) return '';
  const lower = sid.toLowerCase();
  if (
    SESSION_STATUS_SYNC_FORBIDDEN_KEYS.has(lower)
    || (sid in Object.prototype)
    || (lower in Object.prototype)
  ) {
    return '';
  }
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)
    ? lower
    : sid;
}

function normalizeSessionStatusSyncEntry(rawVal) {
  if (!rawVal) return null;
  const rawStatus = typeof rawVal === 'string'
    ? rawVal.trim()
    : (isPlainObject(rawVal) ? String(rawVal.status || '').trim() : '');
  if (!SESSION_STATUS_SYNC_VALID_VALUES.has(rawStatus)) return null;
  const rawTs = isPlainObject(rawVal) ? Number(rawVal.updatedAt) : NaN;
  const updatedAt = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : 0;
  const rawSource = (isPlainObject(rawVal) && typeof rawVal.source === 'string')
    ? rawVal.source.trim().toLowerCase()
    : '';
  const source = (rawSource === 'auto' || rawSource === 'manual') ? rawSource : '';
  const rawReason = (source === 'auto' && isPlainObject(rawVal) && typeof rawVal.reason === 'string')
    ? rawVal.reason.trim().toLowerCase()
    : '';
  const reason = SESSION_STATUS_SYNC_VALID_AUTO_REASONS.has(rawReason) ? rawReason : '';
  return source
    ? (reason ? { status: rawStatus, updatedAt, source, reason } : { status: rawStatus, updatedAt, source })
    : { status: rawStatus, updatedAt };
}

function mergeSessionStatusForSync(localDoc, remoteDoc) {
  const extractEntries = (doc) => {
    if (!isPlainObject(doc)) return {};
    return isPlainObject(doc.entries) ? doc.entries : doc;
  };
  const merged = new Map();
  for (const [rawId, rawVal] of Object.entries(extractEntries(localDoc))) {
    const sid = normalizeSessionStatusSyncKey(rawId);
    if (!sid) continue;
    const cleanRec = normalizeSessionStatusSyncEntry(rawVal);
    if (!cleanRec) continue;
    const prev = merged.get(sid);
    if (
      !prev
      || cleanRec.updatedAt > prev.updatedAt
      || (cleanRec.updatedAt === prev.updatedAt && !(prev.source === 'manual' && cleanRec.source !== 'manual'))
    ) {
      merged.set(sid, cleanRec);
    }
  }
  for (const [rawId, rawVal] of Object.entries(extractEntries(remoteDoc))) {
    const sid = normalizeSessionStatusSyncKey(rawId);
    if (!sid) continue;
    const cleanRec = normalizeSessionStatusSyncEntry(rawVal);
    if (!cleanRec) continue;
    const prev = merged.get(sid);
    if (!prev) {
      merged.set(sid, cleanRec);
      continue;
    }
    if (cleanRec.updatedAt > prev.updatedAt) {
      merged.set(sid, cleanRec);
    } else if (cleanRec.updatedAt === prev.updatedAt) {
      if (!(prev.source === 'manual' && cleanRec.source !== 'manual')) {
        merged.set(sid, cleanRec);
      }
    }
  }
  const list = Array.from(merged.entries());
  const bounded = list.length > 1000
    ? Object.fromEntries(list.sort((a, b) => Number(a[1].updatedAt || 0) - Number(b[1].updatedAt || 0)).slice(list.length - 1000))
    : Object.fromEntries(list);
  const pickSafeVersion = (doc) => {
    if (!isPlainObject(doc) || typeof doc.version !== 'string') return '';
    const v = doc.version.trim();
    return SESSION_STATUS_SYNC_VERSION_RE.test(v) ? v : '';
  };
  const safeVer = pickSafeVersion(remoteDoc) || pickSafeVersion(localDoc) || '1.0.0';
  return {
    version: safeVer,
    updatedAt: new Date().toISOString(),
    entries: bounded
  };
}

const VALID_SYNC_PROVIDERS = new Set(['none', 'folder', 'gist', 'webdav']);
const VALID_SYNC_ACTIONS = new Set(['test', 'push', 'pull']);
const ALLOWED_GIST_RAW_HOSTS = new Set(['gist.githubusercontent.com', 'raw.githubusercontent.com']);
const SAFE_SNAPSHOT_ID_RE = /^snap-[0-9A-Za-z_-]{8,80}$/;
const SAFE_GIST_ID_RE = /^[a-fA-F0-9]{10,64}$/;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const SENSITIVE_KEY_RE = /^(?:communityGithubPat|githubPat|githubToken|gistToken|predictCustomApiKey|apiKey|api_key|accessToken|access_token|refreshToken|refresh_token|idToken|id_token|clientSecret|client_secret|oauthToken|oauth_token|bearerToken|authToken|privateKey|private_key|signingSecret|webhookSecret|password|webdavPassword|passphrase|encryptionPassphrase|secret|authHeader)$/i;
const SENSITIVE_QUERY_PARAM_RE = /^(?:key|token|access_token|secret|webhook|webhook_key|auth|auth_token|sig|sign|signature|api_key|apikey|bot_token|appsecret|client_secret|pass|password|x-api-key|code)$/i;
const KNOWN_SECRET_VALUE_RE = /(?:^|\s)(?:ghp_[A-Za-z0-9_]{12,}|gho_[A-Za-z0-9_]{12,}|ghu_[A-Za-z0-9_]{12,}|ghs_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,})/i;
const WEBHOOK_SECRET_PATH_RE = /\/(?:webhooks|webhook|hooks|hook|services|bot\d+:|secret|secrets|token|tokens)\//i;

const autoSyncTimers = new Map();
const autoSyncInFlight = new Map();

function resolveAppVersion() {
  try {
    const pkg = require('../package.json');
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch { }
  return '1.0.0';
}

function isTestRuntimeEnv(env = process.env) {
  const e = env || process.env || {};
  return Boolean(
    e.AG_METER_TEST_MODE === '1'
    || e.NODE_ENV === 'test'
    || e.NODE_TEST_CONTEXT
    || (Array.isArray(process.execArgv) && process.execArgv.some((arg) => String(arg) === '--test'))
  );
}

function normalizePathCompare(p, platform = process.platform) {
  if (!p || typeof p !== 'string') return '';
  const resolved = path.resolve(p).replace(/[\\/]+$/, '');
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function sanitizePlainTree(value, depth = 0) {
  if (depth > 40) return null;
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlainTree(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
    clean[k] = sanitizePlainTree(v, depth + 1);
  }
  return clean;
}

function deepCloneJson(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function loadAsarEngineSafe() {
  try { return require('./asar-engine'); } catch { return null; }
}

function loadMeterStorageSafe() {
  try { return require('./meter-storage'); } catch { return null; }
}

function loadModulesConfigSafe() {
  try { return require('./modules-config'); } catch { return null; }
}

function loadCustomModelsSafe() {
  try { return require('./custom-models'); } catch { return null; }
}

function loadCommunitySubmitSafe() {
  try { return require('./meter-community-submit'); } catch { return null; }
}

function loadMeterProxySafe() {
  try { return require('./meter-proxy'); } catch { return null; }
}

function loadMeterStarBadgeSafe() {
  try { return require('./meter-star-badge'); } catch { return null; }
}

function loadMeterCollectorIfLoaded() {
  try {
    const resolved = require.resolve('./meter-collector');
    const cached = require.cache && require.cache[resolved];
    return cached && cached.exports ? cached.exports : null;
  } catch {
    return null;
  }
}

function resolveConfigPaths(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  const homeDir = opts.homeDir || env.USERPROFILE || os.homedir();
  const asarEngine = loadAsarEngineSafe();

  let defaultStateDir = '';
  try {
    defaultStateDir = asarEngine && typeof asarEngine.getStateDir === 'function'
      ? asarEngine.getStateDir({ env, platform, homeDir })
      : path.join(homeDir, '.antigravity-context-viewer');
  } catch {
    defaultStateDir = path.join(homeDir, '.antigravity-context-viewer');
  }

  const explicitStateDir = typeof opts.stateDir === 'string' && opts.stateDir.trim()
    ? path.resolve(opts.stateDir.trim())
    : '';
  const stateDir = explicitStateDir || defaultStateDir;
  const testMode = isTestRuntimeEnv(env);
  const isIsolatedState = Boolean(
    explicitStateDir && (
      testMode
      || normalizePathCompare(explicitStateDir, platform) !== normalizePathCompare(defaultStateDir, platform)
    )
  );

  let settingsPath = '';
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    settingsPath = path.resolve(opts.settingsPath.trim());
  } else if (typeof opts.agDir === 'string' && opts.agDir.trim()) {
    const agDirResolved = path.resolve(opts.agDir.trim());
    const customPlanCandidate = path.join(agDirResolved, 'custom_plan_v1.json');
    const settingsCandidate = path.join(agDirResolved, 'settings.json');
    settingsPath = (!fs.existsSync(customPlanCandidate) && fs.existsSync(settingsCandidate))
      ? settingsCandidate
      : customPlanCandidate;
  } else if (isIsolatedState) {
    const customPlanCandidate = path.join(stateDir, 'custom_plan_v1.json');
    const settingsCandidate = path.join(stateDir, 'settings.json');
    settingsPath = (!fs.existsSync(customPlanCandidate) && fs.existsSync(settingsCandidate))
      ? settingsCandidate
      : customPlanCandidate;
  } else {
    const envAgDir = typeof env.AG_DIR === 'string' ? env.AG_DIR.trim() : '';
    const baseAgDir = envAgDir ? path.resolve(envAgDir) : path.join(homeDir, '.gemini', 'antigravity');
    const customPlanCandidate = path.join(baseAgDir, 'custom_plan_v1.json');
    const stateSettingsCandidate = path.join(stateDir, 'settings.json');
    if (fs.existsSync(customPlanCandidate)) {
      settingsPath = customPlanCandidate;
    } else if (!envAgDir && fs.existsSync(stateSettingsCandidate)) {
      settingsPath = stateSettingsCandidate;
    } else {
      settingsPath = customPlanCandidate;
    }
  }
  const settingsDir = path.dirname(settingsPath);

  let modulesPath = '';
  if (typeof opts.modulesPath === 'string' && opts.modulesPath.trim()) {
    modulesPath = path.resolve(opts.modulesPath.trim());
  } else {
    const standardModules = path.join(stateDir, 'modules.json');
    const legacyModules = path.join(stateDir, 'modules-config.json');
    modulesPath = (!fs.existsSync(standardModules) && fs.existsSync(legacyModules))
      ? legacyModules
      : standardModules;
  }

  let customModelsPath = '';
  if (typeof opts.customModelsPath === 'string' && opts.customModelsPath.trim()) {
    customModelsPath = path.resolve(opts.customModelsPath.trim());
  } else if (isIsolatedState) {
    const standardModels = path.join(stateDir, 'context-viewer-models.json');
    const aliasModels = path.join(stateDir, 'custom-models.json');
    customModelsPath = (!fs.existsSync(standardModels) && fs.existsSync(aliasModels))
      ? aliasModels
      : standardModels;
  } else {
    const customModelsMod = loadCustomModelsSafe();
    if (customModelsMod && typeof customModelsMod.resolveCustomModelsConfigPath === 'function') {
      customModelsPath = customModelsMod.resolveCustomModelsConfigPath({ homeDir });
    } else {
      customModelsPath = path.join(stateDir, 'context-viewer-models.json');
    }
  }

  let accountsPath = '';
  if (typeof opts.accountsPath === 'string' && opts.accountsPath.trim()) {
    accountsPath = path.resolve(opts.accountsPath.trim());
  } else {
    const standardAccounts = path.join(stateDir, 'accounts_v1.json');
    const aliasAccounts = path.join(stateDir, 'accounts.json');
    accountsPath = (!fs.existsSync(standardAccounts) && fs.existsSync(aliasAccounts))
      ? aliasAccounts
      : standardAccounts;
  }

  const userMetadataPaths = {
    sessionTags: path.join(stateDir, 'session_user_tags_v1.json'),
    sessionBatchMeta: path.join(stateDir, 'session_batch_meta_v1.json'),
    sessionStatus: path.join(settingsDir, 'session_status_v1.json'),
    customPricing: path.join(stateDir, 'custom_pricing.json'),
    composerDrafts: path.join(settingsDir, 'composer_drafts_v1.json'),
    sessionBookmarks: path.join(stateDir, 'session_bookmarks_v1.json'),
    panelPresets: path.join(stateDir, 'panel_presets_v1.json')
  };

  return {
    stateDir,
    settingsDir,
    settingsPath,
    modulesPath,
    customModelsPath,
    accountsPath,
    userMetadataPaths,
    syncSettingsPath: path.join(stateDir, SYNC_SETTINGS_FILENAME),
    snapshotsDir: path.join(stateDir, SNAPSHOTS_DIRNAME),
    communityOAuthPath: path.join(stateDir, 'community_github_oauth_v1.json'),
    isIsolatedState,
    platform,
    env
  };
}

function readJsonFileSafe(filePath) {
  if (!filePath || typeof filePath !== 'string') {
    return { exists: false, ok: true, data: null, rawBytes: 0, readError: null, parseError: null };
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, ok: true, data: null, rawBytes: 0, readError: null, parseError: null };
    }
    return {
      exists: true,
      ok: false,
      data: null,
      rawBytes: 0,
      readError: {
        code: err?.code || 'ERR_STAT_FAILED',
        message: err?.message || 'stat_failed'
      },
      parseError: null
    };
  }
  if (!stat.isFile()) {
    return {
      exists: true,
      ok: false,
      data: null,
      rawBytes: 0,
      readError: {
        code: 'EISDIR',
        message: 'target_is_not_file'
      },
      parseError: null
    };
  }
  let raw = '';
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, ok: true, data: null, rawBytes: 0, readError: null, parseError: null };
    }
    return {
      exists: true,
      ok: false,
      data: null,
      rawBytes: stat.size || 0,
      readError: {
        code: err?.code || 'ERR_READ_FAILED',
        message: err?.message || 'read_failed'
      },
      parseError: null
    };
  }
  if (!raw.trim()) {
    return {
      exists: true,
      ok: false,
      data: null,
      rawBytes: stat.size || 0,
      readError: null,
      parseError: {
        code: 'ERR_EMPTY_JSON',
        message: 'empty_json_file'
      }
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      exists: true,
      ok: true,
      data: sanitizePlainTree(parsed),
      rawBytes: stat.size || 0,
      readError: null,
      parseError: null
    };
  } catch (err) {
    return {
      exists: true,
      ok: false,
      data: null,
      rawBytes: stat.size || 0,
      readError: null,
      parseError: {
        code: err?.code || 'ERR_JSON_PARSE',
        message: err?.message || 'json_parse_failed'
      }
    };
  }
}

function isTransientRenameError(err) {
  const code = String(err?.code || '').toUpperCase();
  return TRANSIENT_RENAME_ERROR_CODES.has(code)
    || (code === '' && /\b(EPERM|EBUSY|EACCES)\b/i.test(String(err?.message || '')));
}

function sleepSyncMs(ms) {
  if (CONFIG_SYNC_SLEEP_BUF && ms > 0) {
    try {
      Atomics.wait(CONFIG_SYNC_SLEEP_BUF, 0, 0, ms);
    } catch { }
  }
}

function renameFileWithTransientRetrySync(fsImpl, srcPath, destPath, options = {}) {
  const storageMod = isPlainObject(options.storageMod) ? options.storageMod : loadMeterStorageSafe();
  if (storageMod && typeof storageMod.renameFileWithTransientRetrySync === 'function') {
    return storageMod.renameFileWithTransientRetrySync(fsImpl, srcPath, destPath, options);
  }
  const retryDelays = Array.isArray(options.renameRetryDelaysMs)
    ? options.renameRetryDelaysMs
    : (fsImpl === fs ? DEFAULT_REAL_FS_RENAME_RETRY_DELAYS_MS : DEFAULT_RENAME_RETRY_DELAYS_MS);
  const maxRetries = Number.isInteger(options.renameMaxRetries)
    ? Math.max(0, options.renameMaxRetries)
    : retryDelays.length;
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      fsImpl.renameSync(srcPath, destPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      if (!isTransientRenameError(err) || attempt >= maxRetries) {
        throw lastErr;
      }
      const delayMs = Number(retryDelays[Math.min(attempt, retryDelays.length - 1)]) || 15;
      if (delayMs > 0) sleepSyncMs(delayMs);
    }
  }
  throw lastErr;
}

function unlinkTempFileSafe(fsImpl, tmpPath, options = {}) {
  if (!tmpPath) return;
  const storageMod = isPlainObject(options.storageMod) ? options.storageMod : loadMeterStorageSafe();
  if (storageMod && typeof storageMod.unlinkTempWithDeferredRetry === 'function') {
    storageMod.unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return;
  }
  try {
    if (typeof fsImpl.existsSync === 'function' ? fsImpl.existsSync(tmpPath) : true) {
      fsImpl.unlinkSync(tmpPath);
    }
  } catch { }
}

function extractAtomicWriteOptions(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const out = {};
  if (opts.fs) out.fs = opts.fs;
  if (Array.isArray(opts.renameRetryDelaysMs)) out.renameRetryDelaysMs = opts.renameRetryDelaysMs;
  if (Number.isInteger(opts.renameMaxRetries)) out.renameMaxRetries = opts.renameMaxRetries;
  if (isPlainObject(opts.storageMod)) out.storageMod = opts.storageMod;
  return out;
}

function atomicWriteJsonFile(targetPath, data, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const fsImpl = opts.fs || fs;
  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);
  const mode = opts.mode !== undefined ? opts.mode : null;
  fsImpl.mkdirSync(dir, { recursive: true, ...(opts.dirMode ? { mode: opts.dirMode } : {}) });
  const serialized = JSON.stringify(data, null, 2) + '\n';
  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, serialized, {
      encoding: 'utf8',
      ...(mode !== null ? { mode } : {})
    });
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, opts);
    if (mode !== null && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(resolved, mode); } catch { }
    }
    invalidateDownstreamCaches(resolved);
    return { ok: true, path: resolved, bytes: Buffer.byteLength(serialized, 'utf8') };
  } catch (err) {
    unlinkTempFileSafe(fsImpl, tmpPath, opts);
    return {
      ok: false,
      ...(err?.code ? { code: err.code } : {}),
      error: err?.message || 'write_failed',
      path: resolved
    };
  }
}

function atomicWriteTextFile(targetPath, text, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const fsImpl = opts.fs || fs;
  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);
  const mode = opts.mode !== undefined ? opts.mode : null;
  fsImpl.mkdirSync(dir, { recursive: true });
  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, text, {
      encoding: 'utf8',
      ...(mode !== null ? { mode } : {})
    });
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, opts);
    if (mode !== null && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(resolved, mode); } catch { }
    }
    return { ok: true, path: resolved, bytes: Buffer.byteLength(text, 'utf8') };
  } catch (err) {
    unlinkTempFileSafe(fsImpl, tmpPath, opts);
    return {
      ok: false,
      ...(err?.code ? { code: err.code } : {}),
      error: err?.message || 'write_failed',
      path: resolved
    };
  }
}

function removeFileIfExists(targetPath) {
  try {
    if (targetPath && fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      invalidateDownstreamCaches(targetPath);
    }
  } catch { }
}

function invalidateDownstreamCaches(filePath) {
  try {
    const storageMod = loadMeterStorageSafe();
    if (storageMod && typeof storageMod.invalidateJsonReadCache === 'function') {
      storageMod.invalidateJsonReadCache(filePath);
    }
  } catch { }
  try {
    const modulesMod = loadModulesConfigSafe();
    if (modulesMod && typeof modulesMod.clearModulesConfigCacheForTest === 'function') {
      const base = path.basename(String(filePath || '')).toLowerCase();
      if (base === 'modules.json' || base === 'modules-config.json') {
        modulesMod.clearModulesConfigCacheForTest();
      }
    }
  } catch { }
  try {
    const customModelsMod = loadCustomModelsSafe();
    if (customModelsMod && typeof customModelsMod.invalidateConfigCache === 'function') {
      const base = path.basename(String(filePath || '')).toLowerCase();
      if (base === 'context-viewer-models.json' || base === 'custom-models.json') {
        customModelsMod.invalidateConfigCache(filePath);
      }
    }
  } catch { }
  try {
    const collectorMod = loadMeterCollectorIfLoaded();
    if (collectorMod && typeof collectorMod.invalidateConfigCaches === 'function') {
      collectorMod.invalidateConfigCaches(filePath);
    }
  } catch { }
}

function redactSensitiveText(input, secrets = []) {
  let out = String(input || '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 4) {
      out = out.split(s).join('***');
    }
  }
  out = out.replace(/(Authorization\s*:\s*(?:Bearer|Basic|token)\s+)[^\s,;'"`]+/gi, '$1***');
  out = out.replace(/\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9_]{8,}\b/g, 'gh*_***');
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, 'github_pat_***');
  out = out.replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, 'sk-***');
  out = out.replace(/([?&](?:key|token|access_token|secret|api_key|apikey|password|pass|auth|webhook_key)=)[^&\s'"`]+/gi, '$1***');
  out = out.replace(/((?:https?|socks5h?):\/\/[^:@/\s]+:)[^@/\s]+(@)/gi, '$1***$2');
  return out;
}

function maskSecretToken(rawToken) {
  const s = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!s) return '';
  if (s.startsWith('github_pat_')) return 'github_pat_***';
  const underscorePrefix = /^([a-zA-Z]{2,8}_)/.exec(s);
  if (underscorePrefix) return `${underscorePrefix[1]}***`;
  if (s.length <= 6) return '***';
  return `${s.slice(0, 4)}***`;
}

function isMaskedSecretPlaceholder(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s) return false;
  return s.includes('***') || s.includes('••••');
}

function stripSecretsFromUrlString(rawUrl, options = {}) {
  const s = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!s) return '';
  const clearOnWebhookPath = options.clearOnWebhookPath === true;
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return KNOWN_SECRET_VALUE_RE.test(s) ? '' : s;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'socks5:' && parsed.protocol !== 'socks5h:') {
    return s;
  }
  let hadSensitive = false;
  if (parsed.username || parsed.password) {
    parsed.username = '';
    parsed.password = '';
    hadSensitive = true;
  }
  const keysToDelete = [];
  for (const [k] of parsed.searchParams.entries()) {
    if (SENSITIVE_QUERY_PARAM_RE.test(k)) {
      keysToDelete.push(k);
    }
  }
  for (const k of keysToDelete) {
    parsed.searchParams.delete(k);
    hadSensitive = true;
  }
  if (clearOnWebhookPath && (hadSensitive || WEBHOOK_SECRET_PATH_RE.test(parsed.pathname))) {
    return '';
  }
  return parsed.toString();
}

function stripSensitiveSettingsForExport(rawSettings) {
  if (!isPlainObject(rawSettings)) return rawSettings;
  const cloned = sanitizePlainTree(deepCloneJson(rawSettings));

  function scrubNode(node, parentKey = '') {
    if (Array.isArray(node)) {
      return node.map((item) => scrubNode(item, parentKey));
    }
    if (!isPlainObject(node)) {
      if (typeof node === 'string') {
        if (KNOWN_SECRET_VALUE_RE.test(node)) return '';
        if (/^(?:https?|socks5h?):\/\//i.test(node.trim())) {
          return stripSecretsFromUrlString(node, { clearOnWebhookPath: /webhook/i.test(parentKey) });
        }
      }
      return node;
    }

    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
      if (SENSITIVE_KEY_RE.test(k)) {
        continue;
      }
      if (k === 'webhookNotification' && isPlainObject(v)) {
        const cleanWh = scrubNode(v, 'webhookNotification');
        if (typeof cleanWh.url === 'string' && cleanWh.url.trim()) {
          cleanWh.url = '';
        }
        delete cleanWh.secret;
        delete cleanWh.signingSecret;
        delete cleanWh.webhookSecret;
        delete cleanWh.headers;
        delete cleanWh.customHeaders;
        delete cleanWh.authHeader;
        delete cleanWh.token;
        delete cleanWh.apiKey;
        out[k] = cleanWh;
        continue;
      }
      if (k === 'typingPredictionFx' && isPlainObject(v)) {
        const cleanTfx = scrubNode(v, 'typingPredictionFx');
        delete cleanTfx.predictCustomApiKey;
        out[k] = cleanTfx;
        continue;
      }
      if (k === 'starBadge' && isPlainObject(v)) {
        const cleanBadge = scrubNode(v, 'starBadge');
        delete cleanBadge.seal;
        delete cleanBadge.machineSeal;
        delete cleanBadge.token;
        delete cleanBadge.machineFingerprint;
        out[k] = cleanBadge;
        continue;
      }
      if (typeof v === 'string' && /url|endpoint|webhook|proxy/i.test(k)) {
        out[k] = stripSecretsFromUrlString(v, { clearOnWebhookPath: /webhook/i.test(k) || /webhook/i.test(parentKey) });
        continue;
      }
      out[k] = scrubNode(v, k);
    }
    return out;
  }

  return scrubNode(cloned);
}

function stripSensitiveModulesForExport(rawModules) {
  if (!isPlainObject(rawModules)) return rawModules;
  const cloned = sanitizePlainTree(deepCloneJson(rawModules));
  const proxy = cloned?.modules?.proxy;
  if (isPlainObject(proxy)) {
    for (const field of ['url', 'customUrl', 'proxyUrl', 'httpProxy', 'httpsProxy', 'allProxy']) {
      if (typeof proxy[field] === 'string' && proxy[field].trim()) {
        proxy[field] = stripSecretsFromUrlString(proxy[field]);
      }
    }
    delete proxy.password;
    delete proxy.username;
    delete proxy.auth;
    delete proxy.token;
    delete proxy.apiKey;
    delete proxy.secret;
  }
  return cloned;
}

function hasSensitiveUrlCredentials(rawUrl, options = {}) {
  const s = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!s || !/^(?:https?|socks5h?):\/\//i.test(s)) return false;
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'socks5:' && parsed.protocol !== 'socks5h:') {
    return false;
  }
  if (parsed.username || parsed.password) return true;
  for (const [k] of parsed.searchParams.entries()) {
    if (SENSITIVE_QUERY_PARAM_RE.test(k)) return true;
  }
  if (options.includeWebhookPath === true && WEBHOOK_SECRET_PATH_RE.test(parsed.pathname)) {
    return true;
  }
  return false;
}

function restoreUrlCredentialsIfMissing(incomingUrl, existingUrl) {
  const exStr = typeof existingUrl === 'string' ? existingUrl.trim() : '';
  if (!exStr) return incomingUrl;
  const inStr = typeof incomingUrl === 'string' ? incomingUrl.trim() : '';
  if (!inStr) return exStr;
  let exParsed;
  let inParsed;
  try {
    exParsed = new URL(exStr);
    inParsed = new URL(inStr);
  } catch {
    return incomingUrl;
  }
  const exStripped = stripSecretsFromUrlString(exStr);
  const inStripped = stripSecretsFromUrlString(inStr);
  if (
    exStripped
    && exStripped === inStripped
    && hasSensitiveUrlCredentials(exStr)
    && !hasSensitiveUrlCredentials(inStr)
  ) {
    return exStr;
  }
  if (!exParsed.username && !exParsed.password) {
    return incomingUrl;
  }
  if (inParsed.username || inParsed.password) {
    return incomingUrl;
  }
  if (
    exParsed.protocol === inParsed.protocol
    && exParsed.hostname.toLowerCase() === inParsed.hostname.toLowerCase()
    && exParsed.port === inParsed.port
  ) {
    inParsed.username = exParsed.username;
    inParsed.password = exParsed.password;
    return inParsed.toString();
  }
  return incomingUrl;
}

function preserveLocalModuleSecrets(incomingModules, existingModules) {
  if (!isPlainObject(incomingModules) || !isPlainObject(existingModules)) return incomingModules;
  const merged = deepCloneJson(incomingModules);
  const prevMods = isPlainObject(existingModules.modules) ? existingModules.modules : null;
  if (!prevMods) return merged;
  merged.modules = isPlainObject(merged.modules) ? merged.modules : {};

  const prevProxy = isPlainObject(prevMods.proxy) ? prevMods.proxy : null;
  if (prevProxy) {
    if (!isPlainObject(merged.modules.proxy)) {
      merged.modules.proxy = deepCloneJson(prevProxy);
    } else {
      const nextProxy = merged.modules.proxy;
      for (const field of ['url', 'customUrl', 'proxyUrl', 'httpProxy', 'httpsProxy', 'allProxy']) {
        if (typeof prevProxy[field] === 'string' && prevProxy[field].trim()) {
          if (typeof nextProxy[field] !== 'string' || !nextProxy[field].trim()) {
            nextProxy[field] = prevProxy[field];
          } else {
            nextProxy[field] = restoreUrlCredentialsIfMissing(nextProxy[field], prevProxy[field]);
          }
        }
      }
      for (const secretField of ['username', 'password', 'token', 'apiKey', 'secret']) {
        if (
          typeof prevProxy[secretField] === 'string'
          && prevProxy[secretField].trim()
          && (typeof nextProxy[secretField] !== 'string' || !nextProxy[secretField].trim())
        ) {
          nextProxy[secretField] = prevProxy[secretField];
        }
      }
      if (prevProxy.auth !== undefined && prevProxy.auth !== null) {
        const nextAuthEmpty = nextProxy.auth === undefined
          || nextProxy.auth === null
          || (typeof nextProxy.auth === 'string' && !nextProxy.auth.trim())
          || (isPlainObject(nextProxy.auth) && Object.keys(nextProxy.auth).length === 0);
        if (nextAuthEmpty) {
          nextProxy.auth = deepCloneJson(prevProxy.auth);
        } else if (isPlainObject(prevProxy.auth) && isPlainObject(nextProxy.auth)) {
          for (const [ak, av] of Object.entries(prevProxy.auth)) {
            if (DANGEROUS_OBJECT_KEYS.has(ak)) continue;
            if (
              typeof av === 'string'
              && av.trim()
              && (typeof nextProxy.auth[ak] !== 'string' || !nextProxy.auth[ak].trim())
            ) {
              nextProxy.auth[ak] = av;
            }
          }
        }
      }
    }
  }

  for (const [modKey, prevMod] of Object.entries(prevMods)) {
    if (DANGEROUS_OBJECT_KEYS.has(modKey) || modKey === 'proxy' || !isPlainObject(prevMod)) continue;
    if (!isPlainObject(merged.modules[modKey])) continue;
    const nextMod = merged.modules[modKey];
    for (const secretKey of ['apiKey', 'api_key', 'token', 'secret']) {
      if (
        typeof prevMod[secretKey] === 'string'
        && prevMod[secretKey].trim()
        && (typeof nextMod[secretKey] !== 'string' || !nextMod[secretKey].trim())
      ) {
        nextMod[secretKey] = prevMod[secretKey];
      }
    }
  }

  return merged;
}

function resolveStarBadgeSealOptions(paths, opts = {}) {
  const o = isPlainObject(opts) ? opts : {};
  const p = isPlainObject(paths) ? paths : {};
  let effectiveSealDir = typeof o.sealDir === 'string' && o.sealDir.trim() ? o.sealDir.trim() : '';
  if (!effectiveSealDir) {
    const starBadgeMod = loadMeterStarBadgeSafe();
    const sealFilename = starBadgeMod?.CYBER_NAMEPLATE_SEAL_FILENAME || 'cyber-nameplate-seal.json';
    const stateDir = typeof o.stateDir === 'string' && o.stateDir.trim() ? o.stateDir.trim() : (p.stateDir || '');
    const settingsDir = p.settingsDir || (p.settingsPath ? path.dirname(p.settingsPath) : '');
    if (stateDir && fs.existsSync(path.join(stateDir, sealFilename))) {
      effectiveSealDir = stateDir;
    } else if (settingsDir && fs.existsSync(path.join(settingsDir, sealFilename))) {
      effectiveSealDir = settingsDir;
    } else if (stateDir) {
      effectiveSealDir = stateDir;
    } else if (settingsDir) {
      effectiveSealDir = settingsDir;
    }
  }
  return {
    ...(effectiveSealDir ? { sealDir: effectiveSealDir } : {}),
    ...(o.stateDir ? { stateDir: o.stateDir } : (p.stateDir ? { stateDir: p.stateDir } : {})),
    ...(o.settingsPath ? { settingsPath: o.settingsPath } : (p.settingsPath ? { settingsPath: p.settingsPath } : {})),
    ...(o.targetDir ? { targetDir: o.targetDir } : {}),
    ...(o.agDir ? { agDir: o.agDir } : {}),
    ...(o.machineFingerprint ? { machineFingerprint: o.machineFingerprint } : {}),
    ...(o.hostname !== undefined ? { hostname: o.hostname } : {}),
    ...(o.osUsername !== undefined ? { osUsername: o.osUsername } : {})
  };
}

function verifyClaimedStarBadgeWithLocalSeal(badge, sealOptions = {}) {
  if (!isPlainObject(badge)) return false;
  const starBadgeMod = loadMeterStarBadgeSafe();
  if (!starBadgeMod || typeof starBadgeMod.verifyStarBadgeWithSeal !== 'function') {
    return false;
  }
  const check = starBadgeMod.verifyStarBadgeWithSeal(badge, sealOptions);
  return Boolean(
    check
    && check.sealValid === true
    && check.sealMismatch !== true
    && check.badge
    && check.badge.claimed === true
  );
}

function preserveCrossDeviceLocalStarBadge(incomingSettings, existingSettings, sealOptions = {}) {
  if (!isPlainObject(incomingSettings) || !isPlainObject(existingSettings)) return incomingSettings;
  const prevUi = isPlainObject(existingSettings.uiPreferences) ? existingSettings.uiPreferences : null;
  if (!prevUi || !isPlainObject(prevUi.starBadge)) return incomingSettings;

  const starBadgeMod = loadMeterStarBadgeSafe();
  if (
    !starBadgeMod
    || typeof starBadgeMod.verifyStarBadgeWithSeal !== 'function'
    || typeof starBadgeMod.computeMachineFingerprint !== 'function'
  ) {
    return incomingSettings;
  }

  if (!verifyClaimedStarBadgeWithLocalSeal(prevUi.starBadge, sealOptions)) {
    return incomingSettings;
  }

  const nextUi = isPlainObject(incomingSettings.uiPreferences) ? incomingSettings.uiPreferences : null;
  const incomingBadge = nextUi && isPlainObject(nextUi.starBadge) ? nextUi.starBadge : null;
  const currentFp = String(starBadgeMod.computeMachineFingerprint(sealOptions) || '').trim().toLowerCase();
  const incomingFp = incomingBadge && typeof incomingBadge.machineFingerprint === 'string'
    ? incomingBadge.machineFingerprint.trim().toLowerCase()
    : '';

  const isSameMachineVerified = Boolean(
    incomingBadge
    && currentFp
    && incomingFp
    && incomingFp === currentFp
    && verifyClaimedStarBadgeWithLocalSeal(incomingBadge, sealOptions)
  );
  if (isSameMachineVerified) {
    return incomingSettings;
  }

  const merged = deepCloneJson(incomingSettings);
  merged.uiPreferences = isPlainObject(merged.uiPreferences) ? merged.uiPreferences : {};
  merged.uiPreferences.starBadge = deepCloneJson(prevUi.starBadge);
  return merged;
}

function hasLocalStarBadgeSeal(badge) {
  if (!isPlainObject(badge)) return false;
  return Boolean(
    badge.claimed === true
    || (typeof badge.seal === 'string' && badge.seal.trim())
    || (typeof badge.machineSeal === 'string' && badge.machineSeal.trim())
    || (typeof badge.token === 'string' && badge.token.trim())
    || (typeof badge.machineFingerprint === 'string' && badge.machineFingerprint.trim())
  );
}

function isEmptySecretSlot(val) {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return !val.trim() || isMaskedSecretPlaceholder(val);
  if (Array.isArray(val)) return val.length === 0;
  if (isPlainObject(val)) return Object.keys(val).length === 0;
  return false;
}

function hasNonEmptySecretValue(val) {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return Boolean(val.trim());
  if (Array.isArray(val)) return val.length > 0;
  if (isPlainObject(val)) return Object.keys(val).length > 0;
  return true;
}

function isSensitiveStringForSettingsRestore(existingVal, key = '', parentKey = '') {
  if (typeof existingVal !== 'string' || !existingVal.trim()) return false;
  if (KNOWN_SECRET_VALUE_RE.test(existingVal)) return true;
  const isWebhookContext = /webhook/i.test(key) || /webhook/i.test(parentKey);
  if (parentKey === 'webhookNotification' && key === 'url') return true;
  return hasSensitiveUrlCredentials(existingVal, { includeWebhookPath: isWebhookContext });
}

function preserveWebhookNotificationSecrets(incomingWh, existingWh, sealOptions, depth) {
  const webhookSecretStringKeys = ['secret', 'signingSecret', 'webhookSecret', 'authHeader', 'token', 'apiKey'];
  const webhookHeaderObjKeys = ['headers', 'customHeaders'];
  const prevHasAnySecret = Boolean(
    (typeof existingWh.url === 'string' && existingWh.url.trim())
    || webhookSecretStringKeys.some((k) => typeof existingWh[k] === 'string' && existingWh[k].trim())
    || webhookHeaderObjKeys.some((k) => isPlainObject(existingWh[k]) && Object.keys(existingWh[k]).length > 0)
  );
  if (!isPlainObject(incomingWh)) {
    if (prevHasAnySecret) return deepCloneJson(existingWh);
    return extractSensitiveSettingsSubtree(existingWh, 'webhookNotification', '', sealOptions, depth);
  }
  const nextWh = deepCloneJson(incomingWh);
  if (typeof existingWh.url === 'string' && existingWh.url.trim()) {
    if (typeof nextWh.url !== 'string' || !nextWh.url.trim()) {
      nextWh.url = existingWh.url;
    } else {
      nextWh.url = restoreUrlCredentialsIfMissing(nextWh.url, existingWh.url);
    }
  }
  for (const sk of webhookSecretStringKeys) {
    if (
      typeof existingWh[sk] === 'string'
      && existingWh[sk].trim()
      && isEmptySecretSlot(nextWh[sk])
    ) {
      nextWh[sk] = existingWh[sk];
    }
  }
  for (const hk of webhookHeaderObjKeys) {
    if (isPlainObject(existingWh[hk]) && Object.keys(existingWh[hk]).length > 0) {
      if (!isPlainObject(nextWh[hk]) || Object.keys(nextWh[hk]).length === 0) {
        nextWh[hk] = deepCloneJson(existingWh[hk]);
      } else {
        for (const [headerName, headerVal] of Object.entries(existingWh[hk])) {
          if (DANGEROUS_OBJECT_KEYS.has(headerName)) continue;
          if (
            typeof headerVal === 'string'
            && headerVal.trim()
            && isEmptySecretSlot(nextWh[hk][headerName])
          ) {
            nextWh[hk][headerName] = headerVal;
          }
        }
      }
    }
  }
  return mergeLocalSettingsSecretsRecursive(nextWh, existingWh, 'webhookNotification', sealOptions, depth + 1);
}

function resolveArrayItemMatchKey(item) {
  if (!isPlainObject(item)) return null;
  for (const field of ['id', 'key', 'name']) {
    if (typeof item[field] === 'string' && item[field].trim()) {
      return `${field}:${item[field].trim()}`;
    }
  }
  return null;
}

function extractSensitiveSettingsSubtree(existingNode, key = '', parentKey = '', sealOptions = null, depth = 0) {
  if (depth > 40 || existingNode === null || existingNode === undefined) return undefined;
  if (typeof existingNode === 'string') {
    return isSensitiveStringForSettingsRestore(existingNode, key, parentKey) ? existingNode : undefined;
  }
  if (Array.isArray(existingNode)) {
    return undefined;
  }
  if (!isPlainObject(existingNode)) return undefined;

  if (key === 'webhookNotification') {
    const webhookSecretStringKeys = ['secret', 'signingSecret', 'webhookSecret', 'authHeader', 'token', 'apiKey'];
    const webhookHeaderObjKeys = ['headers', 'customHeaders'];
    const hasWhSecret = Boolean(
      (typeof existingNode.url === 'string' && existingNode.url.trim())
      || webhookSecretStringKeys.some((k) => typeof existingNode[k] === 'string' && existingNode[k].trim())
      || webhookHeaderObjKeys.some((k) => isPlainObject(existingNode[k]) && Object.keys(existingNode[k]).length > 0)
    );
    if (hasWhSecret) return deepCloneJson(existingNode);
  }
  if (
    key === 'typingPredictionFx'
    && typeof existingNode.predictCustomApiKey === 'string'
    && existingNode.predictCustomApiKey.trim()
  ) {
    return deepCloneJson(existingNode);
  }
  if (
    key === 'starBadge'
    && (
      hasLocalStarBadgeSeal(existingNode)
      || (isPlainObject(sealOptions) && verifyClaimedStarBadgeWithLocalSeal(existingNode, sealOptions))
    )
  ) {
    return deepCloneJson(existingNode);
  }

  const out = {};
  let hasAny = false;
  for (const [childKey, childVal] of Object.entries(existingNode)) {
    if (DANGEROUS_OBJECT_KEYS.has(childKey)) continue;
    if (SENSITIVE_KEY_RE.test(childKey)) {
      if (hasNonEmptySecretValue(childVal)) {
        out[childKey] = deepCloneJson(childVal);
        hasAny = true;
      }
      continue;
    }
    const extracted = extractSensitiveSettingsSubtree(childVal, childKey, key, sealOptions, depth + 1);
    if (extracted !== undefined) {
      out[childKey] = extracted;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function mergeLocalSettingsArraySecrets(incomingArr, existingArr, parentKey, sealOptions, depth) {
  if (depth > 40 || !Array.isArray(incomingArr) || !Array.isArray(existingArr) || existingArr.length === 0) {
    return incomingArr;
  }
  const existingByMatchKey = new Map();
  for (const exItem of existingArr) {
    const mk = resolveArrayItemMatchKey(exItem);
    if (mk && !existingByMatchKey.has(mk)) {
      existingByMatchKey.set(mk, exItem);
    }
  }
  const sameLength = incomingArr.length === existingArr.length;
  return incomingArr.map((inItem, idx) => {
    const mk = resolveArrayItemMatchKey(inItem);
    let matchedExisting = mk ? existingByMatchKey.get(mk) : undefined;
    if (matchedExisting === undefined && sameLength) {
      matchedExisting = existingArr[idx];
    }
    if (matchedExisting === undefined) return inItem;
    if (typeof matchedExisting === 'string') {
      if (isSensitiveStringForSettingsRestore(matchedExisting, '', parentKey)) {
        if (typeof inItem !== 'string' || !inItem.trim()) return matchedExisting;
        return restoreUrlCredentialsIfMissing(inItem, matchedExisting);
      }
      return inItem;
    }
    if (isPlainObject(inItem) && isPlainObject(matchedExisting)) {
      return mergeLocalSettingsSecretsRecursive(inItem, matchedExisting, parentKey, sealOptions, depth + 1);
    }
    if (Array.isArray(inItem) && Array.isArray(matchedExisting)) {
      return mergeLocalSettingsArraySecrets(inItem, matchedExisting, parentKey, sealOptions, depth + 1);
    }
    return inItem;
  });
}

function mergeLocalSettingsSecretsRecursive(incomingObj, existingObj, parentKey = '', sealOptions = null, depth = 0) {
  if (depth > 40 || !isPlainObject(incomingObj) || !isPlainObject(existingObj)) {
    return incomingObj;
  }
  const merged = deepCloneJson(incomingObj);

  for (const [key, prevVal] of Object.entries(existingObj)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    const nextVal = merged[key];

    if (SENSITIVE_KEY_RE.test(key)) {
      if (hasNonEmptySecretValue(prevVal) && isEmptySecretSlot(nextVal)) {
        merged[key] = deepCloneJson(prevVal);
      }
      continue;
    }

    if (key === 'webhookNotification' && isPlainObject(prevVal)) {
      const preservedWh = preserveWebhookNotificationSecrets(nextVal, prevVal, sealOptions, depth + 1);
      if (preservedWh !== undefined) {
        merged[key] = preservedWh;
      }
      continue;
    }

    if (
      key === 'typingPredictionFx'
      && isPlainObject(prevVal)
      && typeof prevVal.predictCustomApiKey === 'string'
      && prevVal.predictCustomApiKey.trim()
      && !isPlainObject(nextVal)
    ) {
      merged[key] = deepCloneJson(prevVal);
      continue;
    }

    if (key === 'starBadge' && isPlainObject(prevVal)) {
      if (
        hasLocalStarBadgeSeal(prevVal)
        || (isPlainObject(sealOptions) && verifyClaimedStarBadgeWithLocalSeal(prevVal, sealOptions))
      ) {
        merged[key] = deepCloneJson(prevVal);
      }
      continue;
    }

    if (typeof prevVal === 'string') {
      if (isSensitiveStringForSettingsRestore(prevVal, key, parentKey)) {
        if (typeof nextVal !== 'string' || !nextVal.trim()) {
          merged[key] = prevVal;
        } else {
          merged[key] = restoreUrlCredentialsIfMissing(nextVal, prevVal);
        }
      }
      continue;
    }

    if (isPlainObject(prevVal)) {
      if (isPlainObject(nextVal)) {
        merged[key] = mergeLocalSettingsSecretsRecursive(nextVal, prevVal, key, sealOptions, depth + 1);
      } else if (nextVal === undefined || nextVal === null) {
        const extracted = extractSensitiveSettingsSubtree(prevVal, key, parentKey, sealOptions, depth + 1);
        if (extracted !== undefined) {
          merged[key] = extracted;
        }
      }
      continue;
    }

    if (Array.isArray(prevVal) && Array.isArray(nextVal)) {
      merged[key] = mergeLocalSettingsArraySecrets(nextVal, prevVal, key, sealOptions, depth + 1);
    }
  }

  return merged;
}

function preserveExistingLocalSettingsSecrets(incomingSettings, existingSettings, sealOptions = null) {
  if (!isPlainObject(incomingSettings) || !isPlainObject(existingSettings)) return incomingSettings;
  return mergeLocalSettingsSecretsRecursive(incomingSettings, existingSettings, '', sealOptions, 0);
}

function buildLightweightComposerDrafts(rawDrafts) {
  if (!isPlainObject(rawDrafts)) return null;
  const entriesObj = isPlainObject(rawDrafts.entries) ? rawDrafts.entries : rawDrafts;
  const cleanEntries = {};
  let usedBytes = 0;
  const sortedKeys = Object.keys(entriesObj).sort((a, b) => {
    const ta = Number(entriesObj[a]?.updatedAt || 0);
    const tb = Number(entriesObj[b]?.updatedAt || 0);
    return tb - ta;
  });
  for (const key of sortedKeys) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    const item = entriesObj[key];
    if (!isPlainObject(item)) continue;
    const text = typeof item.text === 'string' ? item.text : '';
    if (!text.trim()) continue;
    const entry = {
      text: text.length > 8192 ? text.slice(0, 8192) : text,
      updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : Date.now()
    };
    const entryBytes = Buffer.byteLength(JSON.stringify(entry), 'utf8') + Buffer.byteLength(key, 'utf8') + 16;
    if (usedBytes + entryBytes > MAX_COMPOSER_DRAFTS_BYTES) break;
    cleanEntries[key] = entry;
    usedBytes += entryBytes;
  }
  if (Object.keys(cleanEntries).length === 0) return null;
  return {
    version: rawDrafts.version || 1,
    updatedAt: rawDrafts.updatedAt || new Date().toISOString(),
    entries: cleanEntries
  };
}

function countSessionTagsEntries(rawSessionTags) {
  if (!isPlainObject(rawSessionTags)) return 0;
  const hasTagsBySession = isPlainObject(rawSessionTags.tagsBySession);
  const hasSessions = isPlainObject(rawSessionTags.sessions);
  const sessionIds = new Set();
  if (hasTagsBySession || hasSessions) {
    if (hasTagsBySession) {
      for (const [sid, val] of Object.entries(rawSessionTags.tagsBySession)) {
        if (!DANGEROUS_OBJECT_KEYS.has(sid) && (!Array.isArray(val) || val.length > 0)) {
          sessionIds.add(sid);
        }
      }
    }
    if (hasSessions) {
      for (const [sid, val] of Object.entries(rawSessionTags.sessions)) {
        if (!DANGEROUS_OBJECT_KEYS.has(sid) && (!Array.isArray(val) || val.length > 0)) {
          sessionIds.add(sid);
        }
      }
    }
    return sessionIds.size;
  }
  const metaKeys = new Set(['schemaVersion', 'version', 'updatedAt', 'tagIndex', 'sessions', 'tagsBySession']);
  for (const [k, v] of Object.entries(rawSessionTags)) {
    if (metaKeys.has(k) || DANGEROUS_OBJECT_KEYS.has(k)) continue;
    if (Array.isArray(v) && v.length > 0) {
      sessionIds.add(k);
    }
  }
  return sessionIds.size;
}

function buildSectionsSummary(bundleData, meta = {}) {
  const data = isPlainObject(bundleData) ? bundleData : {};
  const settings = isPlainObject(data.settings) ? data.settings : null;
  const modulesConfig = isPlainObject(data.modulesConfig) ? data.modulesConfig : null;
  const userMetadata = isPlainObject(data.userMetadata) ? data.userMetadata : null;
  const credentials = isPlainObject(data.credentials) ? data.credentials : null;

  const uiPrefCount = settings && isPlainObject(settings.uiPreferences)
    ? Object.keys(settings.uiPreferences).length
    : (settings ? Object.keys(settings).length : 0);
  const accountPlanCount = settings && isPlainObject(settings.accounts)
    ? Object.keys(settings.accounts).length
    : 0;
  const moduleCount = modulesConfig && isPlainObject(modulesConfig.modules)
    ? Object.keys(modulesConfig.modules).length
    : (modulesConfig ? Object.keys(modulesConfig).length : 0);

  const sessionTagCount = userMetadata ? countSessionTagsEntries(userMetadata.sessionTags) : 0;
  const sessionBatchPinnedCount = userMetadata && Array.isArray(userMetadata.sessionBatchMeta?.pinned)
    ? userMetadata.sessionBatchMeta.pinned.length
    : 0;
  const sessionBatchArchivedCount = userMetadata && Array.isArray(userMetadata.sessionBatchMeta?.archived)
    ? userMetadata.sessionBatchMeta.archived.length
    : 0;
  const sessionStatusCount = userMetadata && isPlainObject(userMetadata.sessionStatus?.entries)
    ? Object.keys(userMetadata.sessionStatus.entries).length
    : 0;
  const customPricingCount = userMetadata && isPlainObject(userMetadata.customPricing)
    ? Object.keys(userMetadata.customPricing).length
    : 0;
  const composerDraftsCount = userMetadata && isPlainObject(userMetadata.composerDrafts?.entries)
    ? Object.keys(userMetadata.composerDrafts.entries).length
    : 0;
  const bookmarksCount = (() => {
    const bm = userMetadata?.sessionBookmarks;
    if (Array.isArray(bm)) return bm.length;
    if (Array.isArray(bm?.bookmarks)) return bm.bookmarks.length;
    if (isPlainObject(bm?.bookmarks)) return Object.keys(bm.bookmarks).length;
    if (isPlainObject(bm)) return Object.keys(bm).length;
    return 0;
  })();
  const panelPresetsCount = (() => {
    const pp = userMetadata?.panelPresets;
    if (Array.isArray(pp)) return pp.length;
    if (isPlainObject(pp)) return Object.keys(pp).length;
    return 0;
  })();

  const customModelProviderCount = (() => {
    const cm = credentials?.customModels;
    if (!isPlainObject(cm)) return 0;
    if (Array.isArray(cm.providers)) return cm.providers.length;
    if (isPlainObject(cm.providers)) return Object.keys(cm.providers).length;
    return Object.keys(cm).length;
  })();
  const oauthAccountCount = (() => {
    const acc = credentials?.accounts;
    if (!isPlainObject(acc)) return 0;
    if (Array.isArray(acc.accounts)) return acc.accounts.length;
    if (isPlainObject(acc.accounts)) return Object.keys(acc.accounts).length;
    return Object.keys(acc).length;
  })();

  return {
    settings: {
      present: Boolean(settings),
      uiPreferencesCount: uiPrefCount,
      accountPlansCount: accountPlanCount
    },
    modulesConfig: {
      present: Boolean(modulesConfig),
      modulesCount: moduleCount
    },
    userMetadata: {
      present: Boolean(userMetadata && Object.keys(userMetadata).length > 0),
      sessionTagsCount: sessionTagCount,
      sessionBatchPinnedCount,
      sessionBatchArchivedCount,
      sessionStatusCount,
      customPricingCount,
      composerDraftsCount,
      sessionBookmarksCount: bookmarksCount,
      panelPresetsCount
    },
    credentials: {
      present: Boolean(credentials && (credentials.customModels || credentials.accounts)),
      included: Boolean(meta.includesCredentials),
      customModelProvidersCount: customModelProviderCount,
      oauthAccountsCount: oauthAccountCount
    }
  };
}

function sealPlainBundleWithKey(plainBundle, key, salt, iv) {
  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  cipher.setAAD(ENVELOPE_AAD);
  const plaintext = Buffer.from(JSON.stringify(plainBundle), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    schema: CONFIG_BACKUP_SCHEMA,
    encrypted: true,
    kdf: KDF_ALGORITHM,
    iterations: KDF_ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    exportedAt: plainBundle.exportedAt,
    appVersion: plainBundle.appVersion,
    platform: plainBundle.platform,
    includesCredentials: Boolean(plainBundle.includesCredentials)
  };
}

function validateEncryptInputs(plainBundle, passphrase) {
  if (!isPlainObject(plainBundle) || plainBundle.schema !== CONFIG_BACKUP_SCHEMA) {
    const err = new Error('无效的备份包结构，无法加密');
    err.code = 'ERR_INVALID_BUNDLE';
    throw err;
  }
  if (typeof passphrase !== 'string' || !passphrase) {
    const err = new Error('加密密码不能为空');
    err.code = 'ERR_BAD_PASSPHRASE';
    throw err;
  }
}

function encryptConfigBundle(plainBundle, passphrase) {
  validateEncryptInputs(plainBundle, passphrase);
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = crypto.pbkdf2Sync(passphrase, salt, KDF_ITERATIONS, KDF_KEY_BYTES, 'sha256');
  try {
    return sealPlainBundleWithKey(plainBundle, key, salt, iv);
  } finally {
    key.fill(0);
  }
}

async function encryptConfigBundleAsync(plainBundle, passphrase) {
  validateEncryptInputs(plainBundle, passphrase);
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = await pbkdf2Async(passphrase, salt, KDF_ITERATIONS, KDF_KEY_BYTES, 'sha256');
  try {
    return sealPlainBundleWithKey(plainBundle, key, salt, iv);
  } finally {
    key.fill(0);
  }
}

function decodeStrictBase64(raw, expectedBytes = null) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) return null;
  const buf = Buffer.from(trimmed, 'base64');
  if (expectedBytes !== null && buf.length !== expectedBytes) return null;
  return buf;
}

function validateEncryptedEnvelopeStructure(envelope) {
  if (!isPlainObject(envelope)) return { ok: false, error: '加密信封不是有效对象' };
  if (envelope.schema !== CONFIG_BACKUP_SCHEMA) return { ok: false, error: '备份包 Schema 不匹配' };
  if (envelope.encrypted !== true) return { ok: false, error: '加密标记缺失' };
  if (envelope.kdf !== KDF_ALGORITHM) return { ok: false, error: '不支持的密钥派生算法' };
  const iterations = Number(envelope.iterations);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) {
    return { ok: false, error: 'KDF 迭代次数无效' };
  }
  const salt = decodeStrictBase64(envelope.salt, SALT_BYTES);
  const iv = decodeStrictBase64(envelope.iv, IV_BYTES);
  const authTag = decodeStrictBase64(envelope.authTag, AUTH_TAG_BYTES);
  const ciphertext = decodeStrictBase64(envelope.ciphertext, null);
  if (!salt || !iv || !authTag || !ciphertext || ciphertext.length === 0) {
    return { ok: false, error: '加密信封字段损坏或长度非法' };
  }
  return { ok: true, iterations, salt, iv, authTag, ciphertext };
}

function finalizeDecryptedPlaintext(plaintextStr) {
  let parsed;
  try {
    parsed = JSON.parse(plaintextStr);
  } catch {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '解密后的备份内容不是有效 JSON' };
  }
  const plainCheck = validatePlainBundleStructure(parsed);
  if (!plainCheck.ok) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: plainCheck.error };
  }
  return { ok: true, bundle: sanitizePlainTree(parsed) };
}

function unsealCiphertextWithKey(envCheck, key) {
  const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, key, envCheck.iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAAD(ENVELOPE_AAD);
  decipher.setAuthTag(envCheck.authTag);
  const decrypted = Buffer.concat([decipher.update(envCheck.ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

function decryptConfigBundle(envelope, passphrase) {
  const envCheck = validateEncryptedEnvelopeStructure(envelope);
  if (!envCheck.ok) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: envCheck.error };
  }
  if (typeof passphrase !== 'string' || !passphrase) {
    return { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '该备份包已加密，请提供正确的解密密码' };
  }

  let key = null;
  let plaintextStr = '';
  try {
    key = crypto.pbkdf2Sync(passphrase, envCheck.salt, envCheck.iterations, KDF_KEY_BYTES, 'sha256');
    plaintextStr = unsealCiphertextWithKey(envCheck, key);
  } catch {
    return { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '解密密码错误或密文校验失败' };
  } finally {
    if (key) key.fill(0);
  }

  return finalizeDecryptedPlaintext(plaintextStr);
}

async function decryptConfigBundleAsync(envelope, passphrase) {
  const envCheck = validateEncryptedEnvelopeStructure(envelope);
  if (!envCheck.ok) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: envCheck.error };
  }
  if (typeof passphrase !== 'string' || !passphrase) {
    return { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '该备份包已加密，请提供正确的解密密码' };
  }

  let key = null;
  let plaintextStr = '';
  try {
    key = await pbkdf2Async(passphrase, envCheck.salt, envCheck.iterations, KDF_KEY_BYTES, 'sha256');
    plaintextStr = unsealCiphertextWithKey(envCheck, key);
  } catch {
    return { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '解密密码错误或密文校验失败' };
  } finally {
    if (key) key.fill(0);
  }

  return finalizeDecryptedPlaintext(plaintextStr);
}

function validatePlainBundleStructure(bundle) {
  if (!isPlainObject(bundle)) return { ok: false, error: '备份包必须是 JSON 对象' };
  if (bundle.schema !== CONFIG_BACKUP_SCHEMA) {
    return { ok: false, error: `不支持的备份包 Schema: ${String(bundle.schema || 'unknown')}` };
  }
  if (bundle.encrypted === true) {
    return { ok: false, error: '加密信封需先解密' };
  }
  if (!isPlainObject(bundle.data)) {
    return { ok: false, error: '备份包缺少有效 data 配置体' };
  }
  if (bundle.sections !== undefined && !Array.isArray(bundle.sections)) {
    return { ok: false, error: '备份包 sections 字段格式错误' };
  }
  return { ok: true };
}

function parseRawBundleObject(rawBundle) {
  let obj = rawBundle;
  if (typeof rawBundle === 'string') {
    const trimmed = rawBundle.trim();
    if (!trimmed) {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包内容为空' };
    }
    if (Buffer.byteLength(trimmed, 'utf8') > MAX_BUNDLE_BYTES) {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包体积超出安全上限 (768KB)' };
    }
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包 JSON 解析失败，文件可能已损坏' };
    }
  } else if (isPlainObject(rawBundle)) {
    let serializedBytes = 0;
    try {
      serializedBytes = Buffer.byteLength(JSON.stringify(rawBundle), 'utf8');
    } catch {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包对象序列化失败' };
    }
    if (serializedBytes > MAX_BUNDLE_BYTES) {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包体积超出安全上限 (768KB)' };
    }
  }
  if (!isPlainObject(obj)) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包必须是有效的 JSON 对象' };
  }
  const cleanObj = sanitizePlainTree(obj);
  if (cleanObj.schema !== CONFIG_BACKUP_SCHEMA) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: `无效的备份包 Schema: ${String(cleanObj.schema || '')}` };
  }
  return { ok: true, cleanObj };
}

function parseAndUnlockBundle(rawBundle, { passphrase = '', allowLockedPreview = false } = {}) {
  const parsedRes = parseRawBundleObject(rawBundle);
  if (!parsedRes.ok) return parsedRes;
  const cleanObj = parsedRes.cleanObj;

  if (cleanObj.encrypted === true) {
    const envCheck = validateEncryptedEnvelopeStructure(cleanObj);
    if (!envCheck.ok) {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: envCheck.error };
    }
    if (allowLockedPreview && (!passphrase || typeof passphrase !== 'string')) {
      return {
        ok: true,
        locked: true,
        envelope: cleanObj,
        plainBundle: null
      };
    }
    const dec = decryptConfigBundle(cleanObj, passphrase);
    if (!dec.ok) return dec;
    return {
      ok: true,
      locked: false,
      wasEncrypted: true,
      envelope: cleanObj,
      plainBundle: dec.bundle
    };
  }

  const plainCheck = validatePlainBundleStructure(cleanObj);
  if (!plainCheck.ok) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: plainCheck.error };
  }
  return {
    ok: true,
    locked: false,
    wasEncrypted: false,
    envelope: null,
    plainBundle: cleanObj
  };
}

async function parseAndUnlockBundleAsync(rawBundle, { passphrase = '', allowLockedPreview = false } = {}) {
  const parsedRes = parseRawBundleObject(rawBundle);
  if (!parsedRes.ok) return parsedRes;
  const cleanObj = parsedRes.cleanObj;

  if (cleanObj.encrypted === true) {
    const envCheck = validateEncryptedEnvelopeStructure(cleanObj);
    if (!envCheck.ok) {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: envCheck.error };
    }
    if (allowLockedPreview && (!passphrase || typeof passphrase !== 'string')) {
      return {
        ok: true,
        locked: true,
        envelope: cleanObj,
        plainBundle: null
      };
    }
    const dec = await decryptConfigBundleAsync(cleanObj, passphrase);
    if (!dec.ok) return dec;
    return {
      ok: true,
      locked: false,
      wasEncrypted: true,
      envelope: cleanObj,
      plainBundle: dec.bundle
    };
  }

  const plainCheck = validatePlainBundleStructure(cleanObj);
  if (!plainCheck.ok) {
    return { ok: false, code: 'ERR_INVALID_BUNDLE', error: plainCheck.error };
  }
  return {
    ok: true,
    locked: false,
    wasEncrypted: false,
    envelope: null,
    plainBundle: cleanObj
  };
}

function collectPlainConfigBundle(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const paths = resolveConfigPaths(opts);
  const includeCredentials = opts.includeCredentials === true;
  const passphrase = typeof opts.passphrase === 'string' ? opts.passphrase : '';
  const nowIso = opts.nowMs ? new Date(Number(opts.nowMs)).toISOString() : new Date().toISOString();
  const appVersion = resolveAppVersion();

  const settingsRead = readJsonFileSafe(paths.settingsPath);
  let settingsData = settingsRead.exists && settingsRead.ok && isPlainObject(settingsRead.data)
    ? settingsRead.data
    : null;
  if (settingsData && !includeCredentials) {
    settingsData = stripSensitiveSettingsForExport(settingsData);
  }

  const modulesRead = readJsonFileSafe(paths.modulesPath);
  let modulesData = modulesRead.exists && modulesRead.ok && isPlainObject(modulesRead.data)
    ? modulesRead.data
    : null;
  if (modulesData && !includeCredentials) {
    modulesData = stripSensitiveModulesForExport(modulesData);
  }

  const userMetadata = {};
  const metaSpecs = [
    ['sessionTags', paths.userMetadataPaths.sessionTags],
    ['sessionBatchMeta', paths.userMetadataPaths.sessionBatchMeta],
    ['sessionStatus', paths.userMetadataPaths.sessionStatus],
    ['customPricing', paths.userMetadataPaths.customPricing],
    ['sessionBookmarks', paths.userMetadataPaths.sessionBookmarks],
    ['panelPresets', paths.userMetadataPaths.panelPresets]
  ];
  for (const [key, filePath] of metaSpecs) {
    const r = readJsonFileSafe(filePath);
    if (r.exists && r.ok && r.data !== null) {
      userMetadata[key] = includeCredentials ? r.data : stripSensitiveSettingsForExport(r.data);
    }
  }
  const draftsRead = readJsonFileSafe(paths.userMetadataPaths.composerDrafts);
  if (draftsRead.exists && draftsRead.ok && isPlainObject(draftsRead.data)) {
    const lightDrafts = buildLightweightComposerDrafts(draftsRead.data);
    if (lightDrafts) {
      userMetadata.composerDrafts = lightDrafts;
    }
  }
  if (isPlainObject(opts.extraUserMetadata)) {
    const extraClean = sanitizePlainTree(opts.extraUserMetadata);
    if (extraClean.sessionBookmarks !== undefined && !userMetadata.sessionBookmarks) {
      userMetadata.sessionBookmarks = extraClean.sessionBookmarks;
    }
    if (extraClean.panelPresets !== undefined && !userMetadata.panelPresets) {
      userMetadata.panelPresets = extraClean.panelPresets;
    }
  }

  const data = {
    settings: settingsData,
    modulesConfig: modulesData,
    userMetadata
  };
  const sections = [];
  if (settingsData) sections.push('settings');
  if (modulesData) sections.push('modulesConfig');
  if (Object.keys(userMetadata).length > 0) sections.push('userMetadata');

  if (includeCredentials) {
    const customModelsRead = readJsonFileSafe(paths.customModelsPath);
    const accountsRead = readJsonFileSafe(paths.accountsPath);
    const credentials = {
      customModels: customModelsRead.exists && customModelsRead.ok && isPlainObject(customModelsRead.data)
        ? customModelsRead.data
        : null,
      accounts: accountsRead.exists && accountsRead.ok && isPlainObject(accountsRead.data)
        ? accountsRead.data
        : null
    };
    data.credentials = credentials;
    sections.push('credentials');
  }

  const plainBundle = {
    schema: CONFIG_BACKUP_SCHEMA,
    exportedAt: nowIso,
    appVersion,
    platform: paths.platform,
    includesCredentials: includeCredentials,
    encrypted: false,
    sections,
    data
  };

  return {
    plainBundle,
    passphrase,
    nowIso,
    appVersion,
    platform: paths.platform,
    includeCredentials,
    sections
  };
}

function buildExportResult(collected, finalBundle) {
  const { passphrase, nowIso, appVersion, platform, includeCredentials, sections } = collected;
  const serializedBytes = Buffer.byteLength(JSON.stringify(finalBundle), 'utf8');
  const stamp = nowIso.replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  const fileName = `antigravity-config-backup-${stamp}${passphrase ? '.enc' : ''}.json`;

  return {
    ok: true,
    fileName,
    bundle: finalBundle,
    meta: {
      schema: CONFIG_BACKUP_SCHEMA,
      exportedAt: nowIso,
      appVersion,
      platform,
      includesCredentials: includeCredentials,
      encrypted: Boolean(passphrase),
      sections,
      sizeBytes: serializedBytes
    }
  };
}

function exportConfigBundle(options = {}) {
  const collected = collectPlainConfigBundle(options);
  const finalBundle = collected.passphrase
    ? encryptConfigBundle(collected.plainBundle, collected.passphrase)
    : collected.plainBundle;
  return buildExportResult(collected, finalBundle);
}

async function exportConfigBundleAsync(options = {}) {
  const collected = collectPlainConfigBundle(options);
  const finalBundle = collected.passphrase
    ? await encryptConfigBundleAsync(collected.plainBundle, collected.passphrase)
    : collected.plainBundle;
  return buildExportResult(collected, finalBundle);
}

function previewConfigBundle(rawBundle, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const passphrase = typeof opts.passphrase === 'string' ? opts.passphrase : '';
  const unlocked = parseAndUnlockBundle(rawBundle, { passphrase, allowLockedPreview: true });
  if (!unlocked.ok) {
    return {
      ok: false,
      code: unlocked.code,
      error: unlocked.error
    };
  }
  if (unlocked.locked) {
    const env = unlocked.envelope;
    return {
      ok: true,
      requiresPassphrase: true,
      meta: {
        schema: env.schema,
        exportedAt: env.exportedAt || null,
        appVersion: env.appVersion || null,
        platform: env.platform || null,
        includesCredentials: Boolean(env.includesCredentials),
        encrypted: true,
        sections: []
      },
      sectionsSummary: {
        encrypted: true,
        requiresPassphrase: true
      }
    };
  }
  const plain = unlocked.plainBundle;
  const meta = {
    schema: plain.schema,
    exportedAt: plain.exportedAt || null,
    appVersion: plain.appVersion || null,
    platform: plain.platform || null,
    includesCredentials: Boolean(plain.includesCredentials),
    encrypted: Boolean(unlocked.wasEncrypted),
    sections: Array.isArray(plain.sections) ? plain.sections.slice() : Object.keys(plain.data || {})
  };
  return {
    ok: true,
    requiresPassphrase: false,
    meta,
    sectionsSummary: buildSectionsSummary(plain.data, meta)
  };
}

function generateSnapshotId(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const stamp = [
    d.getUTCFullYear(),
    pad(d.getUTCMonth() + 1),
    pad(d.getUTCDate()),
    '-',
    pad(d.getUTCHours()),
    pad(d.getUTCMinutes()),
    pad(d.getUTCSeconds()),
    pad(d.getUTCMilliseconds(), 3)
  ].join('');
  const rand = crypto.randomBytes(3).toString('hex');
  return `snap-${stamp}-${rand}`;
}

function createRollingSnapshot(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const paths = resolveConfigPaths(opts);
  const reason = typeof opts.reason === 'string' && opts.reason.trim()
    ? opts.reason.trim().slice(0, 64)
    : 'pre-import';
  const maxSnapshots = Number.isInteger(opts.maxSnapshots) && opts.maxSnapshots >= 1
    ? opts.maxSnapshots
    : MAX_ROLLING_SNAPSHOTS;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const id = generateSnapshotId(nowMs);
  const appVersion = resolveAppVersion();

  let unreadableFailure = null;
  const readSnapshotItem = (filePath) => {
    if (unreadableFailure) {
      return { existed: false, data: null };
    }
    const r = readJsonFileSafe(filePath);
    if (!r.ok || (r.exists && r.data == null)) {
      unreadableFailure = {
        filePath,
        readError: r.readError || null,
        parseError: r.parseError || null
      };
      return { existed: true, data: null };
    }
    return {
      existed: Boolean(r.exists),
      data: r.exists && r.ok ? r.data : null
    };
  };

  const snapshotPayload = {
    schema: 'ag-config-snapshot/v1',
    id,
    createdAt,
    reason,
    appVersion,
    platform: paths.platform,
    files: {
      settings: readSnapshotItem(paths.settingsPath),
      modulesConfig: readSnapshotItem(paths.modulesPath),
      customModels: readSnapshotItem(paths.customModelsPath),
      accounts: readSnapshotItem(paths.accountsPath),
      userMetadata: {
        sessionTags: readSnapshotItem(paths.userMetadataPaths.sessionTags),
        sessionBatchMeta: readSnapshotItem(paths.userMetadataPaths.sessionBatchMeta),
        sessionStatus: readSnapshotItem(paths.userMetadataPaths.sessionStatus),
        customPricing: readSnapshotItem(paths.userMetadataPaths.customPricing),
        composerDrafts: readSnapshotItem(paths.userMetadataPaths.composerDrafts),
        sessionBookmarks: readSnapshotItem(paths.userMetadataPaths.sessionBookmarks),
        panelPresets: readSnapshotItem(paths.userMetadataPaths.panelPresets)
      }
    }
  };

  if (unreadableFailure) {
    const failureCode = unreadableFailure.readError?.code || unreadableFailure.parseError?.code || 'UNREADABLE';
    return {
      ok: false,
      code: 'ERR_SNAPSHOT_SOURCE_UNREADABLE',
      filePath: unreadableFailure.filePath,
      readError: unreadableFailure.readError,
      parseError: unreadableFailure.parseError,
      error: `创建安全快照中止：本地配置文件不可读或已损坏 (${path.basename(unreadableFailure.filePath)}: ${failureCode})`
    };
  }

  fs.mkdirSync(paths.snapshotsDir, { recursive: true, mode: 0o700 });
  const snapFilePath = path.join(paths.snapshotsDir, `${id}.json`);
  const writeRes = atomicWriteJsonFile(snapFilePath, snapshotPayload, { mode: 0o600, dirMode: 0o700 });
  if (!writeRes.ok) {
    return { ok: false, code: 'ERR_SNAPSHOT_WRITE_FAILED', error: writeRes.error || '创建回滚快照失败' };
  }

  const prunedIds = pruneRollingSnapshots(paths.snapshotsDir, maxSnapshots);

  return {
    ok: true,
    id,
    snapshotId: id,
    createdAt,
    reason,
    sizeBytes: writeRes.bytes,
    appVersion,
    prunedIds
  };
}

function pruneRollingSnapshots(snapshotsDir, maxSnapshots = MAX_ROLLING_SNAPSHOTS) {
  const pruned = [];
  if (!snapshotsDir || !fs.existsSync(snapshotsDir)) return pruned;
  try {
    const entries = fs.readdirSync(snapshotsDir, { withFileTypes: true })
      .filter((ent) => ent.isFile() && ent.name.endsWith('.json') && SAFE_SNAPSHOT_ID_RE.test(ent.name.slice(0, -5)));
    if (entries.length <= maxSnapshots) return pruned;

    const detailed = entries.map((ent) => {
      const fullPath = path.join(snapshotsDir, ent.name);
      const id = ent.name.slice(0, -5);
      let sortTime = 0;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const t = Date.parse(parsed?.createdAt || '');
        if (Number.isFinite(t)) sortTime = t;
      } catch { }
      if (!sortTime) {
        try { sortTime = fs.statSync(fullPath).mtimeMs || 0; } catch { }
      }
      return { id, fullPath, sortTime };
    });

    detailed.sort((a, b) => (b.sortTime - a.sortTime) || b.id.localeCompare(a.id));
    for (let i = maxSnapshots; i < detailed.length; i += 1) {
      try {
        fs.unlinkSync(detailed[i].fullPath);
        pruned.push(detailed[i].id);
      } catch { }
    }
  } catch { }
  return pruned;
}

function listConfigSnapshots(options = {}) {
  const paths = resolveConfigPaths(options);
  if (!fs.existsSync(paths.snapshotsDir)) {
    return { ok: true, snapshots: [] };
  }
  const snapshots = [];
  try {
    const entries = fs.readdirSync(paths.snapshotsDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
      const id = ent.name.slice(0, -5);
      if (!SAFE_SNAPSHOT_ID_RE.test(id)) continue;
      const fullPath = path.join(paths.snapshotsDir, ent.name);
      try {
        const st = fs.statSync(fullPath);
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        snapshots.push({
          id: parsed?.id || id,
          createdAt: parsed?.createdAt || new Date(st.mtimeMs).toISOString(),
          reason: parsed?.reason || 'unknown',
          sizeBytes: st.size,
          appVersion: parsed?.appVersion || 'unknown'
        });
      } catch { }
    }
  } catch { }

  snapshots.sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    return (tb - ta) || b.id.localeCompare(a.id);
  });
  return { ok: true, snapshots };
}

function withTargetFileLock(targetPath, fn, options = {}) {
  const storageMod = isPlainObject(options.storageMod) ? options.storageMod : loadMeterStorageSafe();
  if (storageMod && typeof storageMod.withFileLockSync === 'function' && targetPath) {
    const resolved = path.resolve(targetPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true, ...(options.dirMode ? { mode: options.dirMode } : {}) });
    if (options.fileLockOptions !== undefined) {
      return storageMod.withFileLockSync(resolved, () => fn(storageMod), options.fileLockOptions);
    }
    return storageMod.withFileLockSync(resolved, () => fn(storageMod));
  }
  return fn(storageMod);
}

function restoreConfigSnapshot(snapshotId, options = {}) {
  const cleanId = typeof snapshotId === 'string' ? snapshotId.trim() : '';
  if (!SAFE_SNAPSHOT_ID_RE.test(cleanId)) {
    return { ok: false, code: 'ERR_INVALID_SNAPSHOT_ID', error: '无效的快照 ID' };
  }
  const paths = resolveConfigPaths(options);
  const snapPath = path.join(paths.snapshotsDir, `${cleanId}.json`);
  if (!fs.existsSync(snapPath)) {
    return { ok: false, code: 'ERR_SNAPSHOT_NOT_FOUND', error: `未找到指定快照: ${cleanId}` };
  }
  const snapRead = readJsonFileSafe(snapPath);
  if (!snapRead.ok || !isPlainObject(snapRead.data) || !isPlainObject(snapRead.data.files)) {
    return { ok: false, code: 'ERR_INVALID_SNAPSHOT', error: '快照文件内容损坏，无法回滚' };
  }

  const files = snapRead.data.files;
  const skippedUnrestorableFiles = [];
  const checkUnrestorable = (entry, targetPath, section) => {
    if (isPlainObject(entry) && entry.existed === true && (entry.data === null || entry.data === undefined)) {
      skippedUnrestorableFiles.push({
        section,
        file: path.basename(targetPath)
      });
    }
  };
  checkUnrestorable(files.settings, paths.settingsPath, 'settings');
  checkUnrestorable(files.modulesConfig, paths.modulesPath, 'modulesConfig');
  if (isPlainObject(files.userMetadata)) {
    for (const [metaKey, metaPath] of Object.entries(paths.userMetadataPaths)) {
      checkUnrestorable(files.userMetadata[metaKey], metaPath, `userMetadata.${metaKey}`);
    }
  }
  checkUnrestorable(files.customModels, paths.customModelsPath, 'credentials.customModels');
  checkUnrestorable(files.accounts, paths.accountsPath, 'credentials.accounts');

  if (skippedUnrestorableFiles.length > 0) {
    const fileList = skippedUnrestorableFiles.map((item) => item.file).join(', ');
    return {
      ok: false,
      code: 'ERR_SNAPSHOT_UNRESTORABLE_ENTRIES',
      error: `快照包含无法恢复的空数据条目 (${fileList})，已中止回滚`,
      restoredId: cleanId,
      restoredSections: [],
      skippedUnrestorableFiles
    };
  }

  const restoredSections = [];
  const failedFiles = [];
  const baseWriteOpts = extractAtomicWriteOptions(options);

  const isTargetAlreadyMatchingSnapshot = (entry, targetPath) => {
    if (entry.existed === false) {
      return !fs.existsSync(targetPath);
    }
    const current = readJsonFileSafe(targetPath);
    if (!current.exists || !current.ok) return false;
    try {
      return JSON.stringify(current.data) === JSON.stringify(entry.data);
    } catch {
      return false;
    }
  };

  const applyRestoredFile = (entry, targetPath, writeOpts = {}) => {
    if (!isPlainObject(entry)) return false;
    try {
      if (isTargetAlreadyMatchingSnapshot(entry, targetPath)) {
        return true;
      }
      if (entry.existed && entry.data !== null && entry.data !== undefined) {
        return withTargetFileLock(targetPath, () => {
          const res = atomicWriteJsonFile(targetPath, entry.data, { ...baseWriteOpts, ...writeOpts });
          if (!res.ok) throw new Error(res.error || `写入 ${path.basename(targetPath)} 失败`);
          return true;
        }, options);
      }
      if (entry.existed === false) {
        return withTargetFileLock(targetPath, () => {
          removeFileIfExists(targetPath);
          return true;
        }, options);
      }
    } catch (err) {
      failedFiles.push({
        path: targetPath,
        error: err?.message || `回滚 ${path.basename(targetPath)} 失败`
      });
    }
    return false;
  };

  if (applyRestoredFile(files.settings, paths.settingsPath)) restoredSections.push('settings');
  if (applyRestoredFile(files.modulesConfig, paths.modulesPath)) restoredSections.push('modulesConfig');
  if (isPlainObject(files.userMetadata)) {
    let metaChanged = false;
    for (const [metaKey, metaPath] of Object.entries(paths.userMetadataPaths)) {
      if (applyRestoredFile(files.userMetadata[metaKey], metaPath)) {
        metaChanged = true;
        if (metaKey === 'sessionBookmarks') {
          try { require('./meter-session-bookmarks').invalidateSessionBookmarksCache(metaPath); } catch { }
        }
      }
    }
    if (metaChanged) restoredSections.push('userMetadata');
  }
  let credChanged = false;
  if (applyRestoredFile(files.customModels, paths.customModelsPath, { mode: 0o600 })) credChanged = true;
  if (applyRestoredFile(files.accounts, paths.accountsPath, { mode: 0o600 })) credChanged = true;
  if (credChanged) restoredSections.push('credentials');

  if (failedFiles.length > 0) {
    return {
      ok: false,
      code: 'ERR_SNAPSHOT_RESTORE_FAILED',
      error: failedFiles.map((f) => f.error).join('; ') || '回滚快照失败',
      restoredSections,
      failedFiles
    };
  }

  return {
    ok: true,
    restoredId: cleanId,
    restoredSections
  };
}

function isVerifiedEncryptedCredentialsBundle(unlocked, passphrase) {
  if (!isPlainObject(unlocked) || unlocked.wasEncrypted !== true) return false;
  if (!isPlainObject(unlocked.envelope) || unlocked.envelope.encrypted !== true) return false;
  if (typeof passphrase !== 'string' || !passphrase) return false;
  const plain = isPlainObject(unlocked.plainBundle) ? unlocked.plainBundle : null;
  if (!plain || plain.includesCredentials !== true) return false;
  const hasCredentialsSection = Array.isArray(plain.sections) && plain.sections.includes('credentials');
  const hasCredentialsObject = isPlainObject(plain.data?.credentials);
  return Boolean(
    unlocked.envelope.includesCredentials === true
    || hasCredentialsSection
    || hasCredentialsObject
  );
}

function applyUnlockedConfigBundle(unlocked, opts) {
  const paths = resolveConfigPaths(opts);
  const plain = unlocked.plainBundle;
  const data = isPlainObject(plain.data) ? plain.data : {};
  const writeOpts = extractAtomicWriteOptions(opts);
  const starBadgeSealOpts = resolveStarBadgeSealOptions(paths, opts);

  const effectiveIncludeCredentials = opts.includeCredentials === false
    ? Boolean(
      opts.autoAllowEncryptedCredentials === true
      && isVerifiedEncryptedCredentialsBundle(unlocked, opts.passphrase)
    )
    : true;

  const allowImportCredentials = Boolean(
    isPlainObject(data.credentials)
    && effectiveIncludeCredentials
  );

  let snapshotId = null;
  if (opts.createSnapshot !== false) {
    const snap = createRollingSnapshot({
      ...opts,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      reason: opts.reason || 'pre-import'
    });
    if (!snap.ok) {
      return {
        ok: false,
        code: snap.code || 'ERR_SNAPSHOT_WRITE_FAILED',
        error: snap.error,
        ...(snap.filePath ? { filePath: snap.filePath } : {}),
        ...(snap.readError ? { readError: snap.readError } : {}),
        ...(snap.parseError ? { parseError: snap.parseError } : {})
      };
    }
    snapshotId = snap.id;
  }

  const appliedSections = [];

  try {
    if (isPlainObject(data.settings)) {
      withTargetFileLock(paths.settingsPath, () => {
        let nextSettings = sanitizePlainTree(data.settings);
        if (!effectiveIncludeCredentials) {
          nextSettings = stripSensitiveSettingsForExport(nextSettings);
        }
        const existingSettingsRead = readJsonFileSafe(paths.settingsPath);
        const existingSettingsData = (
          existingSettingsRead.exists
          && existingSettingsRead.ok
          && isPlainObject(existingSettingsRead.data)
        ) ? existingSettingsRead.data : null;
        if (existingSettingsData) {
          if (!plain.includesCredentials || !effectiveIncludeCredentials) {
            nextSettings = preserveExistingLocalSettingsSecrets(nextSettings, existingSettingsData, starBadgeSealOpts);
          } else {
            nextSettings = preserveCrossDeviceLocalStarBadge(nextSettings, existingSettingsData, starBadgeSealOpts);
          }
        }
        const wRes = atomicWriteJsonFile(paths.settingsPath, nextSettings, writeOpts);
        if (!wRes.ok) throw new Error(wRes.error || '写入 settings 失败');
      }, opts);
      appliedSections.push('settings');
    }

    if (isPlainObject(data.modulesConfig)) {
      withTargetFileLock(paths.modulesPath, () => {
        let nextModules = sanitizePlainTree(data.modulesConfig);
        if (!effectiveIncludeCredentials) {
          nextModules = stripSensitiveModulesForExport(nextModules);
        }
        if (!plain.includesCredentials || !effectiveIncludeCredentials) {
          const existingModulesRead = readJsonFileSafe(paths.modulesPath);
          if (existingModulesRead.exists && existingModulesRead.ok && isPlainObject(existingModulesRead.data)) {
            nextModules = preserveLocalModuleSecrets(nextModules, existingModulesRead.data);
          }
        }
        const wRes = atomicWriteJsonFile(paths.modulesPath, nextModules, writeOpts);
        if (!wRes.ok) throw new Error(wRes.error || '写入 modulesConfig 失败');
      }, opts);
      appliedSections.push('modulesConfig');
    }

    if (isPlainObject(data.userMetadata)) {
      let anyMetaWritten = false;
      for (const [metaKey, metaPath] of Object.entries(paths.userMetadataPaths)) {
        const val = data.userMetadata[metaKey];
        if (val !== undefined && val !== null) {
          withTargetFileLock(metaPath, () => {
            let cleanMetaVal = sanitizePlainTree(val);
            if (!effectiveIncludeCredentials && plain.includesCredentials && metaKey !== 'composerDrafts') {
              cleanMetaVal = stripSensitiveSettingsForExport(cleanMetaVal);
            }
            if (metaKey === 'sessionStatus') {
              if (!isPlainObject(cleanMetaVal)) return;
              const existingMetaRead = readJsonFileSafe(metaPath);
              if (existingMetaRead.exists && (!existingMetaRead.ok || !isPlainObject(existingMetaRead.data))) {
                throw new Error(
                  existingMetaRead.readError?.message
                  || existingMetaRead.parseError?.message
                  || '读取本地 sessionStatus 失败，已中止合并'
                );
              }
              const existingLocalDoc = existingMetaRead.exists ? existingMetaRead.data : null;
              cleanMetaVal = mergeSessionStatusForSync(existingLocalDoc, cleanMetaVal);
            }
            const wRes = atomicWriteJsonFile(metaPath, cleanMetaVal, writeOpts);
            if (!wRes.ok) throw new Error(wRes.error || `写入 ${metaKey} 失败`);
          }, opts);
          if (metaKey === 'sessionBookmarks') {
            try { require('./meter-session-bookmarks').invalidateSessionBookmarksCache(metaPath); } catch { }
          }
          anyMetaWritten = true;
        }
      }
      if (anyMetaWritten) appliedSections.push('userMetadata');
    }

    if (allowImportCredentials) {
      let anyCredWritten = false;
      if (isPlainObject(data.credentials.customModels)) {
        withTargetFileLock(paths.customModelsPath, () => {
          const wRes = atomicWriteJsonFile(
            paths.customModelsPath,
            sanitizePlainTree(data.credentials.customModels),
            { ...writeOpts, mode: 0o600 }
          );
          if (!wRes.ok) throw new Error(wRes.error || '写入 customModels 失败');
        }, opts);
        anyCredWritten = true;
      }
      if (isPlainObject(data.credentials.accounts)) {
        withTargetFileLock(paths.accountsPath, () => {
          const wRes = atomicWriteJsonFile(
            paths.accountsPath,
            sanitizePlainTree(data.credentials.accounts),
            { ...writeOpts, mode: 0o600 }
          );
          if (!wRes.ok) throw new Error(wRes.error || '写入 accounts 失败');
        }, opts);
        anyCredWritten = true;
      }
      if (anyCredWritten) appliedSections.push('credentials');
    }
  } catch (err) {
    let rollbackRes = null;
    if (snapshotId) {
      const rollbackOpts = {
        ...opts,
        stateDir: paths.stateDir,
        settingsPath: paths.settingsPath,
        modulesPath: paths.modulesPath,
        customModelsPath: paths.customModelsPath,
        accountsPath: paths.accountsPath,
        ...(opts.rollbackFs ? { fs: opts.rollbackFs } : {})
      };
      try {
        rollbackRes = restoreConfigSnapshot(snapshotId, rollbackOpts);
      } catch (rbErr) {
        rollbackRes = { ok: false, error: rbErr?.message || 'rollback_failed' };
      }
    }
    return {
      ok: false,
      code: 'ERR_IMPORT_WRITE_FAILED',
      error: err?.message || '导入配置写入失败',
      snapshotId,
      rolledBack: Boolean(rollbackRes && rollbackRes.ok),
      ...(rollbackRes && !rollbackRes.ok ? { rollbackError: rollbackRes.error } : {})
    };
  }

  return {
    ok: true,
    snapshotId,
    appliedSections,
    meta: {
      schema: plain.schema,
      exportedAt: plain.exportedAt || null,
      appVersion: plain.appVersion || null,
      platform: plain.platform || null,
      includesCredentials: Boolean(plain.includesCredentials),
      encrypted: Boolean(unlocked.wasEncrypted),
      sections: Array.isArray(plain.sections) ? plain.sections.slice() : appliedSections.slice()
    }
  };
}

function importConfigBundle(rawBundle, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const passphrase = typeof opts.passphrase === 'string' ? opts.passphrase : '';
  const unlocked = parseAndUnlockBundle(rawBundle, { passphrase, allowLockedPreview: false });
  if (!unlocked.ok) {
    return { ok: false, code: unlocked.code, error: unlocked.error };
  }
  return applyUnlockedConfigBundle(unlocked, opts);
}

async function importConfigBundleAsync(rawBundle, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const passphrase = typeof opts.passphrase === 'string' ? opts.passphrase : '';
  const unlocked = await parseAndUnlockBundleAsync(rawBundle, { passphrase, allowLockedPreview: false });
  if (!unlocked.ok) {
    return { ok: false, code: unlocked.code, error: unlocked.error };
  }
  return applyUnlockedConfigBundle(unlocked, opts);
}

function createDefaultSyncSettings() {
  return {
    version: 1,
    config: {
      provider: 'none',
      enabled: false,
      autoSync: false,
      includeCredentials: false,
      encryptionPassphrase: '',
      folderPath: '',
      gistId: '',
      gistToken: '',
      webdavUrl: '',
      webdavUsername: '',
      webdavPassword: ''
    },
    state: {
      lastPushAt: null,
      lastPullAt: null,
      lastError: null,
      remoteUpdatedAt: null
    }
  };
}

function loadRawSyncSettings(options = {}) {
  const paths = resolveConfigPaths(options);
  const def = createDefaultSyncSettings();
  const readRes = readJsonFileSafe(paths.syncSettingsPath);
  if (!readRes.exists || !readRes.ok || !isPlainObject(readRes.data)) {
    return { paths, record: def };
  }
  const srcCfg = isPlainObject(readRes.data.config) ? readRes.data.config : {};
  const srcState = isPlainObject(readRes.data.state) ? readRes.data.state : {};
  const provider = VALID_SYNC_PROVIDERS.has(String(srcCfg.provider || '').trim().toLowerCase())
    ? String(srcCfg.provider).trim().toLowerCase()
    : 'none';
  return {
    paths,
    record: {
      version: 1,
      config: {
        provider,
        enabled: srcCfg.enabled === true,
        autoSync: srcCfg.autoSync === true || srcCfg.autoSyncOnChange === true,
        includeCredentials: srcCfg.includeCredentials === true,
        encryptionPassphrase: typeof srcCfg.encryptionPassphrase === 'string' ? srcCfg.encryptionPassphrase : '',
        folderPath: typeof srcCfg.folderPath === 'string' ? srcCfg.folderPath : '',
        gistId: typeof srcCfg.gistId === 'string' ? srcCfg.gistId : '',
        gistToken: typeof srcCfg.gistToken === 'string' ? srcCfg.gistToken : '',
        webdavUrl: typeof srcCfg.webdavUrl === 'string' ? srcCfg.webdavUrl : '',
        webdavUsername: typeof srcCfg.webdavUsername === 'string' ? srcCfg.webdavUsername : '',
        webdavPassword: typeof srcCfg.webdavPassword === 'string' ? srcCfg.webdavPassword : ''
      },
      state: {
        lastPushAt: typeof srcState.lastPushAt === 'string' ? srcState.lastPushAt : null,
        lastPullAt: typeof srcState.lastPullAt === 'string' ? srcState.lastPullAt : null,
        lastError: typeof srcState.lastError === 'string' ? srcState.lastError : null,
        remoteUpdatedAt: typeof srcState.remoteUpdatedAt === 'string' ? srcState.remoteUpdatedAt : null
      }
    }
  };
}

function writeSyncSettingsRecordUnlocked(paths, record, storageMod = null) {
  if (storageMod && typeof storageMod.safeWriteJsonSync === 'function') {
    const res = storageMod.safeWriteJsonSync(paths.syncSettingsPath, record, { mode: 0o600 });
    if (res && res.ok) {
      invalidateDownstreamCaches(paths.syncSettingsPath);
      return res;
    }
    if (res && res.ok === false) {
      return res;
    }
  }
  return atomicWriteJsonFile(paths.syncSettingsPath, record, { mode: 0o600 });
}

function withSyncSettingsFileLock(paths, fn) {
  const storageMod = loadMeterStorageSafe();
  if (storageMod && typeof storageMod.withFileLockSync === 'function') {
    fs.mkdirSync(path.dirname(paths.syncSettingsPath), { recursive: true, mode: 0o700 });
    return storageMod.withFileLockSync(paths.syncSettingsPath, () => fn(storageMod));
  }
  return fn(storageMod);
}

function mergeAndPersistSyncState(paths, statePatch = {}, configPatch = null) {
  return withSyncSettingsFileLock(paths, (storageMod) => {
    const latest = loadRawSyncSettings({
      stateDir: paths.stateDir,
      env: paths.env,
      platform: paths.platform
    }).record;
    if (typeof configPatch === 'function') {
      configPatch(latest.config);
    } else if (isPlainObject(configPatch)) {
      Object.assign(latest.config, configPatch);
    }
    if (typeof statePatch === 'function') {
      statePatch(latest.state);
    } else if (isPlainObject(statePatch)) {
      Object.assign(latest.state, statePatch);
    }
    latest.updatedAt = new Date().toISOString();
    return writeSyncSettingsRecordUnlocked(paths, latest, storageMod);
  });
}

function readReusableCommunityGithubToken(paths, options = {}) {
  try {
    const communityMod = loadCommunitySubmitSafe();
    if (communityMod && typeof communityMod.readSavedOAuthRecord === 'function') {
      const rec = communityMod.readSavedOAuthRecord({
        stateDir: paths.stateDir,
        oauthStorePath: paths.communityOAuthPath
      });
      if (rec && typeof rec.token === 'string' && rec.token.trim()) {
        return rec.token.trim();
      }
    } else if (fs.existsSync(paths.communityOAuthPath)) {
      const r = readJsonFileSafe(paths.communityOAuthPath);
      const tok = typeof r.data?.token === 'string' ? r.data.token.trim()
        : (typeof r.data?.accessToken === 'string' ? r.data.accessToken.trim() : '');
      if (tok) return tok;
    }
  } catch { }

  try {
    const settingsRead = readJsonFileSafe(paths.settingsPath);
    const pat = settingsRead.ok && typeof settingsRead.data?.uiPreferences?.communityGithubPat === 'string'
      ? settingsRead.data.uiPreferences.communityGithubPat.trim()
      : '';
    if (pat && !isMaskedSecretPlaceholder(pat)) {
      return pat;
    }
  } catch { }

  if (typeof options.readCommunityGithubToken === 'function') {
    try {
      const extra = String(options.readCommunityGithubToken() || '').trim();
      if (extra) return extra;
    } catch { }
  }
  return '';
}

function validateSyncFolderPath(rawPath, platform = process.platform) {
  const trimmed = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!trimmed) {
    return { ok: false, code: 'ERR_INVALID_FOLDER_PATH', error: '请填写有效的同步目录路径' };
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, code: 'ERR_INVALID_FOLDER_PATH', error: '同步目录路径包含非法控制字符' };
  }
  if (/^\\\\[?.]\\/.test(trimmed) || /^\\\\[^\\]+\\?$/.test(trimmed)) {
    return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: '禁止使用系统设备路径或无效 UNC 根路径' };
  }

  const isWinStyle = platform === 'win32' || /^[A-Za-z]:[\\/]/.test(trimmed);
  const pathMod = isWinStyle ? path.win32 : path.posix;
  if (!pathMod.isAbsolute(trimmed)) {
    return { ok: false, code: 'ERR_INVALID_FOLDER_PATH', error: '同步目录必须是绝对路径' };
  }
  const normalized = pathMod.normalize(trimmed);
  const root = pathMod.parse(normalized).root;

  if (normalizePathCompare(normalized, isWinStyle ? 'win32' : 'posix') === normalizePathCompare(root, isWinStyle ? 'win32' : 'posix')) {
    return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: '禁止将磁盘根目录作为同步目录，请选择独立子文件夹' };
  }

  if (isWinStyle) {
    const lower = normalized.replace(/\\+$/, '').toLowerCase();
    const forbiddenExactOrPrefix = [
      'c:\\windows',
      'c:\\program files',
      'c:\\program files (x86)',
      'c:\\programdata'
    ];
    for (const bad of forbiddenExactOrPrefix) {
      if (lower === bad || lower.startsWith(`${bad}\\`)) {
        return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: `禁止将系统核心目录 (${normalized}) 作为同步目录` };
      }
    }
    if (/^[a-z]:\\users$/i.test(lower)) {
      return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: '禁止将 Users 根目录直接作为同步目录，请选择个人子目录' };
    }
  } else {
    const trimmedPosix = normalized.replace(/\/+$/, '') || '/';
    const forbiddenPrefixes = [
      '/bin', '/sbin', '/usr', '/etc', '/sys', '/proc', '/dev', '/boot', '/lib', '/lib64',
      '/System', '/Library', '/Applications',
      '/var/log', '/var/db', '/var/run', '/var/lib', '/var/spool', '/var/mail', '/var/backups', '/var/cache', '/var/root'
    ];
    for (const bad of forbiddenPrefixes) {
      if (trimmedPosix === bad || trimmedPosix.startsWith(`${bad}/`)) {
        return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: `禁止将系统目录 (${trimmedPosix}) 作为同步目录` };
      }
    }
    if (trimmedPosix === '/var' || trimmedPosix === '/private/var' || trimmedPosix === '/Users' || trimmedPosix === '/home' || trimmedPosix === '/root') {
      return { ok: false, code: 'ERR_DANGEROUS_FOLDER_PATH', error: '禁止将系统或用户根目录直接作为同步目录，请选择个人子目录' };
    }
  }

  return { ok: true, folderPath: normalized };
}

function parseIpv6ToBytes(ipStr) {
  if (net.isIP(ipStr) !== 6) return null;
  let normalized = ipStr.toLowerCase();
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon >= 0 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    if (net.isIP(ipv4Tail) !== 4) return null;
    const octets = ipv4Tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;
  let groups;
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill('0'), ...right];
  } else {
    groups = normalized.split(':');
    if (groups.length !== 8) return null;
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    const g = groups[i];
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const val = parseInt(g, 16);
    bytes[i * 2] = (val >> 8) & 0xff;
    bytes[i * 2 + 1] = val & 0xff;
  }
  return bytes;
}

function isCloudMetadataHostname(rawHost) {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return false;
  return (
    host === 'metadata.google.internal'
    || host.endsWith('.metadata.google.internal')
    || host === 'metadata.goog'
    || host.endsWith('.metadata.goog')
    || host === 'metadata.nic.google'
    || host === 'metadata.azure.internal'
    || host.endsWith('.metadata.azure.internal')
    || host === 'metadata.azure.com'
    || host.endsWith('.metadata.azure.com')
    || host === 'metadata.azure.cn'
    || host.endsWith('.metadata.azure.cn')
    || host === 'metadata.aws.internal'
    || host.endsWith('.metadata.aws.internal')
    || host === 'instance-data'
    || host.endsWith('.instance-data')
    || host === 'instance-data.ec2.internal'
    || host.endsWith('.instance-data.ec2.internal')
    || host === 'metadata'
    || host === 'metadata.internal'
    || host === 'metadata.tencentyun.com'
    || host === 'metadata.aliyun.com'
    || host === 'metadata.alicloud.com'
  );
}

function isBlockedWebDavSsrfIp(rawIp, allowLoopback = false) {
  const raw = String(rawIp || '').trim();
  if (!raw || raw.includes('%')) return true;
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b, c, d] = parts;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    if (a === 127) return !allowLoopback;
    if (a >= 224) return true;
    return false;
  }

  if (family === 6) {
    const bytes = parseIpv6ToBytes(ip);
    if (!bytes) return true;
    const isAllZeroPrefix12 = bytes.slice(0, 12).every((b) => b === 0);
    const isAllZeroPrefix10 = bytes.slice(0, 10).every((b) => b === 0);
    const isAllZeroPrefix8 = bytes.slice(0, 8).every((b) => b === 0);

    if (isAllZeroPrefix12 && bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && bytes[15] === 0) {
      return true;
    }
    if (isAllZeroPrefix12 && bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && bytes[15] === 1) {
      return !allowLoopback;
    }
    if (bytes[0] === 0xfd && bytes[1] === 0x00 && bytes[2] === 0x0e && bytes[3] === 0xc2) {
      return true;
    }
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) {
      return true;
    }
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) {
      return true;
    }
    if (bytes[0] === 0xff) {
      return true;
    }
    if (isAllZeroPrefix10 && bytes[10] === 0xff && bytes[11] === 0xff) {
      if (bytes[12] === 0) return true;
      const mappedIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedWebDavSsrfIp(mappedIpv4, allowLoopback);
    }
    if (isAllZeroPrefix8 && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) {
      if (bytes[12] === 0) return true;
      const translatedIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedWebDavSsrfIp(translatedIpv4, allowLoopback);
    }
    if (
      bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b
      && bytes.slice(4, 12).every((b) => b === 0)
    ) {
      if (bytes[12] === 0) return true;
      const nat64Ipv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedWebDavSsrfIp(nat64Ipv4, allowLoopback);
    }
    if (isAllZeroPrefix12) {
      const compatIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedWebDavSsrfIp(compatIpv4, allowLoopback);
    }
    return false;
  }

  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIP(tail) === 4) return isBlockedWebDavSsrfIp(tail, allowLoopback);
    return true;
  }

  return false;
}

function validateWebDavUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return { ok: false, code: 'ERR_INVALID_WEBDAV_URL', error: '请填写有效的 WebDAV 服务器地址' };
  }
  if (trimmed.length > 2048 || /[\x00-\x1f\x7f\s]/.test(trimmed)) {
    return { ok: false, code: 'ERR_INVALID_WEBDAV_URL', error: 'WebDAV 地址包含非法字符或超出长度上限' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'ERR_INVALID_WEBDAV_URL', error: 'WebDAV 地址格式无效' };
  }

  const proto = String(parsed.protocol || '').toLowerCase();
  if (proto !== 'https:' && proto !== 'http:') {
    return { ok: false, code: 'ERR_INVALID_WEBDAV_PROTOCOL', error: 'WebDAV 仅支持 https:// 协议（本地回环调试支持 http://）' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'ERR_WEBDAV_INLINE_CREDENTIALS', error: '请勿在 WebDAV URL 中直接内嵌用户名或密码，请填写到专用凭据栏' };
  }

  const hostRaw = String(parsed.hostname || '').trim().toLowerCase();
  const host = hostRaw.replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, code: 'ERR_INVALID_WEBDAV_URL', error: 'WebDAV 地址缺少主机名' };
  }

  const isExactLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (proto === 'http:' && !isExactLoopback) {
    return { ok: false, code: 'ERR_WEBDAV_HTTPS_REQUIRED', error: '远程 WebDAV 必须使用 https:// 协议，仅 127.0.0.1 / localhost / ::1 允许 http://' };
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, code: 'ERR_WEBDAV_SSRF_BLOCKED', error: '禁止使用整数或十六进制变形 IP 地址' };
  }
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split('.');
    if (octets.length !== 4 || octets.some((o) => !o || (o.length > 1 && o.startsWith('0')) || Number(o) > 255)) {
      return { ok: false, code: 'ERR_WEBDAV_SSRF_BLOCKED', error: 'WebDAV IPv4 地址格式不合法' };
    }
  }

  if (isCloudMetadataHostname(host)) {
    return { ok: false, code: 'ERR_WEBDAV_SSRF_BLOCKED', error: '禁止访问云元数据服务地址 (SSRF 拦截)' };
  }

  if ((net.isIP(host) || host.includes('%')) && isBlockedWebDavSsrfIp(host, isExactLoopback)) {
    return { ok: false, code: 'ERR_WEBDAV_SSRF_BLOCKED', error: '禁止访问链路本地、未指定或云元数据网段地址 (SSRF 拦截)' };
  }

  return {
    ok: true,
    url: parsed.toString(),
    parsed,
    isLoopback: isExactLoopback
  };
}

function resolveWebDavFileUrl(baseUrl) {
  const parsed = new URL(baseUrl);
  if (!/\.json$/i.test(parsed.pathname)) {
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = `${cleanPath}/${SYNC_BACKUP_FILENAME}`;
  }
  return parsed.toString();
}

function getSyncStatus(options = {}) {
  const { paths, record } = loadRawSyncSettings(options);
  const cfg = record.config;
  const st = record.state;
  const canReuse = Boolean(readReusableCommunityGithubToken(paths, options));

  return {
    ok: true,
    config: {
      provider: cfg.provider,
      enabled: Boolean(cfg.enabled),
      autoSync: Boolean(cfg.autoSync),
      includeCredentials: Boolean(cfg.includeCredentials),
      hasEncryptionPassphrase: Boolean(cfg.encryptionPassphrase),
      folderPath: cfg.folderPath || '',
      gistId: cfg.gistId || '',
      hasGistToken: Boolean(cfg.gistToken),
      maskedGistToken: maskSecretToken(cfg.gistToken),
      canReuseCommunityGithubToken: canReuse,
      webdavUrl: cfg.webdavUrl || '',
      webdavUsername: cfg.webdavUsername || '',
      hasWebdavPassword: Boolean(cfg.webdavPassword)
    },
    state: {
      lastPushAt: st.lastPushAt || null,
      lastPullAt: st.lastPullAt || null,
      lastError: st.lastError || null,
      remoteUpdatedAt: st.remoteUpdatedAt || null
    }
  };
}

function saveSyncSettings(patch = {}, options = {}) {
  if (!isPlainObject(patch)) {
    return { ok: false, code: 'ERR_INVALID_SYNC_CONFIG', error: '同步配置参数无效' };
  }
  const paths = resolveConfigPaths(options);
  const saveResult = withSyncSettingsFileLock(paths, (storageMod) => {
    const { record } = loadRawSyncSettings(options);
    const next = deepCloneJson(record);
    const cfg = next.config;

    if (patch.provider !== undefined) {
      const normProvider = String(patch.provider || 'none').trim().toLowerCase();
      if (!VALID_SYNC_PROVIDERS.has(normProvider)) {
        return { ok: false, code: 'ERR_INVALID_PROVIDER', error: `不支持的云同步通道: ${normProvider}` };
      }
      cfg.provider = normProvider;
    }
    if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
    if (typeof patch.autoSync === 'boolean') {
      cfg.autoSync = patch.autoSync;
    } else if (typeof patch.autoSyncOnChange === 'boolean') {
      cfg.autoSync = patch.autoSyncOnChange;
    }
    if (typeof patch.includeCredentials === 'boolean') {
      cfg.includeCredentials = patch.includeCredentials;
    }

    if (patch.clearPassphrase === true || patch.passphrase === null) {
      cfg.encryptionPassphrase = '';
    } else if (typeof patch.passphrase === 'string' && patch.passphrase.length > 0 && !isMaskedSecretPlaceholder(patch.passphrase)) {
      cfg.encryptionPassphrase = patch.passphrase;
    }

    if (patch.folderPath !== undefined) {
      const rawFolder = typeof patch.folderPath === 'string' ? patch.folderPath.trim() : '';
      if (rawFolder) {
        const check = validateSyncFolderPath(rawFolder, paths.platform);
        if (!check.ok) return check;
        cfg.folderPath = check.folderPath;
      } else {
        cfg.folderPath = '';
      }
    }

    if (patch.gistId !== undefined) {
      const rawGistId = typeof patch.gistId === 'string' ? patch.gistId.trim() : '';
      if (rawGistId && !SAFE_GIST_ID_RE.test(rawGistId)) {
        return { ok: false, code: 'ERR_INVALID_GIST_ID', error: 'GitHub Gist ID 格式无效（应为十六进制字符串）' };
      }
      cfg.gistId = rawGistId;
    }
    if (patch.clearGistToken === true || patch.gistToken === null) {
      cfg.gistToken = '';
    } else if (typeof patch.gistToken === 'string') {
      const trimmedTok = patch.gistToken.trim();
      if (trimmedTok && !isMaskedSecretPlaceholder(trimmedTok)) {
        cfg.gistToken = trimmedTok;
      }
    }

    if (patch.webdavUrl !== undefined) {
      const rawUrl = typeof patch.webdavUrl === 'string' ? patch.webdavUrl.trim() : '';
      if (rawUrl) {
        const urlCheck = validateWebDavUrl(rawUrl);
        if (!urlCheck.ok) return urlCheck;
        cfg.webdavUrl = urlCheck.url;
      } else {
        cfg.webdavUrl = '';
      }
    }
    if (patch.webdavUsername !== undefined) {
      cfg.webdavUsername = typeof patch.webdavUsername === 'string' ? patch.webdavUsername.trim() : '';
    }
    if (patch.clearWebdavPassword === true || patch.webdavPassword === null) {
      cfg.webdavPassword = '';
    } else if (typeof patch.webdavPassword === 'string') {
      if (patch.webdavPassword.length > 0 && !isMaskedSecretPlaceholder(patch.webdavPassword)) {
        cfg.webdavPassword = patch.webdavPassword;
      }
    }

    if (cfg.enabled && cfg.provider === 'folder' && cfg.folderPath) {
      const check = validateSyncFolderPath(cfg.folderPath, paths.platform);
      if (!check.ok) return check;
    }
    if (cfg.enabled && cfg.provider === 'webdav' && cfg.webdavUrl) {
      const urlCheck = validateWebDavUrl(cfg.webdavUrl);
      if (!urlCheck.ok) return urlCheck;
    }
    if (cfg.autoSync === true && cfg.includeCredentials === true && !cfg.encryptionPassphrase) {
      return {
        ok: false,
        code: 'ERR_PASSPHRASE_REQUIRED',
        error: '开启自动同步且包含敏感凭据时，请先设置加密口令'
      };
    }

    next.updatedAt = new Date().toISOString();
    const writeRes = writeSyncSettingsRecordUnlocked(paths, next, storageMod);
    if (!writeRes.ok) {
      return { ok: false, code: 'ERR_SYNC_SETTINGS_WRITE_FAILED', error: writeRes.error || '保存同步设置失败' };
    }
    return { ok: true };
  });
  if (!saveResult.ok) return saveResult;
  return getSyncStatus(options);
}

function normalizeHttpResponseEnvelope(res) {
  const status = Number(res?.status ?? res?.statusCode ?? 0);
  const headers = isPlainObject(res?.headers) ? normalizeHeadersLower(res.headers) : {};
  let body = '';
  if (typeof res?.body === 'string') {
    body = res.body;
  } else if (typeof res?.text === 'string') {
    body = res.text;
  } else if (res?.body !== undefined && res?.body !== null) {
    body = JSON.stringify(res.body);
  }
  return { status, headers, body };
}

function resolveProxyForHttpRequest(parsedUrl, host, isLoopback, options = {}) {
  if (isLoopback || options.useProxy === false || parsedUrl.protocol !== 'https:') {
    return { useTunnel: false, proxyConfig: null, tunnelFn: null, isCustomTunnelFn: false };
  }
  const proxyMod = isPlainObject(options.proxyMod) ? options.proxyMod : loadMeterProxySafe();
  const hasCustomTunnelFn = typeof options.requestWithProxyTunnel === 'function';
  const tunnelFn = hasCustomTunnelFn
    ? options.requestWithProxyTunnel
    : (proxyMod && typeof proxyMod.requestWithProxyTunnel === 'function' ? proxyMod.requestWithProxyTunnel : null);
  const detectFn = typeof options.detectProxyConfig === 'function'
    ? options.detectProxyConfig
    : (proxyMod && typeof proxyMod.detectProxyConfig === 'function' ? proxyMod.detectProxyConfig : null);
  const matchesNoProxyFn = proxyMod && typeof proxyMod.matchesNoProxy === 'function'
    ? proxyMod.matchesNoProxy
    : null;

  const proxyConfigOptions = {
    ...(isPlainObject(options.proxyConfigOptions) ? options.proxyConfigOptions : {})
  };
  if (!proxyConfigOptions.configPath) {
    if (typeof options.modulesPath === 'string' && options.modulesPath.trim()) {
      proxyConfigOptions.configPath = path.resolve(options.modulesPath.trim());
    } else if (typeof options.stateDir === 'string' && options.stateDir.trim()) {
      proxyConfigOptions.configPath = path.join(path.resolve(options.stateDir.trim()), 'modules.json');
    }
  }

  let detected = null;
  if (typeof options.proxyUrl === 'string' && options.proxyUrl.trim()) {
    detected = {
      enabled: true,
      httpProxy: options.proxyUrl.trim(),
      noProxy: typeof options.noProxy === 'string' ? options.noProxy : ''
    };
  } else if (detectFn) {
    try {
      detected = detectFn(proxyConfigOptions);
    } catch {
      detected = null;
    }
  }

  if (
    (!detected || !detected.enabled || !detected.httpProxy)
    && !isTestRuntimeEnv(options.env || process.env)
    && options.allowSystemProxyFallback !== false
    && proxyMod
    && typeof proxyMod.resolveEffectiveProxyForRequest === 'function'
  ) {
    try {
      const effective = proxyMod.resolveEffectiveProxyForRequest({
        proxyConfigOptions,
        env: options.env || process.env
      });
      if (effective && effective.enabled && effective.httpProxy) {
        detected = effective;
      }
    } catch { }
  }

  if (detected && detected.enabled && detected.httpProxy) {
    const bypassed = matchesNoProxyFn ? Boolean(matchesNoProxyFn(host, detected.noProxy || '')) : false;
    if (!bypassed && tunnelFn) {
      return {
        useTunnel: true,
        proxyConfig: detected,
        proxyConfigOptions,
        tunnelFn,
        isCustomTunnelFn: hasCustomTunnelFn
      };
    }
  }

  return { useTunnel: false, proxyConfig: detected, proxyConfigOptions, tunnelFn, isCustomTunnelFn: hasCustomTunnelFn };
}

async function precheckSsrfDnsForTarget(hostname, isLoopback, options = {}) {
  const cleanHost = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleanHost) {
    const err = new Error('目标主机名缺失 (SSRF 拦截)');
    err.code = 'ERR_WEBDAV_SSRF_BLOCKED';
    throw err;
  }
  if (isCloudMetadataHostname(cleanHost)) {
    const err = new Error('禁止访问云元数据服务地址 (SSRF 拦截)');
    err.code = 'ERR_WEBDAV_SSRF_BLOCKED';
    throw err;
  }
  if (net.isIP(cleanHost) || cleanHost.includes('%')) {
    if (isBlockedWebDavSsrfIp(cleanHost, isLoopback)) {
      const err = new Error('目标地址命中受限网段 (SSRF 拦截)');
      err.code = 'ERR_WEBDAV_SSRF_BLOCKED';
      throw err;
    }
    return;
  }

  const lookupFn = typeof options.dnsLookup === 'function'
    ? options.dnsLookup
    : (typeof options.lookup === 'function' ? options.lookup : dns.lookup);
  const rawTimeout = Number(options.timeoutMs);
  const dnsTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0
    ? Math.min(rawTimeout, 3000)
    : 3000;

  let records = null;
  try {
    records = await new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve(null);
      }, dnsTimeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      const finish = (err, val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(val);
      };
      try {
        const maybePromise = lookupFn(cleanHost, { all: true, verbatim: true }, (err, addresses) => {
          finish(err, addresses);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then((val) => finish(null, val), (err) => finish(err));
        }
      } catch (syncErr) {
        finish(syncErr);
      }
    });
  } catch (err) {
    if (err && err.code === 'ERR_WEBDAV_SSRF_BLOCKED') throw err;
    return;
  }

  const ipList = [];
  if (Array.isArray(records)) {
    for (const entry of records) {
      if (typeof entry === 'string') ipList.push(entry);
      else if (entry && typeof entry.address === 'string') ipList.push(entry.address);
    }
  } else if (typeof records === 'string') {
    ipList.push(records);
  } else if (records && typeof records.address === 'string') {
    ipList.push(records.address);
  }

  for (const addr of ipList) {
    if (isBlockedWebDavSsrfIp(addr, isLoopback)) {
      const blockErr = new Error('DNS 预解析目标命中受限网段 (SSRF 拦截)');
      blockErr.code = 'ERR_WEBDAV_SSRF_BLOCKED';
      throw blockErr;
    }
  }
}

function resolvePositiveTimeoutMs(...values) {
  for (const v of values) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function createHardTimeoutError(hardTimeoutMs) {
  const err = new Error(`网络请求总耗时超过硬超时上限 (${hardTimeoutMs}ms)`);
  err.code = 'ERR_SYNC_TIMEOUT';
  err.hardTimeout = true;
  err.timeoutMs = hardTimeoutMs;
  return err;
}

function runPromiseWithHardTimeout(promiseFactory, hardTimeoutMs, onTimeout = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = createHardTimeoutError(hardTimeoutMs);
      if (typeof onTimeout === 'function') {
        try { onTimeout(err); } catch { }
      }
      reject(err);
    }, hardTimeoutMs);
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    };
    try {
      Promise.resolve(promiseFactory()).then(finishResolve, finishReject);
    } catch (syncErr) {
      finishReject(syncErr);
    }
  });
}

async function executeHttpRequest(reqSpec, options = {}) {
  const method = String(reqSpec.method || 'GET').toUpperCase();
  const urlStr = String(reqSpec.url || '');
  const headers = isPlainObject(reqSpec.headers) ? { ...reqSpec.headers } : {};
  const body = reqSpec.body !== undefined && reqSpec.body !== null ? String(reqSpec.body) : null;
  const explicitIdleTimeoutMs = resolvePositiveTimeoutMs(reqSpec.timeoutMs, options.timeoutMs);
  const timeoutMs = explicitIdleTimeoutMs !== null ? explicitIdleTimeoutMs : DEFAULT_HTTP_TIMEOUT_MS;
  const explicitHardTimeoutMs = resolvePositiveTimeoutMs(reqSpec.hardTimeoutMs, options.hardTimeoutMs);
  const hardTimeoutMs = explicitHardTimeoutMs !== null
    ? explicitHardTimeoutMs
    : (explicitIdleTimeoutMs !== null ? explicitIdleTimeoutMs : DEFAULT_HTTP_HARD_TIMEOUT_MS);
  const parsed = new URL(urlStr);
  const host = String(parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  const proxyMod = isPlainObject(options.proxyMod) ? options.proxyMod : loadMeterProxySafe();
  const isLoopback = host === '127.0.0.1'
    || host === 'localhost'
    || host === '::1'
    || Boolean(proxyMod && typeof proxyMod.isLoopbackHost === 'function' && proxyMod.isLoopbackHost(host));

  if (typeof options.transport === 'function') {
    const res = await runPromiseWithHardTimeout(
      () => options.transport({ method, url: urlStr, headers, body, timeoutMs, hardTimeoutMs }),
      hardTimeoutMs
    );
    return normalizeHttpResponseEnvelope(res);
  }

  if (typeof options.requestFn === 'function') {
    const proxyRoute = resolveProxyForHttpRequest(parsed, host, isLoopback, options);
    const res = await runPromiseWithHardTimeout(
      () => options.requestFn({
        method,
        url: urlStr,
        headers,
        body,
        timeoutMs,
        hardTimeoutMs,
        isLoopback,
        useProxyTunnel: proxyRoute.useTunnel,
        proxyConfig: proxyRoute.proxyConfig
      }),
      hardTimeoutMs
    );
    return normalizeHttpResponseEnvelope(res);
  }

  if (typeof options.fetchFn === 'function') {
    const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    const res = await runPromiseWithHardTimeout(
      async () => {
        const resp = await options.fetchFn(urlStr, {
          method,
          headers,
          ...(abortCtrl ? { signal: abortCtrl.signal } : {}),
          ...(body !== null && method !== 'GET' && method !== 'HEAD' ? { body } : {})
        });
        const text = typeof resp?.text === 'function' ? await resp.text() : String(resp?.body || '');
        const respHeaders = {};
        if (resp?.headers && typeof resp.headers.forEach === 'function') {
          resp.headers.forEach((v, k) => { respHeaders[String(k).toLowerCase()] = String(v); });
        } else if (isPlainObject(resp?.headers)) {
          Object.assign(respHeaders, normalizeHeadersLower(resp.headers));
        }
        return {
          status: Number(resp?.status || 0),
          headers: respHeaders,
          body: text
        };
      },
      hardTimeoutMs,
      (err) => {
        if (abortCtrl) {
          try { abortCtrl.abort(err); } catch { }
        }
      }
    );
    return res;
  }

  const proxyRoute = resolveProxyForHttpRequest(parsed, host, isLoopback, options);
  const testBlocked = isTestRuntimeEnv(options.env || process.env)
    && !isLoopback
    && options.allowRealNetworkInTest !== true;

  if (proxyRoute.useTunnel && proxyRoute.tunnelFn && (!testBlocked || proxyRoute.isCustomTunnelFn)) {
    const tunRes = await runPromiseWithHardTimeout(async () => {
      if (reqSpec.enforceSsrfDnsGuard) {
        await precheckSsrfDnsForTarget(host, isLoopback, {
          dnsLookup: options.dnsLookup,
          lookup: options.lookup,
          timeoutMs: Math.min(timeoutMs, hardTimeoutMs)
        });
      }
      return await proxyRoute.tunnelFn(urlStr, {
        method,
        headers,
        ...(body !== null && method !== 'GET' && method !== 'HEAD' ? { body } : {}),
        timeoutMs: Math.min(timeoutMs, hardTimeoutMs),
        hardTimeoutMs,
        maxBytes: 10 * 1024 * 1024,
        stage: 'config_sync',
        proxyUrl: proxyRoute.proxyConfig.httpProxy,
        noProxy: proxyRoute.proxyConfig.noProxy,
        proxyConfigOptions: proxyRoute.proxyConfigOptions,
        env: options.env || process.env
      });
    }, hardTimeoutMs);
    return normalizeHttpResponseEnvelope(tunRes);
  }

  if (testBlocked) {
    const err = new Error('测试模式下已阻止未 mock 的真实公网网络请求');
    err.code = 'ERR_TEST_MODE_NETWORK_BLOCKED';
    throw err;
  }

  return await new Promise((resolve, reject) => {
    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;
    const bodyBuf = body !== null ? Buffer.from(body, 'utf8') : null;
    const reqHeaders = { ...headers };
    if (bodyBuf !== null && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
      reqHeaders['Content-Length'] = String(bodyBuf.length);
    }

    let settled = false;
    let req = null;
    let activeRes = null;

    const cleanupStreams = () => {
      if (activeRes && typeof activeRes.destroy === 'function') {
        try { activeRes.destroy(); } catch { }
      }
      if (req && typeof req.destroy === 'function') {
        try { req.destroy(); } catch { }
      }
    };

    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };

    const finishReject = (err, shouldDestroy = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (shouldDestroy) {
        cleanupStreams();
      }
      reject(err);
    };

    const hardTimer = setTimeout(() => {
      finishReject(createHardTimeoutError(hardTimeoutMs), true);
    }, hardTimeoutMs);

    const activeDnsLookup = typeof options.dnsLookup === 'function'
      ? options.dnsLookup
      : (typeof options.lookup === 'function' ? options.lookup : dns.lookup);

    const safeLookup = (hostname, lookupOpts, cb) => {
      const callback = typeof lookupOpts === 'function' ? lookupOpts : cb;
      const optsObj = typeof lookupOpts === 'object' && lookupOpts ? lookupOpts : {};
      activeDnsLookup(hostname, optsObj, (err, address, family) => {
        if (settled) return;
        if (err) return callback(err);
        if (reqSpec.enforceSsrfDnsGuard) {
          if (Array.isArray(address)) {
            for (const entry of address) {
              if (isBlockedWebDavSsrfIp(entry?.address, isLoopback)) {
                const blockErr = new Error('DNS 解析目标命中受限网段 (SSRF 拦截)');
                blockErr.code = 'ERR_WEBDAV_SSRF_BLOCKED';
                return callback(blockErr);
              }
            }
          } else if (isBlockedWebDavSsrfIp(address, isLoopback)) {
            const blockErr = new Error('DNS 解析目标命中受限网段 (SSRF 拦截)');
            blockErr.code = 'ERR_WEBDAV_SSRF_BLOCKED';
            return callback(blockErr);
          }
        }
        return callback(null, address, family);
      });
    };

    req = mod.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers: reqHeaders,
      lookup: safeLookup
    }, (res) => {
      activeRes = res;
      if (settled) {
        cleanupStreams();
        return;
      }
      const chunks = [];
      let totalBytes = 0;
      const maxRespBytes = 10 * 1024 * 1024;
      res.on('data', (chunk) => {
        if (settled) return;
        totalBytes += chunk.length;
        if (totalBytes > maxRespBytes) {
          finishReject(new Error('远程响应体超出安全大小上限 (10MB)'), true);
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        finishResolve({
          status: Number(res.statusCode || 0),
          headers: normalizeHeadersLower(res.headers || {}),
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
      res.on('aborted', () => {
        const abortErr = new Error('远程响应流意外中断');
        abortErr.code = 'ERR_SYNC_RESPONSE_ABORTED';
        finishReject(abortErr, true);
      });
      res.on('close', () => {
        if (!settled && !res.complete) {
          const closeErr = new Error('远程响应连接未完成即关闭');
          closeErr.code = 'ERR_SYNC_RESPONSE_CLOSED';
          finishReject(closeErr, true);
        }
      });
      res.on('error', (err) => {
        finishReject(err, true);
      });
    });

    req.setTimeout(timeoutMs, () => {
      const timeoutErr = new Error(`网络请求超时 (${timeoutMs}ms)`);
      timeoutErr.code = 'ERR_SYNC_TIMEOUT';
      timeoutErr.timeoutMs = timeoutMs;
      finishReject(timeoutErr, true);
    });
    req.on('error', (err) => {
      finishReject(err, true);
    });
    if (bodyBuf !== null && method !== 'GET' && method !== 'HEAD') {
      req.write(bodyBuf);
    }
    req.end();
  });
}

function normalizeHeadersLower(headersObj) {
  const out = {};
  if (!isPlainObject(headersObj)) return out;
  for (const [k, v] of Object.entries(headersObj)) {
    out[String(k).toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
  }
  return out;
}

function extractRemoteExportedAtFromText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  try {
    const parsed = JSON.parse(rawText);
    if (isPlainObject(parsed) && typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()) {
      return parsed.exportedAt.trim();
    }
  } catch { }
  return null;
}

function checkRemoteNewerConflict(localRemoteUpdatedAt, remoteExportedAt, force = false) {
  if (force === true) return null;
  if (typeof localRemoteUpdatedAt !== 'string' || !localRemoteUpdatedAt.trim()) return null;
  if (typeof remoteExportedAt !== 'string' || !remoteExportedAt.trim()) return null;
  const localTs = Date.parse(localRemoteUpdatedAt);
  const remoteTs = Date.parse(remoteExportedAt);
  if (!Number.isFinite(localTs) || !Number.isFinite(remoteTs)) return null;
  if (remoteTs > localTs) {
    return {
      ok: false,
      code: 'ERR_REMOTE_NEWER',
      remoteExportedAt,
      localRemoteUpdatedAt,
      error: `远端备份版本 (${remoteExportedAt}) 晚于本机已知版本 (${localRemoteUpdatedAt})，请先拉取更新或传入 force: true 覆盖`
    };
  }
  return null;
}

function resolvePullImportCredentialOptions(cfg, options = {}) {
  if (typeof options.explicitIncludeCredentials === 'boolean') {
    return {
      includeCredentials: options.explicitIncludeCredentials,
      autoAllowEncryptedCredentials: false
    };
  }
  if (cfg && cfg.includeCredentials === true) {
    return {
      includeCredentials: true,
      autoAllowEncryptedCredentials: false
    };
  }
  return {
    includeCredentials: false,
    autoAllowEncryptedCredentials: true
  };
}

async function runFolderSyncAction(action, record, paths, effectivePassphrase, options) {
  const cfg = record.config;
  const check = validateSyncFolderPath(cfg.folderPath, paths.platform);
  if (!check.ok) return check;
  const folderPath = check.folderPath;
  const filePath = path.join(folderPath, SYNC_BACKUP_FILENAME);
  const nowIso = new Date().toISOString();
  const forcePush = options?.force === true;

  if (action === 'test') {
    fs.mkdirSync(folderPath, { recursive: true });
    const probePath = path.join(folderPath, `.ag-sync-probe-${process.pid}-${crypto.randomBytes(3).toString('hex')}.tmp`);
    try {
      fs.writeFileSync(probePath, 'ok', 'utf8');
      fs.unlinkSync(probePath);
    } catch (err) {
      return { ok: false, code: 'ERR_FOLDER_NOT_WRITABLE', error: `同步目录不可写: ${err?.message || 'permission_denied'}` };
    }
    const exists = fs.existsSync(filePath);
    let sizeBytes = 0;
    let remoteUpdatedAt = null;
    if (exists) {
      try {
        const st = fs.statSync(filePath);
        sizeBytes = st.size;
        remoteUpdatedAt = new Date(st.mtimeMs).toISOString();
      } catch { }
    }
    return {
      ok: true,
      action: 'test',
      provider: 'folder',
      timestamp: nowIso,
      detail: {
        folderPath,
        filePath,
        writable: true,
        remoteBackupExists: exists,
        sizeBytes,
        remoteUpdatedAt
      }
    };
  }

  if (action === 'push') {
    if (!forcePush && record.state.remoteUpdatedAt && fs.existsSync(filePath)) {
      let existingText = '';
      try {
        const st = fs.statSync(filePath);
        if (st.isFile() && st.size <= MAX_BUNDLE_BYTES) {
          existingText = fs.readFileSync(filePath, 'utf8');
        }
      } catch { }
      const remoteExportedAt = extractRemoteExportedAtFromText(existingText);
      const conflict = checkRemoteNewerConflict(record.state.remoteUpdatedAt, remoteExportedAt, forcePush);
      if (conflict) return conflict;
    }

    const exported = await exportConfigBundleAsync({
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      includeCredentials: cfg.includeCredentials === true,
      passphrase: effectivePassphrase
    });
    const text = JSON.stringify(exported.bundle, null, 2) + '\n';
    const wRes = atomicWriteTextFile(filePath, text, {
      mode: cfg.includeCredentials ? 0o600 : null
    });
    if (!wRes.ok) {
      return { ok: false, code: 'ERR_FOLDER_WRITE_FAILED', error: wRes.error || '写入同步目录失败' };
    }
    const nextPushState = {
      lastPushAt: nowIso,
      remoteUpdatedAt: exported.meta.exportedAt,
      lastError: null
    };
    Object.assign(record.state, nextPushState);
    mergeAndPersistSyncState(paths, nextPushState);
    return {
      ok: true,
      action: 'push',
      provider: 'folder',
      timestamp: nowIso,
      detail: {
        filePath,
        sizeBytes: wRes.bytes,
        encrypted: exported.meta.encrypted,
        includesCredentials: exported.meta.includesCredentials,
        sections: exported.meta.sections
      }
    };
  }

  if (action === 'pull') {
    if (!fs.existsSync(filePath)) {
      return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `同步目录中尚未找到备份文件: ${SYNC_BACKUP_FILENAME}` };
    }
    const rawText = fs.readFileSync(filePath, 'utf8');
    const pullCredOpts = resolvePullImportCredentialOptions(cfg, options);
    const imported = await importConfigBundleAsync(rawText, {
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      passphrase: effectivePassphrase,
      includeCredentials: pullCredOpts.includeCredentials,
      autoAllowEncryptedCredentials: pullCredOpts.autoAllowEncryptedCredentials,
      reason: 'pre-sync-pull'
    });
    if (!imported.ok) return imported;
    const nextPullState = {
      lastPullAt: nowIso,
      remoteUpdatedAt: imported.meta?.exportedAt || nowIso,
      lastError: null
    };
    Object.assign(record.state, nextPullState);
    mergeAndPersistSyncState(paths, nextPullState);
    return {
      ok: true,
      action: 'pull',
      provider: 'folder',
      timestamp: nowIso,
      snapshotId: imported.snapshotId,
      detail: {
        filePath,
        appliedSections: imported.appliedSections,
        meta: imported.meta
      }
    };
  }

  return { ok: false, code: 'ERR_INVALID_ACTION', error: `不支持的同步动作: ${action}` };
}

function parseAllowedGistRawUrl(rawUrl) {
  const str = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!str) return null;
  let parsed = null;
  try {
    parsed = new URL(str);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  const host = String(parsed.hostname || '').toLowerCase();
  if (!ALLOWED_GIST_RAW_HOSTS.has(host)) return null;
  return parsed;
}

async function resolveGistFileContent(fileObj, baseHeaders, httpOptions) {
  if (!fileObj || typeof fileObj !== 'object') {
    return { ok: true, content: '', fetchedFromRaw: false };
  }
  if (fileObj.truncated !== true) {
    return {
      ok: true,
      content: typeof fileObj.content === 'string' ? fileObj.content : '',
      fetchedFromRaw: false
    };
  }
  const rawParsedUrl = parseAllowedGistRawUrl(fileObj.raw_url);
  if (!rawParsedUrl) {
    return {
      ok: false,
      code: 'ERR_GIST_RAW_FETCH_FAILED',
      error: 'Gist 备份内容已被截断且缺少合法的 raw_url，无法获取完整备份'
    };
  }
  let rawRes;
  try {
    rawRes = await executeHttpRequest({
      method: 'GET',
      url: rawParsedUrl.toString(),
      headers: {
        'Accept': 'application/json, text/plain;q=0.9, */*;q=0.8',
        'User-Agent': baseHeaders['User-Agent']
      }
    }, httpOptions);
  } catch (err) {
    return {
      ok: false,
      code: 'ERR_GIST_RAW_FETCH_FAILED',
      error: `拉取 Gist 完整内容失败: ${err?.message || 'network_error'}`
    };
  }
  if (!rawRes || rawRes.status < 200 || rawRes.status >= 300) {
    return {
      ok: false,
      code: 'ERR_GIST_RAW_FETCH_FAILED',
      error: `拉取 Gist 完整内容失败 (HTTP ${rawRes?.status || 0})`
    };
  }
  return {
    ok: true,
    content: typeof rawRes.body === 'string' ? rawRes.body : String(rawRes.body ?? ''),
    fetchedFromRaw: true
  };
}

async function runGistSyncAction(action, record, paths, effectivePassphrase, options) {
  const cfg = record.config;
  const explicitToken = typeof cfg.gistToken === 'string' ? cfg.gistToken.trim() : '';
  const reusedToken = explicitToken ? '' : readReusableCommunityGithubToken(paths, options);
  const token = explicitToken || reusedToken;
  const tokenSource = explicitToken ? 'dedicated' : (reusedToken ? 'community-reused' : 'none');

  if (!token) {
    return {
      ok: false,
      code: 'ERR_MISSING_GIST_TOKEN',
      error: '缺少 GitHub Token，请填写含 gist 权限的 PAT 或先在社区登录 GitHub 账号'
    };
  }

  const gistId = typeof cfg.gistId === 'string' ? cfg.gistId.trim() : '';
  if (gistId && !SAFE_GIST_ID_RE.test(gistId)) {
    return { ok: false, code: 'ERR_INVALID_GIST_ID', error: 'GitHub Gist ID 格式无效' };
  }

  const appVersion = resolveAppVersion();
  const baseHeaders = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'User-Agent': `AntigravityContextViewer/${appVersion}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const httpOptions = {
    ...options,
    stateDir: paths.stateDir,
    modulesPath: paths.modulesPath
  };
  const nowIso = new Date().toISOString();

  if (action === 'test') {
    if (gistId) {
      const res = await executeHttpRequest({
        method: 'GET',
        url: `https://api.github.com/gists/${gistId}`,
        headers: baseHeaders
      }, httpOptions);
      if (res.status === 401 || res.status === 403) {
        return { ok: false, code: 'ERR_GIST_AUTH_FAILED', error: `GitHub Gist 鉴权失败 (HTTP ${res.status})` };
      }
      if (res.status === 404) {
        return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `未找到指定 Gist (${gistId}) 或无访问权限` };
      }
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, code: 'ERR_GIST_REQUEST_FAILED', error: `GitHub Gist 接口返回异常 (HTTP ${res.status})` };
      }
      let parsed = {};
      try { parsed = JSON.parse(res.body || '{}'); } catch { }
      const fileInfo = parsed?.files?.[SYNC_BACKUP_FILENAME] || null;
      return {
        ok: true,
        action: 'test',
        provider: 'gist',
        timestamp: nowIso,
        detail: {
          gistId,
          isPrivate: parsed?.public === false,
          tokenSource,
          remoteBackupExists: Boolean(fileInfo),
          remoteUpdatedAt: parsed?.updated_at || null,
          owner: parsed?.owner?.login || null
        }
      };
    }

    const res = await executeHttpRequest({
      method: 'GET',
      url: 'https://api.github.com/user',
      headers: baseHeaders
    }, httpOptions);
    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_GIST_AUTH_FAILED', error: `GitHub Token 验证失败 (HTTP ${res.status})` };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, code: 'ERR_GIST_REQUEST_FAILED', error: `GitHub API 异常 (HTTP ${res.status})` };
    }
    let userObj = {};
    try { userObj = JSON.parse(res.body || '{}'); } catch { }
    const scopes = String(res.headers['x-oauth-scopes'] || '');
    return {
      ok: true,
      action: 'test',
      provider: 'gist',
      timestamp: nowIso,
      detail: {
        login: userObj?.login || null,
        tokenSource,
        hasGistScope: !scopes || /\bgist\b/i.test(scopes),
        gistId: null,
        willCreatePrivateGistOnPush: true
      }
    };
  }

  if (action === 'push') {
    const forcePush = options?.force === true;
    if (!forcePush && gistId && record.state.remoteUpdatedAt) {
      const probeRes = await executeHttpRequest({
        method: 'GET',
        url: `https://api.github.com/gists/${gistId}`,
        headers: baseHeaders
      }, httpOptions);
      if (probeRes.status === 401 || probeRes.status === 403) {
        return { ok: false, code: 'ERR_GIST_AUTH_FAILED', error: `推送前检查 Gist 鉴权失败 (HTTP ${probeRes.status})` };
      }
      if (probeRes.status === 404) {
        return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `目标 Gist (${gistId}) 不存在，请清空 Gist ID 重新创建` };
      }
      if (probeRes.status >= 200 && probeRes.status < 300) {
        let probeParsed = null;
        try { probeParsed = JSON.parse(probeRes.body || '{}'); } catch { }
        const remoteFileObj = probeParsed?.files?.[SYNC_BACKUP_FILENAME];
        let remoteFileText = '';
        if (remoteFileObj) {
          const resolvedRemote = await resolveGistFileContent(remoteFileObj, baseHeaders, httpOptions);
          if (!resolvedRemote.ok) return resolvedRemote;
          remoteFileText = resolvedRemote.content;
        }
        const remoteExportedAt = extractRemoteExportedAtFromText(remoteFileText)
          || (typeof probeParsed?.updated_at === 'string' ? probeParsed.updated_at : null);
        const conflict = checkRemoteNewerConflict(record.state.remoteUpdatedAt, remoteExportedAt, forcePush);
        if (conflict) return conflict;
      }
    }

    const exported = await exportConfigBundleAsync({
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      includeCredentials: cfg.includeCredentials === true,
      passphrase: effectivePassphrase
    });
    const contentText = JSON.stringify(exported.bundle, null, 2);
    const isCreate = !gistId;
    const reqBody = isCreate
      ? {
        description: 'Antigravity Context Viewer Config Backup (Private)',
        public: false,
        files: {
          [SYNC_BACKUP_FILENAME]: { content: contentText }
        }
      }
      : {
        files: {
          [SYNC_BACKUP_FILENAME]: { content: contentText }
        }
      };

    const res = await executeHttpRequest({
      method: isCreate ? 'POST' : 'PATCH',
      url: isCreate ? 'https://api.github.com/gists' : `https://api.github.com/gists/${gistId}`,
      headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(reqBody)
    }, httpOptions);

    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_GIST_AUTH_FAILED', error: `推送私有 Gist 鉴权失败 (HTTP ${res.status})，请确认 Token 具备 gist 权限` };
    }
    if (res.status === 404) {
      return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `目标 Gist (${gistId}) 不存在，请清空 Gist ID 重新创建` };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, code: 'ERR_GIST_REQUEST_FAILED', error: `推送 Gist 失败 (HTTP ${res.status})` };
    }

    let respJson = {};
    try { respJson = JSON.parse(res.body || '{}'); } catch { }
    const savedGistId = typeof respJson?.id === 'string' && SAFE_GIST_ID_RE.test(respJson.id.trim())
      ? respJson.id.trim()
      : gistId;
    if (savedGistId) {
      record.config.gistId = savedGistId;
    }
    const nextGistPushState = {
      lastPushAt: nowIso,
      remoteUpdatedAt: exported.meta.exportedAt || respJson?.updated_at || nowIso,
      lastError: null
    };
    const nextGistConfigPatch = (savedGistId && savedGistId !== gistId)
      ? (latestCfg) => {
        if (!latestCfg.gistId || latestCfg.gistId === gistId) {
          latestCfg.gistId = savedGistId;
        }
      }
      : null;
    Object.assign(record.state, nextGistPushState);
    mergeAndPersistSyncState(paths, nextGistPushState, nextGistConfigPatch);

    return {
      ok: true,
      action: 'push',
      provider: 'gist',
      timestamp: nowIso,
      detail: {
        gistId: savedGistId,
        created: isCreate,
        isPrivate: respJson?.public !== true,
        tokenSource,
        sizeBytes: Buffer.byteLength(contentText, 'utf8'),
        encrypted: exported.meta.encrypted,
        includesCredentials: exported.meta.includesCredentials,
        sections: exported.meta.sections
      }
    };
  }

  if (action === 'pull') {
    if (!gistId) {
      return { ok: false, code: 'ERR_MISSING_GIST_ID', error: '尚未配置 Gist ID，请先执行一次推送或填入已有 Gist ID' };
    }
    const res = await executeHttpRequest({
      method: 'GET',
      url: `https://api.github.com/gists/${gistId}`,
      headers: baseHeaders
    }, httpOptions);
    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_GIST_AUTH_FAILED', error: `拉取 Gist 鉴权失败 (HTTP ${res.status})` };
    }
    if (res.status === 404) {
      return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `未找到指定 Gist (${gistId})` };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, code: 'ERR_GIST_REQUEST_FAILED', error: `拉取 Gist 失败 (HTTP ${res.status})` };
    }

    let parsed;
    try { parsed = JSON.parse(res.body || '{}'); } catch {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: 'Gist 响应体 JSON 解析失败' };
    }
    const fileObj = parsed?.files?.[SYNC_BACKUP_FILENAME];
    if (!fileObj) {
      return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `Gist 中未找到配置文件 ${SYNC_BACKUP_FILENAME}` };
    }

    const resolvedFile = await resolveGistFileContent(fileObj, baseHeaders, httpOptions);
    if (!resolvedFile.ok) return resolvedFile;
    const rawContent = resolvedFile.content;

    const pullCredOpts = resolvePullImportCredentialOptions(cfg, options);
    const imported = await importConfigBundleAsync(rawContent, {
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      passphrase: effectivePassphrase,
      includeCredentials: pullCredOpts.includeCredentials,
      autoAllowEncryptedCredentials: pullCredOpts.autoAllowEncryptedCredentials,
      reason: 'pre-sync-pull'
    });
    if (!imported.ok) return imported;

    const nextGistPullState = {
      lastPullAt: nowIso,
      remoteUpdatedAt: imported.meta?.exportedAt || parsed?.updated_at || nowIso,
      lastError: null
    };
    Object.assign(record.state, nextGistPullState);
    mergeAndPersistSyncState(paths, nextGistPullState);

    return {
      ok: true,
      action: 'pull',
      provider: 'gist',
      timestamp: nowIso,
      snapshotId: imported.snapshotId,
      detail: {
        gistId,
        tokenSource,
        appliedSections: imported.appliedSections,
        meta: imported.meta
      }
    };
  }

  return { ok: false, code: 'ERR_INVALID_ACTION', error: `不支持的同步动作: ${action}` };
}

async function runWebDavSyncAction(action, record, paths, effectivePassphrase, options) {
  const cfg = record.config;
  const urlCheck = validateWebDavUrl(cfg.webdavUrl);
  if (!urlCheck.ok) return urlCheck;

  const baseUrl = urlCheck.url;
  const targetFileUrl = resolveWebDavFileUrl(baseUrl);
  const appVersion = resolveAppVersion();
  const baseHeaders = {
    'User-Agent': `AntigravityContextViewer/${appVersion}`
  };
  if (cfg.webdavUsername || cfg.webdavPassword) {
    const basic = Buffer.from(`${cfg.webdavUsername || ''}:${cfg.webdavPassword || ''}`, 'utf8').toString('base64');
    baseHeaders['Authorization'] = `Basic ${basic}`;
  }
  const httpOptions = {
    ...options,
    stateDir: paths.stateDir,
    modulesPath: paths.modulesPath
  };
  const nowIso = new Date().toISOString();

  if (action === 'test') {
    let res = await executeHttpRequest({
      method: 'OPTIONS',
      url: baseUrl,
      headers: baseHeaders,
      enforceSsrfDnsGuard: true
    }, httpOptions);

    if (res.status === 405 || res.status === 501) {
      res = await executeHttpRequest({
        method: 'PROPFIND',
        url: baseUrl,
        headers: { ...baseHeaders, 'Depth': '0' },
        enforceSsrfDnsGuard: true
      }, httpOptions);
    }
    if (res.status === 405 || res.status === 501) {
      res = await executeHttpRequest({
        method: 'GET',
        url: targetFileUrl,
        headers: baseHeaders,
        enforceSsrfDnsGuard: true
      }, httpOptions);
    }

    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_WEBDAV_AUTH_FAILED', error: `WebDAV 账号或密码鉴权失败 (HTTP ${res.status})` };
    }
    if ((res.status >= 200 && res.status < 300) || res.status === 207 || res.status === 404) {
      return {
        ok: true,
        action: 'test',
        provider: 'webdav',
        timestamp: nowIso,
        detail: {
          url: baseUrl,
          targetFileUrl,
          httpStatus: res.status,
          davHeader: res.headers.dav || null
        }
      };
    }
    return { ok: false, code: 'ERR_WEBDAV_REQUEST_FAILED', error: `WebDAV 连通性校验失败 (HTTP ${res.status})` };
  }

  if (action === 'push') {
    const forcePush = options?.force === true;
    if (!forcePush && record.state.remoteUpdatedAt) {
      const probeRes = await executeHttpRequest({
        method: 'GET',
        url: targetFileUrl,
        headers: baseHeaders,
        enforceSsrfDnsGuard: true
      }, httpOptions);
      if (probeRes.status === 401 || probeRes.status === 403) {
        return { ok: false, code: 'ERR_WEBDAV_AUTH_FAILED', error: `WebDAV 推送前检查鉴权失败 (HTTP ${probeRes.status})` };
      }
      if (probeRes.status >= 200 && probeRes.status < 300) {
        const remoteExportedAt = extractRemoteExportedAtFromText(probeRes.body);
        const conflict = checkRemoteNewerConflict(record.state.remoteUpdatedAt, remoteExportedAt, forcePush);
        if (conflict) return conflict;
      }
    }

    const exported = await exportConfigBundleAsync({
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      includeCredentials: cfg.includeCredentials === true,
      passphrase: effectivePassphrase
    });
    const text = JSON.stringify(exported.bundle, null, 2);
    const res = await executeHttpRequest({
      method: 'PUT',
      url: targetFileUrl,
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: text,
      enforceSsrfDnsGuard: true
    }, httpOptions);

    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_WEBDAV_AUTH_FAILED', error: `WebDAV 上传鉴权失败 (HTTP ${res.status})` };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, code: 'ERR_WEBDAV_REQUEST_FAILED', error: `WebDAV 上传失败 (HTTP ${res.status})` };
    }

    const nextWebDavPushState = {
      lastPushAt: nowIso,
      remoteUpdatedAt: exported.meta.exportedAt,
      lastError: null
    };
    Object.assign(record.state, nextWebDavPushState);
    mergeAndPersistSyncState(paths, nextWebDavPushState);

    return {
      ok: true,
      action: 'push',
      provider: 'webdav',
      timestamp: nowIso,
      detail: {
        targetFileUrl,
        httpStatus: res.status,
        sizeBytes: Buffer.byteLength(text, 'utf8'),
        encrypted: exported.meta.encrypted,
        includesCredentials: exported.meta.includesCredentials,
        sections: exported.meta.sections
      }
    };
  }

  if (action === 'pull') {
    const res = await executeHttpRequest({
      method: 'GET',
      url: targetFileUrl,
      headers: baseHeaders,
      enforceSsrfDnsGuard: true
    }, httpOptions);

    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: 'ERR_WEBDAV_AUTH_FAILED', error: `WebDAV 下载鉴权失败 (HTTP ${res.status})` };
    }
    if (res.status === 404) {
      return { ok: false, code: 'ERR_REMOTE_NOT_FOUND', error: `WebDAV 远端尚未找到备份文件: ${SYNC_BACKUP_FILENAME}` };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, code: 'ERR_WEBDAV_REQUEST_FAILED', error: `WebDAV 下载失败 (HTTP ${res.status})` };
    }

    const pullCredOpts = resolvePullImportCredentialOptions(cfg, options);
    const imported = await importConfigBundleAsync(res.body, {
      ...options,
      stateDir: paths.stateDir,
      settingsPath: paths.settingsPath,
      modulesPath: paths.modulesPath,
      customModelsPath: paths.customModelsPath,
      accountsPath: paths.accountsPath,
      passphrase: effectivePassphrase,
      includeCredentials: pullCredOpts.includeCredentials,
      autoAllowEncryptedCredentials: pullCredOpts.autoAllowEncryptedCredentials,
      reason: 'pre-sync-pull'
    });
    if (!imported.ok) return imported;

    const nextWebDavPullState = {
      lastPullAt: nowIso,
      remoteUpdatedAt: imported.meta?.exportedAt || res.headers['last-modified'] || nowIso,
      lastError: null
    };
    Object.assign(record.state, nextWebDavPullState);
    mergeAndPersistSyncState(paths, nextWebDavPullState);

    return {
      ok: true,
      action: 'pull',
      provider: 'webdav',
      timestamp: nowIso,
      snapshotId: imported.snapshotId,
      detail: {
        targetFileUrl,
        appliedSections: imported.appliedSections,
        meta: imported.meta
      }
    };
  }

  return { ok: false, code: 'ERR_INVALID_ACTION', error: `不支持的同步动作: ${action}` };
}

async function runConfigSync(request = {}, options = {}) {
  const reqObj = isPlainObject(request) ? request : {};
  const action = String(reqObj.action || '').trim().toLowerCase();
  if (!VALID_SYNC_ACTIONS.has(action)) {
    return { ok: false, code: 'ERR_INVALID_ACTION', error: `无效的同步动作: ${String(reqObj.action || '')}` };
  }

  const { paths, record } = loadRawSyncSettings(options);
  const cfg = record.config;
  const provider = cfg.provider;
  if (!provider || provider === 'none') {
    return { ok: false, code: 'ERR_PROVIDER_NOT_CONFIGURED', error: '尚未选择云同步通道，请先配置 folder / gist / webdav' };
  }

  const effectivePassphrase = (typeof reqObj.passphrase === 'string' && reqObj.passphrase.length > 0)
    ? reqObj.passphrase
    : (cfg.encryptionPassphrase || '');
  if (action === 'push' && cfg.includeCredentials === true && !effectivePassphrase) {
    return {
      ok: false,
      code: 'ERR_PASSPHRASE_REQUIRED',
      error: '同步账号凭据与 API Key 至云端时请先设置加密口令'
    };
  }
  const secretsToRedact = [cfg.gistToken, cfg.webdavPassword, cfg.encryptionPassphrase, effectivePassphrase];

  const explicitIncludeCredentials = typeof reqObj.includeCredentials === 'boolean'
    ? reqObj.includeCredentials
    : (typeof options.includeCredentials === 'boolean' ? options.includeCredentials : undefined);
  const reqTimeoutMs = resolvePositiveTimeoutMs(reqObj.timeoutMs);
  const reqHardTimeoutMs = resolvePositiveTimeoutMs(reqObj.hardTimeoutMs);

  const effectiveOptions = {
    ...options,
    force: reqObj.force === true,
    ...(typeof explicitIncludeCredentials === 'boolean' ? { explicitIncludeCredentials } : {}),
    ...(reqTimeoutMs !== null ? { timeoutMs: reqTimeoutMs } : {}),
    ...(reqHardTimeoutMs !== null ? { hardTimeoutMs: reqHardTimeoutMs } : {})
  };

  try {
    let result;
    if (provider === 'folder') {
      result = await runFolderSyncAction(action, record, paths, effectivePassphrase, effectiveOptions);
    } else if (provider === 'gist') {
      result = await runGistSyncAction(action, record, paths, effectivePassphrase, effectiveOptions);
    } else if (provider === 'webdav') {
      result = await runWebDavSyncAction(action, record, paths, effectivePassphrase, effectiveOptions);
    } else {
      result = { ok: false, code: 'ERR_INVALID_PROVIDER', error: `不支持的云同步通道: ${provider}` };
    }

    if (!result.ok) {
      const safeErr = redactSensitiveText(result.error || '同步执行失败', secretsToRedact);
      record.state.lastError = safeErr;
      try { mergeAndPersistSyncState(paths, { lastError: safeErr }); } catch { }
      return {
        ...result,
        action,
        provider,
        timestamp: new Date().toISOString(),
        error: safeErr
      };
    }
    return result;
  } catch (err) {
    const safeErr = redactSensitiveText(err?.message || '同步过程发生未知错误', secretsToRedact);
    record.state.lastError = safeErr;
    try { mergeAndPersistSyncState(paths, { lastError: safeErr }); } catch { }
    return {
      ok: false,
      code: err?.code || 'ERR_SYNC_FAILED',
      action,
      provider,
      timestamp: new Date().toISOString(),
      error: safeErr
    };
  }
}

function notifyConfigChangedForAutoSync(stateDirOrOptions, extraOptions = {}) {
  const opts = typeof stateDirOrOptions === 'string'
    ? { ...extraOptions, stateDir: stateDirOrOptions }
    : (isPlainObject(stateDirOrOptions) ? { ...extraOptions, ...stateDirOrOptions } : { ...extraOptions });

  let loaded;
  try {
    loaded = loadRawSyncSettings(opts);
  } catch {
    return { scheduled: false, reason: 'load_failed' };
  }
  const { paths, record } = loaded;
  const cfg = record.config;
  if (!cfg.enabled || !cfg.autoSync || !cfg.provider || cfg.provider === 'none') {
    return { scheduled: false, reason: 'disabled' };
  }

  const key = normalizePathCompare(paths.stateDir, paths.platform);
  const debounceMs = Number.isFinite(Number(opts.debounceMs)) && Number(opts.debounceMs) >= 0
    ? Number(opts.debounceMs)
    : DEFAULT_AUTOSYNC_DEBOUNCE_MS;

  const existingTimer = autoSyncTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    autoSyncTimers.delete(key);
  }

  const runSilentPush = async () => {
    autoSyncTimers.delete(key);
    const prevPromise = autoSyncInFlight.get(key) || Promise.resolve();
    const task = prevPromise.catch(() => {}).then(async () => {
      try {
        const res = await runConfigSync({ action: 'push' }, {
          ...opts,
          stateDir: paths.stateDir,
          settingsPath: paths.settingsPath,
          modulesPath: paths.modulesPath,
          customModelsPath: paths.customModelsPath,
          accountsPath: paths.accountsPath
        });
        if (typeof opts.onComplete === 'function') {
          try { opts.onComplete(res); } catch { }
        }
        return res;
      } catch (err) {
        const fallbackRes = { ok: false, code: err?.code || 'ERR_AUTOSYNC_FAILED', error: err?.message || 'auto_sync_failed' };
        if (typeof opts.onComplete === 'function') {
          try { opts.onComplete(fallbackRes); } catch { }
        }
        return fallbackRes;
      }
    });
    autoSyncInFlight.set(key, task);
    task.finally(() => {
      if (autoSyncInFlight.get(key) === task) {
        autoSyncInFlight.delete(key);
      }
    });
    return task;
  };

  const timer = setTimeout(() => {
    void runSilentPush();
  }, debounceMs);
  if (typeof timer.unref === 'function') timer.unref();
  autoSyncTimers.set(key, timer);

  return {
    scheduled: true,
    provider: cfg.provider,
    debounceMs
  };
}

function isAutoSyncInFlight(stateDir) {
  if (!stateDir) return autoSyncInFlight.size > 0;
  const key = normalizePathCompare(stateDir);
  return autoSyncInFlight.has(key);
}

function cancelPendingAutoSync(stateDir = null) {
  if (!stateDir) {
    for (const timer of autoSyncTimers.values()) clearTimeout(timer);
    autoSyncTimers.clear();
    return;
  }
  const key = normalizePathCompare(stateDir);
  const timer = autoSyncTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    autoSyncTimers.delete(key);
  }
}

module.exports = {
  CONFIG_BACKUP_SCHEMA,
  KDF_ALGORITHM,
  KDF_ITERATIONS,
  SYNC_SETTINGS_FILENAME,
  SYNC_BACKUP_FILENAME,
  SNAPSHOTS_DIRNAME,
  MAX_ROLLING_SNAPSHOTS,
  MAX_BUNDLE_BYTES,
  resolveConfigPaths,
  readJsonFileSafe,
  maskSecretToken,
  redactSensitiveText,
  stripSensitiveSettingsForExport,
  stripSensitiveModulesForExport,
  preserveExistingLocalSettingsSecrets,
  preserveCrossDeviceLocalStarBadge,
  preserveLocalModuleSecrets,
  mergeSessionStatusForSync,
  atomicWriteJsonFile,
  atomicWriteTextFile,
  invalidateDownstreamCaches,
  mergeAndPersistSyncState,
  executeHttpRequest,
  validateSyncFolderPath,
  validateWebDavUrl,
  resolveWebDavFileUrl,
  isBlockedWebDavSsrfIp,
  encryptConfigBundle,
  encryptConfigBundleAsync,
  decryptConfigBundle,
  decryptConfigBundleAsync,
  exportConfigBundle,
  exportConfigBundleAsync,
  previewConfigBundle,
  importConfigBundle,
  importConfigBundleAsync,
  createRollingSnapshot,
  listConfigSnapshots,
  restoreConfigSnapshot,
  getSyncStatus,
  saveSyncSettings,
  runConfigSync,
  notifyConfigChangedForAutoSync,
  isAutoSyncInFlight,
  cancelPendingAutoSync
};
