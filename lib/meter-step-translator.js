'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  CLOUDCODE_DAILY_URL,
  CLOUDCODE_PROD_URL,
  fetchJsonWithProxy,
  getSharedAccountsManager,
  normalizeEmail,
  refreshOAuthAccessToken
} = require('./meter-accounts');

const MAX_BATCH_TEXTS = 24;
const MAX_SINGLE_TEXT_CHARS = 2400;
const L1_CACHE_LIMIT = 2000;
const TEMPLATE_CACHE_LIMIT = 1000;
const L2_CACHE_LIMIT = 1500;
const L2_FLUSH_DEBOUNCE_MS = 1200;
const GTX_TIMEOUT_MS = 3200;
const EXTERNAL_LLM_TIMEOUT_MS = 5000;
const CLOUDCODE_TIMEOUT_MS = 5000;
const CLOUDCODE_COOLDOWN_MS = 5 * 60 * 1000;
const GOOGLE_TRANSLATE_HOSTS = Object.freeze(['translate.google.com', 'translate.googleapis.com']);
const GOOGLE_HOST_COOLDOWN_MS = 5 * 60 * 1000;
const GOOGLE_HOST_TIMEOUT_COOLDOWN_MS = 25 * 1000;
const GOOGLE_HOST_PROGRESSIVE_COOLDOWN_STEPS_MS = Object.freeze([
  30 * 1000,
  90 * 1000,
  GOOGLE_HOST_COOLDOWN_MS
]);
const AT_MAX_BATCH_ITEMS = 12;
const AT_MAX_ENCODED_BODY_BYTES = 6000;
const GTX_MAX_ENCODED_QUERY_BYTES = 1800;
const GTX_BATCH_SEPARATOR = '\n[[ACVSEP]]\n';
const GTX_SPLIT_RE = /\s*\[\[\s*ACVSEP\s*\]\]\s*/gi;
const DEFAULT_CLOUDCODE_MODEL = 'gemini-3-flash';

const FILE_EXT_GROUP =
  'log|exe|dll|asar|js|mjs|cjs|ts|tsx|jsx|py|rs|go|java|json|yaml|yml|toml|md|css|html|sh|bat|ps1|sql|pak|zip|vsix|png|jpg|jpeg|webp|gif|mp4|mov|webm|mkv|txt|csv|xml|svg|env|ini|cfg|conf|lock';

const FILE_NAME_RE = new RegExp(
  `(?<![A-Za-z0-9_./\\\\-])[A-Za-z0-9_.-]+\\.(?:${FILE_EXT_GROUP})\\b`,
  'g'
);

const l1Cache = new Map();
const templateL1Cache = new Map();
const inFlightByKey = new Map();
const translatorCacheStats = {
  l1Hits: 0,
  templateHits: 0,
  singleFlightCoalesced: 0,
  upstreamRequests: 0
};
let diskCacheLoadedPath = null;
let diskCacheDirty = false;
let diskCacheFlushTimer = null;
let cloudCodeCooldownUntil = 0;
const hostCooldownUntil = new Map();
const hostThrottleStrikeCount = new Map();
const hostLastFailureKind = new Map();
let stickyHealthyGoogleHost = '';
let lastKnownEffectiveProxySig = null;
let googleHostRoundRobinCursor = 0;

function isTestModeActive() {
  return (
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
}

function redactSensitiveSecrets(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  return rawText
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(?:ya29\.[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|1\/\/[A-Za-z0-9_-]{16,})\b/g,
      '[REDACTED]'
    );
}

function maskTechnicalTokens(rawText) {
  const safeInput = redactSensitiveSecrets(String(rawText || ''));
  const tokens = [];

  const allocateToken = (rawValue) => {
    const idx = tokens.length;
    tokens.push(rawValue);
    return `ACVTK${idx}X`;
  };

  let masked = safeInput;

  masked = masked.replace(/`[^`\n]+`/g, (m) => allocateToken(m));

  masked = masked.replace(/(?:https?:\/\/|file:\/\/\/)[^\s"'<>)]+/gi, (m) => allocateToken(m));

  masked = masked.replace(/#\d+(?:\/#\d+)*/g, (m) => allocateToken(m));

  masked = masked.replace(/(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*_[A-Z0-9_*]+(?![A-Za-z0-9_*])/g, (m) => allocateToken(m));

  masked = masked.replace(/[A-Za-z]:\\[^\s,;'"<>()]+/g, (m) => allocateToken(m));

  masked = masked.replace(
    /(?<![A-Za-z0-9_./#:-])(?:\.{0,2}\/|~\/)?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+(?![A-Za-z0-9_./-])/g,
    (m) => {
      if (/^ACVTK\d+X$/i.test(m)) return m;
      if (/^\d+\/\d+$/.test(m)) return m;
      return allocateToken(m);
    }
  );

  masked = masked.replace(FILE_NAME_RE, (m) => allocateToken(m));

  masked = masked.replace(/(^|\s)(--?[A-Za-z0-9][A-Za-z0-9_-]*)(?=\s|$|=|[,;)])/g, (_full, lead, flag) => {
    return `${lead}${allocateToken(flag)}`;
  });

  masked = masked.replace(
    /(?<![A-Za-z0-9_.:])(?:\d{1,4}(?:[:.]\d{2}){2,4}|\d{1,2}:\d{2})(?![A-Za-z0-9_.:])/g,
    (m) => allocateToken(m)
  );

  masked = masked.replace(
    /(?<![A-Za-z0-9_:/.-])[a-z][a-z0-9-]*:[a-z0-9:_-]+(?![A-Za-z0-9_:/.-])/g,
    (m) => allocateToken(m)
  );

  masked = masked.replace(
    /(?<![A-Za-z0-9_.-])[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*(?![A-Za-z0-9_])/g,
    (m) => allocateToken(m)
  );

  masked = masked.replace(
    /(?<![A-Za-z0-9_])[a-z_][a-z0-9]*(?:_[a-z0-9]+)+(?![A-Za-z0-9_])/g,
    (m) => allocateToken(m)
  );

  masked = masked.replace(
    /(?<![A-Za-z0-9_./-])(?:npm|npx|pnpm|yarn|git|node|python|python3|pip|cargo|kubectl|docker)(?=\s+[A-Za-z0-9_.:/-]+)/g,
    (m) => allocateToken(m)
  );

  return { maskedText: masked, tokens };
}

function unmaskTechnicalTokens(translatedText, tokens) {
  let out = String(translatedText || '');
  const list = Array.isArray(tokens) ? tokens : [];
  if (list.length > 0) {
    out = out.replace(/ACVTK\s*(\d+)\s*X/gi, (match, numStr) => {
      const idx = Number(numStr);
      if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
        return list[idx];
      }
      return match;
    });
  }
  out = out
    .replace(/\s+([，。、；：！？])/g, '$1')
    .replace(/([（【「『])\s+/g, '$1')
    .replace(/\s+([）】」』])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return out;
}

function isAlreadyMostlyChinese(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  const { maskedText } = maskTechnicalTokens(s);
  const naturalOnly = maskedText.replace(/ACVTK\d+X/gi, ' ');
  const cjkCount = (naturalOnly.match(/[\u4e00-\u9fff]/g) || []).length;
  const enWords = (naturalOnly.match(/\b[A-Za-z]{2,}\b/g) || []).length;
  if (enWords < 2) {
    return cjkCount > 0 || enWords === 0;
  }
  return cjkCount >= enWords * 1.5;
}

function normalizeTargetLang(rawLang) {
  const s = String(rawLang || 'zh-CN').trim().toLowerCase();
  if (s === 'zh-tw' || s === 'zh-hk' || s === 'zh-hant') return 'zh-TW';
  return 'zh-CN';
}

function normalizeTextForCache(rawText) {
  return String(rawText || '').replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
}

function makeCacheKey(targetLang, normalizedText) {
  const hash = crypto.createHash('sha256').update(normalizedText).digest('hex').slice(0, 20);
  return `${targetLang}|${hash}`;
}

function resolveDiskCachePath(options = {}) {
  if (options.disableDiskCache === true) return null;
  if (typeof options.cacheFilePath === 'string' && options.cacheFilePath.trim()) {
    return path.resolve(options.cacheFilePath.trim());
  }
  if (isTestModeActive()) {
    return null;
  }
  try {
    const { getStateDir } = require('./asar-engine');
    return path.join(getStateDir(), 'work-steps-i18n-cache.json');
  } catch {
    return null;
  }
}

function l1Get(key) {
  if (!l1Cache.has(key)) return undefined;
  const val = l1Cache.get(key);
  l1Cache.delete(key);
  l1Cache.set(key, val);
  return val;
}

function l1Set(key, val) {
  if (l1Cache.has(key)) l1Cache.delete(key);
  l1Cache.set(key, val);
  while (l1Cache.size > L1_CACHE_LIMIT) {
    const oldest = l1Cache.keys().next().value;
    if (oldest === undefined) break;
    l1Cache.delete(oldest);
  }
}

function templateL1Get(key) {
  if (!templateL1Cache.has(key)) return undefined;
  const val = templateL1Cache.get(key);
  templateL1Cache.delete(key);
  templateL1Cache.set(key, val);
  return val;
}

function templateL1Set(key, val) {
  if (!key || !val) return;
  if (templateL1Cache.has(key)) templateL1Cache.delete(key);
  templateL1Cache.set(key, val);
  while (templateL1Cache.size > TEMPLATE_CACHE_LIMIT) {
    const oldest = templateL1Cache.keys().next().value;
    if (oldest === undefined) break;
    templateL1Cache.delete(oldest);
  }
}

function hasAllTokenAnchors(translatedMasked, tokenCount) {
  if (!translatedMasked || tokenCount <= 0) return false;
  for (let i = 0; i < tokenCount; i++) {
    const re = new RegExp(`ACVTK\\s*${i}\\s*X`, 'i');
    if (!re.test(translatedMasked)) return false;
  }
  return true;
}

function inspectMaskedTokenAnchors(rawMaskedZh, tokens) {
  if (typeof rawMaskedZh !== 'string' || !rawMaskedZh.trim()) {
    return { dirty: true, preservedCount: 0, intact: false };
  }
  const count = Array.isArray(tokens) ? tokens.length : 0;
  if (count === 0) {
    const dirty = isDirtyCachedTranslationValue(rawMaskedZh);
    return { dirty, preservedCount: 0, intact: !dirty };
  }
  const seen = new Set();
  const anchorRe = /ACVTK\s*(\d+)\s*X/gi;
  let match;
  while ((match = anchorRe.exec(rawMaskedZh)) !== null) {
    const idx = Number(match[1]);
    if (!Number.isInteger(idx) || idx < 0 || idx >= count) {
      return { dirty: true, preservedCount: 0, intact: false };
    }
    seen.add(idx);
  }
  const stripped = rawMaskedZh.replace(/ACVTK\s*\d+\s*X/gi, '');
  if (/ACVTK|__ACV_TK_|\[\[\s*ACVSEP\s*\]\]|\[\[\s*ACVCODE\s*\d*\s*\]\]/i.test(stripped)) {
    return { dirty: true, preservedCount: 0, intact: false };
  }
  return {
    dirty: false,
    preservedCount: seen.size,
    intact: seen.size === count
  };
}

function isMaskedTranslationAnchorIntact(rawMaskedZh, tokens) {
  return inspectMaskedTokenAnchors(rawMaskedZh, tokens).intact;
}

function isHighSurrogateCodeUnit(code) {
  return code >= 0xD800 && code <= 0xDBFF;
}

function isLowSurrogateCodeUnit(code) {
  return code >= 0xDC00 && code <= 0xDFFF;
}

function adjustSurrogateBoundary(str, cut) {
  let pos = Math.max(0, Math.min(str.length, cut));
  if (pos > 0 && pos < str.length && isHighSurrogateCodeUnit(str.charCodeAt(pos - 1)) && isLowSurrogateCodeUnit(str.charCodeAt(pos))) {
    pos -= 1;
  }
  while (pos > 0 && isHighSurrogateCodeUnit(str.charCodeAt(pos - 1))) {
    pos -= 1;
  }
  return pos;
}

function findUnclosedBacktickStart(str, endPos) {
  const lineStart = str.lastIndexOf('\n', Math.max(0, endPos - 1)) + 1;
  let openPos = -1;
  for (let i = lineStart; i < endPos; i++) {
    if (str.charCodeAt(i) === 96) {
      openPos = openPos === -1 ? i : -1;
    }
  }
  if (openPos < 0) return -1;
  let groupStart = openPos;
  while (groupStart > lineStart && str.charCodeAt(groupStart - 1) === 96) {
    groupStart -= 1;
  }
  return groupStart;
}

function clipTextSafely(rawText, maxChars = MAX_SINGLE_TEXT_CHARS) {
  const str = String(rawText || '');
  const limitMax = Number.isFinite(Number(maxChars)) && Number(maxChars) > 0
    ? Math.floor(Number(maxChars))
    : MAX_SINGLE_TEXT_CHARS;
  if (str.length <= limitMax) return str;

  const hardLimit = adjustSurrogateBoundary(str, limitMax);
  const unclosedTickStart = findUnclosedBacktickStart(str, hardLimit);
  let upper = hardLimit;
  if (unclosedTickStart > 0 && str.slice(0, unclosedTickStart).trim().length > 0) {
    upper = adjustSurrogateBoundary(str, unclosedTickStart);
  }

  const minPreferred = upper >= Math.floor(limitMax * 0.6)
    ? Math.max(1, Math.floor(limitMax * 0.6))
    : Math.max(1, Math.floor(upper * 0.7));

  let inBacktick = false;
  let bestSentencePos = -1;
  let bestSpacePos = -1;

  for (let i = 0; i < upper; i++) {
    const chCode = str.charCodeAt(i);
    if (chCode === 10) {
      inBacktick = false;
    } else if (chCode === 96) {
      inBacktick = !inBacktick;
    }
    const nextPos = i + 1;
    if (nextPos < minPreferred || inBacktick) continue;
    if (nextPos < str.length && isHighSurrogateCodeUnit(chCode) && isLowSurrogateCodeUnit(str.charCodeAt(nextPos))) {
      continue;
    }
    if (chCode === 10 || chCode === 0x3002 || chCode === 0xFF01 || chCode === 0xFF1F || chCode === 0xFF1B) {
      bestSentencePos = nextPos;
    } else if (
      (chCode === 46 || chCode === 33 || chCode === 63 || chCode === 59)
      && nextPos < str.length
      && /\s/.test(str[nextPos])
    ) {
      bestSentencePos = nextPos;
    } else if (
      nextPos < str.length
      && /\s/.test(str[nextPos])
      && !/\s/.test(str[i])
    ) {
      bestSpacePos = nextPos;
    }
  }

  const chosenPos = bestSentencePos > 0
    ? bestSentencePos
    : (bestSpacePos > 0 ? bestSpacePos : upper);

  let clipped = str.slice(0, adjustSurrogateBoundary(str, chosenPos)).trimEnd();
  if (clipped.length > 0) {
    const stillUnclosed = findUnclosedBacktickStart(clipped, clipped.length);
    if (stillUnclosed > 0 && clipped.slice(0, stillUnclosed).trim().length > 0) {
      clipped = clipped.slice(0, adjustSurrogateBoundary(clipped, stillUnclosed)).trimEnd();
    }
  }
  while (clipped.length > 0 && isHighSurrogateCodeUnit(clipped.charCodeAt(clipped.length - 1))) {
    clipped = clipped.slice(0, -1);
  }
  if (!clipped) {
    clipped = str.slice(0, hardLimit).trim();
    while (clipped.length > 0 && isHighSurrogateCodeUnit(clipped.charCodeAt(clipped.length - 1))) {
      clipped = clipped.slice(0, -1);
    }
  }
  return clipped;
}

function getWorkStepsTranslatorCacheStats() {
  return {
    l1Size: l1Cache.size,
    l1Limit: L1_CACHE_LIMIT,
    templateSize: templateL1Cache.size,
    templateLimit: TEMPLATE_CACHE_LIMIT,
    inFlightCount: inFlightByKey.size,
    l1Hits: translatorCacheStats.l1Hits,
    templateHits: translatorCacheStats.templateHits,
    singleFlightCoalesced: translatorCacheStats.singleFlightCoalesced,
    upstreamRequests: translatorCacheStats.upstreamRequests
  };
}

function isDirtyCachedTranslationValue(val) {
  if (typeof val !== 'string' || !val.trim()) return true;
  return /ACVTK\s*\d*\s*X|__ACV_TK_|\[\[\s*ACVSEP\s*\]\]|\[\[\s*ACVCODE\s*\d*\s*\]\]/i.test(val);
}

function isValidPersistedTemplateValue(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  if (/__ACV_TK_|\[\[\s*ACVSEP\s*\]\]|\[\[\s*ACVCODE\s*\d*\s*\]\]/i.test(val)) return false;
  const tokens = val.match(/ACVTK\s*\d+\s*X/gi);
  if (!tokens || tokens.length === 0) return false;
  const stripped = val.replace(/ACVTK\s*\d+\s*X/gi, '');
  if (/ACVTK/i.test(stripped)) return false;
  return true;
}

function ensureDiskCacheLoaded(cachePath) {
  if (!cachePath || diskCacheLoadedPath === cachePath) return;
  diskCacheLoadedPath = cachePath;
  try {
    if (!fs.existsSync(cachePath)) return;
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (raw && typeof raw === 'object') {
      if (raw.entries && typeof raw.entries === 'object') {
        const pairs = Object.entries(raw.entries).slice(-L2_CACHE_LIMIT);
        for (const [k, v] of pairs) {
          if (typeof v === 'string' && v && !isDirtyCachedTranslationValue(v)) {
            l1Set(k, v);
          }
        }
      }
      if (raw.templates && typeof raw.templates === 'object') {
        const tplPairs = Object.entries(raw.templates).slice(-TEMPLATE_CACHE_LIMIT);
        for (const [k, v] of tplPairs) {
          if (typeof k === 'string' && k && isValidPersistedTemplateValue(v)) {
            templateL1Set(k, v);
          }
        }
      }
    }
  } catch { }
}

function flushDiskCacheToFile(cachePath) {
  if (!cachePath) return false;
  let tmpPath = '';
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const mergedEntries = new Map();
    const mergedTemplates = new Map();
    if (fs.existsSync(cachePath)) {
      try {
        const diskRaw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        if (diskRaw && typeof diskRaw === 'object') {
          if (diskRaw.entries && typeof diskRaw.entries === 'object') {
            for (const [k, v] of Object.entries(diskRaw.entries)) {
              if (typeof v === 'string' && v && !isDirtyCachedTranslationValue(v)) {
                mergedEntries.set(k, v);
              }
            }
          }
          if (diskRaw.templates && typeof diskRaw.templates === 'object') {
            for (const [k, v] of Object.entries(diskRaw.templates)) {
              if (typeof k === 'string' && k && isValidPersistedTemplateValue(v)) {
                mergedTemplates.set(k, v);
              }
            }
          }
        }
      } catch { }
    }
    for (const [k, v] of l1Cache.entries()) {
      if (typeof v === 'string' && v && !isDirtyCachedTranslationValue(v)) {
        if (mergedEntries.has(k)) mergedEntries.delete(k);
        mergedEntries.set(k, v);
      }
    }
    for (const [k, v] of templateL1Cache.entries()) {
      if (typeof k === 'string' && k && isValidPersistedTemplateValue(v)) {
        if (mergedTemplates.has(k)) mergedTemplates.delete(k);
        mergedTemplates.set(k, v);
      }
    }
    const entries = {};
    const allEntries = Array.from(mergedEntries.entries()).slice(-L2_CACHE_LIMIT);
    for (const [k, v] of allEntries) entries[k] = v;
    const templates = {};
    const allTemplates = Array.from(mergedTemplates.entries()).slice(-TEMPLATE_CACHE_LIMIT);
    for (const [k, v] of allTemplates) templates[k] = v;
    const randSuffix = crypto.randomBytes(6).toString('hex');
    tmpPath = `${cachePath}.tmp.${process.pid}.${Date.now()}.${randSuffix}`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify({ version: 2, updatedAt: Date.now(), entries, templates }),
      'utf8'
    );
    fs.renameSync(tmpPath, cachePath);
    tmpPath = '';
    return true;
  } catch {
    if (tmpPath) {
      try { fs.unlinkSync(tmpPath); } catch { }
    }
    return false;
  }
}

function scheduleDiskCacheFlush(cachePath, delayOverrideMs) {
  if (!cachePath) return;
  diskCacheDirty = true;
  if (diskCacheFlushTimer) return;
  const delayMs = Number.isFinite(Number(delayOverrideMs)) && Number(delayOverrideMs) >= 0
    ? Number(delayOverrideMs)
    : L2_FLUSH_DEBOUNCE_MS;
  diskCacheFlushTimer = setTimeout(() => {
    diskCacheFlushTimer = null;
    if (!diskCacheDirty) return;
    diskCacheDirty = false;
    flushDiskCacheToFile(cachePath);
  }, delayMs);
  if (typeof diskCacheFlushTimer.unref === 'function') {
    diskCacheFlushTimer.unref();
  }
}

function clearWorkStepsTranslationCacheForTest() {
  l1Cache.clear();
  templateL1Cache.clear();
  inFlightByKey.clear();
  translatorCacheStats.l1Hits = 0;
  translatorCacheStats.templateHits = 0;
  translatorCacheStats.singleFlightCoalesced = 0;
  translatorCacheStats.upstreamRequests = 0;
  diskCacheLoadedPath = null;
  diskCacheDirty = false;
  cloudCodeCooldownUntil = 0;
  hostCooldownUntil.clear();
  hostThrottleStrikeCount.clear();
  hostLastFailureKind.clear();
  stickyHealthyGoogleHost = '';
  lastKnownEffectiveProxySig = null;
  googleHostRoundRobinCursor = 0;
  if (diskCacheFlushTimer) {
    clearTimeout(diskCacheFlushTimer);
    diskCacheFlushTimer = null;
  }
}

function resolveTranslatorNowMs(options = {}) {
  if (typeof options.now === 'function') {
    const customNow = Number(options.now());
    if (Number.isFinite(customNow)) return customNow;
  }
  return Date.now();
}

function readModulesProxyFallbackForTranslator(options = {}) {
  if (options.useProxy === false) return null;
  const allowInExplicitTestDir = Boolean(
    options.allowModulesProxyFallback === true
    && typeof options.stateDir === 'string'
    && options.stateDir.trim()
  );
  if (isTestModeActive() && !allowInExplicitTestDir) {
    return null;
  }
  const fsImpl = options.fs || fs;
  try {
    let baseDir = '';
    if (typeof options.stateDir === 'string' && options.stateDir.trim()) {
      baseDir = path.resolve(options.stateDir.trim());
    } else if (!isTestModeActive()) {
      const { getStateDir } = require('./asar-engine');
      baseDir = getStateDir();
    }
    if (!baseDir) return null;
    const modulesPath = path.join(baseDir, 'modules.json');
    if (!fsImpl.existsSync(modulesPath)) return null;
    const raw = fsImpl.readFileSync(modulesPath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    const proxyNode = (parsed && parsed.modules && typeof parsed.modules.proxy === 'object' && !Array.isArray(parsed.modules.proxy))
      ? parsed.modules.proxy
      : ((parsed && typeof parsed.proxy === 'object' && !Array.isArray(parsed.proxy)) ? parsed.proxy : null);
    if (!proxyNode || proxyNode.enabled !== true) return null;
    const rawUrl = String(proxyNode.httpProxy || proxyNode.proxyUrl || proxyNode.url || '').trim();
    if (!rawUrl) return null;
    const rawNoProxy = proxyNode.noProxy !== undefined ? proxyNode.noProxy : proxyNode.bypassList;
    return {
      proxyUrl: rawUrl,
      ...(rawNoProxy !== undefined && rawNoProxy !== null ? { noProxy: String(rawNoProxy).trim() } : {})
    };
  } catch {
    return null;
  }
}

function resolveTranslatorProxyConfigOptions(options = {}) {
  if (options.useProxy === false) {
    return { useProxy: false };
  }
  if (typeof options.proxyUrl === 'string' && options.proxyUrl.trim()) {
    return {
      ...(options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object' ? options.proxyConfigOptions : {}),
      proxyUrl: options.proxyUrl.trim()
    };
  }
  const rawCfg = (options.proxyConfig && typeof options.proxyConfig === 'object' ? options.proxyConfig : null)
    || (options.proxySettings && typeof options.proxySettings === 'object' ? options.proxySettings : null)
    || (options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object' ? options.proxyConfigOptions : null);

  if (rawCfg) {
    if (rawCfg.enabled === false) {
      const cleaned = { ...rawCfg };
      delete cleaned.proxyUrl;
      delete cleaned.httpProxy;
      delete cleaned.url;
      return cleaned;
    }
    const candidateUrl = String(rawCfg.proxyUrl || rawCfg.httpProxy || rawCfg.url || '').trim();
    const candidateNoProxy = rawCfg.noProxy !== undefined ? rawCfg.noProxy : rawCfg.bypassList;
    if (candidateUrl) {
      return {
        ...rawCfg,
        proxyUrl: candidateUrl,
        ...(candidateNoProxy !== undefined && candidateNoProxy !== null ? { noProxy: String(candidateNoProxy).trim() } : {})
      };
    }
    return rawCfg;
  }

  const fallbackFromModules = readModulesProxyFallbackForTranslator(options);
  if (fallbackFromModules) {
    return fallbackFromModules;
  }
  return {};
}

function computeTranslatorProxySignature(options = {}, proxyConfigOptions = {}) {
  if (options.useProxy === false || proxyConfigOptions?.useProxy === false) {
    return 'disabled';
  }
  if (typeof proxyConfigOptions?.proxyUrl === 'string' && proxyConfigOptions.proxyUrl.trim()) {
    return `explicit:${proxyConfigOptions.proxyUrl.trim()}|${proxyConfigOptions.noProxy || ''}`;
  }
  const hasExplicitProxyContext = Boolean(
    options.proxySettings
    || options.proxyConfig
    || options.proxyConfigOptions
    || options.proxyUrl
    || options.env
    || options.systemProxyOptions
  );
  if (typeof options.fetch === 'function' && !hasExplicitProxyContext) {
    return 'custom_fetch_default';
  }
  try {
    const meterProxy = options.proxyMod || require('./meter-proxy');
    if (typeof meterProxy.resolveEffectiveProxyForRequest === 'function') {
      const eff = meterProxy.resolveEffectiveProxyForRequest({
        ...proxyConfigOptions,
        ...(options.env ? { env: options.env } : {}),
        ...(options.platform ? { platform: options.platform } : {}),
        ...(options.systemProxyOptions ? { systemProxyOptions: options.systemProxyOptions } : {})
      });
      if (eff && eff.enabled && eff.httpProxy) {
        return `${eff.proxySource || 'proxy'}:${eff.httpProxy}|${eff.noProxy || ''}`;
      }
      return `${eff?.proxySource || 'direct'}:none`;
    }
  } catch { }
  return 'direct:none';
}

function syncHostCooldownWithProxySignature(options = {}, proxyConfigOptions = {}) {
  const sig = computeTranslatorProxySignature(options, proxyConfigOptions);
  if (lastKnownEffectiveProxySig !== null && sig !== lastKnownEffectiveProxySig) {
    hostCooldownUntil.clear();
    hostThrottleStrikeCount.clear();
    hostLastFailureKind.clear();
  }
  lastKnownEffectiveProxySig = sig;
  return sig;
}

async function ensureTranslatorSystemProxyReadyAsync(options = {}, proxyConfigOptions = {}) {
  if (
    options.useProxy === false
    || proxyConfigOptions?.useProxy === false
    || typeof options.fetch === 'function'
    || typeof options.transportFn === 'function'
  ) {
    return;
  }
  if (typeof proxyConfigOptions?.proxyUrl === 'string' && proxyConfigOptions.proxyUrl.trim()) {
    return;
  }
  if (proxyConfigOptions?.allowSystemProxyFallback === false) {
    return;
  }
  try {
    const meterProxy = options.proxyMod || require('./meter-proxy');
    if (typeof meterProxy.ensureSystemProxyDetectedAsync === 'function') {
      const sysOpts = proxyConfigOptions?.systemProxyOptions || options.systemProxyOptions || {
        ...(options.env ? { env: options.env } : {}),
        ...(options.platform ? { platform: options.platform } : {}),
        ...(typeof options.systemProxyExecFile === 'function' ? { execFile: options.systemProxyExecFile } : {}),
        ...(options.allowSystemProxyProbeInTest === true ? { allowSystemProxyProbeInTest: true } : {})
      };
      await meterProxy.ensureSystemProxyDetectedAsync(sysOpts);
    }
  } catch { }
}

function getGoogleTranslateHostCooldownState(options = {}) {
  const now = resolveTranslatorNowMs(options);
  const cooldowns = {};
  for (const host of GOOGLE_TRANSLATE_HOSTS) {
    const until = hostCooldownUntil.get(host) || 0;
    cooldowns[host] = {
      cooldownUntil: until,
      active: until > now,
      remainingMs: until > now ? until - now : 0,
      strikes: hostThrottleStrikeCount.get(host) || 0,
      lastFailureKind: hostLastFailureKind.get(host) || null
    };
  }
  return {
    hosts: GOOGLE_TRANSLATE_HOSTS,
    stickyHost: stickyHealthyGoogleHost || null,
    cooldowns
  };
}

function isGoogleHostCooldownStatus(status) {
  const code = Number(status || 0);
  return code === 302 || code === 403 || code === 429 || code === 503 || (code >= 300 && code < 400);
}

function isNonJsonRiskControlResponse(res) {
  if (!res) return false;
  const status = Number(res.status || 0);
  if (isGoogleHostCooldownStatus(status)) return true;
  if (status === 400 || status === 404 || status === 405) return false;
  if (res.json !== null && res.json !== undefined) return false;
  const raw = String(res.text || '').trim();
  if (!raw) return false;
  if (status === 200 || status === 403) return true;
  if (/^(?:<!doctype\s+html|<html)\b|\/sorry\/index/i.test(raw)) return true;
  return false;
}

function markGoogleHostHealthy(host) {
  if (!GOOGLE_TRANSLATE_HOSTS.includes(host)) return;
  stickyHealthyGoogleHost = host;
  hostCooldownUntil.delete(host);
  hostThrottleStrikeCount.delete(host);
  hostLastFailureKind.delete(host);
}

function markGoogleHostTimeoutCooldown(host, options = {}) {
  if (!GOOGLE_TRANSLATE_HOSTS.includes(host)) return;
  const now = resolveTranslatorNowMs(options);
  const prevUntil = hostCooldownUntil.get(host) || 0;
  hostCooldownUntil.set(host, Math.max(prevUntil, now + GOOGLE_HOST_TIMEOUT_COOLDOWN_MS));
  hostLastFailureKind.set(host, 'timeout');
  if (stickyHealthyGoogleHost === host) {
    stickyHealthyGoogleHost = '';
  }
}

function markGoogleHostCooldown(host, options = {}) {
  if (!GOOGLE_TRANSLATE_HOSTS.includes(host)) return;
  const now = resolveTranslatorNowMs(options);
  const strikes = hostThrottleStrikeCount.get(host) || 0;
  const stepIdx = Math.min(strikes, GOOGLE_HOST_PROGRESSIVE_COOLDOWN_STEPS_MS.length - 1);
  const cooldownMs = GOOGLE_HOST_PROGRESSIVE_COOLDOWN_STEPS_MS[stepIdx];
  hostThrottleStrikeCount.set(host, strikes + 1);
  hostCooldownUntil.set(host, now + cooldownMs);
  hostLastFailureKind.set(host, 'throttle');
  if (stickyHealthyGoogleHost === host) {
    stickyHealthyGoogleHost = '';
  }
}

function getOrderedAvailableGoogleHosts(options = {}) {
  const now = resolveTranslatorNowMs(options);
  const total = GOOGLE_TRANSLATE_HOSTS.length;
  if (stickyHealthyGoogleHost && GOOGLE_TRANSLATE_HOSTS.includes(stickyHealthyGoogleHost)) {
    const stickyUntil = hostCooldownUntil.get(stickyHealthyGoogleHost) || 0;
    if (options.ignoreCooldown === true || now >= stickyUntil) {
      const ordered = [stickyHealthyGoogleHost];
      for (let i = 0; i < total; i++) {
        const host = GOOGLE_TRANSLATE_HOSTS[i];
        if (host === stickyHealthyGoogleHost) continue;
        const until = hostCooldownUntil.get(host) || 0;
        if (options.ignoreCooldown === true || now >= until) {
          ordered.push(host);
        }
      }
      return ordered;
    }
  }
  const start = googleHostRoundRobinCursor % total;
  googleHostRoundRobinCursor = (start + 1) % total;
  const available = [];
  for (let i = 0; i < total; i++) {
    const host = GOOGLE_TRANSLATE_HOSTS[(start + i) % total];
    const until = hostCooldownUntil.get(host) || 0;
    if (options.ignoreCooldown === true || now >= until) {
      available.push(host);
    }
  }
  return available;
}

function isLegacyQueryOnlyGtxMockFetch(fetchFn) {
  if (typeof fetchFn !== 'function' || fetchFn.length > 1) return false;
  let src = '';
  try {
    src = Function.prototype.toString.call(fetchFn);
  } catch {
    return false;
  }
  if (!src.includes('searchParams') || !/searchParams\.get\(\s*['"]q['"]\s*\)/.test(src)) {
    return false;
  }
  if (/client=at|translate_a\/t|client=gtx|translate_a\/single|404|302|429/.test(src)) {
    return false;
  }
  return true;
}

function extractAtItemTranslatedText(entry, originalMasked) {
  if (typeof entry === 'string') return entry.trim();
  if (Array.isArray(entry)) {
    if (typeof entry[0] === 'string') {
      if (entry.length >= 2 && entry[1] === '' && String(originalMasked || '').trim() !== '') {
        return '';
      }
      return entry[0].trim();
    }
    if (entry.length > 0 && entry.every((seg) => Array.isArray(seg) && typeof seg[0] === 'string')) {
      if (entry.length === 1 && entry[0].length >= 2 && entry[0][1] === '' && String(originalMasked || '').trim() !== '') {
        return '';
      }
      return entry.map((seg) => seg[0]).join('').trim();
    }
  }
  return '';
}

function extractAtBatchTranslations(json, expectedItems) {
  const expectedCount = Array.isArray(expectedItems) ? expectedItems.length : Number(expectedItems || 0);
  if (!Array.isArray(json) || expectedCount <= 0 || json.length !== expectedCount) return null;
  const out = [];
  for (let i = 0; i < expectedCount; i++) {
    const origText = Array.isArray(expectedItems) ? expectedItems[i]?.text : '';
    const text = extractAtItemTranslatedText(json[i], origText);
    if (!text) return null;
    out.push(text);
  }
  return out;
}

function buildAtChunks(maskedList) {
  const chunks = [];
  let curChunk = [];
  let curBytes = 0;
  for (let i = 0; i < maskedList.length; i++) {
    const item = String(maskedList[i] || '');
    const encoded = encodeURIComponent(item);
    const pairBytes = 2 + Buffer.byteLength(encoded, 'utf8');
    const addedBytes = curChunk.length === 0 ? pairBytes : 1 + pairBytes;
    if (
      curChunk.length > 0
      && (curChunk.length >= AT_MAX_BATCH_ITEMS || curBytes + addedBytes > AT_MAX_ENCODED_BODY_BYTES)
    ) {
      chunks.push(curChunk);
      curChunk = [];
      curBytes = 0;
    }
    curChunk.push({ index: i, text: item, encoded });
    curBytes += curChunk.length === 1 ? pairBytes : 1 + pairBytes;
  }
  if (curChunk.length > 0) chunks.push(curChunk);
  return chunks;
}

async function fetchBatchGoogleAt(chunk, targetLang, options = {}) {
  const proxyConfigOptions = options._resolvedProxyConfigOptions || resolveTranslatorProxyConfigOptions(options);
  syncHostCooldownWithProxySignature(options, proxyConfigOptions);
  const hosts = getOrderedAvailableGoogleHosts(options);
  if (hosts.length === 0) {
    const err = new Error('Google translate hosts in cooldown');
    err.code = 'GOOGLE_HOSTS_COOLDOWN';
    throw err;
  }
  const formBody = chunk.map((item) => `q=${item.encoded}`).join('&');
  const timeoutMs = Number(options.gtxTimeoutMs) || GTX_TIMEOUT_MS;
  let lastErr = null;

  for (const host of hosts) {
    const url = `https://${host}/translate_a/t?client=at&sl=en&tl=${encodeURIComponent(targetLang)}&dt=t`;
    try {
      const res = await fetchJsonWithProxy(
        url,
        {
          method: 'POST',
          stage: 'work_steps_at',
          timeoutMs,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
            'User-Agent': 'Mozilla/5.0'
          },
          body: formBody
        },
        options.fetch || null,
        proxyConfigOptions
      );
      if (isGoogleHostCooldownStatus(res?.status) || isNonJsonRiskControlResponse(res)) {
        markGoogleHostCooldown(host, options);
        const err = new Error(`AT risk/cooldown on ${host}: HTTP ${res?.status || 0}`);
        err.httpStatus = res?.status || 0;
        err.cooldownTriggered = true;
        lastErr = err;
        continue;
      }
      if (!res || Number(res.status || 0) === 0) {
        markGoogleHostTimeoutCooldown(host, options);
        const err = new Error(`AT network failure on ${host}`);
        err.httpStatus = 0;
        err.cooldownTriggered = true;
        lastErr = err;
        continue;
      }
      if (!res.ok || !Array.isArray(res.json)) {
        const err = new Error(`AT HTTP ${res?.status || 0}`);
        err.httpStatus = res?.status || 0;
        lastErr = err;
        continue;
      }
      const parsed = extractAtBatchTranslations(res.json, chunk);
      if (!parsed) {
        lastErr = new Error('AT unexpected response format');
        continue;
      }
      markGoogleHostHealthy(host);
      return parsed;
    } catch (e) {
      const status = Number(e?.httpStatus || e?.diagnostics?.httpStatus || 0);
      if (isGoogleHostCooldownStatus(status)) {
        markGoogleHostCooldown(host, options);
        if (e && typeof e === 'object') e.cooldownTriggered = true;
      } else if (status === 0) {
        markGoogleHostTimeoutCooldown(host, options);
        if (e && typeof e === 'object') e.cooldownTriggered = true;
      }
      lastErr = e;
    }
  }

  throw lastErr || new Error('AT batch failed');
}

function extractGtxTranslatedText(json) {
  if (!Array.isArray(json) || !Array.isArray(json[0])) return '';
  let acc = '';
  for (const seg of json[0]) {
    if (Array.isArray(seg) && typeof seg[0] === 'string') {
      acc += seg[0];
    }
  }
  return acc.trim();
}

async function fetchSingleGtx(maskedText, targetLang, options = {}) {
  const proxyConfigOptions = options._resolvedProxyConfigOptions || resolveTranslatorProxyConfigOptions(options);
  syncHostCooldownWithProxySignature(options, proxyConfigOptions);
  const hosts = getOrderedAvailableGoogleHosts(options);
  if (hosts.length === 0) {
    const err = new Error('Google translate hosts in cooldown');
    err.code = 'GOOGLE_HOSTS_COOLDOWN';
    throw err;
  }
  const timeoutMs = Number(options.gtxTimeoutMs) || GTX_TIMEOUT_MS;
  let lastErr = null;

  for (const host of hosts) {
    const url = `https://${host}/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(maskedText)}`;
    try {
      const res = await fetchJsonWithProxy(
        url,
        {
          method: 'GET',
          stage: 'work_steps_gtx',
          timeoutMs,
          headers: {
            'User-Agent': 'Mozilla/5.0'
          }
        },
        options.fetch || null,
        proxyConfigOptions
      );
      if (isGoogleHostCooldownStatus(res?.status) || isNonJsonRiskControlResponse(res)) {
        markGoogleHostCooldown(host, options);
        const err = new Error(`GTX risk/cooldown on ${host}: HTTP ${res?.status || 0}`);
        err.httpStatus = res?.status || 0;
        err.cooldownTriggered = true;
        lastErr = err;
        continue;
      }
      if (!res || Number(res.status || 0) === 0) {
        markGoogleHostTimeoutCooldown(host, options);
        const err = new Error(`GTX network failure on ${host}`);
        err.httpStatus = 0;
        err.cooldownTriggered = true;
        lastErr = err;
        continue;
      }
      if (!res.ok || !Array.isArray(res.json)) {
        const err = new Error(`GTX HTTP ${res?.status || 0}`);
        err.httpStatus = res?.status || 0;
        lastErr = err;
        continue;
      }
      const translated = extractGtxTranslatedText(res.json);
      if (!translated) {
        lastErr = new Error('GTX empty response');
        continue;
      }
      markGoogleHostHealthy(host);
      return translated;
    } catch (e) {
      const status = Number(e?.httpStatus || e?.diagnostics?.httpStatus || 0);
      if (isGoogleHostCooldownStatus(status)) {
        markGoogleHostCooldown(host, options);
        if (e && typeof e === 'object') e.cooldownTriggered = true;
      } else if (status === 0) {
        markGoogleHostTimeoutCooldown(host, options);
        if (e && typeof e === 'object') e.cooldownTriggered = true;
      }
      lastErr = e;
    }
  }

  throw lastErr || new Error('GTX request failed');
}

async function translateViaGoogleGtxFallback(maskedList, targetLang, options = {}) {
  const chunks = [];
  let curChunk = [];
  let curBytes = 0;
  const sepBytes = Buffer.byteLength(encodeURIComponent(GTX_BATCH_SEPARATOR), 'utf8');

  for (let i = 0; i < maskedList.length; i++) {
    const item = maskedList[i];
    const itemBytes = Buffer.byteLength(encodeURIComponent(item), 'utf8');
    if (curChunk.length > 0 && curBytes + sepBytes + itemBytes > GTX_MAX_ENCODED_QUERY_BYTES) {
      chunks.push(curChunk);
      curChunk = [];
      curBytes = 0;
    }
    curChunk.push({ index: i, text: item });
    curBytes += (curChunk.length > 1 ? sepBytes : 0) + itemBytes;
  }
  if (curChunk.length > 0) chunks.push(curChunk);

  const outputs = new Array(maskedList.length);

  const processChunk = async (chunk) => {
    if (chunk.length === 1) {
      const singleOut = await fetchSingleGtx(chunk[0].text, targetLang, options);
      outputs[chunk[0].index] = singleOut;
      return;
    }
    const joined = chunk.map((c) => c.text).join(GTX_BATCH_SEPARATOR);
    const mergedTranslated = await fetchSingleGtx(joined, targetLang, options);
    const parts = mergedTranslated.split(GTX_SPLIT_RE).map((s) => s.trim());
    if (parts.length === chunk.length && parts.every(Boolean)) {
      for (let j = 0; j < chunk.length; j++) {
        outputs[chunk[j].index] = parts[j];
      }
      return;
    }
    for (let offset = 0; offset < chunk.length; offset += 6) {
      const slice = chunk.slice(offset, offset + 6);
      const resArr = await Promise.all(slice.map((c) => fetchSingleGtx(c.text, targetLang, options)));
      for (let j = 0; j < slice.length; j++) {
        outputs[slice[j].index] = resArr[j];
      }
    }
  };

  for (let c = 0; c < chunks.length; c += 2) {
    const pair = chunks.slice(c, c + 2);
    await Promise.all(pair.map((chunk) => processChunk(chunk)));
  }
  return outputs;
}

async function translateViaGoogleAtOnly(maskedList, targetLang, options = {}) {
  const atChunks = buildAtChunks(maskedList);
  const atOutputs = new Array(maskedList.length);
  for (let c = 0; c < atChunks.length; c += 2) {
    const pair = atChunks.slice(c, c + 2);
    await Promise.all(pair.map(async (chunk) => {
      const batchRes = await fetchBatchGoogleAt(chunk, targetLang, options);
      for (let j = 0; j < chunk.length; j++) {
        atOutputs[chunk[j].index] = batchRes[j];
      }
    }));
  }
  if (atOutputs.every((item) => typeof item === 'string' && item.length > 0)) {
    return atOutputs;
  }
  throw new Error('at_empty_output');
}

async function translateViaGoogleGtx(maskedList, targetLang, options = {}) {
  if (typeof options.transportFn === 'function') {
    const customRes = await options.transportFn({
      channel: 'gtx',
      maskedTexts: maskedList,
      targetLang
    });
    if (customRes && customRes.ok && Array.isArray(customRes.translations) && customRes.translations.length === maskedList.length) {
      return customRes.translations;
    }
    throw new Error(customRes?.error || 'gtx_transport_failed');
  }

  if (options.disableAtChannel !== true && !isLegacyQueryOnlyGtxMockFetch(options.fetch)) {
    try {
      return await translateViaGoogleAtOnly(maskedList, targetLang, options);
    } catch (atErr) {
      if (atErr?.code === 'GOOGLE_HOSTS_COOLDOWN' || !hasAnyHealthyGoogleHostAvailable(options)) {
        throw atErr;
      }
    }
  }

  return await translateViaGoogleGtxFallback(maskedList, targetLang, options);
}

function hasAnyHealthyGoogleHostAvailable(options = {}) {
  if (options.ignoreCooldown === true) return true;
  const now = resolveTranslatorNowMs(options);
  for (const host of GOOGLE_TRANSLATE_HOSTS) {
    const until = hostCooldownUntil.get(host) || 0;
    if (now >= until) return true;
  }
  return false;
}

function parseJsonStringArrayFromLlm(rawText, expectedLength) {
  const s = String(rawText || '').trim();
  if (!s) return null;
  const cleaned = s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch { }
    }
  }
  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.translations)) {
    parsed = parsed.translations;
  }
  if (!Array.isArray(parsed) || parsed.length !== expectedLength) return null;
  if (!parsed.every((item) => typeof item === 'string' && item.trim().length > 0)) return null;
  return parsed.map((item) => item.trim());
}

function buildLlmTranslationPrompts(maskedList, targetLang) {
  const langName = targetLang === 'zh-TW' ? 'Traditional Chinese (繁體中文)' : 'Simplified Chinese (简体中文)';
  const systemPrompt = [
    `You translate short IDE AI agent work steps and thought snippets from English into concise, natural ${langName}.`,
    'Rules:',
    '1. Return ONLY a strict JSON array of strings with the EXACT same length and order as the input array.',
    '2. Preserve every placeholder token matching ACVTK<number>X (e.g. ACVTK0X, ACVTK1X) EXACTLY as-is without modifying, translating, or deleting it.',
    '3. Keep brand names, product names, and proper technical acronyms (e.g. GitHub, VODKA, API, GPU, MCP, CLI) untouched.',
    '4. Output no markdown fences, no commentary, no extra keys.'
  ].join('\n');
  const userPrompt = JSON.stringify(maskedList);
  return { systemPrompt, userPrompt };
}

function pickLightweightExternalProvider(cfg) {
  if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.providers)) return null;
  const candidates = [];
  for (const p of cfg.providers) {
    if (!p || p.enabled === false) continue;
    const apiKey = typeof p.apiKey === 'string' ? p.apiKey.trim() : '';
    const baseUrl = typeof p.baseUrl === 'string' ? p.baseUrl.trim().replace(/\/+$/, '') : '';
    const protocol = String(p.protocol || 'chat').trim().toLowerCase();
    if (!apiKey || !baseUrl) continue;
    if (!['chat', 'deepseek', 'responses', 'claude', 'openai', 'gemini'].includes(protocol)) continue;
    const models = Array.isArray(p.models) ? p.models.filter((m) => m && m.enabled !== false) : [];
    if (models.length === 0) continue;
    for (const m of models) {
      const modelId = String(m.upstreamId || m.id || '').trim();
      if (!modelId) continue;
      const lower = `${modelId} ${m.label || ''}`.toLowerCase();
      let score = 10;
      if (/(?:flash|mini|deepseek-chat|haiku|nano|lite|fast)/.test(lower)) score = 100;
      else if (/(?:sonnet|gpt-4o|deepseek-v|gemini-2|gemini-3)/.test(lower)) score = 50;
      candidates.push({ provider: p, protocol, baseUrl, apiKey, modelId, score });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

function loadCustomModelsSafe(options = {}) {
  if (options.customModelsConfig && typeof options.customModelsConfig === 'object') {
    return options.customModelsConfig;
  }
  try {
    const customModels = require('./custom-models');
    if (typeof customModels.loadCustomModelsConfig === 'function') {
      return customModels.loadCustomModelsConfig(options.customModelsFile);
    }
    if (typeof customModels.readConfig === 'function') {
      const cfgPath = options.customModelsFile || customModels.resolveCustomModelsConfigPath?.(options);
      return customModels.readConfig(cfgPath);
    }
  } catch { }
  return null;
}

function isOpenAiCompatBaseUrl(baseUrl) {
  return /\/openai(?:\/|$)/i.test(String(baseUrl || ''));
}

function buildGeminiGenerateContentUrl(baseUrl, modelId) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanModel = String(modelId || '').trim().replace(/^models\//i, '');
  const encodedModel = encodeURIComponent(cleanModel);
  if (/\/models$/i.test(cleanBase)) {
    return `${cleanBase}/${encodedModel}:generateContent`;
  }
  if (/\/v1(?:beta|alpha)?$/i.test(cleanBase)) {
    return `${cleanBase}/models/${encodedModel}:generateContent`;
  }
  return `${cleanBase}/v1beta/models/${encodedModel}:generateContent`;
}

async function translateViaExternalModel(maskedList, targetLang, options = {}) {
  if (typeof options.transportFn === 'function') {
    const customRes = await options.transportFn({
      channel: 'external_model',
      maskedTexts: maskedList,
      targetLang
    });
    if (customRes && customRes.ok && Array.isArray(customRes.translations) && customRes.translations.length === maskedList.length) {
      return { translations: customRes.translations, model: customRes.model || 'external' };
    }
    throw new Error(customRes?.error || 'external_model_transport_failed');
  }

  const cfg = loadCustomModelsSafe(options);
  const picked = pickLightweightExternalProvider(cfg);
  if (!picked) {
    throw new Error('no_external_model_configured');
  }

  const prompts = buildLlmTranslationPrompts(maskedList, targetLang);
  const timeoutMs = Number(options.externalTimeoutMs) || EXTERNAL_LLM_TIMEOUT_MS;
  const isNativeGemini = picked.protocol === 'gemini' && !isOpenAiCompatBaseUrl(picked.baseUrl);
  let url = '';
  let headers = { 'Content-Type': 'application/json' };
  let body = null;

  if (picked.protocol === 'claude') {
    url = `${picked.baseUrl}/messages`;
    headers['x-api-key'] = picked.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    body = {
      model: picked.modelId,
      max_tokens: 1024,
      temperature: 0,
      system: prompts.systemPrompt,
      messages: [{ role: 'user', content: prompts.userPrompt }]
    };
  } else if (picked.protocol === 'responses') {
    url = `${picked.baseUrl}/responses`;
    headers.Authorization = `Bearer ${picked.apiKey}`;
    body = {
      model: picked.modelId,
      temperature: 0,
      instructions: prompts.systemPrompt,
      input: prompts.userPrompt
    };
  } else if (isNativeGemini) {
    url = buildGeminiGenerateContentUrl(picked.baseUrl, picked.modelId);
    headers['x-goog-api-key'] = picked.apiKey;
    body = {
      systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 1024,
        candidateCount: 1
      }
    };
  } else {
    url = `${picked.baseUrl}/chat/completions`;
    headers.Authorization = `Bearer ${picked.apiKey}`;
    body = {
      model: picked.modelId,
      temperature: 0,
      messages: [
        { role: 'system', content: prompts.systemPrompt },
        { role: 'user', content: prompts.userPrompt }
      ]
    };
  }

  const res = await fetchJsonWithProxy(
    url,
    {
      method: 'POST',
      stage: 'work_steps_external_llm',
      timeoutMs,
      headers,
      body: JSON.stringify(body)
    },
    options.fetch || null,
    options._resolvedProxyConfigOptions || resolveTranslatorProxyConfigOptions(options)
  );
  if (!res || !res.ok || !res.json) {
    throw new Error(`External model HTTP ${res?.status || 0}`);
  }

  let rawText = '';
  if (picked.protocol === 'claude') {
    rawText = Array.isArray(res.json.content)
      ? res.json.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('')
      : '';
  } else if (picked.protocol === 'responses') {
    rawText = typeof res.json.output_text === 'string'
      ? res.json.output_text
      : (Array.isArray(res.json.output)
        ? res.json.output
          .flatMap((o) => Array.isArray(o?.content) ? o.content : [])
          .map((c) => (typeof c?.text === 'string' ? c.text : ''))
          .join('')
        : '');
  } else if (isNativeGemini) {
    const respRoot = res.json.response || res.json;
    const parts = respRoot?.candidates?.[0]?.content?.parts;
    rawText = Array.isArray(parts)
      ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('')
      : '';
  } else {
    rawText = String(res.json?.choices?.[0]?.message?.content || '');
  }

  const arr = parseJsonStringArrayFromLlm(rawText, maskedList.length);
  if (!arr) {
    throw new Error('external_model_invalid_json_array');
  }
  return { translations: arr, model: picked.modelId };
}

function isCloudCodeTranslateAllowed(options = {}) {
  if (typeof options.allowCloudCode === 'boolean') return options.allowCloudCode;
  if (options.accessToken) return true;
  try {
    const collector = require('./meter-collector');
    if (typeof collector?.getPluginSettings === 'function') {
      const saved = collector.getPluginSettings(options.stateDir || options.agDir);
      if (saved?.directBackupAccountQuotaQueryEnabled === true) return true;
    }
  } catch { }
  return false;
}

async function translateViaCloudCodeFlash(maskedList, targetLang, options = {}) {
  if (Date.now() < cloudCodeCooldownUntil && options.ignoreCooldown !== true) {
    throw new Error('cloudcode_cooldown');
  }

  if (typeof options.transportFn === 'function') {
    const customRes = await options.transportFn({
      channel: 'cloudcode',
      maskedTexts: maskedList,
      targetLang
    });
    if (customRes?.httpStatus === 429) {
      cloudCodeCooldownUntil = Date.now() + CLOUDCODE_COOLDOWN_MS;
    }
    if (customRes && customRes.ok && Array.isArray(customRes.translations) && customRes.translations.length === maskedList.length) {
      return { translations: customRes.translations, model: customRes.model || DEFAULT_CLOUDCODE_MODEL };
    }
    throw new Error(customRes?.error || 'cloudcode_transport_failed');
  }

  if (!isCloudCodeTranslateAllowed(options)) {
    throw new Error('cloudcode_disabled');
  }

  let accessToken = options.accessToken || null;
  let refreshToken = '';
  let projectId = options.projectId || '';
  if (!accessToken) {
    const sharedMgr = getSharedAccountsManager(options.managerOpts || {});
    const ov = sharedMgr.getOverviewState?.() || {};
    const store = sharedMgr.loadStore?.() || { accounts: {} };
    const activeEmail = normalizeEmail(ov.activeAccountEmail || store.activeAccountEmail || '');
    const rec = activeEmail ? store.accounts?.[activeEmail] : null;
    if (activeEmail && rec && typeof sharedMgr.ensureFreshTokenForAccount === 'function') {
      try {
        const fresh = await sharedMgr.ensureFreshTokenForAccount(activeEmail);
        accessToken = fresh?.accessToken || null;
      } catch {
        accessToken = rec?.credential?.accessToken || null;
      }
    } else {
      accessToken = rec?.credential?.accessToken || null;
    }
    refreshToken = rec?.credential?.refreshToken || '';
    projectId = projectId || rec?.projectId || '';
    const expiresAt = Number(rec?.credential?.expiresAt || 0);
    if ((!accessToken || (expiresAt > 0 && Date.now() >= expiresAt - 60000)) && refreshToken && typeof refreshOAuthAccessToken === 'function') {
      try {
        const refreshed = await refreshOAuthAccessToken(
          refreshToken,
          options.fetch || null,
          null,
          options._resolvedProxyConfigOptions || resolveTranslatorProxyConfigOptions(options)
        );
        if (refreshed?.accessToken) accessToken = refreshed.accessToken;
      } catch { }
    }
  }
  if (!accessToken) {
    throw new Error('missing_oauth_credential');
  }

  const prompts = buildLlmTranslationPrompts(maskedList, targetLang);
  const model = String(options.cloudCodeModel || DEFAULT_CLOUDCODE_MODEL).trim();
  const ua = `antigravity/2.43.1 ${process.platform === 'win32' ? 'windows' : process.platform}/${process.arch === 'x64' ? 'amd64' : process.arch}`;
  const payload = {
    ...(projectId ? { project: projectId } : {}),
    model,
    request: {
      systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
      tools: [],
      toolConfig: { functionCallingConfig: { mode: 'NONE' } },
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 1024,
        candidateCount: 1
      }
    }
  };

  const baseUrls = options.cloudCodeBaseUrl ? [options.cloudCodeBaseUrl] : [CLOUDCODE_DAILY_URL, CLOUDCODE_PROD_URL];
  let lastErr = null;
  for (const baseUrl of baseUrls) {
    try {
      const res = await fetchJsonWithProxy(
        `${baseUrl}/v1internal:generateContent`,
        {
          method: 'POST',
          stage: 'work_steps_cloudcode',
          timeoutMs: Number(options.cloudCodeTimeoutMs) || CLOUDCODE_TIMEOUT_MS,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'User-Agent': ua,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        },
        options.fetch || null,
        options._resolvedProxyConfigOptions || resolveTranslatorProxyConfigOptions(options)
      );
      if (res?.status === 429) {
        cloudCodeCooldownUntil = Date.now() + CLOUDCODE_COOLDOWN_MS;
        lastErr = new Error('CloudCode HTTP 429');
        break;
      }
      if (res && res.ok && res.json) {
        const respRoot = res.json.response || res.json;
        const candText = respRoot?.candidates?.[0]?.content?.parts
          ?.map((p) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim() || '';
        const arr = parseJsonStringArrayFromLlm(candText, maskedList.length);
        if (arr) {
          return { translations: arr, model };
        }
        lastErr = new Error('cloudcode_invalid_json_array');
      } else {
        lastErr = new Error(`CloudCode HTTP ${res?.status || 0}`);
        if (res?.status === 401 || res?.status === 403 || res?.status === 400) break;
      }
    } catch (e) {
      lastErr = e;
      if (/abort|timeout|timed out/i.test(String(e?.name || '') + ' ' + String(e?.message || ''))) break;
    }
  }
  throw lastErr || new Error('cloudcode_failed');
}

async function translateWorkStepsBatchAsync(payload = {}, options = {}) {
  const rawTexts = Array.isArray(payload?.texts) ? payload.texts : [];
  const targetLang = normalizeTargetLang(payload?.targetLang || options.targetLang);
  const cachePath = resolveDiskCachePath(options);
  ensureDiskCacheLoaded(cachePath);

  const uniqueTexts = [];
  const origAliasesByClipped = new Map();
  const seen = new Set();
  for (const item of rawTexts) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const clipped = clipTextSafely(trimmed, MAX_SINGLE_TEXT_CHARS);
    if (seen.has(clipped)) {
      const existingAliases = origAliasesByClipped.get(clipped);
      existingAliases.add(trimmed);
      if (item !== trimmed) {
        existingAliases.add(item);
      }
      continue;
    }
    if (uniqueTexts.length >= MAX_BATCH_TEXTS) continue;
    seen.add(clipped);
    uniqueTexts.push(clipped);
    const aliases = new Set([clipped, trimmed]);
    if (item !== trimmed) {
      aliases.add(item);
    }
    origAliasesByClipped.set(clipped, aliases);
  }

  const assignTranslatedResult = (targetMap, clippedKey, translatedVal) => {
    targetMap[clippedKey] = translatedVal;
    const aliases = origAliasesByClipped.get(clippedKey);
    if (aliases) {
      for (const alias of aliases) {
        targetMap[alias] = translatedVal;
      }
    }
  };

  if (uniqueTexts.length === 0) {
    return { ok: true, translations: {}, source: 'empty', cacheHits: 0, translatedCount: 0 };
  }

  const translations = {};
  const pending = [];
  let cacheHits = 0;

  for (const orig of uniqueTexts) {
    if (isAlreadyMostlyChinese(orig)) {
      assignTranslatedResult(translations, orig, orig);
      cacheHits++;
      continue;
    }
    const norm = normalizeTextForCache(orig);
    const cacheKey = makeCacheKey(targetLang, norm);
    const hit = l1Get(cacheKey);
    if (typeof hit === 'string' && hit) {
      assignTranslatedResult(translations, orig, hit);
      cacheHits++;
      translatorCacheStats.l1Hits++;
      continue;
    }
    const { maskedText, tokens } = maskTechnicalTokens(orig);
    const templateKey = tokens.length > 0 ? makeCacheKey(targetLang, normalizeTextForCache(maskedText)) : null;
    if (templateKey) {
      const tplHit = templateL1Get(templateKey);
      if (typeof tplHit === 'string' && tplHit) {
        const restoredFromTpl = unmaskTechnicalTokens(tplHit, tokens);
        if (restoredFromTpl) {
          assignTranslatedResult(translations, orig, restoredFromTpl);
          l1Set(cacheKey, restoredFromTpl);
          cacheHits++;
          translatorCacheStats.templateHits++;
          continue;
        }
      }
    }
    const flightKey = templateKey || cacheKey;
    pending.push({ orig, norm, cacheKey, templateKey, flightKey, maskedText, tokens });
  }

  if (pending.length === 0) {
    return {
      ok: true,
      translations,
      source: 'cache',
      cacheHits,
      translatedCount: 0
    };
  }

  const waitingFlights = [];
  const freshItems = [];
  const freshDeferredByKey = new Map();

  for (const item of pending) {
    const existingFlight = inFlightByKey.get(item.flightKey);
    if (existingFlight) {
      translatorCacheStats.singleFlightCoalesced++;
      waitingFlights.push({ item, promise: existingFlight });
      continue;
    }
    if (freshDeferredByKey.has(item.flightKey)) {
      translatorCacheStats.singleFlightCoalesced++;
      waitingFlights.push({ item, promise: freshDeferredByKey.get(item.flightKey).promise });
      continue;
    }
    let resolveFn;
    const promise = new Promise((resolve) => {
      resolveFn = resolve;
    });
    const entry = { promise, resolve: resolveFn };
    freshDeferredByKey.set(item.flightKey, entry);
    inFlightByKey.set(item.flightKey, promise);
    freshItems.push(item);
  }

  let translatedCount = 0;
  let source = 'unavailable';
  let freshSucceeded = false;

  if (freshItems.length > 0) {
    const resolvedProxyConfigOptions = resolveTranslatorProxyConfigOptions(options);
    await ensureTranslatorSystemProxyReadyAsync(options, resolvedProxyConfigOptions);
    syncHostCooldownWithProxySignature(options, resolvedProxyConfigOptions);
    const channelOptions = {
      ...options,
      _resolvedProxyConfigOptions: resolvedProxyConfigOptions
    };
    translatorCacheStats.upstreamRequests++;
    const resolvedByIndex = new Array(freshItems.length).fill(null);
    const partialFallbackByIndex = new Array(freshItems.length).fill(null);
    let unresolvedIndices = freshItems.map((_, idx) => idx);
    let atExhaustedAllGoogleHosts = false;

    const translationChannels = [];
    if (typeof options.transportFn === 'function') {
      translationChannels.push({
        run: async (batchMasked) => {
          const gtxArr = await translateViaGoogleGtx(batchMasked, targetLang, channelOptions);
          return { translations: gtxArr, source: 'gtx' };
        }
      });
    } else {
      const useAtChannel = options.disableAtChannel !== true && !isLegacyQueryOnlyGtxMockFetch(options.fetch);
      if (useAtChannel) {
        translationChannels.push({
          run: async (batchMasked) => {
            try {
              const atArr = await translateViaGoogleAtOnly(batchMasked, targetLang, channelOptions);
              return { translations: atArr, source: 'gtx' };
            } catch (atErr) {
              if (atErr?.code === 'GOOGLE_HOSTS_COOLDOWN' || !hasAnyHealthyGoogleHostAvailable(channelOptions)) {
                atExhaustedAllGoogleHosts = true;
              }
              throw atErr;
            }
          }
        });
      }
      translationChannels.push({
        run: async (batchMasked) => {
          if (useAtChannel && (atExhaustedAllGoogleHosts || !hasAnyHealthyGoogleHostAvailable(channelOptions))) {
            throw new Error('gtx_skipped_after_at_host_cooldown');
          }
          const gtxArr = await translateViaGoogleGtxFallback(batchMasked, targetLang, channelOptions);
          return { translations: gtxArr, source: 'gtx' };
        }
      });
    }
    translationChannels.push({
      run: async (batchMasked) => {
        const extRes = await translateViaExternalModel(batchMasked, targetLang, channelOptions);
        return {
          translations: extRes?.translations,
          source: `external_model:${extRes?.model}`
        };
      }
    });
    translationChannels.push({
      run: async (batchMasked) => {
        const ccRes = await translateViaCloudCodeFlash(batchMasked, targetLang, channelOptions);
        return {
          translations: ccRes?.translations,
          source: `cloudcode:${ccRes?.model}`
        };
      }
    });

    try {
      for (const ch of translationChannels) {
        if (unresolvedIndices.length === 0) break;
        const batchIndices = unresolvedIndices.slice();
        const batchMasked = batchIndices.map((idx) => freshItems[idx].maskedText);
        let chRes = null;
        try {
          chRes = await ch.run(batchMasked);
        } catch {
          continue;
        }
        if (!chRes || !Array.isArray(chRes.translations) || chRes.translations.length !== batchIndices.length) {
          continue;
        }
        const nextUnresolved = [];
        for (let j = 0; j < batchIndices.length; j++) {
          const idx = batchIndices[j];
          const item = freshItems[idx];
          const rawMaskedZh = typeof chRes.translations[j] === 'string' ? chRes.translations[j].trim() : '';
          const anchorInfo = inspectMaskedTokenAnchors(rawMaskedZh, item.tokens);
          if (anchorInfo.dirty) {
            nextUnresolved.push(idx);
            continue;
          }
          const restored = unmaskTechnicalTokens(rawMaskedZh, item.tokens);
          if (!restored || isDirtyCachedTranslationValue(restored)) {
            nextUnresolved.push(idx);
            continue;
          }
          if (!anchorInfo.intact) {
            if (item.tokens.length >= 2 && anchorInfo.preservedCount >= 1) {
              const prevPartial = partialFallbackByIndex[idx];
              if (!prevPartial || anchorInfo.preservedCount > prevPartial.preservedCount) {
                partialFallbackByIndex[idx] = {
                  rawMaskedZh,
                  restored,
                  canCacheTemplate: false,
                  preservedCount: anchorInfo.preservedCount,
                  source: chRes.source
                };
              }
            }
            nextUnresolved.push(idx);
            continue;
          }
          const canCacheTemplate = Boolean(item.templateKey && hasAllTokenAnchors(rawMaskedZh, item.tokens.length));
          resolvedByIndex[idx] = {
            rawMaskedZh,
            restored,
            canCacheTemplate,
            source: chRes.source
          };
        }
        unresolvedIndices = nextUnresolved;
      }

      for (let i = 0; i < freshItems.length; i++) {
        if (!resolvedByIndex[i] && partialFallbackByIndex[i]) {
          resolvedByIndex[i] = partialFallbackByIndex[i];
        }
      }

      const usedSources = [];
      for (let i = 0; i < freshItems.length; i++) {
        const item = freshItems[i];
        const resolved = resolvedByIndex[i];
        const def = freshDeferredByKey.get(item.flightKey);
        if (resolved) {
          freshSucceeded = true;
          if (resolved.source && !usedSources.includes(resolved.source)) {
            usedSources.push(resolved.source);
          }
          if (resolved.canCacheTemplate) {
            templateL1Set(item.templateKey, resolved.rawMaskedZh);
          }
          assignTranslatedResult(translations, item.orig, resolved.restored);
          l1Set(item.cacheKey, resolved.restored);
          translatedCount++;
          if (def) {
            def.resolve({
              ok: true,
              maskedZh: resolved.rawMaskedZh,
              restored: resolved.restored,
              isTemplate: resolved.canCacheTemplate,
              originCacheKey: item.cacheKey,
              source: resolved.source
            });
          }
        } else if (def) {
          def.resolve({
            ok: false,
            maskedZh: '',
            restored: '',
            isTemplate: false,
            originCacheKey: item.cacheKey,
            source: 'unavailable'
          });
        }
      }
      if (usedSources.length > 0) {
        source = usedSources.join('+');
      }
    } finally {
      for (const item of freshItems) {
        const def = freshDeferredByKey.get(item.flightKey);
        if (inFlightByKey.get(item.flightKey) === def?.promise) {
          inFlightByKey.delete(item.flightKey);
        }
      }
    }
  }

  let waitingSucceeded = 0;
  let waitingSource = '';
  if (waitingFlights.length > 0) {
    const settled = await Promise.all(waitingFlights.map((w) => w.promise));
    for (let i = 0; i < waitingFlights.length; i++) {
      const { item } = waitingFlights[i];
      const res = settled[i];
      if (!res || !res.ok) continue;
      let resolvedText = '';
      if (item.tokens.length > 0) {
        if (res.isTemplate && res.maskedZh && isMaskedTranslationAnchorIntact(res.maskedZh, item.tokens)) {
          const candidate = unmaskTechnicalTokens(res.maskedZh, item.tokens);
          if (candidate && !isDirtyCachedTranslationValue(candidate)) {
            resolvedText = candidate;
          }
        } else if (
          res.originCacheKey
          && res.originCacheKey === item.cacheKey
          && res.restored
          && !isDirtyCachedTranslationValue(res.restored)
        ) {
          resolvedText = res.restored;
        }
      } else if (res.restored && isMaskedTranslationAnchorIntact(res.restored, item.tokens) && !isDirtyCachedTranslationValue(res.restored)) {
        resolvedText = res.restored;
      }
      if (resolvedText) {
        assignTranslatedResult(translations, item.orig, resolvedText);
        l1Set(item.cacheKey, resolvedText);
        waitingSucceeded++;
        cacheHits++;
        if (!waitingSource && res.source) waitingSource = res.source;
      }
    }
  }

  if (translatedCount > 0 || waitingSucceeded > 0) {
    scheduleDiskCacheFlush(cachePath, options.diskFlushDebounceMs);
  }

  if (!freshSucceeded && waitingSucceeded === 0) {
    return {
      ok: false,
      translations,
      source: 'unavailable',
      cacheHits,
      translatedCount: 0
    };
  }

  return {
    ok: true,
    translations,
    source: freshSucceeded ? source : (waitingSource || 'single_flight'),
    cacheHits,
    translatedCount
  };
}

module.exports = {
  MAX_BATCH_TEXTS,
  MAX_SINGLE_TEXT_CHARS,
  L1_CACHE_LIMIT,
  TEMPLATE_CACHE_LIMIT,
  L2_CACHE_LIMIT,
  CLOUDCODE_COOLDOWN_MS,
  GOOGLE_TRANSLATE_HOSTS,
  GOOGLE_HOST_COOLDOWN_MS,
  GOOGLE_HOST_TIMEOUT_COOLDOWN_MS,
  GOOGLE_HOST_PROGRESSIVE_COOLDOWN_STEPS_MS,
  AT_MAX_BATCH_ITEMS,
  AT_MAX_ENCODED_BODY_BYTES,
  redactSensitiveSecrets,
  maskTechnicalTokens,
  unmaskTechnicalTokens,
  hasAllTokenAnchors,
  isMaskedTranslationAnchorIntact,
  clipTextSafely,
  isAlreadyMostlyChinese,
  extractAtBatchTranslations,
  buildAtChunks,
  getGoogleTranslateHostCooldownState,
  parseJsonStringArrayFromLlm,
  pickLightweightExternalProvider,
  buildGeminiGenerateContentUrl,
  translateViaExternalModel,
  translateWorkStepsBatchAsync,
  getWorkStepsTranslatorCacheStats,
  clearWorkStepsTranslationCacheForTest
};
