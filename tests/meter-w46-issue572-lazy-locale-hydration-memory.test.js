'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
const LOCALES_DIR = path.join(RENDERER_DIR, 'locales');
const I18N_PATH = path.join(RENDERER_DIR, 'i18n.js');
const BUILD_RENDERER_PATH = path.join(ROOT, 'scripts', 'build-renderer.js');

const { buildRenderer, packRendererLocaleBundles } = require(BUILD_RENDERER_PATH);
const { PANEL_LANGUAGES, validateAllLocales } = require(path.join(ROOT, 'scripts', 'check-locales.js'));

const LOCALE_INSERT_SLOT = ['/', '* @INSERT_PANEL_LOCALES *', '/ {}'].join('');

const EXPECTED_LITE_MODE_SPECS = Object.freeze({
  'ns.liteMode.title': Object.freeze({
    'zh-CN': '轻量省内存模式（关闭动效）',
    'zh-TW': '輕量省記憶體模式（關閉動效）',
    en: 'Lite Low-Memory Mode (Disable Motion & Blur)'
  }),
  'ns.liteMode.desc': Object.freeze({
    'zh-CN': '一键停用动态光学背景、输入框流光、打字粒子光束与全局毛玻璃合成层，并收紧后台快照缓存，显著降低 16GB 及核显设备内存占用与界面切换掉帧',
    'zh-TW': '一鍵停用動態光學背景、輸入框流光、打字粒子光束與全域毛玻璃合成層，並收緊背景快照快取，顯著降低 16GB 及內顯裝置記憶體佔用與介面切換掉幀',
    en: 'Turn off dynamic optical background, composer glow, typing particle beams and backdrop blur layers while tightening snapshot caches to lower RAM usage and eliminate view-switch frame drops'
  }),
  'ns.liteMode.badge': Object.freeze({
    'zh-CN': '省内存 · 稳帧',
    'zh-TW': '省記憶體 · 穩幀',
    en: 'Low RAM · Smooth FPS'
  }),
  'ns.liteMode.activeHint': Object.freeze({
    'zh-CN': '轻量省内存模式已启用：高开销画布动效与毛玻璃合成层已休眠释放',
    'zh-TW': '輕量省記憶體模式已啟用：高開銷畫布動效與毛玻璃合成層已休眠釋放',
    en: 'Lite low-memory mode active: canvas effects and backdrop blur layers are suspended'
  }),
  'ns.liteMode.pausedByLite': Object.freeze({
    'zh-CN': '已由轻量省内存模式暂停（关闭轻量模式后自动恢复原有偏好）',
    'zh-TW': '已由輕量省記憶體模式暫停（關閉輕量模式後自動恢復原有偏好）',
    en: 'Paused by Lite Low-Memory Mode (restores your saved preference when turned off)'
  }),
  'ns.liteMode.toastOn': Object.freeze({
    'zh-CN': '已开启轻量省内存模式：动效与毛玻璃层已释放',
    'zh-TW': '已開啟輕量省記憶體模式：動效與毛玻璃層已釋放',
    en: 'Lite Low-Memory Mode enabled: motion effects and blur layers released'
  }),
  'ns.liteMode.toastOff': Object.freeze({
    'zh-CN': '已关闭轻量省内存模式：已恢复常规视觉效果',
    'zh-TW': '已關閉輕量省記憶體模式：已恢復常規視覺效果',
    en: 'Lite Low-Memory Mode disabled: standard visual effects restored'
  }),
  'ns.cat.performance.liteKeywords': Object.freeze({
    'zh-CN': '轻量模式 省内存 低内存 卡顿 掉帧 关闭动效 精简版 毛玻璃 核显',
    'zh-TW': '輕量模式 省記憶體 低記憶體 卡頓 掉幀 關閉動效 精簡版 毛玻璃 內顯',
    en: 'lite mode low memory ram lag stutter frame drop disable animation motion blur integrated gpu'
  })
});

const LITE_MODE_KEYS = Object.freeze(Object.keys(EXPECTED_LITE_MODE_SPECS));

const NON_LATIN_SCRIPT_PATTERNS = Object.freeze({
  ja: /[\u3040-\u30ff\u4e00-\u9fff]/,
  ko: /[\uac00-\ud7af\u1100-\u11ff]/,
  ru: /[\u0400-\u04ff]/,
  uk: /[\u0400-\u04ff]/,
  ar: /[\u0600-\u06ff]/,
  hi: /[\u0900-\u097f]/,
  th: /[\u0e00-\u0e7f]/,
  bn: /[\u0980-\u09ff]/,
  kk: /[\u0400-\u04ff]/,
  si: /[\u0d80-\u0dff]/
});

const ZH_TW_FORBIDDEN_SIMPLIFIED_RE = /[轻内关动学输与层缓显核设界换帧稳启销画释暂复开规视顿简键态并紧备占]/;

let cachedDiskBundles = null;
function loadDiskLocaleBundles() {
  if (cachedDiskBundles) return cachedDiskBundles;
  const out = {};
  const files = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    const code = file.slice(0, -5);
    out[code] = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, file), 'utf8'));
  }
  cachedDiskBundles = out;
  return out;
}

function createI18nVmHarness({ mode = 'packed', customInsertJson = null, sandboxPredefinedBundles = null, initialGlobalIdeLocales = null } = {}) {
  const i18nSrc = fs.readFileSync(I18N_PATH, 'utf8');
  const bundles = loadDiskLocaleBundles();
  let executableCode = i18nSrc;
  if (customInsertJson !== null) {
    executableCode = i18nSrc.replace(LOCALE_INSERT_SLOT, () => customInsertJson);
  } else if (mode === 'packed') {
    const packed = packRendererLocaleBundles(bundles);
    executableCode = i18nSrc.replace(LOCALE_INSERT_SLOT, () => JSON.stringify(packed));
  } else if (mode === 'legacy') {
    executableCode = i18nSrc.replace(LOCALE_INSERT_SLOT, () => JSON.stringify(bundles));
  } else if (mode === 'raw-unreplaced') {
    executableCode = i18nSrc;
  }

  const sandbox = {
    console,
    Intl,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakRef,
    RegExp,
    String,
    Number,
    Boolean,
    Symbol,
    Proxy,
    Reflect,
    Error,
    TypeError,
    encodeURIComponent,
    decodeURIComponent
  };
  if (sandboxPredefinedBundles) {
    sandbox.PANEL_LOCALE_BUNDLES = sandboxPredefinedBundles;
  }
  if (initialGlobalIdeLocales) {
    sandbox.__AG_IDE_PANEL_LOCALES__ = initialGlobalIdeLocales;
  }
  const ctx = vm.createContext(sandbox);
  ctx.globalThis = ctx;
  ctx.window = ctx;
  ctx.self = ctx;

  vm.runInContext(
    `${executableCode}\n` +
    `globalThis.__W46_TEST_API__ = {\n` +
    `  PANEL_LANGUAGES,\n` +
    `  PANEL_I18N,\n` +
    `  PANEL_LOCALE_BUNDLES,\n` +
    `  _BUILTIN_PANEL_LOCALE_BUNDLES,\n` +
    `  PANEL_LOCALIZED_DICT_CACHE,\n` +
    `  MAX_HYDRATED_EXTENSION_LOCALES,\n` +
    `  getLocaleHydrationStats,\n` +
    `  evictHydratedLocales,\n` +
    `  lookupLocaleBundleValue,\n` +
    `  localizeDictForLang,\n` +
    `  translateUiPhrase,\n` +
    `  translateBackendText,\n` +
    `  isolateRtlNumericSegments,\n` +
    `  formatUsdMetricDisplay,\n` +
    `  normalizePanelLanguage,\n` +
    `  t,\n` +
    `  tForLang,\n` +
    `  getLang: () => currentPanelLanguage,\n` +
    `  setLang: (code) => { currentPanelLanguage = normalizePanelLanguage(code); return currentPanelLanguage; }\n` +
    `};`,
    ctx,
    { filename: 'src/renderer/i18n.js' }
  );

  return { ctx, api: ctx.__W46_TEST_API__ };
}

function scanOrdinaryJsComments(code, { allowBuildAnchors = false } = {}) {
  const hits = [];
  const len = code.length;
  const lineAnchorRe = /^\/\/\s*@(?:INSERT_|ag-ide-exclude-)/;
  const blockAnchorRe = /^\/\*\s*@(?:INSERT_|ag-ide-exclude-)/;
  const regexPrevKeywords = new Set([
    'return', 'case', 'throw', 'else', 'do', 'in', 'instanceof',
    'typeof', 'void', 'delete', 'new', 'of', 'await', 'yield', 'export', 'default'
  ]);
  const parenRegexKeywords = new Set(['if', 'while', 'for', 'with']);

  let i = 0;
  let line = 1;
  let lastTokType = 'punct';
  let lastTokVal = '';
  let lastParenAllowsRegex = false;
  const parenStack = [];
  const tplStack = [];

  const stepNewline = (ch, nextCh) => {
    if (ch === '\r') {
      line += 1;
      return nextCh === '\n' ? 2 : 1;
    }
    if (ch === '\n') {
      line += 1;
      return 1;
    }
    return 0;
  };

  while (i < len) {
    if (tplStack.length > 0 && tplStack[tplStack.length - 1] === 0) {
      while (i < len) {
        const c = code[i];
        if (c === '\\') {
          const nl = stepNewline(code[i + 1], code[i + 2]);
          i += nl > 0 ? (1 + nl) : 2;
          continue;
        }
        if (c === '`') {
          tplStack.pop();
          i += 1;
          lastTokType = 'val';
          lastTokVal = '`';
          break;
        }
        if (c === '$' && code[i + 1] === '{') {
          tplStack[tplStack.length - 1] = 1;
          i += 2;
          lastTokType = 'punct';
          lastTokVal = '${';
          break;
        }
        const nl = stepNewline(c, code[i + 1]);
        if (nl > 0) {
          i += nl;
          continue;
        }
        i += 1;
      }
      continue;
    }

    const ch = code[i];
    const nl = stepNewline(ch, code[i + 1]);
    if (nl > 0) {
      i += nl;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') {
          const escNl = stepNewline(code[i + 1], code[i + 2]);
          i += escNl > 0 ? (1 + escNl) : 2;
          continue;
        }
        if (code[i] === quote) {
          i += 1;
          break;
        }
        const strNl = stepNewline(code[i], code[i + 1]);
        if (strNl > 0) {
          i += strNl;
          continue;
        }
        i += 1;
      }
      lastTokType = 'val';
      lastTokVal = quote;
      continue;
    }

    if (ch === '`') {
      tplStack.push(0);
      i += 1;
      continue;
    }

    if (ch === '{' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] += 1;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '{';
      continue;
    }

    if (ch === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] > 0) {
      tplStack[tplStack.length - 1] -= 1;
      i += 1;
      if (tplStack[tplStack.length - 1] > 0) {
        lastTokType = 'punct';
        lastTokVal = '}';
      }
      continue;
    }

    if (ch === '(') {
      const allowsRegex = lastTokType === 'kw' && parenRegexKeywords.has(lastTokVal);
      parenStack.push(allowsRegex);
      i += 1;
      lastTokType = 'punct';
      lastTokVal = '(';
      continue;
    }

    if (ch === ')') {
      lastParenAllowsRegex = parenStack.length > 0 ? parenStack.pop() : false;
      i += 1;
      lastTokType = 'punct';
      lastTokVal = ')';
      continue;
    }

    if (ch === '/' && code[i + 1] === '/') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && code[i] !== '\n' && code[i] !== '\r') i += 1;
      const raw = code.slice(start, i).trim();
      if (!(allowBuildAnchors && lineAnchorRe.test(raw))) {
        hits.push({ line: cLine, kind: 'line-comment', preview: raw.slice(0, 90) });
      }
      continue;
    }

    if (ch === '/' && code[i + 1] === '*') {
      const cLine = line;
      const start = i;
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        const blkNl = stepNewline(code[i], code[i + 1]);
        if (blkNl > 0) {
          i += blkNl;
          continue;
        }
        i += 1;
      }
      const endPos = Math.min(len, i + 2);
      const raw = code.slice(start, endPos).trim();
      if (!(allowBuildAnchors && blockAnchorRe.test(raw))) {
        hits.push({ line: cLine, kind: 'block-comment', preview: raw.slice(0, 90) });
      }
      i = endPos;
      continue;
    }

    if (ch === '/') {
      const canRegex = lastTokType === 'punct'
        ? (lastTokVal === ')' ? lastParenAllowsRegex : (lastTokVal !== ']' && lastTokVal !== '++' && lastTokVal !== '--'))
        : (lastTokType === 'kw' && regexPrevKeywords.has(lastTokVal));
      if (canRegex) {
        let j = i + 1;
        let inClass = false;
        let matchedRegex = false;
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\') {
            j += 2;
            continue;
          }
          if (code[j] === '[') {
            inClass = true;
            j += 1;
            continue;
          }
          if (code[j] === ']') {
            inClass = false;
            j += 1;
            continue;
          }
          if (code[j] === '/' && !inClass) {
            j += 1;
            while (j < len && /[a-z]/i.test(code[j])) j += 1;
            matchedRegex = true;
            break;
          }
          j += 1;
        }
        if (matchedRegex) {
          i = j;
          lastTokType = 'val';
          lastTokVal = '/re/';
          continue;
        }
      }
    }

    if (/[A-Za-z_$]/.test(ch) || ch.charCodeAt(0) >= 128) {
      const start = i;
      i += 1;
      while (i < len && (/[A-Za-z0-9_$]/.test(code[i]) || code.charCodeAt(i) >= 128)) i += 1;
      const word = code.slice(start, i);
      const isProp = lastTokType === 'punct' && (lastTokVal === '.' || lastTokVal === '?.');
      if (!isProp && (regexPrevKeywords.has(word) || parenRegexKeywords.has(word))) {
        lastTokType = 'kw';
      } else {
        lastTokType = 'val';
      }
      lastTokVal = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9A-Za-z_.]/.test(code[i])) i += 1;
      lastTokType = 'val';
      lastTokVal = 'num';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-') || (ch === '?' && code[i + 1] === '.')) {
      lastTokType = 'punct';
      lastTokVal = code.slice(i, i + 2);
      i += 2;
      continue;
    }

    lastTokType = 'punct';
    lastTokVal = ch;
    i += 1;
  }

  return hits;
}

function normalizeCrossRealm(val) {
  return JSON.parse(JSON.stringify(val));
}

function resolveIsolatedTempRoot() {
  const candidates = [
    process.env.TEMP,
    process.env.TMP,
    os.tmpdir()
  ].filter(Boolean);
  const base = candidates[0];
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, 'acv-w46-locale-mem-'));
}

test('W46-1.1 轻量省内存模式 8 个预注册词条在全部 32 语种下精确对齐、非空、非英文占位且 zh-TW 零简体残字', () => {
  const { api } = createI18nVmHarness({ mode: 'packed' });
  const bundles = loadDiskLocaleBundles();
  assert.equal(api.PANEL_LANGUAGES.length, 32);

  for (const key of LITE_MODE_KEYS) {
    const expected = EXPECTED_LITE_MODE_SPECS[key];
    const entry = api.PANEL_I18N[key];
    assert.ok(entry, `PANEL_I18N 必须包含键 ${key}`);
    assert.equal(entry['zh-CN'], expected['zh-CN'], `${key} zh-CN 必须与规格逐字一致`);
    assert.equal(entry['zh-TW'], expected['zh-TW'], `${key} zh-TW 必须与规格逐字一致`);
    assert.equal(entry.en, expected.en, `${key} en 必须与规格逐字一致`);
    assert.equal(
      ZH_TW_FORBIDDEN_SIMPLIFIED_RE.test(entry['zh-TW']),
      false,
      `${key} zh-TW 不得残留简体字: ${entry['zh-TW']}`
    );
  }

  for (const langInfo of PANEL_LANGUAGES) {
    const code = langInfo.code;
    for (const key of LITE_MODE_KEYS) {
      const enVal = EXPECTED_LITE_MODE_SPECS[key].en;
      const val = api.tForLang(code, key);
      assert.equal(typeof val, 'string', `[${code}] ${key} 必须返回字符串`);
      assert.ok(val.trim().length > 0, `[${code}] ${key} 不得为空`);
      assert.notEqual(val, key, `[${code}] ${key} 不得回退为原始键名`);

      if (code !== 'en') {
        assert.notEqual(
          val.trim().toLowerCase(),
          enVal.trim().toLowerCase(),
          `[${code}] ${key} 不得硬塞英文占位: ${val}`
        );
      }

      if (code !== 'zh-CN' && code !== 'zh-TW' && code !== 'en') {
        assert.ok(
          Object.prototype.hasOwnProperty.call(bundles[code], key),
          `locales/${code}.json 必须持久化包含键 ${key}`
        );
        const rawInBundle = bundles[code][key];
        assert.ok(typeof rawInBundle === 'string' && rawInBundle.trim().length > 0);
      }

      const scriptRe = NON_LATIN_SCRIPT_PATTERNS[code];
      if (scriptRe) {
        assert.equal(
          scriptRe.test(val),
          true,
          `[${code}] ${key} 必须包含母语文字脚本字符: ${val}`
        );
      }
    }
  }

  const localeReport = validateAllLocales();
  assert.equal(localeReport.ok, true, 'validateAllLocales 32 语种完整性校验必须全绿');
});

test('W46-1.2 Packed Lazy Hydration 模式下默认三语 (zh-CN / zh-TW / en) 与 Object.keys / hasOwnProperty 全程 0 次扩展包 JSON.parse', () => {
  const { ctx, api } = createI18nVmHarness({ mode: 'packed' });
  const bundles = loadDiskLocaleBundles();
  const expectedExtraCodes = Object.keys(bundles).sort();

  assert.equal(typeof ctx.__AG_GET_LOCALE_HYDRATION_STATS__, 'function');
  assert.equal(typeof ctx.__AG_EVICT_HYDRATED_LOCALES__, 'function');

  const initStats = normalizeCrossRealm(api.getLocaleHydrationStats());
  assert.deepEqual(initStats, {
    packedMode: true,
    totalPackedLocales: 29,
    hydratedLocales: [],
    hydratedCount: 0,
    parseCount: 0,
    keysParsed: false
  });

  const triDict = {
    'zh-CN': { heading: '性能面板', nested: { tip: '流畅优先' } },
    'zh-TW': { heading: '效能面板', nested: { tip: '流暢優先' } },
    en: { heading: 'Performance Panel', nested: { tip: 'Smoothness First' } }
  };

  for (const baseLang of ['zh-CN', 'zh-TW', 'en']) {
    api.setLang(baseLang);
    assert.equal(api.t('ns.liteMode.title'), EXPECTED_LITE_MODE_SPECS['ns.liteMode.title'][baseLang]);
    assert.equal(api.t('ns.liteMode.badge'), EXPECTED_LITE_MODE_SPECS['ns.liteMode.badge'][baseLang]);
    assert.equal(api.t('unknown.nonexistent.key'), 'unknown.nonexistent.key');
    assert.equal(api.localizeDictForLang(baseLang, triDict, 'perfDemo').heading, triDict[baseLang].heading);
    assert.equal(api.translateUiPhrase(baseLang, '简', '繁', 'En'), baseLang === 'zh-CN' ? '简' : (baseLang === 'zh-TW' ? '繁' : 'En'));
    const backendOut = api.translateBackendText('未知模型', baseLang);
    assert.ok(typeof backendOut === 'string' && backendOut.length > 0);
  }

  const proxyKeys = Object.keys(api.PANEL_LOCALE_BUNDLES).sort();
  assert.deepEqual(proxyKeys, expectedExtraCodes, 'Object.keys(PANEL_LOCALE_BUNDLES) 必须完整返回 29 个扩展语种代码');
  assert.deepEqual(Reflect.ownKeys(api.PANEL_LOCALE_BUNDLES).sort(), expectedExtraCodes);
  for (const code of expectedExtraCodes) {
    assert.equal(Object.prototype.hasOwnProperty.call(api.PANEL_LOCALE_BUNDLES, code), true);
    assert.equal(code in api.PANEL_LOCALE_BUNDLES, true);
    const desc = Object.getOwnPropertyDescriptor(api.PANEL_LOCALE_BUNDLES, code);
    assert.ok(desc && desc.enumerable === true && desc.configurable === true);
  }
  assert.equal(Object.prototype.hasOwnProperty.call(api.PANEL_LOCALE_BUNDLES, 'zh-CN'), false);

  const afterTriStats = ctx.__AG_GET_LOCALE_HYDRATION_STATS__();
  assert.equal(afterTriStats.hydratedCount, 0, '默认三语与键枚举操作后 hydratedCount 必须严格 === 0');
  assert.equal(afterTriStats.parseCount, 0, '默认三语与键枚举操作后 parseCount 必须严格 === 0');
  assert.equal(afterTriStats.keysParsed, false, '默认三语与键枚举操作后共享键表不得提前解析');
});

test('W46-1.3 按需单语种懒解压、__phrases__ 短语命中、ar RTL 数字隔离与有界 LRU (<= 2) 驱逐及派生缓存同步清理', () => {
  const { ctx, api } = createI18nVmHarness({ mode: 'packed' });
  const bundles = loadDiskLocaleBundles();
  assert.equal(api.MAX_HYDRATED_EXTENSION_LOCALES, 2);

  const jaLiteTitle = api.PANEL_LOCALE_BUNDLES.ja['ns.liteMode.title'];
  assert.equal(jaLiteTitle, bundles.ja['ns.liteMode.title']);
  assert.equal(Object.prototype.hasOwnProperty.call(api.PANEL_LOCALE_BUNDLES.ja, 'quota.board.geminiSub'), true);
  assert.equal(api.PANEL_LOCALE_BUNDLES.ja['quota.board.geminiSub'], '');

  let stats = normalizeCrossRealm(api.getLocaleHydrationStats());
  assert.equal(stats.hydratedCount, 1);
  assert.deepEqual(stats.hydratedLocales, ['ja']);
  assert.equal(stats.parseCount, 1);
  assert.equal(stats.keysParsed, true);

  api.setLang('ja');
  assert.equal(api.t('ns.liteMode.toastOn'), bundles.ja['ns.liteMode.toastOn']);
  assert.equal(api.translateUiPhrase('ja', '系统提示', '系統提示', 'System prompt'), bundles.ja.__phrases__['System prompt']);
  const triSubDict = {
    'zh-CN': { title: '系统提示' },
    'zh-TW': { title: '系統提示' },
    en: { title: 'System prompt' }
  };
  const jaDictOut = api.localizeDictForLang('ja', triSubDict, 'w46LruNs');
  assert.equal(jaDictOut.title, bundles.ja.__phrases__['System prompt']);
  assert.equal(api.PANEL_LOCALIZED_DICT_CACHE.has('ja::w46LruNs'), true);
  assert.equal(api.getLocaleHydrationStats().parseCount, 1, '重复读取已驻留语种不得重复触发 JSON.parse');

  api.setLang('ar');
  const arDesc = api.t('ns.liteMode.desc');
  assert.ok(/[\u0600-\u06ff]/.test(arDesc), 'ar 译文必须包含阿拉伯字符');
  const arIsolatedWarn = api.t('usageBilling.low');
  assert.ok(arIsolatedWarn.includes('\u206615%\u2069'), `ar 百分比数值必须被双向隔离符包裹: ${arIsolatedWarn}`);
  const arUsd = api.formatUsdMetricDisplay(19.99, { lang: 'ar' });
  assert.ok(arUsd.includes('\u2066') && arUsd.includes('$19.99') && arUsd.includes('\u2069'), `ar 金额必须被双向隔离符包裹: ${arUsd}`);
  const fsiCount = (arIsolatedWarn.match(/\u2066/g) || []).length;
  const pdiCount = (arIsolatedWarn.match(/\u2069/g) || []).length;
  assert.equal(fsiCount, pdiCount, 'ar RTL FSI/PDI 双向隔离符必须严格成对');
  const arPhrase = api.translateUiPhrase('ar', '系统提示', '系統提示', 'System prompt');
  assert.equal(arPhrase, bundles.ar.__phrases__['System prompt']);
  api.localizeDictForLang('ar', triSubDict, 'w46LruNs');

  stats = normalizeCrossRealm(api.getLocaleHydrationStats());
  assert.equal(stats.hydratedCount, 2);
  assert.deepEqual(stats.hydratedLocales, ['ja', 'ar']);
  assert.equal(stats.parseCount, 2);

  api.setLang('ru');
  assert.equal(api.t('ns.liteMode.title'), bundles.ru['ns.liteMode.title']);
  assert.equal(api.translateUiPhrase('ru', '缓存', '快取', 'Cache'), bundles.ru.__phrases__.Cache);
  api.localizeDictForLang('ru', triSubDict, 'w46LruNs');

  stats = normalizeCrossRealm(api.getLocaleHydrationStats());
  assert.ok(stats.hydratedCount <= 2, 'LRU 驻留扩展语种数必须 <= 2');
  assert.equal(stats.hydratedCount, 2);
  assert.deepEqual(stats.hydratedLocales, ['ar', 'ru'], '解压第 3 个语种 ru 时必须自动驱逐最久未使用的 ja');
  assert.equal(stats.parseCount, 3);
  assert.equal(api.PANEL_LOCALIZED_DICT_CACHE.has('ja::w46LruNs'), false, '被 LRU 驱逐语种的 PANEL_LOCALIZED_DICT_CACHE 条目必须同步清理');
  assert.equal(api.PANEL_LOCALIZED_DICT_CACHE.has('ar::w46LruNs'), true);
  assert.equal(api.PANEL_LOCALIZED_DICT_CACHE.has('ru::w46LruNs'), true);

  api.setLang('ko');
  assert.equal(api.t('ns.liteMode.title'), bundles.ko['ns.liteMode.title']);
  assert.equal(api.translateUiPhrase('ko', '子代理', '子代理', 'Subagents'), bundles.ko.__phrases__.Subagents);

  stats = normalizeCrossRealm(api.getLocaleHydrationStats());
  assert.equal(stats.hydratedCount, 2);
  assert.deepEqual(stats.hydratedLocales, ['ru', 'ko'], '解压第 4 个语种 ko 时必须自动驱逐 ar');
  assert.equal(stats.parseCount, 4);
  assert.equal(api.PANEL_LOCALIZED_DICT_CACHE.has('ar::w46LruNs'), false);

  const evictKeepCur = normalizeCrossRealm(ctx.__AG_EVICT_HYDRATED_LOCALES__({ keepCurrent: true }));
  assert.deepEqual(evictKeepCur.evictedLocales, ['ru']);
  assert.deepEqual(evictKeepCur.hydratedLocales, ['ko']);
  assert.equal(api.getLocaleHydrationStats().hydratedCount, 1);

  const evictAll = normalizeCrossRealm(ctx.__AG_EVICT_HYDRATED_LOCALES__({ keepCurrent: false }));
  assert.deepEqual(evictAll.evictedLocales, ['ko']);
  assert.equal(evictAll.hydratedCount, 0);
  assert.equal(api.getLocaleHydrationStats().hydratedCount, 0);
});

test('W46-1.4 Packed 打包数据全量 29 语种无损往返还原、Proxy 覆盖/删除、__AG_IDE_PANEL_LOCALES__ 热合并与传统注入模式 100% 兼容', () => {
  const bundles = loadDiskLocaleBundles();
  const packed = packRendererLocaleBundles(bundles);
  assert.equal(packed.__agPackedLocalesV1__, 1);
  assert.equal(typeof packed.keysJson, 'string');
  assert.deepEqual(packRendererLocaleBundles({}), {});
  assert.deepEqual(packRendererLocaleBundles(null), {});

  const { ctx, api } = createI18nVmHarness({ mode: 'packed' });
  for (const code of ['ja', 'de', 'tr', 'vi', 'ar', 'si']) {
    const hydrated = normalizeCrossRealm(api.PANEL_LOCALE_BUNDLES[code]);
    assert.deepEqual(hydrated, bundles[code], `Packed 懒解压还原的 ${code} 对象必须与原始 JSON 100% 深度一致`);
  }

  ctx.__AG_EVICT_HYDRATED_LOCALES__({ keepCurrent: false });
  const parseBeforeCustom = api.getLocaleHydrationStats().parseCount;
  api.PANEL_LOCALE_BUNDLES.fr = { 'ns.liteMode.title': 'Mode Léger Personnalisé' };
  assert.equal(api.tForLang('fr', 'ns.liteMode.title'), 'Mode Léger Personnalisé');
  assert.equal(api.getLocaleHydrationStats().parseCount, parseBeforeCustom, '外部直接赋值覆盖语种不得触发内置 payload JSON.parse');

  delete api.PANEL_LOCALE_BUNDLES.fr;
  assert.equal('fr' in api.PANEL_LOCALE_BUNDLES, false);
  assert.equal(api.PANEL_LOCALE_BUNDLES.fr, undefined);

  ctx.__AG_IDE_PANEL_LOCALES__ = {
    ja: {
      'ns.liteMode.title': '軽量モード カスタム v1'
    }
  };
  assert.equal(api.tForLang('ja', 'ns.liteMode.title'), '軽量モード カスタム v1');
  assert.equal(api.tForLang('ja', 'ns.liteMode.badge'), bundles.ja['ns.liteMode.badge'], '__AG_IDE_PANEL_LOCALES__ 局部覆盖必须保留内置其余键');

  ctx.__AG_IDE_PANEL_LOCALES__.ja['ns.liteMode.title'] = '軽量モード カスタム v2';
  assert.equal(api.tForLang('ja', 'ns.liteMode.title'), '軽量モード カスタム v2');

  ctx.__AG_IDE_PANEL_LOCALES__ = null;
  assert.equal(api.tForLang('ja', 'ns.liteMode.title'), bundles.ja['ns.liteMode.title'], '清空 __AG_IDE_PANEL_LOCALES__ 后必须自动恢复内置懒解压词条');

  const legacyHarness = createI18nVmHarness({ mode: 'legacy' });
  assert.equal(legacyHarness.api.getLocaleHydrationStats().packedMode, false);
  assert.equal(legacyHarness.api.tForLang('de', 'ns.liteMode.title'), bundles.de['ns.liteMode.title']);
  assert.equal(legacyHarness.api.tForLang('nb-NO', 'ns.liteMode.badge'), bundles['nb-NO']['ns.liteMode.badge']);

  const sandboxPredefinedHarness = createI18nVmHarness({
    mode: 'raw-unreplaced',
    sandboxPredefinedBundles: {
      ko: { 'ns.liteMode.title': '사전 주입 경량 모드' }
    }
  });
  assert.equal(sandboxPredefinedHarness.api.getLocaleHydrationStats().packedMode, false);
  assert.equal(sandboxPredefinedHarness.api.tForLang('ko', 'ns.liteMode.title'), '사전 주입 경량 모드');
});

test('W46-1.5 真实打包体积与独立 Node 子进程 (--expose-gc) V8 常驻 heapUsed 基准实测：源码缩减 >= 5MB 且常驻堆降低 >= 40%', () => {
  const tmpDir = resolveIsolatedTempRoot();
  try {
    const i18nSrc = fs.readFileSync(I18N_PATH, 'utf8');
    const bundles = loadDiskLocaleBundles();
    const packedObj = packRendererLocaleBundles(bundles);

    const legacyI18nCode = i18nSrc.replace(LOCALE_INSERT_SLOT, () => JSON.stringify(bundles));
    const packedI18nCode = i18nSrc.replace(LOCALE_INSERT_SLOT, () => JSON.stringify(packedObj));

    const legacyBytes = Buffer.byteLength(legacyI18nCode, 'utf8');
    const packedBytes = Buffer.byteLength(packedI18nCode, 'utf8');
    const savedBytes = legacyBytes - packedBytes;
    const minRequiredSavedBytes = 5 * 1024 * 1024;

    assert.ok(
      savedBytes >= minRequiredSavedBytes,
      `新版打包后 i18n.js 字节数必须比旧版缩减 >= 5MB (${minRequiredSavedBytes} B)，实际缩减 ${savedBytes} B (${(savedBytes / 1048576).toFixed(2)} MB)`
    );

    const desktopOutPath = path.join(tmpDir, 'meter-renderer-desktop.js');
    const ideOutPath = path.join(tmpDir, 'meter-renderer-ide.js');
    const desktopBuild = buildRenderer({ targetFile: desktopOutPath });
    const ideBuild = buildRenderer({ target: 'ide', targetFile: ideOutPath });
    const desktopBuiltSrc = fs.readFileSync(desktopOutPath, 'utf8');
    const ideBuiltSrc = fs.readFileSync(ideOutPath, 'utf8');
    assert.ok(desktopBuild.bytes > 0 && desktopBuiltSrc.includes('"__agPackedLocalesV1__":1'));
    assert.ok(ideBuild.bytes > 0 && !ideBuiltSrc.includes('"__agPackedLocalesV1__":1'));

    const legacyScriptPath = path.join(tmpDir, 'legacy-i18n-bundle.js');
    const packedScriptPath = path.join(tmpDir, 'packed-i18n-bundle.js');
    const probeRunnerPath = path.join(tmpDir, 'measure-v8-heap.cjs');
    fs.writeFileSync(legacyScriptPath, legacyI18nCode, 'utf8');
    fs.writeFileSync(packedScriptPath, packedI18nCode, 'utf8');

    const probeRunnerSource = [
      '"use strict";',
      'const fs = require("node:fs");',
      'const vm = require("node:vm");',
      'const targetFile = process.argv[2];',
      'global.gc();',
      'global.gc();',
      'const baseHeap = process.memoryUsage().heapUsed;',
      'const ctx = vm.createContext({',
      '  console, Intl, URL, URLSearchParams, Date, Math, JSON, Object, Array,',
      '  Map, Set, WeakMap, WeakRef, RegExp, String, Number, Boolean, Symbol, Proxy, Reflect,',
      '  Error, TypeError, encodeURIComponent, decodeURIComponent',
      '});',
      'ctx.globalThis = ctx;',
      'ctx.window = ctx;',
      '(function runIsolatedCompile() {',
      '  const code = fs.readFileSync(targetFile, "utf8");',
      '  vm.runInContext(code, ctx, { filename: "i18n-bench.js" });',
      '})();',
      'const sample = [',
      '  ctx.__AG_T__("ns.liteMode.title"),',
      '  ctx.__AG_T_FOR_LANG__("zh-TW", "ns.liteMode.badge"),',
      '  ctx.__AG_T_FOR_LANG__("en", "ns.liteMode.activeHint"),',
      '  Object.keys(ctx.__AG_PANEL_LANGUAGES__).length',
      '];',
      'global.gc();',
      'global.gc();',
      'const residentHeap = process.memoryUsage().heapUsed;',
      'const stats = typeof ctx.__AG_GET_LOCALE_HYDRATION_STATS__ === "function"',
      '  ? ctx.__AG_GET_LOCALE_HYDRATION_STATS__()',
      '  : null;',
      'process.stdout.write(JSON.stringify({',
      '  baseHeap,',
      '  residentHeap,',
      '  netHeapDelta: Math.max(0, residentHeap - baseHeap),',
      '  sample,',
      '  stats',
      '}));'
    ].join('\n');
    fs.writeFileSync(probeRunnerPath, probeRunnerSource, 'utf8');

    const childEnv = Object.assign({}, process.env, {
      AG_METER_TEST_MODE: '1',
      TEMP: tmpDir,
      TMP: tmpDir
    });
    const legacyMem = JSON.parse(
      execFileSync(process.execPath, ['--expose-gc', probeRunnerPath, legacyScriptPath], {
        encoding: 'utf8',
        env: childEnv
      }).trim()
    );
    const packedMem = JSON.parse(
      execFileSync(process.execPath, ['--expose-gc', probeRunnerPath, packedScriptPath], {
        encoding: 'utf8',
        env: childEnv
      }).trim()
    );

    const legacyResidentMb = legacyMem.residentHeap / 1048576;
    const packedResidentMb = packedMem.residentHeap / 1048576;
    const residentDropMb = legacyResidentMb - packedResidentMb;
    const residentDropRatio = (legacyMem.residentHeap - packedMem.residentHeap) / legacyMem.residentHeap;

    const legacyDeltaMb = legacyMem.netHeapDelta / 1048576;
    const packedDeltaMb = packedMem.netHeapDelta / 1048576;
    const deltaDropMb = legacyDeltaMb - packedDeltaMb;
    const deltaDropRatio = (legacyMem.netHeapDelta - packedMem.netHeapDelta) / legacyMem.netHeapDelta;

    console.log(
      `[W46-Issue572 Benchmark] i18n bundle size: ${(legacyBytes / 1048576).toFixed(2)} MB -> ${(packedBytes / 1048576).toFixed(2)} MB (saved ${(savedBytes / 1048576).toFixed(2)} MB)`
    );
    console.log(
      `[W46-Issue572 Benchmark] V8 resident heapUsed: ${legacyResidentMb.toFixed(2)} MB -> ${packedResidentMb.toFixed(2)} MB (saved ${residentDropMb.toFixed(2)} MB, -${(residentDropRatio * 100).toFixed(2)}%)`
    );
    console.log(
      `[W46-Issue572 Benchmark] V8 net i18n heapDelta: ${legacyDeltaMb.toFixed(2)} MB -> ${packedDeltaMb.toFixed(2)} MB (saved ${deltaDropMb.toFixed(2)} MB, -${(deltaDropRatio * 100).toFixed(2)}%)`
    );

    assert.equal(packedMem.stats.hydratedCount, 0);
    assert.equal(packedMem.stats.parseCount, 0);
    assert.ok(
      residentDropRatio >= 0.40,
      `V8 常驻 heapUsed 必须比旧版降低至少 40%，实际降低 ${(residentDropRatio * 100).toFixed(2)}% (${legacyResidentMb.toFixed(2)} MB -> ${packedResidentMb.toFixed(2)} MB)`
    );
    assert.ok(
      deltaDropRatio >= 0.40 && residentDropMb >= 20,
      `V8 净增量堆内存必须降低 >= 40% 且 >= 20 MB，实际降低 ${(deltaDropRatio * 100).toFixed(2)}% / ${residentDropMb.toFixed(2)} MB`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W46-1.6 JS 词法级 0 普通注释硬门禁：build-renderer.js、i18n.js 改动区块与本测试文件普通注释数 === 0', () => {
  const selfCode = fs.readFileSync(__filename, 'utf8');
  const selfComments = scanOrdinaryJsComments(selfCode, { allowBuildAnchors: false });
  assert.equal(
    selfComments.length,
    0,
    `新建测试文件普通注释数必须 === 0，检出: ${JSON.stringify(selfComments)}`
  );

  const buildRendererCode = fs.readFileSync(BUILD_RENDERER_PATH, 'utf8');
  const buildComments = scanOrdinaryJsComments(buildRendererCode, { allowBuildAnchors: true });
  assert.equal(
    buildComments.length,
    0,
    `scripts/build-renderer.js 普通注释数必须 === 0，检出: ${JSON.stringify(buildComments)}`
  );

  const i18nCode = fs.readFileSync(I18N_PATH, 'utf8');
  const runtimeEndIdx = i18nCode.indexOf('const PANEL_I18N = {');
  assert.ok(runtimeEndIdx > 0);
  const i18nRuntimeHeaderBlock = i18nCode.slice(0, runtimeEndIdx);
  const headerComments = scanOrdinaryJsComments(i18nRuntimeHeaderBlock, { allowBuildAnchors: true });
  assert.equal(
    headerComments.length,
    0,
    `src/renderer/i18n.js 懒解析运行时区块普通注释数必须 === 0，检出: ${JSON.stringify(headerComments)}`
  );

  const liteIdx = i18nCode.indexOf("'ns.liteMode.title':");
  assert.ok(liteIdx > 0);
  const i18nLiteBlock = i18nCode.slice(Math.max(0, liteIdx - 400), Math.min(i18nCode.length, liteIdx + 2800));
  const liteComments = scanOrdinaryJsComments(i18nLiteBlock, { allowBuildAnchors: true });
  assert.equal(
    liteComments.length,
    0,
    `src/renderer/i18n.js 新增轻量省内存词条区块普通注释数必须 === 0，检出: ${JSON.stringify(liteComments)}`
  );

  const tForLangIdx = i18nCode.indexOf('function tForLang(');
  assert.ok(tForLangIdx > 0);
  const i18nTailBlock = i18nCode.slice(tForLangIdx);
  const tailComments = scanOrdinaryJsComments(i18nTailBlock, { allowBuildAnchors: true });
  assert.equal(
    tailComments.length,
    0,
    `src/renderer/i18n.js 查表与导出尾部区块普通注释数必须 === 0，检出: ${JSON.stringify(tailComments)}`
  );
});
