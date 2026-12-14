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
const cliMonitor = require(path.join(ROOT_DIR, 'lib', 'meter-cli-monitor'));
const { buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 14-1: scanCliSessions 走 SQLite source 索引下推零全表读，并精确核算 CLI 写缓存上下文、命中率与 timestampMs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cli-pushdown-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const baseMs = Date.UTC(2026, 11, 14, 10, 0, 0);
    const calls = {};
    // 写入 1200 条 desktop 噪音调用，验证 SQLite 按 source='cli' 下推不触发全表加载
    for (let i = 0; i < 1200; i++) {
      calls[`desk_${i}`] = {
        callId: `desk_${i}`,
        source: 'desktop',
        cascadeId: `desk-sess-${i % 10}`,
        model: 'gemini-4-neon',
        inputTokens: 10000,
        outputTokens: 1000,
        totalTokens: 11000,
        timestampMs: baseMs - i * 1000
      };
    }
    calls.cli_step_1 = {
      callId: 'cli_step_1',
      source: 'cli',
      cascadeId: 'cli-sess-alpha',
      stepIndex: 1,
      model: 'claude-opus-5-5',
      inputTokens: 20_000,
      cacheCreationInputTokens: 80_000,
      cacheReadTokens: 100_000,
      outputTokens: 5_000,
      timestampMs: baseMs + 60_000
    };
    calls.cli_step_2 = {
      callId: 'cli_step_2',
      source: 'cli',
      cascadeId: 'cli-sess-alpha',
      stepIndex: 2,
      model: 'claude-opus-5-5',
      inputTokens: 10_000,
      cacheCreationInputTokens: 40_000,
      cacheReadTokens: 150_000,
      outputTokens: 6_000,
      timestampMs: baseMs + 120_000
    };
    const wRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(baseMs + 120_000).toISOString(),
      calls
    });
    assert.equal(wRes.ok, true);

    // 1. 直接校验底层 forEachSqliteLedgerCallsBySourceSync 仅扫描 2 条 cli 记录
    const streamed = [];
    const bySrc = storage.forEachSqliteLedgerCallsBySourceSync(ledgerPath, 'cli', (c, k) => streamed.push(k), { requireHot: true });
    assert.equal(bySrc.ok, true);
    assert.equal(bySrc.scanned, 2);
    assert.equal(streamed.length, 2);

    // 2. 校验 scanCliSessions 零全表读 (ledgerFullReads === 0) 且写缓存完整计入
    collector.clearIncrementalReadCachesForTest();
    const snap = cliMonitor.scanCliSessions({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      nowMs: baseMs + 130_000
    });
    assert.equal(collector.getIncrementalReadStatsForTest().ledgerFullReads, 0, 'SQLite source 下推后不应触发 loadPricingLedger 全表反序列化');
    const sess = snap.sessions.find(s => s.sessionId === 'cli-sess-alpha');
    assert.ok(sess, '应扫描出 cli-sess-alpha 会话');
    assert.equal(sess.sessionInputTokens, 30_000);
    assert.equal(sess.sessionCacheCreationTokens, 120_000);
    assert.equal(sess.sessionCacheTokens, 250_000);
    assert.equal(sess.sessionOutputTokens, 11_000);
    assert.equal(sess.sessionTotalTokens, 411_000);
    // 末轮上下文占用应包含写缓存：10k + 40k + 150k + 6k = 206k
    assert.equal(sess.contextUsedTokens, 206_000);
    // 缓存命中率分母包含写缓存：250k / (30k + 120k + 250k) = 62.5%
    assert.equal(sess.cacheHitRate, 62.5);
    assert.equal(sess.lastActiveMs, baseMs + 120_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 14-2: CLI transcript.jsonl 尾解析完整透传 cache_creation_tokens 到上下文与命中率', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cli-tail-cw-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    const logsDir = path.join(agCliDir, 'brain', 'cli-tail-sess', '.system_generated', 'logs');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    const tPath = path.join(logsDir, 'transcript.jsonl');
    const nowIso = '2026-12-14T11:00:00.000Z';
    const lines = [
      JSON.stringify({ type: 'USER_INPUT', created_at: nowIso, text: 'hello' }),
      JSON.stringify({
        type: 'MODEL_RESPONSE',
        created_at: nowIso,
        model: 'claude-opus-5-5',
        usage: {
          input_tokens: 20_000,
          cache_creation_input_tokens: 80_000,
          cache_read_tokens: 100_000,
          output_tokens: 5_000
        }
      })
    ];
    fs.writeFileSync(tPath, lines.join('\n') + '\n', 'utf8');

    const snap = cliMonitor.scanCliSessions({
      agDir,
      agCliDir,
      stateDir: tmpDir,
      nowMs: Date.parse(nowIso) + 5000
    });
    const sess = snap.sessions.find(s => s.sessionId === 'cli-tail-sess');
    assert.ok(sess);
    assert.equal(sess.sessionInputTokens, 20_000);
    assert.equal(sess.sessionCacheCreationTokens, 80_000);
    assert.equal(sess.sessionCacheTokens, 100_000);
    assert.equal(sess.sessionOutputTokens, 5_000);
    assert.equal(sess.contextUsedTokens, 205_000);
    // 100k / (20k + 80k + 100k) = 50%
    assert.equal(sess.cacheHitRate, 50);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 14-3: archiveColdPricingLedger 迁出冷记录后自动失效 API 汇总缓存且累计价值零丢失', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-archive-cache-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const scopeKey = buildAccountScopeKey('archive-cache@example.com');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);

    storage.safeWriteJsonSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        old_call_45d: {
          callId: 'old_call_45d',
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 100_000,
          cacheCreationInputTokens: 50_000,
          outputTokens: 10_000,
          totalTokens: 160_000,
          isPriced: true,
          costUSD: 3.5,
          timestampMs: nowMs - 45 * 86400_000,
          date: '2026-10-30'
        },
        recent_call_1h: {
          callId: 'recent_call_1h',
          accountScopeKey: scopeKey,
          model: 'claude-opus-5-5',
          inputTokens: 50_000,
          outputTokens: 5_000,
          totalTokens: 55_000,
          isPriced: true,
          costUSD: 1.5,
          timestampMs: nowMs - 3600_000,
          date: '2026-12-14'
        }
      }
    });

    const accountsList = [{ email: 'archive-cache@example.com', accountScopeKey: scopeKey }];
    const before = collector.computeAccountApiUsageSummary(accountsList, { agDir: tmpDir, nowMs })[scopeKey];
    assert.equal(before.totalApiCostUsd, 5);
    assert.equal(before.tokenBreakdown.cacheCreationTokens, 50_000);

    const archRes = collector.archiveColdPricingLedger(tmpDir, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 1);

    const after = collector.computeAccountApiUsageSummary(accountsList, { agDir: tmpDir, nowMs })[scopeKey];
    assert.equal(after.totalApiCostUsd, 5);
    assert.equal(after.tokenBreakdown.cacheCreationTokens, 50_000);
    assert.equal(after.callCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
