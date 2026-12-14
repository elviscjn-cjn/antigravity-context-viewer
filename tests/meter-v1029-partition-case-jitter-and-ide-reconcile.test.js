'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const ideBridge = require(path.join(ROOT_DIR, 'lib', 'ide-bridge'));
const cliUi = require(path.join(ROOT_DIR, 'lib', 'meter-cli-ui'));

test('v1.0.29 切片 2-1: 分片同步大小写归一化防 Windows 覆盖丢数，且 summarizeAccountWindowUsage 全链路大小写无关零漏单', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-part-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
    const scopeLower = 'acct_0123456789abcdef';
    const scopeUpper = 'ACCT_0123456789ABCDEF';

    const calls = {
      call_lower: {
        callId: 'call_lower',
        cascadeId: 'cid_1',
        source: 'desktop',
        accountScopeKey: scopeLower,
        date: '2026-12-14',
        timestampMs: nowMs - 20 * 60 * 1000,
        model: 'gemini-4-neon-high',
        inputTokens: 10000,
        cacheCreationInputTokens: 2000,
        cacheReadTokens: 3000,
        outputTokens: 1000,
        totalTokens: 16000
      },
      call_upper: {
        callId: 'call_upper',
        cascadeId: 'cid_2',
        source: 'cli',
        accountScopeKey: scopeUpper,
        date: '2026-12-14',
        timestampMs: nowMs - 10 * 60 * 1000,
        model: 'gemini-4-neon-high',
        inputTokens: 5000,
        cacheCreationInputTokens: 1000,
        cacheReadTokens: 2000,
        outputTokens: 500,
        totalTokens: 8500
      }
    };

    // 1) 通过 recordModelCalls 写入隔离沙箱 JSON 与 account_ledgers 分片，验证大小写合并到同一分片文件无覆盖丢失
    const recRes = collector.recordModelCalls(Object.values(calls), { ledgerPath, agDir: tmpDir, disableSqlite: true });
    assert.equal(recRes.ok, true);
    const partFile = path.join(tmpDir, 'account_ledgers', `${scopeLower}.json`);
    assert.equal(fs.existsSync(partFile), true, '应生成小写规范化分片文件');
    const partJson = JSON.parse(fs.readFileSync(partFile, 'utf8'));
    assert.equal(partJson.callCount, 2, '大小写混杂的同一账号记录必须合并，严禁 Windows 同名覆盖丢失');
    assert.equal(Object.keys(partJson.calls || {}).length, 2);

    // 2) 迁移至 SQLite 后验证 summarizeAccountWindowUsage 大小写无关聚合全命中
    const sqlWrite = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    });
    assert.equal(sqlWrite.ok, true);

    const winSum = collector.summarizeAccountWindowUsage({
      agDir: tmpDir,
      accountScopeKey: scopeLower,
      startMs: nowMs - 5 * 3600 * 1000,
      endMs: nowMs
    });
    assert.equal(winSum.requestCount, 2, 'SQLite 下推与 JS 过滤均应大小写无关命中全部 2 条');
    assert.equal(winSum.totalTokens, 24500);
    assert.equal(winSum.cacheCreationTokens, 3000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.0.29 切片 2-2: computeAccountApiUsageSummary 已过重置点不倒推吞旧周期，且支持 resetTimeIso 兜底；computeBucketTokenEstimate 免疫 ±60s 重置抖动', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
  const twoDaysAgoMs = nowMs - 2 * 86400 * 1000;
  const twoHoursAgoMs = nowMs - 2 * 3600 * 1000;

  // 1) computeAccountApiUsageSummary: 5h 桶在 5 分钟前已过重置点（resetTimeIso <= nowMs），weekly 桶在 5 天后重置（仅提供 resetTimeIso）
  const accounts = [{
    accountScopeKey: 'acct_reset_guard',
    email: 'reset.guard@example.com',
    quotaSnapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', resetTimeIso: new Date(nowMs - 5 * 60 * 1000).toISOString() },
          { windowKey: '7d', resetTimeIso: new Date(nowMs + 5 * 86400 * 1000).toISOString() }
        ]
      }]
    }
  }];
  const summary = collector.computeAccountApiUsageSummary(accounts, {
    nowMs,
    calls: [
      {
        callId: 'c_old_2d',
        accountScopeKey: 'acct_reset_guard',
        model: 'gemini-4-neon-high',
        timestampMs: twoDaysAgoMs,
        inputTokens: 100000,
        outputTokens: 20000,
        totalTokens: 120000,
        costUsd: 1.25
      },
      {
        callId: 'c_prev_5h',
        accountScopeKey: 'acct_reset_guard',
        model: 'gemini-4-neon-high',
        timestampMs: twoHoursAgoMs,
        inputTokens: 50000,
        outputTokens: 10000,
        totalTokens: 60000,
        costUsd: 0.75
      }
    ]
  });

  const accSum = summary.acct_reset_guard;
  assert.ok(accSum);
  const w5h = accSum.poolWindows['shared_gemini_main::5h'];
  const w7d = accSum.poolWindows['shared_gemini_main::weekly'];
  assert.equal(w5h.windowLedgerTokens, 0, '5h 桶已过重置点，不应倒推 5h 把 2 小时前旧周期消耗计入新周期');
  assert.equal(w5h.windowCostUsd, 0);
  assert.equal(w7d.windowLedgerTokens, 180000, 'weekly 桶应通过 resetTimeIso 正确计入本周期全部 180K Token');
  assert.equal(w7d.windowCostUsd, 2);

  // 2) computeBucketTokenEstimate: 服务端滚动重置时间抖动 +25s 时，不误退化为 cross_cycle_unverified
  const baseResetMs = nowMs + 4 * 3600 * 1000;
  const pool = {
    poolKey: 'shared_gemini_main',
    models: [{ modelIds: ['gemini-4-neon-high'], productLabel: 'Gemini 4 Neon' }]
  };
  const step1Events = [{
    accountScopeKey: 'acct_jitter',
    modelExactId: 'gemini-4-neon-high',
    poolKey: 'shared_gemini_main',
    sharedGroupKey: 'shared_gemini_main',
    timestampMs: nowMs - 30 * 60 * 1000,
    inputTokens: 800000,
    cacheReadTokens: 100000,
    outputTokens: 100000,
    totalTokens: 1000000
  }];
  // 先在满额基线观察起点
  const r0 = core.computeBucketTokenEstimate(
    pool,
    { windowKey: '5h', remainingFraction: 1.0, hasResetTime: true, resetAtMs: baseResetMs },
    { nowMs: nowMs - 35 * 60 * 1000, accountScopeKey: 'acct_jitter', usageEvents: [] }
  );
  // 消耗 10%（1M Token -> 满池 10M）建立 delta 校准
  const r1 = core.computeBucketTokenEstimate(
    pool,
    { windowKey: '5h', remainingFraction: 0.90, hasResetTime: true, resetAtMs: baseResetMs },
    { nowMs, accountScopeKey: 'acct_jitter', usageEvents: step1Events, calibrationEntry: r0.nextCalibrationEntry }
  );
  assert.equal(r1.estSource, 'delta');
  assert.equal(r1.isReliable, true);
  assert.equal(r1.estTotalTokens, 10000000);

  // 下一轮服务端返回 resetAtMs 漂移 +25,000ms（±60s 容忍内），余量不变
  const r2 = core.computeBucketTokenEstimate(
    pool,
    { windowKey: '5h', remainingFraction: 0.90, hasResetTime: true, resetAtMs: baseResetMs + 25000 },
    { nowMs: nowMs + 60000, accountScopeKey: 'acct_jitter', usageEvents: step1Events, calibrationEntry: r1.nextCalibrationEntry }
  );
  assert.equal(r2.estSource, 'delta', '±25s 重置时间微抖动应保持同周期 delta 可靠校准，不能降级为 cached');
  assert.equal(r2.isReliable, true);
  assert.equal(r2.isStaleCalibration, false);
  assert.equal(r2.hasFullCycleCoverage, true);
});

test('v1.0.29 切片 2-3: IDE Bridge 排除无权限/过期池防误报警与入账脏数据净化，CLI UI 原子落盘与跨端源隔离', async () => {
  // 1) buildIdeStatusSummary 跳过 noPermission 与 isResetPassed 过期 0% 池，避免误亮 lowQuotaWarning
  const statusSummary = await ideBridge.buildIdeStatusSummary({
    listIdeSessions: async () => ({
      connected: true,
      activeOrigin: 'https://127.0.0.1:43210',
      activeHostKind: 'vscode',
      activeSessionId: 'sess-ide-1',
      sessions: [{ id: 'sess-ide-1', title: 'Test Session' }]
    }),
    collect: async () => ({
      latest: { model: 'gemini-4-neon-high', actual: 12000, budget: 128000 }
    }),
    fetchQuotaSnapshotFromHost: async () => ({
      snapshot: {
        syncState: 'live',
        activeStatus: 'healthy',
        activePool: { remainingFraction: 0.82 },
        pools: [
          { poolKey: 'shared_3p_pool', status: 'no_permission', noPermission: true, remainingFraction: 0 },
          { poolKey: 'shared_gemini_carbon', status: 'exhausted', remainingFraction: 0, primaryBucket: { isResetPassed: true } },
          { poolKey: 'shared_gemini_main', status: 'healthy', remainingFraction: 0.82, primaryBucket: { isResetPassed: false } }
        ]
      }
    }),
    getPluginSettings: () => ({})
  });
  assert.equal(statusSummary.lowestQuotaPct, 82, '应跳过无权限与已过期池，取真实有效池 82%');
  assert.equal(statusSummary.lowQuotaWarning, false);

  // 2) IDE Bridge /record-calls 过滤脏元素并归一化大小写 source
  let capturedCalls = null;
  const bridge = ideBridge.createIdeBridge({
    getSharedAccountsManager: () => ({ getOverviewState: () => ({ activeAccountEmail: null, accountSessions: [] }) }),
    recordModelCallsAsync: async (calls) => {
      capturedCalls = calls;
      return { ok: true, changed: true };
    }
  });
  try {
    const recOut = await bridge.dispatch('/record-calls', {
      calls: [null, 'bad', [1, 2], { callId: 'c1', source: 'CLI', inputTokens: 100 }, { callId: 'c2', source: 'Desktop', inputTokens: 200 }]
    });
    assert.equal(recOut.ok, true);
    assert.equal(capturedCalls.length, 2);
    assert.equal(capturedCalls[0].source, 'cli');
    assert.equal(capturedCalls[1].source, 'desktop');
  } finally {
    bridge.dispose();
  }

  // 3) CLI UI 原子落盘无残留 .tmp 且 getCliSessionTimeline 按 source 严格隔离桌面/CLI 同 ID 调用
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-cliui-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    cliUi.writeRunningUiServer({ port: 56799, pid: process.pid, url: 'http://127.0.0.1:56799' }, stateDir);
    const readBack = cliUi.readRunningUiServer(stateDir);
    assert.equal(readBack?.port, 56799);
    const leftoverTmp = fs.readdirSync(stateDir).filter(f => f.includes('.tmp'));
    assert.deepEqual(leftoverTmp, []);
    cliUi.clearRunningUiServer(stateDir);

    const sharedSid = 'sess-shared-source-iso';
    storage.writeSqliteLedgerAllSync(path.join(agDir, 'pricing_ledger_v1.json'), {
      version: '1.0.0',
      updatedAt: new Date().toISOString(),
      calls: {
        cli_only_call: {
          callId: 'cli_only_call',
          cascadeId: sharedSid,
          source: 'CLI',
          stepIndex: 1,
          model: 'gemini-4-neon-high',
          timestampMs: Date.parse('2026-12-14T11:00:00.000Z'),
          inputTokens: 1200,
          outputTokens: 300,
          totalTokens: 1500
        },
        desk_only_call: {
          callId: 'desk_only_call',
          cascadeId: sharedSid,
          source: 'desktop',
          stepIndex: 2,
          model: 'gemini-4-neon-high',
          timestampMs: Date.parse('2026-12-14T11:05:00.000Z'),
          inputTokens: 5000,
          outputTokens: 1000,
          totalTokens: 6000
        }
      }
    });

    const cliTimeline = cliUi.getCliSessionTimeline({
      sessionId: sharedSid,
      source: 'cli',
      agCliDir,
      agDir
    });
    assert.equal(cliTimeline.ok, true);
    assert.equal(cliTimeline.totalCalls, 1, '指定 source=cli 时应严格隔离同 cascadeId 的桌面记录');
    assert.equal(cliTimeline.calls[0].totalTokens, 1500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
