'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const core = require('../lib/meter-core');
const quotaLedgerMod = require('../lib/meter-quota-ledger');
const { findBrowserExecutable, CdpClient } = require('./host-settings-browser-fixture');

const billingSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/usage-billing-center.js'), 'utf8');
const createUsageBillingCenter = new Function(`${billingSrc}; return createUsageBillingCenter`)();

const HOUR = 3600000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 20, 12, 0).getTime();
const POOL_MAIN = 'shared_gemini_main';
const POOL_3P = 'shared_3p_pool';
const ACCT_A = 'acct_aaaa111122223333';
const ACCT_B = 'acct_bbbb444455556666';

function mockT(key) {
  const map = {
    'usageBilling.title': 'Usage and billing',
    'usageBilling.subtitle': 'Track your usage and check limits',
    'usageBilling.account': 'Current account',
    'usageBilling.overview': 'Overview',
    'usageBilling.analytics': 'Analytics',
    'usageBilling.shared': 'Shared ledger',
    'usageBilling.detail': 'Local detail',
    'usageBilling.refresh': 'Refresh',
    'usageBilling.sync': 'Last sync',
    'usageBilling.plan': 'Current plan',
    'usageBilling.view': 'View plan',
    'usageBilling.month': 'Monthly',
    'usageBilling.value': '30-day API equivalent',
    'usageBilling.ratio': 'Value / price',
    'usageBilling.limits': 'Plan limits',
    'usageBilling.five': '5-hour limit',
    'usageBilling.week': 'Weekly limit',
    'usageBilling.fiveShort': '5H',
    'usageBilling.weekShort': '7D',
    'usageBilling.remaining': 'Remaining',
    'usageBilling.used': 'Used',
    'usageBilling.resetsIn': 'Resets in {time}',
    'usageBilling.last': 'Last reset',
    'usageBilling.today': 'Today',
    'usageBilling.pool': 'Shared pool',
    'usageBilling.poolPick': 'Quota pool',
    'usageBilling.trend': 'Recent plan usage',
    'usageBilling.trendSub': 'Remaining quota',
    'usageBilling.historyThrough': 'History through {time}',
    'usageBilling.now': 'Now',
    'usageBilling.history': 'Reset history',
    'usageBilling.upcoming': 'Upcoming',
    'usageBilling.past': 'Past 30 days',
    'usageBilling.estimate': 'Estimated',
    'usageBilling.more': 'Show more',
    'usageBilling.less': 'Show less',
    'usageBilling.low': 'Warn below 15%',
    'usageBilling.full': 'Badge when full',
    'usageBilling.empty': 'No data',
    'usageBilling.error': 'Error',
    'usageBilling.resetMark': 'Reset',
    'quotaActivity.capacity': 'Tokens per full weekly quota (unofficial estimate)',
    'quotaActivity.capacityCaveat': 'Unofficial estimate. Subscription usage may differ from API prices.',
    'composer.daily.rowTokens': 'Token',
    'ns.qStart.title': 'Auto-start the 7D timer (experimental)',
    'accounts.status.watching': 'Enabled · Watching',
    'ns.qProbe.ready': 'Enabled. The reset time is checked 15 seconds after sending.',
    'ns.qProbe.busy': 'Checking or saving…',
    'ns.qProbe.inCooldown': 'Cooling down',
    'ns.qProbe.cooldown': 'Cooldown until',
    'ns.qProbe.blocked': 'Paused'
  };
  return map[key] || key;
}

test('resolveWindowRate aligns weekly windows with authoritative quotaLedger.weeklyCapacity and rejects implausible or foreign values', () => {
  const api = createUsageBillingCenter({ t: mockT, locale: () => 'en-US' });
  const weekWin = {
    pool: `${POOL_MAIN}:week`, key: POOL_MAIN, label: 'Gemini', kind: 'week',
    remaining: 100, start: NOW - DAY, end: NOW + 6 * DAY, valid: true
  };
  const fiveWin = {
    pool: `${POOL_MAIN}:five`, key: POOL_MAIN, label: 'Gemini', kind: 'five',
    remaining: 100, start: NOW - HOUR, end: NOW + 4 * HOUR, valid: true
  };
  const active = { accountScopeKey: ACCT_A, isActive: true, tierCode: 'PRO' };
  const validLedger = {
    ok: true,
    accountScopeKey: ACCT_A,
    byPool: {
      [POOL_MAIN]: {
        dailyMap: {},
        weeklyCapacity: { tokensPerPp: 1200000, approxTotalTokens: 120000000, intervals: 4, matchedPp: 30 }
      }
    }
  };

  // 1. Authoritative weekly ledger capacity takes precedence over intervals / tier_ref on fresh weekly window
  const staleIntervals = [{
    accountScopeKey: ACCT_A, poolKey: POOL_MAIN, totalTokens: 50000000,
    bucketDeltas: { weekly: { startRemainingPct: 100, endRemainingPct: 80 } }
  }];
  const rLedger = api.resolveWindowRate({
    rows: [], now: NOW, intervals: staleIntervals, active, accounts: [active],
    price: { tierCode: 'PRO' }, quotaLedger: validLedger
  }, weekWin);
  assert.equal(rLedger.level, 2);
  assert.equal(rLedger.source, 'quota_ledger');
  assert.ok(Math.abs(rLedger.rate - 1 / 1200000) < 1e-12);

  // 2. Level 1 active-window consumption rate still wins over quotaLedger when available
  const activeWeekWin = { ...weekWin, remaining: 90 };
  const rL1 = api.resolveWindowRate({
    rows: [{ pool: POOL_MAIN, ts: NOW - 30 * 60000, tokens: 8000000 }],
    now: NOW, intervals: staleIntervals, active, accounts: [active],
    price: { tierCode: 'PRO' }, quotaLedger: validLedger
  }, activeWeekWin);
  assert.equal(rL1.level, 1);
  assert.ok(Math.abs(rL1.rate - 10 / 8000000) < 1e-12);

  // 3. 5H window never consumes weekly quotaLedger capacity (falls back to Level 4 tier ref)
  const rFive = api.resolveWindowRate({
    rows: [], now: NOW, intervals: [], active, accounts: [active],
    price: { tierCode: 'PRO' }, quotaLedger: validLedger
  }, fiveWin);
  assert.equal(rFive.level, 4);
  assert.equal(rFive.source, undefined);

  // 4. Implausible tokensPerPp (too small -> cap < 50k; too large -> cap > 50B; non-finite) falls back cleanly
  for (const badTpp of [10, 1e10, 0, -500, NaN, null]) {
    const badLedger = {
      ok: true, accountScopeKey: ACCT_A,
      byPool: { [POOL_MAIN]: { weeklyCapacity: { tokensPerPp: badTpp, approxTotalTokens: null } } }
    };
    const res = api.resolveWindowRate({
      rows: [], now: NOW, intervals: staleIntervals, active, accounts: [active],
      price: { tierCode: 'PRO' }, quotaLedger: badLedger
    }, weekWin);
    assert.equal(res.level, 2);
    assert.equal(res.source, undefined, `implausible tokensPerPp=${badTpp} must fall back to observedIntervalRate`);
    assert.ok(Math.abs(res.rate - 20 / 50000000) < 1e-12);
  }

  // 5. Foreign account's quotaLedger is strictly ignored (no cross-account leakage)
  const foreignLedger = { ...validLedger, accountScopeKey: ACCT_B };
  const rForeign = api.resolveWindowRate({
    rows: [], now: NOW, intervals: [], active, accounts: [active],
    price: { tierCode: 'PRO' }, quotaLedger: foreignLedger
  }, weekWin);
  assert.equal(rForeign.level, 4);
  assert.equal(rForeign.source, undefined);

  for (const patch of [{ accountScopeKey: null }, { accountScopeKey: 'alice@example.invalid' }, { windowKey: '5h' }]) {
    const rate = api.resolveWindowRate({
      rows: [], now: NOW, intervals: [], active: { ...active, email: 'alice@example.invalid' },
      accounts: [active], price: { tierCode: 'PRO' }, quotaLedger: { ...validLedger, ...patch }
    }, weekWin);
    assert.equal(rate.source, undefined, 'only the scoped weekly ledger can calibrate the current pool');
  }

  // 6. Missing/failed ledger falls back gracefully to Level 4
  const rAbsent = api.resolveWindowRate({
    rows: [], now: NOW, intervals: [], active, accounts: [active],
    price: { tierCode: 'PRO' }, quotaLedger: { ok: false }
  }, weekWin);
  assert.equal(rAbsent.level, 4);
});

test('billing preserves observed zeros, falls back to fractions and skips missing or malformed balances', () => {
  const api = createUsageBillingCenter({ t: mockT, locale: () => 'en-US' });
  const samples = api.collectLedgerBalanceSamples({
    recentSnapshots: [
      { ts: NOW - 9, remainingPct: null, remainingFraction: 0.93 },
      { ts: NOW - 8, remainingPct: '' },
      { ts: NOW - 7, remainingPct: false },
      { ts: NOW - 6, remainingPct: 0 },
      { ts: NOW - 5, remainingFraction: null },
      { ts: NOW - 4, remainingFraction: 0 }
    ],
    dailyMap: { today: { slots: [
      { samples: 1, firstTsMs: NOW - 3, startFraction: null, lastTsMs: NOW - 2, endFraction: '' },
      { samples: 1, firstTsMs: NOW - 1, startFraction: 0 }
    ] } }
  }, NOW - 10, NOW);
  assert.deepEqual(samples, [
    { ts: NOW - 9, pct: 93 }, { ts: NOW - 6, pct: 0 },
    { ts: NOW - 4, pct: 0 }, { ts: NOW - 1, pct: 0 }
  ]);
});

test('meter-quota-ledger exposes authoritative recentSnapshots and collectLedgerBalanceSamples filters estimated and future points', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave2-ledger-'));
  try {
    const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
    const baseMs = Date.UTC(2026, 11, 18, 2, 0);
    const resetMs = Date.UTC(2026, 11, 25, 2, 0);
    const snap = (offsetHours, remainingFraction) => ({
      source: 'host_quota_summary',
      accountScopeKey: ACCT_A,
      fetchedAtMs: baseMs + offsetHours * HOUR,
      isFresh: true,
      pools: {
        [POOL_MAIN]: {
          source: 'host_quota_summary',
          buckets: {
            weekly: { source: 'host_quota_summary', remainingFraction, resetAtMs: resetMs, precisionDecimals: 2 }
          }
        }
      }
    });
    assert.equal(quotaLedgerMod.ingestHostQuotaSnapshotToLedger(snap(0, 0.96), { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 }).ok, true);
    assert.equal(quotaLedgerMod.ingestHostQuotaSnapshotToLedger(snap(4, 0.91), { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 }).ok, true);
    assert.equal(quotaLedgerMod.ingestHostQuotaSnapshotToLedger(snap(12, 0.82), { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 }).ok, true);

    const summary = quotaLedgerMod.queryQuotaPeriodSummary({
      stateDir, ledgerJsonPath, tzOffsetMinutes: 0,
      accountScopeKey: ACCT_A, startDayYmd: '2026-12-18', endDayYmd: '2026-12-20'
    });
    assert.equal(summary.ok, true);
    const poolSummary = summary.byPool[POOL_MAIN];
    assert.ok(Array.isArray(poolSummary.recentSnapshots));
    assert.equal(poolSummary.recentSnapshots.length, 3);
    assert.deepEqual(poolSummary.recentSnapshots.map(s => s.remainingPct), [96, 91, 82]);

    // collectLedgerBalanceSamples rejects estimated, future, and out-of-range points
    const api = createUsageBillingCenter({ t: mockT, locale: () => 'en-US' });
    const filtered = api.collectLedgerBalanceSamples({
      recentSnapshots: [
        ...poolSummary.recentSnapshots,
        { ts: baseMs + 20 * HOUR, remainingPct: 70, estimated: true },
        { ts: baseMs + 100 * HOUR, remainingPct: 60 }, // future (> maxTs)
        { ts: baseMs + 6 * HOUR, remainingPct: 120 },  // invalid >100
        { ts: baseMs + 7 * HOUR, remainingPct: -5 }    // invalid <0
      ],
      dailyMap: {
        '2026-12-19': {
          slots: [
            { slotIdx: 0, samples: 0, estimated: true, firstTsMs: baseMs + 24 * HOUR, startFraction: 0.5 },
            { slotIdx: 1, samples: 2, estimated: false, firstTsMs: baseMs + 30 * HOUR, startFraction: 0.77, lastTsMs: baseMs + 31 * HOUR, endFraction: 0.75 }
          ]
        }
      }
    }, baseMs - DAY, baseMs + 48 * HOUR);
    assert.deepEqual(filtered.map(p => p.pct), [96, 91, 82, 77, 75]);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('real Chromium: async quotaLedger race/dispose safety, weekly capacity hints, balance enrichment, auto-start chips, and host theme contrast', { timeout: 60000 }, async (t) => {
  const probe = findBrowserExecutable();
  if (!probe.path) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; padding: 0; background: var(--ag-host-bg, #191919); color: var(--ag-host-fg, #ececef); font-family: system-ui, sans-serif; }
    #host { width: 760px; max-width: 100%; }
  </style></head><body><div id="host"></div><script src="/core.js"></script><script src="/activity.js"></script><script src="/billing.js"></script></body></html>`;

  const autoStartFixtures = {
    off: core.summarizeQuotaAutoStartStatus({
      config: { weeklyEnabled: false, enabledPools: [POOL_3P, POOL_MAIN] },
      cooldowns: [], audit: [], nowMs: NOW
    }),
    armed: core.summarizeQuotaAutoStartStatus({
      config: { weeklyEnabled: true, enabledPools: [POOL_MAIN, POOL_3P] },
      cooldowns: [], audit: [], nowMs: NOW
    }),
    cooldown: core.summarizeQuotaAutoStartStatus({
      config: { weeklyEnabled: true, enabledPools: [POOL_3P] },
      cooldowns: [{ poolKey: POOL_3P, windowKey: 'weekly', untilMs: NOW + 90 * 60000, reason: 'cooldown' }],
      audit: [], nowMs: NOW
    }),
    in_flight: core.summarizeQuotaAutoStartStatus({
      config: { weeklyEnabled: true, enabledPools: [POOL_3P] },
      cooldowns: [{ poolKey: POOL_3P, windowKey: 'weekly', untilMs: NOW + 120000, reason: 'in_flight' }],
      audit: [], nowMs: NOW
    }),
    paused: core.summarizeQuotaAutoStartStatus({
      config: { weeklyEnabled: true, enabledPools: [POOL_3P] },
      cooldowns: [{ poolKey: POOL_3P, windowKey: 'weekly', untilMs: NOW + 6 * HOUR, reason: 'circuit_open' }],
      audit: [], nowMs: NOW
    })
  };

  const server = http.createServer((req, res) => {
    if (req.url === '/core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(require.resolve('../lib/meter-core')));
      return;
    }
    if (req.url === '/activity.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(__dirname, '../src/renderer/quota-activity.js')));
      return;
    }
    if (req.url === '/billing.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(billingSrc + '\nwindow.createUsageBillingCenter = createUsageBillingCenter;');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave2-ub-'));
  const proc = spawn(probe.path, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`, '--window-size=1100,900', `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  try {
    // Edge on Windows can relaunch without inheriting stderr. Resolve the
    // ephemeral port from this test's profile and wait for our specific page.
    const portFile = path.join(userDataDir, 'DevToolsActivePort');
    let target;
    for (let i = 0; i < 120 && !target; i++) {
      await new Promise(r => setTimeout(r, 100));
      try {
        const debugPort = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
        if (!(debugPort > 0)) continue;
        const pages = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
        target = pages.find(p => p.type === 'page' && p.url === 'http://127.0.0.1:' + port + '/');
      } catch { /* The browser is still starting. */ }
    }
    assert.ok(target?.webSocketDebuggerUrl, 'billing test page must be available via CDP');
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evaluate('typeof window.createUsageBillingCenter === "function"');
      if (ready) break;
      await new Promise(r => setTimeout(r, 100));
    }

    const result = await cdp.evaluate(`(async () => {
      const HOUR = 3600000, DAY = 24 * HOUR;
      const now = ${NOW};
      const autoStartFixtures = ${JSON.stringify(autoStartFixtures)};
      const tMap = ${JSON.stringify({
        'usageBilling.title': 'Usage and billing',
        'usageBilling.subtitle': 'Track your usage and check limits',
        'usageBilling.account': 'Current account',
        'usageBilling.overview': 'Overview',
        'usageBilling.analytics': 'Analytics',
        'usageBilling.shared': 'Shared ledger',
        'usageBilling.detail': 'Local detail',
        'usageBilling.refresh': 'Refresh',
        'usageBilling.sync': 'Last sync',
        'usageBilling.plan': 'Current plan',
        'usageBilling.view': 'View plan',
        'usageBilling.month': 'Monthly',
        'usageBilling.value': '30-day API equivalent',
        'usageBilling.ratio': 'Value / price',
        'usageBilling.limits': 'Plan limits',
        'usageBilling.five': '5-hour limit',
        'usageBilling.week': 'Weekly limit',
        'usageBilling.fiveShort': '5H',
        'usageBilling.weekShort': '7D',
        'usageBilling.remaining': 'Remaining',
        'usageBilling.used': 'Used',
        'usageBilling.resetsIn': 'Resets in {time}',
        'usageBilling.last': 'Last reset',
        'usageBilling.today': 'Today',
        'usageBilling.pool': 'Shared pool',
        'usageBilling.poolPick': 'Quota pool',
        'usageBilling.trend': 'Recent plan usage',
        'usageBilling.trendSub': 'Remaining quota',
        'usageBilling.historyThrough': 'History through {time}',
        'usageBilling.now': 'Now',
        'usageBilling.history': 'Reset history',
        'usageBilling.upcoming': 'Upcoming',
        'usageBilling.past': 'Past 30 days',
        'usageBilling.estimate': 'Estimated',
        'usageBilling.more': 'Show more',
        'usageBilling.less': 'Show less',
        'usageBilling.low': 'Warn below 15%',
        'usageBilling.full': 'Badge when full',
        'usageBilling.empty': 'No data',
        'usageBilling.error': 'Error',
        'usageBilling.resetMark': 'Reset',
        'quotaActivity.capacity': 'Tokens per full weekly quota (unofficial estimate)',
        'quotaActivity.capacityCaveat': 'Unofficial estimate. Subscription usage may differ from API prices.',
        'composer.daily.rowTokens': 'Token',
        'ns.qStart.title': 'Auto-start the 7D timer (experimental)',
        'accounts.status.watching': 'Enabled · Watching',
        'ns.qProbe.ready': 'Enabled. The reset time is checked 15 seconds after sending.',
        'ns.qProbe.busy': 'Checking or saving…',
        'ns.qProbe.inCooldown': 'Cooling down',
        'ns.qProbe.cooldown': 'Cooldown until',
        'ns.qProbe.blocked': 'Paused'
      })};
      const t = k => tMap[k] || k;
      const acctA = {
        accountScopeKey: 'acct_aaaa111122223333', email: 'alice@example.com', isActive: true, tierCode: 'PRO',
        quotaSnapshot: {
          fetchedAtMs: now,
          pools: [
            {
              poolKey: 'shared_gemini_main',
              buckets: [
                { windowKey: '5h', remainingFraction: 0.85, resetAtMs: now + 3 * HOUR },
                { windowKey: 'weekly', remainingFraction: 0.72, resetAtMs: now + 5 * DAY }
              ]
            },
            {
              // Full & unstarted weekly pool (remaining=1, no resetAtMs)
              poolKey: 'shared_3p_pool',
              buckets: [
                { windowKey: 'weekly', remainingFraction: 1, resetAtMs: null }
              ]
            }
          ]
        }
      };
      const acctB = {
        accountScopeKey: 'acct_bbbb444455556666', email: 'bob@example.com', isActive: false, tierCode: 'ULTRA',
        quotaSnapshot: {
          fetchedAtMs: now,
          pools: [
            {
              poolKey: 'shared_gemini_main',
              buckets: [
                { windowKey: 'weekly', remainingFraction: 1, resetAtMs: null }
              ]
            }
          ]
        }
      };

      const resolvers = {};
      const ledgerCalls = [];
      let revision = 0, clock = now;
      let currentAutoStart = autoStartFixtures.off;

      const host = document.getElementById('host');
      const api = window.createUsageBillingCenter({
        t, locale: () => 'en-US', now: () => clock,
        getQuotaLedgerRevision: () => revision,
        preferences: () => ({}),
        read: () => ({
          accounts: [acctA, acctB],
          scope: acctA.accountScopeKey,
          snapshot: acctA.quotaSnapshot,
          plan: { tierName: 'Pro', officialPriceMonthly: 20 },
          intervals: [],
          raw: { usageBilling: { labels: [], calls: [] } },
          quotaAutoStart: currentAutoStart
        }),
        getQuotaLedger: (scopeKey) => {
          ledgerCalls.push(scopeKey);
          return new Promise(resolve => { (resolvers[scopeKey] ||= []).push(resolve); });
        }
      });

      const mounted = api.mount(host);
      const q = sel => host.shadowRoot.querySelector(sel);
      const qa = sel => [...host.shadowRoot.querySelectorAll(sel)];

      // 1. Default-off auto-start renders ZERO chips
      const offChips = qa('[data-ub-autostart-state]').length;
      await new Promise(r => setTimeout(r, 10));

      // 2. Race safety: switch to Account B before Account A resolves, resolve B, then resolve stale A
      q('[data-dd-toggle="account"]').click();
      q('[data-dd-pick="account"][data-value="acct_bbbb444455556666"]').click();
      await new Promise(r => setTimeout(r, 10));
      resolvers['acct_bbbb444455556666'].shift()({
        ok: true, accountScopeKey: 'acct_bbbb444455556666',
        byPool: { shared_gemini_main: { dailyMap: {}, weeklyCapacity: { tokensPerPp: 2500000, approxTotalTokens: 250000000 } } }
      });
      await new Promise(r => setTimeout(r, 30));
      const bobCapBeforeStaleA = q('[data-ub-weekly-cap="shared_gemini_main"]')?.textContent || '';

      // Now stale Account A resolves while user is viewing Account B
      resolvers['acct_aaaa111122223333'].shift()({
        ok: true, accountScopeKey: 'acct_aaaa111122223333',
        byPool: {
          shared_gemini_main: {
            dailyMap: {},
            recentSnapshots: [
              { ts: now - 10 * DAY, remainingPct: 60 },
              { ts: now - 1 * DAY, remainingPct: 80 }
            ],
            weeklyCapacity: { tokensPerPp: 1200000, approxTotalTokens: 120000000 }
          }
        }
      });
      await new Promise(r => setTimeout(r, 30));
      const bobCapAfterStaleA = q('[data-ub-weekly-cap="shared_gemini_main"]')?.textContent || '';

      // Switch back to Account A -> cached ledger renders immediately with capacity hint & 7D trend cap
      q('[data-dd-toggle="account"]').click();
      q('[data-dd-pick="account"][data-value="acct_aaaa111122223333"]').click();
      await new Promise(r => setTimeout(r, 30));
      const aliceCap = q('[data-ub-weekly-cap="shared_gemini_main"]')?.textContent || '';
      const aliceCapTitle = q('[data-ub-weekly-cap="shared_gemini_main"]')?.title || '';
      q('[data-action="period:week"]').click();
      const trendCap = q('[data-ub-trend-cap="shared_gemini_main"]')?.textContent || '';
      const bhCanvas = q('.bh-canvas');
      const weekBinsWithLedger = bhCanvas?.pg?.bars?.filter(b => b.pct != null && b.pct < 99).length || 0;

      // 3. Auto-start status chips: armed / cooldown / in_flight / paused on full & unstarted pool ONLY
      const chipStates = {};
      for (const label of ['armed', 'cooldown', 'in_flight', 'paused']) {
        currentAutoStart = autoStartFixtures[label];
        mounted.render();
        const chips = qa('[data-ub-autostart-state]');
        chipStates[label] = {
          count: chips.length,
          state: chips[0]?.getAttribute('data-ub-autostart-state') || null,
          pool: chips[0]?.getAttribute('data-ub-autostart-pool') || null,
          text: chips[0]?.textContent || '',
          startedPoolChip: q('[data-ub-autostart-pool="shared_gemini_main:week"]') ? true : false
        };
      }

      // The displayed percentage is rounded. A rendered 100% is not proof that the timer can start.
      const bucket = acctA.quotaSnapshot.pools[1].buckets[0];
      currentAutoStart = autoStartFixtures.armed;
      const eligible = [
        { remainingFraction: 0.996 },
        { remainingFraction: 0.99989 },
        { remainingFraction: 0.9999 },
        { remainingFraction: 1, resetAtMs: now + 8 * DAY },
        { remainingFraction: 1, resetAtMs: now - 1, hasResetTime: true },
        { remainingFraction: 1, hasResetTime: true },
        { remainingFraction: 1, disabled: true },
        { remainingFraction: 1.01 }
      ].map(fields => {
        acctA.quotaSnapshot.pools[1].buckets[0] = { ...bucket, ...fields };
        mounted.render();
        return Boolean(q('[data-ub-autostart-pool="shared_3p_pool:week"]'));
      });
      acctA.quotaSnapshot.pools[1].buckets[0] = bucket;
      currentAutoStart = autoStartFixtures.paused;
      mounted.render();

      // Multi-account guard: switching to non-active Account B must NOT display Account A's active auto-start chip
      q('[data-dd-toggle="account"]').click();
      q('[data-dd-pick="account"][data-value="acct_bbbb444455556666"]').click();
      const bobChipsCount = qa('[data-ub-autostart-state]').length;

      // Switch back to Account A and check theme contrast & 0px overflow across dark Slate (#2e3440) and light Warm Sepia (#f6efe4) at 340px & 760px
      q('[data-dd-toggle="account"]').click();
      q('[data-dd-pick="account"][data-value="acct_aaaa111122223333"]').click();
      const lum = (rgb) => {
        const m = rgb.match(/\\d+/g).map(Number);
        const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
      };
      const contrastRatio = (a, b) => {
        const l1 = lum(a), l2 = lum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const themeChecks = [];
      for (const [name, bg, fg, themeAttr] of [
        ['slate-dark', '#2e3440', '#eceff4', 'dark'],
        ['sepia-light', '#f6efe4', '#232329', 'light']
      ]) {
        host.setAttribute('data-theme', themeAttr);
        host.style.setProperty('--ag-host-bg', bg);
        host.style.setProperty('--ag-host-fg', fg);
        for (const w of [340, 760]) {
          host.style.width = w + 'px';
          mounted.render();
          const ub = q('.ub');
          const chip = q('.ub-as-chip');
          const cr = contrastRatio(getComputedStyle(chip).color, getComputedStyle(ub).backgroundColor);
          themeChecks.push({ name, w, overflow: Math.round(ub.scrollWidth - ub.clientWidth), contrast: Number(cr.toFixed(2)) });
        }
      }

      // A revision can arrive while the account chooser is open. Do not tear the
      // menu down, but flush the result as soon as it closes.
      const flush = () => new Promise(r => setTimeout(r, 20));
      const scope = acctA.accountScopeKey;
      const capText = () => q('[data-ub-weekly-cap="shared_gemini_main"]')?.textContent || '';
      const changed = { ok: true, windowKey: 'weekly', accountScopeKey: scope,
        byPool: { shared_gemini_main: { weeklyCapacity: { tokensPerPp: 31000000, approxTotalTokens: 3100000000 } } } };
      const before = ledgerCalls.length;
      revision++;
      mounted.render();
      mounted.render();
      await flush();
      const revisionReads = ledgerCalls.length - before;
      q('[data-dd-toggle="account"]').click();
      resolvers[scope].shift()?.(changed);
      await flush();
      const held = capText();
      const menuPreserved = !!q('.dd[data-open]');
      q('[data-dd-toggle="account"]').click();
      await flush();
      const afterMenu = capText();
      acctA.quotaSnapshot.fetchedAtMs += 500;
      mounted.render();
      await flush();
      const sampleReads = ledgerCalls.length - before;
      resolvers[scope].shift()?.({ ok: false });
      await flush();
      mounted.render();
      await flush();
      const earlyReads = ledgerCalls.length - before;
      clock += 31000;
      mounted.render();
      await flush();
      const retryReads = ledgerCalls.length - before;
      resolvers[scope].shift()?.(changed);
      await flush();
      const oldScope = acctA.accountScopeKey;
      acctA.accountScopeKey = '';
      mounted.render();
      await flush();
      const emailedAccount = ledgerCalls.some(s => s.includes('@'));
      acctA.accountScopeKey = oldScope;
      revision++;
      mounted.render();
      await flush();
      const cacheChecks = { revisionReads, menuPreserved, held, afterMenu, sampleReads, earlyReads, retryReads, emailedAccount };

      // 4. Dispose safety: destroy while a fresh refresh ledger promise is pending must not throw or re-render
      const callsBeforeDispose = ledgerCalls.length;
      mounted.destroy();
      let postDisposeErr = null;
      try {
        for (const list of Object.values(resolvers)) {
          while (list.length) list.shift()({ ok: true, byPool: {} });
        }
        await new Promise(r => setTimeout(r, 20));
      } catch (e) { postDisposeErr = String(e); }

      // 5. Fallback safety: mounting without deps.getQuotaLedger uses inline raw.quotaLedger with zero errors
      const syncHost = document.createElement('div');
      document.body.appendChild(syncHost);
      const syncApi = window.createUsageBillingCenter({
        t, locale: () => 'en-US', now: () => now,
        preferences: () => ({}),
        read: () => ({
          accounts: [acctA],
          scope: acctA.accountScopeKey,
          snapshot: acctA.quotaSnapshot,
          plan: { tierName: 'Pro', officialPriceMonthly: 20 },
          intervals: [],
          raw: {
            usageBilling: { labels: [], calls: [] },
            quotaLedger: {
              ok: true, accountScopeKey: acctA.accountScopeKey,
              byPool: { shared_gemini_main: { dailyMap: {}, weeklyCapacity: { tokensPerPp: 900000, approxTotalTokens: 90000000 } } }
            }
          }
        })
      });
      const syncMounted = syncApi.mount(syncHost);
      const syncInlineCap = syncHost.shadowRoot.querySelector('[data-ub-weekly-cap="shared_gemini_main"]')?.textContent || '';
      syncMounted.destroy();
      syncHost.remove();

      return {
        offChips, eligible, bobCapBeforeStaleA, bobCapAfterStaleA, aliceCap, aliceCapTitle, trendCap,
        weekBinsWithLedger, chipStates, bobChipsCount, themeChecks, postDisposeErr, callsBeforeDispose, syncInlineCap, cacheChecks
      };
    })()`);

    assert.equal(result.offChips, 0, 'off state must render zero auto-start chips');
    assert.deepEqual(result.eligible, [false, false, true, false, true, false, false, false]);
    assert.match(result.bobCapBeforeStaleA, /250M.*Token.*100%/);
    assert.equal(result.bobCapAfterStaleA, result.bobCapBeforeStaleA, 'stale Account A ledger must not overwrite Account B');
    assert.match(result.aliceCap, /120M.*Token.*100%/);
    assert.match(result.aliceCapTitle, /Unofficial estimate/);
    assert.match(result.trendCap, /120M/);
    assert.ok(result.weekBinsWithLedger >= 1, '30D balance curve incorporates authoritative ledger snapshots');
    assert.match(result.syncInlineCap, /90M.*Token.*100%/, 'inline raw.quotaLedger works without deps.getQuotaLedger');

    assert.deepEqual(result.chipStates.armed, {
      count: 1, state: 'armed', pool: 'shared_3p_pool:week', text: 'Enabled · Watching', startedPoolChip: false
    });
    assert.equal(result.chipStates.cooldown.state, 'cooldown');
    assert.match(result.chipStates.cooldown.text, /Cooling down/);
    assert.equal(result.chipStates.in_flight.state, 'in_flight');
    assert.equal(result.chipStates.paused.state, 'paused');
    assert.equal(result.bobChipsCount, 0, 'Account A active auto-start summary must not bleed onto Account B');
    for (const tc of result.themeChecks) {
      assert.equal(tc.overflow, 0, `${tc.name} @ ${tc.w}px must have 0px overflow`);
      assert.ok(tc.contrast >= 4.5, `${tc.name} @ ${tc.w}px chip text contrast ${tc.contrast} must be >= 4.5`);
    }
    assert.equal(result.postDisposeErr, null);
    const cache = result.cacheChecks;
    assert.deepEqual([cache.revisionReads, cache.sampleReads, cache.earlyReads, cache.retryReads], [1, 2, 2, 3]);
    assert.ok(cache.menuPreserved);
    assert.equal(cache.held, result.aliceCap);
    assert.match(cache.afterMenu, /3100M.*Token/);
    assert.equal(cache.emailedAccount, false);
  } finally {
    if (cdp) {
      try { await Promise.race([cdp.send('Browser.close'), new Promise(r => setTimeout(r, 750))]); } catch {}
      cdp.close();
    }
    if (proc.exitCode === null) {
      const exited = new Promise(resolve => proc.once('exit', resolve));
      await Promise.race([exited, new Promise(r => setTimeout(r, 1000))]);
      if (proc.exitCode === null) proc.kill();
    }
    server.close();
    await new Promise(r => setTimeout(r, 250));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  }
});
