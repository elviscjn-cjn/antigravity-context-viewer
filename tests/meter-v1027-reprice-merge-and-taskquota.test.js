'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const taskQuota = require(path.join(ROOT_DIR, 'lib', 'meter-task-quota'));

test('Round 4-1: 纯 SQLite 账本（无 JSON 文件）支持局部增量 repriceUnpricedLedgerCalls 并保留写缓存计费', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-sqlreprice-'));
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);

    // 仅存在 .sqlite 文件，不存在 pricing_ledger_v1.json
    const wRes = storage.writeSqliteLedgerAllSync(ledgerJsonPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        unpriced_cw_call: {
          callId: 'unpriced_cw_call',
          accountScopeKey: 'reprice@example.com',
          model: 'claude-opus-5-5',
          inputTokens: 1_000_000,
          cacheCreationInputTokens: 1_000_000,
          cacheReadTokens: 0,
          outputTokens: 100_000,
          totalTokens: 2_100_000,
          isPriced: false,
          costUSD: 0,
          date: '2026-12-14',
          timestampMs: nowMs
        },
        already_priced_call: {
          callId: 'already_priced_call',
          accountScopeKey: 'reprice@example.com',
          model: 'gemini-4-neon',
          inputTokens: 500_000,
          outputTokens: 100_000,
          totalTokens: 600_000,
          isPriced: true,
          modelKey: 'gemini-4-neon',
          costUSD: 3.0,
          date: '2026-12-14',
          timestampMs: nowMs
        }
      }
    });
    assert.equal(wRes.ok, true);
    assert.equal(fs.existsSync(ledgerJsonPath), false, '确认无旧 JSON 文件仅纯 SQLite');

    const count = collector.repriceUnpricedLedgerCalls(tmpDir);
    assert.equal(count, 1, '纯 SQLite 账本必须能局部重定价 1 条未计价记录');

    const reloaded = storage.readSqliteLedgerAllSync(ledgerJsonPath);
    const updated = reloaded.calls.unpriced_cw_call;
    assert.equal(updated.isPriced, true);
    assert.equal(updated.modelKey, 'claude-opus-5-5');
    // Opus 5.5: 1M in ($4) + 1M cacheWrite ($5) + 0.1M out ($2) = $11.00
    assert.equal(updated.costUSD, 11.0);
    // 已计价旧记录原样保留
    assert.equal(reloaded.calls.already_priced_call.costUSD, 3.0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 4-2: recordModelCalls 合并流式与终态记录时完整保留 cacheCreationInputTokens 并重算精确费用', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-mergecw-'));
  try {
    const cid = '44444444-5555-6666-7777-888888888888';
    const createdAt = '2026-12-14T10:00:00.000Z';

    // 第一笔流式入账：带 cacheCreationInputTokens
    const r1 = collector.recordModelCalls([{
      callId: 'resp_merge_cw_001',
      cascadeId: cid,
      stepIndex: 1,
      model: 'claude-sonnet-5-5',
      inputTokens: 100_000,
      cacheCreationInputTokens: 400_000,
      cacheReadTokens: 0,
      outputTokens: 10_000,
      status: 'streaming',
      created_at: createdAt
    }], { agDir: tmpDir });
    assert.equal(r1.ok, true);
    assert.equal(r1.changed, true);

    // 第二笔终态入账：outputTokens 增长，即使未重复带 cacheCreationInputTokens 也应保留已有写缓存并重算准确价格
    const r2 = collector.recordModelCalls([{
      callId: 'resp_merge_cw_001',
      cascadeId: cid,
      stepIndex: 1,
      model: 'claude-sonnet-5-5',
      inputTokens: 100_000,
      cacheReadTokens: 0,
      outputTokens: 100_000,
      status: 'final',
      created_at: createdAt
    }], { agDir: tmpDir });
    assert.equal(r2.ok, true);
    assert.equal(r2.changed, true);

    const ledger = collector.loadPricingLedger(tmpDir);
    const saved = ledger.calls.resp_merge_cw_001;
    assert.ok(saved);
    assert.equal(saved.status, 'final');
    assert.equal(saved.cacheCreationInputTokens, 400_000);
    assert.equal(saved.totalTokens, 600_000);
    // Sonnet 5.5: 0.1M*2 ($0.2) + 0.4M*2.5 ($1.0) + 0.1M*10 ($1.0) = $2.20
    assert.equal(saved.costUSD, 2.2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 4-3: createTaskQuotaTracker 有界淘汰已结算历史任务，防止长生命周期运行内存泄漏并保留在途任务', () => {
  const tracker = taskQuota.createTaskQuotaTracker({ maxRetainedTasks: 20, syncWindowMs: 10000 });
  const baseMs = Date.UTC(2026, 11, 14, 8, 0, 0);
  const makeSnap = (frac, ts) => ({
    accountScopeKey: 'acct_tq@example.com',
    fetchedAtMs: ts,
    snapshot: {
      pools: [{
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        buckets: [
          { windowKey: '5h', remainingFraction: frac, resetAtMs: baseMs + 5 * 3600 * 1000 },
          { windowKey: 'weekly', remainingFraction: frac, resetAtMs: baseMs + 7 * 86400 * 1000 }
        ]
      }]
    }
  });

  // 连续跑 45 个已结算任务 + 1 个持续运行中的在途任务
  tracker.recordSnapshot(makeSnap(0.99, baseMs), { nowMs: baseMs });
  tracker.beginTask({ taskId: 'running_keep', accountScopeKey: 'acct_tq@example.com', poolKey: 'shared_gemini_main', nowMs: baseMs + 10 });

  for (let i = 0; i < 45; i++) {
    const tStart = baseMs + 1000 + i * 2000;
    const tEnd = tStart + 500;
    tracker.recordSnapshot(makeSnap(Math.max(0.1, 0.99 - i * 0.01), tStart), { nowMs: tStart });
    tracker.beginTask({ taskId: `done_${i}`, accountScopeKey: 'acct_tq@example.com', poolKey: 'shared_gemini_main', nowMs: tStart });
    tracker.finishTask(`done_${i}`, { nowMs: tEnd });
    tracker.recordSnapshot(makeSnap(Math.max(0.1, 0.985 - i * 0.01), tEnd + 100), { nowMs: tEnd + 100 });
  }

  // 在途 running_keep 任务必须始终保留，最老的已结算 done_0 已被淘汰
  assert.ok(tracker.getTaskObservation('running_keep'), '运行中的任务绝不可被淘汰');
  assert.equal(tracker.getTaskObservation('done_0'), null, '超过 maxRetainedTasks 上限的最旧已结算任务应已被回收');
  assert.ok(tracker.getTaskObservation('done_44'), '最新完成的任务应被保留');
});
