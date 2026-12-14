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
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));

test('v1.0.29 切片 5-1: buildAccountUsageBreakdown 大小写账号/CLI源合并，且流式 O(1) 缓存统计器与 summarizeCacheReadStats 逐字段严格一致', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-acct-agg-'));
  try {
    const agDir = path.join(tmpDir, 'ag');
    const agCliDir = path.join(tmpDir, 'ag-cli');
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const calls = {};
    const expectedCacheItems = [];

    // 写入 2000 条混合大小写 accountScopeKey 与大小写 CLI/desktop 源的调用
    for (let i = 0; i < 2000; i++) {
      const isUpper = i % 2 === 0;
      const isCli = i % 3 === 0;
      const inp = 1000 + (i % 500);
      const cw = i % 4 === 0 ? 2000 : 0;
      const cr = i % 5 === 0 ? 0 : 3000;
      const outp = 400;
      const tot = inp + cw + cr + outp;
      calls[`agg_${i}`] = {
        callId: `agg_${i}`,
        cascadeId: `cid_${i % 10}`,
        source: isCli ? (isUpper ? 'CLI' : 'cli') : 'desktop',
        accountScopeKey: isUpper ? 'ACCT_0123456789ABCDEF' : 'acct_0123456789abcdef',
        date: '2026-12-14',
        timestampMs: nowMs - i * 1000,
        model: 'claude-opus-5-5',
        inputTokens: inp,
        cacheCreationInputTokens: cw,
        cacheReadTokens: cr,
        outputTokens: outp,
        totalTokens: tot,
        status: 'final'
      };
      expectedCacheItems.push({
        inputTokens: inp,
        cacheCreationInputTokens: cw,
        cacheReadTokens: cr,
        outputTokens: outp,
        totalTokens: tot,
        hasInputCacheFields: true
      });
    }

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls
    });
    assert.equal(writeRes.ok, true);

    const history = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      ledgerPath,
      force: true,
      readOnly: true
    });
    const acctKeys = Object.keys(history.usageByAccount || {});
    assert.deepEqual(acctKeys, ['acct_0123456789abcdef'], '大小写混杂的同一账号必须合并为唯一小写键');

    const acc = history.usageByAccount['acct_0123456789abcdef'];
    assert.equal(acc.callCount, 2000);
    // 2000 条中 i % 3 === 0 的共 667 条（含大写 'CLI'），全部正确归类至 cli
    assert.equal(acc.sources.cli, 667, '大写 CLI 必须归入 cli 而非 desktop');
    assert.equal(acc.sources.desktop, 1333);

    const expectedStats = core.summarizeCacheReadStats(expectedCacheItems);
    assert.deepEqual(acc.cacheReadStats, expectedStats, '流式 O(1) 缓存统计器 13 个输出字段必须与 summarizeCacheReadStats 严格一致');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.0.29 切片 5-2: meter-core buildModelQuotaSnapshot 与 estimateQuotaCapacityFromLedgerSamples 免疫 Number(null)===0', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00.000Z');
  // 1) fetchMeta 传入 null 时，fetchedAtMs/nextRefreshAtMs 保持 null，staleThresholdMs 回退 180000 而不为 0
  const snap = core.buildModelQuotaSnapshot({
    quotaSummaryRes: { groups: [] },
    fetchMeta: { fetchedAtMs: null, nextRefreshAtMs: null, staleThresholdMs: null }
  }, { nowMs });
  assert.equal(snap.fetchedAtMs, null, 'fetchedAtMs: null 不得被转成 0');
  assert.equal(snap.nextRefreshAtMs, null, 'nextRefreshAtMs: null 不得被转成 0');

  // 2) bucketDeltas 中 endRemainingFraction 为 null 时，应回退 deltaPp (-10 -> 0.10) 而非用 Number(null)=0 算出 80% 假降幅
  const est = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: 'acct_null_frac',
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    remainingFraction: 0.70,
    quotaIntervals: [{
      accountScopeKey: 'acct_null_frac',
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      deltaPp: -10,
      totalTokens: 5000000,
      costUsd: 2.0,
      isReliableContinuous: true,
      bucketDeltas: {
        '5h': {
          windowKey: '5h',
          startRemainingFraction: 0.80,
          endRemainingFraction: null,
          deltaPp: -10
        }
      }
    }]
  });
  assert.equal(est.source, 'history_interval');
  assert.equal(est.estTotalTokens, 50000000, '5M / 0.10 = 50M；若把 endRemainingFraction=null 当 0 会错算为 6.25M');
  assert.equal(est.estRemainingTokens, 35000000);
});

test('v1.0.29 切片 5-3: AccountsManager 识别 fetchedAtMs: null 拦截虚假 fresh，且过滤 startAtMs/endAtMs 为 null 的损坏区间', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-acct-null-'));
  try {
    // 1) 在隔离沙箱中预置含 fetchedAtMs: null + syncState: 'fresh' 以及损坏 startAtMs: null 区间的 accounts_v1.json
    const storeFile = path.join(tmpDir, 'accounts_v1.json');
    fs.writeFileSync(storeFile, JSON.stringify({
      version: 1,
      activeAccountEmail: 'null.guard@example.com',
      accounts: {
        'null.guard@example.com': {
          email: 'null.guard@example.com',
          accountScopeKey: 'acct_nullguard0000001',
          quotaSnapshot: {
            fetchedAtMs: null,
            syncState: 'fresh',
            pools: [{
              poolKey: 'shared_gemini_main',
              title: 'Gemini',
              remainingFraction: 0.85,
              buckets: [{ windowKey: '5h', remainingFraction: 0.85 }]
            }]
          }
        }
      },
      quotaIntervals: [
        { email: 'null.guard@example.com', startAtMs: null, endAtMs: null, poolKey: 'shared_gemini_main' },
        { email: 'null.guard@example.com', startAtMs: Date.parse('2026-12-14T10:00:00.000Z'), endAtMs: Date.parse('2026-12-14T10:05:00.000Z'), poolKey: 'shared_gemini_main' }
      ]
    }, null, 2), 'utf8');

    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      pluginSettingsDir: tmpDir,
      agDir: tmpDir
    });
    const ov = mgr.getOverviewState();
    const acc = ov.accounts.find(a => a.email === 'null.guard@example.com');
    assert.ok(acc);
    assert.equal(acc.quotaSnapshot.fetchedAtMs, null, 'fetchedAtMs: null 不应退化为 0');
    assert.equal(acc.quotaSnapshot.syncState, 'incomplete', 'fetchedAtMs 为 null 时必须将 syncState 从 fresh 降级为 incomplete');

    // 验证由 quotaIntervals 推导的 accountSessions 自动剔除 startAtMs/endAtMs 为 null 的损坏区间（无 1970 年幽灵会话）
    const sessions = ov.accountSessions || [];
    assert.equal(sessions.length, 1);
    assert.ok(sessions[0].startAtMs > Date.parse('2026-01-01T00:00:00.000Z'), '不应生成 startAtMs=0 的 1970 年幽灵会话');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
