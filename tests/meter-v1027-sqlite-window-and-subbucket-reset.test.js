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
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const { createAccountsManager, buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 6-1: summarizeAccountWindowUsage 走 SQLite 时间窗索引下推流式查询（热库+冷归档+NULL时间遗留行），零全表反序列化', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-sqlwin-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const targetScope = buildAccountScopeKey('window-user@example.com');
    const otherScope = buildAccountScopeKey('other-user@example.com');
    const baseMs = Date.UTC(2026, 11, 14, 10, 0, 0);

    // 1. 在热库写入 2000 条噪音记录 + 1 条窗口内目标记录
    const hotCalls = {};
    for (let i = 0; i < 2000; i++) {
      const ts = baseMs - (i + 10) * 60_000; // 全部在窗口之外
      hotCalls[`noise_${i}`] = {
        callId: `noise_${i}`,
        accountScopeKey: i % 2 === 0 ? targetScope : otherScope,
        model: 'claude-opus-5-5',
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        isPriced: true,
        costUSD: 0.01,
        timestampMs: ts,
        date: '2026-12-13'
      };
    }
    hotCalls.hot_in_window = {
      callId: 'hot_in_window',
      accountScopeKey: targetScope,
      model: 'claude-opus-5-5',
      inputTokens: 500_000,
      cacheCreationInputTokens: 400_000,
      cacheReadTokens: 100_000,
      outputTokens: 50_000,
      totalTokens: 1_050_000,
      isPriced: true,
      costUSD: 5.02,
      timestampMs: baseMs + 60_000,
      date: '2026-12-14'
    };
    hotCalls.other_acct_in_window = {
      callId: 'other_acct_in_window',
      accountScopeKey: otherScope,
      model: 'claude-opus-5-5',
      inputTokens: 999_999,
      outputTokens: 100_000,
      totalTokens: 1_099_999,
      isPriced: true,
      costUSD: 6.0,
      timestampMs: baseMs + 90_000,
      date: '2026-12-14'
    };
    const wRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(baseMs).toISOString(),
      calls: hotCalls
    });
    assert.equal(wRes.ok, true);

    // 额外在热库插入 1 条旧 schema 风格（timestamp 列为 NULL，但 payload 内带 created_at）的遗留行
    const hotSqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
    const db = new DatabaseSync(hotSqlitePath);
    try {
      const legacyPayload = JSON.stringify({
        callId: 'legacy_null_ts_call',
        accountScopeKey: targetScope,
        model: 'claude-opus-5-5',
        inputTokens: 250_000,
        outputTokens: 50_000,
        totalTokens: 300_000,
        isPriced: true,
        costUSD: 2.0,
        created_at: new Date(baseMs + 120_000).toISOString()
      });
      db.prepare(
        'INSERT INTO calls (call_key, account_scope_key, date, timestamp, payload) VALUES (?, ?, ?, NULL, ?)'
      ).run('legacy_null_ts_call', targetScope, '2026-12-14', legacyPayload);
    } finally {
      db.close();
    }

    // 2. 在冷归档写入 1 条历史窗口记录（模拟 rebuildQuotaIntervalsFromHistory 回查冷归档窗口）
    const coldMs = Date.UTC(2026, 10, 1, 10, 0, 0);
    const coldPath = storage.getPricingLedgerColdArchivePath(ledgerPath);
    const coldWrite = storage.writeSqliteLedgerAllSync(coldPath.replace(/\.sqlite$/i, '.json'), {
      version: '1.0.0',
      updatedAt: new Date(coldMs).toISOString(),
      calls: {
        cold_hist_call: {
          callId: 'cold_hist_call',
          accountScopeKey: targetScope,
          model: 'claude-opus-5-5',
          inputTokens: 500_000,
          cacheCreationInputTokens: 200_000,
          outputTokens: 50_000,
          totalTokens: 750_000,
          isPriced: true,
          costUSD: 4.0,
          timestampMs: coldMs + 30_000,
          date: '2026-11-01'
        }
      }
    });
    assert.equal(coldWrite.ok, true);

    const beforeStats = collector.getIncrementalReadStats();
    const t0 = Date.now();
    const winRes = collector.summarizeAccountWindowUsage({
      agDir: tmpDir,
      accountScopeKey: targetScope,
      poolKey: 'shared_3p_pool',
      startMs: baseMs,
      endMs: baseMs + 300_000
    });
    const elapsedMs = Date.now() - t0;
    const afterStats = collector.getIncrementalReadStats();

    assert.equal(afterStats.ledgerFullReads, beforeStats.ledgerFullReads, 'SQLite 窗口查询绝不能触发全量反序列化');
    assert.equal(afterStats.sqliteWindowQueries, (beforeStats.sqliteWindowQueries || 0) + 1, '应命中 SQLite 窗口下推计数');
    assert.ok(elapsedMs < 200, `SQLite 索引下推窗口查询应极快，实测 ${elapsedMs}ms`);
    assert.equal(winRes.requestCount, 2, '应精确命中热库目标行 + timestamp IS NULL 遗留行');
    assert.equal(winRes.cacheCreationTokens, 400_000);
    assert.equal(winRes.totalTokens, 1_350_000);
    assert.equal(winRes.costUsd, 7.02);

    // 验证冷归档历史窗口也能零全量命中
    const coldRes = collector.summarizeAccountWindowUsage({
      agDir: tmpDir,
      accountScopeKey: targetScope,
      poolKey: 'shared_3p_pool',
      startMs: coldMs,
      endMs: coldMs + 120_000
    });
    assert.equal(coldRes.requestCount, 1);
    assert.equal(coldRes.cacheCreationTokens, 200_000);
    assert.equal(coldRes.totalTokens, 750_000);
    assert.equal(coldRes.costUsd, 4.0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 6-2: 子桶周期重置自动标记 resetDetected 防污染斜率，且服务端 resetTimeIso 25s 微抖动不误切段', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-subreset-'));
  try {
    const email = 'subbucket@example.com';
    const scopeKey = buildAccountScopeKey(email);
    const mgr = createAccountsManager({ stateDir: tmpDir });
    const t0 = Date.UTC(2026, 11, 14, 10, 0, 0);

    // 先写入初始账号快照（主桶为 weekly=0.70，副桶为 5h=0.20）
    const makeSnap = (wFrac, h5Frac, wResetIso, h5ResetIso) => ({
      pools: [{
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT-OSS',
        remainingFraction: wFrac,
        resetTimeIso: wResetIso,
        primaryBucket: { windowKey: 'weekly', windowShort: '7D', remainingFraction: wFrac, resetTimeIso: wResetIso },
        buckets: [
          { windowKey: 'weekly', windowShort: '7D', remainingFraction: wFrac, resetTimeIso: wResetIso },
          { windowKey: '5h', windowShort: '5H', remainingFraction: h5Frac, resetTimeIso: h5ResetIso }
        ]
      }]
    });

    const store0 = {
      version: 1,
      activeAccountEmail: email,
      accounts: {
        [email]: {
          email,
          quotaSnapshot: makeSnap(0.70, 0.20, '2026-12-20T00:00:00.000Z', '2026-12-14T10:15:00.000Z'),
          lastQuotaUpdatedAtMs: t0
        }
      },
      quotaIntervals: []
    };
    fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(store0), 'utf8');

    // 第 1 次刷新：+5 分钟，weekly 降到 0.65，5h 降到 0.15，且 weekly resetTimeIso 仅抖动 25 秒 -> 必须保持连续不切段
    const r1 = await mgr.refreshAccountQuota(email, {
      nowMs: t0 + 5 * 60_000,
      mockQuotaSnapshot: makeSnap(0.65, 0.15, '2026-12-20T00:00:25.000Z', '2026-12-14T10:15:10.000Z'),
      queryLocalUsageInWindow: () => ({
        requestCount: 3, uncachedInputTokens: 200_000, cacheCreationTokens: 100_000, cacheReadTokens: 0, outputTokens: 20_000, totalTokens: 320_000, costUsd: 1.8
      })
    });
    assert.equal(r1.ok, true);

    // 第 2 次刷新：+12 分钟，weekly 继续降到 0.60（连续合并），但 5h 副桶刚好重置跳升至 1.00！
    const r2 = await mgr.refreshAccountQuota(email, {
      nowMs: t0 + 12 * 60_000,
      mockQuotaSnapshot: makeSnap(0.60, 1.00, '2026-12-20T00:00:25.000Z', '2026-12-14T15:15:00.000Z'),
      queryLocalUsageInWindow: () => ({
        requestCount: 6, uncachedInputTokens: 400_000, cacheCreationTokens: 200_000, cacheReadTokens: 0, outputTokens: 40_000, totalTokens: 640_000, costUsd: 3.6
      })
    });
    assert.equal(r2.ok, true);

    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, 'accounts_v1.json'), 'utf8'));
    assert.equal(saved.quotaIntervals.length, 1, '25s resetTimeIso 抖动与连续消耗不应误切段');
    const iv = saved.quotaIntervals[0];
    assert.equal(iv.splitReason, null);
    assert.equal(iv.bucketDeltas['5h'].resetDetected, true, '副桶 5h 发生重置跳升必须标记 resetDetected');
    assert.equal(Boolean(iv.bucketDeltas.weekly.resetDetected), false, '未重置的 weekly 桶不应标记 resetDetected');

    // 验证斜率估计器严格跳过 resetDetected=true 的 5h 脏桶，同时仍能用 weekly 桶正确反推总容量
    const est5h = core.estimateQuotaCapacityFromLedgerSamples({
      accountScopeKey: scopeKey,
      poolKey: 'shared_3p_pool',
      windowKey: '5h',
      remainingFraction: 0.90,
      quotaIntervals: saved.quotaIntervals
    });
    assert.equal(est5h.estTotalTokens, null, '被重置污染的 5h 桶样本必须被斜率估计器拒绝');

    const est7d = core.estimateQuotaCapacityFromLedgerSamples({
      accountScopeKey: scopeKey,
      poolKey: 'shared_3p_pool',
      windowKey: 'weekly',
      remainingFraction: 0.60,
      quotaIntervals: saved.quotaIntervals
    });
    // weekly 下降 0.10 消耗 640K -> 总容量 6,400,000，剩余 60% = 3,840,000
    assert.equal(est7d.estTotalTokens, 6_400_000);
    assert.equal(est7d.estRemainingTokens, 3_840_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 6-3: rebuildQuotaIntervalsFromHistory 合并相邻区间时保留并融合 bucketDeltas、cacheCreationTokens 与 costUsd', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-rebuild-'));
  try {
    const email = 'rebuild@example.com';
    const scopeKey = buildAccountScopeKey(email);
    const mgr = createAccountsManager({ stateDir: tmpDir });
    const t0 = Date.UTC(2026, 11, 14, 11, 0, 0);

    const store = {
      version: 1,
      activeAccountEmail: email,
      accounts: { [email]: { email } },
      quotaIntervals: [
        {
          id: 'iv_1',
          email,
          accountScopeKey: scopeKey,
          poolKey: 'shared_3p_pool',
          windowKey: 'weekly',
          startAtMs: t0,
          endAtMs: t0 + 60_000,
          startRemainingPct: 80,
          endRemainingPct: 75,
          deltaPp: -5,
          bucketDeltas: {
            weekly: { windowKey: 'weekly', startRemainingFraction: 0.80, endRemainingFraction: 0.75, deltaPp: -5, resetTimeIso: '2026-12-20T00:00:00.000Z' },
            '5h': { windowKey: '5h', startRemainingFraction: 0.50, endRemainingFraction: 0.40, deltaPp: -10, resetTimeIso: '2026-12-14T16:00:00.000Z' }
          },
          isReliableContinuous: true,
          splitReason: null,
          hasSamplingGap: false
        },
        {
          id: 'iv_2',
          email,
          accountScopeKey: scopeKey,
          poolKey: 'shared_3p_pool',
          windowKey: 'weekly',
          startAtMs: t0 + 60_000,
          endAtMs: t0 + 180_000,
          startRemainingPct: 75,
          endRemainingPct: 70,
          deltaPp: -5,
          bucketDeltas: {
            weekly: { windowKey: 'weekly', startRemainingFraction: 0.75, endRemainingFraction: 0.70, deltaPp: -5, resetTimeIso: '2026-12-20T00:00:00.000Z' },
            '5h': { windowKey: '5h', startRemainingFraction: 0.40, endRemainingFraction: 0.30, deltaPp: -10, resetTimeIso: '2026-12-14T16:00:00.000Z' }
          },
          isReliableContinuous: true,
          splitReason: null,
          hasSamplingGap: false
        }
      ]
    };
    fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(store), 'utf8');

    const res = mgr.rebuildQuotaIntervalsFromHistory({
      queryLocalUsageInWindow: () => ({
        requestCount: 4,
        uncachedInputTokens: 300_000,
        cacheCreationTokens: 500_000,
        cacheReadTokens: 100_000,
        outputTokens: 50_000,
        totalTokens: 950_000,
        costUsd: 4.75,
        keepaliveRequests: 0,
        keepaliveTokens: 0
      })
    });
    assert.equal(res.ok, true);
    assert.equal(res.afterCount, 1);
    const mergedIv = res.intervals[0];
    assert.equal(mergedIv.cacheCreationTokens, 500_000);
    assert.equal(mergedIv.costUsd, 4.75);
    assert.equal(mergedIv.bucketDeltas.weekly.startRemainingFraction, 0.8);
    assert.equal(mergedIv.bucketDeltas.weekly.endRemainingFraction, 0.7);
    assert.equal(mergedIv.bucketDeltas.weekly.deltaPp, -10);
    assert.equal(mergedIv.bucketDeltas['5h'].startRemainingFraction, 0.5);
    assert.equal(mergedIv.bucketDeltas['5h'].endRemainingFraction, 0.3);
    assert.equal(mergedIv.bucketDeltas['5h'].deltaPp, -20);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
