'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { execFile } = require('node:child_process');

const STAR_BADGE_REPO_OWNER = 'elviscjn-cjn';
const STAR_BADGE_REPO_NAME = 'antigravity-context-viewer';
const STAR_BADGE_REPO_FULL = `${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`;
const STAR_BADGE_REPO_URL = `https://github.com/${STAR_BADGE_REPO_FULL}`;
const STAR_BADGE_RESERVED_AUTHOR = STAR_BADGE_REPO_OWNER;
const STAR_BADGE_RESERVED_AUTHORS = new Set([
  STAR_BADGE_REPO_OWNER.toLowerCase(),
  'elvisc06'
]);
const STAR_BADGE_DEFAULT_API_BASE = 'https://api.github.com';
const STAR_BADGE_USER_AGENT = 'Antigravity-Context-Viewer';
const STAR_BADGE_MAX_REDIRECTS = 4;
const STAR_BADGE_REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const STAR_BADGE_ALLOWED_REDIRECT_HOSTS = new Set(['api.github.com', 'github.com']);
const STAR_BADGE_CANONICAL_REPO_IDS = new Set([1079825753]);
const STAR_BADGE_KNOWN_REPO_FULL_NAMES = new Set([
  STAR_BADGE_REPO_FULL.toLowerCase(),
  'elvisc06/antigravity-context-viewer'
]);

const STAR_BADGE_FOUNDER_LIMIT = 5000;
const STAR_BADGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STAR_BADGE_GH_DETECT_CACHE_TTL_MS = 10 * 60 * 1000;
const STAR_BADGE_GH_DETECT_TIMEOUT_MS = 3000;
const STAR_BADGE_RECENT_STAR_WINDOW_MS = 36 * 60 * 60 * 1000;
const STAR_BADGE_REPO_GENESIS_MS = Date.parse('2026-11-09T00:00:00Z');
const STAR_BADGE_CURRENT_REPO_OWNER = 'elvisc06';
const STAR_BADGE_FETCH_TIMEOUT_MS = 5500;
const STAR_BADGE_MAX_PAGES = 12;
const STAR_BADGE_PER_PAGE = 100;
const STAR_BADGE_FALLBACK_STARS = 3201;
const STAR_BADGE_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const CYBER_NAMEPLATE_SEAL_FILENAME = 'cyber-nameplate-seal.json';

const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const FINGERPRINT_HEX_RE = /^[a-f0-9]{16}$/i;

const STAR_BADGE_DEFAULTS = Object.freeze({
  username: '',
  claimed: false,
  badgeNumber: null,
  tier: null,
  starredAt: null,
  claimedAt: null,
  founderThemeActive: false,
  hideCornerProgress: false,
  cachedStars: null,
  cachedAt: 0,
  machineFingerprint: null
});

let ghDetectCache = {
  checkedAt: 0,
  available: false,
  username: null,
  key: ''
};

const starCanonicalRepoPrefixCache = new Map();
const repoStarEtagCache = new Map();

function clearGhCliDetectCache() {
  ghDetectCache = {
    checkedAt: 0,
    available: false,
    username: null,
    key: ''
  };
}

function clearStarBadgeRequestCaches() {
  starCanonicalRepoPrefixCache.clear();
  repoStarEtagCache.clear();
}

function formatBadgeNumber(num) {
  const n = Math.floor(Number(num));
  if (!Number.isInteger(n) || n < 1) return '';
  return n < 10000 ? String(n).padStart(4, '0') : String(n);
}

function normalizeGithubUsernameInput(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().replace(/^<|>$/g, '').trim();
  if (!s) return '';
  const urlMatch = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38})(?:[/?#].*)?$/i.exec(s);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  if (s.startsWith('@')) {
    s = s.slice(1).trim();
  }
  s = s.replace(/\/+$/, '');
  return s;
}

function isValidGithubUsername(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 39) return false;
  return GITHUB_USERNAME_RE.test(trimmed);
}

function normalizeIsoTimestamp(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function getSafeOsUsername(options = {}) {
  if (typeof options.osUsername === 'string') return options.osUsername.trim();
  try {
    const info = os.userInfo();
    if (info && typeof info.username === 'string' && info.username.trim()) {
      return info.username.trim();
    }
  } catch { }
  return String(process.env.USERNAME || process.env.USER || '').trim();
}

function computeMachineFingerprint(options = {}) {
  if (typeof options.machineFingerprint === 'string' && options.machineFingerprint.trim()) {
    return options.machineFingerprint.trim().toLowerCase();
  }
  const hostname = typeof options.hostname === 'string' ? options.hostname : os.hostname();
  const osUser = getSafeOsUsername(options);
  return crypto
    .createHash('sha256')
    .update(`${hostname}|${osUser}`)
    .digest('hex')
    .slice(0, 16);
}

function resolveSealDir(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof opts.sealDir === 'string' && opts.sealDir.trim()) {
    return path.resolve(opts.sealDir.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.resolve(opts.stateDir.trim());
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.dirname(path.resolve(opts.settingsPath.trim()));
  }
  const dirLike = opts.targetDir || opts.agDir;
  if (typeof dirLike === 'string' && dirLike.trim()) {
    const resolved = path.resolve(dirLike.trim());
    return resolved.endsWith('.json') ? path.dirname(resolved) : resolved;
  }
  try {
    const asarEngine = require('./asar-engine');
    if (asarEngine && typeof asarEngine.getStateDir === 'function') {
      return asarEngine.getStateDir();
    }
  } catch { }
  const envState = String(process.env.AG_METER_STATE_DIR || '').trim();
  if (envState) return path.resolve(envState);
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'AntigravityContextMeter');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'AntigravityContextMeter');
  }
  return path.join(process.env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'AntigravityContextMeter');
}

function resolveSealFilePath(options = {}) {
  return path.join(resolveSealDir(options), CYBER_NAMEPLATE_SEAL_FILENAME);
}

function readMachineSeal(options = {}) {
  try {
    const sealPath = resolveSealFilePath(options);
    if (!fs.existsSync(sealPath)) return null;
    const raw = fs.readFileSync(sealPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeMachineSeal(badgeState, options = {}) {
  const clean = sanitizeStarBadgeSettings(badgeState);
  const sealPath = resolveSealFilePath(options);
  const fp = computeMachineFingerprint(options);
  const nowIso = new Date(Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now()).toISOString();
  const payload = {
    version: 1,
    fingerprint: fp,
    username: clean.username,
    badgeNumber: clean.badgeNumber,
    tier: clean.tier,
    claimedAt: clean.claimedAt || nowIso,
    sealedAt: nowIso
  };
  try {
    fs.mkdirSync(path.dirname(sealPath), { recursive: true });
    const tmpPath = `${sealPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    try {
      fs.renameSync(tmpPath, sealPath);
    } catch {
      fs.writeFileSync(sealPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
      try { fs.unlinkSync(tmpPath); } catch { }
    }
    return { ok: true, path: sealPath, fingerprint: fp, seal: payload };
  } catch {
    return { ok: false, path: sealPath, fingerprint: fp, seal: null };
  }
}

function sanitizeStarBadgeSettings(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const rawUsername = typeof src.username === 'string' ? src.username.trim() : '';
  const username = isValidGithubUsername(rawUsername) ? rawUsername : '';

  const numRaw = src.badgeNumber === null || src.badgeNumber === undefined || src.badgeNumber === ''
    ? null
    : Number(src.badgeNumber);
  const validBadgeNumber = Number.isInteger(numRaw) && numRaw >= 1 && numRaw <= 100000000
    ? numRaw
    : null;

  const claimed = src.claimed === true && Boolean(username) && validBadgeNumber !== null;
  const badgeNumber = claimed ? validBadgeNumber : null;
  const tier = claimed
    ? ((src.tier === 'founder' || src.tier === 'early')
      ? src.tier
      : (badgeNumber <= STAR_BADGE_FOUNDER_LIMIT ? 'founder' : 'early'))
    : null;

  const starredAt = claimed ? normalizeIsoTimestamp(src.starredAt) : null;
  const claimedAt = claimed ? normalizeIsoTimestamp(src.claimedAt) : null;
  const founderThemeActive = claimed && src.founderThemeActive === true;
  const hideCornerProgress = src.hideCornerProgress === true;

  const starsRaw = src.cachedStars === null || src.cachedStars === undefined || src.cachedStars === ''
    ? null
    : Number(src.cachedStars);
  const cachedStars = Number.isInteger(starsRaw) && starsRaw >= 0 && starsRaw <= 100000000
    ? starsRaw
    : null;

  const cachedAtRaw = Number(src.cachedAt);
  const cachedAt = (cachedStars !== null && Number.isFinite(cachedAtRaw) && cachedAtRaw > 0)
    ? Math.floor(cachedAtRaw)
    : 0;

  const fpRaw = typeof src.machineFingerprint === 'string' ? src.machineFingerprint.trim().toLowerCase() : '';
  const machineFingerprint = claimed && fpRaw && (FINGERPRINT_HEX_RE.test(fpRaw) || fpRaw.length >= 6)
    ? fpRaw
    : null;

  return {
    username,
    claimed,
    badgeNumber,
    tier,
    starredAt,
    claimedAt,
    founderThemeActive,
    hideCornerProgress,
    cachedStars,
    cachedAt,
    machineFingerprint
  };
}

function verifyStarBadgeWithSeal(rawBadge, options = {}) {
  const clean = sanitizeStarBadgeSettings(rawBadge);
  if (!clean.claimed) {
    return { badge: clean, sealValid: true, sealMismatch: false };
  }
  const currentFp = computeMachineFingerprint(options);
  const seal = readMachineSeal(options);
  const sealFp = typeof seal?.fingerprint === 'string' ? seal.fingerprint.trim().toLowerCase() : '';
  const sealUser = typeof seal?.username === 'string' ? seal.username.trim().toLowerCase() : '';
  const sealNum = Number(seal?.badgeNumber);

  const fpMatchesSeal = Boolean(sealFp) && sealFp === currentFp;
  const identityMatchesSeal = sealUser === clean.username.toLowerCase() && sealNum === clean.badgeNumber;
  const embeddedFpMatches = !clean.machineFingerprint || clean.machineFingerprint === currentFp;

  if (fpMatchesSeal && identityMatchesSeal && embeddedFpMatches) {
    return { badge: clean, sealValid: true, sealMismatch: false };
  }

  const downgraded = sanitizeStarBadgeSettings({
    username: '',
    claimed: false,
    badgeNumber: null,
    tier: null,
    starredAt: null,
    claimedAt: null,
    founderThemeActive: false,
    hideCornerProgress: clean.hideCornerProgress,
    cachedStars: clean.cachedStars,
    cachedAt: clean.cachedAt,
    machineFingerprint: null
  });
  return { badge: downgraded, sealValid: false, sealMismatch: true };
}

function isAuthorMachineEnvironment(options = {}, detectedGhUser = null) {
  const opts = options && typeof options === 'object' ? options : {};
  if (opts.isAuthorMachine === true) return true;
  if (opts.isAuthorMachine === false) return false;
  if (typeof detectedGhUser === 'string' && STAR_BADGE_RESERVED_AUTHORS.has(detectedGhUser.trim().toLowerCase())) {
    return true;
  }
  const osUser = getSafeOsUsername(opts).toLowerCase();
  if (osUser === 'elvis') return true;
  return false;
}

function computeBadgeNumberAndTier({ totalStars, starredAt = null, nowMs = Date.now() }) {
  const safeTotal = Math.max(1, Number.isInteger(totalStars) && totalStars > 0 ? totalStars : STAR_BADGE_FALLBACK_STARS);
  const tNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const parsedStarMs = typeof starredAt === 'string' && starredAt.trim() ? Date.parse(starredAt.trim()) : NaN;

  let badgeNumber = safeTotal;
  let estimatedFromHistory = false;

  if (Number.isFinite(parsedStarMs) && (tNow - parsedStarMs) > STAR_BADGE_RECENT_STAR_WINDOW_MS) {
    const span = Math.max(1, tNow - STAR_BADGE_REPO_GENESIS_MS);
    const rawRatio = (parsedStarMs - STAR_BADGE_REPO_GENESIS_MS) / span;
    const clampedRatio = Math.min(0.99, Math.max(0.01, rawRatio));
    badgeNumber = Math.max(1, Math.min(safeTotal, Math.round(safeTotal * Math.pow(clampedRatio, 1.35))));
    estimatedFromHistory = true;
  }

  const tier = badgeNumber <= STAR_BADGE_FOUNDER_LIMIT ? 'founder' : 'early';
  return { badgeNumber, tier, estimatedFromHistory };
}

function findGhExecutablePath(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof opts.ghPath === 'string' && opts.ghPath.trim()) {
    return opts.ghPath.trim();
  }
  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  const pathSep = platform === 'win32' ? ';' : ':';
  const binNames = platform === 'win32' ? ['gh.exe', 'gh.cmd', 'gh'] : ['gh'];

  const pathEnv = String(env.PATH || env.Path || '');
  for (const dir of pathEnv.split(pathSep)) {
    const cleanDir = dir.trim().replace(/^"|"$/g, '');
    if (!cleanDir) continue;
    for (const bn of binNames) {
      const candidate = path.join(cleanDir, bn);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch { }
    }
  }

  const localAppData = String(env.LOCALAPPDATA || '').trim();
  const candidates = platform === 'win32'
    ? [
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      'D:\\Tools\\gh\\bin\\gh.exe',
      ...(localAppData ? [path.join(localAppData, 'Programs', 'GitHub CLI', 'gh.exe')] : [])
    ]
    : [
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/usr/bin/gh'
    ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch { }
  }

  return platform === 'win32' ? 'gh.exe' : 'gh';
}

async function runGhCommandAsync(args, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = Math.max(500, Math.min(15000, Number(opts.ghTimeoutMs) || STAR_BADGE_GH_DETECT_TIMEOUT_MS));

  if (typeof opts.ghRunner === 'function') {
    try {
      const res = await opts.ghRunner(args, { timeoutMs });
      if (typeof res === 'string') {
        return { ok: true, stdout: res, stderr: '', code: 0 };
      }
      if (res && typeof res === 'object') {
        const ok = res.ok !== undefined ? Boolean(res.ok) : (Number(res.code ?? 0) === 0);
        return {
          ok,
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? ''),
          code: Number.isFinite(Number(res.code)) ? Number(res.code) : (ok ? 0 : 1)
        };
      }
      return { ok: false, stdout: '', stderr: 'invalid_mock_result', code: 1 };
    } catch (err) {
      return { ok: false, stdout: '', stderr: err?.message || 'gh_runner_failed', code: 1 };
    }
  }

  const ghBin = findGhExecutablePath(opts);
  return await new Promise((resolve) => {
    try {
      execFile(
        ghBin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || err.message || ''),
              code: Number.isFinite(Number(err.code)) ? Number(err.code) : 1
            });
            return;
          }
          resolve({
            ok: true,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            code: 0
          });
        }
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: err?.message || 'exec_failed', code: 1 });
    }
  });
}

async function detectGhCliLoginAsync(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const hasCustomRunner = typeof opts.ghRunner === 'function';
  const cacheKey = String(opts.ghPath || 'default');

  if (
    !hasCustomRunner
    && opts.forceGhDetect !== true
    && opts.bypassGhCache !== true
    && ghDetectCache.key === cacheKey
    && ghDetectCache.checkedAt > 0
    && (nowMs - ghDetectCache.checkedAt) >= 0
    && (nowMs - ghDetectCache.checkedAt) < STAR_BADGE_GH_DETECT_CACHE_TTL_MS
  ) {
    return {
      available: ghDetectCache.available,
      username: ghDetectCache.username,
      fromCache: true
    };
  }

  const res = await runGhCommandAsync(['api', 'user', '--jq', '.login'], {
    ...opts,
    ghTimeoutMs: opts.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS
  });

  const rawLogin = String(res.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  const valid = res.ok && isValidGithubUsername(rawLogin);
  const result = {
    available: valid,
    username: valid ? rawLogin : null,
    fromCache: false
  };

  if (!hasCustomRunner) {
    ghDetectCache = {
      checkedAt: nowMs,
      available: result.available,
      username: result.username,
      key: cacheKey
    };
  }

  return result;
}

async function starRepoViaGhCliAsync(options = {}) {
  const ghOpts = {
    ...options,
    ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS
  };
  const res = await runGhCommandAsync(
    ['api', '-X', 'PUT', `/user/starred/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`],
    ghOpts
  );
  if (res.ok) {
    return { ok: true, stderr: res.stderr };
  }
  const alreadyRes = await runGhCommandAsync(
    ['api', `user/starred/${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`],
    ghOpts
  );
  if (alreadyRes.ok) {
    return { ok: true, stderr: '' };
  }
  const renamedPutRes = await runGhCommandAsync(
    ['api', '-X', 'PUT', `/user/starred/${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`],
    ghOpts
  );
  return { ok: renamedPutRes.ok, stderr: renamedPutRes.stderr || res.stderr };
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function readHeaderValueCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = String(name || '').toLowerCase();
  if (!target) return '';
  if (typeof headers.get === 'function') {
    const val = headers.get(target) ?? headers.get(name);
    return val === null || val === undefined ? '' : String(val);
  }
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) {
      if (Array.isArray(v)) return v.join(', ');
      return v === null || v === undefined ? '' : String(v);
    }
  }
  return '';
}

function parseGithubRateLimitHeaders(headers, nowMs = Date.now()) {
  const limitRaw = readHeaderValueCaseInsensitive(headers, 'x-ratelimit-limit').trim();
  const remRaw = readHeaderValueCaseInsensitive(headers, 'x-ratelimit-remaining').trim();
  const resetRaw = readHeaderValueCaseInsensitive(headers, 'x-ratelimit-reset').trim();
  const retryRaw = readHeaderValueCaseInsensitive(headers, 'retry-after').trim();

  const limitNum = limitRaw !== '' ? Number(limitRaw) : NaN;
  const remNum = remRaw !== '' ? Number(remRaw) : NaN;
  const resetNum = resetRaw !== '' ? Number(resetRaw) : NaN;

  let retryAfterSec = null;
  if (retryRaw !== '') {
    const n = Number(retryRaw);
    if (Number.isFinite(n) && n >= 0) {
      retryAfterSec = Math.ceil(n);
    } else {
      const parsedDate = Date.parse(retryRaw);
      if (Number.isFinite(parsedDate)) {
        retryAfterSec = Math.max(0, Math.ceil((parsedDate - nowMs) / 1000));
      }
    }
  }

  let resetEpochSec = Number.isFinite(resetNum) && resetNum > 0 ? Math.floor(resetNum) : null;
  if (resetEpochSec === null && retryAfterSec !== null) {
    resetEpochSec = Math.ceil(nowMs / 1000) + retryAfterSec;
  }

  return {
    limit: Number.isFinite(limitNum) && limitNum >= 0 ? Math.floor(limitNum) : null,
    remaining: Number.isFinite(remNum) && remNum >= 0 ? Math.floor(remNum) : null,
    resetEpochSec,
    resetAtIso: resetEpochSec ? new Date(resetEpochSec * 1000).toISOString() : null,
    retryAfterSec
  };
}

function classifyGithubErrorCategory(res) {
  if (!res || typeof res !== 'object') return 'network_offline';
  if (res.ok || res.status === 304) return null;
  const status = Number(res.status || 0);
  const rl = res.rateLimit || parseGithubRateLimitHeaders(res.headers);
  const msg = `${res.data?.message || ''} ${res.error || ''}`.toLowerCase();

  if (status === 401 || (status === 403 && /(?:bad credentials|token revoked|token expired|invalid token)/i.test(msg))) {
    return 'auth_expired';
  }
  if (
    status === 429
    || (status === 403 && (
      rl.remaining === 0
      || rl.retryAfterSec !== null
      || /(?:secondary\s+)?rate\s*limit|abuse\s*detection|quota\s*exceeded/i.test(msg)
    ))
  ) {
    return 'rate_limited';
  }
  if (status === 0 || (status >= 500 && status <= 599)) {
    return 'network_offline';
  }
  return null;
}

function parseRateLimitResetIso(headers) {
  return parseGithubRateLimitHeaders(headers).resetAtIso;
}

function isAllowedStarRedirectTarget(origUrl, targetUrl) {
  if (!origUrl || !targetUrl) return false;
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') return false;
  const origHost = String(origUrl.hostname || '').toLowerCase();
  const targetHost = String(targetUrl.hostname || '').toLowerCase();
  const origLoopback = isLoopbackHost(origHost);
  const targetLoopback = isLoopbackHost(targetHost);
  if (origUrl.protocol === 'https:' && targetUrl.protocol !== 'https:' && !(origLoopback && targetLoopback)) {
    return false;
  }
  if (targetHost === origHost) return true;
  if (origLoopback && targetLoopback) return true;
  if (STAR_BADGE_ALLOWED_REDIRECT_HOSTS.has(origHost) && STAR_BADGE_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
    return true;
  }
  return false;
}

function shouldKeepAuthHeaderOnRedirect(origUrl, targetUrl) {
  if (!origUrl || !targetUrl) return false;
  if (origUrl.origin === targetUrl.origin) return true;
  const origHost = String(origUrl.hostname || '').toLowerCase();
  const targetHost = String(targetUrl.hostname || '').toLowerCase();
  if (origUrl.protocol === 'https:' && targetUrl.protocol === 'https:') {
    if (STAR_BADGE_ALLOWED_REDIRECT_HOSTS.has(origHost) && STAR_BADGE_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
      return true;
    }
  }
  return false;
}

function stripSensitiveHeadersForRedirect(headers) {
  const next = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const low = k.toLowerCase();
    if (low === 'authorization' || low === 'cookie' || low === 'proxy-authorization') continue;
    next[k] = v;
  }
  return next;
}

function recordCanonicalRepoPrefixFromRedirect(origUrl, targetUrl) {
  try {
    const origPath = String(origUrl.pathname || '');
    const targetPath = String(targetUrl.pathname || '');
    const expectedPrefix = `/repos/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`.toLowerCase();
    if (!origPath.toLowerCase().startsWith(expectedPrefix)) return;

    const repoIdMatch = /^(\/repositories\/(\d+))(?:\/|$)/i.exec(targetPath);
    if (repoIdMatch) {
      const apiOrigin = origUrl.origin;
      starCanonicalRepoPrefixCache.set(apiOrigin, repoIdMatch[1]);
      const idNum = Number(repoIdMatch[2]);
      if (Number.isInteger(idNum) && idNum > 0) STAR_BADGE_CANONICAL_REPO_IDS.add(idNum);
      return;
    }
    const renamedMatch = /^(\/repos\/([^/]+)\/([^/]+))(?:\/|$)/i.exec(targetPath);
    if (renamedMatch) {
      const apiOrigin = origUrl.origin;
      starCanonicalRepoPrefixCache.set(apiOrigin, renamedMatch[1]);
      STAR_BADGE_KNOWN_REPO_FULL_NAMES.add(`${renamedMatch[2]}/${renamedMatch[3]}`.toLowerCase());
    }
  } catch { }
}

function resolveStarRepoApiUrl(apiBase) {
  try {
    const baseUrl = new URL(apiBase);
    const cachedPrefix = starCanonicalRepoPrefixCache.get(baseUrl.origin);
    if (cachedPrefix) {
      return `${apiBase}${cachedPrefix}`;
    }
  } catch { }
  return `${apiBase}/repos/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`;
}

function resolveProxyConfigSafely(hostname, proxySettings = null) {
  if (isLoopbackHost(hostname)) return null;
  try {
    const proxyMod = require('./meter-proxy');
    if (proxyMod && typeof proxyMod.detectProxyConfig === 'function') {
      const detectInput = (proxySettings && typeof proxySettings === 'object') ? proxySettings : {};
      const info = proxyMod.detectProxyConfig(detectInput);
      if (info && info.enabled && info.httpProxy) {
        if (typeof proxyMod.matchesNoProxy === 'function' && proxyMod.matchesNoProxy(hostname, info.noProxy)) {
          return null;
        }
        if (typeof proxyMod.parseAndValidateProxyUrl === 'function') {
          const parsed = proxyMod.parseAndValidateProxyUrl(info.httpProxy);
          if (parsed && parsed.ok) return parsed;
        }
      }
    }
  } catch { }
  return null;
}

function resolveOptionalGithubAuthToken(options = {}) {
  if (!options || typeof options !== 'object') return '';
  if (typeof options.githubToken === 'string' && options.githubToken.trim()) {
    return options.githubToken.trim();
  }
  if (options.apiBaseUrl || typeof options.fetchImpl === 'function' || process.env.NODE_TEST_CONTEXT || process.env.AG_METER_TEST_MODE === '1') {
    return '';
  }
  const envTok = String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  return envTok;
}

async function requestJsonGetSingleHop(urlStr, headers, { timeoutMs = STAR_BADGE_FETCH_TIMEOUT_MS, fetchImpl = null, useProxy = true, proxySettings = null, _directFallbackTried = false } = {}) {
  if (typeof fetchImpl === 'function') {
    try {
      const resp = await fetchImpl(urlStr, { method: 'GET', headers, timeoutMs });
      if (!resp || typeof resp !== 'object') {
        return { ok: false, notModified: false, status: 0, headers: {}, data: null, error: 'empty_response' };
      }
      const status = Number(resp.status ?? resp.statusCode ?? 0) || 0;
      const respHeaders = resp.headers || {};
      let data = null;
      if (status !== 304) {
        if (resp.data !== undefined) {
          data = resp.data;
        } else if (typeof resp.json === 'function') {
          try { data = await resp.json(); } catch { data = null; }
        } else if (typeof resp.text === 'function') {
          try {
            const txt = await resp.text();
            data = txt ? JSON.parse(txt) : null;
          } catch { data = null; }
        } else if (typeof resp.body === 'string') {
          try { data = resp.body ? JSON.parse(resp.body) : null; } catch { data = null; }
        }
      }
      const notModified = status === 304;
      return { ok: (status >= 200 && status < 300) || notModified, notModified, status, headers: respHeaders, data, error: null };
    } catch (err) {
      return { ok: false, notModified: false, status: 0, headers: {}, data: null, error: err?.message || 'fetch_failed' };
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, notModified: false, status: 0, headers: {}, data: null, error: 'invalid_url' };
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const transportMod = isHttps ? https : http;
  const effectiveTimeout = Math.max(500, Math.min(30000, Number(timeoutMs) || STAR_BADGE_FETCH_TIMEOUT_MS));

  let tunnelSocket = null;
  let usedProxyTunnel = false;
  if (useProxy !== false && isHttps) {
    const parsedProxy = resolveProxyConfigSafely(parsedUrl.hostname, proxySettings);
    if (parsedProxy) {
      usedProxyTunnel = true;
      try {
        const collector = require('./meter-collector');
        const targetPort = Number(parsedUrl.port) || 443;
        if ((parsedProxy.protocol === 'socks5:' || parsedProxy.protocol === 'socks5h:') && typeof collector.openSocks5Tunnel === 'function') {
          tunnelSocket = await collector.openSocks5Tunnel(parsedProxy, parsedUrl.hostname, targetPort, effectiveTimeout);
        } else if (typeof collector.openHttpConnectTunnel === 'function') {
          tunnelSocket = await collector.openHttpConnectTunnel(parsedProxy, parsedUrl.hostname, targetPort, effectiveTimeout);
        }
      } catch (tunnelErr) {
        if (!_directFallbackTried) {
          return await requestJsonGetSingleHop(urlStr, headers, {
            timeoutMs,
            fetchImpl,
            useProxy: false,
            proxySettings: null,
            _directFallbackTried: true
          });
        }
        return { ok: false, notModified: false, status: 0, headers: {}, data: null, error: tunnelErr?.message || 'proxy_tunnel_failed' };
      }
    }
  }

  return await new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const reqOptions = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port ? Number(parsedUrl.port) : (isHttps ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method: 'GET',
      headers,
      timeout: effectiveTimeout
    };

    if (tunnelSocket) {
      reqOptions.socket = tunnelSocket;
      reqOptions.agent = false;
      if (isHttps) {
        reqOptions.servername = parsedUrl.hostname;
      }
    }

    let req;
    try {
      req = transportMod.request(reqOptions, (res) => {
        const chunks = [];
        let totalBytes = 0;
        let oversized = false;
        res.on('data', (chunk) => {
          if (oversized) return;
          totalBytes += chunk.length;
          if (totalBytes > STAR_BADGE_MAX_RESPONSE_BYTES) {
            oversized = true;
            try { req.destroy(); } catch { }
            finish({ ok: false, notModified: false, status: res.statusCode || 0, headers: res.headers || {}, data: null, error: 'response_too_large' });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (oversized) return;
          const status = Number(res.statusCode || 0);
          const notModified = status === 304;
          const rawText = notModified ? '' : Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (rawText.trim()) {
            try { data = JSON.parse(rawText); } catch { data = null; }
          }
          finish({
            ok: (status >= 200 && status < 300) || notModified,
            notModified,
            status,
            headers: res.headers || {},
            data,
            error: null
          });
        });
        res.on('error', (err) => {
          finish({ ok: false, notModified: false, status: Number(res.statusCode || 0), headers: res.headers || {}, data: null, error: err?.message || 'response_error' });
        });
      });
    } catch (err) {
      try { tunnelSocket?.destroy?.(); } catch { }
      finish({ ok: false, notModified: false, status: 0, headers: {}, data: null, error: err?.message || 'request_init_failed' });
      return;
    }

    req.setTimeout(effectiveTimeout, () => {
      try { req.destroy(new Error('timeout')); } catch { }
      finish({ ok: false, notModified: false, status: 0, headers: {}, data: null, error: 'timeout', _usedProxyTunnel: usedProxyTunnel });
    });
    req.on('error', (err) => {
      finish({ ok: false, notModified: false, status: 0, headers: {}, data: null, error: err?.message || 'network_error', _usedProxyTunnel: usedProxyTunnel });
    });
    req.end();
  }).then(async (hopOut) => {
    if (hopOut && hopOut.status === 0 && hopOut._usedProxyTunnel && !_directFallbackTried) {
      return await requestJsonGetSingleHop(urlStr, headers, {
        timeoutMs,
        fetchImpl,
        useProxy: false,
        proxySettings: null,
        _directFallbackTried: true
      });
    }
    return hopOut;
  });
}

async function requestJsonGet(urlStr, {
  accept,
  etag = '',
  extraHeaders = null,
  authToken = '',
  timeoutMs = STAR_BADGE_FETCH_TIMEOUT_MS,
  fetchImpl = null,
  useProxy = true,
  proxySettings = null,
  maxRedirects = STAR_BADGE_MAX_REDIRECTS,
  _strippedInvalidToken = false
} = {}) {
  const cleanAuthToken = typeof authToken === 'string' ? authToken.trim() : '';
  let currentHeaders = {
    'Accept': accept || 'application/vnd.github+json',
    'User-Agent': STAR_BADGE_USER_AGENT,
    ...(cleanAuthToken ? { 'Authorization': `Bearer ${cleanAuthToken}` } : {}),
    ...(extraHeaders && typeof extraHeaders === 'object' ? extraHeaders : {})
  };
  if (typeof etag === 'string' && etag.trim()) {
    currentHeaders['If-None-Match'] = etag.trim();
  }

  let currentUrl = String(urlStr || '').trim();
  let origParsedUrl = null;
  try {
    origParsedUrl = new URL(currentUrl);
  } catch {
    const emptyRl = parseGithubRateLimitHeaders({});
    return {
      ok: false,
      notModified: false,
      status: 0,
      headers: {},
      data: null,
      etag: '',
      rateLimit: emptyRl,
      errorCategory: 'network_offline',
      redirected: false,
      redirectCount: 0,
      finalUrl: currentUrl,
      error: 'invalid_url'
    };
  }

  const hopLimit = Math.max(0, Math.min(STAR_BADGE_MAX_REDIRECTS, Number(maxRedirects) || STAR_BADGE_MAX_REDIRECTS));
  let redirectCount = 0;

  for (let hop = 0; hop <= hopLimit; hop += 1) {
    const hopRes = await requestJsonGetSingleHop(currentUrl, currentHeaders, { timeoutMs, fetchImpl, useProxy, proxySettings });
    if (hopRes.status === 401 && cleanAuthToken && !_strippedInvalidToken) {
      return await requestJsonGet(urlStr, {
        accept,
        etag,
        extraHeaders,
        authToken: '',
        timeoutMs,
        fetchImpl,
        useProxy,
        proxySettings,
        maxRedirects,
        _strippedInvalidToken: true
      });
    }
    const respEtag = readHeaderValueCaseInsensitive(hopRes.headers, 'etag');
    const rateLimit = parseGithubRateLimitHeaders(hopRes.headers);

    if (STAR_BADGE_REDIRECT_STATUS_CODES.has(hopRes.status)) {
      const rawLoc = readHeaderValueCaseInsensitive(hopRes.headers, 'location').trim()
        || (hopRes.data && typeof hopRes.data === 'object' && typeof hopRes.data.url === 'string' ? hopRes.data.url.trim() : '');

      if (!rawLoc || hop >= hopLimit) {
        const finalOut = {
          ...hopRes,
          ok: false,
          notModified: false,
          etag: respEtag,
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: !rawLoc ? 'redirect_missing_location' : 'too_many_redirects'
        };
        finalOut.errorCategory = classifyGithubErrorCategory(finalOut);
        return finalOut;
      }

      let nextParsed;
      try {
        nextParsed = new URL(rawLoc, currentUrl);
      } catch {
        const finalOut = {
          ...hopRes,
          ok: false,
          notModified: false,
          etag: respEtag,
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_invalid_location'
        };
        finalOut.errorCategory = classifyGithubErrorCategory(finalOut);
        return finalOut;
      }

      if (!isAllowedStarRedirectTarget(origParsedUrl, nextParsed)) {
        const finalOut = {
          ...hopRes,
          ok: false,
          notModified: false,
          etag: respEtag,
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_host_blocked'
        };
        finalOut.errorCategory = classifyGithubErrorCategory(finalOut);
        return finalOut;
      }

      recordCanonicalRepoPrefixFromRedirect(origParsedUrl, nextParsed);
      if (!shouldKeepAuthHeaderOnRedirect(origParsedUrl, nextParsed)) {
        currentHeaders = stripSensitiveHeadersForRedirect(currentHeaders);
      }
      currentUrl = nextParsed.href;
      redirectCount += 1;
      continue;
    }

    const enriched = {
      ...hopRes,
      etag: respEtag || (hopRes.notModified ? String(etag || '') : ''),
      rateLimit,
      redirected: redirectCount > 0,
      redirectCount,
      finalUrl: currentUrl
    };
    enriched.errorCategory = classifyGithubErrorCategory(enriched);
    return enriched;
  }

  return {
    ok: false,
    notModified: false,
    status: 0,
    headers: {},
    data: null,
    etag: '',
    rateLimit: parseGithubRateLimitHeaders({}),
    errorCategory: 'network_offline',
    redirected: redirectCount > 0,
    redirectCount,
    finalUrl: currentUrl,
    error: 'too_many_redirects'
  };
}

function normalizeApiBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : STAR_BADGE_DEFAULT_API_BASE;
  return s.replace(/\/+$/, '');
}

async function fetchRepoStarCountAsync(options = {}) {
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const url = resolveStarRepoApiUrl(apiBase);
  const authToken = resolveOptionalGithubAuthToken(options);
  const cachedEtagEntry = options.bypassEtag === true ? null : (repoStarEtagCache.get(apiBase) || null);
  const res = await requestJsonGet(url, {
    accept: 'application/vnd.github+json',
    etag: cachedEtagEntry?.etag || '',
    authToken,
    timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
    fetchImpl: options.fetchImpl || null,
    useProxy: options.useProxy !== false,
    proxySettings: options.proxySettings || null
  });
  if (res.notModified && cachedEtagEntry && Number.isInteger(cachedEtagEntry.stars) && cachedEtagEntry.stars >= 0) {
    return {
      ok: true,
      notModified: true,
      stars: cachedEtagEntry.stars,
      status: 304,
      etag: res.etag || cachedEtagEntry.etag,
      rateLimit: res.rateLimit,
      errorCategory: null,
      rateLimited: false,
      resetAt: null,
      redirected: Boolean(res.redirected),
      finalUrl: res.finalUrl || url
    };
  }
  if (res.ok && res.data && Number.isInteger(res.data.stargazers_count) && res.data.stargazers_count >= 0) {
    if (res.data.full_name && typeof res.data.full_name === 'string') {
      STAR_BADGE_KNOWN_REPO_FULL_NAMES.add(res.data.full_name.trim().toLowerCase());
    }
    if (Number.isInteger(Number(res.data.id)) && Number(res.data.id) > 0) {
      STAR_BADGE_CANONICAL_REPO_IDS.add(Number(res.data.id));
    }
    if (res.etag) {
      repoStarEtagCache.set(apiBase, { etag: res.etag, stars: res.data.stargazers_count, cachedAt: Date.now() });
    }
    return {
      ok: true,
      notModified: false,
      stars: res.data.stargazers_count,
      status: res.status,
      etag: res.etag || '',
      rateLimit: res.rateLimit,
      errorCategory: null,
      rateLimited: false,
      resetAt: null,
      redirected: Boolean(res.redirected),
      finalUrl: res.finalUrl || url
    };
  }
  const errorCategory = res.errorCategory || classifyGithubErrorCategory(res);
  const rateLimited = errorCategory === 'rate_limited' || res.status === 403 || res.status === 429;
  return {
    ok: false,
    notModified: false,
    stars: null,
    status: res.status,
    etag: res.etag || '',
    rateLimit: res.rateLimit || parseGithubRateLimitHeaders(res.headers),
    errorCategory,
    rateLimited,
    resetAt: rateLimited ? (res.rateLimit?.resetAtIso || parseRateLimitResetIso(res.headers)) : null,
    redirected: Boolean(res.redirected),
    finalUrl: res.finalUrl || url,
    error: res.error || (res.status ? `http_${res.status}` : 'network_error')
  };
}

function buildPublicStatusEnvelope(starBadge, extra = {}) {
  const clean = sanitizeStarBadgeSettings(starBadge);
  const totalStars = clean.cachedStars;
  const remainingFounderSlots = totalStars !== null
    ? Math.max(0, STAR_BADGE_FOUNDER_LIMIT - totalStars)
    : null;
  const detectedGithubUser = typeof extra.detectedGithubUser === 'string' && isValidGithubUsername(extra.detectedGithubUser)
    ? extra.detectedGithubUser
    : null;
  const oneClickStarAvailable = Boolean(extra.oneClickStarAvailable && detectedGithubUser);
  return {
    ok: true,
    starBadge: clean,
    totalStars,
    founderLimit: STAR_BADGE_FOUNDER_LIMIT,
    remainingFounderSlots,
    repoUrl: STAR_BADGE_REPO_URL,
    fromCache: Boolean(extra.fromCache),
    degraded: Boolean(extra.degraded),
    rateLimited: Boolean(extra.rateLimited),
    resetAt: extra.resetAt || null,
    ...(extra.errorCategory ? { errorCategory: extra.errorCategory } : {}),
    ...(extra.rateLimit ? { rateLimit: extra.rateLimit } : {}),
    oneClickStarAvailable,
    detectedGithubUser,
    ...(extra.sealMismatch ? { sealMismatch: true } : {})
  };
}

async function getStarBadgeStatusAsync(options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  const rawRead = await Promise.resolve(readFn());
  const sealedCheck = verifyStarBadgeWithSeal(rawRead, options);
  const current = sealedCheck.badge;

  let ghInfo = { available: false, username: null };
  if (options.skipGhDetect !== true) {
    const canProbeGh = options.offlineOnly !== true || typeof options.ghRunner === 'function' || options.forceGhDetect === true;
    if (canProbeGh) {
      ghInfo = await detectGhCliLoginAsync(options);
    } else if (ghDetectCache.checkedAt > 0 && (nowMs - ghDetectCache.checkedAt) < STAR_BADGE_GH_DETECT_CACHE_TTL_MS) {
      ghInfo = { available: ghDetectCache.available, username: ghDetectCache.username };
    }
  }
  const ghAllowed = ghInfo.available && Boolean(ghInfo.username) && (
    !STAR_BADGE_RESERVED_AUTHORS.has(ghInfo.username.toLowerCase())
    || isAuthorMachineEnvironment(options, ghInfo.username)
  );
  const ghExtra = {
    oneClickStarAvailable: ghAllowed,
    detectedGithubUser: ghAllowed ? ghInfo.username : null,
    sealMismatch: sealedCheck.sealMismatch
  };

  const cacheAgeMs = current.cachedAt > 0 ? (nowMs - current.cachedAt) : Infinity;
  const cacheFresh = current.cachedStars !== null && cacheAgeMs >= 0 && cacheAgeMs < STAR_BADGE_CACHE_TTL_MS;

  if (options.offlineOnly === true || (cacheFresh && options.force !== true)) {
    return buildPublicStatusEnvelope(current, { fromCache: true, degraded: false, ...ghExtra });
  }

  const fetched = await fetchRepoStarCountAsync(options);
  if (fetched.ok && fetched.stars !== null) {
    const updated = sanitizeStarBadgeSettings({
      ...current,
      cachedStars: fetched.stars,
      cachedAt: nowMs
    });
    if (writeFn) {
      try {
        await Promise.resolve(writeFn(updated));
      } catch { }
    }
    return buildPublicStatusEnvelope(updated, { fromCache: false, degraded: false, ...ghExtra });
  }

  return buildPublicStatusEnvelope(current, {
    fromCache: current.cachedStars !== null,
    degraded: true,
    rateLimited: fetched.rateLimited,
    resetAt: fetched.resetAt,
    errorCategory: fetched.errorCategory || null,
    rateLimit: fetched.rateLimit || null,
    ...ghExtra
  });
}

async function verifyStarBadgeAsync(payload = {}, options = {}) {
  const isObj = Boolean(payload && typeof payload === 'object');
  const oneClick = Boolean(isObj && payload.oneClick === true);
  const rawUser = typeof payload === 'string'
    ? payload
    : (typeof payload?.username === 'string' ? payload.username : '');
  let username = normalizeGithubUsernameInput(rawUser);
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  const rawRead = await Promise.resolve(readFn());
  const sealedCheck = verifyStarBadgeWithSeal(rawRead, options);
  const existing = sealedCheck.badge;

  let detectedGhUser = null;

  if (oneClick) {
    const ghLogin = await detectGhCliLoginAsync({ ...options, forceGhDetect: true });
    if (!ghLogin.available || !ghLogin.username) {
      return {
        ok: false,
        reason: 'gh_unavailable',
        username: '',
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    username = ghLogin.username;
    detectedGhUser = ghLogin.username;
  } else if (!isValidGithubUsername(username)) {
    return {
      ok: false,
      reason: 'invalid_username',
      username,
      repoUrl: STAR_BADGE_REPO_URL
    };
  }

  if (
    existing.claimed === true
    && Boolean(existing.username)
    && Number.isInteger(existing.badgeNumber)
    && existing.badgeNumber >= 1
  ) {
    if (existing.username.toLowerCase() !== username.toLowerCase()) {
      return {
        ok: false,
        reason: 'already_bound_once',
        username: existing.username,
        badgeNumber: existing.badgeNumber,
        tier: existing.tier,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }

    let nextState = existing;
    const wantActivate = Boolean(isObj && payload.activateTheme === true);
    const cacheAgeMs = existing.cachedAt > 0 ? (nowMs - existing.cachedAt) : Infinity;
    const needRefreshStars = existing.cachedStars === null || cacheAgeMs >= STAR_BADGE_CACHE_TTL_MS;
    let refreshedStars = existing.cachedStars;
    let refreshedAt = existing.cachedAt;

    if (needRefreshStars && options.skipStarRefreshOnRelock !== true) {
      const repoRes = await fetchRepoStarCountAsync(options);
      if (repoRes.ok && repoRes.stars !== null) {
        refreshedStars = repoRes.stars;
        refreshedAt = nowMs;
      }
    }

    if (
      (wantActivate && !existing.founderThemeActive)
      || refreshedStars !== existing.cachedStars
      || refreshedAt !== existing.cachedAt
    ) {
      nextState = sanitizeStarBadgeSettings({
        ...existing,
        founderThemeActive: wantActivate ? true : existing.founderThemeActive,
        cachedStars: refreshedStars,
        cachedAt: refreshedAt
      });
      if (writeFn) {
        try { await Promise.resolve(writeFn(nextState)); } catch { }
      }
    }

    return {
      ...buildPublicStatusEnvelope(nextState, {
        fromCache: true,
        degraded: false,
        oneClickStarAvailable: Boolean(detectedGhUser),
        detectedGithubUser: detectedGhUser
      }),
      ok: true,
      alreadyClaimed: true,
      badgeNumber: nextState.badgeNumber,
      tier: nextState.tier
    };
  }

  if (STAR_BADGE_RESERVED_AUTHORS.has(username.toLowerCase())) {
    if (options.isAuthorMachine !== true && options.isAuthorMachine !== false && !detectedGhUser) {
      const osUser = getSafeOsUsername(options).toLowerCase();
      if (osUser !== 'elvis' && options.skipGhDetect !== true) {
        const ghProbe = await detectGhCliLoginAsync(options);
        if (ghProbe.available && ghProbe.username) detectedGhUser = ghProbe.username;
      }
    }
    if (!isAuthorMachineEnvironment(options, detectedGhUser)) {
      return {
        ok: false,
        reason: 'reserved_author',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
  }

  let starredAt = null;
  let oneClickStarred = false;

  if (oneClick) {
    const starRes = await starRepoViaGhCliAsync(options);
    if (!starRes.ok) {
      return {
        ok: false,
        reason: 'gh_star_failed',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    oneClickStarred = true;
    starredAt = new Date(nowMs).toISOString();
  } else {
    const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
    const authToken = resolveOptionalGithubAuthToken(options);
    const maxPages = Math.max(1, Math.min(20, Number(options.maxPages) || STAR_BADGE_MAX_PAGES));
    const perPage = Math.max(1, Math.min(100, Number(options.perPage) || STAR_BADGE_PER_PAGE));
    const matchRepoItem = (item) => {
      const fullName = String(item?.repo?.full_name || item?.full_name || '').trim().toLowerCase();
      const repoId = Number(item?.repo?.id ?? item?.id ?? 0);
      return STAR_BADGE_KNOWN_REPO_FULL_NAMES.has(fullName)
        || (Number.isInteger(repoId) && STAR_BADGE_CANONICAL_REPO_IDS.has(repoId));
    };
    const canTryGhReadFallback = Boolean(
      options.allowGhVerifyFallback === true
      || (!options.apiBaseUrl && typeof options.fetchImpl !== 'function' && !process.env.NODE_TEST_CONTEXT && process.env.AG_METER_TEST_MODE !== '1')
    );
    const tryVerifyViaGhCliReadOnlyAsync = async () => {
      if (!canTryGhReadFallback || options.skipGhDetect === true) return null;
      const ghStarListRes = await runGhCommandAsync(
        ['api', '-H', 'Accept: application/vnd.github.star+json', `users/${encodeURIComponent(username)}/starred?per_page=100`],
        { ...options, ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS }
      );
      if (ghStarListRes.ok && ghStarListRes.stdout) {
        try {
          const arr = JSON.parse(ghStarListRes.stdout);
          if (Array.isArray(arr)) {
            const hit = arr.find(matchRepoItem);
            if (hit) return hit;
          }
        } catch { }
      }
      const ghLogin = await detectGhCliLoginAsync(options);
      if (ghLogin.available && ghLogin.username && ghLogin.username.toLowerCase() === username.toLowerCase()) {
        const selfStarCheck = await runGhCommandAsync(
          ['api', `user/starred/${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`],
          { ...options, ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS }
        );
        if (selfStarCheck.ok) {
          return { starred_at: new Date(nowMs).toISOString(), repo: { full_name: `${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}` } };
        }
      }
      return null;
    };

    let matchedItem = null;
    let exhaustedMaxPages = false;
    let httpFailureOut = null;

    for (let page = 1; page <= maxPages; page += 1) {
      const url = `${apiBase}/users/${encodeURIComponent(username)}/starred?per_page=${perPage}&page=${page}`;
      const res = await requestJsonGet(url, {
        accept: 'application/vnd.github.star+json',
        authToken,
        timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
        fetchImpl: options.fetchImpl || null,
        useProxy: options.useProxy !== false,
        proxySettings: options.proxySettings || null
      });

      if (res.status === 404) {
        return {
          ok: false,
          reason: 'user_not_found',
          username,
          repoUrl: STAR_BADGE_REPO_URL
        };
      }

      if (res.status === 403 || res.status === 429) {
        httpFailureOut = {
          ok: false,
          reason: 'rate_limited',
          errorCategory: res.errorCategory || 'rate_limited',
          rateLimit: res.rateLimit || parseGithubRateLimitHeaders(res.headers),
          username,
          resetAt: res.rateLimit?.resetAtIso || parseRateLimitResetIso(res.headers),
          repoUrl: STAR_BADGE_REPO_URL
        };
        break;
      }

      if (!res.ok || !Array.isArray(res.data)) {
        httpFailureOut = {
          ok: false,
          reason: 'network_error',
          errorCategory: res.errorCategory || classifyGithubErrorCategory(res),
          rateLimit: res.rateLimit || parseGithubRateLimitHeaders(res.headers),
          offline: res.status === 0,
          status: res.status,
          username,
          repoUrl: STAR_BADGE_REPO_URL
        };
        break;
      }

      const items = res.data;
      for (const item of items) {
        if (matchRepoItem(item)) {
          matchedItem = item;
          break;
        }
      }

      if (matchedItem) break;
      if (items.length < perPage) break;
      if (page === maxPages) exhaustedMaxPages = true;
    }

    if (!matchedItem && httpFailureOut) {
      matchedItem = await tryVerifyViaGhCliReadOnlyAsync();
      if (!matchedItem) return httpFailureOut;
    }

    if (!matchedItem && exhaustedMaxPages && authToken) {
      const meRes = await requestJsonGet(`${apiBase}/user`, {
        accept: 'application/vnd.github+json',
        authToken,
        timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
        fetchImpl: options.fetchImpl || null,
        useProxy: options.useProxy !== false,
        proxySettings: options.proxySettings || null
      });
      if (meRes.ok && String(meRes.data?.login || '').toLowerCase() === username.toLowerCase()) {
        const directStarRes = await requestJsonGet(`${apiBase}/user/starred/${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`, {
          accept: 'application/vnd.github+json',
          authToken,
          timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
          fetchImpl: options.fetchImpl || null,
          useProxy: options.useProxy !== false,
          proxySettings: options.proxySettings || null
        });
        if (directStarRes.status === 204 || directStarRes.ok) {
          matchedItem = { starred_at: new Date(nowMs).toISOString() };
        }
      }
    }

    if (!matchedItem) {
      matchedItem = await tryVerifyViaGhCliReadOnlyAsync();
    }

    if (!matchedItem) {
      return {
        ok: false,
        reason: 'not_starred',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    starredAt = normalizeIsoTimestamp(matchedItem.starred_at);
  }

  const repoFetch = await fetchRepoStarCountAsync(options);
  let totalStars = (repoFetch.ok && repoFetch.stars !== null) ? repoFetch.stars : null;
  if (totalStars === null && oneClick) {
    let ghStarsRes = await runGhCommandAsync(
      ['api', `repos/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`, '--jq', '.stargazers_count'],
      { ...options, ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS }
    );
    if (!ghStarsRes.ok) {
      ghStarsRes = await runGhCommandAsync(
        ['api', `repos/${STAR_BADGE_CURRENT_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`, '--jq', '.stargazers_count'],
        { ...options, ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS }
      );
    }
    const parsedGhStars = Number(String(ghStarsRes.stdout || '').trim());
    if (ghStarsRes.ok && Number.isInteger(parsedGhStars) && parsedGhStars >= 0) {
      totalStars = parsedGhStars;
    }
  }
  if (totalStars === null) {
    totalStars = existing.cachedStars && existing.cachedStars > 0 ? existing.cachedStars : STAR_BADGE_FALLBACK_STARS;
  }

  const { badgeNumber, tier, estimatedFromHistory } = computeBadgeNumberAndTier({
    totalStars,
    starredAt,
    nowMs
  });

  const wantActivateTheme = Boolean(isObj && payload.activateTheme === true);
  const nextFounderThemeActive = wantActivateTheme ? true : existing.founderThemeActive;
  const machineFingerprint = computeMachineFingerprint(options);

  const updated = sanitizeStarBadgeSettings({
    ...existing,
    username,
    claimed: true,
    badgeNumber,
    tier,
    starredAt,
    claimedAt: new Date(nowMs).toISOString(),
    founderThemeActive: nextFounderThemeActive,
    cachedStars: totalStars,
    cachedAt: nowMs,
    machineFingerprint
  });

  writeMachineSeal(updated, options);

  if (writeFn) {
    try {
      await Promise.resolve(writeFn(updated));
    } catch { }
  }

  return {
    ...buildPublicStatusEnvelope(updated, {
      fromCache: false,
      degraded: !repoFetch.ok && !oneClickStarred,
      oneClickStarAvailable: Boolean(detectedGhUser),
      detectedGithubUser: detectedGhUser
    }),
    ok: true,
    alreadyClaimed: false,
    oneClickStarred,
    estimatedFromHistory,
    badgeNumber: updated.badgeNumber,
    tier: updated.tier
  };
}

module.exports = {
  STAR_BADGE_REPO_OWNER,
  STAR_BADGE_REPO_NAME,
  STAR_BADGE_REPO_FULL,
  STAR_BADGE_REPO_URL,
  STAR_BADGE_RESERVED_AUTHOR,
  STAR_BADGE_DEFAULT_API_BASE,
  STAR_BADGE_USER_AGENT,
  STAR_BADGE_FOUNDER_LIMIT,
  STAR_BADGE_CACHE_TTL_MS,
  STAR_BADGE_GH_DETECT_CACHE_TTL_MS,
  STAR_BADGE_GH_DETECT_TIMEOUT_MS,
  STAR_BADGE_RECENT_STAR_WINDOW_MS,
  STAR_BADGE_REPO_GENESIS_MS,
  STAR_BADGE_FETCH_TIMEOUT_MS,
  STAR_BADGE_MAX_PAGES,
  STAR_BADGE_FALLBACK_STARS,
  CYBER_NAMEPLATE_SEAL_FILENAME,
  STAR_BADGE_DEFAULTS,
  formatBadgeNumber,
  normalizeGithubUsernameInput,
  isValidGithubUsername,
  computeMachineFingerprint,
  resolveSealDir,
  resolveSealFilePath,
  readMachineSeal,
  writeMachineSeal,
  sanitizeStarBadgeSettings,
  verifyStarBadgeWithSeal,
  isAuthorMachineEnvironment,
  computeBadgeNumberAndTier,
  findGhExecutablePath,
  runGhCommandAsync,
  detectGhCliLoginAsync,
  clearGhCliDetectCache,
  clearStarBadgeRequestCaches,
  parseGithubRateLimitHeaders,
  classifyGithubErrorCategory,
  requestJsonGet,
  starRepoViaGhCliAsync,
  fetchRepoStarCountAsync,
  getStarBadgeStatusAsync,
  verifyStarBadgeAsync
};
