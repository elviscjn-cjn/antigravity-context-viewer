'use strict';
/**
 * Antigravity 会话记录导出后端服务 (meter-session-export.js)
 *
 * 第三方实现参考声明：
 * 会话轮次归集与 transcript.jsonl 解析思路参考自 agy-powertools (MIT License) 的
 * lib/session-parser.mjs (exportTranscript)，并在此基础上完整扩展了 Markdown / 单文件自包含 HTML
 * 渲染、超链接与本地 file:/// 行号锚点保真、裸 URL 尾标点剥离、思考过程/工具调用折叠、
 * 附件路径引用及跨平台文件名清洗。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

const VALID_CONVERSATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const ILLEGAL_FILENAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f\x7f]+/g;
const SAFE_HREF_PROTOCOL_RE = /^(?:https?:|mailto:|file:)/i;
const TRAILING_PUNCT_RE = /[.,;:!?。，、；：！？"'”’`>》】」』]$/;
const IGNORED_WSL_DISTRO_RE = /^(?:docker-desktop(?:-data)?|rancher-desktop(?:-data)?|podman-machine(?:-.*)?)$/i;
const DEFAULT_WSL_APP_DATA_CACHE_TTL_MS = 15000;
const DEFAULT_WSL_SYNC_BUDGET_MS = 60;
const DEFAULT_WSL_ASYNC_TIMEOUT_MS = 1200;
const MAX_WSL_DISTROS_SCAN = 16;
const MAX_WSL_HOMES_PER_DISTRO = 32;
const WSL_APP_DATA_CACHE_BY_FS = new WeakMap();

function isValidConversationId(id) {
  return typeof id === 'string' && VALID_CONVERSATION_ID_RE.test(id.trim());
}

function isWindowsUncPath(p) {
  return typeof p === 'string' && (p.startsWith('\\\\') || p.startsWith('//'));
}

function normalizeCandidateDirPath(p, platform) {
  if (!p || typeof p !== 'string') return '';
  const trimmed = p.trim();
  if (!trimmed) return '';
  if (isWindowsUncPath(trimmed)) {
    return path.win32.normalize(trimmed).replace(/[\\/]+$/, '');
  }
  if (platform === 'win32' && /^[A-Za-z]:[\\/]/.test(trimmed)) {
    return path.win32.normalize(trimmed).replace(/[\\/]+$/, '');
  }
  return path.resolve(trimmed);
}

function joinPathForDir(baseDir, ...segments) {
  if (isWindowsUncPath(baseDir) || /^[A-Za-z]:[\\/]/.test(baseDir)) {
    return path.win32.join(baseDir, ...segments);
  }
  return path.join(baseDir, ...segments);
}

function expandGeminiAppDataCandidatesFromHome(rawHomePath, platform) {
  const normalized = normalizeCandidateDirPath(rawHomePath, platform);
  if (!normalized) return [];
  const lower = normalized.replace(/\\/g, '/').toLowerCase();
  if (lower.endsWith('/.gemini/antigravity') || lower.endsWith('/.gemini/antigravity-cli')) {
    return [normalized];
  }
  if (lower.endsWith('/.gemini')) {
    return [
      joinPathForDir(normalized, 'antigravity'),
      joinPathForDir(normalized, 'antigravity-cli')
    ];
  }
  return [
    joinPathForDir(normalized, '.gemini', 'antigravity'),
    joinPathForDir(normalized, '.gemini', 'antigravity-cli')
  ];
}

function getWslAppDataCacheMap(fsImpl) {
  const keyObj = (fsImpl && (typeof fsImpl === 'object' || typeof fsImpl === 'function')) ? fsImpl : fs;
  let cacheMap = WSL_APP_DATA_CACHE_BY_FS.get(keyObj);
  if (!cacheMap) {
    cacheMap = new Map();
    WSL_APP_DATA_CACHE_BY_FS.set(keyObj, cacheMap);
  }
  return cacheMap;
}

function resetWslAppDataCache(fsImpl = null) {
  if (fsImpl) {
    WSL_APP_DATA_CACHE_BY_FS.delete(fsImpl);
    return;
  }
  WSL_APP_DATA_CACHE_BY_FS.delete(fs);
}

function resolveWslScanConfig(options = {}) {
  const platform = options.platform || process.platform;
  const disabled = options.includeWsl === false || process.env.AG_DISABLE_WSL_SCAN === '1';
  const hasExplicitHomes = Array.isArray(options.wslHomes) && options.wslHomes.length > 0;
  const hasExplicitRoots = Array.isArray(options.wslUncRoots) && options.wslUncRoots.length > 0;
  const hasExplicitDistros = Array.isArray(options.wslDistros) && options.wslDistros.length > 0;
  const hasCustomFs = Boolean(options.fs && options.fs !== fs);
  const allowAutoScan = !disabled && (
    options.includeWsl === true
    || hasExplicitRoots
    || hasExplicitDistros
    || (platform === 'win32' && (hasCustomFs || process.env.AG_METER_TEST_MODE !== '1'))
  );
  const uncRoots = hasExplicitRoots
    ? options.wslUncRoots.map((r) => String(r || '').trim()).filter(Boolean)
    : ['\\\\wsl.localhost'];
  const explicitDistros = hasExplicitDistros
    ? options.wslDistros.map((d) => String(d || '').trim()).filter((d) => d && !IGNORED_WSL_DISTRO_RE.test(d))
    : null;
  const ttlMs = Number.isFinite(Number(options.wslCacheTtlMs)) && Number(options.wslCacheTtlMs) >= 0
    ? Number(options.wslCacheTtlMs)
    : DEFAULT_WSL_APP_DATA_CACHE_TTL_MS;
  const budgetMs = Number.isFinite(Number(options.wslSyncBudgetMs)) && Number(options.wslSyncBudgetMs) > 0
    ? Number(options.wslSyncBudgetMs)
    : DEFAULT_WSL_SYNC_BUDGET_MS;
  const cacheKey = `${platform}|${uncRoots.join(',')}|${explicitDistros ? explicitDistros.join(',') : '*'}`;
  return {
    platform,
    disabled,
    hasExplicitHomes,
    allowAutoScan,
    uncRoots,
    explicitDistros,
    ttlMs,
    budgetMs,
    cacheKey
  };
}

function extractDirEntryNames(entries, limit) {
  if (!Array.isArray(entries)) return [];
  const names = [];
  for (let i = 0; i < entries.length && names.length < limit; i += 1) {
    const entry = entries[i];
    if (typeof entry === 'string') {
      const clean = entry.trim();
      if (clean && !clean.startsWith('.')) names.push(clean);
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name || '').trim();
    if (!name || name.startsWith('.')) continue;
    const isDir = typeof entry.isDirectory === 'function' ? entry.isDirectory() : true;
    const isLink = typeof entry.isSymbolicLink === 'function' ? entry.isSymbolicLink() : false;
    if (isDir || isLink) names.push(name);
  }
  return names;
}

function collectWslCandidateAppDataDirsSync(options = {}) {
  const cfg = resolveWslScanConfig(options);
  if (cfg.disabled) return [];
  const fsImpl = options.fs || fs;
  const nowFn = typeof options.now === 'function' ? options.now : Date.now;
  const out = [];
  const seen = new Set();
  const pushCandidate = (p) => {
    const normalized = normalizeCandidateDirPath(p, cfg.platform);
    if (!normalized) return;
    const dedupeKey = (cfg.platform === 'win32' || isWindowsUncPath(normalized)) ? normalized.toLowerCase() : normalized;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      out.push(normalized);
    }
  };

  if (cfg.hasExplicitHomes) {
    for (const h of options.wslHomes) {
      for (const cand of expandGeminiAppDataCandidatesFromHome(h, cfg.platform)) {
        pushCandidate(cand);
      }
    }
  }

  if (!cfg.allowAutoScan) return out;

  const cacheMap = getWslAppDataCacheMap(fsImpl);
  const nowMs = nowFn();
  if (!options.forceWslRefresh && cfg.ttlMs > 0) {
    const cached = cacheMap.get(cfg.cacheKey);
    if (cached && cached.expiresAt > nowMs) {
      for (const dir of cached.dirs) pushCandidate(dir);
      return out;
    }
  }

  const discovered = [];
  const discoveredSeen = new Set();
  const pushDiscovered = (p) => {
    const normalized = normalizeCandidateDirPath(p, cfg.platform);
    if (!normalized) return;
    const dedupeKey = (cfg.platform === 'win32' || isWindowsUncPath(normalized)) ? normalized.toLowerCase() : normalized;
    if (!discoveredSeen.has(dedupeKey)) {
      discoveredSeen.add(dedupeKey);
      discovered.push(normalized);
    }
  };

  const startedAt = nowFn();
  const exceededBudget = () => (nowFn() - startedAt) >= cfg.budgetMs;

  const scanHomeDir = (userHome) => {
    if (exceededBudget()) return;
    const geminiDir = joinPathForDir(userHome, '.gemini');
    let hasGeminiDir = false;
    try {
      hasGeminiDir = typeof fsImpl.existsSync === 'function' ? Boolean(fsImpl.existsSync(geminiDir)) : false;
    } catch {
      hasGeminiDir = false;
    }
    if (!hasGeminiDir) return;
    const agDir = joinPathForDir(geminiDir, 'antigravity');
    const cliDir = joinPathForDir(geminiDir, 'antigravity-cli');
    try {
      if (fsImpl.existsSync(agDir)) pushDiscovered(agDir);
    } catch { }
    try {
      if (fsImpl.existsSync(cliDir)) pushDiscovered(cliDir);
    } catch { }
  };

  for (const uncRoot of cfg.uncRoots) {
    if (exceededBudget()) break;
    let distroNames = cfg.explicitDistros;
    if (!distroNames) {
      try {
        if (typeof fsImpl.readdirSync === 'function') {
          const rawEntries = fsImpl.readdirSync(uncRoot, { withFileTypes: true });
          distroNames = extractDirEntryNames(rawEntries, MAX_WSL_DISTROS_SCAN)
            .filter((name) => !IGNORED_WSL_DISTRO_RE.test(name));
        } else {
          distroNames = [];
        }
      } catch {
        distroNames = [];
      }
    }
    for (let i = 0; i < distroNames.length && i < MAX_WSL_DISTROS_SCAN; i += 1) {
      if (exceededBudget()) break;
      const distroRoot = joinPathForDir(uncRoot, distroNames[i]);
      const homeRoot = joinPathForDir(distroRoot, 'home');
      let userNames = [];
      try {
        if (typeof fsImpl.readdirSync === 'function') {
          userNames = extractDirEntryNames(
            fsImpl.readdirSync(homeRoot, { withFileTypes: true }),
            MAX_WSL_HOMES_PER_DISTRO
          );
        }
      } catch {
        userNames = [];
      }
      for (let u = 0; u < userNames.length; u += 1) {
        if (exceededBudget()) break;
        scanHomeDir(joinPathForDir(homeRoot, userNames[u]));
      }
      if (!exceededBudget()) {
        scanHomeDir(joinPathForDir(distroRoot, 'root'));
      }
    }
  }

  if (cfg.ttlMs > 0) {
    cacheMap.set(cfg.cacheKey, {
      expiresAt: nowFn() + cfg.ttlMs,
      dirs: discovered.slice()
    });
  }
  for (const dir of discovered) pushCandidate(dir);
  return out;
}

async function warmWslAppDataCacheAsync(options = {}) {
  const cfg = resolveWslScanConfig(options);
  if (cfg.disabled || !cfg.allowAutoScan) return [];
  const fsImpl = options.fs || fs;
  const fspImpl = options.fsp || fsImpl.promises || (fsImpl === fs ? fsp : null);
  if (!fspImpl || typeof fspImpl.readdir !== 'function') {
    return collectWslCandidateAppDataDirsSync(options);
  }
  const nowFn = typeof options.now === 'function' ? options.now : Date.now;
  const cacheMap = getWslAppDataCacheMap(fsImpl);
  if (!options.forceWslRefresh && cfg.ttlMs > 0) {
    const cached = cacheMap.get(cfg.cacheKey);
    if (cached && cached.expiresAt > nowFn()) {
      return cached.dirs.slice();
    }
  }

  const timeoutMs = Number.isFinite(Number(options.wslProbeTimeoutMs)) && Number(options.wslProbeTimeoutMs) > 0
    ? Number(options.wslProbeTimeoutMs)
    : DEFAULT_WSL_ASYNC_TIMEOUT_MS;

  const runBounded = async (promiseFactory) => {
    let timer = null;
    try {
      const timeoutPromise = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
        timer?.unref?.();
      });
      return await Promise.race([
        Promise.resolve().then(promiseFactory).catch(() => null),
        timeoutPromise
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const existsAsync = async (targetPath) => {
    if (typeof fspImpl.access === 'function') {
      const ok = await runBounded(async () => {
        await fspImpl.access(targetPath);
        return true;
      });
      return Boolean(ok);
    }
    try {
      return typeof fsImpl.existsSync === 'function' ? Boolean(fsImpl.existsSync(targetPath)) : false;
    } catch {
      return false;
    }
  };

  const discovered = [];
  const seen = new Set();
  const pushDiscovered = (p) => {
    const normalized = normalizeCandidateDirPath(p, cfg.platform);
    if (!normalized) return;
    const dedupeKey = (cfg.platform === 'win32' || isWindowsUncPath(normalized)) ? normalized.toLowerCase() : normalized;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      discovered.push(normalized);
    }
  };

  for (const uncRoot of cfg.uncRoots) {
    let distroNames = cfg.explicitDistros;
    if (!distroNames) {
      const rawEntries = await runBounded(() => fspImpl.readdir(uncRoot, { withFileTypes: true }));
      distroNames = extractDirEntryNames(rawEntries, MAX_WSL_DISTROS_SCAN)
        .filter((name) => !IGNORED_WSL_DISTRO_RE.test(name));
    }
    for (let i = 0; i < distroNames.length && i < MAX_WSL_DISTROS_SCAN; i += 1) {
      const distroRoot = joinPathForDir(uncRoot, distroNames[i]);
      const homeRoot = joinPathForDir(distroRoot, 'home');
      const rawUsers = await runBounded(() => fspImpl.readdir(homeRoot, { withFileTypes: true }));
      const userNames = extractDirEntryNames(rawUsers, MAX_WSL_HOMES_PER_DISTRO);
      const userHomes = userNames.map((u) => joinPathForDir(homeRoot, u));
      userHomes.push(joinPathForDir(distroRoot, 'root'));
      for (const userHome of userHomes) {
        const geminiDir = joinPathForDir(userHome, '.gemini');
        if (!(await existsAsync(geminiDir))) continue;
        const agDir = joinPathForDir(geminiDir, 'antigravity');
        const cliDir = joinPathForDir(geminiDir, 'antigravity-cli');
        if (await existsAsync(agDir)) pushDiscovered(agDir);
        if (await existsAsync(cliDir)) pushDiscovered(cliDir);
      }
    }
  }

  if (cfg.ttlMs > 0) {
    cacheMap.set(cfg.cacheKey, {
      expiresAt: nowFn() + cfg.ttlMs,
      dirs: discovered.slice()
    });
  }
  return discovered;
}

function resolveDefaultAppDataDirs(options = {}) {
  const platform = options.platform || process.platform;
  const dirs = [];
  const seen = new Set();
  const pushUnique = (p) => {
    const resolved = normalizeCandidateDirPath(p, platform);
    if (!resolved) return;
    const key = (platform === 'win32' || isWindowsUncPath(resolved)) ? resolved.toLowerCase() : resolved;
    if (!seen.has(key)) {
      seen.add(key);
      dirs.push(resolved);
    }
  };
  if (options.appDataDir) pushUnique(options.appDataDir);
  if (Array.isArray(options.extraDirs)) {
    for (const d of options.extraDirs) pushUnique(d);
  }
  if (process.env.AG_DIR) pushUnique(process.env.AG_DIR);
  if (process.env.ANTIGRAVITY_APP_DATA_DIR) pushUnique(process.env.ANTIGRAVITY_APP_DATA_DIR);
  const home = options.homeDir || os.homedir();
  pushUnique(joinPathForDir(home, '.gemini', 'antigravity'));
  pushUnique(joinPathForDir(home, '.gemini', 'antigravity-cli'));
  const wslDirs = collectWslCandidateAppDataDirsSync(options);
  for (const wslDir of wslDirs) pushUnique(wslDir);
  return dirs;
}

function findTranscriptPath(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  if (!isValidConversationId(cid)) return null;
  const fsImpl = options.fs || fs;
  const dirs = resolveDefaultAppDataDirs(options);
  for (const dir of dirs) {
    const candidates = [
      joinPathForDir(dir, 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl'),
      joinPathForDir(dir, 'brain', cid, 'transcript.jsonl')
    ];
    for (const candidate of candidates) {
      try {
        if (fsImpl.existsSync(candidate)) {
          return { transcriptPath: candidate, appDataDir: dir };
        }
      } catch { }
    }
  }
  return null;
}

async function findTranscriptPathAsync(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  if (!isValidConversationId(cid)) return null;
  const localHit = findTranscriptPath(cid, { ...options, includeWsl: false });
  if (localHit) return localHit;
  await warmWslAppDataCacheAsync(options);
  return findTranscriptPath(cid, options);
}

const PROJECT_BRAND_NAME = 'Antigravity Context Viewer';
const PROJECT_BRAND_URL = 'https://github.com/elvisc06/antigravity-context-viewer';
const DEFAULT_EXPORT_ACCENT = '#3274f6';
const DEFAULT_TOOL_OUTPUT_MAX_CHARS = 8000;
let CACHED_PROJECT_VERSION = '';
try {
  CACHED_PROJECT_VERSION = String(require('./package.json')?.version || '').trim();
} catch {
  try {
    CACHED_PROJECT_VERSION = String(require('../package.json')?.version || '').trim();
  } catch { }
}

function normalizeExportFormat(rawFormat) {
  const f = String(rawFormat || 'md').trim().toLowerCase().replace(/^\.+/, '');
  if (f === 'html' || f === 'pdf') return f;
  return 'md';
}

function normalizeExportAccentColor(rawColor) {
  const s = String(rawColor || '').trim();
  if (!s || s.length > 64) return DEFAULT_EXPORT_ACCENT;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
  if (/^(?:rgba?|hsla?|oklch)\(\s*[0-9.%\s,/-]+\)$/i.test(s)) return s;
  return DEFAULT_EXPORT_ACCENT;
}

function normalizeExportFontSizePt(rawPt) {
  const n = Number(rawPt);
  if (!Number.isFinite(n)) return 11;
  return Math.max(9, Math.min(14, Math.round(n * 2) / 2));
}

function normalizeRoleLabel(rawLabel, fallback) {
  const clean = String(rawLabel || '').replace(/[\r\n\t]+/g, ' ').trim();
  return clean ? clean.slice(0, 32) : fallback;
}

function isWindowsReservedName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return false;
  const dotIdx = trimmed.indexOf('.');
  const base = (dotIdx >= 0 ? trimmed.slice(0, dotIdx) : trimmed).trim();
  return WINDOWS_RESERVED_NAME_RE.test(base);
}

function truncateUtfSafe(input, maxCodeUnits = 72, maxUtf8Bytes = 180) {
  const s = String(input || '');
  if (!s) return '';
  const unitLimit = Math.max(1, Number(maxCodeUnits) || 72);
  const byteLimit = Math.max(4, Number(maxUtf8Bytes) || 180);
  const out = [];
  let codeUnits = 0;
  let utf8Bytes = 0;

  for (let i = 0; i < s.length; ) {
    const code = s.charCodeAt(i);
    if (code >= 0xDC00 && code <= 0xDFFF) {
      i += 1;
      continue;
    }
    let cpLen = 1;
    let cpBytes = 1;
    if (code >= 0xD800 && code <= 0xDBFF) {
      if (i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          cpLen = 2;
          cpBytes = 4;
        } else {
          i += 1;
          continue;
        }
      } else {
        i += 1;
        continue;
      }
    } else if (code <= 0x7F) {
      cpBytes = 1;
    } else if (code <= 0x7FF) {
      cpBytes = 2;
    } else {
      cpBytes = 3;
    }

    if (codeUnits + cpLen > unitLimit || utf8Bytes + cpBytes > byteLimit) {
      break;
    }
    out.push(cpLen === 2 ? s.slice(i, i + 2) : s[i]);
    codeUnits += cpLen;
    utf8Bytes += cpBytes;
    i += cpLen;
  }

  while (out.length > 0 && out[out.length - 1] === '\u200D') {
    out.pop();
  }
  return out.join('');
}

function sanitizeExportFilename(rawTitle, dateInput = new Date(), ext = 'md') {
  const cleanExt = normalizeExportFormat(ext);
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date();
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;

  let stem = String(rawTitle || '').trim();
  stem = stem
    .replace(/[\r\n\t]+/g, ' ')
    .replace(ILLEGAL_FILENAME_CHARS_RE, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '');

  stem = truncateUtfSafe(stem, 72, 180).replace(/[\s.-]+$/g, '');
  if (!stem || isWindowsReservedName(stem)) {
    stem = 'antigravity-session';
  }
  return `${stem}-${dateStr}.${cleanExt}`;
}

const EXPORT_FORMAT_EXT_POLICY = Object.freeze({
  md: Object.freeze({ defaultExt: 'md', allowedExts: Object.freeze(['md']) }),
  markdown: Object.freeze({ defaultExt: 'md', allowedExts: Object.freeze(['md']) }),
  html: Object.freeze({ defaultExt: 'html', allowedExts: Object.freeze(['html']) }),
  pdf: Object.freeze({ defaultExt: 'pdf', allowedExts: Object.freeze(['pdf']) }),
  json: Object.freeze({ defaultExt: 'json', allowedExts: Object.freeze(['json']) })
});

const KNOWN_EXPORT_FILE_EXTENSIONS = new Set([
  'md',
  'markdown',
  'html',
  'htm',
  'json',
  'pdf',
  'txt'
]);

const STRIPPABLE_EXECUTABLE_EXTENSIONS = new Set([
  'bat',
  'cmd',
  'com',
  'exe',
  'ps1',
  'psm1',
  'psd1',
  'js',
  'mjs',
  'cjs',
  'vbs',
  'vbe',
  'wsf',
  'wsh',
  'scr',
  'msi',
  'msp',
  'hta',
  'lnk',
  'pif',
  'reg',
  'sh',
  'bash',
  'zsh',
  'command',
  'dll',
  'jar',
  'py'
]);

function normalizeExtToken(rawExt) {
  return String(rawExt || '')
    .trim()
    .toLowerCase()
    .replace(/^\.+/, '')
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 16);
}

function resolveExportExtensionPolicy(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const formatKey = typeof opts.format === 'string'
    ? opts.format.trim().toLowerCase().replace(/^\.+/, '')
    : '';
  const formatPolicy = formatKey && Object.prototype.hasOwnProperty.call(EXPORT_FORMAT_EXT_POLICY, formatKey)
    ? EXPORT_FORMAT_EXT_POLICY[formatKey]
    : null;

  const rawAllowed = Array.isArray(opts.allowedExtensions)
    ? opts.allowedExtensions
    : (Array.isArray(opts.allowedExts)
      ? opts.allowedExts
      : (opts.allowedExtensions instanceof Set
        ? Array.from(opts.allowedExtensions)
        : (opts.allowedExts instanceof Set ? Array.from(opts.allowedExts) : null)));

  let allowedSet = null;
  let fallbackAllowedExt = '';
  if (rawAllowed && rawAllowed.length > 0) {
    const normalizedList = rawAllowed.map(normalizeExtToken).filter(Boolean);
    if (normalizedList.length > 0) {
      allowedSet = new Set(normalizedList);
      fallbackAllowedExt = normalizedList[0];
    }
  } else if (formatPolicy) {
    allowedSet = new Set(formatPolicy.allowedExts);
    fallbackAllowedExt = formatPolicy.defaultExt;
  }

  const explicitDefault = normalizeExtToken(opts.defaultExt);
  const defaultExt = explicitDefault
    ? (allowedSet && !allowedSet.has(explicitDefault) ? fallbackAllowedExt : explicitDefault)
    : fallbackAllowedExt;

  return { allowedSet, defaultExt };
}

function sanitizeExportTargetFilename(rawFilename, options = {}) {
  const fallbackStem = String(options.fallbackStem || 'antigravity-session').trim() || 'antigravity-session';
  const { allowedSet, defaultExt } = resolveExportExtensionPolicy(options);
  const reservedPrefix = String(options.reservedPrefix || 'export-');
  const maxStemChars = Math.max(16, Number(options.maxStemChars) || 120);
  const maxStemBytes = Math.max(32, Number(options.maxStemBytes) || 180);

  let cleaned = String(rawFilename || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(ILLEGAL_FILENAME_CHARS_RE, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s]+|[\s.]+$/g, '');

  let rawStem = cleaned;
  let rawExt = '';
  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleaned.length - 1) {
    const candidateExt = cleaned.slice(lastDot + 1).trim();
    const normalizedCandidateExt = normalizeExtToken(candidateExt);
    const isKnownExportExt = Boolean(
      normalizedCandidateExt && (
        KNOWN_EXPORT_FILE_EXTENSIONS.has(normalizedCandidateExt)
        || (allowedSet && allowedSet.has(normalizedCandidateExt))
        || (defaultExt && normalizedCandidateExt === defaultExt)
      )
    );
    const isExecutableExt = Boolean(
      normalizedCandidateExt && STRIPPABLE_EXECUTABLE_EXTENSIONS.has(normalizedCandidateExt)
    );
    if (
      candidateExt
      && candidateExt.toLowerCase() === normalizedCandidateExt
      && (isKnownExportExt || (allowedSet && isExecutableExt))
    ) {
      rawStem = cleaned.slice(0, lastDot);
      rawExt = normalizedCandidateExt;
    }
  }

  const rawCleanExt = rawExt
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '')
    .slice(0, 16);
  const lowerExt = rawCleanExt.toLowerCase();
  let cleanExt = rawCleanExt || defaultExt;
  if (allowedSet) {
    cleanExt = allowedSet.has(lowerExt) ? lowerExt : defaultExt;
  }

  let stem = rawStem
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.]+$/g, '');
  stem = truncateUtfSafe(stem, maxStemChars, maxStemBytes).replace(/[\s.]+$/g, '');

  if (!stem) {
    stem = fallbackStem;
  } else if (isWindowsReservedName(stem)) {
    stem = truncateUtfSafe(`${reservedPrefix}${stem}`, maxStemChars, maxStemBytes).replace(/[\s.]+$/g, '');
    if (!stem || isWindowsReservedName(stem)) {
      stem = fallbackStem;
    }
  }

  return cleanExt ? `${stem}.${cleanExt}` : stem;
}

function sanitizeExportOutputPath(rawOutputPath, options = {}) {
  const raw = String(rawOutputPath || '').trim();
  if (!raw) return '';
  const resolved = path.resolve(raw);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  const safeBase = sanitizeExportTargetFilename(base, options);
  return path.join(dir, safeBase);
}

function assertExportTargetNotSymbolicLink(targetPath, fsImpl) {
  if (!fsImpl || typeof fsImpl.lstatSync !== 'function') return;
  let stat = null;
  try {
    stat = fsImpl.lstatSync(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return;
    }
    throw err;
  }
  if (stat && typeof stat.isSymbolicLink === 'function' && stat.isSymbolicLink()) {
    const err = new Error(`Refusing to overwrite symbolic link target: ${targetPath}`);
    err.code = 'ELOOP';
    throw err;
  }
}

async function writeExportFileAtomically(targetPath, data, encoding = null, options = {}) {
  const fspImpl = options.fsp || fsp;
  const fsImpl = options.fs || fs;
  assertExportTargetNotSymbolicLink(targetPath, fsImpl);
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  await fspImpl.mkdir(dir, { recursive: true });
  const tmpName = `.${base}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    if (typeof fspImpl.open === 'function') {
      let fh = null;
      try {
        fh = await fspImpl.open(tmpPath, 'w');
        if (encoding) {
          await fh.writeFile(data, { encoding });
        } else {
          await fh.writeFile(data);
        }
      } finally {
        if (fh) {
          await fh.close();
        }
      }
    } else if (encoding) {
      await fspImpl.writeFile(tmpPath, data, encoding);
    } else {
      await fspImpl.writeFile(tmpPath, data);
    }

    assertExportTargetNotSymbolicLink(targetPath, fsImpl);

    let lastRenameErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await fspImpl.rename(tmpPath, targetPath);
        lastRenameErr = null;
        break;
      } catch (err) {
        lastRenameErr = err;
        const code = err && err.code;
        if (attempt < 2 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
          await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    if (lastRenameErr) throw lastRenameErr;
    return targetPath;
  } catch (err) {
    try {
      if (typeof fspImpl.unlink === 'function') {
        await fspImpl.unlink(tmpPath);
      }
    } catch { }
    throw err;
  }
}

function formatReadableFileUri(rawHref) {
  const href = String(rawHref || '').trim();
  if (!/^file:\/\//i.test(href)) return null;
  const hashIdx = href.indexOf('#');
  const basePart = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
  const hashPart = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';

  let pathPart = basePart.replace(/^file:\/\/(?:localhost)?/i, '');
  try {
    pathPart = decodeURIComponent(pathPart);
  } catch {
    pathPart = pathPart.replace(/%20/g, ' ');
  }
  let displayPath = pathPart;
  if (/^\/[A-Za-z]:\//.test(displayPath)) {
    displayPath = displayPath.slice(1);
    displayPath = displayPath[0].toUpperCase() + displayPath.slice(1).replace(/\//g, '\\');
  } else if (/^[A-Za-z]:\//.test(displayPath)) {
    displayPath = displayPath[0].toUpperCase() + displayPath.slice(1).replace(/\//g, '\\');
  }
  const lineAnchor = hashPart ? `#${hashPart}` : '';
  return {
    href,
    localPath: displayPath,
    anchor: lineAnchor,
    displayText: lineAnchor ? `${displayPath}${lineAnchor}` : displayPath
  };
}

function countCharInPrefix(str, endIdx, targetChar) {
  let count = 0;
  for (let i = 0; i < endIdx; i += 1) {
    if (str[i] === targetChar) count += 1;
  }
  return count;
}

function trimBareUrlCandidate(rawUrl) {
  const src = String(rawUrl || '');
  let end = src.length;
  while (end > 0) {
    const last = src[end - 1];
    if (TRAILING_PUNCT_RE.test(last)) {
      end -= 1;
      continue;
    }
    if (last === ')' || last === '）') {
      const openChar = last === ')' ? '(' : '（';
      const opens = countCharInPrefix(src, end, openChar);
      const closes = countCharInPrefix(src, end, last);
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    if (last === ']') {
      const opens = countCharInPrefix(src, end, '[');
      const closes = countCharInPrefix(src, end, ']');
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return end === src.length
    ? { url: src, suffix: '' }
    : { url: src.slice(0, end), suffix: src.slice(end) };
}

const HTML_ESCAPE_TEST_RE = /[&<>"']/;
const HTML_ESCAPE_REPLACE_RE = /[&<>"']/g;
const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
});
const BARE_URL_QUICK_TEST_RE = /(?:https?:\/\/|file:\/\/\/)/i;
const INLINE_MD_SYNTAX_TEST_RE = /[`[*_~]|https?:\/\/|file:\/\/\//i;
const EXPORT_CHUNK_TURNS = 128;

function escapeHtml(str) {
  const s = String(str ?? '');
  if (!s || !HTML_ESCAPE_TEST_RE.test(s)) return s;
  return s.replace(HTML_ESCAPE_REPLACE_RE, (ch) => HTML_ESCAPE_MAP[ch]);
}

function computeSafeMarkdownFence(content, fenceChar = '`') {
  const ch = fenceChar === '~' ? '~' : '`';
  const chCode = ch.charCodeAt(0);
  const s = String(content ?? '');
  let maxRun = 0;
  let curRun = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s.charCodeAt(i) === chCode) {
      curRun += 1;
      if (curRun > maxRun) maxRun = curRun;
    } else if (curRun > 0) {
      curRun = 0;
    }
  }
  return ch.repeat(Math.max(3, maxRun + 1));
}

function wrapMarkdownCodeFence(content, lang = '', fenceChar = '`') {
  const body = String(content ?? '');
  const safeLang = String(lang || '').replace(/[`~\r\n]+/g, '').trim();
  const fence = computeSafeMarkdownFence(body, fenceChar);
  return `${fence}${safeLang}\n${body}\n${fence}`;
}

function matchFenceOpenLine(line) {
  const bt = line.match(/^\s*(`{3,})([^`\r\n]*)$/);
  if (bt) {
    const info = String(bt[2] || '').trim();
    const lang = info ? info.split(/\s+/)[0] : '';
    return { fenceChar: '`', fenceLen: bt[1].length, lang };
  }
  const tl = line.match(/^\s*(~{3,})([^\r\n]*)$/);
  if (tl) {
    const info = String(tl[2] || '').trim();
    const lang = info ? info.split(/\s+/)[0] : '';
    return { fenceChar: '~', fenceLen: tl[1].length, lang };
  }
  return null;
}

function isFenceCloseLine(line, fenceChar, fenceLen) {
  const m = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  return Boolean(m && m[1][0] === fenceChar && m[1].length >= fenceLen);
}

function closeUnbalancedMarkdownFences(markdown) {
  const src = String(markdown ?? '');
  if (!src || (src.indexOf('```') === -1 && src.indexOf('~~~') === -1)) return src;
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inFence) {
      const open = matchFenceOpenLine(line);
      if (open) {
        inFence = true;
        fenceChar = open.fenceChar;
        fenceLen = open.fenceLen;
      }
    } else if (isFenceCloseLine(line, fenceChar, fenceLen)) {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
    }
  }
  if (!inFence) return src;
  const closer = fenceChar.repeat(fenceLen);
  return src.endsWith('\n') ? `${src}${closer}` : `${src}\n${closer}`;
}

function sanitizeHrefForHtml(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[\x00-\x1f\x7f]+/g, '');
  if (!SAFE_HREF_PROTOCOL_RE.test(cleaned)) return '';
  return cleaned;
}

function tryConsumeInlineCodeAt(src, startIdx) {
  if (src[startIdx] !== '`') return null;
  let tickEnd = startIdx;
  while (tickEnd < src.length && src[tickEnd] === '`') tickEnd += 1;
  const tickLen = tickEnd - startIdx;
  let scan = tickEnd;
  while (scan < src.length) {
    const nextTick = src.indexOf('`', scan);
    if (nextTick === -1) return null;
    let closeEnd = nextTick;
    while (closeEnd < src.length && src[closeEnd] === '`') closeEnd += 1;
    if (closeEnd - nextTick === tickLen) {
      return {
        codeBody: src.slice(tickEnd, nextTick),
        raw: src.slice(startIdx, closeEnd),
        endIdx: closeEnd
      };
    }
    scan = closeEnd;
  }
  return null;
}

function tryConsumeMarkdownLinkAt(src, startIdx) {
  const isImage = src[startIdx] === '!' && src[startIdx + 1] === '[';
  const openBracket = isImage ? startIdx + 1 : startIdx;
  if (src[openBracket] !== '[') return null;

  let bDepth = 0;
  let closeBracket = -1;
  for (let j = openBracket; j < src.length; j += 1) {
    const ch = src[j];
    if (ch === '\\' && j + 1 < src.length) { j += 1; continue; }
    if (ch === '`') {
      const innerCode = tryConsumeInlineCodeAt(src, j);
      if (innerCode) {
        j = innerCode.endIdx - 1;
        continue;
      }
    }
    if (ch === '[') bDepth += 1;
    else if (ch === ']') {
      bDepth -= 1;
      if (bDepth === 0) {
        closeBracket = j;
        break;
      }
    }
  }
  if (closeBracket === -1 || src[closeBracket + 1] !== '(') return null;

  let pDepth = 0;
  let closeParen = -1;
  let inAngle = false;
  for (let k = closeBracket + 1; k < src.length; k += 1) {
    const ch = src[k];
    if (ch === '\\' && k + 1 < src.length) { k += 1; continue; }
    if (k === closeBracket + 2 && ch === '<') { inAngle = true; continue; }
    if (inAngle && ch === '>') { inAngle = false; continue; }
    if (!inAngle) {
      if (ch === '(') pDepth += 1;
      else if (ch === ')') {
        pDepth -= 1;
        if (pDepth === 0) {
          closeParen = k;
          break;
        }
      }
    }
  }
  if (closeParen === -1) return null;

  const label = src.slice(openBracket + 1, closeBracket);
  let innerDest = src.slice(closeBracket + 2, closeParen).trim();
  let title = '';
  if (innerDest.startsWith('<')) {
    const angleMatch = innerDest.match(/^<([^>\r\n]+)>(?:\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'))?\s*$/);
    if (angleMatch) {
      innerDest = angleMatch[1].trim();
      const rawTitle = angleMatch[2] !== undefined ? angleMatch[2] : (angleMatch[3] !== undefined ? angleMatch[3] : '');
      title = rawTitle.replace(/\\(["'\\])/g, '$1');
    } else if (innerDest.endsWith('>')) {
      innerDest = innerDest.slice(1, -1).trim();
    }
  } else {
    const titleMatch = innerDest.match(/^(\S+)\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')\s*$/);
    if (titleMatch) {
      innerDest = titleMatch[1].trim();
      const rawTitle = titleMatch[2] !== undefined ? titleMatch[2] : (titleMatch[3] !== undefined ? titleMatch[3] : '');
      title = rawTitle.replace(/\\(["'\\])/g, '$1');
    }
  }

  return {
    isImage,
    label,
    url: innerDest,
    title,
    raw: src.slice(startIdx, closeParen + 1),
    endIdx: closeParen + 1
  };
}

function createInlinePlaceholderPrefix(source) {
  let prefix = '';
  do {
    prefix = `\u0000AGMD${crypto.randomBytes(8).toString('hex')}`;
  } while (source.includes(prefix));
  return prefix;
}

function renderInlineLabelHtml(rawLabel) {
  const src = String(rawLabel || '');
  if (!src) return '';
  if (src.indexOf('`') === -1) return escapeHtml(src);
  const parts = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] === '`') {
      const codeSpan = tryConsumeInlineCodeAt(src, i);
      if (codeSpan) {
        parts.push(`<code class="ag-exp-inline-code">${escapeHtml(codeSpan.codeBody)}</code>`);
        i = codeSpan.endIdx;
        continue;
      }
      let endTicks = i;
      while (endTicks < src.length && src[endTicks] === '`') endTicks += 1;
      parts.push(escapeHtml(src.slice(i, endTicks)));
      i = endTicks;
      continue;
    }
    const nextTick = src.indexOf('`', i + 1);
    const stop = nextTick === -1 ? src.length : nextTick;
    parts.push(escapeHtml(src.slice(i, stop)));
    i = stop;
  }
  return parts.join('');
}

const BARE_URL_PATTERN = /(?:https?:\/\/|file:\/\/\/)[^\s<>'"`。，、；：！？（）【】《》「」『』“”‘’]+/gi;

function linkifyBareUrlsHtml(rawText, tokensBucket, linkTokenPrefix) {
  const src = String(rawText || '');
  if (!BARE_URL_QUICK_TEST_RE.test(src)) return src;
  return src.replace(BARE_URL_PATTERN, (match) => {
    const { url, suffix } = trimBareUrlCandidate(match);
    const safeHref = sanitizeHrefForHtml(url);
    const isEmptyHttpHost = Boolean(safeHref && /^https?:\/\/(?:[/?#]|$)/i.test(safeHref));
    if (!safeHref || isEmptyHttpHost) return match;
    const fileInfo = formatReadableFileUri(safeHref);
    const html = fileInfo
      ? buildFileAnchorHtml(safeHref, fileInfo.displayText, fileInfo)
      : `<a class="ag-exp-link" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
    const idx = tokensBucket.push(html) - 1;
    return `${linkTokenPrefix}${idx}\u0000${suffix}`;
  });
}

function buildFileAnchorHtml(safeHref, labelText, fileInfo, labelHtmlOverride = '') {
  const readable = fileInfo?.displayText || labelText;
  const titleAttr = escapeHtml(readable);
  const labelEsc = labelHtmlOverride || escapeHtml(labelText);
  const showHint = readable && readable !== labelText;
  const hintHtml = showHint
    ? `<span class="ag-exp-file-hint" title="${titleAttr}">${escapeHtml(readable)}</span>`
    : '';
  return `<span class="ag-exp-file-ref"><a class="ag-exp-link is-file" href="${escapeHtml(safeHref)}" title="${titleAttr}" data-local-path="${escapeHtml(fileInfo?.localPath || '')}" data-local-anchor="${escapeHtml(fileInfo?.anchor || '')}">${labelEsc}</a>${hintHtml}</span>`;
}

function renderInlineMarkdownToHtml(rawLine) {
  const raw = String(rawLine || '');
  if (!raw) return '';
  if (!INLINE_MD_SYNTAX_TEST_RE.test(raw)) {
    return escapeHtml(raw);
  }
  const tokenPrefix = createInlinePlaceholderPrefix(raw);
  const codeTokenPrefix = `${tokenPrefix}C`;
  const linkTokenPrefix = `${tokenPrefix}L`;
  const codePlaceholders = [];
  const linkPlaceholders = [];

  const scannedParts = [];
  let i = 0;
  let plainStart = 0;
  const flushPlain = (end) => {
    if (end > plainStart) {
      scannedParts.push(raw.slice(plainStart, end));
    }
  };

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '`') {
      const codeSpan = tryConsumeInlineCodeAt(raw, i);
      if (codeSpan) {
        flushPlain(i);
        const idx = codePlaceholders.push(`<code class="ag-exp-inline-code">${escapeHtml(codeSpan.codeBody)}</code>`) - 1;
        scannedParts.push(`${codeTokenPrefix}${idx}\u0000`);
        i = codeSpan.endIdx;
        plainStart = i;
        continue;
      }
      while (i < raw.length && raw[i] === '`') i += 1;
      continue;
    }
    if (ch === '[' || (ch === '!' && raw[i + 1] === '[')) {
      const linkMatch = tryConsumeMarkdownLinkAt(raw, i);
      if (linkMatch) {
        flushPlain(i);
        const { isImage, label, url, title, raw: rawLinkText } = linkMatch;
        if (isImage) {
          const fileInfo = formatReadableFileUri(url);
          const name = label || path.basename(fileInfo?.localPath || url || 'image');
          const pathText = fileInfo?.displayText || url;
          const idx = linkPlaceholders.push(
            `<span class="ag-exp-attachment-chip" title="${escapeHtml(pathText)}">[图片: ${escapeHtml(name)} · ${escapeHtml(pathText)}]</span>`
          ) - 1;
          scannedParts.push(`${linkTokenPrefix}${idx}\u0000`);
        } else {
          const safeHref = sanitizeHrefForHtml(url);
          if (!safeHref) {
            scannedParts.push(rawLinkText);
          } else {
            const fileInfo = formatReadableFileUri(safeHref);
            const labelHtml = label ? renderInlineLabelHtml(label) : '';
            let anchorHtml = '';
            if (fileInfo) {
              anchorHtml = buildFileAnchorHtml(safeHref, label || fileInfo.displayText, fileInfo, labelHtml);
            } else {
              const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
              anchorHtml = `<a class="ag-exp-link" href="${escapeHtml(safeHref)}"${titleAttr} target="_blank" rel="noopener noreferrer">${labelHtml || escapeHtml(safeHref)}</a>`;
            }
            const idx = linkPlaceholders.push(anchorHtml) - 1;
            scannedParts.push(`${linkTokenPrefix}${idx}\u0000`);
          }
        }
        i = linkMatch.endIdx;
        plainStart = i;
        continue;
      }
    }
    i += 1;
  }
  flushPlain(raw.length);

  let text = linkifyBareUrlsHtml(scannedParts.join(''), linkPlaceholders, linkTokenPrefix);

  text = escapeHtml(text);

  text = text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![A-Za-z0-9_])(?<![A-Za-z0-9_]\.)__([^\s_\n](?:[^_\n]*?[^\s_\n])?)__(?![A-Za-z0-9_])(?!\.[A-Za-z0-9_])/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+?)~~/g, '<del>$1</del>')
    .replace(/(?<!\*)\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*(?!\*)/g, '<em>$1</em>');

  const linkTokenRe = new RegExp(`${linkTokenPrefix}(\\d+)\u0000`, 'g');
  const codeTokenRe = new RegExp(`${codeTokenPrefix}(\\d+)\u0000`, 'g');
  text = text.replace(linkTokenRe, (_m, idxStr) => linkPlaceholders[Number(idxStr)] || '');
  text = text.replace(codeTokenRe, (_m, idxStr) => codePlaceholders[Number(idxStr)] || '');
  return text;
}

function extractLinksFromMarkdown(rawMarkdown) {
  const links = [];
  const raw = String(rawMarkdown || '');
  if (!raw || (raw.indexOf('[') === -1 && !BARE_URL_QUICK_TEST_RE.test(raw))) return links;
  const src = raw.indexOf('\r') !== -1 ? raw.replace(/\r\n/g, '\n') : raw;
  const lines = src.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    if (!inFence) {
      const open = matchFenceOpenLine(line);
      if (open) {
        inFence = true;
        fenceChar = open.fenceChar;
        fenceLen = open.fenceLen;
        continue;
      }
    } else if (isFenceCloseLine(line, fenceChar, fenceLen)) {
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
      continue;
    }
    if (inFence) continue;
    const plainChunks = [];
    let i = 0;
    let plainStart = 0;
    while (i < line.length) {
      const ch = line[i];
      if (ch === '`') {
        const codeSpan = tryConsumeInlineCodeAt(line, i);
        if (codeSpan) {
          if (i > plainStart) plainChunks.push(line.slice(plainStart, i));
          plainChunks.push(' ');
          i = codeSpan.endIdx;
          plainStart = i;
          continue;
        }
        while (i < line.length && line[i] === '`') i += 1;
        continue;
      }
      if (ch === '[' || (ch === '!' && line[i + 1] === '[')) {
        const linkMatch = tryConsumeMarkdownLinkAt(line, i);
        if (linkMatch) {
          if (i > plainStart) plainChunks.push(line.slice(plainStart, i));
          const safe = sanitizeHrefForHtml(linkMatch.url);
          if (safe && !linkMatch.isImage) {
            links.push({ kind: 'markdown', label: linkMatch.label, url: safe });
          }
          plainChunks.push(' ');
          i = linkMatch.endIdx;
          plainStart = i;
          continue;
        }
      }
      i += 1;
    }
    if (line.length > plainStart) plainChunks.push(line.slice(plainStart));
    const afterMd = plainChunks.join('');
    const bareRe = new RegExp(BARE_URL_PATTERN.source, 'gi');
    let m;
    while ((m = bareRe.exec(afterMd)) !== null) {
      const { url } = trimBareUrlCandidate(m[0]);
      const safe = sanitizeHrefForHtml(url);
      if (safe && !/^https?:\/\/(?:[/?#]|$)/i.test(safe)) {
        links.push({ kind: 'bare', label: url, url: safe });
      }
    }
  }
  return links;
}

function renderMarkdownToHtml(rawMarkdown) {
  const raw = String(rawMarkdown || '');
  if (!raw) return '';
  const src = raw.indexOf('\r') !== -1 ? raw.replace(/\r\n/g, '\n') : raw;
  const lines = src.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fenceOpen = matchFenceOpenLine(line);
    if (fenceOpen) {
      const { lang, fenceChar, fenceLen } = fenceOpen;
      const codeLines = [];
      i += 1;
      while (i < lines.length) {
        if (isFenceCloseLine(lines[i], fenceChar, fenceLen)) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const langBadge = lang ? `<div class="ag-exp-code-lang">${escapeHtml(lang)}</div>` : '';
      out.push(
        `<div class="ag-exp-code-wrap">${langBadge}<pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push('<hr class="ag-exp-hr">');
      i += 1;
      continue;
    }

    const headingMatch = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1].length));
      out.push(`<h${level} class="ag-exp-h ag-exp-h${level}">${renderInlineMarkdownToHtml(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote class="ag-exp-quote">${renderMarkdownToHtml(qLines.join('\n'))}</blockquote>`);
      continue;
    }

    if (
      line.includes('|')
      && i + 1 < lines.length
      && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitCells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitCells(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(splitCells(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdownToHtml(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${renderInlineMarkdownToHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="ag-exp-table-wrap"><table class="ag-exp-table">${thead}${tbody}</table></div>`);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdownToHtml(lines[i].replace(/^\s*[-*+]\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ul class="ag-exp-list">${items.join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdownToHtml(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ol class="ag-exp-list">${items.join('')}</ol>`);
      continue;
    }

    const paraLines = [line];
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !/^\s*(?:`{3,}|~{3,}|#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+|---+|\*\*\*+|___+)/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    out.push(`<p class="ag-exp-p">${paraLines.map((pl) => renderInlineMarkdownToHtml(pl)).join('<br>')}</p>`);
  }

  return out.join('\n');
}

function joinStructuredTextSegments(segments) {
  let acc = '';
  for (let i = 0; i < segments.length; i += 1) {
    const seg = String(segments[i] ?? '');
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

function collectStructuredContent(value, bucket, depth = 0) {
  if (value === null || value === undefined || depth > 8) return;
  if (typeof value === 'string') {
    if (value.length > 0) bucket.texts.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      collectStructuredContent(value[i], bucket, depth + 1);
    }
    return;
  }
  if (typeof value !== 'object') return;

  const itemType = String(value.type || value.kind || '').trim().toLowerCase();
  if (value.thought === true || itemType === 'thinking' || itemType === 'thought' || itemType === 'reasoning') {
    const tVal = value.thinking ?? value.text ?? value.content ?? value.summary ?? '';
    if (typeof tVal === 'string') {
      if (tVal.trim()) bucket.thinkingTexts.push(tVal.trim());
    } else {
      const sub = { texts: [], thinkingTexts: [], toolCalls: [], toolResults: [], attachments: [] };
      collectStructuredContent(tVal, sub, depth + 1);
      const joined = joinStructuredTextSegments(sub.texts).trim();
      if (joined) bucket.thinkingTexts.push(joined);
    }
    return;
  }

  if (
    itemType === 'tool_use'
    || itemType === 'tool_call'
    || itemType === 'function_call'
    || (value.functionCall && typeof value.functionCall === 'object')
  ) {
    const fc = value.functionCall || value;
    bucket.toolCalls.push({
      name: String(fc.name || fc.toolName || 'tool'),
      args: fc.args ?? fc.arguments ?? fc.input ?? {}
    });
    return;
  }

  if (
    itemType === 'tool_result'
    || itemType === 'function_response'
    || (value.functionResponse && typeof value.functionResponse === 'object')
  ) {
    const fr = value.functionResponse || value;
    const rawOut = fr.output ?? fr.response ?? fr.content ?? fr.text ?? '';
    const outStr = typeof rawOut === 'string'
      ? rawOut
      : (rawOut && typeof rawOut === 'object' ? JSON.stringify(rawOut, null, 2) : '');
    if (outStr.trim()) bucket.toolResults.push(outStr);
    return;
  }

  if (
    itemType === 'image'
    || itemType === 'image_url'
    || itemType === 'file'
    || itemType === 'attachment'
    || itemType === 'media'
    || value.fileData
    || value.inlineData
  ) {
    const srcObj = value.fileData || value.inlineData || value.image_url || value;
    const filePath = srcObj?.fileUri || srcObj?.uri || srcObj?.path || srcObj?.filePath || srcObj?.url || value.path || value.uri || '';
    const name = srcObj?.name || srcObj?.fileName || value.name || value.fileName || (filePath ? path.basename(String(filePath).replace(/\\/g, '/')) : '');
    const mime = String(srcObj?.mimeType || value.mimeType || itemType || '');
    const kind = mime.startsWith('image') || /\.(?:png|jpe?g|webp|gif|svg|bmp)$/i.test(name || filePath) ? 'image' : 'file';
    if (name || filePath) {
      bucket.attachments.push({ name: name || 'attachment', path: String(filePath || ''), kind });
    }
    if (typeof value.text === 'string' && value.text.trim()) {
      bucket.texts.push(value.text);
    }
    return;
  }

  if (typeof value.text === 'string') {
    if (value.text.length > 0) bucket.texts.push(value.text);
  }
  if (typeof value.markdown === 'string' && value.markdown.length > 0 && value.markdown !== value.text) {
    bucket.texts.push(value.markdown);
  }
  if (typeof value.value === 'string' && value.value.length > 0 && value.value !== value.text) {
    bucket.texts.push(value.value);
  }
  if (value.content !== undefined && value.content !== value) {
    collectStructuredContent(value.content, bucket, depth + 1);
  }
  if (Array.isArray(value.parts)) {
    collectStructuredContent(value.parts, bucket, depth + 1);
  }
  if (Array.isArray(value.items)) {
    collectStructuredContent(value.items, bucket, depth + 1);
  }
}

function extractStructuredPayload(sources) {
  const bucket = {
    texts: [],
    thinkingTexts: [],
    toolCalls: [],
    toolResults: [],
    attachments: []
  };
  for (let i = 0; i < sources.length; i += 1) {
    collectStructuredContent(sources[i], bucket, 0);
  }
  return {
    text: joinStructuredTextSegments(bucket.texts),
    thinkingTexts: bucket.thinkingTexts,
    toolCalls: bucket.toolCalls,
    toolResults: bucket.toolResults,
    attachments: bucket.attachments
  };
}

function normalizeExportStepType(step) {
  if (!step || typeof step !== 'object') return '';
  let raw = String(step.type || '').trim().toUpperCase();
  if (raw.startsWith('CORTEX_STEP_TYPE_')) {
    raw = raw.slice('CORTEX_STEP_TYPE_'.length);
  }
  if (!raw) {
    const oneofCase = String(step.step?.case || '').trim();
    if (oneofCase === 'userInput' || step.userInput) return 'USER_INPUT';
    if (oneofCase === 'plannerResponse' || step.plannerResponse) return 'PLANNER_RESPONSE';
    if (oneofCase === 'checkpoint' || step.checkpoint || step.compaction || step.compactionSummary || step.compaction_summary) return 'CHECKPOINT';
    if (oneofCase === 'errorMessage' || step.errorMessage) return 'ERROR_MESSAGE';
  }
  return raw;
}

function extractCompactionSummaryText(step) {
  if (!step || typeof step !== 'object') return '';
  const cp = (step.checkpoint && typeof step.checkpoint === 'object' ? step.checkpoint : null)
    || (step.compaction && typeof step.compaction === 'object' ? step.compaction : null)
    || (step.step?.case === 'checkpoint' && step.step?.value && typeof step.step.value === 'object' ? step.step.value : null);

  const pieces = [];
  const seen = new Set();
  const pushUnique = (rawVal) => {
    if (rawVal === null || rawVal === undefined) return;
    const text = typeof rawVal === 'string'
      ? rawVal.trim()
      : extractStructuredPayload([rawVal]).text.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    pieces.push(text);
  };

  if (cp) {
    pushUnique(cp.sessionSummary);
    pushUnique(cp.session_summary);
    pushUnique(cp.summary);
    pushUnique(cp.codeChangeSummary);
    pushUnique(cp.code_change_summary);
    pushUnique(cp.userIntent);
    pushUnique(cp.user_intent);
    pushUnique(cp.memorySummary);
    pushUnique(cp.memory_summary);
    pushUnique(cp.content);
    pushUnique(cp.parts);
    pushUnique(cp.text);
  }

  pushUnique(step.compactionSummary);
  pushUnique(step.compaction_summary);
  pushUnique(step.summary);
  pushUnique(step.content);
  pushUnique(step.parts);

  return pieces.join('\n\n').trim();
}

function extractUserMessageAndAttachments(step) {
  const userSources = [];
  if (step?.content !== undefined) userSources.push(step.content);
  if (step?.parts !== undefined) userSources.push(step.parts);
  if (step?.userInput && typeof step.userInput === 'object') {
    if (typeof step.userInput.userResponse === 'string' && step.userInput.userResponse.trim()) {
      userSources.push(step.userInput.userResponse);
    } else if (step.userInput.items !== undefined) {
      userSources.push(step.userInput.items);
    }
    if (step.userInput.parts !== undefined) userSources.push(step.userInput.parts);
  }
  const structured = extractStructuredPayload(userSources);
  const raw = structured.text;
  const attachments = [];
  const seenPaths = new Set();
  const pushAttachment = (name, filePath, kind = 'file') => {
    const cleanPath = String(filePath || '').trim();
    const cleanName = String(name || (cleanPath ? path.basename(cleanPath.replace(/\\/g, '/')) : '')).trim();
    if (!cleanName && !cleanPath) return;
    const key = `${cleanName}|${cleanPath}`.toLowerCase();
    if (seenPaths.has(key)) return;
    seenPaths.add(key);
    attachments.push({ name: cleanName || 'attachment', path: cleanPath, kind });
  };

  for (const att of structured.attachments) {
    pushAttachment(att.name, att.path, att.kind);
  }

  const attContainers = [step, step?.userInput].filter((obj) => obj && typeof obj === 'object');
  for (const holder of attContainers) {
    for (const field of ['attachments', 'media', 'files', 'images']) {
      if (Array.isArray(holder[field])) {
        for (const item of holder[field]) {
          if (!item) continue;
          if (typeof item === 'string') {
            pushAttachment(path.basename(item.replace(/\\/g, '/')), item, /\.(?:png|jpe?g|webp|gif|svg|bmp)$/i.test(item) ? 'image' : 'file');
          } else if (typeof item === 'object') {
            const p = item.path || item.uri || item.filePath || item.url || '';
            const n = item.name || item.fileName || item.filename || (p ? path.basename(String(p).replace(/\\/g, '/')) : '');
            const kind = String(item.mimeType || item.type || '').startsWith('image') || /\.(?:png|jpe?g|webp|gif|svg|bmp)$/i.test(n || p)
              ? 'image'
              : 'file';
            pushAttachment(n, p, kind);
          }
        }
      }
    }
  }

  const metaMatch = raw.match(/<ADDITIONAL_METADATA>([\s\S]*?)<\/ADDITIONAL_METADATA>/);
  if (metaMatch) {
    const metaText = metaMatch[1];
    const pathMatches = metaText.matchAll(/(?:^|\n)\s*([A-Za-z]:\\[^\r\n]+|\/(?:Users|home|tmp|var|opt|mnt)[^\r\n]+)/g);
    for (const m of pathMatches) {
      const p = m[1].trim();
      if (p) {
        const isImg = /\.(?:png|jpe?g|webp|gif|svg|bmp|mp4|mov|webm|pdf)$/i.test(p);
        pushAttachment(path.basename(p.replace(/\\/g, '/')), p, isImg ? 'image' : 'file');
      }
    }
  }

  const reqMatch = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  let body = reqMatch ? reqMatch[1].trim() : raw.trim();

  body = body.replace(/data:image\/([a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]{120,}/g, (_m, subtype) => {
    pushAttachment(`inline-image.${subtype || 'png'}`, '', 'image');
    return `[内联图片已省略二进制: inline-image.${subtype || 'png'}]`;
  });

  const imgPathRe = /(?:[A-Za-z]:\\[^\s"'<>|]+?\.(?:png|jpe?g|webp|gif|bmp)|file:\/\/\/[^\s<>)]+?\.(?:png|jpe?g|webp|gif|bmp))/gi;
  let im;
  while ((im = imgPathRe.exec(body)) !== null) {
    const p = im[0];
    const fileInfo = formatReadableFileUri(p);
    const cleanP = fileInfo ? fileInfo.localPath : p;
    pushAttachment(path.basename(cleanP.replace(/\\/g, '/')), cleanP, 'image');
  }

  return { text: body, attachments };
}

async function parseTranscriptForExportAsync(transcriptFilePath, options = {}) {
  const fspImpl = options.fsp || fsp;
  const rawText = await fspImpl.readFile(transcriptFilePath, 'utf8');
  const steps = [];
  const totalLen = rawText.length;
  let pos = 0;
  let lineCount = 0;
  let skippedLines = 0;

  while (pos < totalLen) {
    let nlIdx = rawText.indexOf('\n', pos);
    if (nlIdx === -1) nlIdx = totalLen;
    let endIdx = nlIdx;
    if (endIdx > pos && rawText.charCodeAt(endIdx - 1) === 0x0d) {
      endIdx -= 1;
    }
    if (endIdx > pos) {
      const line = rawText.slice(pos, endIdx).trim();
      if (line) {
        try {
          steps.push(JSON.parse(line));
        } catch {
          skippedLines += 1;
        }
      }
    }
    pos = nlIdx + 1;
    lineCount += 1;
    if (lineCount % 500 === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return buildStructuredTurnsFromSteps(steps, { ...options, skippedLines });
}

function buildStructuredTurnsFromSteps(steps, options = {}) {
  const turns = [];
  let currentTurn = null;
  let compactionCount = 0;

  const ensureTurn = (stepIndexVal, createdAtVal) => {
    if (!currentTurn) {
      currentTurn = {
        turnNumber: turns.length + 1,
        stepIndexStart: stepIndexVal,
        stepIndexEnd: stepIndexVal,
        createdAt: createdAtVal || null,
        userText: '',
        attachments: [],
        assistantParts: [],
        thinkingParts: [],
        toolEvents: [],
        compactionSummaries: [],
        errors: [],
        models: []
      };
      turns.push(currentTurn);
    }
    return currentTurn;
  };

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;

    const normType = normalizeExportStepType(step);
    const stepIndexVal = step.step_index ?? step.stepIndex ?? step.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? i;
    const createdAtVal = step.created_at || step.createdAt || step.metadata?.createdAt || null;

    if (normType === 'USER_INPUT') {
      const extracted = extractUserMessageAndAttachments(step);
      if (/^Error: The stream was interrupted/i.test(String(extracted.text || '').trim())) continue;
      if (!extracted.text && extracted.attachments.length === 0) continue;
      currentTurn = {
        turnNumber: turns.length + 1,
        stepIndexStart: stepIndexVal,
        stepIndexEnd: stepIndexVal,
        createdAt: createdAtVal,
        userText: extracted.text,
        attachments: extracted.attachments,
        assistantParts: [],
        thinkingParts: [],
        toolEvents: [],
        compactionSummaries: [],
        errors: [],
        models: []
      };
      turns.push(currentTurn);
      continue;
    }

    ensureTurn(stepIndexVal, createdAtVal);

    if (Number.isFinite(Number(stepIndexVal))) {
      currentTurn.stepIndexEnd = Number(stepIndexVal);
    }

    const isCompactionStep = (
      normType === 'CHECKPOINT'
      || normType === 'COMPACTION'
      || normType === 'COMPACTION_SUMMARY'
      || normType === 'CONTEXT_COMPACTION'
      || normType === 'CONVERSATION_SUMMARY'
      || Boolean(step.checkpoint && typeof step.checkpoint === 'object')
      || Boolean(step.compaction && typeof step.compaction === 'object')
      || typeof step.compactionSummary === 'string'
      || typeof step.compaction_summary === 'string'
    );

    if (isCompactionStep) {
      const summaryText = extractCompactionSummaryText(step);
      if (summaryText) {
        compactionCount += 1;
        currentTurn.compactionSummaries.push({
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          text: summaryText
        });
      }
      continue;
    }

    if (normType === 'PLANNER_RESPONSE') {
      const modelName = String(step.model || step.plannerResponse?.model || step.metadata?.generatorModel || '').trim();
      if (modelName && !currentTurn.models.includes(modelName)) {
        currentTurn.models.push(modelName);
      }

      const plannerSources = [];
      if (step.content !== undefined) plannerSources.push(step.content);
      if (step.parts !== undefined) plannerSources.push(step.parts);
      if (step.plannerResponse && typeof step.plannerResponse === 'object') {
        const pr = step.plannerResponse;
        if (typeof pr.modifiedResponse === 'string' && pr.modifiedResponse.trim()) {
          plannerSources.push(pr.modifiedResponse);
        } else if (typeof pr.response === 'string' && pr.response.trim()) {
          plannerSources.push(pr.response);
        }
        if (pr.parts !== undefined) plannerSources.push(pr.parts);
        if (pr.content !== undefined) plannerSources.push(pr.content);
      }
      const structured = extractStructuredPayload(plannerSources);

      const directThinking = typeof step.thinking === 'string'
        ? step.thinking.trim()
        : (typeof step.plannerResponse?.thinking === 'string' ? step.plannerResponse.thinking.trim() : '');
      if (directThinking) {
        currentTurn.thinkingParts.push({
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          text: directThinking
        });
      }
      for (const th of structured.thinkingTexts) {
        if (th && th !== directThinking) {
          currentTurn.thinkingParts.push({
            stepIndex: stepIndexVal,
            createdAt: createdAtVal,
            text: th
          });
        }
      }

      if (structured.text.trim()) {
        currentTurn.assistantParts.push({
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          model: modelName,
          markdown: structured.text
        });
      }

      const rawToolCalls = [
        ...(Array.isArray(step.tool_calls) ? step.tool_calls : []),
        ...(Array.isArray(step.toolCalls) ? step.toolCalls : []),
        ...(Array.isArray(step.plannerResponse?.toolCalls) ? step.plannerResponse.toolCalls : []),
        ...structured.toolCalls
      ];
      if (rawToolCalls.length > 0) {
        for (const call of rawToolCalls) {
          currentTurn.toolEvents.push({
            kind: 'call',
            stepIndex: stepIndexVal,
            createdAt: createdAtVal,
            name: String(call?.name || call?.toolName || 'tool'),
            args: call?.args ?? call?.arguments ?? call?.input ?? {}
          });
        }
      }
      for (const resOut of structured.toolResults) {
        const safeOut = resOut.replace(/data:image\/([a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]{120,}/g, '[内联图片二进制已省略]');
        currentTurn.toolEvents.push({
          kind: 'result',
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          output: safeOut
        });
      }
    } else if (normType === 'ERROR_MESSAGE' || normType === 'ERROR') {
      const errObj = step.errorMessage?.error || step.error || {};
      const errSources = [];
      if (step.content !== undefined) errSources.push(step.content);
      if (step.parts !== undefined) errSources.push(step.parts);
      if (typeof errObj.modelErrorMessage === 'string') errSources.push(errObj.modelErrorMessage);
      else if (typeof errObj.shortError === 'string') errSources.push(errObj.shortError);
      else if (typeof errObj.fullError === 'string') errSources.push(errObj.fullError);
      else if (typeof errObj.message === 'string') errSources.push(errObj.message);
      const msg = extractStructuredPayload(errSources).text.trim();
      if (msg) {
        currentTurn.errors.push({
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          message: msg
        });
      }
    } else if (normType === 'GENERIC' || normType === 'TOOL_RESULT' || normType === 'FUNCTION_RESPONSE' || normType === 'RUN_COMMAND' || normType === 'VIEW_FILE' || normType === 'GREP_SEARCH') {
      const genSources = [];
      if (step.content !== undefined) genSources.push(step.content);
      if (step.parts !== undefined) genSources.push(step.parts);
      if (step.output !== undefined) genSources.push(step.output);
      const structured = extractStructuredPayload(genSources);
      const contentStr = structured.text || structured.toolResults.join('\n');
      if (contentStr.trim()) {
        const safeOut = contentStr.replace(/data:image\/([a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]{120,}/g, '[内联图片二进制已省略]');
        currentTurn.toolEvents.push({
          kind: 'result',
          stepIndex: stepIndexVal,
          createdAt: createdAtVal,
          output: safeOut
        });
      }
    }
  }

  const firstPromptLine = (turns.find((t) => t.userText)?.userText || '').split(/\r?\n/)[0].trim();
  const inferredTitle = String(options.sessionTitle || '').trim() || firstPromptLine.slice(0, 60) || 'Antigravity 会话';
  const rawSkippedLines = Number(options.skippedLines);
  const skippedLines = Number.isFinite(rawSkippedLines) && rawSkippedLines > 0 ? Math.floor(rawSkippedLines) : 0;

  return {
    title: inferredTitle,
    totalTurns: turns.length,
    totalSteps: steps.length,
    compactionCount,
    skippedLines,
    turns
  };
}

function sliceTurnsByRange(turns, maxTurn) {
  const list = Array.isArray(turns) ? turns : [];
  const n = Number(maxTurn);
  if (!Number.isFinite(n) || n <= 0 || n >= list.length) {
    return list;
  }
  return list.slice(0, Math.floor(n));
}

function formatExportTimestamp(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function normalizeMarkdownBlockSpacing(text) {
  const s = String(text || '');
  return s.indexOf('\n\n\n') === -1 ? s : s.replace(/\n{3,}/g, '\n\n');
}

function coerceToolOutputString(rawOutput) {
  if (rawOutput == null) return '';
  if (typeof rawOutput === 'string') return rawOutput;
  if (typeof rawOutput === 'object') {
    try {
      return JSON.stringify(rawOutput, null, 2);
    } catch {
      // fall through
    }
  }
  try {
    return String(rawOutput);
  } catch {
    return '';
  }
}

function resolveToolOutputMaxChars(optionsOrMaxChars) {
  if (typeof optionsOrMaxChars === 'number') {
    if (!Number.isFinite(optionsOrMaxChars)) {
      return optionsOrMaxChars === Infinity ? 0 : DEFAULT_TOOL_OUTPUT_MAX_CHARS;
    }
    if (optionsOrMaxChars === 0) return 0;
    return optionsOrMaxChars > 0 ? Math.max(1, Math.floor(optionsOrMaxChars)) : DEFAULT_TOOL_OUTPUT_MAX_CHARS;
  }
  const opts = (optionsOrMaxChars && typeof optionsOrMaxChars === 'object') ? optionsOrMaxChars : {};
  if (opts.fullToolOutput === true) return 0;
  const rawMax = opts.maxToolOutputChars !== undefined ? opts.maxToolOutputChars : opts.maxChars;
  if (rawMax === undefined || rawMax === null || rawMax === '') {
    return DEFAULT_TOOL_OUTPUT_MAX_CHARS;
  }
  const n = Number(rawMax);
  if (!Number.isFinite(n)) {
    return n === Infinity ? 0 : DEFAULT_TOOL_OUTPUT_MAX_CHARS;
  }
  if (n === 0) return 0;
  return n > 0 ? Math.max(1, Math.floor(n)) : DEFAULT_TOOL_OUTPUT_MAX_CHARS;
}

function formatExportToolOutput(rawOutput, optionsOrMaxChars) {
  const text = coerceToolOutputString(rawOutput);
  const maxChars = resolveToolOutputMaxChars(optionsOrMaxChars);
  if (maxChars === 0 || text.length <= maxChars) {
    return {
      text,
      truncated: false,
      omittedChars: 0,
      originalLength: text.length
    };
  }
  const sliced = truncateUtfSafe(text, maxChars, Number.MAX_SAFE_INTEGER);
  const omittedChars = Math.max(0, text.length - sliced.length);
  return {
    text: `${sliced}\n... [truncated: ${omittedChars} characters omitted]`,
    truncated: true,
    omittedChars,
    originalLength: text.length
  };
}

function recordToolOutputTruncation(formatted, truncationStats) {
  if (!formatted || !formatted.truncated || !truncationStats || typeof truncationStats !== 'object') return;
  truncationStats.truncatedToolOutputs = (Number(truncationStats.truncatedToolOutputs) || 0) + 1;
  truncationStats.omittedToolOutputChars = (Number(truncationStats.omittedToolOutputChars) || 0) + formatted.omittedChars;
}

function renderTranscriptMarkdown(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const includeBranding = options.includeBranding !== false;
  const userLabel = normalizeRoleLabel(options.userLabel, '用户');
  const assistantLabel = normalizeRoleLabel(options.assistantLabel, '助手');
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());
  const skippedLines = Number.isFinite(Number(parsed.skippedLines)) && Number(parsed.skippedLines) > 0
    ? Math.floor(Number(parsed.skippedLines))
    : 0;

  const blocks = [];
  const headerLines = [];
  headerLines.push(`# ${parsed.title || 'Antigravity 会话'}`);
  headerLines.push('');
  if (conversationId) headerLines.push(`- **会话 ID**: \`${conversationId}\``);
  headerLines.push(`- **导出时间**: ${exportedAt}`);
  headerLines.push(`- **轮次范围**: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮`);
  if (skippedLines > 0) headerLines.push(`- **解析警告**: 已跳过 ${skippedLines} 行损坏的 JSONL 记录`);
  headerLines.push('');
  headerLines.push('---');
  blocks.push(headerLines.join('\n'));

  for (let tIdx = 0; tIdx < selectedTurns.length; tIdx += 1) {
    const turn = selectedTurns[tIdx];
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const metaPieces = [`第 ${turn.turnNumber} 轮`];
    if (timeLabel) metaPieces.push(timeLabel);
    if (turn.models.length > 0) metaPieces.push(turn.models.join(', '));
    blocks.push(`## ${metaPieces.join(' · ')}`);

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      blocks.push(`### ${userLabel}`);
      if (turn.userText) {
        blocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(turn.userText)).trimEnd());
      }
      if (turn.attachments.length > 0) {
        const attLines = ['**附件与图片引用**'];
        for (const att of turn.attachments) {
          const pathDisplay = att.path ? ` \`${att.path}\`` : '';
          attLines.push(`- [${att.kind === 'image' ? '图片' : '附件'}] ${att.name}${pathDisplay}`);
        }
        blocks.push(attLines.join('\n'));
      }
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      const thinkBlocks = [];
      for (const th of turn.thinkingParts) {
        thinkBlocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(th.text)).trimEnd());
      }
      blocks.push(`<details>\n<summary>思考过程 (${turn.thinkingParts.length})</summary>\n\n${thinkBlocks.join('\n\n')}\n\n</details>`);
    }

    if (includeTools && turn.toolEvents.length > 0) {
      const toolBlocks = [];
      for (const ev of turn.toolEvents) {
        if (ev.kind === 'call') {
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          if (argsStr && argsStr !== '{}') {
            toolBlocks.push(`- **调用工具**: \`${ev.name}\`\n${wrapMarkdownCodeFence(argsStr, 'json')}`);
          } else {
            toolBlocks.push(`- **调用工具**: \`${ev.name}\``);
          }
        } else {
          const formatted = formatExportToolOutput(ev.output, options);
          recordToolOutputTruncation(formatted, options.truncationStats);
          toolBlocks.push(`- **工具输出**:\n${wrapMarkdownCodeFence(formatted.text, 'text')}`);
        }
      }
      blocks.push(`<details>\n<summary>工具调用与输出 (${turn.toolEvents.length})</summary>\n\n${toolBlocks.join('\n\n')}\n\n</details>`);
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      blocks.push(`### ${assistantLabel}`);
      for (const part of turn.assistantParts) {
        blocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(part.markdown)).trimEnd());
      }
    }

    if (options.includeCompaction !== false && Array.isArray(turn.compactionSummaries) && turn.compactionSummaries.length > 0) {
      blocks.push('### 上下文压缩摘要');
      for (const cp of turn.compactionSummaries) {
        blocks.push(normalizeMarkdownBlockSpacing(closeUnbalancedMarkdownFences(cp.text)).trimEnd());
      }
    }

    if (turn.errors.length > 0) {
      blocks.push('### 错误信息');
      for (const err of turn.errors) {
        blocks.push(`> ${err.message.replace(/\n/g, '\n> ')}`);
      }
    }

    blocks.push('---');
  }

  if (includeBranding) {
    const verSuffix = CACHED_PROJECT_VERSION ? ` v${CACHED_PROJECT_VERSION}` : '';
    blocks.push(`> Exported with [${PROJECT_BRAND_NAME}${verSuffix}](${PROJECT_BRAND_URL})`);
  }

  const lastBlockIdx = blocks.length - 1;
  if (lastBlockIdx >= 0) {
    blocks[lastBlockIdx] = `${blocks[lastBlockIdx].trimEnd()}\n`;
  }
  return blocks.join('\n\n');
}

function renderTranscriptHtml(parsed, options = {}) {
  const includeUser = options.includeUser !== false;
  const includeAssistant = options.includeAssistant !== false;
  const includeThinking = options.includeThinking === true;
  const includeTools = options.includeTools === true;
  const includeBranding = options.includeBranding !== false;
  const printMode = options.printMode === true;
  const accentColor = normalizeExportAccentColor(options.accentColor);
  const fontSizePt = normalizeExportFontSizePt(options.fontSizePt);
  const userLabel = normalizeRoleLabel(options.userLabel, '用户');
  const assistantLabel = normalizeRoleLabel(options.assistantLabel, '助手');
  const pluginVersion = String(options.pluginVersion || CACHED_PROJECT_VERSION || '').trim();
  const selectedTurns = sliceTurnsByRange(parsed.turns, options.maxTurn);
  const conversationId = String(options.conversationId || '').trim();
  const shortCid = conversationId ? conversationId.slice(0, 12) : '';
  const exportedAt = formatExportTimestamp(options.exportedAt || new Date().toISOString());
  const titleText = parsed.title || 'Antigravity 会话';
  const detailsOpenAttr = printMode ? ' open' : '';
  const skippedLines = Number.isFinite(Number(parsed.skippedLines)) && Number(parsed.skippedLines) > 0
    ? Math.floor(Number(parsed.skippedLines))
    : 0;

  const htmlParts = [];
  const escapedUserLabel = escapeHtml(userLabel);
  const escapedAssistantLabel = escapeHtml(assistantLabel);

  const brandBadgeHtml = includeBranding
    ? `<a class="ag-exp-brand-pill" href="${PROJECT_BRAND_URL}" target="_blank" rel="noopener noreferrer">
        <svg class="ag-exp-brand-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
        <span>${escapeHtml(PROJECT_BRAND_NAME)}</span>${pluginVersion ? `<span class="ag-exp-brand-ver">v${escapeHtml(pluginVersion)}</span>` : ''}
      </a>`
    : '';

  const brandFooterHtml = includeBranding
    ? `<footer class="ag-exp-footer">
        <div class="ag-exp-footer-line">
          <span>Exported with</span>
          <a class="ag-exp-link" href="${PROJECT_BRAND_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(PROJECT_BRAND_NAME)}${pluginVersion ? ` v${escapeHtml(pluginVersion)}` : ''}</a>
          <span class="ag-exp-footer-dot">·</span>
          <span>${selectedTurns.length} / ${parsed.totalTurns} 轮对话</span>
          <span class="ag-exp-footer-dot">·</span>
          <span>${escapeHtml(exportedAt)}</span>
        </div>
      </footer>`
    : '';

  const htmlAttrs = printMode ? ' lang="zh-CN" data-theme="light" data-print-mode="true"' : ' lang="zh-CN"';
  const bodyFontSizeCss = printMode ? `${fontSizePt}pt` : `${Math.round(fontSizePt * 1.333 * 10) / 10}px`;

  htmlParts.push(`<!DOCTYPE html>
<html${htmlAttrs}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(titleText)}</title>
<style>
  @page {
    size: A4;
    margin: 15mm 14mm 17mm 14mm;
  }
  :root {
    --accent: ${accentColor};
    --accent-soft: color-mix(in srgb, var(--accent) 9%, transparent);
    --accent-border: color-mix(in srgb, var(--accent) 26%, transparent);
    --bg: #ffffff;
    --surface: #f7f8fa;
    --card: #ffffff;
    --border: rgba(15, 23, 42, 0.10);
    --text: #18181b;
    --muted: #64748b;
    --user-bg: color-mix(in srgb, var(--accent) 5%, #f8fafc);
    --code-bg: #f4f5f7;
    --code-text: #1e293b;
    --link: var(--accent);
    --file-bg: color-mix(in srgb, var(--accent) 8%, transparent);
    --file-border: color-mix(in srgb, var(--accent) 24%, transparent);
    --fold-bg: #f8fafc;
    --guide-line: color-mix(in srgb, var(--accent) 28%, rgba(15, 23, 42, 0.14));
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #111215;
      --surface: #181a1f;
      --card: #1b1d23;
      --border: rgba(255, 255, 255, 0.10);
      --text: #eceef2;
      --muted: #94a3b8;
      --user-bg: color-mix(in srgb, var(--accent) 10%, #1d2028);
      --code-bg: #12141a;
      --code-text: #e2e8f0;
      --link: color-mix(in srgb, var(--accent) 72%, #ffffff);
      --file-bg: color-mix(in srgb, var(--accent) 14%, transparent);
      --file-border: color-mix(in srgb, var(--accent) 32%, transparent);
      --fold-bg: #16181e;
      --guide-line: color-mix(in srgb, var(--accent) 34%, rgba(255, 255, 255, 0.14));
    }
  }
  :root[data-theme="dark"] {
    --bg: #111215;
    --surface: #181a1f;
    --card: #1b1d23;
    --border: rgba(255, 255, 255, 0.10);
    --text: #eceef2;
    --muted: #94a3b8;
    --user-bg: color-mix(in srgb, var(--accent) 10%, #1d2028);
    --code-bg: #12141a;
    --code-text: #e2e8f0;
    --link: color-mix(in srgb, var(--accent) 72%, #ffffff);
    --file-bg: color-mix(in srgb, var(--accent) 14%, transparent);
    --file-border: color-mix(in srgb, var(--accent) 32%, transparent);
    --fold-bg: #16181e;
    --guide-line: color-mix(in srgb, var(--accent) 34%, rgba(255, 255, 255, 0.14));
  }
  * { box-sizing: border-box; }
  html, body {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
    font-size: ${bodyFontSizeCss};
    line-height: 1.68;
    -webkit-font-smoothing: antialiased;
  }
  .ag-exp-page { max-width: 880px; margin: 0 auto; padding: 28px 22px 56px; }
  .ag-exp-top {
    position: relative;
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    padding: 18px 20px 18px 22px;
    border: 1px solid var(--border);
    border-left: 4px solid var(--accent);
    border-radius: 14px;
    background: var(--surface);
    margin-bottom: 22px;
  }
  .ag-exp-top-main { min-width: 0; flex: 1 1 auto; }
  .ag-exp-top-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex-shrink: 0; }
  .ag-exp-title { margin: 0 0 8px; font-size: 1.5em; line-height: 1.3; font-weight: 700; letter-spacing: -0.01em; word-break: break-word; }
  .ag-exp-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.84em; color: var(--muted); }
  .ag-exp-meta code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.94em; }
  .ag-exp-brand-pill {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 4px 10px; border-radius: 999px;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--link);
    font-size: 11.5px; font-weight: 600; text-decoration: none; white-space: nowrap;
  }
  .ag-exp-brand-ico { width: 13px; height: 13px; flex-shrink: 0; }
  .ag-exp-brand-ver { opacity: 0.78; font-weight: 500; font-size: 10.5px; }
  .ag-exp-theme-btn {
    border: 1px solid var(--border); background: var(--card); color: var(--text);
    border-radius: 8px; padding: 5px 11px; font-size: 12px; cursor: pointer; flex-shrink: 0;
  }
  .ag-exp-turn {
    background: var(--card); border: 1px solid var(--border); border-radius: 14px;
    padding: 16px 20px; margin-bottom: 16px;
  }
  .ag-exp-turn-hdr {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
    padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--border);
    font-size: 0.84em; color: var(--muted);
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-turn-num { font-weight: 700; color: var(--text); }
  .ag-exp-turn-model {
    margin-left: auto; padding: 2px 9px; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border); font-size: 0.92em;
  }
  .ag-exp-msg { margin-bottom: 14px; }
  .ag-exp-msg:last-child { margin-bottom: 0; }
  .ag-exp-msg.is-user {
    background: var(--user-bg);
    border: 1px solid var(--accent-border);
    border-left: 3px solid var(--accent);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .ag-exp-msg.is-assistant .ag-exp-body {
    border-left: 2px solid var(--guide-line);
    padding-left: 14px;
  }
  .ag-exp-msg.is-compaction {
    background: var(--surface);
    border: 1px dashed var(--accent-border);
    border-radius: 10px;
    padding: 11px 14px;
  }
  .ag-exp-role {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 0.8em; font-weight: 700; letter-spacing: 0.02em; color: var(--muted);
    margin-bottom: 7px;
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-role-dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--muted); display: inline-block;
  }
  .ag-exp-role.is-user { color: var(--link); }
  .ag-exp-role.is-user .ag-exp-role-dot { background: var(--accent); }
  .ag-exp-role.is-assistant .ag-exp-role-dot { background: color-mix(in srgb, var(--accent) 55%, var(--muted)); }
  .ag-exp-p { margin: 0 0 10px; overflow-wrap: anywhere; }
  .ag-exp-p:last-child { margin-bottom: 0; }
  .ag-exp-h { margin: 15px 0 8px; line-height: 1.35; break-after: avoid; page-break-after: avoid; }
  .ag-exp-h1 { font-size: 1.32em; } .ag-exp-h2 { font-size: 1.16em; } .ag-exp-h3 { font-size: 1.04em; }
  .ag-exp-list { margin: 6px 0 12px; padding-left: 22px; }
  .ag-exp-list li { margin: 4px 0; overflow-wrap: anywhere; }
  .ag-exp-quote {
    margin: 10px 0; padding: 8px 14px; border-left: 3px solid var(--accent);
    background: var(--surface); border-radius: 0 8px 8px 0;
  }
  .ag-exp-hr { border: 0; border-top: 1px solid var(--border); margin: 14px 0; }
  .ag-exp-inline-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.88em; padding: 1px 5px; border-radius: 5px;
    background: var(--code-bg); color: var(--code-text); border: 1px solid var(--border);
  }
  .ag-exp-code-wrap {
    margin: 10px 0; border-radius: 10px; overflow: hidden;
    border: 1px solid var(--border); background: var(--code-bg);
  }
  .ag-exp-code-lang {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78em; color: var(--muted); padding: 4px 12px; border-bottom: 1px solid var(--border);
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-pre { margin: 0; padding: 11px 13px; overflow-x: auto; font-size: 0.86em; line-height: 1.55; }
  .ag-exp-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--code-text); white-space: pre-wrap; word-break: break-word; }
  .ag-exp-link { color: var(--link); text-decoration: underline; text-underline-offset: 2px; word-break: break-all; }
  .ag-exp-file-ref { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 5px; }
  .ag-exp-file-hint {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.78em; color: var(--muted); background: var(--file-bg); border: 1px solid var(--file-border);
    border-radius: 5px; padding: 0 5px; word-break: break-all;
  }
  .ag-exp-attachments { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; break-inside: avoid; }
  .ag-exp-att-item {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    font-size: 0.84em; padding: 6px 10px; border-radius: 8px; background: var(--card); border: 1px solid var(--border);
  }
  .ag-exp-att-tag {
    font-size: 0.86em; padding: 1px 6px; border-radius: 999px; background: var(--file-bg); color: var(--link); font-weight: 600;
  }
  .ag-exp-att-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); word-break: break-all; }
  .ag-exp-fold {
    margin: 10px 0 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--fold-bg);
  }
  .ag-exp-fold > summary {
    cursor: pointer; padding: 8px 12px; font-size: 0.86em; font-weight: 600; color: var(--muted); user-select: none;
    break-after: avoid; page-break-after: avoid;
  }
  .ag-exp-fold-body { padding: 8px 14px 12px; border-top: 1px solid var(--border); font-size: 0.92em; }
  .ag-exp-tool-item { margin-bottom: 10px; }
  .ag-exp-tool-item:last-child { margin-bottom: 0; }
  .ag-exp-tool-name { font-size: 0.86em; font-weight: 600; color: var(--muted); margin-bottom: 4px; }
  .ag-exp-table-wrap { overflow-x: auto; margin: 10px 0; break-inside: avoid; }
  .ag-exp-table { border-collapse: collapse; width: 100%; font-size: 0.9em; }
  .ag-exp-table th, .ag-exp-table td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
  .ag-exp-table th { background: var(--surface); font-weight: 600; }
  .ag-exp-err { margin: 0; padding: 10px 12px; border-radius: 8px; background: rgba(239, 68, 68, 0.1); color: #ef4444; overflow-x: auto; font-size: 0.86em; }
  .ag-exp-footer {
    margin-top: 24px; padding-top: 14px; border-top: 1px solid var(--border);
    text-align: center; font-size: 0.8em; color: var(--muted);
    break-inside: avoid; page-break-inside: avoid;
  }
  .ag-exp-footer-line { display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px; }
  .ag-exp-footer-dot { opacity: 0.55; }
  :root[data-print-mode="true"] .ag-exp-page { max-width: none; padding: 0; }
  :root[data-print-mode="true"] .ag-exp-theme-btn { display: none !important; }
  :root[data-print-mode="true"] .ag-exp-turn { border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
  @media print {
    body { background: #ffffff !important; color: #18181b !important; }
    .ag-exp-page { max-width: none; padding: 0; }
    .ag-exp-theme-btn { display: none !important; }
    .ag-exp-top { break-inside: avoid; page-break-inside: avoid; }
    .ag-exp-msg.is-user { break-inside: avoid; page-break-inside: avoid; }
    .ag-exp-pre { overflow-x: visible; }
    .ag-exp-code { white-space: pre-wrap; word-break: break-word; }
  }
</style>
</head>
<body>
  <main class="ag-exp-page">
    <header class="ag-exp-top">
      <div class="ag-exp-top-main">
        <h1 class="ag-exp-title">${escapeHtml(titleText)}</h1>
        <div class="ag-exp-meta">
          ${shortCid ? `<span>会话 ID: <code title="${escapeHtml(conversationId)}">${escapeHtml(shortCid)}</code></span>` : ''}
          <span>导出时间: ${escapeHtml(exportedAt)}</span>
          <span>轮次范围: 第 1 – ${selectedTurns.length} 轮 / 共 ${parsed.totalTurns} 轮</span>
          ${skippedLines > 0 ? `<span class="ag-exp-meta-warn">解析警告: 已跳过 ${skippedLines} 行损坏的 JSONL 记录</span>` : ''}
        </div>
      </div>
      <div class="ag-exp-top-actions">
        ${brandBadgeHtml}
        ${printMode ? '' : '<button type="button" class="ag-exp-theme-btn" id="ag-exp-theme-toggle">切换深浅主题</button>'}
      </div>
    </header>
`);

  for (let tIdx = 0; tIdx < selectedTurns.length; tIdx += 1) {
    const turn = selectedTurns[tIdx];
    const timeLabel = formatExportTimestamp(turn.createdAt);
    const modelStr = turn.models.length > 0 ? turn.models.join(', ') : '';

    htmlParts.push(`      <article class="ag-exp-turn" id="turn-${turn.turnNumber}">
        <header class="ag-exp-turn-hdr">
          <span class="ag-exp-turn-num">第 ${turn.turnNumber} 轮</span>
          ${timeLabel ? `<span class="ag-exp-turn-meta">${escapeHtml(timeLabel)}</span>` : ''}
          ${modelStr ? `<span class="ag-exp-turn-model">${escapeHtml(modelStr)}</span>` : ''}
        </header>\n`);

    if (includeUser && (turn.userText || turn.attachments.length > 0)) {
      const attHtml = turn.attachments.length > 0
        ? `<div class="ag-exp-attachments">${turn.attachments.map((att) => {
          const pathPart = att.path ? `<span class="ag-exp-att-path">${escapeHtml(att.path)}</span>` : '';
          return `<div class="ag-exp-att-item"><span class="ag-exp-att-tag">${att.kind === 'image' ? '图片' : '附件'}</span><strong>${escapeHtml(att.name)}</strong>${pathPart}</div>`;
        }).join('')}</div>`
        : '';
      const userBodyHtml = turn.userText ? renderMarkdownToHtml(turn.userText) : '';
      htmlParts.push(`        <section class="ag-exp-msg is-user">
          <div class="ag-exp-role is-user"><span class="ag-exp-role-dot"></span>${escapedUserLabel}</div>
          <div class="ag-exp-body">${userBodyHtml}${attHtml}</div>
        </section>\n`);
    }

    if (includeThinking && turn.thinkingParts.length > 0) {
      htmlParts.push(`        <details class="ag-exp-fold is-thinking"${detailsOpenAttr}>
          <summary>思考过程 · ${turn.thinkingParts.length} 段</summary>
          <div class="ag-exp-fold-body">`);
      for (const th of turn.thinkingParts) {
        htmlParts.push(`<div class="ag-exp-think-item">${renderMarkdownToHtml(th.text)}</div>`);
      }
      htmlParts.push(`</div>
        </details>\n`);
    }

    if (includeTools && turn.toolEvents.length > 0) {
      htmlParts.push(`        <details class="ag-exp-fold is-tools"${detailsOpenAttr}>
          <summary>工具调用与输出 · ${turn.toolEvents.length} 项</summary>
          <div class="ag-exp-fold-body">`);
      for (const ev of turn.toolEvents) {
        if (ev.kind === 'call') {
          const argsStr = typeof ev.args === 'string' ? ev.args : JSON.stringify(ev.args || {}, null, 2);
          const argsHtml = argsStr && argsStr !== '{}'
            ? `<pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(argsStr)}</code></pre>`
            : '';
          htmlParts.push(`<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">调用工具 · <code>${escapeHtml(ev.name)}</code></div>${argsHtml}</div>`);
        } else {
          const formatted = formatExportToolOutput(ev.output, options);
          recordToolOutputTruncation(formatted, options.truncationStats);
          htmlParts.push(`<div class="ag-exp-tool-item"><div class="ag-exp-tool-name">工具输出</div><pre class="ag-exp-pre"><code class="ag-exp-code">${escapeHtml(formatted.text)}</code></pre></div>`);
        }
      }
      htmlParts.push(`</div>
        </details>\n`);
    }

    if (includeAssistant && turn.assistantParts.length > 0) {
      htmlParts.push(`        <section class="ag-exp-msg is-assistant">
          <div class="ag-exp-role is-assistant"><span class="ag-exp-role-dot"></span>${escapedAssistantLabel}</div>
          <div class="ag-exp-body">`);
      for (let pIdx = 0; pIdx < turn.assistantParts.length; pIdx += 1) {
        if (pIdx > 0) htmlParts.push('\n');
        htmlParts.push(renderMarkdownToHtml(turn.assistantParts[pIdx].markdown));
      }
      htmlParts.push(`</div>
        </section>\n`);
    }

    if (options.includeCompaction !== false && Array.isArray(turn.compactionSummaries) && turn.compactionSummaries.length > 0) {
      htmlParts.push(`        <section class="ag-exp-msg is-compaction" data-kind="compaction-summary">
          <div class="ag-exp-role"><span class="ag-exp-role-dot"></span>上下文压缩摘要</div>
          <div class="ag-exp-body">`);
      for (let cIdx = 0; cIdx < turn.compactionSummaries.length; cIdx += 1) {
        if (cIdx > 0) htmlParts.push('\n<hr class="ag-exp-hr">\n');
        htmlParts.push(renderMarkdownToHtml(turn.compactionSummaries[cIdx].text));
      }
      htmlParts.push(`</div>
        </section>\n`);
    }

    if (turn.errors.length > 0) {
      htmlParts.push('<section class="ag-exp-msg is-error"><div class="ag-exp-role">错误</div>');
      for (const e of turn.errors) {
        htmlParts.push(`<pre class="ag-exp-err">${escapeHtml(e.message)}</pre>`);
      }
      htmlParts.push('</section>\n');
    }

    htmlParts.push('      </article>\n');
  }

  htmlParts.push(`    ${brandFooterHtml}
  </main>
  ${printMode ? '' : `<script>
    (function () {
      var btn = document.getElementById('ag-exp-theme-toggle');
      if (!btn) return;
      btn.addEventListener('click', function () {
        var root = document.documentElement;
        var cur = root.getAttribute('data-theme');
        if (!cur) {
          var preferDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          root.setAttribute('data-theme', preferDark ? 'light' : 'dark');
        } else {
          root.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
        }
      });
    })();
  </script>`}
</body>
</html>
`);

  return htmlParts.join('');
}

async function getSessionExportMetaAsync(conversationId, options = {}) {
  const cid = String(conversationId || '').trim();
  if (!isValidConversationId(cid)) {
    return { ok: false, error: '无效的会话 ID', code: 'INVALID_SESSION_ID' };
  }
  const located = await findTranscriptPathAsync(cid, options);
  if (!located) {
    return { ok: false, error: '未找到该会话的本地原始记录 transcript.jsonl', code: 'TRANSCRIPT_NOT_FOUND' };
  }
  const parsed = await parseTranscriptForExportAsync(located.transcriptPath, options);
  const title = parsed.title;
  const nowDate = new Date();
  return {
    ok: true,
    conversationId: cid,
    title,
    totalTurns: parsed.totalTurns,
    totalSteps: parsed.totalSteps,
    skippedLines: parsed.skippedLines || 0,
    transcriptPath: located.transcriptPath,
    defaultMarkdownFilename: sanitizeExportFilename(title, nowDate, 'md'),
    defaultHtmlFilename: sanitizeExportFilename(title, nowDate, 'html'),
    defaultPdfFilename: sanitizeExportFilename(title, nowDate, 'pdf')
  };
}

async function exportSessionTranscriptAsync(payload = {}, options = {}) {
  const startedAt = Date.now();
  const cid = String(payload.conversationId || payload.sessionId || '').trim();
  if (!isValidConversationId(cid)) {
    return { ok: false, error: '无效的会话 ID', code: 'INVALID_SESSION_ID' };
  }
  const located = await findTranscriptPathAsync(cid, options);
  if (!located) {
    return { ok: false, error: '未找到该会话的本地原始记录 transcript.jsonl', code: 'TRANSCRIPT_NOT_FOUND' };
  }

  const format = normalizeExportFormat(payload.format);
  const parsed = await parseTranscriptForExportAsync(located.transcriptPath, {
    ...options,
    sessionTitle: payload.sessionTitle || options.sessionTitle
  });
  const skippedLines = parsed.skippedLines || 0;
  if (parsed.totalTurns === 0) {
    return { ok: false, error: '该会话暂无可导出的对话轮次', code: 'EMPTY_SESSION', skippedLines };
  }

  const truncationStats = {
    truncatedToolOutputs: 0,
    omittedToolOutputChars: 0
  };
  const renderOpts = {
    conversationId: cid,
    includeUser: payload.includeUser !== false,
    includeAssistant: payload.includeAssistant !== false,
    includeThinking: payload.includeThinking === true,
    includeTools: payload.includeTools === true,
    includeBranding: payload.includeBranding !== false,
    fullToolOutput: payload.fullToolOutput === true || (payload.fullToolOutput === undefined && options.fullToolOutput === true),
    maxToolOutputChars: payload.maxToolOutputChars !== undefined ? payload.maxToolOutputChars : options.maxToolOutputChars,
    truncationStats,
    accentColor: payload.accentColor || options.accentColor || DEFAULT_EXPORT_ACCENT,
    userLabel: payload.userLabel || '',
    assistantLabel: payload.assistantLabel || '',
    fontSizePt: payload.fontSizePt,
    pluginVersion: payload.pluginVersion || options.pluginVersion || CACHED_PROJECT_VERSION,
    maxTurn: payload.maxTurn ? Number(payload.maxTurn) : null,
    exportedAt: payload.exportedAt || new Date().toISOString()
  };

  const suggestedFilename = sanitizeExportFilename(parsed.title, new Date(), format);
  const exportedTurns = sliceTurnsByRange(parsed.turns, renderOpts.maxTurn).length;

  if (format === 'pdf') {
    const printHtml = renderTranscriptHtml(parsed, { ...renderOpts, printMode: true });
    let savedPath = '';
    let canceled = false;

    if (typeof options.renderPdfBuffer === 'function') {
      let targetPath = '';
      if (typeof options.showSaveDialog === 'function') {
        const defaultDir = options.defaultDir || path.join(os.homedir(), 'Downloads');
        const dialogRes = await options.showSaveDialog({
          defaultPath: path.join(defaultDir, suggestedFilename),
          suggestedFilename,
          format: 'pdf'
        });
        if (dialogRes?.canceled || !dialogRes?.filePath) {
          canceled = true;
        } else {
          targetPath = sanitizeExportOutputPath(dialogRes.filePath, { format: 'pdf', defaultExt: 'pdf' });
        }
      } else if (typeof payload.outputPath === 'string' && payload.outputPath.trim()) {
        targetPath = sanitizeExportOutputPath(payload.outputPath, { format: 'pdf', defaultExt: 'pdf' });
      }

      if (canceled) {
        return {
          ok: true,
          canceled: true,
          conversationId: cid,
          format: 'pdf',
          suggestedFilename,
          totalTurns: parsed.totalTurns,
          exportedTurns,
          skippedLines,
          truncatedToolOutputs: truncationStats.truncatedToolOutputs,
          omittedToolOutputChars: truncationStats.omittedToolOutputChars,
          durationMs: Date.now() - startedAt
        };
      }

      const pdfBuffer = await options.renderPdfBuffer({
        html: printHtml,
        title: parsed.title,
        suggestedFilename,
        pageSize: 'A4'
      });
      if (!pdfBuffer || !Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
        return {
          ok: false,
          error: 'PDF 渲染输出为空',
          code: 'PDF_RENDER_EMPTY',
          skippedLines,
          truncatedToolOutputs: truncationStats.truncatedToolOutputs,
          omittedToolOutputChars: truncationStats.omittedToolOutputChars
        };
      }
      if (targetPath) {
        savedPath = targetPath;
        await writeExportFileAtomically(savedPath, pdfBuffer, null, options);
      }
      return {
        ok: true,
        canceled: false,
        conversationId: cid,
        title: parsed.title,
        format: 'pdf',
        pdfMode: 'native-pdf',
        suggestedFilename,
        savedPath: savedPath || null,
        byteLength: pdfBuffer.length,
        totalTurns: parsed.totalTurns,
        exportedTurns,
        skippedLines,
        truncatedToolOutputs: truncationStats.truncatedToolOutputs,
        omittedToolOutputChars: truncationStats.omittedToolOutputChars,
        durationMs: Date.now() - startedAt,
        ...((!savedPath || payload.returnContent === true) ? { pdfBase64: pdfBuffer.toString('base64') } : {})
      };
    }

    return {
      ok: true,
      canceled: false,
      conversationId: cid,
      title: parsed.title,
      format: 'pdf',
      pdfMode: 'print-html',
      suggestedFilename,
      savedPath: null,
      byteLength: Buffer.byteLength(printHtml, 'utf8'),
      totalTurns: parsed.totalTurns,
      exportedTurns,
      skippedLines,
      truncatedToolOutputs: truncationStats.truncatedToolOutputs,
      omittedToolOutputChars: truncationStats.omittedToolOutputChars,
      durationMs: Date.now() - startedAt,
      printHtml,
      content: printHtml
    };
  }

  const content = format === 'html'
    ? renderTranscriptHtml(parsed, renderOpts)
    : renderTranscriptMarkdown(parsed, renderOpts);

  let savedPath = '';
  let canceled = false;

  if (typeof options.showSaveDialog === 'function') {
    const defaultDir = options.defaultDir || path.join(os.homedir(), 'Downloads');
    const dialogRes = await options.showSaveDialog({
      defaultPath: path.join(defaultDir, suggestedFilename),
      suggestedFilename,
      format
    });
    if (dialogRes?.canceled || !dialogRes?.filePath) {
      canceled = true;
    } else {
      savedPath = sanitizeExportOutputPath(dialogRes.filePath, { format, defaultExt: format });
      await writeExportFileAtomically(savedPath, content, 'utf8', options);
    }
  } else if (typeof payload.outputPath === 'string' && payload.outputPath.trim()) {
    savedPath = sanitizeExportOutputPath(payload.outputPath, { format, defaultExt: format });
    await writeExportFileAtomically(savedPath, content, 'utf8', options);
  }

  const durationMs = Date.now() - startedAt;
  if (canceled) {
    return {
      ok: true,
      canceled: true,
      conversationId: cid,
      format,
      suggestedFilename,
      totalTurns: parsed.totalTurns,
      exportedTurns,
      skippedLines,
      truncatedToolOutputs: truncationStats.truncatedToolOutputs,
      omittedToolOutputChars: truncationStats.omittedToolOutputChars,
      durationMs
    };
  }

  return {
    ok: true,
    canceled: false,
    conversationId: cid,
    title: parsed.title,
    format,
    suggestedFilename,
    savedPath: savedPath || null,
    byteLength: Buffer.byteLength(content, 'utf8'),
    totalTurns: parsed.totalTurns,
    exportedTurns,
    skippedLines,
    truncatedToolOutputs: truncationStats.truncatedToolOutputs,
    omittedToolOutputChars: truncationStats.omittedToolOutputChars,
    durationMs,
    ...(savedPath && payload.returnContent !== true ? {} : { content })
  };
}

module.exports = {
  PROJECT_BRAND_NAME,
  PROJECT_BRAND_URL,
  DEFAULT_TOOL_OUTPUT_MAX_CHARS,
  isValidConversationId,
  normalizeExportFormat,
  normalizeExportAccentColor,
  normalizeExportFontSizePt,
  resolveDefaultAppDataDirs,
  resetWslAppDataCache,
  findTranscriptPath,
  findTranscriptPathAsync,
  isWindowsReservedName,
  truncateUtfSafe,
  formatExportToolOutput,
  sanitizeExportFilename,
  sanitizeExportTargetFilename,
  sanitizeExportOutputPath,
  writeExportFileAtomically,
  formatReadableFileUri,
  trimBareUrlCandidate,
  escapeHtml,
  computeSafeMarkdownFence,
  wrapMarkdownCodeFence,
  closeUnbalancedMarkdownFences,
  extractLinksFromMarkdown,
  renderInlineMarkdownToHtml,
  renderMarkdownToHtml,
  extractUserMessageAndAttachments,
  buildStructuredTurnsFromSteps,
  parseTranscriptForExportAsync,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  getSessionExportMetaAsync,
  exportSessionTranscriptAsync
};
