'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const AGStatusPill = require('../src/renderer/status-pill.js');
const turnBranch = require('../src/renderer/turn-branch.js');

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function createRichMockDom(opts = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();
  const observers = [];

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFrom(s) {
      this._set = new Set(String(s || '').split(/\s+/).filter(Boolean));
    }
    _syncTo() {
      this._el._className = Array.from(this._set).join(' ');
      this._el._attrs.set('class', this._el._className);
    }
    add(...cls) { cls.forEach((c) => c && this._set.add(c)); this._syncTo(); }
    remove(...cls) { cls.forEach((c) => c && this._set.delete(c)); this._syncTo(); }
    toggle(c, force) {
      const next = force === undefined ? !this._set.has(c) : Boolean(force);
      if (next) this._set.add(c);
      else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  function makeDataset(el) {
    return new Proxy({}, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        const val = el.getAttribute(attr);
        return val === null ? undefined : val;
      },
      set(_t, prop, val) {
        if (typeof prop !== 'string') return true;
        const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.setAttribute(attr, String(val ?? ''));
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
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.open = false;
      this.scrollTop = 0;
      this.offsetWidth = 200;
      this.offsetHeight = 160;
      this.offsetTop = 0;
      this.shadowRoot = null;
      this.classList = new MockClassList(this);
      this.listeners = new Map();
      this.queryCalls = 0;
      this.queryAllCalls = 0;
      this._rect = { left: 120, top: 48, width: 100, height: 26, right: 220, bottom: 74 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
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
      this.dataset = makeDataset(this);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this.setAttribute('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFrom(this._className); this._attrs.set('class', this._className); }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._textContent = '';
    }
    setAttribute(k, v) {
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
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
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
      for (const c of this.children) { c.parentNode = null; c.parentElement = null; }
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
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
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
        const m = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])(?::not\(\[([^\]]+)\]\))?$/);
        if (m) {
          const [, tName, aKey, aVal, notAttr] = m;
          if (tName && this.tagName !== tName.toUpperCase()) continue;
          if (notAttr && this.hasAttribute(notAttr)) continue;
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
      this.queryAllCalls += 1;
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
      this.queryCalls += 1;
      return this.querySelectorAll(sel)[0] || null;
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
      const ev = { type: 'click', target: this, preventDefault() {}, stopPropagation() {}, composedPath: () => [this] };
      this.dispatchEvent(ev);
      if (typeof this.onclick === 'function') this.onclick(ev);
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.options = null;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
      this.disconnected = false;
    }
    disconnect() {
      this.disconnected = true;
    }
    trigger(records) {
      if (!this.disconnected) this.cb(records, this);
    }
  }

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    createTextNode(txt) {
      return { nodeType: 3, textContent: String(txt ?? ''), parentNode: null, parentElement: null, remove() {} };
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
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
    innerWidth: opts.innerWidth || 1280,
    innerHeight: opts.innerHeight || 800,
    screenX: 0,
    screenY: 0,
    devicePixelRatio: 1,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  function flushRaf() {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(Date.now());
    return entries.length;
  }

  return { doc, win, observers, flushRaf, pendingRafCount: () => rafQueue.size };
}

test('turn-branch: 120 轮长对话 O(1) 幂等快速跳过 + MutationObserver rAF 微批合并降噪', () => {
  const { doc, win, observers, flushRaf, pendingRafCount } = createRichMockDom();
  const chatContainer = doc.createElement('div');
  doc.body.appendChild(chatContainer);

  const makeToolbar = () => {
    const tb = doc.createElement('div');
    tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
    const row = doc.createElement('div');
    const copyBtn = doc.createElement('button');
    copyBtn.setAttribute('aria-label', 'Copy');
    copyBtn.className = 'agy-button-icon';
    row.appendChild(copyBtn);
    tb.appendChild(row);
    chatContainer.appendChild(tb);
    return { tb, row };
  };

  const created = [];
  for (let i = 0; i < 120; i++) created.push(makeToolbar());

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: win,
    t: (k) => k
  });

  // 首次同步全部 120 轮并打标 data-ag-turn-branch-state="mounted"
  assert.equal(ctrl.syncToolbars(), 120);
  assert.equal(created[0].tb.getAttribute('data-ag-turn-branch-state'), 'mounted');
  assert.equal(created[119].tb.getAttribute('data-ag-turn-branch-state'), 'mounted');

  // 清零各工具栏及行元素的 querySelector / querySelectorAll 计数
  for (const { tb, row } of created) {
    tb.queryCalls = 0;
    tb.queryAllCalls = 0;
    row.queryCalls = 0;
    row.queryAllCalls = 0;
  }

  // 二次重复同步 120 轮：必须 100% 走 dataset O(1) 快速短路，零次子查询
  assert.equal(ctrl.syncToolbars(), 120);
  const totalInnerQueries = created.reduce(
    (sum, { tb, row }) => sum + tb.queryCalls + tb.queryAllCalls + row.queryCalls + row.queryAllCalls,
    0
  );
  assert.equal(totalInnerQueries, 0, '已挂载的 120 个工具栏重复同步必须 O(1) 短路，零次 querySelector/querySelectorAll 重扫');

  // 开启 MutationObserver：模拟流式输出 200 次纯文本节点插入与插件自身节点插入 -> 零 rAF 调度、零全容器重扫
  const obs = ctrl.observe(chatContainer);
  assert.ok(obs && observers.length >= 1);
  doc.body.queryAllCalls = 0;
  const textRecords = [];
  for (let i = 0; i < 200; i++) {
    textRecords.push({ type: 'childList', target: chatContainer, addedNodes: [{ nodeType: 3, textContent: 'tok' }], removedNodes: [] });
  }
  const ownedEl = doc.createElement('div');
  ownedEl.setAttribute('data-ag-ws-owned', 'true');
  textRecords.push({ type: 'childList', target: chatContainer, addedNodes: [ownedEl], removedNodes: [] });
  obs.trigger(textRecords);
  assert.equal(pendingRafCount(), 0, '流式纯文本节点与自身 owned 节点变动不得调度 rAF');
  assert.equal(doc.body.queryAllCalls, 0, '流式文本输出不得触发全容器 querySelectorAll');

  // 同帧内新增 5 个新轮次工具栏 -> rAF 微批合并为仅 1 次帧回调，且旧 120 节点零扫描
  const extraTbs = [];
  for (let i = 0; i < 5; i++) {
    const item = makeToolbar();
    extraTbs.push(item);
    obs.trigger([{ type: 'childList', target: chatContainer, addedNodes: [item.tb], removedNodes: [] }]);
  }
  assert.equal(pendingRafCount(), 1, '同帧内 5 次 MutationObserver 回调必须微批合并为单次 rAF');
  flushRaf();
  assert.equal(doc.body.queryAllCalls, 0, '增量 addedNodes 微批同步不得触发全文档 querySelectorAll');
  for (const { tb } of extraTbs) {
    assert.equal(tb.getAttribute('data-ag-turn-branch-state'), 'mounted');
  }
  const oldQueriesAfterBatch = created.reduce((sum, { tb }) => sum + tb.queryCalls + tb.queryAllCalls, 0);
  assert.equal(oldQueriesAfterBatch, 0, '增量新增轮次不得重新扫描旧 120 轮');

  // 动态插入原生 Fork Conversation 按钮 -> 子元素数变化穿透 O(1) 缓存并完成去重
  const nativeFork = doc.createElement('button');
  nativeFork.setAttribute('aria-label', 'Fork Conversation');
  created[0].row.appendChild(nativeFork);
  assert.equal(ctrl.syncToolbars([created[0].tb]), 0);
  assert.equal(created[0].tb.getAttribute('data-ag-turn-branch-state'), 'native');
  assert.equal(created[0].tb.querySelector('[data-ag-turn-more-btn="true"]'), null);

  ctrl.dispose();
});

test('status-pill & turn-branch: 浮层视口边缘防溢出夹紧、Escape 焦点归还与 rAF 同步合并', () => {
  const { doc, win, flushRaf, pendingRafCount } = createRichMockDom({ innerWidth: 1280, innerHeight: 800 });

  // 1. status-pill 边缘防溢出 + Escape 精准归还触发者焦点 + scheduleSync 微批合并
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: doc,
    window: win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  doc.body.appendChild(ctrl.host);
  const shellEl = ctrl.host.shadowRoot.querySelector('#ag-status-pill-shell');
  const mainBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-button');
  const caretBtn = ctrl.host.shadowRoot.querySelector('#ag-status-pill-caret-btn');

  // 模拟胶囊贴近右下角边缘
  shellEl._rect = { left: 1210, top: 760, right: 1272, bottom: 786, width: 62, height: 26 };

  // scheduleSync 连续调用多次 -> 合并为单次 rAF
  ctrl.scheduleSync({ sessionId: 's1', status: 'draft' });
  ctrl.scheduleSync({ sessionId: 's1', status: 'in_progress' });
  ctrl.scheduleSync({ sessionId: 's1', status: 'in_review' });
  assert.equal(pendingRafCount(), 1, '同帧多次 scheduleSync 应合并为单次 rAF');
  flushRaf();
  assert.equal(ctrl.getState().status, 'in_review');

  // 从主按钮 ArrowDown 打开菜单，验证右下角夹紧与向上弹出
  mainBtn.dispatchEvent({ type: 'keydown', key: 'ArrowDown', target: mainBtn });
  assert.equal(ctrl.getState().menuOpen, true);
  const menuCard = ctrl.getMenuHost().shadowRoot.querySelector('.ag-sp-menu');
  assert.equal(menuCard.getAttribute('data-placement'), 'top', '贴近视口底边时应向上翻转展开');
  const leftPx = parseInt(menuCard.style.left, 10);
  const topPx = parseInt(menuCard.style.top, 10);
  assert.ok(leftPx >= 8 && leftPx + 196 <= 1280 - 8, `状态菜单水平位置不得溢出视口: left=${leftPx}`);
  assert.ok(topPx >= 8 && topPx <= 800 - 8, `状态菜单垂直位置不得溢出视口: top=${topPx}`);

  // 按 Escape 关闭菜单 -> 焦点应归还给实际触发打开菜单的 mainBtn
  doc.activeElement = null;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(doc.activeElement, mainBtn, '从主按钮打开菜单后按 Escape 应将焦点归还给主按钮');

  // 从箭头按钮打开 -> Escape 归还给 caretBtn
  caretBtn.click();
  assert.equal(ctrl.getState().menuOpen, true);
  doc.activeElement = null;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body, preventDefault() {}, stopPropagation() {} });
  assert.equal(doc.activeElement, caretBtn, '从箭头按钮打开菜单后按 Escape 应将焦点归还给箭头按钮');

  // observeMountContainer 忽略纯文本流式节点变动
  let reconcileCount = 0;
  const pillObs = ctrl.observeMountContainer(doc.body, () => { reconcileCount += 1; });
  assert.ok(pillObs);
  pillObs.trigger([{ type: 'childList', target: doc.body, addedNodes: [{ nodeType: 3, textContent: 'stream' }], removedNodes: [] }]);
  assert.equal(pendingRafCount(), 0);
  assert.equal(reconcileCount, 0);
  ctrl.destroy();

  // 2. turn-branch 右下角夹紧与 Escape 焦点归还
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  const tbCtrl = turnBranch.createTurnBranchController({ document: doc, window: win, t: (k) => k });
  tbCtrl.syncToolbars();
  const moreBtn = tb.querySelector('[data-ag-turn-more-btn="true"]');
  moreBtn._rect = { left: 1240, top: 760, right: 1268, bottom: 788, width: 28, height: 28 };
  tbCtrl.openMenuForButton(moreBtn, tb);
  const tbMenu = doc.getElementById('ag-turn-branch-menu');
  assert.ok(tbMenu && !tbMenu.hidden);
  assert.equal(tbMenu.getAttribute('data-placement'), 'top', '贴近底边时分支菜单应向上翻转展开');
  const tbLeft = parseInt(tbMenu.style.left, 10);
  const tbTop = parseInt(tbMenu.style.top, 10);
  assert.ok(tbLeft >= 8 && tbLeft + 180 <= 1280 - 8, `分支菜单水平位置不得溢出视口: left=${tbLeft}`);
  assert.ok(tbTop >= 8 && tbTop <= 800 - 8, `分支菜单垂直位置不得溢出视口: top=${tbTop}`);

  doc.activeElement = null;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body, preventDefault() {}, stopPropagation() {} });
  assert.equal(tbCtrl.getState().menuOpen, false);
  assert.equal(doc.activeElement, moreBtn, '分支菜单按 Escape 关闭后必须把焦点归还给触发按钮');
  tbCtrl.dispose();
});

test('sidecar-ui: 独立面板相同数据轮询零 DOM 重建，数据更新原地增量刷新且保留滚动位置', async () => {
  const { doc, win } = createRichMockDom({ innerWidth: 960, innerHeight: 720 });
  const ids = [
    'ag-sc-subtitle', 'ag-sc-mode-pill', 'ag-sc-refresh-btn', 'ag-sc-banner', 'ag-sc-migration-banner',
    'ag-sc-ctx-model', 'ag-sc-ctx-pct', 'ag-sc-ctx-ratio', 'ag-sc-ctx-bar', 'ag-sc-ctx-legend',
    'ag-sc-ctx-rem', 'ag-sc-ctx-headroom', 'ag-sc-ctx-segs', 'ag-sc-plan-tag', 'ag-sc-quota-rows',
    'ag-sc-acc-count', 'ag-sc-acc-list', 'ag-sc-version-tag', 'ag-sc-dual-desc', 'ag-sc-toggle-dual',
    'ag-sc-proxy-desc', 'ag-sc-toggle-proxy', 'ag-sc-proxy-url', 'ag-sc-save-proxy',
    'ag-sc-cc-desc', 'ag-sc-toggle-cc', 'ag-sc-cc-limit', 'ag-sc-save-cc',
    'ag-sc-sync-shortcut', 'ag-sc-relaunch-btn', 'ag-sc-toast', 'cv-model-status'
  ];
  for (const id of ids) {
    const tag = id.includes('btn') || id.includes('toggle') || id.includes('save') || id.includes('sync') ? 'button'
      : (id.includes('url') || id.includes('limit') ? 'input' : 'div');
    const el = doc.createElement(tag);
    el.id = id;
    doc.body.appendChild(el);
  }

  let fetchCallCount = 0;
  const mockSnapBase = () => ({
    ok: true,
    version: '1.0.74',
    panelLanguage: 'zh-CN',
    isRtl: false,
    i18n: {
      'sidecar.subtitle': '上下文与配额监控',
      'sidecar.hostMounted': '已挂载 · {n}',
      'sidecar.hostMountedDesc': '已接入 {n} 个窗口',
      'sidecar.switchSidebarOnly': '仅侧栏',
      'sidecar.noDebugBanner': '需要重启接入主窗口',
      'sidecar.relaunch': '重启客户端',
      'sidecar.on': '已开启',
      'sidecar.off': '已关闭',
      'sidecar.localProxyDesc': '本地代理说明',
      'sidecar.ctxProxyDesc': '上下文代理说明',
      'sidecar.ctxProxyUserOff': '已关闭',
      'sidecar.segMessages': '消息',
      'sidecar.segTools': '工具',
      'sidecar.ctxSegUnit': '{n} 项',
      'sidecar.accCount': '{n}',
      'sidecar.current': '当前',
      'sidecar.switch': '切换',
      'sidecar.cm.emptyUsageHint': '暂无外部模型调用'
    },
    scan: {
      latest: { modelLabel: 'Gemini 4 Neon', used: 40000, budget: 200000, percent: 20 },
      session: { total: { user: 25000, assistant: 10000, tools: 5000 } }
    },
    quota: {
      planTierName: 'Pro',
      pools: [
        { key: 'g4', title: 'Gemini', buckets: [{ windowKey: '5h', remainingPercent: 82, resetText: '2h' }] },
        { key: 'cl', title: 'Claude', buckets: [{ windowKey: '5h', remainingPercent: 64, resetText: '3h' }] }
      ]
    },
    accounts: {
      activeAccountEmail: 'alpha@example.com',
      accounts: [
        { email: 'alpha@example.com', planLabel: 'Pro' },
        { email: 'beta@example.com', planLabel: 'Free' },
        { email: 'gamma@example.com', planLabel: 'Ultra' },
        { email: 'delta@example.com', planLabel: 'Pro' },
        { email: 'epsilon@example.com', planLabel: 'Pro' },
        { email: 'zeta@example.com', planLabel: 'Pro' }
      ]
    },
    nativeBridgeState: { mountMode: 'dual', cdpConnected: false, injectedWindowCount: 0 },
    modules: { data: { modules: { proxy: { enabled: false, proxyUrl: 'http://127.0.0.1:7897' } } } },
    cloudCodeContext: { enabled: false, running: false, customModels: [] }
  });

  const sidecarSrc = readRel('sidecars/panel/sidecar-ui.js');
  const ctx = vm.createContext({
    document: doc,
    window: win,
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: win.requestAnimationFrame,
    fetch: async () => {
      fetchCallCount += 1;
      return { ok: true, status: 200, async json() { return mockSnapBase(); } };
    }
  });
  win.location = { search: '' };
  ctx.globalThis = ctx;
  vm.runInContext(sidecarSrc, ctx);

  const api = win.__AG_SIDECAR_UI_TEST__;
  assert.ok(api && typeof api.applySnapshot === 'function');

  // 首次渲染
  api.applySnapshot(mockSnapBase());
  const ctxBar = doc.getElementById('ag-sc-ctx-bar');
  const quotaRows = doc.getElementById('ag-sc-quota-rows');
  const accList = doc.getElementById('ag-sc-acc-list');
  const banner = doc.getElementById('ag-sc-banner');

  assert.equal(ctxBar.children.length, 2);
  assert.equal(quotaRows.children.length, 2);
  assert.equal(accList.children.length, 6);
  assert.equal(banner.hidden, false);

  const origSeg0 = ctxBar.children[0];
  const origQuota0 = quotaRows.children[0];
  const origAcc0 = accList.children[0];
  const origBannerBtn = banner.children[1];
  accList.scrollTop = 48;

  const statsAfterFirst = api.getRenderStats();
  assert.equal(statsAfterFirst.contextRebuilds, 1);
  assert.equal(statsAfterFirst.quotaRebuilds, 1);
  assert.equal(statsAfterFirst.accountsRebuilds, 1);

  // 连续 10 次轮询相同快照：必须严格零 DOM 重建，节点引用与滚动位置 100% 保持
  for (let i = 0; i < 10; i++) {
    api.applySnapshot(mockSnapBase());
  }
  const statsAfterSame = api.getRenderStats();
  assert.equal(statsAfterSame.contextRebuilds, 1, '相同快照轮询不得重建上下文进度条');
  assert.equal(statsAfterSame.quotaRebuilds, 1, '相同快照轮询不得重建配额卡片');
  assert.equal(statsAfterSame.accountsRebuilds, 1, '相同快照轮询不得重建账号列表');
  assert.ok(statsAfterSame.contextSkips >= 10);
  assert.ok(statsAfterSame.quotaSkips >= 10);
  assert.ok(statsAfterSame.accountsSkips >= 10);
  assert.ok(statsAfterSame.i18nSkips >= 10);
  assert.strictEqual(ctxBar.children[0], origSeg0);
  assert.strictEqual(quotaRows.children[0], origQuota0);
  assert.strictEqual(accList.children[0], origAcc0);
  assert.strictEqual(banner.children[1], origBannerBtn, '横幅文案未变时不得重建重启按钮');
  assert.equal(accList.scrollTop, 48, '轮询刷新期间账号列表 scrollTop 不得丢失');

  // 推送同结构数值更新快照：必须走原地增量更新（零节点重建），宽度/颜色/文本准确更新
  const updated = mockSnapBase();
  updated.scan.latest.used = 120000;
  updated.scan.latest.percent = 60;
  updated.scan.session.total = { user: 80000, assistant: 20000, tools: 20000 };
  updated.quota.pools[0].buckets[0].remainingPercent = 18;
  updated.accounts.accounts[1].planLabel = 'Pro';
  api.applySnapshot(updated);

  const statsAfterPatch = api.getRenderStats();
  assert.equal(statsAfterPatch.contextRebuilds, 1, '分段结构未变时上下文进度条应原地增量更新而非重建');
  assert.equal(statsAfterPatch.quotaRebuilds, 1, '配额列表结构未变时配额卡片应原地增量更新而非重建');
  assert.equal(statsAfterPatch.accountsRebuilds, 1, '账号列表结构未变时应原地增量更新而非重建');
  assert.equal(statsAfterPatch.contextPatches, 1);
  assert.equal(statsAfterPatch.quotaPatches, 1);
  assert.equal(statsAfterPatch.accountsPatches, 1);
  assert.strictEqual(ctxBar.children[0], origSeg0, '上下文分节节点引用必须保持不变');
  assert.strictEqual(quotaRows.children[0], origQuota0, '配额卡片节点引用必须保持不变');
  assert.strictEqual(accList.children[0], origAcc0, '账号节点引用必须保持不变');
  assert.equal(ctxBar.children[0].style.width, '50%');
  assert.equal(quotaRows.children[0].__agQuotaRefs.seg.style.width, '18%');
  assert.equal(quotaRows.children[0].__agQuotaRefs.seg.style.background, '#F59E0B');
  assert.equal(accList.children[1].__agAccRefs.tierEl.textContent, 'Pro');
  assert.equal(accList.scrollTop, 48);

  // 点击刷新按钮触发请求并激活旋转类名
  const refreshBtn = doc.getElementById('ag-sc-refresh-btn');
  refreshBtn.click();
  assert.equal(refreshBtn.classList.contains('is-spinning'), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(fetchCallCount >= 1);
});

test('GPU 合成层微动效、:focus-visible、prefers-reduced-motion 兜底与全局红线静态审计', () => {
  const pillSrc = readRel('src/renderer/status-pill.js');
  const triSrc = readRel('src/renderer/theme-tri-switch.js');
  const branchSrc = readRel('src/renderer/turn-branch.js');
  const sidecarJs = readRel('sidecars/panel/sidecar-ui.js');
  const sidecarCss = readRel('sidecars/panel/sidecar-ui.css');

  // 1. GPU 合成层 transform/opacity 与 prefers-reduced-motion 覆盖全部 4 个样式承载文件
  for (const [name, src] of [
    ['status-pill.js', pillSrc],
    ['theme-tri-switch.js', triSrc],
    ['turn-branch.js', branchSrc],
    ['sidecar-ui.css', sidecarCss]
  ]) {
    assert.match(src, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, `${name} 必须具备 prefers-reduced-motion: reduce 静默降级`);
    assert.match(src, /:focus-visible/, `${name} 必须具备键盘 :focus-visible 描边`);
    assert.match(src, /transform:\s*scale\(/, `${name} 必须具备合成层微缩放交互反馈`);
  }

  // 2. 浮层均使用 translate3d GPU 合成层弹出与 data-placement="top" 向上翻转支持
  assert.match(pillSrc, /translate3d\(0,\s*-4px,\s*0\)/);
  assert.match(pillSrc, /data-placement="top"/);
  assert.match(branchSrc, /translate3d\(0,\s*-4px,\s*0\)/);
  assert.match(branchSrc, /data-placement="top"/);

  // 3. 侧栏面板 CSS 补齐刷新旋转与无障碍降级
  assert.match(sidecarCss, /\.ag-sc-refresh-btn\[aria-busy="true"\]\s+\.ag-sc-refresh-icon/);
  assert.match(sidecarCss, /\.ag-sc-btn:focus-visible/);
  assert.match(sidecarCss, /\.cv-tab-pill:focus-visible/);
  assert.match(sidecarCss, /\.ag-sc-btn:active:not\(:disabled\)/);

  // 4. 严禁出现禁用词或违规亮紫色 hex 硬编码
  const forbiddenWordRe = /驾驶舱|cockpit|圣诞/i;
  const brightPurpleHexRe = /#(?:a855f7|9333ea|7c3aed|8b5cf6|c084fc|d946ef)/i;
  for (const [name, src] of [
    ['status-pill.js', pillSrc],
    ['theme-tri-switch.js', triSrc],
    ['turn-branch.js', branchSrc],
    ['sidecar-ui.js', sidecarJs],
    ['sidecar-ui.css', sidecarCss]
  ]) {
    assert.equal(forbiddenWordRe.test(src), false, `${name} 不得包含禁用词`);
    assert.equal(brightPurpleHexRe.test(src), false, `${name} 不得包含刺眼亮紫色硬编码`);
  }
});
