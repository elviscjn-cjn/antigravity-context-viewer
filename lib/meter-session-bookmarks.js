'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  safeReadJsonSync,
  safeWriteJsonSync,
  invalidateJsonReadCache,
  withFileLockSync
} = require('./meter-storage');

const BOOKMARKS_FILENAME = 'session_bookmarks_v1.json';
const BOOKMARKS_SCHEMA_VERSION = 1;
const MAX_BOOKMARKS = 2000;
const MAX_PREVIEW_CHARS = 240;
const MAX_TOMBSTONES = 500;
const MAX_INPUT_BATCH_ITEMS = MAX_BOOKMARKS * 4;
const MAX_BOOKMARK_POSITION_INDEX = 10000000;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const BOOKMARK_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PSEUDO_SESSION_ID_SET = new Set(['default', '_new', 'new', 'home', 'null', 'undefined', '.', '..']);
const PANE_SLOT_ID_RE = /^(?:main[-_:]?pane|pane[-_:]?\d+|split[-_:]?pane[-_:]?\d*)$/i;
const MAX_STORE_CACHE_ENTRIES = 16;
const MAX_BOOKMARK_PATH_SEGMENTS = 128;
const POSIX_KNOWN_SYSTEM_SYMLINK_ROOTS = new Set(['/var', '/tmp', '/etc']);
const DEFAULT_BOOKMARKS_LOCK_OPTIONS = {
  timeoutMs: 8000,
  staleMs: 30000,
  pollMs: 12
};

const normalizedStoreCache = new Map();
const inMemoryWatermarkCache = new Map();
const MAX_WATERMARK_CACHE_ENTRIES = 32;

const CLIENT_STRIPPED_BOOKMARK_RESPONSE_KEYS = new Set([
  'filePath',
  'quarantinePath',
  'failedPath',
  'lockPath',
  'stateDir',
  'storageDir',
  'dataDir',
  'dir',
  'path'
]);

function setBoundedWatermarkCache(key, patch) {
  if (!key || !patch || typeof patch !== 'object') return;
  const prev = inMemoryWatermarkCache.get(key) || { clearedAt: 0, guideSeen: false };
  const next = {
    clearedAt: patch.clearedAt !== undefined
      ? (Number.isFinite(Number(patch.clearedAt)) && Number(patch.clearedAt) > 0 ? Math.trunc(Number(patch.clearedAt)) : 0)
      : prev.clearedAt,
    guideSeen: patch.guideSeen !== undefined ? Boolean(patch.guideSeen) : prev.guideSeen
  };
  if (inMemoryWatermarkCache.has(key)) inMemoryWatermarkCache.delete(key);
  inMemoryWatermarkCache.set(key, next);
  while (inMemoryWatermarkCache.size > MAX_WATERMARK_CACHE_ENTRIES) {
    const oldest = inMemoryWatermarkCache.keys().next().value;
    if (oldest === undefined) break;
    inMemoryWatermarkCache.delete(oldest);
  }
}

function escapeRegExpBookmarkPath(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactBookmarkHostPaths(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  let out = rawText;
  const roots = [];
  for (const fn of [() => os.homedir(), () => os.tmpdir()]) {
    try {
      const val = String(fn() || '').trim().replace(/[\\/]+$/, '');
      if (val.length >= 4) {
        roots.push(val, val.replace(/\\/g, '/'), val.replace(/\//g, '\\'));
        if (/^[A-Za-z]:\\/.test(val)) roots.push(`\\\\?\\${val}`);
      }
    } catch { }
  }
  roots.sort((a, b) => b.length - a.length);
  for (const root of roots) {
    const re = new RegExp(`${escapeRegExpBookmarkPath(root)}(?:[\\\\/][^\\s'"\`<>|,\\)\\]\\};，。！？]*)?`, 'gi');
    out = out.replace(re, '[redacted-path]');
  }
  out = out.replace(/(['"`])file:\/\/[^'"`\r\n]*\1/gi, '$1[redacted-path]$1');
  out = out.replace(/file:\/\/[^\s'"`<>|,)\]\};，。！？]+/gi, '[redacted-path]');
  out = out.replace(/(['"`])\\\\[?.]\\(?:UNC\\|[A-Za-z]:[\\/])[^'"`\r\n]*\1/gi, '$1[redacted-path]$1');
  out = out.replace(/(['"`])[A-Za-z]:[\\/][^'"`\r\n]*\1/g, '$1[redacted-path]$1');
  out = out.replace(/(['"`])\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9.$_-]+(?:\\[^'"`\r\n]*)?\1/g, '$1[redacted-path]$1');
  out = out.replace(/(['"`])(?:~\/|\/[A-Za-z0-9._-]+\/)[^'"`\r\n]*\1/g, '$1[redacted-path]$1');
  out = out.replace(/\\\\[?.]\\(?:UNC\\|[A-Za-z]:[\\/])[^\s'"`<>|,)\]\};，。！？]+/gi, '[redacted-path]');
  out = out.replace(/(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s'"`<>|,)\]\};，。！？]+/g, '[redacted-path]');
  out = out.replace(/\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9.$_-]+(?:\\[^\s'"`<>|,)\]\};，。！？]*)+/g, '[redacted-path]');
  out = out.replace(/(?<![A-Za-z0-9_:/])(?:~\/|\/(?:Users|home\d*|root|var|tmp|private|etc|opt|mnt|media|Volumes|Library|System|Applications|srv|run|proc|sys|dev|usr|nix|snap|data|workspace|workspaces)\/)[^\s'"`<>|,)\]\};，。！？]*/g, '[redacted-path]');
  return out;
}

function sanitizeBookmarksResponseForClient(res, opts = {}) {
  const fallbackError = (typeof opts === 'string' && opts.trim())
    ? opts.trim()
    : (opts && typeof opts.fallbackError === 'string' && opts.fallbackError.trim()
      ? opts.fallbackError.trim()
      : 'session_bookmarks_failed');
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return { ok: false, error: fallbackError };
  }
  const out = {};
  for (const [k, v] of Object.entries(res)) {
    if (CLIENT_STRIPPED_BOOKMARK_RESPONSE_KEYS.has(k)) continue;
    if ((k === 'error' || k === 'detail' || k === 'readError') && typeof v === 'string') {
      const cleaned = redactBookmarkHostPaths(v).trim();
      out[k] = cleaned && cleaned !== '[redacted-path]' ? cleaned : fallbackError;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function normalizeCachePathKey(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function invalidateSessionBookmarksCache(filePath = null) {
  if (!filePath) {
    normalizedStoreCache.clear();
    return;
  }
  const key = normalizeCachePathKey(filePath);
  if (key) normalizedStoreCache.delete(key);
}

function setBoundedStoreCache(key, entry) {
  if (!key) return;
  if (normalizedStoreCache.has(key)) normalizedStoreCache.delete(key);
  normalizedStoreCache.set(key, entry);
  while (normalizedStoreCache.size > MAX_STORE_CACHE_ENTRIES) {
    const oldest = normalizedStoreCache.keys().next().value;
    if (oldest === undefined) break;
    normalizedStoreCache.delete(oldest);
  }
}

function cloneStoreSnapshot(store) {
  const bookmarks = Array.isArray(store?.bookmarks) ? store.bookmarks.map((b) => ({ ...b })) : [];
  const tombstones = isPlainObject(store?.tombstones) ? { ...store.tombstones } : {};
  const guideSeen = store?.guideSeen === true;
  const clearedAt = Number.isFinite(Number(store?.clearedAt)) && Number(store.clearedAt) > 0
    ? Math.trunc(Number(store.clearedAt))
    : 0;
  return {
    version: BOOKMARKS_SCHEMA_VERSION,
    updatedAt: Number.isFinite(Number(store?.updatedAt)) ? Math.trunc(Number(store.updatedAt)) : 0,
    guideSeen,
    clearedAt,
    bookmarks,
    tombstones
  };
}

function computeMinTombstoneExpireAt(tombstones) {
  if (!isPlainObject(tombstones)) return Infinity;
  let minTs = Infinity;
  for (const ts of Object.values(tombstones)) {
    const num = Number(ts);
    if (Number.isFinite(num) && num > 0 && num < minTs) {
      minTs = num;
    }
  }
  return Number.isFinite(minTs) ? minTs + TOMBSTONE_TTL_MS : Infinity;
}

function normalizeBookmarkCascadeId(raw) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  const lower = value.toLowerCase();
  if (PSEUDO_SESSION_ID_SET.has(lower) || PANE_SLOT_ID_RE.test(value)) return '';
  if (value.includes('+') || value.includes('..') || /[/?#\\\s]/.test(value)) return '';
  if (BOOKMARK_UUID_RE.test(value)) return lower;
  return value.length <= 160 ? value : '';
}

function extractCascadeIdFromBookmarkId(rawId) {
  const id = String(rawId == null ? '' : rawId).trim();
  if (!id) return '';
  const legacyMatch = id.match(/^(.+?)::(?:step|turn|head)(?::.*)?$/);
  if (legacyMatch && legacyMatch[1]) {
    return normalizeBookmarkCascadeId(legacyMatch[1]);
  }
  const stdMatch = id.match(/^(.+?):[st]-?\d+$/);
  if (stdMatch && stdMatch[1]) {
    return normalizeBookmarkCascadeId(stdMatch[1]);
  }
  return '';
}

function normalizeBookmarkIdForLookup(rawId) {
  const id = String(rawId == null ? '' : rawId).trim();
  if (!id) return '';
  const legacyStep = id.match(/^(.+?)::step:(-?\d+)$/);
  if (legacyStep) {
    const cid = normalizeBookmarkCascadeId(legacyStep[1]);
    const step = parseNonNegPositionIndex(legacyStep[2]);
    return cid && step != null ? `${cid}:s${step}` : '';
  }
  const legacyTurn = id.match(/^(.+?)::turn:(-?\d+)$/);
  if (legacyTurn) {
    const cid = normalizeBookmarkCascadeId(legacyTurn[1]);
    const turn = parseNonNegPositionIndex(legacyTurn[2]);
    return cid && turn != null ? `${cid}:t${turn}` : '';
  }
  const stdMatch = id.match(/^(.+?):([st])(-?\d+)$/);
  if (stdMatch) {
    const cid = normalizeBookmarkCascadeId(stdMatch[1]);
    const pos = parseNonNegPositionIndex(stdMatch[3]);
    return cid && pos != null ? `${cid}:${stdMatch[2]}${pos}` : '';
  }
  return '';
}

function loadAsarEngineSafe() {
  try { return require('./asar-engine'); } catch { return null; }
}

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function resolveBookmarksStateDir(options = {}) {
  if (typeof options.filePath === 'string' && options.filePath.trim()) {
    return path.dirname(path.resolve(options.filePath.trim()));
  }
  const explicit = options.stateDir || options.storageDir || options.dataDir || '';
  if (typeof explicit === 'string' && explicit.trim()) {
    return path.resolve(explicit.trim());
  }
  const env = options.env || process.env || {};
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || env.USERPROFILE || os.homedir();
  const asarEngine = loadAsarEngineSafe();
  try {
    if (asarEngine && typeof asarEngine.getStateDir === 'function') {
      return path.resolve(asarEngine.getStateDir({ env, platform, homeDir }));
    }
  } catch { }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
    return path.resolve(path.join(localAppData, 'AntigravityContextMeter'));
  }
  if (platform === 'darwin') {
    return path.resolve(path.join(homeDir, 'Library', 'Application Support', 'AntigravityContextMeter'));
  }
  return path.resolve(path.join(env.XDG_CONFIG_HOME || path.join(homeDir, '.config'), 'AntigravityContextMeter'));
}

function resolveBookmarksFilePath(options = {}) {
  if (typeof options.filePath === 'string' && options.filePath.trim()) {
    return path.resolve(options.filePath.trim());
  }
  return path.join(resolveBookmarksStateDir(options), BOOKMARKS_FILENAME);
}

function parseNonNegPositionIndex(raw) {
  if (raw == null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const trunc = Math.trunc(num);
  if (trunc < 0 || trunc > MAX_BOOKMARK_POSITION_INDEX) return null;
  return trunc;
}

function makeBookmarkId(cascadeId, stepIndex, turnIndex) {
  const cid = normalizeBookmarkCascadeId(cascadeId);
  if (!cid) return '';
  const normStep = parseNonNegPositionIndex(stepIndex);
  if (normStep != null) {
    return `${cid}:s${normStep}`;
  }
  const normTurn = parseNonNegPositionIndex(turnIndex);
  if (normTurn != null) {
    return `${cid}:t${normTurn}`;
  }
  return `${cid}:t0`;
}

function normalizeBookmark(raw, fallbackNowMs = null) {
  if (!isPlainObject(raw)) return null;
  const cascadeId = normalizeBookmarkCascadeId(raw.cascadeId || raw.sessionId || '');
  if (!cascadeId) return null;
  const stepIndex = parseNonNegPositionIndex(raw.stepIndex);
  const turnIndex = parseNonNegPositionIndex(raw.turnIndex);
  if (stepIndex == null && turnIndex == null) return null;
  const role = raw.role === 'assistant' ? 'assistant' : 'user';
  const preview = String(raw.preview || raw.text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PREVIEW_CHARS);
  const rawCreatedAt = raw.createdAt != null && Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) >= 0
    ? Math.trunc(Number(raw.createdAt))
    : (fallbackNowMs != null && Number.isFinite(Number(fallbackNowMs)) && Number(fallbackNowMs) >= 0 ? Math.trunc(Number(fallbackNowMs)) : null);
  const canonicalId = makeBookmarkId(cascadeId, stepIndex, turnIndex);
  if (!canonicalId) return null;
  return {
    id: canonicalId,
    cascadeId,
    stepIndex,
    turnIndex,
    role,
    preview,
    createdAt: rawCreatedAt
  };
}

function sortBookmarks(list) {
  return list.slice().sort((a, b) => {
    const cidCmp = String(a.cascadeId || '').localeCompare(String(b.cascadeId || ''));
    if (cidCmp !== 0) return cidCmp;
    const aStep = a.stepIndex == null ? Number.MAX_SAFE_INTEGER : a.stepIndex;
    const bStep = b.stepIndex == null ? Number.MAX_SAFE_INTEGER : b.stepIndex;
    if (aStep !== bStep) return aStep - bStep;
    const aTurn = a.turnIndex == null ? 0 : a.turnIndex;
    const bTurn = b.turnIndex == null ? 0 : b.turnIndex;
    if (aTurn !== bTurn) return aTurn - bTurn;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function pruneTombstones(rawTombstones, nowMs = Date.now()) {
  if (!isPlainObject(rawTombstones)) return {};
  const dedup = new Map();
  for (const [id, tsRaw] of Object.entries(rawTombstones)) {
    const cleanId = normalizeBookmarkIdForLookup(id);
    const ts = Number(tsRaw);
    if (!cleanId || !Number.isFinite(ts) || ts <= 0) continue;
    if (nowMs - ts > TOMBSTONE_TTL_MS) continue;
    const prev = dedup.get(cleanId) || 0;
    if (Math.trunc(ts) > prev) dedup.set(cleanId, Math.trunc(ts));
  }
  const entries = Array.from(dedup.entries());
  entries.sort((a, b) => b[1] - a[1]);
  const kept = entries.slice(0, MAX_TOMBSTONES);
  const out = {};
  for (const [id, ts] of kept) out[id] = ts;
  return out;
}

function enforceBookmarkLimit(list) {
  if (list.length <= MAX_BOOKMARKS) return sortBookmarks(list);
  const byNewest = list.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  return sortBookmarks(byNewest.slice(0, MAX_BOOKMARKS));
}

function normalizeStorePayload(parsed, nowMs = Date.now()) {
  let rawList = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (isPlainObject(parsed)) {
    if (Array.isArray(parsed.bookmarks)) {
      rawList = parsed.bookmarks;
    } else if (isPlainObject(parsed.bookmarks)) {
      rawList = Object.values(parsed.bookmarks);
    }
  }
  const seen = new Set();
  const bookmarks = [];
  const cap = Math.min(rawList.length, MAX_INPUT_BATCH_ITEMS);
  for (let i = 0; i < cap; i += 1) {
    const bm = normalizeBookmark(rawList[i]);
    if (!bm || seen.has(bm.id)) continue;
    seen.add(bm.id);
    bookmarks.push(bm);
  }
  const tombstones = pruneTombstones(isPlainObject(parsed) ? parsed.tombstones : null, nowMs);
  for (const bm of bookmarks) {
    if (Object.prototype.hasOwnProperty.call(tombstones, bm.id)) {
      const bmTs = Number(bm.createdAt) || 0;
      if (bmTs >= tombstones[bm.id]) {
        delete tombstones[bm.id];
      }
    }
  }
  const updatedAt = (isPlainObject(parsed) && Number.isFinite(Number(parsed.updatedAt)))
    ? Math.trunc(Number(parsed.updatedAt))
    : 0;
  const guideSeen = Boolean(isPlainObject(parsed) && parsed.guideSeen === true);
  const clearedAt = (isPlainObject(parsed) && Number.isFinite(Number(parsed.clearedAt)) && Number(parsed.clearedAt) > 0)
    ? Math.trunc(Number(parsed.clearedAt))
    : 0;
  return {
    version: BOOKMARKS_SCHEMA_VERSION,
    updatedAt,
    guideSeen,
    clearedAt,
    bookmarks: enforceBookmarkLimit(bookmarks),
    tombstones
  };
}

function inspectPathLstatSafe(targetPath, fsImpl = fs) {
  const lstatFn = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync : fsImpl.statSync;
  if (typeof lstatFn !== 'function') {
    const exists = Boolean(fsImpl.existsSync && fsImpl.existsSync(targetPath));
    return { exists, isFile: exists, isSymlink: false, stat: null, error: null };
  }
  try {
    const st = lstatFn.call(fsImpl, targetPath);
    const isSymlink = typeof st?.isSymbolicLink === 'function' ? Boolean(st.isSymbolicLink()) : false;
    const isFile = typeof st?.isFile === 'function' ? Boolean(st.isFile()) : false;
    return { exists: true, isFile, isSymlink, stat: st, error: null };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, isFile: false, isSymlink: false, stat: null, error: null };
    }
    return { exists: true, isFile: false, isSymlink: false, stat: null, error: err };
  }
}

let cachedTrustedStopBasesKey = '';
let cachedTrustedStopBases = null;

function splitResolvedPathSegments(resolvedPath) {
  const parsed = path.parse(resolvedPath);
  const root = parsed.root || '';
  const rest = resolvedPath.slice(root.length);
  const segments = rest.split(path.sep).filter(Boolean);
  return { root, segments };
}

function getTrustedBookmarkStopBases(fsImpl = fs) {
  let rawTmp = '';
  let rawHome = '';
  try { rawTmp = os.tmpdir() || ''; } catch { }
  try { rawHome = os.homedir() || ''; } catch { }

  const useRealFs = fsImpl === fs;
  const cacheKey = `${rawTmp}\0${rawHome}\0${useRealFs ? '1' : '0'}`;
  if (cachedTrustedStopBases && cachedTrustedStopBasesKey === cacheKey) {
    return cachedTrustedStopBases;
  }

  const candidates = [];
  const seen = new Set();
  const addBase = (rawPath) => {
    if (!rawPath || typeof rawPath !== 'string') return;
    const resolved = path.resolve(rawPath);
    const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(norm)) return;
    seen.add(norm);
    const { root, segments } = splitResolvedPathSegments(resolved);
    if (segments.length > 0) {
      candidates.push({ resolved, root, segments });
    }
  };

  for (const raw of [rawTmp, rawHome]) {
    if (!raw) continue;
    addBase(raw);
    if (useRealFs && typeof fs.realpathSync === 'function') {
      try {
        addBase(fs.realpathSync(raw));
      } catch { }
    }
  }

  candidates.sort((a, b) => b.segments.length - a.segments.length);
  cachedTrustedStopBasesKey = cacheKey;
  cachedTrustedStopBases = candidates;
  return candidates;
}

function isSegmentPrefixMatch(baseParts, targetParts) {
  if (baseParts.segments.length >= targetParts.segments.length) return false;
  const isWin = process.platform === 'win32';
  const baseRoot = isWin ? baseParts.root.toLowerCase() : baseParts.root;
  const targetRoot = isWin ? targetParts.root.toLowerCase() : targetParts.root;
  if (baseRoot !== targetRoot) return false;
  for (let i = 0; i < baseParts.segments.length; i += 1) {
    const a = isWin ? baseParts.segments[i].toLowerCase() : baseParts.segments[i];
    const b = isWin ? targetParts.segments[i].toLowerCase() : targetParts.segments[i];
    if (a !== b) return false;
  }
  return true;
}

function isPosixKnownSystemSymlinkRoot(resolvedPath) {
  return process.platform !== 'win32' && POSIX_KNOWN_SYSTEM_SYMLINK_ROOTS.has(resolvedPath);
}

function buildBookmarkPathWalkPlan(filePath, fsImpl = fs) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0')) {
    return { ok: false, symlinkBlocked: false, error: 'INVALID_BOOKMARK_PATH', code: 'EINVAL', failedPath: '' };
  }
  const resolved = path.resolve(filePath);
  const targetParts = splitResolvedPathSegments(resolved);
  if (targetParts.segments.length === 0) {
    return { ok: false, symlinkBlocked: false, error: 'INVALID_BOOKMARK_PATH', code: 'EINVAL', failedPath: resolved };
  }
  if (targetParts.segments.length > MAX_BOOKMARK_PATH_SEGMENTS) {
    return { ok: false, symlinkBlocked: false, error: 'PATH_DEPTH_EXCEEDED', code: 'ENAMETOOLONG', failedPath: resolved };
  }

  const trustedBases = getTrustedBookmarkStopBases(fsImpl);
  let matchedStopBase = null;
  for (const base of trustedBases) {
    if (isSegmentPrefixMatch(base, targetParts)) {
      matchedStopBase = base;
      break;
    }
  }

  return {
    ok: true,
    resolved,
    root: targetParts.root,
    segments: targetParts.segments,
    matchedStopBase
  };
}

function isTrustedStopBaseSafeSync(stopBase, fsImpl) {
  if (!stopBase) return false;
  if (isPosixKnownSystemSymlinkRoot(stopBase.resolved)) return true;
  try {
    if (typeof fsImpl.statSync === 'function') {
      const st = fsImpl.statSync(stopBase.resolved);
      return Boolean(st && typeof st.isDirectory === 'function' && st.isDirectory());
    }
    const lst = fsImpl.lstatSync(stopBase.resolved);
    if (!lst) return false;
    if (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) return false;
    return Boolean(typeof lst.isDirectory === 'function' && lst.isDirectory());
  } catch {
    return false;
  }
}

async function isTrustedStopBaseSafeAsync(stopBase, fsp) {
  if (!stopBase) return false;
  if (isPosixKnownSystemSymlinkRoot(stopBase.resolved)) return true;
  try {
    if (typeof fsp.stat === 'function') {
      const st = await fsp.stat(stopBase.resolved);
      return Boolean(st && typeof st.isDirectory === 'function' && st.isDirectory());
    }
    const lst = await fsp.lstat(stopBase.resolved);
    if (!lst) return false;
    if (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) return false;
    return Boolean(typeof lst.isDirectory === 'function' && lst.isDirectory());
  } catch {
    return false;
  }
}

function checkBookmarkPathSymlinkSync(filePath, fsImpl = fs, options = {}) {
  if (typeof fsImpl.lstatSync !== 'function') return { ok: true };
  const plan = buildBookmarkPathWalkPlan(filePath, fsImpl);
  if (!plan.ok) return plan;

  const { resolved, root, segments, matchedStopBase } = plan;
  const useStopBase = matchedStopBase && isTrustedStopBaseSafeSync(matchedStopBase, fsImpl);
  const startIdx = useStopBase ? matchedStopBase.segments.length : 0;

  let cur = startIdx > 0
    ? path.join(root, ...segments.slice(0, startIdx))
    : root;

  for (let i = startIdx; i < segments.length - 1; i += 1) {
    cur = path.join(cur, segments[i]);
    if (i === 0 && isPosixKnownSystemSymlinkRoot(cur)) {
      continue;
    }
    try {
      const dst = fsImpl.lstatSync(cur);
      if (dst && typeof dst.isSymbolicLink === 'function' && dst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: cur };
      }
      if (dst && typeof dst.isDirectory === 'function' && !dst.isDirectory()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_PARENT_DIR', code: 'ENOTDIR', failedPath: cur };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        break;
      }
      return { ok: false, symlinkBlocked: false, error: err?.message || 'PARENT_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: cur };
    }
  }

  let targetExists = false;
  let targetStat = null;
  try {
    const fst = fsImpl.lstatSync(resolved);
    targetExists = true;
    targetStat = fst || null;
    if (fst && typeof fst.isSymbolicLink === 'function' && fst.isSymbolicLink()) {
      return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: resolved };
    }
    if (options && options.expectFile === true && fst && typeof fst.isFile === 'function' && !fst.isFile()) {
      return { ok: false, symlinkBlocked: false, error: 'TARGET_NOT_FILE', code: 'TARGET_NOT_FILE', failedPath: resolved };
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { ok: false, symlinkBlocked: false, error: err?.message || 'TARGET_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: resolved };
    }
  }

  if (options && options.checkLockFile === true) {
    const lockPath = `${resolved}.lock`;
    try {
      const lst = fsImpl.lstatSync(lockPath);
      if (lst && typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: lockPath };
      }
      if (lst && typeof lst.isFile === 'function' && !lst.isFile()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_LOCK_FILE', code: 'INVALID_LOCK_FILE', failedPath: lockPath };
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        return { ok: false, symlinkBlocked: false, error: err?.message || 'LOCK_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: lockPath };
      }
    }
  }

  return { ok: true, targetExists, targetStat };
}

async function checkBookmarkPathSymlinkAsync(filePath, fsp = fs.promises, options = {}) {
  if (!fsp || typeof fsp.lstat !== 'function') return { ok: true };
  const fsRef = options && options.isRealFs === false ? {} : fs;
  const plan = buildBookmarkPathWalkPlan(filePath, fsRef);
  if (!plan.ok) return plan;

  const { resolved, root, segments, matchedStopBase } = plan;
  const useStopBase = matchedStopBase && await isTrustedStopBaseSafeAsync(matchedStopBase, fsp);
  const startIdx = useStopBase ? matchedStopBase.segments.length : 0;

  let cur = startIdx > 0
    ? path.join(root, ...segments.slice(0, startIdx))
    : root;

  for (let i = startIdx; i < segments.length - 1; i += 1) {
    cur = path.join(cur, segments[i]);
    if (i === 0 && isPosixKnownSystemSymlinkRoot(cur)) {
      continue;
    }
    try {
      const dst = await fsp.lstat(cur);
      if (dst && typeof dst.isSymbolicLink === 'function' && dst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: cur };
      }
      if (dst && typeof dst.isDirectory === 'function' && !dst.isDirectory()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_PARENT_DIR', code: 'ENOTDIR', failedPath: cur };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        break;
      }
      return { ok: false, symlinkBlocked: false, error: err?.message || 'PARENT_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: cur };
    }
  }

  let targetExists = false;
  let targetStat = null;
  try {
    const fst = await fsp.lstat(resolved);
    targetExists = true;
    targetStat = fst || null;
    if (fst && typeof fst.isSymbolicLink === 'function' && fst.isSymbolicLink()) {
      return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: resolved };
    }
    if (options && options.expectFile === true && fst && typeof fst.isFile === 'function' && !fst.isFile()) {
      return { ok: false, symlinkBlocked: false, error: 'TARGET_NOT_FILE', code: 'TARGET_NOT_FILE', failedPath: resolved };
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { ok: false, symlinkBlocked: false, error: err?.message || 'TARGET_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: resolved };
    }
  }

  if (options && options.checkLockFile === true) {
    const lockPath = `${resolved}.lock`;
    try {
      const lst = await fsp.lstat(lockPath);
      if (lst && typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: lockPath };
      }
      if (lst && typeof lst.isFile === 'function' && !lst.isFile()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_LOCK_FILE', code: 'INVALID_LOCK_FILE', failedPath: lockPath };
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        return { ok: false, symlinkBlocked: false, error: err?.message || 'LOCK_STAT_FAILED', code: err?.code || 'STAT_FAILED', failedPath: lockPath };
      }
    }
  }

  return { ok: true, targetExists, targetStat };
}

function emptyStorePayload() {
  return {
    version: BOOKMARKS_SCHEMA_VERSION,
    updatedAt: 0,
    guideSeen: false,
    clearedAt: 0,
    bookmarks: [],
    tombstones: {}
  };
}

function statFileSizeSafe(filePath, fsImpl = fs) {
  const info = inspectPathLstatSafe(filePath, fsImpl);
  if (info.exists && info.isFile && !info.isSymlink && info.stat) {
    return Number(info.stat.size) || 0;
  }
  return 0;
}

function readSessionBookmarksStoreSync(options = {}) {
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const filePath = resolveBookmarksFilePath(options);
  const canUseCache = fsImpl === fs && options.cache !== false;
  const cacheKey = canUseCache ? normalizeCachePathKey(filePath) : '';

  const pathCheck = checkBookmarkPathSymlinkSync(filePath, fsImpl, { expectFile: true });
  if (!pathCheck.ok) {
    invalidateSessionBookmarksCache(filePath);
    return {
      filePath,
      exists: true,
      fileBytes: 0,
      readOk: false,
      corrupted: false,
      symlinkBlocked: Boolean(pathCheck.symlinkBlocked),
      readCode: pathCheck.code || (pathCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'STAT_FAILED'),
      readError: pathCheck.error || (pathCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'STAT_FAILED'),
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }

  const targetInfo = pathCheck.targetExists !== undefined
    ? {
        exists: pathCheck.targetExists,
        isFile: pathCheck.targetExists,
        isSymlink: false,
        stat: pathCheck.targetStat || null,
        error: null
      }
    : inspectPathLstatSafe(filePath, fsImpl);
  if (targetInfo.isSymlink) {
    invalidateSessionBookmarksCache(filePath);
    return {
      filePath,
      exists: true,
      fileBytes: 0,
      readOk: false,
      corrupted: false,
      symlinkBlocked: true,
      readCode: 'SYMLINK_PATH_BLOCKED',
      readError: 'SYMLINK_PATH_BLOCKED',
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }
  if (!targetInfo.exists) {
    if (cacheKey && normalizedStoreCache.has(cacheKey)) {
      normalizedStoreCache.delete(cacheKey);
    }
    return {
      filePath,
      exists: false,
      fileBytes: 0,
      readOk: true,
      corrupted: false,
      symlinkBlocked: false,
      readCode: null,
      readError: null,
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }
  if (targetInfo.error || !targetInfo.isFile) {
    invalidateSessionBookmarksCache(filePath);
    const code = targetInfo.error?.code || 'TARGET_NOT_FILE';
    return {
      filePath,
      exists: true,
      fileBytes: 0,
      readOk: false,
      corrupted: false,
      symlinkBlocked: false,
      readCode: code,
      readError: targetInfo.error?.message || 'TARGET_NOT_FILE',
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }

  const st = targetInfo.stat;
  const rawBytes = Number(st?.size) || 0;

  if (canUseCache && cacheKey && st) {
    const cached = normalizedStoreCache.get(cacheKey);
    const sameIno = st.ino == null || cached?.ino == null || cached.ino === st.ino;
    const sameCtime = st.ctimeMs == null || cached?.ctimeMs == null || cached.ctimeMs === st.ctimeMs;
    if (
      cached
      && cached.size === rawBytes
      && cached.mtimeMs === st.mtimeMs
      && sameCtime
      && sameIno
      && nowMs <= cached.minTombstoneExpireAt
    ) {
      setBoundedStoreCache(cacheKey, cached);
      return {
        filePath,
        exists: true,
        fileBytes: rawBytes,
        readOk: true,
        corrupted: false,
        symlinkBlocked: false,
        readCode: null,
        readError: null,
        quarantinePath: null,
        fromCache: true,
        store: cloneStoreSnapshot(cached.store)
      };
    }
  }

  const readObj = safeReadJsonSync(filePath, null, {
    fs: fsImpl,
    quarantineCorrupt: options.quarantineCorrupt !== false,
    ...(options.cache === false ? { cache: false } : {})
  });
  if (!readObj || readObj.ok !== true) {
    invalidateSessionBookmarksCache(filePath);
    return {
      filePath,
      exists: true,
      fileBytes: rawBytes,
      readOk: false,
      corrupted: Boolean(readObj && readObj.corrupted),
      symlinkBlocked: false,
      readCode: (readObj && readObj.code) || (readObj && readObj.corrupted ? 'CORRUPTED_JSON' : 'READ_FAILED'),
      readError: (readObj && readObj.error) || 'BOOKMARKS_READ_FAILED',
      quarantinePath: (readObj && readObj.quarantinePath) || null,
      store: emptyStorePayload()
    };
  }

  const store = normalizeStorePayload(readObj.data, nowMs);
  if (cacheKey && store.bookmarks.length > 0 && !(store.clearedAt > 0)) {
    const prevMem = inMemoryWatermarkCache.get(cacheKey);
    if (prevMem && prevMem.clearedAt > 0) {
      setBoundedWatermarkCache(cacheKey, { clearedAt: 0 });
    }
  }
  if (cacheKey && (store.guideSeen || store.clearedAt > 0)) {
    setBoundedWatermarkCache(cacheKey, {
      ...(store.guideSeen ? { guideSeen: true } : {}),
      ...(store.clearedAt > 0 ? { clearedAt: store.clearedAt } : {})
    });
  }
  if (canUseCache && cacheKey && st) {
    setBoundedStoreCache(cacheKey, {
      size: rawBytes,
      mtimeMs: st.mtimeMs,
      ctimeMs: st.ctimeMs ?? null,
      ino: st.ino ?? null,
      minTombstoneExpireAt: computeMinTombstoneExpireAt(store.tombstones),
      store: cloneStoreSnapshot(store)
    });
  }

  return {
    filePath,
    exists: true,
    fileBytes: rawBytes,
    readOk: true,
    corrupted: false,
    symlinkBlocked: false,
    readCode: null,
    readError: null,
    quarantinePath: null,
    fromCache: Boolean(readObj.fromCache),
    store
  };
}

function buildCanonicalDiskPayloadFromClean(cleanBookmarks, cleanTombstones, updatedAt, nowMs, meta = {}) {
  const payload = {
    version: BOOKMARKS_SCHEMA_VERSION,
    updatedAt: Number.isFinite(Number(updatedAt)) && Number(updatedAt) > 0
      ? Math.trunc(Number(updatedAt))
      : Math.trunc(nowMs),
    bookmarks: cleanBookmarks
  };
  if (meta && meta.guideSeen === true) {
    payload.guideSeen = true;
  }
  if (meta && Number.isFinite(Number(meta.clearedAt)) && Number(meta.clearedAt) > 0) {
    payload.clearedAt = Math.trunc(Number(meta.clearedAt));
  }
  if (Object.keys(cleanTombstones).length > 0) {
    payload.tombstones = cleanTombstones;
  }
  return payload;
}

function buildComparableCoreCanonical(bookmarks, tombstones, meta = {}) {
  return JSON.stringify({
    version: BOOKMARKS_SCHEMA_VERSION,
    guideSeen: Boolean(meta && meta.guideSeen === true),
    clearedAt: (meta && Number.isFinite(Number(meta.clearedAt)) && Number(meta.clearedAt) > 0)
      ? Math.trunc(Number(meta.clearedAt))
      : 0,
    bookmarks: Array.isArray(bookmarks) ? bookmarks : [],
    tombstones: isPlainObject(tombstones) ? tombstones : {}
  });
}

function withBookmarksWriteLockSync(filePath, fsImpl, options, fn) {
  const preCheck = checkBookmarkPathSymlinkSync(filePath, fsImpl, {
    expectFile: true,
    checkLockFile: true
  });
  if (!preCheck.ok) {
    invalidateSessionBookmarksCache(filePath);
    return {
      ok: false,
      error: preCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : (preCheck.error || 'PATH_SAFETY_CHECK_FAILED'),
      code: preCheck.code || (preCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'PATH_SAFETY_CHECK_FAILED'),
      filePath
    };
  }
  if (fsImpl !== fs || options?.disableLock === true || typeof withFileLockSync !== 'function') {
    return fn();
  }
  const lockOpts = isPlainObject(options?.lockOptions)
    ? { ...DEFAULT_BOOKMARKS_LOCK_OPTIONS, ...options.lockOptions }
    : DEFAULT_BOOKMARKS_LOCK_OPTIONS;
  return withFileLockSync(filePath, fn, lockOpts);
}

function writeSessionBookmarksStoreSync(nextStore, options = {}) {
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const filePath = resolveBookmarksFilePath(options);
  const removeFileWhenEmpty = options.removeFileWhenEmpty === true;

  const pathCheck = checkBookmarkPathSymlinkSync(filePath, fsImpl, { expectFile: true });
  if (!pathCheck.ok) {
    invalidateSessionBookmarksCache(filePath);
    return {
      ok: false,
      error: pathCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : (pathCheck.error || 'PATH_SAFETY_CHECK_FAILED'),
      code: pathCheck.code || (pathCheck.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'PATH_SAFETY_CHECK_FAILED'),
      written: false,
      removedFile: false,
      filePath,
      fileBytes: 0,
      store: emptyStorePayload()
    };
  }

  const targetInfo = pathCheck.targetExists !== undefined
    ? {
        exists: pathCheck.targetExists,
        isFile: pathCheck.targetExists,
        isSymlink: false,
        stat: pathCheck.targetStat || null,
        error: null
      }
    : inspectPathLstatSafe(filePath, fsImpl);
  if (targetInfo.isSymlink) {
    return {
      ok: false,
      error: 'SYMLINK_PATH_BLOCKED',
      code: 'SYMLINK_PATH_BLOCKED',
      written: false,
      removedFile: false,
      filePath,
      fileBytes: 0,
      store: emptyStorePayload()
    };
  }
  if (targetInfo.exists && (targetInfo.error || !targetInfo.isFile)) {
    return {
      ok: false,
      error: targetInfo.error?.message || 'TARGET_NOT_FILE',
      code: targetInfo.error?.code || 'TARGET_NOT_FILE',
      written: false,
      removedFile: false,
      filePath,
      fileBytes: 0,
      store: emptyStorePayload()
    };
  }

  const cleanBookmarks = enforceBookmarkLimit(nextStore.bookmarks || []);
  const cleanTombstones = pruneTombstones(nextStore.tombstones || {}, nowMs);
  const cleanGuideSeen = Boolean(nextStore.guideSeen === true);
  const cleanClearedAt = Number.isFinite(Number(nextStore.clearedAt)) && Number(nextStore.clearedAt) > 0
    ? Math.trunc(Number(nextStore.clearedAt))
    : 0;
  const cleanMeta = { guideSeen: cleanGuideSeen, clearedAt: cleanClearedAt };
  const forceRemoveFile = options.forceRemoveFile === true;
  const prevExists = targetInfo.exists;

  if (
    removeFileWhenEmpty
    && cleanBookmarks.length === 0
    && Object.keys(cleanTombstones).length === 0
    && (forceRemoveFile || (!cleanGuideSeen && cleanClearedAt <= 0))
  ) {
    let removedFile = false;
    if (prevExists) {
      try {
        fsImpl.unlinkSync(filePath);
        removedFile = true;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          return {
            ok: false,
            error: err?.message || 'UNLINK_FAILED',
            code: err?.code,
            written: false,
            removedFile: false,
            filePath,
            fileBytes: statFileSizeSafe(filePath, fsImpl),
            store: emptyStorePayload()
          };
        }
      }
      if (fsImpl === fs) {
        invalidateJsonReadCache(filePath);
      }
      invalidateSessionBookmarksCache(filePath);
    }
    return {
      ok: true,
      written: removedFile,
      removedFile,
      filePath,
      fileBytes: 0,
      store: {
        version: BOOKMARKS_SCHEMA_VERSION,
        updatedAt: Math.trunc(nowMs),
        guideSeen: cleanGuideSeen,
        clearedAt: cleanClearedAt,
        bookmarks: [],
        tombstones: {}
      }
    };
  }

  const prevRead = (options.prevRead && options.prevRead.filePath === filePath)
    ? options.prevRead
    : (prevExists ? readSessionBookmarksStoreSync({ ...options, filePath, fs: fsImpl, nowMs }) : null);

  if (
    prevExists
    && prevRead
    && !prevRead.readOk
    && options.allowOverwriteUnreadable !== true
    && (!prevRead.corrupted || !prevRead.quarantinePath)
  ) {
    return {
      ok: false,
      error: prevRead.corrupted ? 'BOOKMARKS_STORE_CORRUPTED_UNQUARANTINED' : 'BOOKMARKS_STORE_READ_FAILED',
      code: prevRead.readCode || (prevRead.corrupted ? 'CORRUPTED_JSON' : 'READ_FAILED'),
      written: false,
      removedFile: false,
      filePath,
      fileBytes: prevRead.fileBytes || statFileSizeSafe(filePath, fsImpl),
      store: emptyStorePayload()
    };
  }

  if (
    prevRead
    && prevRead.exists
    && prevRead.readOk
    && buildComparableCoreCanonical(prevRead.store.bookmarks, prevRead.store.tombstones, prevRead.store)
      === buildComparableCoreCanonical(cleanBookmarks, cleanTombstones, cleanMeta)
  ) {
    return {
      ok: true,
      written: false,
      removedFile: false,
      filePath,
      fileBytes: prevRead.fileBytes,
      store: prevRead.store
    };
  }

  const payload = buildCanonicalDiskPayloadFromClean(cleanBookmarks, cleanTombstones, nowMs, nowMs, cleanMeta);
  const res = safeWriteJsonSync(filePath, payload, { fs: fsImpl, indent: 0 });
  if (res && res.ok === false) {
    return {
      ok: false,
      error: res.error || 'BOOKMARKS_WRITE_FAILED',
      code: res.code,
      written: false,
      removedFile: false,
      filePath,
      fileBytes: statFileSizeSafe(filePath, fsImpl),
      store: prevRead && prevRead.readOk ? prevRead.store : emptyStorePayload()
    };
  }

  const written = Boolean(!res || (res.ok !== false && res.skippedUnchanged !== true && res.skipped !== true));
  const postInfo = inspectPathLstatSafe(filePath, fsImpl);
  const fileBytes = (postInfo.exists && postInfo.isFile && !postInfo.isSymlink && postInfo.stat)
    ? (Number(postInfo.stat.size) || 0)
    : Number(res?.bytesWritten ?? res?.bytes ?? 0);

  const finalStore = {
    version: BOOKMARKS_SCHEMA_VERSION,
    updatedAt: payload.updatedAt,
    guideSeen: Boolean(payload.guideSeen === true),
    clearedAt: Number(payload.clearedAt) || 0,
    bookmarks: payload.bookmarks,
    tombstones: payload.tombstones || {}
  };

  if (fsImpl === fs && options.cache !== false && postInfo.exists && postInfo.isFile && !postInfo.isSymlink && postInfo.stat) {
    const cacheKey = normalizeCachePathKey(filePath);
    setBoundedStoreCache(cacheKey, {
      size: fileBytes,
      mtimeMs: postInfo.stat.mtimeMs,
      ctimeMs: postInfo.stat.ctimeMs ?? null,
      ino: postInfo.stat.ino ?? null,
      minTombstoneExpireAt: computeMinTombstoneExpireAt(finalStore.tombstones),
      store: cloneStoreSnapshot(finalStore)
    });
  } else {
    invalidateSessionBookmarksCache(filePath);
  }

  return {
    ok: true,
    written,
    removedFile: false,
    filePath,
    fileBytes,
    store: finalStore
  };
}

function estimateSingleBookmarkBytes(bm) {
  try {
    return Buffer.byteLength(JSON.stringify(bm), 'utf8') + 1;
  } catch {
    return 128;
  }
}

function inspectSessionBookmarksStorage(options = {}) {
  const readRes = (options.preloadedRead && typeof options.preloadedRead === 'object' && options.preloadedRead.store)
    ? options.preloadedRead
    : readSessionBookmarksStoreSync(options);
  const { filePath, exists, fileBytes, store } = readRes;
  const bookmarks = Array.isArray(store.bookmarks) ? store.bookmarks : [];
  const hasActiveFilter = options.activeSessionIds instanceof Set || Array.isArray(options.activeSessionIds);
  const activeSet = hasActiveFilter
    ? new Set(
        Array.from(options.activeSessionIds instanceof Set ? options.activeSessionIds : options.activeSessionIds)
          .map((x) => normalizeBookmarkCascadeId(x))
          .filter(Boolean)
      )
    : null;

  const bySession = {};
  const orphanSessionSet = new Set();
  let orphanCount = 0;
  let rawTotalEst = 0;
  const rawSessionEst = {};
  let rawOrphanEst = 0;

  for (const bm of bookmarks) {
    const cid = bm.cascadeId;
    const est = estimateSingleBookmarkBytes(bm);
    rawTotalEst += est;
    if (!bySession[cid]) {
      bySession[cid] = { count: 0, bytes: 0 };
      rawSessionEst[cid] = 0;
    }
    bySession[cid].count += 1;
    rawSessionEst[cid] += est;
    if (activeSet && !activeSet.has(cid)) {
      orphanCount += 1;
      rawOrphanEst += est;
      orphanSessionSet.add(cid);
    }
  }

  const scaleBase = fileBytes > 0 && rawTotalEst > 0 ? fileBytes / rawTotalEst : 1;
  for (const cid of Object.keys(bySession)) {
    bySession[cid].bytes = Math.max(0, Math.round(rawSessionEst[cid] * scaleBase));
  }
  const orphanBytes = orphanCount > 0
    ? (orphanCount === bookmarks.length && fileBytes > 0 ? fileBytes : Math.max(0, Math.round(rawOrphanEst * scaleBase)))
    : 0;

  return {
    filePath,
    exists,
    bytes: fileBytes,
    totalCount: bookmarks.length,
    sessionCount: Object.keys(bySession).length,
    bySession,
    orphanCount,
    orphanBytes,
    orphanSessionIds: Array.from(orphanSessionSet).sort(),
    updatedAt: store.updatedAt || 0,
    ...(readRes.corrupted ? { corrupted: true, quarantinePath: readRes.quarantinePath || null } : {}),
    ...(readRes.readOk === false && !readRes.corrupted ? { readError: readRes.readError || 'READ_FAILED' } : {})
  };
}

function summarizeResponse(writeOrReadRes, extra = {}) {
  const store = writeOrReadRes.store || { bookmarks: [], updatedAt: 0 };
  const bookmarks = Array.isArray(store.bookmarks) ? store.bookmarks : [];
  const sessions = new Set(bookmarks.map((b) => b.cascadeId));
  const cacheKey = writeOrReadRes.filePath ? normalizeCachePathKey(writeOrReadRes.filePath) : '';
  const memWatermark = cacheKey ? inMemoryWatermarkCache.get(cacheKey) : null;
  const guideSeen = Boolean(store.guideSeen === true || memWatermark?.guideSeen === true);
  const clearedAt = Math.max(Number(store.clearedAt) || 0, Number(memWatermark?.clearedAt) || 0);
  return {
    ok: writeOrReadRes.ok !== false,
    ...(writeOrReadRes.error ? { error: writeOrReadRes.error } : {}),
    ...(writeOrReadRes.code ? { code: writeOrReadRes.code } : {}),
    filePath: writeOrReadRes.filePath,
    fileBytes: Number(writeOrReadRes.fileBytes) || 0,
    totalCount: bookmarks.length,
    sessionCount: sessions.size,
    updatedAt: store.updatedAt || 0,
    guideSeen,
    ...(clearedAt > 0 ? { clearedAt } : {}),
    bookmarks: bookmarks.map((b) => ({ ...b })),
    ...extra
  };
}

function checkStoreWritableGuard(current, action) {
  if (current.symlinkBlocked) {
    return { ok: false, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', action, filePath: current.filePath };
  }
  if (current.exists && !current.readOk) {
    if (!current.corrupted) {
      return {
        ok: false,
        error: 'BOOKMARKS_STORE_READ_FAILED',
        code: current.readCode || 'READ_FAILED',
        detail: current.readError || '',
        action,
        filePath: current.filePath
      };
    }
    if (!current.quarantinePath && action !== 'clearAll' && action !== 'replace') {
      return {
        ok: false,
        error: 'BOOKMARKS_STORE_CORRUPTED_UNQUARANTINED',
        code: 'CORRUPTED_JSON',
        action,
        filePath: current.filePath
      };
    }
  }
  return null;
}

function buildCorruptRecoveryExtra(current) {
  if (current && current.corrupted && current.quarantinePath) {
    return { recoveredFromCorrupt: true, quarantinePath: current.quarantinePath };
  }
  return {};
}

function dispatchSessionBookmarksAction(payload = {}, options = {}) {
  const req = isPlainObject(payload) ? payload : {};
  const action = String(req.action || 'list').trim();
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const opts = {
    ...options,
    fs: fsImpl,
    nowMs
  };
  const filePath = resolveBookmarksFilePath(opts);
  const watermarkKey = fsImpl === fs ? normalizeCachePathKey(filePath) : '';

  if (action === 'list' || action === 'get') {
    const current = readSessionBookmarksStoreSync({ ...opts, filePath });
    if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
      return {
        ok: false,
        action: 'list',
        error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
        code: current.readCode || 'READ_FAILED',
        detail: current.readError || '',
        filePath: current.filePath
      };
    }
    const hasFilterArg = typeof req.cascadeId === 'string' && req.cascadeId.trim().length > 0;
    const filterCid = hasFilterArg ? normalizeBookmarkCascadeId(req.cascadeId) : '';
    const filtered = hasFilterArg
      ? (filterCid ? current.store.bookmarks.filter((b) => b.cascadeId === filterCid) : [])
      : current.store.bookmarks;
    const memWatermark = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
    const guideSeen = Boolean(current.store.guideSeen === true || memWatermark?.guideSeen === true);
    const clearedAt = Math.max(Number(current.store.clearedAt) || 0, Number(memWatermark?.clearedAt) || 0);
    return {
      ok: true,
      action: 'list',
      filePath: current.filePath,
      exists: current.exists,
      fileBytes: current.fileBytes,
      totalCount: current.store.bookmarks.length,
      sessionCount: new Set(current.store.bookmarks.map((b) => b.cascadeId)).size,
      updatedAt: current.store.updatedAt || 0,
      guideSeen,
      ...(clearedAt > 0 ? { clearedAt } : {}),
      bookmarks: filtered.map((b) => ({ ...b })),
      ...(current.corrupted ? { corrupted: true, quarantinePath: current.quarantinePath || null } : {})
    };
  }

  if (action === 'setGuideSeen') {
    const nextSeen = req.guideSeen !== false;
    const preRead = readSessionBookmarksStoreSync({ ...opts, filePath });
    const preGuardErr = checkStoreWritableGuard(preRead, 'setGuideSeen');
    if (preGuardErr) return preGuardErr;
    if (preRead.readOk && preRead.exists && Boolean(preRead.store.guideSeen) === nextSeen) {
      if (watermarkKey) setBoundedWatermarkCache(watermarkKey, { guideSeen: nextSeen });
      return summarizeResponse(preRead, { action: 'setGuideSeen', written: false, guideSeen: nextSeen });
    }
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'setGuideSeen');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      store.guideSeen = nextSeen;
      const written = writeSessionBookmarksStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        removeFileWhenEmpty: !nextSeen && store.bookmarks.length === 0 && Object.keys(store.tombstones).length === 0 && !(store.clearedAt > 0)
      });
      if (written.ok !== false && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { guideSeen: nextSeen });
      }
      const prevMemSeen = watermarkKey ? Boolean(inMemoryWatermarkCache.get(watermarkKey)?.guideSeen) : false;
      return summarizeResponse(written, {
        action: 'setGuideSeen',
        written: written.written,
        guideSeen: written.ok !== false ? nextSeen : Boolean(current.store.guideSeen || prevMemSeen),
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'stats' || action === 'inspect') {
    const current = readSessionBookmarksStoreSync({ ...opts, filePath });
    if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
      return {
        ok: false,
        action: 'stats',
        error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
        code: current.readCode || 'READ_FAILED',
        filePath: current.filePath
      };
    }
    const info = inspectSessionBookmarksStorage({
      ...opts,
      filePath,
      preloadedRead: current,
      activeSessionIds: req.activeSessionIds
    });
    return { ok: true, action: 'stats', ...info };
  }

  if (action === 'sync') {
    const rawIncoming = Array.isArray(req.bookmarks) ? req.bookmarks : [];
    const incomingGuideSeen = req.guideSeen === true;
    if (rawIncoming.length === 0 && !incomingGuideSeen) {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
        return {
          ok: false,
          action: 'sync',
          error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
          code: current.readCode || 'READ_FAILED',
          filePath: current.filePath
        };
      }
      return summarizeResponse(current, {
        action: 'sync',
        written: false,
        mergedAdded: 0,
        ...(current.corrupted ? { corrupted: true, quarantinePath: current.quarantinePath || null } : {})
      });
    }

    const incomingNormalized = [];
    const cap = Math.min(rawIncoming.length, MAX_INPUT_BATCH_ITEMS);
    for (let i = 0; i < cap; i += 1) {
      const bm = normalizeBookmark(rawIncoming[i], null);
      if (bm) incomingNormalized.push(bm);
    }
    if (incomingNormalized.length === 0 && !incomingGuideSeen) {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
        return {
          ok: false,
          action: 'sync',
          error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
          code: current.readCode || 'READ_FAILED',
          filePath: current.filePath
        };
      }
      return summarizeResponse(current, { action: 'sync', written: false, mergedAdded: 0 });
    }

    const preRead = readSessionBookmarksStoreSync({ ...opts, filePath });
    const preGuardErr = checkStoreWritableGuard(preRead, 'sync');
    if (preGuardErr) return preGuardErr;
    if (preRead.readOk) {
      const preMemWatermark = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
      const preClearedAt = Math.max(Number(preRead.store.clearedAt) || 0, Number(preMemWatermark?.clearedAt) || 0);
      const preById = new Set(preRead.store.bookmarks.map((b) => b.id));
      let hasCandidateAdd = Boolean(incomingGuideSeen && !preRead.store.guideSeen);
      for (const bm of incomingNormalized) {
        if (preById.has(bm.id)) continue;
        const tombTs = preRead.store.tombstones[bm.id];
        const bmTs = Number(bm.createdAt) || 0;
        if (preClearedAt > 0 && bmTs <= preClearedAt) continue;
        if (tombTs && bmTs <= tombTs) continue;
        hasCandidateAdd = true;
        break;
      }
      if (!hasCandidateAdd) {
        return summarizeResponse(preRead, { action: 'sync', written: false, mergedAdded: 0 });
      }
    }

    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'sync');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const memWatermark = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
      const effectiveClearedAt = Math.max(Number(store.clearedAt) || 0, Number(memWatermark?.clearedAt) || 0);
      const byId = new Map();
      for (const bm of store.bookmarks) byId.set(bm.id, bm);
      let mergedAdded = 0;
      for (const bm of incomingNormalized) {
        const tombTs = store.tombstones[bm.id];
        const bmTs = Number(bm.createdAt) || 0;
        if (effectiveClearedAt > 0 && bmTs <= effectiveClearedAt) continue;
        if (tombTs && bmTs <= tombTs) continue;
        if (byId.has(bm.id)) continue;
        if (tombTs && bmTs > tombTs) delete store.tombstones[bm.id];
        byId.set(bm.id, bm.createdAt != null ? bm : { ...bm, createdAt: Math.trunc(nowMs) });
        mergedAdded += 1;
      }
      let guideMutated = false;
      if (incomingGuideSeen && !store.guideSeen) {
        store.guideSeen = true;
        guideMutated = true;
      }
      if (mergedAdded === 0 && !guideMutated) {
        return summarizeResponse(current, { action: 'sync', written: false, mergedAdded: 0 });
      }
      store.bookmarks = Array.from(byId.values());
      const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
      if (written.ok !== false && guideMutated && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
      }
      return summarizeResponse(written, {
        action: 'sync',
        written: written.written,
        mergedAdded: written.ok !== false ? mergedAdded : 0,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'add') {
    const bm = normalizeBookmark(req.bookmark || req, nowMs);
    if (!bm) return { ok: false, error: 'INVALID_BOOKMARK', action: 'add' };
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'add');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const existing = store.bookmarks.find((item) => item.id === bm.id);
      if (existing) {
        if (req.guideSeen === true && !store.guideSeen) {
          store.guideSeen = true;
          const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
          if (written.ok !== false && watermarkKey) {
            setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
          }
          return summarizeResponse(written, {
            action: 'add',
            added: false,
            bookmark: { ...existing },
            written: written.written,
            ...buildCorruptRecoveryExtra(current)
          });
        }
        return summarizeResponse(current, { action: 'add', added: false, bookmark: { ...existing }, written: false });
      }
      delete store.tombstones[bm.id];
      const guidePersisted = req.guideSeen === true;
      if (guidePersisted) {
        store.guideSeen = true;
      }
      store.bookmarks.push(bm);
      const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
      if (written.ok !== false && guidePersisted && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
      }
      return summarizeResponse(written, {
        action: 'add',
        added: written.ok !== false,
        bookmark: { ...bm },
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'remove') {
    const targetId = typeof req.id === 'string' && req.id.trim()
      ? normalizeBookmarkIdForLookup(req.id)
      : (req.cascadeId ? makeBookmarkId(req.cascadeId, req.stepIndex, req.turnIndex) : '');
    if (!targetId) return { ok: false, error: 'INVALID_BOOKMARK_ID', action: 'remove' };
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'remove');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const idx = store.bookmarks.findIndex((item) => item.id === targetId);
      if (idx < 0) {
        if (req.guideSeen === true && !store.guideSeen) {
          store.guideSeen = true;
          const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
          if (written.ok !== false && watermarkKey) {
            setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
          }
          return summarizeResponse(written, {
            action: 'remove',
            removed: false,
            written: written.written,
            ...buildCorruptRecoveryExtra(current)
          });
        }
        return summarizeResponse(current, { action: 'remove', removed: false, written: false });
      }
      const [removed] = store.bookmarks.splice(idx, 1);
      store.tombstones[removed.id] = Math.trunc(nowMs);
      const guidePersisted = req.guideSeen === true;
      if (guidePersisted) {
        store.guideSeen = true;
      }
      const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
      if (written.ok !== false && guidePersisted && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
      }
      return summarizeResponse(written, {
        action: 'remove',
        removed: written.ok !== false,
        bookmark: { ...removed },
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'toggle') {
    const bm = normalizeBookmark(req.bookmark || req, nowMs);
    if (!bm) return { ok: false, error: 'INVALID_BOOKMARK', action: 'toggle' };
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'toggle');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const idx = store.bookmarks.findIndex((item) => item.id === bm.id);
      if (idx >= 0) {
        const [removed] = store.bookmarks.splice(idx, 1);
        store.tombstones[removed.id] = Math.trunc(nowMs);
        const guidePersisted = req.guideSeen === true;
        if (guidePersisted) {
          store.guideSeen = true;
        }
        const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
        if (written.ok !== false && guidePersisted && watermarkKey) {
          setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
        }
        return summarizeResponse(written, {
          action: 'toggle',
          added: false,
          removed: written.ok !== false,
          bookmark: { ...removed },
          written: written.written,
          ...buildCorruptRecoveryExtra(current)
        });
      }
      delete store.tombstones[bm.id];
      const guidePersisted = req.guideSeen === true;
      if (guidePersisted) {
        store.guideSeen = true;
      }
      store.bookmarks.push(bm);
      const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
      if (written.ok !== false && guidePersisted && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { guideSeen: true });
      }
      return summarizeResponse(written, {
        action: 'toggle',
        added: written.ok !== false,
        removed: false,
        bookmark: { ...bm },
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'replace') {
    const incoming = Array.isArray(req.bookmarks) ? req.bookmarks : [];
    const nextList = [];
    const seen = new Set();
    const cap = Math.min(incoming.length, MAX_INPUT_BATCH_ITEMS);
    for (let i = 0; i < cap; i += 1) {
      const bm = normalizeBookmark(incoming[i], nowMs);
      if (!bm || seen.has(bm.id)) continue;
      seen.add(bm.id);
      nextList.push(bm);
    }
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'replace');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      for (const prev of store.bookmarks) {
        if (!seen.has(prev.id)) store.tombstones[prev.id] = Math.trunc(nowMs);
      }
      for (const bm of nextList) delete store.tombstones[bm.id];
      store.bookmarks = nextList;
      const written = writeSessionBookmarksStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        allowOverwriteUnreadable: Boolean(current.corrupted),
        removeFileWhenEmpty: req.removeFileWhenEmpty === true
      });
      return summarizeResponse(written, {
        action: 'replace',
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'clearSession' || action === 'removeSessions') {
    const rawIds = Array.isArray(req.sessionIds)
      ? req.sessionIds
      : (Array.isArray(req.conversationIds) ? req.conversationIds : (req.cascadeId ? [req.cascadeId] : []));
    const idSet = new Set(rawIds.map((x) => normalizeBookmarkCascadeId(x)).filter(Boolean));
    if (idSet.size === 0) {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
        return {
          ok: false,
          action,
          error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
          code: current.readCode || 'READ_FAILED',
          filePath: current.filePath
        };
      }
      return summarizeResponse(current, { action, removedCount: 0, removedBookmarks: [], reclaimedBytes: 0, written: false });
    }
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, action);
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const beforeBytes = current.fileBytes;
      const kept = [];
      const removedBookmarks = [];
      for (const bm of store.bookmarks) {
        if (idSet.has(bm.cascadeId)) {
          removedBookmarks.push(bm);
          store.tombstones[bm.id] = Math.trunc(nowMs);
        } else {
          kept.push(bm);
        }
      }
      if (removedBookmarks.length === 0) {
        return summarizeResponse(current, { action, removedCount: 0, removedBookmarks: [], reclaimedBytes: 0, written: false });
      }
      store.bookmarks = kept;
      const written = writeSessionBookmarksStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        removeFileWhenEmpty: req.removeFileWhenEmpty === true && kept.length === 0 && req.dropTombstones === true
      });
      return summarizeResponse(written, {
        action,
        removedCount: written.ok !== false ? removedBookmarks.length : 0,
        removedBookmarks: written.ok !== false ? removedBookmarks.map((b) => ({ ...b })) : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'pruneOrphans') {
    const hasExplicitActive = req.activeSessionIds instanceof Set || Array.isArray(req.activeSessionIds);
    if (!hasExplicitActive) {
      return { ok: false, error: 'ACTIVE_SESSION_IDS_REQUIRED', action: 'pruneOrphans' };
    }
    const rawActiveList = req.activeSessionIds instanceof Set
      ? Array.from(req.activeSessionIds)
      : req.activeSessionIds;
    const activeIds = new Set(rawActiveList.map((x) => normalizeBookmarkCascadeId(x)).filter(Boolean));
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'pruneOrphans');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const beforeBytes = current.fileBytes;
      const kept = [];
      const removedBookmarks = [];
      for (const bm of store.bookmarks) {
        if (!activeIds.has(bm.cascadeId)) {
          removedBookmarks.push(bm);
        } else {
          kept.push(bm);
        }
      }
      const nextTombstones = {};
      for (const [tid, ts] of Object.entries(store.tombstones || {})) {
        const cid = extractCascadeIdFromBookmarkId(tid);
        if (cid && activeIds.has(cid)) nextTombstones[tid] = ts;
      }
      const tombPruned = Object.keys(store.tombstones || {}).length - Object.keys(nextTombstones).length;
      if (removedBookmarks.length === 0 && tombPruned === 0) {
        return summarizeResponse(current, {
          action: 'pruneOrphans',
          removedCount: 0,
          removedBookmarks: [],
          beforeBytes,
          afterBytes: beforeBytes,
          reclaimedBytes: 0,
          written: false
        });
      }
      store.bookmarks = kept;
      store.tombstones = nextTombstones;
      const written = writeSessionBookmarksStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        removeFileWhenEmpty: kept.length === 0 && Object.keys(nextTombstones).length === 0
      });
      return summarizeResponse(written, {
        action: 'pruneOrphans',
        removedCount: written.ok !== false ? removedBookmarks.length : 0,
        removedBookmarks: written.ok !== false ? removedBookmarks.map((b) => ({ ...b })) : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'clearAll') {
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'clearAll');
      if (guardErr) return guardErr;
      const beforeBytes = current.fileBytes;
      const removedBookmarks = current.store.bookmarks.slice();
      const dropWatermark = req.dropClearedWatermark === true;
      const keepClearedWatermarkOnDisk = !dropWatermark && (req.keepClearedWatermark === true || req.removeFileWhenEmpty === false);
      const prevMemClearedAt = watermarkKey ? Number(inMemoryWatermarkCache.get(watermarkKey)?.clearedAt || 0) : 0;
      const prevClearedAt = Math.max(Number(current.store.clearedAt) || 0, prevMemClearedAt);
      const nextClearedAt = dropWatermark
        ? 0
        : Math.max(Math.trunc(nowMs), prevClearedAt);
      const hadAny = removedBookmarks.length > 0 || current.exists || keepClearedWatermarkOnDisk;
      if (!hadAny) {
        if (watermarkKey) {
          setBoundedWatermarkCache(watermarkKey, {
            clearedAt: nextClearedAt,
            guideSeen: Boolean(current.store.guideSeen)
          });
        }
        return summarizeResponse(current, {
          action: 'clearAll',
          removedCount: 0,
          removedBookmarks: [],
          beforeBytes: 0,
          afterBytes: 0,
          reclaimedBytes: 0,
          written: false,
          ...(nextClearedAt > 0 ? { clearedAt: nextClearedAt } : {})
        });
      }
      const nextStore = {
        version: BOOKMARKS_SCHEMA_VERSION,
        updatedAt: Math.trunc(nowMs),
        guideSeen: Boolean(current.store.guideSeen),
        clearedAt: keepClearedWatermarkOnDisk ? nextClearedAt : 0,
        bookmarks: [],
        tombstones: {}
      };
      const forceRemoveFile = !keepClearedWatermarkOnDisk && req.removeFileWhenEmpty !== false;
      const written = writeSessionBookmarksStoreSync(nextStore, {
        ...opts,
        filePath,
        prevRead: current,
        allowOverwriteUnreadable: Boolean(current.corrupted),
        removeFileWhenEmpty: forceRemoveFile,
        forceRemoveFile
      });
      if (written.ok !== false && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, {
          clearedAt: nextClearedAt,
          guideSeen: Boolean(current.store.guideSeen)
        });
      }
      const effectiveClearedAt = written.ok !== false ? nextClearedAt : prevClearedAt;
      return summarizeResponse(written, {
        action: 'clearAll',
        removedCount: written.ok !== false ? removedBookmarks.length : 0,
        removedBookmarks: written.ok !== false ? removedBookmarks.map((b) => ({ ...b })) : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        written: written.written,
        ...(effectiveClearedAt > 0 ? { clearedAt: effectiveClearedAt } : {}),
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  if (action === 'restoreBookmarks') {
    const toRestore = Array.isArray(req.bookmarks) ? req.bookmarks : [];
    const normalizedToRestore = [];
    const cap = Math.min(toRestore.length, MAX_INPUT_BATCH_ITEMS);
    for (let i = 0; i < cap; i += 1) {
      const bm = normalizeBookmark(toRestore[i], nowMs);
      if (bm) normalizedToRestore.push(bm);
    }
    if (normalizedToRestore.length === 0) {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
        return {
          ok: false,
          action: 'restoreBookmarks',
          error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'BOOKMARKS_STORE_READ_FAILED',
          code: current.readCode || 'READ_FAILED',
          filePath: current.filePath
        };
      }
      return summarizeResponse(current, { action: 'restoreBookmarks', restoredCount: 0, written: false });
    }
    return withBookmarksWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSessionBookmarksStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'restoreBookmarks');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      store.clearedAt = 0;
      const byId = new Map();
      for (const bm of store.bookmarks) byId.set(bm.id, bm);
      let restoredCount = 0;
      for (const bm of normalizedToRestore) {
        delete store.tombstones[bm.id];
        if (!byId.has(bm.id)) restoredCount += 1;
        byId.set(bm.id, bm);
      }
      store.bookmarks = Array.from(byId.values());
      const written = writeSessionBookmarksStoreSync(store, { ...opts, filePath, prevRead: current });
      if (written.ok !== false && watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { clearedAt: 0 });
      }
      return summarizeResponse(written, {
        action: 'restoreBookmarks',
        restoredCount: written.ok !== false ? restoredCount : 0,
        written: written.written,
        ...buildCorruptRecoveryExtra(current)
      });
    });
  }

  return { ok: false, error: `UNKNOWN_BOOKMARK_ACTION: ${action}`, action };
}

module.exports = {
  BOOKMARKS_FILENAME,
  BOOKMARKS_SCHEMA_VERSION,
  MAX_BOOKMARKS,
  MAX_PREVIEW_CHARS,
  MAX_TOMBSTONES,
  TOMBSTONE_TTL_MS,
  resolveBookmarksStateDir,
  resolveBookmarksFilePath,
  normalizeBookmarkCascadeId,
  extractCascadeIdFromBookmarkId,
  makeBookmarkId,
  normalizeBookmark,
  sortBookmarks,
  invalidateSessionBookmarksCache,
  checkBookmarkPathSymlinkSync,
  checkBookmarkPathSymlinkAsync,
  readSessionBookmarksStoreSync,
  writeSessionBookmarksStoreSync,
  inspectSessionBookmarksStorage,
  sanitizeBookmarksResponseForClient,
  dispatchSessionBookmarksAction,
  handleSessionBookmarksAction: dispatchSessionBookmarksAction
};
