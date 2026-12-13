'use strict';

/**
 * Antigravity 2.38.0 三层滑动分栏对齐与面板最大化解锁回归测试
 * 覆盖：
 * 1. 双层嵌套 data-side-panel-focus-scope 向上定位原生标签栏与面板主体
 * 2. 外层右槽定宽 (data-ag-aux-sized="true") 时，非插件原生标签页内层 [data-split-sized] 同步 100% 贴齐右缘（消除右侧黑洞）
 * 3. 点击侧边栏切换并触发面板最大化 (data-side-panel-maximized="true" / data-split-overlaid="true") 时，解除外层右槽残留 max-width 锁死并铺满 100% 视口宽度
 * 4. 构建产物 meter-renderer.js 最大化守卫、靶向属性观察器与交互监听完整性
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const auxQuickSwitch = require('../src/renderer/aux-quick-switch');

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

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.readyPromise = new Promise((resolve, reject) => {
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

  async connect() {
    await this.readyPromise;
  }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails);
      throw new Error(`Page eval error: ${desc}`);
    }
    return res?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { }
  }
}

test('detectNativeAuxPanelStructure resolves outer focus-scope when nested focus-scope is passed', () => {
  const mkNode = (attrs = {}) => {
    const map = new Map(Object.entries(attrs));
    const node = {
      parentElement: null,
      children: [],
      getAttribute(k) { return map.has(k) ? map.get(k) : null; },
      appendChild(ch) {
        ch.parentElement = node;
        node.children.push(ch);
        return ch;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (sel === '[data-side-panel-focus-scope="true"]' && cur.getAttribute('data-side-panel-focus-scope') === 'true') {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        const all = node.querySelectorAll(sel);
        return all.length > 0 ? all[0] : null;
      },
      querySelectorAll(sel) {
        const res = [];
        const match = (el) => {
          if (sel.includes('data-side-panel-strip') && el.getAttribute('data-side-panel-strip') === 'true') return true;
          if (sel.includes('data-side-panel-body') && el.getAttribute('data-side-panel-body') === 'true') return true;
          if (sel.includes('side-panel-new-tab-button') && el.getAttribute('data-testid') === 'side-panel-new-tab-button') return true;
          if (sel === 'button[data-tab-id]' && el.getAttribute('data-tab-id')) return true;
          return false;
        };
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (match(ch)) res.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return res;
      }
    };
    return node;
  };

  const openWrap = mkNode({ 'data-side-panel-open': 'true' });
  const outerScope = openWrap.appendChild(mkNode({ 'data-side-panel-focus-scope': 'true' }));
  const strip = outerScope.appendChild(mkNode({ 'data-side-panel-strip': 'true' }));
  strip.appendChild(mkNode({ 'data-testid': 'side-panel-new-tab-button' }));
  strip.appendChild(mkNode({ 'data-tab-id': 'browser-1', title: 'Browser' }));
  const body = outerScope.appendChild(mkNode({ 'data-side-panel-body': 'true' }));
  const innerScope = body.appendChild(mkNode({ 'data-side-panel-focus-scope': 'true' }));

  const info = auxQuickSwitch.detectNativeAuxPanelStructure(innerScope, null);
  assert.equal(info.supported, true);
  assert.equal(info.scopeEl, outerScope);
  assert.equal(info.stripEl, strip);
  assert.equal(info.bodyEl, body);
});

test('meter-renderer bundle includes 2.38.0 three-layer alignment and maximize guard hooks', () => {
  const bundle = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(
    bundle.includes('[data-testid="aux-pane-split"][data-split-three-layer-slide] > div[data-ag-aux-sized="true"] > [data-split-sized]{width:100% !important;}'),
    'AUX_NATIVE_TAB_CSS / host workspace styles must stretch [data-split-sized] to 100% when outer slot is sized'
  );
  assert.ok(
    bundle.includes('.agy-sheet[data-side-panel-maximized="true"] [data-testid="aux-pane-split"] > div:not(:first-child):not([data-split-sash]):not([data-ag-ws-owned="true"])') &&
    bundle.includes('max-width:none !important;flex-basis:auto !important;'),
    'Maximized state CSS must clear residual inline max-width and flex-basis on outer right slot'
  );
  assert.ok(bundle.includes('function isHostSidePanelMaximized()'), 'isHostSidePanelMaximized helper must be present');
  assert.ok(
    bundle.includes("attributeFilter: ['class', 'style', 'data-side-panel-maximized', 'data-split-overlaid']"),
    'Targeted observer must watch data-side-panel-maximized and data-split-overlaid'
  );
  assert.ok(
    bundle.includes('[data-testid="toggle-maximize-pane"]') && bundle.includes("(ev.shiftKey && k === 'm')"),
    'Maximize pane button pointerdown and Ctrl+Shift+M shortcut must trigger layout resync'
  );
});

test('real browser geometry: 2.38.0 three-layer split has zero right void when docked and fills 100% viewport when maximized', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Chrome/Edge executable found for headless geometry check');
    return;
  }

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1024px; height: 768px; overflow: hidden; background: #000; }
  .agy-sheet { position: relative; display: flex; width: 1024px; height: 768px; }
  [data-testid="aux-pane-split"] { position: relative; display: flex; width: 100%; height: 100%; }
  ${auxQuickSwitch.AUX_NATIVE_TAB_CSS}
</style>
</head>
<body>
  <div class="agy-sheet" id="sheet" data-side-panel-docked="true">
    <div data-testid="aux-pane-split" data-split-root="true" data-split-three-layer-slide="true">
      <div id="left-slot" style="position: relative; flex: 1 1 0px; min-width: 0px;">
        <div data-testid="conversation-view">Chat</div>
      </div>
      <div data-split-sash="true" style="width: 1px; flex-shrink: 0;"></div>
      <div id="right-slot" data-ag-aux-sized="true" style="position: relative; width: 533px; max-width: 533px; flex-basis: 533px; flex-shrink: 0;">
        <div id="inner-sized" data-split-sized=":r1:" style="position: absolute; top: 0; left: 0; height: 100%; width: 308px;">
          <div data-side-panel-open="true" style="width: 100%; height: 100%;">
            <div data-side-panel-focus-scope="true" style="width: 100%; height: 100%;">Browser Tab</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-v238-'));
  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1024,768',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise(r => setTimeout(r, 150));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for DevToolsActivePort')), 10000);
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
      reject(new Error(`Browser exited early with code ${code}: ${stderrBuf}`));
    });
  });

  const targetsRes = await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
  const targets = await targetsRes.json();
  const pageTarget = targets.find(x => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`))
    || targets.find(x => x.type === 'page')
    || targets[0];
  assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected page WebSocket debugger URL');

  cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1024,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false
  });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  // Wait for fixture DOM
  await cdp.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      if (document.getElementById('right-slot') && document.getElementById('inner-sized')) return resolve();
      if (Date.now() - start > 5000) return reject(new Error('Fixture DOM timeout'));
      setTimeout(poll, 25);
    };
    poll();
  })`);

  // 1) Unmaximized docked state: inner [data-split-sized] must expand from 308px to 533px (zero right void)
  const dockedGeom = await cdp.evaluate(`(() => {
    const outer = document.getElementById('right-slot').getBoundingClientRect();
    const inner = document.getElementById('inner-sized').getBoundingClientRect();
    return { outerLeft: outer.left, outerRight: outer.right, outerWidth: outer.width, innerRight: inner.right, innerWidth: inner.width };
  })()`);
  assert.equal(Math.round(dockedGeom.outerWidth), 533);
  assert.equal(Math.round(dockedGeom.innerWidth), 533, 'Inner [data-split-sized] must match outer 533px slot width with zero right void');
  assert.equal(Math.round(dockedGeom.outerRight - dockedGeom.innerRight), 0);

  // 2) Maximized state (Host sets absolute + right:0 + width:100%, leaving plugin max-width:533px behind):
  // CSS guard must unlock outer slot to full 1024px viewport width
  const maxGeom = await cdp.evaluate(`(() => {
    const sheet = document.getElementById('sheet');
    const left = document.getElementById('left-slot');
    const right = document.getElementById('right-slot');
    const inner = document.getElementById('inner-sized');
    sheet.removeAttribute('data-side-panel-docked');
    sheet.setAttribute('data-side-panel-maximized', 'true');
    left.setAttribute('data-split-overlaid', 'true');
    left.style.flex = '0 0 auto';
    left.style.width = 'calc(100% - 30.1%)';
    right.style.position = 'absolute';
    right.style.top = '0';
    right.style.bottom = '0';
    right.style.right = '0';
    right.style.width = '100%';
    inner.style.width = '100%';
    const r = right.getBoundingClientRect();
    const ir = inner.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width, innerWidth: ir.width };
  })()`);
  assert.equal(Math.round(maxGeom.left), 0, 'Maximized right slot must start at x=0 covering left chat pane');
  assert.equal(Math.round(maxGeom.width), 1024, 'Maximized right slot must span full 1024px viewport width despite residual max-width');
  assert.equal(Math.round(maxGeom.innerWidth), 1024);
});
