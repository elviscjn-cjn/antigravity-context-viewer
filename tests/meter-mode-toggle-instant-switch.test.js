'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const COMPACT_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/compact-right-pane.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib/meter-core.js'), 'utf8');
const RENDERER_BUNDLE_PATH = path.join(ROOT, 'lib/meter-renderer.js');

function createLightweightDom() {
  class FakeEl {
    constructor(tag, ns = null) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.namespaceURI = ns;
      this.attrs = new Map();
      this.style = {};
      this.children = [];
      this.parentElement = null;
      this.listeners = new Map();
      this.textContent = '';
      this.hidden = false;
      this._rect = { left: 1000, top: 6, right: 1028, bottom: 34, width: 28, height: 28 };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v || '')); }
    get className() { return this.attrs.get('class') || ''; }
    set className(v) { this.attrs.set('class', String(v || '')); }
    get title() { return this.attrs.get('title') || ''; }
    set title(v) { this.attrs.set('title', String(v || '')); }
    get childElementCount() { return this.children.length; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) { this.attrs.set(String(k), String(v)); }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    removeAttribute(k) { this.attrs.delete(String(k)); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) ch.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    click() {
      for (const fn of Array.from(this.listeners.get('click') || [])) {
        fn({ target: this, currentTarget: this, stopPropagation() {}, preventDefault() {} });
      }
    }
    getBoundingClientRect() { return this._rect; }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        const attrMatch = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (attrMatch) {
          const val = this.getAttribute(attrMatch[1]);
          return attrMatch[2] !== undefined ? val === attrMatch[2] : val !== null;
        }
        if (p.toLowerCase() === 'button') return this.tagName === 'BUTTON';
        if (p.toLowerCase() === 'svg') return this.tagName === 'SVG';
        if (p.toLowerCase() === 'rect') return this.tagName === 'RECT';
        if (p.toLowerCase() === 'path') return this.tagName === 'PATH';
        return false;
      });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (ns, tag) => new FakeEl(tag, ns),
    getElementById(id) {
      return this.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); }
  };
  doc.documentElement = new FakeEl('html');
  doc.head = new FakeEl('head');
  doc.body = new FakeEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

function loadCompactModule() {
  const ctx = vm.createContext({
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Date,
    JSON,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    setTimeout,
    clearTimeout,
    globalThis: {}
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(COMPACT_SRC, ctx);
  return ctx.__AGCompactRightPane;
}

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4])
  };
}

function assertNeutralColor(rgb, label) {
  assert.ok(rgb, `${label} 必须解析出有效 rgb 颜色`);
  const maxSpread = Math.max(Math.abs(rgb.r - rgb.g), Math.abs(rgb.g - rgb.b), Math.abs(rgb.r - rgb.b));
  assert.ok(maxSpread <= 20, `${label} 必须为中性灰/墨色（严禁蓝/彩色偏移），实测 rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
  assert.ok(rgb.b - rgb.r <= 20, `${label} 不得偏蓝，实测 rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
}

test('1. 顶栏切换按钮 #ag-overview-mode-toggle-btn 四态均无蓝色激活样式，且 compact vs full 图标几何轮廓截然不同', () => {
  const compactMod = loadCompactModule();
  const doc = createLightweightDom();

  const headerBar = doc.createElement('div');
  headerBar._rect = { left: 900, top: 0, right: 1320, bottom: 38, width: 420, height: 38 };
  const nativeOvBtn = doc.createElement('button');
  nativeOvBtn.setAttribute('aria-label', '切换概览面板');
  nativeOvBtn._rect = { left: 1240, top: 5, right: 1268, bottom: 33, width: 28, height: 28 };
  headerBar.appendChild(nativeOvBtn);
  doc.body.appendChild(headerBar);

  let mode = 'full';
  const ctrl = compactMod.createOverviewModeToggleController({
    document: doc,
    onToggleDisplayMode: () => { mode = mode === 'compact' ? 'full' : 'compact'; }
  });

  const combos = [
    { theme: 'dark', displayMode: 'compact', expectActive: 'true', expectIcon: 'compact' },
    { theme: 'dark', displayMode: 'full', expectActive: 'false', expectIcon: 'full' },
    { theme: 'light', displayMode: 'compact', expectActive: 'true', expectIcon: 'compact' },
    { theme: 'light', displayMode: 'full', expectActive: 'false', expectIcon: 'full' }
  ];

  const svgSnapshots = new Map();
  for (const c of combos) {
    const res = ctrl.sync({ displayMode: c.displayMode, lang: 'zh-CN', theme: c.theme });
    assert.equal(res.mounted, true);

    const btn = doc.getElementById('ag-overview-mode-toggle-btn');
    assert.ok(btn, '按钮 #ag-overview-mode-toggle-btn 必须已挂载');
    assert.equal(btn.getAttribute('data-testid'), 'ag-overview-mode-toggle');
    assert.equal(btn.getAttribute('data-theme'), c.theme);
    assert.equal(btn.getAttribute('data-active'), c.expectActive);
    assert.equal(btn.getAttribute('aria-pressed'), c.expectActive);
    assert.equal(btn.getAttribute('data-mode-icon'), c.expectIcon);

    const styleNode = doc.getElementById('ag-overview-mode-toggle-style');
    assert.ok(styleNode, '按钮样式表必须已注入');
    const cssText = String(styleNode.textContent || '');

    // 严禁任何 [data-active="true"] 蓝色激活高亮规则与蓝色色值
    assert.equal(/\[data-active="true"\]/.test(cssText), false, 'OVERVIEW_MODE_TOGGLE_CSS 不得再包含任何 [data-active="true"] 样式覆写');
    for (const forbidden of [
      /rgba\(\s*59\s*,\s*130\s*,\s*246/i,
      /rgba\(\s*96\s*,\s*165\s*,\s*250/i,
      /rgba\(\s*37\s*,\s*99\s*,\s*235/i,
      /#7cb6ff/i,
      /#a5ccff/i,
      /#2563eb/i,
      /#1d4ed8/i,
      /#93c5fd/i
    ]) {
      assert.equal(forbidden.test(cssText), false, `样式表不得包含蓝色高亮值 ${forbidden}`);
    }
    assert.match(cssText, /background:\s*transparent;/);
    assert.match(cssText, /border:\s*1px solid transparent;/);

    const svg = btn.querySelector('svg');
    assert.ok(svg, `${c.theme}+${c.displayMode} 必须渲染 SVG 图标`);
    const rects = svg.querySelectorAll('rect');
    const paths = svg.querySelectorAll('path');
    if (c.displayMode === 'compact') {
      assert.equal(rects.length, 1, '精简态应为单个外框圆角矩形');
      assert.ok(paths.length >= 2, '精简态应包含右侧单栏分割线与侧栏纹理 path');
      assert.equal(rects.some((r) => r.getAttribute('fill-opacity') != null), false, '精简态应保持纯线条无色块填充');
    } else {
      assert.equal(rects.length, 4, '完整工作台态必须包含 2x2 共 4 个独立圆角卡片 rect');
      assert.equal(paths.length, 0, '完整工作台态采用 4 独立圆角卡片网格，不套大外框十字线');
      const coords = new Set(rects.map((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`));
      assert.equal(coords.size, 4, '4 个圆角卡片必须位于 4 个不同象限坐标');
      for (const r of rects) {
        assert.equal(r.getAttribute('stroke'), 'currentColor');
        assert.equal(r.getAttribute('stroke-width'), '1.35');
        assert.equal(r.getAttribute('width'), '5.1');
        assert.equal(r.getAttribute('height'), '4.6');
        assert.equal(r.getAttribute('rx'), '1.2');
      }
    }
    svgSnapshots.set(c.displayMode, `${rects.length}r:${paths.length}p:${rects.map((r) => `${r.getAttribute('x')},${r.getAttribute('y')},${r.getAttribute('width')}`).join('|')}`);
  }

  assert.notEqual(svgSnapshots.get('compact'), svgSnapshots.get('full'), 'compact 与 full 双态 SVG 几何结构必须截然不同');
  ctrl.dispose();
});

test('2. 源码契约与 fullSessionPanelCtrl 同帧/同几何短路防抖验证：消灭 1000ms 空转轮询与连续 3 次重复 layout', () => {
  // 1) ensureAuxSidebarExpanded 不再包含 while (Date.now() < deadline 空转轮询
  const fnStart = MAIN_SRC.indexOf('async function ensureAuxSidebarExpanded(');
  const fnEnd = MAIN_SRC.indexOf('async function copyTextToClipboardSafe(', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart);
  const ensureFnBody = MAIN_SRC.slice(fnStart, fnEnd);
  assert.equal(/while\s*\(\s*Date\.now\(\)\s*</.test(ensureFnBody), false, 'ensureAuxSidebarExpanded 不得使用 while 空转轮询');
  assert.match(ensureFnBody, /if\s*\(\s*!auxToggle\s*\|\|\s*isAuxSidebarExpanded\(\)\s*\)\s*\{\s*return null;/, '无 toggle-aux-sidebar 时必须 0ms 立即返回 null');

  // 2) setDisplayMode 支持 deferFullRender、隐藏设置页/额度板跳过与异步落盘
  const dmStart = MAIN_SRC.indexOf('function setDisplayMode(mode, opts = {})');
  const dmEnd = MAIN_SRC.indexOf('var compactFullOverlayOpen =', dmStart);
  assert.ok(dmStart > 0 && dmEnd > dmStart);
  const dmBody = MAIN_SRC.slice(dmStart, dmEnd);
  assert.match(dmBody, /deferFullRender/);
  assert.match(dmBody, /isQuotaBoardVisibleNow/);
  assert.match(dmBody, /isPluginSettingsVisibleNow/);
  assert.match(dmBody, /isHostSettingsVisibleNow/);
  assert.match(dmBody, /asyncPersist !== false/);

  // 3) full-session-panel.js 同帧短路防抖字段与 GPU 合成层切入动效
  assert.match(FSP_SRC, /lastFullLayoutFrameTs/);
  assert.match(FSP_SRC, /lastAppliedContentW/);
  assert.match(FSP_SRC, /lastAppliedAvailH/);
  assert.match(FSP_SRC, /lastAppliedDataRev/);
  assert.match(FSP_SRC, /@keyframes fsp-instant-reveal/);
});

async function openInstantSwitchBrowser(t, rendererCode) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium browser available');
    return null;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-instant-mode-switch-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  const cid = '11291129-1129-4129-8129-112911291129';
  const html = `<!doctype html>
<html data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  :root {
    --background: #18181b;
    --foreground: #f4f4f6;
    --muted-foreground: #b4b4bd;
    --border: rgba(255, 255, 255, 0.12);
  }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #18181b; color: #f4f4f6; font-family: system-ui, sans-serif; overflow: hidden; }
  #app-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  #chat-titlebar { display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 0 12px; border-bottom: 1px solid rgba(255,255,255,0.1); box-sizing: border-box; flex: 0 0 40px; }
  #chat-titlebar-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
  #chat-titlebar-actions button.native-btn { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: #b4b4bd; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
  #workspace-row { display: flex; flex-direction: row; flex: 1 1 auto; min-height: 0; width: 100%; overflow: hidden; }
  #chat-pane { flex: 1 1 auto; min-width: 360px; padding: 16px; box-sizing: border-box; overflow: auto; }
</style>
</head>
<body data-fixture="ready">
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <div class="title">PRO-1129 瞬时模式切换压测会话</div>
      <div id="chat-titlebar-actions" class="shrink-0">
        <button id="btn-native-overview" class="native-btn" type="button" aria-label="切换概览面板" title="切换概览面板">⊞</button>
        <button id="btn-native-more" class="native-btn" type="button" aria-label="More options">⋮</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-conversation-id="${cid}" data-testid="conversation-view">
        <div class="chat-msg">典型会话 DOM：无 [data-testid="toggle-aux-sidebar"] 且无 [data-testid="overview-panel"]</div>
      </main>
    </div>
  </div>
  <script>
    (function () {
      const nowMs = Date.now();
      window.__perfCounters = {
        saveSettingsCalls: 0,
        saveSettingsLog: [],
        quotaRenderCount: 0
      };
      window.__APP_CONFIG__ = { csrfToken: 'test-token-1129' };
      window.__AGContextMeterSettings = {
        ok: true,
        displayMode: 'full',
        dockPosition: 'aux',
        panelDockMode: 'aux',
        themeMode: 'dark',
        uiPreferences: {
          displayMode: 'full',
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true
        }
      };
      window.contextMeterAPI = {
        getSettings: async () => window.__AGContextMeterSettings,
        saveSettings: async (payload) => {
          window.__perfCounters.saveSettingsCalls += 1;
          window.__perfCounters.saveSettingsLog.push({ ts: performance.now(), displayMode: payload?.displayMode || payload?.uiPreferences?.displayMode || null });
          return { ok: true };
        },
        scan: async () => ({
          ok: true,
          session: {
            id: '${cid}',
            title: 'PRO-1129 瞬时模式切换压测会话',
            steps: 14,
            userMessages: 5,
            assistantMessages: 5,
            unknownFiles: 0,
            total: { chars: 120000, low: 30000, high: 36000 },
            attachmentTotal: { chars: 0, low: 0, high: 0 },
            attachments: [],
            groups: {
              user: { chars: 20000, low: 5000, high: 6000 },
              assistant: { chars: 50000, low: 12500, high: 15000 },
              thinking: { chars: 12000, low: 3000, high: 3600 },
              tools: { chars: 22000, low: 5500, high: 6600 },
              summaries: { chars: 0, low: 0, high: 0 },
              system: { chars: 8000, low: 2000, high: 2400 },
              definitions: { chars: 8000, low: 2000, high: 2400 }
            }
          }
        }),
        getLatestContext: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            title: 'PRO-1129 瞬时模式切换压测会话',
            model: 'gemini-4-neon-high',
            actual: 64200,
            budget: 256000,
            percent: 25.1,
            inputTokens: 64200,
            outputTokens: 3200,
            cacheReadTokens: 42000,
            ts: nowMs - 2000
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 3,
            calls: [
              { callId: 'c1', n: 1, model: 'gemini-4-neon-high', ts: nowMs - 20000, inputTokens: 28000, outputTokens: 1100, cacheReadTokens: 12000, durationMs: 1400, ttftMs: 280 },
              { callId: 'c2', n: 2, model: 'gemini-4-neon-high', ts: nowMs - 10000, inputTokens: 46000, outputTokens: 1400, cacheReadTokens: 28000, durationMs: 1650, ttftMs: 310 },
              { callId: 'c3', n: 3, model: 'gemini-4-neon-high', ts: nowMs - 2000, inputTokens: 64200, outputTokens: 3200, cacheReadTokens: 42000, durationMs: 1850, ttftMs: 290 }
            ],
            turns: [
              { stepIndex: 1, turnIndex: 1, timestampMs: nowMs - 20000, model: 'gemini-4-neon-high', inputTokens: 28000, outputTokens: 1100, cacheReadTokens: 12000, contextLimit: 256000 },
              { stepIndex: 2, turnIndex: 2, timestampMs: nowMs - 10000, model: 'gemini-4-neon-high', inputTokens: 46000, outputTokens: 1400, cacheReadTokens: 28000, contextLimit: 256000 },
              { stepIndex: 3, turnIndex: 3, timestampMs: nowMs - 2000, model: 'gemini-4-neon-high', inputTokens: 64200, outputTokens: 3200, cacheReadTokens: 42000, contextLimit: 256000 }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'perf@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 84, resetAtMs: nowMs + 3600000 },
              { windowKey: '7d', label: '7d', remainingPct: 91, resetAtMs: nowMs + 86400000 }
            ]
          }
        }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url.startsWith('/c/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } else if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
    } else if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(rendererCode);
    } else {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const targetUrl = `${baseUrl}/c/${cid}`;
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }
  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-sync',
    '--remote-debugging-port=0',
    '--user-data-dir=' + tmpDir,
    '--window-size=1360,820',
    targetUrl
  ], { stdio: 'ignore', windowsHide: true, env: chromeEnv });

  let cdp = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) {
      try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { }
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const port = Number(fs.readFileSync(path.join(tmpDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((entry) => entry.type === 'page' && String(entry.url || '').startsWith(baseUrl));
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  if (!cdp) throw new Error('Chromium did not load local fixture');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 10000);
  return { evaluate: (expr) => cdp.evaluate(expr) };
}

test('3. 真实 Chromium 实测：四态 computedStyle 零蓝色高亮 + 无 aux-toggle/overview-panel 下 full <-> compact 往返瞬时秒切 < 50ms 且 layoutSeq 增量 <= 2', { timeout: 60000 }, async (t) => {
  assert.ok(fs.existsSync(RENDERER_BUNDLE_PATH), 'lib/meter-renderer.js 必须已构建存在');
  const rendererCode = fs.readFileSync(RENDERER_BUNDLE_PATH, 'utf8');
  const page = await openInstantSwitchBrowser(t, rendererCode);
  if (!page) return;

  const result = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;

    // 确认测试前置 DOM 环境：无 [data-testid="toggle-aux-sidebar"] 且无 [data-testid="overview-panel"]
    const hasAuxToggle = Boolean(document.querySelector('[data-testid="toggle-aux-sidebar"]'));
    const hasOverviewPanel = Boolean(document.querySelector('[data-testid="overview-panel"]'));

    // 预热：进入 full + aux 并展开完整面板以建立保活 DOM
    api.setDockPosition('aux', { persist: false });
    api.setDisplayMode('full', { persist: false });
    api.switchToFullModeAndRevealForTest();
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 80));

    const toggleBtn = document.getElementById('ag-overview-mode-toggle-btn');
    if (!toggleBtn) throw new Error('未挂载 #ag-overview-mode-toggle-btn');

    // A. 四种状态下的真实 computedStyle 与 SVG 几何检查
    const styleMatrix = [];
    for (const theme of ['dark', 'light']) {
      document.documentElement.setAttribute('data-theme', theme);
      api.setTheme(theme);
      for (const mode of ['compact', 'full']) {
        api.setDisplayMode(mode, { persist: false });
        api.syncOverviewModeToggleForTest();
        // 强制同步元素主题属性，复现宿主题切完后的精确静态样式
        toggleBtn.setAttribute('data-theme', theme);
        const cs = getComputedStyle(toggleBtn);
        const svg = toggleBtn.querySelector('svg');
        const rects = svg ? Array.from(svg.querySelectorAll('rect')) : [];
        const paths = svg ? Array.from(svg.querySelectorAll('path')) : [];
        styleMatrix.push({
          key: theme + '+' + mode,
          theme,
          mode,
          dataActive: toggleBtn.getAttribute('data-active'),
          dataModeIcon: toggleBtn.getAttribute('data-mode-icon'),
          bg: cs.backgroundColor,
          borderTopColor: cs.borderTopColor,
          color: cs.color,
          rectCount: rects.length,
          pathCount: paths.length
        });
      }
    }

    // 恢复 dark + full 准备真实往返点击计时
    document.documentElement.setAttribute('data-theme', 'dark');
    api.setTheme('dark');
    api.setDockPosition('aux', { persist: false });
    api.switchToFullModeAndRevealForTest();
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 120));

    // 给隐藏的设置页插探针：如果点击帧同步重建了设置页 DOM，MutationObserver 或子计数会立即捕获
    const paneSettings = sr.getElementById('pane-ctx-settings');
    let settingsMutationsSync = 0;
    let captureSettingsMutations = false;
    let settingsMo = null;
    if (paneSettings && typeof MutationObserver === 'function') {
      settingsMo = new MutationObserver(() => {
        if (captureSettingsMutations) settingsMutationsSync += 1;
      });
      settingsMo.observe(paneSettings, { childList: true, subtree: true, attributes: true });
    }

    // 监控 FSP layoutSeq
    const getLayoutSeq = () => Number(api.getFullSessionPanelStateForTest()?.layoutSeq || 0);

    // 1) 测 ensureAuxSidebarExpanded(1000ms) 在无 toggle-aux-sidebar 下的真实耗时
    const tEnsure0 = performance.now();
    const ensureRes = await api.ensureAuxSidebarExpandedForTest({ timeoutMs: 1000 });
    const ensureMs = Number((performance.now() - tEnsure0).toFixed(2));

    // 2) 测点击切换按钮 full -> compact -> full 完整往返（重复 2 轮取全量样本）
    const rounds = [];
    for (let i = 0; i < 2; i++) {
      // 确保前置处于 full
      if (api.getDisplayMode() !== 'full') {
        api.switchToFullModeAndRevealForTest();
        await new Promise((r) => setTimeout(r, 40));
      }
      const saveBeforeCompact = window.__perfCounters.saveSettingsCalls;
      captureSettingsMutations = true;
      settingsMutationsSync = 0;
      const tToCompact0 = performance.now();
      toggleBtn.click();
      const toCompactMs = Number((performance.now() - tToCompact0).toFixed(2));
      const saveSyncAfterCompact = window.__perfCounters.saveSettingsCalls - saveBeforeCompact;
      const settingsMutCompact = settingsMutationsSync;
      captureSettingsMutations = false;
      const modeAfterCompact = api.getDisplayMode();
      const iconAfterCompact = toggleBtn.getAttribute('data-mode-icon');
      const panelHiddenAfterCompact = Boolean(sr.getElementById('panel')?.hidden);

      // 让下一宏任务落盘跑完且跨过 24ms 短路窗口，模拟真实用户下一次点击切回完整模式
      await new Promise((r) => setTimeout(r, 36));
      const saveAsyncAfterCompact = window.__perfCounters.saveSettingsCalls - saveBeforeCompact;

      // 从 compact 点击切回 full
      const saveBeforeFull = window.__perfCounters.saveSettingsCalls;
      const seqBeforeFull = getLayoutSeq();
      captureSettingsMutations = true;
      settingsMutationsSync = 0;
      const tToFull0 = performance.now();
      toggleBtn.click();
      const toFullMs = Number((performance.now() - tToFull0).toFixed(2));
      const seqAfterFullSync = getLayoutSeq();
      const saveSyncAfterFull = window.__perfCounters.saveSettingsCalls - saveBeforeFull;
      const settingsMutFull = settingsMutationsSync;
      captureSettingsMutations = false;
      const modeAfterFull = api.getDisplayMode();
      const iconAfterFull = toggleBtn.getAttribute('data-mode-icon');
      const panelVisibleAfterFull = Boolean(sr.getElementById('panel') && !sr.getElementById('panel').hidden);
      const fspVisibleAfterFull = Boolean(sr.getElementById('fsp-root') && !sr.getElementById('fsp-root').hidden);

      // 同帧内额外验证 rAF 后总 layoutSeq 增量
      await new Promise((r) => requestAnimationFrame(() => r()));
      const seqAfterFullRaf = getLayoutSeq();
      await new Promise((r) => setTimeout(r, 30));
      const saveAsyncAfterFull = window.__perfCounters.saveSettingsCalls - saveBeforeFull;

      rounds.push({
        round: i + 1,
        toCompactMs,
        toFullMs,
        modeAfterCompact,
        iconAfterCompact,
        panelHiddenAfterCompact,
        modeAfterFull,
        iconAfterFull,
        panelVisibleAfterFull,
        fspVisibleAfterFull,
        layoutSeqDeltaSync: seqAfterFullSync - seqBeforeFull,
        layoutSeqDeltaRaf: seqAfterFullRaf - seqBeforeFull,
        saveSyncAfterCompact,
        saveAsyncAfterCompact,
        saveSyncAfterFull,
        saveAsyncAfterFull,
        settingsMutCompact,
        settingsMutFull
      });
    }

    // 3) 单独压测 openModeAwareContextInRightPane（full 与 compact 分支）在无 aux-toggle/overview-panel 下的端到端耗时
    api.setDisplayMode('compact', { persist: false });
    const tOpenCompact0 = performance.now();
    const openCompactRes = await api.openModeAwareContextInRightPaneForTest(null);
    const openCompactMs = Number((performance.now() - tOpenCompact0).toFixed(2));

    api.setDisplayMode('full', { persist: false });
    const tOpenFull0 = performance.now();
    const openFullRes = await api.openModeAwareContextInRightPaneForTest(null);
    const openFullMs = Number((performance.now() - tOpenFull0).toFixed(2));

    // 4) 单独压测 fullSessionPanelCtrl 跨过 24ms 窗口后同帧连续 4 次 layout(false) 的 O(1) 短路防抖
    const fspCtrl = api.getFullSessionPanelForTest();
    await new Promise((r) => requestAnimationFrame(() => r()));
    await new Promise((r) => setTimeout(r, 60));
    const seqBurstBefore = getLayoutSeq();
    const tBurst0 = performance.now();
    fspCtrl.layout(false);
    fspCtrl.layout(false);
    fspCtrl.layout(false);
    fspCtrl.layout(false);
    const burstMs = Number((performance.now() - tBurst0).toFixed(2));
    const seqBurstDelta = getLayoutSeq() - seqBurstBefore;

    if (settingsMo) settingsMo.disconnect();
    return {
      hasAuxToggle,
      hasOverviewPanel,
      styleMatrix,
      ensureMs,
      ensureResIsNull: ensureRes === null,
      rounds,
      openCompactMs,
      openCompactMode: openCompactRes?.mode || null,
      openFullMs,
      openFullMode: openFullRes?.mode || null,
      burstMs,
      seqBurstDelta
    };
  })()`);

  const r1 = result.rounds[0];
  const r2 = result.rounds[1];
  console.log(
    `[PRO-1129 实测耗时] ensureAuxSidebarExpanded=${result.ensureMs}ms | `
    + `R1 full->compact=${r1.toCompactMs}ms, compact->full=${r1.toFullMs}ms (layoutSeq+${r1.layoutSeqDeltaRaf}) | `
    + `R2 full->compact=${r2.toCompactMs}ms, compact->full=${r2.toFullMs}ms (layoutSeq+${r2.layoutSeqDeltaRaf}) | `
    + `openModeAware(compact)=${result.openCompactMs}ms, openModeAware(full)=${result.openFullMs}ms | `
    + `4xBurstLayout=${result.burstMs}ms (layoutSeq+${result.seqBurstDelta})`
  );

  assert.equal(result.hasAuxToggle, false, '前置 DOM 必须不含 toggle-aux-sidebar');
  assert.equal(result.hasOverviewPanel, false, '前置 DOM 必须不含 overview-panel');

  // 1) 四态真实 computedStyle 校验：0 蓝色激活背景/边框/图标色
  assert.equal(result.styleMatrix.length, 4);
  for (const row of result.styleMatrix) {
    const bgRgb = parseRgb(row.bg);
    assert.ok(bgRgb && bgRgb.a === 0, `${row.key} 常态背景必须为透明，实测 ${row.bg}`);
    const borderRgb = parseRgb(row.borderTopColor);
    assert.ok(borderRgb && borderRgb.a === 0, `${row.key} 常态边框必须为透明，实测 ${row.borderTopColor}`);
    assertNeutralColor(parseRgb(row.color), `${row.key} 图标线条颜色`);
    if (row.mode === 'compact') {
      assert.equal(row.dataModeIcon, 'compact');
      assert.equal(row.rectCount, 1);
      assert.ok(row.pathCount >= 2);
    } else {
      assert.equal(row.dataModeIcon, 'full');
      assert.equal(row.rectCount, 4);
      assert.equal(row.pathCount, 0);
    }
  }

  // 2) ensureAuxSidebarExpanded 零盲等（对比修复前 1000ms）
  assert.equal(result.ensureResIsNull, true);
  assert.ok(result.ensureMs < 30, `无 toggle-aux-sidebar 时 ensureAuxSidebarExpanded 应 0ms 瞬返（< 30ms），实测 ${result.ensureMs}ms`);

  // 3) 真实点击按钮 full -> compact -> full 往返耗时 < 50ms，且 layoutSeq 增量 <= 2、异步落盘、隐藏设置页零同步阻塞
  for (const r of result.rounds) {
    assert.equal(r.modeAfterCompact, 'compact');
    assert.equal(r.iconAfterCompact, 'compact');
    assert.equal(r.panelHiddenAfterCompact, true);
    assert.equal(r.modeAfterFull, 'full');
    assert.equal(r.iconAfterFull, 'full');
    assert.equal(r.panelVisibleAfterFull, true, `第 ${r.round} 轮切回完整态后 #panel 必须第 0 帧即刻可见`);
    assert.equal(r.fspVisibleAfterFull, true, `第 ${r.round} 轮切回完整态后 #fsp-root 必须第 0 帧即刻可见`);
    assert.ok(r.toCompactMs < 50, `第 ${r.round} 轮 full -> compact 耗时应 < 50ms，实测 ${r.toCompactMs}ms`);
    assert.ok(r.toFullMs < 50, `第 ${r.round} 轮 compact -> full 耗时应 < 50ms，实测 ${r.toFullMs}ms`);
    assert.ok(r.layoutSeqDeltaSync <= 2, `第 ${r.round} 轮同帧同步 layoutSeq 增量应 <= 2，实测 ${r.layoutSeqDeltaSync}`);
    assert.ok(r.layoutSeqDeltaRaf <= 2, `第 ${r.round} 轮含 rAF layoutSeq 增量应 <= 2，实测 ${r.layoutSeqDeltaRaf}`);
    assert.equal(r.saveSyncAfterCompact, 0, '切往精简时持久化必须异步放入下一宏任务，不得同步阻塞点击帧');
    assert.ok(r.saveAsyncAfterCompact >= 1, '切往精简后异步持久化必须在下一宏任务正常触发');
    assert.equal(r.saveSyncAfterFull, 0, '切回完整时持久化必须异步放入下一宏任务，不得同步阻塞点击帧');
    assert.ok(r.saveAsyncAfterFull >= 1, '切回完整后异步持久化必须在下一宏任务正常触发');
    assert.equal(r.settingsMutCompact, 0, '切往精简时隐藏设置页不得在点击帧同步重绘 DOM');
    assert.equal(r.settingsMutFull, 0, '切回完整时隐藏设置页不得在点击帧同步重绘 DOM');
  }

  // 4) openModeAwareContextInRightPane 双分支零盲等（对比修复前 1000~1320ms）
  assert.equal(result.openCompactMode, 'compact_overview');
  assert.ok(result.openCompactMs < 50, `无 overview-panel 时 openModeAwareContextInRightPane(compact) 耗时应 < 50ms，实测 ${result.openCompactMs}ms`);
  assert.equal(result.openFullMode, 'full_panel');
  assert.ok(result.openFullMs < 50, `无 toggle-aux-sidebar 时 openModeAwareContextInRightPane(full) 耗时应 < 50ms，实测 ${result.openFullMs}ms`);

  // 5) 连续 4 次同帧 layout(false) 仅执行 1 次真实 layout
  assert.equal(result.seqBurstDelta, 1, `同帧连续 4 次 layout(false) 必须短路至只增 1 次 layoutSeq，实测 ${result.seqBurstDelta}`);
});
