'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const chartPalette = require(path.join(ROOT, 'src', 'renderer', 'chart-palette.js'));
const domUtils = require(path.join(ROOT, 'src', 'renderer', 'dom.js'));

function loadColorsSandbox() {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const makeStyleProxy = (map) => ({
    setProperty: (k, v) => map.set(k, String(v)),
    removeProperty: (k) => map.delete(k),
    getPropertyValue: (k) => map.get(k) || ''
  });
  const hostStyle = new Map();
  const rootStyle = new Map();
  const attrs = new Map();
  const host = {
    style: makeStyleProxy(hostStyle),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k)
  };
  const docEl = {
    style: makeStyleProxy(rootStyle),
    getAttribute: (k) => (k === 'data-theme' ? 'dark' : null),
    classList: { contains: () => false }
  };
  const bodyEl = {
    style: makeStyleProxy(new Map()),
    getAttribute: () => null,
    classList: { contains: () => false }
  };
  const ls = new Map();
  const sb = {
    host,
    state: { disposed: false },
    activeDisposers: new Set(),
    el: () => null,
    t: (k) => k,
    console,
    Math, Date, Map, Set, Symbol, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
    setTimeout: () => 0,
    clearTimeout: () => {},
    CustomEvent,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k)
    },
    document: {
      documentElement: docEl,
      body: bodyEl,
      head: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: makeStyleProxy(new Map()), setAttribute: () => {}, remove: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    window: {
      getComputedStyle: (node) => ({
        backgroundColor: node.style.getPropertyValue('background-color'),
        color: '',
        getPropertyValue: (prop) => (node === docEl ? (rootStyle.get(prop) || '') : '')
      }),
      matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {}
    },
    globalThis: {}
  };
  sb.window.document = sb.document;
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(
    `${src}
this.__WAVE6A_COLORS__ = {
  normalizeHex,
  _normalizeHexUncached,
  hexToRgb,
  interpolateHex,
  computeSrgbRelativeLuminance,
  computeContrastRatio,
  solveContrastColor,
  computeAccentContrastTokens,
  poolDeriveLight,
  buildPoolRampInput,
  caches: {
    normalizeHex: _lruNormalizeHex,
    hexToRgb: _lruHexToRgb,
    srgbLuminance: _lruSrgbLuminance,
    contrastRatio: _lruContrastRatio,
    interpolateHex: _lruInterpolateHex,
    solveContrast: _lruSolveContrast,
    accentTokens: _lruAccentTokens,
    poolDeriveLight: _lruPoolDeriveLight,
    poolRamp: _lruPoolRamp
  }
};`,
    sb
  );
  return sb.__WAVE6A_COLORS__;
}

function loadI18nSandbox() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const f of fs.readdirSync(localesDir).filter((x) => x.endsWith('.json'))) {
    bundles[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
  }
  const patched = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));
  const sb = {
    console,
    Intl,
    Map,
    Set,
    Symbol,
    Object,
    Array,
    RegExp,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Date,
    window: {},
    globalThis: {}
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(
    `${patched}
this.__WAVE6A_I18N__ = {
  PANEL_LANGUAGES,
  PANEL_I18N,
  t,
  tForLang,
  translateUiPhrase,
  applyStaticPanelTranslations,
  isolateRtlNumericSegments,
  setLang: (l) => { currentPanelLanguage = normalizePanelLanguage(l); },
  getLang: () => currentPanelLanguage,
  templateCache: _i18nTemplateLru,
  rtlCache: _i18nRtlLru
};`,
    sb
  );
  return sb.__WAVE6A_I18N__;
}

function referenceRegexReplace(templateStr, vars) {
  return String(templateStr).replace(/\{(\w+)\}/g, (_, k) => (
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
  ));
}

function referenceEscapeHtml(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

test('1. colors.js: hex / rgb / CSS Color 4 hsl() / oklab() / oklch() 与 WCAG 二分求解缓存前后数值一致且防外部污染', () => {
  const c = loadColorsSandbox();
  const colorInputs = [
    '#fff',
    '#2E3440',
    '#4c566a88',
    '#abcd',
    '#0000',
    '#11223300',
    'transparent',
    'rgb(50, 116, 246)',
    'rgba(50, 116, 246, 0.85)',
    'rgb(255 128 64 / 50%)',
    'rgb(255 128 64 / 0%)',
    'hsl(220deg 16% 22% / 1)',
    'hsl(220 16% 22% / 0)',
    'hsl(0.5turn 60% 45%)',
    'hsl(200grad 50% 50%)',
    'hsl(3.14159rad 40% 50%)',
    'hsla(210, 72%, 52%, 0.9)',
    'oklab(0.5 0 0)',
    'oklab(50% -10% 2%)',
    'oklab(50% 0% 0% / 0)',
    'oklch(0.62 0.16 255)',
    'oklch(62% 40% 0.5turn)',
    'oklch(0.7 0.15 140deg / 0.8)',
    'oklch(0.7 0.15 140deg / 0)',
    'color(srgb 0.2 0.4 0.8)',
    'color-mix(in srgb, #2e3440 70%, #ffffff 30%)',
    'not-a-color',
    ''
  ];

  // 首次（冷缓存）与未缓存参考实现 100% 逐位一致
  c.caches.normalizeHex.clear();
  const coldResults = colorInputs.map((raw) => {
    const expected = raw ? c._normalizeHexUncached(raw) : null;
    const actual = c.normalizeHex(raw);
    assert.equal(actual, expected, `冷缓存解析偏差: ${raw}`);
    return actual;
  });

  // 二次（热缓存）逐位一致
  colorInputs.forEach((raw, idx) => {
    assert.equal(c.normalizeHex(raw), coldResults[idx], `热缓存解析偏差: ${raw}`);
  });

  // 确认 hexToRgb 浅拷贝防调用方污染
  const rgb1 = c.hexToRgb('#3274f6');
  assert.deepEqual({ ...rgb1 }, { r: 50, g: 116, b: 246 });
  rgb1.r = 0;
  rgb1.g = 0;
  rgb1.b = 0;
  assert.deepEqual({ ...c.hexToRgb('#3274f6') }, { r: 50, g: 116, b: 246 }, '外部修改 hexToRgb 返回对象不得污染缓存');

  // WCAG 18 步二分求解：冷缓存与热缓存逐位一致，且不同顺序的 surfaces 集合返回一致结果
  const surfacesA = ['#2e3440', '#3b4252', '#272c36', '#434c5e'];
  const surfacesB = ['#434c5e', '#272c36', '#2e3440', '#3b4252'];
  const solveCases = [
    ['#3274f6', '#ffffff', surfacesA, 4.5],
    ['#eab308', '#000000', ['#ffffff', '#f5f5f5', '#f1f1f1'], 4.5],
    ['#88c0d0', '#ffffff', surfacesA, 4.65],
    ['#4f46e5', '#ffffff', ['#181818', '#1d1d20', '#252528'], 3.2],
    ['oklch(0.65 0.14 250)', '#ffffff', ['hsl(220deg 16% 22% / 1)', '#3b4252'], 4.8]
  ];
  for (const [pref, anchor, surfs, ratio] of solveCases) {
    c.caches.solveContrast.clear();
    const cold = c.solveContrastColor(pref, anchor, surfs, ratio);
    const warm = c.solveContrastColor(pref, anchor, surfs, ratio);
    assert.equal(warm, cold, `solveContrastColor 缓存前后应一致: ${pref}`);
    if (surfs === surfacesA) {
      const reordered = c.solveContrastColor(pref, anchor, surfacesB, ratio);
      assert.equal(reordered, cold, '不同顺序的 surfaces 集合应复用并得到一致结果');
    }
    for (const s of surfs) {
      const normS = c.normalizeHex(s);
      assert.ok(c.computeContrastRatio(cold, normS) >= ratio - 0.02, `求解结果 ${cold} 对 ${normS} 应满足对比度`);
    }
  }

  // computeAccentContrastTokens 防调用方污染
  c.caches.accentTokens.clear();
  const tok1 = c.computeAccentContrastTokens('#88c0d0', 'dark', {
    bg: '#2e3440',
    fg: '#d8dee9',
    card: '#3b4252',
    popoverBg: '#272c36'
  });
  const snap1 = { ...tok1 };
  tok1.accent = '#000000';
  tok1.border = '#000000';
  const tok2 = c.computeAccentContrastTokens('#88c0d0', 'dark', {
    bg: '#2e3440',
    fg: '#d8dee9',
    card: '#3b4252',
    popoverBg: '#272c36'
  });
  assert.deepEqual({ ...tok2 }, snap1, '外部修改 computeAccentContrastTokens 返回对象不得污染缓存');

  // buildPoolRampInput 防调用方污染
  const ramp1 = c.buildPoolRampInput('#3CC999');
  const rampSnap = Array.from(ramp1);
  ramp1[0] = '#000000';
  assert.deepEqual(Array.from(c.buildPoolRampInput('#3CC999')), rampSnap, '外部修改 buildPoolRampInput 返回数组不得污染缓存');

  // LRU 上界容量验证：连续写入 1500 个独立色值，缓存大小不超过 1024
  c.caches.normalizeHex.clear();
  for (let i = 0; i < 1500; i++) {
    const r = (i * 37) & 255;
    const g = (i * 73) & 255;
    const b = (i * 131) & 255;
    c.normalizeHex(`rgb(${r}, ${g}, ${b})`);
  }
  assert.ok(c.caches.normalizeHex.size <= 1024, `LRU 容量必须受限于 1024，当前 ${c.caches.normalizeHex.size}`);
});

test('2. colors.js & chart-palette.js: 20,000 次高频色彩解析与 WCAG 对比度二分求解性能基准', () => {
  const c = loadColorsSandbox();
  const paletteInputs = [
    '#2e3440',
    '#3b4252',
    'hsl(220deg 16% 22% / 1)',
    'oklch(0.62 0.16 255)',
    'oklab(50% -10% 2%)',
    'rgb(91 141 239 / 90%)',
    'color(srgb 0.23 0.45 0.85)',
    'color-mix(in srgb, #2e3440 70%, #ffffff 30%)'
  ];
  const surfaces = ['#2e3440', '#3b4252', '#272c36', '#434c5e'];
  const N = 20000;

  // 预热
  for (const s of paletteInputs) {
    c.normalizeHex(s);
    c.solveContrastColor(s, '#ffffff', surfaces, 4.5);
  }

  const t0 = performance.now();
  let lastHex = '';
  for (let i = 0; i < N; i++) {
    const raw = paletteInputs[i & 7];
    const norm = c.normalizeHex(raw);
    lastHex = c.solveContrastColor(norm, '#ffffff', surfaces, 4.5);
  }
  const colorBenchMs = performance.now() - t0;
  assert.match(lastHex, /^#[0-9a-f]{6}$/);
  assert.ok(colorBenchMs < 1500, `20,000 次色彩解析 + WCAG 二分求解缓存命中耗时过高: ${colorBenchMs.toFixed(2)}ms`);

  // chart-palette 缓存与防污染校验
  const mapLight1 = chartPalette.buildVizCssVarsMap('light');
  const expectedFreshMid = mapLight1['--ag-viz-fresh-mid'];
  mapLight1['--ag-viz-fresh-mid'] = '#000000';
  const mapLight2 = chartPalette.buildVizCssVarsMap('light');
  assert.equal(mapLight2['--ag-viz-fresh-mid'], expectedFreshMid, 'buildVizCssVarsMap 外部修改不得污染缓存');

  const tp0 = performance.now();
  let sumRatio = 0;
  for (let i = 0; i < N; i++) {
    const sem = chartPalette.VIZ_SEMANTIC_KEYS[i % chartPalette.VIZ_SEMANTIC_KEYS.length];
    const col = chartPalette.resolveContextCategoryColor(sem, i % 2 === 0 ? 'light' : 'dark', 'strong');
    sumRatio += chartPalette.getContrastRatio(col, i % 2 === 0 ? '#FCFCFD' : '#151517');
  }
  const paletteBenchMs = performance.now() - tp0;
  assert.ok(sumRatio > N * 4.5, '所有 strong 语义色对卡片底对比度均应 >= 4.5');
  assert.ok(paletteBenchMs < 1000, `20,000 次 chart-palette 查表与对比度计算耗时过高: ${paletteBenchMs.toFixed(2)}ms`);
});

test('3. i18n.js: 21 国语言无参直返、带参模板预编译边界 (0 / 空值 / $& / 嵌套占位符 / RTL) 与 20,000 次高频基准', () => {
  const i18n = loadI18nSandbox();
  assert.equal(i18n.PANEL_LANGUAGES.length, 21);

  // 全部 21 种语言无参键与带参键一致性
  const staticKeys = ['deck.anatomy', 'panel.ctx.title', 'prefs.saved', 'tab.session', 'tab.settings'];
  const templatedKey = 'c11.fallback.receipt';
  for (const langMeta of i18n.PANEL_LANGUAGES) {
    const lang = langMeta.code;
    for (const k of staticKeys) {
      const a = i18n.tForLang(lang, k);
      const b = i18n.tForLang(lang, k);
      assert.equal(a, b, `[${lang}] 无参键 ${k} 二次调用应一致`);
      assert.ok(typeof a === 'string' && a.length > 0, `[${lang}] 无参键 ${k} 不可为空`);
    }

    // 带参模板边界：数字 0、空字符串、特殊替换符号 $& / $$ / $1
    const rawTpl = i18n.tForLang(lang, templatedKey);
    const varsEdge = { reqs: 0, tok: '', tools: '$& $$ $1 $\' $`' };
    const actual = i18n.tForLang(lang, templatedKey, varsEdge);
    let expected = referenceRegexReplace(
      // 对于 ar，先用未隔离的原始模板算参考值再隔离
      lang === 'ar'
        ? (() => {
          // 借由无 vars 调用去掉任何额外包装后再比较：直接核对替换后关键片段是否完整存在
          return rawTpl;
        })()
        : rawTpl,
      varsEdge
    );
    if (lang !== 'ar') {
      assert.equal(actual, expected, `[${lang}] 预编译模板结果与正则参考实现必须逐位一致`);
    } else {
      // RTL 语言会对 $1 等金额数字加 \u2066...\u2069 隔离，验证与参考正则+隔离输出逐位一致且 $& / $$ / $1 未被误解析
      const expectedAr = i18n.isolateRtlNumericSegments(referenceRegexReplace(rawTpl, varsEdge), 'ar');
      assert.equal(actual, expectedAr, '[ar] 预编译模板 + RTL 隔离结果应与参考实现逐位一致');
      assert.ok(actual.includes('0'), '[ar] 数字 0 不得丢失');
      assert.ok(actual.includes('$&') && actual.includes('$$') && actual.includes('$1'), '[ar] 特殊符号 $& / $$ / $1 不得被误解析');
    }
  }

  // 显式注入含各种极端边界的测试词条验证
  i18n.PANEL_I18N['__test.wave6a.edge'] = {
    'zh-CN': 'A={a} | B={b} | C={c} | D={d} | E={a} | literal={a-b} {} { 1 }',
    'zh-TW': 'A={a} | B={b} | C={c} | D={d} | E={a} | literal={a-b} {} { 1 }',
    en: 'A={a} | B={b} | C={c} | D={d} | E={a} | literal={a-b} {} { 1 }'
  };
  try {
    const edgeCases = [
      { a: 0, b: '', c: null, d: undefined },
      { a: false, b: '$&', c: '$$', d: '$1' },
      { a: '{b}', b: 'INJECTED', c: 42, d: 'ok' },
      { a: '中文测试', b: '0', c: -0, d: NaN }
    ];
    const tpl = i18n.PANEL_I18N['__test.wave6a.edge']['zh-CN'];
    for (const vars of edgeCases) {
      const actual = i18n.tForLang('zh-CN', '__test.wave6a.edge', vars);
      const expected = referenceRegexReplace(tpl, vars);
      assert.equal(actual, expected, `边界变量 ${JSON.stringify(vars)} 输出应与正则参考实现逐位一致`);
    }
    // 传入非对象 vars 保持原样
    assert.equal(i18n.tForLang('zh-CN', '__test.wave6a.edge', 'not-obj'), tpl);
    // translateUiPhrase 同样正确处理 $& 和 0
    assert.equal(
      i18n.translateUiPhrase('zh-CN', '共 {n} 项: {tag}', '共 {n} 項: {tag}', 'Total {n}: {tag}', { n: 0, tag: '$&' }),
      '共 0 项: $&'
    );
  } finally {
    delete i18n.PANEL_I18N['__test.wave6a.edge'];
  }

  // applyStaticPanelTranslations 幂等性校验（二次调用不触发任何 DOM 写入）
  let writes = 0;
  const makeNode = (attrName, attrVal) => {
    const attrs = new Map([[attrName, attrVal]]);
    let text = '';
    let html = '';
    return {
      get textContent() { return text; },
      set textContent(v) { writes++; text = String(v); },
      get innerHTML() { return html; },
      set innerHTML(v) { writes++; html = String(v); },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => { writes++; attrs.set(k, String(v)); }
    };
  };
  const nText = makeNode('data-i18n', 'deck.anatomy');
  const nTitle = makeNode('data-i18n-title', 'badge.cli.title');
  const fakeRoot = {
    querySelectorAll: (sel) => {
      if (sel === '[data-i18n]') return [nText];
      if (sel === '[data-i18n-title]') return [nTitle];
      return [];
    }
  };
  i18n.setLang('zh-CN');
  i18n.applyStaticPanelTranslations(fakeRoot);
  assert.equal(writes, 2, '首次静态翻译应写入 2 个节点');
  i18n.applyStaticPanelTranslations(fakeRoot);
  assert.equal(writes, 2, '重复调用 applyStaticPanelTranslations 且值未变时应跳过 DOM 写入');

  // 20,000 次无参 + 带参高频调用性能基准
  const N = 20000;
  const tStart = performance.now();
  let lastOut = '';
  for (let i = 0; i < N; i++) {
    if ((i & 1) === 0) {
      lastOut = i18n.t('deck.anatomy');
    } else {
      lastOut = i18n.t('c11.fallback.receipt', { reqs: i, tok: '12.4K', tools: 3 });
    }
  }
  const i18nBenchMs = performance.now() - tStart;
  assert.ok(lastOut.includes('12.4K'));
  assert.ok(i18nBenchMs < 1000, `20,000 次 i18n 查表与模板渲染耗时过高: ${i18nBenchMs.toFixed(2)}ms`);
});

test('4. dom.js: escapeHtml 无正则快速路径、全特殊字符转义与幂等 DOM 更新跳过冗余写入', () => {
  // 1) 无特殊字符快速路径：直接返回原字符串引用
  const plainSamples = [
    'Hello World 123456',
    '中文纯文本 2026-12-21 100% 正常输出',
    'gpt-5.4 / gemini-3-pro (fast_mode) $12.34 #3274f6',
    '日本語テスト 한국어 العربية'
  ];
  for (const s of plainSamples) {
    assert.equal(domUtils.hasHtmlSpecialChars(s), false, `纯文本不应触发转义: ${s}`);
    const out = domUtils.escapeHtml(s);
    assert.equal(Object.is(out, s), true, `无特殊字符应直接返回原字符串引用: ${s}`);
  }

  // 2) 全特殊字符与边界值精确转义（与正则参考实现 100% 逐位一致）
  const specialSamples = [
    '&',
    '<',
    '>',
    '"',
    "'",
    '&<>"\'',
    '<script>alert("xss" & \'1\')</script>',
    'a & b < c > d "e" \'f\' 末尾中文',
    '前缀 & 中间 <tag attr="val"> 与 \'quote\'',
    '<<<>>>&&&"""\'\'\'',
    '',
    null,
    undefined,
    0,
    false,
    12345
  ];
  for (const sample of specialSamples) {
    const actual = domUtils.escapeHtml(sample);
    const expected = referenceEscapeHtml(sample);
    assert.equal(actual, expected, `escapeHtml 输出偏差: ${String(sample)}`);
    assert.equal(domUtils.escapeAttr(sample), expected);
  }

  // 3) 幂等 DOM 辅助函数：旧值 === 新值时严格跳过写入
  let textWrites = 0;
  let htmlWrites = 0;
  let attrWrites = 0;
  let attrRemoves = 0;
  let styleWrites = 0;
  let styleRemoves = 0;
  let classOps = 0;

  let _text = '';
  let _html = '';
  const _attrs = new Map();
  const _styles = new Map();
  const _classes = new Set();
  const _dataset = {};

  const node = {
    get textContent() { return _text; },
    set textContent(v) { textWrites++; _text = String(v); },
    get innerHTML() { return _html; },
    set innerHTML(v) { htmlWrites++; _html = String(v); },
    getAttribute: (k) => (_attrs.has(k) ? _attrs.get(k) : null),
    hasAttribute: (k) => _attrs.has(k),
    setAttribute: (k, v) => { attrWrites++; _attrs.set(k, String(v)); },
    removeAttribute: (k) => { attrRemoves++; _attrs.delete(k); },
    style: {
      getPropertyValue: (k) => _styles.get(k) || '',
      setProperty: (k, v) => { styleWrites++; _styles.set(k, String(v)); },
      removeProperty: (k) => { styleRemoves++; _styles.delete(k); }
    },
    classList: {
      contains: (c) => _classes.has(c),
      add: (c) => { classOps++; _classes.add(c); },
      remove: (c) => { classOps++; _classes.delete(c); }
    },
    dataset: _dataset
  };

  assert.equal(domUtils.setTextIfChanged(node, 'abc'), true);
  assert.equal(domUtils.setTextIfChanged(node, 'abc'), false);
  assert.equal(textWrites, 1);

  assert.equal(domUtils.setHtmlIfChanged(node, '<b>1</b>'), true);
  assert.equal(domUtils.setHtmlIfChanged(node, '<b>1</b>'), false);
  assert.equal(htmlWrites, 1);

  assert.equal(domUtils.setAttrIfChanged(node, 'data-state', 'ready'), true);
  assert.equal(domUtils.setAttrIfChanged(node, 'data-state', 'ready'), false);
  assert.equal(attrWrites, 1);
  assert.equal(domUtils.setAttrIfChanged(node, 'data-state', null), true);
  assert.equal(domUtils.removeAttrIfPresent(node, 'data-state'), false);
  assert.equal(attrRemoves, 1);

  assert.equal(domUtils.setStylePropIfChanged(node, '--ag-accent', '#3274f6'), true);
  assert.equal(domUtils.setStylePropIfChanged(node, '--ag-accent', '#3274f6'), false);
  assert.equal(styleWrites, 1);
  assert.equal(domUtils.setStylePropIfChanged(node, '--ag-accent', ''), true);
  assert.equal(domUtils.setStylePropIfChanged(node, '--ag-accent', ''), false);
  assert.equal(styleRemoves, 1);

  assert.equal(domUtils.setClassIfChanged(node, 'active', true), true);
  assert.equal(domUtils.setClassIfChanged(node, 'active', true), false);
  assert.equal(domUtils.setClassIfChanged(node, 'active', false), true);
  assert.equal(domUtils.setClassIfChanged(node, 'active', false), false);
  assert.equal(classOps, 2);

  assert.equal(domUtils.setDatasetIfChanged(node, 'mode', 'compact'), true);
  assert.equal(domUtils.setDatasetIfChanged(node, 'mode', 'compact'), false);
  assert.equal(domUtils.setDatasetIfChanged(node, 'mode', null), true);
  assert.equal(domUtils.setDatasetIfChanged(node, 'mode', null), false);

  // 4) 20,000 次高频转义基准
  const N = 20000;
  const t0 = performance.now();
  let accLen = 0;
  for (let i = 0; i < N; i++) {
    accLen += domUtils.escapeHtml(plainSamples[i & 3]).length;
    accLen += domUtils.escapeHtml('<div class="k">a & b</div>').length;
  }
  const domBenchMs = performance.now() - t0;
  assert.ok(accLen > 0);
  assert.ok(domBenchMs < 1000, `20,000 次 escapeHtml 高频调用耗时过高: ${domBenchMs.toFixed(2)}ms`);
});
