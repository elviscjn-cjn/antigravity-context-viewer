'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const collector = require('../lib/meter-collector.js');
const AGStatusPill = require('../src/renderer/status-pill.js');
const AGSidebarQuickPin = require('../src/renderer/sidebar-quick-pin.js');
const AGSidebarStatus = require('../src/renderer/sidebar-status.js');
const AGSidebarRecent = require('../src/renderer/sidebar-recent.js');
const AGSessionBatchManager = require('../src/renderer/session-batch-manager.js');
const AGContextMenuHub = require('../src/renderer/context-menu-hub.js');

globalThis.AGStatusPill = AGStatusPill;
globalThis.AGSidebarQuickPin = AGSidebarQuickPin;
globalThis.AGSidebarStatus = AGSidebarStatus;
globalThis.AGSidebarRecent = AGSidebarRecent;

function createMiniDom() {
  const listenersByTarget = new WeakMap();

  class MiniElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; }
      };
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this._textContent = '';
      this._innerHTML = '';
      this.classList = {
        add: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(' ');
        },
        remove: (...cls) => {
          const cur = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          this.className = Array.from(cur).join(' ');
        },
        toggle: (c, force) => {
          const has = this.classList.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(c);
          else this.classList.remove(c);
          return next;
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentNode() { return this.parentElement; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get title() { return this.attrs.get('title') || ''; }
    set title(v) { this.attrs.set('title', String(v || '')); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this.children = [];
      this._innerHTML = String(v ?? '');
    }

    setAttribute(name, val) {
      const k = String(name);
      const v = String(val ?? '');
      this.attrs.set(k, v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = v;
      }
    }
    getAttribute(name) {
      const k = String(name);
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(name) { return this.attrs.has(String(name)); }
    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      if (!refNode) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(refNode);
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const old of this.children) old.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    addEventListener(type, fn, capture = false) {
      if (!listenersByTarget.has(this)) listenersByTarget.set(this, []);
      listenersByTarget.get(this).push({ type, fn, capture: Boolean(capture) });
    }
    removeEventListener(type, fn, capture = false) {
      const arr = listenersByTarget.get(this);
      if (!arr) return;
      const idx = arr.findIndex((x) => x.type === type && x.fn === fn && x.capture === Boolean(capture));
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      const evt = {
        bubbles: true,
        cancelable: true,
        defaultPrevented: false,
        _stopped: false,
        _immediateStopped: false,
        target: this,
        currentTarget: this,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        stopImmediatePropagation() { this._stopped = true; this._immediateStopped = true; },
        ...ev
      };
      const path = [];
      let cur = this;
      while (cur) {
        path.push(cur);
        cur = cur.parentElement;
      }
      for (let i = path.length - 1; i >= 0; i -= 1) {
        const node = path[i];
        evt.currentTarget = node;
        const arr = (listenersByTarget.get(node) || []).filter((x) => x.type === evt.type && x.capture);
        for (const h of arr) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
        if (evt._stopped) return !evt.defaultPrevented;
      }
      for (let i = 0; i < path.length; i += 1) {
        const node = path[i];
        evt.currentTarget = node;
        const arr = (listenersByTarget.get(node) || []).filter((x) => x.type === evt.type && !x.capture);
        for (const h of arr) {
          h.fn(evt);
          if (evt._immediateStopped) break;
        }
        if (evt._stopped || !evt.bubbles) return !evt.defaultPrevented;
      }
      return !evt.defaultPrevented;
    }
    click(extra = {}) {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', ...extra });
    }

    matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((sel) => matchSimpleSelector(this, sel));
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const res = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(selector)) res.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return res;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchSingleToken(el, token) {
    let rest = token.trim();
    if (!rest) return false;
    const notRe = /:not\(([^)]+)\)/g;
    let mNot;
    while ((mNot = notRe.exec(rest)) !== null) {
      if (matchSingleToken(el, mNot[1])) return false;
    }
    rest = rest.replace(notRe, '');
    const attrRe = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g;
    let mAttr;
    while ((mAttr = attrRe.exec(rest)) !== null) {
      const attrName = mAttr[1].trim();
      const op = mAttr[2] || '';
      const expected = mAttr[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(expected)) return false;
      } else if (op === '^=') {
        if (actual === null || !actual.startsWith(expected)) return false;
      } else if (op === '$=') {
        if (actual === null || !actual.endsWith(expected)) return false;
      }
    }
    rest = rest.replace(attrRe, '');
    const classRe = /\.([a-zA-Z0-9_-]+)/g;
    let mCls;
    while ((mCls = classRe.exec(rest)) !== null) {
      if (!el.classList.contains(mCls[1])) return false;
    }
    rest = rest.replace(classRe, '');
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    let mId;
    while ((mId = idRe.exec(rest)) !== null) {
      if (el.id !== mId[1]) return false;
    }
    rest = rest.replace(idRe, '').trim();
    if (rest && rest !== '*') {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    return true;
  }

  function matchSimpleSelector(el, sel) {
    const tokens = sel.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    if (!matchSingleToken(el, tokens[tokens.length - 1])) return false;
    if (tokens.length === 1) return true;
    let cur = el.parentElement;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      let matched = false;
      while (cur) {
        if (matchSingleToken(cur, tokens[i])) {
          matched = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!matched) return false;
    }
    return true;
  }

  const docListeners = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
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
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 820,
    location: { pathname: '/' },
    history: {
      pushed: [],
      pushState(_s, _t, url) {
        this.pushed.push(url);
        win.location.pathname = url;
      }
    },
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
    matchMedia: () => ({ matches: false })
  };

  return { doc, win };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); }
  };
}

test('1. collector preferences: defaults, persistence and clamping for all 6 sidebarRecent* fields', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidebar-recent-prefs-'));
  try {
    const def = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(def.sidebarRecentEnabled, false);
    assert.equal(def.sidebarRecentLimit, 5);
    assert.equal(def.sidebarRecentSortBy, 'last_active');
    assert.equal(def.sidebarRecentScope, 'all');
    assert.equal(def.sidebarRecentSyncFilterLimit, false);
    assert.equal(def.sidebarRecentCollapsed, false);

    collector.savePluginSettings({
      sidebarRecentEnabled: true,
      sidebarRecentLimit: 12,
      sidebarRecentSortBy: 'status_priority',
      sidebarRecentScope: 'current_project',
      sidebarRecentSyncFilterLimit: true,
      sidebarRecentCollapsed: true
    }, { stateDir: tmpDir });
    const loaded = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(loaded.sidebarRecentEnabled, true);
    assert.equal(loaded.sidebarRecentLimit, 12);
    assert.equal(loaded.sidebarRecentSortBy, 'status_priority');
    assert.equal(loaded.sidebarRecentScope, 'current_project');
    assert.equal(loaded.sidebarRecentSyncFilterLimit, true);
    assert.equal(loaded.sidebarRecentCollapsed, true);

    collector.savePluginSettings({
      uiPreferences: {
        sidebarRecentLimit: 999,
        sidebarRecentSortBy: 'unknown_mode',
        sidebarRecentScope: 'unknown_scope'
      }
    }, { stateDir: tmpDir });
    const clampedHigh = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(clampedHigh.sidebarRecentLimit, 30);
    assert.equal(clampedHigh.sidebarRecentSortBy, 'last_active');
    assert.equal(clampedHigh.sidebarRecentScope, 'all');

    collector.savePluginSettings({ sidebarRecentLimit: 0 }, { stateDir: tmpDir });
    assert.equal(collector.getPluginSettings({ stateDir: tmpDir }).sidebarRecentLimit, 1);

    collector.savePluginSettings({ sidebarRecentLimit: 'not-a-number' }, { stateDir: tmpDir });
    assert.equal(collector.getPluginSettings({ stateDir: tmpDir }).sidebarRecentLimit, 5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. selectRecentSessions: Top-N eviction, no pinned deduplication, 3 sort modes, scope + graceful fallback, archive backfill', () => {
  const base = 1760000000000;
  const candidates = [
    { id: 's1', title: 'Pinned Active', pinned: true, lastActiveMs: base + 60000, createdAtMs: base + 1000, workspaceUri: 'file:///D:/proj-a', groupLabel: 'proj-a' },
    { id: 's2', title: 'Normal Newest Created', pinned: false, lastActiveMs: base + 40000, createdAtMs: base + 90000, workspaceUri: 'file:///D:/proj-a', groupLabel: 'proj-a' },
    { id: 's3', title: 'In Review Session', pinned: false, lastActiveMs: base + 30000, createdAtMs: base + 20000, workspaceUri: 'file:///D:/proj-b', groupLabel: 'proj-b' },
    { id: 's4', title: 'Blocked Older', pinned: false, lastActiveMs: base + 10000, createdAtMs: base + 5000, workspaceUri: 'file:///D:/proj-a', groupLabel: 'proj-a' },
    { id: 's5', title: 'In Progress Mid', pinned: false, lastActiveMs: base + 50000, createdAtMs: base + 30000, workspaceUri: 'file:///D:/proj-b', groupLabel: 'proj-b' },
    { id: 's6', title: 'Very Old', pinned: false, lastActiveMs: base + 5000, createdAtMs: base + 2000, workspaceUri: 'file:///D:/proj-a', groupLabel: 'proj-a' }
  ];
  const statusMap = {
    s3: { status: 'in_review', updatedAt: base + 30000 },
    s4: { status: 'blocked', updatedAt: base + 10000 },
    s5: { status: 'in_progress', updatedAt: base + 50000 }
  };

  const r1 = AGSidebarRecent.selectRecentSessions(candidates, statusMap, { limit: 3, sortBy: 'last_active', scope: 'all' });
  assert.deepEqual(r1.items.map((x) => x.id), ['s1', 's5', 's2']);
  assert.equal(r1.items[0].pinned, true, 'pinned sessions must remain in Recent Sessions (no deduplication)');

  const r1Backfill = AGSidebarRecent.selectRecentSessions(candidates, statusMap, {
    limit: 3,
    sortBy: 'last_active',
    scope: 'all',
    archivedSet: new Set(['s5'])
  });
  assert.deepEqual(r1Backfill.items.map((x) => x.id), ['s1', 's2', 's3']);

  const r2 = AGSidebarRecent.selectRecentSessions(candidates, statusMap, { limit: 3, sortBy: 'created_at', scope: 'all' });
  assert.deepEqual(r2.items.map((x) => x.id), ['s2', 's5', 's3']);

  const r3 = AGSidebarRecent.selectRecentSessions(candidates, statusMap, { limit: 4, sortBy: 'status_priority', scope: 'all' });
  assert.deepEqual(r3.items.map((x) => x.id), ['s4', 's3', 's5', 's1']);

  const r4 = AGSidebarRecent.selectRecentSessions(candidates, statusMap, {
    limit: 5,
    sortBy: 'last_active',
    scope: 'current_project',
    activeWorkspace: { uri: 'D:\\proj-a' }
  });
  assert.equal(r4.scopeFallback, false);
  assert.deepEqual(r4.items.map((x) => x.id), ['s1', 's2', 's4', 's6']);

  const r5 = AGSidebarRecent.selectRecentSessions(candidates, statusMap, {
    limit: 3,
    sortBy: 'last_active',
    scope: 'current_project',
    activeWorkspace: null
  });
  assert.equal(r5.scopeFallback, true);
  assert.deepEqual(r5.items.map((x) => x.id), ['s1', 's5', 's2']);
});

test('3. Native sidebar customizer menu detection, insertion position, submenu interaction, kebab exclusion and Auto-pin hint', () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const configChanges = [];

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: false,
    limit: 5,
    onConfigChange: (patch) => configChanges.push(patch)
  });
  ctrl.start();

  const kebabMenu = doc.createElement('div');
  kebabMenu.setAttribute('role', 'menu');
  const pinItem = doc.createElement('div');
  pinItem.setAttribute('role', 'menuitem');
  pinItem.setAttribute('data-testid', 'conversation-pin-menu-item');
  pinItem.textContent = '置顶会话';
  const renameItem = doc.createElement('div');
  renameItem.setAttribute('role', 'menuitem');
  renameItem.textContent = '重命名';
  const delItem = doc.createElement('div');
  delItem.setAttribute('role', 'menuitem');
  delItem.textContent = '删除';
  kebabMenu.appendChild(pinItem);
  kebabMenu.appendChild(renameItem);
  kebabMenu.appendChild(delItem);
  doc.body.appendChild(kebabMenu);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(kebabMenu, win), false);
  assert.equal(ctrl.scanNativeCustomizerMenus(), 0);
  assert.equal(kebabMenu.querySelector('[data-ag-recent-menu-entry="true"]'), null);

  const customizerMenu = doc.createElement('div');
  customizerMenu.setAttribute('role', 'menu');
  customizerMenu.setAttribute('data-radix-menu-content', '');
  const mkItem = (txt, role = 'menuitem') => {
    const d = doc.createElement('div');
    if (role) d.setAttribute('role', role);
    d.textContent = txt;
    return d;
  };
  const groupItem = mkItem('分组方式 工作区');
  const sortItem = mkItem('排序方式 最近活动');
  const archivedItem = mkItem('仅已归档');
  const sepAdv = doc.createElement('div');
  sepAdv.setAttribute('role', 'separator');
  const advHeader = mkItem('高级', '');
  const autoPinItem = doc.createElement('div');
  autoPinItem.setAttribute('role', 'menuitem');
  const apLbl = doc.createElement('span');
  apLbl.textContent = '自动置顶';
  const apSw = doc.createElement('button');
  apSw.setAttribute('role', 'switch');
  apSw.setAttribute('aria-checked', 'true');
  autoPinItem.appendChild(apLbl);
  autoPinItem.appendChild(apSw);
  customizerMenu.appendChild(groupItem);
  customizerMenu.appendChild(sortItem);
  customizerMenu.appendChild(archivedItem);
  customizerMenu.appendChild(sepAdv);
  customizerMenu.appendChild(advHeader);
  customizerMenu.appendChild(autoPinItem);
  doc.body.appendChild(customizerMenu);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(customizerMenu, win), true);
  assert.equal(AGSidebarRecent.detectNativeAutoPinEnabled(customizerMenu), true);
  assert.equal(ctrl.scanNativeCustomizerMenus(), 1);

  const injectedEntry = customizerMenu.querySelector('[data-ag-recent-menu-entry="true"]');
  assert.ok(injectedEntry, 'Recent Sessions entry must be injected into native customizer menu');
  const idxArchived = customizerMenu.children.indexOf(archivedItem);
  const idxInjected = customizerMenu.children.indexOf(injectedEntry);
  const idxSep = customizerMenu.children.indexOf(sepAdv);
  assert.equal(idxInjected, idxArchived + 1);
  assert.equal(idxInjected, idxSep - 1);
  assert.equal(injectedEntry.querySelector('[data-testid="ag-sbr-menu-entry-summary"]').textContent, '关');

  injectedEntry.click();
  const submenu = doc.querySelector('[data-testid="ag-sidebar-recent-submenu"]');
  assert.ok(submenu, 'Submenu must open when clicking injected entry');
  assert.equal(submenu.querySelector('[data-testid="ag-sbr-autopin-hint"]'), null, 'Hint stays hidden while Recent Sessions is off');

  submenu.querySelector('[data-testid="ag-sbr-sub-enabled-switch"]').click();
  assert.equal(ctrl.getState().enabled, true);
  assert.ok(submenu.querySelector('[data-testid="ag-sbr-autopin-hint"]'), 'Subtle hint appears when both native Auto pin and Recent Sessions are on');

  submenu.querySelector('[data-testid="ag-sbr-sub-limit-8"]').click();
  assert.equal(ctrl.getState().limit, 8);
  assert.equal(injectedEntry.querySelector('[data-testid="ag-sbr-menu-entry-summary"]').textContent, '8 条');

  submenu.querySelector('[data-testid="ag-sbr-sub-limit-inc"]').click();
  assert.equal(ctrl.getState().limit, 9);

  submenu.querySelector('[data-testid="ag-sbr-sub-sort-status_priority"]').click();
  assert.equal(ctrl.getState().sortBy, 'status_priority');

  submenu.querySelector('[data-testid="ag-sbr-sub-scope-current_project"]').click();
  assert.equal(ctrl.getState().scope, 'current_project');

  submenu.querySelector('[data-testid="ag-sbr-sub-sync-filter-switch"]').click();
  assert.equal(ctrl.getState().syncFilterLimit, true);

  assert.ok(configChanges.some((p) => p.sidebarRecentEnabled === true));
  assert.ok(configChanges.some((p) => p.sidebarRecentLimit === 9));
  assert.ok(configChanges.some((p) => p.sidebarRecentSortBy === 'status_priority'));
  assert.ok(configChanges.some((p) => p.sidebarRecentScope === 'current_project'));
  assert.ok(configChanges.some((p) => p.sidebarRecentSyncFilterLimit === true));

  const enMenu = doc.createElement('div');
  enMenu.setAttribute('role', 'menu');
  enMenu.appendChild(mkItem('Group by Workspace'));
  enMenu.appendChild(mkItem('Archived only'));
  enMenu.appendChild(mkItem('Mark all as read'));
  doc.body.appendChild(enMenu);
  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(enMenu, win), true);

  ctrl.dispose();
  assert.equal(doc.querySelector('[data-ag-recent-menu-entry="true"]'), null);
  assert.equal(doc.querySelector('[data-testid="ag-sidebar-recent-submenu"]'), null);
});

test('4. Integration: Sidebar Status Filter yield + "Recent N" chip + Batch Manager (sync, dedup, invert, scoped Shift, click guard, archive backfill) + Context Menu + Quick Pin', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1765000000000;

  const hostWrap = doc.createElement('div');
  hostWrap.id = 'sidebar-host-wrap';
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const virtualInner = doc.createElement('div');
  virtualInner.setAttribute('data-index', '0');

  const sessions = [
    { id: 'c1', title: 'Session Alpha', pinned: true, lastModifiedTime: base + 50000, createdTime: base + 10000, status: 'in_review' },
    { id: 'c2', title: 'Session Beta', pinned: false, lastModifiedTime: base + 40000, createdTime: base + 20000, status: 'in_review' },
    { id: 'c3', title: 'Session Gamma', pinned: false, lastModifiedTime: base + 30000, createdTime: base + 30000, status: 'in_review' },
    { id: 'c4', title: 'Session Delta', pinned: false, lastModifiedTime: base + 20000, createdTime: base + 40000, status: 'blocked' },
    { id: 'c5', title: 'Session Epsilon', pinned: false, lastModifiedTime: base + 10000, createdTime: base + 50000, status: 'in_review' }
  ];

  const pinCalls = [];
  for (const s of sessions) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', s.id);
    row.setAttribute('data-pinned', s.pinned ? 'true' : 'false');
    const title = doc.createElement('span');
    title.setAttribute('data-testid', 'conversation-title');
    title.textContent = s.title;
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    const archBtn = doc.createElement('button');
    archBtn.setAttribute('data-testid', 'conversation-archive-button');
    actions.appendChild(archBtn);
    row.appendChild(title);
    row.appendChild(actions);
    row.__reactFiber$mock = {
      memoizedProps: {
        items: [{ testId: 'conversation-pin-menu-item', onClick: () => { pinCalls.push(s.id); row.setAttribute('data-pinned', row.getAttribute('data-pinned') === 'true' ? 'false' : 'true'); } }]
      },
      return: null
    };
    virtualInner.appendChild(row);
  }
  sidebarList.appendChild(virtualInner);
  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: Object.fromEntries(sessions.map((s) => [s.id, {
                summary: s.title,
                lastModifiedTime: s.lastModifiedTime,
                createdTime: s.createdTime,
                annotations: { pinned: s.pinned }
              }]))
            }
          })
        }
      }
    },
    return: null
  };
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify(
    Object.fromEntries(sessions.map((s) => [s.id, { status: s.status, updatedAt: s.lastModifiedTime, source: 'manual' }]))
  ));

  const navigatedIds = [];
  const quickPinCtrl = AGSidebarQuickPin.createSidebarQuickPinController({ document: doc, window: win, lang: 'zh-CN' });
  quickPinCtrl.start();

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true,
    recentEnabled: true,
    recentLimit: 2,
    recentSyncFilterLimit: true,
    quickPinController: quickPinCtrl
  });
  statusCtrl.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    statusIconEnabled: true,
    quickPinController: quickPinCtrl,
    isStatusFilterActive: () => statusCtrl.isFilterActive(),
    onNavigateSession: (sid) => { navigatedIds.push(sid); return true; }
  });
  recentCtrl.start();

  const batchCtrl = AGSessionBatchManager.createSessionBatchController({
    document: doc,
    window: win,
    invokeBatchAction: async (payload) => {
      if (payload.action === 'set_archived') return { ok: true, txId: 'tx-arch-1', count: payload.sessionIds.length };
      if (payload.action === 'undo') return { ok: true, txId: 'tx-arch-1', action: 'set_archived', restoredIds: ['c1'], count: 1 };
      return { ok: true, txId: 'tx-generic', count: payload.sessionIds?.length || 0 };
    }
  });
  batchCtrl.start();

  const sec = recentCtrl.getSectionEl();
  assert.ok(sec);
  assert.equal(sec.parentElement, hostWrap);
  assert.equal(hostWrap.getAttribute('data-ag-sb-host-wrap'), 'true');
  assert.equal(sidebarList.getAttribute('data-ag-sb-host-scroll'), 'true');
  assert.equal(virtualInner.querySelector('[data-ag-recent-row="true"]'), null, 'Must never mutate native virtual scroll list');
  const recentRows = Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]'));
  assert.deepEqual(recentRows.map((r) => r.getAttribute('data-cascade-id')), ['c1', 'c2', 'c3']);
  for (const r of recentRows) {
    assert.equal(r.tagName, 'DIV');
    assert.equal(r.getAttribute('role'), 'listitem');
    assert.equal(r.getAttribute('tabindex'), '0');
    assert.ok(r.querySelector('[data-ag-sidebar-status="icon"]'), 'Recent row reuses 14px status icon');
  }

  const c2RecentPinBtn = recentRows[1].querySelector('button[data-ag-quick-pin="true"]');
  assert.ok(c2RecentPinBtn, 'Quick-pin button must mount on recent row actions');
  c2RecentPinBtn.click();
  assert.deepEqual(pinCalls, ['c2'], 'Clicking quick-pin on recent row delegates to native row pin action');

  const ctxHit = AGContextMenuHub.extractSidebarRowFromEvent(recentRows[0].querySelector('[data-testid="conversation-title"]'));
  assert.ok(ctxHit);
  assert.equal(ctxHit.sessionId, 'c1');
  assert.equal(ctxHit.sessionTitle, 'Session Alpha');

  batchCtrl.enterSelectionMode();
  assert.equal(sec.getAttribute('data-ag-batch-mode'), 'true');
  recentRows[0].click();
  assert.deepEqual(navigatedIds, [], 'Batch mode click on recent row must not navigate');
  assert.deepEqual(batchCtrl.getSelectedIds(), ['c1']);
  const nativeC1Cb = virtualInner.querySelector('[data-cascade-id="c1"] [data-ag-batch-checkbox="true"]');
  const recentC1Cb = recentRows[0].querySelector('[data-ag-batch-checkbox="true"]');
  assert.equal(nativeC1Cb.getAttribute('aria-checked'), 'true');
  assert.equal(recentC1Cb.getAttribute('aria-checked'), 'true');

  recentRows[2].click({ shiftKey: true });
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['c1', 'c2', 'c3']);

  batchCtrl.invertSelection();
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['c4', 'c5'], 'invertSelection must deduplicate IDs shared by Recent and Native rows');

  batchCtrl.clearSelection();
  recentRows[0].click();
  await batchCtrl.executeQuickArchiveBatch();
  const afterArchiveIds = Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]')).map((r) => r.getAttribute('data-cascade-id'));
  assert.deepEqual(afterArchiveIds, ['c2', 'c3', 'c4'], 'Archived session evicted immediately & c4 backfilled');

  await batchCtrl.triggerUndo('tx-arch-1');
  const afterUndoIds = Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]')).map((r) => r.getAttribute('data-cascade-id'));
  assert.deepEqual(afterUndoIds, ['c1', 'c2', 'c3'], 'Undoing archive restores c1 into Recent Sessions');
  batchCtrl.exitSelectionMode();

  sec.querySelectorAll('[data-ag-recent-row="true"]')[0].click();
  assert.deepEqual(navigatedIds, ['c1']);

  statusCtrl.toggleStatusSelection('in_review', false);
  assert.equal(sec.hidden, true, 'Recent Sessions must hide when status filter overlay is active');
  assert.equal(sec.getAttribute('data-yielded-by-filter'), 'true');
  const recentChip = statusCtrl.getFilterBarEl().querySelector('[data-testid="ag-sb-filter-recent-limit"]');
  assert.ok(recentChip, 'Filter banner must show Recent N toggle chip');
  assert.equal(recentChip.getAttribute('aria-pressed'), 'true', 'Auto-enabled when recentSyncFilterLimit is true');
  assert.equal(statusCtrl.getFilterResultsEl().querySelectorAll('[data-ag-sb-result-row="true"]').length, 2, 'Truncated to top 2 matching sessions');

  recentChip.click();
  assert.equal(statusCtrl.getFilterResultsEl().querySelectorAll('[data-ag-sb-result-row="true"]').length, 4);

  statusCtrl.clearFilter();
  assert.equal(sec.hidden, false, 'Recent Sessions restores when status filter is cleared');

  batchCtrl.dispose();
  recentCtrl.dispose();
  statusCtrl.dispose();
  quickPinCtrl.dispose();
  assert.equal(doc.querySelector('[data-testid="ag-sidebar-recent-section"]'), null);
  assert.equal(doc.getElementById(AGSidebarRecent.STYLE_ID), null);
  assert.equal(hostWrap.getAttribute('data-ag-sb-host-wrap'), null);
});

async function waitForSidebarScripts(send) {
  const deadline = Date.now() + 8000;
  do {
    const ready = await send('Runtime.evaluate', {
      expression: "document.readyState === 'complete' && !!window.AGStatusPill?.STATUS_STORAGE_KEY"
        + " && typeof window.AGSidebarStatus?.createSidebarStatusController === 'function'"
        + " && typeof window.AGSidebarRecent?.createSidebarRecentController === 'function'"
        + " && typeof window.AGSessionBatchManager?.createSessionBatchController === 'function'",
      returnByValue: true
    });
    if (ready.result?.value === true) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail('Timed out waiting for the sidebar fixture and its controller scripts');
}

function findBrowser() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

test('5. Real Chromium E2E: 256px narrow sidebar no-wrap, light/dark themes, Issue #500 dynamic background compliance & native customizer submenu flow', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge binary available');
    return;
  }

  const routes = {
    '/status-pill.js': fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8'),
    '/sidebar-quick-pin.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-quick-pin.js'), 'utf8'),
    '/sidebar-status.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8'),
    '/sidebar-recent.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-recent.js'), 'utf8'),
    '/session-batch-manager.js': fs.readFileSync(path.join(ROOT, 'src/renderer/session-batch-manager.js'), 'utf8'),
    '/context-menu-hub.js': fs.readFileSync(path.join(ROOT, 'src/renderer/context-menu-hub.js'), 'utf8')
  };

  const html = `<!doctype html>
<html class="dark ag-dynbg-active ag-dynbg-full-immersive">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1280px; height: 820px; overflow: hidden; font-family: system-ui, sans-serif; background: #18181b; color: #f4f4f5; }
  aside { width: 256px; height: 820px; display: flex; flex-direction: column; border-right: 1px solid rgba(255,255,255,0.1); }
  .list-wrap { position: relative; flex: 1 1 0%; min-height: 0; width: 100%; }
  [data-testid="conversation-list-sidebar"] { width: 100%; height: 100%; overflow-y: auto; padding: 0 8px; }
  [data-testid="conversation-row-sidebar"] { height: 30px; display: flex; align-items: center; justify-content: space-between; padding: 0 8px; font-size: 13px; }
  .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
</head>
<body>
  <aside id="left-sidebar" data-ag-dynbg-chrome="sidebar">
    <div id="list-wrap" class="list-wrap">
      <div id="conv-list" data-testid="conversation-list-sidebar">
        <div id="virtual-inner" data-index="0">
          <div data-testid="conversation-row-sidebar" data-cascade-id="e1" data-pinned="true">
            <span data-testid="conversation-title" class="truncate">这是一个非常非常长用来测试256像素窄侧栏单行不折行与省略号截断的对话标题一</span>
            <button type="button" data-testid="conversation-kebab" style="display:none">...</button>
            <span class="agy-row-status">2m</span>
          </div>
          <div data-testid="conversation-row-sidebar" data-cascade-id="e2" data-pinned="false">
            <span data-testid="conversation-title" class="truncate">ExtremelyLongUnbrokenConversationTitleWithoutSpacesToVerifyNoHorizontalOverflowIn256pxSidebar</span>
            <span class="agy-row-status">1h</span>
          </div>
          <div data-testid="conversation-row-sidebar" data-cascade-id="e3" data-pinned="false">
            <span data-testid="conversation-title" class="truncate">第三条常规对话记录标题</span>
            <span class="agy-row-status">3h</span>
          </div>
        </div>
      </div>
    </div>
  </aside>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-quick-pin.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
  <script src="/session-batch-manager.js"></script>
  <script src="/context-menu-hub.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const p = (req.url || '/').split('?')[0];
    if (p === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, p)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(routes[p]);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-e2e-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
      '--window-size=1280,820', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('DevTools URL timeout: ' + buf.slice(0, 300))), 15000);
      proc.stderr.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      });
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('Browser exited: ' + code)); });
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let b = ''; r.on('data', (d) => { b += d; });
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (target?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl);

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    await waitForSidebarScripts(send);

    const evalRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        localStorage.setItem('ag_session_status_map_v1', JSON.stringify({
          e1: { status: 'in_progress', updatedAt: Date.now() },
          e2: { status: 'blocked', updatedAt: Date.now() - 1000 }
        }));
        const recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage,
          enabled: true, limit: 3, sortBy: 'last_active', statusIconEnabled: true, theme: 'dark', lang: 'zh-CN'
        });
        recentCtrl.start();
        const batchCtrl = window.AGSessionBatchManager.createSessionBatchController({
          document, window, invokeBatchAction: async () => ({ ok: true })
        });
        batchCtrl.start();
        await new Promise(r => setTimeout(r, 50));

        const sec = document.querySelector('[data-testid="ag-sidebar-recent-section"]');
        const rows = Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]'));
        const rowMetrics = rows.map(r => {
          const rect = r.getBoundingClientRect();
          const titleRect = r.querySelector('[data-testid="conversation-title"]').getBoundingClientRect();
          const timeRect = r.querySelector('.ag-sbr-time').getBoundingClientRect();
          return {
            height: Math.round(rect.height),
            overflowX: r.scrollWidth > r.clientWidth + 1,
            nestedButton: Boolean(r.querySelector('button button')),
            titleNotOverlappingTime: titleRect.right <= timeRect.left + 1
          };
        });
        const secCs = getComputedStyle(sec);

        // Simulate native customizer menu with single inner wrapper + strict Radix capture DismissableLayer
        const popperWrap = document.createElement('div');
        popperWrap.setAttribute('data-radix-popper-content-wrapper', '');
        const menu = document.createElement('div');
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('data-slot', 'popover-content');
        menu.style.cssText = 'position:fixed;left:180px;top:60px;width:220px;background:#222;';
        menu.innerHTML = '<div class="p-1"><div role="menuitem">分组方式 工作区</div><div role="menuitem" id="m-arch">仅已归档 <button role="switch" aria-checked="true"></button></div><div role="separator" id="m-sep"></div><div id="m-adv">高级</div><div role="menuitem" id="m-ap">自动置顶 <button role="switch" aria-checked="false"></button></div></div>';
        popperWrap.appendChild(menu);
        document.body.appendChild(popperWrap);
        // Simulate strict capture-phase DismissableLayer closing native menu on outside pointerdown
        const dismissHandler = (ev) => {
          if (popperWrap.isConnected && !menu.contains(ev.target)) {
            popperWrap.remove();
          }
        };
        document.addEventListener('pointerdown', dismissHandler, true);
        await new Promise(r => setTimeout(r, 60));
        const innerBox = menu.firstElementChild;
        const injectedAll = menu.querySelectorAll('[data-ag-recent-menu-entry="true"]');
        const injected = injectedAll[0];
        const innerChildren = Array.from(innerBox.children);
        const insertedBetweenArchAndSep = innerChildren.indexOf(injected) === innerChildren.indexOf(document.getElementById('m-arch')) + 1
          && innerChildren.indexOf(injected) === innerChildren.indexOf(document.getElementById('m-sep')) - 1;
        injected.click();
        await new Promise(r => setTimeout(r, 30));
        const sub = document.querySelector('[data-testid="ag-sidebar-recent-submenu"]');
        const subRect = sub.getBoundingClientRect();
        const autoPinHintFalsePositive = Boolean(sub.querySelector('[data-testid="ag-sbr-autopin-hint"]'));

        // Simulate scrollbar press on submenu container itself (target === submenuEl) vs interactive button press
        const scrollbarPtrEv = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
        sub.dispatchEvent(scrollbarPtrEv);
        const scrollbarMouseEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        sub.dispatchEvent(scrollbarMouseEv);
        const scrollbarPointerDefaultPrevented = scrollbarPtrEv.defaultPrevented;
        const scrollbarMouseDefaultPrevented = scrollbarMouseEv.defaultPrevented;
        const subSurvivedScrollbarPress = Boolean(document.querySelector('[data-testid="ag-sidebar-recent-submenu"]'));

        // Simulate real pointer sequence (pointerdown -> mousedown -> click) on submenu button inside capture DismissableLayer
        const btnLimit8 = sub.querySelector('[data-testid="ag-sbr-sub-limit-8"]');
        const btnPtrEv = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
        btnLimit8.dispatchEvent(btnPtrEv);
        const btnMouseEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        btnLimit8.dispatchEvent(btnMouseEv);
        const buttonPointerDefaultPrevented = btnPtrEv.defaultPrevented;
        const buttonMouseDefaultPrevented = btnMouseEv.defaultPrevented;
        await new Promise(r => setTimeout(r, 20));
        btnLimit8.click();
        await new Promise(r => setTimeout(r, 20));
        const limitAfterDismissRace = recentCtrl.getState().limit;
        const subSurvivedDismissRace = Boolean(document.querySelector('[data-testid="ag-sidebar-recent-submenu"]'));

        // Switch theme to light
        recentCtrl.setTheme('light');
        const lightThemeAttr = sec.getAttribute('data-theme');
        const subLightThemeAttr = sub.getAttribute('data-theme');

        // Clicking outside closes detached submenu cleanly
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 20));
        const subClosedOnOutsideClick = document.querySelector('[data-testid="ag-sidebar-recent-submenu"]') === null;
        document.removeEventListener('pointerdown', dismissHandler, true);

        // Enter batch mode & verify narrow-bar fit on live DOM rows
        batchCtrl.enterSelectionMode();
        await new Promise(r => setTimeout(r, 30));
        const liveRows = Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]'));
        const batchOverflow = liveRows.length === 0 || liveRows.some(r => r.scrollWidth > r.clientWidth + 1);
        batchCtrl.exitSelectionMode();

        // Right-click live Recent row e1 -> context menu opens & "Native more actions" delegates to native e1 kebab button
        let nativeKebabClicks = 0;
        document.querySelector('[data-testid="conversation-row-sidebar"][data-cascade-id="e1"] button[data-testid="conversation-kebab"]')
          .addEventListener('click', () => { nativeKebabClicks += 1; });
        const ctxHub = window.AGContextMenuHub.createContextMenuHub({
          document, window, lang: 'zh-CN', theme: 'dark', sidebarContextMenuMode: 'enhanced'
        });
        ctxHub.start();
        const liveE1Row = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="e1"]');
        liveE1Row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 100 }));
        await new Promise(r => setTimeout(r, 30));
        const ctxHost = document.getElementById('ag-context-menu-hub-host');
        const moreBtn = ctxHost?.shadowRoot?.querySelector('[data-testid="ag-cm-native-more"]');
        const hasNativeMoreOnRecent = Boolean(moreBtn);
        if (moreBtn) moreBtn.click();
        ctxHub.dispose();

        // Verify cross-project sub-label layout in 256px narrow sidebar (All projects vs Current project)
        // including real Quick-Pin button hover geometry (zero overlap) and short-viewport submenu scrollTop preservation
        const crossQuickPinCtrl = window.AGSidebarQuickPin.createSidebarQuickPinController({
          document, window, lang: 'zh-CN'
        });
        crossQuickPinCtrl.start();
        const crossProjMeta = new Map([
          ['e1', { projectName: 'antigravity-context-viewer-extremely-long-monorepo-workspace-name', workspaceUri: 'file:///d%3A/ws/antigravity-context-viewer', updatedAt: Date.now() }],
          ['e2', { projectName: 'ProjectBeta-跨项目副标题单行省略测试', workspaceUri: 'file:///d%3A/ws/project-beta', updatedAt: Date.now() - 1000 }],
          ['e3', { projectName: 'antigravity-context-viewer-extremely-long-monorepo-workspace-name', workspaceUri: 'file:///d%3A/ws/antigravity-context-viewer', updatedAt: Date.now() - 2000 }]
        ]);
        const crossCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage,
          enabled: true, limit: 3, sortBy: 'last_active', scope: 'all',
          statusIconEnabled: true, theme: 'dark', lang: 'zh-CN',
          quickPinController: crossQuickPinCtrl,
          getCollectorSessionMeta: () => crossProjMeta,
          getActiveWorkspace: () => 'file:///d%3A/ws/antigravity-context-viewer'
        });
        recentCtrl.dispose();
        crossCtrl.start();
        await new Promise(r => setTimeout(r, 40));
        const crossSec = document.querySelector('[data-testid="ag-sidebar-recent-section"]');
        const crossRowsAll = Array.from(crossSec.querySelectorAll('[data-ag-recent-row="true"]'));
        const crossAllMetrics = crossRowsAll.map(r => {
          const rect = r.getBoundingClientRect();
          const titleRect = r.querySelector('[data-testid="conversation-title"]').getBoundingClientRect();
          const grpEl = r.querySelector('[data-testid="ag-sidebar-recent-group"]');
          const grpRect = grpEl ? grpEl.getBoundingClientRect() : null;
          const timeRect = r.querySelector('.ag-sbr-time').getBoundingClientRect();
          const pinBtn = r.querySelector('button[data-ag-quick-pin="true"]');
          const pinRect = pinBtn ? pinBtn.getBoundingClientRect() : null;
          const statusIco = r.querySelector('[data-ag-sidebar-status="icon"]');
          const statusRect = statusIco ? statusIco.getBoundingClientRect() : null;
          const rowMidY = rect.top + rect.height / 2;
          return {
            hasGroupAttr: r.getAttribute('data-has-group') === 'true',
            groupText: grpEl ? grpEl.textContent : '',
            height: Math.round(rect.height),
            overflowX: r.scrollWidth > r.clientWidth + 1,
            listOverflowX: crossSec.querySelector('.ag-sbr-list').scrollWidth > crossSec.querySelector('.ag-sbr-list').clientWidth + 1,
            titleNotOverlappingTime: titleRect.right <= timeRect.left + 1,
            groupNotOverlappingTime: grpRect ? grpRect.right <= timeRect.left + 1 : false,
            groupSingleLine: grpRect ? grpRect.height <= 18 : false,
            hasQuickPin: Boolean(pinRect),
            titleNotOverlappingQuickPin: pinRect ? titleRect.right <= pinRect.left + 1 : false,
            groupNotOverlappingQuickPin: (pinRect && grpRect) ? grpRect.right <= pinRect.left + 1 : false,
            quickPinVerticallyCentered: pinRect ? Math.abs((pinRect.top + pinRect.height / 2) - rowMidY) <= 3 : false,
            statusIconVerticallyCentered: statusRect ? Math.abs((statusRect.top + statusRect.height / 2) - rowMidY) <= 3 : true
          };
        });
        batchCtrl.enterSelectionMode();
        await new Promise(r => setTimeout(r, 30));
        const crossBatchRows = Array.from(crossSec.querySelectorAll('[data-ag-recent-row="true"]'));
        const crossBatchOverflow = crossBatchRows.length === 0 || crossBatchRows.some(r => r.scrollWidth > r.clientWidth + 1);
        const crossBatchCbCentered = crossBatchRows.every(r => {
          const cb = r.querySelector('[data-ag-batch-checkbox="true"]');
          if (!cb) return false;
          const rr = r.getBoundingClientRect();
          const cr = cb.getBoundingClientRect();
          return Math.abs((cr.top + cr.height / 2) - (rr.top + rr.height / 2)) <= 3;
        });
        batchCtrl.exitSelectionMode();

        // Short-viewport submenu scrollTop preservation check on real Chromium scrollable submenu
        crossSec.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]').click();
        await new Promise(r => setTimeout(r, 20));
        const scrollSub = document.querySelector('[data-testid="ag-sidebar-recent-submenu"]');
        scrollSub.style.maxHeight = '160px';
        const scrollSubCanScroll = scrollSub.scrollHeight > scrollSub.clientHeight + 20;
        scrollSub.scrollTop = 90;
        const scrollBeforeToggle = scrollSub.scrollTop;
        scrollSub.querySelector('[data-testid="ag-sbr-sub-sync-filter-switch"]').click();
        await new Promise(r => setTimeout(r, 20));
        const scrollAfterToggle = scrollSub.scrollTop;
        crossSec.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]').click();

        crossCtrl.setConfig({ scope: 'current_project' });
        await new Promise(r => setTimeout(r, 30));
        const currentProjRows = Array.from(crossSec.querySelectorAll('[data-ag-recent-row="true"]'));
        const currentProjMetrics = currentProjRows.map(r => ({
          hasGroupEl: Boolean(r.querySelector('[data-testid="ag-sidebar-recent-group"]')),
          height: Math.round(r.getBoundingClientRect().height),
          overflowX: r.scrollWidth > r.clientWidth + 1
        }));

        // Clean dispose
        batchCtrl.dispose();
        crossCtrl.dispose();
        crossQuickPinCtrl.dispose();
        return {
          rowCount: rows.length,
          rowMetrics,
          backdropFilter: secCs.backdropFilter || secCs.webkitBackdropFilter || 'none',
          injectedCount: injectedAll.length,
          insertedBetweenArchAndSep,
          autoPinHintFalsePositive,
          scrollbarPointerDefaultPrevented,
          scrollbarMouseDefaultPrevented,
          subSurvivedScrollbarPress,
          buttonPointerDefaultPrevented,
          buttonMouseDefaultPrevented,
          limitAfterDismissRace,
          subSurvivedDismissRace,
          subClosedOnOutsideClick,
          submenuInViewport: subRect.left >= 0 && subRect.right <= 1280 && subRect.top >= 0 && subRect.bottom <= 820,
          lightThemeAttr,
          subLightThemeAttr,
          batchOverflow,
          hasNativeMoreOnRecent,
          nativeKebabClicks,
          crossAllMetrics,
          crossBatchOverflow,
          crossBatchCbCentered,
          scrollSubCanScroll,
          scrollBeforeToggle,
          scrollAfterToggle,
          currentProjMetrics,
          cleanAfterDispose: document.querySelector('[data-testid="ag-sidebar-recent-section"]') === null
            && document.querySelector('[data-ag-recent-menu-entry="true"]') === null
        };
      })()`
    });
    assert.equal(evalRes.exceptionDetails, undefined, String(evalRes.exceptionDetails?.exception?.description || ''));
    const v = evalRes.result.value;
    assert.equal(v.rowCount, 3);
    assert.equal(v.backdropFilter, 'none', 'Issue #500: Recent section must have backdrop-filter: none');
    assert.equal(v.injectedCount, 1, 'Wrapper popover must inject exactly 1 menu entry');
    assert.equal(v.insertedBetweenArchAndSep, true, 'Single-wrapper menu must insert between Archived only and Advanced separator, not at top');
    assert.equal(v.autoPinHintFalsePositive, false, 'Archived-only ON must not trigger false-positive Auto-pin conflict hint');
    assert.equal(v.scrollbarPointerDefaultPrevented, false, 'Pressing submenu container/scrollbar must NOT call pointerdown preventDefault()');
    assert.equal(v.scrollbarMouseDefaultPrevented, false, 'Pressing submenu container/scrollbar must NOT call mousedown preventDefault()');
    assert.equal(v.subSurvivedScrollbarPress, true, 'Submenu must survive capture DismissableLayer on scrollbar press');
    assert.equal(v.buttonPointerDefaultPrevented, true, 'Pressing interactive submenu button should preventDefault to avoid Radix focus-loss');
    assert.equal(v.buttonMouseDefaultPrevented, true, 'Mousedown on interactive submenu button should preventDefault to avoid Radix focus-loss');
    assert.equal(v.limitAfterDismissRace, 8, 'Clicking submenu button under capture Radix DismissableLayer must apply setting');
    assert.equal(v.subSurvivedDismissRace, true, 'Submenu must survive capture DismissableLayer closing native menu during click');
    assert.equal(v.subClosedOnOutsideClick, true, 'Detached submenu must close on subsequent outside pointerdown');
    assert.equal(v.hasNativeMoreOnRecent, true, 'Right-click on Recent row should expose native More actions via native row kebab fallback');
    assert.equal(v.nativeKebabClicks, 1, 'Clicking native More actions from Recent row context menu must click native kebab button');
    for (const m of v.rowMetrics) {
      assert.ok(m.height <= 34, `256px narrow sidebar row must stay single-line (got ${m.height}px)`);
      assert.equal(m.overflowX, false, 'Row must not horizontally overflow 256px sidebar');
      assert.equal(m.nestedButton, false, 'Must have no nested <button>');
      assert.equal(m.titleNotOverlappingTime, true, 'Truncated title must not overlap relative timestamp');
    }
    assert.equal(v.crossAllMetrics.length, 3);
    for (const m of v.crossAllMetrics) {
      assert.equal(m.hasGroupAttr, true, 'All-projects row with groupLabel must carry data-has-group=true');
      assert.ok(m.groupText.length > 0, 'All-projects row must display project sub-label');
      assert.ok(m.height >= 36 && m.height <= 46, `All-projects row with sub-label must stay compact (got ${m.height}px)`);
      assert.equal(m.overflowX, false, 'Cross-project row must not horizontally overflow 256px sidebar');
      assert.equal(m.listOverflowX, false, 'Recent list must have zero horizontal scroll in 256px sidebar');
      assert.equal(m.titleNotOverlappingTime, true, 'Title must not overlap timestamp on cross-project row');
      assert.equal(m.groupNotOverlappingTime, true, 'Project sub-label must not overlap timestamp on cross-project row');
      assert.equal(m.groupSingleLine, true, 'Project sub-label must remain single-line ellipsis');
      assert.equal(m.hasQuickPin, true, 'Cross-project row must mount quick-pin button');
      assert.equal(m.titleNotOverlappingQuickPin, true, 'Title must not overlap 24px hover quick-pin button in 256px narrow sidebar');
      assert.equal(m.groupNotOverlappingQuickPin, true, 'Project sub-label must not overlap 24px hover quick-pin button in 256px narrow sidebar');
      assert.equal(m.quickPinVerticallyCentered, true, 'Hover quick-pin button must stay vertically aligned on 2-line cross-project row');
      assert.equal(m.statusIconVerticallyCentered, true, 'Status icon must stay vertically aligned on 2-line cross-project row');
    }
    assert.equal(v.crossBatchOverflow, false, 'Cross-project rows with batch checkboxes must not overflow 256px sidebar');
    assert.equal(v.crossBatchCbCentered, true, 'Batch checkboxes must stay vertically aligned on 2-line cross-project rows');
    assert.equal(v.scrollSubCanScroll, true, 'Short-viewport submenu must become vertically scrollable');
    assert.ok(v.scrollBeforeToggle >= 80 && v.scrollAfterToggle >= 80, `Clicking bottom switch in scrolled submenu must preserve scrollTop (before=${v.scrollBeforeToggle}, after=${v.scrollAfterToggle})`);
    assert.equal(v.currentProjMetrics.length, 2, 'Current project scope must filter to matching workspace rows');
    for (const m of v.currentProjMetrics) {
      assert.equal(m.hasGroupEl, false, 'Current project scope without fallback must omit redundant project sub-label');
      assert.ok(m.height <= 34, `Current project row must stay compact single-line (got ${m.height}px)`);
      assert.equal(m.overflowX, false, 'Current project row must not overflow 256px sidebar');
    }
    assert.equal(v.submenuInViewport, true, 'Submenu must stay within viewport bounds');
    assert.equal(v.lightThemeAttr, 'light');
    assert.equal(v.subLightThemeAttr, 'light');
    assert.equal(v.batchOverflow, false, 'Batch checkboxes in 256px narrow sidebar must not overflow');
    assert.equal(v.cleanAfterDispose, true);
  } finally {
    try { ws?.send(JSON.stringify({ id: 99999, method: 'Browser.close', params: {} })); } catch { }
    try { ws?.close(); } catch { }
    try { proc?.stdout?.destroy?.(); } catch { }
    try { proc?.stderr?.destroy?.(); } catch { }
    try { proc?.kill(); } catch { }
    if (process.platform === 'win32' && proc?.pid) {
      try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { }
    }
    try { proc?.unref?.(); } catch { }
    try { server.closeAllConnections?.(); } catch { }
    await new Promise((r) => server.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch { }
  }
});

test('6. Edge cases: cross-section Shift guard, live status_priority re-sort on ag-session-status-changed, and settings UI wiring', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1766000000000;

  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const sessions = [
    { id: 'x1', title: 'One', lastModifiedTime: base + 50000 },
    { id: 'x2', title: 'Two', lastModifiedTime: base + 40000 },
    { id: 'x3', title: 'Three', lastModifiedTime: base + 30000 },
    { id: 'x4', title: 'Four', lastModifiedTime: base + 20000 },
    { id: 'x5', title: 'Five', lastModifiedTime: base + 10000 }
  ];
  for (const s of sessions) {
    const r = doc.createElement('div');
    r.setAttribute('data-testid', 'conversation-row-sidebar');
    r.setAttribute('data-cascade-id', s.id);
    const t = doc.createElement('span');
    t.setAttribute('data-testid', 'conversation-title');
    t.textContent = s.title;
    r.appendChild(t);
    sidebarList.appendChild(r);
  }
  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: Object.fromEntries(sessions.map((s) => [s.id, { summary: s.title, lastModifiedTime: s.lastModifiedTime }]))
            }
          })
        }
      }
    },
    return: null
  };
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    x2: { status: 'in_progress', updatedAt: base + 40000 }
  }));

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'status_priority',
    statusIconEnabled: true
  });
  recentCtrl.start();

  const batchCtrl = AGSessionBatchManager.createSessionBatchController({
    document: doc,
    window: win,
    invokeBatchAction: async () => ({ ok: true })
  });
  batchCtrl.start();

  assert.deepEqual(recentCtrl.getState().renderedIds, ['x2', 'x1', 'x3']);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    x2: { status: 'in_progress', updatedAt: base + 40000 },
    x5: { status: 'blocked', updatedAt: base + 60000 }
  }));
  win.dispatchEvent(new win.CustomEvent('ag-session-status-changed', { detail: { sessionId: 'x5', status: 'blocked' } }));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['x5', 'x2', 'x1'], 'status_priority must re-sort live on ag-session-status-changed');

  batchCtrl.enterSelectionMode();
  const recentX5 = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="x5"]');
  const nativeX4 = sidebarList.querySelector('[data-testid="conversation-row-sidebar"][data-cascade-id="x4"]');
  recentX5.click();
  assert.deepEqual(batchCtrl.getSelectedIds(), ['x5']);
  nativeX4.click({ shiftKey: true });
  assert.deepEqual(batchCtrl.getSelectedIds().sort(), ['x4', 'x5'], 'Cross-section Shift click must degrade to single-row toggle');

  batchCtrl.dispose();
  recentCtrl.dispose();

  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/context-settings-ui.js'), 'utf8');
  for (const id of [
    'ag-ns-row-sidebar-recent-enabled',
    'ag-ns-row-sidebar-recent-limit',
    'ag-ns-row-sidebar-recent-sort-by',
    'ag-ns-row-sidebar-recent-scope',
    'ag-ns-row-sidebar-recent-sync-filter-limit',
    'cvSession.sidebarRecentEnabled',
    'cvSession.sidebarRecentLimit',
    'cvSession.sidebarRecentSortBy',
    'cvSession.sidebarRecentScope',
    'cvSession.sidebarRecentSyncFilterLimit'
  ]) {
    assert.ok(settingsUiSrc.includes(id), `context-settings-ui.js must include ${id}`);
  }
});

test('7. Hardening regressions: subagent isolation, multi-workspace JSON URIs, unpin DOM override, batch header order, non-overlay filter recovery, keyboard child-button isolation & icon-only archive', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1767000000000;

  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');

  const topSessions = [
    { id: 't1', title: 'Top One', pinned: true, lastModifiedTime: base + 50000, createdTime: base + 10000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws-a' }, { workspaceFolderAbsoluteUri: 'file:///d%3A/ws-b' }] },
    { id: 't2', title: 'Top Two', pinned: false, lastModifiedTime: base + 40000, createdTime: base + 30000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws-a' }] },
    { id: 't3', title: 'Top Three', pinned: false, lastModifiedTime: base + 30000, createdTime: base + 40000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws-b' }] },
    { id: 't4', title: 'Top Four', pinned: false, lastModifiedTime: base + 20000, createdTime: base + 50000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws-b' }] }
  ];

  for (const s of topSessions) {
    const r = doc.createElement('div');
    r.setAttribute('data-testid', 'conversation-row-sidebar');
    r.setAttribute('data-cascade-id', s.id);
    r.setAttribute('data-pinned', s.pinned ? 'true' : 'false');
    const t = doc.createElement('span');
    t.setAttribute('data-testid', 'conversation-title');
    t.textContent = s.title;
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    const archBtn = doc.createElement('button');
    archBtn.setAttribute('data-testid', 'conversation-archive-button');
    const kebabBtn = doc.createElement('button');
    kebabBtn.setAttribute('data-testid', 'conversation-kebab');
    actions.appendChild(archBtn);
    actions.appendChild(kebabBtn);
    r.appendChild(t);
    r.appendChild(actions);
    r.__reactFiber$mock = {
      memoizedProps: {
        items: [{ testId: 'conversation-pin-menu-item', onClick: () => { r.setAttribute('data-pinned', r.getAttribute('data-pinned') === 'true' ? 'false' : 'true'); } }]
      },
      return: null
    };
    sidebarList.appendChild(r);
  }

  const allSummaries = {
    ...Object.fromEntries(topSessions.map((s) => [s.id, {
      summary: s.title,
      lastModifiedTime: s.lastModifiedTime,
      createdTime: s.createdTime,
      annotations: { pinned: s.pinned },
      workspaces: s.workspaces
    }])),
    'sub-agent-1': {
      summary: '',
      lastModifiedTime: base + 999999,
      createdTime: base + 999999,
      nestingDepth: 1,
      parentConversationId: 't1'
    },
    'sub-agent-2': {
      summary: 'Internal Research Subagent',
      lastModifiedTime: base + 999998,
      createdTime: base + 999998,
      nesting_depth: 2,
      parent_conversation_id: 't2'
    }
  };
  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      groups: [{ id: 'g-all', label: 'All', kind: 'project', conversationIds: ['t1', 't2', 't3', 't4'] }],
      value: { store: { getState: () => ({ trajectorySummaries: { summaries: allSummaries } }) } }
    },
    return: null
  };
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    t1: { status: 'in_progress', updatedAt: base + 1000 },
    t2: { status: 'in_progress', updatedAt: base + 2000 },
    t3: { status: 'in_progress', updatedAt: base + 3000 }
  }));

  const navCalls = [];
  const quickPinCtrl = AGSidebarQuickPin.createSidebarQuickPinController({ document: doc, window: win, lang: 'zh-CN' });
  quickPinCtrl.start();

  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true,
    recentEnabled: true,
    recentLimit: 2,
    recentSortBy: 'created_at',
    recentSyncFilterLimit: true,
    quickPinController: quickPinCtrl
  });
  statusCtrl.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    scope: 'current_project',
    statusIconEnabled: true,
    quickPinController: quickPinCtrl,
    getActiveWorkspace: () => 'D:\\ws-b',
    getCollectorSessionMeta: () => new Map([
      ['t4', { project: 'ws-b', workspaceTag: 'ws-b', workspaceUri: '["file:///d%3A/ws-b"]', createdAt: base + 50000, updatedAt: base + 20000 }]
    ]),
    isStatusFilterActive: () => statusCtrl.isFilterActive(),
    onNavigateSession: (sid) => { navCalls.push(sid); return true; }
  });
  recentCtrl.start();

  const batchCtrl = AGSessionBatchManager.createSessionBatchController({
    document: doc,
    window: win,
    invokeBatchAction: async () => ({ ok: true })
  });
  batchCtrl.start();

  assert.deepEqual(recentCtrl.getState().renderedIds, ['t1', 't3', 't4'], 'Subagents excluded & multi-workspace URI matched');

  const topIds = hostWrap.children.map((c) => c.getAttribute('data-testid'));
  assert.deepEqual(topIds, [
    'ag-batch-header-bar',
    'ag-sidebar-status-filter-bar',
    'ag-sidebar-recent-section',
    'conversation-list-sidebar'
  ]);
  recentCtrl.refresh();
  assert.deepEqual(hostWrap.children.map((c) => c.getAttribute('data-testid')), topIds, 'refresh must not disturb mounting order');

  const sec = recentCtrl.getSectionEl();
  const t1RecentRow = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="t1"]');
  assert.equal(t1RecentRow.getAttribute('data-pinned'), 'true');
  const t1PinBtn = t1RecentRow.querySelector('button[data-ag-quick-pin="true"]');
  assert.ok(t1PinBtn);
  t1PinBtn.click();
  assert.equal(t1RecentRow.getAttribute('data-pinned'), 'false', 'Unpinning must immediately set data-pinned=false on Recent row');
  assert.equal(t1PinBtn.getAttribute('aria-pressed'), 'false', 'Pin button aria-pressed must update immediately');
  recentCtrl.refresh();
  assert.equal(sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="t1"]').getAttribute('data-pinned'), 'false', 'Refresh must honor explicit DOM data-pinned=false over stale Redux pinned=true');

  t1PinBtn.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.deepEqual(navCalls, [], 'Keydown Enter on child pin button must not navigate');
  batchCtrl.enterSelectionMode();
  const t3RecentRow = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="t3"]');
  const t3Cb = t3RecentRow.querySelector('[data-ag-batch-checkbox="true"]');
  t3Cb.click();
  assert.deepEqual(batchCtrl.getSelectedIds(), ['t3']);
  t3Cb.dispatchEvent({ type: 'keydown', key: ' ' });
  assert.deepEqual(batchCtrl.getSelectedIds(), ['t3'], 'Keydown Space on child checkbox must not double-toggle via row keydown listener');
  batchCtrl.exitSelectionMode();

  recentCtrl.setConfig({ scope: 'all', limit: 3 });
  assert.deepEqual(recentCtrl.getState().renderedIds, ['t1', 't2', 't3']);
  const nativeT1ArchBtn = sidebarList.querySelector('[data-cascade-id="t1"] [data-testid="conversation-archive-button"]');
  doc.dispatchEvent({ type: 'click', target: nativeT1ArchBtn });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['t2', 't3', 't4'], 'Icon-only archive button must immediately evict t1 and backfill t4');

  win.dispatchEvent(new win.CustomEvent('ag-sidebar-batch-mutated', {
    detail: { action: 'set_archived', archived: false, sessionIds: ['t1'] }
  }));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['t1', 't2', 't3'], 'Batch unarchive must clear locallyRemovedIds');

  const origFiber = sidebarList.__reactFiber$mock;
  delete sidebarList.__reactFiber$mock;
  statusCtrl.toggleStatusSelection('in_progress', false);
  assert.equal(sec.hidden, true, 'Recent Sessions yields in non-overlay filter mode too');
  statusCtrl.setConfig({ filterBarEnabled: false, iconEnabled: false });
  assert.equal(sec.hidden, false, 'Disabling status filter bar in non-overlay mode must restore Recent Sessions');
  assert.ok(sec.querySelector('[data-ag-sidebar-status="icon"]'), 'sidebar-status removeAllInjectedNodes must NOT strip Recent Sessions status icons');
  sidebarList.__reactFiber$mock = origFiber;

  recentCtrl.setConfig({ enabled: false, limit: 5 });
  const cfgMenu = doc.createElement('div');
  cfgMenu.setAttribute('role', 'dialog');
  cfgMenu.setAttribute('data-slot', 'popover-content');
  const inner = doc.createElement('div');
  const g1 = doc.createElement('div'); g1.textContent = 'Group by Workspace';
  const g2 = doc.createElement('div'); g2.textContent = 'Archived only';
  const g3 = doc.createElement('div'); g3.textContent = 'Auto pin';
  inner.appendChild(g1); inner.appendChild(g2); inner.appendChild(g3);
  cfgMenu.appendChild(inner);
  doc.body.appendChild(cfgMenu);
  assert.equal(recentCtrl.scanNativeCustomizerMenus(), 1);
  cfgMenu.querySelector('[data-ag-recent-menu-entry="true"]').click();
  doc.querySelector('[data-testid="ag-sbr-sub-limit-inc"]').click();
  assert.equal(recentCtrl.getState().enabled, true, 'Clicking stepper [+] while off should auto-enable Recent Sessions');
  assert.equal(recentCtrl.getState().limit, 6);

  recentCtrl.setConfig({ enabled: true, limit: 3 });
  delete sidebarList.__reactFiber$mock;
  const statusCtrlSortCheck = AGSidebarStatus.createSidebarStatusController({
    document: doc,
    window: win,
    storage,
    iconEnabled: true,
    filterBarEnabled: true,
    recentEnabled: true,
    recentLimit: 2,
    recentSortBy: 'created_at',
    recentSyncFilterLimit: true,
    getCollectorSessionMeta: () => new Map([
      ['t1', { createdAt: base + 90000, updatedAt: base + 1000 }],
      ['t2', { createdAt: base + 10000, updatedAt: base + 5000 }],
      ['t3', { createdAt: base + 80000, updatedAt: base + 2000 }]
    ])
  });
  statusCtrlSortCheck.start();
  statusCtrlSortCheck.toggleStatusSelection('in_progress', false);
  const nonOverlayVisibleIds = Array.from(sidebarList.querySelectorAll('[data-testid="conversation-row-sidebar"]'))
    .filter((r) => r.getAttribute('data-ag-sb-filtered-out') !== 'true')
    .map((r) => r.getAttribute('data-cascade-id'));
  assert.deepEqual(nonOverlayVisibleIds.sort(), ['t1', 't3'], 'Non-overlay Recent N truncation must honor created_at sort mode via collector meta');
  statusCtrlSortCheck.dispose();
  sidebarList.__reactFiber$mock = origFiber;

  batchCtrl.dispose();
  recentCtrl.dispose();
  statusCtrl.dispose();
  quickPinCtrl.dispose();
});

test('8. Independent review fixes: real zh-CN/zh-TW customizer labels, live Redux store.subscribe() reactivity, cross-project sub-labels & scrollbar pointerdown usability', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1768000000000;

  const mkItem = (txt, role = 'menuitem') => {
    const d = doc.createElement('div');
    if (role) d.setAttribute('role', role);
    d.textContent = txt;
    return d;
  };

  const zhRealCollapsed = doc.createElement('div');
  zhRealCollapsed.setAttribute('role', 'dialog');
  zhRealCollapsed.setAttribute('data-slot', 'popover-content');
  const zhGroup = mkItem('分组依据 工作区');
  const zhFilter = mkItem('筛选器');
  const zhSubtitle = mkItem('副标题');
  const zhDecor = mkItem('装饰标识');
  const zhSep1 = doc.createElement('div'); zhSep1.setAttribute('role', 'separator');
  const zhAdv = mkItem('高级', '');
  const zhSep2 = doc.createElement('div'); zhSep2.setAttribute('role', 'separator');
  const zhMarkRead = mkItem('全部标为已读');
  zhRealCollapsed.appendChild(zhGroup);
  zhRealCollapsed.appendChild(zhFilter);
  zhRealCollapsed.appendChild(zhSubtitle);
  zhRealCollapsed.appendChild(zhDecor);
  zhRealCollapsed.appendChild(zhSep1);
  zhRealCollapsed.appendChild(zhAdv);
  zhRealCollapsed.appendChild(zhSep2);
  zhRealCollapsed.appendChild(zhMarkRead);
  doc.body.appendChild(zhRealCollapsed);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(zhRealCollapsed, win), true, 'Must detect real zh-CN customizer menu with 分组依据/筛选器/全部标为已读');
  const insCollapsed = AGSidebarRecent.findNativeMenuInsertionPoint(zhRealCollapsed);
  assert.equal(insCollapsed.beforeNode, zhSep1, 'Collapsed zh-CN menu must insert before 高级 separator');

  const zhFallbackMenu = doc.createElement('div');
  zhFallbackMenu.setAttribute('role', 'menu');
  const zf1 = mkItem('分组依据 工作区');
  const zf2 = mkItem('筛选器');
  const zf3 = mkItem('副标题');
  const zf4 = mkItem('装饰标识');
  const zfSep = doc.createElement('div'); zfSep.setAttribute('role', 'separator');
  const zfMark = mkItem('全部标为已读');
  zhFallbackMenu.appendChild(zf1);
  zhFallbackMenu.appendChild(zf2);
  zhFallbackMenu.appendChild(zf3);
  zhFallbackMenu.appendChild(zf4);
  zhFallbackMenu.appendChild(zfSep);
  zhFallbackMenu.appendChild(zfMark);
  doc.body.appendChild(zhFallbackMenu);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(zhFallbackMenu, win), true, 'Must detect zh-CN customizer menu without 高级 header');
  const insFallback = AGSidebarRecent.findNativeMenuInsertionPoint(zhFallbackMenu);
  assert.equal(insFallback.beforeNode, zfSep, 'Fallback must insert before 全部标为已读 separator');

  const zhTwMenu = doc.createElement('div');
  zhTwMenu.setAttribute('role', 'menu');
  zhTwMenu.appendChild(mkItem('分組依據'));
  zhTwMenu.appendChild(mkItem('篩選器'));
  zhTwMenu.appendChild(mkItem('副標題'));
  zhTwMenu.appendChild(mkItem('裝飾標識'));
  const twMark = mkItem('全部標為已讀');
  zhTwMenu.appendChild(twMark);
  doc.body.appendChild(zhTwMenu);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(zhTwMenu, win), true, 'Must detect zh-TW customizer labels');
  assert.equal(AGSidebarRecent.findNativeMenuInsertionPoint(zhTwMenu).beforeNode, twMark);

  zhRealCollapsed.remove();
  zhFallbackMenu.remove();
  zhTwMenu.remove();

  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const domRow1 = doc.createElement('div');
  domRow1.setAttribute('data-testid', 'conversation-row-sidebar');
  domRow1.setAttribute('data-cascade-id', 'r1');
  const domTitle1 = doc.createElement('span');
  domTitle1.setAttribute('data-testid', 'conversation-title');
  domTitle1.textContent = 'Visible Chat 1';
  domRow1.appendChild(domTitle1);
  sidebarList.appendChild(domRow1);

  let reduxState = {
    editorCursor: { line: 1 },
    workspace: { activeWorkspaceUri: 'file:///d%3A/proj-alpha', activeWorkspaceName: 'Project Alpha' },
    trajectorySummaries: {
      summaries: {
        r1: { summary: 'Visible Chat 1', lastModifiedTime: base + 50000, createdTime: base + 10000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/proj-alpha' }] },
        r2: { summary: 'Collapsed Alpha 2', lastModifiedTime: base + 40000, createdTime: base + 20000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/proj-alpha' }] },
        r3: { summary: 'Collapsed Beta 3', lastModifiedTime: base + 30000, createdTime: base + 30000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/proj-beta' }] },
        r4: { summary: 'Collapsed Gamma 4', lastModifiedTime: base + 20000, createdTime: base + 40000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/proj-gamma' }] }
      }
    }
  };
  const reduxListeners = new Set();
  let subscribeCalls = 0;
  let unsubscribeCalls = 0;
  const mockStore = {
    getState: () => reduxState,
    subscribe: (fn) => {
      subscribeCalls += 1;
      reduxListeners.add(fn);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        unsubscribeCalls += 1;
        reduxListeners.delete(fn);
      };
    },
    emit: () => {
      for (const fn of Array.from(reduxListeners)) fn();
    }
  };

  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: { store: mockStore }
    },
    memoizedState: {
      memoizedState: [
        { id: 'g-alpha', label: 'Project Alpha', kind: 'project', workspaceUri: 'file:///d%3A/proj-alpha', conversationIds: ['r1', 'r2'] },
        { id: 'g-beta', label: 'Project Beta', kind: 'project', workspaceUri: 'file:///d%3A/proj-beta', conversationIds: ['r3'] },
        { id: 'g-gamma', label: 'Project Gamma', kind: 'project', workspaceUri: 'file:///d%3A/proj-gamma', conversationIds: ['r4'] }
      ],
      next: null
    },
    return: null
  };
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  const extracted = AGSidebarStatus.extractHostSidebarContext(doc);
  assert.equal(extracted.reduxStore, mockStore, 'extractHostSidebarContext must expose reduxStore');

  let renderNotifyCount = 0;
  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    scope: 'all',
    onRecentRendered: () => { renderNotifyCount += 1; }
  });
  recentCtrl.start();

  assert.equal(subscribeCalls, 1, 'Controller must bind reduxStore.subscribe() lazily on start');
  assert.deepEqual(recentCtrl.getState().renderedIds, ['r1', 'r2', 'r3']);

  const getVisibleGroupLabels = () => Array.from(recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]'))
    .map((r) => ({
      id: r.getAttribute('data-cascade-id'),
      hasGroup: r.getAttribute('data-has-group') === 'true',
      label: r.querySelector('[data-testid="ag-sidebar-recent-group"]')?.textContent || ''
    }));
  assert.deepEqual(getVisibleGroupLabels(), [
    { id: 'r1', hasGroup: true, label: 'Project Alpha' },
    { id: 'r2', hasGroup: true, label: 'Project Alpha' },
    { id: 'r3', hasGroup: true, label: 'Project Beta' }
  ]);

  const rendersBeforeNoise = renderNotifyCount;
  for (let i = 0; i < 20; i += 1) {
    reduxState = { ...reduxState, editorCursor: { line: i + 2 } };
    mockStore.emit();
  }
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(renderNotifyCount, rendersBeforeNoise, 'Unrelated Redux actions must not trigger Recent Sessions churn');

  reduxState = {
    ...reduxState,
    trajectorySummaries: {
      summaries: {
        ...reduxState.trajectorySummaries.summaries,
        r4: { ...reduxState.trajectorySummaries.summaries.r4, lastModifiedTime: base + 99000 }
      }
    }
  };
  mockStore.emit();
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['r4', 'r1', 'r2'], 'Live Redux update on collapsed session must re-sort & evict without DOM mutation');

  reduxState = {
    ...reduxState,
    trajectorySummaries: {
      summaries: {
        ...reduxState.trajectorySummaries.summaries,
        r4: { ...reduxState.trajectorySummaries.summaries.r4, annotations: { archived: true } }
      }
    }
  };
  mockStore.emit();
  await new Promise((r) => setTimeout(r, 160));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['r1', 'r2', 'r3'], 'Redux archive update must evict r4 and backfill r3 cleanly after throttle window');

  const rendersBeforeHidden = renderNotifyCount;
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  reduxState = {
    ...reduxState,
    trajectorySummaries: {
      summaries: {
        ...reduxState.trajectorySummaries.summaries,
        r3: { ...reduxState.trajectorySummaries.summaries.r3, lastModifiedTime: base + 120000 }
      }
    }
  };
  mockStore.emit();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(renderNotifyCount, rendersBeforeHidden, 'Redux updates while page is hidden must not render');
  assert.deepEqual(recentCtrl.getState().renderedIds, ['r1', 'r2', 'r3']);

  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(recentCtrl.getState().renderedIds, ['r3', 'r1', 'r2'], 'Visibility recovery must immediately apply deferred Redux update');

  recentCtrl.setConfig({ scope: 'current_project' });
  assert.deepEqual(getVisibleGroupLabels(), [
    { id: 'r1', hasGroup: false, label: '' },
    { id: 'r2', hasGroup: false, label: '' }
  ], 'current_project scope without fallback must keep sleek single-line rows without project sub-label');

  reduxState = {
    ...reduxState,
    workspace: { activeWorkspaceUri: '', activeWorkspaceName: '' }
  };
  mockStore.emit();
  await new Promise((r) => setTimeout(r, 160));
  assert.deepEqual(getVisibleGroupLabels(), [
    { id: 'r3', hasGroup: true, label: 'Project Beta' },
    { id: 'r1', hasGroup: true, label: 'Project Alpha' },
    { id: 'r2', hasGroup: true, label: 'Project Alpha' }
  ], 'scopeFallback mode must display project sub-labels to distinguish projects');

  const cfgBtn = recentCtrl.getSectionEl().querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');
  cfgBtn.click();
  const submenu = recentCtrl.getSubmenuEl();
  assert.ok(submenu, 'Submenu must open from section config button');

  let containerPtrPrevented = false;
  let containerMousePrevented = false;
  submenu.dispatchEvent({ type: 'pointerdown', target: submenu, preventDefault: () => { containerPtrPrevented = true; }, stopPropagation: () => {} });
  submenu.dispatchEvent({ type: 'mousedown', target: submenu, preventDefault: () => { containerMousePrevented = true; }, stopPropagation: () => {} });
  assert.equal(containerPtrPrevented, false, 'pointerdown on submenu container/scrollbar must NOT call preventDefault()');
  assert.equal(containerMousePrevented, false, 'mousedown on submenu container/scrollbar must NOT call preventDefault()');

  let btnPtrPrevented = false;
  let btnMousePrevented = false;
  const presetBtn = submenu.querySelector('[data-testid="ag-sbr-sub-limit-8"]');
  submenu.dispatchEvent({ type: 'pointerdown', target: presetBtn, preventDefault: () => { btnPtrPrevented = true; }, stopPropagation: () => {} });
  submenu.dispatchEvent({ type: 'mousedown', target: presetBtn, preventDefault: () => { btnMousePrevented = true; }, stopPropagation: () => {} });
  assert.equal(btnPtrPrevented, true, 'pointerdown on interactive submenu button must call preventDefault()');
  assert.equal(btnMousePrevented, true, 'mousedown on interactive submenu button must call preventDefault()');

  recentCtrl.setConfig({ enabled: false });
  assert.equal(unsubscribeCalls, 1, 'Disabling Recent Sessions must unsubscribe from reduxStore');
  assert.equal(reduxListeners.size, 0);

  recentCtrl.setConfig({ enabled: true });
  assert.equal(subscribeCalls, 2, 'Re-enabling Recent Sessions must cleanly re-subscribe');
  assert.equal(reduxListeners.size, 1);

  recentCtrl.dispose();
  assert.equal(unsubscribeCalls, 2, 'dispose() must cleanly unsubscribe from reduxStore');
  assert.equal(reduxListeners.size, 0);
});

test('9. Adversarial hardening: false-positive customizer rejection, nested Collapsible insertion, in-place Redux mutation & pushState route tracking, collapsed cold-start binding, fake Pinned sub-label suppression & >400ms scrollbar drag survival', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1769000000000;

  const mkItem = (txt, role = 'menuitem', tag = 'div') => {
    const d = doc.createElement(tag);
    if (role) d.setAttribute('role', role);
    d.textContent = txt;
    return d;
  };

  const fakeZhAdvFilter = doc.createElement('div');
  fakeZhAdvFilter.setAttribute('role', 'dialog');
  fakeZhAdvFilter.setAttribute('data-slot', 'popover-content');
  fakeZhAdvFilter.appendChild(mkItem('高级筛选'));
  fakeZhAdvFilter.appendChild(mkItem('按关键词查找'));
  doc.body.appendChild(fakeZhAdvFilter);
  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(fakeZhAdvFilter, win), false, '"高级筛选" popover must NOT be mistaken for sidebar customizer menu');

  const fakeEnAdvFilter = doc.createElement('div');
  fakeEnAdvFilter.setAttribute('role', 'dialog');
  fakeEnAdvFilter.setAttribute('data-slot', 'popover-content');
  fakeEnAdvFilter.appendChild(mkItem('Advanced Filter'));
  fakeEnAdvFilter.appendChild(mkItem('Match case'));
  doc.body.appendChild(fakeEnAdvFilter);
  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(fakeEnAdvFilter, win), false, '"Advanced Filter" popover must NOT be mistaken for sidebar customizer menu');
  fakeZhAdvFilter.remove();
  fakeEnAdvFilter.remove();

  const collapsibleMenu = doc.createElement('div');
  collapsibleMenu.setAttribute('role', 'dialog');
  collapsibleMenu.setAttribute('data-slot', 'popover-content');
  const innerP1 = doc.createElement('div');
  innerP1.className = 'p-1';
  innerP1.appendChild(mkItem('分组依据 工作区'));
  innerP1.appendChild(mkItem('筛选器'));
  const sepBeforeAdv = doc.createElement('div');
  sepBeforeAdv.setAttribute('role', 'separator');
  innerP1.appendChild(sepBeforeAdv);
  const advCollapsible = doc.createElement('div');
  advCollapsible.setAttribute('data-state', 'open');
  advCollapsible.appendChild(mkItem('▸ 高级', '', 'button'));
  advCollapsible.appendChild(mkItem('副标题 装饰标识', ''));
  innerP1.appendChild(advCollapsible);
  const sepBeforeMark = doc.createElement('div');
  sepBeforeMark.setAttribute('role', 'separator');
  innerP1.appendChild(sepBeforeMark);
  innerP1.appendChild(mkItem('全部标为已读'));
  collapsibleMenu.appendChild(innerP1);
  doc.body.appendChild(collapsibleMenu);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(collapsibleMenu, win), true);
  const insColl = AGSidebarRecent.findNativeMenuInsertionPoint(collapsibleMenu);
  assert.equal(insColl.parent, innerP1, 'Nested Collapsible "▸ 高级" must lift insertion to outer container, never inside Collapsible');
  assert.equal(insColl.beforeNode, sepBeforeAdv, 'Must insert before separator above Collapsible "▸ 高级"');
  collapsibleMenu.remove();

  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const mutableSummaries = {
    m1: { summary: 'Pinned Without Workspace', lastModifiedTime: base + 50000, annotations: { pinned: true } },
    m2: { summary: 'Alpha One', lastModifiedTime: base + 40000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/alpha?tab=1#top' }] },
    m3: { summary: 'Beta One', lastModifiedTime: base + 30000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/beta' }] },
    m4: { summary: 'Gamma Collapsed', lastModifiedTime: base + 20000, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/gamma' }] }
  };
  const reduxState = {
    trajectorySummaries: { summaries: mutableSummaries }
  };
  const listeners = new Set();
  const mutableStore = {
    getState: () => reduxState,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    emit: () => { for (const fn of Array.from(listeners)) fn(); }
  };
  sidebarList.__reactFiber$mock = {
    memoizedProps: { value: { store: mutableStore } },
    memoizedState: {
      memoizedState: [
        { id: 'pinned', label: '已置顶', kind: 'pinned', conversationIds: ['m1'] },
        { id: 'g-alpha', label: 'alpha', kind: 'project', workspaceUri: 'file:///d%3A/ws/alpha?tab=1#top', conversationIds: ['m2'] },
        { id: 'g-beta', label: 'beta', kind: 'project', workspaceUri: 'file:///d%3A/ws/beta', conversationIds: ['m3'] },
        { id: 'g-gamma', label: 'gamma', kind: 'project', workspaceUri: 'file:///d%3A/ws/gamma', conversationIds: ['m4'] }
      ],
      next: null
    },
    return: null
  };
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    scope: 'all'
  });
  ctrl.start();

  const m1Row = ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="m1"]');
  const m2Row = ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="m2"]');
  assert.equal(m1Row.querySelector('[data-testid="ag-sidebar-recent-group"]'), null, 'Pinned session with no workspace must not render fake "已置顶" project sub-label');
  assert.equal(m2Row.querySelector('[data-testid="ag-sidebar-recent-group"]')?.textContent, 'alpha');

  mutableSummaries.m4.lastModifiedTime = base + 99000;
  mutableStore.emit();
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(ctrl.getState().renderedIds, ['m4', 'm1', 'm2'], 'In-place mutation on summaries must still trigger live re-sort and eviction');

  win.location.pathname = '/c/m2';
  mutableStore.emit();
  await new Promise((r) => setTimeout(r, 160));
  assert.equal(
    ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="m2"]')?.getAttribute('data-selected'),
    'true',
    'Route change via pushState + Redux dispatch must refresh data-selected without popstate'
  );

  const nativeMenu = doc.createElement('div');
  nativeMenu.setAttribute('role', 'menu');
  nativeMenu.appendChild(mkItem('分组依据 工作区'));
  nativeMenu.appendChild(mkItem('筛选器'));
  nativeMenu.appendChild(mkItem('全部标为已读'));
  doc.body.appendChild(nativeMenu);
  assert.equal(ctrl.scanNativeCustomizerMenus(), 1);
  const entry = nativeMenu.querySelector('[data-ag-recent-menu-entry="true"]');
  entry.click();
  const sub = ctrl.getSubmenuEl();
  assert.ok(sub);

  sub.dispatchEvent({ type: 'pointerdown', target: sub, preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 450));
  nativeMenu.remove();
  ctrl.scanNativeCustomizerMenus();
  assert.ok(ctrl.getSubmenuEl(), 'Submenu must survive native menu unmount while scrollbar pointer drag is active (>400ms)');
  win.dispatchEvent({ type: 'pointerup' });

  const btn8 = sub.querySelector('[data-testid="ag-sbr-sub-limit-8"]');
  const fakeTextNode = { nodeType: 3, parentElement: btn8 };
  let textNodePrevented = false;
  sub.dispatchEvent({ type: 'pointerdown', target: fakeTextNode, preventDefault: () => { textNodePrevented = true; }, stopPropagation() {} });
  assert.equal(textNodePrevented, true, 'Text node target inside interactive submenu button must still preventDefault()');

  ctrl.dispose();

  const coldDom = createMiniDom();
  let moCallback = null;
  coldDom.win.MutationObserver = class MockMO {
    constructor(cb) { moCallback = cb; }
    observe() {}
    disconnect() {}
  };
  const coldCtrl = AGSidebarRecent.createSidebarRecentController({
    document: coldDom.doc,
    window: coldDom.win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    scope: 'all'
  });
  coldCtrl.start();
  assert.equal(coldCtrl.getState().renderedIds.length, 0, 'Before sidebar mounts, renderedIds is empty');
  assert.equal(typeof moCallback, 'function');

  const coldWrap = coldDom.doc.createElement('div');
  const coldSb = coldDom.doc.createElement('div');
  coldSb.setAttribute('data-testid', 'conversation-list-sidebar');
  let coldSubCalls = 0;
  coldSb.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                cs1: { summary: 'Cold Collapsed One', lastModifiedTime: base + 70000 },
                cs2: { summary: 'Cold Collapsed Two', lastModifiedTime: base + 60000 }
              }
            }
          }),
          subscribe: () => { coldSubCalls += 1; return () => {}; }
        }
      }
    },
    return: null
  };
  coldWrap.appendChild(coldSb);
  coldDom.doc.body.appendChild(coldWrap);
  moCallback([{ type: 'childList', target: coldDom.doc.body, addedNodes: [coldWrap], removedNodes: [] }]);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(coldCtrl.getState().renderedIds, ['cs1', 'cs2'], 'Mounting empty conversation-list-sidebar must trigger sync and render collapsed sessions');
  assert.equal(coldSubCalls, 1, 'Cold-start empty sidebar mount must lazily bind reduxStore.subscribe()');
  coldCtrl.dispose();
});

test('10. Real Chromium E2E: native Pinned header button group (kebab + customize-sidebar-button) stays 100% uncovered and clickable with Recent Sessions (limit=10) & submenu open on normal and short viewports, plus outer-scroll mode compatibility', { timeout: 45000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chrome/Edge found for Chromium E2E');
    return;
  }

  const routes = {
    '/status-pill.js': fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8'),
    '/sidebar-status.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8'),
    '/sidebar-recent.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-recent.js'), 'utf8'),
    '/session-batch-manager.js': fs.readFileSync(path.join(ROOT, 'src/renderer/session-batch-manager.js'), 'utf8')
  };

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; font-family: system-ui, sans-serif; background: #1c1f26; color: #e4e4e7; }
  .shell { display: flex; width: 100%; height: 100%; }
  aside[role="navigation"] {
    width: 256px; height: 100%; background: #262b36; border-right: 1px solid rgba(255,255,255,0.08);
    display: flex; flex-direction: column; flex-shrink: 0;
  }
  .top-chrome { height: 48px; flex-shrink: 0; }
  .bounds-wrap { position: relative; flex: 1 1 0%; min-height: 0; height: 100%; width: 100%; }
  .moe-wrap { position: relative; width: 100%; height: 100%; }
  [data-testid="conversation-list-sidebar"] {
    position: relative; width: 100%; height: 100%; overflow-y: auto; padding: 0 8px;
  }
  .virtual-inner { position: relative; width: 100%; height: 1200px; }
  .sticky-pinned {
    position: sticky; top: 0; z-index: 10; width: 100%; height: 32px;
    background: #262b36; display: flex; align-items: center;
  }
  [data-testid="pinned-section-header"] {
    width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 4px 0 6px; font-size: 13px; color: #a1a1aa;
  }
  .native-btn-group { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .native-btn {
    width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;
    color: #e4e4e7; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  }
  [data-testid="bottom-sticky-shelves"] {
    position: absolute; bottom: 0; left: 0; right: 0; z-index: 30; height: 28px;
    background: #262b36; border-top: 1px solid rgba(255,255,255,0.08);
    display: flex; align-items: center; padding: 0 8px; font-size: 12px; color: #a1a1aa;
  }
  main { flex: 1; height: 100%; }
</style>
</head>
<body>
  <div class="shell">
    <aside id="left-sidebar" role="navigation">
      <div class="top-chrome"></div>
      <div class="bounds-wrap" id="bounds-wrap">
        <div class="moe-wrap" id="moe-wrap">
          <div id="conv-list" data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true">
            <div class="virtual-inner" id="virtual-inner">
              <div class="sticky-pinned" data-index="0">
                <div data-testid="section-header" data-title="Pinned" style="width:100%">
                  <div data-testid="pinned-section-header">
                    <span>已置顶</span>
                    <div class="native-btn-group">
                      <button type="button" class="native-btn" data-testid="pinned-kebab-button" aria-label="Pinned actions">⋮</button>
                      <button type="button" class="native-btn" data-testid="customize-sidebar-button" aria-label="Customize sidebar">☰</button>
                    </div>
                  </div>
                </div>
              </div>
              <div data-index="1" style="position:absolute;top:0;left:0;width:100%;transform:translateY(42px);height:28px;padding:0 6px;font-size:12px;color:#a1a1aa;">Projects</div>
            </div>
          </div>
          <div id="bottom-shelves" data-testid="bottom-sticky-shelves">Archive</div>
        </div>
      </div>
    </aside>
    <main></main>
  </div>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
  <script src="/session-batch-manager.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, reqPath)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(routes[reqPath]);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-occl-chrome-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,760',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    let wsUrl = '';
    const deadline = Date.now() + 15000;
    await new Promise((resolve, reject) => {
      let buf = '';
      const onData = (ch) => {
        buf += ch.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { wsUrl = m[1]; done(); resolve(); }
      };
      const onExit = (code) => { done(); reject(new Error(`Browser exited (${code})`)); };
      const timer = setInterval(() => {
        if (Date.now() > deadline) { done(); reject(new Error('DevTools timeout')); }
      }, 100);
      const done = () => { clearInterval(timer); proc.stderr?.off('data', onData); proc.off('exit', onExit); };
      proc.stderr?.on('data', onData);
      proc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let s = '';
          r.on('data', (d) => { s += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      target = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (target?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'Expected Chromium page target');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 760, deviceScaleFactor: 1, mobile: false });
    await waitForSidebarScripts(send);

    const evalAtViewport = async () => {
      const res = await send('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const sidebar = document.getElementById('left-sidebar');
          const convList = document.getElementById('conv-list');
          const kebabBtn = document.querySelector('[data-testid="pinned-kebab-button"]');
          const customizeBtn = document.querySelector('[data-testid="customize-sidebar-button"]');
          const bottomShelves = document.getElementById('bottom-shelves');
          const sec = document.querySelector('[data-testid="ag-sidebar-recent-section"]');
          const sub = document.querySelector('[data-testid="ag-sidebar-recent-submenu"]');

          const hitAt = (el) => {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            return {
              rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) },
              hitMatches: Boolean(hit && (hit === el || el.contains(hit))),
              hitTag: hit ? (hit.getAttribute('data-testid') || hit.className || hit.tagName) : 'null'
            };
          };

          const sbRect = sidebar.getBoundingClientRect();
          const secRect = sec.getBoundingClientRect();
          const listRect = convList.getBoundingClientRect();
          const shelvesRect = bottomShelves.getBoundingClientRect();
          const subRect = sub ? sub.getBoundingClientRect() : null;
          const firstTimeRect = sec.querySelector('.ag-sbr-time')?.getBoundingClientRect() || null;
          return {
            viewportH: window.innerHeight,
            sidebarRight: Math.round(sbRect.right),
            secBottom: Math.round(secRect.bottom),
            secZIndex: getComputedStyle(sec).zIndex,
            listTop: Math.round(listRect.top),
            listHeight: Math.round(listRect.height),
            shelvesTop: Math.round(shelvesRect.top),
            submenuLeft: subRect ? Math.round(subRect.left) : null,
            submenuTop: subRect ? Math.round(subRect.top) : null,
            submenuRight: subRect ? Math.round(subRect.right) : null,
            firstTimeRight: firstTimeRect ? Math.round(firstTimeRect.right) : null,
            kebab: hitAt(kebabBtn),
            customize: hitAt(customizeBtn)
          };
        })()`
      });
      assert.equal(res.exceptionDetails, undefined, String(res.exceptionDetails?.exception?.description || ''));
      return res.result.value;
    };

    const initRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const now = Date.now();
        const convList = document.getElementById('conv-list');
        const summaries = {};
        for (let i = 1; i <= 12; i++) {
          summaries['s' + i] = {
            summary: 'Recent session #' + i + ' long title stress test',
            lastModifiedTime: now - i * 60000,
            workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/antigravity-context-viewer' }]
          };
        }
        convList.__reactFiber$mock = {
          memoizedProps: { value: { store: { getState: () => ({ trajectorySummaries: { summaries } }) } } },
          return: null
        };
        localStorage.setItem(window.AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
          s1: { status: 'in_review', updatedAt: now },
          s2: { status: 'in_progress', updatedAt: now }
        }));

        window.__nativeCustomizeClicks = 0;
        window.__nativeKebabClicks = 0;
        document.querySelector('[data-testid="customize-sidebar-button"]').addEventListener('click', () => { window.__nativeCustomizeClicks += 1; });
        document.querySelector('[data-testid="pinned-kebab-button"]').addEventListener('click', () => { window.__nativeKebabClicks += 1; });

        window.__batchCtrl = window.AGSessionBatchManager.createSessionBatchController({
          document, window, invokeBatchAction: async () => ({ ok: true })
        });
        window.__batchCtrl.start();
        window.__statusCtrl = window.AGSidebarStatus.createSidebarStatusController({
          document, window, storage: localStorage, iconEnabled: true, filterBarEnabled: true
        });
        window.__statusCtrl.start();
        window.__recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage,
          enabled: true, limit: 10, sortBy: 'last_active', scope: 'all',
          statusIconEnabled: true, theme: 'dark', lang: 'zh-CN'
        });
        window.__recentCtrl.start();
        await new Promise(r => setTimeout(r, 60));

        const cfgBtn = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');
        const cfgUsesSettingsGear = Boolean(cfgBtn.querySelector('circle[r="3"]') && cfgBtn.querySelector('path') && !cfgBtn.querySelector('line'));
        cfgBtn.click();
        await new Promise(r => setTimeout(r, 30));
        return {
          renderedCount: window.__recentCtrl.getState().renderedIds.length,
          cfgUsesSettingsGear
        };
      })()`
    });
    assert.equal(initRes.exceptionDetails, undefined, String(initRes.exceptionDetails?.exception?.description || ''));
    assert.equal(initRes.result.value.renderedCount, 10);
    assert.equal(initRes.result.value.cfgUsesSettingsGear, true, 'Recent section trigger must use distinct settings icon instead of native tune sliders');

    const m760 = await evalAtViewport();
    assert.equal(m760.secZIndex, '1', 'Recent section z-index must stay below native sticky header (z-index: 10)');
    assert.ok(m760.submenuLeft >= m760.sidebarRight + 4, `Submenu must open outside sidebar right edge (submenuLeft=${m760.submenuLeft}, sidebarRight=${m760.sidebarRight})`);
    assert.ok(m760.firstTimeRight <= m760.submenuLeft, `Submenu must not cover row timestamps (timeRight=${m760.firstTimeRight}, submenuLeft=${m760.submenuLeft})`);
    assert.equal(m760.kebab.hitMatches, true, `Native pinned kebab must be unobstructed at 760px viewport (got hit=${m760.kebab.hitTag})`);
    assert.equal(m760.customize.hitMatches, true, `Native customize-sidebar-button must be unobstructed at 760px viewport (got hit=${m760.customize.hitTag})`);
    assert.ok(m760.customize.rect.bottom <= m760.shelvesTop, 'Native customize button must remain above bottom-sticky-shelves');

    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 540, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 120));
    const m540 = await evalAtViewport();
    assert.ok(m540.submenuLeft >= m540.sidebarRight + 4, `Submenu must remain outside sidebar after resize (submenuLeft=${m540.submenuLeft}, sidebarRight=${m540.sidebarRight})`);
    assert.equal(m540.kebab.hitMatches, true, `Native pinned kebab must remain unobstructed on 540px short viewport (got hit=${m540.kebab.hitTag})`);
    assert.equal(m540.customize.hitMatches, true, `Native customize-sidebar-button must remain unobstructed on 540px short viewport (got hit=${m540.customize.hitTag})`);
    assert.ok(m540.customize.rect.bottom <= m540.shelvesTop, `Native customize button must not be covered by bottom-sticky-shelves on 540px viewport (btnBottom=${m540.customize.rect.bottom}, shelvesTop=${m540.shelvesTop})`);

    const clickRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const customizeBtn = document.querySelector('[data-testid="customize-sidebar-button"]');
        const r = customizeBtn.getBoundingClientRect();
        customizeBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 }));
        customizeBtn.click();
        await new Promise(r => setTimeout(r, 20));
        const res = {
          submenuClosed: document.querySelector('[data-testid="ag-sidebar-recent-submenu"]') === null,
          nativeCustomizeClicks: window.__nativeCustomizeClicks
        };
        window.__recentCtrl.dispose();
        window.__statusCtrl.dispose();
        window.__batchCtrl.dispose();
        return res;
      })()`
    });
    assert.equal(clickRes.exceptionDetails, undefined);
    assert.equal(clickRes.result.value.submenuClosed, true, 'Clicking native customize button must close open Recent submenu');
    assert.equal(clickRes.result.value.nativeCustomizeClicks, 1, 'Clicking native customize button must fire native click handler in 1 click');

    const outerRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const outerHost = document.createElement('div');
        outerHost.setAttribute('data-sidebar-scroll-container', 'true');
        outerHost.style.cssText = 'position:relative;width:256px;height:600px;overflow-y:auto;display:flex;flex-direction:column;';
        const innerCol = document.createElement('div');
        innerCol.id = 'gre-inner-col';
        innerCol.style.cssText = 'display:flex;flex-direction:column;flex-shrink:0;';
        const bounds = document.createElement('div');
        bounds.id = 'gre-bounds-wrap';
        bounds.style.cssText = 'position:relative;width:100%;flex-shrink:0;';
        const list = document.createElement('div');
        list.setAttribute('data-testid', 'conversation-list-sidebar');
        list.style.cssText = 'position:relative;width:100%;';
        list.__reactFiber$mock = {
          memoizedProps: { value: { store: { getState: () => ({ trajectorySummaries: { summaries: { o1: { summary: 'Outer One', lastModifiedTime: Date.now() } } } }) } } },
          return: null
        };
        bounds.appendChild(list);
        innerCol.appendChild(bounds);
        outerHost.appendChild(innerCol);
        document.getElementById('left-sidebar').remove();
        document.body.appendChild(outerHost);

        const ctrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage, enabled: true, limit: 5, theme: 'dark', lang: 'zh-CN'
        });
        ctrl.start();
        await new Promise(r => setTimeout(r, 30));
        const sec = ctrl.getSectionEl();
        const out = {
          mountedParentId: sec?.parentElement?.id || '',
          mountedBeforeBounds: sec?.nextElementSibling?.id === 'gre-bounds-wrap',
          listHasHostScrollAttr: list.hasAttribute('data-ag-sb-host-scroll'),
          boundsHasHostWrapAttr: bounds.hasAttribute('data-ag-sb-host-wrap'),
          renderedCount: ctrl.getState().renderedIds.length
        };
        ctrl.dispose();
        return out;
      })()`
    });
    assert.equal(outerRes.exceptionDetails, undefined, String(outerRes.exceptionDetails?.exception?.description || ''));
    assert.equal(outerRes.result.value.mountedParentId, 'gre-inner-col', 'Outer-scroll mode must mount Recent section in outer flex column before bounds-wrap so host scrollMargin updates cleanly');
    assert.equal(outerRes.result.value.mountedBeforeBounds, true);
    assert.equal(outerRes.result.value.listHasHostScrollAttr, false, 'Outer-scroll mode must not apply data-ag-sb-host-scroll to non-scrolling conversation-list-sidebar');
    assert.equal(outerRes.result.value.boundsHasHostWrapAttr, false);
    assert.equal(outerRes.result.value.renderedCount, 1);
  } finally {
    try { ws?.send(JSON.stringify({ id: 99999, method: 'Browser.close', params: {} })); } catch { }
    try { ws?.close(); } catch { }
    try { proc?.stdout?.destroy?.(); } catch { }
    try { proc?.stderr?.destroy?.(); } catch { }
    try { proc?.kill(); } catch { }
    if (process.platform === 'win32' && proc?.pid) {
      try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { }
    }
    try { proc?.unref?.(); } catch { }
    try { server.closeAllConnections?.(); } catch { }
    await new Promise((r) => server.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch { }
  }
});
