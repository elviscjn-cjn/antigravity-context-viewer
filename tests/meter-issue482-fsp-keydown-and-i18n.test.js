'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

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

async function runInChromium(html, routes = {}) {
  const browserPath = findBrowser();
  if (!browserPath) return { skipped: true };

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, reqPath)) {
      const entry = routes[reqPath];
      res.writeHead(200, { 'Content-Type': entry.contentType || 'application/javascript; charset=utf-8' });
      res.end(entry.body);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue482-chrome-'));
  let cdpProc = null;
  try {
    const debugPort = 0;
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ];
    void debugPort;
    cdpProc = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let wsUrl = '';
    const deadline = Date.now() + 15000;
    await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const onData = (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          wsUrl = m[1];
          cleanup();
          resolve();
        }
      };
      const onExit = (code) => {
        cleanup();
        reject(new Error(`Browser exited early (${code}): ${stderrBuf.slice(0, 400)}`));
      };
      const timer = setInterval(() => {
        if (Date.now() > deadline) {
          cleanup();
          reject(new Error(`Timed out waiting for DevTools URL: ${stderrBuf.slice(0, 400)}`));
        }
      }, 100);
      const cleanup = () => {
        clearInterval(timer);
        cdpProc.stderr?.off('data', onData);
        cdpProc.off('exit', onExit);
      };
      cdpProc.stderr?.on('data', onData);
      cdpProc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let pageTarget = null;
    for (let i = 0; i < 40; i++) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let buf = '';
          r.on('data', (d) => { buf += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      pageTarget = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected Chromium page target');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
      }
    });
    const cdpCall = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalVal = async (expression) => {
      const r = await cdpCall('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
      return r?.result?.value;
    };
    try {
      await cdpCall('Runtime.enable');
      for (let i = 0; i < 60; i++) {
        const ready = await evalVal('Boolean(window.__TEST_DONE__)');
        if (ready) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const result = await evalVal('window.__TEST_RESULT__');
      return { skipped: false, result };
    } finally {
      try { ws.close(); } catch { }
    }
  } finally {
    if (cdpProc) {
      try { cdpProc.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('Issue #482 (Bug 1): Full Studio keydown preserves typing H, /, [, ], Ctrl+K & IME in contenteditable, Shadow DOM, Monaco, xterm while keeping shortcuts outside editable targets', async (t) => {
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Issue #482 Keydown Test</title></head>
<body>
  <div id="chat-composer" contenteditable="true" role="textbox" tabindex="0"></div>
  <div id="nested-composer" contenteditable="true"><p id="nested-p">hello</p></div>
  <div id="role-textbox" role="textbox" tabindex="0"></div>
  <div id="role-combobox" role="combobox" tabindex="0"></div>
  <div id="role-searchbox" role="searchbox" tabindex="0"></div>
  <div class="monaco-editor"><div id="monaco-inner" tabindex="0"></div></div>
  <div class="xterm"><div id="xterm-inner" tabindex="0"></div></div>
  <div id="shadow-editable-host"></div>
  <div id="outside-non-editable" tabindex="0"></div>
  <div id="plugin-host"></div>
  <script src="/fsp.js"></script>
  <script>
    (function () {
      const host = document.getElementById('plugin-host');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = \`
        <div id="panel">
          <div id="pane-ctx-session">
            <div id="fsp-root" class="fsp-root">
              <div id="fsp-pbar"></div>
              <input id="fsp-q" type="text" />
              <div id="fsp-qpop"></div>
              <div id="fsp-grid"><button id="fsp-open-req1" data-fsp-f="req:1" type="button">R1</button></div>
              <div id="fsp-drawer"></div>
              <div id="fsp-canvas-box" tabindex="0"></div>
            </div>
          </div>
        </div>
      \`;

      const shEditHost = document.getElementById('shadow-editable-host');
      const shEditRoot = shEditHost.attachShadow({ mode: 'open' });
      const shEditEl = document.createElement('div');
      shEditEl.id = 'inner-ce';
      shEditEl.setAttribute('contenteditable', 'plaintext-only');
      shEditEl.tabIndex = 0;
      shEditRoot.appendChild(shEditEl);

      const mockLedger = {
        nowMs: Date.now(),
        requests: [
          { n: 1, t: 1, tot: 100, fresh: 50, cache: 50, out: 20 },
          { n: 2, t: 2, tot: 200, fresh: 100, cache: 100, out: 40 },
          { n: 3, t: 3, tot: 300, fresh: 150, cache: 150, out: 60 }
        ],
        steps: [{ s: 1 }, { s: 2 }],
        asc: [
          { n: 1, t: 1, tot: 100 },
          { n: 2, t: 2, tot: 200 },
          { n: 3, t: 3, tot: 300 }
        ],
        commands: [], files: [], events: [], prompts: [], agents: [],
        readSearchLogs: [], programStats: [], flowSamples: [], fieldCoverage: [],
        attachments: [],
        contextStructure: { items: [], injectedItems: [], growthSources: [] },
        totals: { reqCount: 3, stepCount: 2, fileCount: 0, byModel: [], programStats: [] }
      };
      const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
        getShadowRoot: () => shadow,
        getPanelEl: () => shadow.getElementById('panel'),
        getLang: () => 'en',
        isLightTheme: () => false,
        getCore: () => ({ buildFullSessionLedger: () => mockLedger })
      });
      const mountedOk = ctrl.mount();
      // Place a [data-fsp-f="req:2"] button inside #fsp-drawer so click sets fromDrawer=true -> st.drawerOpen=true & focus=req:2
      const fspDrawer = shadow.getElementById('fsp-drawer');
      const openReqBtn = document.createElement('button');
      openReqBtn.id = 'fsp-open-req2';
      openReqBtn.type = 'button';
      openReqBtn.setAttribute('data-fsp-f', 'req:2');
      fspDrawer?.appendChild(openReqBtn);
      openReqBtn.click();

      const fspRoot = shadow.getElementById('fsp-root');
      const qInp = shadow.getElementById('fsp-q');
      const canvasBox = shadow.getElementById('fsp-canvas-box') || fspRoot;
      if (canvasBox && !canvasBox.hasAttribute('tabindex')) canvasBox.tabIndex = 0;

      function dispatchKey(target, init) {
        const ev = new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          ...init
        });
        target.dispatchEvent(ev);
        return {
          defaultPrevented: ev.defaultPrevented,
          spotlight: fspRoot.classList.contains('fsp-spot'),
          qFocused: shadow.activeElement === qInp
        };
      }

      const out = { mountedOk };

      // 1. Antigravity contenteditable chat composer: H, /, [, ], Ctrl+K must NOT be swallowed
      const composer = document.getElementById('chat-composer');
      composer.focus();
      out.ceH = dispatchKey(composer, { key: 'h' });
      out.ceSlash = dispatchKey(composer, { key: '/' });
      out.ceBracketL = dispatchKey(composer, { key: '[' });
      out.ceBracketR = dispatchKey(composer, { key: ']' });
      out.ceCtrlK = dispatchKey(composer, { key: 'k', ctrlKey: true });

      // 2. Nested child & Text node inside contenteditable (Lexical <p> and text node)
      const nestedP = document.getElementById('nested-p');
      document.getElementById('nested-composer').focus();
      out.nestedH = dispatchKey(nestedP, { key: 'h' });
      out.nestedSlash = dispatchKey(nestedP, { key: '/' });
      const textNode = nestedP.firstChild;
      out.textNodeH = dispatchKey(textNode, { key: 'h' });

      // 3. role="textbox", role="combobox", role="searchbox", .monaco-editor, .xterm, Shadow DOM contenteditable
      const roleTb = document.getElementById('role-textbox');
      roleTb.focus();
      out.roleTbH = dispatchKey(roleTb, { key: 'h' });

      const roleCb = document.getElementById('role-combobox');
      roleCb.focus();
      out.roleCbH = dispatchKey(roleCb, { key: 'h' });
      out.roleCbBracketR = dispatchKey(roleCb, { key: ']' });

      const roleSb = document.getElementById('role-searchbox');
      roleSb.focus();
      out.roleSbSlash = dispatchKey(roleSb, { key: '/' });
      out.roleSbCtrlK = dispatchKey(roleSb, { key: 'k', ctrlKey: true });

      const monacoInner = document.getElementById('monaco-inner');
      monacoInner.focus();
      out.monacoCtrlK = dispatchKey(monacoInner, { key: 'k', ctrlKey: true });
      out.monacoH = dispatchKey(monacoInner, { key: 'h' });

      const xtermInner = document.getElementById('xterm-inner');
      xtermInner.focus();
      out.xtermSlash = dispatchKey(xtermInner, { key: '/' });

      shEditEl.focus();
      out.shadowCeH = dispatchKey(shEditEl, { key: 'h' });
      out.shadowCeSlash = dispatchKey(shEditEl, { key: '/' });

      // 4. IME composition active on non-editable element must NOT trigger shortcuts
      const nonEdit = document.getElementById('outside-non-editable');
      nonEdit.focus();
      out.imeH = dispatchKey(nonEdit, { key: 'h', isComposing: true });

      // 5. Non-editable focus in panel: H, /, Ctrl+K, [, ] MUST still work
      canvasBox.focus();
      out.nonEditBracketR = dispatchKey(canvasBox, { key: ']' });
      out.nonEditBracketL = dispatchKey(canvasBox, { key: '[' });
      out.nonEditH = dispatchKey(canvasBox, { key: 'h' });
      out.nonEditHToggleOff = dispatchKey(canvasBox, { key: 'h' });
      out.nonEditSlash = dispatchKey(canvasBox, { key: '/' });

      canvasBox.focus();
      out.nonEditCtrlK = dispatchKey(canvasBox, { key: 'k', ctrlKey: true });

      ctrl.dispose?.();
      window.__TEST_RESULT__ = out;
      window.__TEST_DONE__ = true;
    })();
  </script>
</body>
</html>`;

  const res = await runInChromium(html, {
    '/fsp.js': { body: fspSrc, contentType: 'application/javascript; charset=utf-8' }
  });
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r, 'Expected test results from Chromium');
  for (const key of ['ceH', 'ceSlash', 'ceBracketL', 'ceBracketR', 'ceCtrlK', 'nestedH', 'nestedSlash', 'textNodeH', 'roleTbH', 'roleCbH', 'roleCbBracketR', 'roleSbSlash', 'roleSbCtrlK', 'monacoCtrlK', 'monacoH', 'xtermSlash', 'shadowCeH', 'shadowCeSlash', 'imeH']) {
    assert.equal(r[key].defaultPrevented, false, `${key} should not call preventDefault()`);
    assert.equal(r[key].spotlight, false, `${key} should not toggle spotlight`);
    assert.equal(r[key].qFocused, false, `${key} should not steal focus to #fsp-q`);
  }

  assert.equal(r.nonEditBracketR.defaultPrevented, true, '] outside editable targets with armed req drawer should navigate to next request');
  assert.equal(r.nonEditBracketL.defaultPrevented, true, '[ outside editable targets with armed req drawer should navigate to previous request');
  assert.equal(r.nonEditH.defaultPrevented, true, `H outside editable targets should still trigger spotlight: ${JSON.stringify(r)}`);
  assert.equal(r.nonEditH.spotlight, true, 'H should turn spotlight ON');
  assert.equal(r.nonEditHToggleOff.spotlight, false, 'Second H should turn spotlight OFF');
  assert.equal(r.nonEditSlash.defaultPrevented, true, '/ outside editable targets should focus search');
  assert.equal(r.nonEditSlash.qFocused, true, '/ should focus #fsp-q');
  assert.equal(r.nonEditCtrlK.defaultPrevented, true, 'Ctrl+K outside editable targets should focus search');
  assert.equal(r.nonEditCtrlK.qFocused, true, 'Ctrl+K should focus #fsp-q');
});

test('Issue #482 (Bug 2): insights.unattributedAccount is localized across all 21 languages with zero Chinese fallback leakage', () => {
  const insightsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  assert.ok(!insightsSrc.includes("copy.unattributedAccount || '无法归属的历史'"), 'Must not fall back to hardcoded Simplified Chinese literal');

  // Verify built-in 3 languages via real getInsightsCopy exported on window / IIFE probe
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const exposedSrc = insightsSrc.replace(
    'function getInsightsCopy(lang) {',
    'globalThis.__TEST_GET_INSIGHTS_COPY__ = getInsightsCopy; function getInsightsCopy(lang) {'
  );
  const sandbox = {
    window: {},
    globalThis: {},
    document: { createElement: () => ({}), querySelector: () => null },
    console
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(`${i18nSrc}\n${exposedSrc}`, sandbox);
  assert.equal(typeof sandbox.__TEST_GET_INSIGHTS_COPY__, 'function');
  assert.equal(sandbox.__TEST_GET_INSIGHTS_COPY__('zh-CN').unattributedAccount, '无法归属的历史');
  assert.equal(sandbox.__TEST_GET_INSIGHTS_COPY__('zh-TW').unattributedAccount, '無法歸屬的歷史');
  assert.equal(sandbox.__TEST_GET_INSIGHTS_COPY__('en').unattributedAccount, 'Unattributed history');

  // Verify all 18 external locale JSON files have non-empty, non-Simplified-Chinese translations
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
  assert.equal(localeFiles.length, 18, 'Expected 18 external locale JSON files (21 total languages)');
  for (const file of localeFiles) {
    const json = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    const val = json['insights.unattributedAccount'];
    assert.equal(typeof val, 'string', `${file} must define insights.unattributedAccount`);
    assert.ok(val.trim().length > 0, `${file} insights.unattributedAccount must be non-empty`);
    assert.notEqual(val, '无法归属的历史', `${file} must not contain Simplified Chinese fallback`);
  }
});
