'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const taskQuota = require(path.join(ROOT_DIR, 'lib', 'meter-task-quota'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));

test('v1.0.29 切片 3-1: 根治 Number(null)===0 连锁漏洞（fetchedAtMs/resetAtMs/startedAtMs/reconcile）及 ±60s 重置微抖动容忍', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
  const resetIso = new Date(nowMs + 4 * 3600 * 1000).toISOString();
  const resetMs = Date.parse(resetIso);

  // 1) fetchedAtMs: null 不退化为 0；resetAtMs: null 且提供 reset_time 时正确解析 ISO；10 位秒级 resetAtMs 自动转毫秒
  const norm = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: null,
    accountScopeKey: 'ACCT_MIXED_CASE',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.80, resetAtMs: null, reset_time: resetIso },
          { windowKey: 'weekly', remainingFraction: 0.90, resetAtMs: Math.floor((nowMs + 5 * 86400 * 1000) / 1000) }
        ]
      }]
    }
  }, { nowMs });
  assert.equal(norm.isFresh, true, 'fetchedAtMs: null 应回退 nowMs 保持 fresh');
  assert.equal(norm.fetchedAtMs, nowMs);
  assert.equal(norm.pools.shared_gemini_main.buckets['5h'].resetAtMs, resetMs, 'resetAtMs: null 时必须解析 reset_time 而非写入 0');
  assert.equal(norm.pools.shared_gemini_main.buckets.weekly.resetAtMs, Math.floor((nowMs + 5 * 86400 * 1000) / 1000) * 1000);

  // 2) createEstimatedTurnQuotaObservation 传入 startedAtMs/endedAtMs 为 null 时回退 nowMs 而非 0
  const estTurn = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'task_null_ts',
    accountScopeKey: 'acct_mixed_case',
    poolKey: 'shared_gemini_main',
    turnTokens: 500000,
    startedAtMs: null,
    endedAtMs: null,
    nowMs: nowMs + 1000
  });
  assert.equal(estTurn.startedAtMs, nowMs + 1000);
  assert.equal(estTurn.endedAtMs, nowMs + 1000);

  // 3) reconcileEstimatedTurnsWithRealSnapshot: prevBucket.resetAtMs 为 null、nextBucket.resetAtMs 有值时，绝不能误判 resetAdvanced
  const prevSnapNoReset = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs,
    accountScopeKey: 'ACCT_MIXED_CASE',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.80, resetAtMs: null }]
      }]
    }
  }, { nowMs });
  const nextSnapWithReset = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs + 60000,
    accountScopeKey: 'acct_mixed_case',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.70, resetAtMs: resetMs }]
      }]
    }
  }, { nowMs: nowMs + 60000 });

  const calStore = new Map();
  const rec = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevSnapNoReset,
    nextRealSnap: nextSnapWithReset,
    estimatedTurns: [estTurn],
    calibrationStore: calStore,
    nowMs: nowMs + 60000
  });
  assert.equal(rec.ok, true);
  assert.equal(rec.windowReports['shared_gemini_main:5h'].crossedReset, false, 'prevResetMs=null 不得触发虚假 resetAdvanced');
  assert.equal(rec.turns[0].windows['5h'].status, 'reconciled_real');
  assert.equal(rec.turns[0].windows['5h'].deltaPp, 10);

  // 4) ±45s 重置时间微抖动（<= 60s 容差）正常产出 observed，不误判 reset_crossed
  const snapA = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs,
    accountScopeKey: 'acct_jitter',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.80, resetAtMs: resetMs }]
      }]
    }
  }, { nowMs });
  const snapB = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs + 10000,
    accountScopeKey: 'ACCT_JITTER',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.75, resetAtMs: resetMs + 45000 }]
      }]
    }
  }, { nowMs: nowMs + 10000 });

  const deltaObs = taskQuota.evaluateTaskQuotaDelta({
    startSnapshot: snapA,
    endSnapshot: snapB,
    taskMeta: { taskId: 'task_jitter', poolKey: 'shared_gemini_main' },
    nowMs: nowMs + 10000
  });
  assert.equal(deltaObs.accountSwitched, false, '大小写不同的同一 accountScopeKey 不应误判切号');
  assert.equal(deltaObs.windows['5h'].status, 'observed', '+45s 时钟微抖动应仍在 60s 容差内');
  assert.equal(deltaObs.windows['5h'].deltaPp, 5);
});

test('v1.0.29 切片 3-2: Orchestrator (Carbon) 独立池路由、跨账号对账隔离防线与 tracker 账号缓存封顶', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00.000Z');

  // 1) Carbon 池优先于通用 orchestrator 识别，绝不误归已下线 Argon
  assert.equal(taskQuota.normalizePoolKey('Orchestrator (Carbon)'), 'shared_gemini_carbon');
  assert.equal(taskQuota.normalizePoolKey('MODEL_PLACEHOLDER_M670'), 'shared_gemini_carbon');
  assert.equal(taskQuota.normalizePoolKey('Orchestrator (Argon)'), 'shared_gemini_argon');
  assert.equal(taskQuota.normalizePoolKey('MODEL_PLACEHOLDER_M668'), 'shared_gemini_argon');

  // 2) reconcileEstimatedTurnsWithRealSnapshot 拦截跨账号相减，且过滤混入的他号轮次
  const snapAcctA = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs,
    accountScopeKey: 'acct_alpha',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.90, resetAtMs: nowMs + 4 * 3600 * 1000 }]
      }]
    }
  }, { nowMs });
  const snapAcctB = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs + 30000,
    accountScopeKey: 'acct_beta',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.40, resetAtMs: nowMs + 4 * 3600 * 1000 }]
      }]
    }
  }, { nowMs: nowMs + 30000 });

  const turnA = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 't_alpha',
    accountScopeKey: 'acct_alpha',
    poolKey: 'shared_gemini_main',
    turnTokens: 200000,
    nowMs: nowMs + 5000
  });
  const turnB = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 't_beta',
    accountScopeKey: 'acct_beta',
    poolKey: 'shared_gemini_main',
    turnTokens: 300000,
    nowMs: nowMs + 10000
  });

  const calStore = new Map();
  const crossRes = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: snapAcctA,
    nextRealSnap: snapAcctB,
    estimatedTurns: [turnA, turnB],
    calibrationStore: calStore,
    nowMs: nowMs + 30000
  });
  assert.equal(crossRes.ok, false);
  assert.equal(crossRes.reason, 'account_scope_mismatch', '严禁将 A 账号前值与 B 账号后值跨号相减');
  assert.equal(calStore.size, 0, '跨号拦截时绝不污染校准表');

  // 同号 A 对账时，自动忽略混入数组中的 B 号轮次，仅把 A 号 10pp 差值全部分摊给 turnA
  const snapAcctA2 = taskQuota.normalizeHostQuotaSnapshot({
    fetchedAtMs: nowMs + 30000,
    accountScopeKey: 'ACCT_ALPHA',
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [{ windowKey: '5h', remainingFraction: 0.80, resetAtMs: nowMs + 4 * 3600 * 1000 }]
      }]
    }
  }, { nowMs: nowMs + 30000 });
  const sameRes = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: snapAcctA,
    nextRealSnap: snapAcctA2,
    estimatedTurns: [turnA, turnB],
    calibrationStore: calStore,
    nowMs: nowMs + 30000
  });
  assert.equal(sameRes.ok, true);
  assert.equal(sameRes.turns[0].windows['5h'].status, 'reconciled_real');
  assert.equal(sameRes.turns[0].windows['5h'].deltaPp, 10);
  assert.equal(sameRes.turns[1].windows['5h'].status, 'estimated', '混入的他号轮次必须保持原样不被错误分摊');

  // 3) tracker 账号快照表 LRU 封顶（写入 80 个不同账号后最旧被淘汰，最新保留且大小写无关可读）
  const tracker = taskQuota.createTaskQuotaTracker();
  for (let i = 0; i < 80; i++) {
    tracker.recordSnapshot({
      fetchedAtMs: nowMs + i * 1000,
      accountScopeKey: `ACCT_BOUND_${i}`,
      snapshot: { pools: [] }
    }, { nowMs: nowMs + i * 1000 });
  }
  assert.equal(tracker.getLatestSnapshot('acct_bound_0'), null, '超 64 个账号上限后最旧快照应被 LRU 淘汰');
  assert.ok(tracker.getLatestSnapshot('acct_bound_79'), '最新快照应保留且支持小写查询');
});

test('v1.0.29 切片 3-3: archiveOldSqliteLedgerCallsSync UNION ALL 全走 idx_calls_ts 索引且零误迁出空日期行', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-arch-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
    const calls = {};

    // 200 条近期热记录（5 天内）
    for (let i = 0; i < 200; i++) {
      calls[`hot_${i}`] = {
        callId: `hot_${i}`,
        cascadeId: `cid_hot_${i % 5}`,
        source: 'desktop',
        accountScopeKey: 'acct_arch',
        date: '2026-12-12',
        timestampMs: nowMs - i * 60000,
        model: 'gemini-4-neon-high',
        inputTokens: 1000,
        outputTokens: 200,
        totalTokens: 1200
      };
    }
    // 5 条超过 30 天的旧记录（带 timestampMs）
    for (let i = 0; i < 5; i++) {
      calls[`old_ts_${i}`] = {
        callId: `old_ts_${i}`,
        cascadeId: 'cid_old',
        source: 'desktop',
        accountScopeKey: 'acct_arch',
        date: '2026-10-10',
        timestampMs: nowMs - (45 + i) * 86400000,
        model: 'gemini-4-neon-high',
        inputTokens: 2000,
        outputTokens: 400,
        totalTokens: 2400
      };
    }
    // 2 条 timestamp=0 的历史旧日期遗留行（应归档）+ 1 条 timestamp=0 且 date='' 空日期行（不应归档）
    calls.legacy_old_date_1 = {
      callId: 'legacy_old_date_1',
      cascadeId: 'cid_legacy_old',
      source: 'desktop',
      accountScopeKey: 'acct_arch',
      date: '2026-10-01',
      model: 'gemini-4-neon-high',
      inputTokens: 500,
      outputTokens: 100,
      totalTokens: 600
    };
    calls.legacy_empty_date = {
      callId: 'legacy_empty_date',
      cascadeId: 'cid_empty',
      source: 'desktop',
      accountScopeKey: 'acct_arch',
      date: '',
      model: 'gemini-4-neon-high',
      inputTokens: 500,
      outputTokens: 100,
      totalTokens: 600
    };

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    });
    assert.equal(writeRes.ok, true);

    // 人为把 legacy_old_date_1 的 timestamp 置为 0 模拟旧版无时间戳遗留行
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
    const fixDb = new DatabaseSync(sqlitePath);
    try {
      fixDb.prepare("UPDATE calls SET timestamp = 0 WHERE call_key = 'legacy_old_date_1'").run();
      // 验证 EXPLAIN QUERY PLAN 三段 UNION ALL 全部命中 idx_calls_ts
      const plan = fixDb.prepare(
        "EXPLAIN QUERY PLAN SELECT call_key FROM calls WHERE timestamp > 0 AND timestamp < ? "
        + "UNION ALL SELECT call_key FROM calls WHERE timestamp <= 0 AND date != '' AND date < ? "
        + "UNION ALL SELECT call_key FROM calls WHERE timestamp IS NULL AND date != '' AND date < ?"
      ).all(nowMs - 30 * 86400000, '2026-11-14', '2026-11-14');
      const details = plan.map(r => String(r.detail || '')).join(' | ');
      assert.match(details, /USING INDEX idx_calls_ts/i);
      assert.doesNotMatch(details, /SCAN calls\b/i, '冷归档筛选绝不应退化为全表扫描');
    } finally {
      fixDb.close();
    }

    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: 30,
      nowMs,
      tzOffsetMinutes: 480
    });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 6, '应精确归档 5 条超期 timestamp + 1 条 ts=0 旧日期行');
    assert.equal(archRes.remainingCount, 201, '热库应精确保留 200 条近期热行 + 1 条空日期行');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
