'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const AGStatusPill = require(path.join(ROOT_DIR, 'src/renderer/status-pill.js'));
const AGTurnBranch = require(path.join(ROOT_DIR, 'src/renderer/turn-branch.js'));
const AGOrbPositioning = require(path.join(ROOT_DIR, 'src/renderer/orb-positioning.js'));

function createMockDom(opts = {}) {
  let rafSeq = 0;
  const rafQueue = new Map();
  let viewportW = Number(opts.width || 1280);
  let viewportH = Number(opts.height || 800);
  let screenX = Number(opts.screenX || 0);
  let screenY = Number(opts.screenY || 0);
  let reducedMotion = Boolean(opts.reducedMotion);
  let visibilityState = opts.visibilityState || 'visible';
  const winListeners = new Map();
  const docListeners = new Map();
  const counters = {
    getElementById: 0,
    getElementsByClassName: 0,
    querySelector: 0,
    querySelectorAll: 0,
    getBoundingClientRect: 0
  };

  function addListener(store, type, fn, capture = false) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture = false) {
    const key = `${type}:${Boolean(capture)}`;
    store.get(key)?.delete(fn);
  }

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _load(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _sync() {
      this._el._className = Array.from(this._set).join(' ');
      this._el._attrs.set('class', this._el._className);
    }
    add(...cs) {
      for (const c of cs) if (c) this._set.add(c);
      this._sync();
    }
    remove(...cs) {
      for (const c of cs) this._set.delete(c);
      this._sync();
    }
    contains(c) {
      return this._set.has(c);
    }
  }

  function matchSingleSelector(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel === '*') return true;
    let rest = sel;
    const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)")?(?:\s+i)?\]/g;
    let m;
    while ((m = attrRe.exec(sel)) !== null) {
      const [, attr, op, val] = m;
      const actual = el.getAttribute(attr);
      if (actual === null) return false;
      if (op === '=' && actual !== val) return false;
      if (op === '^=' && !actual.startsWith(val)) return false;
      if (op === '*=' && !actual.toLowerCase().includes(val.toLowerCase())) return false;
      if (op === '$=' && !actual.endsWith(val)) return false;
      rest = rest.replace(m[0], '');
    }
    const idM = rest.match(/#([\w-]+)/);
    if (idM) {
      if (el.id !== idM[1]) return false;
      rest = rest.replace(idM[0], '');
    }
    for (const cm of [...rest.matchAll(/\.([\w-]+)/g)]) {
      if (!el.classList.contains(cm[1])) return false;
      rest = rest.replace(cm[0], '');
    }
    const notM = rest.match(/:not\(\[([^\]]+)\]\)/);
    if (notM) {
      if (el.hasAttribute(notM[1])) return false;
      rest = rest.replace(notM[0], '');
    }
    const tagPart = rest.trim();
    if (tagPart && el.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    return true;
  }

  function matchComplexSelector(el, selector) {
    const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    return groups.some((group) => {
      const parts = group.split(/\s+/).filter(Boolean);
      if (!parts.length) return false;
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        if (parts[i] === '>') {
          const pSel = parts[i - 1];
          if (!cur || !matchSingleSelector(cur, pSel)) return false;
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
      this._html = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.type = '';
      this.tabIndex = this.tagName === 'BUTTON' ? 0 : -1;
      this.offsetWidth = 200;
      this.offsetHeight = 48;
      this.shadowRoot = null;
      this._rect = { left: 100, top: 40, width: 100, height: 28, right: 200, bottom: 68 };
      this._listeners = new Map();
      this.classList = new MockClassList(this);
      const styleMap = {};
      this.style = new Proxy(styleMap, {
        get(target, prop) {
          if (prop === 'setProperty') return (k, v) => { target[String(k)] = String(v); };
          if (prop === 'getPropertyValue') return (k) => target[String(k)] || '';
          if (prop === 'removeProperty') return (k) => { delete target[String(k)]; };
          return target[prop] ?? '';
        },
        set(target, prop, val) {
          target[prop] = val == null ? '' : String(val);
          return true;
        }
      });
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentNode || cur.parentElement || cur.host || null;
      }
      return false;
    }
    get id() { return this._id; }
    set id(v) { this._id = String(v || ''); this._attrs.set('id', this._id); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._load(this._className); this._attrs.set('class', this._className); }
    get firstElementChild() { return this.children[0] || null; }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = String(v ?? '');
      for (const ch of this.children) { ch.parentNode = null; ch.parentElement = null; }
      this.children = [];
      this._text = '';
    }
    attachShadow() {
      const sr = new MockElement('#shadow-root', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v ?? '');
      this._attrs.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this.classList._load(val);
    }
    getAttribute(k) {
      const key = String(k);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    removeAttribute(k) { this._attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      this.children.push(child);
      child.parentNode = this;
      child.parentElement = this.tagName === '#SHADOW-ROOT' ? null : this;
      return child;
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
    setRect(r) {
      this._rect = {
        left: r.left ?? 0,
        top: r.top ?? 0,
        width: r.width ?? 46,
        height: r.height ?? 46,
        right: (r.left ?? 0) + (r.width ?? 46),
        bottom: (r.top ?? 0) + (r.height ?? 46)
      };
    }
    getBoundingClientRect() {
      counters.getBoundingClientRect += 1;
      return { ...this._rect };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    matches(sel) { return matchComplexSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    _walkMatch(sel, stopOnFirst) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) {
            out.push(ch);
            if (stopOnFirst) return true;
          }
          if (walk(ch) && stopOnFirst) return true;
          if (ch.shadowRoot && walk(ch.shadowRoot) && stopOnFirst) return true;
        }
        return false;
      };
      walk(this);
      return out;
    }
    querySelectorAll(sel) { return this._walkMatch(sel, false); }
    querySelector(sel) { return this._walkMatch(sel, true)[0] || null; }
    addEventListener(type, fn, capture = false) {
      addListener(this._listeners, type, fn, capture);
    }
    removeEventListener(type, fn, capture = false) {
      removeListener(this._listeners, type, fn, capture);
    }
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || this,
        composedPath: () => [rawEv?.target || this, this],
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const fn of Array.from(this._listeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(this._listeners.get(`${ev.type}:false`) || [])) fn(ev);
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
  }

  const doc = {
    nodeType: 9,
    activeElement: null,
    get visibilityState() { return visibilityState; },
    set visibilityState(v) { visibilityState = v; },
    get hidden() { return visibilityState === 'hidden'; },
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) {
      counters.getElementById += 1;
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.id === id) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.body) || walk(doc.head);
    },
    getElementsByClassName(clsName) {
      counters.getElementsByClassName += 1;
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.classList?.contains?.(clsName)) out.push(ch);
          walk(ch);
        }
      };
      walk(doc.body);
      return out;
    },
    querySelector(sel) {
      counters.querySelector += 1;
      return doc.body._walkMatch(sel, true)[0] || doc.head._walkMatch(sel, true)[0] || null;
    },
    querySelectorAll(sel) {
      counters.querySelectorAll += 1;
      return [...doc.head._walkMatch(sel, false), ...doc.body._walkMatch(sel, false)];
    },
    addEventListener(type, fn, capture = false) { addListener(docListeners, type, fn, capture); },
    removeEventListener(type, fn, capture = false) { removeListener(docListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        target: rawEv?.target || doc.body,
        composedPath: () => [rawEv?.target || doc.body],
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const fn of Array.from(docListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(docListeners.get(`${ev.type}:false`) || [])) fn(ev);
      return true;
    },
    getListenerCount(type) {
      let total = 0;
      for (const [k, set] of docListeners.entries()) {
        if (!type || k.startsWith(`${type}:`)) total += set.size;
      }
      return total;
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    location: {
      protocol: 'http:',
      href: 'http://localhost/c/pane-left+pane-right?focused=pane-left',
      pathname: '/c/pane-left+pane-right',
      search: '?focused=pane-left',
      assignCalls: [],
      assign(url) {
        this.assignCalls.push(String(url));
      }
    },
    get innerWidth() { return viewportW; },
    set innerWidth(v) { viewportW = v; },
    get innerHeight() { return viewportH; },
    set innerHeight(v) { viewportH = v; },
    get screenX() { return screenX; },
    set screenX(v) { screenX = v; },
    get screenY() { return screenY; },
    set screenY(v) { screenY = v; },
    setTimeout,
    clearTimeout,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    matchMedia(query) {
      return {
        matches: /prefers-reduced-motion:\s*reduce/i.test(String(query || '')) ? reducedMotion : false,
        addEventListener() {},
        removeEventListener() {}
      };
    },
    addEventListener(type, fn, capture = false) { addListener(winListeners, type, fn, capture); },
    removeEventListener(type, fn, capture = false) { removeListener(winListeners, type, fn, capture); },
    dispatchEvent(rawEv) {
      const ev = {
        type: rawEv?.type || 'event',
        preventDefault() {},
        stopPropagation() {},
        ...rawEv
      };
      for (const fn of Array.from(winListeners.get(`${ev.type}:true`) || [])) fn(ev);
      for (const fn of Array.from(winListeners.get(`${ev.type}:false`) || [])) fn(ev);
      return true;
    }
  };

  function flushRaf(max = 10) {
    let count = 0;
    while (rafQueue.size > 0 && count < max) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        count += 1;
        cb(16 * count);
      }
    }
    return count;
  }

  function resetCounters() {
    for (const k of Object.keys(counters)) counters[k] = 0;
  }

  return {
    doc,
    win,
    rafQueue,
    counters,
    resetCounters,
    flushRaf,
    setViewport(w, h) { viewportW = w; viewportH = h; },
    setScreenPos(x, y) { screenX = x; screenY = y; }
  };
}

test('R16-07A-1: status-pill 归档后复用同一 menuCard 切至新会话必须复位归档按钮与隐藏旧横幅，并拦截跨会话过期异步回调', async () => {
  const env = createMockDom();
  const archiveCalls = [];
  const pendingResolvers = new Map();
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN',
    onArchive: (sid) => {
      archiveCalls.push(sid);
      return new Promise((resolve) => {
        pendingResolvers.set(sid, resolve);
      });
    }
  });
  env.doc.body.appendChild(ctrl.host);

  ctrl.sync({ sessionId: 'sess-A', status: 'in_progress' });
  ctrl.openMenu();
  const menuHost = ctrl.getMenuHost();
  const menuCardBefore = menuHost.shadowRoot.querySelector('.ag-sp-menu');
  const archBtn = menuHost.shadowRoot.querySelector('#ag-sp-archive-btn');
  const fb = menuHost.shadowRoot.querySelector('#ag-sp-feedback');

  assert.equal(archBtn.disabled, false);
  assert.equal(archBtn.getAttribute('aria-disabled'), 'false');

  archBtn.click();
  assert.equal(archBtn.disabled, true);
  assert.equal(archBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(fb.hidden, false);

  pendingResolvers.get('sess-A')({ ok: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(fb.hidden, false);
  assert.equal(fb.getAttribute('data-tone'), 'ok');
  assert.equal(fb.textContent, '已归档当前会话');

  ctrl.sync({ sessionId: 'sess-B', status: 'todo' });
  assert.equal(ctrl.getState().menuOpen, false);

  ctrl.openMenu();
  const menuCardAfter = menuHost.shadowRoot.querySelector('.ag-sp-menu');
  assert.strictEqual(menuCardAfter, menuCardBefore);
  assert.equal(archBtn.disabled, false);
  assert.equal(archBtn.getAttribute('aria-disabled'), 'false');
  assert.equal(fb.hidden, true);
  assert.equal(fb.textContent, '');

  archBtn.click();
  assert.deepEqual(archiveCalls, ['sess-A', 'sess-B']);
  assert.equal(archBtn.disabled, true);

  ctrl.sync({ sessionId: 'sess-C', status: 'draft' });
  ctrl.openMenu();
  assert.equal(archBtn.disabled, false);
  assert.equal(archBtn.getAttribute('aria-disabled'), 'false');
  assert.equal(fb.hidden, true);

  pendingResolvers.get('sess-B')({ ok: true, message: '旧会话 B 归档完成' });
  await new Promise((r) => setImmediate(r));
  assert.equal(ctrl.getState().menuOpen, true);
  assert.equal(archBtn.disabled, false);
  assert.equal(archBtn.getAttribute('aria-disabled'), 'false');
  assert.equal(fb.hidden, true);
  assert.equal(fb.textContent, '');

  ctrl.destroy();
});

test('R16-07A-2: status-pill syncPillPageHidden 最小化坐标阈值升级至 <= -30000，保护左侧三联 4K 副屏不被误判隐藏', () => {
  assert.equal(AGStatusPill.MINIMIZED_SCREEN_COORD_THRESHOLD, -30000);
  const env = createMockDom({ screenX: -11520, screenY: 0 });
  const ctrl = AGStatusPill.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark',
    langPref: 'zh',
    pluginLang: 'zh-CN'
  });
  env.doc.body.appendChild(ctrl.host);
  const rootBox = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');

  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');

  env.setScreenPos(-15360, -10800);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');

  env.setScreenPos(-32000, -32000);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'true');

  env.setScreenPos(-11520, 0);
  env.win.dispatchEvent({ type: 'focus' });
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'false');

  ctrl.destroy();
});

test('R16-07B-1: turn-branch openExistingFork 无 Router 回退 location.assign 完整保留双栏路由与 focused 参数', async () => {
  const env = createMockDom();
  const ctrlWithLayout = AGTurnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: (k) => k,
    parseLayout: () => ({ panes: ['pane-left', 'pane-right'] })
  });

  env.win.location.search = '?focused=pane-left&q=legacy&tab=chat';
  const resLeft = await ctrlWithLayout.openExistingFork({
    sourceCascadeId: 'pane-left',
    newCascadeId: 'fork-left-9',
    newProjectId: 'proj-alpha'
  });
  assert.equal(resLeft.ok, true);
  assert.equal(resLeft.viaLocationAssign, true);
  assert.equal(resLeft.inSplit, true);
  assert.equal(env.win.location.assignCalls.length, 1);
  const urlLeft = env.win.location.assignCalls[0];
  assert.ok(urlLeft.startsWith('/c/fork-left-9+pane-right?'), urlLeft);
  const leftParams = new URLSearchParams(urlLeft.split('?')[1]);
  assert.equal(leftParams.get('focused'), 'fork-left-9');
  assert.equal(leftParams.get('project'), 'proj-alpha');
  assert.equal(leftParams.has('q'), false);
  assert.equal(leftParams.get('tab'), 'chat');
  ctrlWithLayout.dispose();

  env.win.location.assignCalls.length = 0;
  env.win.location.pathname = '/c/pane-left+pane-right';
  env.win.location.search = '?focused=pane-right';
  const ctrlPathnameFallback = AGTurnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: (k) => k
  });
  const resRight = await ctrlPathnameFallback.openExistingFork({
    sourceCascadeId: 'pane-right',
    newCascadeId: 'fork-right-2'
  });
  assert.equal(resRight.ok, true);
  assert.equal(resRight.viaLocationAssign, true);
  assert.equal(env.win.location.assignCalls[0], '/c/pane-left+fork-right-2?focused=fork-right-2');
  ctrlPathnameFallback.dispose();
});

test('R16-07B-2: turn-branch Fiber 缓存读取前校验宿主节点 isConnected，且外部右键 contextmenu 自动收起旧分支菜单', () => {
  const env = createMockDom();
  const serviceOld = { forkConversation: async () => ({ newCascadeId: 'old' }) };
  const routerOld = { navigate: async () => {}, buildRouteTree: () => ({}) };
  const serviceNew = { forkConversation: async () => ({ newCascadeId: 'new' }) };
  const routerNew = { navigate: async () => {}, buildRouteTree: () => ({}) };

  const attachProviders = (el, svc, rtr) => {
    const rtrNode = { tag: 10, type: {}, memoizedProps: { value: rtr }, return: null };
    const svcNode = { tag: 10, type: {}, memoizedProps: { value: svc }, return: rtrNode };
    el.__reactFiber$r16 = { tag: 5, memoizedProps: {}, return: svcNode };
  };

  const oldHost = env.doc.createElement('div');
  attachProviders(oldHost, serviceOld, routerOld);
  env.doc.body.appendChild(oldHost);

  assert.equal(AGTurnBranch.findHostService(oldHost, env.doc), serviceOld);
  assert.equal(AGTurnBranch.findHostRouter(oldHost, env.doc), routerOld);

  oldHost.remove();
  assert.equal(oldHost.isConnected, false);

  const newHost = env.doc.createElement('div');
  attachProviders(newHost, serviceNew, routerNew);
  env.doc.body.appendChild(newHost);

  assert.equal(AGTurnBranch.findHostService(newHost, env.doc), serviceNew);
  assert.equal(AGTurnBranch.findHostRouter(newHost, env.doc), routerNew);

  const tb = env.doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = env.doc.createElement('div');
  const copyBtn = env.doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  env.doc.body.appendChild(tb);

  const ctrl = AGTurnBranch.createTurnBranchController({
    document: env.doc,
    window: env.win,
    t: (k) => k
  });
  ctrl.syncToolbars();
  const moreBtn = tb.querySelector(`[${AGTurnBranch.MORE_BTN_ATTR}="true"]`);
  ctrl.openMenuForButton(moreBtn, tb);
  assert.equal(ctrl.getState().menuOpen, true);

  const menuNode = env.doc.getElementById(AGTurnBranch.MENU_ID);
  env.doc.dispatchEvent({ type: 'contextmenu', target: menuNode });
  assert.equal(ctrl.getState().menuOpen, true);

  const outsideEl = env.doc.createElement('div');
  env.doc.body.appendChild(outsideEl);
  env.doc.dispatchEvent({ type: 'contextmenu', target: outsideEl });
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(moreBtn.getAttribute('aria-expanded'), 'false');

  ctrl.dispose();
  assert.equal(env.doc.getListenerCount('contextmenu'), 0);
  assert.equal(env.doc.getListenerCount(), 0);
});

test('R16-08A: orb-positioning 透传 communityLoungeActive 且 detectBlockingHostModal 启用短 TTL 缓存与轻量快探零全量重排', () => {
  assert.equal(AGOrbPositioning.MODAL_PROBE_CACHE_TTL_MS, 120);
  const env = createMockDom({ width: 1280, height: 800 });
  const orb = env.doc.createElement('button');
  orb.setRect({ left: 600, top: 400, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  let loungeActive = false;
  let fakeNow = 10_000;

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 600, y: 400 },
    isCommunityLoungeActive: () => loungeActive,
    now: () => fakeNow
  });
  ctrl.attach(orb);
  assert.equal(ctrl.getState().hiddenByModal, false);

  loungeActive = true;
  const syncRes = ctrl.syncVisibilityAndPosition();
  assert.equal(syncRes.visible, false);
  assert.equal(syncRes.reason, 'community-lounge');
  assert.equal(orb.hidden, true);

  loungeActive = false;
  ctrl.syncVisibilityAndPosition();
  assert.equal(ctrl.getState().hiddenByModal, false);
  assert.equal(orb.hidden, false);

  loungeActive = true;
  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 620, clientY: 420, timeStamp: 10 });
  assert.equal(ctrl.getState().hiddenByModal, true);
  assert.equal(ctrl.getState().hiddenReason, 'community-lounge');
  assert.equal(ctrl.getState().isDragging, false);

  loungeActive = false;
  ctrl.syncVisibilityAndPosition();

  AGOrbPositioning.invalidateModalProbeCache(env.doc);
  env.resetCounters();
  for (let i = 0; i < 20; i += 1) {
    const r = AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow });
    assert.equal(r.blocked, false);
    fakeNow += 4;
  }
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  assert.ok(env.counters.querySelector <= 2);

  const modal = env.doc.createElement('div');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setRect({ left: 200, top: 100, width: 400, height: 300 });
  env.doc.body.appendChild(modal);

  const hit = AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow });
  assert.equal(hit.blocked, true);
  assert.equal(hit.reason, 'host-modal');

  modal.hidden = true;
  const cleared = AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow });
  assert.equal(cleared.blocked, false);

  modal.hidden = false;
  fakeNow += 130;
  const expiredReprobe = AGOrbPositioning.detectBlockingHostModal(env.doc, { now: () => fakeNow });
  assert.equal(expiredReprobe.blocked, true);

  ctrl.destroy();
});

test('R16-08B: clearSnapAnimation 中断吸附动画时同步落盘 displayPos 至 left/top，且隐藏期 resize 恢复可见后立即边界夹紧防出屏', () => {
  const env = createMockDom({ width: 1280, height: 800, reducedMotion: false });
  const orb = env.doc.createElement('button');
  orb.setRect({ left: 300, top: 300, width: 46, height: 46 });
  env.doc.body.appendChild(orb);

  const ctrl = AGOrbPositioning.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 300, y: 300 },
    edgeSnapMode: 'magnet',
    edgeSnapThresholdPx: 56
  });
  ctrl.attach(orb);

  orb.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 320, clientY: 320, timeStamp: 10 });
  env.win.dispatchEvent({ type: 'pointermove', pointerId: 1, buttons: 1, clientX: 60, clientY: 320, timeStamp: 40 });
  env.flushRaf();
  env.win.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 60, clientY: 320, timeStamp: 60 });

  assert.equal(orb.classList.contains('is-snapping'), true);
  assert.equal(orb.style.left, '300px');
  assert.equal(ctrl.getState().displayPos.x, 12);

  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  assert.equal(orb.classList.contains('is-snapping'), false);
  assert.equal(orb.style.transform, '');
  assert.equal(orb.style.left, '12px');
  assert.equal(orb.style.top, '300px');

  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  ctrl.setAnchorFromExternal({ x: 1222, y: 720 }, { forceRecompute: true });
  assert.equal(ctrl.getState().displayPos.x, 1222);

  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  env.setViewport(420, 320);
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.size, 0);

  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  const clamped = ctrl.getState().displayPos;
  const bounds = AGOrbPositioning.computeSafeOrbBounds(420, 320, AGOrbPositioning.ORB_SIZE_PX);
  assert.ok(clamped.x >= bounds.minX && clamped.x <= bounds.maxX, `x=${clamped.x} 超出 [${bounds.minX}, ${bounds.maxX}]`);
  assert.ok(clamped.y >= bounds.minY && clamped.y <= bounds.maxY, `y=${clamped.y} 超出 [${bounds.minY}, ${bounds.maxY}]`);
  assert.equal(orb.style.left, `${clamped.x}px`);
  assert.equal(orb.style.top, `${clamped.y}px`);

  ctrl.destroy();
});
