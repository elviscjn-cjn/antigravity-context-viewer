'use strict';

/**
 * v1.0.27 Round 7（切片 9）专项单测：
 * 1. SQLite 热账本流式下推 repriceUnpricedLedgerCalls（零全表反序列化 + 局部增量写回）
 * 2. SQLite 单遍流式 repairAndMigrateAccountLedger（零全表反序列化 + O(1) 流式备份 + 缓存失效联动）
 * 3. O(1) 流式 exportSqliteLedgerToJsonSync 完整性与零临时文件残留
 * 4. computeAccountApiUsageSummary 跨时区 tzOffsetMinutes 缓存隔离与冷归档更新即时刷新
 *
 * 所有用例严格使用 os.tmpdir() 独立临时沙箱目录，并在 finally 中彻底清理。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const collector = require('../lib/meter-collector');
const storage = require('../lib/meter-storage');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Round 7-1: SQLite 账本流式下推 repriceUnpricedLedgerCalls 零全表反序列化并精准重定价未计价条目', () => {
  const tmpDir = makeSandboxDir('ag-v1027-stream-reprice-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const baseTs = Date.UTC(2026, 11, 14, 10, 0, 0);
    const upserts = [];

    // 写入 600 条已计价记录
    for (let i = 0; i < 600; i++) {
      const k = `priced_call_${String(i).padStart(4, '0')}`;
      upserts.push({
        key: k,
        value: {
          callId: k,
          responseId: k,
          cascadeId: cid,
          stepIndex: i,
          source: 'desktop',
          model: 'gemini-3-pro',
          modelKey: 'gemini-3-pro',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200,
          isPriced: true,
          costUSD: 0.005,
          date: '2026-12-14',
          timestamp: baseTs + i * 1000
        }
      });
    }

    // 写入 3 条未计价记录（包含写缓存字段与 isPriced: false / 缺失）
    const unpricedSpecs = [
      { key: 'unpriced_claude_cw', model: 'claude-sonnet-5-5', inputTokens: 10000, cacheCreationInputTokens: 20000, cacheReadTokens: 50000, outputTokens: 2000, isPriced: false },
      { key: 'unpriced_gemini_missing', model: 'gemini-4-neon', inputTokens: 50000, outputTokens: 5000 },
      { key: 'unpriced_claude_opus', model: 'claude-opus-5-5', inputTokens: 8000, cacheCreationTokens: 10000, outputTokens: 1500, isPriced: false }
    ];
    for (let i = 0; i < unpricedSpecs.length; i++) {
      const sp = unpricedSpecs[i];
      upserts.push({
        key: sp.key,
        value: {
          callId: sp.key,
          responseId: sp.key,
          cascadeId: cid,
          stepIndex: 1000 + i,
          source: 'desktop',
          model: sp.model,
          inputTokens: sp.inputTokens,
          ...(sp.cacheCreationInputTokens ? { cacheCreationInputTokens: sp.cacheCreationInputTokens } : {}),
          ...(sp.cacheCreationTokens ? { cacheCreationTokens: sp.cacheCreationTokens } : {}),
          ...(sp.cacheReadTokens ? { cacheReadTokens: sp.cacheReadTokens } : {}),
          outputTokens: sp.outputTokens,
          totalTokens: sp.inputTokens + (sp.cacheCreationInputTokens || sp.cacheCreationTokens || 0) + (sp.cacheReadTokens || 0) + sp.outputTokens,
          ...(sp.isPriced !== undefined ? { isPriced: sp.isPriced } : {}),
          date: '2026-12-14',
          timestamp: baseTs + 800000 + i * 1000
        }
      });
    }

    const initRes = storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts,
      deletes: [],
      version: '1.0.0',
      updatedAt: '2026-12-14T10:00:00Z'
    });
    assert.equal(initRes.ok, true);
    assert.equal(fs.existsSync(ledgerJsonPath), false, '应为纯 SQLite 账本环境');

    collector.clearIncrementalReadCachesForTest();
    const repricedFirst = collector.repriceUnpricedLedgerCalls(tmpDir);
    const statsAfterFirst = collector.getIncrementalReadStatsForTest();
    assert.equal(repricedFirst, 3, '应仅精准重定价 3 条未计价记录');
    assert.equal(statsAfterFirst.ledgerFullReads, 0, 'SQLite 流式重定价不得触发 loadPricingLedger 全表反序列化');
    assert.equal(statsAfterFirst.sqliteStreamingReprices, 1, '应命中 SQLite 流式重定价通道');

    // 二次调用应 0 变更、0 全表读
    const repricedSecond = collector.repriceUnpricedLedgerCalls(tmpDir);
    const statsAfterSecond = collector.getIncrementalReadStatsForTest();
    assert.equal(repricedSecond, 0);
    assert.equal(statsAfterSecond.ledgerFullReads, 0);
    assert.equal(statsAfterSecond.sqliteStreamingReprices, 2);

    // 核实 3 条未计价记录已落盘更新且原有 600 条记录零丢损
    const allAfter = storage.readSqliteLedgerAllSync(ledgerJsonPath);
    assert.equal(Object.keys(allAfter.calls).length, 603);
    assert.equal(allAfter.calls.unpriced_claude_cw.isPriced, true);
    assert.ok(allAfter.calls.unpriced_claude_cw.costUSD > 0, '写缓存 Claude 调用应算出正数美元成本');
    assert.equal(allAfter.calls.unpriced_claude_cw.cacheCreationInputTokens, 20000, '写缓存字段不得丢失');
    assert.equal(allAfter.calls.unpriced_gemini_missing.isPriced, true);
    assert.ok(allAfter.calls.unpriced_gemini_missing.costUSD > 0);
    assert.equal(allAfter.calls.priced_call_0000.costUSD, 0.005, '已计价旧记录不得被非 repriceAll 模式篡改');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 7-2: SQLite 单遍流式 repairAndMigrateAccountLedger 零全表读、流式备份并即时刷新 API 汇总缓存', () => {
  const tmpDir = makeSandboxDir('ag-v1027-stream-repair-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
    const scopeA = collector.buildAccountScopeKey('alpha@example.com');
    const scopeB = collector.buildAccountScopeKey('beta@example.com');
    const tSessionAStart = Date.UTC(2026, 11, 10, 8, 0, 0);
    const tSessionAEnd = Date.UTC(2026, 11, 10, 12, 0, 0);
    const tBeforeTracking = Date.UTC(2026, 11, 1, 8, 0, 0);

    const upserts = [];
    // 300 条已修复过当前版本的记录（应被跳过拷贝与写回）
    for (let i = 0; i < 300; i++) {
      const k = `already_repaired_${String(i).padStart(4, '0')}`;
      upserts.push({
        key: k,
        value: {
          callId: k,
          responseId: k,
          cascadeId: cid,
          stepIndex: i,
          source: 'desktop',
          model: 'gemini-3-pro',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200,
          isPriced: true,
          costUSD: 0.01,
          date: '2026-12-10',
          timestamp: tSessionAStart + 60000 + i * 1000,
          accountScopeKey: scopeA,
          accountAttributionConfidence: 'repaired_session_window',
          attributionRepairVersion: 'elv89-v3'
        }
      });
    }

    // 2 条落入 scopeA 会话窗但旧归属错误指向 scopeB 的调用（应纠偏至 scopeA）
    for (let i = 0; i < 2; i++) {
      const k = `wrong_scope_${i}`;
      upserts.push({
        key: k,
        value: {
          callId: k,
          responseId: k,
          cascadeId: cid,
          stepIndex: 500 + i,
          source: 'desktop',
          model: 'gemini-3-pro',
          inputTokens: 50000,
          outputTokens: 5000,
          totalTokens: 55000,
          isPriced: true,
          costUSD: 0.5,
          date: '2026-12-10',
          timestamp: tSessionAStart + 1800000 + i * 1000,
          accountScopeKey: scopeB,
          accountAttributionConfidence: 'legacy_active_account'
        }
      });
    }

    // 1 条早于所有会话窗且错绑 scopeB 的调用（应剥离归属为 unattributed）
    upserts.push({
      key: 'before_tracking_wrong_b',
      value: {
        callId: 'before_tracking_wrong_b',
        responseId: 'before_tracking_wrong_b',
        cascadeId: cid,
        stepIndex: 600,
        source: 'desktop',
        model: 'gemini-3-pro',
        inputTokens: 40000,
        outputTokens: 4000,
        totalTokens: 44000,
        isPriced: true,
        costUSD: 0.4,
        date: '2026-12-01',
        timestamp: tBeforeTracking,
        accountScopeKey: scopeB,
        accountAttributionConfidence: 'legacy_active_account'
      }
    });

    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts,
      deletes: [],
      version: '1.0.0',
      updatedAt: '2026-12-10T12:00:00Z'
    }).ok, true);

    const accounts = [
      { email: 'alpha@example.com', accountScopeKey: scopeA },
      { email: 'beta@example.com', accountScopeKey: scopeB }
    ];
    const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0);

    // 预热 computeAccountApiUsageSummary 缓存（此时 beta 含 3 条错误归属）
    const summaryBefore = collector.computeAccountApiUsageSummary(accounts, { agDir: tmpDir, nowMs });
    assert.equal(summaryBefore[scopeB].callCount, 3);

    collector.clearIncrementalReadCachesForTest();
    const accountSessions = [
      {
        email: 'alpha@example.com',
        accountScopeKey: scopeA,
        source: 'desktop',
        startAtMs: tSessionAStart,
        endAtMs: tSessionAEnd
      }
    ];

    const repRes = collector.repairAndMigrateAccountLedger({
      agDir: tmpDir,
      accountSessions,
      backupSuffix: 'streamcheck'
    });
    const statsAfterRepair = collector.getIncrementalReadStatsForTest();

    assert.equal(repRes.ok, true);
    assert.equal(repRes.changed, true);
    assert.equal(statsAfterRepair.ledgerFullReads, 0, 'SQLite 流式归属修复不得触发 loadPricingLedger 全表读');
    assert.equal(statsAfterRepair.sqliteStreamingRepairs, 1);
    assert.equal(repRes.before.total, 303);
    assert.equal(repRes.before.attributed[scopeB], 3);
    assert.equal(repRes.after.total, 303);
    assert.equal(repRes.after.attributed[scopeA], 302);
    assert.equal(repRes.after.attributed[scopeB] || 0, 0);
    assert.equal(repRes.after.unattributed, 1);
    assert.equal(repRes.attributedOrFixedCount, 2);
    assert.equal(repRes.clearedCount, 1);

    // 核验流式备份包含修复前全部 303 条原始记录
    assert.ok(repRes.backupPath && fs.existsSync(repRes.backupPath));
    const bakJson = JSON.parse(fs.readFileSync(repRes.backupPath, 'utf8'));
    assert.equal(Object.keys(bakJson.calls).length, 303);
    assert.equal(bakJson.calls.wrong_scope_0.accountScopeKey, scopeB, '备份必须保留修复前的原始状态');

    // 同一 nowMs 窗口内重查 computeAccountApiUsageSummary，缓存必须已自动失效，立即反映纠偏后数据
    const summaryAfter = collector.computeAccountApiUsageSummary(accounts, { agDir: tmpDir, nowMs });
    assert.equal(summaryAfter[scopeB].callCount, 0, '修复后 API 汇总缓存必须立即失效而非返回旧值');
    assert.equal(summaryAfter[scopeA].callCount, 302);

    // 二次幂等调用：零变更、零全表读
    const repAgain = collector.repairAndMigrateAccountLedger({
      agDir: tmpDir,
      accountSessions
    });
    assert.equal(repAgain.ok, true);
    assert.equal(repAgain.changed, false);
    assert.equal(collector.getIncrementalReadStatsForTest().ledgerFullReads, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 7-3: 流式 exportSqliteLedgerToJsonSync 保持复杂记录 100% 语义一致且零临时文件残留', () => {
  const tmpDir = makeSandboxDir('ag-v1027-stream-export-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const outPath = path.join(tmpDir, 'exported_ledger.json');
    const specialKey = 'resp_"quote"\\slash#1';
    const upserts = [
      {
        key: specialKey,
        value: {
          callId: specialKey,
          model: 'claude-sonnet-4-5',
          inputTokens: 1234,
          cacheCreationInputTokens: 5678,
          outputTokens: 90,
          totalTokens: 7002,
          isPriced: true,
          costUSD: 0.042,
          note: '包含中文与换行\n"引号"'
        }
      },
      {
        key: 'normal_key_2',
        value: {
          callId: 'normal_key_2',
          model: 'gemini-3-pro',
          inputTokens: 500,
          outputTokens: 100,
          totalTokens: 600,
          isPriced: true,
          costUSD: 0.002
        }
      }
    ];
    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts,
      version: '1.0.0',
      updatedAt: '2026-12-14T11:22:33Z'
    }).ok, true);

    const exp = storage.exportSqliteLedgerToJsonSync(ledgerJsonPath, outPath);
    assert.equal(exp.ok, true);
    assert.equal(exp.written, 2);
    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.equal(parsed.version, '1.0.0');
    assert.equal(parsed.updatedAt, '2026-12-14T11:22:33Z');
    assert.equal(parsed.calls[specialKey].cacheCreationInputTokens, 5678);
    assert.equal(parsed.calls[specialKey].note, '包含中文与换行\n"引号"');
    assert.equal(parsed.calls.normal_key_2.costUSD, 0.002);

    const leftovers = fs.readdirSync(tmpDir).filter(f => f.endsWith('.tmp'));
    assert.deepEqual(leftovers, [], '流式导出完成后不得残留 .tmp 文件');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 7-4: computeAccountApiUsageSummary 隔离不同 tzOffsetMinutes 缓存并感知冷归档变更', () => {
  const tmpDir = makeSandboxDir('ag-v1027-tz-cold-cache-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const scopeA = collector.buildAccountScopeKey('tzuser@example.com');
    // 基准时刻：2026-12-14T18:00:00Z
    // - UTC+8 (tzOffsetMinutes=480): 本地为 2026-12-15 02:00，今日起于 2026-12-14T16:00:00Z
    // - UTC-5 (tzOffsetMinutes=-300): 本地为 2026-12-14 13:00，今日起于 2026-12-14T05:00:00Z
    const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
    const callTsBetweenMidnights = Date.UTC(2026, 11, 14, 14, 0, 0); // 在 UTC-5 属于今日，在 UTC+8 属于昨日
    const callTsOldForCold = Date.UTC(2026, 9, 1, 10, 0, 0);

    assert.equal(storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts: [
        {
          key: 'call_midday_utc',
          value: {
            callId: 'call_midday_utc',
            source: 'desktop',
            model: 'gemini-3-pro',
            inputTokens: 10000,
            outputTokens: 1000,
            totalTokens: 11000,
            isPriced: true,
            costUSD: 1.25,
            date: '2026-12-14',
            timestamp: callTsBetweenMidnights,
            accountScopeKey: scopeA
          }
        },
        {
          key: 'call_ancient_1',
          value: {
            callId: 'call_ancient_1',
            source: 'desktop',
            model: 'gemini-3-pro',
            inputTokens: 20000,
            outputTokens: 2000,
            totalTokens: 22000,
            isPriced: true,
            costUSD: 2.5,
            date: '2026-10-01',
            timestamp: callTsOldForCold,
            accountScopeKey: scopeA
          }
        }
      ],
      version: '1.0.0',
      updatedAt: '2026-12-14T18:00:00Z'
    }).ok, true);

    const accounts = [{ email: 'tzuser@example.com', accountScopeKey: scopeA }];
    const resUtcPlus8 = collector.computeAccountApiUsageSummary(accounts, { agDir: tmpDir, nowMs, tzOffsetMinutes: 480 });
    const resUtcMinus5 = collector.computeAccountApiUsageSummary(accounts, { agDir: tmpDir, nowMs, tzOffsetMinutes: -300 });

    assert.equal(resUtcPlus8[scopeA].todayApiCostUsd, 0, 'UTC+8 视角下 14:00Z 属于昨日，今日应为 0');
    assert.equal(resUtcMinus5[scopeA].todayApiCostUsd, 1.25, 'UTC-5 视角下 14:00Z 属于今日，不得误命中 UTC+8 缓存');
    assert.equal(resUtcPlus8[scopeA].totalApiCostUsd, 3.75);

    // 执行冷归档（带 busyRetry 与 checkpoint）后，热+冷总账保持无损
    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerJsonPath, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 1);

    const resAfterArchive = collector.computeAccountApiUsageSummary(accounts, { agDir: tmpDir, nowMs, tzOffsetMinutes: 480 });
    assert.equal(resAfterArchive[scopeA].totalApiCostUsd, 3.75, '冷归档后热+冷融合总额必须 100% 无损');
    assert.equal(resAfterArchive[scopeA].callCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
