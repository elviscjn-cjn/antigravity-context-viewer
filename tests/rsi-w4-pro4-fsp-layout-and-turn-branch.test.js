'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const core = require('../lib/meter-core');
const turnBranch = require('../src/renderer/turn-branch');

const ROOT = path.resolve(__dirname, '..');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

function loadFspModuleInVm() {
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    window: {},
    document: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    ...core
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(FSP_SRC, ctx, { filename: 'full-session-panel.js' });
  return ctx;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}: ${lastErr?.message || 'no response'}`);
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

function createMockElement(tag, doc) {
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag || 'DIV').toUpperCase(),
    ownerDocument: doc,
    parentElement: null,
    children: [],
    attrs: new Map(),
    style: {},
    hidden: false,
    disabled: false,
    tabIndex: 0,
    className: '',
    _innerHTML: '',
    _textContent: '',
    isConnected: true,
    focused: false,
    classList: {
      add(c) {
        const parts = String(el.className || '').split(/\s+/).filter(Boolean);
        if (!parts.includes(c)) parts.push(c);
        el.className = parts.join(' ');
      },
      contains(c) {
        return String(el.className || '').split(/\s+/).includes(c);
      }
    },
    get firstElementChild() { return this.children[0] || null; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v || ''); },
    get textContent() { return this._textContent; },
    set textContent(v) {
      this._textContent = String(v || '');
      if (this._textContent === '') this.children = [];
    },
    setAttribute(k, v) { this.attrs.set(String(k), String(v)); },
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
    hasAttribute(k) { return this.attrs.has(String(k)); },
    removeAttribute(k) { this.attrs.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement && child.parentElement !== this) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.isConnected = true;
      if (!this.children.includes(child)) this.children.push(child);
      return child;
    },
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
      this.isConnected = false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this.id === p.slice(1)) return true;
        if (p.startsWith('.') && this.classList.contains(p.slice(1))) return true;
        const mTagAttr = p.match(/^([a-zA-Z0-9_-]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])(?::not\(\[([^\]]+)\]\))?$/);
        if (mTagAttr) {
          const [, tName, aKey, aVal, notAttr] = mTagAttr;
          if (tName && this.tagName !== tName.toUpperCase()) continue;
          if (notAttr && this.hasAttribute(notAttr)) continue;
          if (aVal !== undefined) {
            if (this.getAttribute(aKey) === aVal) return true;
          } else if (this.hasAttribute(aKey)) {
            return true;
          }
        }
      }
      return false;
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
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
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (listeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
    },
    click() {
      const ev = { type: 'click', target: this, preventDefault() {}, stopPropagation() {} };
      this.dispatchEvent(ev);
      doc.dispatchEvent(ev);
    },
    focus() {
      if (this.disabled) return;
      this.focused = true;
      doc.activeElement = this;
    },
    getBoundingClientRect() {
      return { left: 100, top: 200, right: 128, bottom: 228, width: 28, height: 28 };
    }
  };
  return el;
}

function createMockDoc() {
  const listeners = new Map();
  const doc = {
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) { return createMockElement(tag, doc); },
    createElementNS(_ns, tag) { return createMockElement(tag, doc); },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null;
    },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (listeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
    }
  };
  doc.head = createMockElement('HEAD', doc);
  doc.body = createMockElement('BODY', doc);
  return doc;
}

function attachFiberChain(tb, { steps, isLatest, conversationId, status = 1, service, router }) {
  const routerProvider = { tag: 10, type: {}, memoizedProps: { value: router }, return: null };
  const serviceProvider = { tag: 10, type: {}, memoizedProps: { value: service }, return: routerProvider };
  const cascadeProvider = {
    tag: 10,
    type: {},
    memoizedProps: {
      value: {
        cascadeContext: {
          state: {
            agentStateProvider: {
              getState: () => ({ conversationId, status })
            }
          }
        }
      }
    },
    return: serviceProvider
  };
  const mjdFiber = {
    tag: 0,
    memoizedProps: { steps, isLatest },
    return: cascadeProvider
  };
  tb.__reactFiber$test = { tag: 5, memoizedProps: {}, return: mjdFiber };
}

function createSyntheticPayload() {
  const nowMs = 1796000300000;
  const baseTs = nowMs - 120000;
  const calls = [1, 2, 3, 4].map((i) => ({
    callId: `c-${i}`,
    stepIndex: i * 2,
    turnIndex: Math.ceil(i / 2),
    timestamp: baseTs + i * 20000,
    model: 'gemini-2.5-pro',
    modelLabel: 'Gemini 2.5 Pro',
    inputTokens: 4000 + i * 1000,
    cacheReadTokens: 8000 + i * 2000,
    outputTokens: 900 + i * 150,
    thinkingTokens: 300,
    contextWindowTokens: 20000 + i * 5000,
    ttftSec: 0.6,
    streamingSec: 2.1,
    durationSec: 2.7,
    streamingTps: 45,
    status: 'completed',
    agentRole: 'main'
  }));
  return {
    nowMs,
    timeline: {
      cascadeId: 'sess-r4-test',
      turns: [
        { turnIndex: 1, stepIndex: 2, userSummary: 'Turn 1', calls: calls.slice(0, 2) },
        { turnIndex: 2, stepIndex: 6, userSummary: 'Turn 2', calls: calls.slice(2, 4) }
      ],
      contextChangeEvents: [],
      fileActivities: [],
      commandExecutions: [],
      executionTrace: { nodes: [] },
      agentFleetSummary: { subagents: [] }
    },
    latest: { actual: 40000, budget: 200000, serviceLimit: 200000, percent: 20, model: 'gemini-2.5-pro', status: 'reported' },
    scan: { cascadeId: 'sess-r4-test', steps: 10, userMessages: 2, assistantMessages: 4, attachments: [] }
  };
}

test('R4-07-1: solvePanColumns 尊重 M 档等各档位原生 spec.mins 且窄宽 pairW < 480 不被 240 强锁', () => {
  const vmCtx = loadFspModuleInVm();
  const { solvePanColumns } = vmCtx.__AGFullSessionPanel;
  assert.equal(typeof solvePanColumns, 'function');

  const mNarrowLeft = solvePanColumns('M', [0.7, 1.3], 460);
  assert.equal(mNarrowLeft.length, 2);
  assert.ok(Math.abs((mNarrowLeft[0] + mNarrowLeft[1]) - 450) < 0.01);
  assert.ok(Math.abs(mNarrowLeft[0] - 157.5) < 0.01, `M 档窄宽左缩应保留 157.5px，实得 ${mNarrowLeft[0]}`);
  assert.ok(Math.abs(mNarrowLeft[1] - 292.5) < 0.01, `M 档窄宽右扩应保留 292.5px，实得 ${mNarrowLeft[1]}`);

  const mNarrowRight = solvePanColumns('M', [1.3, 0.7], 460);
  assert.ok(Math.abs(mNarrowRight[0] - 292.5) < 0.01);
  assert.ok(Math.abs(mNarrowRight[1] - 157.5) < 0.01);

  const lDefault = solvePanColumns('L', null, 940);
  assert.ok(lDefault[0] >= 570 - 0.1, `L 档默认必须尊重 spec.mins[0]=570，实得 ${lDefault[0]}`);
  assert.ok(lDefault[1] >= 290 - 0.1, `L 档默认必须尊重 spec.mins[1]=290，实得 ${lDefault[1]}`);

  const lCustom = solvePanColumns('L', [0.8, 1.2], 1000);
  assert.ok(Math.abs((lCustom[0] + lCustom[1]) - 990) < 0.01);
  assert.ok(Math.abs(lCustom[0] - 396) < 0.5, `L 档自定义比例应可平滑缩窄至 396px，实得 ${lCustom[0]}`);
});

test('R4-07-2: packGrid24Rows 归一化与尾卡保底取 4 后自动回扣溢出，任何组合每行跨度之和严格恒等于 24', () => {
  const vmCtx = loadFspModuleInVm();
  const { packGrid24Rows, computeFullPanelLayout } = vmCtx.__AGFullSessionPanel;
  assert.equal(typeof packGrid24Rows, 'function');

  const spanCombos = [
    [14, 10],
    [14, 6],
    [11, 11],
    [10, 8],
    [9, 8, 6],
    [10, 7, 6],
    [11, 6, 6],
    [7, 7, 7],
    [8, 8, 6],
    [15, 6],
    [13, 6],
    [6, 6, 6, 6],
    [18, 6],
    [17, 6],
    [20],
    [7, 10, 6, 9, 8, 6]
  ];

  for (const w of [360, 680, 1020, 1440]) {
    for (const combo of spanCombos) {
      const cards = combo.map((span24, idx) => ({ id: `c${idx}`, vis: true, span24, hWeight: 1.4 }));
      const rows = packGrid24Rows(cards, w, null);
      for (const row of rows) {
        const sum = row.reduce((acc, item) => acc + item.sp, 0);
        assert.equal(sum, 24, `width=${w}, combo=${JSON.stringify(combo)} 每行跨度之和必须恒等于 24，实得 ${sum}`);
        for (const item of row) {
          assert.ok(item.sp >= 4, `width=${w}, combo=${JSON.stringify(combo)} 单卡跨度不得小于 4，实得 ${item.sp}`);
        }
      }
    }
  }

  const tightRows = packGrid24Rows(
    [
      { id: 'a', vis: true, span24: 11 },
      { id: 'b', vis: true, span24: 11 },
      { id: 'c', vis: true, span24: 6 }
    ],
    1440,
    null
  );
  for (const r of tightRows) {
    assert.equal(r.reduce((s, x) => s + x.sp, 0), 24);
  }

  const layoutRes = computeFullPanelLayout({
    width: 1440,
    availHeight: 900,
    presetId: 'debug',
    forceGrid: true,
    cardsCfg: [
      { id: 'overview-kpi', vis: true, span24: 10, hWeight: 1.0 },
      { id: 'request-cost', vis: true, span24: 7, hWeight: 2.0 },
      { id: 'trend-pulse', vis: true, span24: 6, hWeight: 1.8 }
    ]
  });
  for (const box of Object.values(layoutRes.boxes)) {
    assert.ok(box.x >= 0 && box.x + box.w <= 1441, `卡片 ${box.id} 不得右溢出: x=${box.x}, w=${box.w}`);
  }
});

test('R4-07-3: 真实 Chromium 中验证 mdrag/custDrag 指针捕获、buttons===0/blur/pointercancel 清理与窄屏双列拖拽不锁死', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const fspStart = TEMPLATE_SRC.indexOf('<div id="fsp-root"');
  const fspEnd = TEMPLATE_SRC.lastIndexOf('</div>', TEMPLATE_SRC.indexOf('<div id="pane-ctx-settings"'));
  const fspHtml = TEMPLATE_SRC.slice(fspStart, fspEnd);
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeBundlesObj = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    localeBundlesObj[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const i18nBundled = I18N_SRC.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundlesObj));
  const payloadJson = JSON.stringify(createSyntheticPayload());

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #181818; color: #ececef; overflow: hidden; }
  #host-wrap { width: 1280px; height: 900px; overflow: auto; }
</style>
</head>
<body>
<div id="host-wrap"></div>
<script src="/meter-core.js"></script>
<script src="/i18n.js"></script>
<script src="/full-session-panel.js"></script>
<script>
  const hostWrap = document.getElementById('host-wrap');
  const host = document.createElement('div');
  host.id = 'ag-test-host';
  host.setAttribute('data-theme', 'dark');
  host.style.display = 'block';
  host.style.width = '100%';
  host.style.minHeight = '100%';
  hostWrap.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(STYLES_SRC + '\n:host { display: block !important; width: 100% !important; height: auto !important; margin: 0 !important; }\n#fsp-root { width: 100%; }')};
  shadow.appendChild(styleEl);
  const wrap = document.createElement('div');
  wrap.id = 'pane-ctx-session';
  wrap.innerHTML = ${JSON.stringify(fspHtml)};
  shadow.appendChild(wrap);

  window.__fspWrap = hostWrap;
  window.__fspShadow = shadow;
  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => hostWrap,
    t: (k, v) => t(k, v),
    getLang: () => currentPanelLanguage,
    isLightTheme: () => false,
    isRtl: () => false,
    onPersistLayout: () => {},
    getCore: () => window.__AGContextMeterCore
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(${payloadJson});
  window.__fspCtrl.layout(true);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
    } else if (req.url === '/i18n.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(i18nBundled);
    } else if (req.url === '/full-session-panel.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(FSP_SRC);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r4-pro4-'));
  let proc = null;
  let cdp = null;

  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1400,960',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget);

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');

    for (let attempt = 0; attempt < 40; attempt++) {
      const ready = await cdp.eval(`Boolean(window.__fspCtrl && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length > 0)`).catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const report = await cdp.eval(`(async () => {
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const sh = window.__fspShadow;
      const root = sh.getElementById('fsp-root');
      const wrap = window.__fspWrap;

      const captured = [];
      const released = [];
      const origSet = Element.prototype.setPointerCapture;
      const origRel = Element.prototype.releasePointerCapture;
      const origHas = Element.prototype.hasPointerCapture;
      Element.prototype.setPointerCapture = function(pid) { captured.push({ tag: this.tagName, cls: this.className, pid }); };
      Element.prototype.hasPointerCapture = function() { return true; };
      Element.prototype.releasePointerCapture = function(pid) { released.push({ tag: this.tagName, cls: this.className, pid }); };

      try {
        window.__fspCtrl.loadPreset('panorama');
        wrap.style.width = '1280px';
        window.__fspCtrl.layout(true);
        await waitFrame();

        const orderBefore = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);
        const srcHead = sh.querySelector('.fsp-card[data-fsp-id="request-cost"] .fsp-h');
        const dstCard = sh.querySelector('.fsp-card[data-fsp-id="trend-pulse"]');
        const shR = srcHead.getBoundingClientRect();
        const dcR = dstCard.getBoundingClientRect();

        srcHead.dispatchEvent(new PointerEvent('pointerdown', { clientX: shR.left + 20, clientY: shR.top + 8, button: 0, buttons: 1, pointerId: 11, bubbles: true, composed: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: dcR.left + 20, clientY: dcR.top + 10, buttons: 1, pointerId: 11, bubbles: true }));
        const mdragActiveDuring = sh.querySelector('.fsp-card[data-fsp-id="request-cost"]').classList.contains('fsp-dragging');
        const mdragNoAnimDuring = root.classList.contains('fsp-no-card-anim');

        window.dispatchEvent(new PointerEvent('pointermove', { clientX: dcR.left + 24, clientY: dcR.top + 12, buttons: 0, pointerId: 11, bubbles: true }));
        const mdragClearedOnZeroButtons = !sh.querySelector('.fsp-card[data-fsp-id="request-cost"]').classList.contains('fsp-dragging') && !root.classList.contains('fsp-no-card-anim');
        const orderAfterZeroButtons = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);

        srcHead.dispatchEvent(new PointerEvent('pointerdown', { clientX: shR.left + 20, clientY: shR.top + 8, button: 0, buttons: 1, pointerId: 12, bubbles: true, composed: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: dcR.left + 20, clientY: dcR.top + 10, buttons: 1, pointerId: 12, bubbles: true }));
        window.dispatchEvent(new PointerEvent('pointercancel', { clientX: dcR.left + 20, clientY: dcR.top + 10, pointerId: 12, bubbles: true }));
        const mdragClearedOnCancel = !sh.querySelector('.fsp-card[data-fsp-id="request-cost"]').classList.contains('fsp-dragging') && !root.classList.contains('fsp-no-card-anim');
        const orderAfterCancel = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);

        srcHead.dispatchEvent(new PointerEvent('pointerdown', { clientX: shR.left + 20, clientY: shR.top + 8, button: 0, buttons: 1, pointerId: 13, bubbles: true, composed: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: dcR.left + 20, clientY: dcR.top + 10, buttons: 1, pointerId: 13, bubbles: true }));
        window.dispatchEvent(new Event('blur'));
        const mdragClearedOnBlur = !sh.querySelector('.fsp-card[data-fsp-id="request-cost"]').classList.contains('fsp-dragging') && !root.classList.contains('fsp-no-card-anim');

        sh.querySelector('#fsp-pbar .fsp-cbtn').click();
        await waitFrame();
        const custHandle = sh.querySelector('#fsp-custpop .fsp-cdrag[data-fsp-cdrag="request-cost"]');
        const custTarget = sh.querySelector('#fsp-custpop .fsp-crow[data-fsp-cid="execution-trace"]');
        const chR = custHandle.getBoundingClientRect();
        const ctR = custTarget.getBoundingClientRect();

        custHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: chR.left + 4, clientY: chR.top + 4, button: 0, buttons: 1, pointerId: 21, bubbles: true, composed: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: chR.left + 4, clientY: ctR.bottom - 2, buttons: 1, pointerId: 21, bubbles: true }));
        const custActiveDuring = sh.getElementById('fsp-custpop').classList.contains('fsp-cust-dragging');
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: chR.left + 4, clientY: ctR.bottom - 1, buttons: 0, pointerId: 21, bubbles: true }));
        const custClearedOnZeroButtons = !sh.getElementById('fsp-custpop').classList.contains('fsp-cust-dragging');
        const orderAfterCustZero = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);

        custHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: chR.left + 4, clientY: chR.top + 4, button: 0, buttons: 1, pointerId: 22, bubbles: true, composed: true }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: chR.left + 4, clientY: ctR.bottom - 2, buttons: 1, pointerId: 22, bubbles: true }));
        window.dispatchEvent(new PointerEvent('pointercancel', { clientX: chR.left + 4, clientY: ctR.bottom - 2, pointerId: 22, bubbles: true }));
        const custClearedOnCancel = !sh.getElementById('fsp-custpop').classList.contains('fsp-cust-dragging');
        const orderAfterCustCancel = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);

        sh.querySelector('#fsp-pbar .fsp-cbtn').click();
        await waitFrame();

        window.__fspCtrl.loadPreset('panorama');
        wrap.style.width = '640px';
        window.__fspCtrl.layout(true);
        await waitFrame();
        const mCard = sh.querySelector('.fsp-card[data-fsp-id="token-breakdown"]');
        const mRzR = mCard?.querySelector('[data-fsp-rz="token-breakdown:r"]');
        const mTierBefore = window.__fspCtrl.getState().tier;

        let narrowResizeCheck = null;
        if (mRzR && mCard) {
          const origW = mCard.getBoundingClientRect().width;
          const rRect = mRzR.getBoundingClientRect();
          mRzR.dispatchEvent(new PointerEvent('pointerdown', { clientX: rRect.left + 2, clientY: rRect.top + 20, button: 0, buttons: 1, pointerId: 31, bubbles: true, composed: true }));
          window.dispatchEvent(new PointerEvent('pointermove', { clientX: rRect.left - 95, clientY: rRect.top + 20, buttons: 1, pointerId: 31, bubbles: true }));
          const wLeft = mCard.getBoundingClientRect().width;
          window.dispatchEvent(new PointerEvent('pointermove', { clientX: rRect.left + 80, clientY: rRect.top + 20, buttons: 1, pointerId: 31, bubbles: true }));
          const wRight = mCard.getBoundingClientRect().width;
          window.dispatchEvent(new PointerEvent('pointerup', { clientX: rRect.left + 80, clientY: rRect.top + 20, pointerId: 31, bubbles: true }));
          narrowResizeCheck = { mTierBefore, rzOff: mRzR.classList.contains('fsp-off'), origW: Math.round(origW), wLeft: Math.round(wLeft), wRight: Math.round(wRight) };
        }

        return {
          capturedPids: captured.map((x) => x.pid),
          releasedPids: released.map((x) => x.pid),
          mdragActiveDuring,
          mdragNoAnimDuring,
          mdragClearedOnZeroButtons,
          mdragClearedOnCancel,
          mdragClearedOnBlur,
          custActiveDuring,
          custClearedOnZeroButtons,
          custClearedOnCancel,
          orderSameAfterZero: JSON.stringify(orderBefore) === JSON.stringify(orderAfterZeroButtons),
          orderSameAfterCancel: JSON.stringify(orderBefore) === JSON.stringify(orderAfterCancel),
          orderSameAfterCustZero: JSON.stringify(orderBefore) === JSON.stringify(orderAfterCustZero),
          orderSameAfterCustCancel: JSON.stringify(orderBefore) === JSON.stringify(orderAfterCustCancel),
          narrowResizeCheck
        };
      } finally {
        Element.prototype.setPointerCapture = origSet;
        Element.prototype.releasePointerCapture = origRel;
        Element.prototype.hasPointerCapture = origHas;
      }
    })()`);

    assert.ok(report.capturedPids.includes(11), `st.mdrag 必须调用 setPointerCapture(11)，实际 ${JSON.stringify(report.capturedPids)}`);
    assert.ok(report.capturedPids.includes(21), `st.custDrag 必须调用 setPointerCapture(21)，实际 ${JSON.stringify(report.capturedPids)}`);
    assert.ok(report.releasedPids.includes(11), 'buttons===0 终止 st.mdrag 时必须释放指针捕获');
    assert.ok(report.releasedPids.includes(12), 'pointercancel 清理 st.mdrag 时必须释放指针捕获');
    assert.ok(report.releasedPids.includes(13), 'window blur 清理 st.mdrag 时必须释放指针捕获');
    assert.ok(report.releasedPids.includes(21), 'buttons===0 终止 st.custDrag 时必须释放指针捕获');
    assert.ok(report.releasedPids.includes(22), 'pointercancel 清理 st.custDrag 时必须释放指针捕获');
    assert.equal(report.mdragActiveDuring, true);
    assert.equal(report.mdragNoAnimDuring, true);
    assert.equal(report.mdragClearedOnZeroButtons, true);
    assert.equal(report.mdragClearedOnCancel, true);
    assert.equal(report.mdragClearedOnBlur, true);
    assert.equal(report.custActiveDuring, true);
    assert.equal(report.custClearedOnZeroButtons, true);
    assert.equal(report.custClearedOnCancel, true);
    assert.equal(report.orderSameAfterZero, true, 'buttons===0 收尾不得误提交卡片换位');
    assert.equal(report.orderSameAfterCancel, true, 'pointercancel 不得误提交卡片换位');
    assert.equal(report.orderSameAfterCustZero, true, '弹层 buttons===0 收尾不得误提交卡片重排');
    assert.equal(report.orderSameAfterCustCancel, true, '弹层 pointercancel 不得误提交卡片重排');
    assert.ok(report.narrowResizeCheck, '必须执行 M 档双列列宽拖拽验证');
    assert.equal(report.narrowResizeCheck.mTierBefore, 'M');
    assert.ok(
      report.narrowResizeCheck.wLeft < 235 && report.narrowResizeCheck.wLeft < report.narrowResizeCheck.origW && report.narrowResizeCheck.wRight > report.narrowResizeCheck.origW,
      `双列列宽向左突破旧 240 下限且向右平滑可逆不锁死: ${JSON.stringify(report.narrowResizeCheck)}`
    );
  } finally {
    try { cdp?.close(); } catch { }
    try { proc?.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('R4-08-1: 慢速分支返回期间切换会话严禁强跳，改为非侵入提示并支持一键打开新分支', async () => {
  let releaseFork = null;
  let forkCount = 0;
  const navCalls = [];
  const service = {
    async getCascadeTrajectory() {
      return {
        trajectory: {
          steps: [
            { metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }
          ]
        }
      };
    },
    async forkConversation(req) {
      forkCount += 1;
      await new Promise((r) => { releaseFork = r; });
      return { newCascadeId: 'new-branch-999', newProjectId: 'proj-a', forkedAtStepIndex: req.forkAtStepIndex, warnings: [] };
    }
  };
  const router = {
    buildRouteTree() {},
    async navigate(opts) { navCalls.push(opts); }
  };

  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  doc.body.appendChild(tb);
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: 'session-A',
    status: 1,
    service,
    router
  });

  const mockWin = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { href: 'http://localhost/c/session-A' },
    addEventListener() {},
    removeEventListener() {}
  };

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: mockWin,
    t: (k) => k
  });

  const execPromise = ctrl.executeBranchForToolbar(tb);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(typeof releaseFork, 'function');

  mockWin.location.href = 'http://localhost/c/session-B';
  ctrl.notifyRouteChange();
  releaseFork();

  const res = await execPromise;
  assert.equal(res.ok, true);
  assert.equal(res.newCascadeId, 'new-branch-999');
  assert.equal(res.navigated, false, '用户切换会话后严禁自动强跳');
  assert.equal(res.deferredByRouteChange, true);
  assert.equal(navCalls.length, 0, 'router.navigate 调用次数必须为 0');

  const toast = doc.getElementById(turnBranch.TOAST_ID);
  assert.ok(toast && !toast.hidden, '必须显示非侵入成功提示');
  const openBtn = toast.querySelector('[data-ag-turn-branch-open-created="true"]');
  assert.ok(openBtn, '非侵入提示必须包含一键打开新分支按钮');

  openBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(navCalls.length, 1, '点击一键打开按钮后必须导航到新分支');
  assert.equal(navCalls[0].params.cascadeId, 'new-branch-999');
  assert.equal(forkCount, 1, '打开已创建分支不得重复创建');
  ctrl.dispose();
});

test('R4-08-2: 异步轨迹解析或 forkConversation 返回前已 disposed 时直接静默退出', async () => {
  let releaseTraj = null;
  let forkCalled = 0;
  let navCalled = 0;
  const service = {
    async getCascadeTrajectory() {
      await new Promise((r) => { releaseTraj = r; });
      return {
        trajectory: {
          steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }]
        }
      };
    },
    async forkConversation() {
      forkCalled += 1;
      return { newCascadeId: 'should-not-run' };
    }
  };
  const router = {
    buildRouteTree() {},
    async navigate() { navCalled += 1; }
  };

  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  doc.body.appendChild(tb);
  attachFiberChain(tb, {
    steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 1 } }, step: { case: 'plannerResponse' } }],
    isLatest: true,
    conversationId: 'session-dispose-1',
    status: 1,
    service,
    router
  });

  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    t: (k) => k
  });

  const p = ctrl.executeBranchForToolbar(tb);
  await new Promise((r) => setTimeout(r, 10));
  ctrl.dispose();
  releaseTraj();

  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.skipped, true);
  assert.equal(res.disposed, true);
  assert.equal(forkCalled, 0, 'dispose 后不得继续调用 forkConversation');
  assert.equal(navCalled, 0, 'dispose 后不得继续导航');
  assert.equal(doc.getElementById(turnBranch.TOAST_ID), null, 'dispose 后不得再弹出 toast');
});

test('R4-08-3: openMenuForButton 安全 DOM + textContent 构建、禁用态焦点落于 role=menu(tabIndex=-1) 且 Tab/Escape 关闭归还焦点', () => {
  const doc = createMockDoc();
  const tb = doc.createElement('div');
  tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const row = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('aria-label', 'Copy');
  row.appendChild(copyBtn);
  tb.appendChild(row);
  doc.body.appendChild(tb);

  let turnStatus = 2;
  const service = { forkConversation: async () => ({ newCascadeId: 'x' }) };
  const router = { buildRouteTree() {}, navigate() {} };
  const routerProvider = { tag: 10, type: {}, memoizedProps: { value: router }, return: null };
  const serviceProvider = { tag: 10, type: {}, memoizedProps: { value: service }, return: routerProvider };
  const cascadeProvider = {
    tag: 10,
    type: {},
    memoizedProps: {
      value: {
        cascadeContext: {
          state: {
            agentStateProvider: {
              getState: () => ({ conversationId: 'menu-sec-session', status: turnStatus })
            }
          }
        }
      }
    },
    return: serviceProvider
  };
  tb.__reactFiber$test = {
    tag: 5,
    memoizedProps: {},
    return: {
      tag: 0,
      memoizedProps: {
        steps: [{ metadata: { sourceTrajectoryStepInfo: { stepIndex: 3 } }, step: { case: 'plannerResponse' } }],
        isLatest: true
      },
      return: cascadeProvider
    }
  };

  const maliciousLabel = '<img src=x onerror="window.__xss=1"><b>Branch & Fork</b>';
  const ctrl = turnBranch.createTurnBranchController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    t: (k) => (k === 'turnBranch.actionLabel' ? maliciousLabel : k)
  });

  ctrl.syncToolbars();
  const moreBtn = tb.querySelector('[data-ag-turn-more-btn="true"]');
  assert.ok(moreBtn);

  ctrl.openMenuForButton(moreBtn, tb);
  const menuEl = doc.getElementById(turnBranch.MENU_ID);
  assert.ok(menuEl && !menuEl.hidden);
  assert.equal(menuEl.getAttribute('role'), 'menu');
  assert.equal(menuEl.tabIndex, -1);
  assert.equal(menuEl.getAttribute('tabindex'), '-1');

  const itemBtn = menuEl.querySelector('[data-ag-turn-branch-action="branch"]');
  assert.ok(itemBtn);
  assert.equal(itemBtn.disabled, true, '轮次未结束时菜单项必须处于禁用态');
  assert.equal(itemBtn.innerHTML, '', '菜单项禁止使用 innerHTML 字符串拼接');
  const svgEl = itemBtn.children.find((ch) => ch.tagName === 'SVG');
  const spanEl = itemBtn.children.find((ch) => ch.tagName === 'SPAN');
  assert.ok(svgEl, '菜单项必须以安全 DOM 节点包含 SVG 图标');
  assert.ok(spanEl, '菜单项必须以安全 DOM 节点包含 span 文本容器');
  assert.equal(spanEl.textContent, maliciousLabel, '翻译文案必须经 textContent 完整保留且不被解析为 HTML');
  assert.equal(itemBtn.querySelector('img'), null, '严禁解析出恶意 img 标签');
  assert.equal(doc.activeElement, menuEl, '菜单项禁用时初始焦点必须安全落在 role="menu" 容器上');

  doc.dispatchEvent({ type: 'keydown', key: 'Tab', target: menuEl, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, false, '按 Tab 必须关闭菜单');
  assert.equal(moreBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, moreBtn, '按 Tab 关闭后必须把焦点归还触发按钮');

  ctrl.openMenuForButton(moreBtn, tb);
  assert.equal(doc.activeElement, menuEl);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: menuEl, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, false, '按 Escape 必须关闭菜单');
  assert.equal(doc.activeElement, moreBtn, '按 Escape 关闭后必须把焦点归还触发按钮');

  turnStatus = 1;
  ctrl.openMenuForButton(moreBtn, tb);
  const enabledItemBtn = menuEl.querySelector('[data-ag-turn-branch-action="branch"]');
  assert.equal(enabledItemBtn.disabled, false);
  assert.equal(doc.activeElement, enabledItemBtn, '菜单项可用时初始焦点应落在菜单项按钮上');
  doc.dispatchEvent({ type: 'keydown', key: 'Tab', target: enabledItemBtn, preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.getState().menuOpen, false);
  assert.equal(doc.activeElement, moreBtn);

  ctrl.dispose();
});
