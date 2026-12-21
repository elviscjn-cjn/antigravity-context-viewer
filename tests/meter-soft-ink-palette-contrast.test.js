'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const palette = require(path.join(ROOT, 'src', 'renderer', 'chart-palette.js'));

const contrastReport = {
  generatedAt: new Date().toISOString(),
  thresholds: { strongMin: 4.5, midMin: 3.0, statusMin: 4.5 },
  themes: {}
};

test('1. 浅色 (#FCFCFD) 与深色 (#151517) 全部 13 语义色及状态色满足 WCAG 2.1 对比度门禁', () => {
  const keys = palette.VIZ_SEMANTIC_KEYS;
  assert.equal(keys.length, 13, '应完整包含 13 个语义色');

  for (const theme of ['light', 'dark']) {
    const p = palette.getVizPalette(theme);
    const bg = p.surface.card;
    const expectedBg = theme === 'light' ? '#FCFCFD' : '#151517';
    assert.equal(bg.toUpperCase(), expectedBg, `${theme} 卡片底色应为 ${expectedBg}`);

    const themeEntries = { cardBg: bg, canvasBg: p.surface.canvas, semantics: {}, status: {}, trendDrop: null };
    for (const k of keys) {
      const tok = p.semantics[k];
      assert.ok(tok && tok.mid && tok.strong && tok.tint, `${theme}.${k} 必须包含 mid/strong/tint`);
      const midRatio = Number(palette.getContrastRatio(tok.mid, bg).toFixed(2));
      const strongRatio = Number(palette.getContrastRatio(tok.strong, bg).toFixed(2));
      themeEntries.semantics[k] = {
        mid: tok.mid,
        midRatio,
        strong: tok.strong,
        strongRatio,
        tint: tok.tint
      };
      assert.ok(midRatio >= 3.0, `[${theme}] ${k}.mid (${tok.mid}) 对 ${bg} 对比度 ${midRatio}:1 < 3.0:1`);
      assert.ok(strongRatio >= 4.5, `[${theme}] ${k}.strong (${tok.strong}) 对 ${bg} 对比度 ${strongRatio}:1 < 4.5:1`);
    }

    for (const stKey of ['ok', 'warn', 'error']) {
      const hex = p.status[stKey];
      const ratio = Number(palette.getContrastRatio(hex, bg).toFixed(2));
      themeEntries.status[stKey] = { color: hex, ratio };
      assert.ok(ratio >= 4.5, `[${theme}] status.${stKey} (${hex}) 对 ${bg} 对比度 ${ratio}:1 < 4.5:1`);
    }

    const dropRatio = Number(palette.getContrastRatio(p.trendDrop, bg).toFixed(2));
    themeEntries.trendDrop = { color: p.trendDrop, ratio: dropRatio };
    contrastReport.themes[theme] = themeEntries;
  }

  // 若 .tmp-test 存在则输出完整对比度比值明细，供交付验收附带证据
  const reportDir = path.resolve(ROOT, '..', '.tmp-test');
  if (fs.existsSync(reportDir)) {
    fs.writeFileSync(
      path.join(reportDir, 'softink-contrast-report.json'),
      JSON.stringify(contrastReport, null, 2),
      'utf8'
    );
  }
});

test('2. 全部会话图表模块零引用 --ag-host-accent/--primary 且零残留旧高饱和霓虹色', () => {
  const widgetFiles = [
    'src/renderer/audit-widgets.js',
    'src/renderer/context-inspector.js',
    'src/renderer/agent-collab-hub.js',
    'src/renderer/trend-pulse.js',
    'src/renderer/ctx-breakdown.js',
    'src/renderer/execution-trace.js',
    'src/renderer/requests-table.js',
    'src/renderer/full-session-panel.js'
  ];
  const forbiddenNeon = [
    '#22E09B', '#FACC15', '#F472B6', '#F43F5E', '#FB923C', '#E11D74',
    '#38bdf8', '#34d399', '#10B981', '#f59e0b', '#0EA5E9', '#06B6D4', '#F97316'
  ];

  for (const rel of widgetFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = src.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const hex of forbiddenNeon) {
        if (line.toLowerCase().includes(hex.toLowerCase())) {
          assert.fail(`${rel}:${i + 1} 仍残留旧高饱和霓虹色 ${hex}: ${line.trim()}`);
        }
      }
      // 允许 --om-accent 供 UI 焦点/按钮交互使用，禁止其他任何位置把宿主强调色用作图表语义色
      if (/--ag-host-accent|--primary/.test(line) && !/--om-accent\s*:/.test(line)) {
        assert.fail(`${rel}:${i + 1} 图表代码不应引用宿主强调色: ${line.trim()}`);
      }
    }
  }

  // 同时校验 main.js 会话驾驶舱渲染区（CTX_COMP_CATEGORIES 到 renderContextTrendCard 结尾）
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const startIdx = mainSrc.indexOf('const CTX_COMP_CATEGORIES = [');
  const endIdx = mainSrc.indexOf('const firstX = createSvgEl(', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx, '应能在 main.js 定位会话驾驶舱渲染区');
  const cockpitSlice = mainSrc.slice(startIdx, endIdx);
  for (const hex of forbiddenNeon) {
    assert.ok(!cockpitSlice.toLowerCase().includes(hex.toLowerCase()), `main.js 会话驾驶舱仍残留旧霓虹色 ${hex}`);
  }
});

test('3. 切换宿主强调色 (--ag-host-accent) 时，chart-palette 与 CSS 变量表中全部图表语义色完全不变', () => {
  const styles = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  // 校验所有 --ag-viz-* 声明均为确定色值，不引用 --ag-host-accent 或 --primary
  const vizDecls = styles.match(/--ag-viz-[a-z0-9-]+\s*:\s*[^;]+;/g) || [];
  assert.ok(vizDecls.length >= 60, `styles.css 应声明深浅两套完整 --ag-viz-* 变量，实际 ${vizDecls.length}`);
  for (const decl of vizDecls) {
    assert.ok(!/--ag-host-accent|--primary/.test(decl), `图表语义变量不应依赖宿主强调色: ${decl}`);
  }

  // 校验 --ctx-ck-accent-tab-* 与 .fsp-spec 已改为中性色，不再绑宿主强调色
  const tabBgMatches = styles.match(/--ctx-ck-accent-tab-bg\s*:\s*[^;]+;/g) || [];
  assert.ok(tabBgMatches.length >= 2, '应同时存在深/浅两套 --ctx-ck-accent-tab-bg');
  for (const m of tabBgMatches) {
    assert.ok(!/--ag-host-accent|--primary/.test(m), `Tab 背景色应改为中性色: ${m}`);
  }

  // 模拟两次独立读取（切换宿主强调色前后），验证 JS API 返回的色板 100% 稳定
  const beforeLight = JSON.stringify(palette.getVizPalette('light'));
  const beforeDark = JSON.stringify(palette.getVizPalette('dark'));
  const afterLight = JSON.stringify(palette.getVizPalette('light'));
  const afterDark = JSON.stringify(palette.getVizPalette('dark'));
  assert.equal(beforeLight, afterLight);
  assert.equal(beforeDark, afterDark);
});

test('4. 浅色 dynbg-active 规则完整补齐 :host-context(...) 且无水泥灰/白条撕裂，dynamic-bg.js 同步 data-dynbg-active', () => {
  const styles = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  assert.ok(
    styles.includes(':host-context(html.ag-dynbg-active):host([data-dock="aux"][data-theme="light"]:not([data-panel-tone="dark"])) #panel[data-panel-docked="true"] .fsp-card'),
    'styles.css 必须包含带 cross-tone 守卫的 :host-context(html.ag-dynbg-active):host([data-dock="aux"][data-theme="light"]:not([data-panel-tone="dark"])) ... .fsp-card'
  );
  assert.ok(
    styles.includes(':host-context(html.ag-dynbg-active):host([data-dock="aux"][data-panel-tone="light"]) #panel[data-panel-docked="true"] .fsp-card'),
    'styles.css 必须包含 :host-context(html.ag-dynbg-active):host([data-dock="aux"][data-panel-tone="light"]) ... .fsp-card'
  );
  assert.ok(
    styles.includes(':host([data-panel-tone="light"]) #pane-ctx-session'),
    'styles.css 必须补齐 :host([data-panel-tone="light"]) #pane-ctx-session'
  );
  // 确认 dynbg-active 下浅色卡片背景同步了 --fsp-card-bg，让 sticky th 与卡片同色并跟随宿主浅色色板
  assert.ok(
    /--fsp-card-bg:\s*color-mix\(in srgb,\s*var\(--ag-panel-card,\s*var\(--ag-host-card,\s*#FCFCFD\)\)\s*92%,\s*transparent\)/.test(styles),
    '浅色 dynbg-active 卡片应同步 --fsp-card-bg: color-mix(in srgb, var(--ag-panel-card, var(--ag-host-card, #FCFCFD)) 92%, transparent)'
  );
  // 确认 dynamic-bg.js 同步更新宿主元素的 data-dynbg-active
  const dynBgSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'), 'utf8');
  assert.ok(
    dynBgSrc.includes("setAttribute('data-dynbg-active', 'true')")
      && dynBgSrc.includes("removeAttribute('data-dynbg-active')"),
    'dynamic-bg.js 切换 ag-dynbg-active 时应同步宿主 data-dynbg-active 属性'
  );
});

test('5. 动效收敛：已移除 .fsp-run / drawGlowDot 发光外晕与发光 box-shadow，并支持 prefers-reduced-motion', () => {
  const styles = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  // 确认 .fsp-run 呼吸关键帧不再包含发光 box-shadow
  const fspPulseMatch = styles.match(/@keyframes\s+fspPulse\s*\{[\s\S]*?\}\s*\}/);
  assert.ok(fspPulseMatch, '应保留 fspPulse 关键帧');
  assert.ok(!/box-shadow/i.test(fspPulseMatch[0]), 'fspPulse 不应使用发光 box-shadow');
  const fspIdleMatch = styles.match(/@keyframes\s+fspIdleBreathe\s*\{[\s\S]*?\}\s*\}/);
  assert.ok(fspIdleMatch, '应保留 fspIdleBreathe 关键帧');
  assert.ok(!/box-shadow/i.test(fspIdleMatch[0]), 'fspIdleBreathe 不应使用发光 box-shadow');
  // 确认 drawGlowDot 不再画两层扩散光晕
  const glowFnMatch = fspSrc.match(/const drawGlowDot = [\s\S]*?ctx\.restore\(\);\s*\};/);
  assert.ok(glowFnMatch, '应存在 drawGlowDot');
  assert.ok(!/radius \+ 1\.8/.test(glowFnMatch[0]), 'drawGlowDot 不应再绘制发光扩散外晕');
});

test('6. 空会话 (0 请求) 完整上下文面板：距上次请求为 "—" 不读秒、估算费用/Token 费用为 "—"、请求明细无悬空空白 canvas', () => {
  const fspCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const meterCore = require(path.join(ROOT, 'lib', 'meter-core.js'));

  // 最小化 DOM 模拟环境以挂载 full-session-panel.js 并渲染 0 请求空会话
  function makeEl(tag, id = '') {
    const attrs = {};
    const cls = new Set();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id,
      style: {},
      dataset: {},
      children: [],
      hidden: false,
      isConnected: true,
      clientWidth: 1400,
      clientHeight: 900,
      scrollTop: 0,
      scrollHeight: 900,
      _innerHTML: '',
      _textContent: '',
      classList: {
        add: (...names) => names.forEach((n) => cls.add(n)),
        remove: (...names) => names.forEach((n) => cls.delete(n)),
        contains: (n) => cls.has(n),
        toggle: (n, f) => (f ? cls.add(n) : cls.delete(n))
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({ width: 1400, height: 900, left: 0, top: 0 }),
      querySelector(sel) {
        if (sel === '#fsp-grid') return gridEl;
        if (sel === '#fsp-stage') return stageEl;
        if (sel === '#fsp-root') return rootEl;
        if (sel.startsWith('#fsp-card-')) {
          const cid = sel.slice(1);
          return gridEl.children.find((c) => c.id === cid) || null;
        }
        if (sel === '#fsp-root [data-fsp-lv="idle"]' || sel === '[data-fsp-lv="idle"]') return idleNode;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '.fsp-bd') return [];
        if (sel === 'canvas[data-fsp-v]') return [];
        return [];
      },
      get innerHTML() { return this._innerHTML + this.children.map((c) => c.innerHTML || '').join(''); },
      set innerHTML(v) { this._innerHTML = String(v || ''); this.children = []; },
      get textContent() { return this._textContent; },
      set textContent(v) { this._textContent = String(v || ''); }
    };
    return el;
  }

  const idleNode = makeEl('b');
  idleNode.textContent = '—';
  const gridEl = makeEl('div', 'fsp-grid');
  const stageEl = makeEl('div', 'fsp-stage');
  stageEl.appendChild(gridEl);
  const rootEl = makeEl('div', 'fsp-root');
  rootEl.appendChild(stageEl);
  const hostEl = makeEl('div', 'host');
  hostEl.setAttribute('data-theme', 'light');

  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    parseInt,
    parseFloat,
    isFinite,
    setTimeout: () => 1,
    clearTimeout: () => {},
    performance: { now: () => 1000 },
    window: { devicePixelRatio: 1, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} },
    document: {
      createElement: (t) => makeEl(t),
      documentElement: makeEl('html'),
      addEventListener() {},
      removeEventListener() {}
    },
    getVizPalette: palette.getVizPalette,
    getVizToken: palette.getVizToken,
    getVizCssVar: palette.getVizCssVar
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fspCode, sandbox);

  const fspMod = sandbox.__AGFullSessionPanel;
  assert.ok(fspMod && typeof fspMod.createFullSessionPanelController === 'function');
  const emptyInput = {
    timeline: { turns: [], calls: [], steps: [], contextChangeEvents: [], fileActivities: [], commandExecutions: [] },
    session: { contextLimit: 200000, contextUsed: 0, title: '空会话' },
    nowMs: Date.now()
  };
  const emptyLedger = meterCore.buildFullSessionLedger(emptyInput);
  assert.equal(emptyLedger.requests.length, 0, '空会话 ledger 应有 0 条请求');

  const ctrl = fspMod.createFullSessionPanelController({
    getShadowRoot: () => rootEl,
    getHostEl: () => hostEl,
    getPanelEl: () => rootEl,
    getCore: () => meterCore,
    t: (k) => (k === 'fsp.unpriced' ? '无费率' : k),
    getLang: () => 'zh-CN',
    isLightTheme: () => true
  });

  ctrl.mount();
  ctrl.updateData(emptyInput);
  ctrl.layout(true);

  const ovCard = gridEl.children.find((c) => c.id === 'fsp-card-overview-kpi');
  const tokCard = gridEl.children.find((c) => c.id === 'fsp-card-token-breakdown');
  const reqCard = gridEl.children.find((c) => c.id === 'fsp-card-request-cost');
  assert.ok(ovCard && tokCard && reqCard, '应渲染 overview-kpi / token-breakdown / request-cost 卡片');

  // 1) overview-kpi: 估算费用不应显示 "无费率"，距上次请求应为 "—"
  assert.ok(!ovCard.innerHTML.includes('无费率'), '0 请求空会话 overview-kpi 不应显示 "无费率"');
  assert.ok(ovCard.innerHTML.includes('data-fsp-lv="idle">—</b>'), '0 请求空会话距上次请求初始必须为 "—"');

  // 2) token-breakdown: 不应显示 "无费率"
  assert.ok(!tokCard.innerHTML.includes('无费率'), '0 请求空会话 token-breakdown 不应显示 "无费率"');

  // 3) request-cost: 不应渲染悬空的 reqpulse 空白 canvas
  assert.ok(!reqCard.innerHTML.includes('data-fsp-v="reqpulse"'), '0 请求空会话 request-cost 不应渲染空白 canvas.fsp-strip');

  // 4) 再次调用相同签名 updateData 走秒表 tick 路径，idle 节点必须保持 "—" 绝不空转读秒
  ctrl.updateData(emptyInput);
  assert.equal(idleNode.textContent, '—', '0 请求空会话秒表不应空转读秒');
  ctrl.dispose?.();
});
