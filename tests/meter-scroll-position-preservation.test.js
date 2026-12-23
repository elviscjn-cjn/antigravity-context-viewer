'use strict';
/**
 * 专项回归单测：全项目面板滚动位置保位防回跳 + 上下文汇总页原生宿主背景对齐与分段滑块零抽搐
 *
 * 验证范围：
 * 1. insights-and-views.js（「上下文汇总」#ag-context-insights-page）：
 *    - 首次打开（wasHidden）正常归顶；
 *    - 滚至底部（scrollTop = 680）后遇到后台账本刷新（无变化短路 + 数据变更重绘），即使清空 DOM 模拟高度塌陷归零，
 *      scrollTop 依然在同步帧内精确保持 680 不回跳为 0，内部可滚动子容器的 scrollTop / scrollLeft 也同步保位；
 *    - 分段标签滑块（时间范围 / 来源 / 顶部双标签 / 热力图维度 / 会话排序）切换时滑块轨道 DOM 引用严格不变，零销毁重建零抽搐；
 *    - 主动切换顶部主 Tab（用量总览 <-> 模型横向比较）时正常归顶；
 *    - 页面主背景与卡片大色块 CSS 优先消费 --ag-host-bg / --ag-host-card / --ag-host-surface，且 ensureOverlayHostPosition 同步对齐宿主背景色。
 * 2. insights-and-views.js（「个人用量主页」#ag-profile-home-page）：
 *    - 滚至底部（scrollTop = 680）后触发后台数据刷新重绘 activePane，scrollTop 精确保持 680 不回跳为 0。
 * 3. usage-billing-center.js：
 *    - 数据未变轮询触发 render() 时脏检查短路跳过 innerHTML 覆写；
 *    - 数据变化真实重绘 root.innerHTML 时，跨 Shadow DOM 外层滚动祖先 scrollTop = 680 精确恢复不回跳为 0；
 *    - 主动切换主 Tab（overview -> analytics）时正常切换不强锁旧滚动偏移。
 * 4. full-session-panel.js：
 *    - 卡内可滚动容器（.tb / .tw / .fsp-bd / .ag-tbl-w 等）与 __AGFspScrollGuard 同步保存/恢复，
 *      数据未变短路跳过 innerHTML 覆写，数据变化重绘后 scrollTop 精确保位不回跳为 0。
 * 5. context-settings-ui.js：
 *    - 设置页（renderContextSettingsUI）、压缩进度页（renderCompactionProgressPage）、
 *      账号与额度页（renderHostAccountsPage）滚至底部（scrollTop = 680）后触发后台轮询列表重建，
 *      外层设置滚动容器与内部列表容器 scrollTop 精确保持 680 不回跳为 0。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const insightsMod = require(path.join(ROOT_DIR, 'src/renderer/insights-and-views.js'));
const settingsUiMod = require(path.join(ROOT_DIR, 'src/renderer/context-settings-ui.js'));
const billingSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/usage-billing-center.js'), 'utf8');
const fullSessionSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/full-session-panel.js'), 'utf8');

/**
 * 带真实「高度塌陷归零」模拟能力的 DOM 环境：
 * 当容器清空子节点（innerHTML = '' / removeChild / replaceChildren()）时，
 * 自动模拟 Chromium 布局引擎将自身及外层可滚动容器的 scrollTop 瞬时钳位归零，
 * 严格检验各模块是否真正实现了同步帧滚动锚点保存与精确恢复。
 */
function createCollapseAwareMockDom({ hostBg = '' } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const rafQueue = [];
  let rafSeq = 1;

  function collapseScrollOnEmpty(el) {
    if (!el || el._agDisableCollapseSim) return;
    if (el.children.length === 0 && el._scrollTop > 0) {
      el._scrollTop = 0;
    }
    let cur = el.parentElement || el.host || null;
    let hops = 0;
    while (cur && hops < 16) {
      if (cur._collapseOnDescendantClear && cur._scrollTop > 0) {
        cur._scrollTop = 0;
      }
      cur = cur.parentElement || cur.host || null;
      hops += 1;
    }
  }

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const capListeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    let _innerHtmlWriteCount = 0;

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      isConnected: true,
      title: '',
      value: '',
      placeholder: '',
      type: '',
      src: '',
      alt: '',
      referrerPolicy: '',
      checked: false,
      dataset: {},
      ownerDocument: null,
      _scrollTop: 0,
      _scrollLeft: 0,
      _scrollHeight: 0,
      _clientHeight: 0,
      _scrollWidth: 0,
      _clientWidth: 0,
      _collapseOnDescendantClear: false,
      get scrollTop() { return el._scrollTop; },
      set scrollTop(v) { el._scrollTop = Math.max(0, Number(v) || 0); },
      get scrollLeft() { return el._scrollLeft; },
      set scrollLeft(v) { el._scrollLeft = Math.max(0, Number(v) || 0); },
      get scrollHeight() { return el._scrollHeight; },
      set scrollHeight(v) { el._scrollHeight = Math.max(0, Number(v) || 0); },
      get clientHeight() { return el._clientHeight; },
      set clientHeight(v) { el._clientHeight = Math.max(0, Number(v) || 0); },
      get scrollWidth() { return el._scrollWidth; },
      set scrollWidth(v) { el._scrollWidth = Math.max(0, Number(v) || 0); },
      get clientWidth() { return el._clientWidth; },
      set clientWidth(v) { el._clientWidth = Math.max(0, Number(v) || 0); },
      get offsetWidth() { return el._clientWidth || 100; },
      get offsetHeight() { return el._clientHeight || 32; },
      get offsetLeft() { return 0; },
      get _innerHtmlWrites() { return _innerHtmlWriteCount; },
      style: new Proxy({}, {
        set(t, k, v) { t[k] = String(v); styleMap.set(k, String(v)); return true; },
        get(t, k) {
          if (k === 'setProperty') return (p, v) => { t[p] = String(v); const c = p.replace(/-([a-z])/g, (_, x) => x.toUpperCase()); t[c] = String(v); styleMap.set(p, String(v)); };
          if (k === 'removeProperty') return (p) => { delete t[p]; styleMap.delete(p); };
          if (k === 'getPropertyValue') return (p) => styleMap.get(p) || t[p] || '';
          return t[k] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) { el.children = []; _text = String(v ?? ''); },
      get innerHTML() { return _html; },
      set innerHTML(v) {
        _innerHtmlWriteCount += 1;
        _html = String(v ?? '');
        // 模拟真实 DOM：设置 innerHTML 会先清空旧子树触发高度塌陷归零
        el.children = [];
        collapseScrollOnEmpty(el);
        if (_html.trim()) {
          if (_html.includes('<main class="ub">')) {
            const styleNode = mkEl('style');
            styleNode.ownerDocument = el.ownerDocument;
            styleNode.parentElement = el;
            const mainNode = mkEl('main');
            mainNode.ownerDocument = el.ownerDocument;
            mainNode.className = 'ub';
            mainNode.parentElement = el;
            if (el.shadowRootOwner) mainNode.shadowRootOwner = el.shadowRootOwner;
            el.children.push(styleNode, mainNode);
          } else {
            const placeholderChild = mkEl('div');
            placeholderChild.ownerDocument = el.ownerDocument;
            placeholderChild.className = 'ag-mock-html-child';
            placeholderChild.parentElement = el;
            if (el.shadowRootOwner) placeholderChild.shadowRootOwner = el.shadowRootOwner;
            el.children.push(placeholderChild);
          }
        }
      },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      getRootNode() {
        let cur = el;
        while (cur.parentElement) cur = cur.parentElement;
        return cur.shadowRootOwner || doc;
      },
      attachShadow() {
        const sr = mkEl('shadow-root');
        sr.nodeType = 11;
        sr.host = el;
        sr.ownerDocument = el.ownerDocument;
        sr.shadowRootOwner = sr;
        sr.activeElement = null;
        el.shadowRoot = sr;
        return sr;
      },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); el.className = [...s].join(' '); },
        toggle(c, f) { const on = f === undefined ? !this.contains(c) : Boolean(f); if (on) this.add(c); else this.remove(c); return on; },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      toggleAttribute(k, f) {
        const on = f === undefined ? !attrs.has(String(k)) : Boolean(f);
        if (on) attrs.set(String(k), '');
        else attrs.delete(String(k));
        return on;
      },
      getBoundingClientRect() { return { left: 260, top: 0, right: 1280, bottom: 800, width: 1020, height: 800 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        if (el.shadowRootOwner) ch.shadowRootOwner = el.shadowRootOwner;
        el.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentElement = null;
          collapseScrollOnEmpty(el);
        }
        return ch;
      },
      replaceChildren(...nodes) {
        for (const old of el.children) old.parentElement = null;
        el.children = [];
        collapseScrollOnEmpty(el);
        for (const n of nodes) {
          if (n) el.appendChild(n);
        }
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(node) { return node === el || el.children.some((c) => c.contains(node)); },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.includes(val)) return false;
            r = r.replace(m[0], '');
          }
          const idM = r.match(/#([\w-]+)/);
          if (idM) { if (el.id !== idM[1]) return false; r = r.replace(idM[0], ''); }
          for (const cm of [...r.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            r = r.replace(cm[0], '');
          }
          const tagPart = r.trim();
          if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentElement; }
        return null;
      },
      querySelectorAll(sel) {
        const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
        const result = [];
        const seen = new Set();
        const collectSingle = (rootNode, simpleSel) => {
          const list = [];
          const walk = (n) => {
            for (const c of n.children) { if (c.matches(simpleSel)) list.push(c); walk(c); }
          };
          walk(rootNode);
          return list;
        };
        for (const p of parts) {
          const chain = p.split(/\s+/).filter(Boolean);
          let curSet = [el];
          for (const step of chain) {
            const next = [];
            for (const node of curSet) next.push(...collectSingle(node, step));
            curSet = next;
          }
          for (const hit of curSet) {
            if (!seen.has(hit)) { seen.add(hit); result.push(hit); }
          }
        }
        return result;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) { return el.querySelector(`#${id}`); },
      focus() {
        const rn = el.getRootNode();
        if (rn && 'activeElement' in rn) rn.activeElement = el;
      },
      addEventListener(type, fn, capture) {
        const map = capture ? capListeners : listeners;
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn, capture) {
        (capture ? capListeners : listeners).get(type)?.delete(fn);
      },
      click() {
        if (el.disabled) return;
        const chain = [];
        let cur = el;
        while (cur) { chain.unshift(cur); cur = cur.parentElement || cur.host; }
        const ev = { type: 'click', target: el, detail: 1, composedPath: () => [...chain].reverse(), stopped: false, preventDefault() {}, stopPropagation() { this.stopped = true; } };
        for (const fn of (docListeners.get('click:capture') || [])) fn(ev);
        for (const node of chain) {
          for (const fn of (node._capListeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
        for (let i = chain.length - 1; i >= 0; i--) {
          for (const fn of (chain[i]._listeners?.get('click') || [])) fn(ev);
          if (ev.stopped) return;
        }
      },
      _listeners: listeners,
      _capListeners: capListeners
    };
    return el;
  }

  const htmlEl = mkEl('html');
  const head = mkEl('head');
  const body = mkEl('body');
  htmlEl.appendChild(head);
  htmlEl.appendChild(body);
  if (hostBg) htmlEl.style.setProperty('--ag-host-bg', hostBg);

  const doc = {
    documentElement: htmlEl,
    head,
    body,
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    createElement: (tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    createElementNS: (_ns, tag) => { const n = mkEl(tag); n.ownerDocument = doc; return n; },
    getElementById: (id) => head.getElementById(id) || body.getElementById(id),
    querySelector: (sel) => body.querySelector(sel) || head.querySelector(sel),
    querySelectorAll: (sel) => [...head.querySelectorAll(sel), ...body.querySelectorAll(sel)],
    addEventListener(type, fn, capture) {
      const k = capture ? `${type}:capture` : type;
      if (!docListeners.has(k)) docListeners.set(k, new Set());
      docListeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capture) {
      docListeners.get(capture ? `${type}:capture` : type)?.delete(fn);
    }
  };
  htmlEl.ownerDocument = doc;
  head.ownerDocument = doc;
  body.ownerDocument = doc;

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    getComputedStyle(node) {
      return {
        position: 'relative',
        backgroundColor: 'rgb(21, 21, 24)',
        color: 'rgb(236, 236, 239)',
        fontSize: '13px',
        fontWeight: '400',
        fontFamily: 'system-ui',
        getPropertyValue(prop) {
          return node?.style?.getPropertyValue?.(prop) || htmlEl.style.getPropertyValue(prop) || '';
        }
      };
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    flushRaf() {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(Date.now());
    },
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev?.type) || [])) fn(ev);
      return true;
    }
  };
  doc.defaultView = win;

  // 最小化宿主左侧栏，确保 insights-and-views.js 正常挂载
  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = 'Customizations';
  sidebar.appendChild(pluginsBtn);
  body.appendChild(sidebar);

  return { doc, win, htmlEl, head, body, sidebar };
}

function makeInsightsSampleData(rev = 1, extraTokens = 0) {
  const today = '2026-12-23';
  const sessions = Array.from({ length: 14 }, (_, idx) => ({
    sessionId: `sess-scroll-${idx + 1}`,
    title: `测试会话 #${idx + 1} (rev ${rev})`,
    project: idx % 2 === 0 ? 'antigravity-context-viewer' : 'demo-repo',
    date: today,
    updatedAt: Date.now() - idx * 60000,
    totalTokens: 12000 + idx * 1000 + (idx === 0 ? extraTokens : 0),
    inputTokens: 4000,
    cacheReadTokens: 6000,
    outputTokens: 2000 + (idx === 0 ? extraTokens : 0),
    costUSD: 0.12 + idx * 0.01,
    toolCount: 4,
    callCount: 6,
    durationMs: 24000,
    archived: idx >= 10
  }));
  return {
    revision: `rev-${rev}`,
    summary: {
      totalTokens: 280000 + extraTokens,
      grandTotalTokens: 280000 + extraTokens,
      inputTokens: 90000,
      cacheReadTokens: 150000,
      outputTokens: 40000 + extraTokens,
      apiCostUSD: 2.4 + extraTokens * 0.00001,
      sessionCount: sessions.length,
      totalCalls: 84 + rev
    },
    dailyMap: {
      [today]: {
        total: 280000 + extraTokens,
        tokens: 280000 + extraTokens,
        input: 90000,
        cacheRead: 150000,
        output: 40000 + extraTokens,
        costUSD: 2.4 + extraTokens * 0.00001,
        sessions: sessions.length,
        calls: 84 + rev
      }
    },
    crossSessionInsights: {
      sessionArchives: sessions,
      topProjects: [{ name: 'antigravity-context-viewer', count: 7, tokens: 160000 }],
      topTools: [{ name: 'read_file', count: 32 + rev, sessionCount: 8 }],
      topSkills: [{ name: 'tdd', count: 5, sessionCount: 3 }],
      topCommands: [{ name: 'node', count: 14, sessionCount: 6 }]
    },
    recentRequestLogs: Array.from({ length: 12 }, (_, i) => ({
      date: today,
      model: 'gemini-3-pro',
      modelLabel: 'Gemini 3 Pro',
      totalTokens: 18000 + i * 500 + (i === 0 ? extraTokens : 0),
      costUSD: 0.04,
      source: 'desktop',
      accountScopeKey: 'acct_0123456789abcdef'
    }))
  };
}

test('1. 上下文汇总页：滚至底部(680)遇到后台数据刷新重绘后同步精准保位不回顶 + 分段滑块零销毁重建 + 原生宿主背景对齐', async () => {
  const { doc, win } = createCollapseAwareMockDom({ hostBg: '#1e293b' });
  win.AGModelSpeedCompare = {
    mount(host) {
      const box = doc.createElement('div');
      box.className = 'ag-mock-compare-panel';
      host.appendChild(box);
      return { update() {}, destroy() {} };
    }
  };
  let curTokenData = makeInsightsSampleData(1, 0);
  let onRefreshHook = null;

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    get tokenData() { return curTokenData; },
    onRefreshData: () => new Promise((resolve) => {
      onRefreshHook = resolve;
    })
  });

  ctrl.syncMount('zh-CN');
  ctrl.openContextDetails();

  const pageEl = doc.getElementById('ag-context-insights-page');
  assert.ok(pageEl, '应挂载 #ag-context-insights-page');
  assert.equal(pageEl.hidden, false, '打开后页面应可见');
  assert.equal(pageEl.scrollTop, 0, '首次打开（wasHidden）应正常归顶');

  // 断言页面主背景与卡片色块 CSS 优先对齐 --ag-host-bg / --ag-host-card / --ag-host-surface
  const styleEl = doc.getElementById('ag-sidebar-insights-host-style');
  assert.ok(styleEl, '应注入样式表');
  assert.match(styleEl.textContent, /var\(--ag-custom-panel-bg,\s*var\(--ag-host-bg,/);
  assert.match(styleEl.textContent, /--ag-ci-surface:\s*var\(--ag-host-card,\s*var\(--ag-host-surface,/);
  assert.match(styleEl.textContent, /--ag-ci-surface-2:\s*var\(--ag-host-surface,\s*var\(--ag-host-card,/);
  assert.equal(pageEl.style.getPropertyValue('--ag-si-page-bg'), '#1e293b', '页面背景变量必须优先同步宿主 --ag-host-bg');

  // 模拟页面可滚动高度 1480、视口高度 800，并将页面滚至最底部 scrollTop = 680
  pageEl.scrollHeight = 1480;
  pageEl.clientHeight = 800;
  pageEl._collapseOnDescendantClear = true;
  pageEl.scrollTop = 680;

  // 同时给内部可滚动子容器设置滚动位置
  const sessionGrid = pageEl.querySelector('[data-om-session-grid="true"]');
  assert.ok(sessionGrid, '应存在会话列表网格容器');
  sessionGrid.scrollHeight = 900;
  sessionGrid.clientHeight = 400;
  sessionGrid.scrollTop = 240;
  sessionGrid.scrollLeft = 45;

  // 记录分段滑块轨道 DOM 引用（时间范围、来源、顶部双标签、热力图指标、会话排序）
  const rangeSegBefore = pageEl.querySelector('.ag-ci-range-seg');
  const srcSegBefore = pageEl.querySelector('.ag-ci-source-seg');
  const topTabsBefore = pageEl.querySelector('[data-ag-ci-top-tabs="true"]');
  const metricSegBefore = pageEl.querySelector('[data-metric="tokens"]')?.parentElement;
  const sortSegBefore = pageEl.querySelector('[data-sort-by="recent"]')?.parentElement;
  assert.ok(rangeSegBefore && srcSegBefore && topTabsBefore && metricSegBefore && sortSegBefore, '应存在全部 5 个分段滑块轨道');

  // 场景 A：后台轮询数据真实变化（触发 bodySlot 替换重绘，且 mock DOM 清空瞬间强制将 scrollTop 置 0）
  curTokenData = makeInsightsSampleData(2, 5000);
  if (onRefreshHook) onRefreshHook();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(pageEl.scrollTop, 680, '后台数据刷新重绘后同步帧 #ag-context-insights-page.scrollTop 必须精确保持 680，绝不回跳为 0');
  const sessionGridAfterRefresh = pageEl.querySelector('[data-om-session-grid="true"]');
  assert.equal(sessionGridAfterRefresh.scrollTop, 240, '内部归档会话容器 scrollTop 必须同步恢复');
  assert.equal(sessionGridAfterRefresh.scrollLeft, 45, '内部归档会话容器 scrollLeft 必须同步恢复');

  // 刷新后滑块轨道 DOM 不得销毁重建
  assert.strictEqual(pageEl.querySelector('.ag-ci-range-seg'), rangeSegBefore, '刷新后日期分段轨道 DOM 必须原样保活');
  assert.strictEqual(pageEl.querySelector('.ag-ci-source-seg'), srcSegBefore, '刷新后来源分段轨道 DOM 必须原样保活');
  assert.strictEqual(pageEl.querySelector('[data-ag-ci-top-tabs="true"]'), topTabsBefore, '刷新后顶栏双标签轨道 DOM 必须原样保活');
  assert.strictEqual(pageEl.querySelector('[data-metric="tokens"]')?.parentElement, metricSegBefore, '刷新后热力图指标分段轨道 DOM 必须原样保活');
  assert.strictEqual(pageEl.querySelector('[data-sort-by="recent"]')?.parentElement, sortSegBefore, '刷新后会活排序分段轨道 DOM 必须原样保活');

  // 场景 B：局部切换日期范围 / 排序标签 -> 滑块零销毁重建且 scrollTop 依然保持 680
  pageEl.querySelector('[data-range="30d"]').click();
  assert.strictEqual(pageEl.querySelector('.ag-ci-range-seg'), rangeSegBefore, '切换日期范围时滑块轨道 DOM 不得重建');
  assert.equal(pageEl.scrollTop, 680, '局部切换日期范围后 scrollTop 必须保持 680');

  pageEl.querySelector('[data-sort-by="tokens"]').click();
  assert.strictEqual(pageEl.querySelector('[data-sort-by="tokens"]')?.parentElement, sortSegBefore, '切换会话排序时滑块轨道 DOM 不得重建');
  assert.equal(pageEl.scrollTop, 680, '局部切换会话排序后 scrollTop 必须保持 680');

  // 场景 C：数据未变再次 syncMount 触发轮询 -> 脏检查短路且 scrollTop 纹丝不动
  ctrl.syncMount('zh-CN');
  assert.equal(pageEl.scrollTop, 680, '无变化轮询不得改变 scrollTop');

  // 场景 C2：用户处于中段（scrollTop = 320，非贴底）时收到新数据刷新 -> 精确保持 320 既不回顶也不乱跳底
  pageEl.scrollTop = 320;
  curTokenData = makeInsightsSampleData(3, 8800);
  ctrl.syncMount('zh-CN');
  assert.equal(pageEl.scrollTop, 320, '中段浏览遇后台刷新必须精确保持原位 320');

  // 场景 D：主动切换顶部主 Tab（overview -> compare）应正常归顶，且 topTabs 轨道 DOM 依然不销毁重建
  pageEl.querySelector('[data-ag-ci-tab="compare"]').click();
  assert.strictEqual(pageEl.querySelector('[data-ag-ci-top-tabs="true"]'), topTabsBefore, '切换顶部主标签时滑块轨道 DOM 不得重建');
  assert.equal(pageEl.scrollTop, 0, '主动切换主 Tab 时应正常归顶');

  win.flushRaf();
  ctrl.destroy();
});

test('2. 个人用量主页(#ag-profile-home-page)：滚至底部(680)后遇后台账本刷新重绘精确保持 680 不回跳', async () => {
  const { doc, win } = createCollapseAwareMockDom({ hostBg: '#18181b' });
  let curTokenData = makeInsightsSampleData(1, 0);
  let onRefreshHook = null;

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    get tokenData() { return curTokenData; },
    onRefreshData: () => new Promise((resolve) => {
      onRefreshHook = resolve;
    })
  });

  ctrl.syncMount('zh-CN');
  ctrl.openProfileHome({ subtab: 'requests' });

  const profileEl = doc.getElementById('ag-profile-home-page');
  assert.ok(profileEl, '应挂载 #ag-profile-home-page');
  assert.equal(profileEl.scrollTop, 0, '首次打开个人用量主页应归顶');

  profileEl.scrollHeight = 1480;
  profileEl.clientHeight = 800;
  profileEl._collapseOnDescendantClear = true;
  profileEl.scrollTop = 680;

  // 后台刷新带来新请求数据，触发 requests 子面板重建 activePane
  curTokenData = makeInsightsSampleData(2, 9500);
  if (onRefreshHook) onRefreshHook();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(profileEl.scrollTop, 680, '个人主页后台账本刷新重绘后 scrollTop 必须精确保持 680 不回跳为 0');

  // 即使 rAF 前浏览器发生二次重排归零，rAF 兜底也能立刻恢复
  profileEl.scrollTop = 0;
  win.flushRaf();
  assert.equal(profileEl.scrollTop, 680, 'rAF 兜底恢复必须拦截延迟重排导致的归零');

  ctrl.destroy();
});

test('3. usage-billing-center.js：无变化轮询脏检查短路，数据变更重绘跨 Shadow DOM 精确恢复外层 scrollTop = 680', () => {
  const { doc, win, body } = createCollapseAwareMockDom();
  const scrollAncestor = doc.createElement('div');
  scrollAncestor.id = 'ag-ub-scroll-ancestor';
  scrollAncestor.scrollHeight = 1480;
  scrollAncestor.clientHeight = 800;
  scrollAncestor._collapseOnDescendantClear = true;
  const host = doc.createElement('div');
  scrollAncestor.appendChild(host);
  body.appendChild(scrollAncestor);

  const createUsageBillingCenter = vm.runInNewContext(
    `${billingSrc}\n;createUsageBillingCenter;`,
    {
      window: win,
      document: doc,
      globalThis: { window: win, document: doc },
      CSS: { escape: (s) => String(s) },
      Intl,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Map,
      Set,
      Promise,
      JSON,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => {},
      queueMicrotask,
      requestAnimationFrame: win.requestAnimationFrame,
      cancelAnimationFrame: win.cancelAnimationFrame,
      ResizeObserver: class { observe() {} disconnect() {} },
      matchMedia: () => ({ matches: true })
    }
  );

  let remainingFrac = 0.84;
  let fetchedAt = 1766448000000;
  const nowMs = 1766448600000;
  const center = createUsageBillingCenter({
    t: (k) => k,
    locale: () => 'zh-CN',
    now: () => nowMs,
    preferences: () => ({}),
    persist: async () => ({ ok: true }),
    read: () => ({
      scope: 'acct_0123456789abcdef',
      accounts: [{ isActive: true, accountScopeKey: 'acct_0123456789abcdef', email: 'elvis@example.com' }],
      snapshot: {
        fetchedAtMs: fetchedAt,
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{ windowKey: '5h', remainingFraction: remainingFrac, resetAtMs: nowMs + 3600000 }]
        }]
      },
      raw: { usageBilling: { labels: [], calls: [] } },
      intervals: []
    })
  });

  const inst = center.mount(host);
  const ubRoot = host.shadowRoot.querySelector('.ub');
  assert.ok(ubRoot, '应挂载 .ub 主容器');

  // 滚动外层容器到底部 scrollTop = 680
  scrollAncestor.scrollTop = 680;
  const writesBeforePoll = ubRoot._innerHtmlWrites;

  // 场景 A：数据完全未变再次调用 render() -> 脏检查短路跳过 innerHTML 覆写
  inst.render();
  assert.equal(ubRoot._innerHtmlWrites, writesBeforePoll, '数据未变轮询必须短路跳过 root.innerHTML 重建');
  assert.equal(scrollAncestor.scrollTop, 680, '无变化轮询后外层 scrollTop 保持 680');

  // 场景 B：后台配额数据真实变化 -> 重建 root.innerHTML（清空瞬间强制把 scrollAncestor.scrollTop 压回 0）
  remainingFrac = 0.72;
  fetchedAt += 15000;
  inst.render();
  assert.equal(ubRoot._innerHtmlWrites, writesBeforePoll + 1, '数据真实变化时应执行一次重绘');
  assert.equal(scrollAncestor.scrollTop, 680, '数据变化重绘后外层滚动容器 scrollTop 必须同步精确恢复为 680');

  inst.destroy();
});

test('4. full-session-panel.js：__AGFspScrollGuard 与卡片重绘点脏检查 + 同步精准恢复卡内可滚动列表 scrollTop', () => {
  const { doc, win, body } = createCollapseAwareMockDom();
  const sandboxGlobal = {
    window: win,
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: true }),
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} }
  };
  sandboxGlobal.globalThis = sandboxGlobal;
  vm.runInNewContext(fullSessionSrc, sandboxGlobal);

  const guard = sandboxGlobal.__AGFspScrollGuard;
  assert.ok(guard && typeof guard.capture === 'function' && typeof guard.restore === 'function', '应导出 __AGFspScrollGuard 滚动守卫');

  // 模拟卡片容器及其内部可滚动明细表 .tb 与 .fsp-bd
  const cardEl = doc.createElement('section');
  cardEl.className = 'fsp-card';
  const tb = doc.createElement('div');
  tb.className = 'tb';
  tb.scrollHeight = 1480;
  tb.clientHeight = 800;
  tb.scrollTop = 680;
  tb.scrollLeft = 36;
  const bd = doc.createElement('div');
  bd.className = 'fsp-bd';
  bd.scrollHeight = 900;
  bd.clientHeight = 400;
  bd.scrollTop = 320;
  cardEl.appendChild(tb);
  cardEl.appendChild(bd);
  body.appendChild(cardEl);

  // 模拟后台轮询触发卡片重绘：先采集，再清空重建（模拟 innerHTML 覆写归零），最后同步恢复
  const snap = guard.capture(cardEl, { includeRoot: false });
  assert.ok(snap && snap.children.length === 2, '应采集全部卡内可滚动子容器');
  const nextTb = doc.createElement('div');
  nextTb.className = 'tb';
  nextTb.scrollHeight = 1480;
  nextTb.clientHeight = 800;
  nextTb.scrollTop = 0;
  const nextBd = doc.createElement('div');
  nextBd.className = 'fsp-bd';
  nextBd.scrollHeight = 900;
  nextBd.clientHeight = 400;
  nextBd.scrollTop = 0;
  cardEl.replaceChildren(nextTb, nextBd);

  guard.restore(cardEl, snap);
  assert.equal(nextTb.scrollTop, 680, '重绘后 .tb 列表 scrollTop 必须同步精确恢复为 680');
  assert.equal(nextTb.scrollLeft, 36, '重绘后 .tb 列表 scrollLeft 必须同步精确恢复为 36');
  assert.equal(nextBd.scrollTop, 320, '重绘后 .fsp-bd 列表 scrollTop 必须同步精确恢复为 320');

  // 断言核心卡片重绘入口（setCardHtmlKeepRz / setCardHtmlKeepRzC / Card01/02/03/08/11 / layout）均已接入脏检查与滚动守卫
  assert.match(fullSessionSrc, /function setCardHtmlKeepRz[\s\S]{0,600}el\._fspLastHtml === html[\s\S]{0,600}__AGFspScrollGuard\.capture/);
  assert.match(fullSessionSrc, /function setCardHtmlKeepRzC[\s\S]{0,600}el\._fspLastHtml === html[\s\S]{0,600}__AGFspScrollGuard\.capture/);
  assert.match(fullSessionSrc, /const panelScrollSnap = \(!isLightResize && !st\.fsId && panelEl\)/);
  assert.match(fullSessionSrc, /__AGFspScrollGuard\.restore\(st\.cardEl, sc11Sync\)/);
});

test('5. context-settings-ui.js：压缩进度页与账号与额度页滚至底部(680)遇后台轮询列表重建后精确保位不回跳', () => {
  const { doc, body } = createCollapseAwareMockDom();

  // 5A. 账号与额度页：构造模拟 Shadow DOM 宿主滚动容器（scrollTop = 680）
  const hostScrollPage = doc.createElement('div');
  hostScrollPage.id = 'ag-cm-host-settings-page';
  hostScrollPage.scrollHeight = 1480;
  hostScrollPage.clientHeight = 800;
  hostScrollPage._collapseOnDescendantClear = true;
  const shadowHost = doc.createElement('div');
  hostScrollPage.appendChild(shadowHost);
  body.appendChild(hostScrollPage);
  const sr = shadowHost.attachShadow({ mode: 'open' });

  const acRoot = doc.createElement('section');
  acRoot.id = 'ag-ac-root';
  const rowsBox = doc.createElement('div');
  rowsBox.id = 'ag-ac-rows';
  rowsBox.scrollHeight = 960;
  rowsBox.clientHeight = 400;
  const cmpBox = doc.createElement('div');
  cmpBox.id = 'ag-ac-compare-list';
  const filtersEl = doc.createElement('div');
  filtersEl.id = 'ag-ac-plan-filters';
  acRoot.appendChild(filtersEl);
  acRoot.appendChild(rowsBox);
  acRoot.appendChild(cmpBox);
  sr.appendChild(acRoot);

  const makeAccountsPayload = (pct) => ({
    hideEmail: false,
    busy: false,
    autoQuotaRefreshEnabled: true,
    nowMs: 1766448600000,
    accounts: [
      {
        accountId: 'acc-1',
        email: 'alpha@example.com',
        name: 'Alpha',
        isActive: true,
        tierCode: 'pro',
        lastQuotaUpdatedAtMs: 1766448500000,
        quotaSnapshot: {
          pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: pct }] }]
        }
      },
      {
        accountId: 'acc-2',
        email: 'beta@example.com',
        name: 'Beta',
        isActive: false,
        tierCode: 'ultra',
        lastQuotaUpdatedAtMs: 1766448500000,
        quotaSnapshot: {
          pools: [{ poolKey: 'shared_gemini_main', buckets: [{ windowKey: '5h', remainingFraction: 0.9 }] }]
        }
      }
    ],
    quotaIntervals: [{ titleLine: '7D Window', detailLine: `remaining ${Math.round(pct * 100)}%` }]
  });

  // 首次渲染
  settingsUiMod.renderHostAccountsPage(sr, makeAccountsPayload(0.85));
  assert.ok(rowsBox.children.length === 2, '首次渲染应生成 2 条账号行');

  // 将外层设置滚动页与内部账号列表滚至底部
  hostScrollPage.scrollTop = 680;
  rowsBox.scrollTop = 260;

  // 后台轮询推送新配额（0.85 -> 0.60），触发 rowsBox 与 cmpBox 整表重建（清空瞬间会模拟把外层与列表 scrollTop 压回 0）
  settingsUiMod.renderHostAccountsPage(sr, makeAccountsPayload(0.60));
  assert.equal(hostScrollPage.scrollTop, 680, '账号列表后台轮询重建后，外层设置页 scrollTop 必须精确保持 680 不回跳为 0');
  assert.equal(rowsBox.scrollTop, 260, '账号列表自身 scrollTop 必须精确保持 260');

  // 5B. 压缩进度页：新增阶段事件触发 #ag-cp-events 重建后，外层与事件列表 scrollTop 精确保位
  const cpRoot = doc.createElement('section');
  cpRoot.id = 'ag-cp-root';
  const evBox = doc.createElement('div');
  evBox.id = 'ag-cp-events';
  evBox.scrollHeight = 700;
  evBox.clientHeight = 300;
  cpRoot.appendChild(evBox);
  sr.appendChild(cpRoot);

  settingsUiMod.renderCompactionProgressPage(sr, {
    stageTitle: 'Compacting',
    events: [{ label: 'Step 1', time: '07:10:01' }]
  });
  hostScrollPage.scrollTop = 680;
  evBox.scrollTop = 180;

  settingsUiMod.renderCompactionProgressPage(sr, {
    stageTitle: 'Compacting',
    events: [
      { label: 'Step 1', time: '07:10:01' },
      { label: 'Step 2', time: '07:10:05' }
    ]
  });
  assert.equal(hostScrollPage.scrollTop, 680, '压缩进度事件刷新后，外层设置页 scrollTop 必须精确保持 680');
  assert.equal(evBox.scrollTop, 180, '阶段事件容器 scrollTop 必须精确保持 180');

  // 5C. 主设置页（renderContextSettingsUI）：依赖列表脏检查短路 + 外层滚底保位
  const nsRoot = doc.createElement('section');
  nsRoot.id = 'ag-ns-root';
  const envBox = doc.createElement('div');
  envBox.id = 'ag-ns-visual-env-box';
  const depsBox = doc.createElement('div');
  depsBox.id = 'ag-ns-visual-deps-pills';
  const visualCard = doc.createElement('div');
  visualCard.id = 'ag-ns-row-visual-explain';
  visualCard.appendChild(envBox);
  visualCard.appendChild(depsBox);
  nsRoot.appendChild(visualCard);
  sr.appendChild(nsRoot);

  let depsReplaceCalls = 0;
  const origDepsReplace = depsBox.replaceChildren.bind(depsBox);
  depsBox.replaceChildren = (...nodes) => {
    depsReplaceCalls += 1;
    return origDepsReplace(...nodes);
  };
  const makeSettingsPayload = (numpyOk) => ({
    t: (k) => k,
    settings: { displayMode: 'full', activeTheme: 'dark' },
    status: {
      visualExplain: { disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{ executable: 'python', name: 'Python', version: '3.12', tier: 1, packages: { matplotlib: true, pillow: true, numpy: numpyOk, seaborn: false } }]
      }
    }
  });

  settingsUiMod.renderContextSettingsUI(sr, makeSettingsPayload(true));
  assert.equal(depsReplaceCalls, 1, '首次渲染应装配 Python 依赖胶囊');
  hostScrollPage.scrollTop = 680;
  // 同状态后台轮询 -> depsBox 脏检查短路跳过重建，外层 scrollTop 保持 680
  settingsUiMod.renderContextSettingsUI(sr, makeSettingsPayload(true));
  assert.equal(depsReplaceCalls, 1, '依赖签名未变时不得重复 replaceChildren 重建');
  assert.equal(hostScrollPage.scrollTop, 680, '无变化轮询后设置页外层 scrollTop 必须保持 680');
  // 依赖状态真实变化 -> 重建 depsBox 并触发高度塌陷模拟，外层 scrollTop 依然精确保持 680
  settingsUiMod.renderContextSettingsUI(sr, makeSettingsPayload(false));
  assert.equal(depsReplaceCalls, 2, '依赖签名变化时应执行重建');
  assert.equal(hostScrollPage.scrollTop, 680, '主设置页依赖区重建后外层 scrollTop 必须精确保持 680 不回跳为 0');
});
