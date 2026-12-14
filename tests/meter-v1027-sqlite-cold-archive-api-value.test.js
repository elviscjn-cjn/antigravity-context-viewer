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

test('Round 3-1: SQLite 热库+冷归档流式融合核算账号 API Value，冷归档后累计等值美元与 cacheCreationTokens 零缩水', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-sqlcold-'));
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const oldMs = nowMs - 45 * 86400 * 1000;
    const recentMs = nowMs - 2 * 3600 * 1000;

    // 写入包含 45 天前（将被冷归档）与 2 小时前（留在热库）两条调用的 SQLite 账本
    const writeRes = storage.writeSqliteLedgerAllSync(ledgerJsonPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        call_old_45d: {
          callId: 'call_old_45d',
          accountScopeKey: 'cold@example.com',
          model: 'claude-opus-5-5',
          inputTokens: 1_000_000,
          cacheCreationInputTokens: 2_000_000,
          cacheReadTokens: 10_000_000,
          outputTokens: 500_000,
          date: '2026-10-30',
          timestampMs: oldMs
        },
        call_recent_2h: {
          callId: 'call_recent_2h',
          accountScopeKey: 'cold@example.com',
          model: 'gemini-4-neon',
          inputTokens: 1_000_000,
          cacheReadTokens: 2_000_000,
          outputTokens: 100_000,
          date: '2026-12-14',
          timestampMs: recentMs
        }
      }
    });
    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.written, 2);

    const accounts = [{
      accountScopeKey: 'cold@example.com',
      email: 'cold@example.com',
      quotaSnapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{ windowKey: 'weekly', remainingFraction: 0.9, resetAtMs: nowMs + 5 * 86400 * 1000 }]
        }]
      }
    }];

    // 归档前基线：Claude Opus 5.5 ($26.00, 节省 $38.00) + Gemini 4 Neon ($4.80, 节省 $5.70) = $30.80
    const beforeSummary = collector.computeAccountApiUsageSummary(accounts, { stateDir: tmpDir, nowMs });
    assert.equal(beforeSummary['cold@example.com'].totalApiCostUsd, 30.8);
    assert.equal(beforeSummary['cold@example.com'].rolling7dApiCostUsd, 4.8);
    assert.equal(beforeSummary['cold@example.com'].tokenBreakdown.cacheCreationTokens, 2_000_000);

    // 执行冷归档（30 天），将 call_old_45d 迁至 .cold-archive.sqlite
    const archRes = collector.archiveColdPricingLedger(tmpDir, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 1);

    // 确认热库只剩 1 条，冷归档有 1 条
    const hotOnly = storage.readSqliteLedgerAllSync(ledgerJsonPath);
    const coldOnly = storage.readSqliteColdArchiveAllSync(ledgerJsonPath);
    assert.equal(Object.keys(hotOnly.calls).length, 1);
    assert.equal(Object.keys(coldOnly.calls).length, 1);

    // 归档后再次调用 computeAccountApiUsageSummary（通过 SQLite 流式热+冷融合）：累计必须严格等于 $30.80 零缩水！
    const afterSummary = collector.computeAccountApiUsageSummary(accounts, { stateDir: tmpDir, nowMs: nowMs + 60000 });
    assert.equal(afterSummary['cold@example.com'].totalApiCostUsd, 30.8, '冷归档后累计 API 价值必须热冷合并零缩水');
    assert.equal(afterSummary['cold@example.com'].equivalentApiSpendUsd, 30.8);
    assert.equal(afterSummary['cold@example.com'].rolling7dApiCostUsd, 4.8);
    assert.equal(afterSummary['cold@example.com'].cacheSavingsUsd, 43.7);
    assert.equal(afterSummary['cold@example.com'].tokenBreakdown.cacheCreationTokens, 2_000_000);
    assert.equal(afterSummary['cold@example.com'].costBreakdown.cacheCreationUsd, 10.0);
    assert.equal(afterSummary['cold@example.com'].callCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 3-2: 损坏的 .sqlite 账本文件优雅降级回退 JSON 账本，不抛未捕获异常', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-sqlcorrupt-'));
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerJsonPath);
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);

    // 写入损坏的 SQLite 头部 + 合法的 JSON 兜底账本
    fs.writeFileSync(sqlitePath, 'NOT_A_VALID_SQLITE_DATABASE_HEADER_CORRUPT_BYTES', 'utf8');
    fs.writeFileSync(ledgerJsonPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        fallback_call_1: {
          callId: 'fallback_call_1',
          accountScopeKey: 'fallback@example.com',
          model: 'gemini-4-neon',
          inputTokens: 1_000_000,
          outputTokens: 100_000,
          timestampMs: nowMs - 1800 * 1000
        }
      }
    }), 'utf8');

    assert.equal(storage.readSqliteLedgerAllSync(ledgerJsonPath), null);
    const streamRes = storage.forEachSqliteLedgerCallSync(ledgerJsonPath, () => {});
    assert.equal(streamRes.ok, false);

    // computeAccountApiUsageSummary 必须优雅降级读取 JSON 账本，精准返回 $4.50 (1M*3 + 0.1M*15)
    const accounts = [{ accountScopeKey: 'fallback@example.com', email: 'fallback@example.com', quotaSnapshot: { pools: [] } }];
    const sum = collector.computeAccountApiUsageSummary(accounts, { stateDir: tmpDir, nowMs });
    assert.equal(sum['fallback@example.com'].totalApiCostUsd, 4.5);
    assert.equal(sum['fallback@example.com'].callCount, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
