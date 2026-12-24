'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const communityLounge = require('../src/renderer/community-lounge.js');

function execFileAsync(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve(stdout);
    });
  });
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function buildI18nBundleScript() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  return i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
    + '\nwindow.__TEST_I18N__ = { tForLang, t, PANEL_I18N };\n';
}

function createObservableMockEnv() {
  const observerInstances = [];

  class TrackingMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.connected = false;
      this.triggerCount = 0;
      this.disconnectCount = 0;
      observerInstances.push(this);
    }
    observe(target, opts = {}) {
      this.connected = true;
      this.targets.push({ target, opts: { ...opts } });
    }
    disconnect() {
      if (this.connected) this.disconnectCount += 1;
      this.connected = false;
      this.targets = [];
    }
    takeRecords() {
      return [];
    }
  }

  function notifyObservers(mutatedNode, kind, attrName = null) {
    for (const obs of observerInstances.slice()) {
      if (!obs.connected) continue;
      let matched = false;
      for (const entry of obs.targets) {
        const { target, opts } = entry;
        if (kind === 'childList' && opts.childList) {
          if (mutatedNode === target || (opts.subtree && target.contains(mutatedNode))) {
            matched = true;
            break;
          }
        } else if (kind === 'attributes' && opts.attributes) {
          const attrOk = !opts.attributeFilter || opts.attributeFilter.includes(attrName);
          if (attrOk && (mutatedNode === target || (opts.subtree && target.contains(mutatedNode)))) {
            matched = true;
            break;
          }
        }
      }
      if (matched) {
        obs.triggerCount += 1;
        obs.cb([{ type: kind, target: mutatedNode, attributeName: attrName }], obs);
      }
    }
  }

  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...cls) {
      for (const c of cls) if (c) this.set.add(c);
      this.sync();
    }
    remove(...cls) {
      for (const c of cls) this.set.delete(c);
      this.sync();
    }
    toggle(c, force) {
      if (force === true) this.set.add(c);
      else if (force === false) this.set.delete(c);
      else if (this.set.has(c)) this.set.delete(c);
      else this.set.add(c);
      this.sync();
      return this.set.has(c);
    }
    contains(c) {
      return this.set.has(c);
    }
    sync() {
      this.el._className = Array.from(this.set).join(' ');
    }
    setFromString(s) {
      this.set = new Set(String(s || '').split(/\s+/).filter(Boolean));
      this.el._className = Array.from(this.set).join(' ');
    }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    const parts = sel.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentNode;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        while (cur && (cur.nodeType !== 1 || !matchSimple(cur, parts[i]))) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    return matchSimple(el, sel);
  }

  function matchSimple(el, sel) {
    let rem = sel;
    const notRe = /:not\(([^)]+)\)/g;
    let nm;
    while ((nm = notRe.exec(sel)) !== null) {
      if (matchSimple(el, nm[1])) return false;
      rem = rem.replace(nm[0], '');
    }
    const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
    let m;
    const baseSel = rem;
    while ((m = attrRe.exec(baseSel)) !== null) {
      const [, attr, expected] = m;
      const actual = el.getAttribute(attr);
      if (actual == null) return false;
      if (expected !== undefined && actual !== expected) return false;
      rem = rem.replace(m[0], '');
    }
    const idM = rem.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rem = rem.replace(idM[0], '');
    }
    for (const cm of rem.matchAll(/\.([\w-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
      rem = rem.replace(cm[0], '');
    }
    const tag = rem.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  class MockNode {
    constructor(tag, doc, nodeType = 1) {
      this.tagName = String(tag || '').toUpperCase();
      this.nodeType = nodeType;
      this.ownerDocument = doc;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.capturedPointers = [];
      this.releasedPointers = [];
      this.style = {
        setProperty(k, v) {
          this[k] = String(v);
          notifyObservers(this._el, 'attributes', 'style');
        },
        removeProperty(k) {
          delete this[k];
          notifyObservers(this._el, 'attributes', 'style');
        },
        _el: null
      };
      this.style._el = this;
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 500;
      this.clientWidth = 260;
      this._customRect = null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode || null;
      }
      return false;
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.setAttribute('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) {
      this.classList.setFromString(v);
      notifyObservers(this, 'attributes', 'class');
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = v == null ? '' : String(v);
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      notifyObservers(this, 'attributes', k);
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) {
      this.attrs.delete(k);
      notifyObservers(this, 'attributes', k);
    }
    setPointerCapture(pointerId) {
      this.capturedPointers.push(pointerId);
    }
    releasePointerCapture(pointerId) {
      this.releasedPointers.push(pointerId);
    }
    getBoundingClientRect() {
      if (this._customRect) return this._customRect;
      return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight };
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const ch of child.children.slice()) this.appendChild(ch);
        child.children = [];
        return child;
      }
      if (child.parentNode && child.parentNode !== this) {
        const oldParent = child.parentNode;
        const idx = oldParent.children.indexOf(child);
        if (idx >= 0) oldParent.children.splice(idx, 1);
        notifyObservers(oldParent, 'childList');
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      this.children.push(child);
      notifyObservers(this, 'childList');
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this.nodeType === 1 ? this : null;
      this.children.splice(idx, 0, newNode);
      notifyObservers(this, 'childList');
      return newNode;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) {
        ch.parentNode = null;
        ch.parentElement = null;
      }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
      if (nodes.length === 0) notifyObservers(this, 'childList');
    }
    remove() {
      if (!this.parentNode) return;
      const oldParent = this.parentNode;
      const idx = oldParent.children.indexOf(this);
      if (idx >= 0) oldParent.children.splice(idx, 1);
      this.parentNode = null;
      this.parentElement = null;
      notifyObservers(oldParent, 'childList');
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        keyCode: ev.keyCode ?? 0,
        shiftKey: Boolean(ev.shiftKey),
        button: ev.button ?? 0,
        buttons: ev.buttons ?? 0,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType ?? 'mouse',
        isTrusted: ev.isTrusted !== undefined ? ev.isTrusted : false,
        clientX: ev.clientX ?? 0,
        clientY: ev.clientY ?? 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || this,
        stopped: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; }
      };
      let cur = this;
      while (cur && !event.stopped) {
        for (const fn of Array.from(cur.listeners.get(event.type) || [])) {
          fn(event);
        }
        cur = cur.parentNode;
      }
      if (!event.stopped && ev.bubbles !== false) {
        for (const fn of Array.from(this.ownerDocument.listeners.get(event.type) || [])) {
          fn(event);
        }
      }
      return event;
    }
    matches(selector) {
      return String(selector).split(',').map((s) => s.trim()).some((sel) => matchSingle(this, sel));
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.nodeType === 1 && ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const doc = {
    listeners: new Map(),
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return new MockNode(tag, doc, 1); },
    createElementNS(_ns, tag) { return new MockNode(tag, doc, 1); },
    createDocumentFragment() { return new MockNode('#fragment', doc, 11); },
    createTextNode(txt) {
      const n = new MockNode('#text', doc, 3);
      n._textContent = String(txt || '');
      return n;
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of n.children) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        key: ev.key,
        keyCode: ev.keyCode ?? 0,
        isComposing: Boolean(ev.isComposing),
        target: ev.target || doc.body,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; }
      };
      for (const fn of Array.from(this.listeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    }
  };
  doc.documentElement = new MockNode('html', doc, 1);
  doc.head = new MockNode('head', doc, 1);
  doc.body = new MockNode('body', doc, 1);
  doc.documentElement.children.push(doc.head, doc.body);
  doc.head.parentNode = doc.documentElement;
  doc.body.parentNode = doc.documentElement;

  const rafQueue = [];
  let nextRafId = 1;
  const winListeners = new Map();
  const storageMap = new Map();
  const storage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); }
  };

  class MockPointerEvent {
    constructor(type, init = {}) {
      Object.assign(this, {
        type,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        buttons: 1,
        clientX: 0,
        clientY: 0,
        isTrusted: false
      }, init);
    }
  }

  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 820,
    MutationObserver: TrackingMutationObserver,
    PointerEvent: MockPointerEvent,
    localStorage: storage,
    getComputedStyle() {
      return { backgroundColor: 'rgb(20, 22, 26)', color: 'rgb(229, 231, 235)' };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const event = {
        type: ev.type,
        button: ev.button ?? 0,
        buttons: ev.buttons ?? 0,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType ?? 'mouse',
        isTrusted: ev.isTrusted !== undefined ? ev.isTrusted : false,
        clientX: ev.clientX ?? 0,
        clientY: ev.clientY ?? 0,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { }
      };
      for (const fn of Array.from(winListeners.get(event.type) || [])) {
        fn(event);
      }
      return event;
    },
    listenerCount(type) {
      return winListeners.get(type)?.size || 0;
    },
    flushRafs() {
      let guard = 0;
      while (rafQueue.length && guard < 20) {
        guard += 1;
        const batch = rafQueue.splice(0, rafQueue.length);
        for (const item of batch) item.cb(Date.now());
      }
    }
  };

  function buildSidebar(tag) {
    const sidebar = doc.createElement('div');
    sidebar.className = 'bg-sidebar';
    sidebar.setAttribute('data-tag', tag);
    sidebar.clientWidth = 256;
    const navItems = doc.createElement('div');
    navItems.setAttribute('data-testid', 'sidebar-navigation-items');
    for (const [tid, label] of [
      ['new-conversation-button', 'New Conversation'],
      ['automations-button', 'Automations'],
      ['plugins-button', 'Customizations']
    ]) {
      const row = doc.createElement('div');
      row.className = 'nav-row';
      const btn = doc.createElement('button');
      btn.setAttribute('data-testid', tid);
      btn.textContent = label;
      row.appendChild(btn);
      navItems.appendChild(row);
    }
    sidebar.appendChild(navItems);
    return { sidebar, navItems };
  }

  return { doc, win, storage, observerInstances, buildSidebar };
}

test('R19-11: bodyAnchorObserver disconnects immediately after sidebar mount, stays 0 triggers during 120Hz streaming, re-arms on detach, and themeObserver drops style', () => {
  const { doc, win, storage, observerInstances, buildSidebar } = createObservableMockEnv();

  const meterNode = doc.createElement('div');
  meterNode.id = 'ag-context-meter';
  meterNode.setAttribute('data-theme', 'dark');
  meterNode.setAttribute('data-panel-tone', 'dark');
  doc.body.appendChild(meterNode);

  const mainEl = doc.createElement('main');
  mainEl.clientWidth = 1024;
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  mainEl.appendChild(convView);
  doc.body.appendChild(mainEl);

  const ctrl = communityLounge.createCommunityLoungeController({
    document: doc,
    window: win,
    storage,
    lang: 'zh-CN',
    t: (k) => k
  });

  const bootMounted = ctrl.syncMount('zh-CN');
  assert.equal(bootMounted, false);
  assert.equal(ctrl.getState().bodyAnchorObserverActive, true);
  assert.equal(ctrl.getState().sidebarObserverActive, false);

  const themeObs = observerInstances.find((o) => o.targets.some((t) => t.target === meterNode));
  assert.ok(themeObs, 'themeObserver must observe #ag-context-meter');
  const meterObsEntry = themeObs.targets.find((t) => t.target === meterNode);
  assert.deepEqual(meterObsEntry.opts.attributeFilter, ['data-theme', 'data-panel-tone']);
  assert.equal(meterObsEntry.opts.attributeFilter.includes('style'), false);

  const themeTriggersBeforeStyle = themeObs.triggerCount;
  for (let i = 0; i < 60; i += 1) {
    meterNode.style.setProperty('width', `${300 + i}px`);
    meterNode.setAttribute('style', `transform: translate3d(${i}px, 0, 0)`);
  }
  assert.equal(themeObs.triggerCount, themeTriggersBeforeStyle);

  const bootBodyObs = observerInstances.find((o) => o.targets.some((t) => t.target === doc.body && t.opts.subtree === true));
  assert.ok(bootBodyObs && bootBodyObs.connected, 'bodyAnchorObserver must be connected during cold boot');

  const { sidebar: sidebar1 } = buildSidebar('s1');
  doc.body.insertBefore(sidebar1, mainEl);
  win.flushRafs();

  assert.ok(doc.getElementById('ag-sidebar-community-btn')?.isConnected);
  assert.equal(ctrl.getState().sidebarObserverActive, true);
  assert.equal(ctrl.getState().bodyAnchorObserverActive, false);
  assert.equal(bootBodyObs.connected, false);
  assert.ok(bootBodyObs.disconnectCount >= 1);

  const activeBodySubtreeObservers = observerInstances.filter(
    (o) => o.connected && o.targets.some((t) => t.target === doc.body && t.opts.subtree === true)
  );
  assert.equal(activeBodySubtreeObservers.length, 0);

  const sidebarObs1 = observerInstances.find(
    (o) => o.connected && o.targets.some((t) => t.target === sidebar1 && t.opts.subtree === true)
  );
  assert.ok(sidebarObs1, 'local sidebarObserver must observe mounted sidebar container');

  const syncCountBeforeStream = ctrl.getState().syncMountCount;
  const sidebarTriggersBeforeStream = sidebarObs1.triggerCount;
  const bootBodyTriggersBeforeStream = bootBodyObs.triggerCount;

  for (let i = 0; i < 240; i += 1) {
    const chunk = doc.createElement('p');
    chunk.textContent = `token-${i}`;
    convView.appendChild(chunk);
  }
  win.flushRafs();

  assert.equal(bootBodyObs.triggerCount, bootBodyTriggersBeforeStream);
  assert.equal(sidebarObs1.triggerCount, sidebarTriggersBeforeStream);
  assert.equal(ctrl.getState().syncMountCount, syncCountBeforeStream);

  sidebar1.remove();
  assert.equal(ctrl.getState().bodyAnchorObserverActive, true);
  const rearmedBodyObs = observerInstances.find(
    (o) => o.connected && o.targets.some((t) => t.target === doc.body && t.opts.subtree === true)
  );
  assert.ok(rearmedBodyObs, 'bodyAnchorObserver must temporarily re-arm after sidebar detaches');

  const { sidebar: sidebar2 } = buildSidebar('s2');
  doc.body.insertBefore(sidebar2, mainEl);
  win.flushRafs();

  assert.ok(sidebar2.contains(doc.getElementById('ag-sidebar-community-btn')));
  assert.equal(ctrl.getState().sidebarObserverActive, true);
  assert.equal(ctrl.getState().bodyAnchorObserverActive, false);
  assert.equal(rearmedBodyObs.connected, false);

  const syncCountAfterRebind = ctrl.getState().syncMountCount;
  const rearmedTriggersAfterRebind = rearmedBodyObs.triggerCount;
  for (let i = 0; i < 120; i += 1) {
    const chunk = doc.createElement('span');
    chunk.textContent = `post-rebind-${i}`;
    convView.appendChild(chunk);
  }
  win.flushRafs();

  assert.equal(rearmedBodyObs.triggerCount, rearmedTriggersAfterRebind);
  assert.equal(ctrl.getState().syncMountCount, syncCountAfterRebind);

  ctrl.destroy();
});

test('R19-12: floating drag, floating resize, and composer resizeGrip use single-channel PointerEvent with setPointerCapture and self-heal on buttons===0, pointercancel, lostpointercapture, and blur', () => {
  const { doc, win, storage, buildSidebar } = createObservableMockEnv();
  const { sidebar } = buildSidebar('s1');
  doc.body.appendChild(sidebar);

  const mockThreads = [
    {
      number: 161,
      kind: 'issue',
      state: 'open',
      rawState: 'open',
      title: 'General Lounge',
      body: 'Welcome',
      markdownBody: 'Welcome',
      author: 'tester',
      authorAssociation: 'MEMBER',
      labels: [],
      commentsCount: 0,
      reactionsCount: 0,
      reactions: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    }
  ];

  win.__AGContextMeterHostTransport = {
    invoke: async () => ({
      ok: true,
      threads: mockThreads,
      recentComments: [],
      openIssuesCount: 1,
      openPrsCount: 0,
      thread: mockThreads[0],
      comments: [],
      totalComments: 0,
      authReady: true,
      authLogin: 'tester'
    })
  };

  const ctrl = communityLounge.createCommunityLoungeController({
    document: doc,
    window: win,
    storage,
    lang: 'zh-CN',
    t: (k) => k
  });

  ctrl.syncMount('zh-CN');
  ctrl.detachToFloatingCard();

  const card = ctrl.getFloatingCardEl();
  assert.ok(card && !card.hidden);
  const dragHead = card.querySelector('[data-ag-fc-drag-handle="true"]');
  assert.ok(dragHead);

  const baseBlurCount = win.listenerCount('blur');

  dragHead.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 11, clientX: 100, clientY: 100 });
  assert.equal(win.listenerCount('pointermove'), 1);
  assert.equal(win.listenerCount('mousemove'), 0);
  assert.equal(win.listenerCount('mouseup'), 0);
  assert.deepEqual(dragHead.capturedPointers, [11]);
  assert.equal(card.classList.contains('is-dragging'), true);

  win.dispatchEvent({ type: 'pointermove', isTrusted: false, pointerType: 'mouse', buttons: 0, pointerId: 11, clientX: 140, clientY: 120 });
  win.flushRafs();
  assert.equal(card.classList.contains('is-dragging'), true);

  win.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 11, clientX: 160, clientY: 140 });
  assert.equal(card.classList.contains('is-dragging'), false);
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('blur'), baseBlurCount);
  assert.deepEqual(dragHead.releasedPointers, [11]);

  dragHead.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 12, clientX: 100, clientY: 100 });
  assert.equal(card.classList.contains('is-dragging'), true);
  win.dispatchEvent({ type: 'blur' });
  assert.equal(card.classList.contains('is-dragging'), false);
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('blur'), baseBlurCount);

  dragHead.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 13, clientX: 100, clientY: 100 });
  assert.equal(card.classList.contains('is-dragging'), true);
  dragHead.dispatchEvent({ type: 'lostpointercapture', pointerId: 13 });
  assert.equal(card.classList.contains('is-dragging'), false);
  assert.equal(win.listenerCount('pointermove'), 0);

  const resizeHandle = card.querySelector('.ag-cl-fc-resize');
  assert.ok(resizeHandle);

  resizeHandle.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 21, clientX: 400, clientY: 400 });
  assert.equal(win.listenerCount('pointermove'), 1);
  assert.equal(win.listenerCount('mousemove'), 0);
  assert.equal(win.listenerCount('mouseup'), 0);
  assert.deepEqual(resizeHandle.capturedPointers, [21]);
  assert.equal(card.classList.contains('is-dragging'), true);

  win.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 1, pointerId: 21, clientX: 460, clientY: 450 });
  win.flushRafs();
  assert.equal(card.classList.contains('is-dragging'), true);

  win.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 21, clientX: 480, clientY: 470 });
  assert.equal(card.classList.contains('is-dragging'), false);
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('blur'), baseBlurCount);
  assert.deepEqual(resizeHandle.releasedPointers, [21]);

  const resizeHandleAfterRerender = card.querySelector('.ag-cl-fc-resize');
  resizeHandleAfterRerender.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 22, clientX: 400, clientY: 400 });
  win.dispatchEvent({ type: 'pointercancel', pointerId: 22 });
  assert.equal(card.classList.contains('is-dragging'), false);
  assert.equal(win.listenerCount('pointermove'), 0);

  ctrl.closeFloatingCard();
  ctrl.openFullPage();
  const page = ctrl.getFullPageEl();
  assert.ok(page && !page.hidden);
  const composer = page.querySelector('.ag-cl-composer.is-rich');
  const grip = composer.querySelector('[data-testid="ag-cl-composer-resize-grip"]');
  assert.ok(grip);

  assert.equal(grip.listeners.get('pointermove')?.size || 0, 0);
  grip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 31, clientY: 500 });
  assert.equal(win.listenerCount('pointermove'), 1);
  assert.equal(win.listenerCount('mousemove'), 0);
  assert.deepEqual(grip.capturedPointers, [31]);
  assert.equal(composer.classList.contains('is-resizing'), true);

  win.dispatchEvent({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', buttons: 0, pointerId: 31, clientY: 420 });
  assert.equal(composer.classList.contains('is-resizing'), false);
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('blur'), baseBlurCount);
  assert.deepEqual(grip.releasedPointers, [31]);

  grip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 32, clientY: 500 });
  assert.equal(composer.classList.contains('is-resizing'), true);
  grip.dispatchEvent({ type: 'lostpointercapture', pointerId: 32 });
  assert.equal(composer.classList.contains('is-resizing'), false);
  assert.equal(win.listenerCount('pointermove'), 0);

  grip.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 33, clientY: 500 });
  assert.equal(composer.classList.contains('is-resizing'), true);
  win.dispatchEvent({ type: 'blur' });
  assert.equal(composer.classList.contains('is-resizing'), false);
  assert.equal(win.listenerCount('pointermove'), 0);

  ctrl.destroy();
});

test('R19-12: IME isComposing and keyCode 229 guards protect textarea, mediaUrlInput, quickTopicInput, danmakuInput, compact input, and global Escape', () => {
  const { doc, win, storage, buildSidebar } = createObservableMockEnv();
  const { sidebar } = buildSidebar('s1');
  doc.body.appendChild(sidebar);

  let postCalls = 0;
  let createCalls = 0;
  win.__AGContextMeterHostTransport = {
    invoke: async (route) => {
      if (route === '/community-lounge-post') postCalls += 1;
      if (route === '/community-lounge-create-issue') createCalls += 1;
      return { ok: true, threads: [], recentComments: [], comments: [] };
    }
  };
  const ctrl = communityLounge.createCommunityLoungeController({
    document: doc,
    window: win,
    storage,
    lang: 'zh-CN',
    t: (k) => k
  });

  ctrl.syncMount('zh-CN');
  ctrl.openFullPage();
  const page = ctrl.getFullPageEl();
  assert.ok(page && !page.hidden);

  const textarea = page.querySelector('textarea.ag-cl-md-editor');
  const composerForm = page.querySelector('.ag-cl-composer.is-rich');
  const mediaUrlInput = page.querySelector('[data-field="insert-media-url"]');
  const quickTopicInput = page.querySelector('[data-action="quick-new-topic-input"]');
  const danmakuInput = page.querySelector('[data-action="danmaku-input"]');
  assert.ok(textarea && composerForm && mediaUrlInput && quickTopicInput && danmakuInput);

  let composerSubmitEvents = 0;
  composerForm.addEventListener('submit', () => { composerSubmitEvents += 1; });

  textarea.value = '中文候选词';
  textarea.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  textarea.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(composerSubmitEvents, 0);

  textarea.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(composerSubmitEvents, 1);

  mediaUrlInput.value = 'https://example.com/demo.png';
  const beforeVal = textarea.value;
  const mediaImeEv1 = mediaUrlInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  const mediaImeEv2 = mediaUrlInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(mediaImeEv1.defaultPrevented, true);
  assert.equal(mediaImeEv2.defaultPrevented, true);
  assert.equal(textarea.value, beforeVal);

  const mediaNormalEv = mediaUrlInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(mediaNormalEv.defaultPrevented, true);
  assert.ok(textarea.value.includes('https://example.com/demo.png'));

  const quickIme1 = quickTopicInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  const quickIme2 = quickTopicInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  const quickNormal = quickTopicInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(quickIme1.defaultPrevented, true);
  assert.equal(quickIme2.defaultPrevented, true);
  assert.equal(quickNormal.defaultPrevented, false);

  const danmakuIme1 = danmakuInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  const danmakuIme2 = danmakuInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  const danmakuNormal = danmakuInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
  assert.equal(danmakuIme1.defaultPrevented, true);
  assert.equal(danmakuIme2.defaultPrevented, true);
  assert.equal(danmakuNormal.defaultPrevented, false);

  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(ctrl.getState().fullPageOpen, true);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.getState().fullPageOpen, true);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.getState().fullPageOpen, false);

  ctrl.detachToFloatingCard();
  const card = ctrl.getFloatingCardEl();
  const compactInput = card.querySelector('input.ag-cl-input');
  assert.ok(compactInput);
  const compactIme1 = compactInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true, keyCode: 13 });
  const compactIme2 = compactInput.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 229 });
  assert.equal(compactIme1.defaultPrevented, true);
  assert.equal(compactIme2.defaultPrevented, true);

  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(ctrl.getState().floatingOpen, true);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctrl.getState().floatingOpen, false);

  assert.equal(postCalls, 0);
  assert.equal(createCalls, 0);
  ctrl.destroy();
});

test('Chromium E2E: 120Hz streaming observer zero-storm, pointer blur/cancel recovery, and IME keyCode 229 protection', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('No Chromium/Edge executable available');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w19-pro6-e2e-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { } });

  const i18nFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nFile, buildI18nBundleScript(), 'utf8');
  const communityPath = path.join(ROOT, 'src', 'renderer', 'community-lounge.js');
  const htmlFile = path.join(tmp, 'e2e.html');

  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; box-sizing: border-box; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; }
    main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    [data-testid="conversation-view"] { flex: 1; padding: 12px; }
  </style>
  <script>
    window.__MO_RECORDS__ = [];
    const NativeMO = window.MutationObserver;
    window.MutationObserver = class InstrumentedMO extends NativeMO {
      constructor(cb) {
        const rec = { targets: [], connected: false, calls: 0 };
        super((muts, obs) => {
          rec.calls += 1;
          cb(muts, obs);
        });
        this.__rec = rec;
        window.__MO_RECORDS__.push(rec);
      }
      observe(target, opts) {
        this.__rec.connected = true;
        this.__rec.targets.push({ target, opts: Object.assign({}, opts) });
        return super.observe(target, opts);
      }
      disconnect() {
        this.__rec.connected = false;
        this.__rec.targets = [];
        return super.disconnect();
      }
    };
  </script>
  <script src="${pathToFileURL(i18nFile).href}"></script>
  <script src="${pathToFileURL(communityPath).href}"></script>
</head>
<body>
  <div id="ag-context-meter" data-theme="dark" data-panel-tone="dark"></div>
  <main><div data-testid="conversation-view"></div></main>
  <script>
    (async () => {
      const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT FAILED: ' + msg); };
      const waitFrames = (n = 3) => new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(fallback);
          resolve();
        };
        const fallback = setTimeout(finish, Math.max(80, n * 35));
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) finish();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      window.__AGContextMeterHostTransport = {
        invoke: async () => ({
          ok: true,
          threads: [{
            number: 161,
            kind: 'issue',
            state: 'open',
            rawState: 'open',
            title: 'General Lounge',
            body: 'Opening post',
            markdownBody: 'Opening post',
            author: 'tester',
            authorAssociation: 'MEMBER',
            labels: [],
            commentsCount: 0,
            reactionsCount: 0,
            reactions: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
          }],
          recentComments: [],
          openIssuesCount: 1,
          openPrsCount: 0,
          comments: [],
          totalComments: 0,
          authReady: true,
          authLogin: 'tester'
        })
      };

      const mkSidebar = (tag) => {
        const s = document.createElement('div');
        s.className = 'bg-sidebar';
        s.setAttribute('data-tag', tag);
        const nav = document.createElement('div');
        nav.setAttribute('data-testid', 'sidebar-navigation-items');
        for (const tid of ['new-conversation-button', 'automations-button', 'plugins-button']) {
          const r = document.createElement('div');
          const b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('data-testid', tid);
          b.textContent = tid;
          r.appendChild(b);
          nav.appendChild(r);
        }
        s.appendChild(nav);
        return s;
      };

      const meterNode = document.getElementById('ag-context-meter');
      const mainEl = document.querySelector('main');
      const convView = document.querySelector('[data-testid="conversation-view"]');

      const ctrl = window.AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        storage: window.localStorage,
        lang: 'zh-CN',
        t: (k, v) => window.__TEST_I18N__.tForLang('zh-CN', k, v)
      });

      assert(ctrl.syncMount('zh-CN') === false, 'cold boot without sidebar returns false');
      assert(ctrl.getState().bodyAnchorObserverActive === true, 'bodyAnchorObserver active on cold boot');

      const themeRec = window.__MO_RECORDS__.find((r) => r.targets.some((t) => t.target === meterNode));
      assert(themeRec, 'themeObserver must observe #ag-context-meter');
      const meterFilter = themeRec.targets.find((t) => t.target === meterNode).opts.attributeFilter;
      assert(JSON.stringify(meterFilter) === JSON.stringify(['data-theme', 'data-panel-tone']), 'meter attributeFilter must exclude style');

      const themeCallsBefore = themeRec.calls;
      for (let i = 0; i < 40; i += 1) {
        meterNode.style.width = (280 + i) + 'px';
      }
      await waitFrames(2);
      assert(themeRec.calls === themeCallsBefore, 'style changes on #ag-context-meter must produce 0 themeObserver triggers');

      const s1 = mkSidebar('1');
      document.body.insertBefore(s1, mainEl);
      await waitFrames(3);
      assert(document.getElementById('ag-sidebar-community-btn')?.isConnected, 'sidebar button mounted');
      assert(ctrl.getState().bodyAnchorObserverActive === false, 'bodyAnchorObserver disconnected after mount');

      const activeBodySubtree = window.__MO_RECORDS__.filter((r) => r.connected && r.targets.some((t) => t.target === document.body && t.opts.subtree === true));
      assert(activeBodySubtree.length === 0, 'zero active body subtree observers during streaming');

      const moCallsBeforeStream = window.__MO_RECORDS__.reduce((sum, r) => sum + r.calls, 0);
      for (let i = 0; i < 180; i += 1) {
        const p = document.createElement('p');
        p.textContent = 'stream-' + i;
        convView.appendChild(p);
        if (i % 20 === 19) await Promise.resolve();
      }
      await waitFrames(3);
      const moCallsAfterStream = window.__MO_RECORDS__.reduce((sum, r) => sum + r.calls, 0);
      assert(moCallsAfterStream === moCallsBeforeStream, 'all observers must have 0 callbacks during 180 streaming mutations, delta=' + (moCallsAfterStream - moCallsBeforeStream));

      s1.remove();
      await waitFrames(2);
      assert(ctrl.getState().bodyAnchorObserverActive === true, 'bodyAnchorObserver re-arms when sidebar detaches');

      const s2 = mkSidebar('2');
      document.body.insertBefore(s2, mainEl);
      await waitFrames(3);
      assert(s2.contains(document.getElementById('ag-sidebar-community-btn')), 'button re-mounted into replacement sidebar');
      assert(ctrl.getState().bodyAnchorObserverActive === false, 'bodyAnchorObserver disconnects again after re-mount');

      ctrl.detachToFloatingCard();
      await waitFrames(2);
      const card = document.getElementById('ag-community-floating-card');
      const head = card.querySelector('[data-ag-fc-drag-handle="true"]');
      head.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 5, clientX: 50, clientY: 50 }));
      assert(card.classList.contains('is-dragging'), 'drag starts');
      window.dispatchEvent(new Event('blur'));
      assert(!card.classList.contains('is-dragging'), 'window blur force-ends floating drag');

      const resizeHandle = card.querySelector('.ag-cl-fc-resize');
      resizeHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 6, clientX: 300, clientY: 300 }));
      assert(card.classList.contains('is-dragging'), 'resize starts');
      window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 6 }));
      assert(!card.classList.contains('is-dragging'), 'pointercancel force-ends floating resize');

      ctrl.closeFloatingCard();
      ctrl.openFullPage();
      await waitFrames(2);

      const page = document.getElementById('ag-community-lounge-page');
      const esc229 = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      Object.defineProperty(esc229, 'keyCode', { value: 229 });
      document.dispatchEvent(esc229);
      assert(ctrl.getState().fullPageOpen === true, 'Escape with keyCode 229 must not close full page');

      const grip = page.querySelector('[data-testid="ag-cl-composer-resize-grip"]');
      const composer = page.querySelector('.ag-cl-composer.is-rich');
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7, clientY: 500 }));
      assert(composer.classList.contains('is-resizing'), 'composer grip resize starts');
      window.dispatchEvent(new Event('blur'));
      assert(!composer.classList.contains('is-resizing'), 'window blur force-ends composer grip resize');

      ctrl.destroy();
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`, 'utf8');

  const dom = await execFileAsync(browser, [
    '--headless=new',
    '--no-first-run',
    '--disable-gpu',
    '--no-proxy-server',
    '--window-size=1280,820',
    '--user-data-dir=' + path.join(tmp, 'prof'),
    '--virtual-time-budget=15000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
  assert.equal(body, 'PASS', `E2E verification failed: ${body}`);
});
