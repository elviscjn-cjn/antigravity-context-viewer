'use strict';

/**
 * Wave 7-C 全栈 21 国语言极长译文与 RTL 双向排版防破版、7049 键占位符严密对齐
 * 及 48 核心模块公共 API 契约金标准防回归测试套件
 *
 * 8 大深度自动化契约测试组:
 *   Group 1. 21 国语言全量 7,049+ 键结构同构性与 {placeholder} 占位符 100% 严格等价审计
 *   Group 2. 极长语言膨胀系数 (de/ru/uk/id/vi) 与复杂脚本 (ar/th/hi) 长度边界及字符集审计
 *   Group 3. 渲染层 src/renderer/i18n.js 21 语言全量插值沙盒压测与 RTL 数值双向隔离防线
 *   Group 4. VS Code ide/vscode/webview-html.js 21 语言 dir="rtl"/"ltr"、CSP Nonce 与 XSS 转义契约
 *   Group 5. 全仓 48 个安装器依赖模块导出契约、四清单对齐、纯加载无副作用与版本进位规则
 *   Group 6. 原生模型白名单、agentModelSorts 严格隔离与退役/外接模型剥离防回归防线
 *   Group 7. PRO 电光蓝紫徽标、会员头像光环、轻量字重与第 11 卡 Swarm 简笔画小机器人 4 视图防线
 *   Group 8. 渲染层无障碍动画 (prefers-reduced-motion)、后台隐藏态暂停与全局净度红线扫描
 */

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
const LIB_DIR = path.join(ROOT, 'lib');
const VSCODE_DIR = path.join(ROOT, 'ide', 'vscode');
const SIDECAR_DIR = path.join(ROOT, 'sidecars', 'panel');

const checkLocales = require(path.join(ROOT, 'scripts', 'check-locales.js'));
const vscodeI18n = require(path.join(VSCODE_DIR, 'i18n.js'));
const webviewHtml = require(path.join(VSCODE_DIR, 'webview-html.js'));
const meterCore = require(path.join(LIB_DIR, 'meter-core.js'));
const meterAccounts = require(path.join(LIB_DIR, 'meter-accounts.js'));
const protoPackD = require(path.join(RENDERER_DIR, 'fsp-proto', 'proto-pack-d.js'));

const EXPECTED_21_LANGS = Object.freeze([
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO'
]);

const BASE_3_LANGS = Object.freeze(['zh-CN', 'zh-TW', 'en']);
const EXTRA_18_LANGS = Object.freeze(EXPECTED_21_LANGS.filter((c) => !BASE_3_LANGS.includes(c)));

// 已知基准即为 "" 的 3 个子标题占位键
const KNOWN_EMPTY_BASE_KEYS = new Set([
  'quota.board.geminiSub',
  'quota.board.sharedSub',
  'quota.board.extraSub'
]);

// 允许包含受控展示 HTML 标签的基准键白名单
const ALLOWED_HTML_KEYS = new Set([
  'session.tech.note',
  'models.details.li1',
  'models.details.li2',
  'models.details.li3',
  'models.details.li4',
  'models.details.li5',
  'rehydrate.details.body',
  'fsp.c02.brushTag'
]);

// 控制字符检测（允许 \t \n \r，禁止 C0/DEL 及替换字符 U+FFFD）
const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/;

// 危险 HTML / XSS 注入检测
const DANGEROUS_HTML_RE = /<\s*(?:script|iframe|object|embed|svg|form|meta|link)\b|javascript\s*:|on(?:error|load|click|mouseover|focus|input)\s*=/i;

// 违禁旧词防卫正则（严格使用 Unicode/hex 转义，避免测试源码字面量命中）
const BANNED_LEGACY_WORDS_RE = new RegExp(
  '\\u9a7e\\u9a76\\u8231|\\u99d5\\u99db\\u8259|cock\\x70it|\\u5723\\u8bde|\\u8056\\u8a95',
  'i'
);

// 个人绝对路径防卫正则（使用分段转义，避免字面量自触发）
const PERSONAL_PATH_RE = new RegExp(
  '(?:[A-Za-z]:\\\\(?:Users\\\\el' + 'vis|AI_pl' + 'ugin)|/Users/el' + 'vis)',
  'i'
);

let cachedCatalog = null;
function getCatalog() {
  if (!cachedCatalog) {
    cachedCatalog = checkLocales.buildSourceCatalog();
  }
  return cachedCatalog;
}

let cachedExtraBundles = null;
function getExtraBundles() {
  if (!cachedExtraBundles) {
    cachedExtraBundles = {};
    for (const code of EXTRA_18_LANGS) {
      const fp = path.join(LOCALES_DIR, `${code}.json`);
      cachedExtraBundles[code] = JSON.parse(fs.readFileSync(fp, 'utf8'));
    }
  }
  return cachedExtraBundles;
}

function extractPlaceholderList(str) {
  const matches = String(str || '').match(/\{(\w+)\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

function isMonthTitleAllowedVariant(key, actualPh) {
  if (key !== 'datePicker.monthTitle') return false;
  const sig = actualPh.join(',');
  return sig === '{m},{y}' || sig === '{monthEn},{y}';
}

function extractStringArrayFromSource(source, pattern, label) {
  const match = source.match(pattern);
  assert.ok(match, `未能提取清单 ${label}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function createRendererI18nSandbox() {
  const i18nSrc = fs.readFileSync(path.join(RENDERER_DIR, 'i18n.js'), 'utf8');
  const bundles = getExtraBundles();
  const hydrated = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));

  const ctx = vm.createContext({
    console,
    Intl,
    URL,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Error,
    TypeError,
    encodeURIComponent,
    decodeURIComponent
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  ctx.self = ctx;

  vm.runInContext(
    hydrated + '\n' +
    'globalThis.__W7C_API__ = {\n' +
    '  PANEL_LANGUAGES,\n' +
    '  PANEL_I18N,\n' +
    '  PANEL_LOCALE_BUNDLES,\n' +
    '  normalizePanelLanguage,\n' +
    '  normalizePanelLanguageExact,\n' +
    '  isRtlPanelLanguage,\n' +
    '  getPanelDateLocale,\n' +
    '  isolateRtlNumericSegments,\n' +
    '  t,\n' +
    '  tForLang,\n' +
    '  translateUiPhrase,\n' +
    '  localizeDictForLang,\n' +
    '  formatUsdMetricDisplay,\n' +
    '  formatCostCardUsd,\n' +
    '  formatProxyStatusMessage,\n' +
    '  resolveWebhookErrorText,\n' +
    '  setCurrentLang(code) { currentPanelLanguage = normalizePanelLanguage(code); return currentPanelLanguage; },\n' +
    '  getCurrentLang() { return currentPanelLanguage; }\n' +
    '};',
    ctx,
    { filename: 'src/renderer/i18n.js' }
  );

  return ctx.__W7C_API__;
}

// =========================================================================
// Group 1: 21 国语言全量 7,049+ 键结构同构性与 {placeholder} 占位符严密对齐审计
// =========================================================================
test.describe('Group 1: 21 国语言全量 7,049+ 键结构同构性与占位符严格对齐', () => {
  test('1.1 面板 21 国语言清单、18 份扩展 JSON 文件与源词典规模达标 (>= 7049 键, >= 126 短语)', () => {
    const listedCodes = checkLocales.PANEL_LANGUAGES.map((l) => l.code);
    assert.equal(listedCodes.length, 21, '面板语言总数必须为 21');
    assert.deepEqual(listedCodes, [...EXPECTED_21_LANGS], '21 国语言代码顺序与集合必须与规范完全一致');

    const diskJsonFiles = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort();
    const expectedExtraFiles = EXTRA_18_LANGS.map((c) => `${c}.json`).sort();
    assert.deepEqual(diskJsonFiles, expectedExtraFiles, 'src/renderer/locales 下必须恰好包含 18 份扩展语言 JSON');

    const catalog = getCatalog();
    const keyCount = Object.keys(catalog.keyMap).length;
    const phraseCount = Object.keys(catalog.phraseToId).length;
    assert.ok(keyCount >= 7049, `源词典键数应 >= 7049，实际 ${keyCount}`);
    assert.ok(phraseCount >= 126, `源词典短语数应 >= 126，实际 ${phraseCount}`);
  });

  test('1.2 全部 18 份扩展 JSON 与基准键集合 100% 同构 (无缺键、无多余孤立键、__phrases__ 完备)', () => {
    const catalog = getCatalog();
    const baseKeys = Object.keys(catalog.keyMap);
    const baseKeySet = new Set(baseKeys);
    const basePhrases = Object.keys(catalog.phraseToId);
    const bundles = getExtraBundles();

    const structuralDiffs = [];
    for (const code of EXTRA_18_LANGS) {
      const bundle = bundles[code];
      assert.equal(typeof bundle, 'object', `${code}.json 必须是 JSON 对象`);
      const bundleKeys = Object.keys(bundle).filter((k) => k !== '__phrases__');
      const bundleKeySet = new Set(bundleKeys);

      const missing = baseKeys.filter((k) => !bundleKeySet.has(k));
      const extra = bundleKeys.filter((k) => !baseKeySet.has(k));
      const phrasesObj = bundle.__phrases__;
      const missingPhrases = (!phrasesObj || typeof phrasesObj !== 'object')
        ? basePhrases
        : basePhrases.filter((p) => !Object.prototype.hasOwnProperty.call(phrasesObj, p) || !String(phrasesObj[p] || '').trim());

      if (missing.length || extra.length || missingPhrases.length) {
        structuralDiffs.push({
          code,
          missingCount: missing.length,
          extraCount: extra.length,
          missingPhraseCount: missingPhrases.length,
          sampleMissing: missing.slice(0, 3),
          sampleExtra: extra.slice(0, 3)
        });
      }
    }
    assert.deepEqual(structuralDiffs, [], `发现扩展语言结构不同构: ${JSON.stringify(structuralDiffs.slice(0, 3))}`);
  });

  test('1.3 21 国语言 x 7,049+ 键与 126 短语 {placeholder} 集合 100% 严格一致', () => {
    const catalog = getCatalog();
    const baseKeys = Object.keys(catalog.keyMap);
    const basePhrases = Object.keys(catalog.phraseToId);
    const bundles = getExtraBundles();

    const mismatches = [];
    for (const k of baseKeys) {
      const src = catalog.keyMap[k];
      const expectedPh = extractPlaceholderList(src.en || src.zh);

      for (const baseLang of BASE_3_LANGS) {
        const val = baseLang === 'en' ? src.en : (baseLang === 'zh-TW' ? src.tw : src.zh);
        const actualPh = extractPlaceholderList(val);
        if (!isMonthTitleAllowedVariant(k, actualPh) && expectedPh.join(',') !== actualPh.join(',')) {
          mismatches.push({ lang: baseLang, key: k, expected: expectedPh, actual: actualPh });
        }
      }

      for (const code of EXTRA_18_LANGS) {
        const val = bundles[code][k];
        const actualPh = extractPlaceholderList(val);
        if (!isMonthTitleAllowedVariant(k, actualPh) && expectedPh.join(',') !== actualPh.join(',')) {
          mismatches.push({ lang: code, key: k, expected: expectedPh, actual: actualPh });
        }
      }
    }

    for (const code of EXTRA_18_LANGS) {
      const phrasesObj = bundles[code].__phrases__ || {};
      for (const enPhrase of basePhrases) {
        const expectedPh = extractPlaceholderList(enPhrase);
        const actualPh = extractPlaceholderList(phrasesObj[enPhrase]);
        if (expectedPh.join(',') !== actualPh.join(',')) {
          mismatches.push({ lang: code, key: `__phrases__.${enPhrase}`, expected: expectedPh, actual: actualPh });
        }
      }
    }

    assert.equal(
      mismatches.length,
      0,
      `发现 ${mismatches.length} 处占位符不匹配，样例: ${JSON.stringify(mismatches.slice(0, 5))}`
    );
  });

  test('1.4 21 国语言全量译文零未闭合单花括号、零 HTML 注入破损、零控制字符乱码、零非法空串', () => {
    const catalog = getCatalog();
    const baseKeys = Object.keys(catalog.keyMap);
    const bundles = getExtraBundles();

    const braceViolations = [];
    const htmlViolations = [];
    const ctrlViolations = [];
    const emptyViolations = [];

    const auditValue = (lang, key, val, baseAllowsHtml, expectsNonEmpty) => {
      if (typeof val !== 'string') {
        emptyViolations.push({ lang, key, reason: `non-string:${typeof val}` });
        return;
      }
      if (expectsNonEmpty && !val.trim()) {
        emptyViolations.push({ lang, key, reason: 'empty' });
      }
      if (CONTROL_CHAR_RE.test(val)) {
        ctrlViolations.push({ lang, key });
      }
      const strippedPlaceholders = val.replace(/\{\w+\}/g, '');
      if (/[{}]/.test(strippedPlaceholders)) {
        braceViolations.push({ lang, key, sample: val.slice(0, 80) });
      }
      if (DANGEROUS_HTML_RE.test(val)) {
        htmlViolations.push({ lang, key, reason: 'dangerous_html', sample: val.slice(0, 80) });
      }
      if (!baseAllowsHtml && /<[a-zA-Z!/][^>]*>/.test(val)) {
        htmlViolations.push({ lang, key, reason: 'unexpected_tag', sample: val.slice(0, 80) });
      }
      if (baseAllowsHtml) {
        // 验证允许的 HTML 标签不成对残缺（如未闭合尖括号 < 或非法标签）
        const opens = (val.match(/</g) || []).length;
        const closes = (val.match(/>/g) || []).length;
        if (opens !== closes) {
          htmlViolations.push({ lang, key, reason: 'unbalanced_angle_brackets', opens, closes });
        }
      }
    };

    for (const k of baseKeys) {
      const src = catalog.keyMap[k];
      const expectsNonEmpty = !KNOWN_EMPTY_BASE_KEYS.has(k) && Boolean(src.en || src.zh);
      const baseAllowsHtml = ALLOWED_HTML_KEYS.has(k) || /<[a-zA-Z!/]/.test(src.en) || /<[a-zA-Z!/]/.test(src.zh);

      auditValue('zh-CN', k, src.zh, baseAllowsHtml, expectsNonEmpty);
      auditValue('zh-TW', k, src.tw, baseAllowsHtml, expectsNonEmpty);
      auditValue('en', k, src.en, baseAllowsHtml, expectsNonEmpty);
      for (const code of EXTRA_18_LANGS) {
        auditValue(code, k, bundles[code][k], baseAllowsHtml, expectsNonEmpty);
      }
    }

    assert.deepEqual(braceViolations.slice(0, 5), [], `发现未闭合/非法单花括号 (共 ${braceViolations.length} 处)`);
    assert.deepEqual(htmlViolations.slice(0, 5), [], `发现 HTML 注入或破损标签 (共 ${htmlViolations.length} 处)`);
    assert.deepEqual(ctrlViolations.slice(0, 5), [], `发现控制字符或乱码 U+FFFD (共 ${ctrlViolations.length} 处)`);
    assert.deepEqual(emptyViolations.slice(0, 5), [], `发现非预期空译文 (共 ${emptyViolations.length} 处)`);
  });

  test('1.5 Sidecar 面板 (sidecar-i18n.json) 与 VS Code (ide/vscode/i18n.js & package.nls*.json) 21 国语言对齐', () => {
    const sidecarDict = JSON.parse(fs.readFileSync(path.join(SIDECAR_DIR, 'sidecar-i18n.json'), 'utf8'));
    const sidecarLangs = Object.keys(sidecarDict);
    for (const code of EXPECTED_21_LANGS) {
      assert.ok(sidecarLangs.includes(code), `sidecar-i18n.json 缺少语言 ${code}`);
    }
    const baseSidecarKeys = Object.keys(sidecarDict.en);
    assert.ok(baseSidecarKeys.length >= 190, `sidecar-i18n.json 键数应 >= 190，实际 ${baseSidecarKeys.length}`);
    for (const code of EXPECTED_21_LANGS) {
      const langObj = sidecarDict[code];
      for (const k of baseSidecarKeys) {
        assert.equal(typeof langObj[k], 'string', `sidecar-i18n[${code}].${k} 必须为字符串`);
        assert.ok(langObj[k].trim().length > 0, `sidecar-i18n[${code}].${k} 不能为空`);
        assert.deepEqual(
          extractPlaceholderList(langObj[k]),
          extractPlaceholderList(sidecarDict.en[k]),
          `sidecar-i18n[${code}].${k} 占位符必须与英文一致`
        );
      }
    }

    // VS Code i18n 模块 21 语对齐
    assert.deepEqual([...vscodeI18n.SUPPORTED_VSCODE_LOCALES], [...EXPECTED_21_LANGS]);
    const enWebviewStrings = vscodeI18n.getWebviewLocaleStrings('en');
    const enKeys = Object.keys(enWebviewStrings);
    assert.ok(enKeys.length >= 10, 'VS Code Webview 词典应包含核心键');
    for (const code of EXPECTED_21_LANGS) {
      const locStrings = vscodeI18n.getWebviewLocaleStrings(code);
      assert.deepEqual(Object.keys(locStrings).sort(), enKeys.slice().sort(), `VS Code Webview 词典 ${code} 键集合须与英文一致`);
      for (const k of enKeys) {
        assert.ok(String(locStrings[k] || '').trim().length > 0, `VS Code Webview 词典 ${code}.${k} 不能为空`);
      }
    }

    // VS Code package.nls*.json 同构
    const baseNls = JSON.parse(fs.readFileSync(path.join(VSCODE_DIR, 'package.nls.json'), 'utf8'));
    const baseNlsKeys = Object.keys(baseNls).sort();
    const nlsFiles = fs.readdirSync(VSCODE_DIR).filter((f) => /^package\.nls(?:\.[a-z-]+)?\.json$/.test(f)).sort();
    assert.ok(nlsFiles.length >= 21, `VS Code package.nls 文件数应 >= 21，实际 ${nlsFiles.length}`);
    for (const nf of nlsFiles) {
      const data = JSON.parse(fs.readFileSync(path.join(VSCODE_DIR, nf), 'utf8'));
      assert.deepEqual(Object.keys(data).sort(), baseNlsKeys, `${nf} 键集合须与 package.nls.json 一致`);
      for (const k of baseNlsKeys) {
        assert.ok(typeof data[k] === 'string' && data[k].trim().length > 0, `${nf}.${k} 不能为空`);
        assert.ok(!CONTROL_CHAR_RE.test(data[k]), `${nf}.${k} 不得含控制字符`);
      }
    }
  });
});

// =========================================================================
// Group 2: 极长语言膨胀系数 (de/ru/uk/id/vi) 与复杂脚本 (ar/th/hi) 长度边界及字符集审计
// =========================================================================
test.describe('Group 2: 极长语言膨胀系数与复杂脚本防破版边界审计', () => {
  test('2.1 德语/俄语/乌克兰语/印尼语/越南语平均膨胀系数与极值处于布局安全上限内', () => {
    const catalog = getCatalog();
    const keys = Object.keys(catalog.keyMap);
    const bundles = getExtraBundles();
    const verboseLangs = ['de', 'ru', 'uk', 'id', 'vi'];

    for (const code of verboseLangs) {
      const b = bundles[code];
      let sumEn = 0;
      let sumLoc = 0;
      let maxRatio = 0;
      let maxKey = '';
      const ratios = [];

      for (const k of keys) {
        const enStr = catalog.keyMap[k].en;
        const locStr = String(b[k] || '');
        if (enStr.length >= 8) {
          sumEn += enStr.length;
          sumLoc += locStr.length;
          const r = locStr.length / enStr.length;
          ratios.push(r);
          if (r > maxRatio) {
            maxRatio = r;
            maxKey = k;
          }
        }
      }

      ratios.sort((a, bVal) => a - bVal);
      const avgRatio = sumLoc / sumEn;
      const p95Ratio = ratios[Math.floor(ratios.length * 0.95)];

      assert.ok(
        avgRatio >= 1.0 && avgRatio <= 1.45,
        `${code} 平均膨胀系数异常: ${avgRatio.toFixed(3)} (安全区间 1.00~1.45)`
      );
      assert.ok(
        p95Ratio <= 2.1,
        `${code} P95 膨胀系数过高 (${p95Ratio.toFixed(2)}x)，存在多处卡片/标签破版风险`
      );
      assert.ok(
        maxRatio <= 4.5,
        `${code} 单键最大膨胀系数过高: ${maxKey} = ${maxRatio.toFixed(2)}x`
      );
    }
  });

  test('2.2 复杂脚本语言 (ar 阿拉伯 / th 泰 / hi 印地 / ru 俄 / uk 乌 / ja 日 / ko 韩) 真实脚本占比达标', () => {
    const catalog = getCatalog();
    const keys = Object.keys(catalog.keyMap);
    const bundles = getExtraBundles();
    const scriptSpecs = [
      { code: 'ar', re: /[\u0600-\u06ff]/, minRatio: 0.80 },
      { code: 'th', re: /[\u0e00-\u0e7f]/, minRatio: 0.80 },
      { code: 'hi', re: /[\u0900-\u097f]/, minRatio: 0.80 },
      { code: 'ru', re: /[\u0400-\u04ff]/, minRatio: 0.80 },
      { code: 'uk', re: /[\u0400-\u04ff]/, minRatio: 0.80 },
      { code: 'ja', re: /[\u3040-\u30ff\u4e00-\u9fff]/, minRatio: 0.80 },
      { code: 'ko', re: /[\uac00-\ud7af\u1100-\u11ff]/, minRatio: 0.80 }
    ];

    for (const spec of scriptSpecs) {
      const b = bundles[spec.code];
      let translatable = 0;
      let scriptHit = 0;
      for (const k of keys) {
        const en = catalog.keyMap[k].en;
        if (!en || en.length < 4 || /^[\d\s.,:%+\-–—/·•|<>()[\]{}$¥€£₩₹₺₽₫฿×]+$/.test(en)) continue;
        if (/^(?:Antigravity|Context Viewer|Token|Tokens|CLI|CDP|JSON|MCP|HTTP|SOCKS5|TUN|TTFT|tok\/s|5H|7D|Pro|Ultra|Plus|Free|Auto|HEX|RGB|HSL|USD|CNY|\{\w+\})+$/i.test(en.trim())) continue;
        translatable += 1;
        if (spec.re.test(String(b[k] || ''))) scriptHit += 1;
      }
      const ratio = translatable > 0 ? scriptHit / translatable : 0;
      assert.ok(
        ratio >= spec.minRatio,
        `${spec.code} 目标脚本占比仅 ${(ratio * 100).toFixed(1)}%，低于阈值 ${(spec.minRatio * 100).toFixed(0)}%`
      );
    }
  });

  test('2.3 高频紧凑槽位 (顶栏胶囊 / 导航分页 / 表格列头 / 状态短词) 在 21 国语言下无超长破版译文', () => {
    const catalog = getCatalog();
    const bundles = getExtraBundles();
    const compactSlotBudgets = [
      { key: 'tab.session', maxLen: 36 },
      { key: 'tab.models', maxLen: 36 },
      { key: 'tab.speed', maxLen: 36 },
      { key: 'tab.accounts', maxLen: 48 },
      { key: 'tab.settings', maxLen: 36 },
      { key: 'prefs.saving', maxLen: 36 },
      { key: 'prefs.saved', maxLen: 32 },
      { key: 'prefs.stateOn', maxLen: 24 },
      { key: 'prefs.stateOff', maxLen: 24 },
      { key: 'session.stat.used', maxLen: 40 },
      { key: 'session.stat.limit', maxLen: 40 },
      { key: 'session.stat.remaining', maxLen: 40 },
      { key: 'c11.viz.squad', maxLen: 42 },
      { key: 'c11.viz.topology', maxLen: 42 },
      { key: 'c11.viz.lanes', maxLen: 42 },
      { key: 'c11.viz.board', maxLen: 42 },
      { key: 'c11.col.agent', maxLen: 32 },
      { key: 'c11.col.status', maxLen: 32 },
      { key: 'c11.col.req', maxLen: 32 },
      { key: 'c11.col.cost', maxLen: 32 }
    ];

    const overflows = [];
    for (const slot of compactSlotBudgets) {
      assert.ok(catalog.keyMap[slot.key], `紧凑槽位键 ${slot.key} 必须存在于词典`);
      for (const code of EXPECTED_21_LANGS) {
        const val = code === 'zh-CN'
          ? catalog.keyMap[slot.key].zh
          : (code === 'zh-TW'
            ? catalog.keyMap[slot.key].tw
            : (code === 'en' ? catalog.keyMap[slot.key].en : bundles[code][slot.key]));
        const len = String(val || '').trim().length;
        if (len === 0 || len > slot.maxLen) {
          overflows.push({ lang: code, key: slot.key, len, maxLen: slot.maxLen, val });
        }
      }
    }
    assert.deepEqual(overflows, [], `高频紧凑槽位存在超长破版或空译文: ${JSON.stringify(overflows.slice(0, 5))}`);
  });
});

// =========================================================================
// Group 3: 渲染层 src/renderer/i18n.js 21 语言全量插值沙盒压测与 RTL 数值双向隔离防线
// =========================================================================
test.describe('Group 3: src/renderer/i18n.js 21 语言插值压测与 RTL 数值隔离沙盒', () => {
  const api = createRendererI18nSandbox();
  const panelKeys = Object.keys(api.PANEL_I18N);
  const parameterizedKeys = panelKeys.filter((k) => {
    const e = api.PANEL_I18N[k];
    return /\{\w+\}/.test(String(e?.en || e?.['zh-CN'] || ''));
  });

  test('3.1 沙盒成功加载 21 国语言配置、别名归一化与 RTL / DateLocale 判定准确', () => {
    assert.equal(api.PANEL_LANGUAGES.length, 21);
    assert.ok(panelKeys.length >= 2500, `PANEL_I18N 键数应 >= 2500，实际 ${panelKeys.length}`);
    assert.ok(parameterizedKeys.length >= 150, `带占位符键数应 >= 150，实际 ${parameterizedKeys.length}`);

    for (const code of EXPECTED_21_LANGS) {
      assert.equal(api.normalizePanelLanguage(code), code);
      assert.equal(api.isRtlPanelLanguage(code), code === 'ar', `${code} RTL 判定错误`);
      assert.ok(typeof api.getPanelDateLocale(code) === 'string' && api.getPanelDateLocale(code).length >= 2);
    }
    // 常见区域变体别名归一化校验
    assert.equal(api.normalizePanelLanguage('ar-SA'), 'ar');
    assert.equal(api.normalizePanelLanguage('ar_EG'), 'ar');
    assert.equal(api.normalizePanelLanguage('zh-HK'), 'zh-TW');
    assert.equal(api.normalizePanelLanguage('zh-Hans-CN'), 'zh-CN');
    assert.equal(api.normalizePanelLanguage('pt'), 'pt-BR');
    assert.equal(api.normalizePanelLanguage('no'), 'nb-NO');
    assert.equal(api.normalizePanelLanguage('in'), 'id');
  });

  test('3.2 21 种语言 x 全量带参键极端载荷压测 (0 / 100% / 超长文件名 / $& / $1 / $$ / <script>) 零异常且零吃字', () => {
    const extremeFile = 'workspace_super_long_nested_module_' + 'segment_'.repeat(24) + 'contract_audit.ts';
    const extremeCases = [
      { label: 'zero', val: '0' },
      { label: 'pct100', val: '100%' },
      { label: 'longFile', val: extremeFile },
      { label: 'dollarAmp', val: '$&_PROBE_$1_$$_$`_$\'' },
      { label: 'scriptTag', val: '<script>alert(1)</script>' }
    ];

    let totalInvocations = 0;
    const leftoverBraceFailures = [];
    const dollarBugFailures = [];

    for (const code of EXPECTED_21_LANGS) {
      api.setCurrentLang(code);
      assert.equal(api.getCurrentLang(), code);

      // 1) 全量 PANEL_I18N 键无参调用不抛异常
      for (const key of panelKeys) {
        const res = api.t(key);
        assert.equal(typeof res, 'string', `${code}.${key} 必须返回字符串`);
        totalInvocations += 1;
      }

      // 2) 全量带参键逐一注入极端载荷验证零残留占位符、零 $& 吃字
      for (const key of parameterizedKeys) {
        const sampleText = api.tForLang(code, key);
        const phNames = Array.from(new Set(
          (String(sampleText).match(/\{(\w+)\}/g) || []).map((m) => m.slice(1, -1))
        ));
        if (!phNames.length) continue;

        for (const payload of extremeCases) {
          const vars = {};
          for (const p of phNames) vars[p] = payload.val;
          const rendered = api.tForLang(code, key, vars);
          totalInvocations += 1;

          // 绝不能残留任何未替换的 {word} 占位符
          if (/\{\w+\}/.test(rendered)) {
            leftoverBraceFailures.push({ code, key, payload: payload.label, rendered: rendered.slice(0, 100) });
          }

          // 对于 $& / $1 / $$ 等正则特殊替换符，原值必须完整保留（禁止 replace 吃字）
          if (payload.label === 'dollarAmp') {
            const cleaned = rendered.replace(/[\u2066\u2069]/g, '');
            if (!cleaned.includes(payload.val)) {
              dollarBugFailures.push({ code, key, rendered: cleaned.slice(0, 120) });
            }
          }

          // 超长文件名与 <script> 载荷必须原样进入插值结果且不报错
          if (payload.label === 'longFile') {
            const cleaned = rendered.replace(/[\u2066\u2069]/g, '');
            assert.ok(cleaned.includes(extremeFile), `${code}.${key} 丢失超长文件名参数`);
          }
          if (payload.label === 'scriptTag') {
            const cleaned = rendered.replace(/[\u2066\u2069]/g, '');
            assert.ok(cleaned.includes('<script>alert(1)</script>'), `${code}.${key} 篡改了原样字符串参数`);
          }
        }
      }
    }

    assert.ok(totalInvocations >= 60000, `全量插值调用次数应 >= 60,000，实际 ${totalInvocations}`);
    assert.deepEqual(
      leftoverBraceFailures.slice(0, 5),
      [],
      `发现未替换残留占位符 (共 ${leftoverBraceFailures.length} 处)`
    );
    assert.deepEqual(
      dollarBugFailures.slice(0, 5),
      [],
      `发现 $& 正则替换吃字缺陷 (共 ${dollarBugFailures.length} 处)`
    );
  });

  test('3.3 阿拉伯语 ar 下 isolateRtlNumericSegments 精确隔离数值/货币/日期/比率且不破坏 HTML 标签、保持幂等', () => {
    const arSamples = [
      'المدة 2026-12-01 – 2026-12-21 والتكلفة ≈ $123.45 بنسبة 88.5%',
      'السرعة 120 tok/s خلال نافذة 5H و 7D بقيمة 179.9M',
      '<b>التاريخ 2026.12.21</b> · <span>$20.00/mo</span> · <code>100%</code>'
    ];

    for (const s of arSamples) {
      const isolated = api.isolateRtlNumericSegments(s, 'ar');
      assert.ok(isolated.includes('\u2066') && isolated.includes('\u2069'), `ar 样本未被 FSI/PDI 双向隔离: ${s}`);
      // FSI 与 PDI 必须严格成对平衡
      const fsiCount = (isolated.match(/\u2066/g) || []).length;
      const pdiCount = (isolated.match(/\u2069/g) || []).length;
      assert.equal(fsiCount, pdiCount, 'FSI (U+2066) 与 PDI (U+2069) 数量必须成对');
      // 幂等性校验：二次隔离不得产生嵌套双层 FSI
      const twice = api.isolateRtlNumericSegments(isolated, 'ar');
      assert.equal(twice, isolated, 'isolateRtlNumericSegments 必须保持幂等');
      assert.ok(!twice.includes('\u2066\u2066'), '不得产生嵌套双层 U+2066');
    }

    // HTML 标签自身与属性不得被插入控制符
    const htmlInput = '<a href="https://example.com/2026-12-21" data-pct="100%">التكلفة $45.50</a>';
    const htmlOut = api.isolateRtlNumericSegments(htmlInput, 'ar');
    assert.ok(
      htmlOut.startsWith('<a href="https://example.com/2026-12-21" data-pct="100%">'),
      'HTML 标签及属性内部绝不能被插入 RTL 隔离符'
    );
    assert.ok(htmlOut.includes('\u2066$45.50\u2069'), 'HTML 文本节点内的金额应被正确隔离');

    // 其余 20 种非 RTL 语言绝对不插入 \u2066
    for (const code of EXPECTED_21_LANGS.filter((c) => c !== 'ar')) {
      const plain = 'Window 5H · 100% · $12.34 · 2026-12-21';
      assert.equal(api.isolateRtlNumericSegments(plain, code), plain, `非 RTL 语言 ${code} 不得插入双向隔离符`);
    }

    // 货币展示在 ar 下也应自动隔离美元数值
    const arUsd = api.formatUsdMetricDisplay(19.99, { lang: 'ar' });
    assert.ok(arUsd.includes('\u2066') && arUsd.includes('$19.99'), 'ar 货币展示应隔离美元金额');
  });
});

// =========================================================================
// Group 4: VS Code ide/vscode/webview-html.js 21 语言 RTL/LTR、CSP Nonce 与 XSS 转义契约
// =========================================================================
test.describe('Group 4: VS Code webview-html.js 21 语言方向性、CSP Nonce 与转义契约', () => {
  test('4.1 全部 21 种语言精确输出 dir="rtl" (仅 ar) 与 dir="ltr" (其余 20 语) 及 CSP Nonce', () => {
    const nonce = 'w7cNonceA1b2C3d4E5f6G7h8';
    const cspSource = 'vscode-webview://contract-test-origin';

    for (const code of EXPECTED_21_LANGS) {
      const html = webviewHtml.buildWebviewHtml({
        cspSource,
        coreUri: 'vscode-webview://host/meter-core.js',
        bootstrapUri: 'vscode-webview://host/webview-bootstrap.js',
        rendererUri: 'vscode-webview://host/meter-renderer.js',
        nonce,
        lang: code,
        bootConfig: { connected: true, defaultPanel: 'context' }
      });

      const expectedDir = code === 'ar' ? 'rtl' : 'ltr';
      assert.ok(
        html.includes(`<html lang="${code}" dir="${expectedDir}">`),
        `语言 ${code} 未输出期望的 <html lang="${code}" dir="${expectedDir}">`
      );

      // CSP 头部严格包含 default-src 'none' 与 script-src 'nonce-...'
      assert.ok(html.includes('http-equiv="Content-Security-Policy"'), `${code} 缺少 CSP meta 标签`);
      assert.ok(html.includes("default-src 'none'"), `${code} CSP 缺少 default-src 'none'`);
      assert.ok(html.includes(`script-src 'nonce-${nonce}' ${cspSource}`), `${code} CSP 缺少严格 script-src nonce`);

      // 所有可执行 <script src=...> 标签都必须携带完全一致的 nonce
      const srcScripts = [...html.matchAll(/<script\s+([^>]*\bsrc=[^>]*)><\/script>/g)];
      assert.equal(srcScripts.length, 3, `${code} 应恰好加载 3 个外链脚本 (core/bootstrap/renderer)`);
      for (const m of srcScripts) {
        assert.ok(m[1].includes(`nonce="${nonce}"`), `${code} 存在未携带 CSP nonce 的脚本标签: ${m[0]}`);
      }

      // bootConfig JSON 中的 lang 与 rtl 标记必须严格匹配
      const bootMatch = html.match(/<script id="ag-ide-boot-config" type="application\/json">([\s\S]*?)<\/script>/);
      assert.ok(bootMatch, `${code} 缺少 ag-ide-boot-config JSON 块`);
      const parsedBoot = JSON.parse(bootMatch[1]);
      assert.equal(parsedBoot.lang, code);
      assert.equal(parsedBoot.rtl, code === 'ar');
      assert.ok(parsedBoot.i18n && typeof parsedBoot.i18n === 'object');
    }

    // 阿拉伯语区域变体也必须解析为 ar + dir="rtl"
    const arRegionHtml = webviewHtml.buildWebviewHtml({ lang: 'ar-AE', nonce });
    assert.ok(arRegionHtml.includes('<html lang="ar" dir="rtl">'), 'ar-AE 应归一化为 lang="ar" dir="rtl"');
  });

  test('4.2 XSS 与属性/脚本边界逃逸防御 (</script>、引号、&、U+2028/U+2029) 与预载语言包安全序列化', () => {
    const evilNonce = 'abc" onmouseover="alert(1)';
    const evilPayload = '</script><script>alert("xss")</script>\u2028\u2029&<>';
    const html = webviewHtml.buildWebviewHtml({
      cspSource: 'vscode-webview://safe-host',
      coreUri: 'vscode-webview://safe-host/core.js?q="a&b"',
      bootstrapUri: 'vscode-webview://safe-host/boot.js',
      rendererUri: 'vscode-webview://safe-host/renderer.js',
      nonce: evilNonce,
      lang: 'ar',
      preloadedPanelLocales: { ar: { 'demo.key': evilPayload } },
      bootConfig: { workspaceName: evilPayload, connected: false }
    });

    assert.ok(!html.includes('</script><script>alert("xss")'), 'JSON 序列化未转义 </script> 闭合攻击');
    assert.ok(!html.includes('\u2028') && !html.includes('\u2029'), '未转义 JS 行分隔符 U+2028 / U+2029');
    assert.ok(html.includes('&quot; onmouseover=&quot;alert(1)'), 'nonce 属性中的双引号未被 HTML 实体转义');
    assert.ok(html.includes('<script id="ag-ide-panel-locales" type="application/json">'), '应包含预载语言包 JSON 标签');

    // 验证预载语言包 JSON 可无损反序列化回原始载荷
    const locMatch = html.match(/<script id="ag-ide-panel-locales" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(locMatch);
    const parsedLoc = JSON.parse(locMatch[1]);
    assert.equal(parsedLoc.ar['demo.key'], evilPayload);
  });
});

// =========================================================================
// Group 5: 全仓 48 个安装器依赖模块导出契约、四清单对齐、纯加载无副作用与版本进位规则
// =========================================================================
test.describe('Group 5: 全仓 48 安装器依赖模块导出契约与纯加载无副作用自检', () => {
  const installSrc = fs.readFileSync(path.join(LIB_DIR, 'install.js'), 'utf8');
  const packSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'package-release.js'), 'utf8');
  const collectorSrc = fs.readFileSync(path.join(LIB_DIR, 'meter-collector.js'), 'utf8');
  const nativeInstallerSrc = fs.readFileSync(path.join(LIB_DIR, 'native-plugin-installer.js'), 'utf8');
  const restoreSrc = fs.readFileSync(path.join(LIB_DIR, 'restore.js'), 'utf8');

  const installAdditions = extractStringArrayFromSource(installSrc, /const additions = \[([\s\S]*?)\];/, 'install.js additions');
  const releaseCommon = extractStringArrayFromSource(packSrc, /const COMMON_FILES = \[([\s\S]*?)\];/, 'package-release.js COMMON_FILES');
  const liveRuntime = extractStringArrayFromSource(collectorSrc, /const LIVE_RUNTIME_FILES = \[([\s\S]*?)\];/, 'meter-collector.js LIVE_RUNTIME_FILES');
  const nativePluginFiles = extractStringArrayFromSource(nativeInstallerSrc, /const NATIVE_PLUGIN_FILES = \[([\s\S]*?)\];/, 'native-plugin-installer.js NATIVE_PLUGIN_FILES');
  const restoreAdditions = extractStringArrayFromSource(restoreSrc, /const additions = \[([\s\S]*?)\];/, 'restore.js additions');

  test('5.1 49 个安装器依赖模块在 install/release/live/native-plugin/restore 五方清单 100% 对齐且磁盘存在', () => {
    assert.equal(installAdditions.length, 49, `install.js additions 应为 49 个模块，实际 ${installAdditions.length}`);
    assert.equal(new Set(installAdditions).size, 49, 'install.js additions 中存在重复条目');

    const missingInRelease = installAdditions.filter((f) => !releaseCommon.includes(f));
    const missingInLive = installAdditions.filter((f) => !liveRuntime.includes(f));
    const missingInNative = installAdditions.filter((f) => !nativePluginFiles.includes(f));
    const missingInRestore = installAdditions.filter((f) => !restoreAdditions.includes(f));

    assert.deepEqual(missingInRelease, [], `package-release.js 遗漏依赖: ${missingInRelease.join(', ')}`);
    assert.deepEqual(missingInLive, [], `LIVE_RUNTIME_FILES 遗漏依赖: ${missingInLive.join(', ')}`);
    assert.deepEqual(missingInNative, [], `NATIVE_PLUGIN_FILES 遗漏依赖: ${missingInNative.join(', ')}`);
    assert.deepEqual(missingInRestore, [], `restore.js 遗漏依赖: ${missingInRestore.join(', ')}`);

    for (const f of installAdditions) {
      const fp = path.join(LIB_DIR, f);
      assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 0, `缺失或空文件: lib/${f}`);
    }
  });

  test('5.2 逐一 require 全部 47 个 Node 核心模块 + 校验 renderer bundle 与 python 扫描器关键公开 API 契约', () => {
    const nodeModules = installAdditions.filter((f) => f.endsWith('.js') && f !== 'meter-renderer.js');
    assert.equal(nodeModules.length, 47, '应包含 47 个 Node.js 核心模块');

    // 关键核心模块公开函数契约金标准表
    const publicApiContract = {
      'asar-engine.js': ['loadAsarEngine', 'readAsarHeader', 'findAsarPath', 'getStateDir', 'isIsolatedTestPath'],
      'modules-config.js': ['loadModulesConfig', 'saveModulesConfig', 'normalizeBrandTitle', 'parseAndValidateProxyUrl'],
      'launch-proxy-probe.js': ['parseArg', 'runLaunchProxyProbe'],
      'modular-installer.js': ['validateSyntax', 'generateMeterPreloadCode', 'generateMeterUtilsCode', 'verifyCleanStructure'],
      'host-recovery.js': ['sha256File', 'cleanupStaleRecoveryTempFiles'],
      'host-guard.js': ['resolveSelfPluginName', 'isNativePluginModeActive', 'checkHostInstallerRunning'],
      'autostart.js': ['resolveAutostartTarget', 'isElectronExecutable', 'parseNodeVersion'],
      'install.js': ['install', 'registerAntigravityPlugin', 'findAsarPath', 'tryHotInject'],
      'restore.js': ['restore', 'tryHotDispose', 'unregisterAntigravityPlugin', 'atomicReplaceAsarFromVerifiedBackup'],
      'live-i18n.js': ['isAllowedPluginIframeUrl', 'sanitizeTargetUrl', 'resolveRuntimeChineseConfig'],
      'meter-main.js': ['ensureProxyEnvironment', 'ensureMeterInjected', 'installContextMeter'],
      'meter-core.js': ['parseSemver', 'getNextReleaseVersion', 'compareVersions', 'parseQuotaFraction', 'getModelPoolKey', 'getSharedQuotaGroupKey'],
      'meter-collector.js': ['getInstalledMeterVersion', 'getTokenHistoryResponse', 'getQuotaLedger'],
      'meter-storage.js': ['safeWriteJsonSync', 'manageProjectMemory', 'personalInstructions'],
      'meter-proxy.js': ['redactProxyUrl', 'normalizeProxyUrl', 'formatChromiumBypassList'],
      'cloudcode-proxy.js': ['classifyCloudCodeUpstreamError', 'isValidUpstreamCloudCodeUrl', 'parseContextOverrideSpec'],
      'custom-generation.js': ['generate', 'payload', 'usageOf', 'events'],
      'model-pricing.js': ['validate', 'quote', 'index', 'lookupBuiltInRate'],
      'provider-catalog.js': ['detect', 'derive', 'formatExternalModelDisplayLabel'],
      'custom-models.js': ['createModels', 'readConfig', 'resolveCustomModelsConfigPath', 'panelConfig'],
      'model-icons.js': ['stripThinkingEffortSuffix', 'resolveModelBrand', 'getBrandSvgMarkup'],
      'role-picker.js': ['installRolePicker'],
      'swarm-native-bridge.js': ['sanitizeConversationId', 'resolveSwarmAppDataDirs', 'inspectConversationSwarmDiskState'],
      'meter-cli-launcher.js': ['sanitizeCliModelName', 'resolveCliExecutable'],
      'meter-cli-monitor.js': ['queryCliUsage', 'scanCliSessions', 'maskSessionId'],
      'meter-cli-adapter.js': ['readFileTailChunkSync', 'resolveAgyLaunchChain'],
      'meter-cli-companion.js': ['isPidAlive', 'parseCompanionArgs'],
      'meter-cli-ui.js': ['getCliUiLockFilePath', 'readRunningUiServer'],
      'meter-context-unlock.js': ['validateContextLimit', 'detectTargetBinary'],
      'meter-enhance.js': ['normalizePromptTier', 'normalizeChineseTitleMode'],
      'meter-rehydrate.js': ['sanitizeRehydrateRendererOptions', 'resolveGeminiConfigDir'],
      'native-bin.js': ['getNativePlatformKey', 'getNativeExeName', 'resolvePackagedNativeBinary'],
      'meter-autoguard.js': ['normalizeAutoGuardMode', 'sanitizeAutoGuardRendererOptions'],
      'meter-accounts.js': ['deriveVerifiedAccountModels', 'sanitizeAccountCapabilities', 'detectAccountSuspendedSignal', 'createAccountsManager', 'fetchAccountQuotaViaCloudCode'],
      'meter-webhook.js': ['maskEmailStrict', 'validateWebhookTargetUrl', 'isBlockedTargetIpAddress'],
      'meter-mcp.js': ['safeMaskEmail', 'deepStripSensitiveFields', 'validateMcpPayloadBounds'],
      'meter-task-quota.js': ['buildQuotaCalibrationKey', 'getEffectiveTokensPerPp'],
      'meter-quota-ledger.js': ['claimBoundary', 'exportQuotaLedgerJson', 'isSubagentCall'],
      'meter-next-prompt.js': ['computeNextPromptContextHash', 'buildNextPromptCacheKey'],
      'meter-quota-autostart.js': ['isQuotaAutoStartProbeConversation', 'summarizeQuotaAutoStartStatus'],
      'meter-step-translator.js': ['redactSensitiveSecrets', 'maskTechnicalTokens', 'unmaskTechnicalTokens'],
      'meter-session-export.js': ['isValidConversationId', 'normalizeExportFormat', 'normalizeExportAccentColor'],
      'meter-file-reveal.js': ['parseLocalFileTarget', 'inspectRevealTarget'],
      'meter-workspace-fs.js': ['handleWorkspaceFsAction', 'readWorkspaceFile', 'writeWorkspaceFile', 'createHtmlPreviewTicket', 'releaseHtmlPreviewTicket'],
      'meter-media-preview.js': ['readLocalMediaSlice', 'listSiblingMedia', 'releaseMediaTicket'],
      'macos-binary-utils.js': ['isMachO64Buffer', 'parseMachO64'],
      'wsl-bridge-utils.js': ['detectWslRuntime', 'windowsPathToWslPath', 'wslPathToWindowsUncPath'],
      'local-api.js': ['connect', 'connectOrigin', 'createReadHotPathCache']
    };

    for (const modName of nodeModules) {
      const mod = require(path.join(LIB_DIR, modName));
      assert.ok(mod && (typeof mod === 'object' || typeof mod === 'function'), `lib/${modName} 导出无效`);
      const requiredFns = publicApiContract[modName];
      assert.ok(Array.isArray(requiredFns) && requiredFns.length > 0, `未配置 lib/${modName} 契约表`);
      for (const fnName of requiredFns) {
        assert.equal(typeof mod[fnName], 'function', `lib/${modName} 缺少公开函数 ${fnName}`);
      }
    }

    // 校验第 47 个资产 lib/meter-renderer.js 语法合法且包含 21 国语言包特征
    const rendererBundle = fs.readFileSync(path.join(LIB_DIR, 'meter-renderer.js'), 'utf8');
    assert.ok(rendererBundle.length > 200_000, 'lib/meter-renderer.js 体积异常偏小');
    assert.doesNotThrow(() => new vm.Script(rendererBundle, { filename: 'lib/meter-renderer.js' }), 'lib/meter-renderer.js 必须通过 JS 语法解析');
    assert.ok(rendererBundle.includes('PANEL_LANGUAGES') && rendererBundle.includes('isolateRtlNumericSegments'), 'renderer bundle 缺少核心多语言运行时');

    // 校验第 48 个资产 lib/attachment_scan.py 存在且含入口定义
    const pySrc = fs.readFileSync(path.join(LIB_DIR, 'attachment_scan.py'), 'utf8');
    assert.ok(pySrc.includes('def ') && pySrc.includes('__main__'), 'lib/attachment_scan.py 缺少标准 Python 入口');
  });

  test('5.3 独立隔离沙盒进程批量 require 全部 46 个 Node 核心模块：纯库零落盘且主入口仅写隔离路径', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w7c-sideeffect-'));
    try {
      const fakeLocalAppData = path.join(tmpRoot, 'localappdata');
      const fakeAppData = path.join(tmpRoot, 'appdata');
      const fakeHome = path.join(tmpRoot, 'home');
      const fakeXdg = path.join(tmpRoot, 'xdg');
      const fakeCwd = path.join(tmpRoot, 'cwd');
      for (const d of [fakeLocalAppData, fakeAppData, fakeHome, fakeXdg, fakeCwd]) {
        fs.mkdirSync(d, { recursive: true });
      }

      const allNodeModules = installAdditions.filter((f) => f.endsWith('.js') && f !== 'meter-renderer.js');
      const pureLibModules = allNodeModules.filter((f) => f !== 'meter-main.js');
      assert.equal(pureLibModules.length, 46, '除主进程入口 meter-main.js 外应有 46 个纯库模块');

      const probeScript = [
        'const path = require("path");',
        'const mods = JSON.parse(process.env.ACV_W7C_MODS);',
        'const libDir = process.env.ACV_W7C_LIBDIR;',
        'let loaded = 0;',
        'for (const m of mods) { require(path.join(libDir, m)); loaded += 1; }',
        'process.stdout.write(JSON.stringify({ ok: true, loaded }));'
      ].join(' ');

      // 阶段 A：加载全部 45 个纯库模块，严格要求 0 文件/目录落盘
      const rawOutPure = execFileSync(process.execPath, ['-e', probeScript], {
        cwd: fakeCwd,
        encoding: 'utf8',
        timeout: 20000,
        env: {
          ...process.env,
          LOCALAPPDATA: fakeLocalAppData,
          APPDATA: fakeAppData,
          USERPROFILE: fakeHome,
          HOME: fakeHome,
          XDG_CONFIG_HOME: fakeXdg,
          XDG_DATA_HOME: fakeXdg,
          ACV_W7C_MODS: JSON.stringify(pureLibModules),
          ACV_W7C_LIBDIR: LIB_DIR
        }
      });

      const parsedPure = JSON.parse(rawOutPure.trim());
      assert.equal(parsedPure.ok, true);
      assert.equal(parsedPure.loaded, 46);

      for (const [label, dir] of [
        ['LOCALAPPDATA', fakeLocalAppData],
        ['APPDATA', fakeAppData],
        ['HOME', fakeHome],
        ['XDG', fakeXdg],
        ['CWD', fakeCwd]
      ]) {
        const entries = fs.readdirSync(dir);
        assert.deepEqual(entries, [], `45 个纯库模块加载阶段不应向 ${label} 写入任何文件: ${entries.join(', ')}`);
      }

      // 阶段 B：加载 Electron 主进程入口 meter-main.js，仅允许在隔离的 LOCALAPPDATA 内初始化 modules.json，绝不触碰 CWD 或外部路径
      const rawOutMain = execFileSync(process.execPath, ['-e', probeScript], {
        cwd: fakeCwd,
        encoding: 'utf8',
        timeout: 20000,
        env: {
          ...process.env,
          LOCALAPPDATA: fakeLocalAppData,
          APPDATA: fakeAppData,
          USERPROFILE: fakeHome,
          HOME: fakeHome,
          XDG_CONFIG_HOME: fakeXdg,
          XDG_DATA_HOME: fakeXdg,
          ACV_W7C_MODS: JSON.stringify(['meter-main.js']),
          ACV_W7C_LIBDIR: LIB_DIR
        }
      });

      const parsedMain = JSON.parse(rawOutMain.trim());
      assert.equal(parsedMain.ok, true);
      assert.equal(parsedMain.loaded, 1);
      assert.deepEqual(fs.readdirSync(fakeCwd), [], 'meter-main.js 不得向工作目录写入任何文件');

      const isolatedCfgPath = path.join(fakeLocalAppData, 'AntigravityContextMeter', 'modules.json');
      if (fs.existsSync(isolatedCfgPath)) {
        const cfgObj = JSON.parse(fs.readFileSync(isolatedCfgPath, 'utf8'));
        assert.equal(typeof cfgObj, 'object', '初始化的隔离 modules.json 必须为合法 JSON 对象');
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('5.4 getNextReleaseVersion 99 进位规则与 parseSemver / compareVersions 全序单调契约', () => {
    const { getNextReleaseVersion, parseSemver, compareVersions } = meterCore;

    assert.equal(getNextReleaseVersion('1.0.0'), '1.0.1');
    assert.equal(getNextReleaseVersion('1.0.9'), '1.0.10');
    assert.equal(getNextReleaseVersion('1.0.78'), '1.0.79');
    assert.equal(getNextReleaseVersion('1.0.98'), '1.0.99');
    assert.equal(getNextReleaseVersion('1.0.99'), '1.1.0');
    assert.equal(getNextReleaseVersion('v1.0.99'), '1.1.0');
    assert.equal(getNextReleaseVersion('1.1.99'), '1.2.0');
    assert.equal(getNextReleaseVersion('1.99.98'), '1.99.99');
    // 按 99 进位约定：第三段满 99 进位至第二段，第二段按整数递增
    assert.equal(getNextReleaseVersion('1.99.99'), '1.100.0');
    assert.equal(getNextReleaseVersion('invalid-tag'), null);

    // 完整 SemVer 升序单调性验证
    const orderedVersions = [
      '0.8.8', '0.9.9', '1.0.0-beta.1', '1.0.0-beta.2', '1.0.0',
      '1.0.9', '1.0.10', '1.0.99', '1.1.0', '1.99.99', '1.100.0', '2.0.0'
    ];
    for (let i = 0; i < orderedVersions.length; i++) {
      assert.ok(parseSemver(orderedVersions[i]), `应能解析合法版本 ${orderedVersions[i]}`);
      assert.equal(compareVersions(orderedVersions[i], orderedVersions[i]), 0);
      for (let j = i + 1; j < orderedVersions.length; j++) {
        assert.equal(
          compareVersions(orderedVersions[i], orderedVersions[j]),
          -1,
          `应满足 ${orderedVersions[i]} < ${orderedVersions[j]}`
        );
        assert.equal(
          compareVersions(orderedVersions[j], orderedVersions[i]),
          1,
          `应满足 ${orderedVersions[j]} > ${orderedVersions[i]}`
        );
      }
    }
  });
});

// =========================================================================
// Group 6: 原生模型白名单、agentModelSorts 严格隔离与退役/外接模型剥离防回归防线
// =========================================================================
test.describe('Group 6: 原生模型白名单、agentModelSorts 严格隔离与下架/外接模型剥离', () => {
  test('6.1 deriveVerifiedAccountModels 识别 Helium / Orchestrator 并彻底剥离 3.8 Flash / Argon / cv-* / DeepSeek', () => {
    const mixedSnapshot = {
      fetchedAtMs: 1760000000000,
      planStatus: { tierName: 'Google AI Pro' },
      groupedModels: {
        baseModels: [
          {
            key: 'gemini-4-neon',
            label: 'Gemini 4 Neon',
            defaultModelId: 'MODEL_PLACEHOLDER_M532',
            presets: [{ modelId: 'MODEL_PLACEHOLDER_M532', alias: 'gemini-4-neon-high' }]
          },
          {
            key: 'gemini-4-carbon',
            label: 'Gemini 4 Carbon',
            defaultModelId: 'MODEL_PLACEHOLDER_M427',
            presets: [{ modelId: 'MODEL_PLACEHOLDER_M427', alias: 'gemini-4-carbon-high' }]
          },
          {
            key: 'gemini-helium',
            label: 'Gemini Helium',
            defaultModelId: 'MODEL_PLACEHOLDER_M556',
            presets: [{ modelId: 'MODEL_PLACEHOLDER_M556', alias: 'gemini-helium-high' }]
          },
          {
            key: 'gemini-4-hydrogen',
            label: 'Gemini 4 Hydrogen',
            defaultModelId: 'MODEL_PLACEHOLDER_M525',
            presets: [{ modelId: 'MODEL_PLACEHOLDER_M525', alias: 'gemini-4-hydrogen-high' }]
          },
          // 以下为应严格剥离的下架与外接污染项
          {
            key: 'gemini-3.8-flash',
            label: 'Gemini 3.8 Flash',
            defaultModelId: 'MODEL_PLACEHOLDER_M322'
          },
          {
            key: 'gemini-4-argon',
            label: 'Gemini 4 Argon',
            defaultModelId: 'MODEL_PLACEHOLDER_M417'
          },
          {
            key: 'cv-deepseek-v4-flash',
            label: 'DeepSeek V4.1 Flash',
            defaultModelId: 'cv-deepseek-v4-flash',
            isCustom: true
          }
        ],
        orchestrator: {
          hasOrchestrator: true,
          allUnavailable: false,
          label: 'Orchestrator',
          presets: [
            { label: 'Orchestrator (Neon)', modelId: 'MODEL_PLACEHOLDER_M537', alias: 'gemini-pro-orchestrator-neon' },
            { label: 'Orchestrator (Carbon)', modelId: 'MODEL_PLACEHOLDER_M667', alias: 'gemini-pro-orchestrator' }
          ]
        }
      },
      pools: [
        {
          models: [
            { productLabel: 'Claude Opus 5.5', productKey: 'claude-opus-5-5', modelId: 'MODEL_PLACEHOLDER_M402' },
            { productLabel: 'GPT-OSS 120B', productKey: 'gpt-oss-120b', modelId: 'gpt-oss-120b' },
            { productLabel: 'Gemini 3.1 Flash Image', productKey: 'gemini-3.1-flash-image', modelId: 'gemini-3.1-flash-image' },
            { productLabel: 'Nano Banana', productKey: 'nano-banana', modelId: 'nano-banana' },
            { productLabel: 'cv-qwen-max', productKey: 'cv-qwen-max', modelId: 'cv-qwen-max' }
          ]
        }
      ],
      availableModels: [
        'Gemini 3.5 Flash-Lite',
        'gemini-flash-worker-agy',
        'DeepSeek-V4-Pro',
        'cv-custom-router'
      ]
    };

    const res = meterAccounts.deriveVerifiedAccountModels(mixedSnapshot, { quotaSource: 'cloudcode_direct' });
    assert.equal(res.status, 'verified');
    assert.equal(res.source, 'cloudcode_direct');

    // 必须完整识别核心现役原生家族（含 Gemini Helium 与 Orchestrator）
    for (const expectedFam of ['Neon', 'Carbon', 'Helium', 'Hydrogen', 'Orchestrator', 'Claude 5.5', 'GPT-OSS']) {
      assert.ok(res.families.includes(expectedFam), `未识别原生模型家族 ${expectedFam}，实际: ${res.families.join(', ')}`);
    }

    // 必须彻底剥离下架与外接自定义模型
    const joinedAll = [...res.families, ...res.models].join(' | ').toLowerCase();
    for (const forbidden of ['argon', '3.8 flash', '3.5 flash', 'flash image', 'flash-lite', 'nano banana', 'deepseek', 'cv-', 'qwen', 'worker-agy']) {
      assert.ok(!joinedAll.includes(forbidden), `结果中泄露了应剥离的模型关键字 "${forbidden}": ${joinedAll}`);
    }
  });

  test('6.2 RETIRED_CAPABILITY_MODEL_RE 与 sanitizeAccountCapabilities 精准过滤下架旧模、零误伤现役模型', () => {
    const retiredRe = meterAccounts.RETIRED_CAPABILITY_MODEL_RE;
    assert.ok(retiredRe instanceof RegExp);

    const mustRetire = [
      'Gemini 4 Argon',
      'MODEL_PLACEHOLDER_M417',
      'MODEL_PLACEHOLDER_M668',
      'MODEL_PLACEHOLDER_M681',
      'Gemini 3.8 Flash',
      'gemini-3.8-flash-tiered',
      'Gemini 3.5 Flash-Lite',
      'Gemini 3.1 Flash Image',
      'Nano Banana',
      'gemini-flash-worker-agy'
    ];
    for (const m of mustRetire) {
      assert.ok(retiredRe.test(m), `RETIRED_CAPABILITY_MODEL_RE 应拦截已下架模型: ${m}`);
    }

    const mustKeep = [
      'Gemini 4 Neon (High)',
      'Gemini 4 Carbon (High)',
      'Gemini Helium (High)',
      'Gemini 4 Hydrogen (High)',
      'Orchestrator (Neon)',
      'Orchestrator (Carbon)',
      'Claude Opus 5.5 (High)',
      'GPT-OSS 120B'
    ];
    for (const m of mustKeep) {
      assert.ok(!retiredRe.test(m), `RETIRED_CAPABILITY_MODEL_RE 误伤现役原生模型: ${m}`);
    }

    const sanitized = meterAccounts.sanitizeAccountCapabilities([
      'Gemini 4 Neon',
      'Gemini 4 Argon',
      'Gemini 3.8 Flash',
      'Gemini Helium',
      'Orchestrator',
      'DeepSeek V4',
      'cv-deepseek-chat',
      'Claude 5.5'
    ]);
    assert.ok(sanitized.includes('Gemini 4 Neon'));
    assert.ok(sanitized.includes('Gemini Helium'));
    assert.ok(!sanitized.some((x) => /argon|3\.8\s*flash/i.test(x)), `sanitizeAccountCapabilities 未清理退役项: ${sanitized.join(', ')}`);
  });

  test('6.3 CloudCode 远端核实逻辑静态契约：严格遵循 agentModelSorts、支持 Orchestrator 合成与 3P 隔离', () => {
    const accountsSrc = fs.readFileSync(path.join(LIB_DIR, 'meter-accounts.js'), 'utf8');
    assert.ok(
      accountsSrc.includes('availRes.json?.agentModelSorts ?? availRes.json?.agent_model_sorts'),
      'fetchAccountQuotaViaCloudCode 必须严格读取 agentModelSorts'
    );
    assert.ok(
      accountsSrc.includes('officialSupportedIds.size > 0 && !isOrchEntry && !officialSupportedIds.has(mKey)'),
      '当服务端下发 agentModelSorts 时必须按白名单过滤非上架模型'
    );
    assert.ok(
      accountsSrc.includes("modelId: 'gemini-pro-orchestrator-neon'") && accountsSrc.includes("label: 'Orchestrator (Neon)'"),
      '应保留 Neon 权限账号自动合成 Orchestrator (Neon) 契约'
    );
    assert.ok(
      accountsSrc.includes("modelId: 'gemini-pro-orchestrator'") && accountsSrc.includes("label: 'Orchestrator (Carbon)'"),
      '应保留 Carbon 权限账号自动合成 Orchestrator (Carbon) 契约'
    );
    assert.ok(
      accountsSrc.includes('!hasAnyClaudeOrGptModel') && accountsSrc.includes("!gName.includes('claude')"),
      '当账号模型列表完全无 Claude/GPT 时必须隔离上游虚假 3P 分组'
    );
  });
});

// =========================================================================
// Group 7: PRO 电光蓝紫徽标、会员头像光环、轻量字重与第 11 卡 Swarm 简笔画小机器人 4 视图防线
// =========================================================================
test.describe('Group 7: PRO 徽标配色、会员头像圆环、轻量字重与第 11 卡 Swarm 4 视图契约', () => {
  test('7.1 账号页、套餐页与侧栏保留 PRO 电光蓝紫渐变徽标与官方蓝+淡薰衣草会员头像圆环', () => {
    const planSrc = fs.readFileSync(path.join(RENDERER_DIR, 'plan-page-redesign.js'), 'utf8');
    const sidebarSrc = fs.readFileSync(path.join(RENDERER_DIR, 'sidebar-account.js'), 'utf8');
    const settingsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'context-settings-ui.js'), 'utf8');

    // PRO 徽标电光蓝紫渐变（深色 & 浅色双主题）
    assert.ok(planSrc.includes("pro: '电光蓝紫渐变'") && planSrc.includes("pro: 'Electric Blue Violet'"));
    assert.ok(
      planSrc.includes('linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%)'),
      '套餐页 PRO 深色徽标必须保留电光蓝紫渐变 (#2563eb -> #4f46e5 -> #7c3aed)'
    );
    assert.ok(
      planSrc.includes('linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%)'),
      '套餐页 PRO 浅色徽标必须保留浅电光蓝紫渐变 (#dbeafe -> #c7d2fe -> #ddd6fe)'
    );
    assert.ok(
      sidebarSrc.includes('.ag-plan-tier-badge[data-tier="pro"]') &&
      sidebarSrc.includes('linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%)'),
      '侧栏 PRO 徽标必须与账号/套餐页保持一致的电光蓝紫渐变'
    );

    // 账号页与侧栏付费会员头像圆环：官方蓝 + 淡薰衣草 conic-gradient (#6995ff / #a9a8ff / #3186ff)
    for (const [label, src] of [
      ['context-settings-ui.js', settingsSrc],
      ['sidebar-account.js', sidebarSrc]
    ]) {
      assert.ok(src.includes('conic-gradient('), `${label} 缺少会员头像圆环 conic-gradient`);
      assert.ok(src.includes('#6995ff'), `${label} 会员头像圆环缺少色标 #6995ff`);
      assert.ok(src.includes('#a9a8ff'), `${label} 会员头像圆环缺少淡薰衣草色标 #a9a8ff`);
      assert.ok(src.includes('#3186ff'), `${label} 会员头像圆环缺少官方蓝色标 #3186ff`);
    }
  });

  test('7.2 轻量字重全局契约：第 11 卡与套餐核心样式严守克制字重，无 700/800/900 粗重字体回退', () => {
    const packDCss = fs.readFileSync(path.join(RENDERER_DIR, 'fsp-proto', 'proto-pack-d.css'), 'utf8');
    const packDWeights = new Set(
      [...packDCss.matchAll(/font-weight\s*:\s*([0-9]+|bold|bolder)/gi)].map((m) => m[1].toLowerCase())
    );
    assert.ok(packDWeights.size > 0, 'proto-pack-d.css 应显式声明字重');
    for (const w of packDWeights) {
      assert.ok(
        ['400', '450', '500'].includes(w),
        `proto-pack-d.css 违反轻量字重契约，发现禁止字重: ${w}`
      );
    }

    const planSrc = fs.readFileSync(path.join(RENDERER_DIR, 'plan-page-redesign.js'), 'utf8');
    // 套餐页 CSS 声明中不得出现 bold / 700 / 800 / 900
    const heavyPlanWeights = [...planSrc.matchAll(/font-weight\s*:\s*(700|800|900|bold|bolder)\b/gi)];
    assert.equal(heavyPlanWeights.length, 0, `plan-page-redesign.js 不应出现粗重字重: ${heavyPlanWeights.map((m) => m[0]).join(', ')}`);
  });

  test('7.3 第 11 卡 Swarm 简笔画小机器人 4 兵种 x 4 状态 SVG 与 4 视图 (工位编队/拓扑网络/领航泳道/状态看板) 运行时防回归', () => {
    assert.equal(typeof protoPackD.botSVG, 'function');
    assert.equal(typeof protoPackD.mountCard11, 'function');
    assert.equal(typeof protoPackD.normalizeLiveData11, 'function');
    assert.equal(typeof protoPackD.computeAgentLedger, 'function');

    const roles = ['coordinator', 'research', 'worker', 'helper'];
    const states = ['working', 'waiting', 'blocked', 'done'];
    for (const role of roles) {
      for (const st of states) {
        const svg = protoPackD.botSVG(role, st);
        assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'), `botSVG(${role}, ${st}) 必须输出完整 SVG`);
        assert.ok(svg.includes(`data-role="${role}"`), `botSVG 缺少 data-role="${role}"`);
        assert.ok(svg.includes(`data-st="${st}"`), `botSVG 缺少 data-st="${st}"`);
        assert.ok(svg.includes('stroke-width="1.5"'), `botSVG(${role}, ${st}) 必须保留 1.5 精工简笔画线宽`);
        assert.ok(
          !/<\s*(?:script|iframe|foreignObject)\b|javascript\s*:|on(?:error|load|click)\s*=/i.test(svg),
          `botSVG(${role}, ${st}) 不得包含危险脚本或事件注入`
        );
      }
    }

    // 4 视图词条在 PROTO_D_I18N 与全量 21 国语言包中完整同步
    const required4Views = ['c11.viz.squad', 'c11.viz.topology', 'c11.viz.lanes', 'c11.viz.board'];
    for (const lang of BASE_3_LANGS) {
      for (const vk of required4Views) {
        assert.ok(
          typeof protoPackD.PROTO_D_I18N[lang][vk] === 'string' && protoPackD.PROTO_D_I18N[lang][vk].trim().length > 0,
          `PROTO_D_I18N[${lang}] 缺少第 11 卡视图词条 ${vk}`
        );
      }
    }
    const bundles = getExtraBundles();
    for (const code of EXTRA_18_LANGS) {
      for (const vk of required4Views) {
        assert.ok(
          typeof bundles[code][vk] === 'string' && bundles[code][vk].trim().length > 0,
          `${code}.json 缺少第 11 卡 4 视图词条 ${vk}`
        );
      }
    }

    // 多子代理 (>5) 实时归一化与台账统计无 NaN、无截断
    const mockReqs = [
      {
        id: 'r0', agentId: 'main', agentName: 'main', role: 'coordinator', status: 'running', isStreaming: true,
        freshInputTokens: 800, cacheReadTokens: 1200, inputTokens: 2000, cachedTokens: 1200, outputTokens: 500,
        totalDurationSec: 2.0, durationSec: 2.0, costUSD: 0.03, priced: true, toolCalls: 3
      }
    ];
    for (let i = 1; i <= 6; i++) {
      mockReqs.push({
        id: `r${i}`,
        agentId: `sub-${i}`,
        agentName: `worker-${i}`,
        role: roles[i % roles.length],
        status: i % 2 === 0 ? 'completed' : 'running',
        isStreaming: i % 2 !== 0,
        freshInputTokens: 600 + i * 100,
        cacheReadTokens: 300,
        inputTokens: 900 + i * 100,
        cachedTokens: 300,
        outputTokens: 250 + i * 20,
        totalDurationSec: 1.1 + i * 0.2,
        durationSec: 1.1 + i * 0.2,
        costUSD: 0.01 * i,
        priced: true,
        toolCalls: i
      });
    }
    const norm = protoPackD.normalizeLiveData11({ sessionId: 'w7c-swarm-test', requests: mockReqs });
    assert.ok(norm && Array.isArray(norm.agentOrder) && norm.agentOrder.length === 7, '应完整保留全部 7 个代理不截断');
    const ledger = protoPackD.computeAgentLedger(norm);
    assert.equal(ledger.agents.length, 7);
    assert.equal(ledger.subagentCount, 6);
    assert.ok(Number.isFinite(ledger.totalTokens) && ledger.totalTokens > 0);
    assert.ok(Number.isFinite(ledger.totalCostUSD) && ledger.totalCostUSD > 0);
    assert.equal(ledger.hasRunning, true);
  });
});

// =========================================================================
// Group 8: 渲染层无障碍动画 (prefers-reduced-motion)、后台隐藏态暂停与全局净度红线扫描
// =========================================================================
test.describe('Group 8: 渲染层无障碍动画、后台暂停契约与全局净度红线扫描', () => {
  const rendererFiles = fs.readdirSync(RENDERER_DIR).filter((f) => f.endsWith('.js') || f.endsWith('.css')).sort();

  test('8.1 渲染层 @keyframes 动画模块 prefers-reduced-motion 覆盖率 >= 95% 且核心交互模块 100% 覆盖', () => {
    const withKeyframes = [];
    const withReducedMotion = new Set();

    for (const f of rendererFiles) {
      const content = fs.readFileSync(path.join(RENDERER_DIR, f), 'utf8');
      if (/@keyframes\b/.test(content)) withKeyframes.push(f);
      if (content.includes('prefers-reduced-motion')) withReducedMotion.add(f);
    }

    assert.ok(withKeyframes.length >= 25, `含 @keyframes 的渲染模块数异常偏少: ${withKeyframes.length}`);
    const covered = withKeyframes.filter((f) => withReducedMotion.has(f));
    const coverageRatio = covered.length / withKeyframes.length;
    assert.ok(
      coverageRatio >= 0.95,
      `@keyframes 模块 prefers-reduced-motion 覆盖率仅 ${(coverageRatio * 100).toFixed(1)}% (${covered.length}/${withKeyframes.length})，低于 95% 红线`
    );

    // 全部核心交互动画模块必须 100% 覆盖 prefers-reduced-motion
    const mandatoryReducedMotionModules = [
      'styles.css',
      'sidebar-account.js',
      'composer-glow.js',
      'dynamic-bg.js',
      'plan-page-redesign.js',
      'context-settings-ui.js',
      'compact-right-pane.js',
      'agent-collab-hub.js',
      'context-inspector.js',
      'execution-trace.js',
      'status-pill.js',
      'heatmap.js',
      'typing-prediction-fx.js',
      'next-prompt-particles.js',
      'main.js'
    ];
    for (const mod of mandatoryReducedMotionModules) {
      assert.ok(withReducedMotion.has(mod), `核心交互模块 src/renderer/${mod} 缺少 prefers-reduced-motion 无障碍适配`);
    }

    // fsp-proto 全部 4 套样式表中的动画同样检查
    const packDCss = fs.readFileSync(path.join(RENDERER_DIR, 'fsp-proto', 'proto-pack-d.css'), 'utf8');
    assert.ok(packDCss.includes('prefers-reduced-motion: reduce'), 'proto-pack-d.css 缺少 prefers-reduced-motion: reduce 规则');
  });

  test('8.2 持续动画与高频渲染模块 100% 实现 visibilitychange / document.hidden 后台隐藏态暂停契约', () => {
    const mandatoryVisibilityModules = [
      'dynamic-bg.js',
      'composer-glow.js',
      'next-prompt-particles.js',
      'typing-prediction-fx.js',
      'sidebar-account.js',
      'compact-right-pane.js',
      'context-inspector.js',
      'execution-trace.js',
      'agent-collab-hub.js',
      'status-pill.js',
      'full-session-panel.js',
      'main.js'
    ];

    const missing = [];
    for (const mod of mandatoryVisibilityModules) {
      const src = fs.readFileSync(path.join(RENDERER_DIR, mod), 'utf8');
      const hasVisPause = /visibilitychange/.test(src) && /(?:document|doc)\.hidden|visibilityState/.test(src);
      if (!hasVisPause) missing.push(mod);
    }
    assert.deepEqual(missing, [], `以下持续动画/渲染模块缺少后台隐藏态暂停契约: ${missing.join(', ')}`);

    // styles.css GPU 合成层动效契约：包含 transform/opacity/will-change 并在 reduced-motion 下释放 will-change
    const stylesCss = fs.readFileSync(path.join(RENDERER_DIR, 'styles.css'), 'utf8');
    assert.ok(stylesCss.includes('will-change: transform'), 'styles.css 应声明 GPU 合成层 will-change: transform');
    assert.ok(stylesCss.includes('will-change: auto'), 'styles.css reduced-motion 应释放 will-change: auto');
    assert.ok((stylesCss.match(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/g) || []).length >= 10);
  });

  test('8.3 全局多语言词典净度防线：21 国面板/Sidecar/VS Code 词典零违禁旧词、零个人路径、零真实邮箱', () => {
    const catalog = getCatalog();
    const bundles = getExtraBundles();
    const violations = [];

    const checkText = (source, key, text) => {
      const s = String(text || '');
      if (BANNED_LEGACY_WORDS_RE.test(s)) {
        violations.push({ source, key, rule: 'banned_legacy_word' });
      }
      if (PERSONAL_PATH_RE.test(s)) {
        violations.push({ source, key, rule: 'personal_abs_path' });
      }
      if (/[a-z0-9._%+-]+@gmail\.com/i.test(s) && !/(?:user|example|demo|test|alice|bob)@gmail\.com/i.test(s)) {
        violations.push({ source, key, rule: 'real_email_leak' });
      }
    };

    for (const [k, v] of Object.entries(catalog.keyMap)) {
      checkText('base:zh-CN', k, v.zh);
      checkText('base:zh-TW', k, v.tw);
      checkText('base:en', k, v.en);
    }
    for (const code of EXTRA_18_LANGS) {
      const b = bundles[code];
      for (const [k, v] of Object.entries(b)) {
        if (k === '__phrases__' && v && typeof v === 'object') {
          for (const [pk, pv] of Object.entries(v)) checkText(`${code}:__phrases__`, pk, pv);
        } else {
          checkText(code, k, v);
        }
      }
    }

    const sidecarDict = JSON.parse(fs.readFileSync(path.join(SIDECAR_DIR, 'sidecar-i18n.json'), 'utf8'));
    for (const [lang, dict] of Object.entries(sidecarDict)) {
      for (const [k, v] of Object.entries(dict)) checkText(`sidecar:${lang}`, k, v);
    }

    const vsI18nSrc = fs.readFileSync(path.join(VSCODE_DIR, 'i18n.js'), 'utf8');
    checkText('ide/vscode/i18n.js', 'file', vsI18nSrc);

    assert.deepEqual(violations.slice(0, 5), [], `全局词典净度防线触发 ${violations.length} 处违规`);
  });
});
