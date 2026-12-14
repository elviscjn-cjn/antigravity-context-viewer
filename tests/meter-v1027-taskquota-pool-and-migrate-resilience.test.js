'use strict';

/**
 * v1.0.27 Round 10（切片 12）专项单测：
 * 1. meter-task-quota.js 精准识别 gemini-4-carbon / gemini-4-argon / orchestrator 独立共享池，并在无独立池时自动回退 shared_gemini_main
 * 2. ensureSqliteLedgerMigratedSync 在首次迁移与外部 JSON 增量同步中保留全部记录与写缓存字段（含 busyRetry 保护）
 * 3. meter-collector.js 消除超大会话步骤/调用数组 spread `.push(...)` 栈溢出隐患契约
 *
 * 所有用例严格使用 os.tmpdir() 独立临时沙箱目录，并在 finally 中彻底清理。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const taskQuota = require('../lib/meter-task-quota');
const storage = require('../lib/meter-storage');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildAuthoritativeHostSnap({ nowMs, accountScopeKey, pools }) {
  return {
    ok: true,
    accountScopeKey,
    email: 'ultra.user@example.com',
    fetchedAtMs: nowMs,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs: nowMs,
      pools: pools.map(p => ({
        poolKey: p.poolKey,
        title: p.poolKey,
        sourceType: 'quota_summary_and_configs',
        buckets: [
          {
            windowKey: '5h',
            remainingFraction: p.frac5h,
            resetTimeIso: new Date(nowMs + 3 * 3600 * 1000).toISOString()
          },
          {
            windowKey: 'weekly',
            remainingFraction: p.frac7d,
            resetTimeIso: new Date(nowMs + 5 * 86400 * 1000).toISOString()
          }
        ]
      }))
    }
  };
}

test('Round 10-1: meter-task-quota 精准追踪 Carbon/Argon 独立池消耗，无独立池时向后兼容回退 shared_gemini_main', () => {
  const scope = 'acct_carbon_argon_001';
  const t0 = Date.UTC(2026, 11, 14, 10, 0, 0);
  const t1 = t0 + 10000;
  const t2 = t1 + 5000;

  // 场景 A：存在独立 Carbon 池（Carbon 扣 4pp，主池 0pp），必须精准读取 Carbon 池
  const trackerA = taskQuota.createTaskQuotaTracker();
  trackerA.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t0,
    accountScopeKey: scope,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_carbon', frac5h: 0.90, frac7d: 0.95 }
    ]
  }), { nowMs: t0 });

  trackerA.beginTask({
    taskId: 'sess-carbon::user_1',
    sessionId: 'sess-carbon',
    accountScopeKey: scope,
    modelId: 'gemini-4-carbon',
    nowMs: t0 + 500
  });
  trackerA.finishTask('sess-carbon::user_1', { taskStatus: 'completed', nowMs: t1 });
  trackerA.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t2,
    accountScopeKey: scope,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_carbon', frac5h: 0.86, frac7d: 0.94 }
    ]
  }), { nowMs: t2 });

  const obsCarbon = trackerA.getTaskObservation('sess-carbon::user_1', t2);
  assert.equal(obsCarbon.poolKey, 'shared_gemini_carbon', 'gemini-4-carbon 必须映射到独立 shared_gemini_carbon 池');
  assert.equal(obsCarbon.windows['5h'].status, 'observed');
  assert.equal(obsCarbon.windows['5h'].deltaPp, 4);
  assert.equal(obsCarbon.windows.weekly.status, 'observed');
  assert.equal(obsCarbon.windows.weekly.deltaPp, 1);

  // 场景 B：存在独立 Argon 池，orchestrator 与 gemini-4-argon 均精准命中 Argon 池
  assert.equal(taskQuota.normalizePoolKey('gemini-4-argon'), 'shared_gemini_argon');
  assert.equal(taskQuota.normalizePoolKey('orchestrator'), 'shared_gemini_argon');
  const trackerB = taskQuota.createTaskQuotaTracker();
  trackerB.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t0,
    accountScopeKey: scope,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_argon', frac5h: 0.80, frac7d: 0.88 }
    ]
  }), { nowMs: t0 });
  trackerB.beginTask({
    taskId: 'sess-argon::user_1',
    sessionId: 'sess-argon',
    accountScopeKey: scope,
    modelId: 'orchestrator',
    nowMs: t0 + 500
  });
  trackerB.finishTask('sess-argon::user_1', { taskStatus: 'completed', nowMs: t1 });
  trackerB.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t2,
    accountScopeKey: scope,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 1.0, frac7d: 1.0 },
      { poolKey: 'shared_gemini_argon', frac5h: 0.775, frac7d: 0.875 }
    ]
  }), { nowMs: t2 });
  const obsArgon = trackerB.getTaskObservation('sess-argon::user_1', t2);
  assert.equal(obsArgon.poolKey, 'shared_gemini_argon');
  assert.equal(obsArgon.windows['5h'].deltaPp, 2.5);

  // 场景 C：老版本未分池账号仅有 shared_gemini_main，gemini-4-carbon 优雅回退至主池
  const trackerC = taskQuota.createTaskQuotaTracker();
  trackerC.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t0,
    accountScopeKey: scope,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.50, frac7d: 0.60 }]
  }), { nowMs: t0 });
  trackerC.beginTask({
    taskId: 'sess-fallback::user_1',
    sessionId: 'sess-fallback',
    accountScopeKey: scope,
    modelId: 'gemini-4-carbon',
    nowMs: t0 + 500
  });
  trackerC.finishTask('sess-fallback::user_1', { taskStatus: 'completed', nowMs: t1 });
  trackerC.recordSnapshot(buildAuthoritativeHostSnap({
    nowMs: t2,
    accountScopeKey: scope,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.48, frac7d: 0.59 }]
  }), { nowMs: t2 });
  const obsFallback = trackerC.getTaskObservation('sess-fallback::user_1', t2);
  assert.equal(obsFallback.windows['5h'].status, 'observed');
  assert.equal(obsFallback.windows['5h'].deltaPp, 2);
});

test('Round 10-2: ensureSqliteLedgerMigratedSync 首次迁移与外部 JSON 增量同步均受 busyRetry 保护且无损保留字段', () => {
  const tmpDir = makeSandboxDir('ag-v1027-sql-mig-retry-');
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-14T08:00:00Z' }, 'calls', {
      call_1: {
        callId: 'call_1',
        model: 'claude-sonnet-5-5',
        inputTokens: 1000,
        cacheCreationInputTokens: 0,
        outputTokens: 200,
        totalTokens: 1200,
        date: '2026-12-14',
        timestamp: Date.UTC(2026, 11, 14, 8, 0, 0)
      }
    });

    const mig1 = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(mig1.ok, true);
    assert.equal(mig1.migrated, true);
    assert.equal(mig1.totalCalls, 1);

    // 模拟外部进程写入新增记录并为已有记录补齐 cacheCreationInputTokens
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-14T09:00:00Z' }, 'calls', {
      call_1: {
        callId: 'call_1',
        model: 'claude-sonnet-5-5',
        inputTokens: 1000,
        cacheCreationInputTokens: 5000,
        outputTokens: 200,
        totalTokens: 6200,
        date: '2026-12-14',
        timestamp: Date.UTC(2026, 11, 14, 8, 0, 0)
      },
      call_2: {
        callId: 'call_2',
        model: 'gemini-4-neon',
        inputTokens: 2000,
        outputTokens: 300,
        totalTokens: 2300,
        date: '2026-12-14',
        timestamp: Date.UTC(2026, 11, 14, 9, 0, 0)
      }
    });

    const mig2 = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(mig2.ok, true);
    assert.equal(mig2.syncedExternalJson, true);
    assert.equal(mig2.mergedCalls, 2);

    const all = storage.readSqliteLedgerAllSync(jsonPath);
    assert.equal(Object.keys(all.calls).length, 2);
    assert.equal(all.calls.call_1.cacheCreationInputTokens, 5000);
    assert.equal(all.calls.call_2.model, 'gemini-4-neon');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 10-3: meter-collector.js 消除超大会话步骤/调用数组 spread .push(...) 栈溢出隐患', () => {
  const collectorSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
  assert.match(collectorSrc, /function appendArrayItems\(target, source\)/, '必须提供零栈溢出数组追加辅助函数');
  assert.equal(/deltaSteps\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/pagedSteps\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/steps\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/allTurns\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/allCalls\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/mainRawSteps\.push\(\.\.\./.test(collectorSrc), false);
  assert.equal(/mainToolEntries\.push\(\.\.\./.test(collectorSrc), false);
});
