'use strict';

process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');
const { buildRenderer } = require('../scripts/build-renderer');

let cachedBuiltRendererSrc = null;

function getLatestBuiltRendererSrc() {
  if (cachedBuiltRendererSrc !== null) return cachedBuiltRendererSrc;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue553-bundle-'));
  const outPath = path.join(tmpDir, 'meter-renderer.js');
  const prevOut = process.env.AG_RENDERER_OUT;
  process.env.AG_RENDERER_OUT = outPath;
  try {
    buildRenderer({ targetFile: outPath });
    cachedBuiltRendererSrc = fs.readFileSync(outPath, 'utf8');
    return cachedBuiltRendererSrc;
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createIssue553RendererSandbox(opts = {}) {
  const rendererSrc = getLatestBuiltRendererSrc();

  function matchSingleSelector(el, selRaw) {
    let s = String(selRaw || '').trim();
    if (!s || !el || el.tagName === '#SHADOW-ROOT') return false;
    if (s.startsWith(':scope > ')) s = s.slice(9).trim();
    if (s === '*') return true;
    let rest = s;
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('.')) {
        const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('[')) {
        const m = rest.match(/^\[([^=\]^$*]+)(?:([*^$]?=)"([^"]*)")?(?:\s+i)?\]/);
        if (!m) return false;
        const attrName = m[1];
        const op = m[2] || '';
        const expected = m[3];
        const caseInsensitive = /\s+i\]$/.test(m[0]);
        if (!el.hasAttribute(attrName)) return false;
        const actual = String(el.getAttribute(attrName) || '');
        if (op) {
          const a = caseInsensitive ? actual.toLowerCase() : actual;
          const b = caseInsensitive ? expected.toLowerCase() : expected;
          if (op === '=' && a !== b) return false;
          if (op === '*=' && !a.includes(b)) return false;
          if (op === '^=' && !a.startsWith(b)) return false;
          if (op === '$=' && !a.endsWith(b)) return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const closeIdx = rest.indexOf(')');
        if (closeIdx < 0) return false;
        const inner = rest.slice(5, closeIdx).trim();
        if (matchSingleSelector(el, inner)) return false;
        rest = rest.slice(closeIdx + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchComplexSelector(el, rawSelector) {
    const groups = String(rawSelector || '').split(',').map((g) => g.trim()).filter(Boolean);
    return groups.some((group) => {
      const normalized = group.replace(/^:scope\s*>\s*/, '');
      const parts = normalized.split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        if (parts[i] === '>') {
          const parentSel = parts[i - 1];
          if (!cur || !matchSingleSelector(cur, parentSel)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let found = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    });
  }

  class SandboxClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFrom(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
    _syncTo() { this._el._className = Array.from(this._set).join(' '); this._el._attrs.set('class', this._el._className); }
    add(...cs) { cs.forEach((c) => c && this._set.add(c)); this._syncTo(); }
    remove(...cs) { cs.forEach((c) => this._set.delete(c)); this._syncTo(); }
    toggle(c, f) {
      const next = f === undefined ? !this._set.has(c) : Boolean(f);
      if (next) this._set.add(c); else this._set.delete(c);
      this._syncTo();
      return next;
    }
    contains(c) { return this._set.has(c); }
  }

  const shadowElements = new Map();
  class SandboxElement {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDoc;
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
      this.shadowRoot = null;
      this.classList = new SandboxClassList(this);
      this.listeners = new Map();
      this._rect = { left: 100, top: 40, width: 520, height: 420, right: 620, bottom: 460 };
      const styleMap = new Map();
      this.style = new Proxy(styleMap, {
        get(t, p) {
          if (p === 'setProperty') return (k, v) => t.set(String(k), String(v));
          if (p === 'getPropertyValue') return (k) => t.get(String(k)) || '';
          if (p === 'removeProperty') return (k) => t.delete(String(k));
          return t.get(String(p)) || '';
        },
        set(t, p, v) { t.set(String(p), v == null ? '' : String(v)); return true; }
      });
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
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this.children = []; this._textContent = String(v ?? ''); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); this.children = []; this._textContent = ''; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get previousElementSibling() {
      const p = this.parentNode;
      if (!p || !Array.isArray(p.children)) return null;
      const idx = p.children.indexOf(this);
      return idx > 0 ? p.children[idx - 1] : null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._syncFrom(val);
    }
    getAttribute(k) { const key = String(k); return this._attrs.has(key) ? this._attrs.get(key) : null; }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      child.remove();
      const idx = this.children.indexOf(ref);
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
    }
    insertAdjacentElement(pos, child) {
      if (pos === 'afterend' && this.parentNode) {
        child.remove();
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx + 1, 0, child);
        child.parentNode = this.parentNode;
        child.parentElement = this.parentNode;
        return child;
      }
      return this.appendChild(child);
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
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      let cur = target.parentNode;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) { return matchComplexSelector(this, sel); }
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
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    attachShadow() {
      const sr = new SandboxElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      sr.getElementById = (id) => {
        const found = sr.querySelector(`#${id}`);
        if (found) return found;
        if (!shadowElements.has(id)) {
          const fake = new SandboxElement('div', this.ownerDocument);
          fake.id = id;
          shadowElements.set(id, fake);
        }
        return shadowElements.get(id);
      };
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const evt = { type: ev.type, target: ev.target || this, preventDefault() {}, stopPropagation() {}, composedPath: () => [this] };
      for (const fn of Array.from(this.listeners.get(ev.type) || [])) fn(evt);
      return true;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    focus() {}
    getBoundingClientRect() { return { ...this._rect }; }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return new SandboxElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { doc.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(doc.listeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  doc.documentElement = new SandboxElement('html', doc);
  doc.head = new SandboxElement('head', doc);
  doc.body = new SandboxElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storageMap = new Map();
  if (opts.initialLocalStorage && typeof opts.initialLocalStorage === 'object') {
    for (const [k, v] of Object.entries(opts.initialLocalStorage)) {
      if (v !== null && v !== undefined) storageMap.set(String(k), String(v));
    }
  }
  const localStorage = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => { storageMap.set(String(k), String(v)); },
    removeItem: (k) => { storageMap.delete(String(k)); }
  };

  let fakeNowMs = 1_750_000_000_000;
  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNowMs);
      else super(...args);
    }
    static now() { return fakeNowMs; }
  };

  const loc = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: opts.initialPathname || '/',
    search: '',
    hash: '',
    origin: 'https://127.0.0.1',
    href: `https://127.0.0.1${opts.initialPathname || '/'}`
  };

  const savedPayloads = [];
  const winListeners = new Map();
  const sandbox = {
    window: null,
    globalThis: null,
    self: null,
    document: doc,
    localStorage,
    location: loc,
    history: { pushState() {}, replaceState() {} },
    navigator: { userAgent: 'Mozilla/5.0', language: 'zh-CN', clipboard: { writeText: async () => {} } },
    Date: FakeDate,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1', flexDirection: 'column', color: 'rgb(255,255,255)', backgroundColor: 'rgb(24,24,27)', fontFamily: 'sans-serif', position: 'relative' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    KeyboardEvent: class { constructor(type, init = {}) { this.type = type; this.key = init.key || ''; } },
    AbortController: globalThis.AbortController,
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    Intl: globalThis.Intl,
    Map, Set, WeakMap, WeakSet, Promise, Array, Object, Number, String, Boolean, RegExp, Math, JSON, Error, TypeError,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    __AGContextMeterCore: core,
    contextMeterCore: core,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  if (opts.bootSettings !== undefined) {
    sandbox.__AGContextMeterSettings = opts.bootSettings;
  }
  if (opts.getSettingsImpl || opts.saveSettingsImpl) {
    sandbox.contextMeterAPI = {
      getSettings: async () => (opts.getSettingsImpl ? await opts.getSettingsImpl() : { ok: true }),
      saveSettings: async (payload) => {
        savedPayloads.push(payload);
        if (opts.saveSettingsImpl) return await opts.saveSettingsImpl(payload);
        return { ok: true };
      }
    };
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const appShell = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarList._rect = { left: 0, top: 40, width: 220, height: 820, right: 220, bottom: 860 };
  appShell.appendChild(sidebarList);

  const titlebar = doc.createElement('header');
  titlebar.setAttribute('data-testid', 'conversation-header');
  titlebar._rect = { left: 220, top: 0, width: 1200, height: 40, right: 1420, bottom: 40 };
  const breadcrumb = doc.createElement('span');
  breadcrumb.setAttribute('data-testid', 'breadcrumb-segment');
  breadcrumb.textContent = 'Session A';
  titlebar.appendChild(breadcrumb);
  appShell.appendChild(titlebar);
  doc.body.appendChild(appShell);

  function addSidebarRow(sid, title) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', sid);
    row._rect = { left: 8, top: 60, width: 204, height: 32, right: 212, bottom: 92 };
    const titleWrap = doc.createElement('div');
    const titleSpan = doc.createElement('span');
    titleSpan.setAttribute('data-testid', 'conversation-title');
    titleSpan.textContent = title || sid;
    titleWrap.appendChild(titleSpan);
    row.appendChild(titleWrap);
    sidebarList.appendChild(row);
    return row;
  }

  function addConversationPane(sid) {
    const view = doc.createElement('div');
    view.setAttribute('data-testid', 'conversation-view');
    view.setAttribute('data-cascade-id', sid);
    view.setAttribute('data-focused', 'true');
    view._rect = { left: 240, top: 48, width: 540, height: 760, right: 780, bottom: 808 };
    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    msg.textContent = `Message in ${sid}`;
    view.appendChild(msg);
    const composer = doc.createElement('form');
    composer.className = 'surface-composer';
    composer._rect = { left: 252, top: 720, width: 516, height: 76, right: 768, bottom: 796 };
    const ta = doc.createElement('textarea');
    ta._rect = { left: 256, top: 730, width: 460, height: 48, right: 716, bottom: 778 };
    composer.appendChild(ta);
    view.appendChild(composer);
    appShell.appendChild(view);
    return view;
  }

  return {
    doc,
    sandbox,
    sidebarList,
    titlebar,
    localStorage,
    savedPayloads,
    addSidebarRow,
    addConversationPane,
    boot() {
      vm.runInNewContext(rendererSrc, sandbox, { filename: 'meter-renderer.js' });
      return sandbox.window.__AGContextMeter;
    }
  };
}

test('Issue #553 后端权威设置：空白目录保持极简默认关闭，历史手动状态自动恢复开启，显式关闭严格尊重', () => {
  assert.equal(collector.hasManualSavedSessionStatusEntries(null), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries([]), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries({}), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: '', b: 'none' }), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: { status: 'in_progress' } }), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: { status: 'in_review', source: 'auto' } }), false);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: 'todo' }), true);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: { status: 'todo', updatedAt: 1700000000000 } }), true);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: { status: 'in_progress', source: 'manual' } }), true);
  assert.equal(collector.hasManualSavedSessionStatusEntries({ a: { status: 'blocked' } }), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue553-collector-'));
  try {
    const fresh = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(fresh.ok, true);
    assert.equal(fresh.sessionStatusPillEnabled, false);
    assert.equal(fresh.sidebarStatusIconEnabled, false);
    assert.equal(fresh.sessionStatusPillEnabledExplicit, false);
    assert.equal(fresh.sidebarStatusIconEnabledExplicit, false);
    assert.equal(fresh.displayModePresets.compact.sessionStatusPill, false);

    collector.savePluginSettings({
      sessionStatusMap: {
        '11111111-1111-4111-8111-111111111111': { status: 'in_progress', updatedAt: 1700000000000 },
        '22222222-2222-4222-8222-222222222222': { status: 'in_review', source: 'auto', updatedAt: 1700000000001 }
      }
    }, { stateDir: tmpDir });
    const autoOnly = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(autoOnly.sessionStatusPillEnabled, false);
    assert.equal(autoOnly.sidebarStatusIconEnabled, false);
    assert.equal(autoOnly.sessionStatusPillEnabledExplicit, false);
    assert.equal(autoOnly.sidebarStatusIconEnabledExplicit, false);

    collector.savePluginSettings({
      sessionStatusMap: {
        '11111111-1111-4111-8111-111111111111': { status: 'todo', updatedAt: 1700000000000 }
      }
    }, { stateDir: tmpDir });
    const upgraded = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(upgraded.sessionStatusPillEnabled, true);
    assert.equal(upgraded.sidebarStatusIconEnabled, true);
    assert.equal(upgraded.sessionStatusPillEnabledExplicit, false);
    assert.equal(upgraded.sidebarStatusIconEnabledExplicit, false);

    collector.savePluginSettings({
      sidebarStatusIconEnabled: false,
      sessionStatusPillEnabled: false
    }, { stateDir: tmpDir });
    const explicitOff = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(explicitOff.sessionStatusPillEnabled, false);
    assert.equal(explicitOff.sidebarStatusIconEnabled, false);
    assert.equal(explicitOff.sessionStatusPillEnabledExplicit, true);
    assert.equal(explicitOff.sidebarStatusIconEnabledExplicit, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #553 精简模式手动设定任意会话状态当帧自动显影且自动状态机不误开启', () => {
  const SID_A = '11111111-1111-4111-8111-111111111111';
  const SID_B = '22222222-2222-4222-8222-222222222222';
  const h = createIssue553RendererSandbox({
    initialPathname: `/c/${SID_A}`,
    initialLocalStorage: {
      ag_display_mode: 'compact'
    },
    saveSettingsImpl: async () => ({ ok: true })
  });
  const rowA = h.addSidebarRow(SID_A, 'Active Session');
  const rowB = h.addSidebarRow(SID_B, 'Other Session');
  h.addConversationPane(SID_A);

  const api = h.boot();
  try {
    const s0 = api.getSessionStatusPillStateForTest();
    assert.equal(s0.displayMode, 'compact');
    assert.equal(s0.enabled, false);
    assert.equal(s0.sidebarIconEnabled, false);
    assert.equal(s0.displayModePresets.compact.sessionStatusPill, false);
    assert.equal(s0.mounted, false);

    api.setSessionStatusForTest('in_progress', SID_A, { source: 'auto' });
    const afterAuto = api.getSessionStatusPillStateForTest();
    assert.equal(afterAuto.enabled, false);
    assert.equal(afterAuto.sidebarIconEnabled, false);
    assert.equal(afterAuto.mounted, false);
    assert.equal(rowA.querySelector('[data-ag-sidebar-status="icon"]'), null);

    api.setSessionStatusForTest('todo', SID_B, { source: 'manual' });
    const afterManualOther = api.getSessionStatusPillStateForTest();
    assert.equal(afterManualOther.enabled, true);
    assert.equal(afterManualOther.sidebarIconEnabled, true);
    assert.equal(afterManualOther.modeFeatureEnabled, true);
    assert.equal(afterManualOther.mounted, true);
    assert.equal(h.localStorage.getItem('ag_sidebar_status_icon_enabled'), 'true');
    assert.equal(h.localStorage.getItem('ag_session_status_pill_enabled'), 'true');

    const iconB = rowB.querySelector('[data-ag-sidebar-status="icon"]');
    assert.ok(iconB, '侧栏其他会话行应立即渲染状态图标');
    assert.equal(iconB.getAttribute('data-status'), 'todo');

    api.setSessionStatusForTest('todo', SID_A, { source: 'manual' });
    const afterManualActive = api.getSessionStatusPillStateForTest();
    assert.equal(afterManualActive.mounted, true);
    assert.equal(afterManualActive.state?.status, 'todo');
    assert.equal(afterManualActive.state?.label, '待办');
    const iconA = rowA.querySelector('[data-ag-sidebar-status="icon"]');
    assert.ok(iconA, '侧栏当前活跃会话行应立即渲染状态图标');
    assert.equal(iconA.getAttribute('data-status'), 'todo');

    const persistHit = h.savedPayloads.some(
      (p) => p && p.sidebarStatusIconEnabled === true && p.sessionStatusPillEnabled === true
    );
    assert.equal(persistHit, true);
  } finally {
    api.dispose();
  }
});

test('Issue #553 精简模式批量设置会话状态同样当帧自动显影并解除预设双向死锁', () => {
  const SID_A = '33333333-3333-4333-8333-333333333333';
  const SID_B = '44444444-4444-4444-8444-444444444444';
  const h = createIssue553RendererSandbox({
    initialPathname: `/c/${SID_A}`,
    initialLocalStorage: {
      ag_display_mode: 'compact'
    },
    saveSettingsImpl: async () => ({ ok: true })
  });
  const rowA = h.addSidebarRow(SID_A, 'Batch A');
  const rowB = h.addSidebarRow(SID_B, 'Batch B');
  h.addConversationPane(SID_A);

  const api = h.boot();
  try {
    assert.equal(api.getSessionStatusPillStateForTest().enabled, false);
    assert.equal(api.getSessionStatusPillStateForTest().sidebarIconEnabled, false);

    api.applySessionStatusBatchForTest({ [SID_A]: 'todo', [SID_B]: 'in_review' });
    const afterBatch = api.getSessionStatusPillStateForTest();
    assert.equal(afterBatch.enabled, true);
    assert.equal(afterBatch.sidebarIconEnabled, true);
    assert.equal(afterBatch.mounted, true);
    assert.equal(afterBatch.state?.status, 'todo');
    assert.equal(rowA.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'todo');
    assert.equal(rowB.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'in_review');

    api.setDisplayModePresetForTest('compact', 'sessionStatusPill', true);
    assert.equal(api.getSessionStatusPillStateForTest().displayModePresets.compact.sessionStatusPill, true);
    assert.equal(api.getSessionStatusPillStateForTest().enabled, true);

    api.setSessionStatusPillEnabledForTest(false, { persist: true });
    const afterToggleOff = api.getSessionStatusPillStateForTest();
    assert.equal(afterToggleOff.enabled, false);
    assert.equal(afterToggleOff.displayModePresets.compact.sessionStatusPill, false);
    assert.equal(afterToggleOff.modeFeatureEnabled, false);
    assert.equal(afterToggleOff.mounted, false);

    api.setSessionStatusPillEnabledForTest(true, { persist: true });
    assert.equal(api.getSessionStatusPillStateForTest().mounted, true);

    api.setDisplayModePresetForTest('compact', 'sessionStatusPill', false);
    const afterPresetOff = api.getSessionStatusPillStateForTest();
    assert.equal(afterPresetOff.enabled, false);
    assert.equal(afterPresetOff.displayModePresets.compact.sessionStatusPill, false);
    assert.equal(afterPresetOff.modeFeatureEnabled, false);
    assert.equal(afterPresetOff.mounted, false);
  } finally {
    api.dispose();
  }
});

test('Issue #553 loadSettings 恢复仅存于 localStorage 的历史手动状态且严格尊重显式关闭', async () => {
  const SID_A = '55555555-5555-4555-8555-555555555555';

  const hAuto = createIssue553RendererSandbox({
    initialPathname: `/c/${SID_A}`,
    initialLocalStorage: {
      ag_display_mode: 'compact',
      ag_session_status_map_v1: JSON.stringify({
        [SID_A]: { status: 'todo', updatedAt: 1700000000000 }
      })
    },
    getSettingsImpl: async () => ({
      ok: true,
      displayMode: 'compact',
      sessionStatusPillEnabled: false,
      sessionStatusPillEnabledExplicit: false,
      sidebarStatusIconEnabled: false,
      sidebarStatusIconEnabledExplicit: false,
      sessionStatusMap: {},
      sessionStatusMapPersisted: false,
      uiPreferences: {}
    }),
    saveSettingsImpl: async () => ({ ok: true })
  });
  const rowAuto = hAuto.addSidebarRow(SID_A, 'Legacy LocalStorage Todo');
  hAuto.addConversationPane(SID_A);
  const apiAuto = hAuto.boot();
  try {
    await apiAuto.loadSettingsForTest();
    const st = apiAuto.getSessionStatusPillStateForTest();
    assert.equal(st.enabled, true);
    assert.equal(st.sidebarIconEnabled, true);
    assert.equal(st.mounted, true);
    assert.equal(st.state?.status, 'todo');
    assert.equal(hAuto.localStorage.getItem('ag_sidebar_status_icon_enabled'), 'true');
    assert.equal(hAuto.localStorage.getItem('ag_session_status_pill_enabled'), 'true');
    assert.equal(rowAuto.querySelector('[data-ag-sidebar-status="icon"]')?.getAttribute('data-status'), 'todo');
    const migrated = hAuto.savedPayloads.some(
      (p) => p && p.sidebarStatusIconEnabled === true && p.sessionStatusPillEnabled === true && p.sessionStatusMap?.[SID_A]?.status === 'todo'
    );
    assert.equal(migrated, true);
  } finally {
    apiAuto.dispose();
  }

  const hExplicitOff = createIssue553RendererSandbox({
    initialPathname: `/c/${SID_A}`,
    initialLocalStorage: {
      ag_display_mode: 'compact',
      ag_session_status_map_v1: JSON.stringify({
        [SID_A]: { status: 'todo', updatedAt: 1700000000000 }
      })
    },
    getSettingsImpl: async () => ({
      ok: true,
      displayMode: 'compact',
      sessionStatusPillEnabled: false,
      sessionStatusPillEnabledExplicit: true,
      sidebarStatusIconEnabled: false,
      sidebarStatusIconEnabledExplicit: true,
      sessionStatusMap: {
        [SID_A]: { status: 'todo', updatedAt: 1700000000000 }
      },
      sessionStatusMapPersisted: true,
      uiPreferences: {
        sessionStatusPillEnabled: false,
        sidebarStatusIconEnabled: false
      }
    }),
    saveSettingsImpl: async () => ({ ok: true })
  });
  const rowOff = hExplicitOff.addSidebarRow(SID_A, 'Explicit Off Todo');
  hExplicitOff.addConversationPane(SID_A);
  const apiOff = hExplicitOff.boot();
  try {
    await apiOff.loadSettingsForTest();
    const st = apiOff.getSessionStatusPillStateForTest();
    assert.equal(st.enabled, false);
    assert.equal(st.sidebarIconEnabled, false);
    assert.equal(st.mounted, false);
    assert.equal(rowOff.querySelector('[data-ag-sidebar-status="icon"]'), null);
  } finally {
    apiOff.dispose();
  }
});
