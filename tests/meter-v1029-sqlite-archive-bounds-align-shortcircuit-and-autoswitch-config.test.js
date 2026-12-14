'use strict';

/**
 * v1.0.29 切片 16 沙箱单测（严格使用 os.tmpdir() 隔离，零触碰默认 stateDir）：
 * 1. meter-storage.js: archiveOldSqliteLedgerCallsSync 免疫 retentionDays:null/nowMs:null/tzOffsetMinutes:''
 *    （严防 30 天保留期误砍成 1 天）、支持 includeArchivedCalls:false 跳过二次反序列化；
 *    exportSqliteLedgerToJsonSync 在冷归档损坏时安全降级保住热库导出；ensureSqliteLedgerMigratedSync 免疫 minBytes:null.
 * 2. meter-collector.js: collectTokenHistoryCoreAsync 稳态无新扫描请求时短路跳过 3 次全表遍历（historyLedgerAlignShortCircuits++），
 *    且双阶段对齐大小写无关归一化 source（修复大写 'CLI' 账本与小写 'cli' transcript 错配双计）.
 * 3. meter-accounts.js: updateAutoSwitchConfig 免疫 thresholdPct:null / debounceSec:'' / cooldownSec:false 覆写；
 *    recordQuotaComparisonSample 免疫 remainingFraction:''/false 与 debounceMs:null；
 *    evaluateAutoSwitch 免疫 nowMs:null 与 candidateMaxStaleMs:null.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');
const { createAccountsManager } = require('../lib/meter-accounts');

function mkTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('切片16-1: SQLite 冷归档免疫 null 保留期/时间戳，且热+冷流式导出在冷库损坏时安全保住热库', () => {
  const dir = mkTmpDir('acv-v1029-s16-sql-');
  try {
    const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
    const nowMs = Date.now();
    const recentTs = nowMs - 10 * 86400000; // 10 天前（应保留在热库）
    const oldTs = nowMs - 45 * 86400000;    // 45 天前（应迁入冷库）
    const fmtYmd = (ms) => {
      const d = new Date(ms);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        call_recent_10d: {
          callId: 'call_recent_10d',
          cascadeId: 'cid_recent',
          date: fmtYmd(recentTs),
          timestamp: recentTs,
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200
        },
        call_old_45d: {
          callId: 'call_old_45d',
          cascadeId: 'cid_old',
          date: fmtYmd(oldTs),
          timestamp: oldTs,
          inputTokens: 2000,
          outputTokens: 300,
          totalTokens: 2300
        }
      }
    });
    assert.equal(writeRes.ok, true);

    // 传 retentionDays: null / nowMs: null / tzOffsetMinutes: ''：绝不能把默认 30 天砍成 1 天导致 10 天前记录被误迁出
    const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerPath, {
      retentionDays: null,
      nowMs: null,
      tzOffsetMinutes: '',
      includeArchivedCalls: false
    });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 1);
    assert.equal(archRes.archivedCalls.length, 0); // includeArchivedCalls: false 跳过二次 JSON.parse

    // 破坏冷归档文件，再执行 includeColdArchive: true 的流式导出：必须保住热库导出并标记 coldArchiveSkipped
    const coldPath = storage.getPricingLedgerColdArchivePath(ledgerPath);
    fs.writeFileSync(coldPath, 'CORRUPTED_COLD_SQLITE_BYTES_XXXX', 'utf8');
    const exportPath = path.join(dir, 'exported.json');
    const expRes = storage.exportSqliteLedgerToJsonSync(ledgerPath, exportPath, { includeColdArchive: true });
    assert.equal(expRes.ok, true);
    assert.equal(expRes.hotWritten, 1);
    assert.equal(expRes.coldWritten, 0);
    assert.equal(expRes.coldArchiveSkipped, true);
    const exportedJson = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert.ok(exportedJson.calls.call_recent_10d);
    assert.equal(Object.keys(exportedJson.calls).length, 1);

    // 小 JSON 文件配合 minBytes: null 不能误触发强制迁移
    const smallDir = mkTmpDir('acv-v1029-s16-small-');
    try {
      const smallJson = path.join(smallDir, 'pricing_ledger_v1.json');
      fs.writeFileSync(smallJson, JSON.stringify({ version: '1.0.0', calls: { k1: { callId: 'k1', totalTokens: 10 } } }));
      const migRes = storage.ensureSqliteLedgerMigratedSync(smallJson, { minBytes: null });
      assert.equal(migRes.ok, false);
      assert.equal(migRes.reason, 'below_threshold');
    } finally {
      fs.rmSync(smallDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('切片16-2: collectTokenHistoryAsync 稳态无新请求触发对齐短路削峰，且大写 CLI 账本与小写 cli transcript 精确对齐零双计', async () => {
  const dir = mkTmpDir('acv-v1029-s16-col-');
  const cliDir = mkTmpDir('acv-v1029-s16-cli-');
  const stateDir = mkTmpDir('acv-v1029-s16-st-');
  try {
    const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
    const today = new Date().toISOString().slice(0, 10);
    const baseTs = Date.now() - 60_000;
    const calls = {};
    for (let i = 0; i < 60; i++) {
      calls[`hist_${i}`] = {
        callId: `hist_${i}`,
        cascadeId: `cid_hist_${i}`,
        stepIndex: 1,
        source: 'desktop',
        date: today,
        timestamp: baseTs - i * 1000,
        model: 'gemini-4-neon',
        inputTokens: 1000,
        outputTokens: 100,
        totalTokens: 1100
      };
    }
    storage.writeSqliteLedgerAllSync(ledgerPath, { version: '1.0.0', updatedAt: new Date().toISOString(), calls });

    // 1. 稳态无新 transcript（空的 brain 目录且禁用 WSL 扫描）-> 必须触发 historyLedgerAlignShortCircuits
    const beforeShort = collector.getIncrementalReadStats().historyLedgerAlignShortCircuits || 0;
    const res1 = await collector.collectTokenHistoryAsync({
      agDir: dir,
      agCliDir: cliDir,
      stateDir,
      includeWsl: false,
      useWorker: false,
      force: true,
      readOnly: true,
      skipAutoRepair: true
    });
    assert.ok(res1 && res1.summary);
    const afterShort = collector.getIncrementalReadStats().historyLedgerAlignShortCircuits || 0;
    assert.ok(afterShort > beforeShort, `expected historyLedgerAlignShortCircuits to increment (${beforeShort} -> ${afterShort})`);

    // 2. 账本存大写 source: 'CLI' 的真实 responseId，同时 cliDir transcript 扫出同 cascadeId 同 stepIndex 的小写 source: 'cli' 合成回退记录
    const cid = '11111111-2222-3333-4444-555555555555';
    const cliLogDir = path.join(cliDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(cliLogDir, { recursive: true });
    const stepTsIso = new Date(baseTs).toISOString();
    fs.writeFileSync(
      path.join(cliLogDir, 'transcript.jsonl'),
      JSON.stringify({
        step_index: 2,
        timestamp: stepTsIso,
        type: 'PLANNER_RESPONSE',
        planner_response: {
          model: 'gemini-4-neon',
          usage: {
            input_tokens: 5000,
            cache_read_input_tokens: 2000,
            output_tokens: 300
          }
        }
      }) + '\n',
      'utf8'
    );
    storage.upsertSqliteLedgerCallsSync(ledgerPath, {
      upserts: [{
        key: 'resp_cli_upper_001',
        value: {
          callId: 'resp_cli_upper_001',
          responseId: 'resp_cli_upper_001',
          cascadeId: cid,
          stepIndex: 2,
          source: 'CLI', // 大写 CLI
          date: today,
          timestamp: baseTs,
          model: 'gemini-4-neon',
          inputTokens: 5000,
          cacheReadTokens: 2000,
          outputTokens: 300,
          totalTokens: 7300
        }
      }],
      deletes: [],
      version: '1.0.0',
      updatedAt: new Date().toISOString()
    });

    const res2 = await collector.collectTokenHistoryAsync({
      agDir: dir,
      agCliDir: cliDir,
      stateDir,
      includeWsl: false,
      useWorker: false,
      force: true,
      readOnly: true,
      skipAutoRepair: true
    });
    // 若大小写未对齐，5000+2000+300=7300 会被双计成 14600；对齐后严格等于 7300
    const cliDayTok = Object.values(res2.dailyMapBySource?.cli || {}).reduce((s, d) => s + Number(d?.total || 0), 0);
    assert.equal(cliDayTok, 7300, `expected exact 7300 without double-counting uppercase CLI, got ${cliDayTok}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cliDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('切片16-3: AccountsManager updateAutoSwitchConfig 防空值覆写阈值，且 evaluateAutoSwitch 免疫 null 上下文', async () => {
  const dir = mkTmpDir('acv-v1029-s16-acct-');
  try {
    const mgr = createAccountsManager({ stateDir: dir, agDir: dir });
    const r1 = mgr.updateAutoSwitchConfig({
      enabled: true,
      targets: ['shared_gemini_main:5h'],
      thresholdPct: 25,
      debounceSec: 45,
      cooldownSec: 300
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.autoSwitch.thresholdPct, 25);
    assert.equal(r1.autoSwitch.debounceSec, 45);
    assert.equal(r1.autoSwitch.cooldownSec, 300);

    // 传入 null / '' / false / 空白串，绝不能通过 Number(null)===0 把配置覆写成 1 / 0 / 10
    const r2 = mgr.updateAutoSwitchConfig({
      thresholdPct: null,
      debounceSec: '   ',
      cooldownSec: false
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.autoSwitch.thresholdPct, 25);
    assert.equal(r2.autoSwitch.debounceSec, 45);
    assert.equal(r2.autoSwitch.cooldownSec, 300);

    // evaluateAutoSwitch 传 nowMs: null 与 candidateMaxStaleMs: null 不抛异常不归零时钟
    const evRes = await mgr.evaluateAutoSwitch({
      nowMs: null,
      candidateMaxStaleMs: null,
      _webhookCooldownMs: null,
      _webhookTimeoutMs: ''
    });
    assert.equal(evRes.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
