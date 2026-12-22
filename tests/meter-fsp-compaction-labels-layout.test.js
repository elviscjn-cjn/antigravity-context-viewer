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

test('Issue #451: Card 02 & Card 03 prevent compaction label overlap and bar occlusion under 2,191-request / 36-compaction stress', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const stylesCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Compaction Labels Anti-Overlap Audit</title>
<style>
html, body { margin: 0; padding: 0; background: #0C0D10; color: #ECECEF; font-family: system-ui, sans-serif; }
</style>
<style id="fsp-styles"></style>
</head>
<body>
<div id="fsp-root" class="fsp-root" style="padding:12px;">
  <div id="fsp-card-request-cost" class="fsp-card" data-fsp-proto="1" style="width:520px;height:360px;position:relative;margin-bottom:12px;"></div>
  <div id="fsp-card-trend-pulse" class="fsp-card" data-fsp-proto="1" style="width:520px;height:280px;position:relative;margin-bottom:12px;"></div>
  <div id="fsp-card-context-events" class="fsp-card" data-fsp-proto="1" style="width:460px;height:48px;position:relative;">
    <div class="hd" style="display:flex;align-items:center;gap:6px;overflow:hidden;">
      <h2>Kontextereignisse und sehr langer deutscher Titel</h2>
      <div class="chips" style="display:flex;gap:4px;"><span>Komprimierung 36</span><span>Cache-Unterbrechung 18</span><span>Zuschneiden 12</span></div>
      <span class="sp-f" style="flex:1 1 auto;"></span>
      <button type="button" class="ib" style="width:24px;height:24px;">F</button>
      <button type="button" class="ib" style="width:24px;height:24px;">X</button>
    </div>
  </div>
</div>
<script>
window.__AG_TR__ = (k, zh, tw, en) => zh || en || '';
window.__AGTranslateText = (s) => s;
document.getElementById('fsp-styles').textContent = ${JSON.stringify(stylesCss)};
</script>
<script src="/fsp.js"></script>
<script>
window.runAudit = function(reqCount, compEvery, widthPx, opts) {
  opts = opts || {};
  const host02 = document.getElementById('fsp-card-request-cost');
  const host03 = document.getElementById('fsp-card-trend-pulse');
  const host08 = document.getElementById('fsp-card-context-events');
  const rootEl = document.getElementById('fsp-root');
  if (rootEl) rootEl.setAttribute('data-fsp-w', widthPx <= 420 ? 'xs' : (widthPx <= 580 ? 'sm' : 'md'));
  host02.style.width = widthPx + 'px';
  host03.style.width = widthPx + 'px';
  if (host08) host08.style.width = widthPx + 'px';
  host02.innerHTML = '';
  host03.innerHTML = '';

  const now = Date.now();
  const requests = [];
  let ctx = 120000;
  for (let i = 1; i <= reqCount; i++) {
    const comp = opts.leadComp ? (i === 1) : (i > 1 && compEvery > 0 && (i % compEvery === 0));
    if (comp) ctx = 260000;
    else ctx = Math.min(510000, ctx + 8500);
    const fresh = 2400 + (i % 7) * 400;
    const cache = Math.max(0, ctx - fresh);
    requests.push({
      n: i,
      stepIndex: i,
      turnIndex: Math.floor((i - 1) / 40) + 1,
      tsMs: now - (reqCount - i) * 3000,
      model: 'claude-sonnet-4',
      agent: 'main',
      contextTokens: ctx,
      freshInputTokens: fresh,
      cacheReadTokens: cache,
      cacheWriteTokens: 0,
      outputTokens: 450,
      thinkingTokens: 120,
      cacheHitPct: 98.5,
      ttftSec: 2.2 + (i % 5) * 0.6,
      totalDurationSec: 5.5 + (i % 9) * 0.8,
      tps: 180,
      costUSD: 0.08 + (i % 6) * 0.02,
      savedUSD: 0.72,
      comp,
      isCompaction: comp,
      compactedFrom: comp ? 510000 : 0,
      cacheBroken: false,
      failed: false,
      retried: false
    });
  }

  const liveData = {
    contextLimit: 512000,
    contextUsed: ctx,
    requests
  };

  const c02 = window.__AGProtoPackA.mountCard02(host02, liveData, { width: widthPx, height: 360, theme: 'dark', lang: 'zh-CN' });
  const c03 = window.__AGProtoPackA.mountCard03(host03, liveData, { width: widthPx, height: 280, theme: 'dark', lang: 'zh-CN' });

  const cv02 = host02.querySelector('canvas[data-rp]');
  const cv03 = host03.querySelector('canvas[data-tr]');

  const sample03 = () => ({
    labels: (cv03 && cv03._compLabels) || [],
    geom: (cv03 && cv03._trendGeom) || null,
    axisMode: host03.querySelector('.ax button[aria-pressed="true"]')?.dataset?.ax || ''
  });

  const s03Auto = sample03();
  const fullBtn = host03.querySelector('.ax button[data-ax="full"]');
  if (fullBtn) fullBtn.click();
  const s03Full = sample03();

  const measureHdActions = (host) => {
    const cardR = host.getBoundingClientRect();
    return Array.from(host.querySelectorAll('.hd .ib')).map((btn) => {
      const r = btn.getBoundingClientRect();
      return { width: r.width, right: r.right, cardRight: cardR.right, clipped: r.right > cardR.right + 1 };
    });
  };
  const res = {
    c02: {
      labels: (cv02 && cv02._compLabels) || [],
      geom: (cv02 && cv02._pulseGeom) || null,
      hdActions: measureHdActions(host02)
    },
    c03Auto: s03Auto,
    c03Full: s03Full,
    c03HdActions: measureHdActions(host03),
    c08HdActions: host08 ? measureHdActions(host08) : [],
    c08HeadingW: host08?.querySelector('.hd h2')?.getBoundingClientRect?.().width || 0
  };
  try { c02?.dispose?.(); } catch {}
  try { c03?.dispose?.(); } catch {}
  return res;
};
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/fsp.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fspSrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 43000 + Math.floor(Math.random() * 6000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue451-comp-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,820', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP target must appear');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const evalJs = async (expression) => {
      const id = ++seq;
      const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      const res = await p;
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const ready = await evalJs('document.readyState === "complete" && typeof window.runAudit === "function"').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const assertNoHorizontalOverlap = (labels, minGap, desc) => {
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i], b = labels[j];
          const separated = (a.x2 + minGap <= b.x1) || (b.x2 + minGap <= a.x1);
          assert.ok(separated, `${desc}: labels "${a.text}" [${a.x1},${a.x2}] and "${b.text}" [${b.x1},${b.x2}] overlap`);
        }
      }
    };

    // 1. Dense stress test: 2,191 requests with 36 compactions at narrow 520px width
    const dense = await evalJs('window.runAudit(2191, 60, 520)');
    assert.ok(dense.c02.geom && dense.c02.geom.topLane >= 16, 'Card 02 must reserve dedicated 16px top annotation lane');
    assert.ok(dense.c02.labels.length > 0 && dense.c02.labels.length < 20, `Card 02 dense labels should be bounded and non-overlapping (got ${dense.c02.labels.length})`);
    assert.ok(dense.c02.labels.some((l) => l.isSummary && l.text.includes('×36')), 'Card 02 dense must reserve and render the ×36 summary badge without dropping it');
    assertNoHorizontalOverlap(dense.c02.labels, 6, 'Card 02 dense');
    for (const lbl of dense.c02.labels) {
      assert.ok(lbl.y2 <= dense.c02.geom.topLane - 4, `Card 02 label "${lbl.text}" must stay strictly above top ticks & bars (y2=${lbl.y2}, topLane=${dense.c02.geom.topLane})`);
    }
    for (const bar of dense.c02.geom.bars) {
      assert.ok(bar.upY >= dense.c02.geom.topLane, `Card 02 cost bar upY=${bar.upY} must stay below topLane=${dense.c02.geom.topLane}`);
    }

    for (const [modeName, s03] of [['Card 03 auto-axis dense', dense.c03Auto], ['Card 03 full-axis dense', dense.c03Full]]) {
      assert.ok(s03.geom && s03.geom.hasComp, `${modeName}: hasComp must be true`);
      assert.ok(s03.labels.length > 0 && s03.labels.length < 18, `${modeName}: labels should be bounded (got ${s03.labels.length})`);
      assert.ok(s03.labels.some((l) => l.isSummary && l.text.includes('×36')), `${modeName}: must reserve and render ×36 summary badge`);
      assertNoHorizontalOverlap(s03.labels, 8, modeName);
      for (const lbl of s03.labels) {
        assert.ok(lbl.y2 <= s03.geom.yLim - 4, `${modeName}: label "${lbl.text}" y2=${lbl.y2} must stay strictly above top ticks & yLim=${s03.geom.yLim} (zero bar occlusion)`);
      }
    }

    // 1b. Narrow 460px card header actions (.ib) must never be clipped off-screen (including h2 cards with long German copy)
    const narrow460 = await evalJs('window.runAudit(2191, 60, 460)');
    assert.ok(narrow460.c02.hdActions.length >= 2, 'Card 02 header action buttons must exist');
    assert.ok(narrow460.c08HdActions.length === 2, 'Card 08 h2 header action buttons must exist');
    for (const a of [...narrow460.c02.hdActions, ...narrow460.c03HdActions, ...narrow460.c08HdActions]) {
      assert.equal(a.clipped, false, `Narrow 460px header action button must stay inside card bounds (right=${a.right}, cardRight=${a.cardRight})`);
    }
    assert.ok(narrow460.c08HeadingW >= 48, `Narrow 460px h2 card heading must stay readable (>=48px, got ${narrow460.c08HeadingW})`);

    // 1c. Leading compaction (index 0 in filtered pool) must still render in Card 03 without crashing or dropping
    const leadComp = await evalJs('window.runAudit(5, 0, 520, { leadComp: true })');
    assert.equal(leadComp.c03Full.geom.hasComp, true, 'Card 03 must render leading compaction at index 0');
    assert.equal(leadComp.c03Full.labels.length, 1, 'Card 03 must draw the leading compaction label');

    // 2. Sparse test: 120 requests with 2 compactions at 720px width -> both labels visible cleanly
    const sparse = await evalJs('window.runAudit(120, 50, 720)');
    assert.equal(sparse.c02.labels.length, 2, 'Card 02 sparse should show both compaction labels');
    assertNoHorizontalOverlap(sparse.c02.labels, 6, 'Card 02 sparse');
    assert.equal(sparse.c03Full.labels.length, 2, 'Card 03 sparse should show both compaction labels');
    assertNoHorizontalOverlap(sparse.c03Full.labels, 8, 'Card 03 sparse');
  } finally {
    await close();
  }
});

test('Issue #451: layoutCompactionBandLabels falls back to compactSummaryText on ultra-narrow / verbose-locale bands', () => {
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const m = fspSrc.match(/function layoutCompactionBandLabels\([\s\S]*?\n  \}/);
  assert.ok(m, 'layoutCompactionBandLabels helper must exist');
  const layoutFn = new Function(`${m[0]}; return layoutCompactionBandLabels;`)();
  const items = Array.from({ length: 12 }, (_, i) => ({
    anchorX: 60 + i * 8,
    count: 3,
    candidates: [`R${(i + 1) * 100}×3`]
  }));
  const placed = layoutFn({
    items,
    minX: 52,
    maxX: 112, // only 60px wide band
    minGap: 6,
    measureWidth: (s) => s.length * 7,
    summaryText: 'Компрессия ×36', // 98px > 60px
    compactSummaryText: '×36' // 21px <= 60px
  });
  assert.ok(placed.some((p) => p.isSummary && p.text === '×36'), 'must fall back to compact ×36 badge when localized summary exceeds narrow band');
  for (const p of placed) {
    assert.ok(p.x1 >= 52 && p.x2 <= 112, `placed label "${p.text}" must stay within [52, 112]`);
  }
});
