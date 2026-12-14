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
const taskQuota = require(path.join(ROOT_DIR, 'lib', 'meter-task-quota'));
const { buildAccountScopeKey } = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 20-1: SQLite 热库 loadPricingLedger 真 LRU 零重读，且同毫秒内 upsert 凭 sqliteWriteEpoch 瞬间失效零脏读', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-sql-epoch-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    fs.mkdirSync(agDir, { recursive: true });
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const nowIso = new Date().toISOString();

    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: nowIso,
      calls: {
        call_1: {
          callId: 'call_1',
          cascadeId: 'cas-epoch-1',
          source: 'desktop',
          model: 'gemini-4-neon',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200,
          timestampMs: Date.now()
        }
      }
    }).ok, true);

    const ep1 = storage.getSqliteWriteEpoch(ledgerPath);
    assert.ok(ep1 > 0, 'writeSqliteLedgerAllSync 应递增写版本号');

    collector.clearIncrementalReadCachesForTest();
    const l1 = collector.loadPricingLedger(agDir, { readOnly: true });
    assert.equal(Object.keys(l1.calls).length, 1);
    const st1 = collector.getIncrementalReadStatsForTest();
    assert.equal(st1.ledgerFullReads, 1);
    assert.equal(st1.sqliteLedgerCacheHits, 0);

    // 二次只读加载应直接命中真 LRU 缓存，不增加 ledgerFullReads
    const l2 = collector.loadPricingLedger(agDir, { readOnly: true });
    assert.equal(l2, l1, '二次只读加载应复用同一缓存对象');
    const st2 = collector.getIncrementalReadStatsForTest();
    assert.equal(st2.ledgerFullReads, 1);
    assert.equal(st2.sqliteLedgerCacheHits, 1);

    // 紧接着同一毫秒内直接通过底层 storage upsert 写入新记录（不经由 collector）
    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerPath, {
      upserts: [{
        key: 'call_2',
        value: {
          callId: 'call_2',
          cascadeId: 'cas-epoch-1',
          source: 'desktop',
          model: 'claude-opus-5-5',
          inputTokens: 5000,
          outputTokens: 500,
          totalTokens: 5500,
          timestampMs: Date.now()
        }
      }],
      deletes: [],
      version: '1.0.0',
      updatedAt: nowIso
    }).ok, true);
    const ep2 = storage.getSqliteWriteEpoch(ledgerPath);
    assert.ok(ep2 > ep1, 'upsertSqliteLedgerCallsSync 必须递增写版本号');

    // 立即重读：即使同毫秒 + 4KB page 大小不变，也必须瞬间失效并读到新写入的 call_2
    const l3 = collector.loadPricingLedger(agDir, { readOnly: true });
    assert.equal(Object.keys(l3.calls).length, 2, '同毫秒 SQLite 写入后严禁命中陈旧缓存');
    assert.ok(l3.calls.call_2);
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 20-2: computeAccountApiUsageSummary 同毫秒写入即时刷新，且 0 字节空 -wal 不击穿 fastDiskSig', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-wal-sig-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const scopeKey = buildAccountScopeKey('epoch-api@example.com');
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const nowIso = new Date(nowMs).toISOString();

    assert.equal(storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: nowIso,
      calls: {
        api_1: {
          callId: 'api_1',
          cascadeId: 'cas-api-1',
          source: 'desktop',
          accountScopeKey: scopeKey,
          accountAttributionConfidence: 'verified_session_window',
          model: 'claude-opus-5-5',
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
          timestampMs: nowMs - 1000
        }
      }
    }).ok, true);

    const accounts = [{ email: 'epoch-api@example.com', accountScopeKey: scopeKey }];
    const s1 = collector.computeAccountApiUsageSummary(accounts, { agDir, nowMs });
    assert.equal(s1[scopeKey]?.equivalentApiSpendUsd, 4);

    // 同毫秒内追加一条 1M input 调用 ($4)，缓存必须因 sqliteWriteEpoch 自动失效，合计 $8
    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerPath, {
      upserts: [{
        key: 'api_2',
        value: {
          callId: 'api_2',
          cascadeId: 'cas-api-1',
          source: 'desktop',
          accountScopeKey: scopeKey,
          accountAttributionConfidence: 'verified_session_window',
          model: 'claude-opus-5-5',
          inputTokens: 1_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
          timestampMs: nowMs - 500
        }
      }],
      deletes: [],
      version: '1.0.0',
      updatedAt: nowIso
    }).ok, true);

    const s2 = collector.computeAccountApiUsageSummary(accounts, { agDir, nowMs });
    assert.equal(s2[scopeKey]?.equivalentApiSpendUsd, 8, '同毫秒写入后 API 价值汇总应立即刷新至 $8');

    // 验证 0 字节空 -wal 文件出现/消失不影响 computeTokenHistoryFastDiskSig
    const walPath = `${storage.getPricingLedgerSqlitePath(ledgerPath)}-wal`;
    try { fs.rmSync(walPath, { force: true }); } catch { }
    const sigWithoutWal = collector.computeTokenHistoryFastDiskSig({ agDir, agCliDir });
    fs.writeFileSync(walPath, '');
    const sigWithEmptyWal = collector.computeTokenHistoryFastDiskSig({ agDir, agCliDir });
    assert.equal(sigWithEmptyWal, sigWithoutWal, '0 字节空 -wal 不应造成 fastDiskSig 假失效');
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 20-3: updateTokensPerPpCalibration 对跨设备并发/取整离群尖峰执行 Winsorized 夹紧防污染', () => {
  const store = new Map();
  const baseArgs = {
    accountScopeKey: 'acct_0123456789abcdef',
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    nowMs: 1_700_000_000_000
  };

  // 先用 2 次稳定观测建立 200,000 tokens/pp 基线
  const e1 = taskQuota.updateTokensPerPpCalibration(store, { ...baseArgs, deltaTokens: 400_000, deltaPp: 2 });
  const e2 = taskQuota.updateTokensPerPpCalibration(store, { ...baseArgs, deltaTokens: 600_000, deltaPp: 3 });
  assert.equal(e1.tokensPerPp, 200_000);
  assert.equal(e2.tokensPerPp, 200_000);
  assert.equal(e2.sampleCount, 2);

  // 注入极端下探离群（跨设备同时消耗 20pp，本机仅 10k -> 500 tokens/pp，偏离 400x）
  const eLow = taskQuota.updateTokensPerPpCalibration(store, { ...baseArgs, deltaTokens: 10_000, deltaPp: 20 });
  assert.equal(eLow.outlierClamped, true, '偏离 >5x 应触发离群夹紧保护');
  assert.ok(eLow.tokensPerPp >= 175_000 && eLow.tokensPerPp <= 200_000, `单次极端下探离群后应保持稳健，实际 ${eLow.tokensPerPp}`);

  // 注入极端冲高离群（取整尖峰 0.1pp 消耗 100M -> 1e9 tokens/pp，偏离 5000x）
  const eHigh = taskQuota.updateTokensPerPpCalibration(store, { ...baseArgs, deltaTokens: 100_000_000, deltaPp: 0.1 });
  assert.equal(eHigh.outlierClamped, true, '极端冲高离群应触发夹紧保护');
  assert.ok(eHigh.tokensPerPp <= 300_000, `单次极端冲高离群不得把基线炸飞，实际 ${eHigh.tokensPerPp}`);
});
