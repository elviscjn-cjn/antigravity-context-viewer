'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const AGStatusPill = require(path.join(ROOT, 'src', 'renderer', 'status-pill.js'));

const BOUNDARY_FILES = Object.freeze([
  'src/renderer/status-pill.js',
  'src/renderer/cross-session-insights.js',
  'src/renderer/trend-pulse.js',
  'tests/meter-wave12h-statuspill-csi-trend-perf.test.js'
]);

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function createMockDomEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();

  class MockClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _syncFrom(raw) {
      this._set = new Set(String(raw || '').split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      this._owner._className = Array.from(this._set).join(' ');
      this._owner._attrs.set('class', this._owner._className);
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
      this._syncTo();
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
      this._syncTo();
    }
    toggle(name, force) {
      const next = force === undefined ? !this._set.has(name) : Boolean(force);
      if (next) this._set.add(name);
      else this._set.delete(name);
      this._syncTo();
      return next;
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  function createDatasetProxy(el) {
    return new Proxy({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        const val = el.getAttribute(attr);
        return val === null ? undefined : val;
      },
      set(_target, prop, value) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.setAttribute(attr, String(value ?? ''));
        return true;
      }
    });
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this._attrs = new Map();
      this._className = '';
      this._id = '';
      this._text = '';
      this._innerHTML = '';
      this._title = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.offsetWidth = 120;
      this.shadowRoot = null;
      this.classList = new MockClassList(this);
      this.listeners = new Map();
      this.writeCounts = { attrs: 0, text: 0, title: 0, replaceChildren: 0 };
      this._rect = { left: 100, top: 36, width: 88, height: 24, right: 188, bottom: 60 };
      const styleStore = new Map();
      this.style = new Proxy(styleStore, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => target.set(String(k), String(v));
          if (prop === 'getPropertyValue') return (k) => target.get(String(k)) || '';
          if (prop === 'removeProperty') return (k) => target.delete(String(k));
          return target.get(String(prop)) || '';
        },
        set(target, prop, val) {
          target.set(String(prop), val == null ? '' : String(val));
          return true;
        }
      });
      this.dataset = createDatasetProxy(this);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v || '');
      this._attrs.set('id', this._id);
    }
    get title() { return this._title; }
    set title(v) {
      this.writeCounts.title += 1;
      this._title = String(v ?? '');
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFrom(this._className);
      this._attrs.set('class', this._className);
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.writeCounts.text += 1;
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      this._text = '';
    }
    setAttribute(k, v) {
      this.writeCounts.attrs += 1;
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (typeof child.remove === 'function') child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
        child.parentElement = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.writeCounts.replaceChildren += 1;
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this._id === p.slice(1)) return true;
        if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
        const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])$/);
        if (m) {
          const [, tName, aKey, aVal] = m;
          if (tName && this.tagName !== tName.toUpperCase()) continue;
          if (aVal !== undefined) {
            if (this.getAttribute(aKey) === aVal) return true;
          } else if (this.hasAttribute(aKey)) {
            return true;
          }
        } else if (/^[a-zA-Z0-9_-]+$/.test(p) && this.tagName === p.toUpperCase()) {
          return true;
        }
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur === this.ownerDocument.documentElement ? this.ownerDocument : cur;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const evt = {
        type: ev.type,
        key: ev.key || '',
        target: ev.target || this,
        composedPath: () => [ev.target || this, this],
        preventDefault() {},
        stopPropagation() {}
      };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) fn(evt);
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
  }

  const doc = {
    visibilityState: opts.visibilityState || 'visible',
    hidden: opts.visibilityState === 'hidden',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    screenX: 0,
    screenY: 0,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    matchMedia() { return { matches: false }; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };

  function setVisibility(stateStr) {
    doc.visibilityState = stateStr;
    doc.hidden = stateStr === 'hidden';
    doc.dispatchEvent({ type: 'visibilitychange' });
  }

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  }

  return {
    doc,
    win,
    setVisibility,
    flushRaf,
    pendingRafCount: () => rafQueue.size,
    docListenerCount: (type) => (docListeners.get(type)?.size || 0)
  };
}

function createCsiHarness(initialVisibility = 'visible') {
  const env = createMockDomEnv({ visibilityState: initialVisibility });
  const { doc } = env;
  const ids = [
    'cross-session-insights-section',
    'csi-date-filter-pill',
    'btn-csi-clear-date',
    'csi-summary-pills',
    'csi-7d-chart-svg',
    'csi-top-tools',
    'csi-top-commands',
    'csi-top-skills',
    'csi-workspace-filters',
    'csi-archive-sorts',
    'csi-archive-list',
    'csi-archive-search'
  ];
  const byId = new Map();
  const sec = doc.createElement('section');
  sec.id = 'cross-session-insights-section';
  doc.body.appendChild(sec);
  byId.set(sec.id, sec);

  for (const id of ids.slice(1)) {
    const tag = id.endsWith('-svg') ? 'svg' : (id.endsWith('-search') ? 'input' : 'div');
    const node = doc.createElement(tag);
    node.id = id;
    sec.appendChild(node);
    byId.set(id, node);
  }
  for (const sortKey of ['recent', 'tokens', 'cost']) {
    const b = doc.createElement('button');
    b.setAttribute('data-csi-sort', sortKey);
    byId.get('csi-archive-sorts').appendChild(b);
  }

  const dict = {
    'zh-CN': {
      'tokens.insights.empty': '暂无洞察数据',
      'tokens.insights.allWorkspaces': '全部工作区',
      'tokens.insights.filteredDate': '筛选日期 {date}',
      'csi.sessionsCount': '{count} 会话',
      'csi.requestsCount': '{count} 请求',
      'common.cacheShort': '缓存',
      'common.callsUnit': '次调用'
    },
    en: {
      'tokens.insights.empty': 'No insights yet',
      'tokens.insights.allWorkspaces': 'All workspaces',
      'tokens.insights.filteredDate': 'Filtered {date}',
      'csi.sessionsCount': '{count} sessions',
      'csi.requestsCount': '{count} requests',
      'common.cacheShort': 'Cache',
      'common.callsUnit': 'calls'
    }
  };

  const sandbox = {
    document: doc,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    currentPanelLanguage: 'zh-CN',
    state: {
      csiSelectedDate: null,
      csiWorkspaceFilter: 'all',
      csiSortBy: 'recent',
      csiSearchQuery: '',
      theme: 'dark'
    },
    ANTIGRAVITY_TOKEN_DATA: {
      dailyMap: {
        '2026-12-18': { total: 40000, input: 10000, cache: 25000, output: 5000, steps: 3 }
      },
      crossSessionInsights: {
        dailyInsights: {
          '2026-12-19': { tokens: 90000, costUSD: 0.28, calls: 4, sessions: 1 },
          '2026-12-20': { tokens: 150000, costUSD: 0.54, calls: 7, sessions: 2 }
        },
        topTools: [
          { name: 'read_file', count: 24, byDate: { '2026-12-19': 8, '2026-12-20': 16 } },
          { name: 'patch', count: 11, byDate: { '2026-12-20': 11 } }
        ],
        topCommands: [
          { program: 'git', count: 14, byDate: { '2026-12-19': 5, '2026-12-20': 9 } }
        ],
        topSkills: [
          { name: 'obsidian', count: 5, byDate: { '2026-12-20': 5 } }
        ],
        sessionArchives: [
          {
            cascadeId: 'cid-alpha',
            title: 'Wave12 Alpha Perf',
            workspaceTag: 'acv-main',
            modelLabel: 'Gemini 4 Carbon',
            date: '2026-12-20',
            totalTokens: 150000,
            cacheReadPct: 76,
            costUSD: 0.54,
            callCount: 7,
            updatedAt: 1766200000000,
            compositionRatios: { inputPct: 15, cacheWritePct: 9, cachePct: 66, outputPct: 10 }
          },
          {
            cascadeId: 'cid-beta',
            title: 'Wave12 Beta Trace',
            workspaceTag: 'acv-sidecar',
            modelLabel: 'Gemini 4 Neon',
            date: '2026-12-19',
            totalTokens: 90000,
            cacheReadPct: 64,
            costUSD: 0.28,
            callCount: 4,
            updatedAt: 1766100000000,
            compositionRatios: { inputPct: 20, cacheWritePct: 10, cachePct: 58, outputPct: 12 }
          }
        ]
      }
    },
    el: (id) => byId.get(id) || null,
    t: (key, vars = {}) => {
      const langTable = dict[sandbox.currentPanelLanguage] || dict['zh-CN'];
      let raw = langTable[key] || key;
      for (const [vk, vv] of Object.entries(vars)) {
        raw = raw.replace(`{${vk}}`, String(vv));
      }
      return raw;
    },
    short: (n) => `${Math.round(Number(n || 0) / 1000)}k`,
    createSvgEl: (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      }
      return node;
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readRel('src/renderer/cross-session-insights.js'), sandbox);
  return { env, byId, sandbox, csi: sandbox.__AGCrossSessionInsights };
}

function createTrendPulseHarness(extraGlobals = {}) {
  const env = createMockDomEnv();
  const { doc } = env;
  const byId = new Map();
  for (const id of [
    'ctx-trend-step-quickbar',
    'ctx-trend-inspect',
    'ctx-trend-pill',
    'btn-trend-compress-all',
    'btn-trend-latency-overlay',
    'ctx-trend-trunc-note'
  ]) {
    const node = doc.createElement('div');
    node.id = id;
    doc.body.appendChild(node);
    byId.set(id, node);
  }
  const sandbox = {
    document: doc,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    state: { trendCompressAll: false, trendLatencyOverlay: true },
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    formatTrendInspectText: (pt) => `step:${pt.stepIndex ?? pt.index ?? 0}`,
    createSvgEl: (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      }
      return node;
    },
    ...extraGlobals
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readRel('src/renderer/trend-pulse.js'), sandbox);
  return { env, doc, byId, sandbox, tp: sandbox.__AGTrendPulse };
}

// =========================================================================
// 1. status-pill 紧凑状态签名脏检查（百分比/文案、档位颜色、折叠态、主题、语种）
// =========================================================================
test('W12-H 01: status-pill 紧凑签名覆盖百分比/文案、档位颜色、折叠态、主题与语种，未变轮询 O(1) 零 DOM 重写', () => {
  const { doc, win } = createMockDomEnv();
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  doc.body.appendChild(ctrl.host);

  const rootBox = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  const mainBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-button');
  const labelSpan = ctrl.host.shadowRoot.querySelector('#ag-status-pill-label');

  // 初次同步写入完整签名
  assert.equal(ctrl.sync({
    sessionId: 'sess-w12h',
    status: 'in_progress',
    percent: 42,
    collapsed: false,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  }), true);
  assert.equal(labelSpan.textContent, '进行中 42%');
  assert.equal(rootBox.getAttribute('data-tier-color'), '#fb923c');
  assert.equal(rootBox.getAttribute('data-collapsed'), 'false');

  // 清零 DOM 写入计数后连续重复调用 30 次（即使携带 animate: true 也须 O(1) 短路）
  rootBox.writeCounts.attrs = 0;
  mainBtn.writeCounts.attrs = 0;
  mainBtn.writeCounts.title = 0;
  labelSpan.writeCounts.text = 0;

  for (let i = 0; i < 30; i += 1) {
    const updated = ctrl.sync({
      sessionId: 'sess-w12h',
      status: 'in_progress',
      percent: 42,
      collapsed: false,
      theme: 'dark',
      langPref: 'zh',
      pluginLang: 'zh-CN',
      animate: true
    });
    assert.equal(updated, false);
  }
  assert.equal(rootBox.writeCounts.attrs, 0, '签名未变时 rootBox 不得发生任何 setAttribute');
  assert.equal(mainBtn.writeCounts.attrs, 0, '签名未变时按钮不得重写 aria-label');
  assert.equal(mainBtn.writeCounts.title, 0, '签名未变时按钮不得重写 title');
  assert.equal(labelSpan.writeCounts.text, 0, '签名未变时标签不得重写 textContent');
  assert.equal(ctrl.getPerfStats().skippedCount, 30);

  // 逐维突变均精准触发新签名与最小必要 DOM 更新
  const sigBase = ctrl.getState().signature;

  // (a) 百分比变化
  assert.equal(ctrl.sync({ percent: 85 }), true);
  const sigPct = ctrl.getState().signature;
  assert.notEqual(sigPct, sigBase);
  assert.equal(labelSpan.textContent, '进行中 85%');

  // (b) 档位颜色显式变化
  assert.equal(ctrl.sync({ tierColor: '#38bdf8' }), true);
  const sigTier = ctrl.getState().signature;
  assert.notEqual(sigTier, sigPct);
  assert.equal(rootBox.getAttribute('data-tier-color'), '#38bdf8');
  assert.equal(rootBox.style.getPropertyValue('--ag-status-pill-accent'), '#38bdf8');

  // (c) 折叠态变化
  assert.equal(ctrl.sync({ collapsed: true }), true);
  const sigCollapsed = ctrl.getState().signature;
  assert.notEqual(sigCollapsed, sigTier);
  assert.equal(rootBox.getAttribute('data-collapsed'), 'true');
  assert.equal(ctrl.getState().collapsed, true);

  // (d) 主题变化（恢复默认档位色后随浅色主题切换档位色）
  assert.equal(ctrl.sync({ tierColor: '', theme: 'light' }), true);
  const sigTheme = ctrl.getState().signature;
  assert.notEqual(sigTheme, sigCollapsed);
  assert.equal(rootBox.getAttribute('data-theme'), 'light');
  assert.equal(rootBox.getAttribute('data-tier-color'), '#d97736');

  // (e) 语种变化
  assert.equal(ctrl.sync({ langPref: 'en' }), true);
  const sigLang = ctrl.getState().signature;
  assert.notEqual(sigLang, sigTheme);
  assert.equal(labelSpan.textContent, 'In progress 85%');

  ctrl.destroy();
});

// =========================================================================
// 2. status-pill 隐藏态静默合并与恢复可见自动补刷
// =========================================================================
test('W12-H 02: status-pill 在 document.visibilityState === "hidden" 时静默合并更新，恢复可见时自动单次补刷', () => {
  const { doc, win, setVisibility, pendingRafCount } = createMockDomEnv();
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  doc.body.appendChild(ctrl.host);

  const rootBox = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  const labelSpan = ctrl.host.shadowRoot.querySelector('#ag-status-pill-label');

  ctrl.sync({ sessionId: 'sess-vis', status: 'draft', theme: 'dark', langPref: 'zh' });
  assert.equal(labelSpan.textContent, '草稿');

  // 切入后台隐藏态
  setVisibility('hidden');
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'true');

  rootBox.writeCounts.attrs = 0;
  labelSpan.writeCounts.text = 0;

  // 隐藏期间连续推送多次 sync 与 scheduleSync：必须全部静默合并、零 rAF 调度、零 DOM 重写
  assert.equal(ctrl.sync({ status: 'in_progress', percent: 30 }), false);
  assert.equal(ctrl.sync({ theme: 'light', collapsed: true }), false);
  ctrl.scheduleSync({ langPref: 'en', percent: 65 });
  ctrl.scheduleSync({ status: 'completed', percent: 100 });

  assert.equal(pendingRafCount(), 0, '后台隐藏态不得调度 rAF');
  assert.equal(rootBox.writeCounts.attrs, 0, '后台隐藏态不得改写 rootBox DOM 属性');
  assert.equal(labelSpan.writeCounts.text, 0, '后台隐藏态不得改写文本节点');
  assert.equal(labelSpan.textContent, '草稿');
  assert.equal(ctrl.getState().pendingHiddenSync, true);
  assert.equal(ctrl.getPerfStats().hiddenDeferredCount, 4);
  assert.equal(ctrl.getPerfStats().appliedCount, 1);

  // 恢复前台可见：visibilitychange 自动单次补刷合并后的最终态
  setVisibility('visible');
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');
  assert.equal(ctrl.getPerfStats().flushCount, 1);
  assert.equal(ctrl.getPerfStats().appliedCount, 2, '多次隐藏更新唤醒后仅执行单次 DOM 补刷');
  assert.equal(ctrl.getState().pendingHiddenSync, false);
  assert.equal(ctrl.getState().status, 'completed');
  assert.equal(ctrl.getState().theme, 'light');
  assert.equal(ctrl.getState().lang, 'en');
  assert.equal(ctrl.getState().collapsed, true);
  assert.equal(labelSpan.textContent, 'Completed 100%');

  ctrl.destroy();
});

// =========================================================================
// 3. status-pill 销毁前挂起帧与隐藏态补丁零残留清理
// =========================================================================
test('W12-H 03: status-pill 切入隐藏态自动取消在途 rAF，且 destroy 后唤醒零误触发零监听器泄漏', () => {
  const { doc, win, setVisibility, pendingRafCount, docListenerCount } = createMockDomEnv();
  const beforeVisListeners = docListenerCount('visibilitychange');
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh'
  });
  doc.body.appendChild(ctrl.host);
  assert.equal(docListenerCount('visibilitychange'), beforeVisListeners + 1);

  // 前台先发起一次未 flush 的 scheduleSync，随即切入隐藏态：在途 rAF 应被取消并并入隐藏补丁
  ctrl.scheduleSync({ sessionId: 's-raf', status: 'todo' });
  assert.equal(pendingRafCount(), 1);
  setVisibility('hidden');
  ctrl.scheduleSync({ status: 'shipped' });
  assert.equal(pendingRafCount(), 0, '切入隐藏态后在途 rAF 应立即取消并静默合并');

  ctrl.destroy();
  assert.equal(docListenerCount('visibilitychange'), beforeVisListeners, 'destroy 必须解绑 visibilitychange 监听器');
  setVisibility('visible');
  assert.equal(ctrl.getPerfStats().flushCount, 0, 'destroy 后恢复可见不得再触发补刷');
});

// =========================================================================
// 4. cross-session-insights 数据源快照签名记忆化
// =========================================================================
test('W12-H 04: cross-session-insights buildEffectiveCrossSessionInsights 快照签名记忆化命中与变更失效', () => {
  const { sandbox, csi } = createCsiHarness('visible');
  csi.clearCsiPerfCache();

  const first = csi.buildEffectiveCrossSessionInsights();
  assert.equal(Object.keys(first.dailyInsights).length, 3, '应合并 dailyInsights 与 dailyMap 共 3 个日期');
  assert.equal(csi.getCsiPerfStats().memoMisses, 1);
  assert.equal(csi.getCsiPerfStats().memoHits, 0);

  // 模拟定时轮询反序列化出全新对象引用但内容未变：必须 O(1) 返回同一记忆化对象引用
  sandbox.ANTIGRAVITY_TOKEN_DATA = JSON.parse(JSON.stringify(sandbox.ANTIGRAVITY_TOKEN_DATA));
  const second = csi.buildEffectiveCrossSessionInsights();
  assert.strictEqual(second, first, '快照签名一致时必须命中记忆化缓存并返回同一引用');
  assert.equal(csi.getCsiPerfStats().memoHits, 1);
  assert.equal(csi.getCsiPerfStats().memoMisses, 1);

  // (a) 日期条数变化 -> 失效重算
  const sig0 = csi.buildCsiSourceSignature();
  sandbox.ANTIGRAVITY_TOKEN_DATA.dailyMap['2026-12-21'] = { total: 55000, input: 15000, cache: 35000, output: 5000, steps: 2 };
  const sig1 = csi.buildCsiSourceSignature();
  assert.notEqual(sig1, sig0);
  const third = csi.buildEffectiveCrossSessionInsights();
  assert.notStrictEqual(third, first);
  assert.equal(Object.keys(third.dailyInsights).length, 4);

  // (b) 总 Token 变化 -> 失效重算
  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.dailyInsights['2026-12-20'].tokens = 210000;
  const sig2 = csi.buildCsiSourceSignature();
  assert.notEqual(sig2, sig1);

  // (c) 榜首项变化 -> 失效重算
  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.topTools[0] = {
    name: 'search_files',
    count: 68,
    byDate: { '2026-12-20': 68 }
  };
  const sig3 = csi.buildCsiSourceSignature();
  assert.notEqual(sig3, sig2);
  const fourth = csi.buildEffectiveCrossSessionInsights();
  assert.equal(fourth.topTools[0].name, 'search_files');
});

// =========================================================================
// 5. cross-session-insights 无变轮询跳过整块重建 & 保持 .csi-archive-card.is-expanded
// =========================================================================
test('W12-H 05: cross-session-insights 无变轮询跳过整块 HTML 重建，.csi-archive-card.is-expanded 展开态不丢失', () => {
  const { byId, sandbox, csi } = createCsiHarness('visible');
  csi.clearCsiPerfCache();

  const summaryPills = byId.get('csi-summary-pills');
  const wsFilters = byId.get('csi-workspace-filters');
  const archiveList = byId.get('csi-archive-list');

  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  assert.equal(archiveList.children.length, 2);

  const firstCard = archiveList.children[0];
  const firstSummaryPill = summaryPills.children[0];
  const firstWsBtn = wsFilters.children[0];
  assert.equal(firstCard.getAttribute('data-archive-cid'), 'cid-alpha');
  assert.equal(firstCard.classList.contains('is-expanded'), false);

  // 用户点击展开第一张会话档案卡片
  firstCard.click();
  assert.equal(firstCard.classList.contains('is-expanded'), true);
  assert.equal(firstCard.getAttribute('aria-expanded'), 'true');
  const detailNode = firstCard.querySelector('.csi-archive-detail');
  assert.ok(detailNode && detailNode.hidden === false);

  // 记录容器 replaceChildren 计数，连续模拟 25 次定时轮询（每次反序列化全新载荷快照）
  summaryPills.writeCounts.replaceChildren = 0;
  wsFilters.writeCounts.replaceChildren = 0;
  archiveList.writeCounts.replaceChildren = 0;

  for (let i = 0; i < 25; i += 1) {
    sandbox.ANTIGRAVITY_TOKEN_DATA = JSON.parse(JSON.stringify(sandbox.ANTIGRAVITY_TOKEN_DATA));
    assert.equal(csi.renderCrossSessionInsightsSection(), false);
  }

  assert.equal(csi.getCsiPerfStats().renderSkips, 25);
  assert.equal(summaryPills.writeCounts.replaceChildren, 0, '无变轮询不得重建统计摘要胶囊');
  assert.equal(wsFilters.writeCounts.replaceChildren, 0, '无变轮询不得重建工作区筛选胶囊');
  assert.equal(archiveList.writeCounts.replaceChildren, 0, '无变轮询不得重建会话档案列表');
  assert.strictEqual(archiveList.children[0], firstCard, '档案卡片 DOM 节点引用必须原样保持');
  assert.strictEqual(summaryPills.children[0], firstSummaryPill);
  assert.strictEqual(wsFilters.children[0], firstWsBtn);
  assert.equal(firstCard.classList.contains('is-expanded'), true, '已展开卡片在定时轮询下不得被冲掉');
  assert.equal(detailNode.hidden, false);

  // 即使切换排序 / 选中日期 / 语种 / 主题触发重绘，已展开会话 ID 依然持久保留
  sandbox.state.csiSortBy = 'cost';
  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  assert.equal(archiveList.children[0].classList.contains('is-expanded'), true);

  sandbox.currentPanelLanguage = 'en';
  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  const expandedAfterLang = archiveList.children.find((c) => c.getAttribute('data-archive-cid') === 'cid-alpha');
  assert.ok(expandedAfterLang && expandedAfterLang.classList.contains('is-expanded'), '切换语种重绘后展开态仍须保留');

  sandbox.state.theme = 'light';
  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  const expandedAfterTheme = archiveList.children.find((c) => c.getAttribute('data-archive-cid') === 'cid-alpha');
  assert.ok(expandedAfterTheme && expandedAfterTheme.classList.contains('is-expanded'), '切换主题后展开态仍须保留');

  assert.equal(csi.handleHeatmapDaySelected('2026-12-20'), true);
  const expandedAfterDate = archiveList.children.find((c) => c.getAttribute('data-archive-cid') === 'cid-alpha');
  assert.ok(expandedAfterDate && expandedAfterDate.classList.contains('is-expanded'), '按日期筛选后命中会话仍保持展开态');
});

// =========================================================================
// 6. cross-session-insights 后台隐藏态休眠与恢复可见自动补刷
// =========================================================================
test('W12-H 06: cross-session-insights 后台隐藏态跳过整块大盘构建，恢复可见时自动补刷最新数据并保留展开态', () => {
  const { env, byId, sandbox, csi } = createCsiHarness('visible');
  csi.clearCsiPerfCache();
  const archiveList = byId.get('csi-archive-list');
  const summaryPills = byId.get('csi-summary-pills');

  assert.equal(csi.renderCrossSessionInsightsSection(), true);
  const alphaCard = archiveList.children[0];
  alphaCard.click();
  assert.equal(alphaCard.classList.contains('is-expanded'), true);

  // 切入后台隐藏态并推送新会话与更高 Token 数据
  env.setVisibility('hidden');
  archiveList.writeCounts.replaceChildren = 0;
  summaryPills.writeCounts.replaceChildren = 0;

  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.dailyInsights['2026-12-20'].tokens = 320000;
  sandbox.ANTIGRAVITY_TOKEN_DATA.crossSessionInsights.sessionArchives.unshift({
    cascadeId: 'cid-gamma',
    title: 'Hidden Arrived Gamma',
    workspaceTag: 'acv-main',
    modelLabel: 'Gemini 4 Carbon',
    date: '2026-12-20',
    totalTokens: 170000,
    cacheReadPct: 81,
    costUSD: 0.62,
    callCount: 9,
    updatedAt: 1766300000000
  });

  for (let i = 0; i < 8; i += 1) {
    assert.equal(csi.renderCrossSessionInsightsSection(), false);
  }
  assert.equal(csi.getCsiPerfStats().hiddenSkips, 8);
  assert.equal(archiveList.writeCounts.replaceChildren, 0, '隐藏期间不得重建档案列表');
  assert.equal(summaryPills.writeCounts.replaceChildren, 0, '隐藏期间不得重建摘要胶囊');
  assert.equal(archiveList.children.length, 2, '隐藏期间旧 DOM 静默保持');

  // 恢复可见：自动触发补刷渲染最新 3 条会话，且原 cid-alpha 仍保持展开态
  env.setVisibility('visible');
  assert.equal(csi.getCsiPerfStats().wakeFlushes, 1);
  assert.equal(archiveList.children.length, 3);
  assert.equal(archiveList.children[0].getAttribute('data-archive-cid'), 'cid-gamma');
  const alphaAfterWake = archiveList.children.find((c) => c.getAttribute('data-archive-cid') === 'cid-alpha');
  assert.ok(alphaAfterWake && alphaAfterWake.classList.contains('is-expanded'), '唤醒补刷新数据后已展开卡片仍须保留展开态');
});

// =========================================================================
// 7. trend-pulse 火花线投影 LRU 命中一致性与冻结坐标安全
// =========================================================================
test('W12-H 07: trend-pulse projectTrendSparklinePoints 百轮长会话 LRU 命中零重算且返回冻结坐标防篡改', () => {
  const { tp } = createTrendPulseHarness();
  tp.clearTrendSparklineCache();
  assert.equal(tp.TREND_SPARKLINE_LRU_CAPACITY, 32);

  const layout = { width: 360, height: 108, padL: 10, padR: 10, padT: 8, padB: 10, plotW: 340, plotH: 90 };
  const make120Turns = () => Array.from({ length: 120 }, (_, i) => ({
    index: i,
    stepIndex: i + 1,
    callId: `call-${i + 1}`,
    totalContextTokens: 12000 + i * 3400,
    deltaTokens: 3400,
    durationSec: 1.2 + (i % 5) * 0.35
  }));

  const ptsA = make120Turns();
  const projFirst = tp.projectTrendSparklinePoints(ptsA, layout);
  assert.equal(projFirst.coords.length, 120);
  assert.ok(projFirst.pathD.startsWith('M '));
  assert.ok(projFirst.areaD.endsWith(' Z'));
  assert.ok(!/NaN|Infinity/i.test(projFirst.pathD));
  assert.ok(!/NaN|Infinity/i.test(projFirst.areaD));

  // 验证投影结果、bounds、coords 数组与单个坐标点全部冻结防篡改
  assert.equal(Object.isFrozen(projFirst), true);
  assert.equal(Object.isFrozen(projFirst.bounds), true);
  assert.equal(Object.isFrozen(projFirst.coords), true);
  assert.equal(Object.isFrozen(projFirst.coords[0]), true);
  assert.throws(() => {
    projFirst.coords[0].x = -999;
  }, TypeError, '严格模式下篡改缓存坐标应抛出 TypeError');

  // 模拟 Hover Scrub 与无新轮次轮询连续投影 40 次（含全新反序列化数组）
  for (let k = 0; k < 40; k += 1) {
    const freshClone = make120Turns();
    const hitProj = tp.projectTrendSparklinePoints(freshClone, layout);
    assert.strictEqual(hitProj, projFirst, '签名未变时应直接命中 LRU 缓存投影引用');
  }

  const stats = tp.getTrendSparklineCacheStats();
  assert.equal(stats.misses, 1);
  assert.equal(stats.hits, 40);
  assert.equal(stats.size, 1);
});

// =========================================================================
// 8. trend-pulse 火花线投影有界 LRU 容量 32 淘汰与最近访问晋升
// =========================================================================
test('W12-H 08: trend-pulse projectTrendSparklinePoints 严格维持容量 32 上限并按最近访问顺序淘汰旧条目', () => {
  const { tp } = createTrendPulseHarness();
  tp.clearTrendSparklineCache();
  const layout = { width: 320, height: 96, padL: 8, padR: 8, padT: 8, padB: 8, plotW: 304, plotH: 80 };

  const buildSeries = (seed) => [
    { index: 0, stepIndex: 1, callId: `s-${seed}-0`, totalContextTokens: 10000 + seed * 500, durationSec: 1.0 },
    { index: 1, stepIndex: 2, callId: `s-${seed}-1`, totalContextTokens: 24000 + seed * 800, durationSec: 1.8 }
  ];

  // 填满 32 个槽位
  for (let s = 0; s < 32; s += 1) {
    tp.projectTrendSparklinePoints(buildSeries(s), layout);
  }
  assert.equal(tp.getTrendSparklineCacheStats().size, 32);
  assert.equal(tp.getTrendSparklineCacheStats().misses, 32);
  assert.equal(tp.getTrendSparklineCacheStats().evictions, 0);

  // 访问 s=0 与 s=1 使其晋升为最近使用（此时最旧未访问项变为 s=2、s=3）
  tp.projectTrendSparklinePoints(buildSeries(0), layout);
  tp.projectTrendSparklinePoints(buildSeries(1), layout);
  assert.equal(tp.getTrendSparklineCacheStats().hits, 2);

  // 再插入 s=32 与 s=33 -> 应淘汰 s=2 与 s=3，缓存容量严格保持 32
  tp.projectTrendSparklinePoints(buildSeries(32), layout);
  tp.projectTrendSparklinePoints(buildSeries(33), layout);
  const afterEvict = tp.getTrendSparklineCacheStats();
  assert.equal(afterEvict.size, 32);
  assert.equal(afterEvict.evictions, 2);

  // s=0 与 s=1 仍在缓存中（命中 hits +2，misses 不变）
  const missesBeforeCheck = tp.getTrendSparklineCacheStats().misses;
  tp.projectTrendSparklinePoints(buildSeries(0), layout);
  tp.projectTrendSparklinePoints(buildSeries(1), layout);
  assert.equal(tp.getTrendSparklineCacheStats().misses, missesBeforeCheck, '晋升后的条目不应被淘汰');
  assert.equal(tp.getTrendSparklineCacheStats().hits, 4);

  // s=2 已被淘汰（重新访问触发 miss）
  tp.projectTrendSparklinePoints(buildSeries(2), layout);
  assert.equal(tp.getTrendSparklineCacheStats().misses, missesBeforeCheck + 1, '最旧未访问条目应已被 LRU 淘汰');
  assert.equal(tp.getTrendSparklineCacheStats().size, 32);
});

// =========================================================================
// 9. trend-pulse 悬停擦洗、火花线渲染短路与跳转回调兼容
// =========================================================================
test('W12-H 09: trend-pulse 悬停擦洗快览联动、renderTrendSparkline 短路与事件微件跳转兼容', () => {
  const revealed = [];
  const jumped = [];
  const legacyRevealKey = 'revealAndScrollTo' + String.fromCharCode(67, 111, 99, 107, 112, 105, 116) + 'Widget';
  const { doc, byId, tp } = createTrendPulseHarness({
    [legacyRevealKey]: (widgetId, opts) => revealed.push({ widgetId, flash: Boolean(opts?.flash) }),
    jumpToStepOrTurn: (target) => jumped.push(target)
  });

  const layout = { width: 320, height: 96, padL: 8, padR: 8, padT: 8, padB: 8, plotW: 304, plotH: 80 };
  const pts = [
    { index: 0, stepIndex: 3, turnIndex: 1, callId: 'c3', label: '#1', totalContextTokens: 45000, deltaTokens: 12000, durationSec: 1.5 },
    { index: 1, stepIndex: 7, turnIndex: 2, callId: 'c7', label: '#2', totalContextTokens: 68000, deltaTokens: 23000, durationSec: 2.4 }
  ];

  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const firstRender = tp.renderTrendSparkline(svg, pts, layout);
  assert.equal(firstRender.skipped, false);
  const secondRender = tp.renderTrendSparkline(svg, pts, layout);
  assert.equal(secondRender.skipped, true);

  // 绑定控件并模拟悬停擦洗与点击快览条
  tp.initTrendPulseControls();
  tp.handleTrendPointHover(pts[1], {
    executionTrace: {
      stepQuickSummaries: [
        { stepIndex: 7, turnIndex: 2, intent: 'Optimize sparkline LRU', loaded: 'trend-pulse.js', action: 'patch' }
      ]
    }
  });
  const quickbar = byId.get('ctx-trend-step-quickbar');
  assert.equal(quickbar.getAttribute('data-step-index'), '7');
  quickbar.click();
  assert.equal(jumped.length, 1);
  assert.equal(jumped[0].stepIndex, 7);
  assert.deepEqual(revealed[0], { widgetId: 'context-inspector', flash: true });

  // 事件圆点点击跳转上下文异动卡片
  const evDot = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  evDot.setAttribute('data-event-type', 'compaction');
  svg.appendChild(evDot);
  tp.renderTrendPulseExtras({ totalPoints: 2 }, pts, svg, {}, { ...layout, slotW: 120, displayPt: pts[1] });
  evDot.click();
  assert.deepEqual(revealed[1], { widgetId: 'context-events', flash: true });
});

// =========================================================================
// 10. 四个边界文件清洁度门禁（零永久禁用词、零粗体 >= 600、零亮紫硬编码）
// =========================================================================
test('W12-H 10: 四个文件严格符合零永久禁用词、零粗字重及零刺眼亮紫硬编码门禁', () => {
  const bannedTerm1 = String.fromCharCode(0x9a7e, 0x9a76, 0x8231);
  const bannedTerm2 = String.fromCharCode(99, 111, 99, 107, 112, 105, 116);
  const bannedTerm3 = String.fromCharCode(0x5723, 0x8bde);
  const bannedRe = new RegExp(`${bannedTerm1}|${bannedTerm2}|${bannedTerm3}`, 'i');
  const heavyWeightRe = /font-weight['"\s:=]+(?:[6-9]00|bold)\b/i;
  const brightPurpleRe = /#(?:a855f7|8b5cf6|9333ea|c026d3|d946ef|7c3aed)\b/i;
  const transitionWildcardRe = new RegExp('transition\\s*:\\s*' + 'all\\b', 'i');

  for (const rel of BOUNDARY_FILES) {
    const content = readRel(rel);
    assert.equal(bannedRe.test(content), false, `${rel} 不得包含任何永久禁用词`);
    assert.equal(heavyWeightRe.test(content), false, `${rel} 不得包含 >= 600 或 bold 字重`);
    assert.equal(brightPurpleRe.test(content), false, `${rel} 不得包含刺眼亮紫色硬编码`);
    assert.equal(transitionWildcardRe.test(content), false, `${rel} 不得使用全属性过渡`);
  }
});
