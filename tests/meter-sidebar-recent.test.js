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
const AGSessionStorageUi = require('../src/renderer/session-storage-ui.js');

globalThis.AGStatusPill = AGStatusPill;
globalThis.AGSidebarQuickPin = AGSidebarQuickPin;
globalThis.AGSidebarStatus = AGSidebarStatus;
globalThis.AGSidebarRecent = AGSidebarRecent;
globalThis.__AGSessionStorageUi = AGSessionStorageUi;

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
    assert.equal(def.sidebarRecentSortBy, 'last_user_prompt');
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
    assert.equal(clampedHigh.sidebarRecentSortBy, 'last_user_prompt');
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
  assert.deepEqual(r3.items.map((x) => x.id), ['s4', 's3', 's5', 's2']);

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

async function waitForPageGlobals(send, globals = ['AGSidebarRecent'], timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  const checkExpr = `document.readyState === 'complete' && ${globals.map((g) => `typeof window[${JSON.stringify(g)}] !== 'undefined'`).join(' && ')}`;
  while (Date.now() < deadline) {
    const r = await send('Runtime.evaluate', { returnByValue: true, expression: checkExpr });
    if (r?.result?.value === true) return;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error(`Timed out waiting for page globals: ${globals.join(', ')}`);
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
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarQuickPin', 'AGSidebarStatus', 'AGSidebarRecent', 'AGSessionBatchManager', 'AGContextMenuHub']);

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
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarStatus', 'AGSidebarRecent', 'AGSessionBatchManager']);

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
        const noDuplicateTriggerWhileNativeVisible = cfgBtn === null;
        const headerEl = document.querySelector('[data-testid="ag-sidebar-recent-header"]');
        headerEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 64 }));
        await new Promise(r => setTimeout(r, 30));
        return {
          renderedCount: window.__recentCtrl.getState().renderedIds.length,
          noDuplicateTriggerWhileNativeVisible
        };
      })()`
    });
    assert.equal(initRes.exceptionDetails, undefined, String(initRes.exceptionDetails?.exception?.description || ''));
    assert.equal(initRes.result.value.renderedCount, 10);
    assert.equal(initRes.result.value.noDuplicateTriggerWhileNativeVisible, true, '2.0 single entrypoint: must not render duplicate gear/config trigger while native customize-sidebar-button is visible');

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

test('11. Recent Sessions 2.0 Unit: 2.43.1 zh-CN menu fingerprints, strict lastModifiedTime priority, 1A pin micro-icon, XSS-safe PR decoration mirror + cache + toggle, storage badge slot order & dual-channel spacer detection', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  // 1) Antigravity 2.43.1 zh-CN customizer labels: 分组方式, 筛选条件, 仅限已归档, 装饰项, 自动固定, 全部标记为已读
  const mkItem = (txt, role = 'menuitem') => {
    const d = doc.createElement('div');
    if (role) d.setAttribute('role', role);
    d.textContent = txt;
    return d;
  };
  const menu243 = doc.createElement('div');
  menu243.setAttribute('role', 'dialog');
  menu243.setAttribute('data-slot', 'popover-content');
  const mGroup = mkItem('分组方式 工作区');
  const mFilter = mkItem('筛选条件');
  const mArchOnly = mkItem('仅限已归档');
  const mDecor = doc.createElement('div');
  mDecor.setAttribute('role', 'menuitem');
  const mDecorLbl = doc.createElement('span');
  mDecorLbl.textContent = '装饰项';
  const mDecorSw = doc.createElement('button');
  mDecorSw.setAttribute('role', 'switch');
  mDecorSw.setAttribute('aria-checked', 'true');
  mDecor.appendChild(mDecorLbl);
  mDecor.appendChild(mDecorSw);
  const mSep = doc.createElement('div');
  mSep.setAttribute('role', 'separator');
  const mAutoPin = doc.createElement('div');
  mAutoPin.setAttribute('role', 'menuitem');
  const mApLbl = doc.createElement('span');
  mApLbl.textContent = '自动固定';
  const mApSw = doc.createElement('button');
  mApSw.setAttribute('role', 'switch');
  mApSw.setAttribute('aria-checked', 'true');
  mAutoPin.appendChild(mApLbl);
  mAutoPin.appendChild(mApSw);
  const mMarkRead = mkItem('全部标记为已读');
  menu243.appendChild(mGroup);
  menu243.appendChild(mFilter);
  menu243.appendChild(mArchOnly);
  menu243.appendChild(mDecor);
  menu243.appendChild(mSep);
  menu243.appendChild(mAutoPin);
  menu243.appendChild(mMarkRead);
  doc.body.appendChild(menu243);

  assert.equal(AGSidebarRecent.detectNativeSidebarCustomizerMenu(menu243, win), true, 'Must detect Antigravity 2.43.1 zh-CN customizer menu');
  assert.equal(AGSidebarRecent.detectNativeAutoPinEnabled(menu243), true, 'Must detect 自动固定 switch ON');
  assert.equal(AGSidebarRecent.detectNativeDecorationsEnabled(menu243), true, 'Must detect 装饰项 switch ON');
  assert.equal(AGSidebarRecent.findNativeMenuInsertionPoint(menu243).beforeNode, mSep, 'Must insert before 自动固定 separator');

  // 2) Dual-channel spacer-section-pinned detection (Fiber & DOM structural fallback) + strict lastModifiedTime priority + 1A pin micro-icon + PR decoration mirror + storage badge sync
  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  const virtualInner = doc.createElement('div');

  const pinnedHdrWrap = doc.createElement('div');
  pinnedHdrWrap.setAttribute('data-index', '0');
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'pinned-section-header');
  pinnedHdr.textContent = '已固定';
  const nativeCustBtn = doc.createElement('button');
  nativeCustBtn.setAttribute('data-testid', 'customize-sidebar-button');
  pinnedHdr.appendChild(nativeCustBtn);
  pinnedHdrWrap.appendChild(pinnedHdr);

  const pinnedRowWrap = doc.createElement('div');
  pinnedRowWrap.setAttribute('data-index', '1');
  const nativeP1 = doc.createElement('div');
  nativeP1.setAttribute('data-testid', 'conversation-row-sidebar');
  nativeP1.setAttribute('data-cascade-id', 'p1');
  nativeP1.setAttribute('data-pinned', 'true');
  const p1Title = doc.createElement('span');
  p1Title.setAttribute('data-testid', 'conversation-title');
  p1Title.textContent = 'Pinned PR Session';
  // Add native status-icon-stack with valid SVG + adversarial XSS payloads
  const iconStack = doc.createElement('div');
  iconStack.setAttribute('data-testid', 'status-icon-stack');
  iconStack.setAttribute('title', 'PR #563 Open');
  const prSvg = doc.createElement('svg');
  prSvg.setAttribute('viewBox', '0 0 16 16');
  prSvg.setAttribute('width', '14');
  prSvg.setAttribute('height', '14');
  prSvg.setAttribute('onclick', 'window.__xss=1');
  prSvg.setAttribute('style', 'color: #22c55e; background: url(javascript:alert(1))');
  const prPath = doc.createElement('path');
  prPath.setAttribute('d', 'M2 2h12v12H2z');
  prSvg.appendChild(prPath);
  const evilScript = doc.createElement('script');
  evilScript.textContent = 'window.__xss = true;';
  const evilImg = doc.createElement('img');
  evilImg.setAttribute('src', 'x');
  evilImg.setAttribute('onerror', 'window.__xss = true');
  iconStack.appendChild(prSvg);
  iconStack.appendChild(evilScript);
  iconStack.appendChild(evilImg);
  nativeP1.appendChild(p1Title);
  nativeP1.appendChild(iconStack);
  pinnedRowWrap.appendChild(nativeP1);

  const spacerWrap = doc.createElement('div');
  spacerWrap.setAttribute('data-index', '2');
  spacerWrap.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
  const innerSpacer = doc.createElement('div');
  innerSpacer.style.height = '12px';
  spacerWrap.appendChild(innerSpacer);

  const mainHdrWrap = doc.createElement('div');
  mainHdrWrap.setAttribute('data-index', '3');
  const mainHdr = doc.createElement('div');
  mainHdr.setAttribute('data-testid', 'main-section-header');
  mainHdr.textContent = '项目';
  mainHdrWrap.appendChild(mainHdr);

  virtualInner.appendChild(pinnedHdrWrap);
  virtualInner.appendChild(pinnedRowWrap);
  virtualInner.appendChild(spacerWrap);
  virtualInner.appendChild(mainHdrWrap);
  sidebarList.appendChild(virtualInner);
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  // Verify Fiber channel detects spacer-section-pinned
  const spacerFiber = AGSidebarRecent.findPinnedSectionSpacer(doc, sidebarList);
  assert.ok(spacerFiber);
  assert.equal(spacerFiber.spacerEl, spacerWrap);
  assert.equal(spacerFiber.spacerIndex, '2');
  assert.equal(spacerFiber.method, 'fiber');

  // Verify DOM structural fallback also detects spacer when Fiber is absent
  const savedFiber = spacerWrap.__reactFiber$mock;
  delete spacerWrap.__reactFiber$mock;
  const spacerDom = AGSidebarRecent.findPinnedSectionSpacer(doc, sidebarList);
  assert.ok(spacerDom);
  assert.equal(spacerDom.spacerEl, spacerWrap);
  assert.equal(spacerDom.spacerIndex, '2');
  assert.equal(spacerDom.method, 'dom');
  spacerWrap.__reactFiber$mock = savedFiber;

  // Wire Redux store: s2 has NEWER lastModifiedTime than p1, even though collector.updatedAt for p1 is artificially huge
  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                p1: {
                  summary: 'Pinned PR Session',
                  lastModifiedTime: base + 10000,
                  createdTime: base + 1000,
                  annotations: { pinned: true },
                  workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/antigravity-context-viewer' }]
                },
                s2: {
                  summary: 'Newer Host Modified',
                  lastModifiedTime: base + 50000,
                  createdTime: base + 2000,
                  annotations: { pinned: false },
                  workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/antigravity-context-viewer' }]
                },
                s3: {
                  summary: 'Third Session',
                  lastModifiedTime: base + 5000,
                  createdTime: base + 3000,
                  annotations: { pinned: false }
                }
              }
            }
          })
        }
      }
    },
    memoizedState: {
      memoizedState: [
        { id: 'pinned', label: '已固定', kind: 'pinned', conversationIds: ['p1'] },
        { id: 'proj', label: 'antigravity-context-viewer', kind: 'project', workspaceUri: 'file:///d%3A/ws/antigravity-context-viewer', conversationIds: ['s2', 's3'] }
      ],
      next: null
    },
    return: null
  };

  const storageCtrl = AGSessionStorageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    showTopbarPill: false,
    showSidebarBadges: true,
    observeMutations: false,
    initialSnapshot: {
      sessions: [
        { conversationId: 'p1', title: 'Pinned PR Session', totalBytes: Math.round(4.9 * 1024 * 1024) },
        { conversationId: 's2', title: 'Newer Host Modified', totalBytes: Math.round(62 * 1024 * 1024) }
      ]
    }
  });
  storageCtrl.start();

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 5,
    sortBy: 'last_active',
    scope: 'all',
    lang: 'zh-CN',
    getCollectorSessionMeta: () => new Map([
      // Artificially newer collector.updatedAt on p1 MUST NOT beat s2's host Redux lastModifiedTime!
      ['p1', { updatedAt: base + 9999999, projectName: 'antigravity-context-viewer' }],
      ['s2', { updatedAt: base + 1000, projectName: 'antigravity-context-viewer' }]
    ])
  });
  recentCtrl.start();

  assert.equal(recentCtrl.getState().mountMode, 'pinned-spacer', 'Primary mount must attach inside spacer-section-pinned');
  assert.equal(recentCtrl.getSectionEl().parentElement, spacerWrap, 'Section must be mounted inside spacer-section-pinned');
  assert.equal(recentCtrl.getSectionEl().querySelector('[data-testid="ag-sidebar-recent-config-trigger"]'), null, 'Primary mount must never render duplicate trigger');

  // Strict lastModifiedTime priority check: s2 (base+50000) MUST rank before p1 (base+10000) despite p1 collector.updatedAt = base+9999999
  assert.deepEqual(recentCtrl.getState().renderedIds, ['s2', 'p1', 's3'], 'Host Redux lastModifiedTime must strictly override collector.updatedAt');

  const rows = Array.from(recentCtrl.getSectionEl().querySelectorAll('[data-ag-recent-row="true"]'));
  const s2Row = rows[0];
  const p1Row = rows[1];

  // Standalone 3-button hover group (built-in pin + archive + kebab)
  const p1Actions = p1Row.querySelector('.ag-sbr-actions');
  assert.equal(p1Actions.children.length, 3, 'Standalone Recent row must provide complete 3-button hover group');
  assert.equal(p1Actions.children[0].getAttribute('data-testid'), 'conversation-pin-button');
  assert.equal(p1Actions.children[1].getAttribute('data-testid'), 'ag-sbr-archive-btn');
  assert.equal(p1Actions.children[2].getAttribute('data-testid'), 'ag-sbr-kebab-btn');

  // 1A pin micro-icon: present on pinned row p1 with clear tooltip explaining Pinned section deduplication, absent on unpinned row s2
  assert.equal(s2Row.querySelector('[data-testid="ag-sbr-pin-micro"]'), null, 'Unpinned row must not show 1A pin micro-icon');
  const p1PinMicro = p1Row.querySelector('[data-testid="ag-sbr-pin-micro"]');
  assert.ok(p1PinMicro, 'Pinned row must show 1A muted pin micro-icon');
  assert.equal(p1PinMicro.getAttribute('title'), '已固定在「已固定」分区（不会重复列于下方项目分组）');
  recentCtrl.setLang('en');
  assert.equal(
    recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"] [data-testid="ag-sbr-pin-micro"]')?.getAttribute('title'),
    'Pinned in the Pinned section (not duplicated under Projects)'
  );
  recentCtrl.setLang('zh-TW');
  assert.equal(
    recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"] [data-testid="ag-sbr-pin-micro"]')?.getAttribute('title'),
    '已釘選於「已釘選」分區（不會重複列於下方專案分組）'
  );
  recentCtrl.setLang('zh-CN');

  // Whitelisted PR decoration mirror XSS sanitization check
  const p1Decor = p1Row.querySelector('[data-testid="ag-sbr-decor-mirror"]');
  assert.ok(p1Decor, 'Pinned row must mirror native status-icon-stack');
  assert.ok(p1Decor.querySelector('svg'), 'Whitelisted SVG must be preserved');
  assert.ok(p1Decor.querySelector('path'), 'Whitelisted SVG path must be preserved');
  assert.equal(p1Decor.querySelector('script'), null, 'Disallowed <script> must be stripped');
  assert.equal(p1Decor.querySelector('img'), null, 'Disallowed <img> must be stripped');
  assert.equal(p1Decor.querySelector('svg').getAttribute('onclick'), null, 'Event handler attributes must be stripped');
  const svgStyle = String(p1Decor.querySelector('svg').getAttribute('style') || '');
  assert.ok(svgStyle.includes('color: #22c55e'), 'Safe color style must be retained');
  assert.equal(svgStyle.includes('javascript:'), false, 'Unsafe url(javascript:) style must be stripped');

  // Storage badge sync via ag-sidebar-recent-rendered & exact 4-slot order inside .ag-sbr-row-status
  const p1Status = p1Row.querySelector('[data-testid="ag-sbr-row-status"]');
  assert.ok(p1Status, 'Row must contain .ag-sbr-row-status');
  const statusChildren = p1Status.children;
  assert.equal(statusChildren.length, 4, 'Status slot must hold [pin, decor, time, storage] in exact order');
  assert.equal(statusChildren[0].getAttribute('data-testid'), 'ag-sbr-pin-micro');
  assert.equal(statusChildren[1].getAttribute('data-testid'), 'ag-sbr-decor-mirror');
  assert.equal(statusChildren[2].getAttribute('data-ag-row-time'), 'true');
  assert.equal(statusChildren[3].getAttribute('data-ag-session-storage-badge'), 'true');
  assert.equal(statusChildren[3].textContent, '4.9M');

  const s2Badge = s2Row.querySelector('span[data-ag-session-storage-badge="true"]');
  assert.ok(s2Badge, 's2 row must receive storage badge via ag-sidebar-recent-rendered');
  assert.equal(s2Badge.textContent, '62M');
  assert.equal(s2Badge.getAttribute('data-storage-warn'), 'amber');

  // Cache retention across native row virtual unmount: remove nativeP1 from DOM and refresh
  pinnedRowWrap.remove();
  recentCtrl.refresh();
  const p1RowAfterUnmount = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"]');
  assert.ok(p1RowAfterUnmount.querySelector('[data-testid="ag-sbr-decor-mirror"]'), 'Decoration mirror must persist from cascadeId cache after native row virtual unmount');
  assert.ok(p1RowAfterUnmount.querySelector('span[data-ag-session-storage-badge="true"]'), 'Storage badge must re-mount automatically on ag-sidebar-recent-rendered');

  // Native 装饰项 toggle OFF hides mirrored decorations immediately
  mDecorSw.setAttribute('aria-checked', 'false');
  recentCtrl.scanNativeCustomizerMenus();
  assert.equal(recentCtrl.getState().nativeDecorationsEnabled, false);
  recentCtrl.refresh();
  const p1RowDecorOff = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"]');
  assert.equal(p1RowDecorOff.querySelector('[data-testid="ag-sbr-decor-mirror"]'), null, 'Toggling native 装饰项 OFF must hide decoration mirrors');

  // Re-enabling 装饰项 restores cached decoration mirror
  mDecorSw.setAttribute('aria-checked', 'true');
  recentCtrl.scanNativeCustomizerMenus();
  recentCtrl.refresh();
  assert.ok(
    recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"] [data-testid="ag-sbr-decor-mirror"]'),
    'Toggling native 装饰项 back ON must restore decoration mirrors'
  );

  storageCtrl.dispose();
  recentCtrl.dispose();
  assert.equal(doc.getElementById(AGSidebarRecent.SPACER_LOCK_STYLE_ID), null, 'dispose must clean up spacer lock style');
  assert.equal(doc.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]'), null, 'dispose must clean up 2B sticky bar');
});

test('13. Recent Sessions 2.0 Hardening Unit: Radix Tooltip button-wrapped PR decoration flattening, multi-row cache preservation, batch/filter/2B slot ordering & clearHostOverlayLayoutMarks safety', () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = 1770000000000;

  // A) Radix Tooltip <button> / <a> / <i> wrappers around <svg> inside status-icon-stack must be safely flattened to <span> (zero nested <button>, zero onclick/href)
  const stack = doc.createElement('div');
  stack.setAttribute('data-testid', 'status-icon-stack');
  const tipBtn = doc.createElement('button');
  tipBtn.setAttribute('type', 'button');
  tipBtn.setAttribute('onclick', 'window.__pwn=1');
  tipBtn.setAttribute('title', 'PR #700 Merged');
  const svg = doc.createElement('svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  const pathEl = doc.createElement('path');
  pathEl.setAttribute('d', 'M1 1h14v14H1z');
  svg.appendChild(pathEl);
  tipBtn.appendChild(svg);
  const badLink = doc.createElement('a');
  badLink.setAttribute('href', 'javascript:alert(1)');
  const italic = doc.createElement('i');
  const svg2 = doc.createElement('svg');
  svg2.setAttribute('viewBox', '0 0 16 16');
  const circle = doc.createElement('circle');
  circle.setAttribute('cx', '8');
  circle.setAttribute('cy', '8');
  circle.setAttribute('r', '4');
  svg2.appendChild(circle);
  italic.appendChild(svg2);
  badLink.appendChild(italic);
  stack.appendChild(tipBtn);
  stack.appendChild(badLink);

  const sanitized = AGSidebarRecent.sanitizeDecorationStack(stack);
  assert.ok(sanitized, 'Button/link/italic wrapped SVG inside status-icon-stack must be preserved instead of dropped');
  const domMirror = AGSidebarRecent.buildDecorationDomFromSpec(doc, sanitized);
  assert.ok(domMirror);
  assert.equal(domMirror.querySelector('button'), null, 'Flattened decoration must never emit nested <button>');
  assert.equal(domMirror.querySelector('a'), null, 'Flattened decoration must never emit <a>');
  assert.equal(domMirror.querySelectorAll('svg').length, 2, 'Both wrapped SVGs must be preserved');
  const flatSpans = Array.from(domMirror.querySelectorAll('span'));
  assert.ok(flatSpans.some((s) => s.getAttribute('title') === 'PR #700 Merged'), 'Safe tooltip title must be preserved on flattened span');
  assert.equal(flatSpans.some((s) => s.getAttribute('onclick') || s.getAttribute('href')), false, 'Unsafe onclick/href must be stripped');

  // B) Same cascadeId mounted twice in native DOM (one with decoration, one without) must NOT erase decoration cache
  // AND Batch Header Bar + Status Filter Bar + 2B Sticky Bar ordering + clearHostOverlayLayoutMarks protection
  const hostWrap = doc.createElement('div');
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarList.setAttribute('data-sidebar-scroll-container', 'true');
  const virtualInner = doc.createElement('div');

  const pinnedHdrWrap = doc.createElement('div');
  pinnedHdrWrap.setAttribute('data-index', '0');
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'pinned-section-header');
  pinnedHdrWrap.appendChild(pinnedHdr);

  const rowWrap1 = doc.createElement('div');
  rowWrap1.setAttribute('data-index', '1');
  const nativeDup1 = doc.createElement('div');
  nativeDup1.setAttribute('data-testid', 'conversation-row-sidebar');
  nativeDup1.setAttribute('data-cascade-id', 'dup1');
  nativeDup1.setAttribute('data-pinned', 'true');
  const dupTitle1 = doc.createElement('span');
  dupTitle1.setAttribute('data-testid', 'conversation-title');
  dupTitle1.textContent = 'Dup Pinned Session';
  nativeDup1.appendChild(dupTitle1);
  nativeDup1.appendChild(stack);
  rowWrap1.appendChild(nativeDup1);

  const spacerWrap = doc.createElement('div');
  spacerWrap.setAttribute('data-index', '2');
  spacerWrap.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
  const spInner = doc.createElement('div');
  spInner.style.height = '12px';
  spacerWrap.appendChild(spInner);

  const mainHdrWrap = doc.createElement('div');
  mainHdrWrap.setAttribute('data-index', '3');
  const mainHdr = doc.createElement('div');
  mainHdr.setAttribute('data-testid', 'main-section-header');
  mainHdrWrap.appendChild(mainHdr);

  // Second native row with the SAME cascadeId='dup1' but WITHOUT status-icon-stack
  const rowWrap2 = doc.createElement('div');
  rowWrap2.setAttribute('data-index', '4');
  const nativeDup2 = doc.createElement('div');
  nativeDup2.setAttribute('data-testid', 'conversation-row-sidebar');
  nativeDup2.setAttribute('data-cascade-id', 'dup1');
  nativeDup2.setAttribute('data-pinned', 'true');
  const dupTitle2 = doc.createElement('span');
  dupTitle2.setAttribute('data-testid', 'conversation-title');
  dupTitle2.textContent = 'Dup Pinned Session';
  nativeDup2.appendChild(dupTitle2);
  rowWrap2.appendChild(nativeDup2);

  virtualInner.appendChild(pinnedHdrWrap);
  virtualInner.appendChild(rowWrap1);
  virtualInner.appendChild(spacerWrap);
  virtualInner.appendChild(mainHdrWrap);
  virtualInner.appendChild(rowWrap2);
  sidebarList.appendChild(virtualInner);
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);

  sidebarList.__reactFiber$mock = {
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                dup1: { summary: 'Dup Pinned Session', lastModifiedTime: base + 10000, annotations: { pinned: true } }
              }
            }
          })
        }
      }
    },
    return: null
  };
  storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
    dup1: { status: 'in_progress', updatedAt: base + 10000, source: 'manual' }
  }));

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: doc, window: win, storage, enabled: true, limit: 5, lang: 'zh-CN'
  });
  recentCtrl.start();

  // Verify duplicate native row without decoration did NOT wipe dup1's decoration mirror
  const dupRecentRow = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="dup1"]');
  assert.ok(dupRecentRow?.querySelector('[data-testid="ag-sbr-decor-mirror"] svg'), 'Second native row without status-icon-stack must not erase first row decoration cache');

  // Mount Status Filter & Batch Manager AFTER Recent Sessions (with 2B sticky slot already mounted)
  const statusCtrl = AGSidebarStatus.createSidebarStatusController({
    document: doc, window: win, storage, iconEnabled: true, filterBarEnabled: true
  });
  statusCtrl.start();
  const batchCtrl = AGSessionBatchManager.createSessionBatchController({
    document: doc, window: win, invokeBatchAction: async () => ({ ok: true })
  });
  batchCtrl.start();

  // Verify exact top-to-bottom child order in hostWrap: [batchHeaderBar] -> [statusFilterBar] -> [2B stickySlot] -> [conversation-list-sidebar]
  const kids = Array.from(hostWrap.children);
  const idxBatch = kids.findIndex((el) => el.classList?.contains?.('ag-sbm-header-bar') || el.getAttribute?.('data-testid') === 'ag-sbm-header-bar');
  const idxFilter = kids.findIndex((el) => el.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-bar');
  const idxSticky = kids.findIndex((el) => el.getAttribute?.('data-testid') === 'ag-sidebar-recent-sticky-bar');
  const idxList = kids.indexOf(sidebarList);
  assert.ok(idxBatch >= 0 && idxFilter >= 0 && idxSticky >= 0 && idxList >= 0, 'All 4 host children must exist');
  assert.ok(idxBatch < idxFilter && idxFilter < idxSticky && idxSticky < idxList, `Expected batch(${idxBatch}) < filter(${idxFilter}) < sticky2B(${idxSticky}) < list(${idxList})`);

  // Verify toggling status filter ON then OFF does NOT wipe hostWrap/sidebarList flex attributes needed by 2B sticky bar even while sectionEl is detached
  recentCtrl.getSectionEl().remove(); // simulate offscreen overscan unmount
  statusCtrl.toggleStatusSelection('in_progress', false);
  statusCtrl.clearFilter();
  assert.equal(hostWrap.getAttribute('data-ag-sb-host-wrap'), 'true', 'clearHostOverlayLayoutMarks must preserve data-ag-sb-host-wrap while 2B sticky bar is mounted');
  assert.equal(sidebarList.getAttribute('data-ag-sb-host-scroll'), 'true', 'clearHostOverlayLayoutMarks must preserve data-ag-sb-host-scroll while 2B sticky bar is mounted');

  batchCtrl.dispose();
  statusCtrl.dispose();
  recentCtrl.dispose();
});

test('14. Real Chromium E2E Hardening: shifted spacer data-index (K->K+1) across overscan=10 zero-jump, 0-pinned deep-scroll fallback stability (main-header unmounted), non-12px spacer zero-oscillation & submenu re-anchor on limit shrink', { timeout: 60000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chrome/Edge found for Chromium E2E');
    return;
  }

  const routes = {
    '/status-pill.js': fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8'),
    '/sidebar-status.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8'),
    '/sidebar-recent.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-recent.js'), 'utf8'),
    '/session-storage-ui.js': fs.readFileSync(path.join(ROOT, 'src/renderer/session-storage-ui.js'), 'utf8')
  };

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; font-family: system-ui, sans-serif; background: #1c1f26; color: #e4e4e7; }
  .shell { display: flex; width: 100%; height: 100%; }
  aside[role="navigation"] { width: 256px; height: 100%; background: #262b36; display: flex; flex-direction: column; flex-shrink: 0; }
  .list-host { position: relative; flex: 1 1 0%; min-height: 0; display: flex; flex-direction: column; }
  [data-testid="conversation-list-sidebar"] { position: relative; width: 100%; flex: 1 1 0%; min-height: 0; overflow-y: auto; padding: 0 8px; }
  .virtual-inner { position: relative; width: 100%; }
  .v-item { position: absolute; top: 0; left: 0; width: 100%; }
  .v-sticky { position: sticky; top: 0; z-index: 10; background: #262b36; }
  .hdr-row { width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between; padding: 0 4px 0 6px; font-size: 14px; color: #a1a1aa; }
  .native-row { width: 100%; height: 32px; display: flex; align-items: center; padding: 0 8px; font-size: 14px; }
  .native-btn { width: 24px; height: 24px; border: 0; background: transparent; color: #e4e4e7; cursor: pointer; }
</style>
</head>
<body>
  <div class="shell">
    <aside id="left-sidebar" role="navigation">
      <div class="list-host" id="list-host">
        <div id="conv-list" data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true">
          <div class="virtual-inner" id="virtual-inner"></div>
        </div>
      </div>
    </aside>
  </div>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
  <script src="/session-storage-ui.js"></script>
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-hardening-chrome-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
      '--window-size=1280,720', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0',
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
      const timer = setInterval(() => { if (Date.now() > deadline) { done(); reject(new Error('DevTools timeout')); } }, 100);
      const done = () => { clearInterval(timer); proc.stderr?.off('data', onData); proc.off('exit', onExit); };
      proc.stderr?.on('data', onData);
      proc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let s = ''; r.on('data', (d) => { s += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      target = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarStatus', 'AGSidebarRecent', '__AGSessionStorageUi']);

    const res = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const waitFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
        const convList = document.getElementById('conv-list');
        const virtualInner = document.getElementById('virtual-inner');
        const now = Date.now();
        const OVERSCAN = 10;
        const SPACER_BASE_PX = 16; // Deliberately non-12px spacer!
        const remountMeasured = [];
        let spacerUnmountedCount = 0;
        let pinnedCount = 2;

        function buildItems(nPinned) {
          const out = [];
          if (nPinned > 0) {
            out.push({ key: 'header-pinned', type: 'pinned-header', est: 32, sticky: true });
            for (let i = 1; i <= nPinned; i++) {
              out.push({ key: 'row-p' + i, type: 'row', id: 'p' + i, title: 'Pinned #' + i, pinned: true, est: 32 });
            }
            out.push({ key: 'spacer-section-pinned', type: 'spacer', est: SPACER_BASE_PX });
          }
          out.push({ key: 'header-projects', type: 'main-header', est: 32, sticky: false, hasCustomize: nPinned === 0 });
          for (let i = 1; i <= 70; i++) {
            out.push({ key: 'row-u' + i, type: 'row', id: 'u' + i, title: 'Project #' + i, pinned: false, est: 32 });
          }
          return out;
        }

        let items = buildItems(2);
        const sizeCache = new Map();
        const mountedNodes = new Map();
        const itemRO = new ResizeObserver((entries) => {
          let changed = false;
          for (const e of entries) {
            const key = e.target.getAttribute('data-vkey');
            const h = Math.round(e.target.getBoundingClientRect().height);
            if (key && h > 0 && sizeCache.get(key) !== h) { sizeCache.set(key, h); changed = true; }
          }
          if (changed) layoutPositions();
        });

        function computeOffsets() {
          const offsets = [];
          let y = 0;
          for (let i = 0; i < items.length; i++) {
            const h = sizeCache.get(items[i].key) || items[i].est;
            offsets.push({ start: y, size: h, end: y + h });
            y += h;
          }
          return { offsets, total: y };
        }
        function layoutPositions() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          for (const [key, node] of mountedNodes.entries()) {
            const idx = items.findIndex(x => x.key === key);
            if (idx < 0) continue;
            node.setAttribute('data-index', String(idx));
            if (!items[idx].sticky) node.style.transform = 'translateY(' + offsets[idx].start + 'px)';
          }
        }
        function createDom(it, idx) {
          const wrap = document.createElement('div');
          wrap.className = it.sticky ? 'v-sticky' : 'v-item';
          wrap.setAttribute('data-index', String(idx));
          wrap.setAttribute('data-vkey', it.key);
          wrap.__reactFiber$mock = { key: it.key, memoizedProps: { item: it }, return: null };
          if (it.type === 'pinned-header') {
            wrap.innerHTML = '<div data-testid="pinned-section-header" class="hdr-row"><span>已固定</span><button type="button" class="native-btn" data-testid="customize-sidebar-button">☰</button></div>';
          } else if (it.type === 'main-header') {
            const cust = it.hasCustomize ? '<button type="button" class="native-btn" data-testid="customize-sidebar-button">☰</button>' : '';
            wrap.innerHTML = '<div data-testid="section-header" data-section-id="main-section-header" class="hdr-row"><span>项目</span>' + cust + '</div>';
          } else if (it.type === 'spacer') {
            const d = document.createElement('div');
            d.style.height = SPACER_BASE_PX + 'px';
            wrap.appendChild(d);
          } else {
            wrap.innerHTML = '<div class="native-row" data-testid="conversation-row-sidebar" data-cascade-id="' + it.id + '" data-pinned="' + (it.pinned ? 'true' : 'false') + '"><span data-testid="conversation-title">' + it.title + '</span></div>';
          }
          return wrap;
        }
        function renderVirtualWindow() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          const viewTop = convList.scrollTop;
          const viewBottom = viewTop + convList.clientHeight;
          let startIdx = 0;
          while (startIdx < offsets.length && offsets[startIdx].end < viewTop) startIdx++;
          let endIdx = startIdx;
          while (endIdx < offsets.length && offsets[endIdx].start <= viewBottom) endIdx++;
          const minIdx = Math.max(0, startIdx - OVERSCAN);
          const maxIdx = Math.min(items.length - 1, endIdx + OVERSCAN);
          const wanted = new Set();
          for (let i = minIdx; i <= maxIdx; i++) wanted.add(items[i].key);
          if (pinnedCount > 0) wanted.add('header-pinned');

          for (const [key, node] of Array.from(mountedNodes.entries())) {
            if (!wanted.has(key)) {
              itemRO.unobserve(node);
              node.remove();
              mountedNodes.delete(key);
              if (key === 'spacer-section-pinned') spacerUnmountedCount += 1;
            }
          }
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!wanted.has(it.key)) continue;
            if (!mountedNodes.has(it.key)) {
              const node = createDom(it, i);
              if (!it.sticky) node.style.transform = 'translateY(' + offsets[i].start + 'px)';
              virtualInner.appendChild(node);
              mountedNodes.set(it.key, node);
              const h = Math.round(node.getBoundingClientRect().height);
              if (it.key === 'spacer-section-pinned' && spacerUnmountedCount > 0) {
                remountMeasured.push({ idx: i, h });
              }
              if (h > 0) sizeCache.set(it.key, h);
              itemRO.observe(node);
            }
          }
          layoutPositions();
        }
        convList.addEventListener('scroll', () => renderVirtualWindow());
        renderVirtualWindow();

        const reduxListeners = new Set();
        const summaries = {
          p1: { summary: 'Pinned #1', lastModifiedTime: now - 1000, annotations: { pinned: true }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/proj-a' }] },
          p2: { summary: 'Pinned #2', lastModifiedTime: now - 2000, annotations: { pinned: true }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/proj-a' }] },
          p3: { summary: 'Pinned #3', lastModifiedTime: now - 3000, annotations: { pinned: false }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/proj-a' }] }
        };
        for (let i = 1; i <= 15; i++) {
          summaries['u' + i] = { summary: 'Project #' + i, lastModifiedTime: now - (i + 10) * 60000, annotations: { pinned: false }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/proj-b' }] };
        }
        const reduxStore = {
          getState: () => ({ trajectorySummaries: { summaries } }),
          subscribe: (fn) => { reduxListeners.add(fn); return () => reduxListeners.delete(fn); },
          emit: () => { for (const fn of Array.from(reduxListeners)) fn(); }
        };
        convList.__reactFiber$mock = { memoizedProps: { value: { store: reduxStore } }, return: null };

        const recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage, enabled: true, limit: 8, sortBy: 'last_active', scope: 'all', theme: 'dark', lang: 'zh-CN'
        });
        recentCtrl.start();
        await waitFrame();
        await waitMs(40);
        renderVirtualWindow();
        await waitFrame();

        // 1) Non-12px spacer (16px) accurate lock height
        const sec = recentCtrl.getSectionEl();
        const secH = Math.round(sec.getBoundingClientRect().height);
        const lockedH = recentCtrl.getState().lastMeasuredSpacerHeight;
        const initialSpacerIdx = recentCtrl.getState().lockedSpacerIndex;

        // 2) Deep scroll beyond overscan=10 -> pin p3 (pinnedCount 2 -> 3, spacer data-index shifts 3 -> 4) -> scroll back up!
        convList.scrollTop = 1800;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(60);

        pinnedCount = 3;
        summaries.p3.annotations.pinned = true;
        items = buildItems(3);
        reduxStore.emit();
        await waitFrame();
        const shiftedLockedIdxWhileOffscreen = recentCtrl.getState().lockedSpacerIndex;

        // Scroll back up so spacer-section-pinned remounts at NEW data-index="4"
        convList.scrollTop = 100;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(60);

        // 3) 0-pinned deep scroll beyond overscan=10 (main-section-header UNMOUNTED) -> must NOT collapse fallback-flow into external-fallback!
        pinnedCount = 0;
        for (const [k, n] of Array.from(mountedNodes.entries())) { itemRO.unobserve(n); n.remove(); mountedNodes.delete(k); }
        sizeCache.clear();
        summaries.p1.annotations.pinned = false;
        summaries.p2.annotations.pinned = false;
        summaries.p3.annotations.pinned = false;
        items = buildItems(0);
        convList.scrollTop = 0;
        renderVirtualWindow();
        recentCtrl.setConfig({ limit: 15 });
        recentCtrl.refresh();
        await waitFrame();
        await waitMs(40);

        // Open on-demand ☰ submenu, then click preset "3" inside submenu -> native ☰ becomes visible & trigger hides, but submenu MUST stay open (re-anchored to header)
        const onDemandBtn = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');
        const hadOnDemandBtnBefore = Boolean(onDemandBtn);
        if (onDemandBtn) onDemandBtn.click();
        await waitFrame();
        const subBeforeShrink = document.querySelector('[data-testid="ag-sidebar-recent-submenu"]');
        const preset3 = subBeforeShrink?.querySelector('[data-testid="ag-sbr-sub-limit-3"]');
        if (preset3) preset3.click();
        await waitFrame();
        await waitMs(40);
        const submenuStayedOpenAfterShrink = Boolean(document.querySelector('[data-testid="ag-sidebar-recent-submenu"]'));
        const onDemandHiddenAfterShrink = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]') === null;

        // Now deep scroll in 0-pinned fallback-scroll-away so main-section-header unmounts beyond overscan=10, then refresh!
        convList.scrollTop = 1800;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        const mainHeaderUnmountedInDeepScroll = document.querySelector('[data-section-id="main-section-header"], [data-testid="main-section-header"]') === null;
        recentCtrl.refresh();
        await waitFrame();
        const modeAfterDeepRefresh = recentCtrl.getState().mountMode;
        const secAfterDeep = recentCtrl.getSectionEl();
        const mountedInOuterScrollSlot = secAfterDeep?.parentElement?.getAttribute('data-testid') === 'ag-sidebar-recent-scroll-slot'
          && secAfterDeep?.closest('[data-testid="conversation-list-sidebar"]') === null;
        const scrollSlotHeightAtDeep = Math.round(document.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]')?.getBoundingClientRect()?.height || 0);
        const stickyStillActiveInDeepFallback = document.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]')?.getAttribute('data-active') === 'true';
        const convRectDeep = convList.getBoundingClientRect();
        const deepMidHit = document.elementFromPoint(convRectDeep.left + 80, convRectDeep.top + Math.round(convRectDeep.height / 2));
        const deepViewportHasRealRow = Boolean(deepMidHit && deepMidHit.closest('[data-testid="conversation-row-sidebar"]'));

        recentCtrl.dispose();
        return {
          secH,
          lockedH,
          spacerBaseExact: Math.abs(lockedH - (secH + SPACER_BASE_PX)) <= 1,
          initialSpacerIdx,
          shiftedLockedIdxWhileOffscreen,
          remountMeasured,
          shiftedZeroJump: remountMeasured.length > 0 && remountMeasured.every(m => m.idx === 4 && Math.abs(m.h - lockedH) <= 4 && m.h > 100),
          hadOnDemandBtnBefore,
          submenuStayedOpenAfterShrink,
          onDemandHiddenAfterShrink,
          mainHeaderUnmountedInDeepScroll,
          modeAfterDeepRefresh,
          mountedInOuterScrollSlot,
          scrollSlotHeightAtDeep,
          stickyStillActiveInDeepFallback,
          deepViewportHasRealRow
        };
      })()`
    });

    assert.equal(res.exceptionDetails, undefined, String(res.exceptionDetails?.exception?.description || ''));
    const v = res.result.value;
    assert.equal(v.spacerBaseExact, true, `Non-12px (16px) spacer lock must equal secH+16 (secH=${v.secH}, lockedH=${v.lockedH})`);
    assert.equal(v.initialSpacerIdx, '3');
    assert.equal(v.shiftedLockedIdxWhileOffscreen, '4', 'Offscreen pinned count shift (2->3) must proactively shift CSS lock from 3 to 4');
    assert.equal(v.shiftedZeroJump, true, `Shifted remount measureElement must NEVER read 16px (got ${JSON.stringify(v.remountMeasured)})`);
    assert.equal(v.hadOnDemandBtnBefore, true);
    assert.equal(v.onDemandHiddenAfterShrink, true, 'Shrinking limit=15->3 reveals native ☰ and hides on-demand trigger');
    assert.equal(v.submenuStayedOpenAfterShrink, true, 'Shrinking limit inside on-demand submenu must re-anchor and keep submenu open instead of closing mid-interaction');
    assert.equal(v.mainHeaderUnmountedInDeepScroll, true, 'Deep scroll in 0-pinned mode must unmount main-section-header beyond overscan=10');
    assert.equal(v.modeAfterDeepRefresh, 'fallback-scroll-away', 'Deep scroll refresh with unmounted main-section-header must stay in fallback-scroll-away (never collapse to external-fallback)');
    assert.equal(v.mountedInOuterScrollSlot, true, 'Recent section must mount in outer scroll-away slot outside conversation-list-sidebar');
    assert.equal(v.scrollSlotHeightAtDeep, 0, 'Outer scroll-away slot must stay collapsed to 0px while scrolled deep into Projects');
    assert.equal(v.stickyStillActiveInDeepFallback, true, '2B sticky bar must stay active in deep 0-pinned fallback');
    assert.equal(v.deepViewportHasRealRow, true, 'Deep viewport in 0-pinned mode must render real rows with zero blank hole');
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

test('12. Real Chromium E2E: Recent Sessions 2.0 native typography, TanStack-Virtual ResizeObserver reflow (已固定→最近会话→项目), overscan=10 zero-jump remount, 2B sticky bar non-occlusion, 0-pinned on-demand trigger & Issue #500', { timeout: 60000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chrome/Edge found for Chromium E2E');
    return;
  }

  const routes = {
    '/status-pill.js': fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8'),
    '/sidebar-status.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8'),
    '/sidebar-recent.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-recent.js'), 'utf8'),
    '/session-storage-ui.js': fs.readFileSync(path.join(ROOT, 'src/renderer/session-storage-ui.js'), 'utf8'),
    '/session-batch-manager.js': fs.readFileSync(path.join(ROOT, 'src/renderer/session-batch-manager.js'), 'utf8')
  };

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; font-family: system-ui, -apple-system, sans-serif; background: #1c1f26; color: #e4e4e7; }
  .shell { display: flex; width: 100%; height: 100%; }
  aside[role="navigation"] {
    width: 256px; height: 100%; background: #262b36; border-right: 1px solid rgba(255,255,255,0.08);
    display: flex; flex-direction: column; flex-shrink: 0;
  }
  .top-chrome { height: 48px; flex-shrink: 0; }
  .list-host { position: relative; flex: 1 1 0%; min-height: 0; display: flex; flex-direction: column; }
  [data-testid="conversation-list-sidebar"] {
    position: relative; width: 100%; flex: 1 1 0%; min-height: 0; overflow-y: auto; padding: 0 8px;
  }
  .virtual-inner { position: relative; width: 100%; }
  .v-item { position: absolute; top: 0; left: 0; width: 100%; }
  .v-sticky { position: sticky; top: 0; z-index: 10; background: #262b36; }
  .hdr-row {
    width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 4px 0 6px; font-size: var(--text-sm, 12px); font-weight: 400; color: #a1a1aa;
  }
  .native-row {
    width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 8px; border-radius: 7px; font-size: var(--text-base, 14px); color: #e4e4e7;
  }
  .native-btn-group { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .native-btn {
    width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;
    color: #e4e4e7; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  }
  main { flex: 1; height: 100%; }
</style>
</head>
<body>
  <div class="shell">
    <aside id="left-sidebar" role="navigation">
      <div class="top-chrome"></div>
      <div class="list-host" id="list-host">
        <div id="conv-list" data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true">
          <div class="virtual-inner" id="virtual-inner"></div>
        </div>
      </div>
    </aside>
    <main></main>
  </div>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
  <script src="/session-storage-ui.js"></script>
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-v2-chrome-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,720',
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarStatus', 'AGSidebarRecent', '__AGSessionStorageUi', 'AGSessionBatchManager']);

    const res = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const waitFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
        const convList = document.getElementById('conv-list');
        const virtualInner = document.getElementById('virtual-inner');
        const now = Date.now();

        // Build TanStack-Virtual-equivalent engine with real ResizeObserver measureElement & overscan=10 unmount/remount
        const OVERSCAN = 10;
        const spacerRemountMeasuredHeights = [];
        let spacerRemountCount = 0;
        let hasPinnedMode = true;

        function buildItems(pinnedMode) {
          const items = [];
          if (pinnedMode) {
            items.push({ key: 'header-pinned', type: 'pinned-header', est: 32, sticky: true });
            items.push({ key: 'row-p1', type: 'row', id: 'p1', title: 'Pinned Active Session PR #563', pinned: true, hasPr: true, est: 32 });
            items.push({ key: 'row-p2', type: 'row', id: 'p2', title: 'Pinned Secondary Task', pinned: true, hasPr: false, est: 32 });
            items.push({ key: 'spacer-section-pinned', type: 'spacer', est: 12 });
          }
          items.push({ key: 'header-projects', type: 'main-header', est: 32, sticky: !pinnedMode, hasCustomize: !pinnedMode });
          for (let i = 1; i <= 60; i++) {
            items.push({ key: 'row-u' + i, type: 'row', id: 'u' + i, title: 'Project Conversation #' + i, pinned: false, est: 32 });
          }
          return items;
        }

        let items = buildItems(true);
        const sizeCache = new Map();
        const mountedNodes = new Map();
        const itemRO = new ResizeObserver((entries) => {
          let changed = false;
          for (const entry of entries) {
            const el = entry.target;
            const key = el.getAttribute('data-vkey');
            if (!key) continue;
            const h = Math.round(el.getBoundingClientRect().height);
            if (h > 0 && sizeCache.get(key) !== h) {
              sizeCache.set(key, h);
              changed = true;
            }
          }
          if (changed) layoutPositions();
        });

        function computeOffsets() {
          const offsets = [];
          let y = 0;
          for (let i = 0; i < items.length; i++) {
            const h = sizeCache.get(items[i].key) || items[i].est;
            offsets.push({ start: y, size: h, end: y + h });
            y += h;
          }
          return { offsets, total: y };
        }

        function createVirtualDomForItem(it, idx) {
          const wrap = document.createElement('div');
          wrap.className = it.sticky ? 'v-sticky' : 'v-item';
          wrap.setAttribute('data-index', String(idx));
          wrap.setAttribute('data-vkey', it.key);
          wrap.__reactFiber$mock = { key: it.key, memoizedProps: { item: it }, return: null };

          if (it.type === 'pinned-header') {
            wrap.innerHTML = '<div data-testid="pinned-section-header" class="hdr-row"><span>已固定</span><div class="native-btn-group"><button type="button" class="native-btn" data-testid="customize-sidebar-button" aria-label="Customize">☰</button></div></div>';
          } else if (it.type === 'main-header') {
            const cust = it.hasCustomize
              ? '<button type="button" class="native-btn" data-testid="customize-sidebar-button" aria-label="Customize">☰</button>'
              : '';
            wrap.innerHTML = '<div data-testid="section-header" data-section-id="main-section-header" class="hdr-row"><span>项目</span><div class="native-btn-group"><button type="button" class="native-btn" data-testid="projects-add-button" aria-label="New">+</button>' + cust + '</div></div>';
          } else if (it.type === 'spacer') {
            const inner = document.createElement('div');
            inner.style.height = '12px';
            wrap.appendChild(inner);
          } else if (it.type === 'row') {
            const row = document.createElement('div');
            row.className = 'native-row';
            row.setAttribute('data-testid', 'conversation-row-sidebar');
            row.setAttribute('data-cascade-id', it.id);
            row.setAttribute('data-pinned', it.pinned ? 'true' : 'false');
            const ttl = document.createElement('span');
            ttl.setAttribute('data-testid', 'conversation-title');
            ttl.textContent = it.title;
            row.appendChild(ttl);
            if (it.hasPr) {
              const stack = document.createElement('span');
              stack.setAttribute('data-testid', 'status-icon-stack');
              stack.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="#22c55e" stroke-width="1.8"><circle cx="5" cy="4" r="2"/><circle cx="5" cy="12" r="2"/><path d="M5 6v4"/></svg>';
              row.appendChild(stack);
            }
            wrap.appendChild(row);
          }
          return wrap;
        }

        function measureElement(el, item) {
          // Simulates TanStack Virtual Ha.measureElement called synchronously on mount ref
          const h = Math.round(el.getBoundingClientRect().height);
          if (item.key === 'spacer-section-pinned' && spacerRemountCount > 0) {
            spacerRemountMeasuredHeights.push(h);
          }
          if (h > 0) sizeCache.set(item.key, h);
          itemRO.observe(el);
          return h;
        }

        function layoutPositions() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          for (const [key, node] of mountedNodes.entries()) {
            const idx = items.findIndex(x => x.key === key);
            if (idx < 0) continue;
            node.setAttribute('data-index', String(idx));
            if (!items[idx].sticky) {
              node.style.transform = 'translateY(' + offsets[idx].start + 'px)';
            }
          }
        }

        function renderVirtualWindow() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          const viewTop = convList.scrollTop;
          const viewBottom = viewTop + convList.clientHeight;
          let startIdx = 0;
          while (startIdx < offsets.length && offsets[startIdx].end < viewTop) startIdx++;
          let endIdx = startIdx;
          while (endIdx < offsets.length && offsets[endIdx].start <= viewBottom) endIdx++;
          const minIdx = Math.max(0, startIdx - OVERSCAN);
          const maxIdx = Math.min(items.length - 1, endIdx + OVERSCAN);

          const wantedKeys = new Set();
          for (let i = minIdx; i <= maxIdx; i++) wantedKeys.add(items[i].key);
          // Sticky top section header stays rendered at top in Antigravity (header-pinned when pinned items exist, header-projects in 0-pinned mode)
          if (hasPinnedMode) wantedKeys.add('header-pinned');
          else wantedKeys.add('header-projects');

          for (const [key, node] of Array.from(mountedNodes.entries())) {
            if (!wantedKeys.has(key)) {
              itemRO.unobserve(node);
              node.remove();
              mountedNodes.delete(key);
              if (key === 'spacer-section-pinned') {
                spacerRemountCount += 1;
              }
            }
          }

          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!wantedKeys.has(it.key)) continue;
            if (!mountedNodes.has(it.key)) {
              const node = createVirtualDomForItem(it, i);
              if (!it.sticky) node.style.transform = 'translateY(' + offsets[i].start + 'px)';
              virtualInner.appendChild(node);
              mountedNodes.set(it.key, node);
              measureElement(node, it);
            }
          }
          layoutPositions();
        }

        convList.addEventListener('scroll', () => renderVirtualWindow());
        renderVirtualWindow();

        // Populate Redux summaries
        const summaries = {
          p1: { summary: 'Pinned Active Session PR #563', lastModifiedTime: now - 2 * 60000, annotations: { pinned: true }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/antigravity-context-viewer' }] },
          p2: { summary: 'Pinned Secondary Task', lastModifiedTime: now - 4 * 60000, annotations: { pinned: true }, workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/antigravity-context-viewer' }] }
        };
        for (let i = 1; i <= 15; i++) {
          summaries['u' + i] = {
            summary: 'Recent Project Session #' + i + ' long title verification',
            lastModifiedTime: now - (i + 5) * 60000,
            annotations: { pinned: false },
            workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/project-alpha' }]
          };
        }
        convList.__reactFiber$mock = {
          memoizedProps: { value: { store: { getState: () => ({ trajectorySummaries: { summaries } }) } } },
          return: null
        };

        // Start Storage UI controller + Recent Sessions controller
        const storageCtrl = window.__AGSessionStorageUi.createSessionStorageUiController({
          document, window, showTopbarPill: false, showSidebarBadges: true,
          initialSnapshot: {
            sessions: [
              { conversationId: 'p1', title: 'Pinned Active Session PR #563', totalBytes: Math.round(4.9 * 1024 * 1024) },
              { conversationId: 'p2', title: 'Pinned Secondary Task', totalBytes: Math.round(13.2 * 1024 * 1024) },
              { conversationId: 'u1', title: 'Recent Project Session #1', totalBytes: Math.round(58 * 1024 * 1024) }
            ]
          }
        });
        storageCtrl.start();

        const recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage,
          enabled: true, limit: 10, sortBy: 'last_active', scope: 'all',
          statusIconEnabled: false, theme: 'dark', lang: 'zh-CN',
          getActiveWorkspace: () => 'file:///d%3A/ws/antigravity-context-viewer'
        });
        recentCtrl.start();
        await waitFrame();
        await waitMs(40);
        renderVirtualWindow();
        await waitFrame();

        // A. Native typography, density & Primary Mount ordering (已固定 → 最近会话 → 项目)
        const sec = recentCtrl.getSectionEl();
        const hdr = sec.querySelector('[data-testid="ag-sidebar-recent-header"]');
        const toggleBtn = sec.querySelector('[data-testid="ag-sidebar-recent-toggle"]');
        const chevron = sec.querySelector('.ag-sbr-chevron');
        const listEl = sec.querySelector('.ag-sbr-list');
        const firstRow = sec.querySelector('[data-ag-recent-row="true"]');
        const p1RecentRow = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="p1"]');
        const pinnedHdrRect = document.querySelector('[data-testid="pinned-section-header"]').getBoundingClientRect();
        const pinnedRow2Rect = document.querySelector('[data-testid="conversation-row-sidebar"][data-cascade-id="p2"]').getBoundingClientRect();
        const secRect = sec.getBoundingClientRect();
        const mainHdrRect = document.querySelector('[data-section-id="main-section-header"]').getBoundingClientRect();
        const p1DecorSvg = p1RecentRow.querySelector('[data-testid="ag-sbr-decor-mirror"] svg');
        const p1DecorSvgCs = p1DecorSvg ? getComputedStyle(p1DecorSvg) : null;
        const p1StatusChildren = Array.from(p1RecentRow.querySelector('[data-testid="ag-sbr-row-status"]').children).map(c =>
          c.getAttribute('data-testid') || (c.getAttribute('data-ag-row-time') ? 'time' : (c.getAttribute('data-ag-session-storage-badge') ? 'storage' : c.className))
        );

        const hdrCs = getComputedStyle(toggleBtn);
        const chevCs = getComputedStyle(chevron);
        const listCs = getComputedStyle(listEl);
        const rowCs = getComputedStyle(firstRow);
        const grpCs = getComputedStyle(firstRow.querySelector('[data-testid="ag-sidebar-recent-group"]'));
        const timeCs = getComputedStyle(firstRow.querySelector('.ag-sbr-time'));

        const partA = {
          mountMode: recentCtrl.getState().mountMode,
          mountedInsideSpacer: sec.parentElement?.getAttribute('data-vkey') === 'spacer-section-pinned',
          noDuplicateCfgTrigger: document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]') === null,
          headerHeight: Math.round(hdr.getBoundingClientRect().height),
          headerFontSize: hdrCs.fontSize,
          headerFontWeight: hdrCs.fontWeight,
          chevronHiddenWhenExpanded: Number(chevCs.opacity) === 0,
          listBorderBottom: listCs.borderBottomWidth,
          listHasInnerScroll: listEl.scrollHeight > listEl.clientHeight + 1,
          singleNativeScrollActive: convList.scrollHeight > convList.clientHeight,
          subtitleRowHeight: Math.round(firstRow.getBoundingClientRect().height),
          rowFontSize: rowCs.fontSize,
          rowBorderRadius: rowCs.borderRadius,
          subtitleFontSize: grpCs.fontSize,
          timeFontSize: timeCs.fontSize,
          rowOverflowX: firstRow.scrollWidth > firstRow.clientWidth + 1,
          orderPinnedBeforeRecent: pinnedRow2Rect.bottom <= secRect.top - 10,
          orderRecentBeforeProjects: secRect.bottom <= mainHdrRect.top + 1,
          p1StatusOrder: p1StatusChildren,
          p1DecorSvgSize: p1DecorSvgCs ? (p1DecorSvgCs.width + 'x' + p1DecorSvgCs.height) : '',
          p1StorageText: p1RecentRow.querySelector('span[data-ag-session-storage-badge="true"]')?.textContent || '',
          spacerInitialHeight: Math.round(sec.parentElement.getBoundingClientRect().height)
        };

        // Check single-line row height (scope=current_project -> 32px)
        recentCtrl.setConfig({ scope: 'current_project' });
        await waitFrame();
        const singleRow = sec.querySelector('[data-ag-recent-row="true"]');
        const singleRowHeight = singleRow ? Math.round(singleRow.getBoundingClientRect().height) : 0;
        recentCtrl.setConfig({ scope: 'all' });
        await waitFrame();
        await waitMs(40);
        renderVirtualWindow();
        await waitFrame();
        const initialLockedSpacerH = Math.round(sec.parentElement.getBoundingClientRect().height);

        // B. Cross-overscan=10 deep scroll -> unmount spacer-section-pinned -> verify 2B sticky bar -> remount zero-jump
        const stickyBar = document.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]');
        const stickyInactiveHeight = Math.round(stickyBar.getBoundingClientRect().height);

        convList.scrollTop = 1600;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(220);

        const spacerMountedWhileDeep = Boolean(document.querySelector('[data-vkey="spacer-section-pinned"]'));
        const stickyRectDeep = stickyBar.getBoundingClientRect();
        const convRectDeep = convList.getBoundingClientRect();
        const pinnedBtnDeep = document.querySelector('[data-testid="customize-sidebar-button"]');
        const pinnedBtnRectDeep = pinnedBtnDeep.getBoundingClientRect();
        const hitPinnedBtnDeep = document.elementFromPoint(pinnedBtnRectDeep.left + 12, pinnedBtnRectDeep.top + 12);
        const deepState = {
          spacerUnmountedBeyondOverscan: !spacerMountedWhileDeep,
          mountModeHeldPinnedSpacer: recentCtrl.getState().mountMode === 'pinned-spacer',
          stickyActiveAttr: stickyBar.getAttribute('data-active') === 'true',
          stickyActiveHeight: Math.round(stickyRectDeep.height),
          stickyAboveConvListNoOverlap: stickyRectDeep.bottom <= convRectDeep.top + 1,
          stickyNoOverlapWithPinnedHeader: stickyRectDeep.bottom <= pinnedBtnRectDeep.top + 1,
          nativeCustomizeStillClickable: Boolean(hitPinnedBtnDeep && (hitPinnedBtnDeep === pinnedBtnDeep || pinnedBtnDeep.contains(hitPinnedBtnDeep)))
        };

        // Scroll back up so spacer-section-pinned remounts (triggers measureElement synchronously!)
        convList.scrollTop = 120;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(60);

        const spacerAfterRemount = document.querySelector('[data-vkey="spacer-section-pinned"]');
        const remountState = {
          spacerRemounted: Boolean(spacerAfterRemount),
          cachedSectionReattached: Boolean(spacerAfterRemount && sec.parentElement === spacerAfterRemount),
          measuredHeightsOnRemount: spacerRemountMeasuredHeights.slice(),
          neverMeasured12px: spacerRemountMeasuredHeights.length > 0 && spacerRemountMeasuredHeights.every(h => Math.abs(h - initialLockedSpacerH) <= 4 && h > 100)
        };

        // Test 2B sticky bar ↑ back-to-recent button from deep scroll
        convList.scrollTop = 1600;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(200);
        stickyBar.querySelector('[data-testid="ag-sbr-sticky-back-btn"]').click();
        await waitMs(350);
        await waitFrame();
        const scrollTopAfterBackBtn = convList.scrollTop;
        const stickyAfterBackBtn = stickyBar.getAttribute('data-active');

        // Test collapse chevron always visible (-90deg) and intentional spacer shrink
        recentCtrl.setConfig({ collapsed: true });
        await waitFrame();
        await waitMs(60);
        renderVirtualWindow();
        await waitFrame();
        const collapsedChevronCs = getComputedStyle(sec.querySelector('.ag-sbr-chevron'));
        const collapsedSpacerHeight = Math.round(sec.parentElement.getBoundingClientRect().height);
        const collapsedState = {
          chevronVisibleWhenCollapsed: Number(collapsedChevronCs.opacity) >= 0.7,
          chevronRotated: collapsedChevronCs.transform !== 'none',
          spacerShrunkOnCollapse: collapsedSpacerHeight < initialLockedSpacerH - 100 && collapsedSpacerHeight <= 70
        };
        recentCtrl.setConfig({ collapsed: false });
        await waitFrame();

        // C. Issue #500 dynamic background compliance
        document.documentElement.classList.add('ag-dynbg-active', 'ag-dynbg-full-immersive');
        await waitFrame();
        const dynBgSecCs = getComputedStyle(sec);
        const dynBgStickyCs = getComputedStyle(stickyBar);
        const dynBgRowCs = getComputedStyle(sec.querySelector('[data-ag-recent-row="true"]'));
        const dynBgBadgeCs = getComputedStyle(sec.querySelector('span[data-ag-session-storage-badge="true"]'));
        const issue500 = {
          secBackdrop: dynBgSecCs.backdropFilter || dynBgSecCs.webkitBackdropFilter || 'none',
          stickyBackdrop: dynBgStickyCs.backdropFilter || dynBgStickyCs.webkitBackdropFilter || 'none',
          rowBackdrop: dynBgRowCs.backdropFilter || dynBgRowCs.webkitBackdropFilter || 'none',
          secWillChange: dynBgSecCs.willChange,
          rowWillChange: dynBgRowCs.willChange,
          badgeWillChange: dynBgBadgeCs.willChange,
          badgeTransform: dynBgBadgeCs.transform
        };
        document.documentElement.classList.remove('ag-dynbg-active', 'ag-dynbg-full-immersive');

        // D. 0-pinned Fallback Mount: outer Unified Scroll-Away Flow (scrollMargin=0 zero blank holes) + on-demand ☰ trigger + auto-hide on pin
        hasPinnedMode = false;
        for (const [k, n] of Array.from(mountedNodes.entries())) { itemRO.unobserve(n); n.remove(); mountedNodes.delete(k); }
        sizeCache.clear();
        items = buildItems(false);
        summaries.p1.annotations.pinned = false;
        summaries.p2.annotations.pinned = false;
        convList.scrollTop = 0;
        renderVirtualWindow();
        recentCtrl.setConfig({ limit: 3 });
        recentCtrl.refresh();
        await waitFrame();
        await waitMs(40);

        const fbShortMode = recentCtrl.getState().mountMode;
        const fbScrollSlot = document.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]');
        const fbOutsideConvList = Boolean(fbScrollSlot && sec.parentElement === fbScrollSlot && sec.closest('[data-testid="conversation-list-sidebar"]') === null);
        const fbShortTriggerWhenNativeVisible = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');

        // Increase limit=15 so outer scrollSlot consumes available height and pushes Projects + native ☰ offscreen -> on-demand native-style ☰ trigger appears!
        recentCtrl.setConfig({ limit: 15 });
        await waitFrame();
        await waitMs(40);
        const fbTallTrigger = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]');
        const fbTallUsesSliders = Boolean(fbTallTrigger && fbTallTrigger.querySelectorAll('line').length >= 3);
        const hostWrap = document.getElementById('list-host');

        // Wheel-scroll partway through Recent Sessions -> sidebarList emerges at scrollTop=0 with Projects header & row-u1 immediately visible (ZERO blank holes!)
        const secNaturalH = Math.round(sec.getBoundingClientRect().height);
        for (let step = 0; step < 5; step += 1) {
          hostWrap.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
        }
        await waitFrame();
        renderVirtualWindow();
        await waitFrame();
        const fbMidOffset = recentCtrl.getState().scrollAwayOffset;
        const fbMidListScrollTop = convList.scrollTop;
        const fbMidConvRect = convList.getBoundingClientRect();
        const fbMidProjectsVisible = Boolean(
          fbMidConvRect.height > 60
          && document.querySelector('[data-section-id="main-section-header"]')
          && document.querySelector('[data-testid="conversation-row-sidebar"][data-cascade-id="u1"]')
        );

        // Wheel-scroll remaining distance to push Recent completely away -> 2B sticky activates & convList gets ~94%+ height
        for (let step = 0; step < 6; step += 1) {
          hostWrap.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
        }
        await waitFrame();
        await waitMs(200);
        renderVirtualWindow();
        await waitFrame();
        const fbWheelStickyActive = stickyBar.isConnected === true && stickyBar.getAttribute('data-active') === 'true';
        const fbWheelSlotHeight = Math.round(fbScrollSlot.getBoundingClientRect().height);
        const fbWheelConvShare = convList.getBoundingClientRect().height / Math.max(1, hostWrap.getBoundingClientRect().height);

        // Scroll deeper into Projects (native scrollbar / programmatic scrollTop) -> check ZERO blank hole & 2B never overlaps sticky Projects header
        convList.scrollTop = 900;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(200);
        const fbStickyActive = stickyBar.isConnected === true && stickyBar.getAttribute('data-active') === 'true';
        const fbStickyRect = stickyBar.getBoundingClientRect();
        const fbProjectsHdr = document.querySelector('[data-section-id="main-section-header"]');
        const fbProjectsRect = fbProjectsHdr ? fbProjectsHdr.getBoundingClientRect() : null;
        const fbStickyNoOverlapProjects = Boolean(
          stickyBar.isConnected === true
          && Math.round(fbStickyRect.height) === 32
          && fbProjectsRect
          && fbStickyRect.bottom <= fbProjectsRect.top + 1
        );
        const fbDeepConvRect = convList.getBoundingClientRect();
        const fbDeepMidHit = document.elementFromPoint(fbDeepConvRect.left + 80, fbDeepConvRect.top + Math.round(fbDeepConvRect.height / 2));
        const fbDeepZeroBlankHole = Boolean(fbDeepMidHit && fbDeepMidHit.closest('[data-testid="conversation-row-sidebar"]'));

        // Click 2B back-to-recent -> resets convList.scrollTop = 0 AND scrollAwayOffset = 0!
        stickyBar.querySelector('[data-testid="ag-sbr-sticky-back-btn"]').click();
        await waitFrame();
        await waitMs(80);
        const fbBackScrollTop = convList.scrollTop;
        const fbBackOffset = recentCtrl.getState().scrollAwayOffset;
        const fbBackStickyInactive = stickyBar.getAttribute('data-active') === 'false';

        // Pin an item again -> switches back to pinned-spacer & auto-hides on-demand trigger immediately & removes outer scrollSlot
        hasPinnedMode = true;
        for (const [k, n] of Array.from(mountedNodes.entries())) { itemRO.unobserve(n); n.remove(); mountedNodes.delete(k); }
        sizeCache.clear();
        items = buildItems(true);
        summaries.p1.annotations.pinned = true;
        convList.scrollTop = 0;
        renderVirtualWindow();
        recentCtrl.refresh();
        await waitFrame();
        await waitMs(40);
        const repinnedMode = recentCtrl.getState().mountMode;
        const repinnedTriggerGone = document.querySelector('[data-testid="ag-sidebar-recent-config-trigger"]') === null;
        const repinnedScrollSlotGone = document.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]') === null;

        storageCtrl.dispose();
        recentCtrl.dispose();

        return {
          partA,
          singleRowHeight,
          stickyInactiveHeight,
          deepState,
          remountState,
          scrollTopAfterBackBtn,
          stickyAfterBackBtn,
          collapsedState,
          issue500,
          fallback: {
            fbShortMode,
            fbOutsideConvList,
            zeroDuplicateWhileNativeVisible: fbShortTriggerWhenNativeVisible === null,
            onDemandTriggerShownWhenPushedOffscreen: Boolean(fbTallTrigger),
            fbTallUsesSliders,
            secNaturalH,
            fbMidOffset,
            fbMidListScrollTop,
            fbMidProjectsVisible,
            fbWheelStickyActive,
            fbWheelSlotHeight,
            fbWheelConvShare,
            fbStickyActive,
            fbStickyNoOverlapProjects,
            fbDeepZeroBlankHole,
            fbBackScrollTop,
            fbBackOffset,
            fbBackStickyInactive,
            repinnedMode,
            repinnedTriggerGone,
            repinnedScrollSlotGone
          }
        };
      })()`
    });

    assert.equal(res.exceptionDetails, undefined, String(res.exceptionDetails?.exception?.description || ''));
    const v = res.result.value;

    // Assertions: Part A (Typography, Density, Primary Mount Ordering, Enrichments)
    assert.equal(v.partA.mountMode, 'pinned-spacer');
    assert.equal(v.partA.mountedInsideSpacer, true);
    assert.equal(v.partA.noDuplicateCfgTrigger, true);
    assert.equal(v.partA.headerHeight, 32, 'G4 header must be 32px tall');
    assert.equal(v.partA.headerFontSize, '12px', 'G4 header must match Antigravity native --text-sm (12px)');
    assert.equal(v.partA.headerFontWeight, '400', 'G4 header must have font-weight 400');
    assert.equal(v.partA.chevronHiddenWhenExpanded, true, 'Expanded header chevron must be hover-only (opacity: 0)');
    assert.equal(v.partA.listBorderBottom, '0px', 'No hard divider border under Recent Sessions');
    assert.equal(v.partA.listHasInnerScroll, false, 'Must have zero inner scrollbar (single native scroll)');
    assert.equal(v.partA.singleNativeScrollActive, true, 'Native conversation-list-sidebar handles all scrolling');
    assert.equal(v.singleRowHeight, 32, 'Single-line row must be 32px tall');
    assert.equal(v.partA.subtitleRowHeight, 46, 'Subtitle row must be 46px tall');
    assert.equal(v.partA.rowFontSize, '14px');
    assert.equal(v.partA.rowBorderRadius, '7px');
    assert.equal(v.partA.subtitleFontSize, '12px');
    assert.equal(v.partA.timeFontSize, '12px');
    assert.equal(v.partA.rowOverflowX, false);
    assert.equal(v.partA.orderPinnedBeforeRecent, true, '已固定 rows must stay above Recent Sessions with 12px spacing');
    assert.equal(v.partA.orderRecentBeforeProjects, true, 'Recent Sessions must sit above 项目 with zero overlap');
    assert.deepEqual(v.partA.p1StatusOrder, ['ag-sbr-pin-micro', 'ag-sbr-decor-mirror', 'time', 'storage']);
    assert.equal(v.partA.p1DecorSvgSize, '14pxx14px', 'Mirrored decoration SVG must match native 14px x 14px TKc size');
    assert.equal(v.partA.p1StorageText, '4.9M');

    // Assertions: Part B (Overscan=10 Zero-Jump Remount + 2B Sticky Bar Non-Occlusion)
    assert.equal(v.stickyInactiveHeight, 0, '2B sticky bar must take 0px when inactive');
    assert.equal(v.deepState.spacerUnmountedBeyondOverscan, true);
    assert.equal(v.deepState.mountModeHeldPinnedSpacer, true, 'Must hold pinned-spacer mode while scrolled past overscan=10');
    assert.equal(v.deepState.stickyActiveAttr, true);
    assert.equal(v.deepState.stickyActiveHeight, 32, '2B sticky bar must reveal smoothly at 32px');
    assert.equal(v.deepState.stickyAboveConvListNoOverlap, true, '2B bar must live above conversation-list-sidebar');
    assert.equal(v.deepState.stickyNoOverlapWithPinnedHeader, true, '2B bar must never overlap native 已固定 header');
    assert.equal(v.deepState.nativeCustomizeStillClickable, true, 'Native ☰ must remain 100% clickable');
    assert.equal(v.remountState.spacerRemounted, true);
    assert.equal(v.remountState.cachedSectionReattached, true, 'Cached sectionEl must synchronously re-attach on remount');
    assert.equal(v.remountState.neverMeasured12px, true, `Zero-jump guard: measureElement must NEVER read 12px on remount (got ${JSON.stringify(v.remountState.measuredHeightsOnRemount)})`);
    assert.ok(v.scrollTopAfterBackBtn < 250, `Clicking ↑ back button must scroll back to Recent Sessions (scrollTop=${v.scrollTopAfterBackBtn})`);
    assert.equal(v.stickyAfterBackBtn, 'false', '2B sticky bar must auto-collapse after returning to Recent Sessions');
    assert.equal(v.collapsedState.chevronVisibleWhenCollapsed, true, 'Collapsed chevron must stay visible');
    assert.equal(v.collapsedState.chevronRotated, true, 'Collapsed chevron must rotate -90deg');
    assert.equal(v.collapsedState.spacerShrunkOnCollapse, true, 'Intentional collapse must release min-height lock and shrink spacer');

    // Assertions: Part C (Issue #500)
    assert.equal(v.issue500.secBackdrop, 'none');
    assert.equal(v.issue500.stickyBackdrop, 'none');
    assert.equal(v.issue500.rowBackdrop, 'none');
    assert.equal(v.issue500.secWillChange, 'auto');
    assert.equal(v.issue500.rowWillChange, 'auto');
    assert.equal(v.issue500.badgeWillChange, 'auto');
    assert.equal(v.issue500.badgeTransform, 'none');

    // Assertions: Part D (0-Pinned Outer Scroll-Away Flow + Zero Blank Holes + On-Demand ☰ + Auto-Hide on Pin)
    assert.equal(v.fallback.fbShortMode, 'fallback-scroll-away');
    assert.equal(v.fallback.fbOutsideConvList, true, '0-pinned section must mount in outer scroll-away slot outside conversation-list-sidebar');
    assert.equal(v.fallback.zeroDuplicateWhileNativeVisible, true, '0-pinned fallback must show zero duplicate trigger while native ☰ is visible');
    assert.equal(v.fallback.onDemandTriggerShownWhenPushedOffscreen, true, '0-pinned fallback must show on-demand ☰ trigger when native ☰ is pushed offscreen');
    assert.equal(v.fallback.fbTallUsesSliders, true, 'On-demand fallback trigger must use native sliders icon');
    assert.equal(v.fallback.fbMidOffset, 500, 'Wheel scrolling must advance scrollAwayOffset smoothly');
    assert.equal(v.fallback.fbMidListScrollTop, 0, 'While pushing Recent Sessions away, sidebarList.scrollTop must stay 0 so virtualInner index 0 aligns 1:1');
    assert.equal(v.fallback.fbMidProjectsVisible, true, 'Projects header and row-u1 must emerge with zero blank holes');
    assert.equal(v.fallback.fbWheelStickyActive, true, '2B sticky bar must activate once Recent Sessions is scrolled away via wheel');
    assert.equal(v.fallback.fbWheelSlotHeight, 0, 'Outer scroll-away slot must collapse to 0px once fully scrolled away');
    assert.ok(v.fallback.fbWheelConvShare >= 0.93, `conversation-list-sidebar must reclaim ~94%+ height once scrolled away (got ${v.fallback.fbWheelConvShare})`);
    assert.equal(v.fallback.fbStickyActive, true, '2B sticky bar must stay active during deep scroll in 0-pinned fallback');
    assert.equal(v.fallback.fbStickyNoOverlapProjects, true, '2B sticky bar must never overlap sticky 项目 header');
    assert.equal(v.fallback.fbDeepZeroBlankHole, true, 'Deep scroll in 0-pinned mode must render real rows with zero blank holes');
    assert.equal(v.fallback.fbBackScrollTop, 0, 'Clicking 2B back-to-recent must scroll sidebarList.scrollTop to 0');
    assert.equal(v.fallback.fbBackOffset, 0, 'Clicking 2B back-to-recent must reset scrollAwayOffset to 0');
    assert.equal(v.fallback.fbBackStickyInactive, true, '2B sticky bar must auto-collapse after returning to Recent Sessions');
    assert.equal(v.fallback.repinnedMode, 'pinned-spacer');
    assert.equal(v.fallback.repinnedTriggerGone, true, 'On-demand trigger must auto-hide immediately once any item is pinned');
    assert.equal(v.fallback.repinnedScrollSlotGone, true, 'Outer scroll-away slot must be removed when switching back to pinned-spacer');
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

test('15. Real-host 2.43.1 Unit (Issues B, C, D, E): section-header data-section-id selectors, pinned-folders-only deep-scroll hold, customize-display-* submenu switches & zombie-decor batch purge, sidebar-status strict host lastActiveMs & 32-locale pinnedBadgeTitle sync', async () => {
  // === Part 15A (Issue C): data-testid="section-header" + data-section-id="pinned" / "main-section-header" with localized data-title ===
  {
    const { doc, win } = createMiniDom();
    const hostWrap = doc.createElement('div');
    const sidebarList = doc.createElement('div');
    sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
    const virtualInner = doc.createElement('div');

    const pinnedHdrWrap = doc.createElement('div');
    pinnedHdrWrap.setAttribute('data-index', '0');
    const pinnedHdr = doc.createElement('div');
    pinnedHdr.setAttribute('data-testid', 'section-header');
    pinnedHdr.setAttribute('data-section-id', 'pinned');
    pinnedHdr.setAttribute('data-title', '已固定'); // Localized (NOT "Pinned")
    pinnedHdr.textContent = '已固定';
    pinnedHdrWrap.appendChild(pinnedHdr);

    const folderWrap1 = doc.createElement('div');
    folderWrap1.setAttribute('data-index', '1');
    const folderBtn1 = doc.createElement('button');
    folderBtn1.setAttribute('data-testid', 'workspace-folder-header');
    folderBtn1.textContent = '341 GitHub提交';
    folderWrap1.appendChild(folderBtn1);

    const spacerWrap = doc.createElement('div');
    spacerWrap.setAttribute('data-index', '2');
    const spacerInner = doc.createElement('div');
    spacerInner.style.height = '12px';
    spacerWrap.appendChild(spacerInner);

    const mainHdrWrap = doc.createElement('div');
    mainHdrWrap.setAttribute('data-index', '3');
    const mainHdr = doc.createElement('div');
    mainHdr.setAttribute('data-testid', 'section-header');
    mainHdr.setAttribute('data-section-id', 'main-section-header');
    mainHdr.setAttribute('data-title', '项目'); // Localized (NOT "Projects")
    mainHdr.textContent = '项目';
    mainHdrWrap.appendChild(mainHdr);

    virtualInner.appendChild(pinnedHdrWrap);
    virtualInner.appendChild(folderWrap1);
    virtualInner.appendChild(spacerWrap);
    virtualInner.appendChild(mainHdrWrap);
    sidebarList.appendChild(virtualInner);
    hostWrap.appendChild(sidebarList);
    doc.body.appendChild(hostWrap);

    // No Fiber key on spacerWrap: DOM structural fallback must match data-section-id="pinned" & data-section-id="main-section-header"
    const found = AGSidebarRecent.findPinnedSectionSpacer(doc, sidebarList);
    assert.ok(found, 'DOM fallback must locate spacer between data-section-id="pinned" and data-section-id="main-section-header"');
    assert.equal(found.spacerEl, spacerWrap);
    assert.equal(found.spacerIndex, '2');
    assert.equal(found.method, 'dom');
  }

  // === Part 15B (Issue B): Pinned folders with 0 pinned conversations must hold pinned-spacer during deep scroll & skip naive spacerIndex shift ===
  {
    const { doc, win } = createMiniDom();
    const storage = createMemoryStorage();
    const base = 1771000000000;
    const hostWrap = doc.createElement('div');
    const sidebarList = doc.createElement('div');
    sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
    sidebarList.setAttribute('data-sidebar-scroll-container', 'true');
    const virtualInner = doc.createElement('div');

    const pinnedHdrWrap = doc.createElement('div');
    pinnedHdrWrap.setAttribute('data-index', '0');
    const pinnedHdr = doc.createElement('div');
    pinnedHdr.setAttribute('data-testid', 'section-header');
    pinnedHdr.setAttribute('data-section-id', 'pinned');
    pinnedHdr.textContent = '已固定';
    pinnedHdrWrap.appendChild(pinnedHdr);

    const folder1 = doc.createElement('div');
    folder1.setAttribute('data-index', '1');
    const f1Label = doc.createElement('div');
    f1Label.textContent = '341 GitHub提交';
    folder1.appendChild(f1Label);

    const folder2 = doc.createElement('div');
    folder2.setAttribute('data-index', '2');
    const f2Label = doc.createElement('div');
    f2Label.textContent = 'ppdk-v2-auto-commit-a';
    folder2.appendChild(f2Label);

    const spacerWrap = doc.createElement('div');
    spacerWrap.setAttribute('data-index', '3');
    spacerWrap.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
    const spInner = doc.createElement('div');
    spInner.style.height = '12px';
    spacerWrap.appendChild(spInner);

    const mainHdrWrap = doc.createElement('div');
    mainHdrWrap.setAttribute('data-index', '4');
    const mainHdr = doc.createElement('div');
    mainHdr.setAttribute('data-testid', 'section-header');
    mainHdr.setAttribute('data-section-id', 'main-section-header');
    mainHdr.textContent = '项目';
    mainHdrWrap.appendChild(mainHdr);

    virtualInner.appendChild(pinnedHdrWrap);
    virtualInner.appendChild(folder1);
    virtualInner.appendChild(folder2);
    virtualInner.appendChild(spacerWrap);
    virtualInner.appendChild(mainHdrWrap);
    sidebarList.appendChild(virtualInner);
    hostWrap.appendChild(sidebarList);
    doc.body.appendChild(hostWrap);

    // 0 individually pinned conversations!
    const summaries = {
      c1: { summary: 'Folder Task 1', lastModifiedTime: base + 30000, annotations: { pinned: false } },
      c2: { summary: 'Folder Task 2', lastModifiedTime: base + 20000, annotations: { pinned: false } }
    };
    const reduxListeners = new Set();
    const reduxStore = {
      getState: () => ({ trajectorySummaries: { summaries } }),
      subscribe: (fn) => { reduxListeners.add(fn); return () => reduxListeners.delete(fn); },
      emit: () => { for (const fn of Array.from(reduxListeners)) fn(); }
    };
    sidebarList.__reactFiber$mock = { memoizedProps: { value: { store: reduxStore } }, return: null };

    // Give spacer a realistic measured height so CSS lock activates
    spacerWrap.offsetHeight = 160;
    const ctrl = AGSidebarRecent.createSidebarRecentController({
      document: doc, window: win, storage, enabled: true, limit: 5, lang: 'zh-CN'
    });
    ctrl.start();
    const secEl = ctrl.getSectionEl();
    secEl.offsetHeight = 148;
    ctrl.refresh();

    assert.equal(ctrl.getState().mountMode, 'pinned-spacer');
    assert.equal(ctrl.getState().pinnedSectionHasFolders, true, 'Must detect pinned workspace folders inside section-pinned');
    const lockStyleEl = doc.getElementById(AGSidebarRecent.SPACER_LOCK_STYLE_ID);
    assert.ok(lockStyleEl?.textContent.includes('[data-section-id="pinned"]'), 'Spacer CSS lock guard must exclude data-section-id="pinned"');
    assert.ok(lockStyleEl?.textContent.includes('[data-section-id="main-section-header"]'), 'Spacer CSS lock guard must exclude data-section-id="main-section-header"');

    // Deep scroll past overscan=10: pinned header, folders & spacer all unmount while activePinnedCount === 0!
    sidebarList.scrollTop = 1800;
    pinnedHdrWrap.remove();
    folder1.remove();
    folder2.remove();
    spacerWrap.remove();
    mainHdrWrap.remove();
    ctrl.refresh();

    assert.equal(ctrl.getState().mountMode, 'pinned-spacer', 'Deep scroll with pinned folders & 0 pinned conversations must HOLD pinned-spacer mode');
    assert.equal(ctrl.getState().stickyBarActive, true, '2B sticky bar must remain active during deep scroll with pinned folders');

    // Pinning 1 conversation while offscreen with pinnedSectionHasFolders === true must NOT naively shift lockedSpacerIndex
    const lockedBeforePin = ctrl.getState().lockedSpacerIndex;
    summaries.c1.annotations.pinned = true;
    reduxStore.emit();
    ctrl.refresh();
    assert.equal(ctrl.getState().lockedSpacerIndex, lockedBeforePin, 'Must NOT apply naive spacerIndex shift heuristic when pinnedSectionHasFolders is true');

    // Returning to scrollTop <= 20 with pinned section genuinely gone must exit pinned-spacer cleanly to fallback-scroll-away
    summaries.c1.annotations.pinned = false;
    sidebarList.scrollTop = 0;
    const uRowWrap = doc.createElement('div');
    uRowWrap.setAttribute('data-index', '0');
    virtualInner.appendChild(uRowWrap);
    ctrl.refresh();
    assert.equal(ctrl.getState().mountMode, 'fallback-scroll-away', 'Returning to scrollTop <= 20 with no pinned header/spacer must exit pinned-spacer to fallback-scroll-away');
    assert.equal(ctrl.getState().pinnedSectionHasFolders, false, 'pinnedSectionHasFolders must reset on exiting pinned-spacer');

    ctrl.dispose();

    // Pinned-folders-only when pinned-section-header is ALREADY unmounted beyond overscan (>10 expanded child rows without data-pinned attr)
    const { doc: docF, win: winF } = createMiniDom();
    const storageF = createMemoryStorage();
    const wrapF = docF.createElement('div');
    const listF = docF.createElement('div');
    listF.setAttribute('data-testid', 'conversation-list-sidebar');
    listF.setAttribute('data-sidebar-scroll-container', 'true');
    const vInnerF = docF.createElement('div');
    for (let idx = 14; idx <= 16; idx += 1) {
      const rw = docF.createElement('div');
      rw.setAttribute('data-index', String(idx));
      const row = docF.createElement('div');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', `fc-${idx}`);
      // Intentionally omit data-pinned attribute (real 2.43.1 native folder child row)
      rw.appendChild(row);
      vInnerF.appendChild(rw);
    }
    const spF = docF.createElement('div');
    spF.setAttribute('data-index', '17');
    spF.offsetHeight = 160;
    spF.__reactFiber$mock = { key: 'spacer-section-pinned', return: null };
    const spFInner = docF.createElement('div');
    spFInner.style.height = '12px';
    spF.appendChild(spFInner);
    vInnerF.appendChild(spF);
    listF.appendChild(vInnerF);
    wrapF.appendChild(listF);
    docF.body.appendChild(wrapF);
    listF.__reactFiber$mock = {
      memoizedProps: {
        value: {
          store: {
            getState: () => ({
              trajectorySummaries: {
                summaries: {
                  'fc-14': { summary: 'Folder Child 14', lastModifiedTime: base + 30000, annotations: { pinned: false } },
                  'fc-15': { summary: 'Folder Child 15', lastModifiedTime: base + 20000, annotations: { pinned: false } }
                }
              }
            })
          }
        }
      },
      return: null
    };
    const ctrlF = AGSidebarRecent.createSidebarRecentController({
      document: docF, window: winF, storage: storageF, enabled: true, limit: 5, lang: 'zh-CN'
    });
    ctrlF.start();
    ctrlF.getSectionEl().offsetHeight = 148;
    ctrlF.refresh();
    assert.equal(ctrlF.getState().mountMode, 'pinned-spacer');
    assert.equal(ctrlF.getState().pinnedSectionHasFolders, true, 'Must detect pinned folders even when pinned-section-header is already unmounted and child rows omit data-pinned');
    listF.scrollTop = 2000;
    spF.remove();
    ctrlF.refresh();
    assert.equal(ctrlF.getState().mountMode, 'pinned-spacer', 'Must still hold pinned-spacer on deeper scroll after unmounted-header folder detection');
    ctrlF.dispose();
  }

  // === Part 15C (Issue D): [data-testid^="customize-display-"] submenu switches + >=2 lost status-icon-stack zombie cache purge ===
  {
    const { doc, win } = createMiniDom();
    const storage = createMemoryStorage();
    const base = 1772000000000;
    const hostWrap = doc.createElement('div');
    const sidebarList = doc.createElement('div');
    sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
    const virtualInner = doc.createElement('div');

    const mkNativeDecorRow = (id, title, idx) => {
      const wrap = doc.createElement('div');
      wrap.setAttribute('data-index', String(idx));
      const row = doc.createElement('div');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', id);
      const t = doc.createElement('span');
      t.setAttribute('data-testid', 'conversation-title');
      t.textContent = title;
      const stack = doc.createElement('span');
      stack.setAttribute('data-testid', 'status-icon-stack');
      const svg = doc.createElement('svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      const p = doc.createElement('path');
      p.setAttribute('d', 'M2 2h12v12H2z');
      svg.appendChild(p);
      stack.appendChild(svg);
      row.appendChild(t);
      row.appendChild(stack);
      wrap.appendChild(row);
      return { wrap, row, stack };
    };

    const r1 = mkNativeDecorRow('d1', 'Decor Row 1', 0);
    const r2 = mkNativeDecorRow('d2', 'Decor Row 2', 1);
    const r3 = mkNativeDecorRow('d3', 'Decor Row 3 (Offscreen Later)', 2);
    virtualInner.appendChild(r1.wrap);
    virtualInner.appendChild(r2.wrap);
    virtualInner.appendChild(r3.wrap);
    sidebarList.appendChild(virtualInner);
    hostWrap.appendChild(sidebarList);
    doc.body.appendChild(hostWrap);

    sidebarList.__reactFiber$mock = {
      memoizedProps: {
        value: {
          store: {
            getState: () => ({
              trajectorySummaries: {
                summaries: {
                  d1: { summary: 'Decor Row 1', lastModifiedTime: base + 30000 },
                  d2: { summary: 'Decor Row 2', lastModifiedTime: base + 20000 },
                  d3: { summary: 'Decor Row 3 (Offscreen Later)', lastModifiedTime: base + 10000 }
                }
              }
            })
          }
        }
      },
      return: null
    };

    const ctrl = AGSidebarRecent.createSidebarRecentController({
      document: doc, window: win, storage, enabled: true, limit: 5, lang: 'zh-CN'
    });
    ctrl.start();

    // All 3 rows mirrored initially
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 3);

    // Unmount r3 (now offscreen, relying on cache)
    r3.wrap.remove();
    ctrl.refresh();
    assert.ok(ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="d3"] [data-testid="ag-sbr-decor-mirror"]'), 'Offscreen d3 retains cached mirror');

    // Simulate Antigravity 2.43.1 main customizer menu (only submenu trigger customize-advanced-decorations, NO inline switch)
    const mainMenu = doc.createElement('div');
    mainMenu.setAttribute('role', 'menu');
    mainMenu.setAttribute('data-radix-menu-content', '');
    const mGroup = doc.createElement('div'); mGroup.setAttribute('role', 'menuitem'); mGroup.textContent = '分组方式';
    const mFilter = doc.createElement('div'); mFilter.setAttribute('role', 'menuitem'); mFilter.textContent = '筛选条件';
    const mAdvTrigger = doc.createElement('div');
    mAdvTrigger.setAttribute('role', 'menuitem');
    mAdvTrigger.setAttribute('data-testid', 'customize-advanced-decorations');
    mAdvTrigger.textContent = '装饰项';
    mainMenu.appendChild(mGroup);
    mainMenu.appendChild(mFilter);
    mainMenu.appendChild(mAdvTrigger);
    doc.body.appendChild(mainMenu);
    assert.equal(AGSidebarRecent.detectNativeDecorationsEnabled(mainMenu), null, 'Main menu submenu trigger without switches must return null');

    // Open dedicated Radix submenu popup with [data-testid^="customize-display-"] switches
    const decorPopup = doc.createElement('div');
    decorPopup.setAttribute('role', 'menu');
    decorPopup.setAttribute('data-radix-menu-content', '');
    const swPr = doc.createElement('div');
    swPr.setAttribute('role', 'menuitemcheckbox');
    swPr.setAttribute('data-testid', 'customize-display-github-pr');
    swPr.setAttribute('aria-checked', 'true');
    swPr.textContent = 'GitHub PR';
    const swDiff = doc.createElement('div');
    swDiff.setAttribute('role', 'menuitemcheckbox');
    swDiff.setAttribute('data-testid', 'customize-display-git-diff');
    swDiff.setAttribute('aria-checked', 'false');
    swDiff.textContent = 'Git Diff';
    decorPopup.appendChild(swPr);
    decorPopup.appendChild(swDiff);
    doc.body.appendChild(decorPopup);

    assert.equal(AGSidebarRecent.detectNativeDecorationsEnabled(decorPopup), true, 'Any checked customize-display-* switch means decorations enabled');
    ctrl.scanNativeCustomizerMenus();
    assert.equal(ctrl.getState().nativeDecorationsEnabled, true);

    // Uncheck ALL customize-display-* switches -> click handler / scan flips nativeDecorationsEnabled=false and hides ALL mirrors including offscreen d3!
    swPr.setAttribute('aria-checked', 'false');
    assert.equal(AGSidebarRecent.detectNativeDecorationsEnabled(decorPopup), false, 'All unchecked customize-display-* switches must return false');
    decorPopup.dispatchEvent({ type: 'click', target: swPr });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(ctrl.getState().nativeDecorationsEnabled, false);
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 0, 'Unchecking all customize-display-* switches must immediately hide all mirrors including offscreen d3');

    // Re-check one switch -> mirrors return
    swDiff.setAttribute('aria-checked', 'true');
    decorPopup.dispatchEvent({ type: 'click', target: swDiff });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(ctrl.getState().nativeDecorationsEnabled, true);
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 3);
    decorPopup.remove();

    // Real Radix DropdownMenu default behavior: clicking a customize-display-* item synchronously closes & unmounts the submenu popup!
    const radixClosePopup = doc.createElement('div');
    radixClosePopup.setAttribute('role', 'menu');
    radixClosePopup.setAttribute('data-radix-menu-content', '');
    const radixSwWrap = doc.createElement('div');
    radixSwWrap.setAttribute('role', 'menuitemcheckbox');
    radixSwWrap.setAttribute('aria-checked', 'true');
    const radixSwInner = doc.createElement('span');
    radixSwInner.setAttribute('data-testid', 'customize-display-github-pr');
    radixSwInner.textContent = 'GitHub PR';
    radixSwWrap.appendChild(radixSwInner);
    radixClosePopup.appendChild(radixSwWrap);
    doc.body.appendChild(radixClosePopup);
    // Nested customize-display-* inside role=menuitemcheckbox must also be detected
    assert.equal(AGSidebarRecent.detectNativeDecorationsEnabled(radixClosePopup), true, 'Must detect nested customize-display-* inside ancestor menuitemcheckbox');
    ctrl.scanNativeCustomizerMenus();
    radixSwWrap.addEventListener('click', () => {
      radixClosePopup.setAttribute('data-state', 'closed');
      radixClosePopup.remove();
    });
    radixSwInner.click();
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(ctrl.getState().nativeDecorationsEnabled, false, 'Synchronous Radix submenu close/unmount on click must still toggle nativeDecorationsEnabled=false');
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 0, 'Sync-closed Radix toggle OFF must hide all mirrors including offscreen d3');

    // Re-open Radix submenu & toggle back ON with synchronous close -> restores mirrors
    const radixReopenPopup = doc.createElement('div');
    radixReopenPopup.setAttribute('role', 'menu');
    radixReopenPopup.setAttribute('data-radix-menu-content', '');
    const radixReopenSw = doc.createElement('div');
    radixReopenSw.setAttribute('role', 'menuitemcheckbox');
    radixReopenSw.setAttribute('data-testid', 'customize-display-github-pr');
    radixReopenSw.setAttribute('aria-checked', 'false');
    radixReopenPopup.appendChild(radixReopenSw);
    doc.body.appendChild(radixReopenPopup);
    ctrl.scanNativeCustomizerMenus();
    radixReopenSw.addEventListener('click', () => {
      radixReopenPopup.setAttribute('data-state', 'closed');
      radixReopenPopup.remove();
    });
    radixReopenSw.click();
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(ctrl.getState().nativeDecorationsEnabled, true, 'Sync-closed Radix toggle ON must restore nativeDecorationsEnabled=true');
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 3);
    mainMenu.remove();

    // Test zombie-decoration purge: when only 1 mounted row loses status-icon-stack while another still has it, offscreen d3 survives
    r1.stack.remove();
    ctrl.refresh();
    assert.equal(ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="d1"] [data-testid="ag-sbr-decor-mirror"]'), null);
    assert.ok(ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="d2"] [data-testid="ag-sbr-decor-mirror"]'));
    assert.ok(ctrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="d3"] [data-testid="ag-sbr-decor-mirror"]'), 'Single lost row while seenWithDecor > 0 must NOT purge offscreen cache');

    // Restore r1 stack, then remove BOTH r1 & r2 stacks in the SAME pass (lostDecorCount >= 2 && seenWithDecor.size === 0) -> must purge stale offscreen d3 cache!
    r1.row.appendChild(r1.stack);
    ctrl.refresh();
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 3);
    r1.stack.remove();
    r2.stack.remove();
    ctrl.refresh();
    assert.equal(ctrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 0, 'When >= 2 previously-decorated mounted rows lose status-icon-stack simultaneously with seenWithDecor.size === 0, offscreen stale decorations must be purged');

    // Verify CSS rule sets .ag-sbr-decor-mirror svg to 14px x 14px
    const cssText = AGSidebarRecent.buildSidebarRecentCss();
    assert.match(cssText, /\.ag-sbr-decor-mirror\s+svg\s*\{[^}]*width:\s*14px;[^}]*height:\s*14px;/, '.ag-sbr-decor-mirror svg must be 14px x 14px to match native TKc');

    ctrl.dispose();
  }

  // === Part 15D (Issue E): sidebar-status.js strict host lastActiveMs precedence (overlay + non-overlay) & 32-locale pinnedBadgeTitle ===
  {
    const base = 1773000000000;
    // 1) Overlay filter panel strict host lastActiveMs precedence
    const { doc, win } = createMiniDom();
    const storage = createMemoryStorage();
    const hostWrap = doc.createElement('div');
    const sidebarList = doc.createElement('div');
    sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
    sidebarList.setAttribute('data-sidebar-scroll-container', 'true');
    const virtualInner = doc.createElement('div');
    const mkRow = (id, title) => {
      const row = doc.createElement('div');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', id);
      const t = doc.createElement('span');
      t.setAttribute('data-testid', 'conversation-title');
      t.textContent = title;
      row.appendChild(t);
      return row;
    };
    virtualInner.appendChild(mkRow('a', 'Host Newest'));
    virtualInner.appendChild(mkRow('b', 'Host Middle'));
    virtualInner.appendChild(mkRow('c', 'Host Oldest Huge Collector'));
    sidebarList.appendChild(virtualInner);
    hostWrap.appendChild(sidebarList);
    doc.body.appendChild(hostWrap);

    sidebarList.__reactFiber$mock = {
      memoizedProps: {
        value: {
          store: {
            getState: () => ({
              trajectorySummaries: {
                summaries: {
                  a: { summary: 'Host Newest', lastModifiedTime: base + 90000 },
                  b: { summary: 'Host Middle', lastModifiedTime: base + 60000 },
                  c: { summary: 'Host Oldest Huge Collector', lastModifiedTime: base + 10000 }
                }
              }
            })
          }
        }
      },
      return: null
    };

    // Give 'c' an artificially huge status updatedAt AND collector updatedAt!
    storage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      a: { status: 'in_progress', updatedAt: base + 1000, source: 'manual' },
      b: { status: 'in_progress', updatedAt: base + 2000, source: 'manual' },
      c: { status: 'in_progress', updatedAt: base + 9999999, source: 'manual' }
    }));

    const statusCtrl = AGSidebarStatus.createSidebarStatusController({
      document: doc,
      window: win,
      storage,
      iconEnabled: true,
      filterBarEnabled: true,
      recentEnabled: true,
      recentLimit: 2,
      recentSortBy: 'last_active',
      recentSyncFilterLimit: true,
      getCollectorSessionMeta: () => new Map([
        ['a', { updatedAt: base + 1000 }],
        ['b', { updatedAt: base + 2000 }],
        ['c', { updatedAt: base + 99999999 }]
      ])
    });
    statusCtrl.start();
    statusCtrl.toggleStatusSelection('in_progress', false);
    const overlayResultRows = Array.from(doc.querySelectorAll('[data-testid="ag-sidebar-status-filter-results"] [data-ag-sb-result-row="true"]'));
    assert.deepEqual(
      overlayResultRows.map((r) => r.getAttribute('data-cascade-id')),
      ['a', 'b'],
      'Overlay recentFilterTruncateActive must strictly prefer hostMeta.lastActiveMs over collector.updatedAt and status entry.updatedAt'
    );
    statusCtrl.dispose();

    // 2) Non-overlay filter selection strict host lastActiveMs precedence (hasHostSource=false, hostMeta.lastActiveMs populated from native DOM relative times)
    const { doc: doc2, win: win2 } = createMiniDom();
    const storage2 = createMemoryStorage();
    const list2 = doc2.createElement('div');
    list2.setAttribute('data-testid', 'conversation-list-sidebar');
    const mkRow2 = (id, title, relTime) => {
      const row = doc2.createElement('div');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', id);
      const t = doc2.createElement('span');
      t.setAttribute('data-testid', 'conversation-title');
      t.textContent = title;
      const tm = doc2.createElement('time');
      tm.textContent = relTime;
      row.appendChild(t);
      row.appendChild(tm);
      return row;
    };
    const nrA = mkRow2('a', 'Host Newest', '1m');
    const nrB = mkRow2('b', 'Host Middle', '5m');
    const nrC = mkRow2('c', 'Host Oldest Huge Collector', '2d');
    list2.appendChild(nrA);
    list2.appendChild(nrB);
    list2.appendChild(nrC);
    doc2.body.appendChild(list2);
    // Minimal Redux store with empty summaries -> hasHostSource=false (non-overlay path), while hostMeta.lastActiveMs is populated from native DOM rows
    list2.__reactFiber$mock = {
      memoizedProps: { value: { store: { getState: () => ({ trajectorySummaries: { summaries: {} } }) } } },
      return: null
    };
    const nowReal = Date.now();
    storage2.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      a: { status: 'in_progress', updatedAt: nowReal - 500000, source: 'manual' },
      b: { status: 'in_progress', updatedAt: nowReal - 400000, source: 'manual' },
      c: { status: 'in_progress', updatedAt: nowReal + 9999999, source: 'manual' }
    }));
    const statusCtrl2 = AGSidebarStatus.createSidebarStatusController({
      document: doc2,
      window: win2,
      storage: storage2,
      iconEnabled: true,
      filterBarEnabled: true,
      recentEnabled: true,
      recentLimit: 2,
      recentSortBy: 'last_active',
      recentSyncFilterLimit: true,
      getCollectorSessionMeta: () => new Map([
        ['a', { updatedAt: nowReal - 900000 }],
        ['b', { updatedAt: nowReal - 800000 }],
        ['c', { updatedAt: nowReal + 99999999 }]
      ])
    });
    statusCtrl2.start();
    statusCtrl2.toggleStatusSelection('in_progress', false);
    assert.equal(doc2.querySelector('[data-testid="ag-sidebar-status-filter-results"]'), null, 'Must execute non-overlay path');
    assert.equal(nrA.getAttribute('data-ag-sb-filtered-out'), null, 'Non-overlay truncation must keep host-newest row a');
    assert.equal(nrB.getAttribute('data-ag-sb-filtered-out'), null, 'Non-overlay truncation must keep host-middle row b');
    assert.equal(nrC.getAttribute('data-ag-sb-filtered-out'), 'true', 'Non-overlay truncation must filter out host-oldest row c despite huge collector/entry updatedAt');
    statusCtrl2.dispose();

    // 3) All 32 locales (3 built-in + 29 JSON) have descriptive pinnedBadgeTitle
    assert.equal(AGSidebarRecent.SIDEBAR_RECENT_I18N['zh-CN'].pinnedBadgeTitle, '已固定在「已固定」分区（不会重复列于下方项目分组）');
    assert.equal(AGSidebarRecent.SIDEBAR_RECENT_I18N['zh-TW'].pinnedBadgeTitle, '已釘選於「已釘選」分區（不會重複列於下方專案分組）');
    assert.equal(AGSidebarRecent.SIDEBAR_RECENT_I18N.en.pinnedBadgeTitle, 'Pinned in the Pinned section (not duplicated under Projects)');
    const localesDir = path.join(ROOT, 'src/renderer/locales');
    const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
    assert.equal(localeFiles.length, 29, 'Expected 29 external locale JSON files (32 total languages)');
    for (const file of localeFiles) {
      const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
      const val = String(data['sidebarRecent.pinnedBadgeTitle'] || '').trim();
      assert.ok(val.length >= 20, `Expected descriptive sidebarRecent.pinnedBadgeTitle in ${file}, got "${val}"`);
    }
  }
});

test('16. Real Chromium E2E (Issues A, B, C, D): faithful scrollMargin=0 0-pinned limit=15 full-scroll zero blank holes, pinned-folders-only deep-scroll hold, customize-display-* submenu toggle & 14px SVG parity', { timeout: 60000 }, async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chrome/Edge found for Chromium E2E');
    return;
  }

  const routes = {
    '/status-pill.js': fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8'),
    '/sidebar-status.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8'),
    '/sidebar-recent.js': fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-recent.js'), 'utf8')
  };

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; font-family: system-ui, sans-serif; background: #1c1f26; color: #e4e4e7; }
  .shell { display: flex; width: 100%; height: 100%; }
  aside[role="navigation"] { width: 256px; height: 100%; background: #262b36; display: flex; flex-direction: column; flex-shrink: 0; }
  .top-bar { height: 40px; flex-shrink: 0; }
  .list-host { position: relative; flex: 1 1 0%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  [data-testid="conversation-list-sidebar"] { position: relative; width: 100%; flex: 1 1 0%; min-height: 0; overflow-y: auto; padding: 0 8px; }
  .virtual-inner { position: relative; width: 100%; }
  .v-item { position: absolute; top: 0; left: 0; width: 100%; }
  .v-sticky { position: sticky; top: 0; z-index: 10; background: #262b36; }
  .hdr-row { width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between; padding: 0 4px 0 6px; font-size: 14px; color: #a1a1aa; }
  .folder-row { width: 100%; height: 32px; display: flex; align-items: center; padding: 0 8px; font-size: 14px; color: #d4d4d8; }
  .native-row { width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between; padding: 0 8px; font-size: 14px; color: #e4e4e7; }
  .native-btn { width: 24px; height: 24px; border: 0; background: transparent; color: #e4e4e7; cursor: pointer; }
  .decor-popup { position: fixed; top: 60px; left: 264px; background: #2d323e; padding: 6px; border-radius: 8px; z-index: 9999; }
</style>
</head>
<body>
  <div class="shell">
    <aside id="left-sidebar" role="navigation">
      <div class="top-bar"></div>
      <div class="list-host" id="list-host">
        <div id="conv-list" data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true">
          <div class="virtual-inner" id="virtual-inner"></div>
        </div>
      </div>
    </aside>
  </div>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-realhost-chrome-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
      '--window-size=1280,720', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0',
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
      const timer = setInterval(() => { if (Date.now() > deadline) { done(); reject(new Error('DevTools timeout')); } }, 100);
      const done = () => { clearInterval(timer); proc.stderr?.off('data', onData); proc.off('exit', onExit); };
      proc.stderr?.on('data', onData);
      proc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let s = ''; r.on('data', (d) => { s += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      target = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarStatus', 'AGSidebarRecent']);

    const res = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const waitFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
        const hostWrap = document.getElementById('list-host');
        const convList = document.getElementById('conv-list');
        const virtualInner = document.getElementById('virtual-inner');
        const now = Date.now();
        const OVERSCAN = 10;
        let mode = 'pinned-folders-only'; // then 'zero-pinned'
        const remountHeights = [];
        let spacerUnmounted = 0;

        function buildItems(kind) {
          const out = [];
          if (kind === 'pinned-folders-only') {
            out.push({ key: 'header-pinned', type: 'pinned-header', est: 32, sticky: false });
            out.push({ key: 'folder-1', type: 'folder', title: '341 GitHub提交', est: 32 });
            out.push({ key: 'folder-2', type: 'folder', title: 'ppdk-v2-auto-commit-a', est: 32 });
            out.push({ key: 'spacer-section-pinned', type: 'spacer', est: 12 });
          }
          out.push({ key: 'header-projects', type: 'main-header', est: 32, sticky: false, hasCustomize: kind === 'zero-pinned' });
          for (let i = 1; i <= 80; i++) {
            out.push({ key: 'row-u' + i, type: 'row', id: 'u' + i, title: 'Project Conversation #' + i, hasPr: i === 1 || i === 2, est: 32 });
          }
          return out;
        }

        let items = buildItems('pinned-folders-only');
        const sizeCache = new Map();
        const mountedNodes = new Map();
        const itemRO = new ResizeObserver((entries) => {
          let changed = false;
          for (const e of entries) {
            const key = e.target.getAttribute('data-vkey');
            const h = Math.round(e.target.getBoundingClientRect().height);
            if (key && h > 0 && sizeCache.get(key) !== h) { sizeCache.set(key, h); changed = true; }
          }
          if (changed) layoutPositions();
        });

        function computeOffsets() {
          const offsets = [];
          let y = 0;
          for (let i = 0; i < items.length; i++) {
            const h = sizeCache.get(items[i].key) || items[i].est;
            offsets.push({ start: y, size: h, end: y + h });
            y += h;
          }
          return { offsets, total: y };
        }
        function layoutPositions() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          for (const [key, node] of mountedNodes.entries()) {
            const idx = items.findIndex(x => x.key === key);
            if (idx < 0) continue;
            node.setAttribute('data-index', String(idx));
            if (!items[idx].sticky) node.style.transform = 'translateY(' + offsets[idx].start + 'px)';
          }
        }
        function createDom(it, idx) {
          const wrap = document.createElement('div');
          wrap.className = it.sticky ? 'v-sticky' : 'v-item';
          wrap.setAttribute('data-index', String(idx));
          wrap.setAttribute('data-vkey', it.key);
          wrap.__reactFiber$mock = { key: it.key, memoizedProps: { item: it }, return: null };
          if (it.type === 'pinned-header') {
            wrap.innerHTML = '<div data-testid="section-header" data-section-id="pinned" data-title="已固定" class="hdr-row"><span>已固定</span><button type="button" class="native-btn" data-testid="customize-sidebar-button">☰</button></div>';
          } else if (it.type === 'folder') {
            wrap.innerHTML = '<div class="folder-row" data-testid="workspace-folder-header"><span>📁 ' + it.title + '</span></div>';
          } else if (it.type === 'main-header') {
            const cust = it.hasCustomize ? '<button type="button" class="native-btn" data-testid="customize-sidebar-button">☰</button>' : '';
            wrap.innerHTML = '<div data-testid="section-header" data-section-id="main-section-header" data-title="项目" class="hdr-row"><span>项目</span>' + cust + '</div>';
          } else if (it.type === 'spacer') {
            const d = document.createElement('div');
            d.style.height = '12px';
            wrap.appendChild(d);
          } else {
            const prHtml = it.hasPr
              ? '<span data-testid="status-icon-stack"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="#22c55e" stroke-width="1.8"><circle cx="5" cy="4" r="2"/><path d="M5 6v6"/></svg></span>'
              : '';
            wrap.innerHTML = '<div class="native-row" data-testid="conversation-row-sidebar" data-cascade-id="' + it.id + '" data-pinned="false"><span data-testid="conversation-title">' + it.title + '</span>' + prHtml + '</div>';
          }
          return wrap;
        }
        // FAITHFUL TanStack Virtual Ha with scrollMargin = 0 (NEVER subtracts any prepended height!)
        function renderVirtualWindow() {
          const { offsets, total } = computeOffsets();
          virtualInner.style.height = total + 'px';
          const viewTop = convList.scrollTop;
          const viewBottom = viewTop + Math.max(0, convList.clientHeight);
          let startIdx = 0;
          while (startIdx < offsets.length && offsets[startIdx].end < viewTop) startIdx++;
          let endIdx = startIdx;
          while (endIdx < offsets.length && offsets[endIdx].start <= viewBottom) endIdx++;
          const minIdx = Math.max(0, startIdx - OVERSCAN);
          const maxIdx = Math.min(items.length - 1, endIdx + OVERSCAN);
          const wanted = new Set();
          for (let i = minIdx; i <= maxIdx; i++) wanted.add(items[i].key);

          for (const [key, node] of Array.from(mountedNodes.entries())) {
            if (!wanted.has(key)) {
              itemRO.unobserve(node);
              node.remove();
              mountedNodes.delete(key);
              if (key === 'spacer-section-pinned') spacerUnmounted += 1;
            }
          }
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!wanted.has(it.key)) continue;
            if (!mountedNodes.has(it.key)) {
              const node = createDom(it, i);
              if (!it.sticky) node.style.transform = 'translateY(' + offsets[i].start + 'px)';
              virtualInner.appendChild(node);
              mountedNodes.set(it.key, node);
              const h = Math.round(node.getBoundingClientRect().height);
              if (it.key === 'spacer-section-pinned' && spacerUnmounted > 0) remountHeights.push(h);
              if (h > 0) sizeCache.set(it.key, h);
              itemRO.observe(node);
            }
          }
          layoutPositions();
        }
        convList.addEventListener('scroll', () => renderVirtualWindow());
        renderVirtualWindow();

        // 0 pinned conversations in Redux summaries (only folders are pinned!)
        const summaries = {};
        for (let i = 1; i <= 25; i++) {
          summaries['u' + i] = {
            summary: 'Project Conversation #' + i,
            lastModifiedTime: now - i * 60000,
            annotations: { pinned: false },
            workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/ws/proj-a' }]
          };
        }
        convList.__reactFiber$mock = {
          memoizedProps: { value: { store: { getState: () => ({ trajectorySummaries: { summaries } }) } } },
          return: null
        };

        const recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
          document, window, storage: localStorage, enabled: true, limit: 8, sortBy: 'last_active', scope: 'all', theme: 'dark', lang: 'zh-CN'
        });
        recentCtrl.start();
        await waitFrame();
        await waitMs(40);
        renderVirtualWindow();
        await waitFrame();

        // 1) Pinned-folders-only (0 pinned conversations): deep scroll past overscan=10 must hold pinned-spacer + 2B sticky
        const folderInitMode = recentCtrl.getState().mountMode;
        const folderDetected = recentCtrl.getState().pinnedSectionHasFolders;
        const folderLockedH = recentCtrl.getState().lastMeasuredSpacerHeight;

        convList.scrollTop = 1800;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(100);
        const pinnedHeaderUnmountedDeep = document.querySelector('[data-section-id="pinned"]') === null;
        recentCtrl.refresh();
        await waitFrame();
        const folderDeepMode = recentCtrl.getState().mountMode;
        const folderDeepSticky = document.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]')?.getAttribute('data-active') === 'true';

        // Scroll back up -> zero-jump remount
        convList.scrollTop = 60;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(60);
        const folderRemountZeroJump = remountHeights.length > 0 && remountHeights.every(h => Math.abs(h - folderLockedH) <= 4 && h > 100);

        // Check 14px SVG parity & real customize-display-* submenu click toggle (including offscreen row u2!)
        const svgEl = recentCtrl.getSectionEl().querySelector('[data-ag-recent-row="true"][data-cascade-id="u1"] [data-testid="ag-sbr-decor-mirror"] svg');
        const svgRect = svgEl ? svgEl.getBoundingClientRect() : null;
        const decorSvg14px = Boolean(svgRect && Math.round(svgRect.width) === 14 && Math.round(svgRect.height) === 14);

        const decorPopup = document.createElement('div');
        decorPopup.className = 'decor-popup';
        decorPopup.setAttribute('role', 'menu');
        decorPopup.setAttribute('data-radix-menu-content', '');
        const swPr = document.createElement('button');
        swPr.type = 'button';
        swPr.setAttribute('role', 'menuitemcheckbox');
        swPr.setAttribute('data-testid', 'customize-display-github-pr');
        swPr.setAttribute('aria-checked', 'true');
        swPr.textContent = 'GitHub PR';
        swPr.addEventListener('click', () => {
          const cur = swPr.getAttribute('aria-checked') === 'true';
          swPr.setAttribute('aria-checked', cur ? 'false' : 'true');
        });
        decorPopup.appendChild(swPr);
        document.body.appendChild(decorPopup);
        await waitFrame();
        recentCtrl.scanNativeCustomizerMenus();
        swPr.click();
        await waitMs(80);
        await waitFrame();
        const mirrorsAfterToggleOff = recentCtrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length;
        swPr.click();
        await waitMs(80);
        await waitFrame();
        const mirrorsAfterToggleOn = recentCtrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length;
        decorPopup.remove();

        // Real Radix synchronous close-on-click E2E: clicking customize-display-github-pr immediately sets data-state="closed" & removes popup
        const radixSyncPopup = document.createElement('div');
        radixSyncPopup.className = 'decor-popup';
        radixSyncPopup.setAttribute('role', 'menu');
        radixSyncPopup.setAttribute('data-radix-menu-content', '');
        const radixSyncSw = document.createElement('button');
        radixSyncSw.type = 'button';
        radixSyncSw.setAttribute('role', 'menuitemcheckbox');
        radixSyncSw.setAttribute('data-testid', 'customize-display-github-pr');
        radixSyncSw.setAttribute('aria-checked', 'true');
        radixSyncSw.textContent = 'GitHub PR';
        radixSyncSw.addEventListener('click', () => {
          radixSyncPopup.setAttribute('data-state', 'closed');
          radixSyncPopup.remove();
        });
        radixSyncPopup.appendChild(radixSyncSw);
        document.body.appendChild(radixSyncPopup);
        await waitFrame();
        recentCtrl.scanNativeCustomizerMenus();
        radixSyncSw.click();
        await waitMs(80);
        await waitFrame();
        const mirrorsAfterRadixSyncCloseOff = recentCtrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length;

        // Re-enable decorations via sync-closing submenu before continuing
        const radixSyncPopupOn = document.createElement('div');
        radixSyncPopupOn.className = 'decor-popup';
        radixSyncPopupOn.setAttribute('role', 'menu');
        radixSyncPopupOn.setAttribute('data-radix-menu-content', '');
        const radixSyncSwOn = document.createElement('button');
        radixSyncSwOn.type = 'button';
        radixSyncSwOn.setAttribute('role', 'menuitemcheckbox');
        radixSyncSwOn.setAttribute('data-testid', 'customize-display-github-pr');
        radixSyncSwOn.setAttribute('aria-checked', 'false');
        radixSyncSwOn.addEventListener('click', () => {
          radixSyncPopupOn.setAttribute('data-state', 'closed');
          radixSyncPopupOn.remove();
        });
        radixSyncPopupOn.appendChild(radixSyncSwOn);
        document.body.appendChild(radixSyncPopupOn);
        await waitFrame();
        recentCtrl.scanNativeCustomizerMenus();
        radixSyncSwOn.click();
        await waitMs(80);
        await waitFrame();
        const mirrorsAfterRadixSyncCloseOn = recentCtrl.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length;

        // 2) Switch to 0-pinned mode (limit=15, naturalH > viewport) & run FULL-SCROLL ZERO BLANK HOLE AUDIT with scrollMargin=0
        mode = 'zero-pinned';
        for (const [k, n] of Array.from(mountedNodes.entries())) { itemRO.unobserve(n); n.remove(); mountedNodes.delete(k); }
        sizeCache.clear();
        items = buildItems('zero-pinned');
        convList.scrollTop = 0;
        renderVirtualWindow();
        recentCtrl.setConfig({ limit: 15 });
        recentCtrl.refresh();
        await waitFrame();
        await waitMs(50);
        renderVirtualWindow();
        await waitFrame();

        const zeroPinMode = recentCtrl.getState().mountMode;
        const scrollSlot = document.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]');
        const stickyBar = document.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]');
        const secEl = recentCtrl.getSectionEl();
        const secNaturalH = Math.round(secEl.getBoundingClientRect().height);

        // Walk full scroll range from 0 -> 2160px in 120px wheel steps (faithfully applying browser native scroll when !defaultPrevented on convList);
        // at EVERY step, sample multiple points inside visible convList and verify ZERO blank holes!
        const dispatchRealisticWheel = (targetEl, dy) => {
          const ev = new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true });
          targetEl.dispatchEvent(ev);
          if (!ev.defaultPrevented && (targetEl === convList || convList.contains(targetEl))) {
            convList.scrollTop = Math.max(0, convList.scrollTop + dy);
            convList.dispatchEvent(new Event('scroll'));
          }
        };
        const blankHoleSamples = [];
        for (let step = 0; step < 18; step += 1) {
          dispatchRealisticWheel(convList, 120);
          await waitFrame();
          renderVirtualWindow();
          await waitFrame();
          const cRect = convList.getBoundingClientRect();
          if (cRect.height >= 40) {
            const sampleYs = [
              Math.round(cRect.top + 16),
              Math.round(cRect.top + cRect.height * 0.5),
              Math.round(cRect.bottom - 18)
            ];
            for (const sy of sampleYs) {
              const hit = document.elementFromPoint(Math.round(cRect.left + 90), sy);
              const isValidContent = Boolean(
                hit && (hit.closest('[data-testid="conversation-row-sidebar"]') || hit.closest('[data-testid="section-header"]'))
              );
              if (!isValidContent) {
                blankHoleSamples.push({
                  step,
                  scrollTop: convList.scrollTop,
                  offset: recentCtrl.getState().scrollAwayOffset,
                  convH: Math.round(cRect.height),
                  sy,
                  hitTag: hit?.tagName || 'null',
                  hitId: hit?.id || ''
                });
              }
            }
          }
        }

        const deepMainHeaderUnmounted = document.querySelector('[data-section-id="main-section-header"]') === null;
        const deepStickyActive = stickyBar.getAttribute('data-active') === 'true';
        const deepSlotH = Math.round(scrollSlot.getBoundingClientRect().height);

        // Wheel all the way back UP across convList.scrollTop=0 -> smoothly pulls Recent back in & collapses 2B
        for (let step = 0; step < 22; step += 1) {
          dispatchRealisticWheel(convList, -120);
        }
        await waitFrame();
        await waitMs(80);
        const wheelBackScrollTop = convList.scrollTop;
        const wheelBackOffset = recentCtrl.getState().scrollAwayOffset;
        const wheelBackStickyInactive = stickyBar.getAttribute('data-active') === 'false';

        // Native scrollbar drag (convList.scrollTop > 0) -> auto-collapses scrollAwayOffset to naturalH & activates 2B
        convList.scrollTop = 640;
        convList.dispatchEvent(new Event('scroll'));
        await waitFrame();
        await waitMs(60);
        const dragAutoCollapsedOffset = recentCtrl.getState().scrollAwayOffset;
        const dragSlotHeight = Math.round(scrollSlot.getBoundingClientRect().height);
        const dragStickyActive = stickyBar.getAttribute('data-active') === 'true';

        // Click 2B back-to-recent -> resets both scrollTop=0 & scrollAwayOffset=0, AND fills full wrapH without a stale 32px gap!
        stickyBar.querySelector('[data-testid="ag-sbr-sticky-back-btn"]').click();
        await waitFrame();
        await waitMs(200);
        const backBtnScrollTop = convList.scrollTop;
        const backBtnOffset = recentCtrl.getState().scrollAwayOffset;
        const wrapFullH = Math.round(hostWrap.getBoundingClientRect().height);
        const backBtnSlotH = Math.round(scrollSlot.getBoundingClientRect().height);
        const backBtnNoStale32Gap = Math.abs(backBtnSlotH - Math.min(secNaturalH, wrapFullH)) <= 2;

        // Keyboard accessibility (focusin): when limit=15 fills scrollSlot (convList compressed to 0px),
        // focusing a row inside convList must auto-scroll Recent away so the focused Projects row becomes visible;
        // focusing back into Recent row 0 must bring scrollAwayOffset back to 0!
        const firstProjRow = convList.querySelector('[data-testid="conversation-row-sidebar"]');
        if (firstProjRow) {
          firstProjRow.setAttribute('tabindex', '0');
          firstProjRow.focus();
        }
        await waitFrame();
        const focusProjOffset = recentCtrl.getState().scrollAwayOffset;
        const focusProjConvH = Math.round(convList.getBoundingClientRect().height);
        const firstRecentRow = secEl.querySelector('[data-ag-recent-row="true"]');
        if (firstRecentRow) firstRecentRow.focus();
        await waitFrame();
        const focusRecentOffset = recentCtrl.getState().scrollAwayOffset;

        // Status filter yield round-trip while mid-scroll in fallback-scroll-away
        dispatchRealisticWheel(convList, 200);
        await waitFrame();
        const preFilterOffset = recentCtrl.getState().scrollAwayOffset;
        window.dispatchEvent(new CustomEvent('ag-sidebar-filter-rendered', { detail: { active: true, count: 1 } }));
        await waitFrame();
        const filterHiddenSlot = scrollSlot.hidden === true;
        window.dispatchEvent(new CustomEvent('ag-sidebar-filter-rendered', { detail: { active: false, count: 0 } }));
        await waitFrame();
        const postFilterSlotVisible = scrollSlot.hidden === false;
        const postFilterOffset = recentCtrl.getState().scrollAwayOffset;
        const postFilterHostWrapIntact = hostWrap.getAttribute('data-ag-sb-host-wrap') === 'true';

        // Issue #500 check on outer scrollSlot & section under dynamic background
        document.documentElement.classList.add('ag-dynbg-active', 'ag-dynbg-full-immersive');
        await waitFrame();
        const slotCs = getComputedStyle(scrollSlot);
        const secCs = getComputedStyle(secEl);
        const issue500ScrollSlot = {
          slotBackdrop: slotCs.backdropFilter || slotCs.webkitBackdropFilter || 'none',
          slotTransform: slotCs.transform,
          slotWillChange: slotCs.willChange,
          secTransform: secCs.transform,
          secBackdrop: secCs.backdropFilter || secCs.webkitBackdropFilter || 'none'
        };
        document.documentElement.classList.remove('ag-dynbg-active', 'ag-dynbg-full-immersive');

        recentCtrl.dispose();
        return {
          folderInitMode,
          folderDetected,
          pinnedHeaderUnmountedDeep,
          folderDeepMode,
          folderDeepSticky,
          folderRemountZeroJump,
          decorSvg14px,
          mirrorsAfterToggleOff,
          mirrorsAfterToggleOn,
          mirrorsAfterRadixSyncCloseOff,
          mirrorsAfterRadixSyncCloseOn,
          zeroPinMode,
          secNaturalH,
          blankHoleSamples,
          deepMainHeaderUnmounted,
          deepStickyActive,
          deepSlotH,
          wheelBackScrollTop,
          wheelBackOffset,
          wheelBackStickyInactive,
          dragAutoCollapsedOffset,
          dragSlotHeight,
          dragStickyActive,
          backBtnScrollTop,
          backBtnOffset,
          wrapFullH,
          backBtnSlotH,
          backBtnNoStale32Gap,
          focusProjOffset,
          focusProjConvH,
          focusRecentOffset,
          preFilterOffset,
          filterHiddenSlot,
          postFilterSlotVisible,
          postFilterOffset,
          postFilterHostWrapIntact,
          issue500ScrollSlot
        };
      })()`
    });

    assert.equal(res.exceptionDetails, undefined, String(res.exceptionDetails?.exception?.description || ''));
    const v = res.result.value;

    // Issue B assertions
    assert.equal(v.folderInitMode, 'pinned-spacer');
    assert.equal(v.folderDetected, true, 'Must detect pinned folders when 0 conversations are pinned');
    assert.equal(v.pinnedHeaderUnmountedDeep, true, 'Pinned header must unmount beyond overscan=10 during deep scroll');
    assert.equal(v.folderDeepMode, 'pinned-spacer', 'Pinned-folders-only deep scroll must hold pinned-spacer mode');
    assert.equal(v.folderDeepSticky, true, '2B sticky bar must stay active during pinned-folders-only deep scroll');
    assert.equal(v.folderRemountZeroJump, true, 'Scrolling back up must zero-jump remount spacer with full locked height');

    // Issue D assertions
    assert.equal(v.decorSvg14px, true, 'Decoration mirror SVG must render at exact 14px x 14px');
    assert.equal(v.mirrorsAfterToggleOff, 0, 'Clicking customize-display-github-pr OFF must immediately hide all decoration mirrors');
    assert.ok(v.mirrorsAfterToggleOn >= 2, 'Clicking customize-display-github-pr back ON must restore decoration mirrors');
    assert.equal(v.mirrorsAfterRadixSyncCloseOff, 0, 'Real Radix synchronous submenu close-on-click OFF must still hide all decoration mirrors immediately');
    assert.ok(v.mirrorsAfterRadixSyncCloseOn >= 2, 'Real Radix synchronous submenu close-on-click ON must restore decoration mirrors');

    // Issue A & C assertions (full-scroll zero blank holes)
    assert.equal(v.zeroPinMode, 'fallback-scroll-away');
    assert.ok(v.secNaturalH > 600, `limit=15 section should exceed 600px (got ${v.secNaturalH})`);
    assert.deepEqual(v.blankHoleSamples, [], `Expected ZERO blank holes across full scroll range at limit=15 with scrollMargin=0, found: ${JSON.stringify(v.blankHoleSamples)}`);
    assert.equal(v.deepMainHeaderUnmounted, true, 'Deep scroll must unmount main-section-header beyond overscan=10');
    assert.equal(v.deepStickyActive, true, '2B sticky bar must stay active at deep scroll');
    assert.equal(v.deepSlotH, 0, 'Outer scrollSlot must stay collapsed at 0px at deep scroll');
    assert.equal(v.wheelBackScrollTop, 0, 'Wheeling all the way back up must reach convList.scrollTop=0');
    assert.equal(v.wheelBackOffset, 0, 'Wheeling all the way back up must pull Recent Sessions back to offset=0');
    assert.equal(v.wheelBackStickyInactive, true, '2B sticky bar must collapse once Recent Sessions is pulled back in');
    assert.ok(v.dragAutoCollapsedOffset >= v.secNaturalH - 2, `Dragging native scrollbar must auto-collapse scrollAwayOffset to naturalH (got ${v.dragAutoCollapsedOffset}/${v.secNaturalH})`);
    assert.equal(v.dragSlotHeight, 0, 'Dragging native scrollbar must collapse scrollSlot to 0px');
    assert.equal(v.dragStickyActive, true, 'Dragging native scrollbar must activate 2B sticky bar');
    assert.equal(v.backBtnScrollTop, 0, 'Clicking 2B back button must reset convList.scrollTop to 0');
    assert.equal(v.backBtnOffset, 0, 'Clicking 2B back button must reset scrollAwayOffset to 0');
    assert.equal(v.backBtnNoStale32Gap, true, `Clicking 2B back button must expand scrollSlot to full wrapH without stale 32px gap (slotH=${v.backBtnSlotH}, wrapH=${v.wrapFullH}, natH=${v.secNaturalH})`);
    assert.ok(v.focusProjOffset >= v.secNaturalH - 2, `Keyboard focus into convList must push Recent away (offset=${v.focusProjOffset}/${v.secNaturalH})`);
    assert.ok(v.focusProjConvH >= 500, `Keyboard focus into convList must release height for focused Projects row (convH=${v.focusProjConvH})`);
    assert.equal(v.focusRecentOffset, 0, 'Keyboard focus back into Recent row 0 must pull Recent Sessions back to offset=0');
    assert.equal(v.filterHiddenSlot, true, 'Status filter yield must hide outer scrollSlot');
    assert.equal(v.postFilterSlotVisible, true, 'Clearing status filter must restore outer scrollSlot visibility');
    assert.equal(v.postFilterOffset, v.preFilterOffset, 'Clearing status filter must preserve mid-scroll scrollAwayOffset cleanly');
    assert.equal(v.postFilterHostWrapIntact, true, 'Status filter round-trip must preserve data-ag-sb-host-wrap');
    assert.equal(v.issue500ScrollSlot.slotBackdrop, 'none');
    assert.equal(v.issue500ScrollSlot.slotTransform, 'none');
    assert.equal(v.issue500ScrollSlot.slotWillChange, 'auto');
    assert.equal(v.issue500ScrollSlot.secTransform, 'none');
    assert.equal(v.issue500ScrollSlot.secBackdrop, 'none');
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

test('17. Anti-jump sort modes (last_user_prompt default, status_priority tie-break), M1 one-time migration & SQLite last_user_input_time fallback', () => {
  // Part A: 4 sort modes & tie-break exclusion of lastActiveMs
  const base = 1765000000000;
  const items = [
    { id: 'a1', title: 'Alpha', lastUserPromptMs: base + 30000, lastActiveMs: base + 10000, createdAtMs: base + 1000 },
    { id: 'a2', title: 'Beta', lastUserPromptMs: base + 20000, lastActiveMs: base + 90000, createdAtMs: base + 2000 },
    { id: 'a3', title: 'Gamma', lastUserPromptMs: base + 10000, lastActiveMs: base + 99999, createdAtMs: base + 3000 },
    { id: 'a4', title: 'Delta', lastUserPromptMs: 0, lastActiveMs: base + 500000, createdAtMs: base + 500 }
  ];
  const stMap = {
    a1: { status: 'in_progress', updatedAt: base + 10000 },
    a2: { status: 'in_progress', updatedAt: base + 90000 },
    a3: { status: 'in_progress', updatedAt: base + 99999 }
  };

  // Default sortBy must be last_user_prompt; lastActiveMs surge must NOT reorder!
  const byPrompt = AGSidebarRecent.selectRecentSessions(items, stMap, { limit: 4 });
  assert.equal(byPrompt.sortBy, 'last_user_prompt');
  assert.deepEqual(byPrompt.items.map((x) => x.id), ['a1', 'a2', 'a3', 'a4']);

  // status_priority: concurrent in_progress sessions tie-break by lastUserPromptMs -> createdAtMs (NOT lastActiveMs)
  const byStatus = AGSidebarRecent.selectRecentSessions(items, stMap, { limit: 4, sortBy: 'status_priority' });
  assert.deepEqual(byStatus.items.map((x) => x.id), ['a1', 'a2', 'a3', 'a4']);

  // last_active: explicitly follows lastActiveMs (background steps)
  const byActive = AGSidebarRecent.selectRecentSessions(items, stMap, { limit: 4, sortBy: 'last_active' });
  assert.deepEqual(byActive.items.map((x) => x.id), ['a4', 'a3', 'a2', 'a1']);

  // created_at: tie-break by lastUserPromptMs when createdAtMs equal
  const tiedCreated = [
    { id: 'c1', createdAtMs: base + 5000, lastUserPromptMs: base + 10000, lastActiveMs: base + 99999 },
    { id: 'c2', createdAtMs: base + 5000, lastUserPromptMs: base + 50000, lastActiveMs: base + 1000 }
  ];
  const byCreated = AGSidebarRecent.selectRecentSessions(tiedCreated, {}, { limit: 4, sortBy: 'created_at' });
  assert.deepEqual(byCreated.items.map((x) => x.id), ['c2', 'c1']);

  // Part B: M1 one-time migration in collector settings
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-m1-mig-'));
  try {
    const settingsPath = path.join(tmpDir, 'custom_plan_v1.json');
    // 1. Legacy user with persisted "last_active" and no migration flag -> auto-upgraded once to "last_user_prompt"
    fs.writeFileSync(settingsPath, JSON.stringify({
      version: 1,
      uiPreferences: { sidebarRecentEnabled: true, sidebarRecentSortBy: 'last_active' }
    }, null, 2), 'utf8');
    const upgraded = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(upgraded.sidebarRecentSortBy, 'last_user_prompt', 'Legacy default last_active must migrate once to last_user_prompt');
    assert.equal(upgraded.sidebarRecentSortByV2Migrated, true);
    const persistedAfterMig = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(persistedAfterMig.uiPreferences.sidebarRecentSortBy, 'last_user_prompt');
    assert.equal(persistedAfterMig.uiPreferences.sidebarRecentSortByV2Migrated, true);

    // 2. If user manually switches back to "last_active" later, it MUST be permanently respected!
    collector.savePluginSettings({ sidebarRecentSortBy: 'last_active' }, { stateDir: tmpDir });
    const afterManualBack = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(afterManualBack.sidebarRecentSortBy, 'last_active', 'Manual switch back to last_active must be respected permanently');
    assert.equal(afterManualBack.sidebarRecentSortByV2Migrated, true);

    // 3. Legacy user with "created_at" or "status_priority" -> preserved verbatim without override
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-recent-m1-preserve-'));
    try {
      fs.writeFileSync(path.join(tmpDir2, 'custom_plan_v1.json'), JSON.stringify({
        version: 1,
        uiPreferences: { sidebarRecentSortBy: 'created_at' }
      }, null, 2), 'utf8');
      const preserved = collector.getPluginSettings({ stateDir: tmpDir2 });
      assert.equal(preserved.sidebarRecentSortBy, 'created_at', 'Existing created_at preference must be preserved');
    } finally {
      fs.rmSync(tmpDir2, { recursive: true, force: true });
    }

    // Part C: SQLite conversation_summaries.db last_user_input_time parsing + Go zero-time guard + legacy schema fallback
    const { DatabaseSync } = require('node:sqlite');
    const dbNewPath = path.join(tmpDir, 'conversation_summaries.db');
    const dbNew = new DatabaseSync(dbNewPath);
    dbNew.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT,
        preview TEXT,
        workspace_uris TEXT,
        project_id TEXT,
        step_count INTEGER,
        status TEXT,
        killed NUMERIC,
        last_modified_time DATETIME,
        last_user_input_time DATETIME
      );
    `);
    dbNew.prepare(`
      INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('sess-real', 'Real Prompt', 'preview', '["file:///D:/proj"]', 'p1', 12, 'IDLE', 0, '2026-12-03 05:19:25.3362834+00:00', '2026-12-03 04:10:00.1234567+00:00');
    dbNew.prepare(`
      INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('sess-zero', 'Go Zero Time', 'preview', '["file:///D:/proj"]', 'p1', 5, 'IDLE', 0, '2026-12-03 05:19:25+00:00', '0001-01-01 00:00:00+00:00');
    dbNew.close();

    const idxNew = collector.loadConversationSummariesIndex([], { summariesDbPath: dbNewPath });
    const rowReal = idxNew.get('sess-real');
    const rowZero = idxNew.get('sess-zero');
    assert.ok(rowReal && rowReal.lastUserPromptMs > Date.parse('2026-12-03T04:00:00Z'), 'Must parse 7-digit Go SQLite datetime for last_user_input_time');
    assert.ok(rowReal.lastModifiedMs > rowReal.lastUserPromptMs);
    assert.equal(rowZero.lastUserPromptMs, 0, 'Go zero-time 0001-01-01 must parse to 0, never negative/truthy');

    // Legacy table without last_user_input_time column must still load cleanly
    const dbLegacyPath = path.join(tmpDir, 'legacy_summaries.db');
    const dbLegacy = new DatabaseSync(dbLegacyPath);
    dbLegacy.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT,
        preview TEXT,
        workspace_uris TEXT,
        project_id TEXT,
        step_count INTEGER,
        status TEXT,
        killed NUMERIC
      );
    `);
    dbLegacy.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('sess-old', 'Old Row', 'prev', '', '', 3, 'IDLE', 0);
    dbLegacy.close();
    const idxLegacy = collector.loadConversationSummariesIndex([], { summariesDbPath: dbLegacyPath });
    assert.equal(idxLegacy.get('sess-old')?.title, 'Old Row');
    assert.equal(idxLegacy.get('sess-old')?.lastUserPromptMs, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('18. Smart Order-Frozen, Data-Live anti-jump freeze + in-place DOM row patching (hover/cooldown/focus/archive/storage-badge)', async () => {
  const { doc, win } = createMiniDom();
  const storage = createMemoryStorage();
  const base = Date.now() - 600000;

  const listWrap = doc.createElement('div');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'pinned-section-header');
  listEl.appendChild(pinnedHdr);
  listWrap.appendChild(listEl);
  doc.body.appendChild(listWrap);

  const summaries = {
    's-1': { summary: 'First', lastUserInputTime: base + 300000, lastModifiedTime: base + 300000, createdTime: base + 10000 },
    's-2': { summary: 'Second', lastUserInputTime: base + 200000, lastModifiedTime: base + 200000, createdTime: base + 20000 },
    's-3': { summary: 'Third', lastUserInputTime: base + 100000, lastModifiedTime: base + 100000, createdTime: base + 30000 },
    's-4': { summary: 'Fourth', lastUserInputTime: base + 50000, lastModifiedTime: base + 50000, createdTime: base + 40000 }
  };
  let reduxListeners = [];
  const fakeStore = {
    getState: () => ({ trajectorySummaries: { summaries } }),
    subscribe: (fn) => { reduxListeners.push(fn); return () => { reduxListeners = reduxListeners.filter((f) => f !== fn); }; }
  };
  const fiberKey = '__reactFiber$freezeTest';
  listEl[fiberKey] = {
    memoizedProps: {
      groups: [{ id: 'g1', label: 'Workspace', conversationIds: ['s-1', 's-2', 's-3', 's-4'] }],
      store: fakeStore
    },
    return: null
  };

  let navigatedIds = [];
  let preRouteRowAttrsOnClick = null;
  let navBehavior = 'sync';
  win.location.pathname = '/c/s-1';
  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: doc,
    window: win,
    storage,
    enabled: true,
    limit: 3,
    sortBy: 'last_active',
    orderFreezeLeaveGraceMs: 60,
    orderFreezeBlurGraceMs: 60,
    orderFreezeClickCooldownMs: 120,
    optimisticSelectGraceMs: 60,
    onNavigateSession: (sid) => {
      const secNow = doc.querySelector('[data-testid="ag-sidebar-recent-section"]');
      if (secNow) {
        preRouteRowAttrsOnClick = Array.from(secNow.querySelectorAll('[data-ag-recent-row="true"]')).map((r) => ({
          id: r.getAttribute('data-cascade-id'),
          className: r.className,
          dataSelected: r.getAttribute('data-selected'),
          ariaCurrent: r.getAttribute('aria-current')
        }));
      }
      navigatedIds.push(sid);
      if (navBehavior === 'reject') return false;
      if (navBehavior === 'cancel_async') return true;
      win.history.pushState({}, '', `/c/${sid}`);
      return true;
    }
  });
  ctrl.start();

  const secEl = ctrl.getSectionEl();
  assert.ok(secEl);
  const initialRows = Array.from(secEl.querySelectorAll('[data-ag-recent-row="true"]'));
  assert.deepEqual(initialRows.map((r) => r.getAttribute('data-cascade-id')), ['s-1', 's-2', 's-3']);
  assert.equal(initialRows[0].getAttribute('data-selected'), 'true', 'Initial active route s-1 must be selected');
  assert.equal(initialRows[2].getAttribute('data-selected'), 'false', 'Inactive row s-3 must not be selected initially');

  // Inject a storage badge onto row 3 (simulating session-storage-ui.js) to prove in-place patching preserves it
  const row3Before = initialRows[2];
  const storageBadge = doc.createElement('span');
  storageBadge.setAttribute('data-ag-session-storage-badge', 'true');
  storageBadge.textContent = '1.2 MB';
  row3Before.querySelector('[data-testid="ag-sbr-row-status"]').appendChild(storageBadge);

  // 1. Hover section -> background update makes s-3 newest in last_active -> order MUST stay frozen, dirty dot appears, metadata updates in-place!
  secEl.dispatchEvent({ type: 'mouseenter' });
  summaries['s-3'].lastModifiedTime = base + 550000;
  summaries['s-3'].summary = 'Third (Live Updated)';
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  const frozenRes = ctrl.syncAll();
  assert.equal(frozenRes.orderFrozen, true);
  assert.equal(frozenRes.pendingOrderDirty, true);
  assert.equal(frozenRes.patchedInPlace, true, 'Same-order live update must use in-place DOM patching');
  assert.deepEqual(frozenRes.ids, ['s-1', 's-2', 's-3'], 'Order must stay frozen while hovering');
  const rowsDuringHover = Array.from(secEl.querySelectorAll('[data-ag-recent-row="true"]'));
  assert.strictEqual(rowsDuringHover[2], row3Before, 'Row DOM node identity must be preserved during in-place patch');
  assert.equal(row3Before.querySelector('[data-testid="conversation-title"]').textContent, 'Third (Live Updated)', 'Live title must update in-place while frozen');
  assert.ok(row3Before.querySelector('span[data-ag-session-storage-badge="true"]'), 'Injected storage badge must be preserved during in-place patch');
  const dirtyDot = secEl.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]');
  assert.equal(dirtyDot.hidden, false, 'Dirty indicator dot must be visible when order changed while frozen');

  // 2. Click row 3 while hovering -> immediately selects row 3 in-place (matching patchRowElementInPlace), arms click cooldown, does NOT jump!
  row3Before.dispatchEvent({ type: 'click', target: row3Before, stopPropagation() {} });
  assert.deepEqual(navigatedIds, ['s-3']);
  assert.deepEqual(preRouteRowAttrsOnClick, [
    { id: 's-1', className: 'ag-sbr-row', dataSelected: 'false', ariaCurrent: null },
    { id: 's-2', className: 'ag-sbr-row', dataSelected: 'false', ariaCurrent: null },
    { id: 's-3', className: 'ag-sbr-row', dataSelected: 'true', ariaCurrent: null }
  ], 'triggerActivate must synchronously update selection attributes identically before route sync');
  assert.equal(initialRows[0].getAttribute('data-selected'), 'false');
  assert.equal(row3Before.getAttribute('data-selected'), 'true');
  assert.equal(ctrl.getState().clickCooldownActive, true);
  assert.deepEqual(ctrl.getState().renderedIds, ['s-1', 's-2', 's-3']);
  // Sync after route pushState and verify patchRowElementInPlace produces identical selection attributes/classes
  ctrl.syncAll();
  const postRouteRowAttrs = Array.from(secEl.querySelectorAll('[data-ag-recent-row="true"]')).map((r) => ({
    id: r.getAttribute('data-cascade-id'),
    className: r.className,
    dataSelected: r.getAttribute('data-selected'),
    ariaCurrent: r.getAttribute('aria-current')
  }));
  assert.deepEqual(postRouteRowAttrs, preRouteRowAttrsOnClick, 'patchRowElementInPlace after route sync must match triggerActivate selection state identically');

  // 2b. Failed/rejected navigation (onNavigateSession returns false and no fallback router/history) -> rolls back data-selected synchronously
  navBehavior = 'reject';
  const savedPushState = win.history.pushState;
  win.history.pushState = () => { throw new Error('blocked'); };
  initialRows[1].dispatchEvent({ type: 'click', target: initialRows[1], stopPropagation() {} });
  assert.equal(initialRows[1].getAttribute('data-selected'), 'false', 'Rejected navigation must roll back optimistic data-selected immediately');
  assert.equal(row3Before.getAttribute('data-selected'), 'true', 'Active route s-3 must remain highlighted after failed navigation');
  win.history.pushState = savedPushState;

  // 2c. Async navigation that gets canceled (returns true without changing route) -> holds briefly without flicker during syncAll, then rolls back cleanly
  navBehavior = 'cancel_async';
  initialRows[0].dispatchEvent({ type: 'click', target: initialRows[0], stopPropagation() {} });
  assert.equal(initialRows[0].getAttribute('data-selected'), 'true', 'Optimistic highlight must appear immediately on async navigation click');
  assert.equal(row3Before.getAttribute('data-selected'), 'false');
  ctrl.syncAll();
  assert.equal(initialRows[0].getAttribute('data-selected'), 'true', 'Intermediate syncAll during async grace window must not flicker highlight back');
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(initialRows[0].getAttribute('data-selected'), 'false', 'Canceled async navigation must roll back stale optimistic highlight after grace window');
  assert.equal(row3Before.getAttribute('data-selected'), 'true', 'Real active route s-3 highlight must be restored after canceled async navigation');
  navBehavior = 'sync';

  // 3. Mouse leaves -> during 60ms leave grace + 120ms click cooldown, STILL frozen!
  secEl.dispatchEvent({ type: 'mouseleave' });
  assert.deepEqual(ctrl.getState().renderedIds, ['s-1', 's-2', 's-3']);
  await new Promise((r) => setTimeout(r, 190));
  assert.deepEqual(ctrl.getState().renderedIds, ['s-3', 's-1', 's-2'], 'After hover grace + click cooldown expire, pending order must flush cleanly');
  assert.equal(ctrl.getState().pendingOrderDirty, false);
  assert.equal(secEl.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden, true);

  // 4. Archive row while frozen (focusin lock) -> removes ghost row immediately while keeping remaining rows stable
  secEl.dispatchEvent({ type: 'focusin' });
  summaries['s-2'].lastModifiedTime = base + 590000;
  AGSidebarStatus.invalidateHostSidebarContextCache(doc);
  ctrl.syncAll();
  assert.deepEqual(ctrl.getState().renderedIds, ['s-3', 's-1', 's-2'], 'Focusin lock must freeze order');
  ctrl.markSessionArchivedOrDeleted('s-1');
  assert.deepEqual(ctrl.getState().renderedIds, ['s-3', 's-2', 's-4'], 'Archiving while frozen must remove ghost s-1 immediately while keeping s-3 before s-2 and backfilling s-4 at bottom');

  // 5. Explicit sortBy switch breaks freeze immediately even while focused!
  ctrl.setConfig({ sortBy: 'last_user_prompt' });
  assert.deepEqual(ctrl.getState().renderedIds, ['s-2', 's-3', 's-4'], 'Explicit sortBy switch must immediately break freeze and apply last_user_prompt order');
  assert.equal(ctrl.getState().pendingOrderDirty, false);

  // 6. In last_user_prompt mode, Redux lastUserInputTime mutation updates digest and moves ONLY the newly prompted session to top
  secEl.dispatchEvent({ type: 'focusout', relatedTarget: null });
  await new Promise((r) => setTimeout(r, 90));
  summaries['s-4'].lastUserInputTime = base + 595000;
  for (const fn of reduxListeners) fn();
  await new Promise((r) => setTimeout(r, 180));
  assert.deepEqual(ctrl.getState().renderedIds, ['s-4', 's-2', 's-3'], 'New lastUserInputTime via Redux must promote s-4 to top');

  ctrl.dispose();
});

test('19. Real Chromium E2E: anti-jump click row 3 stays stable, in-place DOM patching preserves node/hover/focus, dirty dot flushes after leave grace, and 4 sort modes in submenu', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge binary available for E2E test');
    return;
  }

  const rendererFiles = [
    path.join(__dirname, '..', 'src', 'renderer', 'status-pill.js'),
    path.join(__dirname, '..', 'src', 'renderer', 'sidebar-status.js'),
    path.join(__dirname, '..', 'src', 'renderer', 'sidebar-recent.js')
  ];
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;background:#111215;color:#e4e4e7;font:14px/1.4 system-ui;}
  #sidebar{width:260px;height:640px;display:flex;flex-direction:column;border-right:1px solid rgba(255,255,255,0.1);}
  #list-host{flex:1;min-height:0;display:flex;flex-direction:column;}
  #conv-list{flex:1;min-height:0;overflow:auto;}
</style></head>
<body>
  <div id="sidebar">
    <div id="list-host">
      <div id="conv-list" data-testid="conversation-list-sidebar">
        <div data-testid="pinned-section-header">Pinned</div>
      </div>
    </div>
  </div>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/sidebar-recent.js"></script>
</body></html>`;

  const server = http.createServer((req, res) => {
    const reqPath = String(req.url || '/').split('?')[0];
    if (reqPath === '/status-pill.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererFiles[0], 'utf8'));
    } else if (reqPath === '/sidebar-status.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererFiles[1], 'utf8'));
    } else if (reqPath === '/sidebar-recent.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererFiles[2], 'utf8'));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sbr-antijump-e2e-'));
  let proc = null;
  let ws = null;
  try {
    proc = spawn(browserPath, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
      '--window-size=1280,720', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0',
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
      const timer = setInterval(() => { if (Date.now() > deadline) { done(); reject(new Error('DevTools timeout')); } }, 100);
      const done = () => { clearInterval(timer); proc.stderr?.off('data', onData); proc.off('exit', onExit); };
      proc.stderr?.on('data', onData);
      proc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let s = ''; r.on('data', (d) => { s += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      target = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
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
    await waitForPageGlobals(send, ['AGStatusPill', 'AGSidebarStatus', 'AGSidebarRecent']);

    const res = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
        const convList = document.getElementById('conv-list');
        const base = Date.now() - 3600000;
        const summaries = {
          'row-1': { summary: 'Task One', lastUserInputTime: base + 300000, lastModifiedTime: base + 300000, createdTime: base + 10000 },
          'row-2': { summary: 'Task Two', lastUserInputTime: base + 200000, lastModifiedTime: base + 200000, createdTime: base + 20000 },
          'row-3': { summary: 'Task Three', lastUserInputTime: base + 100000, lastModifiedTime: base + 100000, createdTime: base + 30000 }
        };
        const listeners = [];
        const store = {
          getState: () => ({ trajectorySummaries: { summaries } }),
          subscribe: (fn) => { listeners.push(fn); return () => {}; }
        };
        convList.__reactFiber$e2e = {
          memoizedProps: {
            groups: [{ id: 'g1', label: 'Project', conversationIds: ['row-1', 'row-2', 'row-3'] }],
            store
          },
          return: null
        };

        const ctrl = window.AGSidebarRecent.createSidebarRecentController({
          document,
          window,
          storage: localStorage,
          enabled: true,
          limit: 5,
          sortBy: 'last_user_prompt',
          lang: 'zh-CN',
          theme: 'dark',
          orderFreezeLeaveGraceMs: 120,
          orderFreezeBlurGraceMs: 120,
          orderFreezeClickCooldownMs: 250,
          onNavigateSession: (sid) => {
            history.pushState({}, '', '/c/' + sid);
            return true;
          }
        });
        ctrl.start();
        await waitMs(40);

        const sec = ctrl.getSectionEl();
        const getOrder = () => Array.from(sec.querySelectorAll('[data-ag-recent-row="true"]')).map(r => r.getAttribute('data-cascade-id'));
        const orderInit = getOrder();
        const row3El = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="row-3"]');

        // Hover + click row 3 while host bumps row-3 lastModifiedTime (simulating click-induced background update)
        sec.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        row3El.focus();
        row3El.click();
        summaries['row-3'].lastModifiedTime = Date.now();
        summaries['row-3'].summary = 'Task Three (Synced)';
        listeners.forEach(fn => fn());
        await waitMs(180);

        const orderAfterClickInPromptMode = getOrder();
        const row3SameRef = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="row-3"]') === row3El;
        const row3Selected = row3El.getAttribute('data-selected') === 'true';
        const focusKept = document.activeElement === row3El;
        const row3TitleLive = row3El.querySelector('[data-testid="conversation-title"]').textContent;

        // Open submenu via contextmenu on header and verify all 4 sort options render with zh-CN labels
        const headerEl = sec.querySelector('[data-testid="ag-sidebar-recent-header"]');
        headerEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        await waitMs(40);
        const subEl = ctrl.getSubmenuEl();
        const sortBtns = Array.from(subEl.querySelectorAll('[data-testid^="ag-sbr-sub-sort-"]')).map(b => ({
          id: b.getAttribute('data-testid'),
          checked: b.getAttribute('aria-checked'),
          text: b.textContent
        }));

        // Switch to last_active via submenu button -> breaks freeze immediately and promotes row-3
        subEl.querySelector('[data-testid="ag-sbr-sub-sort-last_active"]').click();
        await waitMs(40);
        const orderAfterSwitchToLastActive = getOrder();

        // Close submenu, hover section, trigger background update making row-2 newest -> stays frozen + shows dirty dot
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await waitMs(30);
        sec.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        summaries['row-2'].lastModifiedTime = Date.now() + 5000;
        window.AGSidebarStatus.invalidateHostSidebarContextCache(document);
        ctrl.syncAll();
        const orderFrozenInLastActive = getOrder();
        const dirtyDotVisible = !sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;

        // Leave section while keyboard focus is still on restored header button -> stays frozen (keyboard focus lock!),
        // then blur focus outside section + wait past leaveGrace & blurGrace -> order flushes cleanly and dot hides
        sec.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
        await waitMs(180);
        const orderStillFrozenWhileFocused = getOrder();
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        await waitMs(180);
        const orderAfterFlush = getOrder();
        const dirtyDotHiddenAfterFlush = sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;

        // Test row kebab menu lock release (data-menu-open removed -> flushes immediately without needing hover/click!)
        const row2El = sec.querySelector('[data-ag-recent-row="true"][data-cascade-id="row-2"]');
        row2El.setAttribute('data-menu-open', 'true');
        await waitMs(20);
        summaries['row-1'].lastModifiedTime = Date.now() + 9000;
        window.AGSidebarStatus.invalidateHostSidebarContextCache(document);
        ctrl.syncAll();
        const orderFrozenByRowMenu = getOrder();
        const dirtyDotDuringRowMenu = !sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;
        row2El.removeAttribute('data-menu-open');
        await waitMs(50);
        const orderAfterRowMenuClose = getOrder();
        const dirtyDotHiddenAfterRowMenuClose = sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;

        // Test batch selection mode lock release (data-ag-batch-mode removed -> flushes immediately!)
        sec.setAttribute('data-ag-batch-mode', 'true');
        await waitMs(20);
        summaries['row-3'].lastModifiedTime = Date.now() + 15000;
        window.AGSidebarStatus.invalidateHostSidebarContextCache(document);
        ctrl.syncAll();
        const orderFrozenByBatchMode = getOrder();
        const dirtyDotDuringBatchMode = !sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;
        sec.removeAttribute('data-ag-batch-mode');
        await waitMs(50);
        const orderAfterBatchModeExit = getOrder();
        const dirtyDotHiddenAfterBatchModeExit = sec.querySelector('[data-testid="ag-sidebar-recent-order-dirty"]').hidden;

        // Test pinned-spacer height lock updates when collapsing/expanding under canPatchInPlace (same IDs!)
        const spacerHost = document.createElement('div');
        spacerHost.setAttribute('data-index', '3');
        spacerHost.__reactFiber$mock = { key: 'spacer-section-pinned', memoizedProps: { item: { key: 'spacer-section-pinned', type: 'spacer' } }, return: null };
        const spacerInner = document.createElement('div');
        spacerInner.style.height = '12px';
        spacerHost.appendChild(spacerInner);
        convList.appendChild(spacerHost);
        window.AGSidebarStatus.invalidateHostSidebarContextCache(document);
        ctrl.refresh();
        await waitMs(40);
        const expandedSpacerH = ctrl.getState().lastMeasuredSpacerHeight;
        ctrl.setConfig({ collapsed: true });
        await waitMs(50);
        const collapsedSpacerH = ctrl.getState().lastMeasuredSpacerHeight;
        ctrl.setConfig({ collapsed: false });
        await waitMs(50);
        const reExpandedSpacerH = ctrl.getState().lastMeasuredSpacerHeight;

        ctrl.dispose();
        return {
          orderInit,
          orderAfterClickInPromptMode,
          row3SameRef,
          row3Selected,
          focusKept,
          row3TitleLive,
          sortBtns,
          orderAfterSwitchToLastActive,
          orderFrozenInLastActive,
          dirtyDotVisible,
          orderStillFrozenWhileFocused,
          orderAfterFlush,
          dirtyDotHiddenAfterFlush,
          orderFrozenByRowMenu,
          dirtyDotDuringRowMenu,
          orderAfterRowMenuClose,
          dirtyDotHiddenAfterRowMenuClose,
          orderFrozenByBatchMode,
          dirtyDotDuringBatchMode,
          orderAfterBatchModeExit,
          dirtyDotHiddenAfterBatchModeExit,
          expandedSpacerH,
          collapsedSpacerH,
          reExpandedSpacerH
        };
      })()`
    });

    assert.equal(res.exceptionDetails, undefined, String(res.exceptionDetails?.exception?.description || ''));
    const v = res.result.value;
    assert.deepEqual(v.orderInit, ['row-1', 'row-2', 'row-3']);
    assert.deepEqual(v.orderAfterClickInPromptMode, ['row-1', 'row-2', 'row-3'], 'Clicking row 3 in last_user_prompt mode must NEVER jump to row 1');
    assert.equal(v.row3SameRef, true, 'In-place DOM patching must preserve exact row DOM node identity');
    assert.equal(v.row3Selected, true, 'Row 3 must immediately reflect data-selected="true"');
    assert.equal(v.focusKept, true, 'Keyboard focus on row 3 must not be dropped during live metadata sync');
    assert.equal(v.row3TitleLive, 'Task Three (Synced)');
    assert.equal(v.sortBtns.length, 4, 'Submenu must expose all 4 sort options');
    assert.equal(v.sortBtns[0].id, 'ag-sbr-sub-sort-last_user_prompt');
    assert.equal(v.sortBtns[0].checked, 'true');
    assert.match(v.sortBtns[0].text, /最近发送/);
    assert.match(v.sortBtns[1].text, /最近更新/);
    assert.deepEqual(v.orderAfterSwitchToLastActive, ['row-3', 'row-1', 'row-2'], 'Switching to last_active must immediately re-sort');
    assert.deepEqual(v.orderFrozenInLastActive, ['row-3', 'row-1', 'row-2'], 'Hovering must freeze order even under last_active');
    assert.equal(v.dirtyDotVisible, true, 'Subtle dirty dot must appear while order is frozen and stale');
    assert.deepEqual(v.orderStillFrozenWhileFocused, ['row-3', 'row-1', 'row-2'], 'Keyboard focus remaining inside section must keep order frozen even after mouse leaves');
    assert.deepEqual(v.orderAfterFlush, ['row-2', 'row-3', 'row-1'], 'Blurring focus and leaving section must flush pending reorder cleanly');
    assert.equal(v.dirtyDotHiddenAfterFlush, true, 'Dirty dot must hide after pending reorder flushes');
    assert.deepEqual(v.orderFrozenByRowMenu, ['row-2', 'row-3', 'row-1'], 'Open row menu (data-menu-open) must freeze order');
    assert.equal(v.dirtyDotDuringRowMenu, true, 'Dirty dot must show while row menu holds freeze');
    assert.deepEqual(v.orderAfterRowMenuClose, ['row-1', 'row-2', 'row-3'], 'Closing row menu (removing data-menu-open) must immediately flush pending reorder');
    assert.equal(v.dirtyDotHiddenAfterRowMenuClose, true, 'Dirty dot must hide immediately after row menu closes');
    assert.deepEqual(v.orderFrozenByBatchMode, ['row-1', 'row-2', 'row-3'], 'Batch mode (data-ag-batch-mode) must freeze order');
    assert.equal(v.dirtyDotDuringBatchMode, true, 'Dirty dot must show while batch mode holds freeze');
    assert.deepEqual(v.orderAfterBatchModeExit, ['row-3', 'row-1', 'row-2'], 'Exiting batch mode must immediately flush pending reorder');
    assert.equal(v.dirtyDotHiddenAfterBatchModeExit, true, 'Dirty dot must hide immediately after exiting batch mode');
    assert.ok(v.expandedSpacerH > 100 && v.collapsedSpacerH > 24 && v.collapsedSpacerH < v.expandedSpacerH - 60, `Collapsing under canPatchInPlace must shrink pinned-spacer height lock (expanded=${v.expandedSpacerH}, collapsed=${v.collapsedSpacerH})`);
    assert.ok(Math.abs(v.reExpandedSpacerH - v.expandedSpacerH) <= 4, `Re-expanding under canPatchInPlace must restore pinned-spacer height lock (expanded=${v.expandedSpacerH}, reExpanded=${v.reExpandedSpacerH})`);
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
