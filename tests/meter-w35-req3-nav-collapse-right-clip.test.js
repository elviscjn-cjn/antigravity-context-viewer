'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');

const cmdkMod = require('../src/renderer/command-palette-and-nav');
const { buildRenderer } = require('../scripts/build-renderer');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');

const ROOT = path.resolve(__dirname, '..');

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
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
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
    try {
      this.ws?.close();
    } catch { }
  }
}

function decodePngRgbRegion(base64Png) {
  const buf = Buffer.from(base64Png, 'base64');
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(buf.subarray(0, 8), sig);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  assert.equal(bitDepth, 8);
  assert.ok(colorType === 2 || colorType === 6);
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };
  let srcOff = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[srcOff++];
    const rowOff = y * stride;
    const prevRowOff = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const byte = raw[srcOff++];
      const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
      const up = y > 0 ? pixels[prevRowOff + x] : 0;
      const upLeft = (y > 0 && x >= bpp) ? pixels[prevRowOff + x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + left) & 0xff;
      else if (filter === 2) val = (byte + up) & 0xff;
      else if (filter === 3) val = (byte + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paeth(left, up, upLeft)) & 0xff;
      pixels[rowOff + x] = val;
    }
  }
  return { width, height, bpp, stride, pixels };
}

function createClockDomEnv(opts = {}) {
  const storageMap = new Map(Object.entries(opts.initialStorage || {}));
  const localStorage = {
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); }
  };

  class ClassList {
    constructor(el) { this.el = el; }
    _set() { return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean)); }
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
      this.textContent = '';
      this._innerHTML = '';
      this.style = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.listeners = new Map();
      this._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.body || cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, '');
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
      let cur = this;
      while (cur && !e.stopped) {
        const set = cur.listeners?.get?.(e.type);
        if (set) { for (const fn of Array.from(set)) fn(e); }
        cur = cur.parentElement || cur.parentNode;
      }
      if (!e.stopped) {
        const docSet = this.ownerDocument?.listeners?.get?.(e.type);
        if (docSet) { for (const fn of Array.from(docSet)) fn(e); }
      }
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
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

  let nowMs = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const setTimeoutFn = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { id, fn, dueAt: nowMs + Math.max(0, Number(ms) || 0), delayMs: Number(ms) || 0 });
    return id;
  };
  const clearTimeoutFn = (id) => {
    timers.delete(id);
  };
  const advanceBy = (deltaMs) => {
    const targetMs = nowMs + Math.max(0, Number(deltaMs) || 0);
    while (true) {
      let earliest = null;
      for (const entry of timers.values()) {
        if (entry.dueAt <= targetMs && (!earliest || entry.dueAt < earliest.dueAt || (entry.dueAt === earliest.dueAt && entry.id < earliest.id))) {
          earliest = entry;
        }
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      nowMs = earliest.dueAt;
      earliest.fn();
    }
    nowMs = targetMs;
  };

  const doc = {
    defaultView: null,
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) { return new El(tag, doc); },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) { for (const fn of Array.from(set)) fn(ev); }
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
      return walk(this.documentElement);
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); }
  };
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let reducedMotion = Boolean(opts.reducedMotion);
  const win = {
    innerWidth: 1365,
    innerHeight: 912,
    document: doc,
    localStorage,
    location: { pathname: '/c/sess-w35-req3', hash: '' },
    matchMedia(query) {
      if (String(query).includes('prefers-reduced-motion')) {
        return { matches: reducedMotion, media: query };
      }
      return { matches: false, media: query };
    },
    addEventListener() { },
    removeEventListener() { }
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    localStorage,
    timers,
    setTimeoutFn,
    clearTimeoutFn,
    advanceBy,
    now: () => nowMs,
    setReducedMotion(val) { reducedMotion = Boolean(val); }
  };
}

test('W35-Req3-1: 双端临时构建与严格 i18n 审计零违规，DOM 内层裁剪轨道与右边界 0px clip-path 防穿墙契约完整', () => {
  const audit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(audit.ok, true);
  assert.equal(audit.totalViolations, 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w35-req3-build-'));
  const prevOut = process.env.AG_RENDERER_OUT;
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.desktop.js');
    const ideOut = path.join(tmpDir, 'meter-renderer.ide.js');
    process.env.AG_RENDERER_OUT = desktopOut;
    const desktopRes = buildRenderer({ targetFile: desktopOut });
    assert.ok(desktopRes.bytes > 100000);
    process.env.AG_RENDERER_OUT = ideOut;
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(ideRes.bytes > 50000);

    const desktopCode = fs.readFileSync(desktopOut, 'utf8');
    assert.ok(desktopCode.includes('ag-nav-capsule-track'));
    assert.ok(desktopCode.includes('clip-path: inset(-68px 0px -20px -24px)'));
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const css = cmdkMod.buildCommandPaletteAndNavCss();
  assert.doesNotMatch(css, /\binfinite\b/i);
  assert.doesNotMatch(css, /\bwill-change\b/i);
  assert.doesNotMatch(css, /body:has\(/);

  assert.match(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule-track\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;[\s\S]*?border-radius:\s*inherit;[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;/
  );
  assert.match(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed,\s*\n#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsing\s*\{\s*\n\s*clip-path:\s*inset\(-68px 0px -20px -24px\);/
  );
  assert.match(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsing \.ag-nav-capsule-body,\s*\n#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsing \[data-ag-nav-action="hide"\]\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*translate3d\(4px, 0, 0\);[\s\S]*?transition:\s*opacity 75ms/
  );
  assert.match(
    css,
    /#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\):not\(\.is-collapsing\) \.ag-nav-capsule-body,\s*\n#ag-cmdk-nav-root \.ag-nav-capsule\.is-collapsed:not\(\.is-hover-expanded\):not\(\.is-collapsing\) \[data-ag-nav-action="hide"\]\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?visibility:\s*hidden;[\s\S]*?pointer-events:\s*none;/
  );
  assert.doesNotMatch(css, /translate3d\(10px,\s*0,\s*0\)\s*scale\(0\.94\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#ag-cmdk-nav-root \.ag-nav-capsule-track/);

  const env = createClockDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 900, bottom: 900, width: 644, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  const toast = env.doc.querySelector('[data-ag-nav-toast]');
  const track = env.doc.querySelector('[data-ag-nav-track="1"]');
  const controls = env.doc.querySelector('[data-ag-nav-controls]');
  const body = env.doc.querySelector('[data-ag-nav-body]');

  assert.ok(cap && toast && track && controls && body);
  assert.equal(toast.parentElement, cap);
  assert.equal(track.parentElement, cap);
  assert.equal(track.contains(toast), false);
  assert.equal(controls.parentElement, track);
  assert.equal(body.parentElement, track);

  ctrl.dispose();
});

test('W35-Req3-2: 展开态切入收起态挂载 140ms .is-collapsing 过渡，支持中途悬停打断恢复、reduced-motion 直达稳态及 dispose 清理', () => {
  const env = createClockDomEnv();
  const conv = env.doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv._rect = { left: 256, top: 40, right: 900, bottom: 900, width: 644, height: 860 };
  env.doc.body.appendChild(conv);

  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: env.doc,
    window: env.win,
    storage: env.localStorage,
    lang: 'zh-CN',
    observeChatDom: false,
    hoverCollapseDelayMs: 200,
    setTimeout: env.setTimeoutFn,
    clearTimeout: env.clearTimeoutFn,
    now: env.now
  });
  ctrl.start();

  const cap = env.doc.querySelector('[data-ag-nav-capsule]');
  assert.equal(cap.classList.contains('is-collapsed'), false);
  assert.equal(cap.classList.contains('is-collapsing'), false);

  ctrl.setNavCapsuleCollapsed(true);
  assert.equal(cap.classList.contains('is-collapsed'), true);
  assert.equal(cap.classList.contains('is-collapsing'), true);
  assert.equal(cap.getAttribute('data-ag-nav-collapsing'), 'true');
  assert.equal(ctrl.getNavCapsuleState().collapsing, true);

  env.advanceBy(80);
  ctrl.syncNavCapsuleGeometry();
  assert.equal(cap.classList.contains('is-collapsing'), true);

  env.advanceBy(70);
  assert.equal(cap.classList.contains('is-collapsed'), true);
  assert.equal(cap.classList.contains('is-collapsing'), false);
  assert.equal(cap.getAttribute('data-ag-nav-collapsing'), 'false');
  assert.equal(ctrl.getNavCapsuleState().collapsing, false);

  ctrl.expandNavCapsuleOnHover();
  assert.equal(cap.classList.contains('is-hover-expanded'), true);
  assert.equal(cap.classList.contains('is-collapsing'), false);

  cap.dispatchEvent({ type: 'mouseleave' });
  env.advanceBy(200);
  assert.equal(cap.classList.contains('is-hover-expanded'), false);
  assert.equal(cap.classList.contains('is-collapsing'), true);

  env.advanceBy(50);
  ctrl.expandNavCapsuleOnHover();
  assert.equal(cap.classList.contains('is-hover-expanded'), true);
  assert.equal(cap.classList.contains('is-collapsing'), false);
  assert.equal(cap.getAttribute('data-ag-nav-collapsing'), 'false');

  env.advanceBy(200);
  assert.equal(cap.classList.contains('is-hover-expanded'), true);
  assert.equal(cap.classList.contains('is-collapsing'), false);

  env.setReducedMotion(true);
  cap.dispatchEvent({ type: 'mouseleave' });
  env.advanceBy(200);
  assert.equal(cap.classList.contains('is-hover-expanded'), false);
  assert.equal(cap.classList.contains('is-collapsing'), false);

  env.setReducedMotion(false);
  ctrl.expandNavCapsuleOnHover();
  cap.dispatchEvent({ type: 'mouseleave' });
  env.advanceBy(200);
  assert.equal(cap.classList.contains('is-collapsing'), true);
  const timersBeforeDispose = env.timers.size;
  assert.ok(timersBeforeDispose >= 1);

  ctrl.dispose();
  assert.equal(env.timers.size, 0);
  env.advanceBy(500);
});

test('W35-Req3-3: 真实浏览器逐帧像素级验证收起全过程右侧白底面板零穿透残影、Toast 气泡不被误裁及小耳朵热区恢复', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const modCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 800px;
    overflow: hidden;
    background: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .workspace {
    display: flex;
    width: 1280px;
    height: 800px;
  }
  .left-nav {
    width: 220px;
    flex: 0 0 220px;
    background: #f3f4f6;
  }
  [data-testid="conversation-view"] {
    width: 680px;
    flex: 0 0 680px;
    height: 800px;
    background: #f8fafc;
    position: relative;
    overflow-y: auto;
  }
  .right-white-pane {
    width: 380px;
    flex: 0 0 380px;
    height: 800px;
    background: #ffffff;
  }
</style>
</head>
<body class="light">
  <div class="workspace">
    <div class="left-nav"></div>
    <div data-testid="conversation-view" data-focused="true" data-cascade-id="sess-w35">
      <div data-testid="user-message" data-step-index="0" style="margin:24px;max-width:460px;">First user prompt</div>
    </div>
    <div class="right-white-pane" id="right-white-pane"></div>
  </div>
  <script src="/command-palette-and-nav.js"></script>
  <script>
    window.__ctrl = window.AGCommandPaletteAndNav.createCommandPaletteAndNavController({
      document,
      window,
      lang: 'zh-CN',
      theme: 'light',
      hoverCollapseDelayMs: 60,
      getCurrentSession: () => ({ cascadeId: 'sess-w35', title: 'W35 Session' }),
      getCurrentSessionMessages: () => [
        { role: 'user', stepIndex: 0, turnIndex: 1, text: 'First user prompt' }
      ],
      resolveNavigationTarget: () => ({ handled: true, boundary: true }),
      onJumpToMessage: () => {}
    });
    window.__ctrl.start();
  </script>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    if (req.url === '/command-palette-and-nav.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(modCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w35-req3-chrome-'));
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
    await new Promise((r) => setTimeout(r, 150));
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  await cdp.evaluate(`new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => {
      const cap = document.querySelector('[data-ag-nav-capsule]');
      if (cap && !cap.hidden) return resolve(true);
      if (Date.now() - t0 > 5000) return reject(new Error('Capsule mount timeout'));
      setTimeout(poll, 25);
    };
    poll();
  })`);

  async function assertRightWhitePanePristine(label) {
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 901, y: 310, width: 140, height: 180, scale: 1 }
    });
    const img = decodePngRgbRegion(shot.data);
    let nonWhiteCount = 0;
    for (let y = 0; y < img.height; y += 1) {
      const row = y * img.stride;
      for (let x = 0; x < img.width; x += 1) {
        const idx = row + x * img.bpp;
        const r = img.pixels[idx];
        const g = img.pixels[idx + 1];
        const b = img.pixels[idx + 2];
        if (r < 254 || g < 254 || b < 254) {
          nonWhiteCount += 1;
        }
      }
    }
    assert.equal(nonWhiteCount, 0, `[${label}] 分割线右侧白底面板不得出现任何穿墙残影像素，实测污染像素数=${nonWhiteCount}`);
  }

  const expandedSnap = await cdp.evaluate(`(() => {
    const cap = document.querySelector('[data-ag-nav-capsule]');
    const track = document.querySelector('[data-ag-nav-track="1"]');
    const toast = document.querySelector('[data-ag-nav-toast]');
    window.__ctrl.jumpToQuestion('next');
    const capRect = cap.getBoundingClientRect();
    const toastRect = toast.getBoundingClientRect();
    return {
      capRight: capRect.right,
      capWidth: capRect.width,
      capHeight: capRect.height,
      trackOverflow: getComputedStyle(track).overflow,
      toastVisible: toast.classList.contains('is-visible'),
      toastBottomAboveCapTop: toastRect.bottom <= capRect.top,
      toastHeight: toastRect.height,
      toastRight: toastRect.right
    };
  })()`);
  assert.equal(expandedSnap.capRight, 888);
  assert.ok(expandedSnap.capWidth >= 75);
  assert.ok(expandedSnap.capHeight >= 90);
  assert.equal(expandedSnap.trackOverflow, 'hidden');
  assert.equal(expandedSnap.toastVisible, true);
  assert.equal(expandedSnap.toastBottomAboveCapTop, true);
  assert.ok(expandedSnap.toastHeight >= 18);
  assert.ok(expandedSnap.toastRight <= 900);

  await cdp.evaluate(`(() => {
    window.__ctrl.setNavCapsuleCollapsed(true);
    return true;
  })()`);

  await new Promise((r) => setTimeout(r, 20));
  const midEarlySnap = await cdp.evaluate(`(() => {
    const cap = document.querySelector('[data-ag-nav-capsule]');
    const r = cap.getBoundingClientRect();
    return {
      isCollapsing: cap.classList.contains('is-collapsing'),
      clipPath: getComputedStyle(cap).clipPath,
      rightEdge: r.right,
      width: r.width,
      height: r.height
    };
  })()`);
  assert.equal(midEarlySnap.isCollapsing, true);
  assert.equal(midEarlySnap.clipPath, 'inset(-68px 0px -20px -24px)');
  assert.ok(midEarlySnap.rightEdge <= 900.5);
  assert.ok(midEarlySnap.width > 50, '收起过渡期内卡片外框不得第 0ms 瞬缩为 16px');
  assert.ok(midEarlySnap.height > 70, '收起过渡期内卡片外框不得第 0ms 瞬缩为 40px');
  await assertRightWhitePanePristine('collapsing-20ms');

  await new Promise((r) => setTimeout(r, 65));
  await assertRightWhitePanePristine('collapsing-85ms');

  await new Promise((r) => setTimeout(r, 110));
  const steadyCollapsedSnap = await cdp.evaluate(`(() => {
    const cap = document.querySelector('[data-ag-nav-capsule]');
    const body = document.querySelector('[data-ag-nav-body]');
    const hideBtn = document.querySelector('[data-ag-nav-action="hide"]');
    const toggleBtn = document.querySelector('[data-ag-nav-action="toggle-collapse"]');
    const capRect = cap.getBoundingClientRect();
    const toggleRect = toggleBtn.getBoundingClientRect();
    const bodyCs = getComputedStyle(body);
    const hideCs = getComputedStyle(hideBtn);
    return {
      isCollapsed: cap.classList.contains('is-collapsed'),
      isCollapsing: cap.classList.contains('is-collapsing'),
      clipPath: getComputedStyle(cap).clipPath,
      capWidth: Math.round(capRect.width),
      capHeight: Math.round(capRect.height),
      capRight: Math.round(capRect.right),
      toggleWidth: Math.round(toggleRect.width),
      toggleHeight: Math.round(toggleRect.height),
      bodyOpacity: bodyCs.opacity,
      bodyVisibility: bodyCs.visibility,
      bodyPointerEvents: bodyCs.pointerEvents,
      hideOpacity: hideCs.opacity,
      hideVisibility: hideCs.visibility,
      hidePointerEvents: hideCs.pointerEvents
    };
  })()`);
  assert.equal(steadyCollapsedSnap.isCollapsed, true);
  assert.equal(steadyCollapsedSnap.isCollapsing, false);
  assert.equal(steadyCollapsedSnap.clipPath, 'inset(-68px 0px -20px -24px)');
  assert.equal(steadyCollapsedSnap.capWidth, 16);
  assert.equal(steadyCollapsedSnap.capHeight, 40);
  assert.equal(steadyCollapsedSnap.capRight, 900);
  assert.equal(steadyCollapsedSnap.toggleWidth, 16);
  assert.equal(steadyCollapsedSnap.toggleHeight, 40);
  assert.equal(steadyCollapsedSnap.bodyOpacity, '0');
  assert.equal(steadyCollapsedSnap.bodyVisibility, 'hidden');
  assert.equal(steadyCollapsedSnap.bodyPointerEvents, 'none');
  assert.equal(steadyCollapsedSnap.hideOpacity, '0');
  assert.equal(steadyCollapsedSnap.hideVisibility, 'hidden');
  assert.equal(steadyCollapsedSnap.hidePointerEvents, 'none');
  await assertRightWhitePanePristine('steady-collapsed');

  const hoverReExpandSnap = await cdp.evaluate(`(async () => {
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 892, clientY: 400, bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    const cap = document.querySelector('[data-ag-nav-capsule]');
    const body = document.querySelector('[data-ag-nav-body]');
    const hideBtn = document.querySelector('[data-ag-nav-action="hide"]');
    return {
      hoverExpanded: cap.classList.contains('is-hover-expanded'),
      bodyVisibility: getComputedStyle(body).visibility,
      hideVisibility: getComputedStyle(hideBtn).visibility,
      capRight: Math.round(cap.getBoundingClientRect().right)
    };
  })()`);
  assert.equal(hoverReExpandSnap.hoverExpanded, true);
  assert.equal(hoverReExpandSnap.bodyVisibility, 'visible');
  assert.equal(hoverReExpandSnap.hideVisibility, 'visible');
  assert.equal(hoverReExpandSnap.capRight, 888);

  await cdp.evaluate(`(() => {
    const cap = document.querySelector('[data-ag-nav-capsule]');
    cap.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 85));
  await assertRightWhitePanePristine('hover-leave-collapsing');
  await new Promise((r) => setTimeout(r, 150));
  await assertRightWhitePanePristine('hover-leave-steady');
});
