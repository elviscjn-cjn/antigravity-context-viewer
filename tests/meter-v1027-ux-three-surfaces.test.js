'use strict';

/**
 * v1.0.27 UX 自洽切片 2：原创三界面（Context Anatomy / Turn Stream / Full Studio）
 * 覆盖：
 * 1. Context Anatomy 容器查询（container-name: om-ctx）替换视口 @media，彻底解决大屏窄辅助栏错位挤压
 * 2. Context Anatomy 时间线与柱条全键盘步进（ArrowLeft / ArrowRight / Home / End）及焦点环
 * 3. Full Studio 320px~1600px 任意宽度与自定义列宽窄栏防溢出零虚空 + 抽屉窄栏防越界
 * 4. Full Studio 全屏 12 卡 Alt+左右切换、抽屉 req/step `[` `]` 步进、预设栏方向键漫游与零 crosshair/零 :has( 门禁
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const CORE = require('../lib/meter-core');
const CTX_INSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/context-inspector.js'), 'utf8');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');

function loadFspExports() {
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    window: {},
    document: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: CORE,
    ...CORE
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(FSP_SRC, ctx, { filename: 'full-session-panel.js' });
  return ctx.__AGFullSessionPanel || ctx.window.__AGFullSessionPanel;
}

test('2.1 Context Anatomy：容器查询替换视口 @media，补齐窄栏 780px/680px/380px 断点与高清焦点环', () => {
  assert.match(CTX_INSP_SRC, /container-type:\s*inline-size;\s*container-name:\s*deck om-ctx;/, '.om-ctx-scroll 必须声明 deck om-ctx 内联容器查询上下文');
  assert.equal(/@media\s*\(max-width:/.test(CTX_INSP_SRC), false, 'context-inspector.js 不得残留会导致大屏窄辅助栏失效的视口 @media (max-width: ...)');
  assert.match(CTX_INSP_SRC, /@container deck \(max-width:\s*780px\)/, '必须使用 @container deck (max-width:780px) 控制分栏退化单列');
  assert.match(CTX_INSP_SRC, /@container deck \(max-width:\s*680px\)/, '必须提供 680px 命令分栏单列断点');
  assert.match(CTX_INSP_SRC, /@container deck \(max-width:\s*380px\)/, '必须提供 380px 极窄栏 Beam 与负载行兜底');
  assert.match(CTX_INSP_SRC, /\.om-pulse:focus-visible,[\s\S]{0,320}outline:\s*1\.5px solid var\(--om-accent\)/, '交互柱条与按钮必须具备清晰 :focus-visible 焦点环');
});

test('2.2 Context Anatomy：时间线与柱条支持 ArrowLeft / ArrowRight / Home / End 键盘步进并同步详情卡', () => {
  assert.match(CTX_INSP_SRC, /let navigateTimelineByKey = \(\) => false;/, '时间线必须定义统一的键盘步进导航器');
  assert.match(CTX_INSP_SRC, /if \(key === 'ArrowLeft' \|\| key === 'ArrowUp'\) nextIdx = Math\.max\(0, curIdx - 1\);[\s\S]{0,280}else if \(key === 'End'\) nextIdx = barEntries\.length - 1;/, '必须完整处理 ArrowLeft / ArrowRight / ArrowUp / ArrowDown / Home / End 键盘步进');
  assert.match(CTX_INSP_SRC, /target\.scrollIntoView\?\.\(\{ inline: 'nearest', block: 'nearest' \}\)/, '键盘切步后必须自动滚入可视区');

  // 在轻量仿真 DOM 环境下真实驱动时间线按键事件验证状态同步
  function makeNode(tag) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      style: {},
      dataset: {},
      children: [],
      childNodes: [],
      parentElement: null,
      textContent: '',
      title: '',
      scrollLeft: 0,
      focused: false,
      scrolledIntoView: false,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev) {
        for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      },
      appendChild(c) {
        if (c && c.nodeType === 11) {
          for (const sub of [...(c.children || [])]) this.appendChild(sub);
          c.children = [];
          c.childNodes = [];
          return c;
        }
        c.parentElement = this;
        this.children.push(c);
        this.childNodes.push(c);
        return c;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (n != null) this.appendChild(n);
        }
      },
      replaceChildren(...nodes) {
        this.children = [];
        this.childNodes = [];
        for (const n of nodes) this.appendChild(n);
      },
      querySelector(sel) {
        const all = this.querySelectorAll(sel);
        return all[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (sel.startsWith('#') && c.id === sel.slice(1)) out.push(c);
            else if (sel.startsWith('[') && sel.endsWith(']')) {
              const inner = sel.slice(1, -1);
              const [ak, av] = inner.split('=');
              const val = c.getAttribute?.(ak);
              if (av ? val === av.replace(/^"|"$/g, '') : val !== null) out.push(c);
            }
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      getRootNode() { return fakeDoc; },
      cloneNode(deep = false) {
        const c = makeNode(this.tagName);
        c.textContent = this.textContent;
        for (const [k, v] of attrs.entries()) c.setAttribute(k, v);
        if (deep) {
          for (const ch of this.children) {
            if (typeof ch.cloneNode === 'function') c.appendChild(ch.cloneNode(true));
          }
        }
        return c;
      },
      scrollIntoView() { this.scrolledIntoView = true; },
      focus() { this.focused = true; },
      classList: {
        add(c) { classes.add(c); node.className = Array.from(classes).join(' '); },
        remove(c) { classes.delete(c); node.className = Array.from(classes).join(' '); },
        toggle(c, f) { if (f) classes.add(c); else classes.delete(c); node.className = Array.from(classes).join(' '); },
        contains(c) { return classes.has(c); }
      }
    };
    Object.defineProperty(node, 'ownerDocument', { get: () => fakeDoc });
    return node;
  }
  const fakeDoc = {
    nodeType: 9,
    head: makeNode('head'),
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt ?? ''), children: [], childNodes: [] }),
    createDocumentFragment: () => {
      const frag = makeNode('#fragment');
      frag.nodeType = 11;
      return frag;
    },
    querySelector(sel) { return this.head.querySelector(sel); }
  };
  const ctx = {
    console, Math, Date, Number, String, Boolean, Array, Object, Set, Map, JSON, RegExp,
    parseInt, parseFloat, isNaN, isFinite, setTimeout, clearTimeout,
    document: fakeDoc,
    window: {},
    __AGContextMeterCore: CORE,
    t: (k) => k
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CTX_INSP_SRC, ctx, { filename: 'context-inspector.js' });

  const container = makeNode('div');
  const now = Date.now();
  const res = ctx.renderContextInspectorInto(container, {
    lang: 'zh-CN',
    timeline: {
      turns: [
        { turnIndex: 1, preview: 'Turn 1', calls: [{ stepIndex: 2, turnIndex: 1, timestamp: now - 30000, inputTokens: 12000, cacheReadTokens: 8000, outputTokens: 900 }] },
        { turnIndex: 2, preview: 'Turn 2', calls: [{ stepIndex: 5, turnIndex: 2, timestamp: now - 20000, inputTokens: 18000, cacheReadTokens: 24000, outputTokens: 1100 }] },
        { turnIndex: 3, preview: 'Turn 3', calls: [{ stepIndex: 9, turnIndex: 3, timestamp: now - 10000, inputTokens: 22000, cacheReadTokens: 42000, outputTokens: 1500 }] }
      ]
    },
    modelLabel: 'Gemini 2.5 Pro',
    usedTokens: 64000,
    budgetTokens: 200000
  });
  assert.ok(res, 'renderContextInspectorInto 必须成功渲染');
  const chart = container.querySelector('[data-om-ctx-timeline-chart="true"]');
  const bars = container.querySelectorAll('[data-om-timeline-bar="true"]');
  const stepCard = container.querySelector('[data-om-step-detail="true"]');
  assert.ok(chart && bars.length === 3 && stepCard, '必须渲染出时间线图表、3 根柱条和单步详情卡');
  assert.equal(stepCard.getAttribute('data-selected-step'), '9', '默认选中最新一步 step 9');

  // ArrowLeft 退回到 step 5
  let prevented = false;
  chart.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(stepCard.getAttribute('data-selected-step'), '5', 'ArrowLeft 必须步进切换到 step 5');
  assert.equal(bars[1].getAttribute('aria-pressed'), 'true');
  assert.equal(bars[1].scrolledIntoView, true);

  // Home 跳至第一步 step 2，并把焦点移到目标柱条
  bars[1].dispatchEvent({ type: 'keydown', key: 'Home', preventDefault() {}, stopPropagation() {} });
  assert.equal(stepCard.getAttribute('data-selected-step'), '2', 'Home 必须直达首步 step 2');
  assert.equal(bars[0].focused, true, '在柱条上按 Home 必须将焦点同步移到首根柱条');

  // End 跳回末步 step 9
  bars[0].dispatchEvent({ type: 'keydown', key: 'End', preventDefault() {}, stopPropagation() {} });
  assert.equal(stepCard.getAttribute('data-selected-step'), '9', 'End 必须直达末步 step 9');
  assert.equal(bars[2].focused, true);

  // 等价快照轮询 update() 必须零冗余全量重绘，数据变化时立即触发重绘
  const baseRenderCount = res.getState().renderCount;
  res.update({
    lang: 'zh-CN',
    timeline: {
      turns: [
        { turnIndex: 1, preview: 'Turn 1', calls: [{ stepIndex: 2, turnIndex: 1, timestamp: now - 30000, inputTokens: 12000, cacheReadTokens: 8000, outputTokens: 900 }] },
        { turnIndex: 2, preview: 'Turn 2', calls: [{ stepIndex: 5, turnIndex: 2, timestamp: now - 20000, inputTokens: 18000, cacheReadTokens: 24000, outputTokens: 1100 }] },
        { turnIndex: 3, preview: 'Turn 3', calls: [{ stepIndex: 9, turnIndex: 3, timestamp: now - 10000, inputTokens: 22000, cacheReadTokens: 42000, outputTokens: 1500 }] }
      ]
    },
    modelLabel: 'Gemini 2.5 Pro',
    usedTokens: 64000,
    budgetTokens: 200000
  });
  assert.equal(res.getState().renderCount, baseRenderCount, '等价快照轮询不得触发冗余全量 DOM 重建');
  res.update({
    lang: 'zh-CN',
    timeline: {
      turns: [
        { turnIndex: 1, preview: 'Turn 1', calls: [{ stepIndex: 2, turnIndex: 1, timestamp: now - 30000, inputTokens: 12000, cacheReadTokens: 8000, outputTokens: 900 }] },
        { turnIndex: 2, preview: 'Turn 2', calls: [{ stepIndex: 5, turnIndex: 2, timestamp: now - 20000, inputTokens: 18000, cacheReadTokens: 24000, outputTokens: 1100 }] },
        { turnIndex: 3, preview: 'Turn 3', calls: [{ stepIndex: 9, turnIndex: 3, timestamp: now - 10000, inputTokens: 22000, cacheReadTokens: 42000, outputTokens: 2100 }] }
      ]
    },
    modelLabel: 'Gemini 2.5 Pro',
    usedTokens: 65000,
    budgetTokens: 200000
  });
  assert.equal(res.getState().renderCount, baseRenderCount + 1, '真实数据变化必须立即触发增量重绘');

  // 新建空白会话（0 轮 0 步）稳健渲染且零 NaN/Infinity
  const emptyContainer = makeNode('div');
  const emptyRes = ctx.renderContextInspectorInto(emptyContainer, { lang: 'zh-CN', timeline: { turns: [] }, usedTokens: 0, budgetTokens: 0 });
  assert.ok(emptyRes, '空白会话下 Context Anatomy 必须稳健渲染不抛错');
  const collectText = (n) => `${n.textContent || ''} ${(n.children || []).map(collectText).join(' ')}`;
  const emptyTxt = collectText(emptyContainer);
  assert.equal(/\bNaN\b|\bInfinity\b/.test(emptyTxt), false, '空白会话渲染文本绝不得出现 NaN 或 Infinity');
});

test('2.3 Full Studio：320px~1600px 全宽度零溢出防虚空、窄栏抽屉防越界与键盘导航闭环', () => {
  const fsp = loadFspExports();
  assert.ok(fsp && typeof fsp.computeFullPanelLayout === 'function', '必须导出 computeFullPanelLayout');

  // 逐档扫描 320px ~ 1600px（包含极端自定义列宽压缩）确保零右溢出与零右虚空
  const widths = [320, 380, 460, 580, 680, 820, 1024, 1280, 1600];
  for (const w of widths) {
    const out = fsp.computeFullPanelLayout({
      width: w,
      availHeight: 720,
      presetId: 'panorama',
      cardsCfg: fsp.FULL_PANEL_CARD_META.map((m) => ({ id: m.id, vis: true, span24: 12 })),
      panColShares: { M: [0.55, 0.45], L: [0.4, 0.35, 0.25] }
    });
    assert.ok(out && out.boxes, `宽度 ${w}px 必须返回有效布局`);
    let maxRight = 0;
    for (const [id, box] of Object.entries(out.boxes)) {
      assert.ok(box.x >= -0.5, `宽度 ${w}px 卡片 ${id} 左坐标不得越界: ${box.x}`);
      assert.ok(box.x + box.w <= w + 1.5, `宽度 ${w}px 卡片 ${id} 右边界不得超出容器宽 ${w}: ${box.x + box.w}`);
      if (box.x + box.w > maxRight) maxRight = box.x + box.w;
    }
    assert.ok(Math.abs(w - maxRight) <= 4, `宽度 ${w}px 卡片总占宽必须填满容器零虚空 (maxRight=${maxRight})`);
  }

  // 抽屉窄栏钳制、键盘导航与零 crosshair / 零 :has( 门禁
  assert.match(FSP_SRC, /const drW = Math\.min\(416,\s*Math\.max\(220,\s*Math\.min\(rootW - 8,\s*rootW\)\)\);/, '窄栏抽屉宽度必须受容器宽度钳制不越界');
  assert.match(FSP_SRC, /e\.altKey && !e\.ctrlKey && !e\.metaKey && !inInput && st\.fsId && \(e\.key === 'ArrowLeft' \|\| e\.key === 'ArrowRight'\)/, '全屏单卡模式必须支持 Alt+ArrowLeft / Alt+ArrowRight 切换 12 卡');
  assert.match(FSP_SRC, /!inInput && st\.drawerOpen && \(e\.key === '\[' \|\| e\.key === '\]'\)/, '抽屉聚焦 req/step 必须支持 [ / ] 快速前后步进');
  assert.match(FSP_SRC, /addL\(pbar,\s*'keydown',/, '预设栏必须支持 ArrowLeft / ArrowRight / Home / End 键盘漫游');
  assert.match(FSP_SRC, /data-fsp-sort="\$\{escHtml\(tableId\)\}:\$\{escHtml\(col\.key\)\}" tabindex="0"/, '可排序表头必须具备 tabindex="0" 可键盘聚焦');
  assert.match(FSP_SRC, /aria-sort="\$\{isSort \? \(sortCfg\.dir === 'asc' \? 'ascending' : 'descending'\) : 'none'\}"/, '可排序表头必须输出规范 aria-sort 状态');
  assert.match(FSP_SRC, /const sortTh = e\.target\?\.closest\?\.\('th\[data-fsp-sort\]'\);[\s\S]{0,320}toggleSort\(tid, colKey\);/, '可排序表头必须支持 Enter / Space 键盘触发排序');
  assert.match(FSP_SRC, /const fsBtn = e\.target\?\.closest\?\.\('#fsp-fsbar button'\);/, '全屏单卡切换条必须支持左右方向键键盘漫游');
  assert.match(CTX_INSP_SRC, /\.om-load:focus-visible,/, 'Context Anatomy 负载账本行必须具备 :focus-visible 焦点环');
  assert.match(CTX_INSP_SRC, /line\.setAttribute\('data-om-tree-key','ledger:' \+ id\);/, 'Context Anatomy 负载账本行必须绑定 data-om-tree-key');
  assert.match(CTX_INSP_SRC, /const allItems = ledger\.querySelectorAll \? Array\.from\(ledger\.querySelectorAll\('\[data-om-tree-key\]'\)\) : \[\];/, 'Context Anatomy 负载账本树节点必须支持 ArrowUp / ArrowDown 焦点漫游');
  assert.match(CTX_INSP_SRC, /b\.setAttribute\('aria-pressed', isAct \? 'true' : 'false'\);/, 'Context Anatomy 分段切换按钮必须具备 aria-pressed 语义并支持方向键漫游');
  assert.match(CTX_INSP_SRC, /function captureFocusSnapshot\(\)[\s\S]{0,2200}function restoreFocusSnapshot\(focusSnap\)/, 'Context Anatomy 重绘前后必须保持命令搜索框光标、分段器与树节点键盘焦点');
  assert.match(CTX_INSP_SRC, /data-om-tree-key/, 'Context Anatomy 树节点必须具备 data-om-tree-key 支持重绘保焦与方向键漫游');
  assert.match(CTX_INSP_SRC, /zoomBtn\.setAttribute\('aria-label', `\$\{copy\.zoomReset\} \(\$\{zTxt\}\)`\);/, 'Context Anatomy 缩放按钮必须同步动态 aria-label 与 aria-pressed');
  assert.match(CTX_INSP_SRC, /zoomBtn\.addEventListener\('keydown',/, 'Context Anatomy 缩放按钮必须支持 +/-/0 键盘直接缩放与复位');
  assert.match(CTX_INSP_SRC, /stepCard\.setAttribute\('aria-live', 'polite'\);/, 'Context Anatomy 单步详情卡必须具备 aria-live="polite" 播报步进变更');
  assert.match(CTX_INSP_SRC, /cTitle\.textContent = `\$\{copy\.cmdCardTitle\} · \$\{visCmds\.length\}\/\$\{snap\.commands\.length\}`;/, 'Context Anatomy 命令卡在过滤态必须实时展示命中比');
  for (const segKey of ['timeline-group', 'timeline-metric', 'timeline-value', 'browser-mode', 'event-filter', 'file-filter', 'cmd-filter']) {
    assert.ok(CTX_INSP_SRC.includes(`'${segKey}'`), `Context Anatomy 分段器 ${segKey} 必须绑定 segGroupKey 以支持跨重绘保焦`);
  }
  assert.match(CTX_INSP_SRC, /evCardTitle\.textContent = `\$\{copy\.eventsCardTitle\} · \$\{visEv\.length\}\/\$\{snap\.events\.length\}`;/, '事件卡筛选态必须实时显示命中比');
  assert.match(CTX_INSP_SRC, /fTitle\.textContent = `\$\{copy\.filesCardTitle\} · \$\{visFiles\.length\}\/\$\{totalFilesCnt\}/, '文件卡筛选态必须实时显示命中比');
  assert.match(CTX_INSP_SRC, /cmdInp\.addEventListener\('compositionstart'/, 'Context Anatomy 命令搜索框必须具备 IME 组合输入保护');
  assert.match(CTX_INSP_SRC, /if \(ev && ev\.key === 'Escape' && st\.cmdQuery\)/, 'Context Anatomy 命令过滤框必须支持 Escape 一键清空');
  assert.match(CTX_INSP_SRC, /if \(ev && ev\.key === 'Escape' && \(searchInp\.value \|\| state\.inspectorSearchQuery\)\)/, '通用检查器搜索框必须支持 Escape 一键清空');
  assert.match(FSP_SRC, /<div class="fsp-qcats" role="tablist">/, 'Full Studio 搜索分类栏必须具备 role="tablist" 语义');
  assert.match(FSP_SRC, /role="option" aria-selected="\$\{x\.idx === st\.qAct \? 'true' : 'false'\}"/, 'Full Studio 搜索候选项必须具备 role="option" 与 aria-selected');
  assert.match(FSP_SRC, /pop\.querySelector\?\.\('\.fsp-qi\.fsp-act'\)\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\)/, 'Full Studio 键盘上下翻选搜索结果必须自动滚入可视区');
  assert.match(FSP_SRC, /data-fsp-fs="\$\{escHtml\(id\)\}" title="\$\{escHtml\(fsTitle\)\}" aria-label="\$\{escHtml\(fsTitle\)\}" aria-pressed="\$\{isFs \? 'true' : 'false'\}"/, 'Full Studio 卡片全屏纯符号按钮必须具备 aria-label 与 aria-pressed');
  assert.match(FSP_SRC, /data-fsp-fs="overview-kpi" title="\$\{escHtml\(ovFsTitle\)\}" aria-label="\$\{escHtml\(ovFsTitle\)\}" aria-pressed="\$\{isFs \? 'true' : 'false'\}"/, 'Full Studio 概览卡全屏纯符号按钮必须具备 aria-label 与 aria-pressed');
  assert.match(FSP_SRC, /dr\.setAttribute\?\.\('aria-hidden', on \? 'false' : 'true'\);/, 'Full Studio 详情抽屉显隐必须同步 aria-hidden');
  assert.match(FSP_SRC, /st\._drawerReturnEl = curActive;[\s\S]{0,1400}retEl\.focus\?\.\(\{ preventScroll: true \}\);/, 'Full Studio 详情抽屉关闭后必须自动将焦点归还触发元素');
  assert.match(FSP_SRC, /pop\.setAttribute\?\.\('aria-hidden', st\.custOpen \? 'false' : 'true'\);/, 'Full Studio 自定义弹层显隐必须同步 aria-hidden');
  assert.match(FSP_SRC, /id="fsp-cpname"[^>]*aria-label="\$\{escHtml\(tr\('fsp\.cust\.savePh'\)\)\}"/, 'Full Studio 自定义预设输入框必须具备 aria-label');
  assert.match(FSP_SRC, /if \(e\.target\?\.id === 'fsp-cpname' && e\.key === 'Enter'[^)]*\)/, 'Full Studio 自定义预设输入框必须支持 Enter 快捷保存');
  assert.match(FSP_SRC, /data-fsp-fb="spot" aria-pressed="\$\{st\.spotlight \? 'true' : 'false'\}"/, 'Full Studio 重点强调开关必须具备 aria-pressed');
  assert.match(FSP_SRC, /data-fsp-fb="dr" aria-expanded="\$\{st\.drawerOpen \? 'true' : 'false'\}"/, 'Full Studio 抽屉切换按钮必须具备 aria-expanded');
  assert.match(FSP_SRC, /#fsp-custpop \.fsp-ctoggle\[data-fsp-ctog\][\s\S]{0,420}reorderCardByIndex\(curIdx, nextIdx\)/, 'Full Studio 卡片自定义弹层必须支持 Alt+ArrowUp/ArrowDown 无鼠标重排并保焦');
  assert.match(FSP_SRC, /class="\$\{cls\}" role="button" tabindex="0" aria-pressed="\$\{isOn \? 'true' : 'false'\}" data-fsp-f="\$\{escHtml\(k\.f\)\}" data-fsp-kp="\$\{idx\}"/, 'Full Studio 总览 KPI 指标格必须具备 role="button" tabindex="0" 与 aria-pressed');
  assert.match(FSP_SRC, /class="fsp-catpill\$\{onCls\}" role="button" tabindex="0" aria-pressed="\$\{isCatOn \? 'true' : 'false'\}"/, 'Full Studio 分类图例胶囊必须具备 role="button" tabindex="0" 与 aria-pressed');
  assert.match(FSP_SRC, /class="fsp-ppill\$\{curP === p\.id \? ' fsp-on' : ''\}" role="button" tabindex="0" aria-pressed="\$\{curP === p\.id \? 'true' : 'false'\}"/, 'Full Studio 近期 Prompt 胶囊必须具备 role="button" tabindex="0" 与 aria-pressed');
  assert.match(FSP_SRC, /<span class="fsp-tabs" role="tablist">/, 'Full Studio 卡片头内嵌 Tab 栏必须具备 role="tablist" 与 role="tab"');
  assert.match(FSP_SRC, /const cardTabBtn = e\.target\?\.closest\?\.\('\.fsp-tabs \[role="tab"\]'\);/, 'Full Studio 卡片头 Tab 必须支持 ArrowLeft/ArrowRight/Home/End 键盘切换并保焦');
  assert.match(FSP_SRC, /const kpiCell = e\.target\?\.closest\?\.\('\.fsp-k > div\[data-fsp-kp\]'\);/, 'Full Studio KPI 指标格必须支持键盘方向键漫游与 Enter/Space 筛选激活');
  assert.match(FSP_SRC, /class="fsp-ag-card\$\{onCls\}" role="button" tabindex="0" aria-pressed="\$\{onCls \? 'true' : 'false'\}"/, 'Full Studio Agent 协作卡片必须具备 role="button" tabindex="0" 与 aria-pressed');
  assert.match(FSP_SRC, /class="fsp-pbtn\$\{act \? ' fsp-on' : ''\}" type="button" aria-pressed="\$\{act \? 'true' : 'false'\}"/, 'Full Studio 预设按钮必须同步 aria-pressed');
  assert.match(FSP_SRC, /class="fsp-cbtn\$\{st\.custOpen \? ' fsp-on' : ''\}" type="button" aria-expanded="\$\{st\.custOpen \? 'true' : 'false'\}"/, 'Full Studio 自定义布局按钮必须同步 aria-expanded');
  assert.match(FSP_SRC, /class="fsp-px" role="button" tabindex="-1" aria-label="\$\{escHtml\(tr\('fsp\.preset\.delTip'\)\)\}"/, 'Full Studio 预设删除纯符号按钮必须具备本地化 aria-label');
  assert.match(FSP_SRC, /const hbar = \(pct, col, leftHtml, rightHtml, f\) => `<div class="fsp-hr"\$\{f \? ` role="button" tabindex="0" data-fsp-f="\$\{escHtml\(f\)\}"` : ''\}>/, 'Full Studio 抽屉内可下钻水平进度条必须支持键盘聚焦与激活');
  assert.match(FSP_SRC, /if \(e\.key === 'Delete' \|\| e\.key === 'Backspace'\)[\s\S]{0,360}#fsp-pbar \.fsp-pbtn\.fsp-on/, 'Full Studio 预设栏必须支持 Delete/Backspace 快捷删除预设并安全保焦');
  assert.match(FSP_SRC, /class="fsp-pin\$\{st\.isolate \? ' fsp-on' : ''\}" aria-pressed="\$\{st\.isolate \? 'true' : 'false'\}" data-fsp-fb="iso"/, 'Full Studio 抽屉隔离按钮必须同步 aria-pressed');
  assert.match(FSP_SRC, /aria-expanded="\$\{isExpanded \? 'true' : 'false'\}" data-fsp-pv-act="toggle-file-pv"/, 'Full Studio 源码预览折叠按钮必须同步 aria-expanded');
  assert.match(FSP_SRC, /const shouldSyncFocus = Boolean\(curActive && liveRoot && liveRoot\.contains\?\.\(curActive\)\);[\s\S]{0,650}focusCardId[\s\S]{0,140}\.fsp-fsbtn`\)\?\.focus/, 'Full Studio 进出单卡全屏必须保持键盘焦点闭环不掉回 body');
  assert.match(CTX_INSP_SRC, /@media \(prefers-reduced-motion: reduce\)/, 'Context Anatomy 必须支持 prefers-reduced-motion 减弱动态效果');
  assert.match(CTX_INSP_SRC, /const ogKey = activeEl\.getAttribute\?\.\('data-om-og-key'\);[\s\S]{0,2400}focusSnap\.kind === 'ogItem'/, 'Context Anatomy 官方图例项展开重绘后必须跨重绘保焦');
  assert.match(CTX_INSP_SRC, /row\.className = 'ctx-tree-entry';\s*row\.setAttribute\('role', 'button'\);\s*row\.setAttribute\('tabindex', '0'\);/, '通用检查器树记录行必须具备 role="button" tabindex="0" 可键盘聚焦');
  assert.match(CTX_INSP_SRC, /card\.setAttribute\('role', 'button'\);\s*card\.setAttribute\('tabindex', '0'\);\s*card\.setAttribute\('aria-pressed', isSel \? 'true' : 'false'\);/, '通用检查器顺序切片卡片必须具备按钮语义与 aria-pressed');
  assert.match(FSP_SRC, /const sumbBtn = e\.target\?\.closest\?\.\('\.fsp-sumb\[data-fsp-open\]'\);/, 'Full Studio 窄屏摘要折叠条必须支持上下方向键与 Home/End 键盘漫游');
  assert.match(FSP_SRC, /if \(hadFocus && targetOpenId\)[\s\S]{0,140}\.fsp-sumb\[data-fsp-open="\$\{targetOpenId\}"\]`\)\?\.focus/, 'Full Studio 窄屏摘要条展开重绘后必须自动保焦');
  assert.match(FSP_SRC, /const cancelActivePointerGestures = \(\) => \{[\s\S]{0,2600}if \(cancelActivePointerGestures\(\)\) \{\s*return markConsumed\(\);\s*\}/, 'Full Studio 拖拽/缩放/框选中途按 Esc 必须优先无副作用取消手势');
  assert.match(FSP_SRC, /addL\(window, 'blur', cancelActivePointerGestures\);/, 'Full Studio 窗口失焦 (blur) 时必须自动清理拖拽/缩放/框选防止手势卡死');
  assert.match(FSP_SRC, /function dispose\(\) \{\s*st\.disposed = true;\s*st\.isLiveResizing = false;\s*try \{ st\.cancelActivePointerGestures\?\.\(\); \} catch \{ \}/, 'Full Studio dispose 卸载时必须同步中止未结束拖拽与框选手势');
  const tplSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
  assert.match(tplSrc, /id="fsp-q"[^>]*role="combobox"[^>]*aria-expanded="false"[^>]*aria-controls="fsp-qpop"/, 'Full Studio 搜索输入框必须具备完整 WAI-ARIA combobox 语义');
  assert.match(tplSrc, /id="fsp-qpop" class="fsp-qpop" role="listbox"/, 'Full Studio 搜索候选项容器必须具备 role="listbox"');
  assert.match(FSP_SRC, /function closeSearchPop\(\)[\s\S]{0,220}aria-expanded', 'false'/, 'Full Studio 关闭搜索弹层必须同步 #fsp-q 的 aria-expanded="false"');
  assert.match(FSP_SRC, /qInpEl\.setAttribute\?\.\('aria-activedescendant', activeOptId\);/, 'Full Studio 搜索弹层必须同步 aria-activedescendant 指向当前高亮候选项');
  assert.match(FSP_SRC, /if \(e\.key === 'Tab'\) \{\s*closeSearchPop\(\);\s*return;\s*\}/, 'Full Studio 搜索框按 Tab 离开焦点必须自动收起搜索弹层');
  assert.match(FSP_SRC, /else if \(curActive\.dataset\?\.fspCspan\)/, 'Full Studio 自定义布局弹层重绘后必须跨重建恢复按钮或输入框焦点');
  assert.match(tplSrc, /<span class="fsp-cnt" aria-live="polite" aria-atomic="true"><\/span>/, 'Full Studio 过滤命中统计必须具备 aria-live="polite" 实时播报');
  assert.match(FSP_SRC, /QCAT_KEYS\.indexOf\(st\.qCat\)/, 'Full Studio 搜索框必须支持 Alt+ArrowLeft/ArrowRight 快捷切换搜索分类');
  assert.match(FSP_SRC, /qs\('#fsp-pbar \[data-fsp-act="toggleguide"\]'\)\?\.focus\?\.\(\{ preventScroll: true \}\);/, '关闭新手引导条后必须将焦点归还给 ? 引导开关按钮');
  assert.equal(/crosshair/.test(FSP_SRC), false, 'full-session-panel.js 严禁回退使用 crosshair 游标');
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  assert.equal(/:has\(/.test(stripComments(CTX_INSP_SRC)), false, 'context-inspector.js 不得引入 :has(');
  assert.equal(/:has\(/.test(stripComments(FSP_SRC)), false, 'full-session-panel.js 不得引入 :has(');
});
