'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'));
const bookmarksMod = require(path.join(ROOT, 'lib', 'meter-session-bookmarks.js'));

const SESSION_A = '11111111-aaaa-4111-8111-aaaaaaaaaaaa';
const SESSION_B = '22222222-bbbb-4222-8222-bbbbbbbbbbbb';

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || null;
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
          if (msg && msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else entry.resolve(msg.result);
          }
        } catch { }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }

  close() {
    try { this.ws?.close(); } catch { }
  }
}

function createGeomHarness(opts = {}) {
  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  let nowMs = Number.isFinite(opts.startNowMs) ? opts.startNowMs : 1760000000000;
  let perfMs = Number.isFinite(opts.startPerfMs) ? opts.startPerfMs : 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const setTimeoutFn = (fn, ms) => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = nextTimerId++;
    timers.set(id, { id, fn, delay, dueAt: nowMs + delay });
    return id;
  };
  const clearTimeoutFn = (id) => { timers.delete(id); };
  const advanceBy = (deltaMs) => {
    const step = Math.max(0, Number(deltaMs) || 0);
    const targetNow = nowMs + step;
    const targetPerf = perfMs + step;
    while (true) {
      let earliest = null;
      for (const item of timers.values()) {
        if (item.dueAt <= targetNow && (!earliest || item.dueAt < earliest.dueAt || (item.dueAt === earliest.dueAt && item.id < earliest.id))) {
          earliest = item;
        }
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      const dt = Math.max(0, earliest.dueAt - nowMs);
      nowMs = earliest.dueAt;
      perfMs += dt;
      earliest.fn();
    }
    nowMs = targetNow;
    perfMs = targetPerf;
  };

  let nextRafId = 1;
  const rafQueue = new Map();
  const requestAnimationFrame = (fn) => {
    const id = nextRafId++;
    rafQueue.set(id, fn);
    return id;
  };
  const cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  const flushRafs = () => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of entries) fn();
    return entries.length;
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
    add(...tokens) {
      const s = this._set();
      for (const tok of tokens) if (tok) s.add(tok);
      this.el.className = Array.from(s).join(' ');
    }
    remove(...tokens) {
      const s = this._set();
      for (const tok of tokens) s.delete(tok);
      this.el.className = Array.from(s).join(' ');
    }
    contains(tok) { return this._set().has(tok); }
  }

  class El {
    constructor(tag, doc) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.nodeType = 1;
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.classList = new ClassList(this);
      this.hidden = false;
      this._textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      this._computed = null;
      this.offsetWidth = 0;
      this.offsetHeight = 0;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return [this._textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join('');
    }
    set textContent(v) {
      this._textContent = String(v == null ? '' : v);
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this._textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    hasAttribute(k) { return this.attributes.has(String(k)); }
    removeAttribute(k) {
      const key = String(k);
      this.attributes.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
    }
    appendChild(ch) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, refNode) {
      if (!ch) return ch;
      ch.remove?.();
      ch.parentElement = this;
      ch.parentNode = this;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, ch);
      else this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentElement = null;
        ch.parentNode = null;
      }
      return ch;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      const docCap = this.ownerDocument?.listeners?.get?.(`${e.type}:capture`);
      if (docCap) {
        for (const fn of Array.from(docCap)) {
          if (e.stopped) break;
          fn(e);
        }
      }
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) { for (const fn of Array.from(set)) fn(e); }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!e.stopped) {
        const docBub = this.ownerDocument?.listeners?.get?.(`${e.type}:bubble`);
        if (docBub) { for (const fn of Array.from(docBub)) fn(e); }
      }
      return !e.defaultPrevented;
    }
    click() { return this.dispatchEvent({ type: 'click', target: this }); }
    focus() {
      this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'focusin', target: this });
    }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        const notMatch = part.match(/^(.+):not\(\[([^=\]]+)="([^"]*)"\]\)$/);
        if (notMatch) {
          if (this.getAttribute(notMatch[2]) === notMatch[3]) return false;
          part = notMatch[1];
        }
        const simpleTokens = part.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\]|^[a-zA-Z0-9_-]+/g);
        if (!simpleTokens || simpleTokens.join('') !== part) return false;
        for (const tok of simpleTokens) {
          if (tok.startsWith('#')) {
            if (this.id !== tok.slice(1)) return false;
          } else if (tok.startsWith('.')) {
            if (!String(this.className || '').split(/\s+/).includes(tok.slice(1))) return false;
          } else if (tok.startsWith('[')) {
            const attrM = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
            if (!attrM) return false;
            const val = this.getAttribute(attrM[1]);
            if (attrM[2] !== undefined ? val !== attrM[2] : val === null) return false;
          } else if (this.tagName !== tok.toUpperCase()) {
            return false;
          }
        }
        return true;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const keyFor = (type, capOrOpts) => {
    const cap = typeof capOrOpts === 'boolean' ? capOrOpts : Boolean(capOrOpts && capOrOpts.capture);
    return `${type}:${cap ? 'capture' : 'bubble'}`;
  };
  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    listeners: docListeners,
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn, capOrOpts) {
      const k = keyFor(type, capOrOpts);
      if (!docListeners.has(k)) docListeners.set(k, new Set());
      docListeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capOrOpts) {
      const k = keyFor(type, capOrOpts);
      docListeners.get(k)?.delete(fn);
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (!e.preventDefault) e.preventDefault = () => { e.defaultPrevented = true; };
      if (!e.stopPropagation) e.stopPropagation = () => { e.stopped = true; };
      for (const phase of ['capture', 'bubble']) {
        for (const fn of Array.from(docListeners.get(`${e.type}:${phase}`) || [])) {
          if (e.stopped) break;
          fn(e);
        }
      }
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: opts.innerWidth || 1365,
    innerHeight: opts.innerHeight || 912,
    screenX: 100,
    screenY: 80,
    document: doc,
    localStorage,
    requestAnimationFrame,
    cancelAnimationFrame,
    getComputedStyle(el) {
      return el?._computed || {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        overflow: el?.style?.overflow || 'visible',
        overflowY: el?.style?.overflowY || 'visible',
        overflowX: el?.style?.overflowX || 'visible'
      };
    },
    location: {
      pathname: opts.pathname || `/c/${SESSION_A}`,
      search: opts.search || '',
      hash: opts.hash || ''
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    localStorage,
    timers,
    rafQueue,
    setTimeoutFn,
    clearTimeoutFn,
    requestAnimationFrame,
    cancelAnimationFrame,
    advanceBy,
    flushRafs,
    now: () => nowMs,
    perfNow: () => perfMs
  };
}

function rectsOverlap(a, b, pad = 0) {
  return !(
    (a.right + pad) <= b.left
    || (a.left - pad) >= b.right
    || (a.bottom + pad) <= b.top
    || (a.top - pad) >= b.bottom
  );
}

test('1: 引导气泡严格遵守滚动视口裁剪，避让浮动输入框与底部状态栏，且绝不强制 clamp 贴底', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };

  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 40, right: 1357, bottom: 720, width: 1101, height: 680 };
  conv.appendChild(vp);

  const msgOffscreenBelow = env.doc.createElement('div');
  msgOffscreenBelow.setAttribute('data-testid', 'user-message');
  msgOffscreenBelow.setAttribute('data-step-index', '0');
  msgOffscreenBelow._rect = { left: 320, top: 2400, right: 820, bottom: 2440, width: 500, height: 40 };
  vp.appendChild(msgOffscreenBelow);

  const msgUnderComposer = env.doc.createElement('div');
  msgUnderComposer.setAttribute('data-testid', 'user-message');
  msgUnderComposer.setAttribute('data-step-index', '1');
  msgUnderComposer._rect = { left: 320, top: 750, right: 820, bottom: 790, width: 500, height: 40 };
  vp.appendChild(msgUnderComposer);

  const msgVisibleSafe = env.doc.createElement('div');
  msgVisibleSafe.setAttribute('data-testid', 'user-message');
  msgVisibleSafe.setAttribute('data-step-index', '2');
  msgVisibleSafe._rect = { left: 320, top: 260, right: 820, bottom: 300, width: 500, height: 40 };
  vp.appendChild(msgVisibleSafe);

  const floatingComposer = env.doc.createElement('div');
  floatingComposer.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  floatingComposer.className = 'agy-floating-composer-host';
  floatingComposer._rect = { left: 280, top: 710, right: 1300, bottom: 858, width: 1020, height: 148 };
  const inputBox = env.doc.createElement('div');
  inputBox.setAttribute('contenteditable', 'true');
  inputBox._rect = { left: 300, top: 740, right: 1260, bottom: 820, width: 960, height: 80 };
  floatingComposer.appendChild(inputBox);

  const bottomMeter = env.doc.createElement('div');
  bottomMeter.id = 'ag-context-meter';
  bottomMeter.setAttribute('data-dock', 'bottom');
  bottomMeter._rect = { left: 256, top: 870, right: 1357, bottom: 908, width: 1101, height: 38 };

  env.doc.body.appendChild(conv);
  env.doc.body.appendChild(floatingComposer);
  env.doc.body.appendChild(bottomMeter);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const star0 = msgOffscreenBelow.querySelector('.ag-msg-star');
  const star1 = msgUnderComposer.querySelector('.ag-msg-star');
  const star2 = msgVisibleSafe.querySelector('.ag-msg-star');
  assert.ok(star0 && star1 && star2);

  star0._rect = { left: 500, top: 2410, right: 522, bottom: 2432, width: 22, height: 22 };
  star1._rect = { left: 500, top: 758, right: 522, bottom: 780, width: 22, height: 22 };
  star2._rect = { left: 500, top: 268, right: 522, bottom: 290, width: 22, height: 22 };

  ctrl.syncNavCapsuleGeometry();
  const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guide, '应跳过屏外与被输入框遮挡的星标，绑定到视口内安全可见的星标 2');
  assert.equal(guide.getAttribute('data-ag-star-guide-step'), '2');
  const guideRect = {
    left: parseInt(guide.style.left, 10),
    top: parseInt(guide.style.top, 10),
    right: parseInt(guide.style.left, 10) + 228,
    bottom: parseInt(guide.style.top, 10) + 30
  };
  assert.equal(rectsOverlap(guideRect, floatingComposer._rect, 4), false, '气泡不得与浮动输入框重叠');
  assert.equal(rectsOverlap(guideRect, bottomMeter._rect, 4), false, '气泡不得与底部状态栏重叠');

  // 将星标 2 也滚动到视口下方 -> 所有星标均不可见 -> 绝不 clamp 到 winH-42，而是彻底销毁气泡
  star2._rect = { left: 500, top: 1200, right: 522, bottom: 1222, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '所有星标离屏或被遮挡时必须隐藏气泡，绝不贴底滞留');

  // 将星标 2 放在输入框正上方紧挨着的位置（右侧会撞到输入框上沿，但正上方有充足空间）
  star2._rect = { left: 500, top: 688, right: 522, bottom: 710, width: 22, height: 22 };
  // 让星标刚好没被 composer(710) 重叠，只差 0px，但左右居中摆放 bottom=714 会与 composer(710) 重叠
  star2._rect = { left: 500, top: 684, right: 522, bottom: 706, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();
  const guideAbove = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guideAbove, '右侧紧贴输入框时应自动切换到正上方安全位置');
  const aboveTop = parseInt(guideAbove.style.top, 10);
  assert.ok(aboveTop + 30 <= floatingComposer._rect.top - 6, '切换到正上方后底部必须高于输入框上沿至少 6px');

  ctrl.dispose();
});

test('2: 引用输出进入输入框不误挂星标，聚焦输入框/打字/外部点击/Escape 均立即消除气泡且不被后续点击复活', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };

  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 40, right: 1357, bottom: 700, width: 1101, height: 660 };
  conv.appendChild(vp);

  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  msg.setAttribute('data-step-index', '0');
  msg.textContent = 'Real question in viewport';
  msg._rect = { left: 320, top: 140, right: 780, bottom: 180, width: 460, height: 40 };
  vp.appendChild(msg);

  const quoteBtn = env.doc.createElement('button');
  quoteBtn.textContent = 'Quote';
  vp.appendChild(quoteBtn);

  const composer = env.doc.createElement('div');
  composer.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  composer.className = 'agy-floating-composer-host';
  composer._rect = { left: 280, top: 720, right: 1300, bottom: 860, width: 1020, height: 140 };
  const quotedSnippet = env.doc.createElement('div');
  quotedSnippet.setAttribute('data-testid', 'user-message');
  quotedSnippet.setAttribute('data-ag-message-role', 'user');
  quotedSnippet.textContent = 'Quoted snippet inside composer';
  const editable = env.doc.createElement('div');
  editable.setAttribute('contenteditable', 'true');
  editable._rect = { left: 300, top: 760, right: 1260, bottom: 830, width: 960, height: 70 };
  composer.appendChild(quotedSnippet);
  composer.appendChild(editable);

  env.doc.body.appendChild(conv);
  env.doc.body.appendChild(composer);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrl.start();
  ctrl.enhanceMessageStars();
  ctrl.enqueueAddedNodes([quotedSnippet]);
  ctrl.flushIncrementalQueue();

  assert.equal(quotedSnippet.querySelector('.ag-msg-star'), null, '输入框内引用块绝不允许挂载星标');
  const realStar = msg.querySelector('.ag-msg-star');
  assert.ok(realStar);
  realStar._rect = { left: 500, top: 150, right: 522, bottom: 172, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();
  assert.ok(env.doc.querySelector('[data-ag-star-guide="1"]'), '正常星标应展示引导气泡');

  // 聚焦输入框立即隐藏引导气泡，且聚焦期间引用按钮点击触发的 geometry sync 不会重新弹出
  editable.focus();
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '聚焦输入框时必须立即隐藏引导气泡');
  quoteBtn.click();
  env.flushRafs();
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '输入框聚焦或冷却期间点击引用不得重新弹出气泡');

  // 失焦并度过冷却后可再次展示，随后点击外部（如引用按钮）立即关闭并永久标记 seen
  env.doc.activeElement = env.doc.body;
  env.advanceBy(2000);
  ctrl.syncNavCapsuleGeometry();
  assert.ok(env.doc.querySelector('[data-ag-star-guide="1"]'));

  quoteBtn.dispatchEvent({ type: 'pointerdown', target: quoteBtn });
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '点击气泡外部应立即销毁引导气泡');
  assert.equal(env.localStorage.getItem(cmdkMod.BOOKMARK_STAR_GUIDE_STORAGE_KEY), '1', '外部点击后应标记引导已读');
  quoteBtn.click();
  env.flushRafs();
  assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '后续 click 触发几何同步不得让气泡复活');

  ctrl.dispose();

  // 验证 Escape 键也可关闭并标记已读
  const envEsc = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const convE = envEsc.doc.createElement('div');
  convE.setAttribute('data-testid', 'conversation-view');
  convE.setAttribute('data-cascade-id', SESSION_A);
  convE._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  const msgE = envEsc.doc.createElement('div');
  msgE.setAttribute('data-testid', 'user-message');
  msgE.setAttribute('data-step-index', '0');
  msgE._rect = { left: 320, top: 140, right: 780, bottom: 180, width: 460, height: 40 };
  convE.appendChild(msgE);
  envEsc.doc.body.appendChild(convE);

  const ctrlEsc = cmdkMod.createCommandPaletteAndNavController({
    document: envEsc.doc,
    window: envEsc.win,
    storage: envEsc.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: envEsc.setTimeoutFn,
    clearTimeout: envEsc.clearTimeoutFn,
    requestAnimationFrame: envEsc.requestAnimationFrame,
    cancelAnimationFrame: envEsc.cancelAnimationFrame,
    now: envEsc.now,
    perfNow: envEsc.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrlEsc.start();
  ctrlEsc.enhanceMessageStars();
  const starE = msgE.querySelector('.ag-msg-star');
  starE._rect = { left: 500, top: 150, right: 522, bottom: 172, width: 22, height: 22 };
  ctrlEsc.syncNavCapsuleGeometry();
  assert.ok(envEsc.doc.querySelector('[data-ag-star-guide="1"]'));

  const escHandled = ctrlEsc.handleKeyDown({ key: 'Escape', target: envEsc.doc.body });
  assert.equal(escHandled, true);
  assert.equal(envEsc.doc.querySelector('[data-ag-star-guide="1"]'), null);
  assert.equal(envEsc.localStorage.getItem(cmdkMod.BOOKMARK_STAR_GUIDE_STORAGE_KEY), '1');
  ctrlEsc.dispose();
});

test('3: 自动消失计时器不因高频同步续命、Hover 暂停续计、按需 Scroll 监听 rAF 跟随与离屏销毁、最小化零后台计时器泄漏', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 40, right: 1357, bottom: 720, width: 1101, height: 680 };
  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  msg.setAttribute('data-step-index', '0');
  msg._rect = { left: 320, top: 200, right: 780, bottom: 240, width: 460, height: 40 };
  vp.appendChild(msg);
  conv.appendChild(vp);
  env.doc.body.appendChild(conv);

  let backendSetGuideSeenCalls = 0;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    starGuideAutoDismissMs: 8000,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A }),
    bookmarksBackend: async (payload) => {
      if (payload.action === 'setGuideSeen') {
        backendSetGuideSeenCalls += 1;
        return { ok: true, guideSeen: true, bookmarks: [] };
      }
      return { ok: true, guideSeen: false, bookmarks: [] };
    }
  });
  ctrl.start();
  // 在未展示气泡前，不应常驻任何 scroll 监听
  assert.equal(env.doc.listeners.get('scroll:capture')?.size || 0, 0);

  return ctrl.syncBookmarksFromBackend().then(async () => {
    ctrl.enhanceMessageStars();
    const star = msg.querySelector('.ag-msg-star');
    star._rect = { left: 500, top: 210, right: 522, bottom: 232, width: 22, height: 22 };
    ctrl.syncNavCapsuleGeometry();

    const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
    assert.ok(guide);
    assert.equal(env.doc.listeners.get('scroll:capture')?.size || 0, 1, '仅在气泡展示时按需挂载 1 个 scroll 监听');
    assert.equal(env.doc.listeners.get('focusin:capture')?.size || 0, 1, '仅在气泡展示时按需挂载 1 个 focusin 监听');

    // 滚动 5 次在同一帧内只排队 1 个 rAF，并平滑跟随星标移动
    star._rect = { left: 500, top: 340, right: 522, bottom: 362, width: 22, height: 22 };
    for (let i = 0; i < 5; i += 1) {
      vp.dispatchEvent({ type: 'scroll', target: vp });
    }
    assert.equal(env.rafQueue.size, 1, '多次 scroll 必须合并为单帧 rAF 节流');
    env.flushRafs();
    assert.equal(parseInt(guide.style.top, 10), 336, '气泡应跟随锚点星标平滑更新位置');

    // 最小化窗口时立即挂起所有 timer（含 questionCountThrottleTimer 与 starGuideAutoDismissTimer）和 rAF
    env.win.screenX = -32000;
    env.win.dispatchEvent({ type: 'blur' });
    assert.equal(env.timers.size, 0, '窗口最小化时不得保留任何后台计时器');
    assert.equal(env.rafQueue.size, 0, '窗口最小化时不得保留挂起 rAF');

    // 恢复窗口后继续自动消失倒计时（含延迟恢复的 questionCountTimer），推进 250ms 消化 questionCount 后剩余 1 个自动消失计时器
    env.win.screenX = 100;
    env.win.dispatchEvent({ type: 'focus' });
    env.advanceBy(250);
    assert.equal(env.timers.size, 1, '恢复窗口后应续接剩余自动消失倒计时');

    // 鼠标悬停暂停自动消失
    guide.dispatchEvent({ type: 'mouseenter', target: guide });
    assert.equal(env.timers.size, 0, '鼠标悬停气泡期间应暂停自动消失计时');
    env.advanceBy(15000);
    assert.ok(env.doc.querySelector('[data-ag-star-guide="1"]'), '悬停期间即使超 8 秒也不应突然消失');

    // 移出鼠标后按宽限时间自动消失，期间重复 syncNavCapsuleGeometry 不得重置倒计时
    guide.dispatchEvent({ type: 'mouseleave', target: guide });
    assert.equal(env.timers.size, 1);
    env.advanceBy(1200);
    ctrl.syncNavCapsuleGeometry();
    ctrl.syncNavCapsuleGeometry();
    env.advanceBy(1400);
    assert.equal(env.doc.querySelector('[data-ag-star-guide="1"]'), null, '自动消失时间到必须自动销毁气泡');
    assert.equal(env.localStorage.getItem(cmdkMod.BOOKMARK_STAR_GUIDE_STORAGE_KEY), '1');
    assert.equal(env.doc.listeners.get('scroll:capture')?.size || 0, 0, '销毁后必须立即卸载按需 scroll 监听');
    assert.equal(env.doc.listeners.get('focusin:capture')?.size || 0, 0, '销毁后必须立即卸载按需 focusin 监听');

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(backendSetGuideSeenCalls, 1, '自动消失后应向后端持久化 setGuideSeen');

    ctrl.dispose();
    assert.equal(env.timers.size, 0);
    assert.equal(env.rafQueue.size, 0);
  });
});

test('4: 跨会话反串台：会话切换立即销毁旧引导、空白 _new 屏蔽、过渡期旧 DOM 与非聚焦异窗格星标点击严防污染', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912, pathname: `/c/${SESSION_A}` });
  let activeCid = SESSION_A;

  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  const msgA = env.doc.createElement('div');
  msgA.setAttribute('data-testid', 'user-message');
  msgA.setAttribute('data-step-index', '3');
  msgA.textContent = 'Session A private prompt content';
  msgA._rect = { left: 320, top: 160, right: 780, bottom: 200, width: 460, height: 40 };
  conv.appendChild(msgA);
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSessionId: () => activeCid
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const starA = msgA.querySelector('.ag-msg-star');
  assert.ok(starA);
  starA._rect = { left: 500, top: 170, right: 522, bottom: 192, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();

  const guideA = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guideA);
  assert.equal(guideA.getAttribute('data-ag-star-guide-session'), SESSION_A);
  assert.equal(msgA.getAttribute('data-ag-bound-cid'), SESSION_A);

  // 切换到 Session B，但 React 尚未卸载旧的 msgA DOM
  activeCid = SESSION_B;
  env.win.location.pathname = `/c/${SESSION_B}`;
  ctrl.syncSessionScope(SESSION_B);
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '会话切换后必须立刻销毁旧会话引导气泡');

  // 过渡期内尝试同步气泡：不得基于尚未卸载的 Session A 旧 DOM 为 Session B 弹出气泡
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '不得基于未卸载的旧会话 DOM 为新会话弹气泡');

  // 过渡期内误点旧会话残留星标：绝不得串台写入 Session B
  starA.click();
  assert.equal(ctrl.getBookmarks(SESSION_B).length, 0, '旧会话未卸载星标点击绝不得串台写入新会话');
  assert.equal(ctrl.getBookmarks(SESSION_A).length, 0);

  // 切换到空白 _new 会话不弹引导气泡
  activeCid = '_new';
  env.win.location.pathname = '/c/_new';
  ctrl.syncSessionScope('_new');
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false);

  // 分屏双窗格场景：聚焦窗格 A（显式 SESSION_A），非聚焦窗格 B（无显式 ID 且未在路由槽匹配）点击星标不得 fallback 污染窗格 A
  activeCid = SESSION_A;
  env.win.location.pathname = `/c/${SESSION_A}`;
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv.setAttribute('data-focused', 'true');
  const foreignPane = env.doc.createElement('div');
  foreignPane.setAttribute('data-testid', 'conversation-view');
  foreignPane._rect = { left: 820, top: 40, right: 1357, bottom: 860, width: 537, height: 820 };
  const foreignMsg = env.doc.createElement('div');
  foreignMsg.setAttribute('data-testid', 'user-message');
  foreignMsg.setAttribute('data-step-index', '7');
  foreignMsg.textContent = 'Foreign unfocused split pane question';
  foreignPane.appendChild(foreignMsg);
  env.doc.body.appendChild(foreignPane);
  ctrl.enhanceMessageStars(foreignPane);
  const foreignStar = foreignMsg.querySelector('.ag-msg-star');
  assert.ok(foreignStar);
  foreignStar.click();
  assert.equal(ctrl.getBookmarks(SESSION_A).length, 0, '非聚焦未知分屏窗格点击星标绝不得 fallback 污染聚焦会话 A');

  ctrl.dispose();
});

test('5: 数据安全与后端超时/失败自愈：落盘失败不污染内存缓存，前端不乐观锁死且后续自动重试落盘', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'acv-star-guide-safety-'));
  t.after(async () => { await fsp.rm(root, { recursive: true, force: true }); });
  const stateDir = path.join(root, 'state');

  // 5A: 后端落盘失败时，setGuideSeen 不得提前污染 inMemoryWatermarkCache 或谎报 guideSeen=true
  let failWrites = true;
  const flakyFs = {
    ...fs,
    writeFileSync(...args) {
      if (failWrites) {
        const err = new Error('ENOSPC: no space left on device');
        err.code = 'ENOSPC';
        throw err;
      }
      return fs.writeFileSync(...args);
    }
  };
  const failedSet = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'setGuideSeen', guideSeen: true },
    { stateDir, fs: flakyFs, disableLock: true }
  );
  assert.equal(failedSet.ok, false);
  assert.equal(failedSet.guideSeen, false, '写盘失败时不得谎报 guideSeen=true');

  const checkAfterFail = bookmarksMod.dispatchSessionBookmarksAction({ action: 'list' }, { stateDir });
  assert.equal(checkAfterFail.ok, true);
  assert.equal(checkAfterFail.guideSeen, false, '写盘失败不得污染内存水位缓存');

  // 磁盘恢复后写入成功
  failWrites = false;
  const okSet = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'setGuideSeen', guideSeen: true },
    { stateDir, fs: flakyFs, disableLock: true }
  );
  assert.equal(okSet.ok, true);
  assert.equal(okSet.guideSeen, true);

  // remove 支持 guideSeen: true 原子落盘
  const stateDir2 = path.join(root, 'state2');
  bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'add', bookmark: { cascadeId: SESSION_A, stepIndex: 1, preview: 'to remove', createdAt: 1000 } },
    { stateDir: stateDir2 }
  );
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: stateDir2, cache: false }).store.guideSeen, false);
  const remRes = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'remove', cascadeId: SESSION_A, stepIndex: 1, guideSeen: true },
    { stateDir: stateDir2 }
  );
  assert.equal(remRes.ok, true);
  assert.equal(remRes.removed, true);
  assert.equal(remRes.guideSeen, true);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: stateDir2, cache: false }).store.guideSeen, true);

  // 5B: 前端后端调用失败/超时时不乐观锁死，并在后端恢复后通过 syncBookmarksFromBackend 自愈补写
  const retryStateDir = path.join(root, 'retry-state');
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  msg.setAttribute('data-step-index', '0');
  msg._rect = { left: 320, top: 160, right: 780, bottom: 200, width: 460, height: 40 };
  conv.appendChild(msg);
  env.doc.body.appendChild(conv);

  let rejectSetGuideOnce = true;
  let setGuideAttempts = 0;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    bookmarkBackendTimeoutMs: 120,
    getCurrentSession: () => ({ cascadeId: SESSION_A }),
    bookmarksBackend: async (payload) => {
      if (payload.action === 'setGuideSeen') {
        setGuideAttempts += 1;
        if (rejectSetGuideOnce) {
          rejectSetGuideOnce = false;
          throw new Error('TRANSIENT_IPC_FAILURE');
        }
      }
      return bookmarksMod.dispatchSessionBookmarksAction(payload, { stateDir: retryStateDir });
    }
  });
  ctrl.start();
  await ctrl.syncBookmarksFromBackend();
  ctrl.enhanceMessageStars();
  const star = msg.querySelector('.ag-msg-star');
  star._rect = { left: 500, top: 170, right: 522, bottom: 192, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();

  const closeBtn = env.doc.querySelector('[data-ag-star-guide-dismiss="close"]');
  assert.ok(closeBtn);
  closeBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(setGuideAttempts, 1);
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: retryStateDir, cache: false }).store.guideSeen, false, '首次 IPC 失败后磁盘尚未写入');

  // 后续 sync 时检测到本地已读但磁盘未落盘，自动自愈补传 setGuideSeen
  await ctrl.syncBookmarksFromBackend({ pullOnly: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(setGuideAttempts, 2, '前端不得乐观锁死，应在后端恢复后自动重试 setGuideSeen');
  assert.equal(bookmarksMod.readSessionBookmarksStoreSync({ stateDir: retryStateDir, cache: false }).store.guideSeen, true, '重试后磁盘必须成功落盘 guideSeen=true');
  ctrl.dispose();

  // 5C: 初始后端挂死超时保护：超过 bookmarkBackendTimeoutMs 后安全放行且 dispose 清零挂起超时计时器
  const envHang = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const convH = envHang.doc.createElement('div');
  convH.setAttribute('data-testid', 'conversation-view');
  convH.setAttribute('data-cascade-id', SESSION_A);
  convH._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  envHang.doc.body.appendChild(convH);
  const ctrlHang = cmdkMod.createCommandPaletteAndNavController({
    document: envHang.doc,
    window: envHang.win,
    storage: envHang.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    bookmarkBackendTimeoutMs: 60,
    getCurrentSession: () => ({ cascadeId: SESSION_A }),
    bookmarksBackend: () => new Promise(() => { })
  });
  ctrlHang.start();
  const syncPromise = ctrlHang.syncBookmarksFromBackend();
  const settled = await Promise.race([
    syncPromise.then(() => 'settled'),
    new Promise((r) => setTimeout(() => r('hung'), 500))
  ]);
  assert.equal(settled, 'settled', '挂死的后端调用必须在超时后安全释放，不得永久卡死');
  ctrlHang.dispose();
});

test('6: UI 配色统一与真实 Headless Chrome 复现用户截图布局零重叠与深/浅/Thinking 主题实测', async (t) => {
  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.doesNotMatch(css, /\bwill-change\b/i);
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.doesNotMatch(css, /body:has\(/);
  assert.match(css, /--ag-cp-accent:\s*var\(--ag-host-accent,\s*#4f8cff\)/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-star-guide-icon\s*\{[\s\S]*?color:\s*var\(--ag-cp-star-active,\s*#f59e0b\)/);
  assert.match(css, /--ag-cp-popover-shadow:\s*0 8px 20px rgba\(15,\s*23,\s*42,\s*0\.14\)/);
  assert.match(css, /\[data-om-session-tabs-tone="light"\]:not\(\[data-panel-tone="dark"\]\) #ag-cmdk-nav-root/);
  assert.match(css, /html\[data-ag-cp-theme="light"\] \.ag-msg-star\.is-active/);
  assert.match(css, /html\.light-theme:not\(\.dark\):not\(\.dark-theme\):not\(\[data-theme="dark"\]\):not\(\[data-panel-tone="dark"\]\):not\(\[data-ag-cp-theme="dark"\]\) body:not\(\.dark\):not\(\.dark-theme\):not\(\[data-theme="dark"\]\):not\(\[data-panel-tone="dark"\]\):not\(\[data-agy-theme\*="dark" i\]\):not\(\[data-om-session-tabs-tone="dark"\]\) \.ag-msg-star\.is-active/);
  assert.match(css, /html\[data-om-session-tabs-tone="light"\]:not\(\[data-panel-tone="dark"\]\):not\(\[data-ag-cp-theme="dark"\]\) body:not\(\.dark\):not\(\.dark-theme\):not\(\[data-theme="dark"\]\):not\(\[data-panel-tone="dark"\]\):not\(\[data-agy-theme\*="dark" i\]\):not\(\[data-om-session-tabs-tone="dark"\]\) \.ag-msg-star\.is-active/);

  const browserExe = findBrowserExecutable();
  if (!browserExe) return;

  const modCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const html = `<!doctype html>
<html data-panel-tone="dark">
<head><meta charset="utf-8" /></head>
<body style="margin:0;width:1280px;height:800px;background:#20232a;overflow:hidden;">
  <div data-testid="conversation-view" data-cascade-id="${SESSION_A}" style="position:relative;width:1020px;height:800px;margin-left:200px;">
    <div data-testid="autoscroll-viewport" style="height:640px;overflow-y:auto;padding:16px;box-sizing:border-box;">
      <div style="height:620px;"></div>
      <div data-testid="user-message" data-step-index="0" style="padding:10px;background:#2b2f38;color:#e5e7eb;margin-bottom:40px;">First scrolled question</div>
      <div style="height:260px;"></div>
      <div data-testid="user-message" data-step-index="1" style="padding:10px;background:#2b2f38;color:#e5e7eb;margin-bottom:40px;">Second visible question</div>
      <div style="height:520px;"></div>
    </div>
  </div>
  <div data-testid="aux-pane-floating-composer-host" class="agy-floating-composer-host" style="position:fixed;left:240px;right:100px;bottom:48px;height:130px;background:#2d313b;border-radius:16px;padding:12px;box-sizing:border-box;">
    <div data-testid="user-message" data-ag-message-role="user" class="quoted-snippet">Quoted text inside floating composer</div>
    <div contenteditable="true" style="height:56px;color:#fff;">Follow-up typing</div>
  </div>
  <div id="ag-context-meter" data-dock="bottom" style="position:fixed;left:200px;right:0;bottom:0;height:36px;background:#1b1e24;"></div>
  <script src="/cmdk.js"></script>
  <script>
    window.__ctrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
      document,
      window,
      lang: 'zh-CN',
      starGuideAutoDismissMs: 8000,
      getCurrentSession: () => ({ cascadeId: '${SESSION_A}' })
    });
    window.__ctrl.start();
    window.__ctrl.enhanceMessageStars();
  </script>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    if (req.url === '/cmdk.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(modCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-guide-chrome-'));
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }

  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,800',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 10000);
    let stderrBuf = '';
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited ${code}: ${stderrBuf}`));
    });
  });

  const targets = await (await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'))).json();
  const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
  cdp = new MiniCdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  await cdp.evaluate(`new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => {
      if (document.querySelector('[data-ag-nav-capsule]')) return resolve(true);
      if (Date.now() - t0 > 5000) return reject(new Error('Mount timeout'));
      setTimeout(poll, 25);
    };
    poll();
  })`);

  const report = await cdp.evaluate(`(async () => {
    const vp = document.querySelector('[data-testid="autoscroll-viewport"]');
    const composer = document.querySelector('.agy-floating-composer-host');
    const meter = document.getElementById('ag-context-meter');
    const quotedStars = composer.querySelectorAll('.ag-msg-star').length;

    // 初始 scrollTop=0 时，第一条消息在 y=636，被 622..752 的浮动输入框遮挡 -> 绝不出现气泡
    const initialGuide = Boolean(document.querySelector('[data-ag-star-guide="1"]'));

    // 向下滚动 450px，让第一条消息进入可视区中部 (y ~ 186)，重新同步气泡
    vp.scrollTop = 450;
    window.__ctrl.syncNavCapsuleGeometry();
    const pop = document.querySelector('[data-ag-star-guide="1"]');
    const pr = pop ? pop.getBoundingClientRect() : null;
    const cr = composer.getBoundingClientRect();
    const mr = meter.getBoundingClientRect();
    const iconColorDark = pop ? getComputedStyle(pop.querySelector('.ag-star-guide-icon')).color : null;
    const bgDark = pop ? getComputedStyle(pop).backgroundColor : null;

    // 切换宿主浅色主题，校验配色同步（等待 .ag-msg-star 120ms color transition 收敛）
    document.documentElement.setAttribute('data-panel-tone', 'light');
    window.__ctrl.syncTheme();
    await new Promise((r) => setTimeout(r, 180));
    const bgLight = pop ? getComputedStyle(pop).backgroundColor : null;
    const textLight = pop ? getComputedStyle(pop).color : null;
    const iconColorLight = pop ? getComputedStyle(pop.querySelector('.ag-star-guide-icon')).color : null;
    const chatStar = document.querySelector('[data-testid="user-message"] .ag-msg-star');
    const starColorLight = chatStar ? getComputedStyle(chatStar).color : null;

    // 模拟 <html class="light-theme">（无 data-panel-tone）+ #ag-context-meter[data-panel-tone="dark"] -> 必须保持深色星标，绝不出现暗底暗字
    document.documentElement.removeAttribute('data-panel-tone');
    document.documentElement.className = 'light-theme';
    meter.setAttribute('data-panel-tone', 'dark');
    window.__ctrl.syncTheme();
    await new Promise((r) => setTimeout(r, 180));
    const docThemeMeterDark = document.documentElement.getAttribute('data-ag-cp-theme');
    const starColorMeterDarkOverride = chatStar ? getComputedStyle(chatStar).color : null;
    if (chatStar) chatStar.classList.add('is-active');
    await new Promise((r) => setTimeout(r, 180));
    const starActiveColorMeterDarkOverride = chatStar ? getComputedStyle(chatStar).color : null;

    // 模拟 <html data-theme="light">（无 data-panel-tone）+ <body class="dark-theme">（无 meter data-panel-tone），不手动调 syncTheme 靠 navAttrObserver 自动同步
    meter.removeAttribute('data-panel-tone');
    document.documentElement.className = '';
    document.documentElement.setAttribute('data-theme', 'light');
    document.body.className = 'dark-theme';
    await new Promise((r) => setTimeout(r, 180));
    const docThemeBodyDark = document.documentElement.getAttribute('data-ag-cp-theme');
    const starActiveColorBodyDarkOverride = chatStar ? getComputedStyle(chatStar).color : null;
    if (chatStar) chatStar.classList.remove('is-active');
    await new Promise((r) => setTimeout(r, 180));
    const starColorBodyDarkOverride = chatStar ? getComputedStyle(chatStar).color : null;

    // 模拟已读态运行时动态翻转 #ag-context-meter[data-panel-tone]（light -> dark），不调用 syncTheme 必须自动同步 html[data-ag-cp-theme] 与星标配色
    document.body.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.className = 'light-theme';
    meter.setAttribute('data-panel-tone', 'light');
    await new Promise((r) => setTimeout(r, 180));
    const docThemeBeforeAutoFlip = document.documentElement.getAttribute('data-ag-cp-theme');
    meter.setAttribute('data-panel-tone', 'dark');
    await new Promise((r) => setTimeout(r, 180));
    const docThemeAfterAutoFlip = document.documentElement.getAttribute('data-ag-cp-theme');
    const starColorAfterAutoFlip = chatStar ? getComputedStyle(chatStar).color : null;

    // 还原为深色面板，继续后续测试
    meter.removeAttribute('data-panel-tone');
    document.body.className = '';
    document.documentElement.className = '';
    document.documentElement.setAttribute('data-panel-tone', 'dark');
    window.__ctrl.syncTheme();

    // 滚走锚点星标到视口上方，等待 rAF，气泡应自动消失
    vp.scrollTop = 950;
    vp.dispatchEvent(new Event('scroll'));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const guideAfterScrollOut = Boolean(document.querySelector('[data-ag-star-guide="1"]'));

    // 重置 session 并测试浮动输入框无聚焦/无点击突然撑高（模拟右键/快捷键引用大段输出）
    // scrollTop=300 使第一条星标位于 y~350，明显高于 130px 浮动输入框上沿（y~529），气泡必须先可见
    vp.scrollTop = 300;
    window.__ctrl.syncSessionScope('${SESSION_B}');
    window.__ctrl.syncSessionScope('${SESSION_A}');
    document.querySelector('[data-testid="conversation-view"]').setAttribute('data-cascade-id', '${SESSION_A}');
    window.__ctrl.syncNavCapsuleGeometry();
    const popBeforeGrow = document.querySelector('[data-ag-star-guide="1"]');
    const hadPopBeforeGrow = Boolean(popBeforeGrow);
    if (popBeforeGrow) {
      // 把浮动输入框拉高到 440px 盖住 y~350 的星标区域
      composer.style.height = '440px';
      await new Promise((r) => setTimeout(r, 80));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    const popAfterComposerGrow = document.querySelector('[data-ag-star-guide="1"]');
    const growRect = popAfterComposerGrow ? popAfterComposerGrow.getBoundingClientRect() : null;
    const grownComposerRect = composer.getBoundingClientRect();

    return {
      quotedStars,
      initialGuide,
      popVisible: Boolean(pop && pr && pr.width > 0 && pr.height > 0),
      popRect: pr ? { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom } : null,
      composerRect: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom },
      meterRect: { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom },
      iconColorDark,
      bgDark,
      bgLight,
      textLight,
      iconColorLight,
      starColorLight,
      docThemeMeterDark,
      starColorMeterDarkOverride,
      starActiveColorMeterDarkOverride,
      docThemeBodyDark,
      starColorBodyDarkOverride,
      starActiveColorBodyDarkOverride,
      docThemeBeforeAutoFlip,
      docThemeAfterAutoFlip,
      starColorAfterAutoFlip,
      guideAfterScrollOut,
      hadPopBeforeGrow,
      popAfterComposerGrowRect: growRect ? { left: growRect.left, top: growRect.top, right: growRect.right, bottom: growRect.bottom } : null,
      grownComposerRect: { left: grownComposerRect.left, top: grownComposerRect.top, right: grownComposerRect.right, bottom: grownComposerRect.bottom }
    };
  })()`);

  assert.equal(report.quotedStars, 0, '真实浏览器中浮动输入框内的引用内容绝不挂星标');
  assert.equal(report.initialGuide, false, '初始星标在滚动裁剪/输入框遮挡区时绝不强行贴底弹出气泡');
  assert.equal(report.popVisible, true, '滚入安全可视区后应精准弹出气泡');
  assert.equal(rectsOverlap(report.popRect, report.composerRect, 4), false, '真实渲染坐标不得与浮动输入框重叠');
  assert.equal(rectsOverlap(report.popRect, report.meterRect, 4), false, '真实渲染坐标不得与底部状态栏重叠');
  assert.equal(report.iconColorDark, 'rgb(245, 158, 11)', '暗色主题星标引导图标应统一使用琥珀金 #f59e0b');
  assert.equal(report.bgLight, 'rgba(255, 255, 255, 0.92)', '宿主切入浅色主题后引导气泡背景应同步为统一浅色玻璃态');
  assert.equal(report.textLight, 'rgb(28, 33, 40)', '浅色主题下气泡文字色应同步为深色高对比');
  assert.equal(report.iconColorLight, 'rgb(217, 119, 6)', '浅色主题下星标引导图标应同步为高对比深琥珀色 #d97706');
  assert.equal(report.starColorLight, 'rgba(71, 85, 105, 0.72)', '浅色主题下聊天星标应呈浅色高对比灰蓝');
  assert.equal(report.docThemeMeterDark, 'dark', 'meter[data-panel-tone="dark"] 覆盖 html.light-theme 时应向 html 同步 data-ag-cp-theme="dark"');
  assert.equal(report.starColorMeterDarkOverride, 'rgba(161, 161, 170, 0.78)', 'html.light-theme + meter[data-panel-tone="dark"] 下 .ag-msg-star 必须保持暗色主题高对比色');
  assert.equal(report.starActiveColorMeterDarkOverride, 'rgb(245, 158, 11)', 'html.light-theme + meter[data-panel-tone="dark"] 下激活星标必须保持暗色琥珀金 #f59e0b');
  assert.equal(report.docThemeBodyDark, 'dark', 'html[data-theme="light"] + body.dark-theme 时 resolveTheme 必须解析为 dark 并自动同步');
  assert.equal(report.starColorBodyDarkOverride, 'rgba(161, 161, 170, 0.78)', 'html[data-theme="light"] + body.dark-theme 下 .ag-msg-star 必须保持暗色主题高对比色');
  assert.equal(report.starActiveColorBodyDarkOverride, 'rgb(245, 158, 11)', 'html[data-theme="light"] + body.dark-theme 下激活星标必须保持暗色琥珀金 #f59e0b');
  assert.equal(report.docThemeBeforeAutoFlip, 'light', 'meter[data-panel-tone="light"] 自动同步应为 light');
  assert.equal(report.docThemeAfterAutoFlip, 'dark', '运行时仅改 meter[data-panel-tone="dark"] 无需手动 syncTheme 也必须自动同步 html[data-ag-cp-theme]');
  assert.equal(report.starColorAfterAutoFlip, 'rgba(161, 161, 170, 0.78)', '运行时动态切换 meter[data-panel-tone="dark"] 后 .ag-msg-star 必须自动恢复暗色高对比');
  assert.equal(report.guideAfterScrollOut, false, '锚点星标滚出视口后气泡必须自动消失');
  assert.equal(report.hadPopBeforeGrow, true, '撑高前引导气泡应处于可见状态以确保撑高避让/隐藏分支确实执行');
  if (report.popAfterComposerGrowRect) {
    assert.equal(
      rectsOverlap(report.popAfterComposerGrowRect, report.grownComposerRect, 4),
      false,
      '浮动输入框无焦点突然撑高时按需 ResizeObserver 必须令气泡避让或隐藏，绝不重叠'
    );
  }
});

test('7: 长对话 60 轮跳过离屏星标精准定位、无关侧栏滚动 0 rAF、RTL 优先左侧与真实尺寸重测避让', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const sidebar = env.doc.createElement('aside');
  sidebar.id = 'left-sidebar-scroll';
  sidebar._rect = { left: 0, top: 0, right: 240, bottom: 912, width: 240, height: 912 };

  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };

  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 40, right: 1357, bottom: 720, width: 1101, height: 680 };
  conv.appendChild(vp);

  const msgs = [];
  for (let i = 0; i < 60; i += 1) {
    const m = env.doc.createElement('div');
    m.setAttribute('data-testid', 'user-message');
    m.setAttribute('data-step-index', String(i));
    m.textContent = `Turn question #${i}`;
    vp.appendChild(m);
    msgs.push(m);
  }
  env.doc.body.appendChild(sidebar);
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  // 前 50 条全在视口上方，第 54/55 条在可视区中部，第 56..59 条在视口下方
  for (let i = 0; i < 60; i += 1) {
    const star = msgs[i].querySelector('.ag-msg-star');
    assert.ok(star);
    const y = i < 54 ? (-4000 + i * 70) : (i === 54 ? 260 : (920 + (i - 55) * 80));
    msgs[i]._rect = { left: 320, top: y - 8, right: 820, bottom: y + 32, width: 500, height: 40 };
    star._rect = { left: 500, top: y, right: 522, bottom: y + 22, width: 22, height: 22 };
  }

  ctrl.syncNavCapsuleGeometry();
  const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guide, '超过 40 轮的长对话滚动到底部时必须命中视口内可见的第 54 轮星标');
  assert.equal(guide.getAttribute('data-ag-star-guide-step'), '54');

  // 滚动无关的左侧边栏不得触发星标引导 rAF
  sidebar.dispatchEvent({ type: 'scroll', target: sidebar });
  assert.equal(env.rafQueue.size, 0, '无关侧边栏滚动不得触发引导气泡 rAF 重排');

  // 切换到 RTL 方向，星标位于中部时应优先摆放在星标左侧而非右侧
  ctrl.dispose();
  const envRtl = createGeomHarness({ innerWidth: 1200, innerHeight: 800 });
  envRtl.doc.documentElement.setAttribute('dir', 'rtl');
  const convR = envRtl.doc.createElement('div');
  convR.setAttribute('data-testid', 'conversation-view');
  convR.setAttribute('data-cascade-id', SESSION_A);
  convR._rect = { left: 100, top: 40, right: 1100, bottom: 760, width: 1000, height: 720 };
  const msgR = envRtl.doc.createElement('div');
  msgR.setAttribute('data-testid', 'user-message');
  msgR.setAttribute('data-step-index', '0');
  msgR._rect = { left: 400, top: 200, right: 900, bottom: 240, width: 500, height: 40 };
  convR.appendChild(msgR);
  envRtl.doc.body.appendChild(convR);

  const ctrlRtl = cmdkMod.createCommandPaletteAndNavController({
    document: envRtl.doc,
    window: envRtl.win,
    storage: envRtl.localStorage,
    lang: 'ar',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: envRtl.setTimeoutFn,
    clearTimeout: envRtl.clearTimeoutFn,
    requestAnimationFrame: envRtl.requestAnimationFrame,
    cancelAnimationFrame: envRtl.cancelAnimationFrame,
    now: envRtl.now,
    perfNow: envRtl.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrlRtl.start();
  ctrlRtl.enhanceMessageStars();
  const starR = msgR.querySelector('.ag-msg-star');
  starR._rect = { left: 500, top: 210, right: 522, bottom: 232, width: 22, height: 22 };
  ctrlRtl.syncNavCapsuleGeometry();
  const guideRtl = envRtl.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guideRtl);
  assert.ok(parseInt(guideRtl.style.left, 10) < 500, 'RTL 布局下引导气泡应优先放置在星标左侧');
  ctrlRtl.dispose();

  // 真实尺寸重测：气泡实际高度大于默认 30px（如 52px 换行）且底部会撞到浮动输入框时必须重新避让或销毁
  const envTall = createGeomHarness({ innerWidth: 1200, innerHeight: 800 });
  const origCreate = envTall.doc.createElement.bind(envTall.doc);
  envTall.doc.createElement = (tag) => {
    const el = origCreate(tag);
    Object.defineProperty(el, 'offsetWidth', { get: () => (el.getAttribute('data-ag-star-guide') === '1' ? 140 : 0), configurable: true });
    Object.defineProperty(el, 'offsetHeight', { get: () => (el.getAttribute('data-ag-star-guide') === '1' ? 52 : 0), configurable: true });
    return el;
  };
  const convT = envTall.doc.createElement('div');
  convT.setAttribute('data-testid', 'conversation-view');
  convT.setAttribute('data-cascade-id', SESSION_A);
  convT._rect = { left: 100, top: 40, right: 1100, bottom: 760, width: 1000, height: 720 };
  const msgT = envTall.doc.createElement('div');
  msgT.setAttribute('data-testid', 'user-message');
  msgT.setAttribute('data-step-index', '0');
  msgT._rect = { left: 200, top: 550, right: 700, bottom: 590, width: 500, height: 40 };
  convT.appendChild(msgT);
  const compT = envTall.doc.createElement('div');
  compT.className = 'surface-composer-card';
  compT._rect = { left: 150, top: 604, right: 1050, bottom: 750, width: 900, height: 146 };
  envTall.doc.body.appendChild(convT);
  envTall.doc.body.appendChild(compT);

  const ctrlTall = cmdkMod.createCommandPaletteAndNavController({
    document: envTall.doc,
    window: envTall.win,
    storage: envTall.localStorage,
    lang: 'en',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: envTall.setTimeoutFn,
    clearTimeout: envTall.clearTimeoutFn,
    requestAnimationFrame: envTall.requestAnimationFrame,
    cancelAnimationFrame: envTall.cancelAnimationFrame,
    now: envTall.now,
    perfNow: envTall.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrlTall.start();
  ctrlTall.enhanceMessageStars();
  const starT = msgT.querySelector('.ag-msg-star');
  // 按 30px 预估时右侧居中 top=564..594 (离 604 差 10px 看似安全)，但实际高 52px 时 top=553..605 会撞进 604 的 .surface-composer-card
  starT._rect = { left: 400, top: 568, right: 422, bottom: 590, width: 22, height: 22 };
  ctrlTall.syncNavCapsuleGeometry();
  const guideTall = envTall.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guideTall, '重测实际高度 52px 撞到输入框后应自动切换到星标正上方');
  assert.ok(parseInt(guideTall.style.top, 10) + 52 <= compT._rect.top - 6, '重测避让后实际底部不得压到 .surface-composer-card');
  ctrlTall.dispose();
});

test('8: 按需 Composer ResizeObserver 无焦点避让、增量队列通用 Composer 隔离、增量打标反串台与无 syncSessionScope 切换清理', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const roInstances = [];
  env.win.ResizeObserver = class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      roInstances.push(this);
    }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    trigger() { if (!this.disconnected) this.cb([]); }
  };

  let activeCid = SESSION_A;
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 40, right: 1357, bottom: 720, width: 1101, height: 680 };
  conv.appendChild(vp);

  // 无特殊 class/testid 的通用 composer 容器（包含 contenteditable 和引文块兄弟节点）
  const genericComposer = env.doc.createElement('div');
  genericComposer._rect = { left: 280, top: 720, right: 1300, bottom: 850, width: 1020, height: 130 };
  const genericInput = env.doc.createElement('div');
  genericInput.setAttribute('contenteditable', 'true');
  genericInput._rect = { left: 300, top: 760, right: 1260, bottom: 830, width: 960, height: 70 };
  const genericQuote = env.doc.createElement('div');
  genericQuote.setAttribute('data-testid', 'user-message');
  genericQuote.setAttribute('data-step-index', '99');
  genericQuote.textContent = 'Quoted snippet inside generic composer without class/testid';
  genericComposer.appendChild(genericQuote);
  genericComposer.appendChild(genericInput);
  conv.appendChild(genericComposer);

  const csbBar = env.doc.createElement('div');
  csbBar.id = 'composer-status-bar';
  csbBar._rect = { left: 280, top: 852, right: 1300, bottom: 882, width: 1020, height: 30 };

  const liveMsg = env.doc.createElement('div');
  liveMsg.setAttribute('data-testid', 'user-message');
  liveMsg.setAttribute('data-step-index', '4');
  liveMsg.textContent = 'Incremental live message in Session A';
  liveMsg._rect = { left: 320, top: 520, right: 780, bottom: 560, width: 460, height: 40 };
  vp.appendChild(liveMsg);

  env.doc.body.appendChild(conv);
  env.doc.body.appendChild(csbBar);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSessionId: () => activeCid
  });
  ctrl.start();

  // 通过增量队列（未调用 enhanceMessageStars）处理通用 composer 引文块与真实消息
  ctrl.enqueueAddedNodes([genericQuote, liveMsg]);
  ctrl.flushIncrementalQueue();
  assert.equal(Boolean(genericQuote.querySelector('.ag-msg-star')), false, '增量队列处理无特殊 testid 的通用 composer 内引文块时绝不误挂星标');
  const liveStar = liveMsg.querySelector('.ag-msg-star');
  assert.ok(liveStar);
  assert.equal(liveMsg.getAttribute('data-ag-bound-cid'), SESSION_A, '增量挂载星标时应立即写入 data-ag-bound-cid 防止未 refresh 前切会话串台');

  // 展示气泡后，按需 Composer ResizeObserver 挂载并监听 genericComposer
  liveStar._rect = { left: 500, top: 530, right: 522, bottom: 552, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), true);
  const guideRo = roInstances.find((ro) => !ro.disconnected && ro.targets.has(genericComposer));
  assert.ok(guideRo, '引导气泡显示时应按需挂起 Composer ResizeObserver');

  // 无 focusin / pointerdown，直接模拟输入框向上撑高盖住 liveStar，触发 ResizeObserver
  genericComposer._rect = { left: 280, top: 500, right: 1300, bottom: 850, width: 1020, height: 350 };
  guideRo.trigger();
  assert.equal(env.rafQueue.size, 1);
  env.flushRafs();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '输入框撑高遮挡锚点星标时必须立即销毁气泡');
  assert.equal(guideRo.disconnected, true, '气泡销毁后按需 ResizeObserver 必须立即 disconnect 零泄漏');

  // 输入框撑高隐藏气泡后，同会话内立即触发同步不得闪回气泡（防止 settle timer 抖动复现）
  genericComposer._rect = { left: 280, top: 720, right: 1300, bottom: 850, width: 1020, height: 130 };
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, 'composer 撑高隐藏气泡后，当前会话后续几何同步不得立即闪回');

  // 显式切到干净会话 SESSION_C 重新弹气泡，再不经过 syncSessionScope 直接切换 activeCid -> 下次几何同步立即销毁旧会话气泡，绝不串台复用
  const SESSION_C = '33333333-cccc-4333-8333-cccccccccccc';
  activeCid = SESSION_C;
  env.win.location.pathname = `/c/${SESSION_C}`;
  liveMsg.textContent = 'Clean Session C question';
  ctrl.syncSessionScope(SESSION_C);
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), true, '显式切换新会话后应干净恢复气泡引导');
  activeCid = SESSION_B;
  env.win.location.pathname = `/c/${SESSION_B}`;
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '未调用 syncSessionScope 时 activeCid 切换后不得复用旧会话气泡或用旧 DOM 弹新气泡');

  ctrl.dispose();
});

test('9: 主题解析优先级守卫、真实 fs 写盘失败零水位缓存污染、后端 guideSeen=false 自愈与 run-tests 注册守卫', async (t) => {
  // 9A: 主题优先级：data-panel-tone="dark" 必须压倒 html 上的 data-om-session-tabs-tone="light" 与 .light-theme
  const envTheme = createGeomHarness({ innerWidth: 1280, innerHeight: 800 });
  envTheme.doc.documentElement.className = 'light-theme';
  envTheme.doc.documentElement.setAttribute('data-om-session-tabs-tone', 'light');
  const meterDark = envTheme.doc.createElement('div');
  meterDark.id = 'ag-context-meter';
  meterDark.setAttribute('data-panel-tone', 'dark');
  envTheme.doc.body.appendChild(meterDark);

  const ctrlTheme = cmdkMod.createCommandPaletteAndNavController({
    document: envTheme.doc,
    window: envTheme.win,
    storage: envTheme.localStorage,
    observeChatDom: false,
    observeLayout: false,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrlTheme.start();
  const navRoot = envTheme.doc.getElementById('ag-cmdk-nav-root');
  assert.ok(navRoot);
  assert.equal(navRoot.getAttribute('data-ag-cp-theme'), 'dark', 'data-panel-tone="dark" 必须压倒次级浅色标记');
  assert.equal(navRoot.classList.contains('light-theme'), false);
  ctrlTheme.dispose();

  // 9B: 真实 fs (fsImpl === fs) 下写盘失败：clearAll 与 restoreBookmarks 绝不提前污染 inMemoryWatermarkCache
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'acv-star-guide-realfs-'));
  t.after(async () => { await fsp.rm(root, { recursive: true, force: true }); });

  // 场景 1: setGuideSeen 目标路径是目录 -> 真实 fs 下失败 -> 不得污染 watermark 缓存
  const dirState = path.join(root, 'dir-conflict');
  await fsp.mkdir(path.join(dirState, bookmarksMod.BOOKMARKS_FILENAME), { recursive: true });
  const setBlocked = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'setGuideSeen', guideSeen: true },
    { stateDir: dirState }
  );
  assert.equal(setBlocked.ok, false);
  await fsp.rm(path.join(dirState, bookmarksMod.BOOKMARKS_FILENAME), { recursive: true, force: true });
  const listAfterDirRemoved = bookmarksMod.dispatchSessionBookmarksAction({ action: 'list' }, { stateDir: dirState });
  assert.equal(listAfterDirRemoved.ok, true);
  assert.equal(listAfterDirRemoved.guideSeen, false, '真实 fs 下写盘失败不得污染内存 guideSeen 水位缓存');

  // 场景 2: restoreBookmarks 在已有 clearAll 水位且写盘失败时，不得提前清零 clearedAt 导致旧书签复活
  const restoreState = path.join(root, 'restore-fail');
  bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'add', bookmark: { cascadeId: SESSION_A, stepIndex: 1, preview: 'old', createdAt: 1000 } },
    { stateDir: restoreState, nowMs: 1000 }
  );
  const cleared = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'clearAll', keepClearedWatermark: true },
    { stateDir: restoreState, nowMs: 2000 }
  );
  assert.equal(cleared.ok, true);
  assert.equal(cleared.clearedAt, 2000);
  // 替换文件为目录制造真实 fs 写入失败
  const bmFile = bookmarksMod.resolveBookmarksFilePath({ stateDir: restoreState });
  await fsp.unlink(bmFile);
  await fsp.mkdir(bmFile, { recursive: true });
  const badRestore = bookmarksMod.dispatchSessionBookmarksAction(
    { action: 'restoreBookmarks', bookmarks: [{ cascadeId: SESSION_A, stepIndex: 1, preview: 'old', createdAt: 1000 }] },
    { stateDir: restoreState, nowMs: 3000 }
  );
  assert.equal(badRestore.ok, false);
  await fsp.rm(bmFile, { recursive: true, force: true });
  const listAfterBadRestore = bookmarksMod.dispatchSessionBookmarksAction({ action: 'list' }, { stateDir: restoreState });
  assert.equal(listAfterBadRestore.ok, true);
  assert.equal(listAfterBadRestore.clearedAt, 2000, 'restoreBookmarks 写盘失败绝不得提前清零 clearedAt 内存水位');

  // 9C: 前端收到后端 res.guideSeen === false 时不乐观锁死，且已有旧书签时自动补写 setGuideSeen
  const envHeal = createGeomHarness({ innerWidth: 1280, innerHeight: 800 });
  const convH = envHeal.doc.createElement('div');
  convH.setAttribute('data-testid', 'conversation-view');
  convH.setAttribute('data-cascade-id', SESSION_A);
  convH._rect = { left: 256, top: 40, right: 1200, bottom: 760, width: 944, height: 720 };
  envHeal.doc.body.appendChild(convH);
  let setGuideHealCount = 0;
  let forceFalseOnce = true;
  const ctrlHeal = cmdkMod.createCommandPaletteAndNavController({
    document: envHeal.doc,
    window: envHeal.win,
    storage: envHeal.localStorage,
    observeChatDom: false,
    observeLayout: false,
    getCurrentSession: () => ({ cascadeId: SESSION_A }),
    bookmarksBackend: async (payload) => {
      if (payload.action === 'add') {
        if (forceFalseOnce) {
          forceFalseOnce = false;
          return { ok: true, bookmarks: [payload.bookmark], guideSeen: false };
        }
        return { ok: true, bookmarks: [payload.bookmark], guideSeen: true };
      }
      if (payload.action === 'setGuideSeen') {
        setGuideHealCount += 1;
        return { ok: true, bookmarks: [], guideSeen: true };
      }
      return {
        ok: true,
        bookmarks: [{ id: `${SESSION_A}:2`, cascadeId: SESSION_A, stepIndex: 2, role: 'user', preview: 'legacy', createdAt: 100 }],
        guideSeen: false
      };
    }
  });
  ctrlHeal.start();
  await ctrlHeal.syncBookmarksFromBackend();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(setGuideHealCount, 1, '磁盘存在旧书签但 guideSeen=false 时应自动向后端补写 setGuideSeen');
  ctrlHeal.dispose();

  // 9D: 确认本回归测试已注册到 scripts/run-tests.js
  const runnerSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'run-tests.js'), 'utf8');
  assert.ok(runnerSrc.includes('tests/meter-star-guide-overlap-and-safety.test.js'), '新回归测试必须注册到 scripts/run-tests.js');
});

test('10: 滚动视口边缘裁剪仅露 ~3px 的星标（上下/水平）不得锚定气泡，充分可见星标正常锚定', () => {
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', SESSION_A);
  conv._rect = { left: 256, top: 40, right: 1200, bottom: 860, width: 944, height: 820 };

  const vp = env.doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.style.overflowY = 'auto';
  vp._rect = { left: 256, top: 100, right: 900, bottom: 700, width: 644, height: 600 };
  conv.appendChild(vp);

  const msgTopClipped = env.doc.createElement('div');
  msgTopClipped.setAttribute('data-testid', 'user-message');
  msgTopClipped.setAttribute('data-step-index', '0');
  msgTopClipped.textContent = 'Top edge clipped 3px';
  vp.appendChild(msgTopClipped);

  const msgBottomClipped = env.doc.createElement('div');
  msgBottomClipped.setAttribute('data-testid', 'user-message');
  msgBottomClipped.setAttribute('data-step-index', '1');
  msgBottomClipped.textContent = 'Bottom edge clipped 3px';
  vp.appendChild(msgBottomClipped);

  const msgRightClipped = env.doc.createElement('div');
  msgRightClipped.setAttribute('data-testid', 'user-message');
  msgRightClipped.setAttribute('data-step-index', '2');
  msgRightClipped.textContent = 'Right edge clipped 3px';
  vp.appendChild(msgRightClipped);

  const msgVisible = env.doc.createElement('div');
  msgVisible.setAttribute('data-testid', 'user-message');
  msgVisible.setAttribute('data-step-index', '3');
  msgVisible.textContent = 'Clearly visible star';
  vp.appendChild(msgVisible);

  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const starTop = msgTopClipped.querySelector('.ag-msg-star');
  const starBottom = msgBottomClipped.querySelector('.ag-msg-star');
  const starRight = msgRightClipped.querySelector('.ag-msg-star');
  const starVis = msgVisible.querySelector('.ag-msg-star');
  assert.ok(starTop && starBottom && starRight && starVis);

  // 三个边缘被裁剪的星标在 scrollInfo.clip (100..700 / 256..900) 中均仅露出 3px（< 8px）
  starTop._rect = { left: 420, top: 81, right: 442, bottom: 103, width: 22, height: 22 };
  starBottom._rect = { left: 420, top: 697, right: 442, bottom: 719, width: 22, height: 22 };
  starRight._rect = { left: 897, top: 260, right: 919, bottom: 282, width: 22, height: 22 };
  // 先把第 4 个星标放到视口外 -> 所有候选均被裁剪或离屏 -> 绝不弹出气泡
  starVis._rect = { left: 420, top: 960, right: 442, bottom: 982, width: 22, height: 22 };

  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '仅在滚动视口边缘露出 3px 的星标不得锚定引导气泡');

  // 将第 4 个星标移入视口顶部露出 12px（>= 8px），应跳过前三个残缺星标精准锚定第 4 个
  starVis._rect = { left: 420, top: 90, right: 442, bottom: 112, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();
  const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guide, '应跳过 3px 边缘裁剪星标，绑定到可见高度 >= 8px 的星标 3');
  assert.equal(guide.getAttribute('data-ag-star-guide-step'), '3');

  ctrl.dispose();
});

test('11: 分屏 composerObserveTargets 优先活跃窗格且祖先去重防饿死 + composer 撑高后 settle timer 零闪烁与显式切会话干净恢复', () => {
  const env = createGeomHarness({ innerWidth: 1400, innerHeight: 900 });
  const roInstances = [];
  env.win.ResizeObserver = class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      roInstances.push(this);
    }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    trigger() { if (!this.disconnected) this.cb([]); }
  };

  let activeCid = SESSION_A;

  // 左侧非活跃分屏：在 DOM 最前面塞入 4 层嵌套的 COMPOSER_OCCLUDER_SEL + 3 个并列非活跃 composer，试图填满 4-target cap
  const inactivePane = env.doc.createElement('div');
  inactivePane.setAttribute('data-testid', 'conversation-view');
  inactivePane.setAttribute('data-cascade-id', SESSION_B);
  inactivePane._rect = { left: 40, top: 40, right: 640, bottom: 860, width: 600, height: 820 };

  const leftHost = env.doc.createElement('div');
  leftHost.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  leftHost._rect = { left: 60, top: 720, right: 620, bottom: 850, width: 560, height: 130 };
  const leftCard = env.doc.createElement('div');
  leftCard.className = 'surface-composer-card';
  leftCard._rect = { left: 64, top: 726, right: 616, bottom: 846, width: 552, height: 120 };
  const leftBox = env.doc.createElement('div');
  leftBox.setAttribute('data-testid', 'agent-input-box');
  leftBox._rect = { left: 70, top: 740, right: 610, bottom: 820, width: 540, height: 80 };
  const leftAtt = env.doc.createElement('div');
  leftAtt.setAttribute('data-testid', 'chat-composer-attachments');
  leftAtt._rect = { left: 70, top: 726, right: 610, bottom: 740, width: 540, height: 14 };
  leftBox.appendChild(leftAtt);
  leftCard.appendChild(leftBox);
  leftHost.appendChild(leftCard);
  inactivePane.appendChild(leftHost);

  for (let i = 0; i < 3; i += 1) {
    const extraInactive = env.doc.createElement('div');
    extraInactive.setAttribute('data-testid', 'composer');
    extraInactive._rect = { left: 60 + i * 20, top: 650, right: 200 + i * 20, bottom: 700, width: 140, height: 50 };
    inactivePane.appendChild(extraInactive);
  }

  // 右侧活跃分屏 convView（位于 DOM 后方）
  const activePane = env.doc.createElement('div');
  activePane.setAttribute('data-testid', 'conversation-view');
  activePane.setAttribute('data-cascade-id', SESSION_A);
  activePane.setAttribute('data-focused', 'true');
  activePane._rect = { left: 700, top: 40, right: 1360, bottom: 860, width: 660, height: 820 };

  const activeVp = env.doc.createElement('div');
  activeVp.setAttribute('data-testid', 'autoscroll-viewport');
  activeVp.style.overflowY = 'auto';
  activeVp._rect = { left: 700, top: 40, right: 1360, bottom: 700, width: 660, height: 660 };
  activePane.appendChild(activeVp);

  // 上方另一条消息（最初在视口外，撑高输入框前移入可视区，确保若无抑制 settle timer 会闪回弹到它身上）
  const msgUpper = env.doc.createElement('div');
  msgUpper.setAttribute('data-testid', 'user-message');
  msgUpper.setAttribute('data-step-index', '0');
  msgUpper.textContent = 'Upper visible message';
  activeVp.appendChild(msgUpper);

  const msgAnchor = env.doc.createElement('div');
  msgAnchor.setAttribute('data-testid', 'user-message');
  msgAnchor.setAttribute('data-step-index', '1');
  msgAnchor.textContent = 'Anchor message near composer';
  activeVp.appendChild(msgAnchor);

  const activeTriggerBtn = env.doc.createElement('button');
  activeTriggerBtn.textContent = 'Quote output';
  activeVp.appendChild(activeTriggerBtn);

  // 活跃分屏的外部浮动 composer（挂在 body 下、在 DOM 最后方，但水平与 activePane 重叠）且内部嵌套 card/box
  const rightFloatingHost = env.doc.createElement('div');
  rightFloatingHost.setAttribute('data-testid', 'aux-pane-floating-composer-host');
  rightFloatingHost._rect = { left: 720, top: 710, right: 1340, bottom: 850, width: 620, height: 140 };
  const rightFloatingCard = env.doc.createElement('div');
  rightFloatingCard.className = 'surface-composer-card';
  rightFloatingCard._rect = { left: 728, top: 718, right: 1332, bottom: 842, width: 604, height: 124 };
  rightFloatingHost.appendChild(rightFloatingCard);

  env.doc.body.appendChild(inactivePane);
  env.doc.body.appendChild(activePane);
  env.doc.body.appendChild(rightFloatingHost);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: true,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSessionId: () => activeCid
  });
  ctrl.start();
  ctrl.enhanceMessageStars(activePane);

  const starUpper = msgUpper.querySelector('.ag-msg-star');
  const starAnchor = msgAnchor.querySelector('.ag-msg-star');
  assert.ok(starUpper && starAnchor);

  // 初始仅 starAnchor 在视口内，使气泡绑定到 starAnchor
  starUpper._rect = { left: 820, top: -200, right: 842, bottom: -178, width: 22, height: 22 };
  starAnchor._rect = { left: 820, top: 560, right: 842, bottom: 582, width: 22, height: 22 };
  ctrl.syncNavCapsuleGeometry();

  const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guide);
  assert.equal(guide.getAttribute('data-ag-star-guide-step'), '1');

  // 校验 starGuideComposerResizeObserver 必然观察了活跃窗格的 rightFloatingHost，且未观察嵌套后代 rightFloatingCard / leftCard
  const activeGuideRo = roInstances.find((ro) => !ro.disconnected && ro.targets.has(rightFloatingHost));
  assert.ok(activeGuideRo, '分屏场景下活跃 convView 对应的 composer 绝不得被左侧非活跃窗格嵌套节点饿死');
  assert.equal(activeGuideRo.targets.has(rightFloatingCard), false, '同 composer 嵌套后代必须去重，仅观察最外层宿主');
  assert.equal(activeGuideRo.targets.has(leftCard), false, '非活跃窗格嵌套后代同样必须去重');
  assert.equal(activeGuideRo.targets.has(leftBox), false);
  assert.equal(activeGuideRo.targets.has(leftAtt), false);

  // 让 starUpper 进入视口安全区，随后模拟先排队了 navDocClickHandler settle timer，紧接着 composer 撑高盖住 starAnchor
  starUpper._rect = { left: 820, top: 180, right: 842, bottom: 202, width: 22, height: 22 };
  activeTriggerBtn.click(); // 仅触发 click（不触发 pointerdown），使 navDocClickHandler 排队 60/120/160/180/230ms settle timers
  rightFloatingHost._rect = { left: 720, top: 520, right: 1340, bottom: 850, width: 620, height: 330 };
  rightFloatingCard._rect = { left: 728, top: 528, right: 1332, bottom: 842, width: 604, height: 314 };
  activeGuideRo.trigger();
  env.flushRafs();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '活跃窗格 composer 撑高盖住锚点星标后必须立刻隐藏气泡');

  // 推进 80ms / 160ms / 300ms 消化全部 navDocClickHandler settle timers：即使 starUpper 在上方可见，也绝不得闪回气泡！
  env.advanceBy(80);
  env.flushRafs();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '60ms settle timer 触发不得让气泡瞬间闪回');
  env.advanceBy(220);
  env.flushRafs();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '后续 120~230ms settle timers 均不得让气泡闪回');

  // 显式切换到 SESSION_B（激活左侧窗格或单窗格切换）：新会话必须干净可用，不受旧会话 composer-resize 抑制污染
  const msgB = env.doc.createElement('div');
  msgB.setAttribute('data-testid', 'user-message');
  msgB.setAttribute('data-step-index', '0');
  msgB.textContent = 'Fresh message in Session B';
  inactivePane.appendChild(msgB);
  activePane.removeAttribute('data-focused');
  inactivePane.setAttribute('data-focused', 'true');
  activeCid = SESSION_B;
  env.win.location.pathname = `/c/${SESSION_B}`;
  ctrl.enhanceMessageStars(inactivePane);
  const starB = msgB.querySelector('.ag-msg-star');
  assert.ok(starB);
  starB._rect = { left: 180, top: 200, right: 202, bottom: 222, width: 22, height: 22 };
  ctrl.syncSessionScope(SESSION_B);
  ctrl.syncNavCapsuleGeometry();
  const guideB = env.doc.querySelector('[data-ag-star-guide="1"]');
  assert.ok(guideB, '显式切换到新会话 SESSION_B 后引导气泡应干净恢复');
  assert.equal(guideB.getAttribute('data-ag-star-guide-session'), SESSION_B);

  ctrl.dispose();
});

test('12: 纯图片/纯附件无文本轮次跨会话反串台与 React 节点复用 + >160 轮非单调 mountedStars 回退 DOM 顺序二分定位', () => {
  // 12A: 纯图片与纯附件（无文字、无 native data-cascade-id）反串台 & React 复用
  const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912, pathname: `/c/${SESSION_A}` });
  let activeCid = SESSION_A;
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };

  const base64Prefix = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(4);
  const imgMsg = env.doc.createElement('div');
  imgMsg.setAttribute('data-testid', 'user-message');
  imgMsg.setAttribute('data-step-index', '0');
  const imgEl = env.doc.createElement('img');
  imgEl.setAttribute('src', `${base64Prefix}SESSION_A_IMAGE_PAYLOAD_1111`);
  imgEl.setAttribute('alt', 'session-a-screenshot');
  imgMsg.appendChild(imgEl);
  imgMsg._rect = { left: 320, top: 160, right: 780, bottom: 260, width: 460, height: 100 };

  const attMsg = env.doc.createElement('div');
  attMsg.setAttribute('data-testid', 'user-message');
  attMsg.setAttribute('data-step-index', '1');
  const attChip = env.doc.createElement('div');
  attChip.setAttribute('data-attachment-id', 'att-session-a-42');
  attChip.setAttribute('data-file-name', 'architecture.pdf');
  attMsg.appendChild(attChip);
  attMsg._rect = { left: 320, top: 280, right: 780, bottom: 340, width: 460, height: 60 };

  conv.appendChild(imgMsg);
  conv.appendChild(attMsg);
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: env.now,
    perfNow: env.perfNow,
    getCurrentSessionId: () => activeCid
  });
  ctrl.start();
  ctrl.enhanceMessageStars();

  const imgStar = imgMsg.querySelector('.ag-msg-star');
  const attStar = attMsg.querySelector('.ag-msg-star');
  assert.ok(imgStar && attStar);
  imgStar._rect = { left: 500, top: 170, right: 522, bottom: 192, width: 22, height: 22 };
  attStar._rect = { left: 500, top: 290, right: 522, bottom: 312, width: 22, height: 22 };

  const initialImgSig = imgMsg.getAttribute('data-ag-bound-sig');
  const initialAttSig = attMsg.getAttribute('data-ag-bound-sig');
  assert.equal(imgMsg.getAttribute('data-ag-bound-cid'), SESSION_A);
  assert.ok(initialImgSig && initialImgSig.startsWith('__media__:'), '纯图片轮次应生成确定性非空媒体指纹签名');
  assert.ok(initialAttSig && initialAttSig.startsWith('__media__:'), '纯附件轮次应生成确定性非空附件指纹签名');

  // 切换到 Session B，但 React 尚未卸载旧图片/附件 DOM
  activeCid = SESSION_B;
  env.win.location.pathname = `/c/${SESSION_B}`;
  ctrl.syncSessionScope(SESSION_B);
  ctrl.syncNavCapsuleGeometry();
  assert.equal(Boolean(env.doc.querySelector('[data-ag-star-guide="1"]')), false, '不得基于未卸载的纯图片/附件旧会话 DOM 为 Session B 弹出引导气泡');

  // 过渡期内点击旧图片/附件星标绝不得串台写入 Session B
  imgStar.click();
  attStar.click();
  assert.equal(ctrl.getBookmarks(SESSION_B).length, 0, '未卸载的纯图片/附件旧会话星标点击绝不得串台写入 Session B');

  // 模拟 React 复用 imgMsg 节点渲染 Session B 的另一张同前缀 base64 图片 + 复用 attMsg 渲染 Session B 新附件
  imgEl.setAttribute('src', `${base64Prefix}SESSION_B_DIFFERENT_IMAGE_9999`);
  attChip.setAttribute('data-attachment-id', 'att-session-b-99');
  ctrl.refreshStarStates({ scanDom: true });
  assert.equal(imgMsg.getAttribute('data-ag-bound-cid'), SESSION_B, 'React 复用节点更换图片内容后必须允许重新绑定到 Session B');
  assert.notEqual(imgMsg.getAttribute('data-ag-bound-sig'), initialImgSig, '同前缀不同内容的 base64 图片必须产生不同签名');
  assert.equal(attMsg.getAttribute('data-ag-bound-cid'), SESSION_B, 'React 复用节点更换附件后必须允许重新绑定到 Session B');

  imgStar.click();
  assert.equal(ctrl.getBookmarks(SESSION_B).length, 1, 'React 复用渲染 Session B 新图片后点击星标应正常收藏到 Session B');
  ctrl.dispose();

  // 12B: >160 轮非单调 mountedStars（历史消息 prepend 导致老轮次落在 Set 末尾）回退 DOM 顺序精准命中
  const runNonMonotonicScenario = (label, buildMountOrder, visibleStep) => {
    const envLong = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
    const convL = envLong.doc.createElement('div');
    convL.setAttribute('data-testid', 'conversation-view');
    convL.setAttribute('data-cascade-id', SESSION_A);
    convL._rect = { left: 256, top: 40, right: 1357, bottom: 860, width: 1101, height: 820 };
    const vpL = envLong.doc.createElement('div');
    vpL.setAttribute('data-testid', 'autoscroll-viewport');
    vpL.style.overflowY = 'auto';
    vpL._rect = { left: 256, top: 40, right: 1357, bottom: 720, width: 1101, height: 680 };
    convL.appendChild(vpL);
    envLong.doc.body.appendChild(convL);

    const ctrlL = cmdkMod.createCommandPaletteAndNavController({
      document: envLong.doc,
      window: envLong.win,
      storage: envLong.localStorage,
      lang: 'zh-CN',
      observeChatDom: false,
      observeLayout: false,
      setTimeout: envLong.setTimeoutFn,
      clearTimeout: envLong.clearTimeoutFn,
      requestAnimationFrame: envLong.requestAnimationFrame,
      cancelAnimationFrame: envLong.cancelAnimationFrame,
      now: envLong.now,
      perfNow: envLong.perfNow,
      getCurrentSession: () => ({ cascadeId: SESSION_A })
    });
    ctrlL.start();

    const totalTurns = 220;
    const msgs = [];
    for (let i = 0; i < totalTurns; i += 1) {
      const m = envLong.doc.createElement('div');
      m.setAttribute('data-testid', 'user-message');
      m.setAttribute('data-step-index', String(i));
      m.textContent = `Long session turn #${i}`;
      msgs.push(m);
    }
    // 按测试构造的加载顺序挂载到 DOM 与 mountedStars，确保 DOM 最终保持 0..219 顺序而 mountedStars 乱序
    const { mountBatches } = buildMountOrder(msgs);
    for (const batch of mountBatches) {
      if (batch.prepend) {
        const anchor = vpL.children[0] || null;
        for (const m of batch.nodes) vpL.insertBefore(m, anchor);
      } else {
        for (const m of batch.nodes) vpL.appendChild(m);
      }
      ctrlL.enqueueAddedNodes(batch.nodes);
      ctrlL.flushIncrementalQueue();
    }

    // 布局坐标严格按 DOM 顺序 0..219 递增，仅 visibleStep 位于视口中部 (y=240)，其余全在视口上下外部
    for (let i = 0; i < totalTurns; i += 1) {
      const star = msgs[i].querySelector('.ag-msg-star');
      assert.ok(star, `${label}: turn ${i} 应已挂载星标`);
      const y = i < visibleStep ? (-4000 + i * 70) : (i === visibleStep ? 240 : (920 + (i - visibleStep) * 70));
      msgs[i]._rect = { left: 320, top: y - 8, right: 820, bottom: y + 32, width: 500, height: 40 };
      star._rect = { left: 500, top: y, right: 522, bottom: y + 22, width: 22, height: 22 };
    }

    ctrlL.syncNavCapsuleGeometry();
    const guideL = envLong.doc.querySelector('[data-ag-star-guide="1"]');
    assert.ok(guideL, `${label}: >160 轮非单调 mountedStars 必须回退 DOM 顺序命中可见星标 ${visibleStep}`);
    assert.equal(guideL.getAttribute('data-ag-star-guide-step'), String(visibleStep));
    ctrlL.dispose();
  };

  // 情形 i：先挂载 40..219，再 prepend 0..39 -> mountedStars=[40..219, 0..39]，可见 turn 5 在 Set 末尾 index 185 > 160
  runNonMonotonicScenario(
    'prepend-history-tail',
    (msgs) => ({
      mountBatches: [
        { prepend: false, nodes: msgs.slice(40, 220) },
        { prepend: true, nodes: msgs.slice(0, 40) }
      ]
    }),
    5
  );

  // 情形 ii：隐蔽局部乱序 mountedStars=[10..189, 190..219, 0..9] 或 [10..189, 0..9, 190..219]（抽样点看似单调），可见 turn 4 在 index 184 > 160
  runNonMonotonicScenario(
    'hidden-middle-prepend',
    (msgs) => ({
      mountBatches: [
        { prepend: false, nodes: msgs.slice(10, 190) },
        { prepend: true, nodes: msgs.slice(0, 10) },
        { prepend: false, nodes: msgs.slice(190, 220) }
      ]
    }),
    4
  );
});

test('13: resolveTheme 同步 html[data-ag-cp-theme] 与 body.dark-theme / meter[data-panel-tone="dark"] 覆盖及 dispose 清理', () => {
  const env = createGeomHarness({ innerWidth: 1280, innerHeight: 800 });
  env.doc.documentElement.className = 'light-theme';
  env.doc.body.className = 'dark-theme';

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    observeChatDom: false,
    observeLayout: false,
    getCurrentSession: () => ({ cascadeId: SESSION_A })
  });
  ctrl.start();

  const navRoot = env.doc.getElementById('ag-cmdk-nav-root');
  assert.ok(navRoot);
  assert.equal(navRoot.getAttribute('data-ag-cp-theme'), 'dark', 'html.light-theme + body.dark-theme 时 #ag-cmdk-nav-root 应解析为 dark');
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'dark', '权威解析主题应同步至 html[data-ag-cp-theme]');

  // 去掉 body.dark-theme 并由 #ag-context-meter[data-panel-tone="dark"] 覆盖
  env.doc.body.className = '';
  const meter = env.doc.createElement('div');
  meter.id = 'ag-context-meter';
  meter.setAttribute('data-panel-tone', 'dark');
  env.doc.body.appendChild(meter);
  ctrl.syncTheme();
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'dark');

  // 切换 meter 为 light，同步应变为 light
  meter.setAttribute('data-panel-tone', 'light');
  ctrl.syncTheme();
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'light');

  // dispose 后应干净清理 html[data-ag-cp-theme]
  ctrl.dispose();
  assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), null, 'dispose 后应清理 html[data-ag-cp-theme]');
});

test('14: 深度边界加固：内层主题压倒外层、已读态零重排自动主题同步、前置多路径 SVG/深层图片反串台与增量复用、共享分屏层不吞噬观察者、convRect 3px 裁剪、单点隐藏与深检耗尽回退、历史消息附件不误判为输入框', () => {
  // 14A: html[data-theme="light"] + body.dark-theme -> resolveTheme 必须返回 dark，且已读态运行时翻转 meter[data-panel-tone] 自动同步零多余 rAF
  {
    const env = createGeomHarness({
      innerWidth: 1280,
      innerHeight: 800,
      initialStorage: { [cmdkMod.BOOKMARK_STAR_GUIDE_STORAGE_KEY]: '1' }
    });
    const mos = [];
    env.win.MutationObserver = class FakeMO {
      constructor(cb) { this.cb = cb; this.obs = []; mos.push(this); }
      observe(el, cfg) { this.obs.push({ el, cfg }); }
      disconnect() { this.obs = []; }
    };
    env.doc.documentElement.setAttribute('data-theme', 'light');
    env.doc.body.className = 'dark-theme';
    const meter = env.doc.createElement('div');
    meter.id = 'ag-context-meter';
    env.doc.body.appendChild(meter);

    const ctrl = cmdkMod.createCommandPaletteAndNavController({
      document: env.doc,
      window: env.win,
      storage: env.localStorage,
      observeChatDom: false,
      observeLayout: false,
      requestAnimationFrame: env.requestAnimationFrame,
      cancelAnimationFrame: env.cancelAnimationFrame,
      getCurrentSession: () => ({ cascadeId: SESSION_A })
    });
    ctrl.start();
    assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'dark', 'body.dark-theme 必须压倒外层 html[data-theme="light"]');

    env.doc.body.className = '';
    meter.setAttribute('data-panel-tone', 'light');
    const themeMo = mos.find((m) => m.obs.some((o) => o.el === meter && Array.isArray(o.cfg?.attributeFilter) && o.cfg.attributeFilter.includes('data-panel-tone')));
    assert.ok(themeMo, 'navThemeObserver 必须观察 #ag-context-meter[data-panel-tone]');
    env.rafQueue.clear();
    themeMo.cb([{ type: 'attributes', target: meter, attributeName: 'data-panel-tone' }]);
    assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'light', '已读态下 meter 切换 light 应自动同步 html[data-ag-cp-theme]');
    assert.equal(env.rafQueue.size, 0, '纯主题属性变更不应触发多余的几何重排 rAF');

    meter.setAttribute('data-panel-tone', 'dark');
    themeMo.cb([{ type: 'attributes', target: meter, attributeName: 'data-panel-tone' }]);
    assert.equal(env.doc.documentElement.getAttribute('data-ag-cp-theme'), 'dark', '已读态下 meter 切回 dark 应自动同步 html[data-ag-cp-theme]');
    assert.equal(env.rafQueue.size, 0, '纯主题属性变更必须保持 0 额外几何 rAF');
    ctrl.dispose();
  }

  // 14B: 多路径 <svg> 图标前置 + 7 层深层嵌套 <img> + 路由切换后增量复用节点重绑定 + 历史消息 data-attachment-id 不误判为 composer
  {
    const env = createGeomHarness({ innerWidth: 1365, innerHeight: 912, pathname: `/c/${SESSION_A}` });
    let activeCid = SESSION_A;
    const conv = env.doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    conv._rect = { left: 200, top: 40, right: 1200, bottom: 860, width: 1000, height: 820 };
    const vp = env.doc.createElement('div');
    vp.setAttribute('data-testid', 'autoscroll-viewport');
    vp.style.overflowY = 'auto';
    vp._rect = { left: 200, top: 40, right: 1200, bottom: 720, width: 1000, height: 680 };
    conv.appendChild(vp);

    const svgImgMsg = env.doc.createElement('div');
    svgImgMsg.setAttribute('data-testid', 'user-message');
    svgImgMsg.setAttribute('data-step-index', '0');
    const svg = env.doc.createElement('svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    for (let i = 0; i < 6; i += 1) {
      const p = env.doc.createElement('path');
      p.setAttribute('d', `M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M${i} 0L24 24`);
      svg.appendChild(p);
    }
    const imgEl = env.doc.createElement('img');
    imgEl.setAttribute('src', 'blob:file:///session-a-photo-111');
    svgImgMsg.appendChild(svg);
    svgImgMsg.appendChild(imgEl);

    const deepMsg = env.doc.createElement('div');
    deepMsg.setAttribute('data-testid', 'user-message');
    deepMsg.setAttribute('data-step-index', '1');
    deepMsg.setAttribute('data-attachment-id', 'hist-att-1');
    let curWrap = deepMsg;
    for (let d = 0; d < 6; d += 1) {
      const w = env.doc.createElement('div');
      curWrap.appendChild(w);
      curWrap = w;
    }
    const deepImg = env.doc.createElement('img');
    deepImg.setAttribute('src', 'blob:file:///deep-nested-img-7');
    curWrap.appendChild(deepImg);

    const reuseMsg = env.doc.createElement('div');
    reuseMsg.setAttribute('data-testid', 'user-message');
    reuseMsg.setAttribute('data-step-index', '2');
    reuseMsg.textContent = 'Session A incremental text';

    vp.appendChild(svgImgMsg);
    vp.appendChild(deepMsg);
    vp.appendChild(reuseMsg);
    env.doc.body.appendChild(conv);

    const ctrl = cmdkMod.createCommandPaletteAndNavController({
      document: env.doc,
      window: env.win,
      storage: env.localStorage,
      observeChatDom: false,
      observeLayout: false,
      getCurrentSessionId: () => activeCid
    });
    ctrl.start();
    ctrl.enqueueAddedNodes([svgImgMsg, deepMsg, reuseMsg]);
    ctrl.flushIncrementalQueue();

    assert.ok(deepMsg.querySelector('.ag-msg-star'), '位于历史对话视口内携带 data-attachment-id 的 user-message 不得被误判为 composer 而不挂星标');
    const deepSig = deepMsg.getAttribute('data-ag-bound-sig');
    assert.ok(deepSig && deepSig.startsWith('__media__:'), '7 层嵌套图片必须生成非空媒体签名');
    const svgImgSigA = svgImgMsg.getAttribute('data-ag-bound-sig');
    assert.ok(svgImgSigA && svgImgSigA.includes('session-a-photo-111'), '前置多路径 SVG 图标不得挤占或截断后续 <img> 签名');

    // 切到 SESSION_B，React 复用 svgImgMsg 更换 <img>，同时复用 reuseMsg 替换子节点（清除了旧星标）
    activeCid = SESSION_B;
    env.win.location.pathname = `/c/${SESSION_B}`;
    ctrl.onSessionRouteChange(SESSION_B);
    imgEl.setAttribute('src', 'blob:file:///session-b-photo-999');
    ctrl.refreshStarStates({ scanDom: true });
    assert.equal(svgImgMsg.getAttribute('data-ag-bound-cid'), SESSION_B, '前置 SVG 后 <img> 内容变化后必须允许重绑 SESSION_B');
    assert.notEqual(svgImgMsg.getAttribute('data-ag-bound-sig'), svgImgSigA);

    const oldReuseStar = reuseMsg.querySelector('.ag-msg-star');
    reuseMsg.removeChild(oldReuseStar);
    reuseMsg.removeAttribute('data-ag-star-attached');
    reuseMsg.textContent = 'Session B incremental text';
    ctrl.enqueueAddedNodes([reuseMsg]);
    ctrl.flushIncrementalQueue();
    assert.equal(reuseMsg.getAttribute('data-ag-bound-cid'), SESSION_B, '增量 attachStarToMessageNode 发现签名变化后必须更新 data-ag-bound-cid');
    assert.equal(reuseMsg.getAttribute('data-ag-bound-sig'), 'Session B incremental text');
    ctrl.dispose();
  }

  // 14C: 分屏共享外层 .floating-composers-layer 不吞噬右屏独立 composer，且 convRect 底边 3px 裁剪被拒绝
  {
    const env = createGeomHarness({ innerWidth: 1400, innerHeight: 900 });
    const roInstances = [];
    env.win.ResizeObserver = class FakeRO {
      constructor(cb) { this.cb = cb; this.targets = new Set(); this.disconnected = false; roInstances.push(this); }
      observe(el) { this.targets.add(el); }
      unobserve(el) { this.targets.delete(el); }
      disconnect() { this.disconnected = true; this.targets.clear(); }
    };
    const activePane = env.doc.createElement('div');
    activePane.setAttribute('data-testid', 'conversation-view');
    activePane.setAttribute('data-cascade-id', SESSION_A);
    activePane.setAttribute('data-focused', 'true');
    activePane._rect = { left: 700, top: 100, right: 1360, bottom: 700, width: 660, height: 600 };
    const msgSafe = env.doc.createElement('div');
    msgSafe.setAttribute('data-testid', 'user-message');
    msgSafe.setAttribute('data-step-index', '0');
    msgSafe.textContent = 'Safe above right composer';
    const msgBottom3px = env.doc.createElement('div');
    msgBottom3px.setAttribute('data-testid', 'user-message');
    msgBottom3px.setAttribute('data-step-index', '1');
    msgBottom3px.textContent = 'Conv bottom 3px clipped';
    activePane.appendChild(msgBottom3px);
    activePane.appendChild(msgSafe);

    const sharedLayer = env.doc.createElement('div');
    sharedLayer.className = 'floating-composers-layer';
    sharedLayer._rect = { left: 0, top: 500, right: 1360, bottom: 860, width: 1360, height: 360 };
    const leftComp = env.doc.createElement('div');
    leftComp.setAttribute('data-testid', 'aux-pane-floating-composer-host');
    leftComp._rect = { left: 40, top: 500, right: 640, bottom: 860, width: 600, height: 360 };
    const leftInp = env.doc.createElement('div');
    leftInp.setAttribute('contenteditable', 'true');
    leftInp._rect = { left: 60, top: 540, right: 620, bottom: 820, width: 560, height: 280 };
    leftComp.appendChild(leftInp);
    const rightComp = env.doc.createElement('div');
    rightComp.setAttribute('data-testid', 'aux-pane-floating-composer-host');
    rightComp._rect = { left: 720, top: 720, right: 1340, bottom: 860, width: 620, height: 140 };
    const rightInp = env.doc.createElement('div');
    rightInp.setAttribute('contenteditable', 'true');
    rightInp._rect = { left: 740, top: 750, right: 1320, bottom: 820, width: 580, height: 70 };
    rightComp.appendChild(rightInp);
    sharedLayer.appendChild(leftComp);
    sharedLayer.appendChild(rightComp);
    env.doc.body.appendChild(activePane);
    env.doc.body.appendChild(sharedLayer);

    const ctrl = cmdkMod.createCommandPaletteAndNavController({
      document: env.doc,
      window: env.win,
      storage: env.localStorage,
      observeChatDom: false,
      observeLayout: false,
      getCurrentSessionId: () => SESSION_A
    });
    ctrl.start();
    ctrl.enhanceMessageStars();

    const starBottom3px = msgBottom3px.querySelector('.ag-msg-star');
    const starSafe = msgSafe.querySelector('.ag-msg-star');
    starBottom3px._rect = { left: 800, top: 697, right: 822, bottom: 719, width: 22, height: 22 }; // convRect.bottom=700 -> 仅露 3px
    starSafe._rect = { left: 800, top: 600, right: 822, bottom: 622, width: 22, height: 22 }; // 距 rightComp(720) 仍有 98px 空间

    ctrl.syncNavCapsuleGeometry();
    const guide = env.doc.querySelector('[data-ag-star-guide="1"]');
    assert.ok(guide, '共享外层不得把左屏高度误算成右屏遮挡，应正常显示在 starSafe 上');
    assert.equal(guide.getAttribute('data-ag-star-guide-step'), '0', '应跳过 convRect 底边仅露 3px 的星标 1');
    const activeRo = roInstances.find((ro) => !ro.disconnected && ro.targets.has(rightComp));
    assert.ok(activeRo, 'ResizeObserver 必须直接观察右屏独立 rightComp');
    assert.equal(roInstances.some((ro) => ro.targets.has(sharedLayer)), false, '不得把跨分屏共享外层纳入 ResizeObserver');
    ctrl.dispose();
  }

  // 14D: >160 轮长会话：单点隐藏零尺寸星标不破坏二分查找 + deepEval 耗尽仍回退 DOM 顺序命中
  {
    // 14D-i: 250 轮 DOM 顺序，index 125 零尺寸隐藏，可视星标在尾部 240
    const env1 = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
    const conv1 = env1.doc.createElement('div');
    conv1.setAttribute('data-testid', 'conversation-view');
    conv1.setAttribute('data-cascade-id', SESSION_A);
    conv1._rect = { left: 200, top: 40, right: 1200, bottom: 860, width: 1000, height: 820 };
    const vp1 = env1.doc.createElement('div');
    vp1.setAttribute('data-testid', 'autoscroll-viewport');
    vp1.style.overflowY = 'auto';
    vp1._rect = { left: 200, top: 40, right: 1200, bottom: 720, width: 1000, height: 680 };
    conv1.appendChild(vp1);
    env1.doc.body.appendChild(conv1);
    const msgs1 = [];
    for (let i = 0; i < 250; i += 1) {
      const m = env1.doc.createElement('div');
      m.setAttribute('data-testid', 'user-message');
      m.setAttribute('data-step-index', String(i));
      m.textContent = `Turn ${i}`;
      vp1.appendChild(m);
      msgs1.push(m);
    }
    const ctrl1 = cmdkMod.createCommandPaletteAndNavController({
      document: env1.doc,
      window: env1.win,
      storage: env1.localStorage,
      observeChatDom: false,
      observeLayout: false,
      getCurrentSessionId: () => SESSION_A
    });
    ctrl1.start();
    ctrl1.enhanceMessageStars();
    for (let i = 0; i < 250; i += 1) {
      const s = msgs1[i].querySelector('.ag-msg-star');
      if (i === 125) { s._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; continue; }
      const y = i < 240 ? (-20000 + i * 70) : (i === 240 ? 240 : (920 + (i - 240) * 70));
      s._rect = { left: 400, top: y, right: 422, bottom: y + 22, width: 22, height: 22 };
    }
    ctrl1.syncNavCapsuleGeometry();
    const g1 = env1.doc.querySelector('[data-ag-star-guide="1"]');
    assert.ok(g1, '中点存在单个零尺寸隐藏星标不得破坏二分查找');
    assert.equal(g1.getAttribute('data-ag-star-guide-step'), '240');
    ctrl1.dispose();

    // 14D-ii: 220 轮非单调 mountedStars，前 12 个深检星标被水平裁切耗尽 deepEval，仍回退 DOM 顺序命中 turn 4
    const env2 = createGeomHarness({ innerWidth: 1365, innerHeight: 912 });
    const conv2 = env2.doc.createElement('div');
    conv2.setAttribute('data-testid', 'conversation-view');
    conv2.setAttribute('data-cascade-id', SESSION_A);
    conv2._rect = { left: 200, top: 40, right: 1200, bottom: 860, width: 1000, height: 820 };
    const vp2 = env2.doc.createElement('div');
    vp2.setAttribute('data-testid', 'autoscroll-viewport');
    vp2.style.overflowY = 'auto';
    vp2._rect = { left: 200, top: 40, right: 900, bottom: 720, width: 700, height: 680 };
    conv2.appendChild(vp2);
    env2.doc.body.appendChild(conv2);
    const ctrl2 = cmdkMod.createCommandPaletteAndNavController({
      document: env2.doc,
      window: env2.win,
      storage: env2.localStorage,
      observeChatDom: false,
      observeLayout: false,
      getCurrentSessionId: () => SESSION_A
    });
    ctrl2.start();
    const msgs2 = [];
    for (let i = 0; i < 220; i += 1) {
      const m = env2.doc.createElement('div');
      m.setAttribute('data-testid', 'user-message');
      m.setAttribute('data-step-index', String(i));
      m.textContent = `Turn ${i}`;
      msgs2.push(m);
    }
    for (const m of msgs2.slice(10, 190)) vp2.appendChild(m);
    ctrl2.enqueueAddedNodes(msgs2.slice(10, 190));
    ctrl2.flushIncrementalQueue();
    const firstRef = vp2.children[0];
    for (const m of msgs2.slice(0, 10)) vp2.insertBefore(m, firstRef);
    ctrl2.enqueueAddedNodes(msgs2.slice(0, 10));
    ctrl2.flushIncrementalQueue();
    for (const m of msgs2.slice(190, 220)) vp2.appendChild(m);
    ctrl2.enqueueAddedNodes(msgs2.slice(190, 220));
    ctrl2.flushIncrementalQueue();
    for (let i = 0; i < 220; i += 1) {
      const s = msgs2[i].querySelector('.ag-msg-star');
      if (i >= 10 && i < 22) {
        const y = 300 + (i - 10) * 20;
        s._rect = { left: 897, top: y, right: 919, bottom: y + 22, width: 22, height: 22 };
      } else if (i === 4) {
        s._rect = { left: 400, top: 200, right: 422, bottom: 222, width: 22, height: 22 };
      } else {
        const y = i < 4 ? (-2000 + i * 70) : (900 + i * 20);
        s._rect = { left: 400, top: y, right: 422, bottom: y + 22, width: 22, height: 22 };
      }
    }
    ctrl2.syncNavCapsuleGeometry();
    const g2 = env2.doc.querySelector('[data-ag-star-guide="1"]');
    assert.ok(g2, '非单调 mountedStars 耗尽 deepEval 预算后仍须回退 DOM 顺序命中可见星标 4');
    assert.equal(g2.getAttribute('data-ag-star-guide-step'), '4');
    ctrl2.dispose();
  }
});
