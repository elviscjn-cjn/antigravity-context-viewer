'use strict';

/**
 * [PRO-1129] 底层真实配额采样链路（废除假 100% 回推与假重置线）
 * + 「使用情况和计费」页刷新按钮零双转圈与实时配额联动专项验收单测
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const quotaLedgerMod = require('../lib/meter-quota-ledger');
const accountsMod = require('../lib/meter-accounts');
const uiFeedback = require('../src/renderer/ui-feedback');
const { findBrowserExecutable, CdpClient, createHostFixtureHtml, waitForPageReady } = require('./host-settings-browser-fixture');

const billingSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/usage-billing-center.js'), 'utf8');
const createUsageBillingCenter = new Function(`${billingSrc}; return createUsageBillingCenter`)();

const HOUR = 3600000;
const DAY = 24 * HOUR;
const SOURCE = 'host_quota_summary';
const POOL_MAIN = 'shared_gemini_main';
const ACCT_SCOPE = 'acct_1129aaaa2222bbbb';

function formatDayUtc(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

test('测试 1A：真实 SQLite quota_boundary_snapshots -> queryQuotaPeriodSummary（双窗口 rawTimelineByWindow + >1500 无损压缩 + 多账号写入归集）', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro1129-ledger-'));
  try {
    const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
    const io = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };
    const nowMs = Date.UTC(2026, 11, 22, 12, 0, 0);

    // 仅从 5 天前开始注入真实 weekly 与 5h 快照（含 1 次真实的 reset_at_ms 推进重置）
    const weekReset1 = nowMs - 2 * DAY;      // D-2 12:00 发生真实周重置
    const weekReset2 = weekReset1 + 7 * DAY; // D+5 12:00 下次周重置
    const fiveReset1 = nowMs - 8 * HOUR;     // -8h 发生真实 5h 重置
    const fiveReset2 = fiveReset1 + 5 * HOUR;// -3h 发生第二次真实 5h 重置
    const fiveReset3 = fiveReset2 + 5 * HOUR;// +2h 下次 5h 重置

    const ingestPoint = (ts, weeklyFrac, weeklyReset, fiveFrac, fiveReset) => {
      const buckets = {};
      if (weeklyFrac != null) {
        buckets.weekly = { source: SOURCE, remainingFraction: weeklyFrac, resetAtMs: weeklyReset, precisionDecimals: 2 };
      }
      if (fiveFrac != null) {
        buckets['5h'] = { source: SOURCE, remainingFraction: fiveFrac, resetAtMs: fiveReset, precisionDecimals: 2 };
      }
      const res = quotaLedgerMod.ingestHostQuotaSnapshotToLedger({
        source: SOURCE,
        accountScopeKey: ACCT_SCOPE,
        fetchedAtMs: ts,
        isFresh: true,
        pools: { [POOL_MAIN]: { source: SOURCE, buckets } }
      }, { ...io, triggerKind: 'boundary' });
      assert.equal(res.ok, true);
    };

    // Weekly 5 天真实序列
    ingestPoint(nowMs - 5 * DAY, 0.85, weekReset1, null, null);
    ingestPoint(nowMs - 4 * DAY, 0.62, weekReset1, null, null);
    ingestPoint(nowMs - 3 * DAY, 0.41, weekReset1, null, null);
    ingestPoint(nowMs - 2 * DAY + 30 * 60000, 1.0, weekReset2, null, null);
    ingestPoint(nowMs - 1 * DAY, 0.78, weekReset2, null, null);
    // 5h 近 18 小时真实序列（与当日 weekly 同时采）
    ingestPoint(nowMs - 12 * HOUR, null, null, 0.90, fiveReset1);
    ingestPoint(nowMs - 10 * HOUR, null, null, 0.55, fiveReset1);
    ingestPoint(nowMs - 7 * HOUR - 30 * 60000, null, null, 1.0, fiveReset2);
    ingestPoint(nowMs - 5 * HOUR, null, null, 0.70, fiveReset2);
    ingestPoint(nowMs - 2 * HOUR - 30 * 60000, null, null, 1.0, fiveReset3);
    ingestPoint(nowMs - 30 * 60000, 0.64, weekReset2, 0.76, fiveReset3);

    const summary = quotaLedgerMod.queryQuotaPeriodSummary({
      ...io,
      accountScopeKey: ACCT_SCOPE,
      windowKey: 'weekly',
      startDayYmd: formatDayUtc(nowMs - 30 * DAY),
      endDayYmd: formatDayUtc(nowMs)
    });
    assert.equal(summary.ok, true);
    assert.ok(summary.rawTimelineByWindow, '必须返回双窗口 rawTimelineByWindow');

    const wTl = summary.rawTimelineByWindow.weekly?.[POOL_MAIN];
    assert.ok(wTl, 'weekly rawTimelineByWindow 必须存在');
    assert.equal(wTl.firstObservedAtMs, nowMs - 5 * DAY);
    assert.equal(wTl.lastObservedAtMs, nowMs - 30 * 60000);
    assert.deepEqual(wTl.snapshots.map(s => s.pct), [85, 62, 41, 100, 78, 64]);
    assert.equal(wTl.verifiedResets.length, 1, '周窗口只应有唯一 1 次真实核实重置');
    assert.equal(wTl.verifiedResets[0].resetAtMs, weekReset1);
    assert.equal(wTl.verifiedResets[0].prevPct, 41);
    assert.equal(wTl.verifiedResets[0].nextPct, 100);
    assert.equal(wTl.verifiedResets[0].nextResetAtMs, weekReset2);

    const fTl = summary.rawTimelineByWindow['5h']?.[POOL_MAIN];
    assert.ok(fTl, '即使默认查 weekly，rawTimelineByWindow["5h"] 也必须同事务返回');
    assert.equal(fTl.firstObservedAtMs, nowMs - 12 * HOUR);
    assert.deepEqual(fTl.snapshots.map(s => s.pct), [90, 55, 100, 70, 100, 76]);
    assert.equal(fTl.verifiedResets.length, 2, '5h 窗口应准确识别 2 次真实重置');
    assert.deepEqual(fTl.verifiedResets.map(r => r.resetAtMs), [fiveReset1, fiveReset2]);

    // 校验 >1500 条同周期同值冗余心跳点压缩：变化点与跨周期重置点 100% 无损保留
    const compactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro1129-compact-'));
    try {
      const compactIo = { stateDir: compactDir, ledgerJsonPath: path.join(compactDir, 'pricing_ledger_v1.json'), tzOffsetMinutes: 0 };
      const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);
      const r1 = t0 + 7 * DAY;
      const r2 = r1 + 7 * DAY;
      // 写入 1600 条同周期 80% 冗余心跳（triggerKind='boundary' 绕过 5m 写去重），中间穿插 1 次变化(65%)与 1 次跨周期重置(100%)
      for (let i = 0; i < 800; i++) {
        quotaLedgerMod.ingestHostQuotaSnapshotToLedger({
          source: SOURCE, accountScopeKey: ACCT_SCOPE, fetchedAtMs: t0 + i * 60000, isFresh: true,
          pools: { [POOL_MAIN]: { source: SOURCE, buckets: { weekly: { source: SOURCE, remainingFraction: 0.8, resetAtMs: r1, precisionDecimals: 2 } } } }
        }, { ...compactIo, triggerKind: 'boundary' });
      }
      quotaLedgerMod.ingestHostQuotaSnapshotToLedger({
        source: SOURCE, accountScopeKey: ACCT_SCOPE, fetchedAtMs: t0 + 801 * 60000, isFresh: true,
        pools: { [POOL_MAIN]: { source: SOURCE, buckets: { weekly: { source: SOURCE, remainingFraction: 0.65, resetAtMs: r1, precisionDecimals: 2 } } } }
      }, { ...compactIo, triggerKind: 'boundary' });
      for (let i = 0; i < 800; i++) {
        quotaLedgerMod.ingestHostQuotaSnapshotToLedger({
          source: SOURCE, accountScopeKey: ACCT_SCOPE, fetchedAtMs: r1 + (i + 1) * 60000, isFresh: true,
          pools: { [POOL_MAIN]: { source: SOURCE, buckets: { weekly: { source: SOURCE, remainingFraction: 1.0, resetAtMs: r2, precisionDecimals: 2 } } } }
        }, { ...compactIo, triggerKind: 'boundary' });
      }
      const cSum = quotaLedgerMod.queryQuotaPeriodSummary({
        ...compactIo, accountScopeKey: ACCT_SCOPE, startDayYmd: '2026-12-01', endDayYmd: '2026-12-12'
      });
      const cTl = cSum.rawTimelineByWindow.weekly[POOL_MAIN];
      assert.ok(cTl.snapshots.length <= 10, `1601 条冗余心跳应压缩到极简首尾锚点 (actual=${cTl.snapshots.length})`);
      assert.deepEqual(cTl.snapshots.map(s => s.pct), [80, 80, 65, 100, 100], '数值变化点(65%)与重置点(100%)以及首尾锚点 100% 无损保留');
      assert.equal(cTl.verifiedResets.length, 1);
      assert.equal(cTl.verifiedResets[0].prevPct, 65);
      assert.equal(cTl.verifiedResets[0].nextPct, 100);
    } finally {
      fs.rmSync(compactDir, { recursive: true, force: true });
    }

    // 校验 lib/meter-accounts.js 多账号配额刷新自动归集写入隔离目录 quota_boundary_snapshots
    const acctDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro1129-acct-'));
    try {
      const mgr = accountsMod.createAccountsManager({
        stateDir: acctDir,
        directBackupAccountQuotaQueryEnabled: true,
        now: () => nowMs
      });
      const email = 'backup.real@example.invalid';
      const synced = mgr.syncActiveHostQuotaSnapshot({
        ok: true,
        fetchedAtMs: nowMs - 2 * HOUR,
        snapshot: {
          fetchedAtMs: nowMs - 2 * HOUR,
          pools: [{
            poolKey: POOL_MAIN,
            sourceType: 'quota_summary_and_configs',
            buckets: [
              { windowKey: 'weekly', remainingFraction: 0.72, fractionSource: 'fraction', resetAtMs: weekReset2 },
              { windowKey: '5h', remainingFraction: 0.84, fractionSource: 'fraction', resetAtMs: fiveReset3 }
            ]
          }]
        }
      }, email, { nowMs: nowMs - 2 * HOUR });
      assert.ok(synced?.accountScopeKey);
      const refreshed = await mgr.refreshAccountQuota(email, {
        nowMs,
        manual: true,
        mockQuotaSnapshot: {
          fetchedAtMs: nowMs,
          pools: [{
            poolKey: POOL_MAIN,
            sourceType: 'quota_summary_and_configs',
            buckets: [
              { windowKey: 'weekly', remainingFraction: 0.68, fractionSource: 'fraction', resetAtMs: weekReset2 },
              { windowKey: '5h', remainingFraction: 0.79, fractionSource: 'fraction', resetAtMs: fiveReset3 }
            ]
          }]
        }
      });
      assert.equal(refreshed.ok, true);
      const acctSummary = quotaLedgerMod.queryQuotaPeriodSummary({
        stateDir: acctDir,
        ledgerJsonPath: path.join(acctDir, 'pricing_ledger_v1.json'),
        tzOffsetMinutes: 0,
        accountScopeKey: synced.accountScopeKey,
        startDayYmd: formatDayUtc(nowMs - 2 * DAY),
        endDayYmd: formatDayUtc(nowMs)
      });
      assert.deepEqual(acctSummary.rawTimelineByWindow.weekly[POOL_MAIN].snapshots.map(s => s.pct), [72, 68]);
      assert.deepEqual(acctSummary.rawTimelineByWindow['5h'][POOL_MAIN].snapshots.map(s => s.pct), [84, 79]);
    } finally {
      fs.rmSync(acctDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('测试 1B：remember() 自动清洗历史 estimated 假重置条目且绝不从历史 Token rows 捏造重置', () => {
  const store = new Map();
  const nowMs = Date.UTC(2026, 11, 22, 12, 0, 0);
  const key = 'ag-usage-resets-v1:' + ACCT_SCOPE;
  // 预埋污染的历史 estimated: true 假重置与 1 条真实重置
  store.set(key, JSON.stringify({
    last: {},
    events: [
      { pool: `${POOL_MAIN}:week`, resetAtMs: nowMs - 20 * DAY, prevRemainingPct: null, nextResetAtMs: nowMs - 13 * DAY, estimated: true },
      { pool: `${POOL_MAIN}:week`, resetAtMs: nowMs - 13 * DAY, prevRemainingPct: null, nextResetAtMs: nowMs - 6 * DAY, estimated: true },
      { pool: `${POOL_MAIN}:week`, resetAtMs: nowMs - 2 * DAY, prevRemainingPct: 41, nextResetAtMs: nowMs + 5 * DAY, estimated: false }
    ]
  }));
  const api = createUsageBillingCenter({
    storage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
    preferences: () => ({})
  });
  const limits = [{
    pool: `${POOL_MAIN}:week`, key: POOL_MAIN, label: 'Gemini', kind: 'week',
    remaining: 64, start: nowMs - 2 * DAY, end: nowMs + 5 * DAY, valid: true
  }];
  // 传入 25 天前到 6 天前的历史 Token 调用 rows
  const oldRows = Array.from({ length: 40 }, (_, i) => ({
    pool: POOL_MAIN, ts: nowMs - (25 - i * 0.45) * DAY, tokens: 500000
  }));
  const book = api.remember(ACCT_SCOPE, limits, nowMs, oldRows, [], null);
  assert.equal(book.events.length, 1, '清洗假重置后只应保留 1 条真实观测重置');
  assert.equal(book.events[0].estimated, false);
  assert.equal(book.events[0].resetAtMs, nowMs - 2 * DAY);
  const persisted = JSON.parse(store.get(key));
  assert.equal(persisted.events.filter(e => e.estimated === true).length, 0, '持久化缓存必须同步剔除所有 estimated 假重置');
});

test('测试 2A：runWithFeedback 自动识别自带 SVG/刷新按钮，绝不注入第二个 ::before 半圆转圈', async () => {
  assert.match(
    uiFeedback.AG_UI_FEEDBACK_CSS,
    /\.ag-refresh-btn::before[\s\S]*?\[data-ag-refresh-spin\]::before[\s\S]*?\.is-spin-once::before\s*\{[\s\S]*?content:\s*none\s*!important;[\s\S]*?display:\s*none\s*!important;/,
    '公共 CSS 必须对 .ag-refresh-btn / [data-ag-refresh-spin] / .is-spin-once 禁用 ::before 伪元素转圈'
  );

  const makeRefreshBtn = ({ withSvg = false, withRefreshClass = false, withPhAttr = false, withSpinOnce = false } = {}) => {
    const attrs = new Map();
    if (withPhAttr) attrs.set('data-ag-ph-action', 'refresh');
    const cls = new Set();
    if (withRefreshClass) cls.add('ag-refresh-btn');
    if (withSpinOnce) cls.add('is-spin-once');
    return {
      textContent: '刷新数据',
      disabled: false,
      dataset: {},
      children: withSvg ? [{ tagName: 'SVG' }] : [],
      querySelector(sel) {
        if (withSvg && /\bsvg\b/i.test(sel)) return { tagName: 'SVG' };
        return null;
      },
      matches(sel) {
        if (withPhAttr && sel.includes('[data-ag-ph-action="refresh"]')) return true;
        return false;
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      classList: {
        add(c) { cls.add(c); },
        remove(c) { cls.delete(c); },
        contains(c) { return cls.has(c); }
      }
    };
  };

  for (const cfg of [
    { withSvg: true },
    { withRefreshClass: true },
    { withPhAttr: true },
    { withSpinOnce: true }
  ]) {
    const btn = makeRefreshBtn(cfg);
    let hasSpinnerDuringLoad = null;
    await uiFeedback.runWithFeedback(btn, async () => {
      hasSpinnerDuringLoad = btn.getAttribute('data-ag-fb-has-spinner');
      return { ok: true };
    }, { preserveChildren: true, silent: true });
    assert.equal(hasSpinnerDuringLoad, 'true', `加载期间必须设置 data-ag-fb-has-spinner="true" (${JSON.stringify(cfg)})`);
    assert.equal(btn.getAttribute('data-ag-fb-has-spinner'), null, '加载完成后应清理 data-ag-fb-has-spinner');
  }
});

test('测试 1C & 2B（真实 Chromium 端到端）：仅真实 SQLite 快照区间出柱零假 100% + 刷新数据按钮单转圈与计费页实时联动', { timeout: 60000 }, async (t) => {
  const browserProbe = findBrowserExecutable();
  if (!browserProbe.path) {
    t.skip('未检测到本机 Chrome/Edge，跳过真浏览器 E2E 测试');
    return;
  }

  // 先用真实 SQLite 生成真实的 queryQuotaPeriodSummary 结果，端到端喂给浏览器渲染
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro1129-e2e-db-'));
  const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
  const io = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };
  const nowMs = Date.now();
  const weekReset1 = nowMs - 2 * DAY;
  const weekReset2 = weekReset1 + 7 * DAY;
  const fiveReset1 = nowMs - 7 * HOUR;
  const fiveReset2 = fiveReset1 + 5 * HOUR;
  const fiveReset3 = fiveReset2 + 5 * HOUR;

  const pushRealSnap = (ts, weeklyFrac, weeklyReset, fiveFrac, fiveReset) => {
    const buckets = {};
    if (weeklyFrac != null) buckets.weekly = { source: SOURCE, remainingFraction: weeklyFrac, resetAtMs: weeklyReset, precisionDecimals: 2 };
    if (fiveFrac != null) buckets['5h'] = { source: SOURCE, remainingFraction: fiveFrac, resetAtMs: fiveReset, precisionDecimals: 2 };
    const r = quotaLedgerMod.ingestHostQuotaSnapshotToLedger({
      source: SOURCE, accountScopeKey: ACCT_SCOPE, fetchedAtMs: ts, isFresh: true,
      pools: { [POOL_MAIN]: { source: SOURCE, buckets } }
    }, { ...io, triggerKind: 'boundary' });
    assert.equal(r.ok, true);
  };

  // 仅从 5 天前开始采集真实 weekly 快照（含唯一 1 次真实重置）
  pushRealSnap(nowMs - 5 * DAY, 0.85, weekReset1, null, null);
  pushRealSnap(nowMs - 4 * DAY, 0.62, weekReset1, null, null);
  pushRealSnap(nowMs - 3 * DAY, 0.41, weekReset1, null, null);
  pushRealSnap(nowMs - 2 * DAY + 30 * 60000, 1.0, weekReset2, null, null);
  pushRealSnap(nowMs - 1 * DAY, 0.78, weekReset2, null, null);
  // 近 12 小时采集真实 5h 快照
  pushRealSnap(nowMs - 11 * HOUR, null, null, 0.88, fiveReset1);
  pushRealSnap(nowMs - 9 * HOUR, null, null, 0.52, fiveReset1);
  pushRealSnap(nowMs - 6 * HOUR - 30 * 60000, null, null, 1.0, fiveReset2);
  pushRealSnap(nowMs - 4 * HOUR, null, null, 0.70, fiveReset2);
  pushRealSnap(nowMs - 1 * HOUR - 30 * 60000, null, null, 1.0, fiveReset3);
  pushRealSnap(nowMs - 20 * 60000, 0.64, weekReset2, 0.76, fiveReset3);

  const initialLedgerSummary = quotaLedgerMod.queryQuotaPeriodSummary({
    ...io,
    accountScopeKey: ACCT_SCOPE,
    windowKey: 'weekly',
    startDayYmd: formatDayUtc(nowMs - 35 * DAY),
    endDayYmd: formatDayUtc(nowMs + DAY)
  });

  // 刷新后追加一条最新 SQLite 快照，用于验证「刷新数据」真实重拉最新 SQLite 账本
  pushRealSnap(nowMs - 5 * 60000, 0.60, weekReset2, 0.72, fiveReset3);
  const refreshedLedgerSummary = quotaLedgerMod.queryQuotaPeriodSummary({
    ...io,
    accountScopeKey: ACCT_SCOPE,
    windowKey: 'weekly',
    startDayYmd: formatDayUtc(nowMs - 35 * DAY),
    endDayYmd: formatDayUtc(nowMs + DAY)
  });

  const corePath = path.join(__dirname, '..', 'lib', 'meter-core.js');
  const rendererPath = path.join(__dirname, '..', 'lib', 'meter-renderer.js');
  const htmlContent = createHostFixtureHtml()
    .replace("themeMode: 'auto'", "profileHomeEnabled:true,themeMode: 'auto'")
    .replace('</style>', '.settings-modal-container { width:1160px;height:calc(100vh - 92px) } </style>');

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(corePath));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererPath));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pro1129-e2e-'));
  const chromeProc = spawn(browserProbe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,960',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 8000);
      const onData = chunk => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(tm); resolve(m[1]); }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });
    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 960, deviceScaleFactor: 1, mobile: false });
    await waitForPageReady(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav'))`);

    await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      const now = ${nowMs};
      const DAY = ${DAY};
      const HOUR = ${HOUR};
      const scope = ${JSON.stringify(ACCT_SCOPE)};
      const initialLedger = ${JSON.stringify(initialLedgerSummary)};
      const refreshedLedger = ${JSON.stringify(refreshedLedgerSummary)};

      // 预埋脏的 estimated: true 假历史重置到 localStorage，验证页面自动过滤剔除
      localStorage.setItem('ag-usage-resets-v1:' + scope, JSON.stringify({
        last: {},
        events: [
          { pool: 'shared_gemini_main:week', resetAtMs: now - 22 * DAY, prevRemainingPct: null, nextResetAtMs: now - 15 * DAY, estimated: true },
          { pool: 'shared_gemini_main:week', resetAtMs: now - 15 * DAY, prevRemainingPct: null, nextResetAtMs: now - 8 * DAY, estimated: true }
        ]
      }));

      let refreshedFlag = false;
      const makeSnap = (wFrac, fFrac, ts) => ({
        fetchedAtMs: ts,
        syncState: 'fresh',
        pools: [{
          poolKey: 'shared_gemini_main',
          remainingFraction: fFrac,
          buckets: [
            { windowKey: '5h', remainingFraction: fFrac, resetAtMs: ${fiveReset3} },
            { windowKey: 'weekly', remainingFraction: wFrac, resetAtMs: ${weekReset2} }
          ]
        }]
      });
      let curSnap = makeSnap(0.64, 0.76, now - 20 * 60000);

      // 构造 25 天前~6 天前的旧 Token 调用记录（故意在这些日子无配额快照）
      const labels = [scope, 'sess-old-1', 'Gemini Neon', 'High', 'shared_gemini_main', 'chat'];
      const calls = [];
      for (let d = 25; d >= 6; d--) {
        calls.push([now - d * DAY, 0, 1, 2, 3, 4, 1, 2_000_000, 500_000, 150_000, 1.2, 0, 2, [2, 1, 0, 0], 110, 5]);
      }
      const payload = {
        usageBilling: { labels, calls, titles: { 'sess-old-1': '25天前旧会话' } },
        summary: { grandTotalTokens: 53_000_000 },
        accountScopeKey: scope,
        quotaLedger: initialLedger,
        planStatus: { status: 'identified', tierName: 'Google AI Pro', tierKey: 'pro', officialPriceMonthly: 19.99, email: 'real@example.com' },
        crossSessionInsights: { sessionArchives: [] }
      };

      const makeOverview = () => ({
        ok: true,
        activeAccountEmail: 'real@example.com',
        accounts: [{
          email: 'real@example.com',
          isActive: true,
          accountScopeKey: scope,
          hasRefreshToken: true,
          tierName: 'Google AI Pro',
          quotaSnapshot: curSnap,
          lastQuotaUpdatedAtMs: curSnap.fetchedAtMs
        }],
        quotaIntervals: []
      });

      window.__pro1129Metrics = {
        tokenHistoryCalls: 0,
        quotaRefreshCalls: 0,
        quotaLedgerCalls: 0
      };
      contextMeterAPI.getAccountsOverview = async () => makeOverview();
      contextMeterAPI.getQuotaLedger = async () => {
        window.__pro1129Metrics.quotaLedgerCalls += 1;
        return refreshedFlag ? refreshedLedger : initialLedger;
      };
      contextMeterAPI.getTokenHistory = async () => {
        window.__pro1129Metrics.tokenHistoryCalls += 1;
        await new Promise(r => setTimeout(r, 120));
        return { ok: true, data: { ...payload, quotaLedger: refreshedFlag ? refreshedLedger : initialLedger } };
      };
      contextMeterAPI.accountsAction = async (...args) => {
        if (args[0] === 'refresh_quota' || args[0]?.action === 'refresh_quota') {
          window.__pro1129Metrics.quotaRefreshCalls += 1;
          await new Promise(r => setTimeout(r, 180));
          refreshedFlag = true;
          curSnap = makeSnap(0.60, 0.72, now - 5 * 60000);
          return { ok: true, overview: makeOverview() };
        }
        return { ok: true, overview: makeOverview() };
      };
      contextMeterAPI.getQuota = async () => {
        window.__pro1129Metrics.quotaRefreshCalls += 1;
        await new Promise(r => setTimeout(r, 180));
        refreshedFlag = true;
        curSnap = makeSnap(0.60, 0.72, now - 5 * 60000);
        return { ok: true, data: { snapshot: curSnap, accountScopeKey: scope } };
      };

      api.setTokenHistoryForTest(payload);
      api.setPlanStatusForTest(payload.planStatus);
      api.setQuotaSnapshotForTest({ snapshot: curSnap, accountScopeKey: scope });
      api.openPersonalProfileHome({ subtab: 'usage-billing' });
    })()`);

    await waitForPageReady(cdp, `Boolean(document.querySelector('#ag-profile-home-page .ag-ph-billing')?.shadowRoot?.querySelector('.bh-canvas'))`);
    await new Promise(r => setTimeout(r, 250));

    // 断言 1：周视图（30 天）在 25 天前~6 天前（无底层快照区间）全部 pct === null，0 根假 100% 蓝柱，仅 1 条真实重置线；过去 30 天重置历史 0 条 estimated 假记录
    const weekAudit = await cdp.evaluate(`(async () => {
      const billingHost = document.querySelector('#ag-profile-home-page .ag-ph-billing');
      const q = sel => billingHost.shadowRoot.querySelector(sel);
      const qa = sel => Array.from(billingHost.shadowRoot.querySelectorAll(sel));
      q('[data-action="period:week"]').click();
      await new Promise(r => setTimeout(r, 120));
      const c = q('.bh-canvas');
      const firstObservedTs = ${nowMs - 5 * DAY};
      const oldZoneBars = c.pg.bars.filter(b => b.end < firstObservedTs);
      const oldZoneNonNull = oldZoneBars.filter(b => b.pct != null);
      const recentZoneBars = c.pg.bars.filter(b => b.end >= firstObservedTs && b.pct != null);
      const capEl = q('.bh-c');
      const observedFromAttr = Number(capEl?.getAttribute('data-observed-from') || 0);
      const capText = capEl?.textContent?.trim() || '';

      // 切换重置历史到「过去 30 天」
      q('[data-action="schedule:past"]').click();
      await new Promise(r => setTimeout(r, 60));
      const histRows = qa('.hist-row').map(el => el.textContent.trim());
      const storedBook = JSON.parse(localStorage.getItem('ag-usage-resets-v1:' + ${JSON.stringify(ACCT_SCOPE)}) || '{}');
      const estimatedInStorage = (storedBook.events || []).filter(e => e.estimated === true).length;

      // 切换回 5H 视图验证 5h 双窗口真实快照与真实重置线
      q('[data-action="period:five"]').click();
      await new Promise(r => setTimeout(r, 100));
      const c5 = q('.bh-canvas');
      const firstFiveTs = ${nowMs - 11 * HOUR};
      const old5NonNull = c5.pg.bars.filter(b => b.end < firstFiveTs && b.pct != null).length;
      const recent5NonNull = c5.pg.bars.filter(b => b.end >= firstFiveTs && b.pct != null).length;
      const resets5 = c5.pg.resets.length;

      return {
        totalBars: c.pg.bars.length,
        oldZoneCount: oldZoneBars.length,
        oldZoneNonNullCount: oldZoneNonNull.length,
        recentZoneCount: recentZoneBars.length,
        recentPcts: recentZoneBars.map(b => Math.round(b.pct)),
        weekResetsCount: c.pg.resets.length,
        observedFromAttr,
        capText,
        histRows,
        estimatedInStorage,
        old5NonNull,
        recent5NonNull,
        resets5
      };
    })()`);

    assert.equal(weekAudit.totalBars, 64);
    assert.ok(weekAudit.oldZoneCount >= 40, '30 天轴中 25 天前~6 天前应占大多数时间桶');
    assert.equal(weekAudit.oldZoneNonNullCount, 0, '无底层配额快照区间所有桶必须 pct === null（0 根假 100% 蓝柱）');
    assert.ok(weekAudit.recentZoneCount >= 6, '近 5 天真实采样区间应渲染真实数据柱');
    assert.ok(weekAudit.recentPcts.includes(85) && weekAudit.recentPcts.includes(41) && weekAudit.recentPcts.includes(64),
      '近 5 天真实采样百分比必须准确还原: ' + JSON.stringify(weekAudit.recentPcts));
    assert.equal(weekAudit.weekResetsCount, 1, '周视图必须仅绘制那唯一 1 条真实重置虚线');
    assert.equal(weekAudit.observedFromAttr, nowMs - 5 * DAY, '副标题必须记录真实最早采样时间');
    assert.equal(weekAudit.estimatedInStorage, 0, 'localStorage 中不得残留任何 estimated 假重置记录');
    assert.ok(weekAudit.histRows.length >= 1 && weekAudit.histRows.every(t => !/推算|Estimated/i.test(t)),
      '重置历史记录「过去 30 天」0 条 estimated 假记录: ' + JSON.stringify(weekAudit.histRows));
    assert.equal(weekAudit.old5NonNull, 0, '5H 视图早于最早真实采样的桶必须全部留空');
    assert.ok(weekAudit.recent5NonNull >= 5 && weekAudit.resets5 === 2,
      '5H 视图必须基于真实 rawTimelineByWindow["5h"] 绘制真实柱子与 2 条真实重置线: ' + JSON.stringify(weekAudit));

    // 断言 2：点击个人主页右上角「刷新数据」按钮：零双转圈（data-ag-fb-has-spinner="true" + ::before content === none + 单一 SVG 动画）且同步触发配额刷新 + quotaLedger 重拉
    const refreshAudit = await cdp.evaluate(`(async () => {
      const btn = document.querySelector('#ag-profile-home-page [data-ag-ph-action="refresh"]');
      const svg = btn.querySelector('svg');
      const before = { ...window.__pro1129Metrics };

      btn.click();
      await new Promise(r => setTimeout(r, 40));

      const during = {
        hasSpinnerAttr: btn.getAttribute('data-ag-fb-has-spinner'),
        fbLoadingAttr: btn.getAttribute('data-ag-fb-loading'),
        isSpinOnce: btn.classList.contains('is-spin-once'),
        beforeContent: getComputedStyle(btn, '::before').content,
        beforeDisplay: getComputedStyle(btn, '::before').display,
        svgAnimCount: svg.getAnimations ? svg.getAnimations().length : 0
      };

      // 等待刷新与最新 SQLite quotaLedger 重拉完成
      await new Promise(r => setTimeout(r, 750));
      const after = { ...window.__pro1129Metrics };
      const billingHost = document.querySelector('#ag-profile-home-page .ag-ph-billing');
      const bigVal = billingHost.shadowRoot.querySelector('.bh-v')?.textContent?.trim() || '';

      return { before, during, after, bigVal };
    })()`);

    assert.equal(refreshAudit.during.hasSpinnerAttr, 'true', '点击刷新数据期间必须标记 data-ag-fb-has-spinner="true"');
    assert.equal(refreshAudit.during.fbLoadingAttr, 'true', '点击刷新数据期间必须进入加载态');
    assert.equal(refreshAudit.during.isSpinOnce, true, '刷新按钮必须启用整圈旋转类 .is-spin-once');
    assert.equal(refreshAudit.during.beforeContent, 'none', '::before 伪元素必须为 none，严禁出现双转圈');
    assert.equal(refreshAudit.during.beforeDisplay, 'none', '::before 伪元素 display 必须为 none');
    assert.equal(refreshAudit.during.svgAnimCount, 1, '只允许单一整圈旋转动画驱动按钮内唯一的 <svg> 图标');
    assert.ok(refreshAudit.after.tokenHistoryCalls > refreshAudit.before.tokenHistoryCalls, '刷新数据必须同步触发 Token 账本刷新');
    assert.ok(refreshAudit.after.quotaRefreshCalls > refreshAudit.before.quotaRefreshCalls, '刷新数据必须同步触发底层实时配额拉取');
    assert.ok(refreshAudit.after.quotaLedgerCalls > refreshAudit.before.quotaLedgerCalls, '刷新数据必须清缓存并重拉最新 SQLite quotaLedger');
    assert.equal(refreshAudit.bigVal, '72%', '刷新完成后计费页应实时更新为最新底层配额读数 (5H 72%)');
  } finally {
    try { if (cdp) cdp.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    try { server.close(); } catch { }
    await new Promise(r => setTimeout(r, 250));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); } catch { }
    try { fs.rmSync(stateDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); } catch { }
  }
});
