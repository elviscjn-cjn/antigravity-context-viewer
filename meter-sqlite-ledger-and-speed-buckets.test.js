'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = require('./meter-storage');
const collector = require('./meter-collector');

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

    // 1. Force migrate to SQLite and insert via hot path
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

    // Base JSON untouched (no 127MB rewrite), SQLite created
    const jsonStAfter = fs.statSync(jsonPath);
    assert.equal(jsonStAfter.size, jsonStBefore.size);
    assert.equal(jsonStAfter.mtimeMs, jsonStBefore.mtimeMs);
    assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(jsonPath)), true);

    // 2. Duplicate insert is idempotent (re-check after pricing settled)
    collector.recordModelCalls([sampleCall], { agDir: tmpDir, useSqlite: true });
    const dupRes = collector.recordModelCalls([sampleCall], { agDir: tmpDir, useSqlite: true });
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.changed, false);

    // 3. Indexed cascade query returns exact calls for cidHot
    const hotRows = collector.loadLedgerCallsForCascadeSync(tmpDir, cidHot, { readOnly: true });
    assert.equal(hotRows.length, 2);
    assert.deepEqual(hotRows.map(r => r.callId).sort(), ['hot_call_1', 'hot_call_2']);

    // 4. Cold archive moves calls older than 30 days into .cold-archive.sqlite
    const archRes = collector.archiveColdPricingLedger(tmpDir, { retentionDays: 30, nowMs });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.archivedCount, 1);
    assert.equal(archRes.remainingCount, 2);
    assert.equal(fs.existsSync(archRes.coldArchivePath), true);

    const loadedHot = collector.loadPricingLedger(tmpDir, { readOnly: true });
    assert.equal(Object.keys(loadedHot.calls).length, 2);
    assert.equal(loadedHot.calls.old_call_1, undefined);
    assert.equal(loadedHot.calls.hot_call_2.outputTokens, 120);

    // 5. Export back to JSON works cleanly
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
