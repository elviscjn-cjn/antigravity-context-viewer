'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');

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

function loadLocaleBundles() {
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const out = {};
  for (const name of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    out[name.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, name), 'utf8'));
  }
  return out;
}

test('PR #559 FSP compaction i18n: strict i18n audit passes with zero bare Chinese literals and restored CommonJS entry', () => {
  const packASrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-a.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

  for (const [label, src] of [['proto-pack-a.js', packASrc], ['full-session-panel.js', fspSrc]]) {
    assert.ok(src.includes('function layoutCompactionBandLabels('), `${label} must define layoutCompactionBandLabels`);
    assert.ok(src.includes('redrawTheme(th, sharedCss)'), `${label} must expose redrawTheme`);
    assert.ok(!src.includes('`压缩 R${'), `${label} must not leave bare Chinese compaction prefix`);
    assert.ok(!src.includes('`压缩 ×${'), `${label} must not leave bare Chinese compaction summary badge`);
    assert.ok(!src.includes('>本柱压缩<'), `${label} must not leave bare Chinese bar compaction tooltip row`);
    assert.ok(!src.includes('>压缩明细<'), `${label} must not leave bare Chinese trend compaction tooltip row`);
    assert.ok(!src.includes('"本柱压缩","Info"'), `${label} must not contain broken Info fallback for bar compactions`);
    assert.ok(!src.includes('"压缩明细","Info"'), `${label} must not contain broken Info fallback for trend compactions`);
    assert.ok(src.includes("'Compact R'"), `${label} must localize compaction marker prefix to Compact R`);
    assert.ok(src.includes("'Compact \\u00d7'"), `${label} must localize compaction badge prefix to Compact ×`);
    assert.ok(src.includes("'Compactions'"), `${label} must localize tooltip compaction detail label to Compactions`);
  }

  assert.ok(fspSrc.includes('// === BEGIN FSP_PROTO_JS ==='), 'BEGIN FSP_PROTO_JS build marker must remain intact');
  assert.ok(fspSrc.includes('// === END FSP_PROTO_JS ==='), 'END FSP_PROTO_JS build marker must remain intact');
  assert.ok(!fspSrc.includes('Embedded proto-pack-'), 'ordinary embedded pack comments must be stripped');
  assert.ok(!fspSrc.includes('Restore the panel entry point'), 'ordinary trailing comment must be stripped');

  const fspExport = require('../src/renderer/full-session-panel.js');
  assert.equal(typeof fspExport?.createFullSessionPanelController, 'function', 'full-session-panel.js CommonJS export must expose createFullSessionPanelController');

  const audit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(audit.ok, true, `check-i18n-strict must pass with 0 violations: ${JSON.stringify(audit)}`);
  assert.equal(audit.totalViolations, 0);
});

test('PR #559 FSP compaction i18n: layoutCompactionBandLabels aggregates dense markers into ×N badge and degrades cleanly on narrow width', () => {
  const packASrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-a.js'), 'utf8');
  const match = packASrc.match(/function layoutCompactionBandLabels\([\s\S]*?\n  \}/);
  assert.ok(match, 'layoutCompactionBandLabels must exist in proto-pack-a.js');
  const layoutFn = new Function(`${match[0]}; return layoutCompactionBandLabels;`)();

  const denseItems = Array.from({ length: 14 }, (_, idx) => ({
    anchorX: 62 + idx * 18,
    count: idx % 3 === 0 ? 2 : 1,
    candidates: [`Compact R${(idx + 1) * 20}`, `R${(idx + 1) * 20}`]
  }));
  const placedWide = layoutFn({
    items: denseItems,
    minX: 58,
    maxX: 320,
    minGap: 6,
    measureWidth: (s) => s.length * 6,
    summaryText: 'Compact \u00d719',
    compactSummaryText: '\u00d719'
  });
  assert.ok(placedWide.some((p) => p.isSummary && p.text === 'Compact \u00d719'), 'wide dense band must keep localized Compact ×19 summary badge');
  for (let i = 0; i < placedWide.length; i++) {
    assert.ok(placedWide[i].x1 >= 58 && placedWide[i].x2 <= 320);
    for (let j = i + 1; j < placedWide.length; j++) {
      const a = placedWide[i];
      const b = placedWide[j];
      assert.ok(a.x2 + 6 <= b.x1 || b.x2 + 6 <= a.x1, `labels "${a.text}" and "${b.text}" must not overlap`);
    }
  }

  const placedNarrow = layoutFn({
    items: denseItems,
    minX: 58,
    maxX: 98,
    minGap: 6,
    measureWidth: (s) => s.length * 6,
    summaryText: 'Compact \u00d719',
    compactSummaryText: '\u00d719'
  });
  assert.ok(placedNarrow.some((p) => p.isSummary && p.text === '\u00d719'), 'ultra-narrow band must fall back to compact ×19 summary badge');
});

test('PR #559 FSP compaction i18n: Card 02, Card 03 & Card 10 localize compaction bands, hover tooltips, empty states and theme redraw across languages', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const stylesCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const localesMap = loadLocaleBundles();
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8')
    .replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localesMap));
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const standalonePackASrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-a.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>PR 559 FSP Compaction I18n Audit</title>
<style>html, body { margin: 0; padding: 0; background: #0C0D10; color: #ECECEF; font-family: system-ui, sans-serif; }</style>
<style id="fsp-styles"></style>
</head>
<body>
<div id="fsp-root" class="fsp-root" style="padding:12px;">
  <div id="fsp-card-request-cost" class="fsp-card" data-fsp-proto="1" style="width:680px;height:340px;position:relative;margin-bottom:12px;"></div>
  <div id="fsp-card-trend-pulse" class="fsp-card" data-fsp-proto="1" style="width:680px;height:280px;position:relative;margin-bottom:12px;"></div>
  <div id="fsp-card-command-audit" class="fsp-card" data-fsp-proto="1" style="width:680px;height:240px;position:relative;"></div>
</div>
<script>document.getElementById('fsp-styles').textContent = ${JSON.stringify(stylesCss)};</script>
<script src="/i18n.js"></script>
<script src="/fsp.js"></script>
<script>window.__EMBEDDED_PACK_A__ = window.__AGProtoPackA;</script>
<script src="/standalone-pack-a.js"></script>
<script>
window.__STANDALONE_PACK_A__ = window.__AGProtoPackA;
window.__AGProtoPackA = window.__EMBEDDED_PACK_A__;

window.runPr559Audit = function() {
  const makeRequests = (count, compSet) => {
    const now = Date.now();
    const list = [];
    let ctx = 140000;
    for (let i = 1; i <= count; i++) {
      const comp = compSet.has(i);
      const prevCtx = ctx;
      ctx = comp ? 220000 : Math.min(500000, ctx + 14000);
      const fresh = 3200 + (i % 5) * 300;
      list.push({
        n: i,
        stepIndex: i,
        turnIndex: Math.floor((i - 1) / 10) + 1,
        tsMs: now - (count - i) * 2000,
        model: 'claude-sonnet-4',
        agent: 'main',
        contextTokens: ctx,
        freshInputTokens: fresh,
        cacheReadTokens: Math.max(0, ctx - fresh),
        cacheWriteTokens: 0,
        outputTokens: 480,
        thinkingTokens: 120,
        cacheHitPct: 98.2,
        ttftSec: 1.8,
        totalDurationSec: 4.6,
        tps: 175,
        costUSD: 0.09,
        savedUSD: 0.64,
        comp,
        isCompaction: comp,
        compactedFrom: comp ? prevCtx : 0,
        cacheBroken: false,
        failed: false,
        retried: false
      });
    }
    return { contextLimit: 512000, contextUsed: ctx, requests: list };
  };

  const inspectPack = (packObj) => {
    const host02 = document.getElementById('fsp-card-request-cost');
    const host03 = document.getElementById('fsp-card-trend-pulse');
    host02.innerHTML = '';
    host03.innerHTML = '';

    const sparseData = makeRequests(12, new Set([5, 10]));
    const langs = ['zh-CN', 'zh-TW', 'en', 'ja', 'de'];
    const byLang = {};

    const c02 = packObj.mountCard02(host02, sparseData, { width: 680, height: 340, theme: 'dark', lang: 'zh-CN', hostManaged: true });
    const c03 = packObj.mountCard03(host03, sparseData, { width: 680, height: 280, theme: 'dark', lang: 'zh-CN', hostManaged: true });

    for (const lang of langs) {
      c02.update(sparseData, { lang, width: 680, height: 340, hostManaged: true });
      c03.update(sparseData, { lang, width: 680, height: 280, hostManaged: true });

      const cv02 = host02.querySelector('canvas[data-rp]');
      const cv03 = host03.querySelector('canvas[data-tr]');
      const r02 = cv02.getBoundingClientRect();
      const g02 = cv02._pulseGeom;
      const compBar02 = g02.bars[4];
      cv02.dispatchEvent(new PointerEvent('pointermove', {
        clientX: r02.left + compBar02.x + compBar02.w / 2,
        clientY: r02.top + Math.round(r02.height / 2),
        bubbles: true,
        composed: true
      }));
      const tipEl = document.getElementById('fsp-proto-tip');
      const tip02Html = tipEl ? tipEl.innerHTML : '';
      cv02.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, composed: true }));

      const r03 = cv03.getBoundingClientRect();
      const b03 = cv03._brush;
      const bar5X = r03.left + (b03 ? (b03.x0 + 4.5 * b03.st) : (compBar02.x + compBar02.w / 2));
      cv03.dispatchEvent(new PointerEvent('pointermove', {
        clientX: bar5X,
        clientY: r03.top + Math.round(r03.height / 2),
        bubbles: true,
        composed: true
      }));
      const tip03Html = tipEl ? tipEl.innerHTML : '';
      cv03.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, composed: true }));

      byLang[lang] = {
        c02Labels: (cv02._compLabels || []).map((l) => l.text),
        c03Labels: (cv03._compLabels || []).map((l) => l.text),
        tip02Html,
        tip03Html
      };
    }

    const denseSet = new Set();
    for (let i = 15; i <= 600; i += 15) denseSet.add(i);
    denseSet.add(14);
    const denseData = makeRequests(600, denseSet);
    host02.style.width = '500px';
    host03.style.width = '500px';
    c02.update(denseData, { lang: 'en', width: 500, height: 340, hostManaged: true });
    c03.update(denseData, { lang: 'en', width: 500, height: 280, hostManaged: true });

    const cv02Dense = host02.querySelector('canvas[data-rp]');
    const cv03Dense = host03.querySelector('canvas[data-tr]');
    const dense02Labels = (cv02Dense._compLabels || []).slice();
    const dense03Labels = (cv03Dense._compLabels || []).slice();

    const r02Dense = cv02Dense.getBoundingClientRect();
    const multiCompBar = cv02Dense._brush.bars.find((b) => b.comps && b.comps.length >= 2);
    let multiTip02 = '';
    if (multiCompBar) {
      cv02Dense.dispatchEvent(new PointerEvent('pointermove', {
        clientX: r02Dense.left + multiCompBar.x + multiCompBar.w / 2,
        clientY: r02Dense.top + Math.round(r02Dense.height / 2),
        bubbles: true,
        composed: true
      }));
      multiTip02 = document.getElementById('fsp-proto-tip')?.innerHTML || '';
      cv02Dense.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, composed: true }));
    }

    const sharedCss = new Map([['--t1', '#111111'], ['--t2', '#444444'], ['--t3', '#777777'], ['--lv1', '#2563EB']]);
    c02.redrawTheme('light', sharedCss);
    c03.redrawTheme('light', sharedCss);
    const lightApplied = host02.querySelector('.fsp-proto-card-02')?.classList.contains('th-light')
      && host03.querySelector('.fsp-proto-card-03')?.classList.contains('th-light');

    const emptyData = { contextLimit: 512000, contextUsed: 0, requests: [] };
    host02.style.width = '680px';
    host03.style.width = '680px';
    c02.update(emptyData, { lang: 'en', width: 680, height: 340, hostManaged: true });
    c03.update(emptyData, { lang: 'en', width: 680, height: 280, hostManaged: true });
    const empty02HasCanvas = Boolean(host02.querySelector('canvas[data-rp]'));
    const cv03Empty = host03.querySelector('canvas[data-tr]');
    if (cv03Empty) {
      const er = cv03Empty.getBoundingClientRect();
      cv03Empty.dispatchEvent(new PointerEvent('pointermove', { clientX: er.left + 80, clientY: er.top + 60, bubbles: true, composed: true }));
    }

    const singleData = makeRequests(1, new Set());
    c02.update(singleData, { lang: 'en', width: 680, height: 340, hostManaged: true });
    c03.update(singleData, { lang: 'en', width: 680, height: 280, hostManaged: true });
    const singleSummary02 = host02.querySelector('canvas[data-rp]')?._pulseGeom?.singleSummary || '';
    const singleAxis03 = host03.querySelector('canvas[data-tr]')?._trendAxisLabels || [];

    c02.destroy();
    c03.destroy();

    return {
      byLang,
      dense02Labels,
      dense03Labels,
      multiTip02,
      lightApplied,
      empty02HasCanvas,
      singleSummary02,
      singleAxis03
    };
  };

  const host10 = document.getElementById('fsp-card-command-audit');
  const c10 = window.__AGProtoPackC.mountCard10(host10, { commands: [] }, { width: 680, height: 240, theme: 'dark', lang: 'en' });
  const cmdSingleEmptyCount = host10.querySelectorAll('[data-testid="fsp-cmd-single-empty"]').length;
  const cmdCanvasWhenEmpty = host10.querySelectorAll('canvas[data-fsp-v="ticks"]').length;
  c10.destroy();

  return {
    embedded: inspectPack(window.__EMBEDDED_PACK_A__),
    standalone: inspectPack(window.__STANDALONE_PACK_A__),
    cmdSingleEmptyCount,
    cmdCanvasWhenEmpty
  };
};
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/i18n.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(i18nSrc);
      return;
    }
    if (urlPath === '/fsp.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fspSrc);
      return;
    }
    if (urlPath === '/standalone-pack-a.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(standalonePackASrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr559-fsp-i18n-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,900', '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 100));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('Timed out waiting for DevTools ws URL')), 15000);
      child.stderr.on('data', (d) => {
        buf += d.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited early (${code}): ${buf.slice(0, 300)}`));
      });
    });

    const dbgPort = new URL(wsUrl).port;
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP page target must appear');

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
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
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
      const ready = await evalJs('document.readyState === "complete" && typeof window.runPr559Audit === "function"').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const out = await evalJs('window.runPr559Audit()');
    assert.equal(out.cmdSingleEmptyCount, 1, 'Card 10 empty state must render single clean empty view');
    assert.equal(out.cmdCanvasWhenEmpty, 0, 'Card 10 empty state must omit redundant empty ticks canvas');

    for (const [packName, rep] of [['embedded', out.embedded], ['standalone', out.standalone]]) {
      assert.ok(rep.byLang['zh-CN'].c02Labels.some((s) => s.startsWith('\u538b\u7f29 R5')), `${packName} zh-CN Card 02 must render 压缩 R5 (got ${JSON.stringify(rep.byLang['zh-CN'].c02Labels)})`);
      assert.ok(rep.byLang['zh-CN'].c03Labels.some((s) => s.startsWith('\u538b\u7f29 R5')), `${packName} zh-CN Card 03 must render 压缩 R5 (got ${JSON.stringify(rep.byLang['zh-CN'].c03Labels)})`);
      assert.ok(rep.byLang['zh-CN'].tip02Html.includes('\u672c\u67f1\u538b\u7f29'), `${packName} zh-CN Card 02 tooltip must render 本柱压缩`);
      assert.ok(rep.byLang['zh-CN'].tip03Html.includes('\u538b\u7f29\u660e\u7ec6'), `${packName} zh-CN Card 03 tooltip must render 压缩明细`);

      assert.ok(rep.byLang['zh-TW'].c02Labels.some((s) => s.startsWith('\u58d3\u7e2e R5')), `${packName} zh-TW Card 02 must render 壓縮 R5`);
      assert.ok(rep.byLang['zh-TW'].c03Labels.some((s) => s.startsWith('\u58d3\u7e2e R5')), `${packName} zh-TW Card 03 must render 壓縮 R5`);
      assert.ok(rep.byLang['zh-TW'].tip02Html.includes('\u672c\u67f1\u58d3\u7e2e'), `${packName} zh-TW Card 02 tooltip must render 本柱壓縮`);
      assert.ok(rep.byLang['zh-TW'].tip03Html.includes('\u58d3\u7e2e\u660e\u7d30'), `${packName} zh-TW Card 03 tooltip must render 壓縮明細`);

      for (const nonZh of ['en', 'ja', 'de']) {
        const entry = rep.byLang[nonZh];
        assert.ok(entry.c02Labels.some((s) => s.startsWith('Compact R5')), `${packName} ${nonZh} Card 02 must render Compact R5 (got ${JSON.stringify(entry.c02Labels)})`);
        assert.ok(entry.c03Labels.some((s) => s.startsWith('Compact R5')), `${packName} ${nonZh} Card 03 must render Compact R5 (got ${JSON.stringify(entry.c03Labels)})`);
        assert.ok(entry.c02Labels.every((s) => !/[\u4e00-\u9fff]/.test(s)), `${packName} ${nonZh} Card 02 labels must not leak Chinese`);
        assert.ok(entry.c03Labels.every((s) => !/[\u4e00-\u9fff]/.test(s)), `${packName} ${nonZh} Card 03 labels must not leak Chinese`);
        assert.ok(entry.tip02Html.includes('<div class="tp-r">Compactions<b>R5</b></div>'), `${packName} ${nonZh} Card 02 tooltip must localize Compactions row`);
        assert.ok(entry.tip03Html.includes('<div class="tp-r">Compactions<b>R5 '), `${packName} ${nonZh} Card 03 tooltip must localize Compactions detail row`);
      }

      assert.ok(rep.dense02Labels.some((l) => l.isSummary && l.text === 'Compact \u00d741'), `${packName} dense Card 02 must render Compact ×41 summary badge (got ${JSON.stringify(rep.dense02Labels)})`);
      assert.ok(rep.dense03Labels.some((l) => l.isSummary && l.text === 'Compact \u00d741'), `${packName} dense Card 03 must render Compact ×41 summary badge (got ${JSON.stringify(rep.dense03Labels)})`);
      assert.ok(rep.multiTip02.includes('R14 \u00b7 R15'), `${packName} dense multi-compaction bar tooltip must list aggregated R14 · R15 compactions (got ${rep.multiTip02})`);
      assert.equal(rep.lightApplied, true, `${packName} redrawTheme('light') must toggle th-light`);
      assert.equal(rep.empty02HasCanvas, false, `${packName} Card 02 empty state without range must omit pulse canvas`);
      assert.ok(rep.singleSummary02.startsWith('R1 \u00b7 '), `${packName} Card 02 single request summary must render`);
      assert.deepEqual(rep.singleAxis03, ['R1'], `${packName} Card 03 single request axis label must equal ['R1']`);
    }
  } finally {
    await close();
  }
});
