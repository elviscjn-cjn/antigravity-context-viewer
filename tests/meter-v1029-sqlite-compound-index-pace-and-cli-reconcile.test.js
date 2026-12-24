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
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const cliMonitor = require(path.join(ROOT_DIR, 'lib', 'meter-cli-monitor'));
const cliCompanion = require(path.join(ROOT_DIR, 'lib', 'meter-cli-companion'));

test('v1.0.29 切片 1-1: SQLite 窗口下推 UNION ALL 命中复合索引双列裁剪且规范化大小写 source', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-sql-win-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
    const fiveHoursAgo = nowMs - 5 * 3600 * 1000;
    const calls = {};

    for (let i = 0; i < 4000; i++) {
      const ts = fiveHoursAgo - 60000 - i * 500000;
      calls[`hist_${i}`] = {
        callId: `hist_${i}`,
        cascadeId: `cid_hist_${i % 20}`,
        source: 'desktop',
        accountScopeKey: 'acct_main@example.com',
        date: '2026-12-01',
        timestampMs: ts,
        model: 'gemini-4-neon-high',
        inputTokens: 1000,
        outputTokens: 200,
        totalTokens: 1200
      };
    }

    calls.win_1 = {
      callId: 'win_1',
      cascadeId: 'cid_win_1',
      source: 'CLI',
      accountScopeKey: 'acct_main@example.com',
      date: '2026-12-14',
      timestampMs: nowMs - 10 * 60 * 1000,
      model: 'gemini-4-neon-high',
      inputTokens: 5000,
      cacheCreationInputTokens: 2000,
      outputTokens: 1000,
      totalTokens: 8000
    };
    calls.win_2 = {
      callId: 'win_2',
      cascadeId: 'cid_win_2',
      source: 'desktop',
      accountScopeKey: 'ACCT_MAIN@EXAMPLE.COM',
      date: '2026-12-14',
      timestampMs: nowMs - 2 * 60 * 1000,
      model: 'gemini-4-neon-high',
      inputTokens: 3000,
      outputTokens: 500,
      totalTokens: 3500
    };
    calls.legacy_zero_ts = {
      callId: 'legacy_zero_ts',
      cascadeId: 'cid_legacy',
      source: 'desktop',
      accountScopeKey: 'acct_main@example.com',
      date: '',
      model: 'gemini-4-neon-high',
      inputTokens: 900,
      outputTokens: 100,
      totalTokens: 1000
    };

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    });
    assert.equal(writeRes.ok, true);

    const matchedKeys = [];
    const t0 = Date.now();
    const winRes = storage.forEachSqliteLedgerCallsInWindowSync(
      ledgerPath,
      {
        accountScopeKey: 'acct_main@example.com',
        startMs: fiveHoursAgo,
        endMs: nowMs,
        includeColdArchive: false
      },
      (_call, key) => matchedKeys.push(key)
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(winRes.ok, true);
    assert.equal(winRes.scanned, 3, '复合索引下推应仅扫描窗口内 2 条 + 遗留 1 条，避免扫 4000 条历史行');
    assert.deepEqual(matchedKeys.sort(), ['legacy_zero_ts', 'win_1', 'win_2']);
    assert.ok(elapsedMs < 500, `4000 条大账本窗口下推应毫秒级完成，实际耗时 ${elapsedMs}ms`);

    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
    const db = new DatabaseSync(sqlitePath, { readOnly: true });
    try {
      const plan = db.prepare(
        'EXPLAIN QUERY PLAN SELECT call_key, payload FROM calls WHERE account_scope_key IN (?, ?) AND timestamp >= ? AND timestamp <= ? '
        + 'UNION ALL SELECT call_key, payload FROM calls WHERE account_scope_key IN (?, ?) AND timestamp <= 0 '
        + 'UNION ALL SELECT call_key, payload FROM calls WHERE account_scope_key IN (?, ?) AND timestamp IS NULL'
      ).all('acct_main@example.com', 'ACCT_MAIN@EXAMPLE.COM', fiveHoursAgo, nowMs, 'acct_main@example.com', 'ACCT_MAIN@EXAMPLE.COM', 'acct_main@example.com', 'ACCT_MAIN@EXAMPLE.COM');
      const details = plan.map(r => String(r.detail || '')).join(' | ');
      assert.match(details, /idx_calls_account_ts\s*\(account_scope_key=\?\s+AND\s+timestamp>\?\s+AND\s+timestamp<\?\)/i);

      const srcRow = db.prepare('SELECT source FROM calls WHERE call_key = ?').get('win_1');
      assert.equal(srcRow?.source, 'cli');
    } finally {
      db.close();
    }

    const cliKeys = [];
    const cliRes = storage.forEachSqliteLedgerCallsBySourceSync(ledgerPath, 'cli', (_c, k) => cliKeys.push(k), {
      includeColdArchive: false,
      requireHot: true
    });
    assert.equal(cliRes.ok, true);
    assert.deepEqual(cliKeys, ['win_1']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.0.29 切片 1-2: evaluateQuotaPace 窗口全兼容/秒级时间戳/早期重度消耗倒计时，及 0% 耗尽态保留满池容量估算', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00.000Z');

  const sevenDaysMs = 7 * 24 * 3600 * 1000;
  const elapsed4hMs = 4 * 3600 * 1000;
  const burstPace = core.evaluateQuotaPace({
    windowKey: '7d',
    remainingFraction: 0.60,
    resetAtMs: nowMs + (sevenDaysMs - elapsed4hMs)
  }, nowMs);
  assert.equal(burstPace.available, true);
  assert.equal(burstPace.tierKey, 'fast');
  assert.ok(Number.isFinite(burstPace.estRunoutMs), '早期重度消耗（>=15%）应给出 estRunoutMs 预警');
  assert.ok(Math.abs(burstPace.estRunoutMs - 6 * 3600 * 1000) < 60000, `预期约 6h，实际 ${burstPace.estRunoutMs}ms`);

  const quietEarly = core.evaluateQuotaPace({
    windowKey: 'weekly',
    remainingFraction: 0.95,
    resetAtMs: nowMs + (sevenDaysMs - elapsed4hMs)
  }, nowMs);
  assert.equal(quietEarly.available, true);
  assert.equal(quietEarly.estRunoutMs, null);

  const secResetPace = core.evaluateQuotaPace({
    bucketId: 'quota_five_hour_pool',
    remainingFraction: 0.5,
    resetAtMs: Math.floor((nowMs + 2.5 * 3600 * 1000) / 1000)
  }, nowMs);
  assert.equal(secResetPace.available, true);
  assert.equal(secResetPace.windowDurationMs, 5 * 3600 * 1000);
  assert.equal(secResetPace.timePct, 50);
  assert.equal(core.evaluateQuotaPace({ windowKey: 'daily', remainingFraction: 0.5, resetAtMs: nowMs + 3600000 }, nowMs).available, false);

  const exhaustedWithLedger = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: 'acct_zero@example.com',
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    remainingFraction: 0,
    poolWindowUsage: { windowLedgerTokens: 85000000, windowCostUsd: 24.5 }
  });
  assert.equal(exhaustedWithLedger.source, 'exhausted');
  assert.equal(exhaustedWithLedger.capacitySource, 'window_ledger');
  assert.equal(exhaustedWithLedger.reason, 'quota_exhausted');
  assert.equal(exhaustedWithLedger.estRemainingTokens, 0);
  assert.equal(exhaustedWithLedger.estRemainingApiUsd, 0);
  assert.equal(exhaustedWithLedger.estTotalTokens, 85000000);
  assert.equal(exhaustedWithLedger.estTotalApiUsd, 24.5);

  const exhaustedNoSamples = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: 'acct_zero@example.com',
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    remainingFraction: 0
  });
  assert.equal(exhaustedNoSamples.source, 'exhausted');
  assert.equal(exhaustedNoSamples.estTotalTokens, null);
  assert.equal(exhaustedNoSamples.estRemainingTokens, 0);
});

test('v1.0.29 切片 1-3: 多端对账大小写无关/responseId去重、CLI queryCliUsage 写缓存闭环、scanCliSessions timestampMs 与 companion 原子写', async () => {
  const recon = core.buildUsageOverviewReconciliation([
    {
      responseId: 'resp_dup_1',
      source: 'CLI',
      accountScopeKey: 'ACCT_ELVIS@EXAMPLE.COM',
      timestampMs: Date.parse('2026-12-14T00:30:00.000Z'),
      modelExactId: 'claude-opus-5-5',
      inputTokens: 100000,
      cacheCreationInputTokens: 200000,
      cacheReadTokens: 300000,
      outputTokens: 10000,
      status: 'final'
    },
    {
      responseId: 'resp_dup_1',
      source: 'cli',
      accountScopeKey: 'acct_elvis@example.com',
      timestampMs: Date.parse('2026-12-14T00:30:00.000Z'),
      modelExactId: 'claude-opus-5-5',
      inputTokens: 100000,
      cacheCreationInputTokens: 200000,
      cacheReadTokens: 300000,
      outputTokens: 10000,
      status: 'final'
    }
  ], {
    source: 'CLI',
    accountScopeKey: 'acct_elvis@example.com',
    startDate: '2026-12-14',
    endDate: '2026-12-14',
    tzOffsetMinutes: 480
  });
  assert.equal(recon.requests.total, 1, '无 callId 时应按 responseId 去重防双计');
  assert.equal(recon.tokens.cacheWrite, 200000);
  assert.equal(recon.tokens.grandTotal, 610000);
  assert.equal(recon.cost.pricedCount, 1, '仅有 modelExactId 时应自动补算费用');
  assert.ok(recon.cost.totalCostUSD > 0);

  const fakeHistory = {
    summary: {
      grandTotalTokens: 1000000,
      totalInputTokens: 200000,
      totalCacheCreationTokens: 300000,
      totalCacheTokens: 400000,
      totalOutputTokens: 100000,
      totalSteps: 10,
      activeDaysCount: 2,
      todayTokens: 999999
    },
    dailyMap: {
      '2026-12-13': { total: 600000, input: 100000, cacheWrite: 200000, cache: 250000, output: 50000, steps: 6 },
      '2026-12-14': { total: 400000, input: 100000, cacheWrite: 100000, cache: 150000, output: 50000, steps: 4 }
    },
    dailyMapBySource: {
      desktop: { '2026-12-14': { total: 300000, input: 75000, cacheWrite: 75000, cache: 112500, output: 37500, steps: 3 } },
      cli: { '2026-12-14': { total: 100000, input: 25000, cacheWrite: 25000, cache: 37500, output: 12500, steps: 1 } },
      legacyUnallocated: {}
    },
    dailyModelMapBySource: {
      all: {
        '2026-12-14': {
          'claude-opus-5-5': { total: 400000, input: 100000, cacheWrite: 100000, cache: 150000, output: 50000, steps: 4 }
        }
      }
    },
    modelMetaByKey: { 'claude-opus-5-5': { label: 'Claude Opus 5.5' } }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-cli-rec-'));
  try {
    const todayRes = await cliMonitor.queryCliUsage({
      period: 'today',
      now: new Date('2026-12-14T00:15:00.000Z'),
      tzOffsetMinutes: 480,
      agDir: tmpDir,
      stateDir: tmpDir,
      _history: fakeHistory
    });
    assert.equal(todayRes.ok, true);
    assert.equal(todayRes.totals.totalTokens, 400000, '自定义 now 应严格按目标日期 dailyMap[todayKey] 核算');
    assert.equal(todayRes.totals.cacheCreationTokens, 100000);
    assert.equal(todayRes.topModels[0].cacheCreationTokens, 100000);

    const agCliDir = path.join(tmpDir, 'cli');
    const agDir = path.join(tmpDir, 'ag');
    const sid = 'sess-v1029-tsms';
    const logsDir = path.join(agCliDir, 'brain', sid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.mkdirSync(agDir, { recursive: true });
    const oldTranscriptTime = '2026-12-14T10:00:00.000Z';
    const newerLedgerMs = Date.parse('2026-12-14T10:05:00.000Z');
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      JSON.stringify({
        type: 'MODEL_CALL',
        step_index: 1,
        model: 'claude-opus-5-5',
        created_at: oldTranscriptTime,
        status: 'FINAL',
        input_tokens: 1000,
        cache_creation_tokens: 500,
        cache_read_tokens: 2000,
        output_tokens: 300,
        total_tokens: 3800
      }) + '\n',
      'utf8'
    );
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(newerLedgerMs).toISOString(),
      calls: {
        cli_newer: {
          callId: 'cli_newer',
          cascadeId: sid,
          source: 'cli',
          stepIndex: 2,
          model: 'claude-opus-5-5',
          timestampMs: newerLedgerMs,
          inputTokens: 4000,
          cacheCreationInputTokens: 3000,
          cacheReadTokens: 10000,
          outputTokens: 2000,
          totalTokens: 19000,
          streamingSec: 20,
          status: 'final'
        }
      }
    });
    const scanRes = cliMonitor.scanCliSessions({
      homeDir: tmpDir,
      agCliDir,
      agDir,
      stateDir: tmpDir,
      nowMs: newerLedgerMs + 10000
    });
    assert.equal(scanRes.ok, true);
    const matched = scanRes.sessions.find(s => s.sessionId === sid);
    assert.ok(matched);
    assert.equal(matched.contextUsedTokens, 19000, '更新的 SQLite timestampMs 记录不应被旧 transcript 尾行覆盖');
    assert.equal(matched.sessionCacheCreationTokens, 3000);
    assert.equal(matched.latestCallMetrics?.stepIndex, 2);

    cliCompanion.recordProcessSessionBinding({
      pid: process.pid,
      sessionId: sid,
      cwd: tmpDir,
      stateDir: tmpDir
    });
    const bound = cliCompanion.getProcessSessionBinding(process.pid, { stateDir: tmpDir });
    assert.equal(bound?.sessionId, sid);
    cliCompanion.removeProcessSessionBinding(process.pid, { stateDir: tmpDir });
    assert.equal(cliCompanion.getProcessSessionBinding(process.pid, { stateDir: tmpDir }), null);
    const leftoverTmp = fs.readdirSync(tmpDir).filter(f => f.includes('.tmp'));
    assert.deepEqual(leftoverTmp, [], '原子落盘后不应残留临时文件');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
