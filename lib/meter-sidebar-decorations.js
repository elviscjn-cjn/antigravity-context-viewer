'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  safeReadJsonSync,
  safeWriteJsonSync,
  invalidateJsonReadCache,
  withFileLockSync
} = require('./meter-storage');

const SIDEBAR_DECORATIONS_FILENAME = 'sidebar_decorations_v1.json';
const SIDEBAR_DECORATIONS_SCHEMA_VERSION = 1;
const MAX_DECORATION_ENTRIES_GLOBAL = 400;
const MAX_DECORATION_ENTRIES_PER_SCOPE = 300;
const MAX_DECORATION_SCOPES = 32;
const MAX_TOMBSTONES_PER_SCOPE = 400;
const MAX_INPUT_BATCH_ITEMS = 200;
const MAX_DECORATIONS_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SINGLE_SPEC_BYTES = 6144;
const MAX_DECOR_NODES = 36;
const MAX_DECOR_DEPTH = 6;
const MAX_DECOR_TEXT_LEN = 12;
const MAX_DECOR_LABEL_LEN = 160;
const MAX_DECOR_ATTR_VAL_LEN = 512;
const DECORATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PATH_SEGMENTS = 128;
const POSIX_KNOWN_SYSTEM_SYMLINK_ROOTS = new Set(['/var', '/tmp', '/etc']);

const DECOR_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PSEUDO_SESSION_ID_SET = new Set(['default', '_new', 'new', 'home', 'null', 'undefined', '.', '..']);
const PANE_SLOT_ID_RE = /^(?:main[-_:]?pane|pane[-_:]?\d+|split[-_:]?pane[-_:]?\d*)$/i;
const SAFE_SCOPE_KEY_RE = /^s1_[a-f0-9]{16,32}$/;
const SAFE_FINGERPRINT_RE = /^[a-z0-9_-]{4,64}$/i;
const FORBIDDEN_OBJECT_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'tostring',
  'valueof',
  'hasownproperty',
  'isprototypeof',
  'propertyisenumerable',
  'tolocalestring',
  '__definegetter__',
  '__definesetter__',
  '__lookupgetter__',
  '__lookupsetter__'
]);
const CLIENT_ALLOWED_DECORATION_ACTIONS = new Set(['load', 'get', 'list', 'upsertBatch', 'upsert']);

const ALLOWED_DECOR_HTML_TAGS = new Set(['span', 'div']);
const ALLOWED_DECOR_SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
const ALLOWED_DECOR_HTML_ATTRS = new Set(['class', 'title', 'aria-label', 'aria-hidden', 'data-status', 'data-state']);
const ALLOWED_DECOR_SVG_ATTRS = new Set([
  'viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-opacity', 'fill-opacity', 'stroke-dasharray', 'stroke-miterlimit',
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'opacity',
  'fill-rule', 'clip-rule', 'class', 'aria-hidden'
]);
const ALLOWED_DECOR_STYLE_PROPS = new Set(['color', 'fill', 'stroke', 'opacity', 'width', 'height']);
const UNSAFE_CSS_VALUE_RE = /url\s*\(|expression\s*\(|javascript:|data:|@import|behavior\s*:/i;
const SAFE_SVG_TRANSFORM_RE = /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\s*\(\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[\s,]+[-+]?(?:\d+\.?\d*|\.\d+)){0,5}\s*\)\s*)+$/;
const SENSITIVE_TEXT_RE = /(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._~+/=-]{8,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|https?:\/\/[^\s]+|(?:www\.)?github\.com\/[^/\s?#]+\/[^/\s?#]+|\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d+\b|file:\/\/|[A-Za-z]:[\\/][^\s]+|\/(?:Users|home|root|var|tmp|etc)\/[^\s]+)/i;
const ALLOWED_PR_REVIEW_STATES = new Set(['open', 'draft', 'merged', 'closed']);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/g;

const DEFAULT_DECORATIONS_LOCK_OPTIONS = {
  timeoutMs: 8000,
  staleMs: 30000,
  pollMs: 12
};

const MAX_STORE_CACHE_ENTRIES = 16;
const MAX_WATERMARK_CACHE_ENTRIES = 32;
const normalizedStoreCache = new Map();
const inMemoryWatermarkCache = new Map();

const CLIENT_STRIPPED_DECORATION_RESPONSE_KEYS = new Set([
  'filePath',
  'quarantinePath',
  'failedPath',
  'lockPath',
  'stateDir',
  'storageDir',
  'dataDir',
  'appDataDir',
  'dir',
  'path'
]);

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function loadAsarEngineSafe() {
  try { return require('./asar-engine'); } catch { return null; }
}

function sha256Hex(text, len = 24) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, len);
}

function escapeRegExpLiteral(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactHostPaths(rawText) {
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
    const re = new RegExp(`${escapeRegExpLiteral(root)}(?:[\\\\/][^\\s'"\`<>|,\\)\\]\\};，。！？]*)?`, 'gi');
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

function sanitizeDecorationsResponseForClient(res, opts = {}) {
  const fallbackError = (typeof opts === 'string' && opts.trim())
    ? opts.trim()
    : (opts && typeof opts.fallbackError === 'string' && opts.fallbackError.trim()
      ? opts.fallbackError.trim()
      : 'sidebar_decorations_failed');
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return { ok: false, error: fallbackError };
  }
  const out = {};
  for (const [k, v] of Object.entries(res)) {
    if (CLIENT_STRIPPED_DECORATION_RESPONSE_KEYS.has(k)) continue;
    if ((k === 'error' || k === 'detail' || k === 'readError') && typeof v === 'string') {
      const cleaned = redactHostPaths(v).trim();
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

function invalidateSidebarDecorationsCache(filePath = null, opts = null) {
  const clearWatermark = Boolean(opts && opts.clearWatermark === true);
  if (!filePath) {
    normalizedStoreCache.clear();
    if (clearWatermark) inMemoryWatermarkCache.clear();
    if (typeof invalidateJsonReadCache === 'function') {
      try { invalidateJsonReadCache(); } catch { }
    }
    return;
  }
  const key = normalizeCachePathKey(filePath);
  if (key) {
    normalizedStoreCache.delete(key);
    if (clearWatermark) inMemoryWatermarkCache.delete(key);
  }
  if (typeof invalidateJsonReadCache === 'function') {
    try { invalidateJsonReadCache(filePath); } catch { }
  }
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

function setBoundedWatermarkCache(key, patch) {
  if (!key || !patch || typeof patch !== 'object') return;
  const prev = inMemoryWatermarkCache.get(key) || { clearedAt: 0, scopeClearedAt: {} };
  const nextScopeClearedAt = { ...(prev.scopeClearedAt || {}) };
  if (patch.scopeKey && Number.isFinite(Number(patch.scopeClearedAt))) {
    const val = Math.trunc(Number(patch.scopeClearedAt));
    if (val > 0) nextScopeClearedAt[patch.scopeKey] = val;
    else delete nextScopeClearedAt[patch.scopeKey];
  }
  const next = {
    clearedAt: patch.clearedAt !== undefined
      ? (Number.isFinite(Number(patch.clearedAt)) && Number(patch.clearedAt) > 0 ? Math.trunc(Number(patch.clearedAt)) : 0)
      : prev.clearedAt,
    scopeClearedAt: nextScopeClearedAt
  };
  if (inMemoryWatermarkCache.has(key)) inMemoryWatermarkCache.delete(key);
  inMemoryWatermarkCache.set(key, next);
  while (inMemoryWatermarkCache.size > MAX_WATERMARK_CACHE_ENTRIES) {
    const oldest = inMemoryWatermarkCache.keys().next().value;
    if (oldest === undefined) break;
    inMemoryWatermarkCache.delete(oldest);
  }
}

function normalizeDecorationCascadeId(raw) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  const lower = value.toLowerCase();
  if (PSEUDO_SESSION_ID_SET.has(lower) || PANE_SLOT_ID_RE.test(value)) return '';
  if (FORBIDDEN_OBJECT_KEYS.has(lower)) return '';
  if (value.includes('+') || value.includes('..') || /[/?#\\\s\u0000-\u001f\u007f]/.test(value)) return '';
  if (DECOR_UUID_RE.test(value)) return lower;
  return value.length <= 160 ? value : '';
}

function normalizeFingerprintToken(raw) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  if (SAFE_FINGERPRINT_RE.test(value)) return value.toLowerCase();
  return '';
}

function normalizeReviewStateToken(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  return ALLOWED_PR_REVIEW_STATES.has(value) ? value : '';
}

function normalizeAccountScopeToken(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!value || value === 'anon' || value === 'anonymous' || value === 'none' || value === 'null' || value === 'undefined') {
    return '';
  }
  if (value.length > 256) return sha256Hex(value, 24);
  return value;
}

function normalizeSingleProfileSegment(rawSeg) {
  const value = String(rawSeg == null ? '' : rawSeg).trim();
  if (!value) return '';
  if (/[\\/]/.test(value) || /^[A-Za-z]:/.test(value)) {
    const resolved = path.resolve(value).replace(/[\\/]+$/, '');
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }
  return value.toLowerCase();
}

function normalizeProfileSeed(rawPathOrKey) {
  const value = String(rawPathOrKey == null ? '' : rawPathOrKey).trim();
  if (!value) return '';
  if (value.includes('|')) {
    return value
      .split('|')
      .map((seg) => normalizeSingleProfileSegment(seg))
      .filter(Boolean)
      .join('|');
  }
  return normalizeSingleProfileSegment(value);
}

function deriveDecorationScopeKey(context = {}) {
  const ctx = isPlainObject(context) ? context : {};
  const explicit = typeof ctx.scopeKey === 'string' ? ctx.scopeKey.trim().toLowerCase() : '';
  if (SAFE_SCOPE_KEY_RE.test(explicit) && ctx.trustExplicitScopeKey === true) {
    return explicit;
  }
  const profileSeed = normalizeProfileSeed(
    ctx.profileKey || ctx.appDataDir || ctx.stateDir || 'default-profile'
  );
  const accountSeed = normalizeAccountScopeToken(ctx.accountScopeKey || ctx.accountHash || '');
  const hostSeed = normalizeAccountScopeToken(ctx.hostScopeToken || ctx.hostUserHash || '');
  const identityPart = accountSeed
    ? `acct:${accountSeed}`
    : (hostSeed ? `host:${hostSeed}` : 'anon');
  const canonical = `acv-decor-scope-v1|p:${profileSeed}|id:${identityPart}`;
  return `s1_${sha256Hex(canonical, 24)}`;
}

function resolveDecorationsStateDir(options = {}) {
  if (typeof options.filePath === 'string' && options.filePath.trim()) {
    return path.dirname(path.resolve(options.filePath.trim()));
  }
  if (typeof options.decorationsFilePath === 'string' && options.decorationsFilePath.trim()) {
    return path.dirname(path.resolve(options.decorationsFilePath.trim()));
  }
  const explicit = options.decorationsStateDir || options.stateDir || options.storageDir || options.dataDir || '';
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

function resolveDecorationsFilePath(options = {}) {
  if (typeof options.filePath === 'string' && options.filePath.trim()) {
    return path.resolve(options.filePath.trim());
  }
  if (typeof options.decorationsFilePath === 'string' && options.decorationsFilePath.trim()) {
    return path.resolve(options.decorationsFilePath.trim());
  }
  return path.join(resolveDecorationsStateDir(options), SIDEBAR_DECORATIONS_FILENAME);
}

function sanitizeDecorInlineStyle(rawStyle) {
  const s = String(rawStyle == null ? '' : rawStyle).replace(CONTROL_CHAR_RE, '').trim();
  if (!s || s.length > 512) return '';
  const out = [];
  const parts = s.split(';');
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i].trim();
    if (!seg) continue;
    const colonIdx = seg.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = seg.slice(0, colonIdx).trim().toLowerCase();
    const val = seg.slice(colonIdx + 1).trim();
    if (!ALLOWED_DECOR_STYLE_PROPS.has(prop)) continue;
    if (!val || val.length > 64 || UNSAFE_CSS_VALUE_RE.test(val) || /[{}<>]/.test(val)) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join('; ');
}

function sanitizeDecorLabelValue(rawVal) {
  const cleaned = String(rawVal == null ? '' : rawVal).replace(CONTROL_CHAR_RE, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (SENSITIVE_TEXT_RE.test(cleaned)) return '';
  return cleaned.slice(0, MAX_DECOR_LABEL_LEN);
}

function sanitizeDecorAttrs(rawAttrs, isSvg) {
  const out = {};
  if (!isPlainObject(rawAttrs)) return out;
  const allowed = isSvg ? ALLOWED_DECOR_SVG_ATTRS : ALLOWED_DECOR_HTML_ATTRS;
  const keys = Object.keys(rawAttrs).sort();
  for (let i = 0; i < keys.length; i += 1) {
    const rawName = keys[i];
    const lowerName = rawName.toLowerCase();
    if (FORBIDDEN_OBJECT_KEYS.has(lowerName)) continue;
    if (
      lowerName.startsWith('on')
      || lowerName === 'id'
      || lowerName === 'href'
      || lowerName === 'xlink:href'
      || lowerName === 'src'
      || lowerName === 'srcdoc'
      || lowerName === 'formaction'
    ) {
      continue;
    }
    const rawVal = rawAttrs[rawName];
    if (rawVal === null || rawVal === undefined) continue;
    if (lowerName === 'style') {
      const safeStyle = sanitizeDecorInlineStyle(rawVal);
      if (safeStyle) out.style = safeStyle;
      continue;
    }
    const canonicalName = lowerName === 'viewbox' ? 'viewBox' : rawName;
    if (!allowed.has(canonicalName) && !allowed.has(lowerName)) continue;
    const finalName = allowed.has(canonicalName) ? canonicalName : lowerName;
    let val = String(rawVal).replace(CONTROL_CHAR_RE, '').trim();
    if (!val || val.length > MAX_DECOR_ATTR_VAL_LEN) continue;
    if (finalName === 'title' || finalName === 'aria-label') {
      val = sanitizeDecorLabelValue(val);
      if (!val) continue;
    } else if (finalName === 'transform') {
      if (!SAFE_SVG_TRANSFORM_RE.test(val)) continue;
    } else if (finalName === 'class') {
      if (/[<>'"`{};]/.test(val) || UNSAFE_CSS_VALUE_RE.test(val)) continue;
      val = val.slice(0, 256);
    } else if (UNSAFE_CSS_VALUE_RE.test(val) || /[<>]/.test(val)) {
      continue;
    }
    out[finalName] = val;
  }
  return out;
}

function hasMeaningfulGraphic(list) {
  if (!Array.isArray(list)) return false;
  for (let i = 0; i < list.length; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    if (it.kind === 'svg' || it.kind === 'text') return true;
    if (Array.isArray(it.children) && hasMeaningfulGraphic(it.children)) return true;
  }
  return false;
}

function sanitizeDecorationSpec(rawSpec) {
  if (!isPlainObject(rawSpec) || !Array.isArray(rawSpec.children) || rawSpec.children.length === 0) {
    return null;
  }
  let nodeCount = 0;

  const walk = (node, depth, insideSvg) => {
    if (!isPlainObject(node) || depth > MAX_DECOR_DEPTH || nodeCount >= MAX_DECOR_NODES) return null;
    const kind = String(node.kind || '').trim().toLowerCase();
    if (kind === 'text') {
      if (insideSvg) return null;
      const txt = String(node.text == null ? '' : node.text).replace(CONTROL_CHAR_RE, '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > MAX_DECOR_TEXT_LEN || SENSITIVE_TEXT_RE.test(txt)) return null;
      nodeCount += 1;
      return { kind: 'text', text: txt };
    }
    const tagLower = String(node.tag || '').trim().toLowerCase();
    const isSvgNode = kind === 'svg' && ALLOWED_DECOR_SVG_TAGS.has(tagLower);
    const isHtmlNode = kind === 'html' && !insideSvg && ALLOWED_DECOR_HTML_TAGS.has(tagLower);
    if (!isSvgNode && !isHtmlNode) return null;
    if (insideSvg && !isSvgNode) return null;

    nodeCount += 1;
    const attrs = sanitizeDecorAttrs(node.attrs, isSvgNode);
    const children = [];
    const rawChildren = Array.isArray(node.children) ? node.children : [];
    for (let i = 0; i < rawChildren.length && nodeCount < MAX_DECOR_NODES; i += 1) {
      const ch = walk(rawChildren[i], depth + 1, insideSvg || tagLower === 'svg');
      if (ch) children.push(ch);
    }
    return {
      kind: isSvgNode ? 'svg' : 'html',
      tag: tagLower,
      attrs,
      children
    };
  };

  const cleanChildren = [];
  for (let i = 0; i < rawSpec.children.length && nodeCount < MAX_DECOR_NODES; i += 1) {
    const ch = walk(rawSpec.children[i], 0, false);
    if (ch) cleanChildren.push(ch);
  }
  if (cleanChildren.length === 0 || !hasMeaningfulGraphic(cleanChildren)) {
    return null;
  }

  const rootAttrs = sanitizeDecorAttrs(rawSpec.attrs, false);
  const spec = { attrs: rootAttrs, children: cleanChildren };
  let serialized = '';
  try {
    serialized = JSON.stringify(spec);
  } catch {
    return null;
  }
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > MAX_SINGLE_SPEC_BYTES) {
    return null;
  }
  const sig = `d1_${sha256Hex(serialized, 20)}`;
  return { spec, sig };
}

function normalizeDecorationEntry(raw, fallbackNowMs = null) {
  if (!isPlainObject(raw)) return null;
  const cascadeId = normalizeDecorationCascadeId(raw.cascadeId || raw.sessionId || raw.id);
  if (!cascadeId) return null;
  const sanitized = sanitizeDecorationSpec(raw.spec);
  if (!sanitized) return null;
  const nowFallback = Number.isFinite(Number(fallbackNowMs)) && Number(fallbackNowMs) > 0
    ? Math.trunc(Number(fallbackNowMs))
    : Date.now();
  const observedAtRaw = Number(raw.observedAt ?? raw.updatedAt ?? nowFallback);
  const observedAt = Number.isFinite(observedAtRaw) && observedAtRaw > 0
    ? Math.trunc(observedAtRaw)
    : nowFallback;
  const updatedAtRaw = Number(raw.updatedAt ?? observedAt);
  const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0
    ? Math.trunc(updatedAtRaw)
    : observedAt;
  const workspaceHash = normalizeFingerprintToken(raw.workspaceHash);
  const prFingerprint = normalizeFingerprintToken(raw.prFingerprint);
  const reviewState = normalizeReviewStateToken(raw.reviewState);

  return {
    cascadeId,
    spec: sanitized.spec,
    sig: sanitized.sig,
    ...(workspaceHash ? { workspaceHash } : {}),
    ...(prFingerprint ? { prFingerprint } : {}),
    ...(reviewState ? { reviewState } : {}),
    observedAt,
    updatedAt
  };
}

function inspectPathLstatSafe(targetPath, fsImpl = fs) {
  try {
    const st = typeof fsImpl.lstatSync === 'function'
      ? fsImpl.lstatSync(targetPath)
      : (typeof fsImpl.statSync === 'function' ? fsImpl.statSync(targetPath) : null);
    if (!st) return { exists: false, isFile: false, isDir: false, isSymlink: false, stat: null, error: null };
    return {
      exists: true,
      isFile: typeof st.isFile === 'function' ? st.isFile() : false,
      isDir: typeof st.isDirectory === 'function' ? st.isDirectory() : false,
      isSymlink: typeof st.isSymbolicLink === 'function' ? st.isSymbolicLink() : false,
      stat: st,
      error: null
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, isFile: false, isDir: false, isSymlink: false, stat: null, error: null };
    }
    return { exists: true, isFile: false, isDir: false, isSymlink: false, stat: null, error: err };
  }
}

function splitResolvedPathSegments(resolvedPath) {
  const parsed = path.parse(resolvedPath);
  const root = parsed.root || path.sep;
  const rel = resolvedPath.slice(root.length);
  const segments = rel.split(/[\\/]+/).filter(Boolean);
  return { root, segments };
}

let cachedTrustedStopBases = null;
let cachedTrustedStopBasesKey = '';

function getTrustedStopBases(fsImpl = fs) {
  let rawTmp = '';
  let rawHome = '';
  try { rawTmp = os.tmpdir() || ''; } catch { }
  try { rawHome = os.homedir() || ''; } catch { }
  const useRealFs = fsImpl === fs;
  const cacheKey = `${rawTmp}\0${rawHome}\0${process.env.LOCALAPPDATA || ''}\0${process.env.APPDATA || ''}\0${process.env.XDG_CONFIG_HOME || ''}\0${useRealFs ? '1' : '0'}`;
  if (cachedTrustedStopBases && cachedTrustedStopBasesKey === cacheKey) {
    return cachedTrustedStopBases;
  }

  const bases = [];
  const seen = new Set();
  const addBase = (raw) => {
    if (typeof raw !== 'string' || !raw.trim()) return;
    const resolved = path.resolve(raw.trim());
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    seen.add(key);
    bases.push({ resolved, ...splitResolvedPathSegments(resolved) });
    if (useRealFs && typeof fs.realpathSync === 'function') {
      try {
        const real = fs.realpathSync(resolved);
        const realKey = process.platform === 'win32' ? real.toLowerCase() : real;
        if (!seen.has(realKey)) {
          seen.add(realKey);
          bases.push({ resolved: real, ...splitResolvedPathSegments(real) });
        }
      } catch { }
    }
  };
  if (rawTmp) addBase(rawTmp);
  if (rawHome) addBase(rawHome);
  if (process.env.LOCALAPPDATA) addBase(process.env.LOCALAPPDATA);
  if (process.env.APPDATA) addBase(process.env.APPDATA);
  if (process.env.XDG_CONFIG_HOME) addBase(process.env.XDG_CONFIG_HOME);
  bases.sort((a, b) => b.segments.length - a.segments.length);
  cachedTrustedStopBasesKey = cacheKey;
  cachedTrustedStopBases = bases;
  return bases;
}

function isSegmentPrefixMatch(baseParts, targetParts) {
  if (!baseParts || !targetParts) return false;
  if (baseParts.segments.length === 0 || baseParts.segments.length >= targetParts.segments.length) return false;
  const cmp = process.platform === 'win32'
    ? (a, b) => a.toLowerCase() === b.toLowerCase()
    : (a, b) => a === b;
  if (!cmp(baseParts.root, targetParts.root)) return false;
  for (let i = 0; i < baseParts.segments.length; i += 1) {
    if (!cmp(baseParts.segments[i], targetParts.segments[i])) return false;
  }
  return true;
}

function isPosixKnownSystemSymlinkRoot(resolvedPath) {
  return process.platform !== 'win32' && POSIX_KNOWN_SYSTEM_SYMLINK_ROOTS.has(resolvedPath);
}

function buildPathWalkPlan(filePath, fsImpl = fs) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, symlinkBlocked: false, error: 'INVALID_PATH', code: 'INVALID_PATH' };
  }
  const resolved = path.resolve(filePath);
  const targetParts = splitResolvedPathSegments(resolved);
  if (targetParts.segments.length === 0 || targetParts.segments.length > MAX_PATH_SEGMENTS) {
    return { ok: false, symlinkBlocked: false, error: 'INVALID_PATH', code: 'INVALID_PATH', failedPath: resolved };
  }
  const stopBases = getTrustedStopBases(fsImpl);
  let matchedStopBase = null;
  for (const base of stopBases) {
    if (isSegmentPrefixMatch(base, targetParts)) {
      matchedStopBase = base;
      break;
    }
  }
  return { ok: true, resolved, root: targetParts.root, segments: targetParts.segments, matchedStopBase };
}

function isTrustedStopBaseSafeSync(stopBase, fsImpl) {
  if (!stopBase || !stopBase.resolved) return false;
  try {
    const st = fsImpl.lstatSync(stopBase.resolved);
    return Boolean(st && typeof st.isDirectory === 'function' && st.isDirectory() && !(typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()));
  } catch {
    return false;
  }
}

async function isTrustedStopBaseSafeAsync(stopBase, fsp) {
  if (!stopBase || !stopBase.resolved) return false;
  try {
    const st = await fsp.lstat(stopBase.resolved);
    return Boolean(st && typeof st.isDirectory === 'function' && st.isDirectory() && !(typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()));
  } catch {
    return false;
  }
}

function checkDecorationsPathSymlinkSync(filePath, fsImpl = fs, options = {}) {
  if (typeof fsImpl.lstatSync !== 'function') return { ok: true };
  const plan = buildPathWalkPlan(filePath, fsImpl);
  if (!plan.ok) return plan;

  const { resolved, root, segments, matchedStopBase } = plan;
  const useStopBase = matchedStopBase && isTrustedStopBaseSafeSync(matchedStopBase, fsImpl);
  const startIdx = useStopBase ? matchedStopBase.segments.length : 0;

  let cur = startIdx > 0 ? path.join(root, ...segments.slice(0, startIdx)) : root;
  for (let i = startIdx; i < segments.length - 1; i += 1) {
    cur = path.join(cur, segments[i]);
    if (i === 0 && isPosixKnownSystemSymlinkRoot(cur)) continue;
    try {
      const dst = fsImpl.lstatSync(cur);
      if (dst && typeof dst.isSymbolicLink === 'function' && dst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: cur };
      }
      if (dst && typeof dst.isDirectory === 'function' && !dst.isDirectory()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_PARENT_DIR', code: 'ENOTDIR', failedPath: cur };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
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

async function checkDecorationsPathSymlinkAsync(filePath, fsp = fs.promises, options = {}) {
  if (!fsp || typeof fsp.lstat !== 'function') return { ok: true };
  const fsRef = options && options.isRealFs === false ? {} : fs;
  const plan = buildPathWalkPlan(filePath, fsRef);
  if (!plan.ok) return plan;

  const { resolved, root, segments, matchedStopBase } = plan;
  const useStopBase = matchedStopBase && await isTrustedStopBaseSafeAsync(matchedStopBase, fsp);
  const startIdx = useStopBase ? matchedStopBase.segments.length : 0;

  let cur = startIdx > 0 ? path.join(root, ...segments.slice(0, startIdx)) : root;
  for (let i = startIdx; i < segments.length - 1; i += 1) {
    cur = path.join(cur, segments[i]);
    if (i === 0 && isPosixKnownSystemSymlinkRoot(cur)) continue;
    try {
      const dst = await fsp.lstat(cur);
      if (dst && typeof dst.isSymbolicLink === 'function' && dst.isSymbolicLink()) {
        return { ok: false, symlinkBlocked: true, error: 'SYMLINK_PATH_BLOCKED', code: 'SYMLINK_PATH_BLOCKED', failedPath: cur };
      }
      if (dst && typeof dst.isDirectory === 'function' && !dst.isDirectory()) {
        return { ok: false, symlinkBlocked: false, error: 'INVALID_PARENT_DIR', code: 'ENOTDIR', failedPath: cur };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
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
    version: SIDEBAR_DECORATIONS_SCHEMA_VERSION,
    updatedAt: 0,
    clearedAt: 0,
    scopes: {}
  };
}

function emptyScopeBucket() {
  return {
    updatedAt: 0,
    clearedAt: 0,
    entries: {},
    tombstones: {}
  };
}

function cloneEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return JSON.parse(JSON.stringify(entry));
}

function cloneStoreSnapshot(store) {
  const out = {
    version: SIDEBAR_DECORATIONS_SCHEMA_VERSION,
    updatedAt: Number.isFinite(Number(store?.updatedAt)) ? Math.trunc(Number(store.updatedAt)) : 0,
    clearedAt: Number.isFinite(Number(store?.clearedAt)) && Number(store.clearedAt) > 0 ? Math.trunc(Number(store.clearedAt)) : 0,
    scopes: {}
  };
  if (isPlainObject(store?.scopes)) {
    for (const [scopeKey, bucket] of Object.entries(store.scopes)) {
      if (!SAFE_SCOPE_KEY_RE.test(scopeKey) || !isPlainObject(bucket)) continue;
      const entries = {};
      if (isPlainObject(bucket.entries)) {
        for (const [cid, entry] of Object.entries(bucket.entries)) {
          const cloned = cloneEntry(entry);
          if (cloned) entries[cid] = cloned;
        }
      }
      const tombstones = {};
      if (isPlainObject(bucket.tombstones)) {
        for (const [cid, ts] of Object.entries(bucket.tombstones)) {
          const n = Number(ts);
          if (Number.isFinite(n) && n > 0) tombstones[cid] = Math.trunc(n);
        }
      }
      out.scopes[scopeKey] = {
        updatedAt: Number.isFinite(Number(bucket.updatedAt)) ? Math.trunc(Number(bucket.updatedAt)) : 0,
        clearedAt: Number.isFinite(Number(bucket.clearedAt)) && Number(bucket.clearedAt) > 0 ? Math.trunc(Number(bucket.clearedAt)) : 0,
        entries,
        tombstones
      };
    }
  }
  return out;
}

function pruneScopeTombstones(rawTombstones, nowMs = Date.now()) {
  if (!isPlainObject(rawTombstones)) return {};
  const cutoff = nowMs - TOMBSTONE_TTL_MS;
  const pairs = [];
  for (const [rawCid, rawTs] of Object.entries(rawTombstones)) {
    if (FORBIDDEN_OBJECT_KEYS.has(String(rawCid).toLowerCase())) continue;
    const cid = normalizeDecorationCascadeId(rawCid);
    const ts = Number(rawTs);
    if (!cid || !Number.isFinite(ts) || ts <= 0 || ts < cutoff) continue;
    pairs.push([cid, Math.trunc(ts)]);
  }
  pairs.sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  const limited = pairs.slice(0, MAX_TOMBSTONES_PER_SCOPE);
  const out = {};
  for (const [cid, ts] of limited) out[cid] = ts;
  return out;
}

function normalizeStorePayload(parsed, nowMs = Date.now()) {
  const base = emptyStorePayload();
  if (!isPlainObject(parsed)) return base;
  base.updatedAt = Number.isFinite(Number(parsed.updatedAt)) && Number(parsed.updatedAt) > 0
    ? Math.trunc(Number(parsed.updatedAt))
    : 0;
  base.clearedAt = Number.isFinite(Number(parsed.clearedAt)) && Number(parsed.clearedAt) > 0
    ? Math.trunc(Number(parsed.clearedAt))
    : 0;

  const entryCutoff = nowMs - DECORATION_TTL_MS;
  const rawScopes = isPlainObject(parsed.scopes) ? parsed.scopes : {};
  const scopeList = [];

  for (const [rawScopeKey, rawBucket] of Object.entries(rawScopes)) {
    if (FORBIDDEN_OBJECT_KEYS.has(String(rawScopeKey).toLowerCase())) continue;
    const scopeKey = String(rawScopeKey || '').trim().toLowerCase();
    if (!SAFE_SCOPE_KEY_RE.test(scopeKey) || !isPlainObject(rawBucket)) continue;

    const bucketClearedAt = Number.isFinite(Number(rawBucket.clearedAt)) && Number(rawBucket.clearedAt) > 0
      ? Math.trunc(Number(rawBucket.clearedAt))
      : 0;
    const effectiveClearedAt = Math.max(base.clearedAt, bucketClearedAt);
    const tombstones = pruneScopeTombstones(rawBucket.tombstones, nowMs);

    const rawEntries = isPlainObject(rawBucket.entries) ? rawBucket.entries : {};
    const validEntries = [];
    for (const [rawCid, rawEntry] of Object.entries(rawEntries)) {
      if (FORBIDDEN_OBJECT_KEYS.has(String(rawCid).toLowerCase())) continue;
      const candidate = isPlainObject(rawEntry) ? { ...rawEntry, cascadeId: rawEntry.cascadeId || rawCid } : null;
      const entry = normalizeDecorationEntry(candidate, nowMs);
      if (!entry) continue;
      if (entry.updatedAt < entryCutoff) continue;
      if (effectiveClearedAt > 0 && entry.observedAt <= effectiveClearedAt) continue;
      const tombTs = Number(tombstones[entry.cascadeId] || 0);
      if (tombTs > 0 && entry.observedAt <= tombTs) continue;
      validEntries.push(entry);
    }

    validEntries.sort((a, b) => (b.updatedAt - a.updatedAt) || (b.observedAt - a.observedAt) || a.cascadeId.localeCompare(b.cascadeId));
    const cappedEntries = validEntries.slice(0, MAX_DECORATION_ENTRIES_PER_SCOPE);
    const entriesObj = {};
    let maxUpdatedAt = Number.isFinite(Number(rawBucket.updatedAt)) && Number(rawBucket.updatedAt) > 0
      ? Math.trunc(Number(rawBucket.updatedAt))
      : 0;
    for (const e of cappedEntries) {
      entriesObj[e.cascadeId] = e;
      if (e.updatedAt > maxUpdatedAt) maxUpdatedAt = e.updatedAt;
    }

    const hasContent = cappedEntries.length > 0 || Object.keys(tombstones).length > 0 || bucketClearedAt > 0;
    if (!hasContent) continue;

    scopeList.push({
      scopeKey,
      updatedAt: maxUpdatedAt,
      clearedAt: bucketClearedAt,
      entries: entriesObj,
      tombstones
    });
  }

  scopeList.sort((a, b) => (b.updatedAt - a.updatedAt) || a.scopeKey.localeCompare(b.scopeKey));
  const limitedScopes = scopeList.slice(0, MAX_DECORATION_SCOPES);

  // Enforce global entry cap across all scopes via LRU eviction (oldest updatedAt dropped first)
  const allEntryRefs = [];
  for (const sc of limitedScopes) {
    for (const entry of Object.values(sc.entries)) {
      allEntryRefs.push({ scopeKey: sc.scopeKey, cascadeId: entry.cascadeId, updatedAt: entry.updatedAt, observedAt: entry.observedAt || 0 });
    }
  }
  if (allEntryRefs.length > MAX_DECORATION_ENTRIES_GLOBAL) {
    allEntryRefs.sort((a, b) => (a.updatedAt - b.updatedAt) || (a.observedAt - b.observedAt) || a.scopeKey.localeCompare(b.scopeKey) || a.cascadeId.localeCompare(b.cascadeId));
    const dropCount = allEntryRefs.length - MAX_DECORATION_ENTRIES_GLOBAL;
    const scopeMap = new Map(limitedScopes.map((s) => [s.scopeKey, s]));
    for (let i = 0; i < dropCount; i += 1) {
      const ref = allEntryRefs[i];
      const sc = scopeMap.get(ref.scopeKey);
      if (sc) delete sc.entries[ref.cascadeId];
    }
  }

  const finalScopes = {};
  for (const sc of limitedScopes) {
    const hasContent = Object.keys(sc.entries).length > 0 || Object.keys(sc.tombstones).length > 0 || sc.clearedAt > 0;
    if (!hasContent) continue;
    const sortedEntries = {};
    for (const cid of Object.keys(sc.entries).sort()) sortedEntries[cid] = sc.entries[cid];
    const sortedTombs = {};
    for (const cid of Object.keys(sc.tombstones).sort()) sortedTombs[cid] = sc.tombstones[cid];
    finalScopes[sc.scopeKey] = {
      updatedAt: sc.updatedAt,
      clearedAt: sc.clearedAt,
      entries: sortedEntries,
      tombstones: sortedTombs
    };
  }
  base.scopes = finalScopes;
  return base;
}

function statFileSizeSafe(filePath, fsImpl = fs) {
  const info = inspectPathLstatSafe(filePath, fsImpl);
  if (info.exists && info.isFile && !info.isSymlink && info.stat) {
    return Number(info.stat.size) || 0;
  }
  return 0;
}

function computeMinStoreExpireAt(store) {
  let minExpire = Infinity;
  if (!isPlainObject(store?.scopes)) return minExpire;
  for (const bucket of Object.values(store.scopes)) {
    if (!isPlainObject(bucket)) continue;
    if (isPlainObject(bucket.entries)) {
      for (const e of Object.values(bucket.entries)) {
        const ts = Number(e?.updatedAt || 0);
        if (ts > 0 && ts + DECORATION_TTL_MS < minExpire) minExpire = ts + DECORATION_TTL_MS;
      }
    }
    if (isPlainObject(bucket.tombstones)) {
      for (const tsVal of Object.values(bucket.tombstones)) {
        const ts = Number(tsVal || 0);
        if (ts > 0 && ts + TOMBSTONE_TTL_MS < minExpire) minExpire = ts + TOMBSTONE_TTL_MS;
      }
    }
  }
  return minExpire;
}

function readSidebarDecorationsStoreSync(options = {}) {
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const filePath = resolveDecorationsFilePath(options);
  const canUseCache = fsImpl === fs && options.cache !== false;
  const cacheKey = canUseCache ? normalizeCachePathKey(filePath) : '';

  const pathCheck = checkDecorationsPathSymlinkSync(filePath, fsImpl, { expectFile: true });
  if (!pathCheck.ok) {
    invalidateSidebarDecorationsCache(filePath);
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
    invalidateSidebarDecorationsCache(filePath);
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
    invalidateSidebarDecorationsCache(filePath);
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
    invalidateSidebarDecorationsCache(filePath);
    return {
      filePath,
      exists: true,
      fileBytes: 0,
      readOk: false,
      corrupted: false,
      symlinkBlocked: false,
      readCode: targetInfo.error?.code || 'TARGET_NOT_FILE',
      readError: targetInfo.error?.message || 'TARGET_NOT_FILE',
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }

  const fileBytes = Number(targetInfo.stat?.size) || 0;
  const mtimeMs = Number(targetInfo.stat?.mtimeMs) || 0;
  if (fileBytes > MAX_DECORATIONS_FILE_BYTES) {
    invalidateSidebarDecorationsCache(filePath);
    return {
      filePath,
      exists: true,
      fileBytes,
      readOk: false,
      corrupted: true,
      symlinkBlocked: false,
      readCode: 'FILE_TOO_LARGE',
      readError: 'DECORATIONS_STORE_FILE_TOO_LARGE',
      quarantinePath: null,
      store: emptyStorePayload()
    };
  }

  if (canUseCache && cacheKey) {
    const cached = normalizedStoreCache.get(cacheKey);
    if (
      cached
      && cached.fileBytes === fileBytes
      && cached.mtimeMs === mtimeMs
      && nowMs < cached.minExpireAt
    ) {
      return {
        filePath,
        exists: true,
        fileBytes,
        readOk: true,
        corrupted: false,
        symlinkBlocked: false,
        readCode: null,
        readError: null,
        quarantinePath: null,
        store: cloneStoreSnapshot(cached.store)
      };
    }
  }

  let parsed = null;
  let corrupted = false;
  let quarantinePath = null;
  let readOk = true;
  let readCode = null;
  let readError = null;

  if (fsImpl === fs && typeof safeReadJsonSync === 'function') {
    const sr = safeReadJsonSync(filePath, {
      fallback: null,
      quarantineCorrupt: options.quarantineCorrupt === true,
      useCache: canUseCache,
      maxBytes: MAX_DECORATIONS_FILE_BYTES
    });
    if (sr && sr.ok) {
      parsed = sr.data;
    } else if (sr && sr.corrupted) {
      corrupted = true;
      readOk = false;
      readCode = 'CORRUPTED_JSON';
      readError = sr.error || 'CORRUPTED_JSON';
      quarantinePath = sr.quarantinePath || null;
    } else if (sr && !sr.missing) {
      readOk = false;
      readCode = sr.code || 'READ_FAILED';
      readError = sr.error || 'READ_FAILED';
    }
  } else {
    try {
      const raw = fsImpl.readFileSync(filePath, 'utf8');
      if (Buffer.byteLength(raw, 'utf8') > MAX_DECORATIONS_FILE_BYTES) {
        corrupted = true;
        readOk = false;
        readCode = 'FILE_TOO_LARGE';
        readError = 'DECORATIONS_STORE_FILE_TOO_LARGE';
      } else {
        parsed = JSON.parse(raw);
      }
    } catch (err) {
      readOk = false;
      if (err instanceof SyntaxError) {
        corrupted = true;
        readCode = 'CORRUPTED_JSON';
      } else {
        readCode = err?.code || 'READ_FAILED';
      }
      readError = err?.message || 'READ_FAILED';
    }
  }

  if (readOk && parsed !== null && !isPlainObject(parsed)) {
    readOk = false;
    corrupted = true;
    readCode = 'CORRUPTED_SCHEMA';
    readError = 'CORRUPTED_SCHEMA';
  }

  const normalized = readOk ? normalizeStorePayload(parsed, nowMs) : emptyStorePayload();
  if (canUseCache && cacheKey && readOk) {
    setBoundedStoreCache(cacheKey, {
      fileBytes,
      mtimeMs,
      minExpireAt: computeMinStoreExpireAt(normalized),
      store: cloneStoreSnapshot(normalized)
    });
  } else if (!readOk) {
    invalidateSidebarDecorationsCache(filePath);
  }

  return {
    filePath,
    exists: true,
    fileBytes,
    readOk,
    corrupted,
    symlinkBlocked: false,
    readCode,
    readError,
    quarantinePath,
    store: normalized
  };
}

function buildComparableCoreCanonical(store) {
  const scopes = {};
  if (isPlainObject(store?.scopes)) {
    for (const sk of Object.keys(store.scopes).sort()) {
      const b = store.scopes[sk];
      if (!isPlainObject(b)) continue;
      const entries = {};
      if (isPlainObject(b.entries)) {
        for (const cid of Object.keys(b.entries).sort()) {
          entries[cid] = b.entries[cid];
        }
      }
      const tombstones = {};
      if (isPlainObject(b.tombstones)) {
        for (const cid of Object.keys(b.tombstones).sort()) {
          tombstones[cid] = b.tombstones[cid];
        }
      }
      scopes[sk] = {
        clearedAt: Number(b.clearedAt) || 0,
        entries,
        tombstones
      };
    }
  }
  return JSON.stringify({
    version: SIDEBAR_DECORATIONS_SCHEMA_VERSION,
    clearedAt: Number(store?.clearedAt) || 0,
    scopes
  });
}

function countStoreTotals(store) {
  let totalCount = 0;
  let scopeCount = 0;
  const uniqueSessions = new Set();
  if (isPlainObject(store?.scopes)) {
    for (const bucket of Object.values(store.scopes)) {
      if (!isPlainObject(bucket) || !isPlainObject(bucket.entries)) continue;
      const keys = Object.keys(bucket.entries);
      if (keys.length > 0) scopeCount += 1;
      for (const cid of keys) {
        totalCount += 1;
        uniqueSessions.add(cid);
      }
    }
  }
  return { totalCount, scopeCount, sessionCount: uniqueSessions.size };
}

function isStoreCompletelyEmpty(store) {
  if (!isPlainObject(store?.scopes)) return true;
  for (const bucket of Object.values(store.scopes)) {
    if (!isPlainObject(bucket)) continue;
    if (isPlainObject(bucket.entries) && Object.keys(bucket.entries).length > 0) return false;
    if (isPlainObject(bucket.tombstones) && Object.keys(bucket.tombstones).length > 0) return false;
    if (Number(bucket.clearedAt) > 0) return false;
  }
  return true;
}

function withDecorationsWriteLockSync(filePath, fsImpl, options, fn) {
  const preCheck = checkDecorationsPathSymlinkSync(filePath, fsImpl, {
    expectFile: true,
    checkLockFile: true
  });
  if (!preCheck.ok) {
    invalidateSidebarDecorationsCache(filePath);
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
    ? { ...DEFAULT_DECORATIONS_LOCK_OPTIONS, ...options.lockOptions }
    : DEFAULT_DECORATIONS_LOCK_OPTIONS;
  return withFileLockSync(filePath, fn, lockOpts);
}

function writeSidebarDecorationsStoreSync(nextStore, options = {}) {
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const filePath = resolveDecorationsFilePath(options);
  const removeFileWhenEmpty = options.removeFileWhenEmpty === true;
  const forceRemoveFile = options.forceRemoveFile === true;

  const pathCheck = checkDecorationsPathSymlinkSync(filePath, fsImpl, { expectFile: true });
  if (!pathCheck.ok) {
    invalidateSidebarDecorationsCache(filePath);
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

  const normalized = normalizeStorePayload(nextStore, nowMs);
  normalized.updatedAt = Math.trunc(nowMs);
  const prevExists = targetInfo.exists;
  const isEmpty = isStoreCompletelyEmpty(normalized);

  if (removeFileWhenEmpty && isEmpty && (forceRemoveFile || normalized.clearedAt <= 0)) {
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
      if (fsImpl === fs) invalidateJsonReadCache(filePath);
      invalidateSidebarDecorationsCache(filePath);
    }
    return {
      ok: true,
      written: removedFile,
      removedFile,
      filePath,
      fileBytes: 0,
      store: normalized
    };
  }

  const prevRead = options.prevRead && typeof options.prevRead === 'object'
    ? options.prevRead
    : (prevExists ? readSidebarDecorationsStoreSync({ ...options, filePath, cache: false }) : null);

  if (prevRead && prevRead.exists && !prevRead.readOk && options.allowOverwriteUnreadable !== true) {
    return {
      ok: false,
      error: prevRead.corrupted ? 'DECORATIONS_STORE_CORRUPTED_UNQUARANTINED' : 'DECORATIONS_STORE_READ_FAILED',
      code: prevRead.readCode || (prevRead.corrupted ? 'CORRUPTED_JSON' : 'READ_FAILED'),
      written: false,
      removedFile: false,
      filePath,
      fileBytes: prevRead.fileBytes || 0,
      store: emptyStorePayload()
    };
  }

  if (prevRead && prevRead.exists && prevRead.readOk) {
    const prevCanon = buildComparableCoreCanonical(prevRead.store);
    const nextCanon = buildComparableCoreCanonical(normalized);
    if (prevCanon === nextCanon) {
      return {
        ok: true,
        written: false,
        removedFile: false,
        filePath,
        fileBytes: prevRead.fileBytes,
        store: prevRead.store
      };
    }
  }

  const payload = {
    version: SIDEBAR_DECORATIONS_SCHEMA_VERSION,
    updatedAt: normalized.updatedAt,
    clearedAt: normalized.clearedAt,
    scopes: normalized.scopes
  };
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_DECORATIONS_FILE_BYTES) {
    return {
      ok: false,
      error: 'DECORATIONS_STORE_FILE_TOO_LARGE',
      code: 'FILE_TOO_LARGE',
      written: false,
      removedFile: false,
      filePath,
      fileBytes: prevRead?.fileBytes || 0,
      store: prevRead?.store || emptyStorePayload()
    };
  }

  if (fsImpl === fs && typeof safeWriteJsonSync === 'function') {
    const wr = safeWriteJsonSync(filePath, payload, {
      indent: 0
    });
    if (!wr || !wr.ok) {
      invalidateSidebarDecorationsCache(filePath);
      return {
        ok: false,
        error: wr?.error || 'WRITE_FAILED',
        code: wr?.code || 'WRITE_FAILED',
        written: false,
        removedFile: false,
        filePath,
        fileBytes: statFileSizeSafe(filePath, fsImpl),
        store: prevRead?.store || emptyStorePayload()
      };
    }
    if (process.platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(filePath, 0o600); } catch { }
    }
  } else {
    try {
      const parentDir = path.dirname(filePath);
      if (typeof fsImpl.mkdirSync === 'function') {
        fsImpl.mkdirSync(parentDir, { recursive: true, mode: 0o700 });
      }
      const tmpPath = `${filePath}.tmp_${process.pid}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      fsImpl.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      try {
        fsImpl.renameSync(tmpPath, filePath);
      } catch (renErr) {
        try { fsImpl.unlinkSync(tmpPath); } catch { }
        throw renErr;
      }
    } catch (err) {
      invalidateSidebarDecorationsCache(filePath);
      return {
        ok: false,
        error: err?.message || 'WRITE_FAILED',
        code: err?.code || 'WRITE_FAILED',
        written: false,
        removedFile: false,
        filePath,
        fileBytes: statFileSizeSafe(filePath, fsImpl),
        store: prevRead?.store || emptyStorePayload()
      };
    }
  }

  const finalStat = inspectPathLstatSafe(filePath, fsImpl);
  const fileBytes = (finalStat.exists && finalStat.isFile && finalStat.stat) ? (Number(finalStat.stat.size) || 0) : Buffer.byteLength(serialized, 'utf8');
  const mtimeMs = Number(finalStat.stat?.mtimeMs) || 0;
  if (fsImpl === fs) {
    const cacheKey = normalizeCachePathKey(filePath);
    if (cacheKey) {
      setBoundedStoreCache(cacheKey, {
        fileBytes,
        mtimeMs,
        minExpireAt: computeMinStoreExpireAt(normalized),
        store: cloneStoreSnapshot(normalized)
      });
    }
  }

  return {
    ok: true,
    written: true,
    removedFile: false,
    filePath,
    fileBytes,
    store: normalized
  };
}

function estimateSingleEntryBytes(entry) {
  try {
    return Buffer.byteLength(JSON.stringify(entry), 'utf8') + 24;
  } catch {
    return 128;
  }
}

function inspectSidebarDecorationsStorage(options = {}) {
  const readRes = options.preloadedRead && typeof options.preloadedRead === 'object'
    ? options.preloadedRead
    : readSidebarDecorationsStoreSync(options);
  const { filePath, exists, fileBytes, store } = readRes;
  const hasActiveFilter = options.activeSessionIds instanceof Set || Array.isArray(options.activeSessionIds);
  const activeSet = hasActiveFilter
    ? new Set(
        Array.from(options.activeSessionIds instanceof Set ? options.activeSessionIds : options.activeSessionIds)
          .map((x) => normalizeDecorationCascadeId(x))
          .filter(Boolean)
      )
    : null;

  const bySession = {};
  const rawSessionEst = {};
  const orphanSessionSet = new Set();
  let totalCount = 0;
  let scopeCount = 0;
  let orphanCount = 0;
  let rawTotalEst = 0;
  let rawOrphanEst = 0;

  if (isPlainObject(store?.scopes)) {
    for (const bucket of Object.values(store.scopes)) {
      if (!isPlainObject(bucket) || !isPlainObject(bucket.entries)) continue;
      const entries = Object.values(bucket.entries);
      if (entries.length > 0) scopeCount += 1;
      for (const entry of entries) {
        if (!entry || !entry.cascadeId) continue;
        const cid = entry.cascadeId;
        const est = estimateSingleEntryBytes(entry);
        totalCount += 1;
        rawTotalEst += est;
        if (!bySession[cid]) {
          bySession[cid] = { count: 0, bytes: 0, updatedAt: 0 };
          rawSessionEst[cid] = 0;
        }
        bySession[cid].count += 1;
        if (Number(entry.updatedAt || 0) > bySession[cid].updatedAt) {
          bySession[cid].updatedAt = Number(entry.updatedAt || 0);
        }
        rawSessionEst[cid] += est;
        if (activeSet && !activeSet.has(cid)) {
          orphanCount += 1;
          rawOrphanEst += est;
          orphanSessionSet.add(cid);
        }
      }
    }
  }

  const scaleBase = fileBytes > 0 && rawTotalEst > 0 ? fileBytes / rawTotalEst : 1;
  for (const cid of Object.keys(bySession)) {
    bySession[cid].bytes = Math.max(0, Math.round(rawSessionEst[cid] * scaleBase));
  }
  const orphanBytes = orphanCount > 0
    ? (orphanCount === totalCount && fileBytes > 0 ? fileBytes : Math.max(0, Math.round(rawOrphanEst * scaleBase)))
    : 0;

  return {
    filePath,
    exists,
    bytes: fileBytes,
    totalCount,
    scopeCount,
    sessionCount: Object.keys(bySession).length,
    bySession,
    orphanCount,
    orphanBytes,
    orphanSessionIds: Array.from(orphanSessionSet).sort(),
    updatedAt: store.updatedAt || 0,
    ...(readRes.symlinkBlocked ? { symlinkBlocked: true } : {}),
    ...(readRes.corrupted ? { corrupted: true, quarantinePath: readRes.quarantinePath || null } : {}),
    ...(readRes.readOk === false && !readRes.corrupted ? { readError: readRes.readError || 'READ_FAILED' } : {})
  };
}

function checkStoreWritableGuard(current, action) {
  if (current.symlinkBlocked) {
    return {
      ok: false,
      error: 'SYMLINK_PATH_BLOCKED',
      code: 'SYMLINK_PATH_BLOCKED',
      action,
      filePath: current.filePath
    };
  }
  if (current.exists && !current.readOk) {
    if (!current.corrupted) {
      return {
        ok: false,
        error: 'DECORATIONS_STORE_READ_FAILED',
        code: current.readCode || 'READ_FAILED',
        detail: current.readError || '',
        action,
        filePath: current.filePath
      };
    }
    if (!current.quarantinePath && action !== 'clearAll') {
      return {
        ok: false,
        error: 'DECORATIONS_STORE_CORRUPTED_UNQUARANTINED',
        code: 'CORRUPTED_JSON',
        action,
        filePath: current.filePath
      };
    }
  }
  return null;
}

function resolveAuthoritativeScope(req, options, filePath) {
  const backendAccount = normalizeAccountScopeToken(options.backendAccountScopeKey || options.accountScopeKey || '');
  const reqAccount = normalizeAccountScopeToken(req.accountScopeKey || '');
  if (options.switchInProgress === true) {
    return { ok: false, switchInProgress: true, error: 'ACCOUNT_SWITCH_IN_PROGRESS', code: 'ACCOUNT_SWITCH_IN_PROGRESS' };
  }
  if (backendAccount && reqAccount && backendAccount !== reqAccount) {
    return { ok: false, mismatch: true, error: 'ACCOUNT_SCOPE_MISMATCH', code: 'ACCOUNT_SCOPE_MISMATCH' };
  }
  const effectiveAccount = backendAccount || reqAccount;
  const hostScopeToken = normalizeAccountScopeToken(req.hostScopeToken || options.hostScopeToken || '');
  const profileKey = options.profileKey
    || options.appDataDir
    || path.dirname(path.resolve(filePath));
  const scopeKey = deriveDecorationScopeKey({
    profileKey,
    accountScopeKey: effectiveAccount,
    hostScopeToken
  });
  return { ok: true, scopeKey };
}

function buildScopeEntriesMap(store, scopeKey) {
  const bucket = isPlainObject(store?.scopes?.[scopeKey]) ? store.scopes[scopeKey] : null;
  const out = {};
  if (bucket && isPlainObject(bucket.entries)) {
    for (const [cid, entry] of Object.entries(bucket.entries)) {
      const cloned = cloneEntry(entry);
      if (cloned) out[cid] = cloned;
    }
  }
  return out;
}

function dispatchSidebarDecorationsAction(payload = {}, options = {}) {
  const req = isPlainObject(payload) ? payload : {};
  const action = String(req.action || 'load').trim();
  if (options && options.clientRequest === true && !CLIENT_ALLOWED_DECORATION_ACTIONS.has(action)) {
    return {
      ok: false,
      error: 'ACTION_NOT_ALLOWED_FROM_CLIENT',
      code: 'ACTION_NOT_ALLOWED_FROM_CLIENT',
      action
    };
  }
  const fsImpl = options.fs || fs;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const opts = {
    ...options,
    fs: fsImpl,
    nowMs
  };
  const filePath = resolveDecorationsFilePath(opts);
  const watermarkKey = fsImpl === fs ? normalizeCachePathKey(filePath) : '';

  if (action === 'load' || action === 'get' || action === 'list') {
    const scopeRes = resolveAuthoritativeScope(req, opts, filePath);
    if (!scopeRes.ok) {
      if (scopeRes.switchInProgress) {
        return {
          ok: true,
          action: 'load',
          switchInProgress: true,
          scopeKey: '',
          entries: {},
          count: 0,
          fileBytes: 0
        };
      }
      return { ok: false, action: 'load', error: scopeRes.error, code: scopeRes.code };
    }
    const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
    if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
      return {
        ok: false,
        action: 'load',
        error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'DECORATIONS_STORE_READ_FAILED',
        code: current.readCode || 'READ_FAILED',
        detail: current.readError || '',
        filePath: current.filePath
      };
    }
    const scopeKey = scopeRes.scopeKey;
    const memWm = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
    const bucket = current.store.scopes[scopeKey] || null;
    const clearedAt = Math.max(
      Number(current.store.clearedAt) || 0,
      Number(bucket?.clearedAt) || 0,
      Number(memWm?.clearedAt) || 0,
      Number(memWm?.scopeClearedAt?.[scopeKey]) || 0
    );
    const entries = buildScopeEntriesMap(current.store, scopeKey);
    const filteredEntries = {};
    for (const [cid, entry] of Object.entries(entries)) {
      if (clearedAt > 0 && Number(entry.observedAt || 0) <= clearedAt) continue;
      filteredEntries[cid] = entry;
    }
    const totals = countStoreTotals(current.store);
    return {
      ok: true,
      action: 'load',
      scopeKey,
      clearedAt,
      entries: filteredEntries,
      count: Object.keys(filteredEntries).length,
      totalCount: totals.totalCount,
      scopeCount: totals.scopeCount,
      sessionCount: totals.sessionCount,
      fileBytes: current.fileBytes,
      updatedAt: current.store.updatedAt || 0,
      filePath: current.filePath,
      ...(current.corrupted ? { corrupted: true } : {})
    };
  }

  if (action === 'upsertBatch' || action === 'upsert') {
    const scopeRes = resolveAuthoritativeScope(req, opts, filePath);
    if (!scopeRes.ok) {
      if (scopeRes.switchInProgress) {
        return { ok: true, action: 'upsertBatch', written: false, skippedSwitchInProgress: true, upsertedCount: 0, removedCount: 0 };
      }
      return { ok: false, action: 'upsertBatch', error: scopeRes.error, code: scopeRes.code };
    }
    const scopeKey = scopeRes.scopeKey;
    const rawUpserts = Array.isArray(req.entries)
      ? req.entries
      : (isPlainObject(req.entry) ? [req.entry] : []);
    const rawRemovals = Array.isArray(req.removeSessionIds) ? req.removeSessionIds : [];

    const validUpserts = [];
    const upsertCap = Math.min(rawUpserts.length, MAX_INPUT_BATCH_ITEMS);
    for (let i = 0; i < upsertCap; i += 1) {
      const normalized = normalizeDecorationEntry(rawUpserts[i], nowMs);
      if (normalized) validUpserts.push(normalized);
    }
    const removeIds = [];
    const removeCap = Math.min(rawRemovals.length, MAX_INPUT_BATCH_ITEMS);
    for (let i = 0; i < removeCap; i += 1) {
      const cid = normalizeDecorationCascadeId(rawRemovals[i]);
      if (cid) removeIds.push(cid);
    }

    if (validUpserts.length === 0 && removeIds.length === 0) {
      return { ok: true, action: 'upsertBatch', scopeKey, written: false, upsertedCount: 0, removedCount: 0 };
    }

    return withDecorationsWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath, quarantineCorrupt: true });
      const guardErr = checkStoreWritableGuard(current, 'upsertBatch');
      if (guardErr) return guardErr;

      const store = cloneStoreSnapshot(current.store);
      const memWm = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
      const globalClearedAt = Math.max(Number(store.clearedAt) || 0, Number(memWm?.clearedAt) || 0);
      if (globalClearedAt > store.clearedAt) store.clearedAt = globalClearedAt;

      if (!store.scopes[scopeKey]) {
        store.scopes[scopeKey] = emptyScopeBucket();
      }
      const bucket = store.scopes[scopeKey];
      const scopeClearedAt = Math.max(
        globalClearedAt,
        Number(bucket.clearedAt) || 0,
        Number(memWm?.scopeClearedAt?.[scopeKey]) || 0
      );

      let upsertedCount = 0;
      let skippedStaleCount = 0;
      const skippedStaleIds = [];
      let removedCount = 0;
      let mutated = false;

      for (const cid of removeIds) {
        if (Object.prototype.hasOwnProperty.call(bucket.entries, cid)) {
          delete bucket.entries[cid];
          bucket.tombstones[cid] = Math.trunc(nowMs);
          removedCount += 1;
          mutated = true;
        }
      }

      for (const entry of validUpserts) {
        if (scopeClearedAt > 0 && entry.observedAt <= scopeClearedAt) {
          skippedStaleCount += 1;
          skippedStaleIds.push(entry.cascadeId);
          continue;
        }
        const tombTs = Object.prototype.hasOwnProperty.call(bucket.tombstones, entry.cascadeId)
          ? Number(bucket.tombstones[entry.cascadeId] || 0)
          : 0;
        if (tombTs > 0 && entry.observedAt <= tombTs) {
          skippedStaleCount += 1;
          skippedStaleIds.push(entry.cascadeId);
          continue;
        }
        const prev = Object.prototype.hasOwnProperty.call(bucket.entries, entry.cascadeId)
          ? bucket.entries[entry.cascadeId]
          : null;
        if (
          prev
          && prev.sig === entry.sig
          && (prev.workspaceHash || '') === (entry.workspaceHash || '')
          && (prev.prFingerprint || '') === (entry.prFingerprint || '')
          && (prev.reviewState || '') === (entry.reviewState || '')
        ) {
          continue;
        }
        delete bucket.tombstones[entry.cascadeId];
        bucket.entries[entry.cascadeId] = {
          ...entry,
          updatedAt: Math.max(entry.updatedAt, Math.trunc(nowMs))
        };
        bucket.updatedAt = Math.max(bucket.updatedAt || 0, Math.trunc(nowMs));
        upsertedCount += 1;
        mutated = true;
      }

      if (!mutated) {
        const totals = countStoreTotals(current.store);
        return {
          ok: true,
          action: 'upsertBatch',
          scopeKey,
          written: false,
          upsertedCount: 0,
          removedCount: 0,
          skippedStaleCount,
          ...(skippedStaleIds.length > 0 ? { skippedStaleIds } : {}),
          fileBytes: current.fileBytes,
          totalCount: totals.totalCount,
          scopeCount: totals.scopeCount,
          sessionCount: totals.sessionCount,
          filePath: current.filePath
        };
      }

      const written = writeSidebarDecorationsStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        allowOverwriteUnreadable: Boolean(current.corrupted && current.quarantinePath),
        removeFileWhenEmpty: true
      });
      const totals = countStoreTotals(written.store);
      return {
        ok: written.ok !== false,
        ...(written.error ? { error: written.error } : {}),
        ...(written.code ? { code: written.code } : {}),
        action: 'upsertBatch',
        scopeKey,
        written: Boolean(written.written),
        upsertedCount: written.ok !== false ? upsertedCount : 0,
        removedCount: written.ok !== false ? removedCount : 0,
        skippedStaleCount,
        ...(skippedStaleIds.length > 0 ? { skippedStaleIds } : {}),
        fileBytes: written.fileBytes,
        totalCount: totals.totalCount,
        scopeCount: totals.scopeCount,
        sessionCount: totals.sessionCount,
        filePath: written.filePath
      };
    });
  }

  if (action === 'clearSession' || action === 'removeSessions') {
    const rawIds = Array.isArray(req.sessionIds)
      ? req.sessionIds
      : (Array.isArray(req.conversationIds) ? req.conversationIds : (req.cascadeId ? [req.cascadeId] : []));
    const idSet = new Set(rawIds.map((x) => normalizeDecorationCascadeId(x)).filter(Boolean));
    if (idSet.size === 0) {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      if (current.symlinkBlocked || (current.exists && !current.readOk && !current.corrupted)) {
        return {
          ok: false,
          action,
          error: current.symlinkBlocked ? 'SYMLINK_PATH_BLOCKED' : 'DECORATIONS_STORE_READ_FAILED',
          code: current.readCode || 'READ_FAILED',
          filePath: current.filePath
        };
      }
      return {
        ok: true,
        action,
        removedCount: 0,
        removedSessionIds: [],
        removedEntries: [],
        beforeBytes: current.fileBytes,
        afterBytes: current.fileBytes,
        reclaimedBytes: 0,
        written: false,
        filePath: current.filePath
      };
    }

    return withDecorationsWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, action);
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const beforeBytes = current.fileBytes;
      const removedSessionSet = new Set();
      const removedEntries = [];
      let removedCount = 0;

      for (const [scopeKey, bucket] of Object.entries(store.scopes)) {
        if (!isPlainObject(bucket) || !isPlainObject(bucket.entries)) continue;
        for (const cid of idSet) {
          if (Object.prototype.hasOwnProperty.call(bucket.entries, cid)) {
            removedEntries.push({ scopeKey, entry: cloneEntry(bucket.entries[cid]) });
            delete bucket.entries[cid];
            if (req.dropTombstones !== true) {
              bucket.tombstones[cid] = Math.trunc(nowMs);
            }
            removedSessionSet.add(cid);
            removedCount += 1;
          }
        }
      }

      if (removedCount === 0) {
        return {
          ok: true,
          action,
          removedCount: 0,
          removedSessionIds: [],
          removedEntries: [],
          beforeBytes,
          afterBytes: beforeBytes,
          reclaimedBytes: 0,
          written: false,
          filePath: current.filePath
        };
      }

      const totalsBeforeWrite = countStoreTotals(store);
      const dropAllIfEmpty = req.removeFileWhenEmpty === true && totalsBeforeWrite.totalCount === 0;
      if (dropAllIfEmpty && req.dropTombstones === true) {
        for (const bucket of Object.values(store.scopes)) {
          if (isPlainObject(bucket)) bucket.tombstones = {};
        }
      }

      const written = writeSidebarDecorationsStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        removeFileWhenEmpty: dropAllIfEmpty,
        forceRemoveFile: dropAllIfEmpty && req.dropTombstones === true
      });
      const totals = countStoreTotals(written.store);
      return {
        ok: written.ok !== false,
        ...(written.error ? { error: written.error } : {}),
        ...(written.code ? { code: written.code } : {}),
        action,
        removedCount: written.ok !== false ? removedCount : 0,
        removedSessionIds: written.ok !== false ? Array.from(removedSessionSet).sort() : [],
        removedEntries: written.ok !== false ? removedEntries : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        removedFile: Boolean(written.removedFile),
        written: Boolean(written.written),
        totalCount: totals.totalCount,
        scopeCount: totals.scopeCount,
        sessionCount: totals.sessionCount,
        filePath: written.filePath
      };
    });
  }

  if (action === 'pruneOrphans') {
    const hasExplicitActive = req.activeSessionIds instanceof Set || Array.isArray(req.activeSessionIds);
    if (!hasExplicitActive) {
      return { ok: false, error: 'ACTIVE_SESSION_IDS_REQUIRED', code: 'ACTIVE_SESSION_IDS_REQUIRED', action: 'pruneOrphans' };
    }
    const rawActiveList = req.activeSessionIds instanceof Set
      ? Array.from(req.activeSessionIds)
      : req.activeSessionIds;
    const activeIds = new Set(rawActiveList.map((x) => normalizeDecorationCascadeId(x)).filter(Boolean));

    return withDecorationsWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'pruneOrphans');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const beforeBytes = current.fileBytes;
      const removedSessionSet = new Set();
      let removedCount = 0;
      let tombPruned = 0;

      for (const [scopeKey, bucket] of Object.entries(store.scopes)) {
        if (!isPlainObject(bucket)) continue;
        if (isPlainObject(bucket.entries)) {
          for (const cid of Object.keys(bucket.entries)) {
            if (!activeIds.has(cid)) {
              delete bucket.entries[cid];
              removedSessionSet.add(cid);
              removedCount += 1;
            }
          }
        }
        if (isPlainObject(bucket.tombstones)) {
          for (const cid of Object.keys(bucket.tombstones)) {
            if (!activeIds.has(cid)) {
              delete bucket.tombstones[cid];
              tombPruned += 1;
            }
          }
        }
        const emptyBucket = (!isPlainObject(bucket.entries) || Object.keys(bucket.entries).length === 0)
          && (!isPlainObject(bucket.tombstones) || Object.keys(bucket.tombstones).length === 0)
          && !(Number(bucket.clearedAt) > 0);
        if (emptyBucket) {
          delete store.scopes[scopeKey];
        }
      }

      if (removedCount === 0 && tombPruned === 0) {
        return {
          ok: true,
          action: 'pruneOrphans',
          removedCount: 0,
          removedSessionIds: [],
          beforeBytes,
          afterBytes: beforeBytes,
          reclaimedBytes: 0,
          written: false,
          filePath: current.filePath
        };
      }

      const totalsAfter = countStoreTotals(store);
      const canRemoveFile = totalsAfter.totalCount === 0 && isStoreCompletelyEmpty(store);
      const written = writeSidebarDecorationsStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current,
        removeFileWhenEmpty: canRemoveFile,
        forceRemoveFile: canRemoveFile
      });
      const totals = countStoreTotals(written.store);
      return {
        ok: written.ok !== false,
        ...(written.error ? { error: written.error } : {}),
        ...(written.code ? { code: written.code } : {}),
        action: 'pruneOrphans',
        removedCount: written.ok !== false ? removedCount : 0,
        removedSessionIds: written.ok !== false ? Array.from(removedSessionSet).sort() : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        removedFile: Boolean(written.removedFile),
        written: Boolean(written.written),
        totalCount: totals.totalCount,
        scopeCount: totals.scopeCount,
        sessionCount: totals.sessionCount,
        filePath: written.filePath
      };
    });
  }

  if (action === 'clearAll') {
    return withDecorationsWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'clearAll');
      if (guardErr) return guardErr;
      const beforeBytes = current.fileBytes;
      const removedSessionSet = new Set();
      let removedCount = 0;
      if (isPlainObject(current.store?.scopes)) {
        for (const bucket of Object.values(current.store.scopes)) {
          if (!isPlainObject(bucket?.entries)) continue;
          for (const cid of Object.keys(bucket.entries)) {
            removedSessionSet.add(cid);
            removedCount += 1;
          }
        }
      }
      const dropWatermark = req.dropClearedWatermark === true;
      const keepClearedWatermarkOnDisk = !dropWatermark && (req.keepClearedWatermark === true || req.removeFileWhenEmpty === false);
      const nextClearedAt = dropWatermark
        ? 0
        : Math.max(Math.trunc(nowMs), Number(current.store.clearedAt) || 0);
      if (watermarkKey) {
        setBoundedWatermarkCache(watermarkKey, { clearedAt: nextClearedAt });
      }
      const hadAny = removedCount > 0 || current.exists || keepClearedWatermarkOnDisk;
      if (!hadAny) {
        return {
          ok: true,
          action: 'clearAll',
          removedCount: 0,
          removedSessionIds: [],
          beforeBytes: 0,
          afterBytes: 0,
          reclaimedBytes: 0,
          written: false,
          ...(nextClearedAt > 0 ? { clearedAt: nextClearedAt } : {}),
          filePath: current.filePath
        };
      }

      const nextStore = {
        version: SIDEBAR_DECORATIONS_SCHEMA_VERSION,
        updatedAt: Math.trunc(nowMs),
        clearedAt: keepClearedWatermarkOnDisk ? nextClearedAt : 0,
        scopes: {}
      };
      const forceRemoveFile = !keepClearedWatermarkOnDisk && req.removeFileWhenEmpty !== false;
      const written = writeSidebarDecorationsStoreSync(nextStore, {
        ...opts,
        filePath,
        prevRead: current,
        allowOverwriteUnreadable: Boolean(current.corrupted),
        removeFileWhenEmpty: forceRemoveFile,
        forceRemoveFile
      });
      return {
        ok: written.ok !== false,
        ...(written.error ? { error: written.error } : {}),
        ...(written.code ? { code: written.code } : {}),
        action: 'clearAll',
        removedCount: written.ok !== false ? removedCount : 0,
        removedSessionIds: written.ok !== false ? Array.from(removedSessionSet).sort() : [],
        beforeBytes,
        afterBytes: written.fileBytes,
        reclaimedBytes: written.ok !== false ? Math.max(0, beforeBytes - written.fileBytes) : 0,
        removedFile: Boolean(written.removedFile),
        written: Boolean(written.written),
        totalCount: 0,
        scopeCount: 0,
        sessionCount: 0,
        ...(nextClearedAt > 0 ? { clearedAt: nextClearedAt } : {}),
        filePath: written.filePath
      };
    });
  }

  if (action === 'restoreEntries') {
    const items = Array.isArray(req.entries) ? req.entries : [];
    const normalizedItems = [];
    const cap = Math.min(items.length, MAX_DECORATION_ENTRIES_GLOBAL);
    for (let i = 0; i < cap; i += 1) {
      const it = items[i];
      if (!isPlainObject(it)) continue;
      const sk = String(it.scopeKey || '').trim().toLowerCase();
      if (!SAFE_SCOPE_KEY_RE.test(sk)) continue;
      const entry = normalizeDecorationEntry(it.entry || it, nowMs);
      if (entry) normalizedItems.push({ scopeKey: sk, entry });
    }
    if (normalizedItems.length === 0) {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      return {
        ok: true,
        action: 'restoreEntries',
        restoredCount: 0,
        written: false,
        fileBytes: current.fileBytes,
        filePath: current.filePath
      };
    }

    return withDecorationsWriteLockSync(filePath, fsImpl, opts, () => {
      const current = readSidebarDecorationsStoreSync({ ...opts, filePath });
      const guardErr = checkStoreWritableGuard(current, 'restoreEntries');
      if (guardErr) return guardErr;
      const store = cloneStoreSnapshot(current.store);
      const memWm = watermarkKey ? inMemoryWatermarkCache.get(watermarkKey) : null;
      const globalClearedAt = Math.max(Number(store.clearedAt) || 0, Number(memWm?.clearedAt) || 0);
      let restoredCount = 0;
      for (const { scopeKey, entry } of normalizedItems) {
        if (!store.scopes[scopeKey]) store.scopes[scopeKey] = emptyScopeBucket();
        const bucket = store.scopes[scopeKey];
        const effectiveClearedAt = Math.max(
          globalClearedAt,
          Number(bucket.clearedAt) || 0,
          Number(memWm?.scopeClearedAt?.[scopeKey]) || 0
        );
        delete bucket.tombstones[entry.cascadeId];
        if (!Object.prototype.hasOwnProperty.call(bucket.entries, entry.cascadeId)) {
          restoredCount += 1;
        }
        const minObservedAt = effectiveClearedAt > 0
          ? Math.max(Math.trunc(nowMs), effectiveClearedAt + 1)
          : 0;
        const restoredObservedAt = Math.max(Number(entry.observedAt) || 0, minObservedAt);
        const restoredUpdatedAt = Math.max(Number(entry.updatedAt) || 0, restoredObservedAt, Math.trunc(nowMs));
        bucket.entries[entry.cascadeId] = {
          ...entry,
          observedAt: restoredObservedAt,
          updatedAt: restoredUpdatedAt
        };
        bucket.updatedAt = Math.max(bucket.updatedAt || 0, restoredUpdatedAt);
      }
      const written = writeSidebarDecorationsStoreSync(store, {
        ...opts,
        filePath,
        prevRead: current
      });
      const totals = countStoreTotals(written.store);
      return {
        ok: written.ok !== false,
        ...(written.error ? { error: written.error } : {}),
        ...(written.code ? { code: written.code } : {}),
        action: 'restoreEntries',
        restoredCount: written.ok !== false ? restoredCount : 0,
        written: Boolean(written.written),
        fileBytes: written.fileBytes,
        totalCount: totals.totalCount,
        scopeCount: totals.scopeCount,
        sessionCount: totals.sessionCount,
        filePath: written.filePath
      };
    });
  }

  return { ok: false, error: `UNKNOWN_DECORATION_ACTION: ${action}`, code: 'UNKNOWN_ACTION', action };
}

const UNTRUSTED_DECORATION_REQUEST_KEYS = [
  'stateDir',
  'storageDir',
  'dataDir',
  'decorationsStateDir',
  'decorationsFilePath',
  'filePath',
  'appDataDir',
  'profileKey',
  'scopeKey',
  'trustExplicitScopeKey',
  'backendAccountScopeKey',
  'switchInProgress',
  'fs',
  'fsp',
  'customFs',
  'env',
  'homeDir',
  'platform',
  'cliProfilesDir',
  'disableLock',
  'clientRequest',
  '__proto__',
  'constructor',
  'prototype'
];

function stripUntrustedDecorationRequestFields(rawPayload) {
  const src = isPlainObject(rawPayload) ? rawPayload : {};
  const reqBody = {};
  for (const [k, v] of Object.entries(src)) {
    if (UNTRUSTED_DECORATION_REQUEST_KEYS.includes(k)) continue;
    reqBody[k] = v;
  }
  return reqBody;
}

function resolveRuntimeDecorationOptions(rawReq = {}, baseOpts = {}) {
  const opts = isPlainObject(baseOpts) ? { ...baseOpts } : {};
  const isTestMode = process.env.AG_METER_TEST_MODE === '1';
  if (isTestMode && isPlainObject(rawReq)) {
    if (typeof rawReq.stateDir === 'string' && rawReq.stateDir.trim()) {
      opts.stateDir = rawReq.stateDir.trim();
    }
    if (typeof rawReq.profileKey === 'string' && rawReq.profileKey.trim()) {
      opts.profileKey = rawReq.profileKey.trim();
    }
    if (typeof rawReq.backendAccountScopeKey === 'string' && rawReq.backendAccountScopeKey.trim()) {
      opts.backendAccountScopeKey = rawReq.backendAccountScopeKey.trim();
    }
    if (typeof rawReq.switchInProgress === 'boolean') {
      opts.switchInProgress = rawReq.switchInProgress;
    }
  }

  if (!opts.profileKey) {
    let primaryAppDir = '';
    try {
      const env = opts.env || process.env || {};
      const explicitAppDir = env.AG_DIR || env.ANTIGRAVITY_APP_DATA_DIR || env.JETSKI_APP_DATA_DIR || '';
      if (typeof explicitAppDir === 'string' && explicitAppDir.trim()) {
        primaryAppDir = path.resolve(explicitAppDir.trim());
      } else {
        const storageStats = require('./meter-session-storage-stats');
        if (typeof storageStats.resolveAppDataDirs === 'function') {
          const dirs = storageStats.resolveAppDataDirs({ env });
          if (Array.isArray(dirs) && dirs[0]) primaryAppDir = path.resolve(dirs[0]);
        }
      }
    } catch { }
    const resolvedStateDir = resolveDecorationsStateDir(opts);
    opts.profileKey = primaryAppDir ? `${resolvedStateDir}|${primaryAppDir}` : resolvedStateDir;
  }

  if (opts.backendAccountScopeKey === undefined && opts.switchInProgress === undefined && !isTestMode) {
    try {
      const acctMod = require('./meter-accounts');
      const mgr = typeof acctMod.getSharedAccountsManager === 'function' ? acctMod.getSharedAccountsManager() : null;
      if (mgr && typeof mgr.getOverviewState === 'function') {
        const ov = mgr.getOverviewState();
        const switching = Boolean((typeof mgr.isSwitchInFlight === 'function' && mgr.isSwitchInFlight()) || ov?.switchInProgress);
        if (switching) {
          opts.switchInProgress = true;
        } else {
          const activeScope = ov?.activeAccountScopeKey
            || (ov?.activeAccountEmail && typeof acctMod.buildAccountScopeKey === 'function'
              ? acctMod.buildAccountScopeKey(ov.activeAccountEmail)
              : '');
          if (activeScope) opts.backendAccountScopeKey = String(activeScope).trim();
        }
      }
    } catch { }
  }

  return opts;
}

module.exports = {
  SIDEBAR_DECORATIONS_FILENAME,
  SIDEBAR_DECORATIONS_SCHEMA_VERSION,
  CLIENT_ALLOWED_DECORATION_ACTIONS,
  MAX_DECORATION_ENTRIES_GLOBAL,
  MAX_DECORATION_ENTRIES_PER_SCOPE,
  MAX_DECORATIONS_FILE_BYTES,
  DECORATION_TTL_MS,
  TOMBSTONE_TTL_MS,
  resolveDecorationsStateDir,
  resolveDecorationsFilePath,
  normalizeDecorationCascadeId,
  normalizeFingerprintToken,
  deriveDecorationScopeKey,
  sanitizeDecorationSpec,
  normalizeDecorationEntry,
  stripUntrustedDecorationRequestFields,
  resolveRuntimeDecorationOptions,
  invalidateSidebarDecorationsCache,
  checkDecorationsPathSymlinkSync,
  checkDecorationsPathSymlinkAsync,
  readSidebarDecorationsStoreSync,
  writeSidebarDecorationsStoreSync,
  inspectSidebarDecorationsStorage,
  sanitizeDecorationsResponseForClient,
  dispatchSidebarDecorationsAction,
  handleSidebarDecorationsAction: dispatchSidebarDecorationsAction
};
