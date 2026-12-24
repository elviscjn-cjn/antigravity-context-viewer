'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const core = require('../lib/meter-core');
const ledger = require('../lib/meter-quota-ledger');
const storage = require('../lib/meter-storage');
const liveI18n = require('../lib/live-i18n');
const nativeBin = require('../lib/native-bin');

const ROOT = path.resolve(__dirname, '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function atUtc(hour, min = 0, day = 21) {
  return Date.UTC(2026, 11, day, hour, min, 0);
}

test('R10-06: Gemini Helium 四档双向映射、官方定价、最大上下文窗口与成本有限非负硬防线', () => {
  const tiers = [
    ['MODEL_PLACEHOLDER_M556', 'gemini-helium-high', 'Gemini Helium (High)'],
    ['MODEL_PLACEHOLDER_M557', 'gemini-helium-medium', 'Gemini Helium (Medium)'],
    ['MODEL_PLACEHOLDER_M558', 'gemini-helium-low', 'Gemini Helium (Low)'],
    ['MODEL_PLACEHOLDER_M559', 'gemini-helium-xhigh', 'Gemini Helium (XHigh)']
  ];

  for (const [placeholder, modelId, label] of tiers) {
    assert.equal(core.resolvePlaceholderBidirectionalId(placeholder), modelId);
    assert.equal(core.resolvePlaceholderBidirectionalId(modelId), placeholder);
    assert.equal(core.normalizeModelId(placeholder), 'gemini-helium');
    assert.equal(core.normalizeModelId(modelId), 'gemini-helium');
    assert.equal(core.normalizeModelId(label), 'gemini-helium');
    assert.equal(core.getModelPoolKey(placeholder), 'gemini-helium');
    assert.equal(core.getModelPoolKey(modelId), 'gemini-helium');
    assert.equal(core.getSharedQuotaGroupKey(placeholder), 'shared_gemini_main');
    assert.equal(core.getSharedQuotaGroupKey(modelId), 'shared_gemini_main');
    assert.equal(core.lookupModelDisplayLabel({ modelExactId: placeholder }), label);
    assert.equal(core.lookupModelDisplayLabel({ modelExactId: modelId }), label);
    assert.equal(core.resolveModelMaxContextTokens(placeholder), 1000000);
    assert.equal(core.resolveModelMaxContextTokens(modelId), 1000000);
    assert.equal(
      core.resolveModelMaxContextTokens(placeholder, [{ modelId, maxTokens: 1500000 }]),
      1500000
    );
    assert.equal(
      core.resolveModelMaxContextTokens(modelId, [{ modelOrAlias: { model: placeholder }, maxTokens: 1200000 }]),
      1200000
    );
  }

  const heliumRules = core.getEffectivePricingRules('gemini-helium');
  assert.ok(Array.isArray(heliumRules) && heliumRules.length >= 1);
  assert.ok(Number.isFinite(heliumRules[0].inputPerMillion) && heliumRules[0].inputPerMillion > 0);
  assert.ok(Number.isFinite(heliumRules[0].outputPerMillion) && heliumRules[0].outputPerMillion > 0);
  assert.ok(Number.isFinite(heliumRules[0].cacheReadPerMillion) && heliumRules[0].cacheReadPerMillion >= 0);

  const heliumQuota = core.resolveModelQuota('MODEL_PLACEHOLDER_M556', [
    {
      modelId: 'gemini-helium-high',
      label: 'Gemini Helium (High)',
      quotaInfo: { remainingFraction: 0.72, resetTime: '2026-12-28T00:00:00Z' }
    }
  ]);
  assert.ok(heliumQuota);
  assert.equal(heliumQuota.poolKey, 'gemini-helium');
  assert.equal(heliumQuota.sharedGroupKey, 'shared_gemini_main');
  assert.equal(heliumQuota.remainingFraction, 0.72);

  const pooledKnownModels = [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-helium',
    'MODEL_PLACEHOLDER_M556',
    'MODEL_PLACEHOLDER_M557',
    'MODEL_PLACEHOLDER_M558',
    'MODEL_PLACEHOLDER_M559',
    'gemini-4-neon',
    'gemini-4-carbon',
    'gemini-4-argon',
    'claude-opus-5-5',
    'claude-sonnet-5-5'
  ];

  for (const model of pooledKnownModels) {
    const reqCost = core.calculateRequestApiCost({
      model,
      inputTokens: 100000,
      cacheReadTokens: 50000,
      outputTokens: 10000,
      date: '2026-12-25'
    });
    assert.equal(reqCost.isPriced, true, `model ${model} must be priced`);
    assert.equal(Number.isFinite(reqCost.costUSD) && reqCost.costUSD >= 0, true);

    const extremeCost = core.calculateRequestApiCost({
      model,
      inputTokens: Infinity,
      cacheReadTokens: NaN,
      outputTokens: -500,
      date: '2026-12-25'
    });
    assert.equal(extremeCost.isPriced, true);
    assert.equal(Number.isFinite(extremeCost.costUSD) && extremeCost.costUSD >= 0, true);

    const refCost = core.calculateReferenceModelCost(
      { inputTokens: 100000, cacheTokens: 50000, outputTokens: 10000 },
      model,
      { pricingDate: '2026-12-25' }
    );
    assert.equal(Number.isFinite(refCost.totalCostUSD) && refCost.totalCostUSD >= 0, true);
  }

  const gptOssCost = core.calculateRequestApiCost({
    model: 'GPT-OSS 120B (Medium)',
    inputTokens: 10000,
    outputTokens: 1000,
    date: '2026-12-25'
  });
  assert.equal(gptOssCost.isPriced, false);
  assert.equal(gptOssCost.modelKey, null);
});

test('R10-07A: 跨周期额度重置跳变按重置时刻拆分为重置前旧窗口未结算跌落与重置后新窗口首笔跌落两段加权分摊', () => {
  const ACCOUNT = 'acct_r10_07_split';
  const POOL = 'shared_gemini_main';
  const SOURCE = 'host_quota_summary';
  const DAY = '2026-12-21';

  const makeSample = (ts, frac, resetAtMs) => ({
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT,
    poolKey: POOL,
    windowKey: 'weekly',
    sampledAtMs: ts,
    remainingFraction: frac,
    resetAtMs,
    precisionDecimals: 4
  });

  const resetAt = atUtc(12, 0);
  const nextResetAt = atUtc(12, 0, 28);
  const prev = ledger.computeSnapshotTransition({
    prevCursor: null,
    nextSample: makeSample(atUtc(10, 0), 0.50, resetAt),
    tzOffsetMinutes: 0
  }).nextCursor;

  const splitRes = ledger.computeSnapshotTransition({
    prevCursor: prev,
    nextSample: makeSample(atUtc(20, 0), 0.80, nextResetAt),
    callWeightsBySlot: [
      { dayYmd: DAY, slotIdx: 1, weight: 1000 },
      { dayYmd: DAY, slotIdx: 2, weight: 1000 },
      { dayYmd: DAY, slotIdx: 3, weight: 3000 }
    ],
    tzOffsetMinutes: 0
  });

  assert.deepEqual(splitRes.slotDeltas, [
    { dayYmd: DAY, slotIdx: 1, deltaPp: 5, estimated: true, resetCrossed: false },
    { dayYmd: DAY, slotIdx: 2, deltaPp: 5, estimated: true, resetCrossed: true },
    { dayYmd: DAY, slotIdx: 3, deltaPp: 15, estimated: true, resetCrossed: false }
  ]);
  assert.equal(splitRes.slotDeltas.filter(d => d.resetCrossed).length, 1);

  const clampedPreRes = ledger.computeSnapshotTransition({
    prevCursor: prev,
    nextSample: makeSample(atUtc(20, 0), 0.80, nextResetAt),
    preResetCallWeights: [{ dayYmd: DAY, slotIdx: 1, weight: 50000 }],
    postResetCallWeights: [{ dayYmd: DAY, slotIdx: 3, weight: 1000 }],
    tzOffsetMinutes: 0
  });
  const prePart = clampedPreRes.slotDeltas.find(d => d.slotIdx === 1);
  const postPart = clampedPreRes.slotDeltas.find(d => d.slotIdx === 3);
  assert.equal(prePart.deltaPp, 50);
  assert.equal(prePart.resetCrossed, false);
  assert.equal(postPart.deltaPp, 20);
  assert.equal(postPart.resetCrossed, true);

  const stateDir = makeTempDir('ag-r10-07-db-');
  try {
    const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
    const opts = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };
    storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts: [
        { key: 'c-pre', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(11, 0), model: 'MODEL_PLACEHOLDER_M556', inputTokens: 1000, outputTokens: 0, totalTokens: 1000 } },
        { key: 'c-post-1', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(14, 0), model: 'MODEL_PLACEHOLDER_M557', inputTokens: 1000, outputTokens: 0, totalTokens: 1000 } },
        { key: 'c-post-2', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(19, 0), model: 'MODEL_PLACEHOLDER_M559', inputTokens: 3000, outputTokens: 0, totalTokens: 3000 } }
      ]
    });
    const makeSnap = (ts, frac, rst) => ({
      isFresh: true,
      source: SOURCE,
      accountScopeKey: ACCOUNT,
      fetchedAtMs: ts,
      pools: {
        [POOL]: {
          source: SOURCE,
          buckets: {
            weekly: { remainingFraction: frac, resetAtMs: rst, source: SOURCE, precisionDecimals: 4 }
          }
        }
      }
    });
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(atUtc(10, 0), 0.50, resetAt), opts).ok, true);
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(atUtc(20, 0), 0.80, nextResetAt), opts).ok, true);
    const summary = ledger.queryQuotaPeriodSummary({
      ...opts,
      accountScopeKey: ACCOUNT,
      startDayYmd: DAY,
      endDayYmd: DAY
    });
    assert.equal(summary.ok, true);
    const day = summary.byPool[POOL].dailyMap[DAY];
    assert.equal(day.slots[1].pp, 5);
    assert.equal(day.slots[2].pp, 5);
    assert.equal(day.slots[2].resetCrossed, true);
    assert.equal(day.slots[3].pp, 15);
    assert.equal(day.totalPp, 25);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('R10-07B: Helium / Carbon / Argon 池分类兜底与周容量样本集全覆盖且无 NaN', () => {
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M556' }), 'shared_gemini_main');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M557' }), 'shared_gemini_main');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M558' }), 'shared_gemini_main');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M559' }), 'shared_gemini_main');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'gemini-helium-xhigh' }), 'shared_gemini_main');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M427' }), 'shared_gemini_carbon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M437' }), 'shared_gemini_carbon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M438' }), 'shared_gemini_carbon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M667' }), 'shared_gemini_carbon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M418' }), 'shared_gemini_argon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M419' }), 'shared_gemini_argon');
  assert.equal(ledger.classifyLedgerCallQuotaPoolKey({ model: 'MODEL_PLACEHOLDER_M681' }), 'shared_gemini_argon');

  const stateDir = makeTempDir('ag-r10-07-cap-');
  try {
    const ACCOUNT = 'acct_r10_07_pools';
    const DAY = '2026-12-21';
    const SOURCE = 'host_quota_summary';
    const ledgerJsonPath = path.join(stateDir, 'pricing_ledger_v1.json');
    const opts = { stateDir, ledgerJsonPath, tzOffsetMinutes: 0 };
    const resetAt = atUtc(12, 0, 28);

    storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts: [
        { key: 'h-1', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(1, 30), model: 'MODEL_PLACEHOLDER_M556', inputTokens: 1000, outputTokens: 200, totalTokens: 1200 } },
        { key: 'h-2', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(2, 30), model: 'gemini-helium-medium', inputTokens: 2000, outputTokens: 400, totalTokens: 2400 } },
        { key: 'c-1', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(1, 30), model: 'MODEL_PLACEHOLDER_M427', inputTokens: 1500, outputTokens: 300, totalTokens: 1800 } },
        { key: 'a-1', value: { accountScopeKey: ACCOUNT, timestamp: atUtc(1, 30), model: 'MODEL_PLACEHOLDER_M418', inputTokens: 1500, outputTokens: 300, totalTokens: 1800 } }
      ]
    });

    const pushPoolSnap = (poolKey, ts, frac) => {
      const res = ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true,
        source: SOURCE,
        accountScopeKey: ACCOUNT,
        fetchedAtMs: ts,
        pools: {
          [poolKey]: {
            source: SOURCE,
            buckets: {
              weekly: { remainingFraction: frac, resetAtMs: resetAt, source: SOURCE, precisionDecimals: 4 }
            }
          }
        }
      }, opts);
      assert.equal(res.ok, true);
    };

    pushPoolSnap('shared_gemini_main', atUtc(1, 0), 1.0);
    pushPoolSnap('shared_gemini_main', atUtc(2, 0), 0.90);
    pushPoolSnap('shared_gemini_main', atUtc(3, 0), 0.70);

    const tq = require('../lib/meter-task-quota');
    const mkPriorEntry = (id, poolKey, bucketId) => {
      const norm = (ts, frac) => tq.normalizeHostQuotaSnapshot({
        fetchedAtMs: ts,
        accountScopeKey: ACCOUNT,
        ok: true,
        isFresh: true,
        pools: [{
          poolKey,
          sourceType: 'quota_summary_and_configs',
          buckets: [{ bucketId, windowKey: 'weekly', remainingFraction: frac, resetAtMs: resetAt }]
        }]
      }, { nowMs: ts, accountScopeKey: ACCOUNT });
      return tq.evaluateTaskQuotaDelta({
        startSnapshot: norm(atUtc(1, 0), 1.0),
        endSnapshot: norm(atUtc(2, 0), 0.90),
        nowMs: atUtc(2, 0),
        taskMeta: { taskId: id, sessionId: 's1', poolKey, accountScopeKey: ACCOUNT }
      });
    };
    const taskQuotaHistory = tq.buildTaskQuotaHistoryPayload({
      s1: [
        mkPriorEntry('t-carbon', 'shared_gemini_carbon', 'carbon-weekly-1'),
        mkPriorEntry('t-argon', 'shared_gemini_argon', 'argon-weekly-1')
      ]
    });
    fs.writeFileSync(path.join(stateDir, tq.TASK_QUOTA_HISTORY_FILE), JSON.stringify(taskQuotaHistory), 'utf8');

    const summary = ledger.queryQuotaPeriodSummary({
      ...opts,
      accountScopeKey: ACCOUNT,
      startDayYmd: DAY,
      endDayYmd: DAY
    });
    assert.equal(summary.ok, true);

    const mainCap = summary.byPool.shared_gemini_main.weeklyCapacity;
    assert.equal(mainCap.matchedTokens, 3600);
    assert.equal(mainCap.matchedPp, 30);
    assert.equal(mainCap.pricedPp, 30);
    assert.equal(Number.isSafeInteger(mainCap.approxTotalTokens) && mainCap.approxTotalTokens > 0, true);
    const heliumEntry = mainCap.models.find(m => m.modelKey === 'gemini-helium');
    assert.ok(heliumEntry && Number.isSafeInteger(heliumEntry.equivalentTokens) && heliumEntry.equivalentTokens > 0);

    const carbonCap = summary.byPool.shared_gemini_carbon.weeklyCapacity;
    assert.equal(carbonCap.matchedTokens, 1800);
    assert.equal(carbonCap.matchedPp, 10);
    assert.equal(carbonCap.priorIntervals, 1);

    const argonCap = summary.byPool.shared_gemini_argon.weeklyCapacity;
    assert.equal(argonCap.matchedTokens, 1800);
    assert.equal(argonCap.matchedPp, 10);
    assert.equal(argonCap.priorIntervals, 1);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('R10-07C: 午夜槽位边界定时器提前唤醒不跳过零点日切刷新，且单调槽位键去重防重入', () => {
  const powerMonitor = new EventEmitter();
  let now = atUtc(23, 55, 21);
  let nextCb = null;
  let lastDelay = 0;
  const fired = [];

  const clock = ledger.scheduleNextBoundaryTimer({
    granularity: 'daily',
    nowFn: () => now,
    tzOffsetMinutes: 0,
    powerMonitor,
    setTimer(fn, ms) {
      nextCb = fn;
      lastDelay = ms;
      return fn;
    },
    clearTimer(fn) {
      if (fn === nextCb) nextCb = null;
    },
    onBoundaryDue(slot) {
      fired.push({ dayYmd: slot.dayYmd, slotIdx: slot.slotIdx });
    }
  });

  assert.equal(lastDelay, 305000);

  now = atUtc(0, 0, 22) + 1000;
  nextCb();
  assert.deepEqual(fired, []);
  assert.equal(lastDelay, 4000);

  now = atUtc(0, 0, 22) + 4500;
  nextCb();
  assert.deepEqual(fired, []);
  assert.equal(lastDelay, 500);

  now = atUtc(0, 0, 22) + 5000;
  nextCb();
  assert.deepEqual(fired, [{ dayYmd: '2026-12-22', slotIdx: 0 }]);

  now = atUtc(0, 0, 22) + 3000;
  powerMonitor.emit('resume');
  assert.deepEqual(fired, [{ dayYmd: '2026-12-22', slotIdx: 0 }]);

  now = atUtc(0, 0, 22) + 6000;
  powerMonitor.emit('resume');
  assert.deepEqual(fired, [{ dayYmd: '2026-12-22', slotIdx: 0 }]);

  clock.dispose();
});

test('R10-08: 流式账本单条损坏 JSON 独立容错、非空纯对象校验与越界时间戳/整数安全钳制', () => {
  const dir = makeTempDir('ag-r10-08-');
  try {
    const file = path.join(dir, 'pricing_ledger_v1.json');
    const rawJson = [
      '{"version":"1.0.0","updatedAt":"2026-12-25T00:00:00.000Z","calls":{',
      '"good_1":{"callId":"good_1","model":"gemini-helium-high","timestamp":1766620800000,"stepIndex":2,"inputTokens":1200,"outputTokens":300,"totalTokens":1500},',
      '"corrupt_syntax":{"callId":"bad","broken":tru},',
      '"corrupt_null":null,',
      '"corrupt_array":[1,2,3],',
      '"corrupt_empty":{},',
      '"corrupt_prim":12345,',
      '"clamped_bounds":{"callId":"clamped_bounds","model":"gemini-helium-low","timestamp":9999999999999999999999,"timestampMs":-500,"stepIndex":9007199254740999,"inputTokens":-42,"outputTokens":1e30,"totalTokens":9007199254740991},',
      '"good_2":{"callId":"good_2","model":"gemini-4-neon","timestamp":1766620900000,"stepIndex":5,"inputTokens":800,"outputTokens":200,"totalTokens":1000}',
      '}}'
    ].join('\n');
    fs.writeFileSync(file, rawJson, 'utf8');

    const collected = [];
    const meta = storage.streamLedgerCallsSync(file, (key, entry) => {
      collected.push([key, entry]);
    });
    assert.equal(meta.totalCalls, 3);
    assert.equal(meta.skippedCorruptCalls, 5);
    assert.deepEqual(collected.map(([k]) => k), ['good_1', 'clamped_bounds', 'good_2']);

    const clamped = collected[1][1];
    assert.equal(clamped.timestamp, 8640000000000000 - 1);
    assert.equal(clamped.timestampMs, 0);
    assert.equal(clamped.stepIndex, 2147483647);
    assert.equal(clamped.inputTokens, 0);
    assert.equal(clamped.outputTokens, Number.MAX_SAFE_INTEGER);

    const streamed = storage.readLedgerJsonStreamingSync(file);
    assert.equal(Object.keys(streamed.calls).length, 3);
    assert.equal(streamed.calls.good_1.inputTokens, 1200);
    assert.equal(streamed.calls.good_2.outputTokens, 200);

    const cols = storage.extractSqliteCallRowColumns('clamped_bounds', {
      callId: 'clamped_bounds',
      timestamp: 1e30,
      stepIndex: 9e15,
      model: 'gemini-helium-high'
    });
    assert.equal(cols[3], 2147483647);
    assert.equal(cols[7], 8640000000000000 - 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R10-01A: live-i18n 仅屏蔽 0~50ms 写入窗口、空预探测关闭汉化正常热还原与多 iframe 受控并发探测', async (t) => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const tmpDir = makeTempDir('ag-r10-01-i18n-');
  t.after(() => {
    liveI18n.clearRuntimeI18nCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const dictPath = path.join(tmpDir, 'zh-CN.json');
  const runtimePath = path.join(tmpDir, 'i18n-runtime.js');
  fs.writeFileSync(dictPath, JSON.stringify({ exact: { Settings: '设置' } }), 'utf8');
  fs.writeFileSync(runtimePath, 'window.__AGY_I18N_INITIALIZED__ = true; window.__AGY_I18N_HOT_UPDATE__ = function(d, c){ window.__AGY_I18N_CONFIG__ = c; };', 'utf8');

  const futureDate = new Date(Date.now() + 60_000);
  fs.utimesSync(dictPath, futureDate, futureDate);
  fs.utimesSync(runtimePath, futureDate, futureDate);

  const cfgOn = { enabled: true, language: 'zh-CN', brandTitle: 'english' };
  const bFuture1 = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfgOn });
  const bFuture2 = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfgOn });
  assert.equal(bFuture1, bFuture2);
  assert.equal(liveI18n.getRuntimeI18nCacheStats().assetStatHits, 1);

  const recentDate = new Date(Date.now() - 10);
  fs.utimesSync(dictPath, recentDate, recentDate);
  fs.utimesSync(runtimePath, recentDate, recentDate);
  liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfgOn });
  assert.equal(liveI18n.getRuntimeI18nCacheStats().assetReads, 2);

  const cfgOff = { enabled: false, language: 'en', brandTitle: 'english', shouldInject: true };
  const offBundle = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfgOff });
  const target = {
    id: 'page-disable',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/1',
    webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/page-disable'
  };

  for (const preCase of [
    { name: 'null_config', pre: { init: true, hasHotUpdate: true, meta: { buildHash: offBundle.buildHash, configSig: '1:zh-CN:english' }, config: null, contextMeterActive: true, isHostPage: true } },
    { name: 'null_meta', pre: { init: true, hasHotUpdate: true, meta: null, config: null, contextMeterActive: true, isHostPage: true } },
    { name: 'null_pre', pre: null }
  ]) {
    let hotUpdateInvoked = false;
    let brandOnlySeen = false;
    let fullInjectInvoked = false;
    const factory = async () => ({
      async evaluateValue(expr) {
        if (expr.includes('isHostPage:')) return preCase.pre;
        if (expr.includes('const brandOnly =')) {
          if (expr.includes('const brandOnly = true;')) brandOnlySeen = true;
          if (expr.includes('window.__AGY_I18N_HOT_UPDATE__(null, nextCfg)')) hotUpdateInvoked = true;
          return {
            init: true,
            meta: { buildHash: offBundle.buildHash, configSig: offBundle.configSig },
            contextMeterActive: true
          };
        }
        fullInjectInvoked = true;
        return {
          init: true,
          hotUpdated: true,
          reloadRequired: false,
          meta: { buildHash: offBundle.buildHash, configSig: offBundle.configSig },
          contextMeterActive: true
        };
      },
      close() {}
    });

    const res = await liveI18n.injectRuntimeI18nTarget(target, offBundle, { _createCdpClient: factory });
    assert.equal(res.ok, true, `case ${preCase.name} must succeed`);
    assert.equal(brandOnlySeen, false, `case ${preCase.name} must not enter brandOnly path`);
    assert.equal(hotUpdateInvoked || fullInjectInvoked, true, `case ${preCase.name} must hot-restore`);
    assert.equal(res.hotUpdated, true, `case ${preCase.name} must report hotUpdated`);
  }

  let inFlight = 0;
  let peakConcurrency = 0;
  const iframes = Array.from({ length: 8 }, (_, idx) => ({
    id: `iframe-${idx}`,
    type: 'iframe',
    url: `plugin://swarm--panel-${idx}/`,
    webSocketDebuggerUrl: `ws://127.0.0.1:58321/devtools/page/iframe-${idx}`
  }));
  const t0 = Date.now();
  const probe = await liveI18n.probeRuntimeI18nTargets({
    probeConcurrency: 4,
    _discoverCdp: async () => ({ port: 58321, pages: [], allPages: iframes }),
    _createCdpClient: async (wsUrl) => ({
      async evaluateValue() {
        inFlight++;
        if (inFlight > peakConcurrency) peakConcurrency = inFlight;
        await new Promise(r => setTimeout(r, 45));
        inFlight--;
        return { i18nActive: true, chineseActive: true, mode: 'cdp-runtime', buildHash: 'abc', configSig: '1:zh-CN:english', dictEntries: 1, contextMeterActive: true };
      },
      close() {}
    })
  });
  const elapsedMs = Date.now() - t0;
  assert.equal(probe.totalTargets, 8);
  assert.equal(probe.activeTargets, 8);
  assert.deepEqual(probe.targets.map(x => x.id), iframes.map(x => x.id));
  assert.ok(peakConcurrency >= 2 && peakConcurrency <= 4, `peakConcurrency=${peakConcurrency}`);
  assert.ok(elapsedMs < 320, `bounded concurrent probe took ${elapsedMs}ms`);
});

test('R10-01B: native-bin StringDecoder 消除跨块中文路径乱码、超时二段强杀与权限错误短路', async () => {
  const cnKey = 'D:\\文档\\中文附件测试\\报告_第一版.pdf';
  const payloadBuf = Buffer.from(JSON.stringify({
    key: cnKey,
    chars: 512,
    bytes: 1024,
    low: 120,
    high: 200,
    status: 'ok'
  }), 'utf8');

  const zhUtf8Idx = payloadBuf.indexOf(Buffer.from('文档', 'utf8'));
  assert.ok(zhUtf8Idx > 0);
  const splitPoint = zhUtf8Idx + 1;
  const part1 = payloadBuf.subarray(0, splitPoint);
  const part2 = payloadBuf.subarray(splitPoint);

  const mockSpawnSplit = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => {
      setImmediate(() => {
        child.stdout.emit('data', part1);
        child.stdout.emit('data', part2);
        child.emit('close', 0);
      });
    };
    child.kill = () => {};
    return child;
  };

  const scanRes = await nativeBin.runNativeAttachmentScan(
    [{ key: cnKey }],
    { binPath: 'mock-bin', _spawn: mockSpawnSplit }
  );
  assert.equal(scanRes.length, 1);
  assert.equal(scanRes[0].key, cnKey);
  assert.equal(scanRes[0].status, 'ok');
  assert.equal(scanRes[0].chars, 512);

  const killSignals = [];
  const mockSpawnHung = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => {};
    child.kill = (sig) => {
      killSignals.push(sig || 'DEFAULT');
    };
    return child;
  };

  const t0 = Date.now();
  const timedOutRes = await nativeBin.runNativeAttachmentScan(
    [{ key: 'hung.pdf' }],
    { binPath: 'mock-bin', timeoutMs: 30, killGraceMs: 40, _spawn: mockSpawnHung }
  );
  assert.ok(Date.now() - t0 < 500);
  assert.deepEqual(killSignals, ['SIGTERM', 'SIGKILL']);
  assert.equal(timedOutRes[0].status, 'unknown');
  assert.match(timedOutRes[0].unknownParts[0], /超时/);

  const mockSpawnEacces = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => {
      setImmediate(() => {
        const err = new Error('permission denied');
        err.code = 'EACCES';
        child.emit('error', err);
      });
    };
    child.kill = () => {};
    return child;
  };
  await assert.rejects(
    () => nativeBin.runNativeAttachmentScan([{ key: 'a.pdf' }], { binPath: 'mock-bin', _spawn: mockSpawnEacces }),
    (err) => err && err.code === 'EACCES'
  );

  const epermFs = {
    lstatSync() {
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    }
  };
  const digestDenied = nativeBin.scanSessionTranscriptDigest('D:\\protected\\transcript.jsonl', { fs: epermFs });
  assert.equal(digestDenied.ok, false);
  assert.equal(digestDenied.error, 'permission_denied');

  const tmpDir = makeTempDir('ag-r10-01-perm-');
  try {
    nativeBin.clearNativeCaches();
    const fakeBin = path.join(tmpDir, 'acv-native.exe');
    const transcriptFile = path.join(tmpDir, 'transcript.jsonl');
    fs.writeFileSync(fakeBin, 'stub', 'utf8');
    fs.writeFileSync(transcriptFile, '{"type":"USER_INPUT"}\n', 'utf8');
    let execCalls = 0;
    const execPermDenied = (bin, args) => {
      if (args[0] === 'version') {
        return JSON.stringify({ name: 'acv-native', protocol: 1, capabilities: ['session-digest.v1'], parityPins: {} });
      }
      execCalls++;
      const err = new Error('EACCES');
      err.code = 'EACCES';
      throw err;
    };
    const r1 = nativeBin.scanSessionTranscriptDigest(transcriptFile, { binPath: fakeBin, _execFileSync: execPermDenied, noCache: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.engine, 'js-fallback');
    const r2 = nativeBin.scanSessionTranscriptDigest(transcriptFile, { binPath: fakeBin, _execFileSync: execPermDenied, noCache: true });
    assert.equal(r2.ok, true);
    assert.equal(r2.engine, 'js-fallback');
    assert.equal(execCalls, 1);
  } finally {
    nativeBin.clearNativeCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R10-02: 动态合并全局语言包并失效旧缓存，静态面板翻译先写后挂观察器实现二次 100% 命中', async () => {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const observers = [];
  class MicrotaskMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.active = false;
      this.pending = false;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
    notify() {
      if (!this.active || this.pending) return;
      this.pending = true;
      queueMicrotask(() => {
        this.pending = false;
        if (this.active) this.cb([], this);
      });
    }
  }
  function notifyObserversFor(root) {
    for (const obs of observers) {
      if (obs.active && obs.target === root) obs.notify();
    }
  }

  const sb = {
    console,
    Intl,
    Map,
    Set,
    WeakMap,
    WeakRef,
    Symbol,
    Object,
    Array,
    RegExp,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Date,
    MutationObserver: MicrotaskMutationObserver,
    window: {},
    globalThis: {}
  };
  sb.window = sb;
  sb.globalThis = sb;

  vm.runInNewContext(
    `${i18nSrc}
this.__R10_02__ = {
  t,
  tForLang,
  localizeDictForLang,
  translateUiPhrase,
  applyStaticPanelTranslations,
  setLang: (l) => { currentPanelLanguage = normalizePanelLanguage(l); },
  getCache: () => _staticI18nRootCache
};`,
    sb
  );

  const api = sb.__R10_02__;
  const triDict = {
    'zh-CN': { title: '中文标题' },
    'zh-TW': { title: '繁體標題' },
    en: { title: 'English Title' }
  };
  assert.equal(api.localizeDictForLang('ja', triDict, 'demoNs').title, 'English Title');
  assert.equal(api.tForLang('ja', 'deck.anatomy'), 'Context Anatomy');

  sb.globalThis.__AG_IDE_PANEL_LOCALES__ = {
    ja: {
      'deck.anatomy': 'コンテキスト解剖',
      'demoNs.title': '日本語タイトル v1',
      __phrases__: { 'English Title': '日本語フレーズ' }
    }
  };
  assert.equal(api.tForLang('ja', 'deck.anatomy'), 'コンテキスト解剖');
  assert.equal(api.localizeDictForLang('ja', triDict, 'demoNs').title, '日本語タイトル v1');

  sb.globalThis.__AG_IDE_PANEL_LOCALES__.ja['deck.anatomy'] = 'コンテキスト解剖 v2';
  assert.equal(api.tForLang('ja', 'deck.anatomy'), 'コンテキスト解剖 v2');

  sb.globalThis.__AG_IDE_PANEL_LOCALES__ = {
    ja: {
      'deck.anatomy': 'コンテキスト解剖 v3',
      'demoNs.title': '日本語タイトル v3'
    }
  };
  assert.equal(api.tForLang('ja', 'deck.anatomy'), 'コンテキスト解剖 v3');
  assert.equal(api.localizeDictForLang('ja', triDict, 'demoNs').title, '日本語タイトル v3');

  let queryCount = 0;
  const attrs = new Map([['data-i18n', 'deck.anatomy'], ['data-i18n-title', 'badge.cli.title']]);
  let textVal = '';
  let htmlVal = '';
  const root = {
    nodeType: 1,
    isConnected: true,
    childElementCount: 1,
    childNodes: [{}],
    querySelectorAll() {
      queryCount += 1;
      return [childNode];
    }
  };
  const childNode = {
    nodeType: 1,
    isConnected: true,
    get textContent() { return textVal; },
    set textContent(v) {
      textVal = String(v);
      notifyObserversFor(root);
    },
    get innerHTML() { return htmlVal; },
    set innerHTML(v) {
      htmlVal = String(v);
      notifyObserversFor(root);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    setAttribute(k, v) { attrs.set(k, String(v)); }
  };

  api.setLang('zh-CN');
  api.applyStaticPanelTranslations(root);
  assert.equal(queryCount, 1);
  assert.equal(textVal, '上下文解剖');
  await Promise.resolve();
  assert.equal(api.getCache().get(root).dirty, false);

  api.applyStaticPanelTranslations(root);
  assert.equal(queryCount, 1);

  api.setLang('en');
  api.applyStaticPanelTranslations(root);
  assert.equal(queryCount, 1);
  assert.equal(textVal, 'Context Anatomy');
  await Promise.resolve();
  assert.equal(api.getCache().get(root).dirty, false);

  api.applyStaticPanelTranslations(root);
  assert.equal(queryCount, 1);

  notifyObserversFor(root);
  await Promise.resolve();
  assert.equal(api.getCache().get(root).dirty, true);
  api.applyStaticPanelTranslations(root);
  assert.equal(queryCount, 2);
});
