'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13-pro2-chrome-'));
  let cdpProc = null;
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ];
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
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
      return r?.result?.value;
    };
    try {
      await cdpCall('Runtime.enable');
      for (let i = 0; i < 80; i++) {
        const ready = await evalVal('Boolean(window.__TEST_DONE__)');
        if (ready) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const err = await evalVal('window.__TEST_ERROR__ || null');
      if (err) throw new Error(String(err));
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

test('Static sync parity between proto-pack-a/b/c/d.js and full-session-panel.js embedded copy', () => {
  const packA = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-a.js'), 'utf8');
  const packB = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-b.js'), 'utf8');
  const packC = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-c.js'), 'utf8');
  const packD = fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-d.js'), 'utf8');
  const fsp = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
  const embedded = fsp.slice(fsp.indexOf('// === BEGIN FSP_PROTO_JS ==='));

  for (const [label, src, markers] of [
    ['proto-pack-a', packA, ['const onKeyDown02 = (e) =>', 'aria-selected="${st.seg === r.id ? \'true\' : \'false\'}"', 'aria-selected="${st.round === r.pi ? \'true\' : \'false\'}"']],
    ['proto-pack-b', packB, ['function notifySel04()', 'data-c04-inspector="1"', 'const hasInspector = Boolean(focusSeg().s);', 'const nextPin = inst.pin === m.ev.id ? null : m.ev.id;']],
    ['proto-pack-c', packC, ['const gRow = e.target.closest(\'tr[data-gstep]\');', 'if (b.drillType === \'leaf\')', 'if (state.selFile === hit.basename && state.pvOpen)', 'const sameDir = state.fset && state.fset.size === g.fileNames.length', 'if (state.selectedCmdId === id)', 'if (!inDrawer && state.node === nextNode)', 'aria-expanded="${rangeOpen ? \'true\' : \'false\'}"']],
    ['proto-pack-d', packD, ['if (st.filter.agent === name) {']]
  ]) {
    for (const marker of markers) {
      assert.ok(src.includes(marker), `${label} must include ${marker}`);
      assert.ok(embedded.includes(marker), `full-session-panel.js embedded copy must mirror ${marker}`);
    }
  }
  assert.ok(!packC.includes('data-a="open-range"${rangeOpen ? \' disabled\' : \'\'}'), 'proto-pack-c must not self-lock open-range with disabled');
  assert.ok(!embedded.includes('data-a="open-range"${rangeOpen ? \' disabled\' : \'\'}'), 'embedded copy must not self-lock open-range with disabled');
  assert.ok(fsp.includes("localStorage.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false'"), 'host applyAction must honor ag_second_click_toggle_dismiss_enabled');
});

test('Full Panel 12-card standalone packs and host drawer second-click toggle dismiss & keyboard a11y', async (t) => {
  const routes = {
    '/pack-a.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-a.js'), 'utf8') },
    '/pack-b.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-b.js'), 'utf8') },
    '/pack-c.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-c.js'), 'utf8') },
    '/pack-d.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/fsp-proto/proto-pack-d.js'), 'utf8') },
    '/fsp.js': { body: fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8') }
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Full Panel Toggle and A11y Test</title></head>
<body>
  <div id="c01" style="width:1100px;height:520px"></div>
  <div id="c02" style="width:1100px;height:520px"></div>
  <div id="c03" style="width:1100px;height:520px"></div>
  <div id="c04" style="width:1100px;height:520px"></div>
  <div id="c05" style="width:1100px;height:520px"></div>
  <div id="c06" style="width:1100px;height:520px"></div>
  <div id="c07" style="width:1100px;height:520px"></div>
  <div id="c08" style="width:1100px;height:520px"></div>
  <div id="c09" style="width:1100px;height:520px"></div>
  <div id="c10" style="width:1100px;height:520px"></div>
  <div id="c11" style="width:1100px;height:520px"></div>
  <div id="c12" style="width:1100px;height:520px"></div>
  <div id="host-mount"></div>
  <script src="/pack-a.js"></script>
  <script src="/pack-b.js"></script>
  <script src="/pack-c.js"></script>
  <script src="/pack-d.js"></script>
  <script src="/fsp.js"></script>
  <script>
    (function () {
      try {
        const now = Date.now();
        const out = {};

        function fireKey(el, key) {
          const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true });
          el.dispatchEvent(ev);
          return ev;
        }

        const sampleLive = {
          nowMs: now,
          contextLimit: 200000,
          contextUsed: 84000,
          compactThreshold: 194000,
          refreshSeq: 7,
          latencyMs: 8.4,
          frameMs: 6.2,
          requests: [
            { n: 1, reqNum: 1, stepIndex: 1, t: 1, timestamp: now - 30000, model: 'gemini-3-pro', agent: 'main', totalTokens: 28000, tot: 28000, contextTokens: 28000, freshInputTokens: 12000, fresh: 12000, cacheReadTokens: 14000, cache: 14000, cacheWriteTokens: 1200, outputTokens: 800, out: 800, thinkingTokens: 400, ttftSec: 1.2, modelDurationSec: 3.1, toolDurationSec: 0.8, totalDurationSec: 3.9, tps: 112, cost: 0.04, saved: 0.02, cacheHitPct: 82 },
            { n: 2, reqNum: 2, stepIndex: 2, t: 2, timestamp: now - 20000, model: 'gemini-3-pro', agent: 'research', totalTokens: 52000, tot: 52000, contextTokens: 52000, freshInputTokens: 22000, fresh: 22000, cacheReadTokens: 26000, cache: 26000, cacheWriteTokens: 2200, outputTokens: 1800, out: 1800, thinkingTokens: 900, ttftSec: 6.8, modelDurationSec: 9.2, toolDurationSec: 1.5, totalDurationSec: 10.7, tps: 94, cost: 0.08, saved: 0.05, cacheHitPct: 78, cacheBreak: true },
            { n: 3, reqNum: 3, stepIndex: 3, t: 3, timestamp: now - 10000, model: 'gemini-3-flash', agent: 'main', totalTokens: 84000, tot: 84000, contextTokens: 84000, freshInputTokens: 32000, fresh: 32000, cacheReadTokens: 48000, cache: 48000, cacheWriteTokens: 2400, outputTokens: 1600, out: 1600, thinkingTokens: 700, ttftSec: 1.6, modelDurationSec: 4.0, toolDurationSec: 1.1, totalDurationSec: 5.1, tps: 128, cost: 0.05, saved: 0.09, cacheHitPct: 88 }
          ],
          steps: [
            { s: 1, stepIndex: 1, reqNum: 1, opName: 'read_file', tool: 'read_file', label: 'src/app.js', durationMs: 420, startMs: 0, tokens: 3200, layer: 5, kind: 'exec', group: 1 },
            { s: 2, stepIndex: 2, reqNum: 2, opName: 'run_command', tool: 'run_command', label: 'npm test', durationMs: 2800, startMs: 600, tokens: 4800, layer: 4, kind: 'ttft', group: 2 },
            { s: 3, stepIndex: 3, reqNum: 3, opName: 'edit_file', tool: 'edit_file', label: 'src/view.js', durationMs: 740, startMs: 3600, tokens: 2100, layer: 5, kind: 'exec', group: 3 }
          ],
          asc: [
            { stepIndex: 1, reqNum: 1, contextTokens: 28000, timestamp: now - 30000 },
            { stepIndex: 2, reqNum: 2, contextTokens: 52000, timestamp: now - 20000 },
            { stepIndex: 3, reqNum: 3, contextTokens: 84000, timestamp: now - 10000 }
          ],
          events: [
            { id: 101, stepIndex: 2, reqNum: 2, type: 'cache_break', summary: 'Cache prefix invalidated', deltaTokens: 18000, timestamp: now - 20000 },
            { id: 102, stepIndex: 3, reqNum: 3, type: 'compaction', summary: 'Context compacted', tokensSaved: 24000, deltaTokens: -24000, timestamp: now - 10000 }
          ],
          contextStructure: {
            usedTokens: 84000,
            limitTokens: 200000,
            items: [
              { key: 'system', name: 'System Prompt', tokens: 12000, resident: true },
              { key: 'rules', name: 'Rules', tokens: 10000, resident: true },
              { key: 'tools', name: 'Tool Schemas', tokens: 14000, resident: true },
              { key: 'skills', name: 'Skills', tokens: 8000, resident: true },
              { key: 'dialogue', name: 'Dialogue', tokens: 22000, resident: false },
              { key: 'toolResults', name: 'Tool Output', tokens: 10000, resident: false },
              { key: 'files', name: 'Files', tokens: 5000, resident: false },
              { key: 'thinking', name: 'Thinking', tokens: 3000, resident: false }
            ],
            injectedItems: [
              { itemId: 'rule_alpha', scope: 'workspace', category: 'rules', name: 'AGENTS.md', stepIndex: 0, tokens: 4200, previewText: 'Rule line 1\\nRule line 2' }
            ],
            growthTop: [
              { stepIndex: 1, reqNum: 1, opName: 'read_file', label: 'src/app.js', category: 'toolResults', addedTokens: 4200 },
              { stepIndex: 2, reqNum: 2, opName: 'run_command', label: 'npm test', category: 'dialogue', addedTokens: 6400 }
            ],
            growthSources: [
              { stepIndex: 1, reqNum: 1, opName: 'read_file', label: 'src/app.js', category: 'toolResults', addedTokens: 4200 },
              { stepIndex: 2, reqNum: 2, opName: 'run_command', label: 'npm test', category: 'dialogue', addedTokens: 6400 }
            ]
          },
          files: [
            { path: 'src/app.js', basename: 'app.js', writeCount: 2, readCount: 3, searchCount: 1, addedLines: 45, removedLines: 12, testStatus: 'tested_pass' },
            { path: 'src/view.js', basename: 'view.js', writeCount: 1, readCount: 2, searchCount: 0, addedLines: 18, removedLines: 4, testStatus: 'untested' },
            { path: 'lib/core.js', basename: 'core.js', writeCount: 0, readCount: 4, searchCount: 2, addedLines: 0, removedLines: 0, testStatus: 'readonly' }
          ],
          readSearchLogs: [
            { stepIndex: 1, reqNum: 1, kind: 'read', basename: 'app.js', target: 'src/app.js', shortRange: 'L1-L80', tokens: 1200 }
          ],
          commands: [
            { id: 'cmd_1', stepIndex: 1, reqNum: 1, program: 'node', command: 'node --test a.test.js', status: 'completed', exitCode: 0, durationSec: 1.2, outputPreview: 'ok 1' },
            { id: 'cmd_2', stepIndex: 2, reqNum: 2, program: 'npm', command: 'npm test', status: 'failed', exitCode: 1, durationSec: 3.4, outputPreview: 'AssertionError: failed' }
          ],
          agents: [
            { name: 'main', label: 'Main', role: 'Coordinator', roleType: 'coordinator', model: 'gemini-3-pro', reqCount: 2, totalTokens: 56000, freshInputTokens: 20000, cacheReadTokens: 32000, outputTokens: 4000, tokPerSec: 120, durationSec: 14, toolCalls: 4, botState: 'working', span: [-60, -2] },
            { name: 'research', label: 'Research', role: 'Worker', roleType: 'worker', model: 'gemini-3-flash', reqCount: 1, totalTokens: 28000, freshInputTokens: 10000, cacheReadTokens: 16000, outputTokens: 2000, tokPerSec: 105, durationSec: 8, toolCalls: 2, botState: 'done', span: [-45, -18] }
          ],
          attachments: [
            { name: 'spec.md', icon: 'code', unreadable: false, tokens: 1200, reqNum: 2 }
          ],
          fieldCoverage: [
            { fieldName: 'usage.input_tokens', coveredCount: 3, totalCount: 3, coveragePct: 100, precision: 'exact' }
          ],
          flowSamples: [
            { t: -40, latencyMs: 6.2, frameMs: 5.1, reqNum: 1 },
            { t: -20, latencyMs: 19.4, frameMs: 7.4, reqNum: 2 },
            { t: -5, latencyMs: 8.1, frameMs: 5.8, reqNum: 3 }
          ],
          prompts: [{ id: 'P1', text: 'Inspect panel' }]
        };

        const c04FilterEvents = [];
        const c04El = document.getElementById('c04');
        const h04 = window.__AGProtoPackB.mountCard04(c04El, sampleLive, {
          width: 1100, height: 520, tier: 'FS', hostManaged: true,
          onFilterChange: (p) => c04FilterEvents.push(p)
        });
        out.c04InitialHasInspector = Boolean(c04El.querySelector('[data-c04-inspector]'));
        out.c04InitialSplit = Boolean(c04El.querySelector('.ldg.fsp-split2'));
        const c04FirstRow = c04El.querySelector('tr.r[data-sid]');
        c04FirstRow.click();
        out.c04AfterClick1Inspector = Boolean(c04El.querySelector('[data-c04-inspector]'));
        out.c04AfterClick1Split = Boolean(c04El.querySelector('.ldg.fsp-split2'));
        const c04FirstRowAgain = c04El.querySelector('tr.r[data-sid]');
        c04FirstRowAgain.click();
        out.c04AfterClick2Inspector = Boolean(c04El.querySelector('[data-c04-inspector]'));
        out.c04AfterClick2Split = Boolean(c04El.querySelector('.ldg.fsp-split2'));
        out.c04SelNullEmitted = c04FilterEvents.some((p) => p && p.sel === null);
        const c04Cv = c04El.querySelector('canvas[data-fsp-v="trace"]');
        fireKey(c04Cv, 'Enter');
        out.c04CanvasEnterOpen = Boolean(c04El.querySelector('[data-c04-inspector]'));
        const c04Cv2 = c04El.querySelector('canvas[data-fsp-v="trace"]');
        fireKey(c04Cv2, ' ');
        out.c04CanvasSpaceClose = !c04El.querySelector('[data-c04-inspector]');
        h04.destroy();

        const c08El = document.getElementById('c08');
        const h08 = window.__AGProtoPackB.mountCard08(c08El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const c08Row = c08El.querySelector('tr[data-id]');
        c08Row.click();
        out.c08Click1Pin = h08.getState().pin;
        out.c08Click1Aria = c08Row.getAttribute('aria-selected');
        out.c08Click1ClassOn = c08Row.classList.contains('on');
        c08Row.click();
        out.c08Click2Pin = h08.getState().pin;
        out.c08Click2Aria = c08Row.getAttribute('aria-selected');
        out.c08Click2ClassOn = c08Row.classList.contains('on');
        out.c08Click2TipHidden = Boolean(c08El.querySelector('.tip')?.hidden);
        fireKey(c08Row, 'Enter');
        out.c08KeyEnterPin = h08.getState().pin;
        fireKey(c08Row, ' ');
        out.c08KeySpacePin = h08.getState().pin;
        h08.destroy();

        const c07El = document.getElementById('c07');
        const h07 = window.__AGProtoPackC.mountCard07(c07El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const c07GRow = c07El.querySelector('tr[data-gstep]');
        c07GRow.click();
        out.c07GRowClick1 = h07.getState().selRow;
        out.c07GRowAria1 = c07El.querySelector('tr[data-gstep]').getAttribute('aria-selected');
        c07El.querySelector('tr[data-gstep]').click();
        out.c07GRowClick2 = h07.getState().selRow;
        out.c07GRowAria2 = c07El.querySelector('tr[data-gstep]').getAttribute('aria-selected');
        const c07InjRow = c07El.querySelector('tr[data-inj]');
        fireKey(c07InjRow, 'Enter');
        out.c07InjKeyOpen = Boolean(h07.getState().pv);
        out.c07InjAriaExp1 = c07El.querySelector('tr[data-inj]').getAttribute('aria-expanded');
        fireKey(c07El.querySelector('tr[data-inj]'), 'Escape');
        out.c07InjEscClose = h07.getState().pv === null;
        const firstUid = Object.keys(sampleLive.contextStructure.items).length ? 'cat_dialogue' : '';
        void firstUid;
        h07.drillTo([{ level: 'group', key: 'dyn' }, { level: 'cat', key: 'dialogue' }]);
        const tmCv = c07El.querySelector('canvas[data-fsp-v="memmap"]');
        const itemRect = tmCv && tmCv._geo && tmCv._geo.rects.find((r) => r.drillType === 'item');
        if (itemRect) {
          h07.drillTo([{ level: 'group', key: 'dyn' }, { level: 'cat', key: 'dialogue' }, { level: 'item', uid: itemRect.uid }]);
          out.c07LeafDepthBefore = h07.getState().tmPath.length;
          const tmCvLeaf = c07El.querySelector('canvas[data-fsp-v="memmap"]');
          const leafRect = tmCvLeaf && tmCvLeaf._geo && tmCvLeaf._geo.rects[0];
          const br = tmCvLeaf.getBoundingClientRect();
          if (leafRect) {
            tmCvLeaf.dispatchEvent(new MouseEvent('click', {
              bubbles: true,
              clientX: br.left + (leafRect.x + leafRect.w / 2) * (br.width / Math.max(1, tmCvLeaf._geo.W)),
              clientY: br.top + (leafRect.y + leafRect.h / 2) * (br.height / Math.max(1, tmCvLeaf._geo.H))
            }));
          }
          out.c07LeafDepthAfter = h07.getState().tmPath.length;
        }
        h07.destroy();

        const c09El = document.getElementById('c09');
        const h09 = window.__AGProtoPackC.mountCard09(c09El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const dirBtn = c09El.querySelector('button[data-tree-dir]');
        dirBtn.click();
        out.c09DirClick1 = h09.getState().fset;
        c09El.querySelector('button[data-tree-dir]').click();
        out.c09DirClick2 = h09.getState().fset;
        h09.setView('bars');
        c09El.querySelector('button[data-fdim="write"]').click();
        out.c09DimClick1 = h09.getState().barDim;
        c09El.querySelector('button[data-fdim="write"]').click();
        out.c09DimClick2 = h09.getState().barDim;
        h09.setView('treemap');
        const fCv = c09El.querySelector('canvas[data-fsp-v="fmatrix"]');
        const tile = fCv && fCv._geo && fCv._geo.tiles && fCv._geo.tiles[0];
        if (tile) {
          const br = fCv.getBoundingClientRect();
          const cx = br.left + (tile.x + tile.w / 2) * (br.width / Math.max(1, fCv._geo.W || br.width));
          const cy = br.top + (tile.y + tile.h / 2) * (br.height / Math.max(1, fCv._geo.H || br.height));
          fCv.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
          out.c09CanvasClick1Pv = h09.getState().pvOpen;
          const fCv2 = c09El.querySelector('canvas[data-fsp-v="fmatrix"]');
          const br2 = fCv2.getBoundingClientRect();
          const tile2 = fCv2._geo && fCv2._geo.tiles && fCv2._geo.tiles.find((x) => x.basename === tile.basename) || tile;
          const cx2 = br2.left + (tile2.x + tile2.w / 2) * (br2.width / Math.max(1, fCv2._geo.W || br2.width));
          const cy2 = br2.top + (tile2.y + tile2.h / 2) * (br2.height / Math.max(1, fCv2._geo.H || br2.height));
          fCv2.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx2, clientY: cy2 }));
          out.c09CanvasClick2Pv = h09.getState().pvOpen;
          out.c09CanvasClick2Sel = h09.getState().selFile;
        }
        const fRow09 = c09El.querySelector('tr[data-file]');
        fireKey(fRow09, 'Enter');
        out.c09KeyEnterPv = h09.getState().pvOpen;
        fireKey(c09El.querySelector('tr[data-file]'), 'Enter');
        out.c09KeyEnter2Pv = h09.getState().pvOpen;
        h09.destroy();

        const c10El = document.getElementById('c10');
        const h10 = window.__AGProtoPackC.mountCard10(c10El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const failRow = c10El.querySelector('tr[data-act="fail-step"]');
        failRow.click();
        out.c10FailClick1Id = h10.getState().selectedCmdId;
        out.c10FailClick1Step = h10.getState().filter.step;
        out.c10FailClick1Pv = Boolean(c10El.querySelector('.cmd-pv'));
        c10El.querySelector('tr[data-act="fail-step"]').click();
        out.c10FailClick2Id = h10.getState().selectedCmdId;
        out.c10FailClick2Step = h10.getState().filter.step;
        out.c10FailClick2Pv = Boolean(c10El.querySelector('.cmd-pv'));
        fireKey(c10El.querySelector('tr[data-act="cmd"]'), 'Enter');
        out.c10KeyOpen = Boolean(c10El.querySelector('.cmd-pv'));
        fireKey(c10El.querySelector('tr[data-act="cmd"]'), 'Escape');
        out.c10KeyEscClose = !c10El.querySelector('.cmd-pv');
        h10.destroy();

        const c12El = document.getElementById('c12');
        const h12 = window.__AGProtoPackC.mountCard12(c12El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const c12Trig = c12El.querySelector('button[data-fsp-f="flag:cache_break"]');
        c12Trig.click();
        out.c12Click1Node = h12.getState().node;
        out.c12Click1DrawerOpen = Boolean(c12El.querySelector('#fsp-drawer.fsp-on'));
        c12El.querySelector('button[data-fsp-f="flag:cache_break"]').click();
        out.c12Click2Node = h12.getState().node;
        out.c12Click2DrawerOpen = Boolean(c12El.querySelector('#fsp-drawer.fsp-on'));
        h12.selectRange(-45, -10);
        const openRangeBtn1 = c12El.querySelector('.range-bar-open[data-a="open-range"]');
        out.c12RangeBtnDisabled = Boolean(openRangeBtn1 && openRangeBtn1.disabled);
        out.c12RangeBtnExpanded1 = openRangeBtn1 && openRangeBtn1.getAttribute('aria-expanded');
        openRangeBtn1.click();
        out.c12RangeToggleOffNode = h12.getState().node;
        out.c12RangeBtnExpanded2 = c12El.querySelector('.range-bar-open[data-a="open-range"]')?.getAttribute('aria-expanded');
        c12El.querySelector('.range-bar-open[data-a="open-range"]').click();
        out.c12RangeToggleOnNode = h12.getState().node;
        h12.destroy();

        const c11El = document.getElementById('c11');
        const h11 = window.__AGProtoPackD.mountCard11(c11El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        h11.setFilter({ agent: 'research', trange: [-50, -10] });
        c11El.querySelector('[data-ag="research"]').click();
        out.c11AgentClearedWithTrange = h11.getState().filter.agent === null;
        out.c11TrangePreserved = Array.isArray(h11.getState().filter.trange) && h11.getState().filter.trange.length === 2;
        h11.setView('lanes');
        const laneRow = c11El.querySelector('.lane-row[data-ag]');
        out.c11LaneHasAriaPressed = laneRow ? laneRow.hasAttribute('aria-pressed') : false;
        h11.destroy();

        const c01El = document.getElementById('c01');
        const h01 = window.__AGProtoPackA.mountCard01(c01El, sampleLive, { width: 1100, height: 520, forceTier: 'FS' });
        const segRow01 = c01El.querySelector('tr[data-seg]');
        fireKey(segRow01, 'Enter');
        out.c01KeySegOn = Boolean(h01.getState().seg);
        fireKey(c01El.querySelector('tr[data-seg]'), 'Escape');
        out.c01KeyEscOff = h01.getState().seg === null;
        h01.destroy();

        const c02El = document.getElementById('c02');
        const h02 = window.__AGProtoPackA.mountCard02(c02El, sampleLive, { width: 1100, height: 520, forceTier: 'FS' });
        const row02 = c02El.querySelector('tr.r[data-n]');
        fireKey(row02, 'Enter');
        out.c02KeySelOn = h02.getState().sel !== null;
        fireKey(c02El.querySelector('tr.r[data-n]'), 'Enter');
        out.c02KeySelOff = h02.getState().sel === null;
        h02.destroy();

        const c03El = document.getElementById('c03');
        const h03 = window.__AGProtoPackA.mountCard03(c03El, sampleLive, { width: 1100, height: 520, forceTier: 'FS' });
        const row03 = c03El.querySelector('tr.r[data-n]');
        fireKey(row03, 'Enter');
        out.c03KeySelOn = h03.getState().sel !== null;
        fireKey(c03El.querySelector('tr.r[data-n]'), 'Enter');
        out.c03KeySelOff = h03.getState().sel === null;
        h03.destroy();

        const c05El = document.getElementById('c05');
        const h05 = window.__AGProtoPackB.mountCard05(c05El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const row05 = c05El.querySelector('tr[data-f^="tok:"]');
        fireKey(row05, 'Enter');
        out.c05KeyTokAria1 = c05El.querySelector('tr[data-f^="tok:"]')?.getAttribute('aria-selected');
        fireKey(c05El.querySelector('tr[data-f^="tok:"]'), 'Escape');
        out.c05KeyEscAria = c05El.querySelector('tr[data-f^="tok:"]')?.getAttribute('aria-selected');
        h05.destroy();

        const c06El = document.getElementById('c06');
        const h06 = window.__AGProtoPackB.mountCard06(c06El, sampleLive, { width: 1100, height: 520, tier: 'FS' });
        const row06 = c06El.querySelector('tr[data-req]');
        fireKey(row06, 'Enter');
        out.c06KeyReqAria1 = c06El.querySelector('tr[data-req]')?.getAttribute('aria-selected');
        fireKey(c06El.querySelector('tr[data-req]'), 'Enter');
        out.c06KeyReqAria2 = c06El.querySelector('tr[data-req]')?.getAttribute('aria-selected');
        h06.destroy();

        const hostEl = document.getElementById('host-mount');
        const shadow = hostEl.attachShadow({ mode: 'open' });
        shadow.innerHTML = \`
          <div id="panel">
            <div id="pane-ctx-session">
              <div id="fsp-root" class="fsp-root">
                <div id="fsp-pbar"></div>
                <input id="fsp-q" type="text" />
                <div id="fsp-qpop"></div>
                <div id="fsp-grid">
                  <div id="host-tab-node" data-fsp-f="req:2" tabindex="0">Req 2 Div</div>
                  <button id="host-native-btn" type="button" data-fsp-f="req:1" tabindex="0">Req 1 Btn</button>
                  <div id="host-win-node" data-fsp-f="trange:-40,-10" tabindex="0">TRange</div>
                </div>
                <div id="fsp-drawer"></div>
              </div>
            </div>
          </div>
        \`;
        localStorage.removeItem('ag_second_click_toggle_dismiss_enabled');
        const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
          getShadowRoot: () => shadow,
          getPanelEl: () => shadow.getElementById('panel'),
          getLang: () => 'en',
          isLightTheme: () => false,
          getCore: () => ({ buildFullSessionLedger: () => sampleLive })
        });
        ctrl.mount();
        const fspDrawer = shadow.getElementById('fsp-drawer');
        const hostDiv = shadow.getElementById('host-tab-node');
        fireKey(hostDiv, 'Enter');
        out.hostKeyDivOpen = fspDrawer.classList.contains('fsp-on');
        fireKey(hostDiv, 'Enter');
        out.hostKeyDivClose = !fspDrawer.classList.contains('fsp-on');

        const hostNativeBtn = shadow.getElementById('host-native-btn');
        const nativeKeyEv = fireKey(hostNativeBtn, 'Enter');
        out.hostNativeBtnKeyNotIntercepted = !nativeKeyEv.defaultPrevented;
        hostNativeBtn.click();
        out.hostNativeBtnClickOpen = fspDrawer.classList.contains('fsp-on');
        hostNativeBtn.click();
        out.hostNativeBtnClickClose = !fspDrawer.classList.contains('fsp-on');

        ctrl.applyAction('trange:-40,-10', { openDrawer: true });
        out.hostWinClick1Open = fspDrawer.classList.contains('fsp-on');
        ctrl.applyAction('trange:-40,-10', { openDrawer: true });
        out.hostWinClick2Close = !fspDrawer.classList.contains('fsp-on');

        localStorage.setItem('ag_second_click_toggle_dismiss_enabled', 'false');
        hostNativeBtn.click();
        out.hostOptOutClick1Open = fspDrawer.classList.contains('fsp-on');
        hostNativeBtn.click();
        out.hostOptOutClick2StillOpen = fspDrawer.classList.contains('fsp-on');
        localStorage.removeItem('ag_second_click_toggle_dismiss_enabled');
        ctrl.dispose();

        window.__TEST_RESULT__ = out;
        window.__TEST_DONE__ = true;
      } catch (err) {
        window.__TEST_ERROR__ = (err && err.stack) || String(err);
        window.__TEST_DONE__ = true;
      }
    })();
  </script>
</body>
</html>`;

  const res = await runInChromium(html, routes);
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r, 'Expected Chromium test output');

  assert.equal(r.c04InitialHasInspector, false, 'c04 must not force-render inspector pane when sel is null');
  assert.equal(r.c04InitialSplit, false, 'c04 must render single-column full width when no segment is selected');
  assert.equal(r.c04AfterClick1Inspector, true, 'c04 first row click must open inspector pane');
  assert.equal(r.c04AfterClick1Split, true, 'c04 first row click must switch to split layout');
  assert.equal(r.c04AfterClick2Inspector, false, 'c04 second click on same row must collapse inspector pane');
  assert.equal(r.c04AfterClick2Split, false, 'c04 second click must restore single-column full width');
  assert.equal(r.c04SelNullEmitted, true, 'c04 hostManaged second click must emit { sel: null }');
  assert.equal(r.c04CanvasEnterOpen, true, 'c04 trace canvas Enter must open inspector');
  assert.equal(r.c04CanvasSpaceClose, true, 'c04 trace canvas Space must toggle inspector closed');

  assert.ok(r.c08Click1Pin != null, 'c08 first row click must pin event');
  assert.equal(r.c08Click1Aria, 'true', 'c08 pinned row must set aria-selected=true');
  assert.equal(r.c08Click1ClassOn, true, 'c08 pinned row must have .on');
  assert.equal(r.c08Click2Pin, null, 'c08 second click on same row must clear pin');
  assert.equal(r.c08Click2Aria, 'false', 'c08 unpinned row must set aria-selected=false');
  assert.equal(r.c08Click2ClassOn, false, 'c08 unpinned row must remove .on');
  assert.equal(r.c08Click2TipHidden, true, 'c08 unpin must hide .tip');
  assert.ok(r.c08KeyEnterPin != null, 'c08 row Enter must pin event');
  assert.equal(r.c08KeySpacePin, null, 'c08 row Space must unpin event');

  assert.ok(r.c07GRowClick1 && r.c07GRowClick1.t === 'g', 'c07 growth row click 1 must select row');
  assert.equal(r.c07GRowAria1, 'true');
  assert.equal(r.c07GRowClick2, null, 'c07 growth row click 2 must toggle off selRow');
  assert.equal(r.c07GRowAria2, 'false');
  assert.equal(r.c07InjKeyOpen, true, 'c07 injected row Enter must expand preview');
  assert.equal(r.c07InjAriaExp1, 'true');
  assert.equal(r.c07InjEscClose, true, 'c07 Escape must collapse preview');
  if (r.c07LeafDepthBefore != null) {
    assert.equal(r.c07LeafDepthAfter, r.c07LeafDepthBefore - 1, 'c07 clicking treemap leaf at item depth must pop one level');
  }

  assert.ok(Array.isArray(r.c09DirClick1) && r.c09DirClick1.length > 0, 'c09 dir click 1 must filter directory');
  assert.equal(r.c09DirClick2, null, 'c09 dir click 2 must clear directory filter');
  assert.equal(r.c09DimClick1, 'write', 'c09 fdim click 1 must set dimension');
  assert.equal(r.c09DimClick2, 'all', 'c09 fdim click 2 must return to all');
  assert.equal(r.c09KeyEnterPv, true, 'c09 row Enter must open code preview');
  assert.equal(r.c09KeyEnter2Pv, false, 'c09 row second Enter must close code preview');
  if (r.c09CanvasClick1Pv !== undefined) {
    assert.equal(r.c09CanvasClick1Pv, true, 'c09 fmatrix canvas first click must open .pv-bar');
    assert.equal(r.c09CanvasClick2Pv, false, 'c09 fmatrix canvas second click on same file must close .pv-bar');
    assert.equal(r.c09CanvasClick2Sel, null, 'c09 fmatrix canvas second click must clear selFile');
  }

  assert.equal(r.c10FailClick1Id, 'cmd_2', 'c10 fail-step click 1 must select command');
  assert.equal(r.c10FailClick1Step, 2, 'c10 fail-step click 1 must filter step');
  assert.equal(r.c10FailClick1Pv, true, 'c10 fail-step click 1 must open .cmd-pv');
  assert.equal(r.c10FailClick2Id, null, 'c10 fail-step click 2 must clear selectedCmdId');
  assert.equal(r.c10FailClick2Step, null, 'c10 fail-step click 2 must clear filter.step');
  assert.equal(r.c10FailClick2Pv, false, 'c10 fail-step click 2 must close .cmd-pv');
  assert.equal(r.c10KeyOpen, true, 'c10 row Enter must open preview');
  assert.equal(r.c10KeyEscClose, true, 'c10 Escape must close preview');

  assert.equal(r.c12Click1Node, 'flag:cache_break');
  assert.equal(r.c12Click1DrawerOpen, true);
  assert.equal(r.c12Click2Node, null, 'c12 non-drawer second click must clear state.node');
  assert.equal(r.c12Click2DrawerOpen, false, 'c12 non-drawer second click must close #fsp-drawer');
  assert.equal(r.c12RangeBtnDisabled, false, 'c12 open-range button must not be self-locked disabled');
  assert.equal(r.c12RangeBtnExpanded1, 'true');
  assert.equal(r.c12RangeToggleOffNode, null, 'c12 open-range second click must close drawer');
  assert.equal(r.c12RangeBtnExpanded2, 'false');
  assert.equal(r.c12RangeToggleOnNode, 'trange:selection', 'c12 open-range third click must reopen drawer');

  assert.equal(r.c11AgentClearedWithTrange, true, 'c11 toggleAgentFilter must clear active agent even when trange is active');
  assert.equal(r.c11TrangePreserved, true, 'c11 toggleAgentFilter must preserve trange when clearing agent');
  assert.equal(r.c11LaneHasAriaPressed, true, 'c11 lane rows must expose aria-pressed');

  assert.equal(r.c01KeySegOn, true, 'c01 row Enter must toggle segment filter');
  assert.equal(r.c01KeyEscOff, true, 'c01 Escape must clear filters');
  assert.equal(r.c02KeySelOn, true, 'c02 row Enter must select request');
  assert.equal(r.c02KeySelOff, true, 'c02 row second Enter must unselect request');
  assert.equal(r.c03KeySelOn, true, 'c03 row Enter must select request');
  assert.equal(r.c03KeySelOff, true, 'c03 row second Enter must unselect request');
  assert.equal(r.c05KeyTokAria1, 'true', 'c05 tok row Enter must select and expose aria-selected=true');
  assert.equal(r.c05KeyEscAria, 'false', 'c05 Escape must clear selection');
  assert.equal(r.c06KeyReqAria1, 'true', 'c06 req row Enter must select and expose aria-selected=true');
  assert.equal(r.c06KeyReqAria2, 'false', 'c06 req row second Enter must toggle off');

  assert.equal(r.hostKeyDivOpen, true, 'host keydown must activate [data-fsp-f][tabindex="0"]');
  assert.equal(r.hostKeyDivClose, true, 'host keydown second Enter must dismiss drawer');
  assert.equal(r.hostNativeBtnKeyNotIntercepted, true, 'host keydown must not intercept native <button> Enter to avoid double toggle');
  assert.equal(r.hostNativeBtnClickOpen, true, 'host first click must open drawer');
  assert.equal(r.hostNativeBtnClickClose, true, 'host second click must close drawer');
  assert.equal(r.hostWinClick1Open, true, 'host FSP_WIN_KINDS first call with openDrawer:true must open drawer');
  assert.equal(r.hostWinClick2Close, true, 'host FSP_WIN_KINDS second call even with openDrawer:true must toggle dismiss drawer');
  assert.equal(r.hostOptOutClick1Open, true, 'host click with toggle-dismiss disabled must open drawer');
  assert.equal(r.hostOptOutClick2StillOpen, true, 'host second click with toggle-dismiss disabled must keep drawer open');
});
