'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue493-chrome-'));
  let cdpProc = null;
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,900',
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
    for (let i = 0; i < 40; i += 1) {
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
      for (let i = 0; i < 120; i += 1) {
        const state = await evalVal('({ done: Boolean(window.__TEST_DONE__), err: window.__TEST_ERROR__ || null })');
        if (state?.err) throw new Error(`Page error: ${state.err}`);
        if (state?.done) break;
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

test('Issue #493: nested <pre> inside markdown/<details> never produces outer phantom 98-line bar or AND-gate CSS lock, supports streaming detach, and keeps own-scope isolation', async (t) => {
  const modSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Issue #493 Nested Code Block Collapse E2E</title>
<style>
  html, body { margin: 0; padding: 16px; background: #1e222a; color: #e5e7eb; font-family: system-ui, monospace; font-size: 16px; }
  .md-code-surface { border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; padding: 8px 12px; background: #262b36; }
  .code-block { line-height: 22px; font-size: 14px; }
  .code-line { height: 22px; white-space: pre; }
  details { margin: 8px 0; }
</style>
</head>
<body>
  <main data-testid="conversation-view">
    <!-- Scenario A: 1:1 reproduction of screenshot (outer <pre> wrapping <details> + 1, 71, 26 line child <pre> blocks) -->
    <pre id="outer-composite-pre">
      <div class="prose-heading">二、可直接复用的最小配置示例</div>
      <details id="det-1">
        <summary>1. .gitattributes</summary>
        <pre id="inner-1"></pre>
      </details>
      <details id="det-2">
        <summary>2. .github/workflows/pr-check.yml</summary>
        <pre id="inner-2"></pre>
      </details>
      <details id="det-3" open>
        <summary>3. .coderabbit.yaml</summary>
        <pre id="inner-3"></pre>
      </details>
      <p>三、建议落地顺序</p>
    </pre>

    <!-- Scenario B: outer <pre> with an ignored nested <pre> (must NOT leak CSS collapse into inner .code-block) -->
    <pre id="outer-with-ignored-child">
      <div class="md-code-surface">
        <div id="outer-own-cb" class="code-block"></div>
      </div>
      <pre id="ignored-nested-pre" data-ag-code-collapse-ignore="true">
        <div class="md-code-surface">
          <div id="ignored-nested-cb" class="code-block"></div>
        </div>
      </pre>
    </pre>

    <!-- Scenario C: streaming <pre> initially enhanced with 20 lines, then receives a nested <pre> child -->
    <pre id="streaming-outer-pre"></pre>

    <!-- Scenario D: normal standalone markdown pre with fenced text (no nested <pre> tag) must still collapse normally -->
    <pre id="plain-markdown-pre"></pre>
  </main>

  <script src="/code-block-collapse.js"></script>
  <script>
    (async function () {
      try {
        function fillNativePre(preEl, count, prefix) {
          const surface = document.createElement('div');
          surface.className = 'md-code-surface';
          const cb = document.createElement('div');
          cb.className = 'code-block';
          for (let i = 1; i <= count; i += 1) {
            const line = document.createElement('div');
            line.className = 'code-line';
            const content = document.createElement('span');
            content.className = 'line-content';
            content.textContent = prefix + ' line ' + i;
            line.appendChild(content);
            cb.appendChild(line);
          }
          surface.appendChild(cb);
          preEl.appendChild(surface);
          return cb;
        }

        function fillCodeBlock(cb, count, prefix) {
          for (let i = 1; i <= count; i += 1) {
            const line = document.createElement('div');
            line.className = 'code-line';
            const content = document.createElement('span');
            content.className = 'line-content';
            content.textContent = prefix + ' line ' + i;
            line.appendChild(content);
            cb.appendChild(line);
          }
        }

        const inner1 = document.getElementById('inner-1');
        const inner2 = document.getElementById('inner-2');
        const inner3 = document.getElementById('inner-3');
        fillNativePre(inner1, 1, 'gitattr');
        fillNativePre(inner2, 71, 'workflow');
        const inner3Cb = fillNativePre(inner3, 26, 'coderabbit');

        const outerOwnCb = document.getElementById('outer-own-cb');
        const ignoredNestedCb = document.getElementById('ignored-nested-cb');
        fillCodeBlock(outerOwnCb, 20, 'outer-own');
        fillCodeBlock(ignoredNestedCb, 24, 'ignored-inner');

        const streamingOuter = document.getElementById('streaming-outer-pre');
        const streamCode = document.createElement('code');
        streamCode.textContent = Array.from({ length: 20 }, (_, i) => 'stream raw line ' + (i + 1)).join('\\n');
        streamingOuter.appendChild(streamCode);

        const plainMd = document.getElementById('plain-markdown-pre');
        const plainCode = document.createElement('code');
        plainCode.textContent = ['\`\`\`yaml', ...Array.from({ length: 22 }, (_, i) => 'key_' + i + ': true'), '\`\`\`'].join('\\n');
        plainMd.appendChild(plainCode);

        let lastCopied = '';
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: (txt) => { lastCopied = txt; return true; }
        });
        ctrl.start();
        await new Promise((r) => setTimeout(r, 80));

        // --- Verify Scenario A ---
        const outerComposite = document.getElementById('outer-composite-pre');
        const outerHasBar = Boolean(outerComposite.nextElementSibling?.getAttribute?.('data-ag-code-collapse-bar') === 'true');
        const outerCollapsedAttr = outerComposite.getAttribute('data-ag-code-collapsed');
        const inner1HasBar = Boolean(inner1.nextElementSibling?.getAttribute?.('data-ag-code-collapse-bar') === 'true');
        const inner2Bar = inner2.nextElementSibling;
        const inner3Bar = inner3.nextElementSibling;
        const inner2Meta = inner2Bar?.querySelector?.('.ag-cc-meta')?.textContent || '';
        const inner3CollapsedMeta = inner3Bar?.querySelector?.('.ag-cc-meta')?.textContent || '';

        const inner3CollapsedHeight = inner3Cb.getBoundingClientRect().height;
        const inner3CollapsedMaxH = getComputedStyle(inner3Cb).maxHeight;
        const inner3CollapsedMask = getComputedStyle(inner3Cb).webkitMaskImage || getComputedStyle(inner3Cb).maskImage;

        // Click ONLY inner3 expand button (no outer toggle exists or needed)
        const inner3Toggle = inner3Bar?.querySelector?.('button[data-ag-cc-action="toggle"]');
        inner3Toggle?.click();
        await new Promise((r) => setTimeout(r, 40));
        const inner3ExpandedHeight = inner3Cb.getBoundingClientRect().height;
        const inner3ExpandedMaxH = getComputedStyle(inner3Cb).maxHeight;
        const inner3ExpandedMask = getComputedStyle(inner3Cb).webkitMaskImage || getComputedStyle(inner3Cb).maskImage;
        const inner3ExpandedMeta = inner3Bar?.querySelector?.('.ag-cc-meta')?.textContent || '';

        // Test copy button on inner3 copies ONLY its 26 lines
        inner3Bar?.querySelector?.('button[data-ag-cc-action="copy"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const inner3CopiedLines = lastCopied.split('\\n').length;
        const inner3CopiedOnlyOwn = lastCopied.includes('coderabbit line 26') && !lastCopied.includes('workflow line');

        // Re-collapse inner3 independently
        inner3Toggle?.click();
        await new Promise((r) => setTimeout(r, 40));
        const inner3RecollapsedHeight = inner3Cb.getBoundingClientRect().height;

        // --- Verify Scenario B (outer collapsed MUST NOT CSS-penetrate into nested .code-block) ---
        const outerWithIgnored = document.getElementById('outer-with-ignored-child');
        const outerOwnCount = window.AGCodeBlockCollapse.countCodeLines(outerWithIgnored);
        const outerOwnCollapsedH = outerOwnCb.getBoundingClientRect().height;
        const ignoredInnerUnclippedH = ignoredNestedCb.getBoundingClientRect().height;
        const ignoredInnerMaxH = getComputedStyle(ignoredNestedCb).maxHeight;
        const ignoredInnerMask = getComputedStyle(ignoredNestedCb).webkitMaskImage || getComputedStyle(ignoredNestedCb).maskImage;
        // Also simulate worst-case forced outer collapsed attr on outerComposite while inner3 is expanded:
        inner3Toggle?.click(); // expand inner3 again
        await new Promise((r) => setTimeout(r, 30));
        outerComposite.setAttribute('data-ag-code-collapsed', 'true');
        const inner3HeightUnderForcedOuterAttr = inner3Cb.getBoundingClientRect().height;
        const inner3MaxHUnderForcedOuterAttr = getComputedStyle(inner3Cb).maxHeight;
        outerComposite.removeAttribute('data-ag-code-collapsed');

        // --- Verify Scenario C (streaming outer <pre> auto-detaches when nested <pre> arrives) ---
        const streamOuterCollapsedBefore = streamingOuter.getAttribute('data-ag-code-collapsed') === 'true';
        const streamOuterBarBefore = Boolean(streamingOuter.nextElementSibling?.getAttribute?.('data-ag-code-collapse-bar') === 'true');
        const streamedChildPre = document.createElement('pre');
        streamedChildPre.id = 'streamed-child-pre';
        const streamedChildCb = fillNativePre(streamedChildPre, 24, 'stream-child');
        streamingOuter.appendChild(streamedChildPre);
        await new Promise((r) => setTimeout(r, 420));
        const streamOuterCollapsedAfter = streamingOuter.getAttribute('data-ag-code-collapsed');
        const streamOuterBarAfter = Boolean(streamingOuter.nextElementSibling?.getAttribute?.('data-ag-code-collapse-bar') === 'true');
        const streamedChildBar = streamedChildPre.nextElementSibling;
        const streamedChildCollapsedBefore = streamedChildPre.getAttribute('data-ag-code-collapsed') === 'true';
        streamedChildBar?.querySelector?.('button[data-ag-cc-action="toggle"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const streamedChildExpandedHeight = streamedChildCb.getBoundingClientRect().height;

        // --- Verify Scenario D (normal non-nested fenced markdown text still collapses & expands) ---
        const plainMdCollapsedBefore = plainMd.getAttribute('data-ag-code-collapsed') === 'true';
        const plainMdBar = plainMd.nextElementSibling;
        plainMdBar?.querySelector?.('button[data-ag-cc-action="toggle"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const plainMdExpandedAfter = plainMd.getAttribute('data-ag-code-collapsed') === 'false';

        // --- Verify Scenario E (React replaces inner .code-block node with same line count -> resyncs target attr) ---
        document.getElementById('det-2').open = true;
        const inner2Surface = inner2.querySelector('.md-code-surface');
        const oldInner2Cb = inner2.querySelector('.code-block');
        const replacedInner2Cb = document.createElement('div');
        replacedInner2Cb.className = 'code-block';
        fillCodeBlock(replacedInner2Cb, 71, 'workflow-rerendered');
        inner2Surface.replaceChild(replacedInner2Cb, oldInner2Cb);
        ctrl.scanOnce();
        const replacedInner2TargetAttr = replacedInner2Cb.getAttribute('data-ag-code-collapse-target');
        const replacedInner2CollapsedH = replacedInner2Cb.getBoundingClientRect().height;

        // --- Verify Scenario F (reverse transition: .code-block -> plain <code> with identical line count restores data-ag-code-plain="true") ---
        inner2.innerHTML = '';
        const plainReplacementCode = document.createElement('code');
        plainReplacementCode.textContent = Array.from({ length: 71 }, (_, i) => 'plain fallback line ' + (i + 1)).join('\\n');
        inner2.appendChild(plainReplacementCode);
        ctrl.scanOnce();
        const inner2PlainRestored = inner2.getAttribute('data-ag-code-plain') === 'true';

        ctrl.dispose();
        const remainingTargetAttrsAfterDispose = document.querySelectorAll('[data-ag-code-collapse-target]').length;
        const remainingBarsAfterDispose = document.querySelectorAll('[data-ag-code-collapse-bar]').length;

        window.__TEST_RESULT__ = {
          outerHasBar,
          outerCollapsedAttr,
          inner1HasBar,
          inner2Meta,
          inner3CollapsedMeta,
          inner3CollapsedHeight,
          inner3CollapsedMaxH,
          inner3CollapsedMask,
          inner3ExpandedHeight,
          inner3ExpandedMaxH,
          inner3ExpandedMask,
          inner3ExpandedMeta,
          inner3CopiedLines,
          inner3CopiedOnlyOwn,
          inner3RecollapsedHeight,
          outerOwnCount,
          outerOwnCollapsedH,
          ignoredInnerUnclippedH,
          ignoredInnerMaxH,
          ignoredInnerMask,
          inner3HeightUnderForcedOuterAttr,
          inner3MaxHUnderForcedOuterAttr,
          streamOuterCollapsedBefore,
          streamOuterBarBefore,
          streamOuterCollapsedAfter,
          streamOuterBarAfter,
          streamedChildCollapsedBefore,
          streamedChildExpandedHeight,
          plainMdCollapsedBefore,
          plainMdExpandedAfter,
          replacedInner2TargetAttr,
          replacedInner2CollapsedH,
          inner2PlainRestored,
          remainingTargetAttrsAfterDispose,
          remainingBarsAfterDispose
        };
        window.__TEST_DONE__ = true;
      } catch (err) {
        window.__TEST_ERROR__ = String(err && err.stack || err);
        window.__TEST_DONE__ = true;
      }
    })();
  </script>
</body>
</html>`;

  const res = await runInChromium(html, {
    '/code-block-collapse.js': { body: modSrc, contentType: 'application/javascript; charset=utf-8' }
  });
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r, 'Expected Chromium E2E result');

  // Scenario A: Outer composite <pre> skipped; inner child blocks independent with zero AND-gate
  assert.equal(r.outerHasBar, false, 'Outer composite <pre> containing nested <pre> must NOT mount a phantom 98-line bar');
  assert.equal(r.outerCollapsedAttr, null, 'Outer composite <pre> must NOT set data-ag-code-collapsed');
  assert.equal(r.inner1HasBar, false, '1-line child <pre> (.gitattributes) must stay untouched');
  assert.ok(r.inner2Meta.includes('71'), `71-line child <pre> must show 71 lines, got: ${r.inner2Meta}`);
  assert.ok(r.inner3CollapsedMeta.includes('26'), `26-line child <pre> must show 26 lines, got: ${r.inner3CollapsedMeta}`);
  assert.ok(r.inner3CollapsedHeight < 180, `Collapsed 26-line child should clip near preview height, got ${r.inner3CollapsedHeight}px`);
  assert.notEqual(r.inner3CollapsedMaxH, 'none', 'Collapsed 26-line child must apply max-height');
  assert.ok(r.inner3CollapsedMask && r.inner3CollapsedMask !== 'none', 'Collapsed 26-line child must apply fade mask');

  assert.ok(
    r.inner3ExpandedHeight >= 550,
    `Clicking ONLY inner3 expand button must fully expand all 26 lines (~572px), got ${r.inner3ExpandedHeight}px`
  );
  assert.equal(r.inner3ExpandedMaxH, 'none', 'Expanded inner3 must have max-height: none');
  assert.equal(r.inner3ExpandedMask, 'none', 'Expanded inner3 must clear mask-image');
  assert.ok(r.inner3ExpandedMeta.includes('26'), `Expanded inner3 meta must show 26 lines, got: ${r.inner3ExpandedMeta}`);
  assert.equal(r.inner3CopiedLines, 26, 'Copy on inner3 must copy strictly 26 lines');
  assert.equal(r.inner3CopiedOnlyOwn, true, 'Copy on inner3 must not leak sibling block text');
  assert.ok(r.inner3RecollapsedHeight < 180, `Re-collapsing inner3 must clip again, got ${r.inner3RecollapsedHeight}px`);

  // Scenario B: Own-scope CSS & counting isolation (zero descendant penetration / zero AND-gate)
  assert.equal(r.outerOwnCount, 20, `Outer <pre> must count only its own 20 lines (excluding nested ignored <pre> 24 lines), got ${r.outerOwnCount}`);
  assert.ok(r.outerOwnCollapsedH < 180, `Outer own .code-block must collapse (~139px), got ${r.outerOwnCollapsedH}px`);
  assert.ok(
    r.ignoredInnerUnclippedH >= 500,
    `Nested .code-block inside collapsed outer <pre> must remain unclipped (~528px), got ${r.ignoredInnerUnclippedH}px`
  );
  assert.equal(r.ignoredInnerMaxH, 'none', 'Collapsed outer <pre> CSS must NOT penetrate into nested .code-block');
  assert.equal(r.ignoredInnerMask, 'none', 'Collapsed outer <pre> mask-image must NOT penetrate into nested .code-block');
  assert.ok(
    r.inner3HeightUnderForcedOuterAttr >= 550 && r.inner3MaxHUnderForcedOuterAttr === 'none',
    `Even if outer <pre> carries data-ag-code-collapsed="true", expanded inner3 must stay fully expanded (no AND-gate), got h=${r.inner3HeightUnderForcedOuterAttr}, maxH=${r.inner3MaxHUnderForcedOuterAttr}`
  );

  // Scenario C: Streaming outer <pre> auto-detaches once a nested <pre> arrives
  assert.equal(r.streamOuterCollapsedBefore, true, 'Streaming outer <pre> initially collapses before nested <pre> arrives');
  assert.equal(r.streamOuterBarBefore, true, 'Streaming outer <pre> initially mounts bar');
  assert.equal(r.streamOuterCollapsedAfter, null, 'Streaming outer <pre> must auto-detach collapsed attr once nested <pre> arrives');
  assert.equal(r.streamOuterBarAfter, false, 'Streaming outer <pre> must auto-remove phantom bar once nested <pre> arrives');
  assert.equal(r.streamedChildCollapsedBefore, true, 'Streamed nested 24-line child <pre> must auto-collapse independently');
  assert.ok(
    r.streamedChildExpandedHeight >= 500,
    `Streamed nested child <pre> must expand fully on single click (~528px), got ${r.streamedChildExpandedHeight}px`
  );

  // Scenario D: Plain standalone markdown block with literal triple-backtick text still collapses & expands
  assert.equal(r.plainMdCollapsedBefore, true, 'Standalone 24-line markdown text <pre> must auto-collapse');
  assert.equal(r.plainMdExpandedAfter, true, 'Standalone markdown text <pre> must expand normally');

  // Scenario E: React replacement of .code-block node with identical line count still resyncs data-ag-code-collapse-target
  assert.equal(r.replacedInner2TargetAttr, 'true', 'Replaced .code-block with identical line count must resync target attr');
  assert.ok(r.replacedInner2CollapsedH > 80 && r.replacedInner2CollapsedH < 180, `Replaced visible .code-block must stay clipped near preview height (~139px), got ${r.replacedInner2CollapsedH}px`);

  // Scenario F: Reverse transition (.code-block -> plain <code>) & dispose cleanup
  assert.equal(r.inner2PlainRestored, true, 'Reverse transition from .code-block to plain <code> with same line count must restore data-ag-code-plain="true"');
  assert.equal(r.remainingTargetAttrsAfterDispose, 0, 'dispose() must remove all data-ag-code-collapse-target attributes');
  assert.equal(r.remainingBarsAfterDispose, 0, 'dispose() must remove all collapse bars');
});

test('Issue #493 (Perf): shouldSkipPre and scanOnce stay strictly O(1) on 10,000-line native .code-block with zero full-subtree walks', () => {
  const mod = require('../src/renderer/code-block-collapse');
  let childrenReadCount = 0;
  let qsaPreCalls = 0;

  function makeTrackedEl(tag, ownerDoc) {
    const attrs = new Map();
    const rawChildren = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      style: {},
      parentNode: null,
      ownerDocument: ownerDoc,
      get children() {
        childrenReadCount += 1;
        return rawChildren;
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode._rawChildren;
        const idx = siblings.indexOf(this);
        return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
      },
      get nextElementSibling() { return this.nextSibling; },
      _rawChildren: rawChildren,
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        ch.parentNode = this;
        rawChildren.push(ch);
        return ch;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        const idx = rawChildren.indexOf(refNode);
        newNode.parentNode = this;
        if (idx < 0) rawChildren.push(newNode);
        else rawChildren.splice(idx, 0, newNode);
        return newNode;
      },
      removeChild(ch) {
        const idx = rawChildren.indexOf(ch);
        if (idx >= 0) { rawChildren.splice(idx, 1); ch.parentNode = null; }
        return ch;
      },
      addEventListener() {},
      closest() { return null; },
      querySelector(sel) {
        if (sel === '.ag-cc-meta' || sel.startsWith('button[')) {
          for (const ch of rawChildren) {
            if (sel === '.ag-cc-meta' && ch.className === 'ag-cc-meta') return ch;
            const nested = ch.querySelector?.(sel);
            if (nested) return nested;
          }
          return null;
        }
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'pre') {
          if (this.tagName === 'PRE') qsaPreCalls += 1;
          return rawChildren.filter((c) => c.tagName === 'PRE');
        }
        return [];
      }
    };
    return el;
  }

  const doc = {
    head: null,
    body: null,
    createElement(tag) { return makeTrackedEl(tag, doc); },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll(sel) { return sel === 'pre' ? doc.body._rawChildren.filter((c) => c.tagName === 'PRE') : []; }
  };
  doc.head = makeTrackedEl('head', doc);
  doc.body = makeTrackedEl('body', doc);

  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';
  const block = doc.createElement('div');
  block.className = 'code-block';
  for (let i = 0; i < 10000; i += 1) {
    const line = doc.createElement('div');
    line.className = 'code-line';
    const content = doc.createElement('span');
    content.className = 'line-content';
    content.textContent = `const row_${i} = ${i};`;
    line.appendChild(content);
    block.appendChild(line);
  }
  surface.appendChild(block);
  pre.appendChild(surface);
  doc.body.appendChild(pre);

  // Reset counters after fixture creation
  childrenReadCount = 0;
  qsaPreCalls = 0;

  assert.equal(mod.shouldSkipPre(pre), false, '10,000-line native <pre> must not be skipped');
  assert.ok(childrenReadCount <= 10, `shouldSkipPre on 10,000-line native .code-block must stay O(1), got ${childrenReadCount} .children reads`);
  assert.equal(qsaPreCalls, 0, 'shouldSkipPre on 10,000-line native .code-block must not invoke full-subtree querySelectorAll("pre")');

  const ctrl = mod.createCodeBlockCollapseController({ document: doc, window: {}, prefs: { enabled: true } });
  childrenReadCount = 0;
  qsaPreCalls = 0;
  ctrl.scanOnce();
  ctrl.scanOnce(); // cached no-op scan must also stay O(1)
  assert.ok(childrenReadCount <= 40, `Two full scanOnce() passes on 10,000-line native .code-block must stay O(1), got ${childrenReadCount} .children reads`);
  assert.equal(qsaPreCalls, 0, 'scanOnce() must not invoke full-subtree querySelectorAll("pre") on 10,000-line native .code-block');
  assert.equal(pre.getAttribute(mod.CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.equal(block.getAttribute(mod.CODE_COLLAPSE_TARGET_ATTR), 'true');
  ctrl.dispose();
  assert.equal(block.getAttribute(mod.CODE_COLLAPSE_TARGET_ATTR), null);
});
