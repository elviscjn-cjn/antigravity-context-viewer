'use strict';

/**
 * v1.0.29 切片 8 沙箱单测：
 * 1. SQLite 索引列提取修复 stepIndex Number(null)===0 误落库为 0 及 timestamp 回退链短路漏洞.
 * 2. 外部 JSON 同步入 SQLite 时支持未归属记录平滑升级为已归属（同步更新置信度并清理 unattributedReason）.
 * 3. exportSqliteLedgerToJsonSync 支持 includeColdArchive: true 的 O(1) 流式热+冷去重合并导出.
 * 4. collectTokenHistoryAsync 固定容量 Top-300 最小堆（严格等价全排序）、大写 CLI/IDE 归一化、
 *    isPriced+costUSD:null 重算与 speedMissingCallBuckets 大小写账号/来源防分裂.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');

test('切片8-1: SQLite 落库免疫 stepIndex null/空串/false 变 0，且 timestamp 0/空串正确回退 timestampMs 与秒级归一化', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s8-extract-'));
  const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');

  try {
    const cid = '11111111-2222-4333-8444-555555555555';
    const realMs = Date.parse('2026-12-14T10:00:00Z');
    const secTs = Math.floor(Date.parse('2026-12-14T11:00:00Z') / 1000);
    const res = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: '2026-12-14T12:00:00Z',
      calls: {
        c_step0_real: {
          callId: 'c_step0_real',
          cascadeId: cid,
          stepIndex: 0,
          source: 'desktop',
          timestamp: '',
          timestampMs: realMs,
          inputTokens: 100,
          outputTokens: 20,
          totalTokens: 120
        },
        c_step_null: {
          callId: 'c_step_null',
          cascadeId: cid,
          stepIndex: null,
          source: 'desktop',
          timestamp: 0,
          tsMs: secTs,
          inputTokens: 200,
          outputTokens: 30,
          totalTokens: 230
        },
        c_step_empty: {
          callId: 'c_step_empty',
          cascadeId: cid,
          stepIndex: '',
          source: 'desktop',
          timestamp: false,
          recordedAtMs: realMs + 5000,
          inputTokens: 300,
          outputTokens: 40,
          totalTokens: 340
        },
        c_step_false: {
          callId: 'c_step_false',
          cascadeId: cid,
          stepIndex: false,
          source: 'desktop',
          timestamp: realMs + 9000,
          inputTokens: 400,
          outputTokens: 50,
          totalTokens: 450
        }
      }
    });
    assert.equal(res.ok, true);

    // 直接核对 SQLite 索引列：step_index 只有真实 step 0 为 0，其余全部为 NULL；timestamp 均为正毫秒
    const db = new DatabaseSync(storage.getPricingLedgerSqlitePath(ledgerPath), { readOnly: true });
    try {
      const rows = db.prepare('SELECT call_key, step_index, timestamp FROM calls ORDER BY call_key').all();
      const byKey = Object.fromEntries(rows.map((r) => [r.call_key, r]));
      assert.equal(byKey.c_step0_real.step_index, 0);
      assert.equal(byKey.c_step_null.step_index, null, 'stepIndex: null 不得被 Number(null)===0 落库为 0');
      assert.equal(byKey.c_step_empty.step_index, null, 'stepIndex: "" 不得落库为 0');
      assert.equal(byKey.c_step_false.step_index, null, 'stepIndex: false 不得落库为 0');
      assert.equal(byKey.c_step0_real.timestamp, realMs, 'timestamp: "" 必须回退读取 timestampMs');
      assert.equal(byKey.c_step_null.timestamp, secTs * 1000, 'timestamp: 0 必须回退读取 10 位秒级 tsMs 并转毫秒');
      assert.equal(byKey.c_step_empty.timestamp, realMs + 5000, 'timestamp: false 必须回退读取 recordedAtMs');
    } finally {
      db.close();
    }

    // 通过 lookupSqliteLedgerCallsSync 按 (cid, stepIndex=0) 查询，只能命中 c_step0_real，绝不误拉 null/空/false
    const lookup = storage.lookupSqliteLedgerCallsSync(ledgerPath, {
      cascadeStepPairs: [{ cascadeIdLower: cid, stepIndex: 0 }]
    });
    assert.equal(lookup.ok, true);
    assert.deepEqual(Object.keys(lookup.calls), ['c_step0_real']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片8-2: 外部 JSON 同步升级未归属记录并清理 unattributedReason；exportSqliteLedgerToJsonSync 支持热+冷流式去重合并', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s8-sync-export-'));
  const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
  const exportHotOnlyPath = path.join(tmpDir, 'export_hot_only.json');
  const exportAllPath = path.join(tmpDir, 'export_with_cold.json');

  try {
    const scopeA = collector.buildAccountScopeKey('alice@example.com');
    const oldMs = Date.parse('2026-01-10T10:00:00Z');
    const hotMs = Date.parse('2026-12-14T10:00:00Z');

    // 先写初始 JSON 并迁移到 SQLite（含 1 条老记录与 1 条未归属热记录）
    fs.writeFileSync(ledgerPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-14T10:00:00Z',
      calls: {
        c_old: {
          callId: 'c_old',
          date: '2026-01-10',
          timestamp: oldMs,
          source: 'desktop',
          model: 'gemini-4-hydrogen',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200
        },
        c_hot_upgrade: {
          callId: 'c_hot_upgrade',
          date: '2026-12-14',
          timestamp: hotMs,
          source: 'desktop',
          model: 'claude-opus-5-5',
          inputTokens: 500,
          outputTokens: 100,
          totalTokens: 600,
          accountAttributionConfidence: 'unattributed',
          unattributedReason: 'before_account_tracking'
        }
      }
    }));

    const mig = storage.ensureSqliteLedgerMigratedSync(ledgerPath, { force: true });
    assert.equal(mig.ok, true);

    // 外部 JSON 写入对 c_hot_upgrade 的归属修复（升级为 explicit_account_email + scopeA）
    fs.writeFileSync(ledgerPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-14T10:05:00Z',
      calls: {
        c_hot_upgrade: {
          callId: 'c_hot_upgrade',
          date: '2026-12-14',
          timestamp: hotMs,
          source: 'desktop',
          model: 'claude-opus-5-5',
          inputTokens: 500,
          outputTokens: 100,
          totalTokens: 600,
          accountScopeKey: scopeA,
          accountAttributionConfidence: 'explicit_account_email',
          attributionRepairVersion: 'elv89-v3'
        }
      }
    }));
    // 确保文件 mtime 推进以触发 syncExternalJsonIntoSqliteDb
    const futureTime = new Date(Date.now() + 3000);
    fs.utimesSync(ledgerPath, futureTime, futureTime);

    const mig2 = storage.ensureSqliteLedgerMigratedSync(ledgerPath, { force: true });
    assert.equal(mig2.ok, true);
    const afterUpgrade = storage.readSqliteLedgerAllSync(ledgerPath);
    const upgraded = afterUpgrade.calls.c_hot_upgrade;
    assert.equal(upgraded.accountScopeKey, scopeA);
    assert.equal(upgraded.accountAttributionConfidence, 'explicit_account_email', '外部归属修复必须覆盖旧的 unattributed 置信度');
    assert.equal(Object.prototype.hasOwnProperty.call(upgraded, 'unattributedReason'), false, '升级为已归属后必须清除过时的 unattributedReason');

    // 执行冷归档：把 c_old 迁入冷库，热库只留 c_hot_upgrade
    const arch = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: 90,
      nowMs: Date.parse('2026-12-14T12:00:00Z')
    });
    assert.equal(arch.ok, true);
    assert.equal(arch.archivedCount, 1);

    // 1. 默认导出仅含热库（向后兼容）
    const expHot = storage.exportSqliteLedgerToJsonSync(ledgerPath, exportHotOnlyPath);
    assert.equal(expHot.ok, true);
    assert.equal(expHot.hotWritten, 1);
    assert.equal(expHot.coldWritten, 0);
    assert.equal(expHot.written, 1);
    const hotJson = JSON.parse(fs.readFileSync(exportHotOnlyPath, 'utf8'));
    assert.deepEqual(Object.keys(hotJson.calls), ['c_hot_upgrade']);

    // 2. 开启 includeColdArchive: true 流式导出热+冷全集
    const expAll = storage.exportSqliteLedgerToJsonSync(ledgerPath, exportAllPath, { includeColdArchive: true });
    assert.equal(expAll.ok, true);
    assert.equal(expAll.hotWritten, 1);
    assert.equal(expAll.coldWritten, 1);
    assert.equal(expAll.written, 2);
    const allJson = JSON.parse(fs.readFileSync(exportAllPath, 'utf8'));
    assert.deepEqual(Object.keys(allJson.calls).sort(), ['c_hot_upgrade', 'c_old']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片8-3: 大账本 Top-300 最小堆精确排序、大写 CLI/IDE 归一化、isPriced+costUSD:null 重算与缺失速度桶防分裂', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s8-top300-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const scopeLower = collector.buildAccountScopeKey('perf@example.com');
    const scopeUpper = scopeLower.toUpperCase();
    const baseMs = Date.parse('2026-12-14T00:00:00Z');
    const todayKey = collector.formatLocalDateKey(new Date(baseMs));
    const calls = {};

    // 构造 420 条乱序时间戳调用，检验 Top-300 最小堆精准选出最新 300 条且严格降序
    for (let i = 0; i < 420; i++) {
      // 打乱插入顺序（质数步长置换）
      const idx = (i * 197 + 13) % 420;
      const callId = `c_${String(idx).padStart(4, '0')}`;
      const ts = baseMs + idx * 1000;
      const isTopNewest = idx === 419;
      const isSecondNewest = idx === 418;
      calls[callId] = {
        callId,
        cascadeId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        stepIndex: idx,
        source: isTopNewest ? 'CLI' : (isSecondNewest ? 'IDE' : (idx % 2 === 0 ? 'CLI' : 'cli')),
        model: 'claude-opus-5-5',
        modelLabel: 'Claude Opus 5.5',
        inputTokens: 1000,
        cacheReadTokens: 500,
        cacheCreationInputTokens: isTopNewest ? '' : (isSecondNewest ? false : 0),
        outputTokens: 100,
        totalTokens: 1600,
        date: todayKey,
        timestamp: ts,
        created_at: new Date(ts).toISOString(),
        accountScopeKey: idx % 2 === 0 ? scopeUpper : scopeLower,
        accountAttributionConfidence: 'explicit_account_email',
        attributionRepairVersion: 'elv89-v3',
        // 故意注入脏状态：isPriced=true 但 costUSD=null，验证重算而非输出 $0
        ...(isTopNewest ? { isPriced: true, costUSD: null } : {})
      };
    }

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ version: 1, calls }, null, 2));

    const history = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true,
      readOnly: true
    });

    // 1. Top-300 最小堆必须精确保留最新 300 条 (idx 419 递减到 120)
    assert.equal(history.recentRequestLogs.length, 300);
    assert.equal(history.recentRequestLogs[0].callId, 'c_0419');
    assert.equal(history.recentRequestLogs[1].callId, 'c_0418');
    assert.equal(history.recentRequestLogs[299].callId, 'c_0120');
    for (let i = 1; i < history.recentRequestLogs.length; i++) {
      assert.ok(
        history.recentRequestLogs[i - 1].timestamp >= history.recentRequestLogs[i].timestamp,
        `recentRequestLogs 必须严格按 timestamp 降序 (index ${i})`
      );
    }

    // 2. 大写 CLI/IDE 必须正确归一化，且 isPriced:true + costUSD:null 必须重算为正美元费用
    const newest = history.recentRequestLogs[0];
    const second = history.recentRequestLogs[1];
    assert.equal(newest.source, 'cli', '大写 CLI 必须归一为 cli');
    assert.equal(second.source, 'ide', '大写 IDE 必须归一为 ide');
    assert.equal(newest.isPriced, true);
    assert.ok(newest.costUSD > 0, 'isPriced:true 但 costUSD:null 必须重新按价目计算正费用');

    // 3. speedMissingCallBuckets 合并大小写混杂 accountScopeKey 与 CLI/cli，CLI 仅 1 个桶（419 条: idx 419 + 所有偶数除了 418 为 IDE，共 419 条 CLI + 1 条 IDE）
    const cliBuckets = history.speedMissingCallBuckets.filter((b) => b.source === 'cli');
    assert.equal(cliBuckets.length, 1, '大小写混杂的 accountScopeKey 与 CLI/cli 必须合并为单个 speedMissingCallBucket');
    assert.equal(cliBuckets[0].accountScopeKey, scopeLower);
    assert.equal(cliBuckets[0].count, 419);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
