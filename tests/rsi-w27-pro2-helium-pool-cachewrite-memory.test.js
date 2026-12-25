'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const quotaLedger = require('../lib/meter-quota-ledger');
const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');

test('R27-03: classifyLedgerCallQuotaPoolKey 独立 Helium 池上下文检测与无参向后兼容', () => {
  const heliumCalls = [
    { model: 'gemini-helium-high' },
    { model: 'gemini-helium-medium' },
    { model: 'gemini-helium-low' },
    { model: 'gemini-helium-xhigh' },
    { modelExactId: 'MODEL_PLACEHOLDER_M556' },
    { modelExactId: 'MODEL_PLACEHOLDER_M557' },
    { model: 'm558' },
    { rawPlaceholderId: 'placeholder_m559' },
    { modelLabel: 'Gemini Helium (High)' },
    { model: 'gemini-pro-orchestrator-helium', modelLabel: 'Orchestrator (Helium)' }
  ];

  const ctxVariants = [
    { hasDedicatedHeliumPool: true },
    { groups: [{ groupId: 'grp-helium', displayName: 'Gemini Helium', buckets: [] }] },
    { groups: [{ poolKey: 'shared_gemini_helium' }] },
    { pools: [{ poolKey: 'shared_gemini_helium' }] },
    { pools: { shared_gemini_helium: { buckets: {} } } },
    { windows: [{ poolKey: 'shared_gemini_helium', winKey: '5h' }] },
    { windows: new Map([['shared_gemini_helium::5h', { poolKey: 'shared_gemini_helium', winKey: '5h' }]]) },
    { windows: { 'shared_gemini_helium::weekly': { poolKey: 'shared_gemini_helium' } } },
    { quotaSnapshot: { pools: [{ poolKey: 'shared_gemini_main' }, { poolKey: 'shared_gemini_helium' }] } }
  ];

  for (const call of heliumCalls) {
    assert.equal(quotaLedger.classifyLedgerCallQuotaPoolKey(call), 'shared_gemini_main');
    assert.equal(
      quotaLedger.classifyLedgerCallQuotaPoolKey(call, { hasDedicatedHeliumPool: false }),
      'shared_gemini_main'
    );
    assert.equal(
      quotaLedger.classifyLedgerCallQuotaPoolKey(call, {
        groups: [{ displayName: 'Gemini Models', description: 'Gemini 4 Neon, Gemini Helium' }]
      }),
      'shared_gemini_main'
    );
    for (const ctx of ctxVariants) {
      assert.equal(quotaLedger.classifyLedgerCallQuotaPoolKey(call, ctx), 'shared_gemini_helium');
    }
  }

  for (const nonHelium of [
    { model: 'gemini-4-neon-high', expected: 'shared_gemini_main' },
    { model: 'gemini-4-hydrogen-high', expected: 'shared_gemini_main' },
    { model: 'gemini-3.8-flash', expected: 'shared_gemini_main' },
    { model: 'claude-sonnet-5-5', expected: 'shared_3p_pool' },
    { model: 'gemini-4-argon', expected: 'shared_gemini_argon' },
    { model: 'gemini-4-carbon', expected: 'shared_gemini_carbon' }
  ]) {
    assert.equal(
      quotaLedger.classifyLedgerCallQuotaPoolKey(nonHelium, { hasDedicatedHeliumPool: true }),
      nonHelium.expected
    );
  }
});

test('R27-03: computeAccountApiUsageSummary 与 summarizeAccountWindowUsage 透传独立 Helium 池不污染主池', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r27-helium-summary-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowMs = Date.parse('2026-12-25T10:00:00Z');
  const reset5h = nowMs + 3 * 3600 * 1000;
  const resetWeekly = nowMs + 5 * 86400 * 1000;
  const callTs = nowMs - 20 * 60 * 1000;

  const accDedicatedScope = 'acct:dedicated@example.com';
  const accMergedScope = 'acct:merged@example.com';

  const accounts = [
    {
      accountScopeKey: accDedicatedScope,
      email: 'dedicated@example.com',
      quotaSnapshot: {
        pools: [
          {
            poolKey: 'shared_gemini_main',
            buckets: [
              { windowKey: '5h', resetAtMs: reset5h },
              { windowKey: 'weekly', resetAtMs: resetWeekly }
            ]
          },
          {
            poolKey: 'shared_gemini_helium',
            buckets: [
              { windowKey: '5h', resetAtMs: reset5h },
              { windowKey: 'weekly', resetAtMs: resetWeekly }
            ]
          }
        ]
      }
    },
    {
      accountScopeKey: accMergedScope,
      email: 'merged@example.com',
      quotaSnapshot: {
        pools: [
          {
            poolKey: 'shared_gemini_main',
            buckets: [
              { windowKey: '5h', resetAtMs: reset5h },
              { windowKey: 'weekly', resetAtMs: resetWeekly }
            ]
          }
        ]
      }
    }
  ];

  const calls = [
    {
      callId: 'c-ded-helium-1',
      accountScopeKey: accDedicatedScope,
      model: 'MODEL_PLACEHOLDER_M556',
      modelExactId: 'MODEL_PLACEHOLDER_M556',
      inputTokens: 10000,
      cacheReadTokens: 20000,
      outputTokens: 2000,
      totalTokens: 32000,
      costUsd: 0.42,
      timestamp: callTs
    },
    {
      callId: 'c-ded-neon-1',
      accountScopeKey: accDedicatedScope,
      model: 'gemini-4-neon-high',
      inputTokens: 5000,
      cacheReadTokens: 10000,
      outputTokens: 1000,
      totalTokens: 16000,
      costUsd: 0.25,
      timestamp: callTs
    },
    {
      callId: 'c-mrg-helium-1',
      accountScopeKey: accMergedScope,
      model: 'MODEL_PLACEHOLDER_M559',
      modelExactId: 'MODEL_PLACEHOLDER_M559',
      inputTokens: 8000,
      cacheReadTokens: 12000,
      outputTokens: 1000,
      totalTokens: 21000,
      costUsd: 0.31,
      timestamp: callTs
    }
  ];

  const summary = collector.computeAccountApiUsageSummary(accounts, {
    agDir: tmpDir,
    nowMs,
    calls
  });

  const ded = summary[accDedicatedScope];
  assert.ok(ded);
  assert.equal(ded.poolWindows['shared_gemini_helium::5h'].windowLedgerTokens, 32000);
  assert.equal(ded.poolWindows['shared_gemini_helium::5h'].windowCostUsd, 0.42);
  assert.equal(ded.poolWindows['shared_gemini_helium::5h'].windowCallCount, 1);
  assert.equal(ded.poolWindows['shared_gemini_helium::weekly'].windowLedgerTokens, 32000);
  assert.equal(ded.poolWindows['shared_gemini_main::5h'].windowLedgerTokens, 16000);
  assert.equal(ded.poolWindows['shared_gemini_main::5h'].windowCostUsd, 0.25);
  assert.equal(ded.poolWindows['shared_gemini_main::5h'].windowCallCount, 1);

  const mrg = summary[accMergedScope];
  assert.ok(mrg);
  assert.equal(mrg.poolWindows['shared_gemini_main::5h'].windowLedgerTokens, 21000);
  assert.equal(mrg.poolWindows['shared_gemini_main::5h'].windowCostUsd, 0.31);

  const ledgerFile = collector.getPricingLedgerPath(tmpDir);
  collector.savePricingLedger({
    version: 2,
    calls: Object.fromEntries(calls.map(c => [c.callId, c]))
  }, ledgerFile);

  const heliumWin = collector.summarizeAccountWindowUsage({
    agDir: tmpDir,
    accountScopeKey: accDedicatedScope,
    poolKey: 'shared_gemini_helium',
    startMs: nowMs - 3600 * 1000,
    endMs: nowMs,
    disableSqlite: true
  });
  assert.equal(heliumWin.requestCount, 1);
  assert.equal(heliumWin.totalTokens, 32000);

  const mainWinDedicated = collector.summarizeAccountWindowUsage({
    agDir: tmpDir,
    accountScopeKey: accDedicatedScope,
    poolKey: 'shared_gemini_main',
    startMs: nowMs - 3600 * 1000,
    endMs: nowMs,
    hasDedicatedHeliumPool: true,
    disableSqlite: true
  });
  assert.equal(mainWinDedicated.requestCount, 1);
  assert.equal(mainWinDedicated.totalTokens, 16000);

  const mainWinMerged = collector.summarizeAccountWindowUsage({
    agDir: tmpDir,
    accountScopeKey: accMergedScope,
    poolKey: 'shared_gemini_main',
    startMs: nowMs - 3600 * 1000,
    endMs: nowMs,
    disableSqlite: true
  });
  assert.equal(mainWinMerged.requestCount, 1);
  assert.equal(mainWinMerged.totalTokens, 21000);
});

test('R27-03: resolveLedgerCallCostDetail 按直传成本 scale 同步缩放 cacheSavingsUsd', () => {
  const baseCall = {
    model: 'gemini-4-neon-high',
    inputTokens: 100000,
    cacheReadTokens: 900000,
    outputTokens: 20000
  };
  const calc = core.calculateRequestApiCost(baseCall);
  assert.ok(calc && calc.isPriced && calc.costUSD > 0 && calc.cacheSavingsUSD > 0);

  const unscaled = collector.resolveLedgerCallCostDetail(baseCall);
  assert.ok(Math.abs(unscaled.costUsd - calc.costUSD) < 1e-9);
  assert.ok(Math.abs(unscaled.cacheSavingsUsd - calc.cacheSavingsUSD) < 1e-9);

  const factor = 1.75;
  const directUsd = calc.costUSD * factor;
  const scaled = collector.resolveLedgerCallCostDetail({
    ...baseCall,
    costUsd: directUsd
  });
  assert.ok(Math.abs(scaled.costUsd - directUsd) < 1e-9);
  assert.ok(Math.abs(scaled.inputUsd - calc.inputCostUSD * factor) < 1e-9);
  assert.ok(Math.abs(scaled.cacheReadUsd - calc.cacheReadCostUSD * factor) < 1e-9);
  assert.ok(Math.abs(scaled.outputUsd - calc.outputCostUSD * factor) < 1e-9);
  assert.ok(Math.abs(scaled.cacheSavingsUsd - calc.cacheSavingsUSD * factor) < 1e-9);
});

test('R27-04: buildSessionSummarySnapshotFromTimeline 统一写缓存别名提取、防双计与 latest 完整输出', () => {
  const aliasCases = [
    { field: 'cacheWriteTokens', val: 600 },
    { field: 'cacheCreationInputTokens', val: 650 },
    { field: 'cacheCreationTokens', val: 700 },
    { field: 'cache_creation_input_tokens', val: 750 },
    { field: 'cache_write_tokens', val: 800 }
  ];

  for (const { field, val } of aliasCases) {
    const call = {
      callId: `call-${field}`,
      stepIndex: 2,
      model: 'claude-sonnet-5-5',
      inputTokens: 1000,
      cacheReadTokens: 2000,
      [field]: val,
      outputTokens: 300,
      timestamp: 1700000001000
    };
    const snap = collector.buildSessionSummarySnapshotFromTimeline('cid-alias', {
      turns: [{ stepIndex: 2, calls: [call] }]
    }, { budgetTokens: 200000 });

    assert.equal(snap.totalTokens, 1000 + 2000 + val + 300);
    assert.ok(snap.latest);
    assert.equal(snap.latest.actual, 1000 + 2000 + val);
    assert.equal(snap.latest.cacheCreationInputTokens, val);
    assert.equal(snap.latest.cacheWriteTokens, val);
    assert.equal(snap.latest.cacheCreationTokens, val);
    assert.equal(snap.latest.totalTokens, 1000 + 2000 + val + 300);
  }

  const includedNumericCall = {
    callId: 'call-included-num',
    stepIndex: 3,
    model: 'claude-sonnet-5-5',
    inputTokens: 1800,
    cacheCreationTokensIncluded: 800,
    cacheReadTokens: 2000,
    outputTokens: 400,
    timestamp: 1700000002000
  };
  const snapNum = collector.buildSessionSummarySnapshotFromTimeline('cid-included-num', {
    turns: [{ stepIndex: 3, calls: [includedNumericCall] }]
  }, { budgetTokens: 200000 });
  assert.equal(snapNum.totalTokens, 1800 + 2000 + 400);
  assert.equal(snapNum.latest.actual, 1800 + 2000);
  assert.equal(snapNum.latest.cacheCreationInputTokens, 800);
  assert.equal(snapNum.latest.cacheWriteTokens, 800);
  assert.equal(snapNum.latest.cacheCreationTokens, 800);
  assert.equal(snapNum.latest.totalTokens, 4200);

  const includedBoolCall = {
    callId: 'call-included-bool',
    stepIndex: 4,
    model: 'claude-sonnet-5-5',
    inputTokens: 1800,
    cache_write_tokens: 800,
    cacheCreationTokensIncluded: true,
    cacheReadTokens: 2000,
    outputTokens: 400,
    timestamp: 1700000003000
  };
  const snapBool = collector.buildSessionSummarySnapshotFromTimeline('cid-included-bool', {
    turns: [{ stepIndex: 4, calls: [includedBoolCall] }]
  }, { budgetTokens: 200000 });
  assert.equal(snapBool.totalTokens, 1800 + 2000 + 400);
  assert.equal(snapBool.latest.actual, 1800 + 2000);
  assert.equal(snapBool.latest.cacheWriteTokens, 800);

  const freshIncludesCall = {
    callId: 'call-fresh-includes',
    stepIndex: 5,
    model: 'claude-sonnet-5-5',
    inputTokens: 1900,
    cacheWriteTokens: 900,
    freshInputIncludesCacheWrite: true,
    cacheReadTokens: 2500,
    outputTokens: 500,
    timestamp: 1700000004000
  };
  const snapFresh = collector.buildSessionSummarySnapshotFromTimeline('cid-fresh-includes', {
    turns: [{ stepIndex: 5, calls: [freshIncludesCall] }]
  }, { budgetTokens: 200000 });
  assert.equal(snapFresh.totalTokens, 1900 + 2500 + 500);
  assert.equal(snapFresh.latest.actual, 1900 + 2500);
  assert.equal(snapFresh.latest.cacheCreationInputTokens, 900);
  assert.equal(snapFresh.latest.cacheWriteTokens, 900);
  assert.equal(snapFresh.latest.cacheCreationTokens, 900);
  assert.equal(snapFresh.latest.freshInputIncludesCacheWrite, true);
});

test('R27-04: standaloneMemoryPath 与 projectMemoryRequest 严格遵循自定义隔离目录不越界宿主主目录', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r27-mem-sandbox-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const envDecoyDir = path.join(root, 'env-decoy');
  const agDir = path.join(root, 'custom-ag');
  const stateDir = path.join(root, 'custom-state');
  const targetDir = path.join(root, 'custom-target');
  fs.mkdirSync(envDecoyDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(targetDir, { recursive: true });

  const prevAgDir = process.env.AG_DIR;
  process.env.AG_DIR = envDecoyDir;
  t.after(() => {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
  });

  assert.equal(
    collector.standaloneMemoryPath({ agDir }),
    path.join(agDir, 'scratch', '.agy-outside-of-project')
  );
  assert.equal(
    collector.standaloneMemoryPath({ stateDir }),
    path.join(stateDir, 'scratch', '.agy-outside-of-project')
  );
  assert.equal(
    collector.standaloneMemoryPath({ targetDir }),
    path.join(targetDir, 'scratch', '.agy-outside-of-project')
  );
  assert.equal(
    collector.standaloneMemoryPath({ agDir, stateDir, targetDir }),
    path.join(agDir, 'scratch', '.agy-outside-of-project')
  );

  const cid = crypto.randomUUID();
  const origin = 'https://127.0.0.1:49227';
  const sessionFetch = async (url) => {
    const method = String(url).split('/').pop();
    const data = method === 'GetCascadeTrajectory'
      ? {
        cloud: false,
        isRemote: false,
        trajectory: {
          cascadeId: cid,
          metadata: { projectId: 'outside-of-project' }
        }
      }
      : {};
    return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
  };

  for (const dirOpts of [{ agDir }, { stateDir }, { targetDir }]) {
    const expectedStandalone = collector.standaloneMemoryPath(dirOpts);
    const reqOpts = { ...dirOpts, csrfToken: 'fixture', projectMemoryLocal: true, sessionFetch };

    const statusBefore = await collector.projectMemoryRequest(origin, { action: 'standalone-status' }, reqOpts);
    assert.equal(statusBefore.ok, true);
    assert.equal(statusBefore.enabled, false);

    const toggled = await collector.projectMemoryRequest(origin, {
      action: 'toggle',
      enabled: true,
      draft: { kind: 'standalone', remote: false }
    }, reqOpts);
    assert.equal(toggled.ok, true);
    assert.equal(toggled.enabled, true);
    assert.equal(fs.realpathSync(toggled.workspacePath), fs.realpathSync(expectedStandalone));

    const statusAfter = await collector.projectMemoryRequest(origin, { action: 'standalone-status' }, reqOpts);
    assert.equal(statusAfter.ok, true);
    assert.equal(statusAfter.enabled, true);

    const promptRes = await collector.projectMemoryRequest(origin, {
      action: 'standalone-prompt',
      conversation: cid
    }, reqOpts);
    assert.equal(promptRes.ok, true);
    assert.ok(String(promptRes.guide || '').includes(expectedStandalone));

    const disabled = await collector.projectMemoryRequest(origin, {
      action: 'toggle',
      enabled: false,
      draft: { kind: 'standalone', remote: false },
      expectedWorkspacePath: expectedStandalone
    }, reqOpts);
    assert.equal(disabled.ok, true);
    assert.equal(disabled.enabled, false);
  }

  assert.equal(fs.existsSync(path.join(envDecoyDir, 'scratch')), false);
});

test('R27-03: meter-quota-ledger 独立 Helium 池 SQLite 账本回放精准归池不污染主池', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r27-ledger-e2e-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const scopeKey = collector.buildAccountScopeKey('helium-ledger@example.invalid');
  const t1 = Date.UTC(2026, 11, 20, 1, 0, 0);
  const tCall = Date.UTC(2026, 11, 20, 2, 0, 0);
  const t2 = Date.UTC(2026, 11, 20, 3, 0, 0);
  const resetAtMs = Date.UTC(2026, 11, 27, 0, 0, 0);

  const ledgerFile = collector.getPricingLedgerPath(tmpDir);
  collector.savePricingLedger({
    version: 2,
    calls: {
      'helium-ledger-call-1': {
        callId: 'helium-ledger-call-1',
        accountScopeKey: scopeKey,
        model: 'MODEL_PLACEHOLDER_M556',
        modelExactId: 'MODEL_PLACEHOLDER_M556',
        inputTokens: 100000,
        cacheReadTokens: 200000,
        outputTokens: 20000,
        totalTokens: 320000,
        timestamp: tCall,
        source: 'desktop'
      },
      'neon-ledger-call-1': {
        callId: 'neon-ledger-call-1',
        accountScopeKey: scopeKey,
        model: 'gemini-4-neon-high',
        modelExactId: 'gemini-4-neon-high',
        inputTokens: 50000,
        cacheReadTokens: 100000,
        outputTokens: 10000,
        totalTokens: 160000,
        timestamp: tCall,
        source: 'desktop'
      }
    }
  }, ledgerFile);

  const makeSnap = (fetchedAtMs, mainFrac, heliumFrac) => ({
    source: 'host_quota_summary',
    accountScopeKey: scopeKey,
    fetchedAtMs,
    isFresh: true,
    identityVerified: true,
    pools: {
      shared_gemini_main: {
        source: 'host_quota_summary',
        buckets: {
          weekly: {
            source: 'host_quota_summary',
            remainingFraction: mainFrac,
            precisionDecimals: 5,
            resetAtMs
          }
        }
      },
      shared_gemini_helium: {
        source: 'host_quota_summary',
        buckets: {
          weekly: {
            source: 'host_quota_summary',
            remainingFraction: heliumFrac,
            precisionDecimals: 5,
            resetAtMs
          }
        }
      }
    }
  });

  const ingestOpts = { stateDir: tmpDir, tzOffsetMinutes: 0 };
  const r1 = quotaLedger.ingestHostQuotaSnapshotToLedger(makeSnap(t1, 0.90, 0.80), ingestOpts);
  const r2 = quotaLedger.ingestHostQuotaSnapshotToLedger(makeSnap(t2, 0.85, 0.72), ingestOpts);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);

  const summary = quotaLedger.queryQuotaPeriodSummary({
    stateDir: tmpDir,
    accountScopeKey: scopeKey,
    windowKey: 'weekly',
    startDayYmd: '2026-12-19',
    endDayYmd: '2026-12-21',
    tzOffsetMinutes: 0
  });
  assert.equal(summary.ok, true);
  assert.ok(summary.pools.includes('shared_gemini_helium'));
  assert.ok(summary.pools.includes('shared_gemini_main'));
  assert.equal(summary.byPool.shared_gemini_helium.weeklyCapacity.matchedTokens, 320000);
  assert.equal(summary.byPool.shared_gemini_main.weeklyCapacity.matchedTokens, 160000);
});

test('R27-04: collect 触发 captureProjectPreferences 尊重自定义隔离目录不触碰环境 AG_DIR', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r27-capture-sandbox-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const envDecoyDir = path.join(root, 'env-decoy');
  const customAgDir = path.join(root, 'isolated-ag');
  fs.mkdirSync(envDecoyDir, { recursive: true });
  fs.mkdirSync(customAgDir, { recursive: true });

  const prevAgDir = process.env.AG_DIR;
  process.env.AG_DIR = envDecoyDir;
  t.after(() => {
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
  });

  const origin = 'https://127.0.0.1:49228';
  const cid = crypto.randomUUID();
  const steps = [
    {
      status: 'DONE',
      metadata: { createdAt: new Date(Date.now() + 1000).toISOString() },
      userInput: { userResponse: '记住：沙箱测试偏好词是霜蓝。' }
    }
  ];
  const sessionFetch = async (url) => {
    const method = String(url).split('/').pop();
    const data = method === 'GetCascadeTrajectory'
      ? {
        status: 'CASCADE_RUN_STATUS_IDLE',
        numTotalSteps: steps.length,
        numTotalGeneratorMetadata: 0,
        isRemote: false,
        cloud: false,
        trajectory: {
          cascadeId: cid,
          steps,
          metadata: { projectId: 'outside-of-project' }
        }
      }
      : (method === 'GetAllCascadeTrajectories'
        ? { trajectorySummaries: { [cid]: { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 1 } } }
        : {});
    return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
  };

  const reqOpts = { agDir: customAgDir, csrfToken: 'fixture', projectMemoryLocal: true, sessionFetch };
  const toggled = await collector.projectMemoryRequest(origin, {
    action: 'toggle',
    enabled: true,
    draft: { kind: 'standalone', remote: false }
  }, reqOpts);
  assert.equal(toggled.ok, true);
  assert.equal(toggled.enabled, true);

  const readRes = await collector.projectMemoryRequest(origin, {
    action: 'read',
    conversation: cid
  }, reqOpts);
  assert.equal(readRes.ok, true);
  assert.equal(readRes.enabled, true);
  assert.ok(readRes.notes.some(n => String(n.text || '').includes('霜蓝')));
  assert.equal(fs.existsSync(path.join(envDecoyDir, 'scratch')), false);
});

