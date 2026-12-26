'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const decorMod = require('../lib/meter-sidebar-decorations.js');
const storageStatsMod = require('../lib/meter-session-storage-stats.js');
const batchMod = require('../lib/meter-session-batch.js');
const AGSidebarStatus = require('../src/renderer/sidebar-status.js');
const AGSidebarRecent = require('../src/renderer/sidebar-recent.js');
const AGSessionStorageUi = require('../src/renderer/session-storage-ui.js');

globalThis.AGSidebarStatus = AGSidebarStatus;
globalThis.AGSidebarRecent = AGSidebarRecent;
globalThis.__AGSessionStorageUi = AGSessionStorageUi;

function makeTmpDir(t, prefix = 'acv-decor-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function makeSamplePrSpec(label = 'Open PR #579', stroke = '#22c55e') {
  return {
    attrs: { title: label, 'aria-label': label },
    children: [
      {
        kind: 'svg',
        tag: 'svg',
        attrs: { viewBox: '0 0 16 16', width: '14', height: '14', fill: 'none', stroke },
        children: [
          { kind: 'svg', tag: 'circle', attrs: { cx: '4', cy: '4', r: '2' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M4 6v6M12 4v8' }, children: [] }
        ]
      }
    ]
  };
}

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
      this._rect = { top: 0, left: 0, width: 220, height: 32, bottom: 32, right: 220 };
      this.scrollTop = 0;
      this.scrollHeight = 400;
      this.clientHeight = 300;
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
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
    }

    get parentNode() { return this.parentElement; }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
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
      // Minimal span child support for button labels built via innerHTML = `${svg}<span></span>`
      if (this._innerHTML.includes('<span></span>')) {
        const sp = this.ownerDocument.createElement('span');
        this.appendChild(sp);
      }
    }

    getBoundingClientRect() {
      return { ...this._rect };
    }
    scrollTo(opts) {
      if (opts && typeof opts === 'object' && Number.isFinite(Number(opts.top))) {
        this.scrollTop = Number(opts.top);
      } else if (typeof opts === 'number') {
        this.scrollTop = opts;
      }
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
    removeChild(child) {
      if (!child) return child;
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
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
    addEventListener(type, fn) {
      let map = listenersByTarget.get(this);
      if (!map) { map = new Map(); listenersByTarget.set(this, map); }
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      listenersByTarget.get(this)?.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const e = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
      e.target = e.target || this;
      e.preventDefault = e.preventDefault || (() => { });
      e.stopPropagation = e.stopPropagation || (() => { });
      const set = listenersByTarget.get(this)?.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) fn(e);
      }
      return true;
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() { this.ownerDocument.activeElement = this; }
    matches(selector) {
      return matchesSelector(this, selector);
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.nodeType === 1) {
            if (matchesSelector(ch, selector)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchesSimple(el, part) {
    if (!el || el.nodeType !== 1) return false;
    let rem = part.trim();
    if (!rem) return false;
    const tagMatch = rem.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rem = rem.slice(tagMatch[1].length);
    }
    while (rem.length > 0) {
      if (rem[0] === '#') {
        const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rem = rem.slice(m[0].length);
      } else if (rem[0] === '.') {
        const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rem = rem.slice(m[0].length);
      } else if (rem[0] === '[') {
        const end = rem.indexOf(']');
        if (end < 0) return false;
        const inner = rem.slice(1, end);
        rem = rem.slice(end + 1);
        const eqIdx = inner.indexOf('=');
        if (eqIdx < 0) {
          if (!el.hasAttribute(inner.trim())) return false;
        } else {
          let attrName = inner.slice(0, eqIdx).trim();
          let mode = '=';
          if (attrName.endsWith('^')) { mode = '^='; attrName = attrName.slice(0, -1).trim(); }
          else if (attrName.endsWith('*')) { mode = '*='; attrName = attrName.slice(0, -1).trim(); }
          const want = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
          const actual = el.getAttribute(attrName);
          if (actual === null) return false;
          if (mode === '=' && actual !== want) return false;
          if (mode === '^=' && !actual.startsWith(want)) return false;
          if (mode === '*=' && !actual.includes(want)) return false;
        }
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const grp of groups) {
      const tokens = grp.split(/\s+/).filter(Boolean);
      if (tokens.length === 0) continue;
      if (!matchesSimple(el, tokens[tokens.length - 1])) continue;
      if (tokens.length === 1) return true;
      let cur = el.parentElement;
      let ti = tokens.length - 2;
      while (cur && ti >= 0) {
        if (matchesSimple(cur, tokens[ti])) ti -= 1;
        cur = cur.parentElement;
      }
      if (ti < 0) return true;
    }
    return false;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return new MiniElement(tag, doc); },
    createElementNS(_ns, tag) { return new MiniElement(tag, doc); },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text ?? ''), parentElement: null, remove() {} };
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) { doc.documentElement.addEventListener(type, fn); },
    removeEventListener(type, fn) { doc.documentElement.removeEventListener(type, fn); }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const winListeners = new Map();
  const win = {
    document: doc,
    location: { pathname: '/', search: '' },
    innerHeight: 800,
    innerWidth: 1200,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
      return true;
    },
    getComputedStyle: () => ({ overflowY: 'auto', opacity: '1', transform: 'none' }),
    matchMedia: () => ({ matches: false })
  };
  doc.defaultView = win;
  return { doc, win };
}

function buildSidebarHostDom({ doc, summaries, mountedRows = [], githubQueries = {}, authUser = null, pinnedRect = null }) {
  const hostWrap = doc.createElement('div');
  hostWrap.id = 'sidebar-host-wrap';
  const sidebarList = doc.createElement('div');
  sidebarList.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebarList._rect = { top: 40, left: 0, width: 260, height: 600, bottom: 640, right: 260 };

  const storeState = {
    trajectorySummaries: { summaries },
    githubApi: { queries: githubQueries },
    ...(authUser ? { auth: { user: authUser } } : {})
  };
  const reduxStore = {
    getState: () => storeState,
    subscribe: () => () => { },
    dispatch: () => { }
  };
  sidebarList.__reactFiber$test = {
    memoizedProps: { store: reduxStore },
    return: null
  };

  const virtualInner = doc.createElement('div');
  // Pinned header wrapped inside data-index="0"
  const pinnedWrap = doc.createElement('div');
  pinnedWrap.setAttribute('data-index', '0');
  pinnedWrap._rect = pinnedRect?.wrap || { top: 40, left: 0, width: 260, height: 36, bottom: 76, right: 260 };
  const pinnedHdr = doc.createElement('div');
  pinnedHdr.setAttribute('data-testid', 'pinned-section-header');
  pinnedHdr._rect = pinnedRect?.header || { top: 44, left: 0, width: 260, height: 28, bottom: 72, right: 260 };
  pinnedHdr.textContent = 'Pinned';
  pinnedWrap.appendChild(pinnedHdr);
  virtualInner.appendChild(pinnedWrap);

  const spacerEl = doc.createElement('div');
  spacerEl.setAttribute('data-index', '1');
  spacerEl.setAttribute('data-testid', 'spacer-section-pinned');
  spacerEl._rect = { top: 80, left: 0, width: 260, height: 120, bottom: 200, right: 260 };
  virtualInner.appendChild(spacerEl);

  const mainWrap = doc.createElement('div');
  mainWrap.setAttribute('data-index', '2');
  const mainHdr = doc.createElement('div');
  mainHdr.setAttribute('data-testid', 'main-section-header');
  mainHdr.textContent = 'Projects';
  mainWrap.appendChild(mainHdr);
  virtualInner.appendChild(mainWrap);

  mountedRows.forEach((r, idx) => {
    const itemWrap = doc.createElement('div');
    itemWrap.setAttribute('data-index', String(3 + idx));
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', r.id);
    if (r.pinned) row.setAttribute('data-pinned', 'true');
    const titleEl = doc.createElement('span');
    titleEl.setAttribute('data-testid', 'conversation-title');
    titleEl.textContent = r.title || r.id;
    row.appendChild(titleEl);
    if (r.withPrIcon) {
      const stack = doc.createElement('div');
      stack.setAttribute('data-testid', 'status-icon-stack');
      stack.setAttribute('title', r.prLabel || 'Open PR #579');
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      const p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', r.svgPath || 'M4 6v6M12 4v8');
      p.setAttribute('stroke', r.prColor || '#22c55e');
      svg.appendChild(p);
      stack.appendChild(svg);
      row.appendChild(stack);
    }
    itemWrap.appendChild(row);
    virtualInner.appendChild(itemWrap);
  });

  sidebarList.appendChild(virtualInner);
  hostWrap.appendChild(sidebarList);
  doc.body.appendChild(hostWrap);
  return { hostWrap, sidebarList, virtualInner, spacerEl, storeState, reduxStore };
}

test('1. Core fix: PR badges persist to disk and render immediately after simulated restart without scrolling virtualized native rows', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'state');
  const appDataDir = path.join(tmpDir, 'appdata');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });

  const cidA = '11111111-1111-4111-8111-111111111111';
  const cidB = '22222222-2222-4222-8222-222222222222';
  const now = Date.now();
  const baseSummaries = {
    [cidA]: {
      summary: 'PR #579 Sidebar Recent Fix',
      lastUserInputTime: now - 1000,
      lastModifiedTime: now - 1000,
      workspaceUri: 'file:///d:/workspace/antigravity-context-viewer',
      codeReviewIds: ['https://github.com/elvisc06/antigravity-context-viewer/pull/579']
    },
    [cidB]: {
      summary: 'PR #580 Merged Feature',
      lastUserInputTime: now - 2000,
      lastModifiedTime: now - 2000,
      workspaceUri: 'file:///d:/workspace/antigravity-context-viewer',
      codeReviewIds: ['https://github.com/elvisc06/antigravity-context-viewer/pull/580']
    }
  };

  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: `${stateDir}|${appDataDir}`,
    backendAccountScopeKey: 'acct_alice'
  });

  // Session 1: native rows are mounted with PR icons -> captured & persisted to disk
  const dom1 = createMiniDom();
  buildSidebarHostDom({
    doc: dom1.doc,
    summaries: baseSummaries,
    mountedRows: [
      { id: cidA, title: 'PR #579 Sidebar Recent Fix', withPrIcon: true, prLabel: 'Open PR #579', prColor: '#22c55e' },
      { id: cidB, title: 'PR #580 Merged Feature', withPrIcon: true, prLabel: 'Merged PR #580', prColor: '#a855f7' }
    ]
  });
  const ctrl1 = AGSidebarRecent.createSidebarRecentController({
    document: dom1.doc,
    window: dom1.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_alice',
    decorPersistDebounceMs: 0
  });
  ctrl1.start();
  await ctrl1.flushDecorationsPersistNow();

  const diskPath = path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME);
  assert.equal(fs.existsSync(diskPath), true, 'sidebar_decorations_v1.json must be written to disk');
  const rawDiskText = fs.readFileSync(diskPath, 'utf8');
  // Security check: no raw workspace path, no raw PR URL, no raw email/account string leaked in clear text
  assert.equal(rawDiskText.includes('antigravity-context-viewer'), false, 'Disk file must not leak raw workspace paths or PR repo URLs');
  assert.equal(rawDiskText.includes('acct_alice'), false, 'Disk file must hash scopeKey rather than store raw account token');
  ctrl1.dispose();

  // Session 2: simulated Antigravity restart — native rows for cidA & cidB are virtualized off-screen (mountedRows = [])
  const dom2 = createMiniDom();
  buildSidebarHostDom({
    doc: dom2.doc,
    summaries: baseSummaries,
    mountedRows: []
  });
  const ctrl2 = AGSidebarRecent.createSidebarRecentController({
    document: dom2.doc,
    window: dom2.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_alice',
    decorPersistDebounceMs: 0
  });
  ctrl2.start();
  await ctrl2.hydrateDecorationsNow();
  ctrl2.syncAll();

  const sec2 = ctrl2.getSectionEl();
  const rowA = sec2.querySelector(`[data-ag-recent-row="true"][data-cascade-id="${cidA}"]`);
  const rowB = sec2.querySelector(`[data-ag-recent-row="true"][data-cascade-id="${cidB}"]`);
  assert.ok(rowA?.querySelector('[data-testid="ag-sbr-decor-mirror"] svg'), 'Session A PR badge must render after restart without scrolling');
  assert.ok(rowB?.querySelector('[data-testid="ag-sbr-decor-mirror"] svg'), 'Session B PR badge must render after restart without scrolling');
  ctrl2.dispose();
});

test('2. Cold-start grace period: newly mounted native rows awaiting githubApi never wipe hydrated badges or clear off-screen rows', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cidA = '33333333-3333-4333-8333-333333333333';
  const cidB = '44444444-4444-4444-8444-444444444444';
  const cidOffscreen = '55555555-5555-4555-8555-555555555555';
  const now = Date.now();

  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: stateDir,
    backendAccountScopeKey: 'acct_grace'
  });

  // Pre-seed persisted PR badges for 3 sessions
  backend({
    action: 'upsertBatch',
    accountScopeKey: 'acct_grace',
    entries: [
      { cascadeId: cidA, spec: makeSamplePrSpec('PR A'), observedAt: now - 5000 },
      { cascadeId: cidB, spec: makeSamplePrSpec('PR B'), observedAt: now - 5000 },
      { cascadeId: cidOffscreen, spec: makeSamplePrSpec('PR Offscreen'), observedAt: now - 5000 }
    ]
  });

  const summaries = {
    [cidA]: { summary: 'A', lastUserInputTime: now - 1000, codeReviewIds: ['https://github.com/org/repo/pull/1'] },
    [cidB]: { summary: 'B', lastUserInputTime: now - 2000, codeReviewIds: ['https://github.com/org/repo/pull/2'] },
    [cidOffscreen]: { summary: 'Off', lastUserInputTime: now - 3000, codeReviewIds: ['https://github.com/org/repo/pull/3'] }
  };

  // On restart, cidA & cidB native rows mount immediately WITHOUT status-icon-stack yet (githubApi still loading); cidOffscreen is NOT mounted
  const dom = createMiniDom();
  const host = buildSidebarHostDom({
    doc: dom.doc,
    summaries,
    mountedRows: [
      { id: cidA, title: 'A', withPrIcon: false },
      { id: cidB, title: 'B', withPrIcon: false }
    ],
    githubQueries: { 'getGitHubPrStatuses(1)': { status: 'pending' } }
  });

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_grace',
    hydratedDecorGraceMs: 40,
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();

  // Even after sync with 2 mounted native rows lacking stackEl while githubApi is pending, ALL 3 hydrated PR badges stay intact!
  const sec = ctrl.getSectionEl();
  assert.ok(sec.querySelector(`[data-cascade-id="${cidA}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'cidA must survive while githubApi pending');
  assert.ok(sec.querySelector(`[data-cascade-id="${cidB}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'cidB must survive while githubApi pending');
  assert.ok(sec.querySelector(`[data-cascade-id="${cidOffscreen}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'offscreen cid must NEVER be wiped');

  // Once githubApi settles (no longer pending) and grace period elapses without icon on cidA/cidB, ONLY mounted empty rows reconcile away; cidOffscreen MUST stay!
  host.storeState.githubApi.queries = { 'getGitHubPrStatuses(1)': { status: 'fulfilled' } };
  ctrl.syncAll(); // starts grace clock
  assert.ok(sec.querySelector(`[data-cascade-id="${cidA}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'cidA stays during grace window');

  await new Promise((r) => setTimeout(r, 65));
  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();

  assert.equal(sec.querySelector(`[data-cascade-id="${cidA}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Mounted row A without icon removed after grace period');
  assert.equal(sec.querySelector(`[data-cascade-id="${cidB}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Mounted row B without icon removed after grace period');
  assert.ok(sec.querySelector(`[data-cascade-id="${cidOffscreen}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Off-screen session MUST remain intact even when 2 mounted hydrated rows reconciled away');
  ctrl.dispose();
});

test('3. Data Security: XSS/prototype/CSS/transform sanitization, sensitive text redaction, oversized file block, symlink guard & response path stripping', (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  // 3a. Adversarial XSS & prototype pollution payload
  const maliciousSpec = {
    attrs: {
      title: 'ghp_1234567890abcdef1234567890abcdef',
      'aria-label': 'Open PR #99',
      onclick: 'alert(1)',
      style: 'color: #22c55e; background: url(https://evil.test/x.svg); behavior: url(evil.htc)',
      __proto__: { polluted: true }
    },
    children: [
      { kind: 'html', tag: 'script', attrs: {}, children: [{ kind: 'text', text: 'alert(1)' }] },
      {
        kind: 'svg',
        tag: 'svg',
        attrs: {
          viewBox: '0 0 16 16',
          onload: 'evil()',
          href: 'javascript:alert(1)',
          transform: 'expression(alert(1))'
        },
        children: [
          {
            kind: 'svg',
            tag: 'path',
            attrs: { d: 'M1 1L10 10', transform: 'translate(1, 2) rotate(45)', style: 'stroke: #22c55e; fill: url(javascript:1)' },
            children: []
          }
        ]
      }
    ]
  };
  const cleanBack = decorMod.sanitizeDecorationSpec(maliciousSpec);
  assert.ok(cleanBack, 'Valid SVG child should survive after stripping malicious parts');
  assert.equal(cleanBack.spec.attrs.title, undefined, 'GitHub PAT token must be stripped from title');
  assert.equal(cleanBack.spec.attrs['aria-label'], 'Open PR #99');
  assert.equal(cleanBack.spec.attrs.onclick, undefined);
  assert.equal(cleanBack.spec.attrs.style, 'color: #22c55e');
  assert.equal(({}).polluted, undefined, 'Prototype must never be polluted');
  assert.equal(cleanBack.spec.children.length, 1, '<script> node must be dropped');
  assert.equal(cleanBack.spec.children[0].attrs.onload, undefined);
  assert.equal(cleanBack.spec.children[0].attrs.href, undefined);
  assert.equal(cleanBack.spec.children[0].attrs.transform, undefined, 'Unsafe transform must be dropped');
  assert.equal(cleanBack.spec.children[0].children[0].attrs.transform, 'translate(1, 2) rotate(45)', 'Safe SVG transform preserved');
  assert.equal(cleanBack.spec.children[0].children[0].attrs.style, 'stroke: #22c55e');

  // Frontend second-layer zero-trust sanitizer check
  const cleanFront = AGSidebarRecent.sanitizeHydratedDecorationSpec(maliciousSpec);
  assert.ok(cleanFront);
  assert.equal(cleanFront.spec.children.length, 1);
  assert.equal(cleanFront.spec.attrs.title, undefined);

  // 3b. Pseudo IDs and path traversal IDs rejected
  for (const badId of ['default', '_new', 'new', 'home', 'pane-1', 'main_pane', '../etc/passwd', 'a+b', '__proto__', 'a/b']) {
    assert.equal(decorMod.normalizeDecorationCascadeId(badId), '', `Invalid cascadeId must be rejected: ${badId}`);
  }

  // 3c. Oversized file DoS rejection (>2 MiB)
  const bigFile = path.join(tmpDir, 'oversized.json');
  fs.writeFileSync(bigFile, ' '.repeat(decorMod.MAX_DECORATIONS_FILE_BYTES + 128), 'utf8');
  const bigRead = decorMod.readSidebarDecorationsStoreSync({ filePath: bigFile });
  assert.equal(bigRead.readOk, false);
  assert.equal(bigRead.readCode, 'FILE_TOO_LARGE');

  // 3d. Corrupt JSON protection (never silently overwrite unquarantined corrupt store)
  const corruptFile = path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME);
  fs.writeFileSync(corruptFile, '{not valid json', 'utf8');
  const corruptRead = decorMod.readSidebarDecorationsStoreSync({ filePath: corruptFile, cache: false });
  assert.equal(corruptRead.readOk, false);
  assert.equal(corruptRead.corrupted, true);
  const writeProtected = decorMod.writeSidebarDecorationsStoreSync(
    { version: 1, updatedAt: Date.now(), clearedAt: 0, scopes: {} },
    { filePath: corruptFile }
  );
  assert.equal(writeProtected.ok, false);
  assert.equal(writeProtected.error, 'DECORATIONS_STORE_CORRUPTED_UNQUARANTINED');

  // 3e. Symlink guard via mock fs
  const fakeFs = {
    lstatSync: (p) => {
      if (String(p).endsWith(decorMod.SIDEBAR_DECORATIONS_FILENAME)) {
        return { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false };
      }
      return { isSymbolicLink: () => false, isFile: () => false, isDirectory: () => true };
    }
  };
  const symRes = decorMod.readSidebarDecorationsStoreSync({ filePath: corruptFile, fs: fakeFs });
  assert.equal(symRes.symlinkBlocked, true);
  assert.equal(symRes.readCode, 'SYMLINK_PATH_BLOCKED');

  // 3f. Untrusted request keys stripped & client response path redaction
  const stripped = decorMod.stripUntrustedDecorationRequestFields({
    action: 'load',
    accountScopeKey: 'acct_a',
    stateDir: 'C:\\evil',
    filePath: '/etc/passwd',
    profileKey: 'spoof',
    scopeKey: 's1_0000000000000000',
    trustExplicitScopeKey: true,
    backendAccountScopeKey: 'spoof_acct',
    switchInProgress: false,
    fs: {}
  });
  assert.deepEqual(Object.keys(stripped).sort(), ['accountScopeKey', 'action']);

  const sanitizedResp = decorMod.sanitizeDecorationsResponseForClient({
    ok: false,
    filePath: 'C:\\Users\\Alice\\AppData\\Local\\AntigravityContextMeter\\sidebar_decorations_v1.json',
    stateDir: '/Users/alice/secret',
    error: 'EACCES open C:\\Users\\Alice\\secret\\sidebar_decorations_v1.json failed'
  });
  assert.equal(sanitizedResp.filePath, undefined);
  assert.equal(sanitizedResp.stateDir, undefined);
  assert.equal(sanitizedResp.error.includes('Alice'), false);
});

test('4. Anti-Cross-Contamination: account isolation, profile isolation, workspaceHash mismatch, codeReviewIds empty/changed, switchInProgress & stale epoch/watermark guards', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  const cid = '66666666-6666-4666-8666-666666666666';
  const now = Date.now();

  // 4a. Account A vs Account B & Profile 1 vs Profile 2 strict bucket isolation
  const resUpA = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_a', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Alice PR'), observedAt: now }] },
    { stateDir, profileKey: 'profile_1', backendAccountScopeKey: 'acct_a' }
  );
  assert.equal(resUpA.ok, true);
  assert.equal(resUpA.written, true);

  const loadB = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_b' },
    { stateDir, profileKey: 'profile_1', backendAccountScopeKey: 'acct_b' }
  );
  assert.equal(loadB.ok, true);
  assert.equal(loadB.count, 0, 'Account B must NEVER see Account A PR badges');

  const loadProfile2 = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_a' },
    { stateDir, profileKey: 'profile_2', backendAccountScopeKey: 'acct_a' }
  );
  assert.equal(loadProfile2.ok, true);
  assert.equal(loadProfile2.count, 0, 'Profile 2 must NEVER see Profile 1 PR badges');

  // 4b. Mismatched frontend vs backend account rejected; switchInProgress skips writes
  const mismatch = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_a', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Spoof'), observedAt: now + 10 }] },
    { stateDir, profileKey: 'profile_1', backendAccountScopeKey: 'acct_b' }
  );
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'ACCOUNT_SCOPE_MISMATCH');

  const switching = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_a', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('SwitchRace'), observedAt: now + 20 }] },
    { stateDir, profileKey: 'profile_1', switchInProgress: true }
  );
  assert.equal(switching.ok, true);
  assert.equal(switching.written, false);
  assert.equal(switching.skippedSwitchInProgress, true);

  // 4c. ClearAll watermark blocks stale pre-clear resurrection
  const clearTs = now + 500;
  const cleared = decorMod.dispatchSidebarDecorationsAction(
    { action: 'clearAll', removeFileWhenEmpty: true },
    { stateDir, nowMs: clearTs }
  );
  assert.equal(cleared.ok, true);
  const staleResurrect = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_a', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Ghost'), observedAt: clearTs - 10 }] },
    { stateDir, profileKey: 'profile_1', backendAccountScopeKey: 'acct_a', nowMs: clearTs + 100 }
  );
  assert.equal(staleResurrect.ok, true);
  assert.equal(staleResurrect.written, false, 'Pre-clear stale observation must NOT resurrect cleared cache');
  assert.equal(staleResurrect.skippedStaleCount, 1);

  const freshAfterClear = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_a', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Fresh'), observedAt: clearTs + 1000 }] },
    { stateDir, profileKey: 'profile_1', backendAccountScopeKey: 'acct_a', nowMs: clearTs + 1000 }
  );
  assert.equal(freshAfterClear.ok, true);
  assert.equal(freshAfterClear.written, true);

  // 4d. Frontend anti-cross-contamination: workspaceHash mismatch, codeReviewIds empty, prFingerprint changed, and account switch clearing + stale async epoch drop
  const wsAHash = AGSidebarRecent.computeStableFingerprintHex('d:/repo-a', 'w1_');
  const pr1Fp = AGSidebarRecent.computeStableFingerprintHex('https://github.com/org/repo/pull/1', 'p1_');

  let resolveSlowLoadA = null;
  let currentAcctBackend = 'acct_a';
  const controlledBackend = (payload) => {
    if (payload.action === 'load' && payload.accountScopeKey === 'acct_slow_a') {
      return new Promise((resolve) => { resolveSlowLoadA = resolve; });
    }
    return decorMod.dispatchSidebarDecorationsAction(payload, {
      stateDir,
      profileKey: 'profile_fe',
      backendAccountScopeKey: currentAcctBackend
    });
  };

  // Seed cid with wsAHash & pr1Fp under acct_a
  decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'upsertBatch',
      accountScopeKey: 'acct_a',
      entries: [{ cascadeId: cid, spec: makeSamplePrSpec('PR #1'), workspaceHash: wsAHash, prFingerprint: pr1Fp, observedAt: now + 5000 }]
    },
    { stateDir, profileKey: 'profile_fe', backendAccountScopeKey: 'acct_a', nowMs: now + 5000 }
  );

  const dom = createMiniDom();
  const host = buildSidebarHostDom({
    doc: dom.doc,
    summaries: {
      [cid]: {
        summary: 'Session 6',
        lastUserInputTime: now,
        workspaceUri: 'file:///d:/repo-b', // Mismatched workspace!
        codeReviewIds: ['https://github.com/org/repo/pull/1']
      }
    },
    mountedRows: []
  });
  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: controlledBackend,
    accountScopeKey: 'acct_a',
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();

  // Workspace mismatch blocks rendering
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Mismatched workspaceHash must block hydrated PR badge');

  // Matching workspace + matching codeReviewIds renders badge
  host.storeState.trajectorySummaries.summaries[cid].workspaceUri = 'file:///d:/repo-a';
  ctrl.refresh();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Matching workspace + PR fingerprint renders badge');

  // PR list changed (different PR URL) blocks stale hydrated badge
  host.storeState.trajectorySummaries.summaries[cid].codeReviewIds = ['https://github.com/org/repo/pull/999'];
  ctrl.refresh();
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Changed codeReviewIds must block stale PR badge');

  // Empty codeReviewIds [] blocks stale hydrated badge
  host.storeState.trajectorySummaries.summaries[cid].codeReviewIds = [];
  ctrl.refresh();
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Empty codeReviewIds must block stale PR badge');

  // Restore matching PR, switch account -> immediately clears badges, and stale slow load response from previous account is dropped by epoch!
  host.storeState.trajectorySummaries.summaries[cid].codeReviewIds = ['https://github.com/org/repo/pull/1'];
  ctrl.refresh();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`));

  ctrl.setAccountScopeKey('acct_slow_a');
  const pendingSlowLoad = ctrl.hydrateDecorationsNow();
  currentAcctBackend = 'acct_b';
  ctrl.setAccountScopeKey('acct_b');
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Switching to Account B must immediately clear Account A PR badge');

  // Resolve slow load from acct_slow_a AFTER switching to acct_b -> must be discarded!
  if (resolveSlowLoadA) {
    resolveSlowLoadA({
      ok: true,
      scopeKey: 's1_aaaaaaaaaaaaaaaaaaaaaaaa',
      entries: { [cid]: { cascadeId: cid, spec: makeSamplePrSpec('Leaked A'), observedAt: now + 9999 } }
    });
  }
  await pendingSlowLoad;
  ctrl.syncAll();
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Stale async load from previous account must never bleed into Account B');
  ctrl.dispose();
});

test('5. Storage Analysis & Reclamation Management + Vault Undo + Batch Delete Integration', async (t) => {
  const tmpDir = makeTmpDir(t);
  const appDataDir = path.join(tmpDir, 'appdata');
  const stateDir = path.join(tmpDir, 'state');
  const brainDir = path.join(appDataDir, 'brain');
  const activeCid = '77777777-7777-4777-8777-777777777777';
  const orphanCid = '88888888-8888-4888-8888-888888888888';

  fs.mkdirSync(path.join(brainDir, activeCid), { recursive: true });
  fs.writeFileSync(path.join(brainDir, activeCid, 'transcript.jsonl'), '{"type":"user"}\n', 'utf8');
  fs.mkdirSync(stateDir, { recursive: true });

  const now = Date.now();
  decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'upsertBatch',
      accountScopeKey: 'acct_storage',
      entries: [
        { cascadeId: activeCid, spec: makeSamplePrSpec('Active PR'), observedAt: now },
        { cascadeId: orphanCid, spec: makeSamplePrSpec('Orphan PR'), observedAt: now }
      ]
    },
    { stateDir, profileKey: `${stateDir}|${appDataDir}`, backendAccountScopeKey: 'acct_storage', nowMs: now }
  );

  const scanner = storageStatsMod.createSessionStorageScanner({ appDataDir, stateDir });

  // 5a. scanAllSessionsStorage & scanSessionStorage report sidebarDecorations metrics + orphan counts + sanitized client output
  const allRes = await scanner.scanAllSessionsStorage({ includeVault: true });
  assert.equal(allRes.ok, true);
  assert.ok(allRes.pluginStorage.sidebarDecorations, 'pluginStorage.sidebarDecorations must be populated');
  assert.equal(allRes.pluginStorage.sidebarDecorations.totalCount, 2);
  assert.equal(allRes.pluginStorage.sidebarDecorations.orphanCount, 1);
  assert.deepEqual(allRes.pluginStorage.sidebarDecorations.orphanSessionIds, [orphanCid]);
  assert.ok(allRes.pluginStorage.sidebarDecorations.bytes > 0);
  assert.ok(allRes.pluginStorage.files.some((f) => f.key === 'sidebarDecorations' && f.name === decorMod.SIDEBAR_DECORATIONS_FILENAME));

  const activeSess = allRes.sessions.find((s) => s.conversationId === activeCid);
  assert.equal(activeSess.decorationCount, 1);
  assert.ok(activeSess.decorationBytes > 0);

  const singleRes = await scanner.scanSessionStorage(activeCid);
  assert.equal(singleRes.ok, true);
  assert.equal(singleRes.session.decorationCount, 1);
  assert.ok(singleRes.session.decorationBytes > 0);

  const safeClient = storageStatsMod.sanitizeStorageResponseForClient(allRes);
  assert.equal(safeClient.pluginStorage.sidebarDecorations.filePath, undefined, 'Client response must strip decorations filePath');

  // 5b. Unconfirmed reclaim rejected
  const unconfirmed = await scanner.dispatchStorageCleanupAction({ action: 'reclaimSidebarDecorations', mode: 'orphans' });
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.errorCode, 'CONFIRMATION_REQUIRED');

  // 5c. Orphan reclaim with vault backup + listTransactions + SHA-256 verified restore
  const pruneRes = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimSidebarDecorations',
    mode: 'orphans',
    confirmed: true
  });
  assert.equal(pruneRes.ok, true);
  assert.equal(pruneRes.removedCount, 1);
  assert.deepEqual(pruneRes.removedSessionIds, [orphanCid]);
  assert.ok(pruneRes.txId, 'Vault transaction ID must be returned');
  assert.equal(pruneRes.sidebarDecorationsChanged, true);
  assert.equal(pruneRes.pluginStorage.sidebarDecorations.totalCount, 1);
  assert.equal(pruneRes.pluginStorage.sidebarDecorations.orphanCount, 0);

  const txs = await scanner.listReclaimTransactions();
  assert.ok(txs.some((tx) => tx.txId === pruneRes.txId && tx.hasDecorationBackup === true && tx.decorationMode === 'orphans'));

  // Undo restores orphan entry cleanly
  const restorePrune = await scanner.restoreReclaimedStorage(pruneRes.txId);
  assert.equal(restorePrune.ok, true);
  assert.equal(restorePrune.sidebarDecorationsChanged, true);
  assert.equal(restorePrune.restoredDecorationCount, 2);
  assert.equal(restorePrune.pluginStorage.sidebarDecorations.totalCount, 2);

  // 5d. Clear all mode removes disk file completely & undo restores it
  const clearAllRes = await scanner.dispatchStorageCleanupAction({
    action: 'reclaimSidebarDecorations',
    mode: 'all',
    confirmed: true
  });
  assert.equal(clearAllRes.ok, true);
  assert.equal(clearAllRes.removedCount, 2);
  assert.equal(clearAllRes.deletedFileCount, 1);
  assert.equal(fs.existsSync(path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME)), false, 'clearAll must remove empty file from disk');

  const restoreAll = await scanner.restoreReclaimedStorage(clearAllRes.txId);
  assert.equal(restoreAll.ok, true);
  assert.equal(restoreAll.restoredDecorationCount, 2);
  assert.equal(fs.existsSync(path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME)), true);

  // 5e. Unreliable active session discovery blocks orphan cleanup (zero-active circuit breaker)
  const brokenAppDir = path.join(tmpDir, 'empty-app');
  fs.mkdirSync(path.join(brokenAppDir, 'brain'), { recursive: true });
  const brokenScanner = storageStatsMod.createSessionStorageScanner({ appDataDir: brokenAppDir, stateDir });
  const blockedOrphan = await brokenScanner.reclaimSidebarDecorations({ mode: 'orphans', confirmed: true });
  assert.equal(blockedOrphan.ok, false);
  assert.equal(blockedOrphan.errorCode, 'ACTIVE_SESSIONS_DISCOVERY_FAILED');

  // 5f. Batch session delete removes session's decorations and undo restores them
  const confirmToken = batchMod.issueBatchConfirmToken({ action: 'delete', sessionIds: [activeCid] });
  const batchDel = batchMod.batchDeleteSessionsWithBackup(
    { sessionIds: [activeCid], confirmed: true, confirmToken },
    { stateDir, appDataDirs: [appDataDir], decorationsStateDir: stateDir }
  );
  assert.equal(batchDel.ok, true);
  assert.equal(batchDel.removedDecorationCount, 1);
  const afterBatchInspect = decorMod.inspectSidebarDecorationsStorage({ stateDir });
  assert.equal(afterBatchInspect.bySession[activeCid], undefined, 'Deleted session PR cache must be purged');
  assert.ok(afterBatchInspect.bySession[orphanCid], 'Unrelated session PR cache must remain');

  const batchUndo = batchMod.undoBatchTransaction(batchDel.txId, { stateDir, appDataDirs: [appDataDir], decorationsStateDir: stateDir });
  assert.equal(batchUndo.ok, true);
  assert.equal(batchUndo.restoredDecorationCount, 1);
  const afterUndoInspect = decorMod.inspectSidebarDecorationsStorage({ stateDir });
  assert.ok(afterUndoInspect.bySession[activeCid], 'Undo batch delete must restore session PR cache');
});

test('6. Storage Cleanup Center UI bar & live event sync with sidebar-recent controller', async (t) => {
  const tmpDir = makeTmpDir(t);
  const appDataDir = path.join(tmpDir, 'appdata');
  const stateDir = path.join(tmpDir, 'state');
  const activeCid = '99999999-9999-4999-8999-999999999999';
  const orphanCid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  fs.mkdirSync(path.join(appDataDir, 'brain', activeCid), { recursive: true });
  fs.writeFileSync(path.join(appDataDir, 'brain', activeCid, 'transcript.jsonl'), '{"type":"user"}\n', 'utf8');
  fs.mkdirSync(stateDir, { recursive: true });

  const now = Date.now();
  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: `${stateDir}|${appDataDir}`,
    backendAccountScopeKey: 'acct_ui'
  });
  backend({
    action: 'upsertBatch',
    accountScopeKey: 'acct_ui',
    entries: [
      { cascadeId: activeCid, spec: makeSamplePrSpec('UI Active PR'), observedAt: now },
      { cascadeId: orphanCid, spec: makeSamplePrSpec('UI Orphan PR'), observedAt: now }
    ]
  });

  const scanner = storageStatsMod.createSessionStorageScanner({ appDataDir, stateDir });
  const dom = createMiniDom();
  buildSidebarHostDom({
    doc: dom.doc,
    summaries: {
      [activeCid]: { summary: 'UI Session', lastUserInputTime: now, codeReviewIds: ['https://github.com/org/repo/pull/77'] }
    },
    mountedRows: []
  });

  const recentCtrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_ui',
    decorPersistDebounceMs: 0
  });
  recentCtrl.start();
  await recentCtrl.hydrateDecorationsNow();
  recentCtrl.syncAll();
  assert.ok(recentCtrl.getSectionEl().querySelector(`[data-cascade-id="${activeCid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Hydrated PR badge visible before cleanup');

  const storageUi = AGSessionStorageUi.createSessionStorageUiController({
    document: dom.doc,
    window: dom.win,
    getLang: () => 'en',
    showTopbarPill: false,
    showSidebarBadges: false,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ includeVault: true }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.restoreReclaimedStorage(txId)
  });
  storageUi.start();
  storageUi.openCleanupCenter();
  await new Promise((r) => setTimeout(r, 30));

  const decorBar = dom.doc.getElementById('ag-scc-plugin-decorations-bar');
  const decorSummary = dom.doc.getElementById('ag-scc-plugin-decorations-summary');
  const pruneBtn = dom.doc.getElementById('ag-scc-prune-orphan-decorations-btn');
  const clearAllBtn = dom.doc.getElementById('ag-scc-clear-all-decorations-btn');
  assert.ok(decorBar && decorSummary && pruneBtn && clearAllBtn, 'Cleanup center must render PR badge cache management bar');
  assert.ok(decorSummary.textContent.includes('1 orphans'), `Expected orphan count in summary, got: ${decorSummary.textContent}`);
  assert.equal(pruneBtn.disabled, false);

  // Two-step danger confirmation for Clear All
  clearAllBtn.click();
  assert.equal(clearAllBtn.getAttribute('data-armed'), 'true', 'First click must arm confirmation');
  clearAllBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  recentCtrl.syncAll();

  assert.equal(recentCtrl.getSectionEl().querySelector(`[data-cascade-id="${activeCid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Clear All from Storage Cleanup Center must immediately clear sidebar-recent badges via event');

  // Click Undo Restore button -> restores cache and re-hydrates sidebar-recent PR badge!
  const undoBtn = dom.doc.getElementById('ag-scc-undo-restore-btn');
  assert.ok(undoBtn, 'Undo button must appear after vault-backed clear');
  undoBtn.click();
  await new Promise((r) => setTimeout(r, 60));
  recentCtrl.syncAll();

  assert.ok(recentCtrl.getSectionEl().querySelector(`[data-cascade-id="${activeCid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Undo restore from Storage Cleanup Center must re-hydrate PR badge in sidebar-recent');

  storageUi.dispose();
  recentCtrl.dispose();
});

test('7. Sticky pinned header clipping fix: scrollBackToRecent reserves full sticky pinned-section-header height even with top padding', () => {
  const dom = createMiniDom();
  const now = Date.now();
  const cid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const { sidebarList } = buildSidebarHostDom({
    doc: dom.doc,
    summaries: { [cid]: { summary: 'Clip Check', lastUserInputTime: now } },
    mountedRows: [],
    // Pinned header sits 10px below scrollRect.top (top=50 vs scrollRect.top=40), wrapped in 38px sticky box (bottom=80)
    pinnedRect: {
      wrap: { top: 42, left: 0, width: 260, height: 38, bottom: 80, right: 260 },
      header: { top: 50, left: 0, width: 260, height: 28, bottom: 78, right: 260 }
    }
  });
  sidebarList.scrollTop = 200;

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5
  });
  ctrl.start();
  const sec = ctrl.getSectionEl();
  sec._rect = { top: 10, left: 0, width: 260, height: 120, bottom: 130, right: 260 };

  ctrl.scrollBackToRecent();
  // Expected: scrollTop(200) + (secRect.top(10) - scrollRect.top(40)) - pinnedOff(40) - 4 = 126
  // Previously pinnedOff returned 0 because 50 > 40 + 6, leaving scrollTop at 166 and clipping the 32px header underneath 已固定!
  assert.ok(sidebarList.scrollTop <= 130, `scrollBackToRecent must subtract full sticky pinned header offset (got scrollTop=${sidebarList.scrollTop})`);
  ctrl.dispose();
});

test('8. Full-stack route & manifest wiring: live-host HTTP /sidebar-decorations-action, Sidecar allowlist, IPC handler & preload bridge', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'live-state');
  fs.mkdirSync(stateDir, { recursive: true });

  // Static contract checks
  const mainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modular-installer.js'), 'utf8');
  const liveSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  assert.ok(mainSrc.includes("'context-meter:sidebar-decorations-action'"));
  assert.ok(preloadSrc.includes('sidebarDecorationsAction'));
  assert.ok(liveSrc.includes("'/sidebar-decorations-action'"));

  // Sidecar allowlist check (must be allowed and NOT cached as read-only)
  const sidecarUrl = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;
  const sidecarMod = await import(sidecarUrl);
  assert.equal(sidecarMod.ALLOWED_SIDECAR_INVOKE_ROUTES.has('/sidebar-decorations-action'), true);
  assert.equal(sidecarMod.SIDECAR_READ_ONLY_INVOKE_ROUTES.has('/sidebar-decorations-action'), false);

  // Live-host HTTP end-to-end roundtrip in AG_METER_TEST_MODE
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  t.after(() => {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  const { createLiveRequestHandler } = require(path.join(ROOT, 'lib', 'live-host.js'));
  let port = 0;
  const handler = createLiveRequestHandler({
    secret: 'test-decor-secret',
    getAllowedOrigins: () => [`http://127.0.0.1:${port}`],
    getBridgeOrigin: () => `http://127.0.0.1:${port}`
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  port = server.address().port;

  const post = async (body) => {
    const resp = await fetch(`http://127.0.0.1:${port}/sidebar-decorations-action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: `http://127.0.0.1:${port}`,
        'X-AG-Context-Token': 'test-decor-secret'
      },
      body: JSON.stringify(body)
    });
    assert.equal(resp.status, 200);
    return resp.json();
  };

  const cid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const up = await post({
    action: 'upsertBatch',
    stateDir,
    profileKey: 'live-profile-1',
    accountScopeKey: 'acct_live',
    entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Live PR #579'), observedAt: Date.now() }]
  });
  assert.equal(up.ok, true);
  assert.equal(up.written, true);
  assert.equal(up.filePath, undefined, 'HTTP response must strip host filePath');

  const loaded = await post({
    action: 'load',
    stateDir,
    profileKey: 'live-profile-1',
    accountScopeKey: 'acct_live'
  });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.count, 1);
  assert.ok(loaded.entries[cid]);
  assert.equal(loaded.filePath, undefined);
});

test('9. Bounds & lifecycle: per-scope LRU eviction (300), TTL expiration (30d), and identical upsert no-op disk protection', (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'bounds-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const now = 1_770_000_000_000;

  // Batch 1 (180) + Batch 2 (130) = 310 entries in one scope -> must evict 10 oldest
  const batch1 = [];
  for (let i = 0; i < 180; i += 1) {
    batch1.push({ cascadeId: `sess-lru-${String(i).padStart(4, '0')}`, spec: makeSamplePrSpec(`PR ${i}`), observedAt: now + i, updatedAt: now + i });
  }
  const batch2 = [];
  for (let i = 180; i < 310; i += 1) {
    batch2.push({ cascadeId: `sess-lru-${String(i).padStart(4, '0')}`, spec: makeSamplePrSpec(`PR ${i}`), observedAt: now + i, updatedAt: now + i });
  }
  const r1 = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_lru', entries: batch1 },
    { stateDir, profileKey: 'p_lru', backendAccountScopeKey: 'acct_lru', nowMs: now + 500 }
  );
  assert.equal(r1.ok, true);
  assert.equal(r1.written, true);
  const r2 = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_lru', entries: batch2 },
    { stateDir, profileKey: 'p_lru', backendAccountScopeKey: 'acct_lru', nowMs: now + 600 }
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.written, true);

  const loaded = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_lru' },
    { stateDir, profileKey: 'p_lru', backendAccountScopeKey: 'acct_lru', nowMs: now + 700 }
  );
  assert.equal(loaded.count, decorMod.MAX_DECORATION_ENTRIES_PER_SCOPE, 'Per-scope cap must hold at 300');
  assert.equal(loaded.entries['sess-lru-0000'], undefined, 'Oldest entry must be evicted');
  assert.ok(loaded.entries['sess-lru-0309'], 'Newest entry must be retained');

  // Identical re-upsert is a zero-write no-op
  const noop = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_lru', entries: [{ cascadeId: 'sess-lru-0309', spec: makeSamplePrSpec('PR 309'), observedAt: now + 800 }] },
    { stateDir, profileKey: 'p_lru', backendAccountScopeKey: 'acct_lru', nowMs: now + 800 }
  );
  assert.equal(noop.ok, true);
  assert.equal(noop.written, false, 'Identical spec/fingerprints must skip redundant disk writes');

  // Entries older than DECORATION_TTL_MS expire automatically on load
  const afterTtl = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_lru' },
    { stateDir, profileKey: 'p_lru', backendAccountScopeKey: 'acct_lru', nowMs: now + decorMod.DECORATION_TTL_MS + 10000 }
  );
  assert.equal(afterTtl.ok, true);
  assert.equal(afterTtl.count, 0, 'Entries older than 30d TTL must automatically expire');
});

test('10. Vault restore path-mismatch guard blocks restoring backup outside active managed stateDir', async (t) => {
  const tmpDir = makeTmpDir(t);
  const appDir = path.join(tmpDir, 'app');
  const stateDirA = path.join(tmpDir, 'state-a');
  const stateDirB = path.join(tmpDir, 'state-b');
  const vaultDir = path.join(tmpDir, 'shared-vault');
  const cid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  fs.mkdirSync(path.join(appDir, 'brain', cid), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'brain', cid, 'transcript.jsonl'), '{}\n', 'utf8');
  fs.mkdirSync(stateDirA, { recursive: true });
  fs.mkdirSync(stateDirB, { recursive: true });

  decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Vault Path Guard'), observedAt: Date.now() }] },
    { stateDir: stateDirA, profileKey: 'p_vault' }
  );
  const scannerA = storageStatsMod.createSessionStorageScanner({ appDataDir: appDir, stateDir: stateDirA, vaultDir });
  const cleared = await scannerA.reclaimSidebarDecorations({ mode: 'all', confirmed: true });
  assert.equal(cleared.ok, true);
  assert.ok(cleared.txId);

  // Attempting to restore stateDirA's backup through scannerB pointing at stateDirB must be blocked
  const scannerB = storageStatsMod.createSessionStorageScanner({ appDataDir: appDir, stateDir: stateDirB, vaultDir });
  const blocked = await scannerB.restoreReclaimedStorage(cleared.txId);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, 'DECORATIONS_RESTORE_PATH_MISMATCH');
  assert.equal(fs.existsSync(path.join(stateDirA, decorMod.SIDEBAR_DECORATIONS_FILENAME)), false);
});

test('11. Native Decorations toggle OFF hides hydrated PR badges WITHOUT erasing persisted disk cache, and toggle ON restores them', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'toggle-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cid = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const now = Date.now();
  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_toggle',
    backendAccountScopeKey: 'acct_toggle'
  });
  backend({
    action: 'upsertBatch',
    accountScopeKey: 'acct_toggle',
    entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Toggle PR'), observedAt: now }]
  });

  const dom = createMiniDom();
  const host = buildSidebarHostDom({
    doc: dom.doc,
    summaries: { [cid]: { summary: 'Toggle Session', lastUserInputTime: now } },
    mountedRows: []
  });
  host.storeState.sidebar = { showDecorations: true };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_toggle',
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`));

  host.storeState.sidebar.showDecorations = false;
  ctrl.refresh();
  assert.equal(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"]`), null, 'Toggle OFF hides badges');

  // Persisted file MUST still have the entry intact
  const diskCheck = decorMod.inspectSidebarDecorationsStorage({ stateDir });
  assert.equal(diskCheck.totalCount, 1, 'Toggling native Decorations OFF must not wipe persisted disk cache');

  host.storeState.sidebar.showDecorations = true;
  ctrl.refresh();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Toggle ON immediately restores badges');
  ctrl.dispose();
});

test('12. Topbar storage popover renders per-session PR Badge Cache breakdown row when session has cached decorations', async (t) => {
  const tmpDir = makeTmpDir(t);
  const appDataDir = path.join(tmpDir, 'app');
  const stateDir = path.join(tmpDir, 'state');
  const cid = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  fs.mkdirSync(path.join(appDataDir, 'brain', cid), { recursive: true });
  fs.writeFileSync(path.join(appDataDir, 'brain', cid, 'transcript.jsonl'), '{"type":"user"}\n', 'utf8');
  fs.mkdirSync(stateDir, { recursive: true });

  decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Popover PR'), observedAt: Date.now() }] },
    { stateDir, profileKey: `${stateDir}|${appDataDir}` }
  );

  const scanner = storageStatsMod.createSessionStorageScanner({ appDataDir, stateDir });
  const dom = createMiniDom();
  const header = dom.doc.createElement('div');
  header.setAttribute('data-testid', 'pane-titlebar-toolbar');
  dom.doc.body.appendChild(header);

  const storageUi = AGSessionStorageUi.createSessionStorageUiController({
    document: dom.doc,
    window: dom.win,
    getLang: () => 'en',
    showTopbarPill: true,
    showSidebarBadges: false,
    activeConversationId: cid,
    getActiveConversationId: () => cid,
    fetchStorageStats: () => scanner.scanAllSessionsStorage({ includeVault: true }),
    onReclaimStorage: (payload) => scanner.dispatchStorageCleanupAction(payload),
    onRestoreStorage: (txId) => scanner.restoreReclaimedStorage(txId)
  });
  storageUi.start();
  await new Promise((r) => setTimeout(r, 40));
  storageUi.syncTopbarPill();

  const decorRow = dom.doc.querySelector('[data-testid="ag-topbar-storage-decor-row"]');
  assert.ok(decorRow, 'Topbar storage popover must display PR Badge Cache row for sessions with persisted decorations');
  assert.ok(decorRow.textContent.includes('PR Badge Cache'), `Expected label in popover row, got: ${decorRow.textContent}`);
  assert.ok(decorRow.textContent.includes('1 items'), `Expected count in popover row, got: ${decorRow.textContent}`);
  storageUi.dispose();
});

test('13. Batch delete/undo DOM event (ag-sidebar-batch-mutated) purges memory decoration cache on delete and re-hydrates on undo', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'batch-ev-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cid = '12121212-1212-4121-8121-121212121212';
  const now = Date.now();
  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_batch_ev',
    backendAccountScopeKey: 'acct_batch_ev'
  });
  backend({
    action: 'upsertBatch',
    accountScopeKey: 'acct_batch_ev',
    entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Batch Event PR'), observedAt: now }]
  });

  const dom = createMiniDom();
  buildSidebarHostDom({
    doc: dom.doc,
    summaries: { [cid]: { summary: 'Batch Event Session', lastUserInputTime: now } },
    mountedRows: []
  });
  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_batch_ev',
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`));

  // Simulate batch delete event -> session row & in-memory cache purged
  dom.win.dispatchEvent(new dom.win.CustomEvent('ag-sidebar-batch-mutated', {
    detail: { action: 'delete', sessionIds: [cid] }
  }));
  assert.equal(ctrl.getState().decorationCacheSize, 0, 'Batch delete event must clear deleted session from memory decoration cache');

  // Simulate batch undo event -> re-hydrates restored session PR badge from backend!
  dom.win.dispatchEvent(new dom.win.CustomEvent('ag-sidebar-batch-mutated', {
    detail: { action: 'undo', restoredIds: [cid] }
  }));
  await new Promise((r) => setTimeout(r, 30));
  ctrl.syncAll();
  assert.ok(ctrl.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Batch undo event must re-hydrate restored session PR badge');
  ctrl.dispose();
});

test('14. Security: client transport blocks cross-scope admin/restore actions and clientRequest spoofing', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'client-gate-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const victimCid = '14141414-1414-4141-8141-141414141414';
  const victimScopeKey = decorMod.deriveDecorationScopeKey({ profileKey: 'gate-profile', accountScopeKey: 'acct_victim' });

  // Seed victim account decoration via internal backend call
  const seeded = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', accountScopeKey: 'acct_victim', entries: [{ cascadeId: victimCid, spec: makeSamplePrSpec('Victim PR'), observedAt: Date.now() }] },
    { stateDir, profileKey: 'gate-profile', backendAccountScopeKey: 'acct_victim' }
  );
  assert.equal(seeded.ok, true);

  // Client requests via live-host HTTP MUST reject cross-scope admin/restore actions even if attacker sends clientRequest: false
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  t.after(() => {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  });

  const { createLiveRequestHandler } = require(path.join(ROOT, 'lib', 'live-host.js'));
  let port = 0;
  const handler = createLiveRequestHandler({
    secret: 'test-gate-secret',
    getAllowedOrigins: () => [`http://127.0.0.1:${port}`],
    getBridgeOrigin: () => `http://127.0.0.1:${port}`
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  port = server.address().port;

  const post = async (body) => {
    const resp = await fetch(`http://127.0.0.1:${port}/sidebar-decorations-action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: `http://127.0.0.1:${port}`,
        'X-AG-Context-Token': 'test-gate-secret'
      },
      body: JSON.stringify(body)
    });
    assert.equal(resp.status, 200);
    return resp.json();
  };

  for (const evilPayload of [
    { action: 'restoreEntries', clientRequest: false, stateDir, entries: [{ scopeKey: victimScopeKey, entry: { cascadeId: '24242424-2424-4242-8242-242424242424', spec: makeSamplePrSpec('Poisoned'), observedAt: Date.now() } }] },
    { action: 'clearAll', clientRequest: false, stateDir },
    { action: 'pruneOrphans', clientRequest: false, stateDir, activeSessionIds: [] },
    { action: 'clearSession', clientRequest: false, stateDir, sessionIds: [victimCid] },
    { action: 'removeSessions', clientRequest: false, stateDir, sessionIds: [victimCid] }
  ]) {
    const blocked = await post(evilPayload);
    assert.equal(blocked.ok, false, `Client action ${evilPayload.action} must be blocked`);
    assert.equal(blocked.code, 'ACTION_NOT_ALLOWED_FROM_CLIENT');
  }

  // Victim's persisted badge must remain completely untouched
  const victimRead = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_victim' },
    { stateDir, profileKey: 'gate-profile', backendAccountScopeKey: 'acct_victim' }
  );
  assert.equal(victimRead.ok, true);
  assert.equal(victimRead.count, 1);
  assert.ok(victimRead.entries[victimCid]);
});

test('15. Tailwind arbitrary CSS-var/color classes survive live->persist->hydrate with identical sig while unsafe CSS payloads stay blocked', (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'tailwind-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const dom = createMiniDom();

  const stack = dom.doc.createElement('span');
  stack.setAttribute('data-testid', 'status-icon-stack');
  stack.setAttribute('title', 'Open PR #579');
  const svg = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  // Intentionally set attributes out of alphabetical order + Tailwind arbitrary var()/rgb() classes
  svg.setAttribute('width', '14');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'lucide lucide-git-pull-request text-[var(--vscode-charts-green)] fill-[rgb(34,197,94)] w-[14px]');
  svg.setAttribute('height', '14');
  const pathEl = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  pathEl.setAttribute('d', 'M4 6v6');
  pathEl.setAttribute('stroke', 'currentColor');
  svg.appendChild(pathEl);

  // Also inject a malicious sibling SVG with url() in class and fill
  const badSvg = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  badSvg.setAttribute('viewBox', '0 0 16 16');
  badSvg.setAttribute('class', 'bg-[url(https://evil.example/x.svg)]');
  badSvg.setAttribute('fill', 'url(javascript:alert(1))');
  const badPath = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  badPath.setAttribute('d', 'M1 1L2 2');
  badSvg.appendChild(badPath);

  stack.appendChild(svg);
  stack.appendChild(badSvg);

  const liveSanitized = AGSidebarRecent.sanitizeDecorationStack(stack);
  assert.ok(liveSanitized);
  assert.equal(
    liveSanitized.spec.children[0].attrs.class,
    'lucide lucide-git-pull-request text-[var(--vscode-charts-green)] fill-[rgb(34,197,94)] w-[14px]',
    'Live capture must preserve Tailwind arbitrary var()/rgb() classes'
  );
  assert.equal(liveSanitized.spec.children[1].attrs.class, undefined, 'url(...) inside class must be stripped');
  assert.equal(liveSanitized.spec.children[1].attrs.fill, undefined, 'url(...) inside SVG fill must be stripped');

  const cid = '15151515-1515-4151-8151-151515151515';
  const saved = decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', entries: [{ cascadeId: cid, spec: liveSanitized.spec, observedAt: Date.now() }] },
    { stateDir, profileKey: 'p_tw' }
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.written, true);

  const loaded = decorMod.dispatchSidebarDecorationsAction({ action: 'load' }, { stateDir, profileKey: 'p_tw' });
  const hydratedSanitized = AGSidebarRecent.sanitizeHydratedDecorationSpec(loaded.entries[cid].spec);
  assert.ok(hydratedSanitized);
  assert.equal(
    hydratedSanitized.spec.children[0].attrs.class,
    'lucide lucide-git-pull-request text-[var(--vscode-charts-green)] fill-[rgb(34,197,94)] w-[14px]',
    'Backend + hydrated sanitizer must preserve Tailwind arbitrary var()/rgb() classes'
  );
  assert.equal(hydratedSanitized.sig, liveSanitized.sig, 'Live and hydrated signatures must match identically to avoid redundant re-writes');
});

test('16. restoreEntries preserves global clearedAt anti-resurrection watermark while advancing restored entry timestamps for batch-undo', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'wm-restore-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cidRestored = '16161616-1616-4161-8161-161616161616';
  const cidClearedOther = '16161616-1616-4161-8161-161616161617';
  const t0 = 1_770_000_100_000;
  const tClear = t0 + 10_000;
  const tRestore = tClear + 5_000;
  const scopeKey = decorMod.deriveDecorationScopeKey({ profileKey: 'p_wm', accountScopeKey: 'acct_wm' });

  // Seed both sessions at t0
  decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'upsertBatch',
      accountScopeKey: 'acct_wm',
      entries: [
        { cascadeId: cidRestored, spec: makeSamplePrSpec('Restored PR'), observedAt: t0 },
        { cascadeId: cidClearedOther, spec: makeSamplePrSpec('Other PR'), observedAt: t0 }
      ]
    },
    { stateDir, profileKey: 'p_wm', backendAccountScopeKey: 'acct_wm', nowMs: t0 }
  );

  // Clear All at tClear
  const cleared = decorMod.dispatchSidebarDecorationsAction(
    { action: 'clearAll', keepClearedWatermark: true },
    { stateDir, profileKey: 'p_wm', nowMs: tClear }
  );
  assert.equal(cleared.ok, true);
  assert.equal(cleared.clearedAt, tClear);

  // Undo batch delete restores ONLY cidRestored (with old observedAt = t0) at tRestore
  const restored = decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'restoreEntries',
      entries: [{ scopeKey, entry: { cascadeId: cidRestored, spec: makeSamplePrSpec('Restored PR'), observedAt: t0, updatedAt: t0 } }]
    },
    { stateDir, profileKey: 'p_wm', nowMs: tRestore }
  );
  assert.equal(restored.ok, true);
  assert.equal(restored.restoredCount, 1);

  // Stale in-flight upsert for cidClearedOther from BEFORE tClear MUST still be rejected!
  const staleRes = decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'upsertBatch',
      accountScopeKey: 'acct_wm',
      entries: [{ cascadeId: cidClearedOther, spec: makeSamplePrSpec('Zombie PR'), observedAt: t0 + 100 }]
    },
    { stateDir, profileKey: 'p_wm', backendAccountScopeKey: 'acct_wm', nowMs: tRestore + 100 }
  );
  assert.equal(staleRes.ok, true);
  assert.equal(staleRes.upsertedCount, 0);
  assert.equal(staleRes.skippedStaleCount, 1, 'Global clearedAt watermark must remain intact after restoreEntries');

  // Restored cidRestored must have observedAt > tClear and hydrate cleanly even when client has decorClearedAt = tClear
  const loaded = decorMod.dispatchSidebarDecorationsAction(
    { action: 'load', accountScopeKey: 'acct_wm' },
    { stateDir, profileKey: 'p_wm', backendAccountScopeKey: 'acct_wm', nowMs: tRestore + 200 }
  );
  assert.ok(loaded.entries[cidRestored], 'Restored session must be returned by load');
  assert.ok(loaded.entries[cidRestored].observedAt > tClear, 'Restored entry observedAt must advance past clearedAt');
  assert.equal(loaded.entries[cidClearedOther], undefined, 'Cleared unrelated session must not resurrect');

  // Restoring an already-present entry must report restoredCount === 0 (not falsy fallback)
  const dupRestore = decorMod.dispatchSidebarDecorationsAction(
    {
      action: 'restoreEntries',
      entries: [{ scopeKey, entry: { cascadeId: cidRestored, spec: makeSamplePrSpec('Restored PR'), observedAt: t0, updatedAt: t0 } }]
    },
    { stateDir, profileKey: 'p_wm', nowMs: tRestore + 300 }
  );
  assert.equal(dupRestore.ok, true);
  assert.equal(dupRestore.restoredCount, 0);
});

test('17. Composite profileKey normalization, Object.prototype ID rejection, collector cache invalidation & corrupted-store orphan reclaim error', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'edge-state');
  const appDir = path.join(tmpDir, 'edge-app');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(appDir, 'brain', '17171717-1717-4171-8171-171717171717'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'brain', '17171717-1717-4171-8171-171717171717', 'transcript.jsonl'), '{}\n', 'utf8');

  // 1) Composite stateDir|appDataDir profileKey normalizes trailing slashes & relative segments per component
  const k1 = decorMod.deriveDecorationScopeKey({ profileKey: `${stateDir}|${appDir}`, accountScopeKey: 'acct_p' });
  const k2 = decorMod.deriveDecorationScopeKey({ profileKey: `${stateDir}${path.sep}|${appDir}${path.sep}.${path.sep}`, accountScopeKey: 'acct_p' });
  assert.equal(k1, k2, 'Composite profileKey segments must normalize independently');

  // 2) Object.prototype property names must be rejected by normalizeDecorationCascadeId
  for (const protoId of ['toString', 'valueOf', 'hasOwnProperty', 'constructor', '__proto__', 'prototype']) {
    assert.equal(decorMod.normalizeDecorationCascadeId(protoId), '', `Prototype key "${protoId}" must be rejected`);
  }

  // 3) meter-collector.invalidateConfigCaches actually invalidates decorations store cache
  const collectorMod = require(path.join(ROOT, 'lib', 'meter-collector.js'));
  const decPath = path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME);
  const cid = '17171717-1717-4171-8171-171717171717';
  decorMod.dispatchSidebarDecorationsAction(
    { action: 'upsertBatch', entries: [{ cascadeId: cid, spec: makeSamplePrSpec('Cache A'), observedAt: Date.now() }] },
    { stateDir, profileKey: 'p_cache' }
  );
  const r1 = decorMod.readSidebarDecorationsStoreSync({ filePath: decPath });
  assert.equal(r1.readOk, true);
  // Overwrite disk file with same byte length & mtime (simulated external swap)
  const stBefore = fs.statSync(decPath);
  const rawReplaced = fs.readFileSync(decPath, 'utf8').replaceAll('Cache A', 'Cache B');
  assert.equal(Buffer.byteLength(rawReplaced, 'utf8'), stBefore.size);
  fs.writeFileSync(decPath, rawReplaced, 'utf8');
  fs.utimesSync(decPath, stBefore.atime, stBefore.mtime);
  collectorMod.invalidateConfigCaches(decPath);
  const r2 = decorMod.readSidebarDecorationsStoreSync({ filePath: decPath });
  const firstScope = Object.values(r2.store.scopes)[0];
  assert.equal(firstScope.entries[cid].spec.attrs.title, 'Cache B', 'invalidateConfigCaches must evict decorations normalizedStoreCache');

  // 4) Corrupted store in reclaimSidebarDecorations: mode='orphans' must report DECORATIONS_STORE_CORRUPTED_UNQUARANTINED while mode='all' succeeds
  fs.writeFileSync(decPath, '{corrupted_json', 'utf8');
  decorMod.invalidateSidebarDecorationsCache(decPath);
  const scanner = storageStatsMod.createSessionStorageScanner({ appDataDir: appDir, stateDir });
  const orphanCorrupt = await scanner.reclaimSidebarDecorations({ mode: 'orphans', confirmed: true });
  assert.equal(orphanCorrupt.ok, false);
  assert.equal(orphanCorrupt.errorCode, 'DECORATIONS_STORE_CORRUPTED_UNQUARANTINED');

  const clearCorrupt = await scanner.reclaimSidebarDecorations({ mode: 'all', confirmed: true });
  assert.equal(clearCorrupt.ok, true, 'mode=all must still allow vault-backed cleanup of a corrupted file');
  assert.equal(fs.existsSync(decPath), false);
});

test('18. Real-world sidebar lifecycle: remount grace reset, live keepUnusedDataFor pending guard, cold-start scope migration, restoreRemovedSessions & object codeReviewIds', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'lifecycle-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cid = '18181818-1818-4181-8181-181818181818';
  const now = Date.now();
  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_life'
  });

  // A) Cold-start anon -> concrete accountScopeKey migrates live-observed badge even after native row scrolls away
  const dom1 = createMiniDom();
  const host1 = buildSidebarHostDom({
    doc: dom1.doc,
    summaries: {
      [cid]: {
        summary: 'PR Object Session',
        lastUserInputTime: now,
        codeReviewIds: [{ owner: 'elvisc06', repo: 'antigravity-context-viewer', number: 579 }]
      }
    },
    mountedRows: [{ id: cid, title: 'PR Object Session', withPrIcon: true, prLabel: 'PR #579' }]
  });
  let dynAcct = '';
  const ctrl1 = AGSidebarRecent.createSidebarRecentController({
    document: dom1.doc,
    window: dom1.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    getAccountScopeKey: () => dynAcct,
    decorPersistDebounceMs: 0,
    hydratedDecorGraceMs: 80
  });
  ctrl1.start();
  await new Promise((r) => setTimeout(r, 20));
  ctrl1.syncAll();
  await ctrl1.flushDecorationsPersistNow();

  // Scroll native row away BEFORE accountScopeKey resolves
  const nativeRow1 = host1.virtualInner
    .querySelectorAll('[data-testid="conversation-row-sidebar"]')
    .find((el) => el.getAttribute('data-ag-sbr-row') !== 'true' && el.getAttribute('data-cascade-id') === cid);
  assert.ok(nativeRow1, 'Native row must exist before scroll-away');
  nativeRow1.parentElement.remove();

  // Now quota/overview resolves concrete accountScopeKey!
  dynAcct = 'acct_resolved_late';
  ctrl1.setAccountScopeKey('acct_resolved_late');
  await new Promise((r) => setTimeout(r, 30));
  await ctrl1.flushDecorationsPersistNow();

  const resolvedDisk = backend({ action: 'load', accountScopeKey: 'acct_resolved_late' });
  assert.ok(resolvedDisk.entries[cid], 'Live badge observed during cold-start before accountScopeKey resolved must persist into resolved account scope');
  assert.ok(resolvedDisk.entries[cid].prFingerprint.startsWith('p1_'), 'Object-shaped codeReviewIds must compute valid p1_ fingerprint');

  // B) Live-observed row remounting while githubApi is pending (keepUnusedDataFor: 60s) must NOT lose badge or wipe disk
  host1.storeState.githubApi.queries = { q1: { status: 'pending' } };
  const remountWrap = dom1.doc.createElement('div');
  remountWrap.setAttribute('data-index', '3');
  const remountRow = dom1.doc.createElement('div');
  remountRow.setAttribute('data-testid', 'conversation-row-sidebar');
  remountRow.setAttribute('data-cascade-id', cid);
  remountWrap.appendChild(remountRow);
  host1.virtualInner.appendChild(remountWrap);
  ctrl1.syncAll();
  await ctrl1.flushDecorationsPersistNow();
  assert.ok(ctrl1.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Live PR badge must survive remount while githubApi query is pending');
  assert.ok(backend({ action: 'load', accountScopeKey: 'acct_resolved_late' }).entries[cid], 'Disk cache must not be wiped while githubApi query is pending');

  // C) markSessionArchivedOrDeleted + restoreRemovedSessions re-hydrates PR badge
  remountWrap.remove();
  ctrl1.markSessionArchivedOrDeleted(cid);
  assert.equal(ctrl1.getState().decorationCacheSize, 0);
  ctrl1.restoreRemovedSessions(cid);
  await new Promise((r) => setTimeout(r, 30));
  ctrl1.syncAll();
  assert.ok(ctrl1.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'restoreRemovedSessions must re-hydrate PR badge from backend');
  ctrl1.dispose();

  // D) Hydrated row remount after unmount resets firstMissingNativeAt for a fresh grace window
  const dom2 = createMiniDom();
  const host2 = buildSidebarHostDom({
    doc: dom2.doc,
    summaries: {
      [cid]: {
        summary: 'PR Object Session',
        lastUserInputTime: now,
        codeReviewIds: [{ owner: 'elvisc06', repo: 'antigravity-context-viewer', number: 579 }]
      }
    },
    mountedRows: [{ id: cid, title: 'PR Object Session', withPrIcon: false }]
  });
  const ctrl2 = AGSidebarRecent.createSidebarRecentController({
    document: dom2.doc,
    window: dom2.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_resolved_late',
    decorPersistDebounceMs: 0,
    hydratedDecorGraceMs: 90
  });
  ctrl2.start();
  await ctrl2.hydrateDecorationsNow();
  // Mount briefly (starts grace timer), then scroll away before grace expires
  ctrl2.syncAll();
  assert.ok(ctrl2.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`));
  const rowWrap2 = host2.virtualInner
    .querySelectorAll('[data-testid="conversation-row-sidebar"]')
    .find((el) => el.getAttribute('data-ag-sbr-row') !== 'true' && el.getAttribute('data-cascade-id') === cid)
    ?.parentElement;
  assert.ok(rowWrap2, 'Native row wrapper must exist in host2');
  rowWrap2.remove();
  ctrl2.syncAll(); // unmounted -> resets firstMissingNativeAt = 0

  // Wait LONGER than hydratedDecorGraceMs while unmounted, then remount without icon yet
  await new Promise((r) => setTimeout(r, 120));
  host2.virtualInner.appendChild(rowWrap2);
  ctrl2.syncAll();
  assert.ok(
    ctrl2.getSectionEl().querySelector(`[data-cascade-id="${cid}"] [data-testid="ag-sbr-decor-mirror"] svg`),
    'Hydrated row remounting after scroll-away must get a fresh grace window instead of immediate eviction'
  );
  ctrl2.dispose();

  // E) Global lostLiveDecorCount >= 2 (e.g. native Decorations switch turned off without Redux flag)
  // clears BOTH live & hydrated in-memory badges so off-screen badges don't linger, WITHOUT wiping disk cache
  const cidOff = '18181818-1818-4181-8181-181818181819';
  const cidLive1 = '18181818-1818-4181-8181-181818181820';
  const cidLive2 = '18181818-1818-4181-8181-181818181821';
  backend({
    action: 'upsertBatch',
    accountScopeKey: 'acct_global_hide',
    entries: [{ cascadeId: cidOff, spec: makeSamplePrSpec('Offscreen PR'), observedAt: now }]
  });
  const dom3 = createMiniDom();
  const host3 = buildSidebarHostDom({
    doc: dom3.doc,
    summaries: {
      [cidOff]: { summary: 'Offscreen', lastUserInputTime: now },
      [cidLive1]: { summary: 'Live 1', lastUserInputTime: now - 10 },
      [cidLive2]: { summary: 'Live 2', lastUserInputTime: now - 20 }
    },
    mountedRows: [
      { id: cidLive1, title: 'Live 1', withPrIcon: true },
      { id: cidLive2, title: 'Live 2', withPrIcon: true }
    ]
  });
  const ctrl3 = AGSidebarRecent.createSidebarRecentController({
    document: dom3.doc,
    window: dom3.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_global_hide',
    decorPersistDebounceMs: 0
  });
  ctrl3.start();
  await ctrl3.hydrateDecorationsNow();
  ctrl3.syncAll();
  await ctrl3.flushDecorationsPersistNow();
  assert.equal(ctrl3.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length, 3);

  // Remove status-icon-stack from both live mounted rows simultaneously
  for (const stEl of host3.virtualInner.querySelectorAll('[data-testid="status-icon-stack"]')) {
    stEl.remove();
  }
  ctrl3.syncAll();
  await ctrl3.flushDecorationsPersistNow();
  assert.equal(
    ctrl3.getSectionEl().querySelectorAll('[data-testid="ag-sbr-decor-mirror"]').length,
    0,
    'Global hide (>=2 live decorations lost) must also clear off-screen hydrated mirrors from memory'
  );
  const diskAfterGlobalHide = backend({ action: 'load', accountScopeKey: 'acct_global_hide' });
  assert.ok(diskAfterGlobalHide.entries[cidOff], 'Global hide must NOT erase persisted disk cache for off-screen rows');
  ctrl3.dispose();
});

test('19. Redux githubApi.queries fulfilled fallback synthesizes generic SVG badges for unmounted rows, persists safely with zero private PR text, and yields to authoritative native DOM', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'redux-gh-fallback-state');
  fs.mkdirSync(stateDir, { recursive: true });

  const cidOpen = '19191919-1919-4191-8191-191919191901';
  const cidDraft = '19191919-1919-4191-8191-191919191902';
  const cidMerged = '19191919-1919-4191-8191-191919191903';
  const cidClosed = '19191919-1919-4191-8191-191919191904';
  const cidUnavail = '19191919-1919-4191-8191-191919191905';
  const now = Date.now();

  const summaries = {
    [cidOpen]: {
      summary: 'Open PR session',
      lastUserInputTime: now - 1000,
      workspaceUri: 'file:///d:/secret-workspace/private-monorepo',
      codeReviewIds: ['https://github.com/secret-org/private-monorepo/pull/401']
    },
    [cidDraft]: {
      summary: 'Draft PR session',
      lastUserInputTime: now - 2000,
      codeReviewIds: [{ owner: 'secret-org', repo: 'private-monorepo', number: 402 }]
    },
    [cidMerged]: {
      summary: 'Merged PR session',
      lastUserInputTime: now - 3000,
      codeReviewIds: ['https://github.com/secret-org/private-monorepo/pull/403']
    },
    [cidClosed]: {
      summary: 'Closed PR session',
      lastUserInputTime: now - 4000,
      codeReviewIds: ['https://github.com/secret-org/private-monorepo/pull/404']
    },
    [cidUnavail]: {
      summary: 'Unavailable PR session',
      lastUserInputTime: now - 5000,
      codeReviewIds: ['https://github.com/secret-org/private-monorepo/pull/405']
    }
  };

  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_gh_fallback',
    backendAccountScopeKey: 'acct_gh'
  });

  const dom = createMiniDom();
  const host = buildSidebarHostDom({
    doc: dom.doc,
    summaries,
    mountedRows: [],
    githubQueries: {
      'getGitHubPrStatuses(batch)': {
        status: 'fulfilled',
        fulfilledTimeStamp: now,
        data: {
          statuses: [
            {
              url: 'https://github.com/secret-org/private-monorepo/pull/401',
              reviewState: 'open',
              title: 'TOP_SECRET_PR_TITLE_401',
              owner: 'secret-org',
              repo: 'private-monorepo'
            },
            {
              owner: 'secret-org',
              repo: 'private-monorepo',
              number: 402,
              state: 'OPEN',
              isDraft: true,
              title: 'TOP_SECRET_DRAFT_402'
            },
            {
              url: 'https://github.com/secret-org/private-monorepo/pull/405',
              unavailableMessage: 'GitHub rate limit exceeded'
            }
          ]
        }
      },
      'getSinglePr(403)': {
        status: 'fulfilled',
        fulfilledTimeStamp: now,
        originalArgs: 'https://github.com/secret-org/private-monorepo/pull/403',
        data: { reviewState: 'MERGED', title: 'TOP_SECRET_MERGED_403' }
      },
      'getPrMap(404)': {
        status: 'fulfilled',
        fulfilledTimeStamp: now,
        data: {
          'https://github.com/secret-org/private-monorepo/pull/404': {
            reviewState: 'closed',
            title: 'TOP_SECRET_CLOSED_404'
          }
        }
      }
    }
  });

  const subscribers = new Set();
  host.reduxStore.subscribe = (fn) => {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  };
  const notifyStore = () => {
    for (const fn of Array.from(subscribers)) fn();
  };

  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 10,
    decorationsBackend: backend,
    accountScopeKey: 'acct_gh',
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await ctrl.hydrateDecorationsNow();
  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();

  const sec = ctrl.getSectionEl();
  const mirrorOpen = sec.querySelector(`[data-cascade-id="${cidOpen}"] [data-testid="ag-sbr-decor-mirror"]`);
  const mirrorDraft = sec.querySelector(`[data-cascade-id="${cidDraft}"] [data-testid="ag-sbr-decor-mirror"]`);
  const mirrorMerged = sec.querySelector(`[data-cascade-id="${cidMerged}"] [data-testid="ag-sbr-decor-mirror"]`);
  const mirrorClosed = sec.querySelector(`[data-cascade-id="${cidClosed}"] [data-testid="ag-sbr-decor-mirror"]`);
  const mirrorUnavail = sec.querySelector(`[data-cascade-id="${cidUnavail}"] [data-testid="ag-sbr-decor-mirror"]`);

  assert.equal(mirrorOpen?.getAttribute('data-state'), 'open', 'Unmounted open PR row must render synthesized open badge');
  assert.equal(mirrorOpen?.querySelector('svg')?.getAttribute('stroke'), '#22c55e');
  assert.equal(mirrorDraft?.getAttribute('data-state'), 'draft', 'Unmounted draft PR row must render synthesized draft badge');
  assert.equal(mirrorDraft?.querySelector('svg')?.getAttribute('stroke'), '#9ca3af');
  assert.equal(mirrorMerged?.getAttribute('data-state'), 'merged', 'Unmounted merged PR row must render synthesized merged badge');
  assert.equal(mirrorMerged?.querySelector('svg')?.getAttribute('stroke'), '#a855f7');
  assert.equal(mirrorClosed?.getAttribute('data-state'), 'closed', 'Unmounted closed PR row must render synthesized closed badge');
  assert.equal(mirrorClosed?.querySelector('svg')?.getAttribute('stroke'), '#ef4444');
  assert.equal(mirrorUnavail, null, 'PR entry with unavailableMessage and no valid reviewState must NOT synthesize a badge');

  // Verify zero private PR text leaked to disk
  const diskPath = path.join(stateDir, decorMod.SIDEBAR_DECORATIONS_FILENAME);
  assert.equal(fs.existsSync(diskPath), true, 'Synthesized PR badges must persist to scope-isolated disk store');
  const rawDisk = fs.readFileSync(diskPath, 'utf8');
  for (const forbidden of ['TOP_SECRET', 'secret-org', 'private-monorepo', 'pull/401', 'pull/402', 'pull/403', 'pull/404', '401', '402']) {
    assert.equal(rawDisk.includes(forbidden), false, `Persisted disk file must NOT contain private PR metadata: ${forbidden}`);
  }

  // Redux state transition (open -> merged) auto-syncs via Redux subscriber even when trajectorySummaries is unchanged
  host.storeState.githubApi.queries = {
    ...host.storeState.githubApi.queries,
    'getGitHubPrStatuses(batch)': {
      status: 'fulfilled',
      fulfilledTimeStamp: now + 5000,
      data: {
        statuses: [
          { url: 'https://github.com/secret-org/private-monorepo/pull/401', reviewState: 'merged' }
        ]
      }
    }
  };
  notifyStore();
  await new Promise((r) => setTimeout(r, 40));
  await ctrl.flushDecorationsPersistNow();
  const mirrorOpenAfterMerge = sec.querySelector(`[data-cascade-id="${cidOpen}"] [data-testid="ag-sbr-decor-mirror"]`);
  assert.equal(mirrorOpenAfterMerge?.getAttribute('data-state'), 'merged', 'Redux reviewState transition must update synthesized badge automatically');

  // Native DOM remains authoritative when mounted WITH status-icon-stack
  const nativeWrap = dom.doc.createElement('div');
  nativeWrap.setAttribute('data-index', '3');
  const nativeRow = dom.doc.createElement('div');
  nativeRow.setAttribute('data-testid', 'conversation-row-sidebar');
  nativeRow.setAttribute('data-cascade-id', cidOpen);
  const stack = dom.doc.createElement('div');
  stack.setAttribute('data-testid', 'status-icon-stack');
  stack.setAttribute('title', 'Native PR Badge');
  const nativeSvg = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  nativeSvg.setAttribute('viewBox', '0 0 16 16');
  nativeSvg.setAttribute('width', '14');
  nativeSvg.setAttribute('height', '14');
  const nativePath = dom.doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  nativePath.setAttribute('d', 'M2 2L14 14');
  nativePath.setAttribute('stroke', '#38bdf8');
  nativeSvg.appendChild(nativePath);
  stack.appendChild(nativeSvg);
  nativeRow.appendChild(stack);
  nativeWrap.appendChild(nativeRow);
  host.virtualInner.appendChild(nativeWrap);

  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();
  const mirrorAuthoritative = sec.querySelector(`[data-cascade-id="${cidOpen}"] [data-testid="ag-sbr-decor-mirror"]`);
  assert.equal(mirrorAuthoritative?.getAttribute('title'), 'Native PR Badge', 'Mounted native status-icon-stack must override synthesized badge');
  assert.equal(mirrorAuthoritative?.querySelector('path')?.getAttribute('stroke'), '#38bdf8');

  // Even after native row scrolls away again, Redux fallback must NOT downgrade live native DOM badge back to synthesized
  nativeWrap.remove();
  ctrl.syncAll();
  const mirrorKeptNative = sec.querySelector(`[data-cascade-id="${cidOpen}"] [data-testid="ag-sbr-decor-mirror"]`);
  assert.equal(mirrorKeptNative?.getAttribute('title'), 'Native PR Badge', 'Live native DOM badge must not be downgraded by Redux fallback after scroll-away');

  // Mounted native row WITHOUT status-icon-stack (and no pending query) reconciles away synthesized badge instead of re-synthesizing it
  const emptyNativeWrap = dom.doc.createElement('div');
  emptyNativeWrap.setAttribute('data-index', '4');
  const emptyNativeRow = dom.doc.createElement('div');
  emptyNativeRow.setAttribute('data-testid', 'conversation-row-sidebar');
  emptyNativeRow.setAttribute('data-cascade-id', cidClosed);
  emptyNativeWrap.appendChild(emptyNativeRow);
  host.virtualInner.appendChild(emptyNativeWrap);

  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();
  assert.equal(
    sec.querySelector(`[data-cascade-id="${cidClosed}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Mounted native row without status-icon-stack must remain authoritative and clear synthesized badge'
  );
  ctrl.dispose();

  // Simulated restart with empty githubApi.queries and no mounted rows -> hydrated synthesized badges still render immediately!
  const domRestart = createMiniDom();
  buildSidebarHostDom({
    doc: domRestart.doc,
    summaries,
    mountedRows: [],
    githubQueries: {}
  });
  const ctrlRestart = AGSidebarRecent.createSidebarRecentController({
    document: domRestart.doc,
    window: domRestart.win,
    enabled: true,
    limit: 10,
    decorationsBackend: backend,
    accountScopeKey: 'acct_gh',
    decorPersistDebounceMs: 0
  });
  ctrlRestart.start();
  await ctrlRestart.hydrateDecorationsNow();
  ctrlRestart.syncAll();
  assert.ok(
    ctrlRestart.getSectionEl().querySelector(`[data-cascade-id="${cidDraft}"] [data-testid="ag-sbr-decor-mirror"] svg`),
    'Persisted synthesized draft PR badge must hydrate immediately after restart'
  );
  assert.equal(
    ctrlRestart.getSectionEl().querySelector(`[data-cascade-id="${cidClosed}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Reconciled closed row removed on native mount must stay cleared after restart'
  );
  ctrlRestart.dispose();
});

test('20. Host auth slice sign-out clears hostScopeToken & in-memory decorations without leaking stale PR queries or anon cache, while absent auth slice stays sticky', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'host-logout-state');
  fs.mkdirSync(stateDir, { recursive: true });

  const cidAlice = '20202020-2020-4202-8202-202020202001';
  const cidAnon = '20202020-2020-4202-8202-202020202002';
  const now = Date.now();

  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_host_logout'
  });

  // Pre-seed an old anonymous-bucket entry to ensure explicit sign-out does NOT backfill stale anon badges
  backend({
    action: 'upsertBatch',
    entries: [{ cascadeId: cidAnon, spec: makeSamplePrSpec('Old Anon PR'), observedAt: now - 10000 }]
  });

  const summaries = {
    [cidAlice]: {
      summary: 'Alice Private PR Session',
      lastUserInputTime: now - 1000,
      codeReviewIds: ['https://github.com/alice-org/private-app/pull/88']
    },
    [cidAnon]: {
      summary: 'Legacy Session',
      lastUserInputTime: now - 2000
    }
  };

  // Pure unit checks for resolveHostAuthIdentityFromState
  assert.deepEqual(
    AGSidebarRecent.resolveHostAuthIdentityFromState({ trajectorySummaries: { summaries } }),
    { hostUserToken: '', hostAuthExplicitEmpty: false },
    'Absent auth slice must have hostAuthExplicitEmpty=false'
  );
  assert.deepEqual(
    AGSidebarRecent.resolveHostAuthIdentityFromState({ auth: { loading: true, user: null } }),
    { hostUserToken: '', hostAuthExplicitEmpty: false },
    'Loading auth slice must not be treated as explicit logout'
  );
  assert.deepEqual(
    AGSidebarRecent.resolveHostAuthIdentityFromState({ auth: { user: null } }),
    { hostUserToken: '', hostAuthExplicitEmpty: true },
    'Explicit null user in auth slice must have hostAuthExplicitEmpty=true'
  );
  assert.deepEqual(
    AGSidebarRecent.resolveHostAuthIdentityFromState({ auth: { isAuthenticated: false, user: { email: 'alice@example.com' } } }),
    { hostUserToken: '', hostAuthExplicitEmpty: true },
    'isAuthenticated=false must override stale user field and signal explicit logout'
  );

  const dom = createMiniDom();
  const host = buildSidebarHostDom({
    doc: dom.doc,
    summaries,
    mountedRows: [{ id: cidAlice, title: 'Alice Private PR Session', withPrIcon: true, prLabel: 'Alice PR' }],
    authUser: { email: 'alice@example.com' },
    githubQueries: {
      'alicePr(88)': {
        status: 'fulfilled',
        fulfilledTimeStamp: now,
        originalArgs: 'https://github.com/alice-org/private-app/pull/88',
        data: { reviewState: 'open' }
      }
    }
  });
  const subscribers = new Set();
  host.reduxStore.subscribe = (fn) => {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  };
  const notifyStore = () => {
    for (const fn of Array.from(subscribers)) fn();
  };

  // Note: NO accountScopeKey provided — isolation relies on hostScopeToken from Redux auth slice
  const ctrl = AGSidebarRecent.createSidebarRecentController({
    document: dom.doc,
    window: dom.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    decorPersistDebounceMs: 0
  });
  ctrl.start();
  await new Promise((r) => setTimeout(r, 20));
  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();

  const sec = ctrl.getSectionEl();
  assert.ok(sec.querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"] svg`), 'Alice PR badge visible while signed in');
  const aliceHostToken = AGSidebarRecent.computeStableFingerprintHex('alice@example.com', 'hu_');
  const aliceDiskBefore = backend({ action: 'load', hostScopeToken: aliceHostToken });
  assert.ok(aliceDiskBefore.entries[cidAlice], 'Alice PR badge persisted in Alice hostScopeToken bucket');

  // Remove native row (scroll away), then simulate ABSENT auth slice (delete st.auth) -> must keep sticky hostScopeToken and badge!
  const aliceNativeRow = host.virtualInner
    .querySelectorAll('[data-testid="conversation-row-sidebar"]')
    .find((el) => el.getAttribute('data-ag-sbr-row') !== 'true' && el.getAttribute('data-cascade-id') === cidAlice);
  aliceNativeRow?.parentElement?.remove();
  delete host.storeState.auth;
  ctrl.syncAll();
  assert.ok(
    sec.querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"] svg`),
    'Absent auth slice must NOT mistakenly trigger sign-out clear'
  );

  // Now simulate EXPLICIT SIGN-OUT: st.auth = { user: null } (even while stale githubApi.queries still holds Alice PR!)
  host.storeState.auth = { user: null };
  notifyStore();
  await new Promise((r) => setTimeout(r, 40));
  ctrl.syncAll();
  await ctrl.flushDecorationsPersistNow();

  assert.equal(ctrl.getState().decorationCacheSize, 0, 'Explicit sign-out must clear in-memory decorationCacheById');
  assert.equal(
    sec.querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Explicit sign-out must immediately hide Alice PR badge and not re-synthesize from stale githubApi.queries'
  );
  assert.equal(
    sec.querySelector(`[data-cascade-id="${cidAnon}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Explicit sign-out must not backfill unrelated anonymous-bucket entries'
  );
  // Anonymous disk bucket must NOT have received Alice's PR badge
  const anonDiskAfterLogout = backend({ action: 'load' });
  assert.equal(anonDiskAfterLogout.entries[cidAlice], undefined, 'Alice PR badge must never leak into anonymous bucket on sign-out');

  // Now Bob signs in (st.auth = { user: { email: 'bob@example.com' } }) with clean githubApi -> Bob sees zero Alice badges
  host.storeState.githubApi.queries = {};
  host.storeState.auth = { user: { email: 'bob@example.com' } };
  notifyStore();
  await new Promise((r) => setTimeout(r, 40));
  ctrl.syncAll();
  assert.equal(
    sec.querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Bob signing in after Alice sign-out must never see Alice decorations'
  );

  ctrl.dispose();
});

test('21. Security & anti-cross-contamination hardening: mounted-row sign-out never leaks into anon bucket, account clear never backfills anon, and repo URL/shorthand labels are redacted', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'sec-hardening-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const cidAlice = '21212121-2121-4212-8212-212121212101';
  const cidAnon = '21212121-2121-4212-8212-212121212102';
  const now = Date.now();
  const backend = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_sec_hardening'
  });

  // Pre-seed anon bucket entry
  backend({
    action: 'upsertBatch',
    entries: [{ cascadeId: cidAnon, spec: makeSamplePrSpec('Anon Cached PR'), observedAt: now - 5000 }]
  });

  // (a) Alice signs out while her native DOM row is STILL mounted -> must NOT re-scrape or leak into anon disk bucket
  const dom1 = createMiniDom();
  const host1 = buildSidebarHostDom({
    doc: dom1.doc,
    summaries: {
      [cidAlice]: { summary: 'Alice Live Row', lastUserInputTime: now, codeReviewIds: ['https://github.com/alice/secret/pull/1'] },
      [cidAnon]: { summary: 'Anon Row', lastUserInputTime: now - 1000 }
    },
    mountedRows: [{ id: cidAlice, title: 'Alice Live Row', withPrIcon: true, prLabel: 'Alice PR' }],
    authUser: { email: 'alice@example.com' }
  });
  const ctrl1 = AGSidebarRecent.createSidebarRecentController({
    document: dom1.doc,
    window: dom1.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    decorPersistDebounceMs: 0
  });
  ctrl1.start();
  await new Promise((r) => setTimeout(r, 20));
  ctrl1.syncAll();
  await ctrl1.flushDecorationsPersistNow();
  assert.ok(ctrl1.getSectionEl().querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"] svg`));

  // Sign out WITHOUT removing Alice's mounted native DOM row first
  host1.storeState.auth = { user: null };
  ctrl1.syncAll();
  await ctrl1.flushDecorationsPersistNow();

  assert.equal(ctrl1.getState().decorationCacheSize, 0, 'Sign-out with mounted native row must still keep decorationCacheById empty');
  assert.equal(
    ctrl1.getSectionEl().querySelector(`[data-cascade-id="${cidAlice}"] [data-testid="ag-sbr-decor-mirror"]`),
    null,
    'Mounted native row must not re-render Alice PR badge after explicit host sign-out'
  );
  const anonAfterSignOut = backend({ action: 'load' });
  assert.equal(anonAfterSignOut.entries[cidAlice], undefined, 'Mounted native row during sign-out must NEVER leak into anon disk bucket');
  // Manual hydrate while explicitly signed out must also skip anon backfill
  const hydWhileLoggedOut = await ctrl1.hydrateDecorationsNow();
  assert.equal(hydWhileLoggedOut.skippedUnauthenticated, true);
  assert.equal(ctrl1.getState().decorationCacheSize, 0);
  ctrl1.dispose();

  // Cold-start already in explicit unauthenticated state (st.auth = { user: null }) skips hydrating anon bucket
  const domCold = createMiniDom();
  const hostCold = buildSidebarHostDom({
    doc: domCold.doc,
    summaries: { [cidAnon]: { summary: 'Anon Row', lastUserInputTime: now } },
    mountedRows: []
  });
  hostCold.storeState.auth = { user: null };
  const ctrlCold = AGSidebarRecent.createSidebarRecentController({
    document: domCold.doc,
    window: domCold.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    decorPersistDebounceMs: 0
  });
  ctrlCold.start();
  await new Promise((r) => setTimeout(r, 25));
  ctrlCold.syncAll();
  assert.equal(ctrlCold.getState().decorationCacheSize, 0, 'Cold-start with explicit unauthenticated auth slice must not hydrate anon bucket');
  ctrlCold.dispose();

  // (b) setAccountScopeKey('') clearing an authenticated accountScopeKey must NOT backfill anon bucket
  const dom2 = createMiniDom();
  buildSidebarHostDom({
    doc: dom2.doc,
    summaries: { [cidAnon]: { summary: 'Anon Row', lastUserInputTime: now } },
    mountedRows: []
  });
  const ctrl2 = AGSidebarRecent.createSidebarRecentController({
    document: dom2.doc,
    window: dom2.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backend,
    accountScopeKey: 'acct_alice_only',
    decorPersistDebounceMs: 0
  });
  ctrl2.start();
  await ctrl2.hydrateDecorationsNow();
  ctrl2.setAccountScopeKey('');
  await new Promise((r) => setTimeout(r, 30));
  ctrl2.syncAll();
  assert.equal(ctrl2.getState().decorationCacheSize, 0, 'Clearing accountScopeKey from authenticated account to empty must not backfill anon bucket');
  ctrl2.dispose();

  // (c) Private repo URLs and owner/repo#123 shorthands in title/aria-label are stripped by both backend and frontend sanitizers
  const leakySpec = {
    attrs: {
      title: 'github.com/secret-org/private-monorepo/pull/401',
      'aria-label': 'secret-org/private-monorepo#401'
    },
    children: [
      {
        kind: 'svg',
        tag: 'svg',
        attrs: { viewBox: '0 0 16 16', width: '14', height: '14' },
        children: [{ kind: 'svg', tag: 'path', attrs: { d: 'M1 1L10 10' }, children: [] }]
      }
    ]
  };
  const backClean = decorMod.sanitizeDecorationSpec(leakySpec);
  const frontClean = AGSidebarRecent.sanitizeHydratedDecorationSpec(leakySpec);
  assert.equal(backClean?.spec?.attrs?.title, undefined, 'Backend sanitizer must strip github.com/owner/repo URLs from title');
  assert.equal(backClean?.spec?.attrs?.['aria-label'], undefined, 'Backend sanitizer must strip owner/repo#num from aria-label');
  assert.equal(frontClean?.spec?.attrs?.title, undefined, 'Frontend sanitizer must strip github.com/owner/repo URLs from title');
  assert.equal(frontClean?.spec?.attrs?.['aria-label'], undefined, 'Frontend sanitizer must strip owner/repo#num from aria-label');
  const benignClean = decorMod.sanitizeDecorationSpec(makeSamplePrSpec('Open PR #579'));
  assert.equal(benignClean?.spec?.attrs?.title, 'Open PR #579', 'Benign generic PR label must remain intact');
});

test('22. Redux fallback completeness, native->merged transition, skippedStaleIds retry safety & post-clearAll anti-resurrection', async (t) => {
  const tmpDir = makeTmpDir(t);
  const stateDir = path.join(tmpDir, 'redux-robustness-state');
  fs.mkdirSync(stateDir, { recursive: true });
  const now = Date.now();

  // (a) Parsing completeness: nested data.data preserves originalArgs, REST snake_case html_url+is_draft, >200 queries, newer unavailableMessage supersedes stale open
  const nestedRes = AGSidebarRecent.extractFulfilledGithubPrStatuses({
    qNested: {
      status: 'fulfilled',
      fulfilledTimeStamp: now,
      originalArgs: 'https://github.com/org/repo/pull/10',
      data: { data: { reviewState: 'merged' } }
    },
    qSnake: {
      status: 'fulfilled',
      fulfilledTimeStamp: now,
      data: { items: [{ html_url: 'https://github.com/org/repo/pull/11', state: 'OPEN', is_draft: true }] }
    },
    qOldOpen: {
      status: 'fulfilled',
      fulfilledTimeStamp: now - 5000,
      data: { statuses: [{ url: 'https://github.com/org/repo/pull/12', reviewState: 'open' }] }
    },
    qNewUnavail: {
      status: 'fulfilled',
      fulfilledTimeStamp: now,
      data: { statuses: [{ url: 'https://github.com/org/repo/pull/12', unavailableMessage: 'Rate limit exceeded' }] }
    }
  });
  assert.equal(nestedRes.prStatusByKey.get('https://github.com/org/repo/pull/10')?.reviewState, 'merged', 'Nested data.data must preserve single originalArgs fallbackRef');
  assert.equal(nestedRes.prStatusByKey.get('https://github.com/org/repo/pull/11')?.reviewState, 'draft', 'GitHub REST snake_case html_url + is_draft must parse as draft');
  assert.equal(nestedRes.prStatusByKey.get('https://github.com/org/repo/pull/12')?.unavailable, true, 'Newer unavailableMessage must supersede older open PR status');
  assert.equal(nestedRes.prStatusByKey.get('https://github.com/org/repo/pull/12')?.reviewState, '', 'Superseded unavailable entry must have empty reviewState');

  const manyQueries = {};
  for (let i = 0; i < 210; i += 1) {
    manyQueries[`old_${i}`] = {
      status: 'fulfilled',
      fulfilledTimeStamp: 1000 + i,
      data: { statuses: [{ url: `https://github.com/org/repo/pull/${1000 + i}`, reviewState: 'closed' }] }
    };
  }
  manyQueries.latest = {
    status: 'fulfilled',
    fulfilledTimeStamp: 999999,
    data: { statuses: [{ url: 'https://github.com/org/repo/pull/9999', reviewState: 'open' }] }
  };
  assert.equal(
    AGSidebarRecent.extractFulfilledGithubPrStatuses(manyQueries).prStatusByKey.get('https://github.com/org/repo/pull/9999')?.reviewState,
    'open',
    'Queries beyond index 200 must not be dropped oldest-first'
  );

  // (b) Native DOM captured while PR was 'open' upgrades to 'merged' across scroll-away AND across restart once Redux fulfills 'merged'
  const cidMerge = '22222222-2222-4222-8222-222222222201';
  const backendMerge = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir,
    profileKey: 'p_merge_upgrade',
    backendAccountScopeKey: 'acct_merge'
  });
  const dom1 = createMiniDom();
  const host1 = buildSidebarHostDom({
    doc: dom1.doc,
    summaries: {
      [cidMerge]: { summary: 'PR Transition', lastUserInputTime: now, codeReviewIds: ['https://github.com/org/repo/pull/501'] }
    },
    mountedRows: [{ id: cidMerge, title: 'PR Transition', withPrIcon: true, prLabel: 'Native Open PR', prColor: '#22c55e' }],
    githubQueries: {
      qOpen: {
        status: 'fulfilled',
        fulfilledTimeStamp: now,
        data: { statuses: [{ url: 'https://github.com/org/repo/pull/501', reviewState: 'open' }] }
      }
    }
  });
  const ctrl1 = AGSidebarRecent.createSidebarRecentController({
    document: dom1.doc,
    window: dom1.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backendMerge,
    accountScopeKey: 'acct_merge',
    decorPersistDebounceMs: 0
  });
  ctrl1.start();
  ctrl1.syncAll();
  await ctrl1.flushDecorationsPersistNow();

  const savedOpen = backendMerge({ action: 'load', accountScopeKey: 'acct_merge' });
  assert.equal(savedOpen.entries[cidMerge]?.reviewState, 'open', 'Native capture must persist safe reviewState enum');

  // Unmount native row -> Redux still says open -> native DOM badge stays preserved (not downgraded)
  const nativeRowWrap = host1.virtualInner
    .querySelectorAll('[data-testid="conversation-row-sidebar"]')
    .find((el) => el.getAttribute('data-ag-sbr-row') !== 'true' && el.getAttribute('data-cascade-id') === cidMerge)
    ?.parentElement;
  nativeRowWrap?.remove();
  ctrl1.syncAll();
  assert.equal(
    ctrl1.getSectionEl().querySelector(`[data-cascade-id="${cidMerge}"] [data-testid="ag-sbr-decor-mirror"]`)?.getAttribute('title'),
    'Native Open PR',
    'Unmounted native badge must stay intact while Redux reviewState is still open'
  );
  ctrl1.dispose();

  // Simulated restart where disk holds native 'open' badge, native row is unmounted, and Redux fulfills 'merged' -> must upgrade to merged!
  const dom2 = createMiniDom();
  buildSidebarHostDom({
    doc: dom2.doc,
    summaries: {
      [cidMerge]: { summary: 'PR Transition', lastUserInputTime: now, codeReviewIds: ['https://github.com/org/repo/pull/501'] }
    },
    mountedRows: [],
    githubQueries: {
      qMerged: {
        status: 'fulfilled',
        fulfilledTimeStamp: now + 5000,
        data: { statuses: [{ url: 'https://github.com/org/repo/pull/501', reviewState: 'merged' }] }
      }
    }
  });
  const ctrl2 = AGSidebarRecent.createSidebarRecentController({
    document: dom2.doc,
    window: dom2.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backendMerge,
    accountScopeKey: 'acct_merge',
    decorPersistDebounceMs: 0
  });
  ctrl2.start();
  await ctrl2.hydrateDecorationsNow();
  ctrl2.syncAll();
  await ctrl2.flushDecorationsPersistNow();
  const upgradedMirror = ctrl2.getSectionEl().querySelector(`[data-cascade-id="${cidMerge}"] [data-testid="ag-sbr-decor-mirror"]`);
  assert.equal(upgradedMirror?.getAttribute('data-state'), 'merged', 'Hydrated native open badge must upgrade to merged when Redux fulfills merged');
  assert.equal(upgradedMirror?.querySelector('svg')?.getAttribute('stroke'), '#a855f7');
  ctrl2.dispose();

  // (c) Backend skippedStaleIds must NOT poison persistedDecorSigById so post-watermark observations persist
  const cidSkew = '22222222-2222-4222-8222-222222222202';
  const skewDir = path.join(tmpDir, 'skew-state');
  fs.mkdirSync(skewDir, { recursive: true });
  decorMod.dispatchSidebarDecorationsAction(
    { action: 'clearAll', keepClearedWatermark: true },
    { stateDir: skewDir, profileKey: 'p_skew', nowMs: Date.now() + 60 }
  );
  const skewUpsertResponses = [];
  const backendSkew = (payload) => {
    const res = decorMod.dispatchSidebarDecorationsAction(payload, {
      stateDir: skewDir,
      profileKey: 'p_skew'
    });
    if (payload && payload.action === 'upsertBatch') skewUpsertResponses.push(res);
    return res;
  };
  const domSkew = createMiniDom();
  buildSidebarHostDom({
    doc: domSkew.doc,
    summaries: { [cidSkew]: { summary: 'Skew', lastUserInputTime: now } },
    mountedRows: [{ id: cidSkew, title: 'Skew', withPrIcon: true }]
  });
  const ctrlSkew = AGSidebarRecent.createSidebarRecentController({
    document: domSkew.doc,
    window: domSkew.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backendSkew,
    decorPersistDebounceMs: 0
  });
  ctrlSkew.start();
  ctrlSkew.syncAll();
  await ctrlSkew.flushDecorationsPersistNow();
  assert.ok(
    skewUpsertResponses.some((r) => Array.isArray(r.skippedStaleIds) && r.skippedStaleIds.includes(cidSkew)),
    'Initial pre-watermark upsert must report cidSkew in skippedStaleIds'
  );
  assert.equal(backendSkew({ action: 'load' }).entries[cidSkew], undefined, 'Entry must not be persisted before watermark passes');
  await new Promise((r) => setTimeout(r, 90));
  ctrlSkew.syncAll();
  await ctrlSkew.flushDecorationsPersistNow();
  assert.ok(backendSkew({ action: 'load' }).entries[cidSkew], 'After watermark passes, previously stale-skipped entry must persist cleanly');
  ctrlSkew.dispose();

  // (d) Clear All Cache event blocks stale pre-clear githubApi.queries from resurrecting onto disk, while newer post-clear queries work
  const cidClear = '22222222-2222-4222-8222-222222222203';
  const clearDir = path.join(tmpDir, 'clear-resurrect-state');
  fs.mkdirSync(clearDir, { recursive: true });
  const backendClear = (payload) => decorMod.dispatchSidebarDecorationsAction(payload, {
    stateDir: clearDir,
    profileKey: 'p_clear_gh',
    backendAccountScopeKey: 'acct_clear_gh'
  });
  const domClr = createMiniDom();
  const tPreClear = Date.now() - 5000;
  const hostClr = buildSidebarHostDom({
    doc: domClr.doc,
    summaries: { [cidClear]: { summary: 'Clear Test', lastUserInputTime: tPreClear, codeReviewIds: ['https://github.com/org/repo/pull/601'] } },
    mountedRows: [],
    githubQueries: {
      qPre: {
        status: 'fulfilled',
        fulfilledTimeStamp: tPreClear,
        data: { statuses: [{ url: 'https://github.com/org/repo/pull/601', reviewState: 'open' }] }
      }
    }
  });
  const ctrlClr = AGSidebarRecent.createSidebarRecentController({
    document: domClr.doc,
    window: domClr.win,
    enabled: true,
    limit: 5,
    decorationsBackend: backendClear,
    accountScopeKey: 'acct_clear_gh',
    decorPersistDebounceMs: 0
  });
  ctrlClr.start();
  ctrlClr.syncAll();
  await ctrlClr.flushDecorationsPersistNow();
  assert.ok(backendClear({ action: 'load', accountScopeKey: 'acct_clear_gh' }).entries[cidClear]);

  const clrRes = decorMod.dispatchSidebarDecorationsAction(
    { action: 'clearAll', removeFileWhenEmpty: true },
    { stateDir: clearDir, profileKey: 'p_clear_gh' }
  );
  domClr.win.dispatchEvent(new domClr.win.CustomEvent('ag:sidebar-decorations-changed', {
    detail: { mode: 'all', clearedAll: true, clearedAt: clrRes.clearedAt }
  }));
  await new Promise((r) => setTimeout(r, 30));
  ctrlClr.syncAll();
  await ctrlClr.flushDecorationsPersistNow();
  assert.equal(ctrlClr.getState().decorationCacheSize, 0, 'Pre-clear fulfilled githubApi query must NOT resurrect in-memory badge after Clear All');
  assert.equal(backendClear({ action: 'load', accountScopeKey: 'acct_clear_gh' }).entries[cidClear], undefined, 'Pre-clear fulfilled githubApi query must NOT re-write cleared disk file');

  // A genuinely fresh post-clear query (fulfilledTimeStamp > clearedAt) works again normally
  hostClr.storeState.githubApi.queries = {
    qPost: {
      status: 'fulfilled',
      fulfilledTimeStamp: clrRes.clearedAt + 1000,
      data: { statuses: [{ url: 'https://github.com/org/repo/pull/601', reviewState: 'merged' }] }
    }
  };
  ctrlClr.syncAll();
  await ctrlClr.flushDecorationsPersistNow();
  assert.equal(
    ctrlClr.getSectionEl().querySelector(`[data-cascade-id="${cidClear}"] [data-testid="ag-sbr-decor-mirror"]`)?.getAttribute('data-state'),
    'merged',
    'Fresh post-clear fulfilled query must synthesize and persist normally'
  );
  assert.ok(backendClear({ action: 'load', accountScopeKey: 'acct_clear_gh' }).entries[cidClear]);
  ctrlClr.dispose();
});
