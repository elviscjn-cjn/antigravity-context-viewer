'use strict';

/**
 * 实时工作步骤与思考过程免配置多通道翻译引擎 (meter-step-translator.js)
 *
 * 职责：
 * 1. 敏感凭据脱敏 + 技术实体占位锁定 (ACVTK0X / ACVTK1X)，确保文件名、路径、环境变量、Issue 编号、时间戳、命令行参数与反引号代码 100% 原样保留；
 * 2. L1 内存 LRU (2000 条) + L2 状态目录磁盘缓存 (work-steps-i18n-cache.json, 1500 条, 防抖落盘)；
 * 3. 三通道免 Key 自动回退：
 *    - 通道 A：Google GTX 免 Key 端点 + 本地代理穿透 (fetchJsonWithProxy)，支持 [[ACVSEP]] 微批合并与自动单条并发回退；
 *    - 通道 B：用户已配置的外部模型 (lib/custom-models.js) 极速回退 (优先 flash / mini / deepseek-chat)；
 *    - 通道 C：账号内置 CloudCode Flash 受控轻量回退（带 5 分钟 429 冷却保护）。
 */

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
const MAX_SINGLE_TEXT_CHARS = 600;
const L1_CACHE_LIMIT = 2000;
const TEMPLATE_CACHE_LIMIT = 1000;
const L2_CACHE_LIMIT = 1500;
const L2_FLUSH_DEBOUNCE_MS = 1200;
const GTX_TIMEOUT_MS = 3200;
const EXTERNAL_LLM_TIMEOUT_MS = 5000;
const CLOUDCODE_TIMEOUT_MS = 5000;
const CLOUDCODE_COOLDOWN_MS = 5 * 60 * 1000;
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

function isTestModeActive() {
  return (
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
}

/**
 * 对潜在密钥与认证令牌做前置脱敏，避免翻译请求外泄敏感凭据
 */
function redactSensitiveSecrets(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  return rawText
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(?:ya29\.[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|1\/\/[A-Za-z0-9_-]{16,})\b/g,
      '[REDACTED]'
    );
}

/**
 * 将不可翻译的技术实体锁定为纯大写字母数字紧凑锚点 (ACVTK0X, ACVTK1X, ...)
 * Google GTX 与大模型均会 100% 原样保留此类锚点，不加标点不拆词
 */
function maskTechnicalTokens(rawText) {
  const safeInput = redactSensitiveSecrets(String(rawText || ''));
  const tokens = [];

  const allocateToken = (rawValue) => {
    const idx = tokens.length;
    tokens.push(rawValue);
    return `ACVTK${idx}X`;
  };

  let masked = safeInput;

  // 1. 反引号包裹的内联代码片段
  masked = masked.replace(/`[^`\n]+`/g, (m) => allocateToken(m));

  // 2. URL 与协议路径
  masked = masked.replace(/(?:https?:\/\/|file:\/\/\/)[^\s"'<>)]+/gi, (m) => allocateToken(m));

  // 3. Issue / PR 编号串（需早于相对 POSIX 路径，避免把 #3271/#3836/#3270 当路径拆散）
  masked = masked.replace(/#\d+(?:\/#\d+)*/g, (m) => allocateToken(m));

  // 4. 全大写下划线环境变量/常量（允许末尾通配符 *，如 LARP_*）
  masked = masked.replace(/(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*_[A-Z0-9_*]+(?![A-Za-z0-9_*])/g, (m) => allocateToken(m));

  // 5. Windows 路径
  masked = masked.replace(/[A-Za-z]:\\[^\s,;'"<>()]+/g, (m) => allocateToken(m));

  // 6. POSIX 路径（排除已分配占位符）
  masked = masked.replace(
    /(?<![A-Za-z0-9_./#:-])(?:\.{0,2}\/|~\/)?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+(?![A-Za-z0-9_./-])/g,
    (m) => {
      if (/^ACVTK\d+X$/i.test(m)) return m;
      // 跳过纯数字比例如 4/12 或日期 12/17
      if (/^\d+\/\d+$/.test(m)) return m;
      return allocateToken(m);
    }
  );

  // 7. 带源码/日志/可执行后缀的文件名（如 launcher.log、vodka.exe、app.asar）
  masked = masked.replace(FILE_NAME_RE, (m) => allocateToken(m));

  // 8. 命令行 flag（仅替换 flag 本体，保留前导空白）
  masked = masked.replace(/(^|\s)(--?[A-Za-z0-9][A-Za-z0-9_-]*)(?=\s|$|=|[,;)])/g, (_full, lead, flag) => {
    return `${lead}${allocateToken(flag)}`;
  });

  // 9. 点分/冒号时间戳或版本号数字串（如 21.06.25.02、21:06:25、21:06）
  masked = masked.replace(
    /(?<![A-Za-z0-9_.:])(?:\d{1,4}(?:[:.]\d{2}){2,4}|\d{1,2}:\d{2})(?![A-Za-z0-9_.:])/g,
    (m) => allocateToken(m)
  );

  // 10. 带冒号的脚本/任务命令名（如 build:renderer、test:unit）
  masked = masked.replace(
    /(?<![A-Za-z0-9_:/.-])[a-z][a-z0-9-]*:[a-z0-9:_-]+(?![A-Za-z0-9_:/.-])/g,
    (m) => allocateToken(m)
  );

  // 11. camelCase 代码标识符（小写开头含大写字母，如 syncModalMount、querySelectorAll）
  masked = masked.replace(
    /(?<![A-Za-z0-9_.-])[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*(?![A-Za-z0-9_])/g,
    (m) => allocateToken(m)
  );

  // 12. snake_case 代码标识符（含下划线，如 host_settings_nav、work_steps_gtx）
  masked = masked.replace(
    /(?<![A-Za-z0-9_])[a-z_][a-z0-9]*(?:_[a-z0-9]+)+(?![A-Za-z0-9_])/g,
    (m) => allocateToken(m)
  );

  // 13. 常见 CLI 命令名（紧跟子命令或参数时保留原样，如 npm run / git status / node --test）
  masked = masked.replace(
    /(?<![A-Za-z0-9_./-])(?:npm|npx|pnpm|yarn|git|node|python|python3|pip|cargo|kubectl|docker)(?=\s+[A-Za-z0-9_.:/-]+)/g,
    (m) => allocateToken(m)
  );

  return { maskedText: masked, tokens };
}

/**
 * 将译文中的 ACVTK*X 锚点精确还原为原始技术实体，并温和整理中英文间距
 */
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
  // 温和清理多余空白，保护反引号内空格与原始实体内容
  out = out
    .replace(/\s+([，。、；：！？])/g, '$1')
    .replace(/([（【「『])\s+/g, '$1')
    .replace(/\s+([）】」』])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return out;
}

/**
 * 判断一段文本是否本身已经以中文为主或无需翻译
 */
function isAlreadyMostlyChinese(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  // 先去掉已锁定的技术实体，只按自然语言主体统计英文词数
  const { maskedText } = maskTechnicalTokens(s);
  const naturalOnly = maskedText.replace(/ACVTK\d+X/gi, ' ');
  const cjkCount = (naturalOnly.match(/[\u4e00-\u9fff]/g) || []).length;
  const enWords = (naturalOnly.match(/\b[A-Za-z]{2,}\b/g) || []).length;
  if (enWords < 2) {
    // 仅有 0~1 个英文单词时：若已有中文，或整个文本仅是纯技术符号/单个专有名词，无需走网络翻译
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
    // 测试模式未显式提供隔离 cacheFilePath 时，默认不写入宿主真实状态目录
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

function ensureDiskCacheLoaded(cachePath) {
  if (!cachePath || diskCacheLoadedPath === cachePath) return;
  diskCacheLoadedPath = cachePath;
  try {
    if (!fs.existsSync(cachePath)) return;
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object') {
      const pairs = Object.entries(raw.entries).slice(-L2_CACHE_LIMIT);
      for (const [k, v] of pairs) {
        if (typeof v === 'string' && v) l1Set(k, v);
      }
    }
  } catch { }
}

function scheduleDiskCacheFlush(cachePath) {
  if (!cachePath) return;
  diskCacheDirty = true;
  if (diskCacheFlushTimer) return;
  diskCacheFlushTimer = setTimeout(() => {
    diskCacheFlushTimer = null;
    if (!diskCacheDirty) return;
    diskCacheDirty = false;
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      const entries = {};
      const all = Array.from(l1Cache.entries()).slice(-L2_CACHE_LIMIT);
      for (const [k, v] of all) entries[k] = v;
      const tmpPath = `${cachePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, JSON.stringify({ version: 1, updatedAt: Date.now(), entries }), 'utf8');
      fs.renameSync(tmpPath, cachePath);
    } catch { }
  }, L2_FLUSH_DEBOUNCE_MS);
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
  if (diskCacheFlushTimer) {
    clearTimeout(diskCacheFlushTimer);
    diskCacheFlushTimer = null;
  }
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
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(maskedText)}`;
  const res = await fetchJsonWithProxy(
    url,
    {
      method: 'GET',
      stage: 'work_steps_gtx',
      timeoutMs: Number(options.gtxTimeoutMs) || GTX_TIMEOUT_MS,
      headers: {
        'User-Agent': 'Mozilla/5.0'
      }
    },
    options.fetch || null,
    options.proxyConfigOptions || {}
  );
  if (!res || !res.ok || !Array.isArray(res.json)) {
    const err = new Error(`GTX HTTP ${res?.status || 0}`);
    err.httpStatus = res?.status || 0;
    throw err;
  }
  const translated = extractGtxTranslatedText(res.json);
  if (!translated) {
    throw new Error('GTX empty response');
  }
  return translated;
}

/**
 * 通道 A：Google GTX 免费端点 + 本地代理穿透，支持微批打包与单条并发兜底
 */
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

  // 按编码后 URL 长度 <= 1800 字节分块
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
    // 分隔符变形或被合并时自动退回单条并发（上限 6 并发），保证 100% 不串行错位
    for (let offset = 0; offset < chunk.length; offset += 6) {
      const slice = chunk.slice(offset, offset + 6);
      const resArr = await Promise.all(slice.map((c) => fetchSingleGtx(c.text, targetLang, options)));
      for (let j = 0; j < slice.length; j++) {
        outputs[slice[j].index] = resArr[j];
      }
    }
  };

  // 最多 2 块并行
  for (let c = 0; c < chunks.length; c += 2) {
    const pair = chunks.slice(c, c + 2);
    await Promise.all(pair.map((chunk) => processChunk(chunk)));
  }
  return outputs;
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

/**
 * 通道 B：复用用户已配置的外部模型（如 DeepSeek / OpenAI 兼容 / Claude）单次 JSON 数组直译
 */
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
  } else {
    // OpenAI / DeepSeek chat completions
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
    options.proxyConfigOptions || {}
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

/**
 * 通道 C：账号内置 CloudCode Flash 受控回退（带 5 分钟 429 冷却保护）
 */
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
        const refreshed = await refreshOAuthAccessToken(refreshToken, options.fetch || null, null, options.proxyConfigOptions || {});
        if (refreshed?.accessToken) accessToken = refreshed.accessToken;
      } catch { }
    }
  }
  if (!accessToken) {
    throw new Error('missing_oauth_credential');
  }

  const prompts = buildLlmTranslationPrompts(maskedList, targetLang);
  const model = String(options.cloudCodeModel || DEFAULT_CLOUDCODE_MODEL).trim();
  const ua = `antigravity/2.41.1 ${process.platform === 'win32' ? 'windows' : process.platform}/${process.arch === 'x64' ? 'amd64' : process.arch}`;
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
        options.proxyConfigOptions || {}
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

/**
 * 批量翻译实时工作步骤与思考碎碎念
 * @param {{ texts: string[], targetLang?: 'zh-CN' | 'zh-TW' }} payload
 * @param {object} options
 * @returns {Promise<{ ok: boolean, translations: Record<string, string>, source: string, cacheHits: number, translatedCount: number }>}
 */
async function translateWorkStepsBatchAsync(payload = {}, options = {}) {
  const rawTexts = Array.isArray(payload?.texts) ? payload.texts : [];
  const targetLang = normalizeTargetLang(payload?.targetLang || options.targetLang);
  const cachePath = resolveDiskCachePath(options);
  ensureDiskCacheLoaded(cachePath);

  const uniqueTexts = [];
  const seen = new Set();
  for (const item of rawTexts) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const clipped = trimmed.length > MAX_SINGLE_TEXT_CHARS ? trimmed.slice(0, MAX_SINGLE_TEXT_CHARS) : trimmed;
    if (seen.has(clipped)) continue;
    seen.add(clipped);
    uniqueTexts.push(clipped);
    if (uniqueTexts.length >= MAX_BATCH_TEXTS) break;
  }

  if (uniqueTexts.length === 0) {
    return { ok: true, translations: {}, source: 'empty', cacheHits: 0, translatedCount: 0 };
  }

  const translations = {};
  const pending = [];
  let cacheHits = 0;

  for (const orig of uniqueTexts) {
    if (isAlreadyMostlyChinese(orig)) {
      translations[orig] = orig;
      cacheHits++;
      continue;
    }
    const norm = normalizeTextForCache(orig);
    const cacheKey = makeCacheKey(targetLang, norm);
    const hit = l1Get(cacheKey);
    if (typeof hit === 'string' && hit) {
      translations[orig] = hit;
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
          translations[orig] = restoredFromTpl;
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

  // 并发 Single-Flight Promise 合并：同一会话内对相同原文或相同模板的并发请求共用单次上游翻译调用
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
    // 同批次中如存在相同 flightKey（如两个仅文件名不同的相似短语同批到达），后者也合并等待前者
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
    const maskedList = freshItems.map((p) => p.maskedText);
    let channelResults = null;
    translatorCacheStats.upstreamRequests++;

    try {
      // 通道 A：Google GTX 免 Key 端点 + 本地代理穿透
      try {
        const gtxArr = await translateViaGoogleGtx(maskedList, targetLang, options);
        if (Array.isArray(gtxArr) && gtxArr.length === freshItems.length) {
          channelResults = gtxArr;
          source = 'gtx';
        }
      } catch { }

      // 通道 B：用户已配置的外部模型极速回退
      if (!channelResults) {
        try {
          const extRes = await translateViaExternalModel(maskedList, targetLang, options);
          if (extRes && Array.isArray(extRes.translations) && extRes.translations.length === freshItems.length) {
            channelResults = extRes.translations;
            source = `external_model:${extRes.model}`;
          }
        } catch { }
      }

      // 通道 C：账号内置 CloudCode Flash 受控回退（带 5 分钟 429 冷却）
      if (!channelResults) {
        try {
          const ccRes = await translateViaCloudCodeFlash(maskedList, targetLang, options);
          if (ccRes && Array.isArray(ccRes.translations) && ccRes.translations.length === freshItems.length) {
            channelResults = ccRes.translations;
            source = `cloudcode:${ccRes.model}`;
          }
        } catch { }
      }

      if (channelResults) {
        freshSucceeded = true;
        for (let i = 0; i < freshItems.length; i++) {
          const item = freshItems[i];
          const rawMaskedZh = channelResults[i];
          const restored = unmaskTechnicalTokens(rawMaskedZh, item.tokens);
          const canCacheTemplate = Boolean(item.templateKey && hasAllTokenAnchors(rawMaskedZh, item.tokens.length));
          if (canCacheTemplate) {
            templateL1Set(item.templateKey, rawMaskedZh);
          }
          if (restored) {
            translations[item.orig] = restored;
            l1Set(item.cacheKey, restored);
            translatedCount++;
          }
          const def = freshDeferredByKey.get(item.flightKey);
          if (def) {
            def.resolve({
              ok: Boolean(restored),
              maskedZh: rawMaskedZh,
              restored,
              isTemplate: canCacheTemplate,
              source
            });
          }
        }
      } else {
        for (const item of freshItems) {
          const def = freshDeferredByKey.get(item.flightKey);
          if (def) def.resolve({ ok: false, maskedZh: '', restored: '', isTemplate: false, source: 'unavailable' });
        }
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
      if (item.tokens.length > 0 && res.isTemplate && res.maskedZh) {
        resolvedText = unmaskTechnicalTokens(res.maskedZh, item.tokens);
      } else if (res.restored) {
        resolvedText = res.restored;
      }
      if (resolvedText) {
        translations[item.orig] = resolvedText;
        l1Set(item.cacheKey, resolvedText);
        waitingSucceeded++;
        cacheHits++;
        if (!waitingSource && res.source) waitingSource = res.source;
      }
    }
  }

  if (translatedCount > 0 || waitingSucceeded > 0) {
    scheduleDiskCacheFlush(cachePath);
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
  redactSensitiveSecrets,
  maskTechnicalTokens,
  unmaskTechnicalTokens,
  isAlreadyMostlyChinese,
  parseJsonStringArrayFromLlm,
  translateWorkStepsBatchAsync,
  getWorkStepsTranslatorCacheStats,
  clearWorkStepsTranslationCacheForTest
};
