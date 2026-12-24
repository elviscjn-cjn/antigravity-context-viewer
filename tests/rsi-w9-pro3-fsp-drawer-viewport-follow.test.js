'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ASSEMBLE_SRC = fs.readFileSync(path.join(ROOT, 'scripts', 'assemble-fsp-protos.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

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

async function waitForJson(url, timeoutMs = 15000) {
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

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 12000);
      t.unref?.();
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (err) => { clearTimeout(t); reject(err); }, { once: true });
      this.ws.addEventListener('close', () => { clearTimeout(t); reject(new Error('CDP WebSocket closed before open')); }, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
    this.ws.addEventListener('close', () => {
      for (const [, p] of this.pending.entries()) {
        try { p.reject(new Error('CDP WebSocket closed')); } catch { }
      }
      this.pending.clear();
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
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

function extractRuleBody(cssText, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${esc}\\s*\\{([^}]*)\\}`, 'g');
  let match = null;
  let lastBody = null;
  while ((match = re.exec(cssText)) !== null) {
    lastBody = match[1].trim();
  }
  return lastBody;
}

function normalizeCssDecls(body) {
  return String(body || '')
    .split(';')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .sort()
    .join(';');
}

function buildMockFspPayload() {
  const nowMs = Date.now();
  const requests = [];
  const steps = [];
  const ipcSamples = [];
  let ctx = 24000;
  for (let i = 1; i <= 24; i++) {
    const fresh = 1200 + (i * 421) % 2400;
    const cacheRead = Math.max(0, ctx - fresh);
    const out = 420 + (i * 193) % 860;
    const tsMs = nowMs - (25 - i) * 3200;
    requests.push({
      callId: `req-${i}`,
      stepIndex: i * 2,
      turnIndex: Math.ceil(i / 3),
      status: 'completed',
      timestamp: tsMs,
      model: 'gemini-4-neon-high',
      modelLabel: 'Gemini 4 Neon',
      contextWindowTokens: ctx,
      contextTokens: ctx,
      inputTokens: fresh,
      freshInputTokens: fresh,
      cacheReadTokens: cacheRead,
      outputTokens: out,
      thinkingTokens: i % 2 === 0 ? 220 : 0,
      totalTokens: ctx + out,
      costUSD: Number(((fresh * 2.5 + cacheRead * 0.25 + out * 12) / 1e6).toFixed(4)),
      isPriced: true,
      ttftSec: 0.9,
      streamingSec: 1.6,
      modelDurationSec: 2.5,
      toolDurationSec: 0.7,
      totalDurationSec: 3.2,
      tps: 96,
      cacheHitPct: Number(((cacheRead / Math.max(1, ctx)) * 100).toFixed(1))
    });
    steps.push({
      stepIndex: i * 2,
      reqNum: i,
      lane: i % 2 === 0 ? 'file' : 'command',
      opName: i % 2 === 0 ? 'read_file' : 'run_command',
      timestamp: tsMs,
      durationSec: 0.65,
      status: 'completed'
    });
    ctx += fresh;
  }
  for (let s = 0; s < 45; s++) {
    const tMs = nowMs - (45 - s) * 2000;
    ipcSamples.push({
      tsMs: tMs,
      latencyMs: s % 9 === 0 ? 19.4 : 3.2 + (s % 5) * 1.1,
      renderMs: s % 11 === 0 ? 18.2 : 2.6 + (s % 4) * 0.9,
      seq: s + 1
    });
  }
  return {
    route: 'test-drawer-viewport-session',
    sessionId: 'test-drawer-viewport-session',
    contextUsed: ctx,
    contextLimit: 1000000,
    compactThreshold: 800000,
    requests,
    steps,
    ipcLatencySamples: ipcSamples,
    ipcLatencyMs: 4.8,
    frameMs: 3.6,
    refreshSeq: 45,
    attachments: [
      { name: 'styles.css', tokens: 6400, unreadable: false, reqNum: 12 },
      { name: 'full-session-panel.js', tokens: 12800, unreadable: false, reqNum: 18 }
    ]
  };
}

function buildHarnessHtml(mode) {
  const isOuterSheet = mode === 'outer-sheet';
  const outerWrapStart = isOuterSheet
    ? '<div id="outer-sheet" class="agy-sheet" style="position:fixed;inset:0;height:820px;overflow-y:auto;overflow-x:hidden;background:#0c0d10;"><div id="inner-sticky-breaker" style="overflow-x:hidden;overflow-y:hidden;contain:layout style paint;"><div id="meter-host" data-dock="page" style="display:block;width:1440px;"></div></div></div>'
    : '<div id="meter-host" data-dock="page" style="position:fixed;inset:0;width:1440px;height:820px;display:flex;flex-direction:column;background:#0c0d10;"></div>';

  const panelOverrideCss = isOuterSheet
    ? `
      :host([data-dock="page"]) {
        position: static !important;
        inset: auto !important;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      :host([data-dock="page"]) .ag-panel[data-panel-docked="true"] {
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
        contain: none !important;
      }
    `
    : '';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0c0d10; overflow: hidden; }
</style>
</head>
<body>
${outerWrapStart}
<script src="/core.js"></script>
<script src="/fsp.js"></script>
<script>
(function () {
  const host = document.getElementById('meter-host');
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(STYLES_SRC)} + ${JSON.stringify(panelOverrideCss)};
  shadow.appendChild(styleEl);

  const tpl = document.createElement('template');
  tpl.innerHTML = ${JSON.stringify(TEMPLATE_SRC)};
  shadow.appendChild(tpl.content.cloneNode(true));

  const panelEl = shadow.getElementById('panel');
  panelEl.hidden = false;
  panelEl.setAttribute('data-panel-docked', 'true');
  const paneEl = shadow.getElementById('pane-ctx-session');
  paneEl.hidden = false;

  const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => panelEl,
    getLang: () => 'zh-CN',
    isLightTheme: () => false,
    isRtl: () => false,
    t: (k) => k
  });

  ctrl.mount();
  ctrl.applySavedLayout({
    version: 1,
    presetId: 'panorama',
    modified: true,
    forceGrid: true,
    guideHidden: true,
    cards: [
      { id: 'overview-kpi', vis: true, span24: 24, hWeight: 1, customH: 260 },
      { id: 'request-cost', vis: true, span24: 14, hWeight: 2, customH: 420 },
      { id: 'trend-pulse', vis: true, span24: 10, hWeight: 1.8, customH: 420 },
      { id: 'execution-trace', vis: true, span24: 14, hWeight: 2, customH: 420 },
      { id: 'token-breakdown', vis: true, span24: 10, hWeight: 1.4, customH: 420 },
      { id: 'timing-speed', vis: true, span24: 12, hWeight: 1.4, customH: 420 },
      { id: 'context-inspector', vis: true, span24: 12, hWeight: 1.4, customH: 420 },
      { id: 'context-events', vis: true, span24: 12, hWeight: 1.4, customH: 420 },
      { id: 'file-radar', vis: true, span24: 12, hWeight: 1.4, customH: 420 },
      { id: 'command-audit', vis: true, span24: 12, hWeight: 1.4, customH: 420 },
      { id: 'agent-collab', vis: true, span24: 12, hWeight: 1.2, customH: 360 },
      { id: 'tech-drawer', vis: true, span24: 24, hWeight: 1, customH: 260 }
    ]
  }, { persistLocal: false });
  ctrl.updateData(${JSON.stringify(buildMockFspPayload())});
  ctrl.ensureCardMounted('tech-drawer');
  const expandBtn = shadow.querySelector('[data-fsp-techexp="1"]');
  if (expandBtn) expandBtn.click();
  ctrl.layout(true);
  ctrl.ensureCardMounted('tech-drawer');

  window.__TEST_ENV__ = {
    mode: ${JSON.stringify(mode)},
    host,
    shadow,
    panelEl,
    outerSheet: document.getElementById('outer-sheet'),
    ctrl
  };
})();
</script>
</body>
</html>`;
}

test('assemble-fsp-protos.js 与 styles.css 中抽屉停靠与滚动体规则完全一致且不再回退为 position: relative', () => {
  const bridgeIdx = ASSEMBLE_SRC.indexOf('function buildHostBridgeCss()');
  assert.ok(bridgeIdx >= 0, '未找到 buildHostBridgeCss');
  const bridgeSlice = ASSEMBLE_SRC.slice(bridgeIdx, bridgeIdx + 2400);

  const protoBegin = STYLES_SRC.indexOf('/* === BEGIN FSP_PROTO_CSS === */');
  const protoEnd = STYLES_SRC.indexOf('/* === END FSP_PROTO_CSS === */');
  assert.ok(protoBegin >= 0 && protoEnd > protoBegin, '未找到 FSP_PROTO_CSS 区间');
  const protoCssBlock = STYLES_SRC.slice(protoBegin, protoEnd);

  const assembleDockRule = extractRuleBody(bridgeSlice, '#fsp-drawer.fsp-on.fsp-dock');
  const stylesDockRule = extractRuleBody(protoCssBlock, '#fsp-drawer.fsp-on.fsp-dock');
  assert.ok(assembleDockRule, 'assemble-fsp-protos.js 缺少 #fsp-drawer.fsp-on.fsp-dock 规则');
  assert.ok(stylesDockRule, 'styles.css 末尾桥接层缺少 #fsp-drawer.fsp-on.fsp-dock 规则');
  assert.equal(normalizeCssDecls(assembleDockRule), normalizeCssDecls(stylesDockRule));

  assert.match(stylesDockRule, /position:\s*sticky/i);
  assert.doesNotMatch(stylesDockRule, /position:\s*relative/i);
  assert.match(stylesDockRule, /top:\s*var\(--fsp-dock-top,\s*76px\)/i);
  assert.match(stylesDockRule, /align-self:\s*flex-start/i);
  assert.match(stylesDockRule, /width:\s*416px/i);
  assert.match(stylesDockRule, /max-height:\s*var\(--fsp-dock-max-h,\s*calc\(100vh - var\(--fsp-dock-top,\s*76px\) - 20px\)\)/i);
  assert.match(stylesDockRule, /overflow:\s*hidden/i);
  assert.match(stylesDockRule, /display:\s*flex/i);
  assert.match(stylesDockRule, /flex-direction:\s*column/i);

  const assembleFallbackRule = extractRuleBody(bridgeSlice, '#fsp-drawer.fsp-on.fsp-dock.fsp-dock-fallback');
  const stylesFallbackRule = extractRuleBody(protoCssBlock, '#fsp-drawer.fsp-on.fsp-dock.fsp-dock-fallback');
  assert.ok(assembleFallbackRule && stylesFallbackRule);
  assert.equal(normalizeCssDecls(assembleFallbackRule), normalizeCssDecls(stylesFallbackRule));

  const assembleDbRule = extractRuleBody(bridgeSlice, '#fsp-drawer .fsp-db');
  const stylesDbRule = extractRuleBody(protoCssBlock, '#fsp-drawer .fsp-db');
  assert.ok(assembleDbRule && stylesDbRule);
  assert.equal(normalizeCssDecls(assembleDbRule), normalizeCssDecls(stylesDbRule));
  assert.match(stylesDbRule, /min-height:\s*0/i);
  assert.match(stylesDbRule, /flex:\s*1 1 auto/i);
  assert.match(stylesDbRule, /overflow-y:\s*auto/i);

  const baseCssBlock = STYLES_SRC.slice(0, protoBegin);
  const baseDockRule = extractRuleBody(baseCssBlock, '.fsp-drawer.fsp-on.fsp-dock');
  const baseDbRule = extractRuleBody(baseCssBlock, '.fsp-db');
  assert.ok(baseDockRule && /position:\s*sticky/i.test(baseDockRule));
  assert.ok(baseDockRule && /align-self:\s*flex-start/i.test(baseDockRule));
  assert.ok(baseDbRule && /min-height:\s*0/i.test(baseDbRule));
  assert.ok(baseDbRule && /overflow-y:\s*auto/i.test(baseDbRule));
});

test('真实浏览器：顶部/中部/底部滚动位置框选 ipclat 抽屉始终紧贴当前视口右侧可见且关闭后平滑恢复', async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到可用的本地 Chrome/Edge 浏览器');
    return;
  }

  let currentMode = 'panel-scroll';
  const server = http.createServer((req, res) => {
    const reqUrl = String(req.url || '/');
    if (reqUrl.startsWith('/core.js')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
      return;
    }
    if (reqUrl.startsWith('/fsp.js')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(FSP_SRC);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildHarnessHtml(currentMode));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w9-pro3-cdp-'));

  const child = spawn(browserBin, [
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--window-size=1440,820',
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 15000);
    const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
    assert.ok(pageTarget, '未找到浏览器调试页目标');
    cdp = new MiniCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false
    });

    const runScenario = async (mode) => {
      currentMode = mode;
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/?mode=${mode}&t=${Date.now()}` });
      await new Promise((r) => setTimeout(r, 600));
      assert.deepEqual(cdp.exceptions, [], `${mode} 页面初始化异常: ${cdp.exceptions.join('; ')}`);

      const readyInfo = await cdp.eval(`(async () => {
        const deadline = Date.now() + 5000;
        while (!window.__TEST_ENV__ && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 40));
        }
        const env = window.__TEST_ENV__;
        if (!env) throw new Error('window.__TEST_ENV__ 未就绪');
        const waitFrames = (n = 3) => new Promise((resolve) => {
          let i = 0;
          const step = () => { if (++i >= n) resolve(); else requestAnimationFrame(step); };
          requestAnimationFrame(step);
        });
        await waitFrames(4);
        env.ctrl.ensureCardMounted('tech-drawer');
        const grid = env.shadow.getElementById('fsp-grid');
        const scroller = env.mode === 'outer-sheet' ? env.outerSheet : env.panelEl;
        await waitFrames(2);
        return {
          mode: env.mode,
          gridW: Math.round(grid.getBoundingClientRect().width),
          gridH: Math.round(grid.getBoundingClientRect().height),
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          maxScrollTop: Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        };
      })()`);

      assert.ok(readyInfo.maxScrollTop >= 1200, `${mode} 需要足够长的滚动高度，实测 maxScrollTop=${readyInfo.maxScrollTop}`);

      const scrollPositions = [
        { name: 'top', target: 0 },
        { name: 'middle', target: Math.min(600, Math.round(readyInfo.maxScrollTop * 0.4)) },
        { name: 'bottom', target: readyInfo.maxScrollTop }
      ];

      for (const pos of scrollPositions) {
        const res = await cdp.eval(`(async () => {
          const env = window.__TEST_ENV__;
          const scroller = env.mode === 'outer-sheet' ? env.outerSheet : env.panelEl;
          const grid = env.shadow.getElementById('fsp-grid');
          const dr = env.shadow.getElementById('fsp-drawer');
          const topChrome = env.shadow.getElementById('fsp-topchrome');
          const waitFrames = (n = 4) => new Promise((resolve) => {
            let i = 0;
            const step = () => { if (++i >= n) resolve(); else requestAnimationFrame(step); };
            requestAnimationFrame(step);
          });

          const gridWBefore = Math.round(grid.getBoundingClientRect().width);
          scroller.scrollTop = ${pos.target};
          scroller.dispatchEvent(new Event('scroll'));
          await waitFrames(4);
          const scrollBeforeBrush = scroller.scrollTop;

          const cv = env.shadow.querySelector('#fsp-card-tech-drawer canvas[data-fsp-v="ipclat"]');
          if (!cv) throw new Error('未找到 ipclat canvas');
          const r = cv.getBoundingClientRect();
          const x1 = r.left + Math.max(40, r.width * 0.25);
          const x2 = r.left + Math.max(120, r.width * 0.65);
          const y = r.top + Math.max(12, r.height * 0.5);

          cv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x1, clientY: y }));
          cv.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: x1, clientY: y }));
          cv.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, buttons: 1, pointerId: 1, clientX: x2, clientY: y }));
          window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: x2, clientY: y }));
          cv.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x2, clientY: y }));
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: x2, clientY: y }));

          await waitFrames(5);

          const stOpen = env.ctrl.getState();
          const drClassOpen = dr.className;
          const drRect = dr.getBoundingClientRect();
          const chromeRect = topChrome.getBoundingClientRect();
          const drStyle = getComputedStyle(dr);
          const drPositionOpen = drStyle.position;
          const drOverflowOpen = drStyle.overflow;
          const dbEl = dr.querySelector('.fsp-db');
          const dbStyle = dbEl ? getComputedStyle(dbEl) : null;
          const dbMinHeightOpen = dbStyle ? dbStyle.minHeight : '';
          const dbOverflowYOpen = dbStyle ? dbStyle.overflowY : '';
          const spinningCount = env.shadow.querySelectorAll('.fsp-spinning').length;
          const gridWOpen = Math.round(grid.getBoundingClientRect().width);

          const closeBtn = dr.querySelector('[data-fsp-fb="close"]');
          if (closeBtn) closeBtn.click();
          await waitFrames(4);

          const stClosed = env.ctrl.getState();
          const drClosedDisplay = getComputedStyle(dr).display;
          const gridWAfterClose = Math.round(grid.getBoundingClientRect().width);
          const scrollAfterClose = scroller.scrollTop;

          const clearBtn = env.shadow.querySelector('[data-fsp-act="clearipcbrush"]');
          if (clearBtn) clearBtn.click();
          await waitFrames(3);

          return {
            scrollBeforeBrush,
            scrollAfterClose,
            stOpen: {
              drawerOpen: stOpen.drawerOpen,
              drawerSyncBound: stOpen.drawerSyncBound,
              drawerFallbackOffsetY: stOpen.drawerFallbackOffsetY,
              hasWinScope: Boolean(stOpen.winScope)
            },
            drClass: drClassOpen,
            drRect: {
              top: Math.round(drRect.top),
              bottom: Math.round(drRect.bottom),
              left: Math.round(drRect.left),
              right: Math.round(drRect.right),
              width: Math.round(drRect.width),
              height: Math.round(drRect.height)
            },
            chromeRect: {
              top: Math.round(chromeRect.top),
              bottom: Math.round(chromeRect.bottom),
              height: Math.round(chromeRect.height)
            },
            drPosition: drPositionOpen,
            drOverflow: drOverflowOpen,
            dbMinHeight: dbMinHeightOpen,
            dbOverflowY: dbOverflowYOpen,
            spinningCount,
            gridWBefore,
            gridWOpen,
            gridWAfterClose,
            stClosed: {
              drawerOpen: stClosed.drawerOpen,
              drawerSyncBound: stClosed.drawerSyncBound,
              drawerFallbackOffsetY: stClosed.drawerFallbackOffsetY
            },
            drClosedDisplay
          };
        })()`);

        assert.equal(res.stOpen.drawerOpen, true, `${mode}@${pos.name} 框选后抽屉应保持打开`);
        assert.equal(res.stOpen.drawerSyncBound, true, `${mode}@${pos.name} 抽屉开启期间应挂载滚动同步`);
        assert.match(res.drClass, /\bfsp-on\b/);
        assert.match(res.drClass, /\bfsp-dock\b/);
        assert.ok(res.drRect.width >= 410 && res.drRect.width <= 420, `${mode}@${pos.name} 抽屉宽度异常: ${res.drRect.width}`);
        assert.ok(res.drRect.height >= 160, `${mode}@${pos.name} 抽屉高度异常: ${res.drRect.height}`);
        assert.ok(res.drRect.top >= 0 && res.drRect.top <= 260, `${mode}@${pos.name} 抽屉顶边应紧贴当前可视区域顶栏下方，实测 top=${res.drRect.top}`);
        assert.ok(res.drRect.bottom <= 824, `${mode}@${pos.name} 抽屉底边不应超出视口，实测 bottom=${res.drRect.bottom}`);
        if (res.chromeRect.bottom > 0 && res.chromeRect.bottom < 300) {
          assert.ok(
            res.drRect.top >= res.chromeRect.bottom - 2 && res.drRect.top <= res.chromeRect.bottom + 24,
            `${mode}@${pos.name} 抽屉顶边(${res.drRect.top})应紧贴顶栏底边(${res.chromeRect.bottom})下方`
          );
        }
        if (mode === 'panel-scroll') {
          assert.equal(res.drPosition, 'sticky', `${mode}@${pos.name} 应优先使用原生 CSS sticky`);
          assert.doesNotMatch(res.drClass, /\bfsp-dock-fallback\b/, `${mode}@${pos.name} 原生 sticky 正常时不应误触发兜底偏移`);
        } else if (mode === 'outer-sheet' && pos.target > 0) {
          assert.match(res.drClass, /\bfsp-dock-fallback\b/, `${mode}@${pos.name} 宿主容器截断 sticky 时应自动启用视口跟随兜底`);
          assert.ok(res.stOpen.drawerFallbackOffsetY > 0, `${mode}@${pos.name} 兜底纵向偏移应大于 0`);
        }
        assert.equal(res.spinningCount, 0, `${mode}@${pos.name} 框选瞬间不应触发多余加载转圈`);
        assert.equal(res.dbOverflowY, 'auto', `${mode}@${pos.name} .fsp-db 应允许独立纵向滚动`);
        assert.ok(res.gridWBefore - res.gridWOpen >= 380, `${mode}@${pos.name} 停靠抽屉开启时主网格应平滑让出 416px`);
        assert.equal(res.stClosed.drawerOpen, false, `${mode}@${pos.name} 关闭抽屉后 drawerOpen 应为 false`);
        assert.equal(res.stClosed.drawerSyncBound, false, `${mode}@${pos.name} 关闭抽屉后必须解绑滚动同步监听`);
        assert.equal(res.drClosedDisplay, 'none', `${mode}@${pos.name} 关闭抽屉后应完全隐藏无残留空白`);
        assert.ok(Math.abs(res.gridWAfterClose - res.gridWBefore) <= 4, `${mode}@${pos.name} 关闭抽屉后主网格宽度应恢复原宽`);
        if (pos.target > 0) {
          assert.ok(res.scrollAfterClose > 0, `${mode}@${pos.name} 关闭抽屉后滚动位置不应跳回顶部`);
        }
      }

      const clearBrushCheck = await cdp.eval(`(async () => {
        const env = window.__TEST_ENV__;
        const scroller = env.mode === 'outer-sheet' ? env.outerSheet : env.panelEl;
        const grid = env.shadow.getElementById('fsp-grid');
        const dr = env.shadow.getElementById('fsp-drawer');
        const waitFrames = (n = 4) => new Promise((resolve) => {
          let i = 0;
          const step = () => { if (++i >= n) resolve(); else requestAnimationFrame(step); };
          requestAnimationFrame(step);
        });
        const gridWFull = Math.round(grid.getBoundingClientRect().width);
        scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        scroller.dispatchEvent(new Event('scroll'));
        await waitFrames(4);
        env.ctrl.applyAction('trange:-60.0,-15.0', { openDrawer: true });
        await waitFrames(4);
        const openBeforeScrollTop = Math.round(dr.getBoundingClientRect().top);
        scroller.scrollTop = Math.round((scroller.scrollHeight - scroller.clientHeight) * 0.45);
        scroller.dispatchEvent(new Event('scroll'));
        await waitFrames(4);
        const midAfterScrollTop = Math.round(dr.getBoundingClientRect().top);
        const clearBtn = env.shadow.querySelector('[data-fsp-act="clearipcbrush"]');
        if (clearBtn) clearBtn.click();
        await waitFrames(4);
        return {
          openBeforeScrollTop,
          midAfterScrollTop,
          afterClearOpen: env.ctrl.getState().drawerOpen,
          afterClearBound: env.ctrl.getState().drawerSyncBound,
          gridWFull,
          gridWAfterClear: Math.round(grid.getBoundingClientRect().width)
        };
      })()`);

      assert.ok(clearBrushCheck.openBeforeScrollTop >= 0 && clearBrushCheck.openBeforeScrollTop <= 260, `${mode} 底部框选后抽屉顶边越界: ${clearBrushCheck.openBeforeScrollTop}`);
      assert.ok(clearBrushCheck.midAfterScrollTop >= 0 && clearBrushCheck.midAfterScrollTop <= 260, `${mode} 抽屉打开期间滚动到中部后顶边越界: ${clearBrushCheck.midAfterScrollTop}`);
      assert.equal(clearBrushCheck.afterClearOpen, false, `${mode} 取消框选后抽屉应关闭`);
      assert.equal(clearBrushCheck.afterClearBound, false, `${mode} 取消框选后滚动监听应解绑`);
      assert.ok(Math.abs(clearBrushCheck.gridWAfterClear - clearBrushCheck.gridWFull) <= 4, `${mode} 取消框选后主网格宽度应完全恢复`);
    };

    await runScenario('panel-scroll');
    await runScenario('outer-sheet');
    assert.deepEqual(cdp.exceptions, [], `页面存在未捕获异常: ${cdp.exceptions.join('; ')}`);
  } finally {
    if (cdp) cdp.close();
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
