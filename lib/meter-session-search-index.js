'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { safeWriteJsonSync, withFileLockSync } = require('./meter-storage');

let asarGetStateDir = null;
try {
  ({ getStateDir: asarGetStateDir } = require('./asar-engine'));
} catch { }

let wslBridgeUtils = null;
try {
  wslBridgeUtils = require('./wsl-bridge-utils');
} catch { }

const SESSION_SEARCH_INDEX_VERSION = 1;
const TAGS_FILE_NAME = 'session_user_tags_v1.json';
const LEGACY_VIEWER_DIR_SEGMENTS = ['.gemini', 'antigravity-context-viewer'];
const APPEND_ANCHOR_BYTES = 128;
const IGNORED_WSL_DISTRO_RE = /^(?:docker-desktop(?:-data)?|rancher-desktop(?:-data)?|podman-machine(?:-.*)?)$/i;
const DEFAULT_WSL_SCAN_CACHE_TTL_MS = 15000;
const DEFAULT_WSL_SCAN_BUDGET_MS = 80;
const MAX_WSL_DISTROS_SCAN = 16;
const MAX_WSL_HOMES_PER_DISTRO = 32;
const WSL_SCAN_CACHE_BY_FS = new WeakMap();

const USER_STEP_TYPE_ALIASES = new Set([
  'USER_INPUT',
  'USER',
  'USER_MESSAGE',
  'USER_QUERY',
  'USER_PROMPT',
  'HUMAN'
]);

const ASSISTANT_STEP_TYPE_ALIASES = new Set([
  'PLANNER_RESPONSE',
  'ASSISTANT',
  'ASSISTANT_RESPONSE',
  'ASSISTANT_MESSAGE',
  'MODEL_RESPONSE',
  'MODEL',
  'PLANNER'
]);

const DEFAULT_OPTIONS = {
  maxMessageChars: 12000,
  maxLineBytes: 2 * 1024 * 1024,
  maxMessagesPerSession: 20000,
  maxHitsPerSession: 8,
  contextRadius: 48,
  chunkSizeBytes: 256 * 1024,
  maxTagLength: 32
};

const DAY_MS = 24 * 60 * 60 * 1000;
const CJK_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/;
const CJK_CHAR_GLOBAL_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]+/g;
const WORD_TOKEN_RE = /[\p{L}\p{N}_]+/gu;
const PURE_WORD_RE = /^[\p{L}\p{N}_]+$/u;

function dedupeStrings(list) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const s = String(item == null ? '' : item);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function normalizeCascadeId(rawId) {
  return String(rawId == null ? '' : rawId).trim();
}

function normalizeTag(rawTag) {
  let s = String(rawTag == null ? '' : rawTag).trim();
  if (!s) return '';
  s = s.replace(/^#+/, '').trim();
  if (!s) return '';
  s = s.replace(/[\s,，、;；]+/g, '-');
  s = s.replace(/^-+|-+$/g, '');
  if (!s) return '';
  return s.slice(0, DEFAULT_OPTIONS.maxTagLength).toLowerCase();
}

function normalizeTagList(rawList) {
  const out = [];
  const seen = new Set();
  const iterable = Array.isArray(rawList)
    ? rawList
    : (typeof rawList === 'string' ? rawList.split(/[\s,，、;；]+/) : []);
  for (const raw of iterable) {
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function parseTimestampMs(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value <= 0) return null;
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    if (/^\d+(?:\.\d+)?$/.test(s)) return parseTimestampMs(Number(s));
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function startOfLocalDay(nowMs) {
  const d = new Date(Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now());
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function resolveTimeRange(spec, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  if (spec == null || spec === '') return { valid: true, range: null };
  const makePreset = (preset, start, end) => ({ valid: true, range: { preset, start, end } });
  if (typeof spec === 'string') {
    const key = spec.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!key || key === 'all' || key === 'any' || key === '全部') return { valid: true, range: null };
    if (key === 'today' || key === '今日' || key === '当天') {
      const start = startOfLocalDay(now);
      return makePreset('today', start, start + DAY_MS - 1);
    }
    if (['7d', 'last7d', '7days', '近7天', '过去7天'].includes(key)) {
      return makePreset('7d', now - 7 * DAY_MS, now);
    }
    if (['30d', 'last30d', '30days', '近30天', '过去30天'].includes(key)) {
      return makePreset('30d', now - 30 * DAY_MS, now);
    }
    return { valid: false, error: 'INVALID_TIME_RANGE', range: null };
  }
  if (typeof spec === 'object') {
    const rawStart = spec.start != null ? spec.start : (spec.from != null ? spec.from : null);
    const rawEnd = spec.end != null ? spec.end : (spec.to != null ? spec.to : null);
    if (rawStart == null && rawEnd == null) {
      if (spec.preset != null && spec.preset !== '') return resolveTimeRange(spec.preset, now);
      return { valid: true, range: null };
    }
    const start = rawStart == null ? null : parseTimestampMs(rawStart);
    const end = rawEnd == null ? null : parseTimestampMs(rawEnd);
    if ((rawStart != null && start == null) || (rawEnd != null && end == null)) {
      return { valid: false, error: 'INVALID_TIME_RANGE', range: null };
    }
    const s = start == null ? 0 : start;
    const e = end == null ? now : end;
    if (s > e) return { valid: false, error: 'INVALID_TIME_RANGE', range: null };
    return { valid: true, range: { preset: 'custom', start: s, end: e } };
  }
  return { valid: false, error: 'INVALID_TIME_RANGE', range: null };
}

function isWindowsUncPath(rawPath) {
  return typeof rawPath === 'string' && (rawPath.startsWith('\\\\') || rawPath.startsWith('//'));
}

function resolveCrossPlatformPathForSearch(rawPath, platform = process.platform) {
  const trimmed = String(rawPath == null ? '' : rawPath).trim();
  if (!trimmed) return '';
  if (isWindowsUncPath(trimmed)) {
    return path.win32.normalize(trimmed).replace(/[\\/]+$/, '');
  }
  if (platform === 'win32' && /^[A-Za-z]:[\\/]/.test(trimmed)) {
    return path.win32.normalize(trimmed).replace(/[\\/]+$/, '');
  }
  if ((platform === 'linux' || platform === 'darwin') && process.platform === 'win32' && trimmed.startsWith('/')) {
    return path.posix.resolve(trimmed);
  }
  return path.resolve(trimmed);
}

function joinCrossPlatformPath(baseDir, ...segments) {
  if (!baseDir || typeof baseDir !== 'string') return path.join(...segments);
  if (isWindowsUncPath(baseDir) || /^[A-Za-z]:[\\/]/.test(baseDir)) {
    return path.win32.join(baseDir, ...segments);
  }
  if (process.platform === 'win32' && baseDir.startsWith('/')) {
    return path.posix.join(baseDir, ...segments);
  }
  return path.join(baseDir, ...segments);
}

function normalizeDirCompareKey(rawPath, platform = process.platform) {
  const resolved = resolveCrossPlatformPathForSearch(rawPath, platform);
  if (!resolved) return '';
  const trimmed = resolved.replace(/[\\/]+$/, '') || resolved;
  return (platform === 'win32' || isWindowsUncPath(trimmed)) ? trimmed.toLowerCase() : trimmed;
}

function isMemoryOrVirtualPath(rawPath) {
  if (rawPath == null || typeof rawPath !== 'string') return false;
  const s = rawPath.trim();
  if (!s) return false;
  return (
    s === ':memory:'
    || /^(?:memfs|memory|inmemory|virtual):/i.test(s)
    || /(?:^|[\\/])(?:__mem__|__memory__|memfs|in-memory)(?:[\\/]|$)/i.test(s)
  );
}

function resolveNearestExistingPathReal(targetPath, fsImpl = fs) {
  let cur = path.resolve(String(targetPath));
  for (let depth = 0; depth < 24; depth += 1) {
    try {
      if (fsImpl.existsSync(cur)) {
        if (typeof fsImpl.realpathSync?.native === 'function') return fsImpl.realpathSync.native(cur);
        if (typeof fsImpl.realpathSync === 'function') return fsImpl.realpathSync(cur);
        return cur;
      }
    } catch { }
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return cur;
}

function isPathUnderIsolatedTemp(rawPath, env = process.env, fsImpl = fs) {
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) return false;
  const trimmed = rawPath.trim();
  if (isMemoryOrVirtualPath(trimmed) || isWindowsUncPath(trimmed)) return false;
  const lowerPosix = trimmed.replace(/\\/g, '/').toLowerCase();
  if (
    lowerPosix.startsWith('/tmp/')
    || lowerPosix === '/tmp'
    || lowerPosix.startsWith('/private/tmp/')
    || lowerPosix.startsWith('/var/folders/')
    || lowerPosix.startsWith('/private/var/folders/')
  ) {
    return true;
  }
  const resolved = path.resolve(trimmed);
  const realTarget = resolveNearestExistingPathReal(resolved, fsImpl);
  const tempCandidates = [
    os.tmpdir(),
    env && env.TEMP,
    env && env.TMP,
    env && env.TMPDIR,
    process.env.TEMP,
    process.env.TMP,
    process.env.TMPDIR
  ];
  const allowedRoots = [];
  for (const cand of tempCandidates) {
    if (!cand || typeof cand !== 'string' || !cand.trim()) continue;
    const r = path.resolve(cand.trim());
    if (!allowedRoots.includes(r)) allowedRoots.push(r);
    const rr = resolveNearestExistingPathReal(r, fsImpl);
    if (rr && !allowedRoots.includes(rr)) allowedRoots.push(rr);
  }
  const isSubOrSame = (child, base) => {
    const c = process.platform === 'win32' ? child.replace(/[\\/]+$/, '').toLowerCase() : child.replace(/\/+$/, '');
    const b = process.platform === 'win32' ? base.replace(/[\\/]+$/, '').toLowerCase() : base.replace(/\/+$/, '');
    if (!c || !b) return false;
    if (c === b) return true;
    const sep = process.platform === 'win32' ? '\\' : '/';
    return c.startsWith(b.endsWith(sep) ? b : `${b}${sep}`);
  };
  return allowedRoots.some((base) => isSubOrSame(resolved, base) || isSubOrSame(realTarget, base));
}

function isSearchTestEnvironment(env = process.env) {
  const src = env || process.env || {};
  if (String(src.AG_METER_TEST_MODE || process.env.AG_METER_TEST_MODE || '').trim() === '1') return true;
  const nodeCtx = src.NODE_TEST_CONTEXT !== undefined ? src.NODE_TEST_CONTEXT : process.env.NODE_TEST_CONTEXT;
  return Boolean(nodeCtx && String(nodeCtx).trim());
}

function resolveDefaultStateDir(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const platform = opts.platform || process.platform;
  if (opts.stateDir && String(opts.stateDir).trim()) {
    return resolveCrossPlatformPathForSearch(String(opts.stateDir), platform);
  }
  const env = opts.env || process.env || {};
  const envState = String(env.AG_METER_STATE_DIR || '').trim();
  if (envState) return resolveCrossPlatformPathForSearch(envState, platform);
  const explicitEnvHome = opts.env && (opts.env.USERPROFILE || opts.env.HOME)
    ? String(opts.env.USERPROFILE || opts.env.HOME).trim()
    : '';
  const home = String(opts.homeDir || explicitEnvHome || os.homedir() || env.USERPROFILE || env.HOME || '').trim();
  if (typeof asarGetStateDir === 'function') {
    try {
      const baseFs = opts.fs || fs;
      const readOnlyFs = Object.assign(Object.create(baseFs), { mkdirSync: undefined });
      const resolvedFromEngine = asarGetStateDir({
        ...opts,
        platform,
        env,
        homeDir: home || undefined,
        fs: readOnlyFs
      });
      if (resolvedFromEngine && String(resolvedFromEngine).trim()) {
        return resolveCrossPlatformPathForSearch(String(resolvedFromEngine), platform);
      }
    } catch { }
  }
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || joinCrossPlatformPath(home, 'AppData', 'Local');
    return joinCrossPlatformPath(base, 'AntigravityContextMeter');
  }
  if (platform === 'darwin') {
    return joinCrossPlatformPath(home, 'Library', 'Application Support', 'AntigravityContextMeter');
  }
  const xdgBase = String(env.XDG_STATE_HOME || '').trim() || joinCrossPlatformPath(home, '.local', 'state');
  return joinCrossPlatformPath(xdgBase, 'AntigravityContextMeter');
}

function resolveLegacyTagStateDirs(options = {}, primaryStateDir = '') {
  const opts = options && typeof options === 'object' ? options : {};
  if (opts.legacyStateDir === false || opts.legacyFallback === false) return [];
  if (opts.filePath && String(opts.filePath).trim()) return [];
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env || {};
  const fsImpl = opts.fs || fs;
  const hasCustomFs = Boolean(opts.fs && opts.fs !== fs);
  const inTestEnv = isSearchTestEnvironment(env);
  const primaryKey = normalizeDirCompareKey(primaryStateDir, platform);
  const dirs = [];
  const seen = new Set();

  const pushLegacyDir = (candidate) => {
    const resolved = resolveCrossPlatformPathForSearch(candidate, platform);
    if (!resolved) return;
    const key = normalizeDirCompareKey(resolved, platform);
    if (!key || key === primaryKey || seen.has(key)) return;
    if (inTestEnv && !hasCustomFs && !isPathUnderIsolatedTemp(resolved, env, fsImpl)) {
      return;
    }
    seen.add(key);
    dirs.push(resolved);
  };

  if (typeof opts.legacyStateDir === 'string' && opts.legacyStateDir.trim()) {
    pushLegacyDir(opts.legacyStateDir);
    return dirs;
  }
  if (Array.isArray(opts.legacyStateDirs)) {
    for (const item of opts.legacyStateDirs) pushLegacyDir(item);
    return dirs;
  }

  const hasExplicitStateDir = Boolean(opts.stateDir && String(opts.stateDir).trim());
  const explicitEnvHome = opts.env && (opts.env.USERPROFILE || opts.env.HOME)
    ? String(opts.env.USERPROFILE || opts.env.HOME).trim()
    : '';
  const hasExplicitHome = Boolean((opts.homeDir && String(opts.homeDir).trim()) || explicitEnvHome);
  if (hasExplicitStateDir && !hasExplicitHome) {
    return [];
  }

  const home = hasExplicitHome
    ? String(opts.homeDir || explicitEnvHome).trim()
    : (!inTestEnv ? String(os.homedir() || env.USERPROFILE || env.HOME || '').trim() : '');
  if (home) {
    pushLegacyDir(joinCrossPlatformPath(home, ...LEGACY_VIEWER_DIR_SEGMENTS));
  }
  if (platform === 'linux' && !inTestEnv && wslBridgeUtils && typeof wslBridgeUtils.probeWindowsHostPathsFromWsl === 'function') {
    try {
      const probe = wslBridgeUtils.probeWindowsHostPathsFromWsl({
        platform,
        env,
        homeDir: home || undefined,
        fs: fsImpl
      });
      if (probe && probe.winUserProfileWsl) {
        pushLegacyDir(joinCrossPlatformPath(probe.winUserProfileWsl, ...LEGACY_VIEWER_DIR_SEGMENTS));
      }
    } catch { }
  }
  return dirs;
}

function emptyTagData() {
  return { version: 1, updatedAt: 0, tagsBySession: {} };
}

function rebuildSearchTagIndex(tagsBySession) {
  const tagIndex = {};
  for (const [cid, list] of Object.entries(tagsBySession || {})) {
    if (!Array.isArray(list)) continue;
    for (const rawTag of list) {
      const tag = normalizeTag(rawTag);
      if (!tag) continue;
      if (!Array.isArray(tagIndex[tag])) tagIndex[tag] = [];
      if (!tagIndex[tag].includes(cid)) tagIndex[tag].push(cid);
    }
  }
  return tagIndex;
}

function mergeRawTagsIntoMap(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return;
  for (const [rawCid, list] of Object.entries(source)) {
    const cid = normalizeCascadeId(rawCid);
    if (!cid) continue;
    const clean = normalizeTagList(list);
    if (!clean.length) continue;
    if (Array.isArray(target[cid]) && target[cid].length > 0) {
      target[cid] = normalizeTagList(target[cid].concat(clean));
    } else {
      target[cid] = clean;
    }
  }
}

function extractTagsBySessionFromParsedDoc(parsed) {
  const tagsBySession = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return tagsBySession;
  const hasStructured = (parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions))
    || (parsed.tagsBySession && typeof parsed.tagsBySession === 'object' && !Array.isArray(parsed.tagsBySession));
  if (hasStructured) {
    mergeRawTagsIntoMap(tagsBySession, parsed.sessions);
    mergeRawTagsIntoMap(tagsBySession, parsed.tagsBySession);
    return tagsBySession;
  }
  for (const [key, val] of Object.entries(parsed)) {
    if (key === 'schemaVersion' || key === 'version' || key === 'updatedAt' || key === 'tagIndex' || key === 'legacyMerged') {
      continue;
    }
    if (Array.isArray(val)) {
      mergeRawTagsIntoMap(tagsBySession, { [key]: val });
    }
  }
  return tagsBySession;
}

function createTagStore(options = {}) {
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const stateDir = resolveDefaultStateDir(options);
  const filePath = options.filePath
    ? resolveCrossPlatformPathForSearch(String(options.filePath), platform)
    : joinCrossPlatformPath(stateDir, TAGS_FILE_NAME);
  const legacyStateDirs = resolveLegacyTagStateDirs(options, stateDir);
  const legacyFilePaths = legacyStateDirs.map((dir) => joinCrossPlatformPath(dir, TAGS_FILE_NAME));
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  let loaded = false;
  let lastStatKey = '';
  let data = emptyTagData();

  function statSingleTagFile(targetPath, strictPrimary) {
    try {
      const st = fsImpl.statSync(targetPath);
      return {
        exists: true,
        mtimeMs: Number(st.mtimeMs) || 0,
        size: Number(st.size) || 0,
        ctimeMs: Number(st.ctimeMs) || 0
      };
    } catch (err) {
      if (!strictPrimary || (err && err.code === 'ENOENT')) {
        return { exists: false, mtimeMs: -1, size: -1, ctimeMs: -1 };
      }
      throw err;
    }
  }

  function readFileStatSignatureKey() {
    const primarySig = statSingleTagFile(filePath, true);
    const parts = [`p:${primarySig.exists ? 1 : 0}:${primarySig.mtimeMs}:${primarySig.size}:${primarySig.ctimeMs}`];
    for (let i = 0; i < legacyFilePaths.length; i += 1) {
      const legSig = statSingleTagFile(legacyFilePaths[i], false);
      parts.push(`l${i}:${legSig.exists ? 1 : 0}:${legSig.mtimeMs}:${legSig.size}:${legSig.ctimeMs}`);
    }
    return { primaryExists: primarySig.exists, key: parts.join('|') };
  }

  function parseSingleTagFile(targetPath, strictPrimary) {
    let raw;
    try {
      raw = fsImpl.readFileSync(targetPath, 'utf8');
    } catch (err) {
      if (!strictPrimary || (err && err.code === 'ENOENT')) {
        return { exists: false, valid: false, legacyMerged: false, updatedAt: 0, tagsBySession: {} };
      }
      throw err;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { exists: true, valid: false, legacyMerged: false, updatedAt: 0, tagsBySession: {} };
      }
      return {
        exists: true,
        valid: true,
        legacyMerged: parsed.legacyMerged === true,
        updatedAt: parseTimestampMs(parsed.updatedAt) || Number(parsed.updatedAt) || 0,
        tagsBySession: extractTagsBySessionFromParsedDoc(parsed)
      };
    } catch {
      return { exists: true, valid: false, legacyMerged: false, updatedAt: 0, tagsBySession: {} };
    }
  }

  function loadCombinedTagData() {
    const primary = parseSingleTagFile(filePath, true);
    if (primary.exists && !primary.valid) {
      return emptyTagData();
    }
    const tagsBySession = {};
    let updatedAt = primary.exists ? primary.updatedAt : 0;
    if ((!primary.exists || !primary.legacyMerged) && legacyFilePaths.length > 0) {
      for (let i = legacyFilePaths.length - 1; i >= 0; i -= 1) {
        const leg = parseSingleTagFile(legacyFilePaths[i], false);
        if (!leg.exists || !leg.valid) continue;
        mergeRawTagsIntoMap(tagsBySession, leg.tagsBySession);
        if (leg.updatedAt > updatedAt) updatedAt = leg.updatedAt;
      }
    }
    if (primary.exists && primary.valid) {
      mergeRawTagsIntoMap(tagsBySession, primary.tagsBySession);
    }
    return {
      version: 1,
      updatedAt,
      tagsBySession
    };
  }

  function ensureLoaded() {
    const sig = readFileStatSignatureKey();
    if (!loaded || sig.key !== lastStatKey) {
      data = loadCombinedTagData();
      lastStatKey = sig.key;
      loaded = true;
    }
    return data;
  }

  function persistTagsLocked(nextTagsBySession) {
    const cleanTagsBySession = {};
    const cleanSessions = {};
    for (const [rawCid, list] of Object.entries(nextTagsBySession || {})) {
      const cid = normalizeCascadeId(rawCid);
      if (!cid) continue;
      const clean = normalizeTagList(list);
      if (clean.length) {
        cleanTagsBySession[cid] = clean;
        cleanSessions[cid] = clean.slice();
      }
    }
    const updatedAt = nowFn();
    const payload = {
      schemaVersion: 1,
      version: 1,
      legacyMerged: true,
      updatedAt,
      sessions: cleanSessions,
      tagsBySession: cleanTagsBySession,
      tagIndex: rebuildSearchTagIndex(cleanTagsBySession)
    };
    const res = safeWriteJsonSync(filePath, payload, {
      fs: fsImpl,
      validate: (obj) => Boolean(
        obj
        && obj.sessions && typeof obj.sessions === 'object'
        && obj.tagsBySession && typeof obj.tagsBySession === 'object'
      )
    });
    if (!res.ok) {
      const err = new Error(`保存用户标签文件失败 (${res.phase}): ${res.error}`);
      err.code = 'SAVE_USER_TAGS_FAILED';
      throw err;
    }
    data = {
      version: 1,
      updatedAt,
      tagsBySession: cleanTagsBySession
    };
    lastStatKey = readFileStatSignatureKey().key;
    loaded = true;
  }

  function runMutationLocked(mutatorFn) {
    return withFileLockSync(filePath, () => {
      data = loadCombinedTagData();
      lastStatKey = readFileStatSignatureKey().key;
      loaded = true;
      const outcome = mutatorFn(data.tagsBySession);
      if (outcome && outcome.dirty) {
        persistTagsLocked(data.tagsBySession);
      }
      return outcome ? outcome.result : undefined;
    });
  }

  function listTags(rawCid) {
    ensureLoaded();
    const cid = normalizeCascadeId(rawCid);
    const list = cid ? data.tagsBySession[cid] : null;
    return Array.isArray(list) ? list.slice() : [];
  }

  function setTags(rawCid, rawTags) {
    const cid = normalizeCascadeId(rawCid);
    if (!cid) return { ok: false, error: 'INVALID_CASCADE_ID', tags: [] };
    const next = normalizeTagList(rawTags);
    return runMutationLocked((tagsBySession) => {
      const prev = tagsBySession[cid] || [];
      const changed = prev.length !== next.length || prev.some((tag, idx) => tag !== next[idx]);
      if (changed) {
        if (next.length) tagsBySession[cid] = next;
        else delete tagsBySession[cid];
      }
      return {
        dirty: changed,
        result: { ok: true, changed, tags: next.slice() }
      };
    });
  }

  function addTag(rawCid, rawTag) {
    const cid = normalizeCascadeId(rawCid);
    const tag = normalizeTag(rawTag);
    if (!cid) return { ok: false, error: 'INVALID_CASCADE_ID', changed: false, tags: [] };
    if (!tag) return { ok: false, error: 'INVALID_TAG', changed: false, tags: listTags(cid) };
    return runMutationLocked((tagsBySession) => {
      const current = Array.isArray(tagsBySession[cid]) ? tagsBySession[cid].slice() : [];
      if (current.includes(tag)) {
        return {
          dirty: false,
          result: { ok: true, changed: false, tags: current }
        };
      }
      const next = current.concat([tag]);
      tagsBySession[cid] = next;
      return {
        dirty: true,
        result: { ok: true, changed: true, tags: next.slice() }
      };
    });
  }

  function removeTag(rawCid, rawTag) {
    const cid = normalizeCascadeId(rawCid);
    const tag = normalizeTag(rawTag);
    if (!cid) return { ok: false, error: 'INVALID_CASCADE_ID', changed: false, removed: false, tags: [] };
    return runMutationLocked((tagsBySession) => {
      const current = Array.isArray(tagsBySession[cid]) ? tagsBySession[cid].slice() : [];
      if (!tag || !current.includes(tag)) {
        return {
          dirty: false,
          result: { ok: true, changed: false, removed: false, tags: current }
        };
      }
      const next = current.filter((item) => item !== tag);
      if (next.length) tagsBySession[cid] = next;
      else delete tagsBySession[cid];
      return {
        dirty: true,
        result: { ok: true, changed: true, removed: true, tags: next.slice() }
      };
    });
  }

  function deleteSession(rawCid) {
    const cid = normalizeCascadeId(rawCid);
    if (!cid) return { ok: false, changed: false };
    return runMutationLocked((tagsBySession) => {
      if (!Object.prototype.hasOwnProperty.call(tagsBySession, cid)) {
        return { dirty: false, result: { ok: true, changed: false } };
      }
      delete tagsBySession[cid];
      return { dirty: true, result: { ok: true, changed: true } };
    });
  }

  function renameTag(rawOldTag, rawNewTag) {
    const oldTag = normalizeTag(rawOldTag);
    const newTag = normalizeTag(rawNewTag);
    if (!oldTag || !newTag) return { ok: false, error: 'INVALID_TAG', changed: false, affected: 0 };
    if (oldTag === newTag) return { ok: true, changed: false, affected: 0 };
    return runMutationLocked((tagsBySession) => {
      let affected = 0;
      for (const cid of Object.keys(tagsBySession)) {
        const list = tagsBySession[cid];
        if (!list.includes(oldTag)) continue;
        const replaced = normalizeTagList(list.map((tag) => (tag === oldTag ? newTag : tag)));
        tagsBySession[cid] = replaced;
        affected += 1;
      }
      return {
        dirty: affected > 0,
        result: { ok: true, changed: affected > 0, affected }
      };
    });
  }

  function getTagCloud() {
    ensureLoaded();
    const counts = new Map();
    let totalAssignments = 0;
    let totalSessions = 0;
    for (const list of Object.values(data.tagsBySession)) {
      if (!Array.isArray(list) || list.length === 0) continue;
      totalSessions += 1;
      for (const tag of list) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
        totalAssignments += 1;
      }
    }
    const cloud = [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    return {
      totalSessions,
      totalAssignments,
      distinctTags: cloud.length,
      cloud
    };
  }

  function snapshot() {
    ensureLoaded();
    const out = {};
    for (const [cid, list] of Object.entries(data.tagsBySession)) out[cid] = list.slice();
    return out;
  }

  function reload() {
    loaded = false;
    lastStatKey = '';
    return ensureLoaded();
  }

  return {
    filePath,
    legacyFilePaths,
    load: reload,
    reload,
    listTags,
    setTags,
    addTag,
    removeTag,
    deleteSession,
    renameTag,
    getTagCloud,
    snapshot
  };
}

function stripBase64Images(text) {
  return String(text == null ? '' : text).replace(
    /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]{120,}/g,
    '[inline-image]'
  );
}

function normalizeSearchStepType(step) {
  if (!step || typeof step !== 'object') return '';
  let raw = String(step.type || step.stepType || step.step_type || '').trim().toUpperCase();
  if (raw.startsWith('CORTEX_STEP_TYPE_')) {
    raw = raw.slice('CORTEX_STEP_TYPE_'.length);
  } else if (raw.startsWith('STEP_TYPE_')) {
    raw = raw.slice('STEP_TYPE_'.length);
  }
  if (raw) {
    if (USER_STEP_TYPE_ALIASES.has(raw)) return 'USER_INPUT';
    if (ASSISTANT_STEP_TYPE_ALIASES.has(raw)) return 'PLANNER_RESPONSE';
    return '';
  }
  const oneofCase = String(step.step && typeof step.step === 'object' ? (step.step.case || '') : '').trim();
  if (oneofCase) {
    const lowerCase = oneofCase.toLowerCase();
    if (lowerCase === 'userinput' || lowerCase === 'user_input') return 'USER_INPUT';
    if (lowerCase === 'plannerresponse' || lowerCase === 'planner_response') return 'PLANNER_RESPONSE';
    return '';
  }
  if (
    (step.userInput && typeof step.userInput === 'object')
    || (step.user_input && typeof step.user_input === 'object')
    || typeof step.userInput === 'string'
  ) {
    return 'USER_INPUT';
  }
  if (
    (step.plannerResponse && typeof step.plannerResponse === 'object')
    || (step.planner_response && typeof step.planner_response === 'object')
    || typeof step.plannerResponse === 'string'
  ) {
    return 'PLANNER_RESPONSE';
  }
  const role = String(step.role || step.author || '').trim().toLowerCase();
  if (role === 'user' || role === 'human') return 'USER_INPUT';
  if (role === 'assistant' || role === 'model' || role === 'planner') return 'PLANNER_RESPONSE';
  return '';
}

function joinStructuredSearchSegments(segments) {
  let acc = '';
  for (let i = 0; i < segments.length; i += 1) {
    const seg = String(segments[i] == null ? '' : segments[i]);
    if (!seg) continue;
    if (!acc) {
      acc = seg;
    } else if (acc.endsWith('\n') || seg.startsWith('\n') || /\s$/.test(acc) || /^\s/.test(seg)) {
      acc += seg;
    } else {
      acc += `\n${seg}`;
    }
  }
  return acc;
}

function collectStructuredSearchContent(value, bucket, depth = 0) {
  if (value == null || depth > 10) return;
  if (typeof value === 'string') {
    if (value.length > 0) bucket.texts.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      collectStructuredSearchContent(value[i], bucket, depth + 1);
    }
    return;
  }
  if (typeof value !== 'object') return;

  const kind = String(value.type || value.kind || '').trim().toLowerCase();
  if (
    kind === 'tool_use'
    || kind === 'tool_call'
    || kind === 'function_call'
    || kind === 'tool_result'
    || kind === 'function_response'
    || (value.functionCall && typeof value.functionCall === 'object')
    || (value.functionResponse && typeof value.functionResponse === 'object')
  ) {
    return;
  }

  if (value.thought === true || kind === 'thinking' || kind === 'thought' || kind === 'reasoning') {
    const tVal = value.thinking !== undefined
      ? value.thinking
      : (value.text !== undefined ? value.text : (value.content !== undefined ? value.content : value.summary));
    if (typeof tVal === 'string') {
      if (tVal.trim()) bucket.thinkingTexts.push(tVal.trim());
    } else if (tVal !== undefined && tVal !== value) {
      const sub = { texts: [], thinkingTexts: [] };
      collectStructuredSearchContent(tVal, sub, depth + 1);
      const joined = joinStructuredSearchSegments(sub.texts.concat(sub.thinkingTexts)).trim();
      if (joined) bucket.thinkingTexts.push(joined);
    }
    return;
  }

  if (
    kind === 'image'
    || kind === 'image_url'
    || kind === 'file'
    || kind === 'attachment'
    || kind === 'media'
    || value.fileData
    || value.inlineData
  ) {
    if (typeof value.text === 'string' && value.text.trim()) {
      bucket.texts.push(value.text);
    }
    return;
  }

  if (value.item && typeof value.item === 'object') {
    const itemCase = String(value.item.case || '').trim().toLowerCase();
    const itemPayload = value.item.value !== undefined
      ? value.item.value
      : (value.item.text !== undefined ? value.item.text : value.item);
    if (itemCase === 'thinking' || itemCase === 'thought') {
      const sub = { texts: [], thinkingTexts: [] };
      collectStructuredSearchContent(itemPayload, sub, depth + 1);
      const joined = joinStructuredSearchSegments(sub.texts.concat(sub.thinkingTexts)).trim();
      if (joined) bucket.thinkingTexts.push(joined);
    } else if (
      itemCase !== 'toolcall'
      && itemCase !== 'tool_call'
      && itemCase !== 'toolresult'
      && itemCase !== 'tool_result'
      && itemCase !== 'file'
      && itemCase !== 'image'
    ) {
      collectStructuredSearchContent(itemPayload, bucket, depth + 1);
    }
  }

  const localSeen = new Set();
  const pushText = (str) => {
    if (typeof str !== 'string' || str.length === 0) return;
    const key = str.trim();
    if (key && localSeen.has(key)) return;
    if (key) localSeen.add(key);
    bucket.texts.push(str);
  };

  pushText(value.modifiedResponse);
  pushText(value.modified_response);
  pushText(value.response);
  pushText(value.userResponse);
  pushText(value.user_response);
  pushText(value.query);
  pushText(value.prompt);
  pushText(value.text);
  pushText(value.markdown);
  pushText(value.chunk);
  if (typeof value.value === 'string') pushText(value.value);

  if (typeof value.thinking === 'string' && value.thinking.trim()) {
    bucket.thinkingTexts.push(value.thinking.trim());
  }
  if (typeof value.thought === 'string' && value.thought.trim()) {
    bucket.thinkingTexts.push(value.thought.trim());
  }

  if (value.content !== undefined && value.content !== value) {
    collectStructuredSearchContent(value.content, bucket, depth + 1);
  }
  if (Array.isArray(value.parts)) {
    collectStructuredSearchContent(value.parts, bucket, depth + 1);
  }
  if (Array.isArray(value.items)) {
    collectStructuredSearchContent(value.items, bucket, depth + 1);
  }
  if (value.message !== undefined && value.message !== value) {
    collectStructuredSearchContent(value.message, bucket, depth + 1);
  }
}

function cleanUserTextEnvelope(raw) {
  let body = String(raw == null ? '' : raw);
  body = body.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, ' ');
  const reqMatch = body.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  if (reqMatch) body = reqMatch[1];
  body = stripBase64Images(body);
  return body.trim();
}

function extractUserMessageText(raw) {
  if (raw == null || typeof raw !== 'object') {
    return cleanUserTextEnvelope(raw);
  }
  if (Array.isArray(raw)) {
    const bucket = { texts: [], thinkingTexts: [] };
    collectStructuredSearchContent(raw, bucket, 0);
    return cleanUserTextEnvelope(joinStructuredSearchSegments(bucket.texts));
  }
  const ui = (raw.userInput && typeof raw.userInput === 'object' ? raw.userInput : null)
    || (raw.user_input && typeof raw.user_input === 'object' ? raw.user_input : null)
    || (raw.step && raw.step.case === 'userInput' && raw.step.value && typeof raw.step.value === 'object' ? raw.step.value : null);

  const candidates = [];
  if (typeof raw.userInput === 'string') candidates.push(raw.userInput);
  if (typeof raw.user_input === 'string') candidates.push(raw.user_input);
  if (ui) {
    candidates.push(
      ui.userResponse,
      ui.user_response,
      ui.query,
      ui.prompt,
      ui.text,
      ui.items,
      ui.parts,
      ui.content,
      ui.message
    );
  }
  candidates.push(
    raw.userResponse,
    raw.user_response,
    raw.query,
    raw.prompt,
    raw.items,
    raw.parts,
    raw.content,
    raw.message,
    raw.text,
    raw.markdown
  );

  const segments = [];
  const seen = new Set();
  const pushSegment = (text) => {
    const cleaned = cleanUserTextEnvelope(text);
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    segments.push(cleaned);
  };

  for (let i = 0; i < candidates.length; i += 1) {
    const field = candidates[i];
    if (field == null) continue;
    if (typeof field === 'string') {
      pushSegment(field);
    } else {
      const bucket = { texts: [], thinkingTexts: [] };
      collectStructuredSearchContent(field, bucket, 0);
      pushSegment(joinStructuredSearchSegments(bucket.texts));
    }
  }

  if (segments.length === 0) {
    const fallbackBucket = { texts: [], thinkingTexts: [] };
    collectStructuredSearchContent(raw, fallbackBucket, 0);
    pushSegment(joinStructuredSearchSegments(fallbackBucket.texts));
  }
  return segments.join('\n').trim();
}

function cleanAssistantTextSegment(raw) {
  return stripBase64Images(String(raw == null ? '' : raw)).trim();
}

function extractAssistantMessageText(raw) {
  if (raw == null || typeof raw !== 'object') {
    return cleanAssistantTextSegment(raw);
  }
  if (Array.isArray(raw)) {
    const bucket = { texts: [], thinkingTexts: [] };
    collectStructuredSearchContent(raw, bucket, 0);
    return cleanAssistantTextSegment(
      joinStructuredSearchSegments(bucket.texts.concat(bucket.thinkingTexts))
    );
  }
  const pr = (raw.plannerResponse && typeof raw.plannerResponse === 'object' ? raw.plannerResponse : null)
    || (raw.planner_response && typeof raw.planner_response === 'object' ? raw.planner_response : null)
    || (raw.step && raw.step.case === 'plannerResponse' && raw.step.value && typeof raw.step.value === 'object' ? raw.step.value : null);

  const mainFields = [];
  if (typeof raw.plannerResponse === 'string') mainFields.push(raw.plannerResponse);
  if (typeof raw.planner_response === 'string') mainFields.push(raw.planner_response);
  if (pr) {
    mainFields.push(
      pr.modifiedResponse,
      pr.modified_response,
      pr.response,
      pr.text,
      pr.markdown,
      pr.items,
      pr.parts,
      pr.content,
      pr.message
    );
  }
  mainFields.push(
    raw.modifiedResponse,
    raw.modified_response,
    raw.response,
    raw.content,
    raw.parts,
    raw.items,
    raw.message,
    raw.text,
    raw.markdown
  );

  const thinkingFields = [];
  if (pr) {
    thinkingFields.push(pr.thinking);
    if (typeof pr.thought === 'string') thinkingFields.push(pr.thought);
  }
  thinkingFields.push(raw.thinking);
  if (typeof raw.thought === 'string') thinkingFields.push(raw.thought);

  const mainSegments = [];
  const seen = new Set();
  const deferredThinking = [];

  const pushUnique = (targetArr, text) => {
    const cleaned = cleanAssistantTextSegment(text);
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    targetArr.push(cleaned);
  };

  for (let i = 0; i < mainFields.length; i += 1) {
    const field = mainFields[i];
    if (field == null) continue;
    if (typeof field === 'string') {
      pushUnique(mainSegments, field);
    } else {
      const bucket = { texts: [], thinkingTexts: [] };
      collectStructuredSearchContent(field, bucket, 0);
      pushUnique(mainSegments, joinStructuredSearchSegments(bucket.texts));
      for (const th of bucket.thinkingTexts) deferredThinking.push(th);
    }
  }

  const thinkingSegments = [];
  for (const tf of thinkingFields) {
    if (tf == null) continue;
    if (typeof tf === 'string') {
      pushUnique(thinkingSegments, tf);
    } else {
      const bucket = { texts: [], thinkingTexts: [] };
      collectStructuredSearchContent(tf, bucket, 0);
      pushUnique(thinkingSegments, joinStructuredSearchSegments(bucket.texts.concat(bucket.thinkingTexts)));
    }
  }
  for (const th of deferredThinking) {
    pushUnique(thinkingSegments, th);
  }

  if (mainSegments.length === 0 && thinkingSegments.length === 0) {
    const fallbackBucket = { texts: [], thinkingTexts: [] };
    collectStructuredSearchContent(raw, fallbackBucket, 0);
    pushUnique(mainSegments, joinStructuredSearchSegments(fallbackBucket.texts));
    for (const th of fallbackBucket.thinkingTexts) pushUnique(thinkingSegments, th);
  }

  return mainSegments.concat(thinkingSegments).join('\n').trim();
}

function truncateIndexText(text, maxChars) {
  const s = String(text == null ? '' : text);
  const limit = Math.max(1, Number(maxChars) || DEFAULT_OPTIONS.maxMessageChars);
  if (s.length <= limit) return { text: s, truncated: false };
  let end = limit;
  const lastCode = s.charCodeAt(end - 1);
  if (lastCode >= 0xD800 && lastCode <= 0xDBFF) end -= 1;
  return { text: s.slice(0, end), truncated: true };
}

function isCjkCodePoint(code) {
  return (code >= 0x3400 && code <= 0x4DBF)
    || (code >= 0x4E00 && code <= 0x9FFF)
    || (code >= 0xF900 && code <= 0xFAFF)
    || (code >= 0x3040 && code <= 0x30FF)
    || (code >= 0xAC00 && code <= 0xD7AF);
}

function hasCjk(text) {
  return CJK_CHAR_RE.test(String(text == null ? '' : text));
}

function extractCjkBigrams(text) {
  const s = String(text == null ? '' : text);
  const out = new Set();
  let runStart = -1;
  const flushRun = (start, end) => {
    const length = end - start;
    if (length <= 0) return;
    if (length === 1) {
      out.add(s.slice(start, start + 1));
      return;
    }
    for (let i = start; i < end - 1; i += 1) out.add(s.slice(i, i + 2));
  };
  for (let i = 0; i < s.length; i += 1) {
    if (isCjkCodePoint(s.charCodeAt(i))) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      flushRun(runStart, i);
      runStart = -1;
    }
  }
  if (runStart >= 0) flushRun(runStart, s.length);
  return out;
}

function extractWordTokens(text) {
  const s = String(text == null ? '' : text).toLowerCase();
  if (!s) return new Set();
  const withoutCjk = s.replace(CJK_CHAR_GLOBAL_RE, ' ');
  const matches = withoutCjk.match(WORD_TOKEN_RE);
  return new Set(matches || []);
}

function parseTranscriptLineBuffer(lineBuf) {
  if (!lineBuf || lineBuf.length === 0) return null;
  let line = lineBuf.toString('utf8');
  if (line.charCodeAt(0) === 0xFEFF) line = line.slice(1);
  line = line.trim();
  if (!line) return null;
  try {
    const parsed = JSON.parse(line);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function streamTranscriptLines(filePath, readOptions = {}) {
  const fspImpl = readOptions.fsp || fsp;
  const startOffset = Math.max(0, Number(readOptions.startOffset) || 0);
  const endOffset = readOptions.endOffset != null ? Number(readOptions.endOffset) : null;
  const chunkSize = Math.max(1024, Number(readOptions.chunkSizeBytes) || DEFAULT_OPTIONS.chunkSizeBytes);
  const maxLineBytes = Math.max(1024, Number(readOptions.maxLineBytes) || DEFAULT_OPTIONS.maxLineBytes);
  const requireTrailingNewline = Boolean(readOptions.requireTrailingNewline);
  const scheduleYield = typeof readOptions.setImmediate === 'function' ? readOptions.setImmediate : setImmediate;

  const handle = await fspImpl.open(filePath, 'r');
  let pos = startOffset;
  let leftover = Buffer.alloc(0);
  let oversized = false;
  let skippedHugeLines = 0;
  let newOffset = startOffset;
  const steps = [];
  let lineCount = 0;

  try {
    while (true) {
      if (endOffset != null && pos >= endOffset) break;
      const want = endOffset != null ? Math.min(chunkSize, endOffset - pos) : chunkSize;
      if (want <= 0) break;
      const buf = Buffer.allocUnsafe(want);
      const readResult = await handle.read(buf, 0, want, pos);
      const bytesRead = Number(readResult && readResult.bytesRead) || 0;
      if (!bytesRead) break;
      pos += bytesRead;
      const chunk = buf.subarray(0, bytesRead);
      const data = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
      const dataAbsoluteStart = pos - data.length;
      let cursor = 0;
      while (true) {
        const nl = data.indexOf(0x0A, cursor);
        if (nl === -1) {
          leftover = data.subarray(cursor);
          break;
        }
        const lineBuf = data.subarray(cursor, nl);
        if (oversized) {
          oversized = false;
        } else if (lineBuf.length > maxLineBytes) {
          skippedHugeLines += 1;
        } else {
          const step = parseTranscriptLineBuffer(lineBuf);
          if (step) steps.push(step);
          lineCount += 1;
        }
        const lineEndOffset = dataAbsoluteStart + nl + 1;
        if (lineEndOffset > newOffset) newOffset = lineEndOffset;
        cursor = nl + 1;
      }
      if (leftover.length > maxLineBytes) {
        leftover = Buffer.alloc(0);
        oversized = true;
      }
      await new Promise((resolve) => scheduleYield(resolve));
    }

    if (leftover.length > 0 && !oversized) {
      if (requireTrailingNewline) {
      } else if (leftover.length <= maxLineBytes) {
        const step = parseTranscriptLineBuffer(leftover);
        if (step) steps.push(step);
        lineCount += 1;
        newOffset = Math.max(newOffset, pos);
      } else {
        skippedHugeLines += 1;
      }
    }
  } finally {
    try {
      await handle.close();
    } catch { }
  }

  return { steps, newOffset, skippedHugeLines, lineCount };
}

function resolveStepIndex(step, fallback) {
  if (!step || typeof step !== 'object') return fallback;
  const candidates = [
    step.step_index,
    step.stepIndex,
    step.metadata && step.metadata.sourceTrajectoryStepInfo && step.metadata.sourceTrajectoryStepInfo.stepIndex,
    step.metadata && step.metadata.stepIndex,
    step.metadata && step.metadata.step_index,
    step.index
  ];
  for (const raw of candidates) {
    if (raw != null && raw !== '' && Number.isFinite(Number(raw))) {
      return Math.trunc(Number(raw));
    }
  }
  return fallback;
}

function resolveStepTimestamp(step) {
  if (!step || typeof step !== 'object') return null;
  const candidates = [
    step.created_at,
    step.createdAt,
    step.timestamp,
    step.time,
    step.metadata && step.metadata.createdAt,
    step.metadata && step.metadata.created_at,
    step.metadata && step.metadata.timestamp,
    step.userInput && typeof step.userInput === 'object' ? step.userInput.createdAt : null,
    step.plannerResponse && typeof step.plannerResponse === 'object' ? step.plannerResponse.createdAt : null
  ];
  for (const cand of candidates) {
    const parsed = parseTimestampMs(cand);
    if (parsed != null) return parsed;
  }
  return null;
}

function pickWorkspaceHint(step) {
  if (!step || typeof step !== 'object') return '';
  const metaWorkspaces = step.metadata && Array.isArray(step.metadata.workspaces) ? step.metadata.workspaces : [];
  const firstMetaWs = metaWorkspaces[0] && typeof metaWorkspaces[0] === 'object' ? metaWorkspaces[0] : null;
  const candidates = [
    step.workspacePath,
    step.workspace_path,
    step.workspaceUri,
    step.workspace_uri,
    step.cwd,
    step.metadata && step.metadata.workspacePath,
    step.metadata && step.metadata.workspace_path,
    step.metadata && step.metadata.workspaceUri,
    step.metadata && step.metadata.workspace_uri,
    step.metadata && step.metadata.cwd,
    firstMetaWs && firstMetaWs.workspaceFolderAbsoluteUri,
    firstMetaWs && firstMetaWs.workspaceRoot,
    firstMetaWs && firstMetaWs.workspaceUri,
    step.userInput && typeof step.userInput === 'object' ? step.userInput.workspacePath : '',
    step.userInput && typeof step.userInput === 'object' ? step.userInput.workspaceUri : '',
    step.userInput && typeof step.userInput === 'object' ? step.userInput.cwd : ''
  ];
  for (const candidate of candidates) {
    if (candidate != null && String(candidate).trim()) return String(candidate).trim();
  }
  return '';
}

function normalizeWorkspacePath(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\//i, '');
    if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
    try {
      s = decodeURIComponent(s);
    } catch { }
  }
  return s.replace(/\\/g, '/').replace(/\/+$/, '');
}

function deriveProjectName(workspacePath) {
  const clean = normalizeWorkspacePath(workspacePath);
  if (!clean) return '';
  const parts = clean.split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : clean;
}

function firstNonEmptyString(...values) {
  for (const v of values) {
    if (v != null && String(v).trim()) return String(v).trim();
  }
  return '';
}

function setEntryTitle(entry, rawTitle, source) {
  const clean = String(rawTitle == null ? '' : rawTitle).replace(/\s+/g, ' ').trim();
  entry.title = clean || entry.cascadeId;
  entry.titleSource = source || 'cascade_id';
  entry.titleNorm = entry.title.toLowerCase();
  entry.titleTokens = extractWordTokens(entry.titleNorm);
  entry.titleBigrams = extractCjkBigrams(entry.titleNorm);
}

function recomputeLastActivity(entry) {
  const candidates = [];
  if (Number.isFinite(entry.lastMessageAt) && entry.lastMessageAt > 0) candidates.push(entry.lastMessageAt);
  if (Number.isFinite(entry.metaUpdatedAt) && entry.metaUpdatedAt > 0) candidates.push(entry.metaUpdatedAt);
  if (candidates.length) {
    entry.lastActivityAt = Math.max(...candidates);
    return;
  }
  if (Number.isFinite(entry.createdAt) && entry.createdAt > 0) {
    entry.lastActivityAt = entry.createdAt;
    return;
  }
  entry.lastActivityAt = entry.mtimeMs || entry.indexedAt || 0;
}

function registerMessagePostings(entry, messageIndex, message) {
  for (const token of message.tokens) {
    let set = entry.wordPostings.get(token);
    if (!set) {
      set = new Set();
      entry.wordPostings.set(token, set);
    }
    set.add(messageIndex);
  }
  for (const bigram of message.bigrams) {
    let set = entry.bigramPostings.get(bigram);
    if (!set) {
      set = new Set();
      entry.bigramPostings.set(bigram, set);
    }
    set.add(messageIndex);
  }
}

function appendMessageToEntry(entry, { role, text, stepIndex, turnIndex, createdAt, truncated }, options = {}) {
  const maxMessages = Math.max(1, Number(options.maxMessagesPerSession) || DEFAULT_OPTIONS.maxMessagesPerSession);
  if (entry.messages.length >= maxMessages) {
    entry.cappedMessageCount = (entry.cappedMessageCount || 0) + 1;
    return null;
  }
  const normalized = text.toLowerCase();
  const message = {
    stepIndex,
    turnIndex,
    role,
    createdAt,
    text,
    truncated: Boolean(truncated),
    norm: normalized,
    tokens: extractWordTokens(normalized),
    bigrams: extractCjkBigrams(normalized)
  };
  const messageIndex = entry.messages.length;
  entry.messages.push(message);
  registerMessagePostings(entry, messageIndex, message);
  if (truncated) entry.truncatedMessages += 1;
  if (createdAt != null) {
    if (entry.firstMessageAt == null || createdAt < entry.firstMessageAt) {
      entry.firstMessageAt = createdAt;
      entry.createdAt = entry.createdAt == null ? createdAt : Math.min(entry.createdAt, createdAt);
    }
    if (entry.lastMessageAt == null || createdAt > entry.lastMessageAt) entry.lastMessageAt = createdAt;
  }
  return message;
}

function appendStepToEntry(entry, step, options = {}) {
  if (!step || typeof step !== 'object') return null;
  const type = normalizeSearchStepType(step);
  if (type !== 'USER_INPUT' && type !== 'PLANNER_RESPONSE') return null;

  const stepIndex = resolveStepIndex(step, entry.stepCursor + 1);
  if (stepIndex > entry.stepCursor) entry.stepCursor = stepIndex;
  const createdAt = resolveStepTimestamp(step);
  const workspaceHint = pickWorkspaceHint(step);
  if (workspaceHint && !entry.workspaceHint) entry.workspaceHint = workspaceHint;

  if (type === 'USER_INPUT') {
    const body = extractUserMessageText(step);
    if (!body || /^Error: The stream was interrupted/i.test(body)) return null;
    entry.turnCounter += 1;
    if (!entry.titleFromUser) {
      const firstLine = body.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || '';
      if (firstLine) entry.titleFromUser = firstLine.slice(0, 60);
    }
    const limited = truncateIndexText(body, options.maxMessageChars);
    return appendMessageToEntry(entry, {
      role: 'user',
      text: limited.text,
      stepIndex,
      turnIndex: entry.turnCounter,
      createdAt,
      truncated: limited.truncated
    }, options);
  }

  const body = extractAssistantMessageText(step);
  if (!body) return null;
  const limited = truncateIndexText(body, options.maxMessageChars);
  return appendMessageToEntry(entry, {
    role: 'assistant',
    text: limited.text,
    stepIndex,
    turnIndex: entry.turnCounter || 0,
    createdAt,
    truncated: limited.truncated
  }, options);
}

async function readTailAnchor(filePath, endOffset, fspImpl = fsp) {
  const end = Number(endOffset) || 0;
  if (end <= 0) {
    return { endOffset: 0, length: 0, hash: '', endsWithNewline: false };
  }
  const start = Math.max(0, end - APPEND_ANCHOR_BYTES);
  const want = end - start;
  const handle = await fspImpl.open(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(want);
    let totalRead = 0;
    while (totalRead < want) {
      const readRes = await handle.read(buf, totalRead, want - totalRead, start + totalRead);
      const bytesRead = Number(readRes && readRes.bytesRead) || 0;
      if (bytesRead <= 0) break;
      totalRead += bytesRead;
    }
    if (totalRead !== want) return null;
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      endOffset: end,
      length: want,
      hash,
      endsWithNewline: buf[want - 1] === 0x0A
    };
  } finally {
    try {
      await handle.close();
    } catch { }
  }
}

function createEmptyEntry({ cascadeId, transcriptPath, size, mtimeMs, now }) {
  return {
    cascadeId,
    transcriptPath,
    fileSize: size,
    mtimeMs,
    tailAnchor: null,
    title: cascadeId,
    titleSource: 'cascade_id',
    titleNorm: cascadeId.toLowerCase(),
    titleTokens: extractWordTokens(cascadeId),
    titleBigrams: extractCjkBigrams(cascadeId),
    titleFromUser: '',
    workspaceHint: '',
    projectName: '',
    projectPath: '',
    workspacePath: '',
    messages: [],
    wordPostings: new Map(),
    bigramPostings: new Map(),
    stepCursor: -1,
    turnCounter: 0,
    truncatedMessages: 0,
    cappedMessageCount: 0,
    skippedHugeLines: 0,
    firstMessageAt: null,
    lastMessageAt: null,
    metaUpdatedAt: null,
    createdAt: null,
    lastActivityAt: mtimeMs || now || 0,
    indexedAt: now || 0,
    lastIndexMode: 'full'
  };
}

function applyDescriptorMetadata(entry, descriptor) {
  const d = descriptor && typeof descriptor === 'object' ? descriptor : {};
  const explicitTitle = firstNonEmptyString(d.title, d.sessionTitle, d.summary, d.name);
  if (explicitTitle) {
    if (entry.titleSource !== 'metadata' || entry.title !== explicitTitle.replace(/\s+/g, ' ').trim()) {
      setEntryTitle(entry, explicitTitle, 'metadata');
    }
  } else if (entry.titleFromUser && (entry.titleSource === 'cascade_id' || !entry.titleSource)) {
    setEntryTitle(entry, entry.titleFromUser, 'first_user');
  } else if (!entry.title) {
    setEntryTitle(entry, entry.cascadeId, 'cascade_id');
  }

  const workspaceRaw = firstNonEmptyString(
    d.projectPath,
    d.workspacePath,
    d.workspace,
    d.workspaceDir,
    d.cwd,
    d.projectRoot,
    d.workspaceUri,
    d.workspaceFolderAbsoluteUri,
    entry.workspaceHint
  );
  const workspacePath = normalizeWorkspacePath(workspaceRaw);
  if (workspacePath) {
    entry.workspacePath = workspacePath;
    entry.projectPath = workspacePath;
    if (!entry.projectName) entry.projectName = deriveProjectName(workspacePath);
  }
  const explicitProjectName = firstNonEmptyString(
    d.projectName,
    typeof d.project === 'string' ? d.project : '',
    d.projectDirName
  );
  if (explicitProjectName) entry.projectName = explicitProjectName;
  else if (workspacePath) entry.projectName = deriveProjectName(workspacePath);

  const updatedAt = parseTimestampMs(
    d.updatedAt != null ? d.updatedAt
      : (d.lastActivityAt != null ? d.lastActivityAt : d.lastMessageAt)
  );
  if (updatedAt) entry.metaUpdatedAt = updatedAt;
  const createdAt = parseTimestampMs(d.createdAt);
  if (createdAt) entry.createdAt = entry.createdAt == null ? createdAt : Math.min(entry.createdAt, createdAt);
  recomputeLastActivity(entry);
}

function extractVisibleDirEntryNames(entries, limit) {
  if (!Array.isArray(entries)) return [];
  const out = [];
  for (let i = 0; i < entries.length && out.length < limit; i += 1) {
    const item = entries[i];
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean && !clean.startsWith('.')) out.push(clean);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    if (!name || name.startsWith('.')) continue;
    const isDir = typeof item.isDirectory === 'function' ? item.isDirectory() : true;
    const isLink = typeof item.isSymbolicLink === 'function' ? item.isSymbolicLink() : false;
    if (isDir || isLink) out.push(name);
  }
  return out;
}

function expandGeminiRootsFromHomeCandidate(rawHomePath, platform) {
  const normalized = resolveCrossPlatformPathForSearch(rawHomePath, platform);
  if (!normalized) return [];
  const lower = normalized.replace(/\\/g, '/').toLowerCase();
  if (lower.endsWith('/.gemini/antigravity') || lower.endsWith('/.gemini/antigravity-cli')) {
    return [normalized];
  }
  if (lower.endsWith('/.gemini')) {
    return [
      joinCrossPlatformPath(normalized, 'antigravity'),
      joinCrossPlatformPath(normalized, 'antigravity-cli')
    ];
  }
  return [
    joinCrossPlatformPath(normalized, '.gemini', 'antigravity'),
    joinCrossPlatformPath(normalized, '.gemini', 'antigravity-cli')
  ];
}

function getWslSearchScanCacheMap(fsImpl) {
  const keyObj = fsImpl && (typeof fsImpl === 'object' || typeof fsImpl === 'function') ? fsImpl : fs;
  let map = WSL_SCAN_CACHE_BY_FS.get(keyObj);
  if (!map) {
    map = new Map();
    WSL_SCAN_CACHE_BY_FS.set(keyObj, map);
  }
  return map;
}

function hasExplicitIsolationRootOptions(options = {}) {
  if (!options || typeof options !== 'object') return false;
  const singleKeys = [
    'appDataDir',
    'root',
    'agDir',
    'brainRoot',
    'brainDir',
    'conversationsRoot'
  ];
  for (const k of singleKeys) {
    if (typeof options[k] === 'string' && options[k].trim()) return true;
  }
  const arrayKeys = [
    'appDataDirs',
    'roots',
    'agDirs',
    'brainRoots',
    'brainDirs',
    'conversationsRoots'
  ];
  for (const k of arrayKeys) {
    if (Array.isArray(options[k]) && options[k].some((v) => typeof v === 'string' && v.trim())) return true;
  }
  return false;
}

function shouldProbeWslSessionRoots(options = {}, hasExplicitIsolationRoots = false) {
  const opts = options && typeof options === 'object' ? options : {};
  const env = opts.env || process.env || {};
  if (opts.includeWsl === false || String(env.AG_DISABLE_WSL_SCAN || process.env.AG_DISABLE_WSL_SCAN || '').trim() === '1') {
    return false;
  }
  const hasExplicitWslFixture = (Array.isArray(opts.wslUncRoots) && opts.wslUncRoots.length > 0)
    || (Array.isArray(opts.wslHomes) && opts.wslHomes.length > 0)
    || (Array.isArray(opts.wslRoots) && opts.wslRoots.length > 0);
  if (hasExplicitIsolationRoots) {
    return Boolean(opts.includeWsl === true || hasExplicitWslFixture);
  }

  const probePaths = [
    opts.homeDir,
    opts.stateDir,
    env.AG_DIR,
    env.ANTIGRAVITY_APP_DATA_DIR,
    opts.env && opts.env.USERPROFILE,
    opts.env && opts.env.HOME
  ];
  if (probePaths.some((p) => isMemoryOrVirtualPath(p)) && !hasExplicitWslFixture && opts.includeWsl !== true) {
    return false;
  }

  if (hasExplicitWslFixture) return true;

  const fsImpl = opts.fs || fs;
  const hasCustomFs = Boolean(opts.fs && opts.fs !== fs);
  const inTestEnv = isSearchTestEnvironment(env);

  if (opts.includeWsl === true) {
    if (inTestEnv && !hasCustomFs) return false;
    return true;
  }

  if (inTestEnv) return false;

  const explicitIsolationIndicators = [
    opts.homeDir,
    opts.stateDir,
    env.AG_DIR,
    env.ANTIGRAVITY_APP_DATA_DIR,
    opts.env && opts.env.USERPROFILE,
    opts.env && opts.env.HOME
  ].filter((p) => typeof p === 'string' && p.trim());
  if (explicitIsolationIndicators.some((p) => isPathUnderIsolatedTemp(p, env, fsImpl))) {
    return false;
  }
  return true;
}

function collectReadOnlyWslAppDataRootsSync(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env || {};
  const fsImpl = opts.fs || fs;
  const nowFn = typeof opts.now === 'function' ? opts.now : Date.now;
  const out = [];
  const seen = new Set();
  const pushRoot = (p) => {
    const normalized = resolveCrossPlatformPathForSearch(p, platform);
    if (!normalized) return;
    const key = normalizeDirCompareKey(normalized, platform);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(normalized);
  };

  const safeExistsDir = (target) => {
    if (!target) return false;
    try {
      if (typeof fsImpl.statSync === 'function') {
        const st = fsImpl.statSync(target);
        return Boolean(st && typeof st.isDirectory === 'function' ? st.isDirectory() : true);
      }
      return typeof fsImpl.existsSync === 'function' ? Boolean(fsImpl.existsSync(target)) : false;
    } catch {
      try {
        return typeof fsImpl.existsSync === 'function' ? Boolean(fsImpl.existsSync(target)) : false;
      } catch {
        return false;
      }
    }
  };

  const scanLinuxUserHome = (userHome, sink) => {
    const geminiDir = joinCrossPlatformPath(userHome, '.gemini');
    if (!safeExistsDir(geminiDir)) return;
    const agDir = joinCrossPlatformPath(geminiDir, 'antigravity');
    const cliDir = joinCrossPlatformPath(geminiDir, 'antigravity-cli');
    if (safeExistsDir(agDir)) sink(agDir);
    if (safeExistsDir(cliDir)) sink(cliDir);
  };

  const scanDistroRoot = (distroRoot, budgetExceeded, sink) => {
    if (!distroRoot || budgetExceeded()) return;
    const homeRoot = joinCrossPlatformPath(distroRoot, 'home');
    let users = [];
    try {
      if (typeof fsImpl.readdirSync === 'function') {
        users = extractVisibleDirEntryNames(fsImpl.readdirSync(homeRoot, { withFileTypes: true }), MAX_WSL_HOMES_PER_DISTRO);
      }
    } catch {
      users = [];
    }
    for (let i = 0; i < users.length; i += 1) {
      if (budgetExceeded()) break;
      scanLinuxUserHome(joinCrossPlatformPath(homeRoot, users[i]), sink);
    }
    if (!budgetExceeded()) {
      scanLinuxUserHome(joinCrossPlatformPath(distroRoot, 'root'), sink);
    }
  };

  if (Array.isArray(opts.wslHomes)) {
    for (const h of opts.wslHomes) {
      for (const cand of expandGeminiRootsFromHomeCandidate(h, platform)) {
        if (safeExistsDir(cand)) pushRoot(cand);
      }
    }
  }

  if (Array.isArray(opts.wslRoots)) {
    for (const distroRoot of opts.wslRoots) {
      const cleanRoot = resolveCrossPlatformPathForSearch(distroRoot, platform);
      if (!cleanRoot) continue;
      scanDistroRoot(cleanRoot, () => false, pushRoot);
    }
  }

  const hasExplicitUncRoots = Array.isArray(opts.wslUncRoots) && opts.wslUncRoots.length > 0;
  const shouldScanUnc = platform === 'win32' || hasExplicitUncRoots;
  const ttlMs = Number.isFinite(Number(opts.wslCacheTtlMs)) && Number(opts.wslCacheTtlMs) >= 0
    ? Number(opts.wslCacheTtlMs)
    : DEFAULT_WSL_SCAN_CACHE_TTL_MS;
  const budgetMs = Number.isFinite(Number(opts.wslSyncBudgetMs)) && Number(opts.wslSyncBudgetMs) > 0
    ? Number(opts.wslSyncBudgetMs)
    : DEFAULT_WSL_SCAN_BUDGET_MS;

  if (shouldScanUnc) {
    const uncRoots = hasExplicitUncRoots
      ? opts.wslUncRoots.map((r) => String(r || '').trim()).filter(Boolean)
      : ['\\\\wsl.localhost', '\\\\wsl$'];
    const explicitDistros = Array.isArray(opts.wslDistros) && opts.wslDistros.length > 0
      ? opts.wslDistros.map((d) => String(d || '').trim()).filter((d) => d && !IGNORED_WSL_DISTRO_RE.test(d))
      : null;
    const cacheKey = `unc|${platform}|${uncRoots.join(',')}|${explicitDistros ? explicitDistros.join(',') : '*'}`;
    const cacheMap = getWslSearchScanCacheMap(fsImpl);
    const nowMs = nowFn();

    if (!opts.forceWslRefresh && ttlMs > 0) {
      const cached = cacheMap.get(cacheKey);
      if (cached && cached.expiresAt > nowMs) {
        for (const d of cached.dirs) pushRoot(d);
        return out;
      }
    }

    const discovered = [];
    const discoveredSeen = new Set();
    const pushDiscovered = (dir) => {
      const norm = resolveCrossPlatformPathForSearch(dir, platform);
      if (!norm) return;
      const key = normalizeDirCompareKey(norm, platform);
      if (!key || discoveredSeen.has(key)) return;
      discoveredSeen.add(key);
      discovered.push(norm);
    };

    const startedAt = nowFn();
    const budgetExceeded = () => (nowFn() - startedAt) >= budgetMs;
    let listedFromDefaultUnc = false;

    for (let uIdx = 0; uIdx < uncRoots.length; uIdx += 1) {
      if (budgetExceeded()) break;
      if (!hasExplicitUncRoots && uIdx > 0 && listedFromDefaultUnc) break;
      const uncRoot = uncRoots[uIdx];
      let distros = explicitDistros;
      if (!distros) {
        try {
          if (typeof fsImpl.readdirSync === 'function') {
            const rawEntries = fsImpl.readdirSync(uncRoot, { withFileTypes: true });
            distros = extractVisibleDirEntryNames(rawEntries, MAX_WSL_DISTROS_SCAN)
              .filter((name) => !IGNORED_WSL_DISTRO_RE.test(name));
            if (distros.length > 0) listedFromDefaultUnc = true;
          } else {
            distros = [];
          }
        } catch {
          distros = [];
        }
      }
      for (let dIdx = 0; dIdx < distros.length && dIdx < MAX_WSL_DISTROS_SCAN; dIdx += 1) {
        if (budgetExceeded()) break;
        const distroRoot = joinCrossPlatformPath(uncRoot, distros[dIdx]);
        scanDistroRoot(distroRoot, budgetExceeded, pushDiscovered);
      }
    }

    if (ttlMs > 0) {
      cacheMap.set(cacheKey, {
        expiresAt: nowFn() + ttlMs,
        dirs: discovered.slice()
      });
    }
    for (const d of discovered) pushRoot(d);
  } else if (platform === 'linux' && wslBridgeUtils && typeof wslBridgeUtils.probeWindowsHostPathsFromWsl === 'function') {
    try {
      const probe = wslBridgeUtils.probeWindowsHostPathsFromWsl({
        platform,
        env,
        homeDir: opts.homeDir,
        fs: fsImpl
      });
      if (probe && probe.runtime && probe.runtime.isWsl && probe.winUserProfileWsl) {
        for (const cand of expandGeminiRootsFromHomeCandidate(probe.winUserProfileWsl, platform)) {
          if (safeExistsDir(cand)) pushRoot(cand);
        }
      }
    } catch { }
  }

  return out;
}

function collectExplicitBrainAndConversationDirs(options = {}, platform = process.platform) {
  const brainDirs = [];
  const derivedAppRoots = [];
  const seenBrain = new Set();
  const seenApp = new Set();

  const pushBrain = (p) => {
    const resolved = resolveCrossPlatformPathForSearch(p, platform);
    if (!resolved) return;
    const key = normalizeDirCompareKey(resolved, platform);
    if (!key || seenBrain.has(key)) return;
    seenBrain.add(key);
    brainDirs.push(resolved);
  };
  const pushApp = (p) => {
    const resolved = resolveCrossPlatformPathForSearch(p, platform);
    if (!resolved) return;
    const key = normalizeDirCompareKey(resolved, platform);
    if (!key || seenApp.has(key)) return;
    seenApp.add(key);
    derivedAppRoots.push(resolved);
  };

  const rawBrains = [
    options.brainRoot,
    options.brainDir,
    ...(Array.isArray(options.brainRoots) ? options.brainRoots : []),
    ...(Array.isArray(options.brainDirs) ? options.brainDirs : [])
  ];
  for (const b of rawBrains) {
    if (typeof b === 'string' && b.trim()) pushBrain(b);
  }

  const rawConvs = [
    options.conversationsRoot,
    ...(Array.isArray(options.conversationsRoots) ? options.conversationsRoots : [])
  ];
  for (const c of rawConvs) {
    if (typeof c !== 'string' || !c.trim()) continue;
    const resolvedConv = resolveCrossPlatformPathForSearch(c, platform);
    if (!resolvedConv) continue;
    const baseName = path.basename(resolvedConv.replace(/[\\/]+$/, '')).toLowerCase();
    if (baseName === 'conversations') {
      const parentDir = isWindowsUncPath(resolvedConv) || /^[A-Za-z]:[\\/]/.test(resolvedConv)
        ? path.win32.dirname(resolvedConv)
        : (process.platform === 'win32' && resolvedConv.startsWith('/') ? path.posix.dirname(resolvedConv) : path.dirname(resolvedConv));
      if (parentDir && parentDir !== resolvedConv) pushApp(parentDir);
    } else {
      pushApp(resolvedConv);
      pushBrain(resolvedConv);
    }
  }

  return { brainDirs, derivedAppRoots };
}

function resolveAppDataRoots(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const platform = opts.platform || process.platform;
  const roots = [];
  const seen = new Set();
  const push = (p) => {
    if (!p || typeof p !== 'string') return;
    const resolved = resolveCrossPlatformPathForSearch(p, platform);
    if (!resolved) return;
    const key = normalizeDirCompareKey(resolved, platform);
    if (!key || seen.has(key)) return;
    seen.add(key);
    roots.push(resolved);
  };

  if (Array.isArray(opts.appDataDirs)) opts.appDataDirs.forEach(push);
  if (opts.appDataDir) push(opts.appDataDir);
  if (opts.root) push(opts.root);
  if (Array.isArray(opts.roots)) opts.roots.forEach(push);
  if (opts.agDir) push(opts.agDir);
  if (Array.isArray(opts.agDirs)) opts.agDirs.forEach(push);

  const { brainDirs, derivedAppRoots } = collectExplicitBrainAndConversationDirs(opts, platform);
  derivedAppRoots.forEach(push);

  const hasExplicitIsolationRoots = hasExplicitIsolationRootOptions(opts);
  const hasExplicitSessions = Array.isArray(opts.sessions) && opts.sessions.length > 0;
  const hasExplicitTranscripts = Array.isArray(opts.transcripts) && opts.transcripts.length > 0;
  const hasExplicitMetadata = opts.metadata && typeof opts.metadata === 'object'
    && Object.keys(opts.metadata).length > 0;
  const autoDetect = opts.autoDetect === true
    || (opts.autoDetect !== false
      && !hasExplicitIsolationRoots
      && roots.length === 0
      && brainDirs.length === 0
      && !hasExplicitSessions
      && !hasExplicitTranscripts
      && !hasExplicitMetadata);

  if (autoDetect) {
    const env = opts.env || process.env || {};
    if (env.AG_DIR) push(env.AG_DIR);
    if (env.ANTIGRAVITY_APP_DATA_DIR) push(env.ANTIGRAVITY_APP_DATA_DIR);
    const explicitEnvHome = opts.env && (opts.env.USERPROFILE || opts.env.HOME)
      ? String(opts.env.USERPROFILE || opts.env.HOME).trim()
      : '';
    const home = opts.homeDir || explicitEnvHome || env.USERPROFILE || env.HOME || os.homedir();
    if (home) {
      push(joinCrossPlatformPath(home, '.gemini', 'antigravity'));
      push(joinCrossPlatformPath(home, '.gemini', 'antigravity-cli'));
    }
  }

  if ((autoDetect || opts.includeWsl === true) && shouldProbeWslSessionRoots(opts, hasExplicitIsolationRoots)) {
    const wslRoots = collectReadOnlyWslAppDataRootsSync(opts);
    wslRoots.forEach(push);
  }

  return roots;
}

function locateTranscriptInBrainDir(cascadeId, brainDir, fsImpl = fs) {
  const candidates = [
    joinCrossPlatformPath(brainDir, cascadeId, '.system_generated', 'logs', 'transcript.jsonl'),
    joinCrossPlatformPath(brainDir, cascadeId, 'transcript.jsonl')
  ];
  for (const candidate of candidates) {
    try {
      if (fsImpl.existsSync(candidate)) return candidate;
    } catch { }
  }
  return null;
}

function locateTranscriptInRoot(cascadeId, rootDir, fsImpl = fs) {
  const brainDir = joinCrossPlatformPath(rootDir, 'brain');
  return locateTranscriptInBrainDir(cascadeId, brainDir, fsImpl);
}

function locateTranscriptForCascade(cascadeId, roots, fsImpl = fs, extraBrainDirs = []) {
  for (const rootDir of Array.isArray(roots) ? roots : []) {
    const hit = locateTranscriptInRoot(cascadeId, rootDir, fsImpl);
    if (hit) return hit;
  }
  for (const brainDir of Array.isArray(extraBrainDirs) ? extraBrainDirs : []) {
    const directHit = locateTranscriptInBrainDir(cascadeId, brainDir, fsImpl);
    if (directHit) return directHit;
    const nestedHit = locateTranscriptInRoot(cascadeId, brainDir, fsImpl);
    if (nestedHit) return nestedHit;
  }
  return null;
}

function discoverTranscriptJobs(options = {}) {
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const roots = resolveAppDataRoots(options);
  const { brainDirs: explicitBrainDirs } = collectExplicitBrainAndConversationDirs(options, platform);
  const jobs = new Map();

  const put = (desc) => {
    const cid = normalizeCascadeId(desc && desc.cascadeId);
    if (!cid) return;
    const prev = jobs.get(cid) || {};
    const merged = { ...prev };
    for (const [key, value] of Object.entries(desc)) {
      if (value !== undefined && value !== null && value !== '') merged[key] = value;
      else if (!(key in merged)) merged[key] = value;
    }
    merged.cascadeId = cid;
    jobs.set(cid, merged);
  };

  if (Array.isArray(options.sessions)) {
    for (const item of options.sessions) {
      if (!item || typeof item !== 'object') continue;
      const cid = normalizeCascadeId(item.cascadeId || item.id || item.sessionId);
      if (!cid) continue;
      put({ ...item, cascadeId: cid });
    }
  }
  if (Array.isArray(options.transcripts)) {
    for (const item of options.transcripts) {
      if (!item) continue;
      if (typeof item === 'string') {
        const base = path.basename(item, '.jsonl');
        put({ cascadeId: base, transcriptPath: resolveCrossPlatformPathForSearch(item, platform) });
      } else if (typeof item === 'object') {
        const cid = normalizeCascadeId(item.cascadeId || item.id);
        if (!cid) continue;
        put({ ...item, cascadeId: cid, transcriptPath: item.transcriptPath || item.path });
      }
    }
  }
  if (options.metadata && typeof options.metadata === 'object') {
    for (const [rawCid, meta] of Object.entries(options.metadata)) {
      const cid = normalizeCascadeId(rawCid);
      if (!cid) continue;
      put({ ...(meta && typeof meta === 'object' ? meta : {}), cascadeId: cid });
    }
  }

  for (const rootDir of roots) {
    const brainDir = joinCrossPlatformPath(rootDir, 'brain');
    let names = [];
    try {
      names = fsImpl.readdirSync(brainDir);
    } catch {
      continue;
    }
    for (const entry of Array.isArray(names) ? names : []) {
      const rawName = typeof entry === 'string' ? entry : (entry && typeof entry.name === 'string' ? entry.name : '');
      const cid = normalizeCascadeId(rawName);
      if (!cid) continue;
      if (jobs.has(cid) && jobs.get(cid).transcriptPath) continue;
      const transcriptPath = locateTranscriptInBrainDir(cid, brainDir, fsImpl);
      if (!transcriptPath) continue;
      put({ cascadeId: cid, transcriptPath, rootDir });
    }
  }

  for (const brainDir of explicitBrainDirs) {
    const candidateDirs = [brainDir, joinCrossPlatformPath(brainDir, 'brain')];
    for (const scanDir of candidateDirs) {
      let names = [];
      try {
        names = fsImpl.readdirSync(scanDir);
      } catch {
        continue;
      }
      for (const entry of Array.isArray(names) ? names : []) {
        const rawName = typeof entry === 'string' ? entry : (entry && typeof entry.name === 'string' ? entry.name : '');
        const cid = normalizeCascadeId(rawName);
        if (!cid) continue;
        if (jobs.has(cid) && jobs.get(cid).transcriptPath) continue;
        const transcriptPath = locateTranscriptInBrainDir(cid, scanDir, fsImpl);
        if (!transcriptPath) continue;
        put({ cascadeId: cid, transcriptPath, rootDir: brainDir });
      }
    }
  }

  for (const [cid, job] of [...jobs.entries()]) {
    if (job.transcriptPath) {
      jobs.set(cid, { ...job, transcriptPath: resolveCrossPlatformPathForSearch(String(job.transcriptPath), platform) });
      continue;
    }
    const located = locateTranscriptForCascade(cid, roots, fsImpl, explicitBrainDirs);
    if (located) jobs.set(cid, { ...job, transcriptPath: located });
  }
  return jobs;
}

function buildQueryTerm(raw, typeHint) {
  const normalized = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!normalized) return null;
  let type = typeHint || '';
  if (!type) {
    if (hasCjk(normalized)) type = 'cjk';
    else if (PURE_WORD_RE.test(normalized)) type = 'word';
    else type = 'substring';
  } else if (type === 'word' && (hasCjk(normalized) || !PURE_WORD_RE.test(normalized))) {
    type = hasCjk(normalized) ? 'cjk' : 'substring';
  }
  return { raw: String(raw), normalized, type };
}

function parseKeywordQuery(rawKeyword) {
  const text = String(rawKeyword == null ? '' : rawKeyword).trim();
  const tags = [];
  const phrases = [];
  const words = [];
  const projectFilters = [];
  if (!text) return { raw: text, tags, phrases, words, projectFilters };

  const pushPart = (part) => {
    const p = String(part || '').trim();
    if (!p) return;
    if (p.startsWith('#')) {
      const tag = normalizeTag(p);
      if (tag) tags.push(tag);
      return;
    }
    const projectMatch = p.match(/^(?:project|项目)\s*[:：]\s*(.+)$/i);
    if (projectMatch) {
      const value = projectMatch[1].trim().replace(/^["'“”「」]+|["'“”「」]+$/g, '');
      if (value) projectFilters.push(value.toLowerCase());
      return;
    }
    words.push(p);
  };

  let current = '';
  const flush = () => {
    if (current) {
      pushPart(current);
      current = '';
    }
  };
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (ch === '"' || ch === '“' || ch === '「') {
      flush();
      const closeChar = ch === '"' ? '"' : (ch === '“' ? '”' : '」');
      const closeIdx = text.indexOf(closeChar, i + 1);
      if (closeIdx === -1) {
        current += ch;
        i += 1;
        continue;
      }
      const phrase = text.slice(i + 1, closeIdx).trim().toLowerCase();
      if (phrase) phrases.push(phrase);
      i = closeIdx + 1;
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  flush();
  return {
    raw: text,
    tags: dedupeStrings(tags),
    phrases: dedupeStrings(phrases),
    words: dedupeStrings(words),
    projectFilters: dedupeStrings(projectFilters)
  };
}

function normalizeQuerySpec(rawSpec) {
  const spec = rawSpec && typeof rawSpec === 'object'
    ? rawSpec
    : { keyword: rawSpec == null ? '' : String(rawSpec) };
  const rawKeyword = spec.keyword != null ? spec.keyword : (spec.query != null ? spec.query : '');
  const parsed = parseKeywordQuery(rawKeyword);
  const explicitTags = normalizeTagList(spec.tags);
  const tags = dedupeStrings([...parsed.tags, ...explicitTags]);

  const projectFilters = parsed.projectFilters.slice();
  const pushProject = (value) => {
    const v = String(value == null ? '' : value).trim().toLowerCase();
    if (v) projectFilters.push(v);
  };
  if (Array.isArray(spec.project)) spec.project.forEach(pushProject);
  else if (spec.project != null) pushProject(spec.project);

  const now = spec.now != null && parseTimestampMs(spec.now) != null
    ? parseTimestampMs(spec.now)
    : Date.now();
  const limitRaw = Number(spec.limit);
  const offsetRaw = Number(spec.offset);
  const maxHitsRaw = Number(spec.maxHitsPerSession);
  const timeRange = spec.timeRange !== undefined
    ? spec.timeRange
    : (spec.time_range !== undefined ? spec.time_range : spec.range);

  return {
    keyword: parsed.raw,
    tags,
    phrases: parsed.phrases,
    words: parsed.words,
    projectFilters: dedupeStrings(projectFilters),
    timeRange,
    now,
    limit: Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : null,
    offset: Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0,
    maxHitsPerSession: Number.isFinite(maxHitsRaw) && maxHitsRaw > 0 ? Math.floor(maxHitsRaw) : null
  };
}

function escapeRegExp(text) {
  return String(text == null ? '' : text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findSubstringOccurrences(lowerText, needle, limit = 40) {
  const out = [];
  if (!needle) return out;
  let from = 0;
  while (out.length < limit) {
    const idx = lowerText.indexOf(needle, from);
    if (idx === -1) break;
    out.push({ start: idx, end: idx + needle.length });
    from = idx + Math.max(1, needle.length);
  }
  return out;
}

function findWordOccurrences(lowerText, word) {
  const out = [];
  if (!word) return out;
  let re;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(word)}(?![\\p{L}\\p{N}_])`, 'gu');
  } catch {
    return findSubstringOccurrences(lowerText, word);
  }
  let m;
  while ((m = re.exec(lowerText)) !== null) {
    out.push({ start: m.index, end: m.index + word.length });
    if (out.length >= 40) break;
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return out;
}

function findTermOccurrences(lowerText, term) {
  if (term.type === 'word') return findWordOccurrences(lowerText, term.normalized);
  return findSubstringOccurrences(lowerText, term.normalized);
}

function mergeHighlightRanges(ranges) {
  const sorted = ranges
    .filter((r) => r && Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      if (r.end > last.end) last.end = r.end;
      if (r.term && !last.terms.includes(r.term)) last.terms.push(r.term);
      continue;
    }
    merged.push({ start: r.start, end: r.end, term: r.term || '', terms: r.term ? [r.term] : [] });
  }
  return merged;
}

function buildSnippet(text, rawTerms, options = {}) {
  const src = String(text == null ? '' : text);
  if (!src) return null;
  const radius = Number(options.contextRadius) >= 0 ? Number(options.contextRadius) : DEFAULT_OPTIONS.contextRadius;
  const lower = src.toLowerCase();
  const terms = [];
  for (const item of Array.isArray(rawTerms) ? rawTerms : []) {
    if (!item) continue;
    if (typeof item === 'string') {
      const t = buildQueryTerm(item, null);
      if (t) terms.push(t);
    } else if (item.normalized) {
      terms.push(item);
    } else {
      const t = buildQueryTerm(item.raw || item.value, item.type || null);
      if (t) terms.push(t);
    }
  }
  if (!terms.length) return null;

  let anchorStart = -1;
  let anchorEnd = -1;
  for (const term of terms) {
    const occ = findTermOccurrences(lower, term);
    if (!occ.length) continue;
    if (anchorStart < 0 || occ[0].start < anchorStart) {
      anchorStart = occ[0].start;
      anchorEnd = occ[0].end;
    }
  }
  if (anchorStart < 0) return null;

  const start = Math.max(0, anchorStart - radius);
  const end = Math.min(src.length, anchorEnd + radius);
  const snippetText = src.slice(start, end);
  const snippetLower = lower.slice(start, end);
  const rawHighlights = [];
  for (const term of terms) {
    for (const occ of findTermOccurrences(snippetLower, term)) {
      rawHighlights.push({ start: occ.start, end: occ.end, term: term.normalized });
    }
  }
  return {
    text: snippetText,
    startInMessage: start,
    endInMessage: end,
    hasMoreBefore: start > 0,
    hasMoreAfter: end < src.length,
    highlights: mergeHighlightRanges(rawHighlights)
  };
}

function titleHasTerm(entry, term) {
  const norm = entry.titleNorm || '';
  if (!norm) return false;
  if (term.type === 'word') return Boolean(entry.titleTokens && entry.titleTokens.has(term.normalized));
  return norm.includes(term.normalized);
}

function matchTermInEntry(entry, term) {
  const titleHit = titleHasTerm(entry, term);
  const matchedIndexes = [];

  if (term.type === 'word') {
    const set = entry.wordPostings.get(term.normalized);
    if (set && set.size) {
      for (const idx of set) matchedIndexes.push(idx);
      matchedIndexes.sort((a, b) => a - b);
    }
    return { titleHit, matchedIndexes };
  }

  if (term.type === 'cjk') {
    const bigrams = [...extractCjkBigrams(term.normalized)];
    if (term.normalized.length <= 1 || bigrams.length === 0) {
      for (let i = 0; i < entry.messages.length; i += 1) {
        if (entry.messages[i].norm.includes(term.normalized)) matchedIndexes.push(i);
      }
      return { titleHit, matchedIndexes };
    }
    let candidates = null;
    for (const bg of bigrams) {
      const set = entry.bigramPostings.get(bg);
      if (!set || set.size === 0) {
        candidates = new Set();
        break;
      }
      if (candidates === null) candidates = new Set(set);
      else {
        for (const idx of [...candidates]) {
          if (!set.has(idx)) candidates.delete(idx);
        }
      }
      if (candidates.size === 0) break;
    }
    if (candidates && candidates.size) {
      for (const idx of candidates) {
        const msg = entry.messages[idx];
        if (msg && msg.norm.includes(term.normalized)) matchedIndexes.push(idx);
      }
      matchedIndexes.sort((a, b) => a - b);
    }
    return { titleHit, matchedIndexes };
  }

  for (let i = 0; i < entry.messages.length; i += 1) {
    if (entry.messages[i].norm.includes(term.normalized)) matchedIndexes.push(i);
  }
  return { titleHit, matchedIndexes };
}

function sessionMatchesProject(entry, projectFilters) {
  if (!projectFilters.length) return true;
  const haystack = [entry.projectName, entry.projectPath, entry.workspacePath, entry.title]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
  return projectFilters.every((needle) => haystack.includes(needle));
}

function sessionTagsSatisfy(entry, requiredTags, tagStore) {
  if (!requiredTags.length) return true;
  const tags = tagStore.listTags(entry.cascadeId);
  return requiredTags.every((tag) => tags.includes(tag));
}

function sessionInTimeRange(entry, range) {
  if (!range) return true;
  const t = Number(entry.lastActivityAt) || 0;
  return t >= range.start && t <= range.end;
}

function createSessionSearchIndex(options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...(options || {}) };
  const fsImpl = opts.fs || fs;
  const fspImpl = opts.fsp || fsp;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const tagStore = opts.tagStore || createTagStore({
    stateDir: opts.stateDir,
    legacyStateDir: opts.legacyStateDir,
    legacyStateDirs: opts.legacyStateDirs,
    legacyFallback: opts.legacyFallback,
    filePath: opts.tagsFilePath,
    platform: opts.platform,
    env: opts.env,
    homeDir: opts.homeDir,
    now: nowFn,
    fs: fsImpl
  });
  const cache = new Map();
  let lastIndexSummary = null;
  let activeIndexing = null;
  let activeIndexingForce = false;
  let pendingForcedIndexing = null;
  let pendingForcedOptions = null;

  async function indexSession(descriptor, indexOptions = {}) {
    const force = Boolean(indexOptions.force);
    const cid = normalizeCascadeId(descriptor && descriptor.cascadeId);
    if (!cid) return { cascadeId: '', skipped: true, reason: 'invalid_cascade_id' };

    const scanPlatform = opts.platform || process.platform;
    let transcriptPath = descriptor && descriptor.transcriptPath
      ? resolveCrossPlatformPathForSearch(String(descriptor.transcriptPath), scanPlatform)
      : null;
    if (!transcriptPath) {
      const roots = resolveAppDataRoots(opts);
      const { brainDirs: explicitBrainDirs } = collectExplicitBrainAndConversationDirs(opts, scanPlatform);
      transcriptPath = locateTranscriptForCascade(cid, roots, fsImpl, explicitBrainDirs);
    }
    if (!transcriptPath) {
      cache.delete(cid);
      return { cascadeId: cid, skipped: true, reason: 'transcript_not_found' };
    }

    let st;
    try {
      st = await fspImpl.stat(transcriptPath);
    } catch {
      cache.delete(cid);
      return { cascadeId: cid, skipped: true, reason: 'transcript_not_found' };
    }
    if (typeof st.isFile === 'function' && !st.isFile()) {
      cache.delete(cid);
      return { cascadeId: cid, skipped: true, reason: 'not_a_file' };
    }
    const size = Number(st.size) || 0;
    const mtimeMs = Number(st.mtimeMs) || 0;
    const existing = cache.get(cid);
    let entry = null;
    let mode = 'full';

    if (!force && existing && existing.transcriptPath === transcriptPath
      && existing.fileSize === size && existing.mtimeMs === mtimeMs) {
      entry = existing;
      mode = 'reused';
      applyDescriptorMetadata(entry, descriptor);
      entry.indexedAt = nowFn();
    } else if (!force && existing && existing.transcriptPath === transcriptPath
      && size > existing.fileSize && existing.fileSize > 0) {
      let anchorValid = false;
      try {
        const expectedAnchor = existing.tailAnchor;
        if (expectedAnchor
          && expectedAnchor.length > 0
          && expectedAnchor.endsWithNewline === true
          && expectedAnchor.endOffset === existing.fileSize) {
          const currentAnchor = await readTailAnchor(transcriptPath, existing.fileSize, fspImpl);
          anchorValid = Boolean(
            currentAnchor
            && currentAnchor.endsWithNewline === true
            && currentAnchor.length === expectedAnchor.length
            && currentAnchor.hash === expectedAnchor.hash
          );
        }
      } catch {
        anchorValid = false;
      }

      if (anchorValid) {
        try {
          const prevOffset = existing.fileSize;
          const appended = await streamTranscriptLines(transcriptPath, {
            ...opts,
            fsp: fspImpl,
            startOffset: prevOffset,
            endOffset: size,
            requireTrailingNewline: true
          });
          for (const step of appended.steps) appendStepToEntry(existing, step, opts);
          existing.fileSize = appended.newOffset;
          existing.mtimeMs = mtimeMs;
          if (appended.newOffset > prevOffset) {
            existing.tailAnchor = await readTailAnchor(transcriptPath, existing.fileSize, fspImpl);
          }
          existing.skippedHugeLines += appended.skippedHugeLines;
          existing.indexedAt = nowFn();
          existing.lastIndexMode = 'append';
          applyDescriptorMetadata(existing, descriptor);
          entry = existing;
          mode = 'append';
        } catch {
          cache.delete(cid);
          entry = null;
        }
      } else {
        cache.delete(cid);
        entry = null;
      }
    }

    if (!entry) {
      cache.delete(cid);
      const parsed = await streamTranscriptLines(transcriptPath, { ...opts, fsp: fspImpl });
      entry = createEmptyEntry({ cascadeId: cid, transcriptPath, size, mtimeMs, now: nowFn() });
      entry.skippedHugeLines = parsed.skippedHugeLines;
      for (const step of parsed.steps) appendStepToEntry(entry, step, opts);
      entry.fileSize = size;
      entry.mtimeMs = mtimeMs;
      try {
        entry.tailAnchor = await readTailAnchor(transcriptPath, entry.fileSize, fspImpl);
      } catch {
        entry.tailAnchor = null;
      }
      entry.lastIndexMode = 'full';
      applyDescriptorMetadata(entry, descriptor);
      cache.set(cid, entry);
      mode = 'full';
    }

    return {
      cascadeId: cid,
      mode,
      messageCount: entry.messages.length,
      fileSize: entry.fileSize,
      mtimeMs: entry.mtimeMs,
      title: entry.title,
      truncatedMessages: entry.truncatedMessages,
      skippedHugeLines: entry.skippedHugeLines
    };
  }

  async function runIndexAll(indexOptions = {}) {
    const jobs = discoverTranscriptJobs({ ...opts, ...indexOptions });
    const summaries = [];
    const pruneMissing = indexOptions.pruneMissing !== false;
    for (const descriptor of jobs.values()) {
      const summary = await indexSession(descriptor, { force: Boolean(indexOptions.force) });
      summaries.push(summary);
      if (typeof indexOptions.onProgress === 'function') {
        try { indexOptions.onProgress(summary); } catch { }
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (pruneMissing) {
      for (const cid of [...cache.keys()]) {
        if (!jobs.has(cid)) cache.delete(cid);
      }
    }
    const summary = {
      indexedAt: nowFn(),
      totalJobs: jobs.size,
      full: summaries.filter((s) => s.mode === 'full').length,
      append: summaries.filter((s) => s.mode === 'append').length,
      reused: summaries.filter((s) => s.mode === 'reused').length,
      skipped: summaries.filter((s) => s.skipped).length,
      sessions: summaries
    };
    lastIndexSummary = summary;
    return summary;
  }

  async function indexAll(indexOptions = {}) {
    const wantForce = Boolean(indexOptions && indexOptions.force);
    if (activeIndexing) {
      if (wantForce && !activeIndexingForce) {
        pendingForcedOptions = { ...(pendingForcedOptions || {}), ...indexOptions, force: true };
        if (!pendingForcedIndexing) {
          let chained = null;
          chained = activeIndexing
            .catch(() => null)
            .then(() => {
              const followUpOpts = pendingForcedOptions || { force: true };
              pendingForcedOptions = null;
              const followUp = runIndexAll(followUpOpts);
              activeIndexing = followUp;
              activeIndexingForce = true;
              return followUp.finally(() => {
                if (activeIndexing === followUp) {
                  activeIndexing = null;
                  activeIndexingForce = false;
                }
                if (pendingForcedIndexing === chained) {
                  pendingForcedIndexing = null;
                }
              });
            });
          pendingForcedIndexing = chained;
        }
        return pendingForcedIndexing;
      }
      if (wantForce && pendingForcedIndexing) {
        return pendingForcedIndexing;
      }
      return activeIndexing;
    }
    activeIndexingForce = wantForce;
    let activePromise = null;
    const runPromise = runIndexAll(indexOptions);
    activePromise = runPromise.finally(() => {
      if (activeIndexing === activePromise) {
        activeIndexing = null;
        activeIndexingForce = false;
      }
    });
    activeIndexing = activePromise;
    return activeIndexing;
  }

  function searchSessions(rawSpec = {}) {
    const startedAt = nowFn();
    const spec = normalizeQuerySpec(rawSpec);
    const timeResult = resolveTimeRange(spec.timeRange, spec.now);
    if (!timeResult.valid) {
      return {
        ok: false,
        error: timeResult.error || 'INVALID_TIME_RANGE',
        total: 0,
        results: [],
        query: {
          keyword: spec.keyword,
          tags: spec.tags,
          phrases: spec.phrases,
          words: spec.words,
          projectFilters: spec.projectFilters,
          timeRange: spec.timeRange
        },
        tookMs: Math.max(0, nowFn() - startedAt)
      };
    }
    const range = timeResult.range;

    const terms = [];
    for (const phrase of spec.phrases) {
      const t = buildQueryTerm(phrase, 'phrase');
      if (t) terms.push(t);
    }
    for (const word of spec.words) {
      const t = buildQueryTerm(word, null);
      if (t) terms.push(t);
    }

    const results = [];
    for (const entry of cache.values()) {
      if (!sessionTagsSatisfy(entry, spec.tags, tagStore)) continue;
      if (!sessionMatchesProject(entry, spec.projectFilters)) continue;
      if (!sessionInTimeRange(entry, range)) continue;

      let matched = true;
      const termMatches = [];
      for (const term of terms) {
        const res = matchTermInEntry(entry, term);
        if (!res.titleHit && res.matchedIndexes.length === 0) {
          matched = false;
          break;
        }
        termMatches.push({ term, titleHit: res.titleHit, matchedIndexes: res.matchedIndexes });
      }
      if (!matched) continue;

      let score = 0;
      if (spec.tags.length) score += 2 * spec.tags.length;
      if (spec.projectFilters.length) score += 1;

      const perMessageScore = new Map();
      const perMessageTerms = new Map();
      const matchedMessageSet = new Set();
      const titleTerms = [];
      for (const item of termMatches) {
        const { term } = item;
        const isPhrase = term.type === 'phrase';
        if (item.titleHit) {
          score += isPhrase ? 12 : 8;
          titleTerms.push(term);
        }
        const weight = isPhrase ? 5 : 3;
        for (const msgIdx of item.matchedIndexes) {
          matchedMessageSet.add(msgIdx);
          if (!perMessageTerms.has(msgIdx)) perMessageTerms.set(msgIdx, []);
          if (!perMessageTerms.get(msgIdx).some((t) => t.normalized === term.normalized)) {
            perMessageTerms.get(msgIdx).push(term);
          }
        }
        const contributionIndexes = item.matchedIndexes.slice(0, 5);
        for (const msgIdx of contributionIndexes) {
          score += weight;
          perMessageScore.set(msgIdx, (perMessageScore.get(msgIdx) || 0) + weight);
        }
      }

      if (spec.now && entry.lastActivityAt) {
        const age = Math.max(0, spec.now - entry.lastActivityAt);
        const recency = 1.5 * Math.max(0, 1 - age / (30 * DAY_MS));
        score += recency;
      }
      score = Math.round(score * 1000) / 1000;

      const maxHits = spec.maxHitsPerSession || opts.maxHitsPerSession || DEFAULT_OPTIONS.maxHitsPerSession;
      const hitIndexes = [...perMessageScore.keys()]
        .sort((a, b) => perMessageScore.get(b) - perMessageScore.get(a) || a - b)
        .slice(0, maxHits);
      const messageHits = hitIndexes.map((msgIdx) => {
        const msg = entry.messages[msgIdx];
        const hitTerms = perMessageTerms.get(msgIdx) || [];
        const snippet = buildSnippet(msg.text, hitTerms, { contextRadius: opts.contextRadius });
        return {
          stepIndex: msg.stepIndex,
          turnIndex: msg.turnIndex,
          role: msg.role,
          createdAt: msg.createdAt,
          score: perMessageScore.get(msgIdx) || 0,
          truncated: msg.truncated,
          snippet
        };
      });

      let titleSnippet = null;
      if (titleTerms.length) {
        titleSnippet = buildSnippet(entry.title, titleTerms, { contextRadius: Math.max(opts.contextRadius, 64) });
      }

      results.push({
        cascadeId: entry.cascadeId,
        title: entry.title,
        projectName: entry.projectName || '',
        projectPath: entry.projectPath || '',
        workspacePath: entry.workspacePath || '',
        tags: tagStore.listTags(entry.cascadeId),
        createdAt: entry.createdAt || null,
        updatedAt: entry.metaUpdatedAt || entry.lastMessageAt || entry.createdAt || null,
        lastActivityAt: entry.lastActivityAt || 0,
        transcriptPath: entry.transcriptPath,
        fileSize: entry.fileSize,
        mtimeMs: entry.mtimeMs,
        truncatedMessages: entry.truncatedMessages,
        score,
        matchedTerms: termMatches.map((item) => item.term.normalized),
        totalMatchedMessages: matchedMessageSet.size,
        titleSnippet,
        messageHits,
        hitCount: messageHits.length
      });
    }

    results.sort((a, b) => b.score - a.score
      || (b.lastActivityAt || 0) - (a.lastActivityAt || 0)
      || a.cascadeId.localeCompare(b.cascadeId));

    const total = results.length;
    const paged = spec.offset > 0 || spec.limit != null
      ? results.slice(spec.offset, spec.limit != null ? spec.offset + spec.limit : undefined)
      : results;

    return {
      ok: true,
      total,
      results: paged,
      query: {
        keyword: spec.keyword,
        tags: spec.tags,
        phrases: spec.phrases,
        words: spec.words,
        projectFilters: spec.projectFilters,
        timeRange: range
      },
      tookMs: Math.max(0, nowFn() - startedAt)
    };
  }

  function getSessionMessages(rawCid) {
    const cid = normalizeCascadeId(rawCid);
    const entry = cid ? cache.get(cid) : null;
    if (!entry) return [];
    return entry.messages.map((msg) => ({
      stepIndex: msg.stepIndex,
      turnIndex: msg.turnIndex,
      role: msg.role,
      createdAt: msg.createdAt,
      text: msg.text,
      truncated: msg.truncated
    }));
  }

  function getSession(rawCid) {
    const cid = normalizeCascadeId(rawCid);
    const entry = cid ? cache.get(cid) : null;
    if (!entry) return null;
    return {
      cascadeId: entry.cascadeId,
      title: entry.title,
      projectName: entry.projectName || '',
      projectPath: entry.projectPath || '',
      workspacePath: entry.workspacePath || '',
      createdAt: entry.createdAt || null,
      lastActivityAt: entry.lastActivityAt || 0,
      transcriptPath: entry.transcriptPath,
      fileSize: entry.fileSize,
      mtimeMs: entry.mtimeMs,
      messageCount: entry.messages.length,
      truncatedMessages: entry.truncatedMessages,
      skippedHugeLines: entry.skippedHugeLines,
      lastIndexMode: entry.lastIndexMode,
      tags: tagStore.listTags(entry.cascadeId)
    };
  }

  function getStats() {
    let totalMessages = 0;
    for (const entry of cache.values()) totalMessages += entry.messages.length;
    return {
      version: SESSION_SEARCH_INDEX_VERSION,
      sessionCount: cache.size,
      messageCount: totalMessages,
      tagCloud: tagStore.getTagCloud(),
      lastIndexSummary,
      tagsFilePath: tagStore.filePath
    };
  }

  function clearCache() {
    cache.clear();
    lastIndexSummary = null;
  }

  return {
    version: SESSION_SEARCH_INDEX_VERSION,
    tagStore,
    indexAll,
    indexSession,
    searchSessions,
    getSession,
    getSessionMessages,
    getStats,
    clearCache,
    listTags: tagStore.listTags,
    addTag: tagStore.addTag,
    removeTag: tagStore.removeTag,
    setTags: tagStore.setTags,
    deleteSessionTags: tagStore.deleteSession,
    renameTag: tagStore.renameTag,
    getTagCloud: tagStore.getTagCloud
  };
}

const CODE_LANGUAGE_EXTENSIONS = {
  javascript: 'js',
  js: 'js',
  mjs: 'mjs',
  cjs: 'cjs',
  jsx: 'jsx',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  python: 'py',
  py: 'py',
  rust: 'rs',
  rs: 'rs',
  json: 'json',
  jsonc: 'jsonc',
  shell: 'sh',
  bash: 'sh',
  sh: 'sh',
  zsh: 'sh',
  fish: 'fish',
  powershell: 'ps1',
  pwsh: 'ps1',
  ps1: 'ps1',
  batch: 'bat',
  bat: 'bat',
  cmd: 'cmd',
  vbscript: 'vbs',
  vbs: 'vbs',
  markdown: 'md',
  md: 'md',
  html: 'html',
  htm: 'htm',
  css: 'css',
  scss: 'scss',
  less: 'less',
  sql: 'sql',
  yaml: 'yml',
  yml: 'yml',
  toml: 'toml',
  go: 'go',
  golang: 'go',
  java: 'java',
  kotlin: 'kt',
  kt: 'kt',
  c: 'c',
  h: 'h',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  csharp: 'cs',
  'c#': 'cs',
  cs: 'cs',
  ruby: 'rb',
  rb: 'rb',
  php: 'php',
  swift: 'swift',
  lua: 'lua',
  perl: 'pl',
  xml: 'xml',
  svg: 'svg',
  dockerfile: 'dockerfile',
  diff: 'diff',
  patch: 'patch',
  ini: 'ini',
  plaintext: 'txt',
  text: 'txt',
  txt: 'txt'
};

function resolveCodeBlockExtension(language) {
  const raw = String(language == null ? '' : language).trim().toLowerCase();
  if (!raw || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw)) return 'txt';
  const withoutPrefix = raw.replace(/^(?:language|lang)-/, '');
  const baseSegment = withoutPrefix.split(/[\\/]/).pop() || '';
  if (Object.prototype.hasOwnProperty.call(CODE_LANGUAGE_EXTENSIONS, baseSegment)) {
    return CODE_LANGUAGE_EXTENSIONS[baseSegment];
  }
  const trimmedDots = baseSegment.replace(/^\.+|\.+$/g, '');
  const lastSegment = trimmedDots.includes('.') ? trimmedDots.split('.').pop() : trimmedDots;
  if (Object.prototype.hasOwnProperty.call(CODE_LANGUAGE_EXTENSIONS, lastSegment)) {
    return CODE_LANGUAGE_EXTENSIONS[lastSegment];
  }
  const { BLOCKED_BINARY_EXTENSIONS } = require('./meter-file-reveal');
  const cleaned = String(lastSegment || '').replace(/[^a-z0-9]/g, '');
  if (!cleaned || cleaned.length > 12 || BLOCKED_BINARY_EXTENSIONS.has(`.${cleaned}`)) return 'txt';
  return cleaned;
}

function isTestModeForExternalOpen(env) {
  const source = env || process.env || {};
  if (String(source.AG_METER_TEST_MODE || '').trim() === '1') return true;
  return Boolean(source.NODE_TEST_CONTEXT && String(source.NODE_TEST_CONTEXT).trim());
}

function sanitizeFileNamePart(raw) {
  return String(raw == null ? '' : raw).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'code';
}

async function openCodeBlockWithDefaultEditor(payload = {}, options = {}) {
  const env = options.env || process.env || {};
  if (isTestModeForExternalOpen(env)) {
    return { ok: true, blockedInTestMode: true };
  }
  const code = String(payload.code == null ? '' : payload.code);
  if (!code.trim()) return { ok: false, error: 'EMPTY_CODE_BLOCK' };
  const maxChars = Number(options.maxCodeChars) > 0 ? Number(options.maxCodeChars) : 1024 * 1024;
  if (code.length > maxChars) return { ok: false, error: 'CODE_BLOCK_TOO_LARGE' };

  const {
    sanitizeCodeSnippetExtension,
    cleanupCodeSnippetDir,
    openLocalFileSafe
  } = require('./meter-file-reveal');
  const fsImpl = options.fs || fs;
  const stateDir = options.stateDir && String(options.stateDir).trim()
    ? path.resolve(String(options.stateDir))
    : resolveDefaultStateDir(options);
  const previewDir = path.join(stateDir, 'code-block-previews');
  const rawHint = (typeof payload.language === 'string' && payload.language.trim())
    ? payload.language
    : ((typeof payload.ext === 'string' && payload.ext.trim())
      ? payload.ext
      : ((payload.fileName ? path.extname(String(payload.fileName)) : '') || 'txt'));
  const extInfo = sanitizeCodeSnippetExtension(rawHint);
  const ext = extInfo.ext;
  const baseName = payload.fileName ? sanitizeFileNamePart(path.basename(String(payload.fileName), path.extname(String(payload.fileName)))) : 'code-block';
  const stamp = typeof options.now === 'function' ? options.now() : Date.now();
  const fileName = `${baseName}-${stamp}.${ext}`;
  const filePath = path.join(previewDir, fileName);

  try {
    fsImpl.mkdirSync(previewDir, { recursive: true });
    fsImpl.writeFileSync(filePath, code, 'utf8');
  } catch (err) {
    return { ok: false, error: 'PREVIEW_WRITE_FAILED', detail: String(err && err.message ? err.message : err) };
  }

  const platform = options.platform || process.platform;
  cleanupCodeSnippetDir(previewDir, {
    fs: fsImpl,
    platform,
    maxAgeMs: options.maxAgeMs,
    maxFiles: options.maxFiles,
    now: options.now,
    keepFilePath: filePath
  });

  const openRes = await openLocalFileSafe(filePath, {
    mode: 'default',
    literalPath: true,
    platform,
    fs: fsImpl,
    env,
    preferPlainTextForHtml: true,
    preferPlainTextForActiveData: true,
    ...(typeof options.spawn === 'function' ? { spawnProcess: options.spawn } : {}),
    ...(typeof options.plainTextEditor === 'string' && options.plainTextEditor.trim() ? { plainTextEditor: options.plainTextEditor } : {}),
    ...(typeof options.execFileSync === 'function' ? { execFileSync: options.execFileSync } : {})
  });

  if (!openRes || !openRes.ok) {
    return {
      ok: false,
      blockedInTestMode: Boolean(openRes && openRes.blockedInTestMode),
      error: openRes?.reason || openRes?.status || 'EDITOR_LAUNCH_FAILED',
      filePath,
      fileName,
      extension: ext,
      downgradedExtension: extInfo.downgraded
    };
  }
  return {
    ok: true,
    blockedInTestMode: false,
    status: openRes.status === 'opened_as_text' ? 'opened_as_text' : 'opened',
    openedAsText: openRes.status === 'opened_as_text',
    tier: openRes.policy?.tier || '',
    filePath,
    fileName,
    extension: ext,
    downgradedExtension: extInfo.downgraded
  };
}

function normalizeTagActionName(raw) {
  const key = String(raw == null ? '' : raw).trim().toLowerCase();
  if (['add', 'tag-add', 'attach', 'create', 'add-tag'].includes(key)) return 'add';
  if (['remove', 'delete', 'remove-tag', 'delete-tag', 'detach'].includes(key)) return 'remove';
  if (['set', 'replace', 'set-tags'].includes(key)) return 'set';
  if (['rename', 'rename-tag', 'update-tag'].includes(key)) return 'rename';
  if (['clear', 'delete-session', 'reset', 'clear-tags'].includes(key)) return 'clear';
  if (['cloud', 'tag-cloud', 'tags-cloud', 'stats'].includes(key)) return 'cloud';
  return 'list';
}

function createSessionSearchDispatcher(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const index = opts.index || createSessionSearchIndex(opts);
  const tagStore = index.tagStore || createTagStore({ ...opts, fs: opts.fs || fs });
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const autoIndex = opts.autoIndex !== false;
  const refreshIntervalMs = Number.isFinite(Number(opts.refreshIntervalMs)) ? Number(opts.refreshIntervalMs) : 10000;
  let lastIndexedAt = 0;
  let activeIndexRun = null;
  let activeIndexForce = false;
  let pendingForcedRun = null;

  async function ensureIndexed(force) {
    if (!autoIndex) return null;
    const wantForce = Boolean(force);
    const stats = typeof index.getStats === 'function' ? index.getStats() : null;
    const hasEntries = Boolean(stats && Number(stats.sessionCount) > 0);
    if (!wantForce && hasEntries && lastIndexedAt && (nowFn() - lastIndexedAt) < refreshIntervalMs) return null;
    if (activeIndexRun) {
      if (wantForce && !activeIndexForce) {
        if (!pendingForcedRun) {
          let chained = null;
          chained = activeIndexRun
            .catch(() => null)
            .then(() => {
              let followUp = null;
              followUp = Promise.resolve()
                .then(() => index.indexAll({ force: true }))
                .then((summary) => {
                  lastIndexedAt = nowFn();
                  return summary;
                })
                .finally(() => {
                  if (activeIndexRun === followUp) {
                    activeIndexRun = null;
                    activeIndexForce = false;
                  }
                  if (pendingForcedRun === chained) {
                    pendingForcedRun = null;
                  }
                });
              activeIndexRun = followUp;
              activeIndexForce = true;
              return followUp;
            });
          pendingForcedRun = chained;
        }
        return pendingForcedRun;
      }
      if (wantForce && pendingForcedRun) {
        return pendingForcedRun;
      }
      return activeIndexRun;
    }
    activeIndexForce = wantForce;
    let currentRun = null;
    currentRun = Promise.resolve()
      .then(() => index.indexAll({ force: wantForce }))
      .then((summary) => {
        lastIndexedAt = nowFn();
        return summary;
      })
      .finally(() => {
        if (activeIndexRun === currentRun) {
          activeIndexRun = null;
          activeIndexForce = false;
        }
      });
    activeIndexRun = currentRun;
    return activeIndexRun;
  }

  async function searchSessions(request = {}, searchOptions = {}) {
    const req = request && typeof request === 'object' ? request : {};
    const searchOpts = searchOptions && typeof searchOptions === 'object' ? searchOptions : {};
    const force = Boolean(req.reindex || req.forceIndex || req.refresh || searchOpts.reindex || searchOpts.force);
    try {
      await ensureIndexed(force);
    } catch {
    }
    const res = index.searchSessions(req);
    if (res && typeof res === 'object' && Array.isArray(res.results) && typeof index.getStats === 'function') {
      return { ...res, stats: index.getStats() };
    }
    return res;
  }

  function tagsAction(request = {}) {
    const req = request && typeof request === 'object' ? request : {};
    const action = normalizeTagActionName(req.action || req.type || req.op || req.operation || req.command);
    const cascadeId = normalizeCascadeId(req.cascadeId || req.sessionId || req.id || req.session_id || '');
    if (action === 'cloud') {
      return { ok: true, action: 'cloud', ...tagStore.getTagCloud() };
    }
    if (action === 'rename') {
      const result = tagStore.renameTag(req.oldTag != null ? req.oldTag : req.from, req.newTag != null ? req.newTag : req.to);
      return { ...result, action: 'rename' };
    }
    if (action === 'list') {
      return {
        ok: true,
        action: 'list',
        cascadeId,
        tags: cascadeId ? tagStore.listTags(cascadeId) : [],
        tagCloud: tagStore.getTagCloud()
      };
    }
    if (!cascadeId) {
      return { ok: false, action, error: 'INVALID_CASCADE_ID', tags: [] };
    }
    if (action === 'add') {
      const tag = req.tag != null ? req.tag : (Array.isArray(req.tags) ? req.tags[0] : '');
      return { ...tagStore.addTag(cascadeId, tag), action: 'add', cascadeId };
    }
    if (action === 'remove') {
      const tag = req.tag != null ? req.tag : (Array.isArray(req.tags) ? req.tags[0] : '');
      return { ...tagStore.removeTag(cascadeId, tag), action: 'remove', cascadeId };
    }
    if (action === 'set') {
      return { ...tagStore.setTags(cascadeId, Array.isArray(req.tags) ? req.tags : []), action: 'set', cascadeId };
    }
    return { ...tagStore.deleteSession(cascadeId), action: 'clear', cascadeId, tags: [] };
  }

  return {
    index,
    tagStore,
    searchSessions,
    dispatchSessionSearch: searchSessions,
    handleSessionSearchQuery: searchSessions,
    tagsAction,
    dispatchSessionTagsAction: tagsAction,
    handleSessionTagsAction: tagsAction
  };
}

let defaultSessionSearchDispatcher = null;

function resolveSessionSearchDispatcher(options) {
  if (options && typeof options === 'object' && Object.keys(options).length > 0) {
    return createSessionSearchDispatcher(options);
  }
  if (!defaultSessionSearchDispatcher) defaultSessionSearchDispatcher = createSessionSearchDispatcher();
  return defaultSessionSearchDispatcher;
}

async function searchSessions(request = {}, options = {}) {
  return resolveSessionSearchDispatcher(options).searchSessions(request);
}

async function dispatchSessionSearch(request = {}, options = {}) {
  return searchSessions(request, options);
}

async function handleSessionSearchQuery(request = {}, options = {}) {
  return searchSessions(request, options);
}

function dispatchSessionTagsAction(request = {}, options = {}) {
  return resolveSessionSearchDispatcher(options).dispatchSessionTagsAction(request);
}

function handleSessionTagsAction(request = {}, options = {}) {
  return dispatchSessionTagsAction(request, options);
}

module.exports = {
  SESSION_SEARCH_INDEX_VERSION,
  TAGS_FILE_NAME,
  DEFAULT_OPTIONS,
  CODE_LANGUAGE_EXTENSIONS,
  normalizeTag,
  normalizeTagList,
  normalizeCascadeId,
  parseTimestampMs,
  startOfLocalDay,
  resolveTimeRange,
  resolveDefaultStateDir,
  resolveLegacyTagStateDirs,
  createTagStore,
  normalizeSearchStepType,
  extractUserMessageText,
  extractAssistantMessageText,
  stripBase64Images,
  truncateIndexText,
  isCjkCodePoint,
  hasCjk,
  extractCjkBigrams,
  extractWordTokens,
  streamTranscriptLines,
  parseTranscriptLineBuffer,
  discoverTranscriptJobs,
  resolveAppDataRoots,
  shouldProbeWslSessionRoots,
  collectReadOnlyWslAppDataRootsSync,
  parseKeywordQuery,
  normalizeQuerySpec,
  buildSnippet,
  createSessionSearchIndex,
  normalizeTagActionName,
  createSessionSearchDispatcher,
  searchSessions,
  dispatchSessionSearch,
  handleSessionSearchQuery,
  dispatchSessionTagsAction,
  handleSessionTagsAction,
  resolveCodeBlockExtension,
  isTestModeForExternalOpen,
  openCodeBlockWithDefaultEditor
};
