'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const childProcess = require('node:child_process');
const { execFile, spawn } = childProcess;

const COMMUNITY_REPO_OWNER = 'elviscjn-cjn';
const COMMUNITY_REPO_NAME = 'antigravity-context-viewer';
const COMMUNITY_REPO_FULL = `${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
const COMMUNITY_REPO_URL = `https://github.com/${COMMUNITY_REPO_FULL}`;
const COMMUNITY_REPO_KNOWN_OWNERS = new Set([COMMUNITY_REPO_OWNER.toLowerCase(), 'elvisc06']);
const GITHUB_MAX_REDIRECTS = 4;
const GITHUB_REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const GITHUB_ALLOWED_REDIRECT_HOSTS = new Set(['api.github.com', 'github.com']);
const COMMUNITY_LOUNGE_ISSUE_NUMBER = 161;
const COMMUNITY_LOUNGE_ISSUE_URL = `${COMMUNITY_REPO_URL}/issues/${COMMUNITY_LOUNGE_ISSUE_NUMBER}`;
const COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS = 15 * 1000;
const COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS = 20 * 1000;
const COMMUNITY_RECENT_CREATED_TTL_MS = 180 * 1000;
const COMMUNITY_SINCE_LOOKBACK_MS = 60 * 1000;
const COMMUNITY_LOUNGE_COMMENT_MAX_LEN = 4000;
const COMMUNITY_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const COMMUNITY_IMAGE_ASSETS_REPO_DEFAULT = 'acv-community-assets';
const COMMUNITY_IMAGE_ASSETS_REPO_CACHE_TTL_MS = 30 * 60 * 1000;
const COMMUNITY_IMAGE_LOGIN_CACHE_TTL_MS = 10 * 60 * 1000;
const COMMUNITY_IMAGE_CACHE_MAX_ENTRIES = 64;
const COMMUNITY_IMAGE_UPLOAD_TIMEOUT_MS = 30000;
const COMMUNITY_IMAGE_CONFLICT_RETRY_DELAYS_MS = Object.freeze([150, 350, 750]);
const SAFE_GITHUB_REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const STRICT_UPLOAD_LOGIN_RE = /^[A-Za-z0-9-]+$/;
const COMMUNITY_HUB_THREADS_CACHE_FILENAME = 'community_hub_threads_cache_v1.json';
const COMMUNITY_HUB_CACHE_SCHEMA_VERSION = 1;
const COMMUNITY_INDEX_PER_PAGE = 100;
const COMMUNITY_INDEX_MAX_PAGES = 20;
const COMMUNITY_INDEX_PAGE_CONCURRENCY = 4;
const COMMUNITY_PULLS_PER_PAGE = 100;
const COMMUNITY_PULLS_MAX_PAGES = 15;
const COMMUNITY_INCREMENTAL_PULLS_PER_PAGE = 50;
const COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES = 5;
const COMMUNITY_RECENT_COMMENTS_PER_PAGE = 35;
const COMMUNITY_THREAD_PER_PAGE = 100;
const COMMUNITY_THREAD_MAX_PAGES = 15;
const COMMUNITY_THREAD_PAGE_CONCURRENCY = 4;
const COMMUNITY_DEFAULT_API_BASE = 'https://api.github.com';
const COMMUNITY_DEFAULT_OAUTH_BASE = 'https://github.com';
const GITHUB_DEVICE_VERIFICATION_URL = 'https://github.com/login/device';
const COMMUNITY_DEFAULT_OAUTH_CLIENT_ID = '178c6fc778ccc68e1d6a';
const COMMUNITY_OAUTH_FILENAME = 'community_github_oauth_v1.json';
const COMMUNITY_OAUTH_SCOPE = 'public_repo';
const COMMUNITY_USER_AGENT = 'Antigravity-Context-Viewer';

const GH_STATUS_CACHE_TTL_MS = 60 * 1000;
const GH_STATUS_TIMEOUT_MS = 4000;
const GH_SUBMIT_TIMEOUT_MS = 15000;
const GH_WEB_AUTH_CODE_WAIT_MS = 6000;
const API_SUBMIT_TIMEOUT_MS = 15000;
const MAX_API_RESPONSE_BYTES = 6 * 1024 * 1024;
const DEFAULT_DEVICE_EXPIRES_SEC = 900;
const DEFAULT_DEVICE_INTERVAL_SEC = 5;

const TITLE_MIN_LEN = 3;
const TITLE_MINIMAL_MIN_LEN = 2;
const TITLE_MAX_LEN = 200;
const BODY_MIN_LEN = 3;
const BODY_MAX_LEN = 15000;
const ALLOWED_GITHUB_REACTIONS = Object.freeze(['+1', '-1', 'laugh', 'confused', 'heart', 'hooray', 'rocket', 'eyes']);
const ALLOWED_GITHUB_REACTION_SET = new Set(ALLOWED_GITHUB_REACTIONS);

const GITHUB_LOGIN_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const DEVICE_USER_CODE_RE = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/;
const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
const SENSITIVE_LEAK_RE = /(?:[A-Za-z]:\\|(?:^|[^A-Za-z0-9_:/])[A-Za-z]:\/(?:Users|home|Windows|AppData|ProgramData)\b|\/(?:Users|home|var|etc|mnt|Volumes)\/|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{8,})/i;
const CHECKLIST_ITEM_RE = /^\s*-\s*\[[ xX]\]\s+\S/m;

function hasSensitiveLeakText(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value);
    if (text && SENSITIVE_LEAK_RE.test(text)) return true;
  }
  return false;
}

const activeBrowserAuthSessions = new Map();
let browserAuthEpoch = 0;

function clearBrowserAuthSessionTimer(session) {
  if (session && session.expiryTimer) {
    clearTimeout(session.expiryTimer);
    session.expiryTimer = null;
  }
}

function abortBrowserAuthSession(session) {
  if (!session) return;
  session.cancelled = true;
  session.status = 'cancelled';
  session.updatedAt = Date.now();
  clearBrowserAuthSessionTimer(session);
  try { session.abortController?.abort?.(); } catch { }
  try { session.child?.kill?.(); } catch { }
}

function invalidateAllBrowserAuthSessions() {
  browserAuthEpoch += 1;
  let count = 0;
  for (const [id, sess] of activeBrowserAuthSessions.entries()) {
    abortBrowserAuthSession(sess);
    activeBrowserAuthSessions.delete(id);
    count += 1;
  }
  return count;
}

function isBrowserAuthSessionValid(session, expectedEpoch) {
  if (!session) return false;
  if (session.cancelled === true || session.status === 'cancelled') return false;
  if (session.abortController && session.abortController.signal && session.abortController.signal.aborted) return false;
  if (browserAuthEpoch !== expectedEpoch) return false;
  if (activeBrowserAuthSessions.get(session.sessionId) !== session) return false;
  return true;
}

function combineAbortSignals(primarySignal, secondarySignal) {
  if (!primarySignal) return secondarySignal || null;
  if (!secondarySignal || primarySignal === secondarySignal) return primarySignal;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([primarySignal, secondarySignal]);
  }
  const merged = new AbortController();
  const trigger = () => {
    try { merged.abort(); } catch { }
  };
  if (primarySignal.aborted || secondarySignal.aborted) {
    trigger();
    return merged.signal;
  }
  primarySignal.addEventListener('abort', trigger, { once: true });
  secondarySignal.addEventListener('abort', trigger, { once: true });
  return merged.signal;
}

function destroyTunnelSocketSafe(sock) {
  if (!sock) return;
  try {
    if (typeof sock.once === 'function') sock.once('error', () => { });
  } catch { }
  try {
    if (!sock.destroyed && typeof sock.destroy === 'function') sock.destroy();
  } catch { }
}

const ISSUE_CATEGORY_PREFIX = Object.freeze({
  feedback: '[Feedback]',
  bug: '[Bug]',
  feature: '[Feature]',
  discussion: '[Discussion]'
});

const PR_DEFAULT_CHECKLIST_LINES = Object.freeze([
  'Read `AGENTS.md` and `CONTRIBUTING.md`, confirming changes match repository conventions',
  'Added or updated automated tests in `tests/*.test.js` and verified locally',
  'Verified i18n, theme contrast, build output, and clean checks where applicable'
]);

let ghCapabilityCache = {
  checkedAt: 0,
  key: '',
  ghAvailable: false,
  ghAuthenticated: false,
  ghLogin: '',
  ghPath: ''
};

let ghAuthTokenCache = {
  checkedAt: 0,
  key: '',
  token: ''
};

const loungeFeedCache = new Map();
const hubFullSnapshotCache = new Map();
const recentCreatedThreadsCache = new Map();
const canonicalRepoApiPrefixCache = new Map();
const communityImageUserLoginCache = new Map();
const communityImageAssetsRepoCache = new Map();
const communityImageUploadQueues = new Map();

function enqueueCommunityImageUpload(queueKey, taskFn) {
  const prev = communityImageUploadQueues.get(queueKey) || Promise.resolve();
  const run = prev.then(() => taskFn(), () => taskFn());
  const cleanup = run.then(
    () => {
      if (communityImageUploadQueues.get(queueKey) === cleanup) {
        communityImageUploadQueues.delete(queueKey);
      }
    },
    () => {
      if (communityImageUploadQueues.get(queueKey) === cleanup) {
        communityImageUploadQueues.delete(queueKey);
      }
    }
  );
  communityImageUploadQueues.set(queueKey, cleanup);
  return run;
}

function delayCommunityImageRetryAsync(delayMs) {
  const ms = Number(delayMs);
  if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

function setBoundedCacheEntry(map, key, value, maxEntries = COMMUNITY_IMAGE_CACHE_MAX_ENTRIES) {
  if (!map || typeof map.set !== 'function') return;
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function clearCommunityImageUploadCache() {
  communityImageUserLoginCache.clear();
  communityImageAssetsRepoCache.clear();
}

function clearCanonicalRepoApiCache() {
  canonicalRepoApiPrefixCache.clear();
}

function clearCommunityLoungeFeedCache(options = {}) {
  loungeFeedCache.clear();
  if (!options || options.preserveFullSnapshot !== true) {
    hubFullSnapshotCache.clear();
    recentCreatedThreadsCache.clear();
    if (!options || options.preserveCanonical !== true) {
      canonicalRepoApiPrefixCache.clear();
    }
  }
}

function upsertCreatedThreadIntoSnapshots(threadRecord, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const norm = threadRecord && typeof threadRecord === 'object' && parsePositiveIssueNumber(threadRecord.number)
    ? threadRecord
    : null;
  if (!norm) {
    invalidateLoungeCachesAfterWrite();
    return null;
  }

  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
  const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
  const authFp = typeof opts.authCacheFingerprint === 'string' && opts.authCacheFingerprint.trim()
    ? opts.authCacheFingerprint.trim()
    : '';
  const snapshotKeyPrefix = `${apiBase}|${diskCachePath || 'mem'}`;
  const snapshotKey = String(opts.snapshotKey || (authFp ? `${snapshotKeyPrefix}|${authFp}` : snapshotKeyPrefix));
  const prMeta = norm.kind === 'pr' ? {
    isPr: true,
    draft: Boolean(norm.draft),
    merged: Boolean(norm.merged),
    mergedAt: norm.mergedAt || null,
    headLabel: String(norm.headLabel || ''),
    baseRef: String(norm.baseRef || 'main')
  } : null;

  let bucket = recentCreatedThreadsCache.get(apiBase);
  if (!bucket) {
    bucket = new Map();
    recentCreatedThreadsCache.set(apiBase, bucket);
  }
  for (const [k, entry] of bucket.entries()) {
    if (!entry || entry.expiresAt <= nowMs) bucket.delete(k);
  }
  bucket.set(norm.number, {
    thread: norm,
    prMeta,
    expiresAt: nowMs + COMMUNITY_RECENT_CREATED_TTL_MS
  });

  let diskPersisted = false;
  for (const [key, snap] of hubFullSnapshotCache.entries()) {
    if (!snap || !(snap.threadsMap instanceof Map)) continue;
    const matchesKey = key === snapshotKey || key.startsWith(`${apiBase}|`);
    if (!matchesKey) continue;
    snap.threadsMap.set(norm.number, norm);
    if (prMeta) {
      if (!(snap.prMetaMap instanceof Map)) snap.prMetaMap = new Map();
      snap.prMetaMap.set(norm.number, prMeta);
    }
    snap.lastSyncedAt = nowMs;
    if (!snap.lastFullSyncIso) {
      snap.lastFullSyncIso = computeSafeSinceIso(snap.threadsMap, nowMs);
    }
    if (useDiskCache && diskCachePath && (key === snapshotKey || key.startsWith(`${snapshotKeyPrefix}|`))) {
      writeHubThreadsDiskSnapshot(diskCachePath, snap);
      diskPersisted = true;
    }
  }

  if (useDiskCache && diskCachePath && !diskPersisted) {
    const diskSnap = readHubThreadsDiskSnapshot(diskCachePath, authFp || null);
    if (diskSnap && diskSnap.threadsMap instanceof Map) {
      diskSnap.threadsMap.set(norm.number, norm);
      if (prMeta) {
        if (!(diskSnap.prMetaMap instanceof Map)) diskSnap.prMetaMap = new Map();
        diskSnap.prMetaMap.set(norm.number, prMeta);
      }
      diskSnap.lastSyncedAt = nowMs;
      const effectiveDiskFp = diskSnap.authCacheFingerprint || authFp || 'anon';
      hubFullSnapshotCache.set(`${snapshotKeyPrefix}|${effectiveDiskFp}`, diskSnap);
      writeHubThreadsDiskSnapshot(diskCachePath, diskSnap);
    }
  }

  invalidateLoungeCachesAfterWrite(norm.number);
  return norm;
}

function invalidateLoungeCachesAfterWrite(targetNumber = null) {
  if (!targetNumber) {
    loungeFeedCache.clear();
    return;
  }
  const parsedTarget = parsePositiveIssueNumber(targetNumber);
  if (!parsedTarget) {
    loungeFeedCache.clear();
    return;
  }
  const numStr = String(parsedTarget);
  const threadKeyPattern = new RegExp(`^thread\\|[^|]*\\|${numStr}(?:\\||$)`);
  for (const [key, entry] of Array.from(loungeFeedCache.entries())) {
    if (key.startsWith('index|') || entry?.mode === 'index') {
      loungeFeedCache.delete(key);
      continue;
    }
    if (entry && entry.mode === 'thread') {
      if (Number(entry.threadNumber) === parsedTarget) {
        loungeFeedCache.delete(key);
      }
      continue;
    }
    if (threadKeyPattern.test(key)) {
      loungeFeedCache.delete(key);
      continue;
    }
    if (!key.startsWith('thread|') && key.includes(`|${numStr}|`)) {
      loungeFeedCache.delete(key);
    }
  }
}

function clearCommunitySubmitCapabilityCache() {
  ghCapabilityCache = {
    checkedAt: 0,
    key: '',
    ghAvailable: false,
    ghAuthenticated: false,
    ghLogin: '',
    ghPath: ''
  };
  ghAuthTokenCache = {
    checkedAt: 0,
    key: '',
    token: ''
  };
  clearCommunityImageUploadCache();
}

function sanitizeGithubToken(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 10 || trimmed.length > 300) return '';
  if (/[\s\r\n\0]/.test(trimmed)) return '';
  return trimmed;
}

function redactErrorMessage(text, tokenToMask = '') {
  let msg = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!msg) return '';
  if (tokenToMask) {
    msg = msg.split(tokenToMask).join('[REDACTED]');
  }
  msg = msg
    .replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/gi, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return msg.slice(0, 320);
}

function normalizePlatformName(rawPlatform) {
  let raw = typeof rawPlatform === 'string' ? rawPlatform.trim() : '';
  if (!raw && typeof process !== 'undefined' && process && typeof process.platform === 'string') {
    raw = process.platform;
  }
  const low = raw.toLowerCase();
  if (!low) return 'Unknown';
  if (low.includes('win')) return 'Windows';
  if (low.includes('mac') || low.includes('darwin') || low.includes('os x')) return 'macOS';
  if (low.includes('linux') || low.includes('x11') || low.includes('ubuntu') || low.includes('debian') || low.includes('fedora')) return 'Linux';
  if (low.includes('web') || low.includes('browser')) return 'Web';
  return 'Unknown';
}

function sanitizeVersion(rawVersion) {
  const raw = String(rawVersion || '').trim().replace(/^v/i, '');
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'unknown';
  const cleaned = raw.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 32);
  if (!cleaned || !/^\d/.test(cleaned)) return 'unknown';
  return cleaned;
}

function sanitizeRuntimeMode(rawMode) {
  const raw = String(rawMode || '').trim();
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'desktop';
  const tokens = raw
    .split(/[|,/]+/)
    .map((seg) => seg.trim().toLowerCase().replace(/[^a-z0-9._ -]/g, '').replace(/\s+/g, '-'))
    .filter((seg) => seg && seg.length <= 24 && !/(?:token|secret|password|passwd|email|user|home|path|key|cookie|auth)/i.test(seg));
  if (!tokens.length) return 'desktop';
  return tokens.slice(0, 2).join('/');
}

function sanitizeRuntimeMeta(meta = {}) {
  const src = (meta && typeof meta === 'object') ? meta : {};
  return {
    version: sanitizeVersion(src.version),
    runtimeMode: sanitizeRuntimeMode(src.runtimeMode),
    platform: normalizePlatformName(src.platform)
  };
}

function buildSanitizedEnvSignature(meta = {}) {
  const clean = sanitizeRuntimeMeta(meta);
  return `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n_Environment: v${clean.version} | ${clean.runtimeMode} | ${clean.platform}_`;
}

function appendEnvSignatureIfMissing(body, meta = {}) {
  const cleanBody = String(body || '').trim();
  const cleanMeta = sanitizeRuntimeMeta(meta);
  const compactTag = `v${cleanMeta.version} | ${cleanMeta.runtimeMode} | ${cleanMeta.platform}`;
  if (cleanBody.includes(compactTag) || /<!--\s*Environment:\s*Antigravity Context Viewer/i.test(cleanBody)) {
    return cleanBody;
  }
  const sig = buildSanitizedEnvSignature(cleanMeta);
  return `${cleanBody}\n\n---\n${sig}`;
}

function formatIssueTitle(rawTitle, category = 'feedback', options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const minLen = Number.isInteger(opts.minLen) && opts.minLen >= 1 ? opts.minLen : TITLE_MIN_LEN;
  const normalized = String(rawTitle || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalized.length < minLen || normalized.length > TITLE_MAX_LEN) {
    return { ok: false, reason: 'invalid_title', title: '' };
  }
  const rawCat = String(category || '').trim().toLowerCase();
  const catKey = Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY_PREFIX, rawCat)
    ? rawCat
    : 'feedback';
  const prefix = ISSUE_CATEGORY_PREFIX[catKey];
  if (/^\[[^\]\r\n]{1,24}\]\s*/.test(normalized)) {
    return { ok: true, category: catKey, title: normalized.slice(0, TITLE_MAX_LEN) };
  }
  const combined = `${prefix} ${normalized}`;
  return { ok: true, category: catKey, title: combined.slice(0, TITLE_MAX_LEN) };
}

function validatePrHeadSpec(rawHead) {
  const trimmed = String(rawHead || '').trim();
  if (!trimmed || trimmed.length > 160) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (trimmed.startsWith('-') || trimmed.includes('..') || /[\s\r\n\0`$|;&<>'"\\]/.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (!SAFE_PR_HEAD_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  const colonIdx = trimmed.indexOf(':');
  const owner = trimmed.slice(0, colonIdx);
  const branch = trimmed.slice(colonIdx + 1);
  if (
    !owner || !branch
    || owner.startsWith('-') || owner.endsWith('-')
    || branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/')
    || branch.includes('//')
  ) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  return { ok: true, head: trimmed, owner, branch };
}

function validatePrBaseSpec(rawBase = 'main') {
  const trimmed = String(rawBase === undefined || rawBase === null || rawBase === '' ? 'main' : rawBase).trim();
  if (!trimmed || trimmed.length > 80) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('..') || trimmed.includes('//')) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (!SAFE_PR_BASE_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  return { ok: true, base: trimmed };
}

function ensurePrChecklistInBody(body, checklistConfirmed = true) {
  const cleanBody = String(body || '').trim();
  if (CHECKLIST_ITEM_RE.test(cleanBody)) {
    return cleanBody;
  }
  const mark = checklistConfirmed === false ? ' ' : 'x';
  const checklistBlock = [
    '## Checklist',
    '',
    ...PR_DEFAULT_CHECKLIST_LINES.map((line) => `- [${mark}] ${line}`)
  ].join('\n');
  return `${cleanBody}\n\n${checklistBlock}`;
}

function isWin32BatchScriptPath(filePath) {
  return /\.(?:cmd|bat)$/i.test(String(filePath || '').trim());
}

function isRegularFileSafe(fsImpl, filePath) {
  try {
    return Boolean(filePath && fsImpl.existsSync(filePath) && fsImpl.statSync(filePath).isFile());
  } catch {
    return false;
  }
}

function resolveSiblingWin32Exe(filePath, fsImpl) {
  const raw = String(filePath || '').trim();
  if (!raw) return null;
  const replaced = raw.replace(/\.(?:cmd|bat)$/i, '.exe');
  if (replaced !== raw && isRegularFileSafe(fsImpl, replaced)) {
    return replaced;
  }
  const siblingGh = path.join(path.dirname(raw), 'gh.exe');
  if (siblingGh !== raw && isRegularFileSafe(fsImpl, siblingGh)) {
    return siblingGh;
  }
  return null;
}

function findGhExecutable(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts.fs || fs;
  const platform = opts.platform || process.platform;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;

  if (typeof opts.ghPath === 'string' && opts.ghPath.trim()) {
    const custom = opts.ghPath.trim();
    if (platform === 'win32' && isWin32BatchScriptPath(custom)) {
      const siblingExe = resolveSiblingWin32Exe(custom, fsImpl);
      if (siblingExe) {
        return { found: true, path: siblingExe };
      }
    } else {
      if (opts.skipPathExistsCheck === true) {
        return { found: true, path: custom };
      }
      if (isRegularFileSafe(fsImpl, custom)) {
        return { found: true, path: custom };
      }
      return { found: false, path: null };
    }
  }

  const env = opts.env || process.env || {};
  const pathSep = platform === 'win32' ? ';' : ':';
  const binNames = platform === 'win32' ? ['gh.exe'] : ['gh'];

  const pathEnv = String(env.PATH || env.Path || '');
  for (const dir of pathEnv.split(pathSep)) {
    const cleanDir = dir.trim().replace(/^"|"$/g, '');
    if (!cleanDir) continue;
    for (const bn of binNames) {
      const candidate = pathMod.join(cleanDir, bn);
      if (isRegularFileSafe(fsImpl, candidate)) {
        return { found: true, path: candidate };
      }
    }
  }

  const localAppData = String(env.LOCALAPPDATA || '').trim();
  const userProfile = String(env.USERPROFILE || '').trim();
  const extraCandidates = platform === 'win32'
    ? [
      'D:\\Tools\\gh\\bin\\gh.exe',
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      'C:\\Program Files (x86)\\GitHub CLI\\gh.exe',
      ...(localAppData ? [pathMod.join(localAppData, 'Programs', 'GitHub CLI', 'gh.exe')] : []),
      ...(userProfile ? [pathMod.join(userProfile, 'scoop', 'shims', 'gh.exe')] : [])
    ]
    : [
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/usr/bin/gh'
    ];

  for (const candidate of extraCandidates) {
    if (isRegularFileSafe(fsImpl, candidate)) {
      return { found: true, path: candidate };
    }
  }

  return { found: false, path: null };
}

function hasExplicitProxyEnv(envObj) {
  if (!envObj || typeof envObj !== 'object') return false;
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    if (typeof envObj[key] === 'string' && envObj[key].trim()) {
      return true;
    }
  }
  return false;
}

function hasExplicitNoProxyEnv(envObj) {
  if (!envObj || typeof envObj !== 'object') return false;
  for (const key of ['NO_PROXY', 'no_proxy']) {
    if (typeof envObj[key] === 'string' && envObj[key].trim()) {
      return true;
    }
  }
  return false;
}

function buildGhChildEnv(options = {}, extraEnv = null) {
  const opts = options && typeof options === 'object' ? options : {};
  const baseEnv = (opts.env && typeof opts.env === 'object') ? { ...opts.env } : { ...process.env };
  const merged = extraEnv && typeof extraEnv === 'object' ? { ...baseEnv, ...extraEnv } : baseEnv;

  if (opts.useProxy !== false && !hasExplicitProxyEnv(merged)) {
    let resolvedProxyUrl = '';
    let resolvedNoProxy = '';
    if (typeof opts.resolveProxy === 'function') {
      try {
        const custom = opts.resolveProxy('github.com', opts);
        resolvedProxyUrl = String(
          custom?.parsed?.value || custom?.parsed?.url || custom?.httpProxy || ''
        ).trim();
        resolvedNoProxy = String(custom?.noProxy || '').trim();
      } catch { }
    } else {
      try {
        const proxyMod = require('./meter-proxy');
        if (typeof proxyMod.resolveEffectiveProxyForRequest === 'function') {
          const eff = proxyMod.resolveEffectiveProxyForRequest({
            useProxy: true,
            env: merged,
            ...(opts.proxyUrl ? { proxyUrl: opts.proxyUrl } : {}),
            ...(opts.proxyConfigOptions && typeof opts.proxyConfigOptions === 'object'
              ? { proxyConfigOptions: opts.proxyConfigOptions }
              : {}),
            ...(typeof opts.allowSystemProxyFallback === 'boolean'
              ? { allowSystemProxyFallback: opts.allowSystemProxyFallback }
              : {}),
            ...(opts.systemProxyOptions && typeof opts.systemProxyOptions === 'object'
              ? { systemProxyOptions: opts.systemProxyOptions }
              : {})
          });
          if (eff && eff.enabled && eff.httpProxy) {
            resolvedProxyUrl = String(eff.httpProxy).trim();
            resolvedNoProxy = String(eff.noProxy || '').trim();
          }
        }
      } catch { }
    }
    if (resolvedProxyUrl) {
      merged.HTTPS_PROXY = resolvedProxyUrl;
      merged.HTTP_PROXY = resolvedProxyUrl;
      merged.https_proxy = resolvedProxyUrl;
      merged.http_proxy = resolvedProxyUrl;
      if (resolvedNoProxy && !hasExplicitNoProxyEnv(merged)) {
        merged.NO_PROXY = resolvedNoProxy;
        merged.no_proxy = resolvedNoProxy;
      }
    }
  }

  return merged;
}

async function runGhExecAsync(args, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = Math.max(500, Math.min(30000, Number(opts.timeoutMs) || GH_STATUS_TIMEOUT_MS));
  const childEnv = buildGhChildEnv(opts);

  if (typeof opts.ghRunner === 'function') {
    try {
      const res = await opts.ghRunner(args, { timeoutMs, windowsHide: true, env: childEnv });
      if (typeof res === 'string') {
        return { ok: true, stdout: res, stderr: '', code: 0 };
      }
      if (res && typeof res === 'object') {
        const ok = res.ok !== undefined ? Boolean(res.ok) : Number(res.code ?? 0) === 0;
        return {
          ok,
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? ''),
          code: Number.isFinite(Number(res.code)) ? Number(res.code) : (ok ? 0 : 1)
        };
      }
      return { ok: false, stdout: '', stderr: 'invalid_runner_result', code: 1 };
    } catch (err) {
      return { ok: false, stdout: '', stderr: err?.message || 'gh_runner_failed', code: 1 };
    }
  }

  const platform = opts.platform || process.platform;
  const fsImpl = opts.fs || fs;
  let ghBin = typeof opts.resolvedGhPath === 'string' && opts.resolvedGhPath.trim()
    ? opts.resolvedGhPath.trim()
    : findGhExecutable(opts).path;

  if (platform === 'win32' && isWin32BatchScriptPath(ghBin)) {
    const siblingExe = resolveSiblingWin32Exe(ghBin, fsImpl);
    ghBin = siblingExe || findGhExecutable({ ...opts, ghPath: undefined }).path;
    if (!ghBin || isWin32BatchScriptPath(ghBin)) {
      return { ok: false, stdout: '', stderr: 'gh_win32_batch_unsupported', code: 127 };
    }
  }

  if (!ghBin) {
    return { ok: false, stdout: '', stderr: 'gh_not_found', code: 127 };
  }

  const execFileImpl = typeof opts.execFile === 'function' ? opts.execFile : execFile;
  return await new Promise((resolve) => {
    try {
      execFileImpl(
        ghBin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, env: childEnv },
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

function parseGhAuthStatusLogin(output) {
  const text = String(output || '');
  const patterns = [
    /Logged in to\s+\S+\s+account\s+([A-Za-z0-9-]+)\b/i,
    /Logged in to\s+\S+\s+as\s+([A-Za-z0-9-]+)\b/i
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1] && GITHUB_LOGIN_RE.test(m[1].trim())) {
      return m[1].trim();
    }
  }
  return '';
}

function readSavedTokenSafely(options = {}) {
  if (typeof options.readSavedToken === 'function') {
    try {
      return sanitizeGithubToken(options.readSavedToken());
    } catch {
      return '';
    }
  }
  return '';
}

function resolveOAuthStorePath(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.oauthStorePath === 'string' && opts.oauthStorePath.trim()) {
    return path.resolve(opts.oauthStorePath.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.join(path.resolve(opts.stateDir.trim()), COMMUNITY_OAUTH_FILENAME);
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.join(path.dirname(path.resolve(opts.settingsPath.trim())), COMMUNITY_OAUTH_FILENAME);
  }
  if (typeof opts.targetDir === 'string' && opts.targetDir.trim()) {
    return path.join(path.resolve(opts.targetDir.trim()), COMMUNITY_OAUTH_FILENAME);
  }
  try {
    const { getStateDir } = require('./asar-engine');
    if (typeof getStateDir === 'function') {
      const dir = getStateDir();
      if (dir && typeof dir === 'string') {
        return path.join(path.resolve(dir), COMMUNITY_OAUTH_FILENAME);
      }
    }
  } catch { }
  return path.join(os.homedir(), '.antigravity-context-viewer', COMMUNITY_OAUTH_FILENAME);
}

function readSavedOAuthRecord(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.readSavedOAuthRecord === 'function') {
    try {
      const rec = opts.readSavedOAuthRecord();
      if (!rec || typeof rec !== 'object') return null;
      const token = sanitizeGithubToken(rec.token || rec.accessToken);
      if (!token) return null;
      const login = typeof rec.login === 'string' && GITHUB_LOGIN_RE.test(rec.login.trim()) ? rec.login.trim() : '';
      return {
        version: 1,
        token,
        login,
        scope: typeof rec.scope === 'string' ? rec.scope.trim() : COMMUNITY_OAUTH_SCOPE,
        tokenType: typeof rec.tokenType === 'string' && rec.tokenType.trim() ? rec.tokenType.trim() : 'bearer',
        source: typeof rec.source === 'string' && rec.source.trim() ? rec.source.trim() : 'device-flow',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ''
      };
    } catch {
      return null;
    }
  }
  if (opts.disableOAuthFileStore === true) return null;
  const storePath = resolveOAuthStorePath(opts);
  try {
    if (!fs.existsSync(storePath)) return null;
    const raw = fs.readFileSync(storePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const token = sanitizeGithubToken(parsed.token || parsed.accessToken);
    if (!token) return null;
    const login = typeof parsed.login === 'string' && GITHUB_LOGIN_RE.test(parsed.login.trim()) ? parsed.login.trim() : '';
    return {
      version: 1,
      token,
      login,
      scope: typeof parsed.scope === 'string' ? parsed.scope.trim() : COMMUNITY_OAUTH_SCOPE,
      tokenType: typeof parsed.tokenType === 'string' && parsed.tokenType.trim() ? parsed.tokenType.trim() : 'bearer',
      source: typeof parsed.source === 'string' && parsed.source.trim() ? parsed.source.trim() : 'device-flow',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : ''
    };
  } catch {
    return null;
  }
}

function writeSavedOAuthRecord(record, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const token = sanitizeGithubToken(record?.token || record?.accessToken);
  if (!token) return { ok: false, reason: 'invalid_token' };
  const cleanRec = {
    version: 1,
    token,
    login: typeof record?.login === 'string' && GITHUB_LOGIN_RE.test(record.login.trim()) ? record.login.trim() : '',
    scope: typeof record?.scope === 'string' && record.scope.trim() ? record.scope.trim() : COMMUNITY_OAUTH_SCOPE,
    tokenType: typeof record?.tokenType === 'string' && record.tokenType.trim() ? record.tokenType.trim() : 'bearer',
    source: typeof record?.source === 'string' && record.source.trim() ? record.source.trim() : 'device-flow',
    updatedAt: typeof record?.updatedAt === 'string' && record.updatedAt ? record.updatedAt : new Date().toISOString()
  };

  if (typeof opts.writeSavedOAuthRecord === 'function') {
    try {
      opts.writeSavedOAuthRecord(cleanRec);
      return { ok: true, record: cleanRec };
    } catch (err) {
      return { ok: false, reason: 'custom_store_failed', message: redactErrorMessage(err?.message, token) };
    }
  }

  const storePath = resolveOAuthStorePath(opts);
  const dir = path.dirname(storePath);
  const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(cleanRec, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, storePath);
    try { fs.chmodSync(storePath, 0o600); } catch { }
    return { ok: true, path: storePath, record: cleanRec };
  } catch (err) {
    removeFileQuietly(tmpPath);
    return { ok: false, reason: 'write_failed', message: redactErrorMessage(err?.message, token) };
  }
}

function clearSavedOAuthRecord(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  invalidateAllBrowserAuthSessions();
  if (typeof opts.clearSavedOAuthRecord === 'function') {
    try {
      opts.clearSavedOAuthRecord();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
  const storePath = resolveOAuthStorePath(opts);
  removeFileQuietly(storePath);
  return { ok: true, path: storePath };
}

async function getCommunitySubmitCapability(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const savedPat = readSavedTokenSafely(opts);
  const oauthRec = readSavedOAuthRecord(opts);
  const oauthAuthenticated = Boolean(oauthRec && oauthRec.token);
  const oauthLogin = oauthRec?.login || '';
  const hasSavedPat = Boolean(savedPat);
  const hasSavedToken = Boolean(hasSavedPat || oauthAuthenticated);
  const hasCustomRunner = typeof opts.ghRunner === 'function';
  const allowCache = !hasCustomRunner || typeof opts.cacheKey === 'string';
  const baseCacheKey = String(opts.cacheKey || opts.ghPath || 'default');
  const stateScope = typeof opts.stateDir === 'string' && opts.stateDir.trim()
    ? path.resolve(opts.stateDir.trim())
    : (typeof opts.oauthStorePath === 'string' && opts.oauthStorePath.trim()
      ? path.resolve(opts.oauthStorePath.trim())
      : '');
  const cacheKey = stateScope ? `${baseCacheKey}|state:${stateScope}` : baseCacheKey;

  const composeResult = (ghAvailable, ghAuthenticated, ghLogin, fromCache) => {
    const authSource = oauthAuthenticated
      ? 'oauth-browser'
      : (hasSavedPat ? 'pat' : (ghAuthenticated ? 'gh-cli' : ''));
    const connectedLogin = authSource === 'oauth-browser'
      ? oauthLogin
      : (authSource === 'gh-cli' ? ghLogin : '');
    return {
      ok: true,
      ghAvailable,
      ghAuthenticated,
      ghLogin,
      oauthAuthenticated,
      oauthLogin,
      hasSavedPat,
      hasSavedToken,
      authSource,
      connectedLogin,
      ready: Boolean(ghAuthenticated || oauthAuthenticated || hasSavedPat),
      fromCache
    };
  };

  if (
    allowCache
    && opts.force !== true
    && opts.bypassCache !== true
    && ghCapabilityCache.key === cacheKey
    && ghCapabilityCache.checkedAt > 0
    && (nowMs - ghCapabilityCache.checkedAt) >= 0
    && (nowMs - ghCapabilityCache.checkedAt) < GH_STATUS_CACHE_TTL_MS
  ) {
    return composeResult(
      ghCapabilityCache.ghAvailable,
      ghCapabilityCache.ghAuthenticated,
      ghCapabilityCache.ghLogin,
      true
    );
  }

  const found = hasCustomRunner
    ? { found: opts.ghAvailable !== false, path: opts.ghPath || 'gh' }
    : findGhExecutable(opts);

  if (!found.found) {
    if (allowCache) {
      ghCapabilityCache = {
        checkedAt: nowMs,
        key: cacheKey,
        ghAvailable: false,
        ghAuthenticated: false,
        ghLogin: '',
        ghPath: ''
      };
    }
    return composeResult(false, false, '', false);
  }

  let ghAuthenticated = false;
  let ghLogin = '';

  const apiUserRes = await runGhExecAsync(['api', 'user', '--jq', '.login'], {
    ...opts,
    resolvedGhPath: found.path,
    timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
  });
  const firstLine = String(apiUserRes.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  if (apiUserRes.ok && GITHUB_LOGIN_RE.test(firstLine)) {
    ghAuthenticated = true;
    ghLogin = firstLine;
  } else {
    const authStatusRes = await runGhExecAsync(['auth', 'status'], {
      ...opts,
      resolvedGhPath: found.path,
      timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
    });
    const combinedOut = `${authStatusRes.stdout || ''}\n${authStatusRes.stderr || ''}`;
    const parsedLogin = parseGhAuthStatusLogin(combinedOut);
    if (authStatusRes.ok || parsedLogin) {
      ghAuthenticated = true;
      ghLogin = parsedLogin;
    }
  }

  if (allowCache) {
    ghCapabilityCache = {
      checkedAt: nowMs,
      key: cacheKey,
      ghAvailable: true,
      ghAuthenticated,
      ghLogin,
      ghPath: found.path || ''
    };
  }

  return composeResult(true, ghAuthenticated, ghLogin, false);
}

function normalizeApiBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : COMMUNITY_DEFAULT_API_BASE;
  return s.replace(/\/+$/, '');
}

function normalizeOAuthBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : COMMUNITY_DEFAULT_OAUTH_BASE;
  return s.replace(/\/+$/, '');
}

function resolveOAuthClientId(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fromOpt = typeof opts.clientId === 'string' ? opts.clientId.trim() : '';
  if (fromOpt) return fromOpt;
  const fromEnv = typeof process !== 'undefined' && process.env && typeof process.env.ACV_GITHUB_OAUTH_CLIENT_ID === 'string'
    ? process.env.ACV_GITHUB_OAUTH_CLIENT_ID.trim()
    : '';
  if (fromEnv) return fromEnv;
  return COMMUNITY_DEFAULT_OAUTH_CLIENT_ID;
}

function resolveProxyForGithubHost(hostname, options = {}) {
  if (typeof options.resolveProxy === 'function') {
    try {
      return options.resolveProxy(hostname, options) || null;
    } catch {
      return null;
    }
  }
  try {
    const proxyMod = require('./meter-proxy');
    if (!options.forceProxyForLoopback && proxyMod.isLoopbackHost && proxyMod.isLoopbackHost(hostname)) return null;
    if (typeof proxyMod.resolveEffectiveProxyForRequest === 'function') {
      const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
      const hasCustomSystemProxyProbe = Boolean(
        (options.systemProxyOptions && typeof options.systemProxyOptions === 'object')
        || typeof options.execFileSync === 'function'
        || typeof options.execFile === 'function'
        || options.allowSyncProbe === true
      );
      const resolvedProxyConfigOptions = options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object'
        ? {
          ...(options.env && typeof options.env === 'object' && !options.proxyConfigOptions.env ? { env: options.env } : {}),
          ...(options.platform && !options.proxyConfigOptions.platform ? { platform: options.platform } : {}),
          ...options.proxyConfigOptions
        }
        : (options.env && typeof options.env === 'object'
          ? {
            env: options.env,
            ...(options.platform ? { platform: options.platform } : {})
          }
          : null);
      const effectiveReqOpts = {
        useProxy: options.useProxy !== false,
        ...(options.proxyUrl ? { proxyUrl: options.proxyUrl } : {}),
        ...(options.noProxy !== undefined ? { noProxy: options.noProxy } : {}),
        ...(resolvedProxyConfigOptions ? { proxyConfigOptions: resolvedProxyConfigOptions } : {}),
        ...(options.env && typeof options.env === 'object' ? { env: options.env } : {}),
        ...(options.platform ? { platform: options.platform } : {}),
        ...(typeof options.allowSystemProxyFallback === 'boolean'
          ? { allowSystemProxyFallback: options.allowSystemProxyFallback }
          : {}),
        ...(options.systemProxyOptions && typeof options.systemProxyOptions === 'object'
          ? { systemProxyOptions: options.systemProxyOptions }
          : {}),
        ...(typeof options.execFileSync === 'function' ? { execFileSync: options.execFileSync } : {}),
        ...(typeof options.execFile === 'function' ? { execFile: options.execFile } : {}),
        ...(typeof options.allowSyncProbe === 'boolean' ? { allowSyncProbe: options.allowSyncProbe } : {})
      };
      if (isTestEnv && !hasCustomSystemProxyProbe && effectiveReqOpts.allowSystemProxyFallback !== false) {
        effectiveReqOpts.systemProxyOptions = {
          ...(options.platform ? { platform: options.platform } : {}),
          env: (options.env && typeof options.env === 'object') ? options.env : process.env,
          execFileSync: () => ''
        };
      }
      const eff = proxyMod.resolveEffectiveProxyForRequest(effectiveReqOpts);
      if (eff && eff.enabled && eff.httpProxy) {
        if (!options.forceProxyForLoopback && typeof proxyMod.matchesNoProxy === 'function' && proxyMod.matchesNoProxy(hostname, eff.noProxy)) {
          return null;
        }
        const parsed = proxyMod.parseAndValidateProxyUrl(eff.httpProxy);
        if (parsed && parsed.ok) {
          return { parsed, strict: Boolean(eff.strict), proxyMod };
        }
      }
    }
  } catch { }
  return null;
}

function isLoopbackHostName(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function readRespHeaderCaseInsensitive(headers, name) {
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
  const limitRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-limit').trim();
  const remRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-remaining').trim();
  const resetRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-reset').trim();
  const retryRaw = readRespHeaderCaseInsensitive(headers, 'retry-after').trim();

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

function classifyGithubErrorCategory(res, hasAuthToken = false) {
  if (!res || typeof res !== 'object') return 'network_offline';
  if (res.ok || res.status === 304) return null;
  const status = Number(res.status || 0);
  const rl = res.rateLimit || parseGithubRateLimitHeaders(res.headers);
  const msg = `${res.data?.message || ''} ${res.error || ''}`.toLowerCase();

  if (status === 401) return 'auth_expired';
  if (hasAuthToken && (status === 403 || status === 401) && /(?:bad credentials|token revoked|token expired|invalid token|requires authentication)/i.test(msg)) {
    return 'auth_expired';
  }
  if (
    status === 429
    || (status === 403 && (
      rl.remaining === 0
      || rl.retryAfterSec !== null
      || /(?:secondary\s+)?rate\s*limit|abuse\s*detection|api\s*rate\s*limit/i.test(msg)
    ))
  ) {
    return 'rate_limited';
  }
  if (status === 0 || (status >= 500 && status <= 599)) {
    return 'network_offline';
  }
  return null;
}

function isAllowedGithubRedirectTarget(origUrl, targetUrl) {
  if (!origUrl || !targetUrl) return false;
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') return false;
  const origHost = String(origUrl.hostname || '').toLowerCase();
  const targetHost = String(targetUrl.hostname || '').toLowerCase();
  const origLoopback = isLoopbackHostName(origHost);
  const targetLoopback = isLoopbackHostName(targetHost);
  if (origUrl.protocol === 'https:' && targetUrl.protocol !== 'https:' && !(origLoopback && targetLoopback)) {
    return false;
  }
  if (targetHost === origHost) return true;
  if (origLoopback && targetLoopback) return true;
  if (GITHUB_ALLOWED_REDIRECT_HOSTS.has(origHost) && GITHUB_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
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
    if (GITHUB_ALLOWED_REDIRECT_HOSTS.has(origHost) && GITHUB_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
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

function stripBodyHeadersForGetRedirect(headers) {
  const next = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const low = k.toLowerCase();
    if (low === 'content-length' || low === 'content-type' || low === 'transfer-encoding') continue;
    next[k] = v;
  }
  return next;
}

function recordCanonicalRepoPrefixFromRedirect(origUrl, targetUrl) {
  try {
    const origPath = String(origUrl.pathname || '');
    const targetPath = String(targetUrl.pathname || '');
    const legacyPrefix = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`.toLowerCase();
    if (!origPath.toLowerCase().startsWith(legacyPrefix)) return;

    const repoIdMatch = /^(\/repositories\/\d+)(?:\/|$)/i.exec(targetPath);
    if (repoIdMatch) {
      canonicalRepoApiPrefixCache.set(origUrl.origin, {
        prefix: repoIdMatch[1],
        origin: origUrl.origin,
        detectedAt: Date.now()
      });
      return;
    }
    const renamedMatch = /^(\/repos\/([^/]+)\/([^/]+))(?:\/|$)/i.exec(targetPath);
    if (renamedMatch) {
      const newOwner = String(renamedMatch[2] || '').trim().toLowerCase();
      if (newOwner) COMMUNITY_REPO_KNOWN_OWNERS.add(newOwner);
      canonicalRepoApiPrefixCache.set(origUrl.origin, {
        prefix: renamedMatch[1],
        origin: origUrl.origin,
        detectedAt: Date.now()
      });
    }
  } catch { }
}

function resolveRepoApiBase(apiBase) {
  const normalizedBase = normalizeApiBaseUrl(apiBase);
  try {
    const baseUrl = new URL(normalizedBase);
    const cached = canonicalRepoApiPrefixCache.get(baseUrl.origin);
    if (cached && cached.prefix) {
      return `${normalizedBase}${cached.prefix}`;
    }
  } catch { }
  return `${normalizedBase}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
}

function makeAbortedHopResult() {
  return {
    ok: false,
    notModified: false,
    status: 0,
    headers: {},
    data: null,
    etag: '',
    link: '',
    location: '',
    aborted: true,
    error: 'aborted'
  };
}

function makeTimeoutHopResult() {
  return {
    ok: false,
    notModified: false,
    status: 0,
    headers: {},
    data: null,
    etag: '',
    link: '',
    location: '',
    error: 'timeout'
  };
}

async function openTunnelWithBudgetAsync(openPromise, budgetMs, signal) {
  return await new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      const err = new Error('aborted');
      err.code = 'ABORT_ERR';
      fail(err);
    };

    if (signal && signal.aborted) {
      onAbort();
    } else {
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      timer = setTimeout(() => {
        const err = new Error('timeout');
        err.code = 'ETIMEDOUT';
        fail(err);
      }, Math.max(1, budgetMs));
      if (typeof timer.unref === 'function') timer.unref();
    }

    Promise.resolve(openPromise).then(
      (sock) => {
        if (settled) {
          destroyTunnelSocketSafe(sock);
          return;
        }
        settled = true;
        cleanup();
        resolve(sock);
      },
      (err) => {
        fail(err);
      }
    );
  });
}

async function requestGithubJsonSingleHopAsync({
  urlStr,
  method,
  headers,
  payloadStr,
  tokenToMask,
  timeoutMs,
  deadlineMs,
  signal
}, opts = {}) {
  const effectiveSignal = combineAbortSignals(signal || null, opts.signal || null);
  const effectiveDeadlineMs = Number.isFinite(Number(deadlineMs))
    ? Number(deadlineMs)
    : (Date.now() + Math.max(1, Number(timeoutMs) || API_SUBMIT_TIMEOUT_MS));
  const getRemainingMs = () => effectiveDeadlineMs - Date.now();

  if (effectiveSignal && effectiveSignal.aborted) {
    return makeAbortedHopResult();
  }
  const initialRemainingMs = getRemainingMs();
  if (initialRemainingMs <= 0) {
    return makeTimeoutHopResult();
  }

  if (typeof opts.fetchImpl === 'function') {
    let timer = null;
    let onAbort = null;
    try {
      const fetchPromise = Promise.resolve().then(() => opts.fetchImpl(urlStr, {
        method,
        headers,
        ...(payloadStr !== null ? { body: payloadStr } : {}),
        timeoutMs: initialRemainingMs,
        ...(effectiveSignal ? { signal: effectiveSignal } : {})
      }));
      const guardPromise = new Promise((_, reject) => {
        onAbort = () => {
          const err = new Error('aborted');
          err.code = 'ABORT_ERR';
          reject(err);
        };
        if (effectiveSignal && effectiveSignal.aborted) {
          onAbort();
          return;
        }
        if (effectiveSignal && typeof effectiveSignal.addEventListener === 'function') {
          effectiveSignal.addEventListener('abort', onAbort, { once: true });
        }
        timer = setTimeout(() => {
          const err = new Error('timeout');
          err.code = 'ETIMEDOUT';
          reject(err);
        }, Math.max(1, initialRemainingMs));
        if (typeof timer.unref === 'function') timer.unref();
      });
      const resp = await Promise.race([fetchPromise, guardPromise]);
      if (effectiveSignal && effectiveSignal.aborted) {
        return makeAbortedHopResult();
      }
      if (!resp || typeof resp !== 'object') {
        return { ok: false, notModified: false, status: 0, headers: {}, data: null, etag: '', link: '', location: '', error: 'empty_response' };
      }
      const status = Number(resp.status ?? resp.statusCode ?? 0) || 0;
      const respHeaders = resp.headers || {};
      const notModified = status === 304;
      let data = null;
      if (!notModified) {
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
      const etag = readRespHeaderCaseInsensitive(respHeaders, 'etag');
      const link = readRespHeaderCaseInsensitive(respHeaders, 'link');
      const location = readRespHeaderCaseInsensitive(respHeaders, 'location');
      return {
        ok: (status >= 200 && status < 300) || notModified,
        notModified,
        status,
        headers: respHeaders,
        data,
        etag,
        link,
        location,
        error: null
      };
    } catch (err) {
      if ((effectiveSignal && effectiveSignal.aborted) || err?.code === 'ABORT_ERR' || err?.name === 'AbortError') {
        return makeAbortedHopResult();
      }
      if (err?.code === 'ETIMEDOUT' || err?.message === 'timeout') {
        return makeTimeoutHopResult();
      }
      return {
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'fetch_failed', tokenToMask)
      };
    } finally {
      if (timer) clearTimeout(timer);
      if (effectiveSignal && onAbort && typeof effectiveSignal.removeEventListener === 'function') {
        effectiveSignal.removeEventListener('abort', onAbort);
      }
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, notModified: false, status: 0, headers: {}, data: null, etag: '', link: '', location: '', error: 'invalid_url' };
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const transportMod = opts.transportMod || (isHttps ? https : http);
  const reqHeaders = { ...headers };
  const payloadBuf = payloadStr !== null ? Buffer.from(payloadStr, 'utf8') : null;
  if (payloadBuf) {
    reqHeaders['Content-Length'] = String(payloadBuf.length);
  } else {
    delete reqHeaders['Content-Length'];
    delete reqHeaders['content-length'];
  }

  let tunnelSocket = null;
  if (opts.useProxy !== false && isHttps) {
    const proxyInfo = resolveProxyForGithubHost(parsedUrl.hostname, opts);
    if (proxyInfo && proxyInfo.parsed) {
      const tunnelBudgetMs = getRemainingMs();
      if (tunnelBudgetMs <= 0) {
        return makeTimeoutHopResult();
      }
      try {
        const targetPort = Number(parsedUrl.port) || 443;
        let openPromise = null;
        if (proxyInfo.parsed.isSocks && typeof proxyInfo.proxyMod.openSocks5Tunnel === 'function') {
          openPromise = proxyInfo.proxyMod.openSocks5Tunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, tunnelBudgetMs);
        } else if (typeof proxyInfo.proxyMod.openHttpConnectTunnel === 'function') {
          openPromise = proxyInfo.proxyMod.openHttpConnectTunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, tunnelBudgetMs);
        }
        if (openPromise) {
          tunnelSocket = await openTunnelWithBudgetAsync(openPromise, tunnelBudgetMs, effectiveSignal);
        }
      } catch (tunnelErr) {
        destroyTunnelSocketSafe(tunnelSocket);
        tunnelSocket = null;
        if ((effectiveSignal && effectiveSignal.aborted) || tunnelErr?.code === 'ABORT_ERR') {
          return makeAbortedHopResult();
        }
        if (tunnelErr?.code === 'ETIMEDOUT' || getRemainingMs() <= 0) {
          return makeTimeoutHopResult();
        }
        if (proxyInfo.strict) {
          return {
            ok: false,
            notModified: false,
            status: 0,
            headers: {},
            data: null,
            etag: '',
            link: '',
            location: '',
            error: redactErrorMessage(tunnelErr?.message || 'proxy_tunnel_failed', tokenToMask)
          };
        }
      }
    }
  }

  if (effectiveSignal && effectiveSignal.aborted) {
    destroyTunnelSocketSafe(tunnelSocket);
    return makeAbortedHopResult();
  }

  const reqRemainingMs = getRemainingMs();
  if (reqRemainingMs <= 0) {
    destroyTunnelSocketSafe(tunnelSocket);
    return makeTimeoutHopResult();
  }

  return await new Promise((resolve) => {
    let settled = false;
    let req = null;
    let hardTimer = null;

    const cleanup = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      if (effectiveSignal && typeof effectiveSignal.removeEventListener === 'function') {
        effectiveSignal.removeEventListener('abort', onAbort);
      }
    };

    const finish = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      destroyTunnelSocketSafe(tunnelSocket);
      resolve(val);
    };

    const onAbort = () => {
      try { req?.destroy?.(new Error('aborted')); } catch { }
      destroyTunnelSocketSafe(tunnelSocket);
      finish(makeAbortedHopResult());
    };

    if (effectiveSignal && effectiveSignal.aborted) {
      onAbort();
      return;
    }
    if (effectiveSignal && typeof effectiveSignal.addEventListener === 'function') {
      effectiveSignal.addEventListener('abort', onAbort, { once: true });
    }

    const reqOptions = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port ? Number(parsedUrl.port) : (isHttps ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers: reqHeaders,
      timeout: reqRemainingMs
    };

    if (tunnelSocket) {
      reqOptions.socket = tunnelSocket;
      reqOptions.agent = false;
      if (isHttps) reqOptions.servername = parsedUrl.hostname;
    }

    try {
      req = transportMod.request(reqOptions, (res) => {
        const chunks = [];
        let totalBytes = 0;
        let oversized = false;
        res.on('data', (chunk) => {
          if (oversized) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_API_RESPONSE_BYTES) {
            oversized = true;
            try { req.destroy(); } catch { }
            finish({
              ok: false,
              notModified: false,
              status: Number(res.statusCode || 0),
              headers: res.headers || {},
              data: null,
              etag: '',
              link: '',
              location: '',
              error: 'response_too_large'
            });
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
            try {
              data = JSON.parse(rawText);
            } catch {
              try {
                const usp = new URLSearchParams(rawText.trim());
                const obj = {};
                let hasPair = false;
                for (const [k, v] of usp.entries()) {
                  obj[k] = v;
                  hasPair = true;
                }
                if (hasPair) data = obj;
              } catch { data = null; }
            }
          }
          const respHeaders = res.headers || {};
          const etag = readRespHeaderCaseInsensitive(respHeaders, 'etag');
          const link = readRespHeaderCaseInsensitive(respHeaders, 'link');
          const location = readRespHeaderCaseInsensitive(respHeaders, 'location');
          finish({
            ok: (status >= 200 && status < 300) || notModified,
            notModified,
            status,
            headers: respHeaders,
            data,
            etag,
            link,
            location,
            error: null
          });
        });
        res.on('error', (err) => {
          if (effectiveSignal && effectiveSignal.aborted) {
            finish(makeAbortedHopResult());
            return;
          }
          finish({
            ok: false,
            notModified: false,
            status: Number(res.statusCode || 0),
            headers: res.headers || {},
            data: null,
            etag: '',
            link: '',
            location: '',
            error: redactErrorMessage(err?.message || 'response_error', tokenToMask)
          });
        });
      });
    } catch (err) {
      destroyTunnelSocketSafe(tunnelSocket);
      finish({
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'request_init_failed', tokenToMask)
      });
      return;
    }

    hardTimer = setTimeout(() => {
      try { req.destroy(new Error('timeout')); } catch { }
      destroyTunnelSocketSafe(tunnelSocket);
      finish(makeTimeoutHopResult());
    }, Math.max(1, reqRemainingMs));
    if (typeof hardTimer.unref === 'function') hardTimer.unref();

    if (typeof req.setTimeout === 'function') {
      req.setTimeout(reqRemainingMs, () => {
        try { req.destroy(new Error('timeout')); } catch { }
        destroyTunnelSocketSafe(tunnelSocket);
        finish(makeTimeoutHopResult());
      });
    }
    req.on('error', (err) => {
      if (effectiveSignal && effectiveSignal.aborted) {
        finish(makeAbortedHopResult());
        return;
      }
      finish({
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'network_error', tokenToMask)
      });
    });
    if (payloadBuf) req.end(payloadBuf);
    else req.end();
  });
}

async function requestGithubJsonAsync(reqCfg = {}, options = {}) {
  const cfg = (reqCfg && typeof reqCfg === 'object') ? reqCfg : {};
  const opts = (options && typeof options === 'object') ? options : {};
  const initUrlStr = String(cfg.url || '').trim();
  let currentMethod = String(cfg.method || 'GET').toUpperCase();
  const tokenToMask = typeof cfg.tokenToMask === 'string' ? cfg.tokenToMask : '';
  const timeoutMs = Math.max(50, Math.min(30000, Number(cfg.timeoutMs ?? opts.timeoutMs) || API_SUBMIT_TIMEOUT_MS));
  const deadlineMs = Number.isFinite(Number(cfg.deadlineMs ?? opts.deadlineMs))
    ? Number(cfg.deadlineMs ?? opts.deadlineMs)
    : (Date.now() + timeoutMs);
  const effectiveSignal = combineAbortSignals(cfg.signal || null, opts.signal || null);
  const maxRedirects = Math.max(0, Math.min(GITHUB_MAX_REDIRECTS, Number(cfg.maxRedirects ?? opts.maxRedirects ?? GITHUB_MAX_REDIRECTS)));

  let currentHeaders = {
    'Accept': 'application/json',
    'User-Agent': COMMUNITY_USER_AGENT,
    ...(cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {})
  };
  const hadAuthHeader = Object.keys(currentHeaders).some((k) => k.toLowerCase() === 'authorization');

  let currentPayloadStr = null;
  if (currentMethod !== 'GET' && currentMethod !== 'HEAD') {
    if (cfg.formEncoded === true) {
      const usp = new URLSearchParams();
      for (const [k, v] of Object.entries(cfg.bodyObj || {})) {
        if (v !== undefined && v !== null) usp.set(k, String(v));
      }
      currentPayloadStr = usp.toString();
      if (!currentHeaders['Content-Type']) {
        currentHeaders['Content-Type'] = 'application/x-www-form-urlencoded; charset=utf-8';
      }
    } else if (cfg.bodyObj !== undefined) {
      currentPayloadStr = JSON.stringify(cfg.bodyObj || {});
      if (!currentHeaders['Content-Type']) {
        currentHeaders['Content-Type'] = 'application/json; charset=utf-8';
      }
    }
  }

  let origParsedUrl;
  try {
    origParsedUrl = new URL(initUrlStr);
  } catch {
    return {
      ok: false,
      notModified: false,
      status: 0,
      data: null,
      etag: '',
      link: '',
      rateLimit: parseGithubRateLimitHeaders({}),
      errorCategory: 'network_offline',
      redirected: false,
      redirectCount: 0,
      finalUrl: initUrlStr,
      error: 'invalid_url'
    };
  }

  let currentUrl = initUrlStr;
  let redirectCount = 0;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (effectiveSignal && effectiveSignal.aborted) {
      return {
        ok: false,
        notModified: false,
        status: 0,
        data: null,
        etag: '',
        link: '',
        rateLimit: parseGithubRateLimitHeaders({}),
        errorCategory: 'network_offline',
        redirected: redirectCount > 0,
        redirectCount,
        finalUrl: currentUrl,
        aborted: true,
        error: 'aborted'
      };
    }

    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      return {
        ok: false,
        notModified: false,
        status: 0,
        data: null,
        etag: '',
        link: '',
        rateLimit: parseGithubRateLimitHeaders({}),
        errorCategory: 'network_offline',
        redirected: redirectCount > 0,
        redirectCount,
        finalUrl: currentUrl,
        error: 'timeout'
      };
    }

    const hopRes = await requestGithubJsonSingleHopAsync({
      urlStr: currentUrl,
      method: currentMethod,
      headers: currentHeaders,
      payloadStr: currentPayloadStr,
      tokenToMask,
      timeoutMs: remainingMs,
      deadlineMs,
      signal: effectiveSignal
    }, opts);
    const rateLimit = parseGithubRateLimitHeaders(hopRes.headers);

    if (hopRes.aborted) {
      return {
        ok: false,
        notModified: false,
        status: 0,
        data: null,
        etag: '',
        link: '',
        rateLimit,
        errorCategory: 'network_offline',
        redirected: redirectCount > 0,
        redirectCount,
        finalUrl: currentUrl,
        aborted: true,
        error: 'aborted'
      };
    }

    if (GITHUB_REDIRECT_STATUS_CODES.has(hopRes.status)) {
      const rawLoc = String(hopRes.location || '').trim()
        || (hopRes.data && typeof hopRes.data === 'object' && typeof hopRes.data.url === 'string' ? hopRes.data.url.trim() : '');

      if (!rawLoc || hop >= maxRedirects) {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: !rawLoc ? 'redirect_missing_location' : 'too_many_redirects'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      let nextParsed;
      try {
        nextParsed = new URL(rawLoc, currentUrl);
      } catch {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_invalid_location'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      if (!isAllowedGithubRedirectTarget(origParsedUrl, nextParsed)) {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_host_blocked'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      recordCanonicalRepoPrefixFromRedirect(origParsedUrl, nextParsed);

      if (!shouldKeepAuthHeaderOnRedirect(origParsedUrl, nextParsed)) {
        currentHeaders = stripSensitiveHeadersForRedirect(currentHeaders);
      }

      if (hopRes.status !== 307 && hopRes.status !== 308 && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
        currentMethod = 'GET';
        currentPayloadStr = null;
        currentHeaders = stripBodyHeadersForGetRedirect(currentHeaders);
      }

      currentUrl = nextParsed.href;
      redirectCount += 1;
      continue;
    }

    const reqIfNoneMatch = readRespHeaderCaseInsensitive(currentHeaders, 'if-none-match');
    const result = {
      ok: hopRes.ok,
      notModified: Boolean(hopRes.notModified),
      status: hopRes.status,
      data: hopRes.data,
      etag: hopRes.etag || (hopRes.notModified ? reqIfNoneMatch : ''),
      link: hopRes.link || '',
      rateLimit,
      redirected: redirectCount > 0,
      redirectCount,
      finalUrl: currentUrl,
      error: hopRes.error
    };
    result.errorCategory = classifyGithubErrorCategory(result, hadAuthHeader);
    return result;
  }

  return {
    ok: false,
    notModified: false,
    status: 0,
    data: null,
    etag: '',
    link: '',
    rateLimit: parseGithubRateLimitHeaders({}),
    errorCategory: 'network_offline',
    redirected: redirectCount > 0,
    redirectCount,
    finalUrl: currentUrl,
    error: 'too_many_redirects'
  };
}

async function requestGithubApiPostAsync(apiPath, bodyObj, token, options = {}) {
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const legacyPrefix = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
  let effectivePath = normalizedPath;
  try {
    const baseUrl = new URL(apiBase);
    const cached = canonicalRepoApiPrefixCache.get(baseUrl.origin);
    if (cached && cached.prefix && normalizedPath.toLowerCase().startsWith(legacyPrefix.toLowerCase())) {
      effectivePath = `${cached.prefix}${normalizedPath.slice(legacyPrefix.length)}`;
    }
  } catch { }
  const urlStr = `${apiBase}${effectivePath}`;
  return await requestGithubJsonAsync({
    url: urlStr,
    method: 'POST',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json; charset=utf-8'
    },
    bodyObj: bodyObj || {},
    tokenToMask: token
  }, options);
}

async function fetchGithubAuthenticatedUserLogin(token, options = {}) {
  const cleanToken = sanitizeGithubToken(token);
  if (!cleanToken) return { ok: false, login: '', error: 'invalid_token' };
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const res = await requestGithubJsonAsync({
    url: `${apiBase}/user`,
    method: 'GET',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${cleanToken}`,
      'X-GitHub-Api-Version': '2022-11-28'
    },
    tokenToMask: cleanToken
  }, options);
  const login = typeof res?.data?.login === 'string' && GITHUB_LOGIN_RE.test(res.data.login.trim())
    ? res.data.login.trim()
    : '';
  if (res.ok && login) {
    return { ok: true, login, status: res.status };
  }
  return {
    ok: false,
    login: '',
    status: res.status || 0,
    error: redactErrorMessage(res?.data?.message || res?.error || 'user_lookup_failed', cleanToken)
  };
}

function cleanupExpiredBrowserAuthSessions(nowMs = Date.now()) {
  for (const [id, sess] of activeBrowserAuthSessions.entries()) {
    if (!sess) {
      activeBrowserAuthSessions.delete(id);
      continue;
    }
    const isExpired = sess.expiresAt > 0 && nowMs > sess.expiresAt + 60_000;
    const isStaleDone = (sess.status === 'authorized' || sess.status === 'cancelled' || sess.status === 'error' || sess.status === 'failed' || sess.status === 'expired' || sess.status === 'denied')
      && (nowMs - (sess.updatedAt || sess.startedAt || nowMs)) > 5 * 60_000;
    if (isExpired || isStaleDone) {
      clearBrowserAuthSessionTimer(sess);
      try { sess.abortController?.abort?.(); } catch { }
      try { sess.child?.kill?.(); } catch { }
      activeBrowserAuthSessions.delete(id);
    }
  }
}

function isCommunityTestEnv(options = {}) {
  const envObj = (options && options.env) || process.env;
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

function resolveInjectedSpawn(options = {}) {
  if (!options || typeof options !== 'object') return null;
  if (typeof options.spawn === 'function' && options.spawn !== spawn && options.spawn !== childProcess.spawn) {
    return options.spawn;
  }
  return null;
}

function tryOpenBrowserDirect(url, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const safeUrl = String(url || '').trim();
  if (!/^https:\/\/github\.com\/login\/device(?:[/?#]|$)/i.test(safeUrl)) {
    return false;
  }
  if (typeof opts.openBrowserFn === 'function') {
    try {
      const r = opts.openBrowserFn(safeUrl);
      return r !== false;
    } catch {
      return false;
    }
  }
  if (opts.autoOpenBrowser !== true) {
    return false;
  }
  const injectedSpawn = resolveInjectedSpawn(opts);
  if (isCommunityTestEnv(opts) && !injectedSpawn) {
    return false;
  }
  const spawnImpl = injectedSpawn || spawn;
  const platform = opts.platform || process.platform;
  try {
    let child = null;
    if (platform === 'win32') {
      child = spawnImpl('rundll32.exe', ['url.dll,FileProtocolHandler', safeUrl], { detached: true, stdio: 'ignore', windowsHide: true });
    } else if (platform === 'darwin') {
      child = spawnImpl('open', [safeUrl], { detached: true, stdio: 'ignore' });
    } else {
      child = spawnImpl('xdg-open', [safeUrl], { detached: true, stdio: 'ignore' });
    }
    if (child) {
      child.on?.('error', () => { });
      child.unref?.();
      return true;
    }
  } catch { }
  return false;
}

function parseDeviceVerificationUri(text) {
  const m = /https:\/\/github\.com\/login\/device[^\s"'<>]*/i.exec(String(text || ''));
  return m ? m[0] : GITHUB_DEVICE_VERIFICATION_URL;
}

async function startGhWebBrowserAuthEngine(ghPath, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const args = ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'];
  const waitMs = Math.max(800, Math.min(12000, Number(opts.ghCodeWaitMs) || GH_WEB_AUTH_CODE_WAIT_MS));
  const expiresIn = DEFAULT_DEVICE_EXPIRES_SEC;
  const injectedSpawn = resolveInjectedSpawn(opts);
  const hasCustomSpawner = typeof opts.ghWebSpawner === 'function' || Boolean(injectedSpawn);
  const envObj = opts.env || process.env;

  if (isCommunityTestEnv(opts) && !hasCustomSpawner) {
    return {
      ok: false,
      reason: 'blocked_in_test_mode',
      blockedInTestMode: true,
      message: 'Blocked gh auth login --web launch in test mode without mock spawner'
    };
  }

  const childEnv = buildGhChildEnv(opts, { GH_NO_UPDATE_NOTIFIER: '1' });

  let child = null;
  try {
    if (typeof opts.ghWebSpawner === 'function') {
      child = opts.ghWebSpawner(ghPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: childEnv
      });
    } else {
      const spawnImpl = injectedSpawn || spawn;
      child = spawnImpl(ghPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: childEnv
      });
    }
  } catch (err) {
    return { ok: false, reason: 'gh_spawn_failed', message: redactErrorMessage(err?.message) };
  }

  if (!child) {
    return { ok: false, reason: 'gh_spawn_failed', message: 'Failed to spawn gh auth login' };
  }

  const sessionId = `ghweb-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const expiresMs = Number.isFinite(Number(opts.ghSessionExpiresMs)) && Number(opts.ghSessionExpiresMs) > 0
    ? Number(opts.ghSessionExpiresMs)
    : (expiresIn * 1000);
  const session = {
    sessionId,
    engine: 'gh-web',
    status: 'pending',
    cancelled: false,
    authEpoch: browserAuthEpoch,
    abortController: new AbortController(),
    pollInFlightPromise: null,
    expiryTimer: null,
    userCode: '',
    verificationUri: GITHUB_DEVICE_VERIFICATION_URL,
    intervalSec: 2,
    startedAt: nowMs,
    updatedAt: nowMs,
    expiresAt: nowMs + expiresMs,
    login: '',
    error: '',
    child,
    stdinPushed: false,
    outputBuf: '',
    optsSnapshot: {
      ghPath,
      ghRunner: opts.ghRunner,
      execFile: opts.execFile,
      env: opts.env,
      useProxy: opts.useProxy,
      proxyUrl: opts.proxyUrl,
      proxyConfigOptions: opts.proxyConfigOptions,
      resolveProxy: opts.resolveProxy,
      allowSystemProxyFallback: opts.allowSystemProxyFallback,
      stateDir: opts.stateDir,
      oauthStorePath: opts.oauthStorePath,
      settingsPath: opts.settingsPath
    }
  };

  let settled = false;
  return await new Promise((resolve) => {
    let waitTimer = null;

    const armExpiryGuardTimer = () => {
      clearBrowserAuthSessionTimer(session);
      const guardTimer = setTimeout(() => {
        session.expiryTimer = null;
        if (session.status !== 'pending' || session.cancelled) return;
        session.status = 'expired';
        session.updatedAt = Date.now();
        try { session.abortController?.abort?.(); } catch { }
        try { session.child?.kill?.(); } catch { }
        if (activeBrowserAuthSessions.get(sessionId) === session) {
          activeBrowserAuthSessions.delete(sessionId);
        }
      }, expiresMs);
      if (typeof guardTimer.unref === 'function') guardTimer.unref();
      session.expiryTimer = guardTimer;
    };

    const finishStart = (result) => {
      if (settled) return;
      settled = true;
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }
      resolve(result);
    };

    const handleChunk = (chunk) => {
      const text = String(chunk || '');
      session.outputBuf = (session.outputBuf + text).slice(-8192);
      const codeMatch = DEVICE_USER_CODE_RE.exec(session.outputBuf);
      if (codeMatch && !session.userCode) {
        session.userCode = codeMatch[1].toUpperCase();
        session.verificationUri = parseDeviceVerificationUri(session.outputBuf);
        session.updatedAt = Date.now();
        if (!session.stdinPushed && child.stdin && typeof child.stdin.write === 'function') {
          session.stdinPushed = true;
          try { child.stdin.write('\n'); } catch { }
        }
        activeBrowserAuthSessions.set(sessionId, session);
        armExpiryGuardTimer();
        const openedInBrowser = tryOpenBrowserDirect(session.verificationUri, opts);
        finishStart({
          ok: true,
          sessionId,
          engine: 'gh-web',
          status: 'pending',
          userCode: session.userCode,
          verificationUri: session.verificationUri,
          expiresIn,
          intervalSec: session.intervalSec,
          openedInBrowser
        });
      }
    };

    child.stdout?.on?.('data', handleChunk);
    child.stderr?.on?.('data', handleChunk);

    child.on?.('error', (err) => {
      clearBrowserAuthSessionTimer(session);
      session.status = 'error';
      session.error = redactErrorMessage(err?.message || 'gh_web_error');
      session.updatedAt = Date.now();
      finishStart({ ok: false, reason: 'gh_web_error', message: session.error });
    });

    child.on?.('exit', async (code) => {
      clearBrowserAuthSessionTimer(session);
      session.updatedAt = Date.now();
      if (session.cancelled || session.status === 'cancelled' || session.authEpoch !== browserAuthEpoch) return;
      if (code === 0) {
        clearCommunitySubmitCapabilityCache();
        let cap = null;
        let verifyError = '';
        try {
          cap = await getCommunitySubmitCapability({
            ...session.optsSnapshot,
            force: true
          });
        } catch (err) {
          verifyError = redactErrorMessage(err?.message || 'gh_web_verify_failed');
        }
        if (session.cancelled || session.status === 'cancelled' || session.authEpoch !== browserAuthEpoch) return;
        if (cap?.ghAuthenticated === true) {
          session.login = cap.ghLogin || '';
          session.status = 'authorized';
          finishStart({
            ok: true,
            sessionId,
            engine: 'gh-web',
            status: 'authorized',
            login: session.login,
            userCode: session.userCode,
            verificationUri: session.verificationUri,
            alreadyConnected: !session.userCode
          });
        } else {
          session.login = '';
          session.status = 'failed';
          session.error = verifyError || redactErrorMessage(session.outputBuf || 'gh auth login exited with code 0 but GitHub CLI authentication could not be verified');
          finishStart({
            ok: false,
            sessionId,
            engine: 'gh-web',
            status: 'failed',
            reason: verifyError ? 'gh_web_verify_failed' : 'gh_web_not_authenticated',
            message: session.error
          });
        }
      } else {
        session.status = 'error';
        session.error = redactErrorMessage(session.outputBuf || `gh auth login exited with code ${code}`);
        finishStart({ ok: false, reason: 'gh_web_exited', message: session.error });
      }
    });

    waitTimer = setTimeout(() => {
      if (settled) return;
      clearBrowserAuthSessionTimer(session);
      try { child.kill?.(); } catch { }
      finishStart({ ok: false, reason: 'gh_web_timeout', message: 'Timed out waiting for gh one-time verification code' });
    }, waitMs);
  });
}

async function startDeviceFlowBrowserAuthEngine(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const oauthBase = normalizeOAuthBaseUrl(opts.oauthBaseUrl);
  const clientId = resolveOAuthClientId(opts);
  const scope = typeof opts.scope === 'string' && opts.scope.trim() ? opts.scope.trim() : COMMUNITY_OAUTH_SCOPE;

  const res = await requestGithubJsonAsync({
    url: `${oauthBase}/login/device/code`,
    method: 'POST',
    headers: {
      'Accept': 'application/json'
    },
    bodyObj: {
      client_id: clientId,
      scope
    },
    formEncoded: true
  }, opts);

  if (!res.ok || !res.data || !res.data.device_code || !res.data.user_code) {
    const detail = redactErrorMessage(
      res?.data?.error_description || res?.data?.error || res?.data?.message || res?.error || 'device_code_request_failed'
    );
    return {
      ok: false,
      engine: 'device-flow',
      fallbackManual: true,
      verificationUri: GITHUB_DEVICE_VERIFICATION_URL,
      reason: res?.data?.error || (res.status === 0 ? 'network_error' : 'device_code_failed'),
      message: detail
    };
  }

  const deviceCode = String(res.data.device_code).trim();
  const userCode = String(res.data.user_code).trim().toUpperCase();
  const verificationUri = typeof res.data.verification_uri === 'string' && res.data.verification_uri.trim()
    ? res.data.verification_uri.trim()
    : GITHUB_DEVICE_VERIFICATION_URL;
  const expiresIn = Math.max(30, Number(res.data.expires_in) || DEFAULT_DEVICE_EXPIRES_SEC);
  const rawInterval = Number(res.data.interval);
  const intervalSec = Number.isFinite(rawInterval) && rawInterval > 0 ? Math.max(0.05, Math.min(30, rawInterval)) : DEFAULT_DEVICE_INTERVAL_SEC;

  const sessionId = `devflow-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const session = {
    sessionId,
    engine: 'device-flow',
    status: 'pending',
    cancelled: false,
    authEpoch: browserAuthEpoch,
    abortController: new AbortController(),
    pollInFlightPromise: null,
    expiryTimer: null,
    clientId,
    scope,
    deviceCode,
    userCode,
    verificationUri,
    intervalSec,
    startedAt: nowMs,
    updatedAt: nowMs,
    expiresAt: nowMs + expiresIn * 1000,
    login: '',
    oauthBaseUrl: oauthBase,
    apiBaseUrl: opts.apiBaseUrl || COMMUNITY_DEFAULT_API_BASE,
    useProxy: opts.useProxy,
    fetchImpl: opts.fetchImpl,
    stateDir: opts.stateDir,
    oauthStorePath: opts.oauthStorePath,
    settingsPath: opts.settingsPath,
    writeSavedOAuthRecord: opts.writeSavedOAuthRecord
  };

  activeBrowserAuthSessions.set(sessionId, session);
  const openedInBrowser = tryOpenBrowserDirect(verificationUri, opts);

  return {
    ok: true,
    sessionId,
    engine: 'device-flow',
    status: 'pending',
    userCode,
    verificationUri,
    expiresIn,
    intervalSec,
    openedInBrowser
  };
}

async function startGithubBrowserAuth(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  cleanupExpiredBrowserAuthSessions();

  const preferEngine = String(opts.preferEngine || 'auto').trim().toLowerCase();

  if (opts.force !== true && preferEngine === 'auto') {
    const cap = await getCommunitySubmitCapability({ ...opts, force: false });
    if (cap.ghAuthenticated) {
      return {
        ok: true,
        status: 'authorized',
        engine: 'gh-cli',
        alreadyConnected: true,
        login: cap.ghLogin || '',
        ready: true
      };
    }
    if (cap.oauthAuthenticated) {
      return {
        ok: true,
        status: 'authorized',
        engine: 'device-flow',
        alreadyConnected: true,
        login: cap.oauthLogin || '',
        ready: true
      };
    }
  }

  const allowGhWeb = preferEngine === 'gh-web'
    || (preferEngine === 'auto' && !opts.oauthBaseUrl);
  if (allowGhWeb) {
    const foundGh = (typeof opts.ghWebSpawner === 'function' || Boolean(resolveInjectedSpawn(opts)))
      ? { found: true, path: opts.ghPath || 'gh' }
      : findGhExecutable(opts);
    if (foundGh.found) {
      const ghRes = await startGhWebBrowserAuthEngine(foundGh.path, opts);
      if (ghRes.ok) return ghRes;
      if (preferEngine === 'gh-web') return ghRes;
    }
  }

  return await startDeviceFlowBrowserAuthEngine(opts);
}

async function pollGithubBrowserAuth(payload = {}, options = {}) {
  const body = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};
  cleanupExpiredBrowserAuthSessions();

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId || !activeBrowserAuthSessions.has(sessionId)) {
    return {
      ok: false,
      status: 'not_found',
      reason: 'session_not_found',
      message: 'Verification session not found or expired'
    };
  }

  const session = activeBrowserAuthSessions.get(sessionId);
  const nowMs = Date.now();
  if (session.cancelled || session.status === 'cancelled' || session.authEpoch !== browserAuthEpoch) {
    clearBrowserAuthSessionTimer(session);
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: session.engine, status: 'cancelled' };
  }
  if (session.expiresAt > 0 && nowMs > session.expiresAt) {
    clearBrowserAuthSessionTimer(session);
    try { session.abortController?.abort?.(); } catch { }
    try { session.child?.kill?.(); } catch { }
    session.status = 'expired';
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: session.engine, status: 'expired' };
  }

  if (session.engine === 'gh-web') {
    if (session.status === 'authorized') {
      const login = session.login || '';
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: true,
        sessionId,
        engine: 'gh-web',
        status: 'authorized',
        login,
        ghAuthenticated: true,
        ready: true
      };
    }
    if (session.status === 'failed' || session.status === 'error') {
      const msg = session.error || 'gh_web_failed';
      const failedStatus = session.status;
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: false,
        sessionId,
        engine: 'gh-web',
        status: failedStatus,
        reason: 'gh_web_failed',
        message: msg
      };
    }
    return {
      ok: true,
      sessionId,
      engine: 'gh-web',
      status: 'pending',
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      intervalSec: session.intervalSec
    };
  }

  if (session.pollInFlightPromise) {
    return await session.pollInFlightPromise;
  }

  const capturedEpoch = session.authEpoch;
  const sessionSignal = session.abortController ? session.abortController.signal : null;
  const mergedOpts = {
    ...opts,
    oauthBaseUrl: opts.oauthBaseUrl || session.oauthBaseUrl,
    apiBaseUrl: opts.apiBaseUrl || session.apiBaseUrl,
    useProxy: opts.useProxy !== undefined ? opts.useProxy : session.useProxy,
    fetchImpl: opts.fetchImpl || session.fetchImpl,
    stateDir: opts.stateDir || session.stateDir,
    oauthStorePath: opts.oauthStorePath || session.oauthStorePath,
    settingsPath: opts.settingsPath || session.settingsPath,
    writeSavedOAuthRecord: opts.writeSavedOAuthRecord || session.writeSavedOAuthRecord,
    signal: combineAbortSignals(sessionSignal, opts.signal || null)
  };

  const inFlightPromise = (async () => {
    const tokenRes = await requestGithubJsonAsync({
      url: `${normalizeOAuthBaseUrl(mergedOpts.oauthBaseUrl)}/login/oauth/access_token`,
      method: 'POST',
      headers: {
        'Accept': 'application/json'
      },
      bodyObj: {
        client_id: session.clientId,
        device_code: session.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      },
      formEncoded: true,
      signal: mergedOpts.signal
    }, mergedOpts);

    if (!isBrowserAuthSessionValid(session, capturedEpoch)) {
      return { ok: true, sessionId, engine: 'device-flow', status: 'cancelled' };
    }

    if (!tokenRes.ok && tokenRes.status === 0) {
      return {
        ok: false,
        sessionId,
        engine: 'device-flow',
        status: 'network_error',
        reason: 'network_error',
        message: tokenRes.error || 'Network error while polling GitHub',
        intervalSec: session.intervalSec
      };
    }

    const data = tokenRes.data || {};
    const errCode = typeof data.error === 'string' ? data.error.trim() : '';

    if (errCode === 'authorization_pending') {
      session.updatedAt = Date.now();
      return {
        ok: true,
        sessionId,
        engine: 'device-flow',
        status: 'pending',
        userCode: session.userCode,
        verificationUri: session.verificationUri,
        intervalSec: session.intervalSec
      };
    }

    if (errCode === 'slow_down') {
      const nextInterval = Number.isFinite(Number(data.interval)) && Number(data.interval) > 0
        ? Number(data.interval)
        : session.intervalSec + 5;
      session.intervalSec = Math.min(30, nextInterval);
      session.updatedAt = Date.now();
      return {
        ok: true,
        sessionId,
        engine: 'device-flow',
        status: 'pending',
        slowDown: true,
        userCode: session.userCode,
        verificationUri: session.verificationUri,
        intervalSec: session.intervalSec
      };
    }

    if (errCode === 'expired_token') {
      session.status = 'expired';
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return { ok: true, sessionId, engine: 'device-flow', status: 'expired' };
    }

    if (errCode === 'access_denied') {
      session.status = 'denied';
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return { ok: true, sessionId, engine: 'device-flow', status: 'denied' };
    }

    const accessToken = sanitizeGithubToken(data.access_token);
    if (!accessToken) {
      const detail = redactErrorMessage(data.error_description || errCode || tokenRes.error || 'oauth_token_missing');
      session.status = 'error';
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: false,
        sessionId,
        engine: 'device-flow',
        status: 'error',
        reason: errCode || 'oauth_error',
        message: detail
      };
    }

    const userRes = await fetchGithubAuthenticatedUserLogin(accessToken, mergedOpts);

    if (!isBrowserAuthSessionValid(session, capturedEpoch)) {
      return { ok: true, sessionId, engine: 'device-flow', status: 'cancelled' };
    }

    const login = userRes.ok ? userRes.login : '';
    const scope = typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim() : session.scope;
    const tokenType = typeof data.token_type === 'string' && data.token_type.trim() ? data.token_type.trim() : 'bearer';

    const saveRes = writeSavedOAuthRecord({
      token: accessToken,
      login,
      scope,
      tokenType,
      source: 'device-flow',
      updatedAt: new Date().toISOString()
    }, mergedOpts);

    if (!isBrowserAuthSessionValid(session, capturedEpoch)) {
      return { ok: true, sessionId, engine: 'device-flow', status: 'cancelled' };
    }

    if (!saveRes.ok) {
      session.status = 'error';
      clearBrowserAuthSessionTimer(session);
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: false,
        sessionId,
        engine: 'device-flow',
        status: 'error',
        reason: saveRes.reason || 'save_oauth_failed',
        message: saveRes.message || 'Failed to persist local GitHub OAuth credential'
      };
    }

    session.status = 'authorized';
    session.login = login;
    clearBrowserAuthSessionTimer(session);
    activeBrowserAuthSessions.delete(sessionId);
    clearCommunitySubmitCapabilityCache();

    return {
      ok: true,
      sessionId,
      engine: 'device-flow',
      status: 'authorized',
      login,
      scope,
      oauthAuthenticated: true,
      ready: true
    };
  })();

  session.pollInFlightPromise = inFlightPromise;
  try {
    return await inFlightPromise;
  } finally {
    if (session.pollInFlightPromise === inFlightPromise) {
      session.pollInFlightPromise = null;
    }
  }
}

function cancelGithubBrowserAuth(payload = {}) {
  const sessionId = typeof payload === 'string'
    ? payload.trim()
    : (typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '');
  if (sessionId) {
    const sess = activeBrowserAuthSessions.get(sessionId);
    if (sess) {
      abortBrowserAuthSession(sess);
      activeBrowserAuthSessions.delete(sessionId);
      return { ok: true, cancelled: true, sessionId };
    }
    return { ok: true, cancelled: false, sessionId };
  }
  const count = invalidateAllBrowserAuthSessions();
  return { ok: true, cancelled: count > 0, count };
}

function disconnectGithubBrowserAuth(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  cancelGithubBrowserAuth();
  clearSavedOAuthRecord(opts);
  if (opts.clearPat !== false && typeof opts.writeSavedToken === 'function') {
    try { opts.writeSavedToken(''); } catch { }
  }
  clearCommunitySubmitCapabilityCache();
  return { ok: true, disconnected: true };
}

function classifyGithubApiError(res, tokenToMask = '') {
  const status = Number(res?.status || 0);
  const apiMsg = typeof res?.data?.message === 'string' ? res.data.message : '';
  const firstSubErr = Array.isArray(res?.data?.errors) && res.data.errors[0]
    ? (res.data.errors[0].message || res.data.errors[0].code || '')
    : '';
  const detail = redactErrorMessage([apiMsg, firstSubErr, res?.error].filter(Boolean).join(' · '), tokenToMask);
  const rateLimit = res?.rateLimit || parseGithubRateLimitHeaders(res?.headers);
  const errorCategory = res?.errorCategory || classifyGithubErrorCategory(res, Boolean(tokenToMask));

  if (errorCategory === 'auth_expired' || status === 401) {
    return { reason: 'auth_failed', errorCategory: 'auth_expired', rateLimit, message: detail || 'GitHub token authentication failed' };
  }
  if (errorCategory === 'rate_limited') {
    return { reason: 'rate_limited_or_forbidden', errorCategory: 'rate_limited', rateLimit, message: detail || 'GitHub API rate limit exceeded' };
  }
  if (status === 403 || status === 429) {
    return { reason: 'rate_limited_or_forbidden', errorCategory, rateLimit, message: detail || 'GitHub API permission denied or rate limited' };
  }
  if (status === 422) return { reason: 'validation_failed', errorCategory: null, rateLimit, message: detail || 'GitHub rejected the submission parameters' };
  if (status === 404) return { reason: 'not_found', errorCategory: null, rateLimit, message: detail || 'Target repository or branch was not found' };
  if (errorCategory === 'network_offline' || status === 0) {
    return { reason: 'network_error', errorCategory: 'network_offline', rateLimit, message: detail || 'Network request to GitHub failed' };
  }
  return { reason: 'api_error', errorCategory, rateLimit, message: detail || `GitHub API returned HTTP ${status}` };
}

function createExclusiveTempFile(prefix, ext, content, options = {}) {
  const tmpDir = typeof options.tmpDir === 'string' && options.tmpDir.trim()
    ? options.tmpDir.trim()
    : os.tmpdir();
  fs.mkdirSync(tmpDir, { recursive: true });
  const text = String(content ?? '');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rand = crypto.randomBytes(8).toString('hex');
    const filePath = path.join(tmpDir, `${prefix}-${process.pid}-${Date.now()}-${rand}${ext}`);
    try {
      fs.writeFileSync(filePath, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      try { fs.chmodSync(filePath, 0o600); } catch { }
      return filePath;
    } catch (err) {
      if (err && err.code === 'EEXIST' && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('failed_to_create_temp_file');
}

function createTempMarkdownFile(prefix, content, options = {}) {
  return createExclusiveTempFile(prefix, '.md', String(content || ''), options);
}

function createTempJsonFile(prefix, payloadObj, options = {}) {
  return createExclusiveTempFile(prefix, '.json', JSON.stringify(payloadObj ?? {}), options);
}

function shouldUseGhApiJsonInput(rawBody, options = {}) {
  if (options && options.useGhJsonInput === true) return true;
  if (options && options.useGhJsonInput === false) return false;
  const text = String(rawBody == null ? '' : rawBody);
  if (/^[@-]|[@\r\n\0]/.test(text)) return true;
  if (text.length > 256) return true;
  return false;
}

function removeFileQuietly(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch { }
}

function escapeRegExpLiteral(raw) {
  return String(raw || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isKnownCommunityRepoOwner(login) {
  const normalized = String(login || '').trim().toLowerCase();
  return Boolean(normalized && COMMUNITY_REPO_KNOWN_OWNERS.has(normalized));
}

function extractCreatedUrl(output, kind) {
  const text = String(output || '');
  const seg = kind === 'pr' ? 'pull' : 'issues';
  const knownOwnersPattern = Array.from(COMMUNITY_REPO_KNOWN_OWNERS)
    .filter(Boolean)
    .map(escapeRegExpLiteral)
    .join('|') || escapeRegExpLiteral(COMMUNITY_REPO_OWNER);
  const exactRe = new RegExp(`https://github\\.com/(?:${knownOwnersPattern})/${escapeRegExpLiteral(COMMUNITY_REPO_NAME)}/${seg}/(\\d+)`, 'i');
  const m1 = exactRe.exec(text);
  if (m1) {
    return {
      url: m1[0],
      number: Number(m1[1])
    };
  }
  const genericRe = new RegExp(`https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/${seg}/(\\d+)`, 'i');
  const m2 = genericRe.exec(text);
  if (m2) {
    return {
      url: m2[0],
      number: Number(m2[1])
    };
  }
  return null;
}

function maybePersistToken(payload, options) {
  if (!options || typeof options.writeSavedToken !== 'function') return;
  if (payload?.clearSavedToken === true) {
    try { options.writeSavedToken(''); } catch { }
    return;
  }
  if (payload?.saveToken === true) {
    const clean = sanitizeGithubToken(payload?.githubToken);
    if (clean) {
      try { options.writeSavedToken(clean); } catch { }
    }
  }
}

async function submitCommunityIssue(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const minimalTitleOnly = bodyObj.minimalTitleOnly === true;
  const titleMinLen = minimalTitleOnly ? TITLE_MINIMAL_MIN_LEN : TITLE_MIN_LEN;
  const titleCheck = formatIssueTitle(bodyObj.title, bodyObj.category, { minLen: titleMinLen });
  if (!titleCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `Title must be between ${titleMinLen} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const trimmedBody = String(bodyObj.body == null ? '' : bodyObj.body).trim();
  const requireBody = bodyObj.requireBody === true && !minimalTitleOnly && bodyObj.allowEmptyBody !== true;
  if ((requireBody && trimmedBody.length < BODY_MIN_LEN) || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: requireBody
        ? `Body must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
        : `Body must be ${BODY_MAX_LEN} characters or fewer.`
    };
  }

  const finalTitle = titleCheck.title;
  if (hasSensitiveLeakText(bodyObj.title, finalTitle, trimmedBody)) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'sensitive',
      message: 'Blocked potential local private path or secret token.'
    };
  }
  let finalBody;
  if (!trimmedBody) {
    finalBody = bodyObj.includeEnv === true
      ? buildSanitizedEnvSignature(bodyObj.runtimeMeta || {})
      : '';
  } else {
    finalBody = bodyObj.includeEnv === false
      ? trimmedBody
      : appendEnvSignatureIfMissing(trimmedBody, bodyObj.runtimeMeta || {});
  }

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const oauthRecord = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRecord?.token || '';
  const savedPatToken = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPatToken;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPatToken ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues`,
      { title: finalTitle, body: finalBody },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      const createdNum = Number(apiRes.data.number) || null;
      const createdUrl = String(apiRes.data.html_url);
      const nowIso = new Date().toISOString();
      const resolvedAuthor = String(apiRes.data?.user?.login || oauthRecord?.login || '').trim();
      const resolvedAssoc = String(
        apiRes.data?.author_association
        || (isKnownCommunityRepoOwner(resolvedAuthor) ? 'OWNER' : 'NONE')
      ).trim();
      const createdThreadRecord = createdNum ? normalizeLoungeThreadRecord({
        ...apiRes.data,
        number: createdNum,
        kind: 'issue',
        state: apiRes.data.state || 'open',
        title: finalTitle,
        body: finalBody,
        html_url: createdUrl,
        author_association: resolvedAssoc,
        created_at: apiRes.data.created_at || nowIso,
        updated_at: apiRes.data.updated_at || apiRes.data.created_at || nowIso,
        ...(resolvedAuthor ? { user: { ...(apiRes.data.user || {}), login: resolvedAuthor } } : {})
      }) : null;
      upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
      return {
        ok: true,
        channel: 'github-api',
        authSource,
        number: createdNum,
        url: createdUrl,
        title: finalTitle,
        issueNumber: createdNum,
        issueUrl: createdUrl,
        finalTitle,
        author: resolvedAuthor || createdThreadRecord?.author || '',
        body: finalBody,
        thread: createdThreadRecord
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-issue-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'issue',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'issue');
      if (parsed) {
        const nowIso = new Date().toISOString();
        const ghLogin = String(cap.ghLogin || '').trim();
        const createdThreadRecord = normalizeLoungeThreadRecord({
          number: parsed.number,
          kind: 'issue',
          state: 'open',
          title: finalTitle,
          body: finalBody,
          ...(ghLogin ? { author: ghLogin } : {}),
          authorAssociation: isKnownCommunityRepoOwner(ghLogin) ? 'OWNER' : 'NONE',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: parsed.url
        });
        upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
        return {
          ok: true,
          channel: 'gh-cli',
          number: parsed.number,
          url: parsed.url,
          title: finalTitle,
          issueNumber: parsed.number,
          issueUrl: parsed.url,
          finalTitle,
          author: ghLogin || createdThreadRecord?.author || '',
          body: finalBody,
          thread: createdThreadRecord
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created Issue URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh issue create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh issue create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

async function submitCommunityPr(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const normalizedTitle = String(bodyObj.title || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalizedTitle.length < TITLE_MIN_LEN || normalizedTitle.length > TITLE_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `PR title must be between ${TITLE_MIN_LEN} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const headCheck = validatePrHeadSpec(bodyObj.head);
  if (!headCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_head',
      message: 'PR head branch must use format <github-user>:<branch> without leading dashes or invalid characters.'
    };
  }

  const baseCheck = validatePrBaseSpec(bodyObj.base);
  if (!baseCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_base',
      message: 'Invalid base branch name.'
    };
  }

  const trimmedBody = String(bodyObj.body || '').trim();
  if (trimmedBody.length < BODY_MIN_LEN || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: `PR description must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
    };
  }

  const finalTitle = normalizedTitle;
  const safeHead = headCheck.head;
  const safeBase = baseCheck.base;
  if (hasSensitiveLeakText(bodyObj.title, finalTitle, trimmedBody, safeHead, safeBase)) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'sensitive',
      message: 'Blocked potential local private path or secret token.'
    };
  }

  const checklistConfirmed = bodyObj.checklistConfirmed !== false && bodyObj.appendChecklist !== false;
  const bodyWithChecklist = ensurePrChecklistInBody(trimmedBody, checklistConfirmed);
  const finalBody = appendEnvSignatureIfMissing(bodyWithChecklist, bodyObj.runtimeMeta || {});

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const oauthRecord = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRecord?.token || '';
  const savedPatToken = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPatToken;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPatToken ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/pulls`,
      {
        title: finalTitle,
        head: safeHead,
        base: safeBase,
        body: finalBody
      },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      const createdNum = Number(apiRes.data.number) || null;
      const createdUrl = String(apiRes.data.html_url);
      const nowIso = new Date().toISOString();
      const resolvedAuthor = String(apiRes.data?.user?.login || oauthRecord?.login || '').trim();
      const resolvedAssoc = String(
        apiRes.data?.author_association
        || (isKnownCommunityRepoOwner(resolvedAuthor) ? 'OWNER' : 'NONE')
      ).trim();
      const prMeta = {
        isPr: true,
        draft: Boolean(apiRes.data.draft),
        merged: Boolean(apiRes.data.merged || apiRes.data.merged_at),
        mergedAt: apiRes.data.merged_at || null,
        headLabel: String(apiRes.data.head?.label || safeHead),
        baseRef: String(apiRes.data.base?.ref || safeBase),
        additions: apiRes.data.additions,
        deletions: apiRes.data.deletions,
        changedFiles: apiRes.data.changed_files,
        mergeableState: apiRes.data.mergeable_state
      };
      const createdThreadRecord = createdNum ? normalizeLoungeThreadRecord({
        ...apiRes.data,
        number: createdNum,
        kind: 'pr',
        state: apiRes.data.state || 'open',
        title: finalTitle,
        body: finalBody,
        html_url: createdUrl,
        author_association: resolvedAssoc,
        created_at: apiRes.data.created_at || nowIso,
        updated_at: apiRes.data.updated_at || apiRes.data.created_at || nowIso,
        ...(resolvedAuthor ? { user: { ...(apiRes.data.user || {}), login: resolvedAuthor } } : {})
      }, prMeta) : null;
      upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
      return {
        ok: true,
        channel: 'github-api',
        authSource,
        number: createdNum,
        url: createdUrl,
        title: finalTitle,
        prNumber: createdNum,
        prUrl: createdUrl,
        finalTitle,
        author: resolvedAuthor || createdThreadRecord?.author || '',
        body: finalBody,
        thread: createdThreadRecord
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-pr-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'pr',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--base',
      safeBase,
      '--head',
      safeHead,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'pr');
      if (parsed) {
        const nowIso = new Date().toISOString();
        const ghLogin = String(cap.ghLogin || '').trim();
        const prMeta = {
          isPr: true,
          draft: false,
          merged: false,
          mergedAt: null,
          headLabel: safeHead,
          baseRef: safeBase
        };
        const createdThreadRecord = normalizeLoungeThreadRecord({
          number: parsed.number,
          kind: 'pr',
          state: 'open',
          title: finalTitle,
          body: finalBody,
          ...(ghLogin ? { author: ghLogin } : {}),
          authorAssociation: isKnownCommunityRepoOwner(ghLogin) ? 'OWNER' : 'NONE',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: parsed.url
        }, prMeta);
        upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
        return {
          ok: true,
          channel: 'gh-cli',
          number: parsed.number,
          url: parsed.url,
          title: finalTitle,
          prNumber: parsed.number,
          prUrl: parsed.url,
          finalTitle,
          author: ghLogin || createdThreadRecord?.author || '',
          body: finalBody,
          thread: createdThreadRecord
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created PR URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh pr create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh pr create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

function parsePositiveIssueNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 999999) return null;
  return num;
}

function sanitizeRepoThreadHtmlUrl(rawUrl, threadNumber, isPr = false) {
  const safeNum = parsePositiveIssueNumber(threadNumber) || COMMUNITY_LOUNGE_ISSUE_NUMBER;
  const raw = String(rawUrl || '').trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && u.hostname === 'github.com') {
        const m = /^\/([^/]+)\/([^/]+)\/(issues|pull)\//i.exec(u.pathname);
        if (
          m
          && COMMUNITY_REPO_KNOWN_OWNERS.has(String(m[1]).toLowerCase())
          && String(m[2]).toLowerCase() === COMMUNITY_REPO_NAME.toLowerCase()
        ) {
          return u.href;
        }
      }
    } catch { }
  }
  return `${COMMUNITY_REPO_URL}/${isPr ? 'pull' : 'issues'}/${safeNum}`;
}

function sanitizeLoungeAvatarUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return '';
    if (u.hostname === 'avatars.githubusercontent.com' || u.hostname === 'github.com') {
      return u.href;
    }
  } catch { }
  return '';
}

function sanitizeLoungeCommentHtmlUrl(rawUrl, commentId, threadNumber = COMMUNITY_LOUNGE_ISSUE_NUMBER) {
  const safeNum = parsePositiveIssueNumber(threadNumber) || COMMUNITY_LOUNGE_ISSUE_NUMBER;
  const raw = String(rawUrl || '').trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && u.hostname === 'github.com') {
        const m = /^\/([^/]+)\/([^/]+)\/(issues|pull)\//i.exec(u.pathname);
        if (
          m
          && COMMUNITY_REPO_KNOWN_OWNERS.has(String(m[1]).toLowerCase())
          && String(m[2]).toLowerCase() === COMMUNITY_REPO_NAME.toLowerCase()
        ) {
          return u.href;
        }
      }
    } catch { }
  }
  const baseUrl = `${COMMUNITY_REPO_URL}/issues/${safeNum}`;
  return commentId > 0
    ? `${baseUrl}#issuecomment-${commentId}`
    : baseUrl;
}

function extractThreadNumberFromComment(item, fallbackNumber = null) {
  if (item && typeof item === 'object') {
    const explicit = parsePositiveIssueNumber(item.threadNumber);
    if (explicit) return explicit;
    const issueUrl = String(item.issue_url || '').trim();
    const issueMatch = /\/issues\/(\d+)(?:[/?#]|$)/i.exec(issueUrl);
    if (issueMatch) {
      const parsed = parsePositiveIssueNumber(issueMatch[1]);
      if (parsed) return parsed;
    }
    const htmlUrl = String(item.html_url || '').trim();
    const htmlMatch = /\/(?:issues|pull)\/(\d+)(?:[/?#]|$)/i.exec(htmlUrl);
    if (htmlMatch) {
      const parsed = parsePositiveIssueNumber(htmlMatch[1]);
      if (parsed) return parsed;
    }
  }
  return parsePositiveIssueNumber(fallbackNumber);
}

function normalizeGithubReactions(rawReactions) {
  const r = (rawReactions && typeof rawReactions === 'object') ? rawReactions : {};
  const plusOne = Math.max(0, Number(r['+1'] ?? r.plusOne ?? 0) || 0);
  const heart = Math.max(0, Number(r.heart ?? 0) || 0);
  const hooray = Math.max(0, Number(r.hooray ?? 0) || 0);
  const rocket = Math.max(0, Number(r.rocket ?? 0) || 0);
  const eyes = Math.max(0, Number(r.eyes ?? 0) || 0);
  const laugh = Math.max(0, Number(r.laugh ?? 0) || 0);
  const minusOne = Math.max(0, Number(r['-1'] ?? 0) || 0);
  const confused = Math.max(0, Number(r.confused ?? 0) || 0);
  const sumKnown = plusOne + heart + hooray + rocket + eyes + laugh + minusOne + confused;
  const rawTotal = Number(r.total_count ?? r.total);
  const total = Number.isFinite(rawTotal) && rawTotal >= 0
    ? Math.max(rawTotal, sumKnown)
    : sumKnown;
  return {
    plusOne,
    heart,
    hooray,
    rocket,
    eyes,
    laugh,
    total
  };
}

function countGithubCommentReactions(reactions) {
  return normalizeGithubReactions(reactions).total;
}

function normalizeLoungeCommentRecord(item, fallbackFloor = null, fallbackThreadNumber = null) {
  if (!item || typeof item !== 'object') return null;
  const commentId = Number(item.id) || 0;
  if (commentId <= 0) return null;
  const threadNumber = extractThreadNumberFromComment(item, fallbackThreadNumber);
  const rawLogin = typeof item.user?.login === 'string' ? item.user.login.trim() : '';
  const author = rawLogin ? rawLogin.replace(/[^\w.-]/g, '').slice(0, 64) || 'github_user' : 'github_user';
  const createdMs = Number.isFinite(Date.parse(item.created_at)) ? Date.parse(item.created_at) : Date.now();
  const createdAt = typeof item.created_at === 'string' && item.created_at.trim()
    ? item.created_at.trim()
    : new Date(createdMs).toISOString();
  const body = String(item.body == null ? '' : item.body)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, 4000);
  const authorAssociation = String(item.author_association || 'NONE').trim().toUpperCase() || 'NONE';
  const reactions = normalizeGithubReactions(item.reactions);
  return {
    id: `gh-${commentId}`,
    commentId,
    ...(threadNumber ? { threadNumber } : {}),
    ...(Number.isInteger(fallbackFloor) && fallbackFloor > 0 ? { floor: fallbackFloor } : {}),
    author,
    avatarUrl: sanitizeLoungeAvatarUrl(item.user?.avatar_url),
    authorAssociation,
    createdAt,
    createdMs,
    body,
    htmlUrl: sanitizeLoungeCommentHtmlUrl(item.html_url, commentId, threadNumber || COMMUNITY_LOUNGE_ISSUE_NUMBER),
    reactions,
    reactionsCount: reactions.total
  };
}

function normalizeLoungeThreadRecord(item, prMeta = null) {
  if (!item || typeof item !== 'object') return null;
  const num = parsePositiveIssueNumber(item.number);
  if (!num) return null;
  const isPr = Boolean(item.pull_request || prMeta?.isPr || item.kind === 'pr');
  const mergedAt = isPr
    ? (prMeta?.mergedAt || item.merged_at || item.mergedAt || item.pull_request?.merged_at || null)
    : null;
  const isMerged = isPr && Boolean(prMeta?.merged || mergedAt || item.merged);
  const isDraft = isPr && !isMerged && Boolean(
    prMeta && prMeta.draft !== undefined ? prMeta.draft : item.draft
  );
  const rawState = (item.rawState === 'closed' || item.state === 'closed' || isMerged) ? 'closed' : 'open';
  const state = isMerged ? 'merged' : (isDraft ? 'draft' : rawState);
  const rawLogin = typeof item.author === 'string' && item.author.trim()
    ? item.author.trim()
    : (typeof item.user?.login === 'string' ? item.user.login.trim() : '');
  const author = rawLogin ? rawLogin.replace(/[^\w.-]/g, '').slice(0, 64) || 'github-user' : 'github-user';
  const body = String(item.body == null ? '' : item.body)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, 20000);
  const createdSrc = item.created_at || item.createdAt || '';
  const createdMs = Number.isFinite(Date.parse(createdSrc))
    ? Date.parse(createdSrc)
    : (Number.isFinite(Number(item.createdMs)) ? Number(item.createdMs) : Date.now());
  const createdAt = typeof createdSrc === 'string' && createdSrc.trim() ? createdSrc.trim() : '';
  const updatedSrc = item.updated_at || item.updatedAt || createdSrc || '';
  const updatedMs = Number.isFinite(Date.parse(updatedSrc))
    ? Date.parse(updatedSrc)
    : (Number.isFinite(Number(item.updatedMs)) ? Number(item.updatedMs) : createdMs);
  const updatedAt = typeof updatedSrc === 'string' && updatedSrc.trim() ? updatedSrc.trim() : '';
  const labels = Array.isArray(item.labels)
    ? item.labels.map((l) => ({
      name: String(typeof l === 'string' ? l : (l?.name || '')).trim(),
      color: String(typeof l === 'object' && l?.color ? l.color : '5f8de8').replace(/^#/, '')
    })).filter((l) => l.name)
    : [];
  const reactions = normalizeGithubReactions(item.reactions);
  const rawAvatar = typeof item.avatarUrl === 'string' && item.avatarUrl.trim()
    ? item.avatarUrl
    : item.user?.avatar_url;
  const rawHtml = typeof item.htmlUrl === 'string' && item.htmlUrl.trim()
    ? item.htmlUrl
    : item.html_url;

  const thread = {
    number: num,
    kind: isPr ? 'pr' : 'issue',
    state,
    rawState,
    draft: Boolean(isDraft),
    merged: Boolean(isMerged),
    mergedAt,
    title: String(item.title || '').trim(),
    body,
    bodyPreview: body.replace(/\r?\n+/g, ' ').trim().slice(0, 220),
    author,
    avatarUrl: sanitizeLoungeAvatarUrl(rawAvatar),
    authorAssociation: String(item.author_association ?? item.authorAssociation ?? '').trim(),
    labels,
    commentsCount: Math.max(0, Number(item.comments ?? item.commentsCount ?? 0)),
    reactions,
    reactionsCount: reactions.total,
    createdAt,
    createdMs,
    updatedAt,
    updatedMs,
    htmlUrl: sanitizeRepoThreadHtmlUrl(rawHtml, num, isPr),
    headLabel: isPr ? String(prMeta?.headLabel || item.headLabel || item.head?.label || item.head?.ref || '') : '',
    baseRef: isPr ? String(prMeta?.baseRef || item.baseRef || item.base?.ref || 'main') : '',
    isPinned: num === COMMUNITY_LOUNGE_ISSUE_NUMBER
  };

  if (isPr && prMeta) {
    if (Number.isFinite(Number(prMeta.additions))) {
      thread.additions = Math.max(0, Number(prMeta.additions));
    }
    if (Number.isFinite(Number(prMeta.deletions))) {
      thread.deletions = Math.max(0, Number(prMeta.deletions));
    }
    if (Number.isFinite(Number(prMeta.changedFiles))) {
      thread.changedFiles = Math.max(0, Number(prMeta.changedFiles));
      thread.changed_files = thread.changedFiles;
    }
    if (typeof prMeta.mergeableState === 'string' && prMeta.mergeableState.trim()) {
      thread.mergeableState = prMeta.mergeableState.trim();
      thread.mergeable_state = thread.mergeableState;
    }
  }

  return thread;
}

function parseGithubLinkLastPage(linkHeader) {
  const raw = String(linkHeader || '').trim();
  if (!raw) return null;
  const parts = raw.split(',');
  for (const part of parts) {
    if (!/;\s*rel\s*=\s*"?last"?/i.test(part)) continue;
    const urlMatch = /<([^>]+)>/.exec(part);
    if (!urlMatch || !urlMatch[1]) continue;
    try {
      const parsed = new URL(urlMatch[1], COMMUNITY_DEFAULT_API_BASE);
      const p = Number(parsed.searchParams.get('page'));
      if (Number.isInteger(p) && p >= 1 && p <= 1000) return p;
    } catch { }
  }
  return null;
}

function parseGithubLinkHasNext(linkHeader) {
  return /;\s*rel\s*=\s*"?next"?/i.test(String(linkHeader || ''));
}

function resolveHubThreadsCachePath(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.hubThreadsCachePath === 'string' && opts.hubThreadsCachePath.trim()) {
    return path.resolve(opts.hubThreadsCachePath.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.join(path.resolve(opts.stateDir.trim()), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.join(path.dirname(path.resolve(opts.settingsPath.trim())), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  if (typeof opts.targetDir === 'string' && opts.targetDir.trim()) {
    return path.join(path.resolve(opts.targetDir.trim()), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  try {
    const { getStateDir } = require('./asar-engine');
    if (typeof getStateDir === 'function') {
      const dir = getStateDir();
      if (dir && typeof dir === 'string') {
        return path.join(path.resolve(dir), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
      }
    }
  } catch { }
  return path.join(os.homedir(), '.antigravity-context-viewer', COMMUNITY_HUB_THREADS_CACHE_FILENAME);
}

function shouldUseHubDiskCache(options = {}, apiBase = COMMUNITY_DEFAULT_API_BASE) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (opts.disableDiskCache === true) return false;
  const hasExplicitDir = Boolean(
    (typeof opts.hubThreadsCachePath === 'string' && opts.hubThreadsCachePath.trim())
    || (typeof opts.stateDir === 'string' && opts.stateDir.trim())
    || (typeof opts.settingsPath === 'string' && opts.settingsPath.trim())
    || (typeof opts.targetDir === 'string' && opts.targetDir.trim())
  );
  if (hasExplicitDir) return true;
  return apiBase === COMMUNITY_DEFAULT_API_BASE;
}

function hydrateHubThreadsSnapshotRecord(rawRecord, fallbackAuthFingerprint = 'anon') {
  if (!rawRecord || typeof rawRecord !== 'object') return null;
  if (!Array.isArray(rawRecord.threads) || rawRecord.threads.length === 0) return null;
  if (typeof rawRecord.lastFullSyncIso !== 'string' || !Number.isFinite(Date.parse(rawRecord.lastFullSyncIso))) {
    return null;
  }
  const threadsMap = new Map();
  const prMetaMap = new Map();
  for (const item of rawRecord.threads) {
    const norm = normalizeLoungeThreadRecord(item, item?.kind === 'pr' ? {
      isPr: true,
      draft: Boolean(item.draft),
      merged: Boolean(item.merged),
      mergedAt: item.mergedAt || null,
      headLabel: String(item.headLabel || ''),
      baseRef: String(item.baseRef || 'main')
    } : null);
    if (!norm) continue;
    threadsMap.set(norm.number, norm);
    if (norm.kind === 'pr') {
      prMetaMap.set(norm.number, {
        isPr: true,
        draft: norm.draft,
        merged: norm.merged,
        mergedAt: norm.mergedAt || null,
        headLabel: norm.headLabel || '',
        baseRef: norm.baseRef || 'main'
      });
    }
  }
  if (threadsMap.size === 0) return null;
  const recentComments = Array.isArray(rawRecord.recentComments)
    ? rawRecord.recentComments.map((c) => normalizeLoungeCommentRecord(c)).filter(Boolean)
    : [];
  const authCacheFingerprint = typeof rawRecord.authCacheFingerprint === 'string' && rawRecord.authCacheFingerprint.trim()
    ? rawRecord.authCacheFingerprint.trim()
    : fallbackAuthFingerprint;
  return {
    version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
    repo: COMMUNITY_REPO_FULL,
    authCacheFingerprint,
    lastFullSyncIso: rawRecord.lastFullSyncIso,
    lastSyncedAt: Number(rawRecord.lastSyncedAt) || 0,
    issuesEtag: typeof rawRecord.issuesEtag === 'string' ? rawRecord.issuesEtag : '',
    issuesEtagUrl: typeof rawRecord.issuesEtagUrl === 'string' ? rawRecord.issuesEtagUrl : '',
    pullsEtag: typeof rawRecord.pullsEtag === 'string' ? rawRecord.pullsEtag : '',
    pullsEtagUrl: typeof rawRecord.pullsEtagUrl === 'string' ? rawRecord.pullsEtagUrl : '',
    recentCommentsEtag: typeof rawRecord.recentCommentsEtag === 'string' ? rawRecord.recentCommentsEtag : '',
    recentComments,
    threadsMap,
    prMetaMap
  };
}

function serializeHubThreadsSnapshotRecord(snapshot) {
  const authCacheFingerprint = typeof snapshot.authCacheFingerprint === 'string' && snapshot.authCacheFingerprint.trim()
    ? snapshot.authCacheFingerprint.trim()
    : 'anon';
  return {
    version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
    repo: COMMUNITY_REPO_FULL,
    authCacheFingerprint,
    lastFullSyncIso: snapshot.lastFullSyncIso,
    lastSyncedAt: snapshot.lastSyncedAt,
    issuesEtag: typeof snapshot.issuesEtag === 'string' ? snapshot.issuesEtag : '',
    issuesEtagUrl: typeof snapshot.issuesEtagUrl === 'string' ? snapshot.issuesEtagUrl : '',
    pullsEtag: typeof snapshot.pullsEtag === 'string' ? snapshot.pullsEtag : '',
    pullsEtagUrl: typeof snapshot.pullsEtagUrl === 'string' ? snapshot.pullsEtagUrl : '',
    recentCommentsEtag: typeof snapshot.recentCommentsEtag === 'string' ? snapshot.recentCommentsEtag : '',
    recentComments: Array.isArray(snapshot.recentComments) ? snapshot.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE) : [],
    threads: Array.from(snapshot.threadsMap.values())
  };
}

function readHubThreadsDiskSnapshot(cachePath, expectedAuthFingerprint = null) {
  if (!cachePath) return null;
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = fs.readFileSync(cachePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== COMMUNITY_HUB_CACHE_SCHEMA_VERSION) return null;
    if (parsed.repo !== COMMUNITY_REPO_FULL) return null;
    const targetFp = typeof expectedAuthFingerprint === 'string' && expectedAuthFingerprint.trim()
      ? expectedAuthFingerprint.trim()
      : null;
    if (targetFp) {
      const bucketed = parsed.snapshotsByAuth && typeof parsed.snapshotsByAuth === 'object' && !Array.isArray(parsed.snapshotsByAuth)
        ? parsed.snapshotsByAuth[targetFp]
        : null;
      if (bucketed && typeof bucketed === 'object') {
        return hydrateHubThreadsSnapshotRecord(bucketed, targetFp);
      }
      const topFp = typeof parsed.authCacheFingerprint === 'string' && parsed.authCacheFingerprint.trim()
        ? parsed.authCacheFingerprint.trim()
        : 'anon';
      if (topFp !== targetFp) {
        return null;
      }
      return hydrateHubThreadsSnapshotRecord(parsed, topFp);
    }
    const topFp = typeof parsed.authCacheFingerprint === 'string' && parsed.authCacheFingerprint.trim()
      ? parsed.authCacheFingerprint.trim()
      : 'anon';
    return hydrateHubThreadsSnapshotRecord(parsed, topFp);
  } catch {
    return null;
  }
}

function writeHubThreadsDiskSnapshot(cachePath, snapshot) {
  if (!cachePath || !snapshot || !(snapshot.threadsMap instanceof Map)) return false;
  const dir = path.dirname(cachePath);
  const tmpPath = `${cachePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const topPayload = serializeHubThreadsSnapshotRecord(snapshot);
    const snapshotsByAuth = {};
    try {
      if (fs.existsSync(cachePath)) {
        const existingRaw = fs.readFileSync(cachePath, 'utf8');
        const existingParsed = existingRaw && existingRaw.trim() ? JSON.parse(existingRaw) : null;
        if (
          existingParsed
          && typeof existingParsed === 'object'
          && existingParsed.version === COMMUNITY_HUB_CACHE_SCHEMA_VERSION
          && existingParsed.repo === COMMUNITY_REPO_FULL
        ) {
          if (existingParsed.snapshotsByAuth && typeof existingParsed.snapshotsByAuth === 'object' && !Array.isArray(existingParsed.snapshotsByAuth)) {
            for (const [k, v] of Object.entries(existingParsed.snapshotsByAuth)) {
              if (k && v && typeof v === 'object' && Array.isArray(v.threads) && v.threads.length > 0) {
                snapshotsByAuth[k] = v;
              }
            }
          } else if (Array.isArray(existingParsed.threads) && existingParsed.threads.length > 0) {
            const existingFp = typeof existingParsed.authCacheFingerprint === 'string' && existingParsed.authCacheFingerprint.trim()
              ? existingParsed.authCacheFingerprint.trim()
              : 'anon';
            snapshotsByAuth[existingFp] = {
              version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
              repo: COMMUNITY_REPO_FULL,
              authCacheFingerprint: existingFp,
              lastFullSyncIso: existingParsed.lastFullSyncIso,
              lastSyncedAt: Number(existingParsed.lastSyncedAt) || 0,
              issuesEtag: typeof existingParsed.issuesEtag === 'string' ? existingParsed.issuesEtag : '',
              issuesEtagUrl: typeof existingParsed.issuesEtagUrl === 'string' ? existingParsed.issuesEtagUrl : '',
              pullsEtag: typeof existingParsed.pullsEtag === 'string' ? existingParsed.pullsEtag : '',
              pullsEtagUrl: typeof existingParsed.pullsEtagUrl === 'string' ? existingParsed.pullsEtagUrl : '',
              recentCommentsEtag: typeof existingParsed.recentCommentsEtag === 'string' ? existingParsed.recentCommentsEtag : '',
              recentComments: Array.isArray(existingParsed.recentComments) ? existingParsed.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE) : [],
              threads: existingParsed.threads
            };
          }
        }
      }
    } catch { }
    snapshotsByAuth[topPayload.authCacheFingerprint] = topPayload;
    const authEntries = Object.entries(snapshotsByAuth)
      .sort((a, b) => (Number(b[1]?.lastSyncedAt) || 0) - (Number(a[1]?.lastSyncedAt) || 0))
      .slice(0, 4);
    const trimmedByAuth = Object.fromEntries(authEntries);
    const serialized = JSON.stringify({
      ...topPayload,
      snapshotsByAuth: trimmedByAuth
    });
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(tmpPath, cachePath);
    try { fs.chmodSync(cachePath, 0o600); } catch { }
    return true;
  } catch {
    removeFileQuietly(tmpPath);
    return false;
  }
}

function buildIndexSummaryFromSnapshot(threadsMap, recentCommentsInput, state = 'all') {
  const allThreads = Array.from(threadsMap instanceof Map ? threadsMap.values() : []).sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.updatedMs - a.updatedMs) || (b.number - a.number);
  });
  const threads = state === 'all'
    ? allThreads
    : allThreads.filter((t) => t.rawState === state);
  const recentComments = Array.isArray(recentCommentsInput)
    ? recentCommentsInput.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE)
    : [];
  const totalThreadsCount = allThreads.length;
  const totalIssuesCount = allThreads.filter((t) => t.kind === 'issue').length;
  const totalPrsCount = allThreads.filter((t) => t.kind === 'pr').length;
  const openIssuesCount = allThreads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
  const openPrsCount = allThreads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;
  const closedTotalCount = allThreads.filter((t) => t.rawState === 'closed').length;
  const totalComments = Math.max(
    recentComments.length,
    allThreads.reduce((sum, item) => sum + (Number(item.commentsCount) || 0), 0)
  );
  const loungeIssue = allThreads.find((t) => t.number === COMMUNITY_LOUNGE_ISSUE_NUMBER) || null;
  return {
    allThreads,
    threads,
    recentComments,
    loungeIssue,
    stats: {
      totalThreadsCount,
      totalIssuesCount,
      totalPrsCount,
      openIssuesCount,
      openPrsCount,
      closedTotalCount,
      totalComments
    },
    totalThreadsCount,
    totalIssuesCount,
    totalPrsCount,
    openIssuesCount,
    openPrsCount,
    closedTotalCount,
    totalComments
  };
}

function computeSafeSinceIso(threadsMap, fallbackNowMs) {
  let maxUpdatedMs = 0;
  if (threadsMap instanceof Map) {
    for (const item of threadsMap.values()) {
      const ms = Number(item?.updatedMs) || 0;
      if (ms > maxUpdatedMs) maxUpdatedMs = ms;
    }
  }
  if (maxUpdatedMs > 0) {
    return new Date(Math.max(0, maxUpdatedMs - COMMUNITY_SINCE_LOOKBACK_MS)).toISOString();
  }
  const baseMs = Number.isFinite(Number(fallbackNowMs)) ? Number(fallbackNowMs) : Date.now();
  return new Date(Math.max(0, baseMs - COMMUNITY_SINCE_LOOKBACK_MS)).toISOString();
}

async function runPagedConcurrentFetch(pageNumbers, fetchPageFn, concurrency = 4) {
  const results = [];
  const step = Math.max(1, Number(concurrency) || 4);
  for (let i = 0; i < pageNumbers.length; i += step) {
    const batch = pageNumbers.slice(i, i + step);
    const batchRes = await Promise.all(
      batch.map(async (page) => ({ page, res: await fetchPageFn(page) }))
    );
    results.push(...batchRes);
  }
  return results;
}

async function readGhAuthTokenSafely(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const key = String(opts.cacheKey || opts.ghPath || 'default');
  if (
    typeof opts.ghRunner !== 'function'
    && ghAuthTokenCache.key === key
    && ghAuthTokenCache.checkedAt > 0
    && (nowMs - ghAuthTokenCache.checkedAt) >= 0
    && (nowMs - ghAuthTokenCache.checkedAt) < GH_STATUS_CACHE_TTL_MS
  ) {
    return ghAuthTokenCache.token;
  }
  const found = typeof opts.ghRunner === 'function'
    ? { found: opts.ghAvailable !== false, path: opts.ghPath || 'gh' }
    : findGhExecutable(opts);
  if (!found.found) return '';
  const tokenRes = await runGhExecAsync(['auth', 'token'], {
    ...opts,
    resolvedGhPath: found.path,
    timeoutMs: Math.min(3000, Number(opts.timeoutMs) || 2500)
  });
  const firstLine = String(tokenRes.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  const clean = tokenRes.ok ? sanitizeGithubToken(firstLine) : '';
  if (typeof opts.ghRunner !== 'function') {
    ghAuthTokenCache = { checkedAt: nowMs, key, token: clean };
  }
  return clean;
}

async function resolveLoungeReadAuth(bodyObj, opts) {
  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);

  let effectiveToken = explicitToken || oauthToken || savedPat;
  let authLogin = oauthRec?.login || '';
  let authReady = Boolean(effectiveToken);

  if (!effectiveToken && opts.skipGhAuthLookup !== true) {
    try {
      const cap = await getCommunitySubmitCapability({ ...opts, force: false });
      if (cap.ghAuthenticated) {
        authReady = true;
        if (cap.ghLogin) authLogin = cap.ghLogin;
        if (!opts.apiBaseUrl || opts.attachGhTokenOnCustomBase === true) {
          const ghTok = await readGhAuthTokenSafely(opts);
          if (ghTok) effectiveToken = ghTok;
        }
      } else if (cap.ready) {
        authReady = true;
        if (cap.connectedLogin) authLogin = cap.connectedLogin;
      }
    } catch { }
  }

  return { effectiveToken, authLogin, authReady };
}

function ingestPullsListIntoMap(pullsList, prMetaMap) {
  if (!Array.isArray(pullsList) || !(prMetaMap instanceof Map)) return;
  for (const pr of pullsList) {
    const prNum = parsePositiveIssueNumber(pr?.number);
    if (!prNum) continue;
    prMetaMap.set(prNum, {
      isPr: true,
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged_at || pr.merged),
      mergedAt: pr.merged_at || null,
      headLabel: String(pr.head?.label || pr.head?.ref || ''),
      baseRef: String(pr.base?.ref || 'main')
    });
  }
}

function buildLoungeAuthCacheFingerprint(token) {
  const clean = sanitizeGithubToken(token);
  if (!clean) return 'anon';
  return `tok_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 12)}`;
}

async function fetchCommunityLoungeIndexFeed(bodyObj, opts, authCtx) {
  let effectiveToken = authCtx.effectiveToken;
  let authLogin = authCtx.authLogin;
  let authReady = authCtx.authReady;
  let authExpiredDegraded = false;
  const authCacheFingerprint = buildLoungeAuthCacheFingerprint(effectiveToken);
  const force = bodyObj.force === true || opts.force === true;
  const fullReload = bodyObj.fullReload === true || opts.fullReload === true;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const rawState = typeof bodyObj.state === 'string' ? bodyObj.state.trim().toLowerCase() : 'all';
  const state = (rawState === 'open' || rawState === 'closed' || rawState === 'all') ? rawState : 'all';

  const rawOptPerPage = Number(opts.perPage);
  const issuesPageSize = Number.isFinite(rawOptPerPage)
    ? Math.max(10, Math.min(100, Math.floor(rawOptPerPage)))
    : COMMUNITY_INDEX_PER_PAGE;
  const maxPages = Number.isFinite(Number(opts.maxPages))
    ? Math.max(1, Math.min(COMMUNITY_INDEX_MAX_PAGES, Math.floor(Number(opts.maxPages))))
    : COMMUNITY_INDEX_MAX_PAGES;
  const pullsMaxPages = Number.isFinite(Number(opts.pullsMaxPages))
    ? Math.max(1, Math.min(COMMUNITY_PULLS_MAX_PAGES, Math.floor(Number(opts.pullsMaxPages))))
    : COMMUNITY_PULLS_MAX_PAGES;

  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
  const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
  const snapshotBaseKey = String(opts.snapshotKey || `${apiBase}|${diskCachePath || 'mem'}`);
  const snapshotKey = `${snapshotBaseKey}|${authCacheFingerprint}`;
  const baseCacheKey = String(opts.cacheKey || `index|${snapshotBaseKey}|${state}`);
  const cacheKey = `${baseCacheKey}|${authCacheFingerprint}`;

  const cached = loungeFeedCache.get(cacheKey) || null;
  if (
    !force
    && !fullReload
    && cached
    && (nowMs - cached.fetchedAt) >= 0
    && (nowMs - cached.fetchedAt) < COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS
  ) {
    return {
      ...cached.payload,
      fromCache: true,
      authReady,
      authLogin
    };
  }

  const makeApiHeaders = (etagValue = '') => {
    const h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (effectiveToken) h.Authorization = `Bearer ${effectiveToken}`;
    if (!fullReload && etagValue) h['If-None-Match'] = etagValue;
    return h;
  };

  const getRepoApiBase = () => resolveRepoApiBase(apiBase);

  let persistedBaseline = hubFullSnapshotCache.get(snapshotKey) || null;
  if (persistedBaseline && persistedBaseline.authCacheFingerprint && persistedBaseline.authCacheFingerprint !== authCacheFingerprint) {
    persistedBaseline = null;
  }
  if (!persistedBaseline && diskCachePath) {
    const diskSnap = readHubThreadsDiskSnapshot(diskCachePath, authCacheFingerprint);
    if (diskSnap && diskSnap.authCacheFingerprint === authCacheFingerprint) {
      persistedBaseline = diskSnap;
      hubFullSnapshotCache.set(snapshotKey, diskSnap);
    }
  }
  const baseline = fullReload ? null : persistedBaseline;

  const buildErrorReturn = (issuesRes) => {
    const errInfo = classifyGithubApiError(issuesRes, effectiveToken);
    const errorCategory = authExpiredDegraded
      ? (errInfo.errorCategory || 'auth_expired')
      : errInfo.errorCategory;
    const rateLimit = issuesRes?.rateLimit || errInfo.rateLimit || parseGithubRateLimitHeaders({});

    const fallbackSnap = persistedBaseline && persistedBaseline.threadsMap instanceof Map && persistedBaseline.threadsMap.size > 0
      ? persistedBaseline
      : null;
    if (fallbackSnap) {
      const summary = buildIndexSummaryFromSnapshot(fallbackSnap.threadsMap, fallbackSnap.recentComments, state);
      const cachedAtMs = Number(fallbackSnap.lastSyncedAt) || Number(cached?.fetchedAt) || 0;
      return {
        ok: false,
        mode: 'index',
        repo: COMMUNITY_REPO_FULL,
        status: issuesRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        etag: fallbackSnap.issuesEtag || '',
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs,
        syncedAt: cachedAtMs,
        loungeIssue: summary.loungeIssue,
        stats: summary.stats,
        totalThreadsCount: summary.totalThreadsCount,
        totalIssuesCount: summary.totalIssuesCount,
        totalPrsCount: summary.totalPrsCount,
        openIssuesCount: summary.openIssuesCount,
        openPrsCount: summary.openPrsCount,
        closedTotalCount: summary.closedTotalCount,
        totalComments: summary.totalComments,
        threads: summary.threads,
        recentComments: summary.recentComments,
        comments: summary.recentComments
      };
    }

    if (cached && cached.payload && Array.isArray(cached.payload.threads) && cached.payload.threads.length > 0) {
      const cachedAtMs = Number(cached.payload.syncedAt || cached.fetchedAt) || 0;
      return {
        ...cached.payload,
        ok: false,
        status: issuesRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs
      };
    }

    return {
      ok: false,
      mode: 'index',
      repo: COMMUNITY_REPO_FULL,
      status: issuesRes?.status || 0,
      reason: errInfo.reason,
      errorCategory,
      rateLimit,
      etag: issuesRes?.etag || '',
      message: errInfo.message,
      authReady,
      authLogin,
      ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
      cachedFallback: false,
      cachedAtMs: 0,
      loungeIssue: null,
      stats: {
        totalThreadsCount: 0,
        totalIssuesCount: 0,
        totalPrsCount: 0,
        openIssuesCount: 0,
        openPrsCount: 0,
        closedTotalCount: 0,
        totalComments: 0
      },
      totalThreadsCount: 0,
      totalIssuesCount: 0,
      totalPrsCount: 0,
      openIssuesCount: 0,
      openPrsCount: 0,
      closedTotalCount: 0,
      totalComments: 0,
      threads: [],
      recentComments: [],
      comments: []
    };
  };

  let threadsMap;
  let prMetaMap;
  let recentCommentsRes;
  let syncMode = 'full';
  let syncedPagesCount = 1;
  let latestRateLimit = parseGithubRateLimitHeaders({});
  let nextIssuesEtag = baseline?.issuesEtag || '';
  let nextIssuesEtagUrl = baseline?.issuesEtagUrl || '';
  let nextPullsEtag = baseline?.pullsEtag || '';
  let nextPullsEtagUrl = baseline?.pullsEtagUrl || '';
  let nextRecentEtag = baseline?.recentCommentsEtag || '';
  let allNotModified = false;

  const pickRateLimit = (resObj) => {
    if (resObj && resObj.rateLimit && (resObj.rateLimit.limit !== null || resObj.rateLimit.remaining !== null || resObj.rateLimit.resetEpochSec !== null)) {
      latestRateLimit = resObj.rateLimit;
    }
  };

  if (baseline && baseline.threadsMap instanceof Map && baseline.threadsMap.size > 0 && baseline.lastFullSyncIso) {
    syncMode = 'incremental';
    const sinceParam = encodeURIComponent(baseline.lastFullSyncIso);
    const runIncrementalTriplet = async (disableEtag = false) => {
      const repoApiBase = getRepoApiBase();
      const incIssuesUrl1 = `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&since=${sinceParam}&page=1`;
      const incPullsUrl = `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${COMMUNITY_INCREMENTAL_PULLS_PER_PAGE}&page=1`;
      const recentCommentsUrl = `${repoApiBase}/issues/comments?sort=created&direction=desc&per_page=${COMMUNITY_RECENT_COMMENTS_PER_PAGE}`;

      const reuseIssuesEtag = (!disableEtag && !force && baseline.issuesEtag && baseline.issuesEtagUrl === incIssuesUrl1) ? baseline.issuesEtag : '';
      const reusePullsEtag = (!disableEtag && !force && baseline.pullsEtag && baseline.pullsEtagUrl === incPullsUrl) ? baseline.pullsEtag : '';
      const reuseRecentEtag = (!disableEtag && !force && baseline.recentCommentsEtag) ? baseline.recentCommentsEtag : '';

      const [r1, r2, r3] = await Promise.all([
        requestGithubJsonAsync({ url: incIssuesUrl1, method: 'GET', headers: makeApiHeaders(reuseIssuesEtag), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: incPullsUrl, method: 'GET', headers: makeApiHeaders(reusePullsEtag), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: recentCommentsUrl, method: 'GET', headers: makeApiHeaders(reuseRecentEtag), tokenToMask: effectiveToken }, opts)
      ]);
      return { incIssuesUrl1, incPullsUrl, incIssuesRes1: r1, incPullsRes: r2, recRes: r3 };
    };

    let incBatch = await runIncrementalTriplet(false);
    if (
      effectiveToken
      && (
        incBatch.incIssuesRes1.status === 401
        || incBatch.incIssuesRes1.errorCategory === 'auth_expired'
        || incBatch.incPullsRes?.status === 401
        || incBatch.incPullsRes?.errorCategory === 'auth_expired'
        || incBatch.recRes?.status === 401
        || incBatch.recRes?.errorCategory === 'auth_expired'
      )
    ) {
      effectiveToken = '';
      authReady = false;
      authLogin = '';
      authExpiredDegraded = true;
      incBatch = await runIncrementalTriplet(true);
    }

    const { incIssuesUrl1, incPullsUrl, incIssuesRes1, incPullsRes, recRes } = incBatch;
    recentCommentsRes = recRes;
    pickRateLimit(incPullsRes);
    pickRateLimit(recRes);
    pickRateLimit(incIssuesRes1);

    if (!incIssuesRes1.ok || (!incIssuesRes1.notModified && !Array.isArray(incIssuesRes1.data))) {
      return buildErrorReturn(incIssuesRes1);
    }

    if (incIssuesRes1.etag) {
      nextIssuesEtag = incIssuesRes1.etag;
      nextIssuesEtagUrl = incIssuesRes1.finalUrl || incIssuesUrl1;
    }
    if (incPullsRes?.etag) {
      nextPullsEtag = incPullsRes.etag;
      nextPullsEtagUrl = incPullsRes.finalUrl || incPullsUrl;
    }
    if (recRes?.etag) {
      nextRecentEtag = recRes.etag;
    }

    threadsMap = new Map(baseline.threadsMap);
    prMetaMap = new Map(baseline.prMetaMap instanceof Map ? baseline.prMetaMap : []);

    const issues304 = Boolean(incIssuesRes1.notModified || incIssuesRes1.status === 304);
    const pulls304 = Boolean(incPullsRes && (incPullsRes.notModified || incPullsRes.status === 304));
    const recent304 = Boolean(recRes && (recRes.notModified || recRes.status === 304));
    allNotModified = issues304 && (!incPullsRes || pulls304) && (!recRes || recent304);

    if (!issues304 && Array.isArray(incIssuesRes1.data)) {
      const updatedIssueItems = incIssuesRes1.data.slice();
      if (incIssuesRes1.data.length >= issuesPageSize) {
        const repoApiBase = getRepoApiBase();
        const linkLastInc = parseGithubLinkLastPage(incIssuesRes1.link);
        const maxIncPage = linkLastInc
          ? Math.min(COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES, linkLastInc)
          : COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES;
        if (maxIncPage >= 2) {
          const extraPages = [];
          for (let p = 2; p <= maxIncPage; p += 1) extraPages.push(p);
          const extraResList = await runPagedConcurrentFetch(
            extraPages,
            (p) => requestGithubJsonAsync({
              url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&since=${sinceParam}&page=${p}`,
              method: 'GET',
              headers: makeApiHeaders(''),
              tokenToMask: effectiveToken
            }, opts),
            COMMUNITY_INDEX_PAGE_CONCURRENCY
          );
          for (const { res } of extraResList) {
            pickRateLimit(res);
            if (res.ok && Array.isArray(res.data)) {
              syncedPagesCount += 1;
              updatedIssueItems.push(...res.data);
              if (res.data.length < issuesPageSize) break;
            }
          }
        }
      }

      if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
        ingestPullsListIntoMap(incPullsRes.data, prMetaMap);
      }

      for (const rawItem of updatedIssueItems) {
        const num = parsePositiveIssueNumber(rawItem?.number);
        if (!num) continue;
        const existing = threadsMap.get(num) || null;
        const prMeta = prMetaMap.get(num) || (existing?.kind === 'pr' ? {
          isPr: true,
          draft: existing.draft,
          merged: existing.merged,
          mergedAt: existing.mergedAt || null,
          headLabel: existing.headLabel || '',
          baseRef: existing.baseRef || 'main'
        } : null);
        const norm = normalizeLoungeThreadRecord(rawItem, prMeta);
        if (norm) threadsMap.set(num, norm);
      }
    } else if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
      ingestPullsListIntoMap(incPullsRes.data, prMetaMap);
    }

    if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
      for (const pr of incPullsRes.data) {
        const prNum = parsePositiveIssueNumber(pr?.number);
        if (!prNum || !threadsMap.has(prNum)) continue;
        const cur = threadsMap.get(prNum);
        const meta = prMetaMap.get(prNum);
        if (cur && meta) {
          const merged = Boolean(meta.merged || cur.merged);
          const draft = !merged && Boolean(meta.draft);
          const rawSt = merged ? 'closed' : cur.rawState;
          const nextState = merged ? 'merged' : (draft ? 'draft' : rawSt);
          threadsMap.set(prNum, {
            ...cur,
            kind: 'pr',
            merged,
            mergedAt: meta.mergedAt || cur.mergedAt || null,
            draft,
            rawState: rawSt,
            state: nextState,
            headLabel: meta.headLabel || cur.headLabel || '',
            baseRef: meta.baseRef || cur.baseRef || 'main'
          });
        }
      }
    }
  } else {
    syncMode = 'full';
    const pullsPageSize = Math.min(COMMUNITY_PULLS_PER_PAGE, issuesPageSize === COMMUNITY_INDEX_PER_PAGE ? COMMUNITY_PULLS_PER_PAGE : issuesPageSize);

    const runFullTriplet = async () => {
      const repoApiBase = getRepoApiBase();
      const issuesUrl1 = `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=1`;
      const pullsUrl1 = `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=1`;
      const recentCommentsUrl = `${repoApiBase}/issues/comments?sort=created&direction=desc&per_page=${COMMUNITY_RECENT_COMMENTS_PER_PAGE}`;

      const [r1, r2, r3] = await Promise.all([
        requestGithubJsonAsync({ url: issuesUrl1, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: pullsUrl1, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: recentCommentsUrl, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts)
      ]);
      return { issuesUrl1, pullsUrl1, issuesRes1: r1, pullsRes1: r2, recRes: r3 };
    };

    let fullBatch = await runFullTriplet();
    if (
      effectiveToken
      && (
        fullBatch.issuesRes1.status === 401
        || fullBatch.issuesRes1.errorCategory === 'auth_expired'
        || fullBatch.pullsRes1?.status === 401
        || fullBatch.pullsRes1?.errorCategory === 'auth_expired'
        || fullBatch.recRes?.status === 401
        || fullBatch.recRes?.errorCategory === 'auth_expired'
      )
    ) {
      effectiveToken = '';
      authReady = false;
      authLogin = '';
      authExpiredDegraded = true;
      fullBatch = await runFullTriplet();
    }

    const { issuesUrl1, pullsUrl1, issuesRes1, pullsRes1, recRes } = fullBatch;
    recentCommentsRes = recRes;
    pickRateLimit(pullsRes1);
    pickRateLimit(recRes);
    pickRateLimit(issuesRes1);

    if (!issuesRes1.ok || !Array.isArray(issuesRes1.data)) {
      return buildErrorReturn(issuesRes1);
    }

    if (issuesRes1.etag) {
      nextIssuesEtag = issuesRes1.etag;
      nextIssuesEtagUrl = issuesRes1.finalUrl || issuesUrl1;
    }
    if (pullsRes1?.etag) {
      nextPullsEtag = pullsRes1.etag;
      nextPullsEtagUrl = pullsRes1.finalUrl || pullsUrl1;
    }
    if (recRes?.etag) {
      nextRecentEtag = recRes.etag;
    }

    const rawIssueItems = issuesRes1.data.slice();
    const issuesLastPage = parseGithubLinkLastPage(issuesRes1.link);
    const repoApiBase = getRepoApiBase();

    if (issuesLastPage && issuesLastPage >= 2) {
      const targetLast = Math.min(maxPages, issuesLastPage);
      const pagesToFetch = [];
      for (let p = 2; p <= targetLast; p += 1) pagesToFetch.push(p);
      const batchRes = await runPagedConcurrentFetch(
        pagesToFetch,
        (p) => requestGithubJsonAsync({
          url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=${p}`,
          method: 'GET',
          headers: makeApiHeaders(''),
          tokenToMask: effectiveToken
        }, opts),
        COMMUNITY_INDEX_PAGE_CONCURRENCY
      );
      for (const { res } of batchRes) {
        pickRateLimit(res);
        if (res.ok && Array.isArray(res.data)) {
          syncedPagesCount += 1;
          rawIssueItems.push(...res.data);
        }
      }
    } else if (!issuesLastPage && issuesRes1.data.length >= issuesPageSize && maxPages >= 2) {
      let nextPage = 2;
      while (nextPage <= maxPages) {
        const batch = [];
        for (let k = 0; k < COMMUNITY_INDEX_PAGE_CONCURRENCY && nextPage <= maxPages; k += 1) {
          batch.push(nextPage);
          nextPage += 1;
        }
        const batchRes = await Promise.all(
          batch.map(async (p) => ({
            page: p,
            res: await requestGithubJsonAsync({
              url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=${p}`,
              method: 'GET',
              headers: makeApiHeaders(''),
              tokenToMask: effectiveToken
            }, opts)
          }))
        );
        let reachedEnd = false;
        for (const { res } of batchRes) {
          pickRateLimit(res);
          if (!res.ok || !Array.isArray(res.data)) {
            reachedEnd = true;
            break;
          }
          if (res.data.length > 0) {
            syncedPagesCount += 1;
            rawIssueItems.push(...res.data);
          }
          if (res.data.length < issuesPageSize) {
            reachedEnd = true;
            break;
          }
        }
        if (reachedEnd) break;
      }
    }

    prMetaMap = new Map();
    if (pullsRes1 && pullsRes1.ok && Array.isArray(pullsRes1.data)) {
      ingestPullsListIntoMap(pullsRes1.data, prMetaMap);
      const pullsLastPage = parseGithubLinkLastPage(pullsRes1.link);
      const discoveredPrCount = rawIssueItems.reduce((acc, it) => acc + (it?.pull_request ? 1 : 0), 0);
      const expectedPrPagesByCount = discoveredPrCount > 0 ? Math.ceil(discoveredPrCount / pullsPageSize) : 1;

      if (pullsLastPage && pullsLastPage >= 2) {
        const targetPullLast = Math.min(pullsMaxPages, pullsLastPage);
        const pullPages = [];
        for (let p = 2; p <= targetPullLast; p += 1) pullPages.push(p);
        const pullBatchRes = await runPagedConcurrentFetch(
          pullPages,
          (p) => requestGithubJsonAsync({
            url: `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=${p}`,
            method: 'GET',
            headers: makeApiHeaders(''),
            tokenToMask: effectiveToken
          }, opts),
          COMMUNITY_INDEX_PAGE_CONCURRENCY
        );
        for (const { res } of pullBatchRes) {
          if (res.ok && Array.isArray(res.data)) {
            ingestPullsListIntoMap(res.data, prMetaMap);
          }
        }
      } else if (!pullsLastPage && pullsRes1.data.length >= pullsPageSize && pullsMaxPages >= 2) {
        const probeLimit = Math.min(pullsMaxPages, Math.max(expectedPrPagesByCount, 5));
        let nextPullPage = 2;
        while (nextPullPage <= probeLimit) {
          const batch = [];
          for (let k = 0; k < COMMUNITY_INDEX_PAGE_CONCURRENCY && nextPullPage <= probeLimit; k += 1) {
            batch.push(nextPullPage);
            nextPullPage += 1;
          }
          const pullBatchRes = await Promise.all(
            batch.map(async (p) => ({
              page: p,
              res: await requestGithubJsonAsync({
                url: `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=${p}`,
                method: 'GET',
                headers: makeApiHeaders(''),
                tokenToMask: effectiveToken
              }, opts)
            }))
          );
          let reachedPullEnd = false;
          for (const { res } of pullBatchRes) {
            if (!res.ok || !Array.isArray(res.data)) {
              reachedPullEnd = true;
              break;
            }
            ingestPullsListIntoMap(res.data, prMetaMap);
            if (res.data.length < pullsPageSize) {
              reachedPullEnd = true;
              break;
            }
          }
          if (reachedPullEnd) break;
        }
      }
    }

    threadsMap = new Map();
    for (const rawItem of rawIssueItems) {
      const num = parsePositiveIssueNumber(rawItem?.number);
      if (!num || threadsMap.has(num)) continue;
      const prMeta = prMetaMap.get(num) || null;
      const norm = normalizeLoungeThreadRecord(rawItem, prMeta);
      if (norm) threadsMap.set(num, norm);
    }
  }

  const createdBucket = recentCreatedThreadsCache.get(apiBase);
  if (createdBucket && createdBucket.size > 0) {
    for (const [createdNum, entry] of Array.from(createdBucket.entries())) {
      if (!entry || entry.expiresAt <= nowMs) {
        createdBucket.delete(createdNum);
        continue;
      }
      if (!threadsMap.has(createdNum)) {
        threadsMap.set(createdNum, entry.thread);
        if (entry.prMeta) prMetaMap.set(createdNum, entry.prMeta);
      } else {
        entry.thread = threadsMap.get(createdNum);
      }
    }
    if (createdBucket.size === 0) recentCreatedThreadsCache.delete(apiBase);
  }

  if (!threadsMap.has(COMMUNITY_LOUNGE_ISSUE_NUMBER)) {
    try {
      const pinnedRes = await requestGithubJsonAsync({
        url: `${getRepoApiBase()}/issues/${COMMUNITY_LOUNGE_ISSUE_NUMBER}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts);
      pickRateLimit(pinnedRes);
      if (pinnedRes.ok && pinnedRes.data && parsePositiveIssueNumber(pinnedRes.data.number) === COMMUNITY_LOUNGE_ISSUE_NUMBER) {
        const normPinned = normalizeLoungeThreadRecord(pinnedRes.data, prMetaMap.get(COMMUNITY_LOUNGE_ISSUE_NUMBER) || null);
        if (normPinned) threadsMap.set(COMMUNITY_LOUNGE_ISSUE_NUMBER, normPinned);
      }
    } catch { }
  }

  let recentComments = [];
  if (recentCommentsRes && recentCommentsRes.notModified && Array.isArray(baseline?.recentComments)) {
    recentComments = baseline.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  } else if (recentCommentsRes && recentCommentsRes.ok && Array.isArray(recentCommentsRes.data)) {
    const recentMap = new Map();
    for (const rawComment of recentCommentsRes.data) {
      const norm = normalizeLoungeCommentRecord(rawComment);
      if (norm && !recentMap.has(norm.commentId)) {
        recentMap.set(norm.commentId, norm);
      }
    }
    recentComments = Array.from(recentMap.values())
      .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
      .slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  } else if (Array.isArray(baseline?.recentComments) && baseline.recentComments.length > 0) {
    recentComments = baseline.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  }

  const lastFullSyncIso = computeSafeSinceIso(threadsMap, nowMs);
  const nextSnapshot = {
    version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
    repo: COMMUNITY_REPO_FULL,
    authCacheFingerprint,
    lastFullSyncIso,
    lastSyncedAt: nowMs,
    issuesEtag: nextIssuesEtag,
    issuesEtagUrl: nextIssuesEtagUrl,
    pullsEtag: nextPullsEtag,
    pullsEtagUrl: nextPullsEtagUrl,
    recentCommentsEtag: nextRecentEtag,
    recentComments,
    threadsMap,
    prMetaMap
  };
  if (!authExpiredDegraded) {
    hubFullSnapshotCache.set(snapshotKey, nextSnapshot);
    if (diskCachePath) {
      writeHubThreadsDiskSnapshot(diskCachePath, nextSnapshot);
    }
  }

  const summary = buildIndexSummaryFromSnapshot(threadsMap, recentComments, state);

  const resultPayload = {
    ok: true,
    mode: 'index',
    repo: COMMUNITY_REPO_FULL,
    status: allNotModified ? 304 : 200,
    notModified: allNotModified,
    etag: nextIssuesEtag,
    rateLimit: latestRateLimit,
    errorCategory: authExpiredDegraded ? 'auth_expired' : null,
    syncedAt: nowMs,
    fromCache: allNotModified,
    cachedFallback: false,
    syncMode,
    syncedPagesCount,
    lastFullSyncIso,
    authReady,
    authLogin,
    ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
    loungeIssue: summary.loungeIssue,
    stats: summary.stats,
    totalThreadsCount: summary.totalThreadsCount,
    totalIssuesCount: summary.totalIssuesCount,
    totalPrsCount: summary.totalPrsCount,
    openIssuesCount: summary.openIssuesCount,
    openPrsCount: summary.openPrsCount,
    closedTotalCount: summary.closedTotalCount,
    totalComments: summary.totalComments,
    threads: summary.threads,
    recentComments: summary.recentComments,
    comments: summary.recentComments
  };

  if (!authExpiredDegraded) {
    loungeFeedCache.set(cacheKey, {
      mode: 'index',
      fetchedAt: nowMs,
      payload: resultPayload
    });
  }

  return resultPayload;
}

async function fetchCommunityLoungeThreadFeed(bodyObj, opts, authCtx) {
  let effectiveToken = authCtx.effectiveToken;
  let authLogin = authCtx.authLogin;
  let authReady = authCtx.authReady;
  let authExpiredDegraded = false;
  const authCacheFingerprint = buildLoungeAuthCacheFingerprint(effectiveToken);
  const num = parsePositiveIssueNumber(bodyObj.number);
  if (!num) {
    return {
      ok: false,
      mode: 'thread',
      repo: COMMUNITY_REPO_FULL,
      reason: 'invalid_number',
      message: 'Thread number must be an integer between 1 and 999999.',
      authReady,
      authLogin,
      totalComments: 0,
      thread: null,
      comments: []
    };
  }

  const force = bodyObj.force === true || opts.force === true;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const rawOptPerPage = Number(opts.perPage);
  const perPage = Number.isFinite(rawOptPerPage)
    ? Math.max(10, Math.min(100, Math.floor(rawOptPerPage)))
    : COMMUNITY_THREAD_PER_PAGE;
  const maxPages = Number.isFinite(Number(opts.maxPages))
    ? Math.max(1, Math.min(20, Math.floor(Number(opts.maxPages))))
    : COMMUNITY_THREAD_MAX_PAGES;
  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const baseCacheKey = String(opts.cacheKey || `thread|${apiBase}|${num}|${perPage}`);
  const cacheKey = `${baseCacheKey}|${authCacheFingerprint}`;

  const cached = loungeFeedCache.get(cacheKey) || null;
  if (
    !force
    && cached
    && (nowMs - cached.fetchedAt) >= 0
    && (nowMs - cached.fetchedAt) < COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS
  ) {
    return {
      ...cached.payload,
      fromCache: true,
      authReady,
      authLogin
    };
  }

  const makeApiHeaders = (etagValue = '') => {
    const h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (effectiveToken) h.Authorization = `Bearer ${effectiveToken}`;
    if (!force && etagValue) h['If-None-Match'] = etagValue;
    return h;
  };

  const fetchIssueHead = (disableEtag = false) => requestGithubJsonAsync({
    url: `${resolveRepoApiBase(apiBase)}/issues/${num}`,
    method: 'GET',
    headers: makeApiHeaders(disableEtag ? '' : (cached?.issueEtag || '')),
    tokenToMask: effectiveToken
  }, opts);

  let issueRes = await fetchIssueHead(false);
  if (effectiveToken && (issueRes.status === 401 || issueRes.errorCategory === 'auth_expired')) {
    effectiveToken = '';
    authReady = false;
    authLogin = '';
    authExpiredDegraded = true;
    issueRes = await fetchIssueHead(true);
  }

  if (!force && !authExpiredDegraded && (issueRes.notModified || issueRes.status === 304) && cached) {
    cached.fetchedAt = nowMs;
    return {
      ...cached.payload,
      status: 304,
      fromCache: true,
      notModified: true,
      etag: issueRes.etag || cached.issueEtag || '',
      rateLimit: issueRes.rateLimit || cached.payload.rateLimit || parseGithubRateLimitHeaders({}),
      errorCategory: null,
      authReady,
      authLogin
    };
  }

  const buildThreadErrorReturn = (errRes, fallbackThreadObj = null, totalHint = 0) => {
    const errInfo = classifyGithubApiError(errRes, effectiveToken);
    const errorCategory = authExpiredDegraded ? (errInfo.errorCategory || 'auth_expired') : errInfo.errorCategory;
    const rateLimit = errRes?.rateLimit || errInfo.rateLimit || parseGithubRateLimitHeaders({});
    if (cached && cached.payload && cached.payload.thread) {
      const cachedAtMs = Number(cached.payload.syncedAt || cached.fetchedAt) || 0;
      return {
        ...cached.payload,
        ok: false,
        status: errRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs
      };
    }
    let snapThread = fallbackThreadObj;
    let snapCachedAtMs = 0;
    if (!snapThread) {
      const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
      const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
      const snapshotBaseKey = String(opts.snapshotKey || `${apiBase}|${diskCachePath || 'mem'}`);
      const snapshotKey = `${snapshotBaseKey}|${authCacheFingerprint}`;
      let snap = hubFullSnapshotCache.get(snapshotKey) || null;
      if (!snap && diskCachePath) {
        snap = readHubThreadsDiskSnapshot(diskCachePath, authCacheFingerprint);
        if (snap) hubFullSnapshotCache.set(snapshotKey, snap);
      }
      if (snap && snap.threadsMap instanceof Map && snap.threadsMap.has(num)) {
        snapThread = snap.threadsMap.get(num);
        snapCachedAtMs = Number(snap.lastSyncedAt) || 0;
      }
    }
    return {
      ok: false,
      mode: 'thread',
      repo: COMMUNITY_REPO_FULL,
      number: num,
      issueNumber: num,
      issueUrl: snapThread?.htmlUrl || `${COMMUNITY_REPO_URL}/issues/${num}`,
      totalComments: Math.max(totalHint, Number(snapThread?.commentsCount) || 0),
      status: errRes?.status || 0,
      reason: errInfo.reason,
      errorCategory,
      rateLimit,
      message: errInfo.message,
      authReady,
      authLogin,
      ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
      cachedFallback: Boolean(snapThread),
      cachedAtMs: snapCachedAtMs,
      thread: snapThread,
      comments: []
    };
  };

  if (!issueRes.ok || !issueRes.data || typeof issueRes.data !== 'object') {
    return buildThreadErrorReturn(issueRes, null, 0);
  }

  const repoApiBase = resolveRepoApiBase(apiBase);
  const issueData = issueRes.data;
  const isPr = Boolean(issueData.pull_request);
  const totalCommentsHint = Math.max(0, Number(issueData.comments) || 0);
  const nextIssueEtag = issueRes.etag || cached?.issueEtag || '';
  let nextLastPageUrl = '';
  let nextLastPageEtag = '';
  const mergedMap = new Map();

  const ingestPageItems = (items, pageNum) => {
    if (!Array.isArray(items)) return;
    items.forEach((rawItem, idx) => {
      const floor = (pageNum - 1) * perPage + idx + 1;
      const norm = normalizeLoungeCommentRecord(rawItem, floor, num);
      if (norm) mergedMap.set(norm.commentId, norm);
    });
  };

  const prDetailPromise = isPr
    ? requestGithubJsonAsync({
      url: `${repoApiBase}/pulls/${num}`,
      method: 'GET',
      headers: makeApiHeaders(''),
      tokenToMask: effectiveToken
    }, opts)
    : Promise.resolve(null);

  const expectedPages = totalCommentsHint > 0
    ? Math.min(maxPages, Math.max(1, Math.ceil(totalCommentsHint / perPage)))
    : 0;

  let commentsPagesPromise = Promise.resolve([]);
  if (expectedPages === 1) {
    const page1Url = `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=1`;
    nextLastPageUrl = page1Url;
    const reuseEtag = (!authExpiredDegraded && !force && cached && cached.lastPageUrl === page1Url && cached.totalComments === totalCommentsHint)
      ? cached.lastPageEtag
      : '';
    commentsPagesPromise = requestGithubJsonAsync({
      url: page1Url,
      method: 'GET',
      headers: makeApiHeaders(reuseEtag),
      tokenToMask: effectiveToken
    }, opts).then((res) => [{ page: 1, res }]);
  } else if (expectedPages > 1) {
    const pages = [];
    for (let p = 1; p <= expectedPages; p += 1) pages.push(p);
    commentsPagesPromise = runPagedConcurrentFetch(
      pages,
      (p) => requestGithubJsonAsync({
        url: `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=${p}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts),
      COMMUNITY_THREAD_PAGE_CONCURRENCY
    );
  }

  const [prDetailRes, commentPageResults] = await Promise.all([prDetailPromise, commentsPagesPromise]);

  let prDetailMeta = null;
  if (isPr && prDetailRes && prDetailRes.ok && prDetailRes.data && typeof prDetailRes.data === 'object') {
    const pr = prDetailRes.data;
    prDetailMeta = {
      isPr: true,
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged || pr.merged_at),
      mergedAt: pr.merged_at || null,
      headLabel: String(pr.head?.label || pr.head?.ref || ''),
      baseRef: String(pr.base?.ref || 'main'),
      additions: pr.additions,
      deletions: pr.deletions,
      changedFiles: pr.changed_files,
      mergeableState: String(pr.mergeable_state || '')
    };
  }

  const thread = normalizeLoungeThreadRecord(issueData, prDetailMeta);
  let latestRateLimit = issueRes.rateLimit || parseGithubRateLimitHeaders({});

  if (expectedPages > 0 && commentPageResults.length > 0) {
    if (expectedPages === 1 && !force && (commentPageResults[0].res.notModified || commentPageResults[0].res.status === 304) && cached) {
      cached.fetchedAt = nowMs;
      cached.issueEtag = nextIssueEtag;
      return {
        ...cached.payload,
        status: 304,
        fromCache: true,
        notModified: true,
        etag: nextIssueEtag,
        rateLimit: commentPageResults[0].res.rateLimit || latestRateLimit,
        errorCategory: authExpiredDegraded ? 'auth_expired' : null,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {})
      };
    }

    const firstFailed = commentPageResults.find((entry) => !entry.res.ok || !Array.isArray(entry.res.data));
    if (firstFailed && commentPageResults.every((entry) => !entry.res.ok || !Array.isArray(entry.res.data))) {
      return buildThreadErrorReturn(firstFailed.res, thread, totalCommentsHint);
    }

    for (const { page, res } of commentPageResults) {
      if (res.rateLimit && (res.rateLimit.limit !== null || res.rateLimit.remaining !== null)) {
        latestRateLimit = res.rateLimit;
      }
      if (res.ok && Array.isArray(res.data)) {
        ingestPageItems(res.data, page);
        if (page === expectedPages) {
          nextLastPageEtag = res.etag || '';
        }
      }
    }

    let tailEntry = commentPageResults[commentPageResults.length - 1];
    let currentTailPage = expectedPages;
    while (
      tailEntry
      && tailEntry.res.ok
      && Array.isArray(tailEntry.res.data)
      && tailEntry.res.data.length >= perPage
      && parseGithubLinkHasNext(tailEntry.res.link)
      && currentTailPage < maxPages
    ) {
      currentTailPage += 1;
      const extraRes = await requestGithubJsonAsync({
        url: `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=${currentTailPage}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts);
      if (extraRes.rateLimit && (extraRes.rateLimit.limit !== null || extraRes.rateLimit.remaining !== null)) {
        latestRateLimit = extraRes.rateLimit;
      }
      if (!extraRes.ok || !Array.isArray(extraRes.data) || extraRes.data.length === 0) break;
      ingestPageItems(extraRes.data, currentTailPage);
      tailEntry = { page: currentTailPage, res: extraRes };
    }
  }

  const comments = Array.from(mergedMap.values())
    .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId))
    .map((item, idx) => ({
      ...item,
      floor: idx + 1
    }));

  const totalComments = Math.max(totalCommentsHint, comments.length);

  const resultPayload = {
    ok: true,
    mode: 'thread',
    repo: COMMUNITY_REPO_FULL,
    status: 200,
    notModified: false,
    etag: nextIssueEtag,
    rateLimit: latestRateLimit,
    errorCategory: authExpiredDegraded ? 'auth_expired' : null,
    number: num,
    issueNumber: num,
    issueUrl: thread?.htmlUrl || `${COMMUNITY_REPO_URL}/issues/${num}`,
    syncedAt: nowMs,
    fromCache: false,
    cachedFallback: false,
    authReady,
    authLogin,
    ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
    totalComments,
    thread,
    comments
  };

  if (!authExpiredDegraded) {
    loungeFeedCache.set(cacheKey, {
      mode: 'thread',
      threadNumber: num,
      fetchedAt: nowMs,
      issueEtag: nextIssueEtag,
      lastPageUrl: nextLastPageUrl,
      lastPageEtag: nextLastPageEtag,
      totalComments,
      payload: resultPayload
    });
  }

  return resultPayload;
}

async function fetchCommunityLoungeFeed(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};
  const rawMode = typeof bodyObj.mode === 'string' ? bodyObj.mode.trim().toLowerCase() : '';
  const hasNumber = bodyObj.number !== undefined && bodyObj.number !== null && String(bodyObj.number).trim() !== '';
  const mode = rawMode === 'thread'
    ? 'thread'
    : (rawMode === 'index' ? 'index' : (hasNumber ? 'thread' : 'index'));

  const authCtx = await resolveLoungeReadAuth(bodyObj, opts);
  if (mode === 'thread') {
    return await fetchCommunityLoungeThreadFeed(bodyObj, opts, authCtx);
  }
  return await fetchCommunityLoungeIndexFeed(bodyObj, opts, authCtx);
}

function parsePositiveCommentId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1) return null;
  return num;
}

async function submitCommunityLoungeReaction(bodyObj, opts) {
  const content = String(bodyObj.content || '').trim();
  if (!ALLOWED_GITHUB_REACTION_SET.has(content)) {
    return {
      ok: false,
      action: 'react',
      reason: 'invalid_reaction',
      message: `Reaction content must be one of: ${ALLOWED_GITHUB_REACTIONS.join(', ')}.`
    };
  }

  const rawTargetType = String(bodyObj.targetType || '').trim().toLowerCase();
  const parsedCommentId = parsePositiveCommentId(bodyObj.commentId);
  const parsedNumber = parsePositiveIssueNumber(bodyObj.number);

  let targetType = '';
  if (rawTargetType === 'comment') {
    targetType = 'comment';
  } else if (rawTargetType === 'issue' || rawTargetType === 'pr' || rawTargetType === 'thread') {
    targetType = 'issue';
  } else if (!rawTargetType) {
    targetType = parsedCommentId ? 'comment' : 'issue';
  } else {
    return {
      ok: false,
      action: 'react',
      reason: 'invalid_target_type',
      message: 'targetType must be "issue" or "comment".'
    };
  }

  let apiPath = '';
  let ghApiPath = '';
  if (targetType === 'comment') {
    if (!parsedCommentId) {
      return {
        ok: false,
        action: 'react',
        targetType: 'comment',
        reason: 'invalid_comment_id',
        message: 'commentId must be a positive integer.'
      };
    }
    apiPath = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/comments/${parsedCommentId}/reactions`;
    ghApiPath = `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/comments/${parsedCommentId}/reactions`;
  } else {
    if (!parsedNumber) {
      return {
        ok: false,
        action: 'react',
        targetType: 'issue',
        reason: 'invalid_number',
        message: 'Target issue/PR number must be an integer between 1 and 999999.'
      };
    }
    apiPath = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${parsedNumber}/reactions`;
    ghApiPath = `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${parsedNumber}/reactions`;
  }

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPat;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPat ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      apiPath,
      { content },
      effectiveToken,
      opts
    );
    if (apiRes.ok) {
      invalidateLoungeCachesAfterWrite(parsedNumber);
      return {
        ok: true,
        action: 'react',
        targetType,
        ...(parsedNumber ? { number: parsedNumber } : {}),
        ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
        content,
        channel: 'github-api',
        authSource,
        reactionId: Number(apiRes.data?.id) || null,
        alreadyReacted: apiRes.status === 200
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      reason: 'auth_required',
      message: 'Please connect GitHub via one-click browser auth or gh CLI before reacting.'
    };
  }

  const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
  const args = [
    'api',
    '-X',
    'POST',
    '-H',
    'Accept: application/vnd.github+json',
    ghApiPath,
    '-f',
    `content=${content}`
  ];
  const execRes = await runGhExecAsync(args, {
    ...opts,
    resolvedGhPath: foundGh.path || undefined,
    timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
  });
  if (!execRes.ok) {
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      channel: 'gh-cli',
      reason: 'gh_react_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'Failed to add reaction via gh CLI')
    };
  }

  let reactionData = null;
  try {
    reactionData = JSON.parse(String(execRes.stdout || '').trim());
  } catch {
    reactionData = null;
  }
  invalidateLoungeCachesAfterWrite(parsedNumber);
  return {
    ok: true,
    action: 'react',
    targetType,
    ...(parsedNumber ? { number: parsedNumber } : {}),
    ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
    content,
    channel: 'gh-cli',
    reactionId: Number(reactionData?.id) || null
  };
}

async function submitCommunityLoungeComment(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  if (String(bodyObj.action || '').trim().toLowerCase() === 'react') {
    return await submitCommunityLoungeReaction(bodyObj, opts);
  }

  const hasExplicitNumber = bodyObj.number !== undefined && bodyObj.number !== null && String(bodyObj.number).trim() !== '';
  const targetNumber = hasExplicitNumber
    ? parsePositiveIssueNumber(bodyObj.number)
    : COMMUNITY_LOUNGE_ISSUE_NUMBER;
  if (!targetNumber) {
    return {
      ok: false,
      reason: 'invalid_number',
      message: 'Target issue/PR number must be an integer between 1 and 999999.'
    };
  }

  const rawBody = String(bodyObj.body == null ? '' : bodyObj.body).trim();
  if (!rawBody) {
    return {
      ok: false,
      reason: 'invalid_body',
      message: 'Comment body cannot be empty.'
    };
  }
  if (rawBody.length > COMMUNITY_LOUNGE_COMMENT_MAX_LEN) {
    return {
      ok: false,
      reason: 'body_too_long',
      message: `Comment body must be ${COMMUNITY_LOUNGE_COMMENT_MAX_LEN} characters or fewer.`
    };
  }
  if (SENSITIVE_LEAK_RE.test(rawBody)) {
    return {
      ok: false,
      reason: 'sensitive',
      message: 'Blocked potential local private path or secret token.'
    };
  }

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPat;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPat ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${targetNumber}/comments`,
      { body: rawBody },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.id) {
      invalidateLoungeCachesAfterWrite(targetNumber);
      const normalized = normalizeLoungeCommentRecord(apiRes.data, null, targetNumber);
      if (normalized) {
        normalized.threadNumber = targetNumber;
      }
      return {
        ok: true,
        number: targetNumber,
        channel: 'github-api',
        authSource,
        comment: normalized
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      number: targetNumber,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      number: targetNumber,
      reason: 'auth_required',
      message: 'Please connect GitHub via one-click browser auth or gh CLI before posting directly.'
    };
  }

  const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
  const useJsonInput = shouldUseGhApiJsonInput(rawBody, opts);
  let tmpJsonPath = null;
  let execRes;
  try {
    const args = useJsonInput
      ? (() => {
        tmpJsonPath = createTempJsonFile('acv-gh-comment', { body: rawBody }, opts);
        return [
          'api',
          '-X',
          'POST',
          `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${targetNumber}/comments`,
          '--input',
          tmpJsonPath
        ];
      })()
      : [
        'api',
        `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${targetNumber}/comments`,
        '-f',
        `body=${rawBody}`
      ];
    execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
  } catch (err) {
    return {
      ok: false,
      number: targetNumber,
      channel: 'gh-cli',
      reason: 'gh_comment_failed',
      message: redactErrorMessage(err?.message || 'Failed to post comment via gh CLI')
    };
  } finally {
    removeFileQuietly(tmpJsonPath);
  }
  if (!execRes.ok) {
    return {
      ok: false,
      number: targetNumber,
      channel: 'gh-cli',
      reason: 'gh_comment_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'Failed to post comment via gh CLI')
    };
  }

  let createdData = null;
  try {
    createdData = JSON.parse(String(execRes.stdout || '').trim());
  } catch {
    createdData = null;
  }
  invalidateLoungeCachesAfterWrite(targetNumber);
  const normalized = normalizeLoungeCommentRecord(createdData, null, targetNumber);
  if (normalized) {
    normalized.threadNumber = targetNumber;
    return {
      ok: true,
      number: targetNumber,
      channel: 'gh-cli',
      comment: normalized
    };
  }
  return {
    ok: false,
    number: targetNumber,
    channel: 'gh-cli',
    reason: 'gh_parse_comment_failed',
    message: 'Comment may have been created, but response JSON could not be parsed.'
  };
}

function detectCommunityImageBinaryFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 3) return null;
  if (
    buf.length >= 8
    && buf[0] === 0x89
    && buf[1] === 0x50
    && buf[2] === 0x4E
    && buf[3] === 0x47
    && buf[4] === 0x0D
    && buf[5] === 0x0A
    && buf[6] === 0x1A
    && buf[7] === 0x0A
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf.length >= 6) {
    const gifHeader = buf.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return { ext: 'gif', mime: 'image/gif' };
    }
  }
  if (
    buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function decodeCommunityImageInput(bodyObj) {
  let rawB64 = '';
  if (typeof bodyObj.dataBase64 === 'string' && bodyObj.dataBase64.trim()) {
    rawB64 = bodyObj.dataBase64.trim();
  } else if (typeof bodyObj.dataUrl === 'string' && bodyObj.dataUrl.trim()) {
    const rawUrl = bodyObj.dataUrl.trim();
    const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(rawUrl);
    if (!match) {
      return {
        ok: false,
        errorCode: 'unsupported_image_format',
        error: 'Only base64 PNG, JPEG, GIF, and WebP images are supported.'
      };
    }
    rawB64 = match[2];
  }
  const cleanB64 = String(rawB64 || '').replace(/\s+/g, '');
  if (!cleanB64) {
    return {
      ok: false,
      errorCode: 'unsupported_image_format',
      error: 'Image payload cannot be empty.'
    };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanB64) || cleanB64.length % 4 === 1) {
    return {
      ok: false,
      errorCode: 'unsupported_image_format',
      error: 'Invalid base64 image payload.'
    };
  }
  const paddingLen = cleanB64.endsWith('==') ? 2 : (cleanB64.endsWith('=') ? 1 : 0);
  const estimatedBytes = Math.floor((cleanB64.length * 3) / 4) - paddingLen;
  if (estimatedBytes > COMMUNITY_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      errorCode: 'image_too_large',
      maxBytes: COMMUNITY_IMAGE_MAX_BYTES,
      error: `Image exceeds the maximum allowed size of ${COMMUNITY_IMAGE_MAX_BYTES} bytes.`
    };
  }
  const imgBuf = Buffer.from(cleanB64, 'base64');
  if (!imgBuf.length) {
    return {
      ok: false,
      errorCode: 'unsupported_image_format',
      error: 'Image payload cannot be empty.'
    };
  }
  if (imgBuf.length > COMMUNITY_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      errorCode: 'image_too_large',
      maxBytes: COMMUNITY_IMAGE_MAX_BYTES,
      error: `Image exceeds the maximum allowed size of ${COMMUNITY_IMAGE_MAX_BYTES} bytes.`
    };
  }
  const format = detectCommunityImageBinaryFormat(imgBuf);
  if (!format) {
    return {
      ok: false,
      errorCode: 'unsupported_image_format',
      error: 'Unsupported image format. Only PNG, JPEG, GIF, and WebP are allowed.'
    };
  }
  return { ok: true, buffer: imgBuf, format };
}

function sanitizeUploadedImageAltText(rawAlt, rawFileName) {
  const fromAlt = typeof rawAlt === 'string' ? rawAlt.trim() : '';
  const rawBaseName = typeof rawFileName === 'string'
    ? path.basename(rawFileName.replace(/\\/g, '/')).trim()
    : '';
  const candidate = fromAlt || rawBaseName;
  if (!candidate || SENSITIVE_LEAK_RE.test(candidate)) return 'image';
  const cleaned = candidate
    .replace(/[\r\n\t\0\[\]()<>`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'image';
}

function buildCommunityImageObjectPath(ext, nowMs = Date.now()) {
  const ts = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const dt = new Date(ts);
  const yyyy = String(dt.getUTCFullYear());
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(4).toString('hex');
  return `uploads/${yyyy}${mm}/${yyyy}${mm}${dd}-${ts}-${suffix}.${ext}`;
}

function isTrustedGithubAssetDownloadUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = String(parsed.hostname || '').toLowerCase();
    if (!host) return false;
    return host === 'raw.githubusercontent.com' || host === 'github.com' || host.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

function encodeGithubBranchPath(branchName) {
  const raw = typeof branchName === 'string' && branchName.trim() ? branchName.trim() : 'main';
  return raw
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/') || 'main';
}

function buildCommunityImageLoginCacheKey(apiBase, token) {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
  return `${apiBase}|${tokenHash}`;
}

function evictCommunityImageUploadCaches(loginCacheKey, repoCacheKey) {
  if (loginCacheKey) communityImageUserLoginCache.delete(loginCacheKey);
  if (repoCacheKey) communityImageAssetsRepoCache.delete(repoCacheKey);
}

async function resolveUploadAuthenticatedLogin(token, apiBase, preferredLogin, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const cacheKey = buildCommunityImageLoginCacheKey(apiBase, token);
  const cached = communityImageUserLoginCache.get(cacheKey);
  if (
    options.bypassCache !== true
    && cached
    && cached.login
    && STRICT_UPLOAD_LOGIN_RE.test(cached.login)
    && (nowMs - cached.cachedAt) >= 0
    && (nowMs - cached.cachedAt) < COMMUNITY_IMAGE_LOGIN_CACHE_TTL_MS
  ) {
    setBoundedCacheEntry(communityImageUserLoginCache, cacheKey, cached);
    return { ok: true, login: cached.login };
  }

  const lookupRes = await fetchGithubAuthenticatedUserLogin(token, {
    ...options,
    apiBaseUrl: apiBase,
    timeoutMs: options.timeoutMs ?? COMMUNITY_IMAGE_UPLOAD_TIMEOUT_MS
  });
  if (lookupRes.ok && lookupRes.login && STRICT_UPLOAD_LOGIN_RE.test(lookupRes.login)) {
    setBoundedCacheEntry(communityImageUserLoginCache, cacheKey, { login: lookupRes.login, cachedAt: nowMs });
    return { ok: true, login: lookupRes.login };
  }
  const cleanPreferred = typeof preferredLogin === 'string' ? preferredLogin.trim() : '';
  if (lookupRes.status === 0 && cleanPreferred && STRICT_UPLOAD_LOGIN_RE.test(cleanPreferred)) {
    return { ok: true, login: cleanPreferred };
  }
  const authFailed = lookupRes.status === 401 || lookupRes.status === 403;
  if (authFailed) {
    communityImageUserLoginCache.delete(cacheKey);
  }
  return {
    ok: false,
    errorCode: authFailed ? 'auth_required' : 'user_lookup_failed',
    requiresAuth: authFailed,
    status: lookupRes.status || 0,
    error: redactErrorMessage(lookupRes.error || 'Failed to verify authenticated GitHub user.', token)
  };
}

async function ensurePublicCommunityAssetsRepo(login, repoName, token, apiBase, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const cacheKey = `${apiBase}|${login.toLowerCase()}|${repoName.toLowerCase()}`;
  const cached = communityImageAssetsRepoCache.get(cacheKey);
  if (
    options.bypassCache !== true
    && cached
    && cached.defaultBranch
    && Number.isFinite(cached.verifiedAt)
    && (nowMs - cached.verifiedAt) >= 0
    && (nowMs - cached.verifiedAt) < COMMUNITY_IMAGE_ASSETS_REPO_CACHE_TTL_MS
  ) {
    setBoundedCacheEntry(communityImageAssetsRepoCache, cacheKey, cached);
    return { ok: true, defaultBranch: cached.defaultBranch };
  }
  if (cached && (!Number.isFinite(cached.verifiedAt) || (nowMs - cached.verifiedAt) < 0 || (nowMs - cached.verifiedAt) >= COMMUNITY_IMAGE_ASSETS_REPO_CACHE_TTL_MS)) {
    communityImageAssetsRepoCache.delete(cacheKey);
  }

  const headers = {
    'Accept': 'application/vnd.github+json',
    'Authorization': `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const timeoutMs = options.timeoutMs ?? COMMUNITY_IMAGE_UPLOAD_TIMEOUT_MS;
  const repoUrl = `${apiBase}/repos/${encodeURIComponent(login)}/${encodeURIComponent(repoName)}`;

  const getRes = await requestGithubJsonAsync({
    url: repoUrl,
    method: 'GET',
    headers,
    tokenToMask: token,
    timeoutMs
  }, options);

  if (getRes.ok && getRes.data && typeof getRes.data === 'object') {
    if (getRes.data.private === true) {
      communityImageAssetsRepoCache.delete(cacheKey);
      return {
        ok: false,
        errorCode: 'assets_repo_private',
        error: `Repository ${login}/${repoName} is private. Please make it public to host community images.`
      };
    }
    const defaultBranch = typeof getRes.data.default_branch === 'string' && getRes.data.default_branch.trim()
      ? getRes.data.default_branch.trim()
      : 'main';
    setBoundedCacheEntry(communityImageAssetsRepoCache, cacheKey, { defaultBranch, verifiedAt: nowMs });
    return { ok: true, defaultBranch };
  }

  if (getRes.status === 404) {
    const createRes = await requestGithubJsonAsync({
      url: `${apiBase}/user/repos`,
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8'
      },
      bodyObj: {
        name: repoName,
        private: false,
        auto_init: false,
        has_issues: false,
        has_projects: false,
        has_wiki: false,
        description: 'Public image attachments for Antigravity Context Viewer community discussions'
      },
      tokenToMask: token,
      timeoutMs
    }, options);

    if (createRes.ok && createRes.data && typeof createRes.data === 'object') {
      if (createRes.data.private === true) {
        communityImageAssetsRepoCache.delete(cacheKey);
        return {
          ok: false,
          errorCode: 'assets_repo_private',
          error: `Repository ${login}/${repoName} is private. Please make it public to host community images.`
        };
      }
      const defaultBranch = typeof createRes.data.default_branch === 'string' && createRes.data.default_branch.trim()
        ? createRes.data.default_branch.trim()
        : 'main';
      setBoundedCacheEntry(communityImageAssetsRepoCache, cacheKey, { defaultBranch, verifiedAt: nowMs });
      return { ok: true, defaultBranch, created: true };
    }

    if (createRes.status === 422) {
      const recheckRes = await requestGithubJsonAsync({
        url: repoUrl,
        method: 'GET',
        headers,
        tokenToMask: token,
        timeoutMs
      }, options);
      if (recheckRes.ok && recheckRes.data && typeof recheckRes.data === 'object') {
        if (recheckRes.data.private === true) {
          communityImageAssetsRepoCache.delete(cacheKey);
          return {
            ok: false,
            errorCode: 'assets_repo_private',
            error: `Repository ${login}/${repoName} is private. Please make it public to host community images.`
          };
        }
        const defaultBranch = typeof recheckRes.data.default_branch === 'string' && recheckRes.data.default_branch.trim()
          ? recheckRes.data.default_branch.trim()
          : 'main';
        setBoundedCacheEntry(communityImageAssetsRepoCache, cacheKey, { defaultBranch, verifiedAt: nowMs });
        return { ok: true, defaultBranch };
      }
    }

    const createAuthErr = createRes.status === 401 || createRes.status === 403;
    if (createAuthErr) {
      communityImageAssetsRepoCache.delete(cacheKey);
    }
    return {
      ok: false,
      errorCode: createAuthErr ? 'auth_required' : 'assets_repo_create_failed',
      requiresAuth: createAuthErr,
      status: createRes.status || 0,
      error: redactErrorMessage(createRes?.data?.message || createRes?.error || 'Failed to create public assets repository.', token)
    };
  }

  const getAuthErr = getRes.status === 401 || getRes.status === 403;
  if (getAuthErr) {
    communityImageAssetsRepoCache.delete(cacheKey);
  }
  return {
    ok: false,
    errorCode: getAuthErr ? 'auth_required' : 'assets_repo_lookup_failed',
    requiresAuth: getAuthErr,
    status: getRes.status || 0,
    error: redactErrorMessage(getRes?.data?.message || getRes?.error || 'Failed to inspect assets repository.', token)
  };
}

async function uploadCommunityImage(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const decoded = decodeCommunityImageInput(bodyObj);
  if (!decoded.ok) {
    return decoded;
  }

  const authCtx = await resolveLoungeReadAuth(bodyObj, opts);
  const effectiveToken = authCtx.effectiveToken;
  if (!effectiveToken) {
    return {
      ok: false,
      errorCode: 'auth_required',
      requiresAuth: true,
      error: 'Please connect GitHub via passwordless authorization before uploading images.'
    };
  }

  const rawRepoName = String(opts.assetsRepoName || bodyObj.assetsRepoName || COMMUNITY_IMAGE_ASSETS_REPO_DEFAULT).trim();
  const repoName = SAFE_GITHUB_REPO_NAME_RE.test(rawRepoName) ? rawRepoName : COMMUNITY_IMAGE_ASSETS_REPO_DEFAULT;
  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const timeoutMs = opts.timeoutMs ?? COMMUNITY_IMAGE_UPLOAD_TIMEOUT_MS;

  const userRes = await resolveUploadAuthenticatedLogin(effectiveToken, apiBase, authCtx.authLogin, {
    ...opts,
    timeoutMs
  });
  if (!userRes.ok) {
    return {
      ok: false,
      errorCode: userRes.errorCode || 'auth_required',
      ...(userRes.requiresAuth ? { requiresAuth: true } : {}),
      error: userRes.error || 'Failed to identify authenticated GitHub account.'
    };
  }
  const login = userRes.login;
  const loginCacheKey = buildCommunityImageLoginCacheKey(apiBase, effectiveToken);
  const repoCacheKey = `${apiBase}|${login.toLowerCase()}|${repoName.toLowerCase()}`;
  const imgBuf = decoded.buffer;
  const fmt = decoded.format;
  const cleanAlt = sanitizeUploadedImageAltText(bodyObj.altText, bodyObj.fileName);
  const conflictDelays = Array.isArray(opts.conflictRetryDelaysMs)
    ? opts.conflictRetryDelaysMs
    : COMMUNITY_IMAGE_CONFLICT_RETRY_DELAYS_MS;

  return await enqueueCommunityImageUpload(repoCacheKey, async () => {
    let repoRes = await ensurePublicCommunityAssetsRepo(login, repoName, effectiveToken, apiBase, {
      ...opts,
      timeoutMs
    });
    if (!repoRes.ok) {
      if (repoRes.requiresAuth || repoRes.status === 401 || repoRes.status === 403) {
        evictCommunityImageUploadCaches(loginCacheKey, repoCacheKey);
      }
      return {
        ok: false,
        errorCode: repoRes.errorCode || 'assets_repo_failed',
        ...(repoRes.requiresAuth ? { requiresAuth: true } : {}),
        ...(repoRes.status ? { status: repoRes.status } : {}),
        error: repoRes.error || 'Failed to prepare public assets repository.'
      };
    }

    let objectPath = buildCommunityImageObjectPath(fmt.ext, opts.nowMs);

    const performPutUpload = (targetObjectPath) => {
      const targetBranch = typeof repoRes?.defaultBranch === 'string' && repoRes.defaultBranch.trim()
        ? repoRes.defaultBranch.trim()
        : 'main';
      return requestGithubJsonAsync({
        url: `${apiBase}/repos/${encodeURIComponent(login)}/${encodeURIComponent(repoName)}/contents/${targetObjectPath}`,
        method: 'PUT',
        headers: {
          'Accept': 'application/vnd.github+json',
          'Authorization': `Bearer ${effectiveToken}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json; charset=utf-8'
        },
        bodyObj: {
          message: 'chore(community): upload discussion image',
          content: imgBuf.toString('base64'),
          branch: targetBranch
        },
        tokenToMask: effectiveToken,
        timeoutMs
      }, opts);
    };

    let putRes = await performPutUpload(objectPath);
    let reprobedRepo = false;
    let conflictAttempt = 0;

    while (!putRes.ok) {
      if ((putRes.status === 404 || putRes.status === 422) && !reprobedRepo) {
        reprobedRepo = true;
        communityImageAssetsRepoCache.delete(repoCacheKey);
        const reprobedRepoRes = await ensurePublicCommunityAssetsRepo(login, repoName, effectiveToken, apiBase, {
          ...opts,
          timeoutMs,
          bypassCache: true
        });
        if (!reprobedRepoRes.ok) {
          if (reprobedRepoRes.requiresAuth || reprobedRepoRes.status === 401 || reprobedRepoRes.status === 403) {
            evictCommunityImageUploadCaches(loginCacheKey, repoCacheKey);
          }
          return {
            ok: false,
            errorCode: reprobedRepoRes.errorCode || 'assets_repo_failed',
            ...(reprobedRepoRes.requiresAuth ? { requiresAuth: true } : {}),
            ...(reprobedRepoRes.status ? { status: reprobedRepoRes.status } : {}),
            error: reprobedRepoRes.error || 'Failed to prepare public assets repository.'
          };
        }
        repoRes = reprobedRepoRes;
        objectPath = buildCommunityImageObjectPath(fmt.ext, opts.nowMs);
        putRes = await performPutUpload(objectPath);
        continue;
      }
      if (putRes.status === 409 && conflictAttempt < conflictDelays.length) {
        const delayMs = conflictDelays[conflictAttempt];
        conflictAttempt += 1;
        await delayCommunityImageRetryAsync(delayMs);
        objectPath = buildCommunityImageObjectPath(fmt.ext, opts.nowMs);
        putRes = await performPutUpload(objectPath);
        continue;
      }
      break;
    }

    if (!putRes.ok) {
      const authErr = putRes.status === 401 || putRes.status === 403;
      if (authErr) {
        evictCommunityImageUploadCaches(loginCacheKey, repoCacheKey);
      }
      return {
        ok: false,
        errorCode: authErr ? 'auth_required' : 'upload_failed',
        ...(authErr ? { requiresAuth: true } : {}),
        status: putRes.status || 0,
        error: redactErrorMessage(putRes?.data?.message || putRes?.error || 'Failed to upload image to GitHub.', effectiveToken)
      };
    }

    const respDownloadUrl = typeof putRes.data?.content?.download_url === 'string'
      ? putRes.data.content.download_url.trim()
      : '';
    const encodedBranch = encodeGithubBranchPath(repoRes.defaultBranch);
    const encodedObjectPath = String(objectPath || '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const fallbackUrl = `https://raw.githubusercontent.com/${encodeURIComponent(login)}/${encodeURIComponent(repoName)}/${encodedBranch}/${encodedObjectPath}`;
    const finalUrl = isTrustedGithubAssetDownloadUrl(respDownloadUrl) ? respDownloadUrl : fallbackUrl;

    return {
      ok: true,
      url: finalUrl,
      markdown: `![${cleanAlt}](${finalUrl})`,
      mimeType: fmt.mime,
      sizeBytes: imgBuf.length,
      repo: `${login}/${repoName}`,
      path: objectPath
    };
  });
}

module.exports = {
  COMMUNITY_REPO_OWNER,
  COMMUNITY_REPO_KNOWN_OWNERS,
  COMMUNITY_REPO_NAME,
  COMMUNITY_REPO_FULL,
  COMMUNITY_REPO_URL,
  COMMUNITY_LOUNGE_ISSUE_NUMBER,
  COMMUNITY_LOUNGE_ISSUE_URL,
  COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS,
  COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS,
  COMMUNITY_LOUNGE_COMMENT_MAX_LEN,
  COMMUNITY_IMAGE_MAX_BYTES,
  COMMUNITY_IMAGE_ASSETS_REPO_DEFAULT,
  COMMUNITY_IMAGE_ASSETS_REPO_CACHE_TTL_MS,
  COMMUNITY_IMAGE_CACHE_MAX_ENTRIES,
  COMMUNITY_HUB_THREADS_CACHE_FILENAME,
  COMMUNITY_INDEX_PER_PAGE,
  COMMUNITY_INDEX_MAX_PAGES,
  COMMUNITY_THREAD_PER_PAGE,
  COMMUNITY_THREAD_MAX_PAGES,
  ALLOWED_GITHUB_REACTIONS,
  COMMUNITY_DEFAULT_API_BASE,
  COMMUNITY_DEFAULT_OAUTH_BASE,
  COMMUNITY_DEFAULT_OAUTH_CLIENT_ID,
  COMMUNITY_OAUTH_FILENAME,
  COMMUNITY_OAUTH_SCOPE,
  GITHUB_DEVICE_VERIFICATION_URL,
  GH_STATUS_CACHE_TTL_MS,
  GH_STATUS_TIMEOUT_MS,
  ISSUE_CATEGORY_PREFIX,
  clearCommunitySubmitCapabilityCache,
  clearCommunityLoungeFeedCache,
  invalidateLoungeCachesAfterWrite,
  clearCanonicalRepoApiCache,
  clearCommunityImageUploadCache,
  buildLoungeAuthCacheFingerprint,
  hasSensitiveLeakText,
  isKnownCommunityRepoOwner,
  extractCreatedUrl,
  shouldUseGhApiJsonInput,
  resolveRepoApiBase,
  parseGithubRateLimitHeaders,
  classifyGithubErrorCategory,
  upsertCreatedThreadIntoSnapshots,
  computeSafeSinceIso,
  sanitizeGithubToken,
  redactErrorMessage,
  normalizePlatformName,
  sanitizeRuntimeMeta,
  buildSanitizedEnvSignature,
  appendEnvSignatureIfMissing,
  formatIssueTitle,
  validatePrHeadSpec,
  validatePrBaseSpec,
  ensurePrChecklistInBody,
  parsePositiveIssueNumber,
  parsePositiveCommentId,
  parseGithubLinkLastPage,
  parseGithubLinkHasNext,
  resolveHubThreadsCachePath,
  readHubThreadsDiskSnapshot,
  writeHubThreadsDiskSnapshot,
  extractThreadNumberFromComment,
  normalizeGithubReactions,
  normalizeLoungeThreadRecord,
  normalizeLoungeCommentRecord,
  findGhExecutable,
  buildGhChildEnv,
  runGhExecAsync,
  parseGhAuthStatusLogin,
  resolveOAuthStorePath,
  readSavedOAuthRecord,
  writeSavedOAuthRecord,
  clearSavedOAuthRecord,
  getCommunitySubmitCapability,
  resolveProxyForGithubHost,
  requestGithubJsonSingleHopAsync,
  requestGithubJsonAsync,
  requestGithubApiPostAsync,
  fetchGithubAuthenticatedUserLogin,
  tryOpenBrowserDirect,
  startGhWebBrowserAuthEngine,
  startGithubBrowserAuth,
  pollGithubBrowserAuth,
  cancelGithubBrowserAuth,
  disconnectGithubBrowserAuth,
  submitCommunityIssue,
  submitCommunityPr,
  fetchCommunityLoungeFeed,
  submitCommunityLoungeComment,
  detectCommunityImageBinaryFormat,
  isTrustedGithubAssetDownloadUrl,
  encodeGithubBranchPath,
  uploadCommunityImage
};
