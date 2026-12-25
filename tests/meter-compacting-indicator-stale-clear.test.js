'use strict';

process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { buildRenderer } = require('../scripts/build-renderer');
const stepTranslator = require('../lib/meter-step-translator');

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

test('StepTranslator Long Thought Paragraph: >600-char and >2400-char paragraphs preserve original request keys in translations map', async () => {
  stepTranslator.clearWorkStepsTranslationCacheForTest();
  assert.ok(stepTranslator.MAX_SINGLE_TEXT_CHARS >= 2400);

  const para900 = `We need to verify src/renderer/work-steps-translator.js across Antigravity 2.43.1 sibling collapsible triggers. ${'Checking ancestor boundary flags and paragraph aggregation carefully without touching sibling formal responses. '.repeat(8)}Final sentence at char 900.`;
  assert.ok(para900.length > 850 && para900.length < 2400);

  const para2700 = `Deep reasoning summary for long architecture audit in lib/meter-step-translator.js. ${'Inspecting batch chunking, token anchors, and cache key normalization across multi-turn reasoning blocks. '.repeat(26)}Tail beyond 2400 limit.`;
  assert.ok(para2700.length > 2500);

  const res = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [para900, para2700], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async ({ channel, maskedTexts }) => {
        if (channel !== 'gtx') return { ok: false, error: 'gtx_only' };
        return {
          ok: true,
          translations: maskedTexts.map((m) => `已汉化长段落:${m}`)
        };
      }
    }
  );

  assert.equal(res.ok, true);
  assert.equal(typeof res.translations[para900], 'string');
  assert.ok(res.translations[para900].includes('src/renderer/work-steps-translator.js'));
  assert.ok(res.translations[para900].includes('Final sentence at char 900') === false || res.translations[para900].startsWith('已汉化长段落:'));
  assert.equal(typeof res.translations[para2700], 'string');
  assert.ok(res.translations[para2700].includes('lib/meter-step-translator.js'));

  const secondHit = await stepTranslator.translateWorkStepsBatchAsync(
    { texts: [para900, para2700], targetLang: 'zh-CN' },
    {
      disableDiskCache: true,
      transportFn: async () => {
        throw new Error('must_hit_l1_cache');
      }
    }
  );
  assert.equal(secondHit.ok, true);
  assert.equal(secondHit.source, 'cache');
  assert.equal(secondHit.translations[para900], res.translations[para900]);
  assert.equal(secondHit.translations[para2700], res.translations[para2700]);
  stepTranslator.clearWorkStepsTranslationCacheForTest();
});

test('Compacting Indicator Stale Clear E2E: clears immediately on post-compact new user message / PreInvocation / compacted banner without waiting for streaming, while preserving indicator during real active compaction', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compact-spin-clear-'));
  const bundleOut = path.join(tmpDir, 'meter-renderer.js');
  const prevOut = process.env.AG_RENDERER_OUT;
  process.env.AG_RENDERER_OUT = bundleOut;
  let bundleCode = '';
  try {
    buildRenderer({ targetFile: bundleOut });
    bundleCode = fs.readFileSync(bundleOut, 'utf8');
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
  }
  const coreCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const cid = 'c0abac70-1111-4222-8333-444455556666';

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8" /></head>
<body>
  <div id="app">
    <div data-testid="conversation-view" data-cascade-id="${cid}" id="conv-root">
      <div data-testid="user-message" id="u1">Please optimize the renderer pipeline</div>
      <div data-testid="planner-response-text" id="a1">Pipeline optimization complete.</div>
      <div data-testid="cascade-system-message-toolbar" id="tb1"><div class="tb-row"></div></div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'compact-stale-test' };
    window.__mockInProgressCp = 1;
    window.__mockLastCp = 0;
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.68', backendSource: 'electron-ipc' }),
      getSettings: async () => ({
        displayMode: 'compact',
        showTurnFooter: true,
        uiPreferences: { displayMode: 'compact', showTurnFooter: true, panelLanguage: 'zh-CN' }
      }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({
        ok: true,
        data: {
          found: true,
          conversation: '${cid}',
          route: '${cid}',
          cascadeId: '${cid}',
          title: 'Compact Stale Test',
          model: 'gemini-4-carbon-high',
          usedTokens: 140000,
          contextUsed: 140000,
          contextLimit: 200000,
          turns: 1,
          steps: 4,
          session: {
            lastCheckpointIndex: window.__mockLastCp,
            inProgressCheckpointIndex: window.__mockInProgressCp
          },
          requests: [
            {
              callId: 'call-1',
              turnIndex: 1,
              stepIndex: 2,
              timestamp: Date.now() - 20000,
              status: 'completed',
              model: 'gemini-4-carbon-high',
              inputTokens: 120000,
              cacheReadTokens: 100000,
              outputTokens: 1200,
              totalContextTokens: 120000
            }
          ]
        }
      }),
      getSessionTimeline: async () => ({
        ok: true,
        data: {
          conversation: '${cid}',
          turns: [
            {
              turnIndex: 1,
              turnKey: 'turn-1',
              preview: 'Please optimize the renderer pipeline',
              calls: [
                {
                  callId: 'call-1',
                  turnIndex: 1,
                  stepIndex: 2,
                  timestamp: Date.now() - 20000,
                  status: 'completed',
                  model: 'gemini-4-carbon-high',
                  inputTokens: 120000,
                  cacheReadTokens: 100000,
                  outputTokens: 1200,
                  totalContextTokens: 120000
                }
              ]
            }
          ]
        }
      }),
      getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
      getQuota: async () => ({ ok: true, snapshot: null })
    };
    history.replaceState(null, '', '/c/${cid}');
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreCode);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compact-spin-chrome-'));
  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/c/${cid}`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Chrome DevTools WS')), 15000);
      let stderrAcc = '';
      const onData = (chunk) => {
        stderrAcc += String(chunk || '');
        const m = stderrAcc.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited early with code ${code}`));
      });
    });

    const pageRes = await fetch(wsUrl.replace(/^ws:\/\/([^/]+)\/.*$/, 'http://$1/json/list'));
    const pages = await pageRes.json();
    const targetPage = pages.find((p) => p.type === 'page') || pages[0];
    cdp = new MiniCdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();

    for (let i = 0; i < 60; i++) {
      const bootOk = await cdp.evaluate('Boolean(window.__AGContextMeter && typeof window.__AGContextMeter.setSessionCallsForTest === "function")');
      if (bootOk) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    await cdp.evaluate(`(async () => {
      const m = window.__AGContextMeter;
      const cid = '${cid}';
      await m.scanForTest?.();
      const callObj = {
        callId: 'call-1',
        turnIndex: 1,
        stepIndex: 2,
        timestamp: Date.now() - 20000,
        status: 'completed',
        model: 'gemini-4-carbon-high',
        inputTokens: 120000,
        cacheReadTokens: 100000,
        outputTokens: 1200,
        totalContextTokens: 120000
      };
      m.setSessionCallsForTest?.([callObj], { route: cid, replace: true });
      m.setSessionTimelineForTest?.({
        conversation: cid,
        turns: [{ turnIndex: 1, turnKey: 'turn-1', preview: 'Please optimize the renderer pipeline', calls: [callObj] }]
      });
      m.renderTurnFooterStatsForTest?.();
    })()`);

    for (let i = 0; i < 30; i++) {
      const ready = await cdp.evaluate('Boolean(document.querySelector(".ag-cm-turn-footer"))');
      if (ready) break;
      await new Promise((r) => setTimeout(r, 60));
    }

    const activeState = await cdp.evaluate(`(() => {
      const m = window.__AGContextMeter;
      const conv = document.getElementById('conv-root');
      const compactCmdMsg = document.createElement('div');
      compactCmdMsg.setAttribute('data-testid', 'user-message');
      compactCmdMsg.id = 'u-compact-cmd';
      compactCmdMsg.textContent = '/compact';
      conv.appendChild(compactCmdMsg);

      const liveChip = document.createElement('div');
      liveChip.id = 'host-compacting-chip';
      liveChip.textContent = '正在压缩上下文...';
      conv.appendChild(liveChip);

      m.beginCompactingTransitionForTest?.();
      m.checkHostDomCompactionSignalsForTest?.({ force: true });
      m.renderTurnFooterStatsForTest?.();
      const spin = document.querySelector('[data-testid="ag-turn-compacting-indicator"]');
      return {
        hasFooter: Boolean(document.querySelector('.ag-cm-turn-footer')),
        hasSpin: Boolean(spin),
        spinText: spin ? spin.textContent : ''
      };
    })()`);

    assert.equal(activeState.hasSpin, true, '压缩真正进行中时必须显示旋转圈且绝不因 /compact 命令气泡本身误消');
    assert.equal(activeState.spinText.includes('自动'), false, '手动 /compact 不应误标为自动压缩');

    const clearedOnPreInvocation = await cdp.evaluate(`(async () => {
      const m = window.__AGContextMeter;
      const conv = document.getElementById('conv-root');
      document.getElementById('host-compacting-chip')?.remove();
      window.__mockInProgressCp = -1;
      await m.scanForTest?.();

      const nextUserMsg = document.createElement('div');
      nextUserMsg.setAttribute('data-testid', 'user-message');
      nextUserMsg.textContent = '继续排查下一个模块';
      conv.appendChild(nextUserMsg);

      const preHookRow = document.createElement('div');
      preHookRow.textContent = 'Hook Json PreInvocation > 正在处理';
      conv.appendChild(preHookRow);

      m.checkHostDomCompactionSignalsForTest?.({ force: true });
      m.renderTurnFooterStatsForTest?.();
      const spinAfter = document.querySelector('[data-testid="ag-turn-compacting-indicator"]');
      const snap = m.buildCompactionProgressSnapshotForTest?.() || null;
      return {
        hasSpinAfter: Boolean(spinAfter),
        phaseAfter: snap ? snap.phase : null,
        activeAfter: snap ? snap.active : null
      };
    })()`);

    assert.equal(clearedOnPreInvocation.hasSpinAfter, false, '/compact 完成后发新消息进入 PreInvocation 时无需等待新 checkpoint 或模型 streaming 必须立即清除旋转圈');
    assert.equal(clearedOnPreInvocation.activeAfter, false);
    assert.equal(clearedOnPreInvocation.phaseAfter, 'completed');
  } finally {
    if (cdp) {
      try { await cdp.send('Browser.close'); } catch { }
      cdp.close();
    }
    if (proc.exitCode === null) {
      await new Promise((resolve) => {
        const tmr = setTimeout(() => {
          try { proc.kill(); } catch { }
          resolve();
        }, 1200);
        proc.once('exit', () => {
          clearTimeout(tmr);
          resolve();
        });
      });
    }
    srv.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }); } catch { }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 }); } catch { }
  }
});
