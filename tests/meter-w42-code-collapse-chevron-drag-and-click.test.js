'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const collapseMod = require('../src/renderer/code-block-collapse.js');

function resolveBrowserBinary() {
  const envCandidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    process.env.CHROME_PATH
  ].filter(Boolean);
  const stdCandidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  for (const p of [...envCandidates, ...stdCandidates]) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

async function runBrowserAssertion(htmlContent, assets) {
  const bin = resolveBrowserBinary();
  if (!bin) return { skipped: true };

  let resultPayload = null;
  let errorPayload = null;
  let resolveDone;
  const donePromise = new Promise((r) => { resolveDone = r; });

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'POST' && urlObj.pathname === '/__report__') {
      let body = '';
      req.on('data', (chunk) => { body += String(chunk); });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (parsed.error) errorPayload = parsed.error;
          else resultPayload = parsed.result;
        } catch (err) {
          errorPayload = String(err);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        resolveDone();
      });
      return;
    }
    const asset = assets[urlObj.pathname];
    if (asset) {
      res.writeHead(200, { 'Content-Type': asset.contentType });
      res.end(asset.body);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w42-chevron-drag-'));

  const child = spawn(bin, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profileDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore' });

  const timeoutId = setTimeout(() => {
    errorPayload = 'Browser E2E timed out after 15s';
    resolveDone();
  }, 15000);

  await donePromise;
  clearTimeout(timeoutId);

  try { child.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 120));
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }); } catch {}

  if (errorPayload) {
    throw new Error(errorPayload);
  }
  return { skipped: false, result: resultPayload };
}

test('W42-01: centered pure polyline chevron SVG structure, horizontal center alignment, click toggle, and live drag-to-expand/collapse in Chromium E2E', async (t) => {
  const ccSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');
  const lines37 = Array.from({ length: 37 }, (_, i) => `<div class="code-line"><span class="line-content">const stepRow_${i + 1} = "payload_${i + 1}";</span></div>`).join('');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 24px; background: #181a1f; color: #e5e7eb; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; }
  main { width: 680px; }
  pre { margin: 0; border-radius: 10px 10px 0 0; background: #20232a; }
  .md-code-surface { display: flex; flex-direction: column; }
  .code-hdr { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,0.08); font-size: 12px; color: #9ca3af; }
  .code-block { padding: 8px 12px; }
  .code-line { height: 22px; line-height: 22px; font-family: Consolas, monospace; font-size: 13px; }
</style>
<script src="/code-block-collapse.js"></script>
</head>
<body>
  <main data-testid="conversation-view">
    <pre id="native-pre"><div class="md-code-surface"><div class="code-hdr">text</div><div class="code-block" id="native-block">${lines37}</div></div></pre>
  </main>
  <script>
    (async () => {
      try {
        const ctrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 },
          copyText: async () => true
        });
        ctrl.start();
        await new Promise((r) => requestAnimationFrame(r));

        const pre = document.getElementById('native-pre');
        const block = document.getElementById('native-block');
        const bar = pre.nextElementSibling;
        const meta = bar.querySelector('.ag-cc-meta');
        const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
        const chevronSvg = toggleBtn.querySelector('.ag-cc-chevron-svg');
        const srOnly = toggleBtn.querySelector('.ag-cc-sr-only');

        const barRect = bar.getBoundingClientRect();
        const btnRect = toggleBtn.getBoundingClientRect();
        const srRect = srOnly.getBoundingClientRect();
        const barCenterX = barRect.left + barRect.width / 2;
        const btnCenterX = btnRect.left + btnRect.width / 2;
        const centerOffsetPx = Math.abs(barCenterX - btnCenterX);

        const btnCs = getComputedStyle(toggleBtn);
        const svgPathCount = chevronSvg.querySelectorAll('path').length;
        const svgLineCount = chevronSvg.querySelectorAll('line, polygon, circle, rect').length;
        const initialCollapsedHeight = block.getBoundingClientRect().height;
        const initialRotVar = toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot');

        toggleBtn.click();
        await new Promise((r) => requestAnimationFrame(r));
        const afterClickExpandState = pre.getAttribute('data-ag-code-collapsed');
        const expandedHeight = block.getBoundingClientRect().height;
        const expandedRotVar = toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot');

        toggleBtn.click();
        await new Promise((r) => requestAnimationFrame(r));
        const afterClickCollapseState = pre.getAttribute('data-ag-code-collapsed');
        const collapsedAgainHeight = block.getBoundingClientRect().height;

        const firePtr = (target, type, clientY) => {
          const ev = new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: Math.round(btnCenterX),
            clientY: Math.round(clientY)
          });
          target.dispatchEvent(ev);
        };

        const midDragDelta = Math.round((expandedHeight - initialCollapsedHeight) * 0.48);
        firePtr(toggleBtn, 'pointerdown', 300);
        firePtr(window, 'pointermove', 300 + 8);
        firePtr(window, 'pointermove', 300 + midDragDelta);
        const midDraggingHeight = block.getBoundingClientRect().height;
        const midDraggingSummary = meta.textContent;
        const midDraggingRot = parseFloat(toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot'));
        firePtr(window, 'pointerup', 300 + midDragDelta);
        toggleBtn.click();

        const partialAttrAfterRelease = pre.getAttribute('data-ag-code-partial');
        const partialSettledHeight = block.getBoundingClientRect().height;

        const fullDragDelta = Math.round(expandedHeight - partialSettledHeight + 40);
        firePtr(toggleBtn, 'pointerdown', 350);
        firePtr(window, 'pointermove', 350 + 10);
        firePtr(window, 'pointermove', 350 + fullDragDelta);
        firePtr(window, 'pointerup', 350 + fullDragDelta);
        toggleBtn.click();

        const dragExpandedState = pre.getAttribute('data-ag-code-collapsed');
        const dragExpandedPartial = pre.getAttribute('data-ag-code-partial');
        const dragExpandedHeight = block.getBoundingClientRect().height;
        const dragExpandedRot = toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot');

        const upwardCollapseDelta = Math.round(expandedHeight - initialCollapsedHeight + 30);
        firePtr(toggleBtn, 'pointerdown', 500);
        firePtr(window, 'pointermove', 500 - 10);
        const upwardStartMoveHeight = block.getBoundingClientRect().height;
        firePtr(window, 'pointermove', 500 - upwardCollapseDelta);
        firePtr(window, 'pointerup', 500 - upwardCollapseDelta);
        toggleBtn.click();

        const dragCollapsedState = pre.getAttribute('data-ag-code-collapsed');
        const dragCollapsedPartial = pre.getAttribute('data-ag-code-partial');
        const dragCollapsedHeight = block.getBoundingClientRect().height;
        const dragCollapsedRot = toggleBtn.style.getPropertyValue('--ag-cc-chevron-rot');

        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              centerOffsetPx,
              srWidth: srRect.width,
              srHeight: srRect.height,
              btnBorderWidth: btnCs.borderTopWidth,
              btnBg: btnCs.backgroundColor,
              svgPathCount,
              svgLineCount,
              initialCollapsedHeight,
              initialRotVar,
              afterClickExpandState,
              expandedHeight,
              expandedRotVar,
              afterClickCollapseState,
              collapsedAgainHeight,
              midDraggingHeight,
              midDraggingSummary,
              midDraggingRot,
              partialAttrAfterRelease,
              partialSettledHeight,
              dragExpandedState,
              dragExpandedPartial,
              dragExpandedHeight,
              dragExpandedRot,
              upwardStartMoveHeight,
              dragCollapsedState,
              dragCollapsedPartial,
              dragCollapsedHeight,
              dragCollapsedRot
            }
          })
        });
      } catch (err) {
        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ error: String(err && err.stack || err) })
        });
      }
    })();
  </script>
</body>
</html>`;

  const out = await runBrowserAssertion(html, {
    '/code-block-collapse.js': {
      body: ccSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const r = out.result;
  assert.ok(r.centerOffsetPx <= 1.5, `Chevron button must be horizontally centered in collapse bar, offset=${r.centerOffsetPx}`);
  assert.ok(r.srWidth <= 1.5 && r.srHeight <= 1.5, 'Accessible label must be visually hidden so only pure chevron icon shows');
  assert.equal(r.btnBorderWidth, '0px');
  assert.equal(r.btnBg, 'rgba(0, 0, 0, 0)');
  assert.equal(r.svgPathCount, 1);
  assert.equal(r.svgLineCount, 0);
  assert.equal(r.initialRotVar, '0.0deg');

  assert.equal(r.afterClickExpandState, 'false');
  assert.ok(r.expandedHeight > r.initialCollapsedHeight + 300);
  assert.equal(r.expandedRotVar, '180.0deg');

  assert.equal(r.afterClickCollapseState, 'true');
  assert.ok(Math.abs(r.collapsedAgainHeight - r.initialCollapsedHeight) <= 2);

  assert.ok(r.midDraggingHeight > r.initialCollapsedHeight + 120);
  assert.ok(r.midDraggingHeight < r.expandedHeight - 120);
  assert.ok(r.midDraggingRot > 45 && r.midDraggingRot < 135);
  assert.ok(r.midDraggingSummary.includes('37') && !r.midDraggingSummary.includes('31'), 'Hidden line count should decrease dynamically during downward drag');
  assert.equal(r.partialAttrAfterRelease, 'true', 'Post-drag synthetic click must be suppressed so partial drag height holds');
  assert.ok(Math.abs(r.partialSettledHeight - r.midDraggingHeight) <= 2);

  assert.equal(r.dragExpandedState, 'false');
  assert.equal(r.dragExpandedPartial, null);
  assert.ok(Math.abs(r.dragExpandedHeight - r.expandedHeight) <= 2);
  assert.equal(r.dragExpandedRot, '180.0deg');

  assert.ok(r.upwardStartMoveHeight > r.expandedHeight - 40, 'Dragging upward from expanded state must start smoothly from full height without jumping to min height');
  assert.equal(r.dragCollapsedState, 'true');
  assert.equal(r.dragCollapsedPartial, null);
  assert.ok(Math.abs(r.dragCollapsedHeight - r.initialCollapsedHeight) <= 2);
  assert.equal(r.dragCollapsedRot, '0.0deg');
});

test('W42-02: host bottom fade mask spans full md-table-bleed viewport width without left/right unmasked table wings in Chromium E2E', async (t) => {
  const lbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'media-lightbox.js'), 'utf8');
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  :root { --background: #181818; --conversation-nav-reserve: 44px; }
  html, body { margin: 0; padding: 0; background: #181818; color: #f3f4f6; }
  [data-testid="conversation-view"] { position: relative; width: 760px; height: 520px; display: flex; flex-direction: column; }
  .msg-stage { position: relative; width: 100%; height: 400px; }
  [data-testid="autoscroll-viewport"] { width: 100%; height: 100%; box-sizing: border-box; padding-left: 16px; }
  table.wide-bleed { width: 728px; border-collapse: collapse; }
  .bottom-fade { position: absolute; bottom: 0; z-index: 10; pointer-events: none; }
</style>
<script src="/media-lightbox.js"></script>
</head>
<body>
  <div data-testid="conversation-view" id="conv">
    <div class="msg-stage" id="stage">
      <div data-testid="autoscroll-viewport" class="md-table-bleed">
        <table class="wide-bleed" id="wide-tbl"><tr><td>A</td><td>B</td><td>C</td><td>D</td></tr></table>
      </div>
      <div id="fade-bar" class="absolute bottom-0 z-10 pointer-events-none left-4 bottom-fade" style="height: 48px; background: linear-gradient(to top, var(--background), transparent); right: calc(0px + 1rem); left: calc(var(--conversation-nav-reserve, 0px) + 1rem);"></div>
    </div>
  </div>
  <script>
    (async () => {
      try {
        const ctrl = window.AGMediaLightbox.createMediaLightbox({ document, window });
        ctrl.start();
        await new Promise((r) => requestAnimationFrame(r));
        const stageRect = document.getElementById('stage').getBoundingClientRect();
        const tableRect = document.getElementById('wide-tbl').getBoundingClientRect();
        const fadeRect = document.getElementById('fade-bar').getBoundingClientRect();
        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            result: {
              stageLeft: stageRect.left,
              stageRight: stageRect.right,
              tableLeft: tableRect.left,
              tableRight: tableRect.right,
              fadeLeft: fadeRect.left,
              fadeRight: fadeRect.right
            }
          })
        });
      } catch (err) {
        await fetch('/__report__', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ error: String(err && err.stack || err) })
        });
      }
    })();
  </script>
</body>
</html>`;

  const out = await runBrowserAssertion(html, {
    '/media-lightbox.js': {
      body: lbSrc,
      contentType: 'application/javascript; charset=utf-8'
    }
  });
  if (out.skipped) {
    t.skip('No local Chromium/Edge binary found');
    return;
  }

  const r = out.result;
  assert.equal(r.fadeLeft, r.stageLeft);
  assert.equal(r.fadeRight, r.stageRight);
  assert.ok(r.fadeLeft <= r.tableLeft, 'Bottom fade mask must cover left wing of wide md-table-bleed table');
  assert.ok(r.fadeRight >= r.tableRight, 'Bottom fade mask must cover right wing of wide md-table-bleed table');
});
