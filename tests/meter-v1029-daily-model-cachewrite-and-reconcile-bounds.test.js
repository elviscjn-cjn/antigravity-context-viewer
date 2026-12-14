'use strict';

/**
 * v1.0.29 切片 17 沙箱单测（严格使用 os.tmpdir() 隔离，零触碰默认 stateDir）：
 * 1. meter-collector.js: buildDailyModelBreakdown / mergeModelDailyMaps 完整透出 cacheWrite
 *    且大小写无关归类大写 'CLI' 至 cli 分源；crossSessionInsights 统一小写 accountScopeKey 防分裂，
 *    归类大写 'CLI' 至 cli 分源，且对 isPriced:true + costUSD:null 自动重算真实费用.
 * 2. meter-core.js: buildUsageOverviewReconciliation 修复 isPriced:true + costUSD:null 吞费为 $0；
 *    summarizeSpeedByModel / computeBucketTokenEstimate / formatQuotaDataAgeText / createAutoQuotaGovernor
 *    全面免疫 nowMs:null/''/false 变 1970 年并归一化 10 位秒级时间戳.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const core = require('../lib/meter-core');
const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');

function mkTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('切片17-1: dailyModelMapBySource 完整透出 cacheWrite，且 crossSessionInsights 合并大小写账号/大写 CLI 并重算 null 费用', async () => {
  const dir = mkTmpDir('acv-v1029-s17-ag-');
  const cliDir = mkTmpDir('acv-v1029-s17-cli-');
  const stateDir = mkTmpDir('acv-v1029-s17-st-');
  try {
    const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
    const nowMs = Date.now();
    const d = new Date(nowMs);
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        c_upper_cli: {
          callId: 'c_upper_cli',
          cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1',
          stepIndex: 1,
          source: 'CLI', // 大写 CLI
          accountScopeKey: 'ACCT_0123456789ABCDEF', // 大写合法账号键
          accountAttributionConfidence: 'verified_live',
          date: today,
          timestamp: nowMs - 20_000,
          model: 'claude-opus-5-5',
          inputTokens: 20000,
          cacheCreationInputTokens: 80000,
          cacheReadTokens: 100000,
          outputTokens: 10000,
          totalTokens: 210000,
          isPriced: true,
          costUSD: null // 损坏 null 费用：不得吞成 $0
        },
        c_lower_cli: {
          callId: 'c_lower_cli',
          cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee2',
          stepIndex: 1,
          source: 'cli',
          accountScopeKey: 'acct_0123456789abcdef', // 小写同账号键
          accountAttributionConfidence: 'verified_live',
          date: today,
          timestamp: nowMs - 10_000,
          model: 'claude-opus-5-5',
          inputTokens: 10000,
          cacheCreationInputTokens: 40000,
          cacheReadTokens: 50000,
          outputTokens: 5000,
          totalTokens: 105000,
          isPriced: true,
          costUSD: 0.5
        }
      }
    });
    assert.equal(writeRes.ok, true);

    const hist = await collector.collectTokenHistoryAsync({
      agDir: dir,
      agCliDir: cliDir,
      stateDir,
      includeWsl: false,
      useWorker: false,
      force: true,
      readOnly: true,
      skipAutoRepair: true
    });

    // 1. dailyModelMapBySource.cli 必须包含两条 CLI 记录且 cacheWrite = 80000 + 40000 = 120000
    const cliModelsToday = hist.dailyModelMapBySource?.cli?.[today] || {};
    const cliModelEntries = Object.values(cliModelsToday);
    assert.ok(cliModelEntries.length >= 1, 'expected CLI model breakdown entries');
    const sumCliCw = cliModelEntries.reduce((s, m) => s + Number(m.cacheWrite || 0), 0);
    const sumCliTot = cliModelEntries.reduce((s, m) => s + Number(m.total || 0), 0);
    assert.equal(sumCliCw, 120000);
    assert.equal(sumCliTot, 315000);

    // 2. dailyModelMapBySource.all 也同步透出 cacheWrite = 120000
    const allModelsToday = Object.values(hist.dailyModelMapBySource?.all?.[today] || {});
    assert.equal(allModelsToday.reduce((s, m) => s + Number(m.cacheWrite || 0), 0), 120000);

    // 3. crossSessionInsights.dailyByAccount 必须合并大小写为唯一小写键 acct_0123456789abcdef，且重算 null costUSD > 0.5
    const csi = hist.crossSessionInsights || {};
    const acctKeys = Object.keys(csi.dailyByAccount || {}).filter(k => k.toLowerCase() === 'acct_0123456789abcdef');
    assert.deepEqual(acctKeys, ['acct_0123456789abcdef']);
    const acctCliDay = csi.dailyByAccountBySource?.cli?.acct_0123456789abcdef?.[today];
    assert.ok(acctCliDay, 'expected uppercase CLI merged into dailyByAccountBySource.cli');
    assert.equal(acctCliDay.cacheWrite, 120000);
    assert.equal(acctCliDay.total, 315000);
    // 第一条 opus-5-5 真实费约 $0.90 + 第二条 $0.50 -> 总费必须明显大于 0.5
    assert.ok(acctCliDay.costUSD > 1.0, `expected recalculated costUSD > 1.0, got ${acctCliDay.costUSD}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cliDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('切片17-2: meter-core buildUsageOverviewReconciliation/speed/age/governor 免疫 null 吞费与 1970 时钟归零', () => {
  // 1. buildUsageOverviewReconciliation: isPriced:true + costUSD:null/''/false 自动重算真实费用
  const rec = core.buildUsageOverviewReconciliation([
    {
      callId: 'r1',
      date: '2026-12-14',
      model: 'claude-opus-5-5',
      inputTokens: 100000,
      cacheCreationInputTokens: 100000,
      cacheReadTokens: 200000,
      outputTokens: 10000,
      isPriced: true,
      costUSD: null
    },
    {
      callId: 'r2',
      date: '2026-12-14',
      model: 'claude-opus-5-5',
      inputTokens: 100000,
      outputTokens: 10000,
      isPriced: true,
      costUSD: ''
    }
  ], { tzOffsetMinutes: '' });
  assert.equal(rec.cost.pricedCount, 2);
  assert.ok(rec.cost.totalCostUSD > 1.5, `expected auto-recalculated cost > $1.5, got ${rec.cost.totalCostUSD}`);

  // 2. summarizeSpeedByModel: nowMs: null 不能变 0 (1970年)
  const recentTs = Date.now() - 3600 * 1000;
  const spd = core.summarizeSpeedByModel([
    {
      status: 'final',
      model: 'gemini-4-neon',
      modelExactId: 'gemini-4-neon',
      timestampMs: recentTs,
      outputTokens: 500,
      durationSec: 5,
      streamingSec: 4,
      tps: 100,
      streamingTps: 125
    }
  ], { days: 7, nowMs: null });
  assert.equal(spd.length, 1);
  assert.equal(spd[0].count, 1);

  // 3. formatQuotaDataAgeText: fetchedAtMs: true 拒绝；nowMs: null 不归零；10 位秒级正确格式化
  assert.equal(core.formatQuotaDataAgeText(true, Date.now(), 'zh-CN'), '');
  const fiveMinAgoSec = Math.floor((Date.now() - 5 * 60 * 1000) / 1000);
  const ageTxt = core.formatQuotaDataAgeText(fiveMinAgoSec, null, 'zh-CN');
  assert.ok(ageTxt.includes('5') && ageTxt.includes('分钟前'), `expected ~5 分钟前, got ${ageTxt}`);

  // 4. createAutoQuotaGate: nowMs: null 与 recordAutoSuccess(true) 不破坏冷却时钟
  const gov = core.createAutoQuotaGate({ enabled: true, intervalMin: 15 });
  gov.recordAutoSuccess(true);
  assert.equal(gov.getState().lastAutoQueryAtMs, 0);
  const d1 = gov.checkAndConsume({ nowMs: null, source: 'auto_poll' });
  assert.equal(d1.allowed, true);
});
