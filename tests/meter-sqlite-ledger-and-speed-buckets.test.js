'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');

test('SQLite ledger migration, O(1) recordModelCalls hot path, indexed cascade query, cold archive, and JSON export', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-ledger-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cidOld = '11111111-1111-4111-8111-111111111111';
    const cidHot = '22222222-2222-4222-8222-222222222222';
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const oldMs = nowMs - 45 * 86400000;
    const hotMs = nowMs - 2 * 86400000;

    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-08T00:00:00Z' }, 'calls', {
      'old_call_1': {
        callId: 'old_call_1',
        responseId: 'old_call_1',
        cascadeId: cidOld,
        stepIndex: 1,
        source: 'desktop',
        model: 'MODEL_PLACEHOLDER_M526',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        status: 'final',
        date: '2026-10-26',
        timestamp: oldMs
      },
      'hot_call_1': {
        callId: 'hot_call_1',
        responseId: 'hot_call_1',
        cascadeId: cidHot,
        stepIndex: 1,
        source: 'cli',
        model: 'MODEL_PLACEHOLDER_M526',
        inputTokens: 200,
        outputTokens: 80,
        totalTokens: 280,
        status: 'final',
        date: '2026-12-08',
        timestamp: hotMs
      }
    });

    const jsonStBefore = fs.statSync(jsonPath);

    const sampleCall = {
      callId: 'hot_call_2',
      responseId: 'hot_call_2',
      cascadeId: cidHot,
      stepIndex: 2,
      source: 'cli',
      model: 'gemini-3-pro',
      modelKey: 'gemini-3-pro',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      inputTokens: 300,
      outputTokens: 120,
      totalTokens: 420,
      isPriced: true,
      costUSD: 0.002,
      status: 'final',
      date: '2026-12-10',
      dateSource: 'transcript',
      dateIsProvisional: false,
      created_at: new Date(nowMs).toISOString(),
      timestamp: nowMs,
      accountScopeKey: 'acct_aaaa1111bbbb2222',
      accountAttributionConfidence: 'session_window_verified',
      attributionRepairVersion: 3
    };
    const recRes = collector.recordModelCalls([sampleCall], { agDir: tmpDir, useSqlite: true });
    assert.equal(recRes.ok, true);
    assert.equal(recRes.changed, true);

    const jsonStAfter = fs.statSync(jsonPath);
    assert.equal(jsonStAfter.size, jsonStBefore.size);
    assert.equal(jsonStAfter.mtimeMs, jsonStBefore.mtimeMs);
    assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(jsonPath)), true);

    collector.recordModelCalls([sampleCall], { agDir: tmpDir, useSqlite: true });
    const dupRes = collector.recordModelCalls([sampleCall], { agDir: tmpDir, useSqlite: true });
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.changed, false);

    const hotRows = collector.loadLedgerCallsForCascadeSync(tmpDir, cidHot, { readOnly: true });
    assert.equal(hotRows.length, 2);
    assert.deepEqual(hotRows.map(r => r.callId).sort(), ['hot_call_1', 'hot_call_2']);

    const archRes = collector.archiveColdPricingLedger(tmpDir, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 2);
    assert.equal(fs.existsSync(archRes.coldArchivePath), true);

    const loadedHot = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(Object.keys(loadedHot.calls).length, 2);
    assert.equal(loadedHot.calls.old_call_1, undefined);
    assert.equal(loadedHot.calls.hot_call_2.outputTokens, 120);

    const exportPath = path.join(tmpDir, 'exported_ledger.json');
    const expRes = collector.exportSqliteLedgerToJsonSync(jsonPath, exportPath);
    assert.equal(expRes.ok, true);
    const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert.equal(Object.keys(exported.calls).length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('collectTokenHistoryAsync emits lossless speedAggregateBuckets beyond 5000 cap without polluting speedMissingCallBuckets', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-speed-buckets-'));
  const tmpCliDir = path.join(tmpDir, 'cli');
  fs.mkdirSync(tmpCliDir, { recursive: true });
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const calls = {};
    const cid = '33333333-3333-4333-8333-333333333333';
    for (let i = 0; i < 5250; i++) {
      const id = `spd_${String(i).padStart(5, '0')}`;
      const isOld = i < 250;
      calls[id] = {
        callId: id,
        responseId: id,
        cascadeId: cid,
        stepIndex: i + 1,
        source: isOld ? 'cli' : 'desktop',
        model: isOld ? 'gemini-3-pro' : 'gemini-4-hydrogen-medium',
        modelKey: isOld ? 'gemini-3-pro' : 'gemini-4-hydrogen',
        modelExactId: isOld ? 'MODEL_PLACEHOLDER_M26' : 'MODEL_PLACEHOLDER_M526',
        inputTokens: 100,
        outputTokens: 60,
        totalTokens: 160,
        durationSec: isOld ? 4.0 : 2.0,
        ttftSec: 0.5,
        streamingSec: isOld ? 3.5 : 1.5,
        tps: isOld ? 15 : 30,
        streamingTps: isOld ? 17.1 : 40,
        status: 'final',
        date: isOld ? '2026-11-15' : '2026-12-10',
        timestamp: (isOld ? 1794700000000 : 1796800000000) + i * 1000
      };
    }
    storage.writeMapJsonStreamingSync(ledgerPath, { version: '1.0.0', updatedAt: '2026-12-10T00:00:00Z' }, 'calls', calls);

    const out = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDir: tmpCliDir,
      force: true,
      useWorker: false,
      useSubprocess: false
    });

    assert.equal(out.speedRecords.length, 5000);
    assert.equal(out.speedMissingCallBuckets.length, 0);
    assert.equal(out.speedAggregateBuckets.length, 1);
    const b = out.speedAggregateBuckets[0];
    assert.equal(b.count, 250);
    assert.equal(b.date, '2026-11-15');
    assert.equal(b.source, 'cli');
    assert.equal(b.durationCount, 250);
    assert.equal(Math.round(b.durationSecSum), 250 * 4);
    assert.equal(b.tpsCount, 250);
    assert.equal(Math.round(b.tpsSum), 250 * 15);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SQLite migration incrementally absorbs records appended later to pricing_ledger_v1.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-ext-json-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = '44444444-4444-4444-8444-444444444444';
    const baseCalls = {
      'call_base_1': {
        callId: 'call_base_1',
        responseId: 'call_base_1',
        cascadeId: cid,
        stepIndex: 1,
        source: 'desktop',
        model: 'gemini-3-pro',
        inputTokens: 100,
        outputTokens: 40,
        totalTokens: 140,
        status: 'final',
        date: '2026-12-09',
        timestamp: Date.UTC(2026, 11, 9, 10, 0, 0)
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-09T10:00:00Z' }, 'calls', baseCalls);

    const mig1 = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(mig1.ok, true);
    assert.equal(mig1.migrated, true);

    const recRes = collector.recordModelCalls([{
      callId: 'call_sqlite_only',
      responseId: 'call_sqlite_only',
      cascadeId: cid,
      stepIndex: 2,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 200,
      outputTokens: 60,
      totalTokens: 260,
      status: 'final',
      date: '2026-12-10',
      timestamp: Date.UTC(2026, 11, 10, 10, 0, 0)
    }], { agDir: tmpDir, useSqlite: true });
    assert.equal(recRes.ok, true);

    const updatedJsonCalls = {
      ...baseCalls,
      'call_base_1': {
        ...baseCalls.call_base_1,
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        durationSec: 2.5
      },
      'call_ext_appended': {
        callId: 'call_ext_appended',
        responseId: 'call_ext_appended',
        cascadeId: cid,
        stepIndex: 3,
        source: 'cli',
        model: 'gemini-3-pro',
        inputTokens: 350,
        outputTokens: 90,
        totalTokens: 440,
        status: 'final',
        date: '2026-12-10',
        timestamp: Date.UTC(2026, 11, 10, 11, 0, 0)
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-10T11:00:00Z' }, 'calls', updatedJsonCalls);

    const loaded = collector.loadPricingLedger(tmpDir);
    assert.equal(Boolean(loaded.calls.call_sqlite_only), true, 'SQLite-only record must be preserved');
    assert.equal(Boolean(loaded.calls.call_ext_appended), true, 'externally appended JSON record must be absorbed into SQLite');
    assert.equal(loaded.calls.call_ext_appended.totalTokens, 440);
    assert.equal(loaded.calls.call_base_1.modelExactId, 'MODEL_PLACEHOLDER_M26', 'missing field from external JSON should enrich existing SQLite row');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('archiveColdPricingLedger preserves lossless total tokens and historical daily entries in collectTokenHistoryAsync', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-cold-lossless-'));
  const tmpCliDir = path.join(tmpDir, 'cli');
  fs.mkdirSync(tmpCliDir, { recursive: true });
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cidOld = '55555555-5555-4555-8555-555555555555';
    const cidHot = '66666666-6666-4666-8666-666666666666';
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const oldMs = nowMs - 45 * 86400000;
    const hotMs = nowMs - 2 * 86400000;

    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-10T00:00:00Z' }, 'calls', {
      'old_hist_1': {
        callId: 'old_hist_1',
        responseId: 'old_hist_1',
        cascadeId: cidOld,
        stepIndex: 1,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 1200,
        outputTokens: 300,
        totalTokens: 1500,
        status: 'final',
        date: '2026-10-26',
        timestamp: oldMs
      },
      'hot_hist_1': {
        callId: 'hot_hist_1',
        responseId: 'hot_hist_1',
        cascadeId: cidHot,
        stepIndex: 1,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 800,
        outputTokens: 200,
        totalTokens: 1000,
        status: 'final',
        date: '2026-12-08',
        timestamp: hotMs
      }
    });

    const mig = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(mig.ok, true);

    collector.resetTokenHistoryMemoryCacheForTest();
    const before = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDir: tmpCliDir,
      force: true,
      useWorker: false,
      useSubprocess: false
    });
    assert.equal(before.summary.grandTotalTokens, 2500);
    assert.equal(before.dailyMap['2026-10-26']?.total, 1500);
    assert.equal(before.dailyMap['2026-12-08']?.total, 1000);

    const archRes = collector.archiveColdPricingLedger(tmpDir, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 1);

    collector.resetTokenHistoryMemoryCacheForTest();
    const after = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDir: tmpCliDir,
      force: true,
      useWorker: false,
      useSubprocess: false
    });
    assert.equal(after.summary.grandTotalTokens, before.summary.grandTotalTokens, 'grandTotalTokens must remain identical after cold archive');
    assert.equal(after.dailyMap['2026-10-26']?.total, 1500, 'archived old date entry must remain intact');
    assert.equal(after.dailyMap['2026-12-08']?.total, 1000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('repairAndMigrateAccountLedger backs up live SQLite ledger content rather than stale JSON and supports JSON fallback when disableSqlite is set', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-repair-fallback-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = '77777777-7777-4777-8777-777777777777';
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-01T00:00:00Z' }, 'calls', {
      'old_json_only': {
        callId: 'old_json_only',
        responseId: 'old_json_only',
        cascadeId: cid,
        stepIndex: 1,
        source: 'desktop',
        model: 'gemini-3-pro',
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        status: 'final',
        date: '2026-12-01',
        timestamp: Date.UTC(2026, 11, 1, 10, 0, 0)
      }
    });

    assert.equal(storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true }).ok, true);
    const liveCall = {
      callId: 'sqlite_live_unattributed',
      responseId: 'sqlite_live_unattributed',
      cascadeId: cid,
      stepIndex: 2,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 500,
      outputTokens: 100,
      totalTokens: 600,
      status: 'final',
      date: '2026-12-05',
      timestamp: Date.UTC(2026, 11, 5, 10, 0, 0),
      accountScopeKey: 'acct_deadbeef00001111',
      accountAttributionConfidence: 'legacy_active_account'
    };
    assert.equal(collector.recordModelCalls([liveCall], { agDir: tmpDir, useSqlite: true }).ok, true);

    const repairRes = collector.repairAndMigrateAccountLedger({
      agDir: tmpDir,
      accountSessions: [],
      force: true
    });
    assert.equal(repairRes.ok, true);
    assert.equal(repairRes.changed, true);
    assert.ok(repairRes.backupPath && fs.existsSync(repairRes.backupPath), 'backup file should be created');
    const backupContent = JSON.parse(fs.readFileSync(repairRes.backupPath, 'utf8'));
    assert.equal(
      Boolean(backupContent.calls?.sqlite_live_unattributed),
      true,
      'backup must capture live SQLite record instead of stale pricing_ledger_v1.json'
    );

    const fallbackLedger = collector.loadPricingLedger(tmpDir, { disableSqlite: true, readOnly: true });
    assert.equal(Boolean(fallbackLedger.calls.old_json_only), true, 'disableSqlite should fall back to JSON ledger path');
    assert.equal(fallbackLedger.__fromSqlite, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('savePricingLedger with useSqlite persists JSON watermarks so deleted calls are not resurrected on reload', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-watermark-del-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = '88888888-8888-4888-8888-888888888888';
    const keepCall = {
      callId: 'keep-1',
      responseId: 'keep-1',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      status: 'final',
      date: '2026-12-10',
      timestamp: Date.UTC(2026, 11, 10, 10, 0, 0)
    };
    const deletedCall = {
      callId: 'deleted-call-2',
      responseId: 'deleted-call-2',
      cascadeId: cid,
      stepIndex: 2,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 200,
      outputTokens: 100,
      totalTokens: 300,
      status: 'final',
      date: '2026-12-10',
      timestamp: Date.UTC(2026, 11, 10, 10, 5, 0)
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-10T10:05:00Z' }, 'calls', {
      'keep-1': keepCall,
      'deleted-call-2': deletedCall
    });
    const jsonStBefore = fs.statSync(jsonPath);

    // Full save to SQLite after deleting deleted-call-2 while legacy JSON still contains both calls
    const saveRes = collector.savePricingLedger({
      version: '1.0.0',
      updatedAt: '2026-12-10T10:10:00Z',
      calls: { 'keep-1': keepCall }
    }, tmpDir, { useSqlite: true });
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.sqlite, true);

    // Legacy JSON file must remain untouched on disk
    assert.equal(fs.existsSync(jsonPath), true);
    const jsonStAfter = fs.statSync(jsonPath);
    assert.equal(jsonStAfter.size, jsonStBefore.size);
    assert.equal(jsonStAfter.mtimeMs, jsonStBefore.mtimeMs);

    // Reloading must NOT resurrect deleted-call-2 from the stale legacy JSON file
    const reloaded = collector.loadPricingLedger(tmpDir);
    assert.deepEqual(Object.keys(reloaded.calls), ['keep-1']);
    assert.equal(reloaded.calls['deleted-call-2'], undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('writeSqliteLedgerAllSync clears stale JSON watermarks when legacy JSON is absent so later JSON writes still sync', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-watermark-clear-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = '99999999-9999-4999-8999-999999999999';
    const baseCall = {
      callId: 'base-1',
      responseId: 'base-1',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      status: 'final',
      date: '2026-12-10',
      timestamp: Date.UTC(2026, 11, 10, 10, 0, 0)
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-10T10:00:00Z' }, 'calls', {
      'base-1': baseCall
    });
    assert.equal(storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true }).ok, true);

    // Remove legacy JSON and perform full SQLite write -> watermarks should be cleared
    fs.unlinkSync(jsonPath);
    const writeRes = storage.writeSqliteLedgerAllSync(jsonPath, {
      version: '1.0.0',
      updatedAt: '2026-12-10T10:05:00Z',
      calls: { 'base-1': baseCall }
    });
    assert.equal(writeRes.ok, true);

    // Verify no sync occurs while JSON is absent
    const migAbsent = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migAbsent.ok, true);
    assert.equal(migAbsent.syncedExternalJson, undefined);

    // Later external JSON creation must trigger sync
    const laterCall = {
      ...baseCall,
      callId: 'later-json-1',
      responseId: 'later-json-1',
      stepIndex: 2,
      totalTokens: 250
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: '2026-12-10T10:15:00Z' }, 'calls', {
      'later-json-1': laterCall
    });
    const migLater = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migLater.ok, true);
    assert.equal(migLater.syncedExternalJson, true);
    assert.equal(migLater.mergedCalls, 1);

    const loaded = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(Boolean(loaded.calls['base-1']), true);
    assert.equal(Boolean(loaded.calls['later-json-1']), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ensureSqliteLedgerMigratedSync upgrades streaming row to final with authoritative tokens/cost and rejects stale streaming overwrites', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-monotonic-merge-'));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const t0 = Date.UTC(2026, 11, 10, 12, 0, 0);
    const t1 = t0 + 15000;

    // Seed SQLite via initial JSON with streaming c1 (600 tokens)
    const streamingC1 = {
      callId: 'c1',
      responseId: 'c1',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3-pro',
      inputTokens: 400,
      outputTokens: 200,
      totalTokens: 600,
      costUSD: 0.002,
      status: 'streaming',
      date: '2026-12-10',
      timestamp: t0
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t0).toISOString() }, 'calls', {
      c1: streamingC1
    });
    const migInit = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(migInit.ok, true);
    assert.equal(migInit.migrated, true);

    // Update pricing_ledger_v1.json for c1 from streaming (600) to final (2800)
    const finalC1 = {
      ...streamingC1,
      inputTokens: 1800,
      outputTokens: 1000,
      totalTokens: 2800,
      costUSD: 0.014,
      status: 'final',
      timestamp: t1
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t1).toISOString() }, 'calls', {
      c1: finalC1
    });
    const futureTime = new Date(Date.now() + 2000);
    fs.utimesSync(jsonPath, futureTime, futureTime);

    const migUpgrade = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migUpgrade.ok, true);
    assert.equal(migUpgrade.syncedExternalJson, true);
    assert.equal(migUpgrade.mergedCalls, 1);

    const afterUpgrade = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(afterUpgrade.calls.c1.status, 'final');
    assert.equal(afterUpgrade.calls.c1.inputTokens, 1800);
    assert.equal(afterUpgrade.calls.c1.outputTokens, 1000);
    assert.equal(afterUpgrade.calls.c1.totalTokens, 2800);
    assert.equal(afterUpgrade.calls.c1.costUSD, 0.014);

    // Now write an older streaming record back to pricing_ledger_v1.json and sync -> final SQLite row must stay intact
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t0).toISOString() }, 'calls', {
      c1: { ...streamingC1, inputTokens: 300, outputTokens: 150, totalTokens: 450, costUSD: 0.001 }
    });
    const futureTime2 = new Date(Date.now() + 4000);
    fs.utimesSync(jsonPath, futureTime2, futureTime2);

    const migStale = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migStale.ok, true);
    assert.equal(migStale.syncedExternalJson, true);
    assert.equal(migStale.mergedCalls, 0);

    const afterStale = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(afterStale.calls.c1.status, 'final');
    assert.equal(afterStale.calls.c1.totalTokens, 2800);
    assert.equal(afterStale.calls.c1.costUSD, 0.014);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeExternalJsonCallRecord accepts monotonic numeric increases for newer timestamps and blocks regressions', () => {
  const baseFinal = {
    callId: 'm1',
    status: 'final',
    inputTokens: 500,
    outputTokens: 100,
    totalTokens: 600,
    costUSD: 0.003,
    timestamp: 1700000000000
  };

  // Newer final record with higher totals -> monotonic increase accepted
  const newerHigher = storage.mergeExternalJsonCallRecord(baseFinal, {
    ...baseFinal,
    inputTokens: 1200,
    outputTokens: 400,
    totalTokens: 1600,
    costUSD: 0.009,
    timestamp: 1700000010000
  });
  assert.equal(newerHigher.changed, true);
  assert.equal(newerHigher.merged.totalTokens, 1600);
  assert.equal(newerHigher.merged.costUSD, 0.009);
  assert.equal(newerHigher.merged.timestamp, 1700000010000);

  // Older final record with lower totals -> rejected
  const olderLower = storage.mergeExternalJsonCallRecord(newerHigher.merged, {
    ...baseFinal,
    totalTokens: 600,
    costUSD: 0.003,
    timestamp: 1700000000000
  });
  assert.equal(olderLower.changed, false);
  assert.equal(olderLower.merged.totalTokens, 1600);

  // Stale streaming record with even higher timestamp -> rejected because existing is final
  const staleStreaming = storage.mergeExternalJsonCallRecord(newerHigher.merged, {
    ...baseFinal,
    status: 'streaming',
    totalTokens: 9999,
    timestamp: 1700000090000
  });
  assert.equal(staleStreaming.changed, false);
  assert.equal(staleStreaming.merged.status, 'final');
  assert.equal(staleStreaming.merged.totalTokens, 1600);
});

test('streaming-to-final external JSON import reconciles cacheTokens and cacheReadTokens consistently and preserves component totals', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-cache-alias-'));
  const tmpCliDir = path.join(tmpDir, 'cli');
  fs.mkdirSync(tmpCliDir, { recursive: true });
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const t0 = Date.UTC(2026, 11, 10, 14, 0, 0);
    const t1 = t0 + 10000;

    // Seed SQLite with streaming rows using cacheTokens only, both spellings, and cross-spelling
    const streamingCalls = {
      c_cache_only: {
        callId: 'c_cache_only',
        responseId: 'c_cache_only',
        cascadeId: cid,
        stepIndex: 1,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 100,
        cacheTokens: 10,
        outputTokens: 5,
        totalTokens: 115,
        status: 'streaming',
        date: '2026-12-10',
        timestamp: t0
      },
      c_both_aliases: {
        callId: 'c_both_aliases',
        responseId: 'c_both_aliases',
        cascadeId: cid,
        stepIndex: 2,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 100,
        cacheTokens: 10,
        cacheReadTokens: 10,
        outputTokens: 5,
        totalTokens: 115,
        status: 'streaming',
        date: '2026-12-10',
        timestamp: t0
      },
      c_cross_alias: {
        callId: 'c_cross_alias',
        responseId: 'c_cross_alias',
        cascadeId: cid,
        stepIndex: 3,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 100,
        cacheTokens: 10,
        outputTokens: 5,
        totalTokens: 115,
        status: 'streaming',
        date: '2026-12-10',
        timestamp: t0
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t0).toISOString() }, 'calls', streamingCalls);
    const migInit = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(migInit.ok, true);
    assert.equal(migInit.migrated, true);

    // Second import: update pricing_ledger_v1.json with final observations (input 100, cache 90, output 20, total 210)
    const finalCalls = {
      c_cache_only: {
        ...streamingCalls.c_cache_only,
        inputTokens: 100,
        cacheTokens: 90,
        outputTokens: 20,
        totalTokens: 210,
        status: 'final',
        timestamp: t1
      },
      c_both_aliases: {
        ...streamingCalls.c_both_aliases,
        inputTokens: 100,
        cacheTokens: 90,
        cacheReadTokens: 90,
        outputTokens: 20,
        totalTokens: 210,
        status: 'final',
        timestamp: t1
      },
      c_cross_alias: {
        callId: 'c_cross_alias',
        responseId: 'c_cross_alias',
        cascadeId: cid,
        stepIndex: 3,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 100,
        cacheReadTokens: 90,
        outputTokens: 20,
        totalTokens: 210,
        status: 'final',
        date: '2026-12-10',
        timestamp: t1
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t1).toISOString() }, 'calls', finalCalls);
    const futureTime1 = new Date(Date.now() + 2000);
    fs.utimesSync(jsonPath, futureTime1, futureTime1);

    const migFinal = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migFinal.ok, true);
    assert.equal(migFinal.syncedExternalJson, true);
    assert.equal(migFinal.mergedCalls, 3);

    const loadedAfterFinal = collector.loadPricingLedger(tmpDir, { readOnly: true });
    for (const callKey of ['c_cache_only', 'c_both_aliases', 'c_cross_alias']) {
      const rec = loadedAfterFinal.calls[callKey];
      assert.equal(rec.status, 'final', `${callKey} must be upgraded to final`);
      assert.equal(rec.inputTokens, 100, `${callKey} inputTokens`);
      assert.equal(rec.cacheTokens, 90, `${callKey} cacheTokens must be reconciled to 90`);
      assert.equal(rec.outputTokens, 20, `${callKey} outputTokens`);
      assert.equal(rec.totalTokens, 210, `${callKey} totalTokens`);
      assert.equal(rec.inputTokens + rec.cacheTokens + rec.outputTokens, rec.totalTokens, `${callKey} component sum must equal totalTokens`);
    }
    assert.equal(loadedAfterFinal.calls.c_both_aliases.cacheReadTokens, 90);
    assert.equal(loadedAfterFinal.calls.c_cross_alias.cacheReadTokens, 90);

    // Verify collector token history aggregation reads the reconciled 90 cache tokens per call (3 * 210 = 630)
    collector.resetTokenHistoryMemoryCacheForTest();
    const history = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDir: tmpCliDir,
      force: true,
      useWorker: false,
      useSubprocess: false
    });
    assert.equal(history.summary.grandTotalTokens, 630);
    assert.equal(history.dailyMap['2026-12-10']?.input, 300);
    assert.equal(history.dailyMap['2026-12-10']?.cache, 270);
    assert.equal(history.dailyMap['2026-12-10']?.output, 60);
    assert.equal(history.dailyMap['2026-12-10']?.total, 630);

    // Re-importing the same final JSON (simulating another external sync pass) must be idempotent
    const futureTime2 = new Date(Date.now() + 4000);
    fs.utimesSync(jsonPath, futureTime2, futureTime2);
    const migReimport = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migReimport.ok, true);
    assert.equal(migReimport.syncedExternalJson, true);
    assert.equal(migReimport.mergedCalls, 0);

    const loadedAfterReimport = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(loadedAfterReimport.calls.c_cache_only.cacheTokens, 90);
    assert.equal(loadedAfterReimport.calls.c_both_aliases.cacheTokens, 90);
    assert.equal(loadedAfterReimport.calls.c_both_aliases.cacheReadTokens, 90);
    assert.equal(loadedAfterReimport.calls.c_cross_alias.cacheTokens, 90);
    assert.equal(loadedAfterReimport.calls.c_cross_alias.cacheReadTokens, 90);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('streaming-to-final merge distinguishes explicit zeros from absent values and keeps components, total, and cost consistent', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-explicit-zero-'));
  const tmpCliDir = path.join(tmpDir, 'cli');
  fs.mkdirSync(tmpCliDir, { recursive: true });
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const cid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const t0 = Date.UTC(2026, 11, 10, 15, 0, 0);
    const t1 = t0 + 10000;

    // 1. Direct unit check: streaming 100/50/150/$0.001 -> final 100/0/100/$0 must adopt explicit zeros
    const streamingRec = {
      callId: 'z_direct',
      responseId: 'z_direct',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3-pro',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      inputTokens: 100,
      outputTokens: 50,
      cacheTokens: 20,
      cacheReadTokens: 20,
      totalTokens: 170,
      costUSD: 0.001,
      status: 'streaming',
      date: '2026-12-10',
      timestamp: t0
    };
    const finalExplicitZero = storage.mergeExternalJsonCallRecord(streamingRec, {
      callId: 'z_direct',
      responseId: 'z_direct',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-3-pro',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      inputTokens: 100,
      outputTokens: 0,
      cacheTokens: 0,
      totalTokens: 100,
      costUSD: 0,
      status: 'final',
      date: '2026-12-10',
      timestamp: t1
    });
    assert.equal(finalExplicitZero.changed, true);
    assert.equal(finalExplicitZero.merged.status, 'final');
    assert.equal(finalExplicitZero.merged.inputTokens, 100);
    assert.equal(finalExplicitZero.merged.outputTokens, 0);
    assert.equal(finalExplicitZero.merged.cacheTokens, 0);
    assert.equal(finalExplicitZero.merged.cacheReadTokens, 0);
    assert.equal(finalExplicitZero.merged.totalTokens, 100);
    assert.equal(finalExplicitZero.merged.costUSD, 0);
    assert.equal(
      finalExplicitZero.merged.inputTokens + finalExplicitZero.merged.outputTokens + finalExplicitZero.merged.cacheTokens,
      finalExplicitZero.merged.totalTokens
    );

    // 2. Direct unit check: absent / null / undefined fields in final record must preserve existing streaming values
    const finalAbsentFields = storage.mergeExternalJsonCallRecord(streamingRec, {
      callId: 'z_direct',
      status: 'final',
      inputTokens: 100,
      outputTokens: undefined,
      cacheTokens: null,
      totalTokens: 170,
      timestamp: t1
    });
    assert.equal(finalAbsentFields.changed, true);
    assert.equal(finalAbsentFields.merged.status, 'final');
    assert.equal(finalAbsentFields.merged.inputTokens, 100);
    assert.equal(finalAbsentFields.merged.outputTokens, 50);
    assert.equal(finalAbsentFields.merged.cacheTokens, 20);
    assert.equal(finalAbsentFields.merged.cacheReadTokens, 20);
    assert.equal(finalAbsentFields.merged.totalTokens, 170);
    assert.equal(finalAbsentFields.merged.costUSD, 0.001);

    // 3. Direct unit check: already-final record must NOT regress to 0 from another final record
    const alreadyFinal = {
      ...streamingRec,
      status: 'final',
      inputTokens: 100,
      outputTokens: 50,
      cacheTokens: 20,
      cacheReadTokens: 20,
      totalTokens: 170,
      costUSD: 0.001,
      timestamp: t0
    };
    const finalZeroRegression = storage.mergeExternalJsonCallRecord(alreadyFinal, {
      ...alreadyFinal,
      outputTokens: 0,
      cacheTokens: 0,
      totalTokens: 100,
      costUSD: 0,
      timestamp: t1
    });
    assert.equal(finalZeroRegression.changed, false);
    assert.equal(finalZeroRegression.merged.outputTokens, 50);
    assert.equal(finalZeroRegression.merged.cacheTokens, 20);
    assert.equal(finalZeroRegression.merged.totalTokens, 170);
    assert.equal(finalZeroRegression.merged.costUSD, 0.001);

    // 4. End-to-end SQLite external JSON sync: streaming 100/50/150/$0.001 -> final 100/0/100/$0
    const streamingCalls = {
      z_e2e: {
        callId: 'z_e2e',
        responseId: 'z_e2e',
        cascadeId: cid,
        stepIndex: 2,
        source: 'desktop',
        model: 'gemini-3-pro',
        modelExactId: 'MODEL_PLACEHOLDER_M26',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        costUSD: 0.001,
        status: 'streaming',
        date: '2026-12-10',
        timestamp: t0
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t0).toISOString() }, 'calls', streamingCalls);
    const migInit = storage.ensureSqliteLedgerMigratedSync(jsonPath, { force: true });
    assert.equal(migInit.ok, true);
    assert.equal(migInit.migrated, true);

    const finalCalls = {
      z_e2e: {
        ...streamingCalls.z_e2e,
        inputTokens: 100,
        outputTokens: 0,
        totalTokens: 100,
        costUSD: 0,
        status: 'final',
        timestamp: t1
      }
    };
    storage.writeMapJsonStreamingSync(jsonPath, { version: '1.0.0', updatedAt: new Date(t1).toISOString() }, 'calls', finalCalls);
    const futureTime1 = new Date(Date.now() + 2000);
    fs.utimesSync(jsonPath, futureTime1, futureTime1);

    const migFinal = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migFinal.ok, true);
    assert.equal(migFinal.syncedExternalJson, true);
    assert.equal(migFinal.mergedCalls, 1);

    const loaded = collector.loadPricingLedger(tmpDir, { readOnly: true });
    const rec = loaded.calls.z_e2e;
    assert.equal(rec.status, 'final');
    assert.equal(rec.inputTokens, 100);
    assert.equal(rec.outputTokens, 0);
    assert.equal(rec.totalTokens, 100);
    assert.equal(rec.costUSD, 0);
    assert.equal(rec.inputTokens + rec.outputTokens, rec.totalTokens);

    // Verify collector aggregation reflects the consistent 100/0/100/$0 final record
    collector.resetTokenHistoryMemoryCacheForTest();
    const history = await collector.collectTokenHistoryAsync({
      agDir: tmpDir,
      cliAgDir: tmpCliDir,
      force: true,
      useWorker: false,
      useSubprocess: false
    });
    assert.equal(history.summary.grandTotalTokens, 100);
    assert.equal(history.dailyMap['2026-12-10']?.input, 100);
    assert.equal(history.dailyMap['2026-12-10']?.output, 0);
    assert.equal(history.dailyMap['2026-12-10']?.total, 100);

    // Re-importing the same final JSON must be idempotent
    const futureTime2 = new Date(Date.now() + 4000);
    fs.utimesSync(jsonPath, futureTime2, futureTime2);
    const migReimport = storage.ensureSqliteLedgerMigratedSync(jsonPath);
    assert.equal(migReimport.ok, true);
    assert.equal(migReimport.syncedExternalJson, true);
    assert.equal(migReimport.mergedCalls, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('savePricingLedger surfaces explicit warning and structured fallback metadata on SQLite write failure', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sqlite-save-fallback-'));
  const origWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const jsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(jsonPath);
    // Create a directory at sqlitePath so writeSqliteLedgerAllSync deterministically fails
    fs.mkdirSync(sqlitePath, { recursive: true });

    const ledger = {
      version: '1.0.0',
      updatedAt: '2026-12-10T12:00:00Z',
      calls: {
        fb_1: {
          callId: 'fb_1',
          responseId: 'fb_1',
          cascadeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-3-pro',
          inputTokens: 100,
          outputTokens: 50,
          totalTokens: 150,
          status: 'final',
          date: '2026-12-10',
          timestamp: Date.UTC(2026, 11, 10, 12, 0, 0)
        }
      }
    };

    // Strict mode returns structured failure without writing fallback JSON
    const strictRes = collector.savePricingLedger(ledger, tmpDir, { useSqlite: true, failOnSqliteError: true });
    assert.equal(strictRes.ok, false);
    assert.equal(strictRes.phase, 'sqlite_write_all');
    assert.ok(strictRes.error);
    assert.equal(fs.existsSync(jsonPath), false);

    // Default mode emits warning, writes fallback JSON, and returns structured fallback metadata
    const fallbackRes = collector.savePricingLedger(ledger, tmpDir, { useSqlite: true });
    assert.equal(fallbackRes.ok, true);
    assert.equal(fallbackRes.sqlite, false);
    assert.equal(fallbackRes.sqliteFallback, true);
    assert.ok(fallbackRes.sqliteError);
    assert.ok(fallbackRes.warning);
    assert.equal(warnings.length >= 1, true);
    assert.equal(fs.existsSync(jsonPath), true);
  } finally {
    console.warn = origWarn;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
