'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ledger = require('../lib/meter-quota-ledger');
const storage = require('../lib/meter-storage');
const liveI18n = require('../lib/live-i18n');

const SOURCE = 'host_quota_summary';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function atUtc(hour, min = 0, day = 21) {
  return Date.UTC(2026, 11, day, hour, min, 0);
}

function createMockRuntimeEnv(initial = {}) {
  return {
    init: Boolean(initial.init),
    hasHotUpdate: initial.hasHotUpdate !== false,
    meta: initial.meta ? { ...initial.meta } : null,
    config: initial.config ? { ...initial.config } : null,
    contextMeterActive: initial.contextMeterActive !== false,
    isHostPage: initial.isHostPage !== false,
    evalCalls: 0,
    openedClients: 0,
    closedClients: 0
  };
}

function makeStatefulCdpFactory(envByWs) {
  const stats = { opened: 0, closed: 0, evals: 0 };
  const factory = async (wsUrl) => {
    const env = envByWs.get(wsUrl);
    if (!env) throw new Error(`unknown mock wsUrl: ${wsUrl}`);
    stats.opened++;
    env.openedClients++;
    let isClosed = false;
    return {
      wsUrl,
      async evaluateValue(expression) {
        stats.evals++;
        env.evalCalls++;
        if (expression.includes('isHostPage:')) {
          return {
            init: env.init,
            hasHotUpdate: env.hasHotUpdate,
            meta: env.meta ? { ...env.meta } : null,
            config: env.config ? { ...env.config } : null,
            contextMeterActive: env.contextMeterActive,
            isHostPage: env.isHostPage
          };
        }
        if (expression.includes('i18nActive:')) {
          const chineseActive = Boolean(
            env.init && (!env.config || (env.config.enabled !== false && env.config.language !== 'en'))
          );
          return {
            i18nActive: env.init,
            chineseActive,
            mode: env.meta?.mode || (env.init ? 'preload-or-external' : null),
            buildHash: env.meta?.buildHash || null,
            configSig: env.meta?.configSig || null,
            dictEntries: env.meta?.dictEntries || null,
            contextMeterActive: env.contextMeterActive
          };
        }
        if (expression.includes('const brandOnly =')) {
          const cfgMatch = expression.match(/const nextCfg = (\{.*?\});/);
          const sigMatch = expression.match(/const nextSig = ("[^"]*");/);
          if (cfgMatch) env.config = JSON.parse(cfgMatch[1]);
          if (sigMatch && env.meta) env.meta.configSig = JSON.parse(sigMatch[1]);
          return {
            init: env.init,
            meta: env.meta ? { ...env.meta } : null,
            contextMeterActive: env.contextMeterActive
          };
        }
        const hashMatch = expression.match(/buildHash:\s*("[^"]+")/);
        const sigMatch = expression.match(/configSig:\s*("[^"]+")/);
        const entriesMatch = expression.match(/dictEntries:\s*(\d+)/);
        const cfgMatch = expression.match(/var _cfg = (\{.*?\});/);
        const wasInit = env.init;
        env.init = true;
        env.hasHotUpdate = true;
        if (cfgMatch) env.config = JSON.parse(cfgMatch[1]);
        env.meta = {
          mode: 'cdp-runtime',
          source: 'bundled-i18n',
          dictEntries: entriesMatch ? Number(entriesMatch[1]) : 0,
          buildHash: hashMatch ? JSON.parse(hashMatch[1]) : null,
          configSig: sigMatch ? JSON.parse(sigMatch[1]) : null,
          injectedAt: Date.now()
        };
        return {
          init: true,
          hotUpdated: wasInit,
          reloadRequired: false,
          meta: { ...env.meta },
          contextMeterActive: env.contextMeterActive
        };
      },
      close() {
        if (!isClosed) {
          isClosed = true;
          stats.closed++;
          env.closedClients++;
        }
      }
    };
  };
  return { factory, stats };
}

test('R21-07A: shouldAuditPersistedRows 与 exportQuotaLedgerJson 透传 windowKey 避免 5h 账本误判全表重放', (t) => {
  const ACCOUNT = 'acct_r21_pro4_5h';
  const POOL = 'shared_gemini_main';
  const DAY = '2026-12-21';

  const healthy5hRows = [
    { day_ymd: DAY, slot_idx: 0, consumed_pp: 45, sample_count: 2, start_fraction: 1.0, end_fraction: 0.55, reset_crossed: 0, first_ts_ms: atUtc(0, 10), last_ts_ms: atUtc(4, 30), updated_at_ms: atUtc(4, 30) },
    { day_ymd: DAY, slot_idx: 1, consumed_pp: 40, sample_count: 2, start_fraction: 1.0, end_fraction: 0.60, reset_crossed: 1, first_ts_ms: atUtc(6, 10), last_ts_ms: atUtc(10, 30), updated_at_ms: atUtc(10, 30) },
    { day_ymd: DAY, slot_idx: 2, consumed_pp: 45, sample_count: 2, start_fraction: 1.0, end_fraction: 0.55, reset_crossed: 1, first_ts_ms: atUtc(12, 10), last_ts_ms: atUtc(16, 30), updated_at_ms: atUtc(16, 30) },
    { day_ymd: DAY, slot_idx: 3, consumed_pp: 40, sample_count: 2, start_fraction: 1.0, end_fraction: 0.60, reset_crossed: 1, first_ts_ms: atUtc(18, 10), last_ts_ms: atUtc(22, 30), updated_at_ms: atUtc(22, 30) }
  ];

  const watermarkMs = atUtc(23, 0);
  assert.equal(ledger.shouldAuditPersistedRows(healthy5hRows, watermarkMs, '5h'), false);
  assert.equal(ledger.shouldAuditPersistedRows(healthy5hRows, watermarkMs, 'weekly'), true);

  const excessive5hRows = [
    ...healthy5hRows,
    { day_ymd: DAY, slot_idx: 4, consumed_pp: 350, sample_count: 2, start_fraction: 1.0, end_fraction: 0.5, reset_crossed: 1, first_ts_ms: atUtc(22, 40), last_ts_ms: atUtc(22, 50), updated_at_ms: atUtc(22, 50) }
  ];
  assert.equal(ledger.shouldAuditPersistedRows(excessive5hRows, watermarkMs, '5h'), true);

  const stateDir = makeTempDir('ag-r21-pro4-5h-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
  const opts = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };

  const make5hSnap = (ts, frac, resetAtMs) => ({
    isFresh: true,
    source: SOURCE,
    accountScopeKey: ACCOUNT,
    fetchedAtMs: ts,
    pools: {
      [POOL]: {
        source: SOURCE,
        buckets: {
          '5h': { remainingFraction: frac, resetAtMs, source: SOURCE, precisionDecimals: 4 }
        }
      }
    }
  });

  const seq = [
    [atUtc(0, 10), 1.00, atUtc(5, 0)],
    [atUtc(4, 30), 0.55, atUtc(5, 0)],
    [atUtc(6, 10), 0.60, atUtc(11, 0)],
    [atUtc(12, 10), 0.55, atUtc(17, 0)],
    [atUtc(18, 10), 0.60, atUtc(23, 0)]
  ];
  for (const [ts, frac, rst] of seq) {
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(make5hSnap(ts, frac, rst), opts).ok, true);
  }

  const dbPath = storage.getPricingLedgerSqlitePath(ledgerJsonPath);
  const rw = new DatabaseSync(dbPath);
  try {
    rw.prepare(`UPDATE quota_boundary_snapshots
      SET remaining_fraction = 0.05
      WHERE account_scope_key = ? AND pool_key = ? AND window_key = '5h' AND sampled_at_ms = ?`).run(ACCOUNT, POOL, atUtc(18, 10));
  } finally {
    rw.close();
  }

  const exportedClean = JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: ACCOUNT }));
  const slot3Clean = exportedClean.slots.find(s => s.window_key === '5h' && s.day_ymd === DAY && s.slot_idx === 3);
  assert.ok(slot3Clean);
  assert.equal(slot3Clean.consumed_pp, 40);

  const rwDirty = new DatabaseSync(dbPath);
  try {
    rwDirty.prepare(`UPDATE quota_slot_ledger
      SET consumed_pp = 150
      WHERE account_scope_key = ? AND pool_key = ? AND window_key = '5h' AND day_ymd = ? AND slot_idx = 3`).run(ACCOUNT, POOL, DAY);
  } finally {
    rwDirty.close();
  }

  const exportedRepaired = JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: ACCOUNT }));
  const slot3Repaired = exportedRepaired.slots.find(s => s.window_key === '5h' && s.day_ymd === DAY && s.slot_idx === 3);
  assert.ok(slot3Repaired);
  assert.equal(slot3Repaired.consumed_pp, 95);
});

test('R21-07B: claude-opus-4-7 及其思考变体准确归入 shared_3p_pool 且周容量统计与既有池输出完全兼容', (t) => {
  const variants = [
    'claude-opus-4-7',
    'claude-opus-4.7',
    'claude-opus-4-7-thinking',
    'claude-opus-4-7-thinking-high',
    'Claude Opus 4.7 (Thinking)',
    'claude-4-7-opus-thinking'
  ];
  for (const model of variants) {
    assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model }), 'shared_3p_pool');
  }

  const stateDir = makeTempDir('ag-r21-pro4-opus47-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const ACCOUNT = 'acct_r21_pro4_3p';
  const POOL = 'shared_3p_pool';
  const DAY = '2026-12-21';
  const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
  const opts = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };
  const resetAt = atUtc(12, 0, 28);

  storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
    upserts: [
      { key: 'opus47-1', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(1, 30), model: 'claude-opus-4-7', inputTokens: 1000, outputTokens: 0, totalTokens: 1000 } },
      { key: 'opus47-think', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(2, 30), model: 'claude-opus-4-7-thinking-high', inputTokens: 1000, outputTokens: 0, totalTokens: 1000 } }
    ]
  });

  const pushSnap = (ts, frac) => {
    const res = ledger.ingestHostQuotaSnapshotToLedger({
      isFresh: true,
      source: SOURCE,
      accountScopeKey: ACCOUNT,
      fetchedAtMs: ts,
      pools: {
        [POOL]: {
          source: SOURCE,
          buckets: {
            weekly: { remainingFraction: frac, resetAtMs: resetAt, source: SOURCE, precisionDecimals: 4 }
          }
        }
      }
    }, opts);
    assert.equal(res.ok, true);
  };

  pushSnap(atUtc(1, 0), 1.0);
  pushSnap(atUtc(2, 0), 0.90);
  pushSnap(atUtc(3, 0), 0.80);

  const summary = ledger.queryQuotaPeriodSummary({
    ...opts,
    accountScopeKey: ACCOUNT,
    startDayYmd: DAY,
    endDayYmd: DAY
  });
  assert.equal(summary.ok, true);
  const cap = summary.byPool[POOL].weeklyCapacity;
  assert.equal(cap.matchedTokens, 2000);
  assert.equal(cap.matchedPp, 20);
  assert.equal(cap.pricedPp, 20);
  assert.equal(cap.approxTotalTokens, 10000);

  const eqMap = Object.fromEntries(cap.models.map(m => [m.modelKey, m.equivalentTokens]));
  assert.equal(eqMap['claude-opus-4-7'], 10000);
  assert.equal(eqMap['claude-opus-5-5'], 12500);
  assert.equal(eqMap['claude-sonnet-5-5'], 25000);

  const compatDir = makeTempDir('ag-r21-pro4-opus55-compat-');
  t.after(() => fs.rmSync(compatDir, { recursive: true, force: true }));
  const compatJson = path.join(compatDir, 'pricing_ledger_v1.json');
  const compatOpts = { stateDir: compatDir, ledgerJsonPath: compatJson, tzOffsetMinutes: 0 };
  storage.upsertSqliteLedgerCallsSync(compatJson, {
    upserts: [
      { key: 'opus55-only', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(1, 30), model: 'claude-opus-5-5', inputTokens: 1000, outputTokens: 0, totalTokens: 1000 } }
    ]
  });
  for (const [ts, frac] of [[atUtc(1, 0), 1.0], [atUtc(2, 0), 0.90]]) {
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger({
      isFresh: true,
      source: SOURCE,
      accountScopeKey: ACCOUNT,
      fetchedAtMs: ts,
      pools: {
        [POOL]: {
          source: SOURCE,
          buckets: {
            weekly: { remainingFraction: frac, resetAtMs: resetAt, source: SOURCE, precisionDecimals: 4 }
          }
        }
      }
    }, compatOpts).ok, true);
  }
  const compatSummary = ledger.queryQuotaPeriodSummary({
    ...compatOpts,
    accountScopeKey: ACCOUNT,
    startDayYmd: DAY,
    endDayYmd: DAY
  });
  assert.deepEqual(
    compatSummary.byPool[POOL].weeklyCapacity.models.map(m => m.modelKey),
    ['claude-sonnet-5-5', 'claude-opus-5-5']
  );
});

test('R21-07C: CDP 热汉化按 targetId + sameOrigin + buildSignature 缓存，SPA 切会话与双栏 ?focused= 零建连，跨 Origin / 重建 / 存活标记缺失立刻穿透重注', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const wsPage1 = 'ws://127.0.0.1:58321/devtools/page/spa-1';
  const wsPage2 = 'ws://127.0.0.1:58321/devtools/page/spa-2';
  const wsPlugin = 'ws://127.0.0.1:58321/devtools/page/plugin-1';
  const env1 = createMockRuntimeEnv({ init: false });
  const env2 = createMockRuntimeEnv({ init: false });
  const envPlugin = createMockRuntimeEnv({ init: false });
  const { factory, stats } = makeStatefulCdpFactory(new Map([
    [wsPage1, env1],
    [wsPage2, env2],
    [wsPlugin, envPlugin]
  ]));

  let activeTarget = {
    id: 'spa-1',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/11111111-1111-1111-1111-111111111111?focused=left',
    webSocketDebuggerUrl: wsPage1
  };
  const cfg = { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true };
  const discover = async () => ({ port: 58321, pages: [activeTarget], allPages: [] });

  const r1 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.injectedCount, 1);
  assert.equal(stats.opened, 1);

  activeTarget = {
    id: 'spa-1',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/22222222-2222-2222-2222-222222222222?focused=right#bottom',
    webSocketDebuggerUrl: wsPage1
  };
  const r2 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.skippedCount, 1);
  assert.equal(r2.targets[0].url, 'http://127.0.0.1:41000/c/22222222-2222-2222-2222-222222222222');
  assert.equal(stats.opened, 1);
  assert.equal(stats.evals, 2);

  const p1 = await liveI18n.probeRuntimeI18nTargets({
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(p1.activeTargets, 1);
  assert.equal(stats.opened, 2);

  activeTarget = {
    id: 'spa-1',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/33333333-3333-3333-3333-333333333333?focused=left',
    webSocketDebuggerUrl: wsPage1
  };
  const p2 = await liveI18n.probeRuntimeI18nTargets({
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(p2.activeTargets, 1);
  assert.equal(p2.targets[0].url, 'http://127.0.0.1:41000/c/33333333-3333-3333-3333-333333333333');
  assert.equal(stats.opened, 2);

  activeTarget = {
    id: 'spa-1',
    type: 'page',
    url: 'http://127.0.0.1:41001/c/33333333-3333-3333-3333-333333333333',
    webSocketDebuggerUrl: wsPage1
  };
  env1.init = false;
  env1.meta = null;
  const rCrossOrigin = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(rCrossOrigin.ok, true);
  assert.equal(rCrossOrigin.injectedCount, 1);
  assert.equal(stats.opened, 3);

  activeTarget = {
    id: 'spa-2',
    type: 'page',
    url: 'http://127.0.0.1:41001/c/33333333-3333-3333-3333-333333333333',
    webSocketDebuggerUrl: wsPage2
  };
  const rRebuilt = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(rRebuilt.ok, true);
  assert.equal(rRebuilt.injectedCount, 1);
  assert.equal(stats.opened, 4);

  env2.init = false;
  env2.meta = null;
  const pLost = await liveI18n.probeRuntimeI18nTargets({
    force: true,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(pLost.activeTargets, 0);
  assert.equal(stats.opened, 5);

  const rHealed = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(rHealed.ok, true);
  assert.equal(rHealed.injectedCount, 1);
  assert.equal(stats.opened, 6);

  activeTarget = {
    id: 'spa-2',
    type: 'page',
    url: 'http://127.0.0.1:41001/c/44444444-4444-4444-4444-444444444444',
    webSocketDebuggerUrl: wsPage2,
    alive: false
  };
  env2.init = false;
  env2.meta = null;
  const rAliveHintMiss = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(rAliveHintMiss.ok, true);
  assert.equal(rAliveHintMiss.injectedCount, 1);
  assert.equal(stats.opened, 7);

  activeTarget = {
    id: 'spa-2',
    type: 'page',
    url: 'http://127.0.0.1:41001/c/55555555-5555-5555-5555-555555555555?focused=left',
    webSocketDebuggerUrl: wsPage2
  };
  const cfgBrandChanged = { enabled: true, language: 'zh-CN', brandTitle: 'translated', shouldInject: true };
  const rBrandChange = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgBrandChanged,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(rBrandChange.ok, true);
  assert.equal(rBrandChange.injectedCount, 1);
  assert.equal(rBrandChange.targets[0].brandRefreshed, true);
  assert.equal(stats.opened, 8);

  let pluginUrl = 'plugin://agy--inspector/panel/a?tab=1';
  const discoverPlugin = async () => ({
    port: 58321,
    pages: [],
    allPages: [{ id: 'plugin-1', type: 'iframe', url: pluginUrl, webSocketDebuggerUrl: wsPlugin }]
  });
  const rp1 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discoverPlugin,
    _createCdpClient: factory
  });
  assert.equal(rp1.ok, true);
  assert.equal(rp1.injectedCount, 1);
  assert.equal(stats.opened, 9);

  pluginUrl = 'plugin://agy--inspector/panel/b?tab=2';
  const rp2 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discoverPlugin,
    _createCdpClient: factory
  });
  assert.equal(rp2.ok, true);
  assert.equal(rp2.skippedCount, 1);
  assert.equal(stats.opened, 9);

  pluginUrl = 'plugin://swarm--board/panel/b?tab=2';
  envPlugin.init = false;
  envPlugin.meta = null;
  const rpCross = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 3000,
    _discoverCdp: discoverPlugin,
    _createCdpClient: factory
  });
  assert.equal(rpCross.ok, true);
  assert.equal(rpCross.injectedCount, 1);
  assert.equal(stats.opened, 10);
  assert.equal(stats.closed, stats.opened);
});

test('R21-07D: 本地回环地址校验补齐 IPv6 ::1 / [::1] / 0:0:0:0:0:0:0:1 并拒绝非回环地址', () => {
  for (const okUrl of [
    'ws://127.0.0.1:58321/devtools/page/v4',
    'ws://localhost:58321/devtools/page/lh',
    'ws://[::1]:58321/devtools/page/v6-short',
    'wss://[::1]:58321/devtools/page/tls',
    'ws://[0:0:0:0:0:0:0:1]:58321/devtools/page/v6-full',
    'ws://[0000:0000:0000:0000:0000:0000:0000:0001]:58321/devtools/page/v6-padded'
  ]) {
    assert.equal(liveI18n.isLoopbackWsUrl(okUrl), true, okUrl);
  }

  for (const badUrl of [
    'wss://[::2]:58321/devtools/page/tls',
    'http://[::1]:58321/devtools/page/http',
    'ws://[::2]:58321/devtools/page/v6-other',
    'ws://[fe80::1]:58321/devtools/page/v6-linklocal',
    'ws://[2001:db8::1]:58321/devtools/page/v6-public',
    'ws://10.0.0.8:58321/devtools/page/v4-lan',
    '',
    null
  ]) {
    assert.equal(liveI18n.isLoopbackWsUrl(badUrl), false, String(badUrl));
  }

  const targets = liveI18n.collectLocalizationTargets({
    pages: [
      { id: 'v6-short', type: 'page', url: 'http://[::1]:41000/c/1', webSocketDebuggerUrl: 'ws://[::1]:58321/devtools/page/v6-short' },
      { id: 'v6-full', type: 'page', url: 'http://[::1]:41000/c/2', webSocketDebuggerUrl: 'ws://[0:0:0:0:0:0:0:1]:58321/devtools/page/v6-full' },
      { id: 'v6-bad', type: 'page', url: 'http://[::2]:41000/c/3', webSocketDebuggerUrl: 'ws://[::2]:58321/devtools/page/v6-bad' }
    ],
    allPages: [
      { id: 'v6-iframe', type: 'iframe', url: 'plugin://agy--inspector/', webSocketDebuggerUrl: 'ws://[::1]:58321/devtools/page/v6-iframe' }
    ]
  });

  assert.deepEqual(targets.map(item => item.id), ['v6-short', 'v6-full', 'v6-iframe']);
});
