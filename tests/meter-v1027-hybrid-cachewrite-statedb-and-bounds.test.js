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
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const accounts = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 12-1: calculateReferenceModelCost 与 summarizeSessionHybridCost 完整核算写缓存与混合残差', () => {
  // 1. Claude Opus 5.5 官方写缓存费率（1.25x input）独立核算
  const opusRef = core.calculateReferenceModelCost(
    {
      inputTokens: 1_000_000,
      cacheCreationInputTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      outputTokens: 100_000
    },
    'claude-opus-5-5',
    { pricingDate: '2026-12-14' }
  );
  assert.equal(opusRef.hasBreakdown, true);
  assert.equal(opusRef.cacheWriteTokens, 1_000_000);
  assert.ok(opusRef.cacheWriteCostUSD > opusRef.inputCostUSD, 'Claude Opus 5.5 写缓存费率应高于普通输入费率 (1.25x)');
  assert.equal(opusRef.categoryBreakdown.cacheWrite.tokens, 1_000_000);
  assert.equal(
    Number((opusRef.inputCostUSD + opusRef.cacheWriteCostUSD + opusRef.cacheCostUSD + opusRef.outputCostUSD).toFixed(4)),
    opusRef.totalCostUSD
  );

  // 2. Hybrid 混合模式：已计价写缓存应被精准扣除，仅对残差写缓存折算费用
  const hybridRes = core.calculateReferenceModelCost(
    {
      inputTokens: 500_000,
      cacheCreationInputTokens: 400_000,
      cacheReadTokens: 200_000,
      outputTokens: 50_000
    },
    'claude-opus-5-5',
    {
      pricingDate: '2026-12-14',
      knownUsage: {
        costUSD: 5.0,
        byCategory: {
          inputTokens: 500_000,
          cacheCreationTokens: 100_000,
          cacheTokens: 200_000,
          outputTokens: 50_000
        }
      }
    }
  );
  assert.equal(hybridRes.hybrid.unpricedResidualTokens, 300_000);
  assert.equal(hybridRes.hybrid.residualTokensBreakdown.cacheWrite, 300_000);
  assert.ok(hybridRes.hybrid.residualTokensBreakdown.cacheWriteCostUSD > 0);
  assert.equal(
    hybridRes.hybrid.combinedTotalUSD,
    Number((5.0 + hybridRes.hybrid.unpricedResidualCostUSD).toFixed(4))
  );

  // 3. summarizeSessionHybridCost 完整计入未定价请求的 cache_creation_tokens 并反映在 latestEstimateUSD
  const sessHybrid = core.summarizeSessionHybridCost([
    {
      isPriced: true,
      costUSD: 1.25,
      inputTokens: 100_000,
      outputTokens: 10_000
    },
    {
      isPriced: false,
      input_tokens: 0,
      cache_creation_tokens: 500_000,
      cache_read_tokens: 0,
      output_tokens: 0
    }
  ]);
  assert.equal(sessHybrid.knownCostUSD, 1.25);
  assert.equal(sessHybrid.unpricedResidualTokens, 500_000);
  assert.ok(sessHybrid.unpricedResidualCostUSD > 0);
  assert.ok(sessHybrid.latestEstimateUSD > 0, '末条纯写缓存未定价请求不应被忽略为 null');
  assert.ok(sessHybrid.combinedTotalUSD > 1.25);
});

test('Round 12-2: evaluateQuotaPace 完整兼容 five_hour / five-hour / 7d 窗口别名并输出准确配速与 ETA', () => {
  const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);
  // 已过 2.5h（剩余 2.5h = 50% 时间），但额度仅剩 20% -> 明显超速，应有 estRunoutMs
  const pace5hAlias = core.evaluateQuotaPace(
    {
      windowKey: 'five_hour',
      remainingFraction: 0.2,
      hasResetTime: true,
      resetAtMs: nowMs + 2.5 * 3600_000
    },
    nowMs
  );
  assert.equal(pace5hAlias.available, true);
  assert.equal(pace5hAlias.windowDurationMs, 5 * 3600_000);
  assert.ok(Number.isFinite(pace5hAlias.estRunoutMs) && pace5hAlias.estRunoutMs > 0);

  const pace7dAlias = core.evaluateQuotaPace(
    {
      windowKey: '7d',
      remainingFraction: 0.4,
      hasResetTime: true,
      resetAtMs: nowMs + 5 * 86400_000
    },
    nowMs
  );
  assert.equal(pace7dAlias.available, true);
  assert.equal(pace7dAlias.windowDurationMs, 7 * 86400_000);
});

test('Round 12-3: state.vscdb 写后缓存失效、损坏降级零崩溃与读缓存 LRU 硬上限 (<=32)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-statedb-'));
  try {
    const dbPath = path.join(tmpDir, 'state.vscdb');
    const initDb = new DatabaseSync(dbPath);
    try {
      initDb.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT);');
      initDb.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('auth.token', 'TOKEN_AAAA_1111');
    } finally {
      initDb.close();
    }

    // 1. 首次读入缓存
    const r1 = accounts.readStateDbItems(dbPath, ['auth.token']);
    assert.equal(r1['auth.token'], 'TOKEN_AAAA_1111');

    // 2. 用 writeStateDbItems 覆写相同字节长度的新值，并人为冻结 mtime 模拟同毫秒覆写场景
    const stBefore = fs.statSync(dbPath);
    const wRes = accounts.writeStateDbItems(dbPath, { 'auth.token': 'TOKEN_BBBB_2222' });
    assert.equal(wRes.ok, true);
    try { fs.utimesSync(dbPath, stBefore.atime, stBefore.mtime); } catch { }

    // 必须读到最新值，而非命中陈旧缓存
    const r2 = accounts.readStateDbItems(dbPath, ['auth.token']);
    assert.equal(r2['auth.token'], 'TOKEN_BBBB_2222');

    // 3. 损坏 state.vscdb 安全降级返回 {}，绝不抛未捕获异常
    const corruptDbPath = path.join(tmpDir, 'corrupt.vscdb');
    fs.writeFileSync(corruptDbPath, 'CORRUPTED_STATE_VSCDB_HEADER', 'utf8');
    const rCorrupt = accounts.readStateDbItems(corruptDbPath, ['auth.token']);
    assert.deepEqual(rCorrupt, {});

    // 4. 读取 40 个不同临时库，验证 _stateDbItemsCache 严格受 <= 32 硬上限约束
    for (let i = 0; i < 40; i++) {
      const p = path.join(tmpDir, `state_${i}.vscdb`);
      const d = new DatabaseSync(p);
      try {
        d.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT);');
        d.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('k', `v_${i}`);
      } finally {
        d.close();
      }
      const res = accounts.readStateDbItems(p, ['k']);
      assert.equal(res.k, `v_${i}`);
    }
    assert.ok(accounts.getStateDbItemsCacheSizeForTest() <= 32, 'state.vscdb 读缓存必须严格受 <= 32 上限保护');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 12-4: ledgerCacheByPath 严格遵守真 LRU 硬上限 (<=16) 防多目录内存累积', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-ledger-lru-'));
  try {
    for (let i = 0; i < 24; i++) {
      const subDir = path.join(tmpDir, `ws_${i}`);
      fs.mkdirSync(subDir, { recursive: true });
      const lp = path.join(subDir, 'pricing_ledger_v1.json');
      fs.writeFileSync(lp, JSON.stringify({
        version: '1.0.0',
        updatedAt: '2026-12-14T10:00:00.000Z',
        calls: {
          [`call_${i}`]: {
            callId: `call_${i}`,
            model: 'claude-opus-5-5',
            inputTokens: 1000,
            outputTokens: 200,
            totalTokens: 1200,
            isPriced: true,
            costUSD: 0.01
          }
        }
      }), 'utf8');
      const loaded = collector.loadPricingLedger(subDir, { readOnly: true, disableSqlite: true });
      assert.ok(loaded.calls[`call_${i}`]);
    }
    const stats = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(stats.limits.ledgerCacheByPath, 16);
    assert.ok(stats.sizes.ledgerCacheByPath <= 16, `ledgerCacheByPath 应封顶 <= 16，实测 ${stats.sizes.ledgerCacheByPath}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
