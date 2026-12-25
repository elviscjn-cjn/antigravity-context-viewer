'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync: NativeDatabaseSync } = require('node:sqlite');

const storage = require('../lib/meter-storage');
const { queryFilteredLedgerRecords } = require('../lib/meter-ledger-export');

function createIsolatedDir(prefix = 'ag-rsi-r33-storage-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSqliteBusyError(message = 'database is locked') {
  const err = new Error(message);
  err.code = 'SQLITE_BUSY';
  err.errcode = 5;
  err.errstr = message;
  return err;
}

function createFaultInjectingDatabaseSync(failuresToInject = 0) {
  let remainingFailures = failuresToInject;
  const stats = {
    openedPaths: [],
    openCount: 0,
    closeCount: 0,
    injectedBusyCount: 0,
    busyTimeoutValues: []
  };

  function FaultDatabaseSync(dbPath, openOptions) {
    stats.openCount += 1;
    stats.openedPaths.push(String(dbPath));
    if (remainingFailures > 0) {
      remainingFailures -= 1;
      stats.injectedBusyCount += 1;
      throw makeSqliteBusyError('SQLITE_BUSY: simulated busy on open');
    }
    const realDb = openOptions !== undefined
      ? new NativeDatabaseSync(dbPath, openOptions)
      : new NativeDatabaseSync(dbPath);
    let closed = false;

    this.exec = (sql) => {
      const m = /PRAGMA\s+busy_timeout\s*=\s*(\d+)/i.exec(String(sql || ''));
      if (m) stats.busyTimeoutValues.push(Number(m[1]));
      return realDb.exec(sql);
    };
    this.prepare = (sql) => realDb.prepare(sql);
    this.close = () => {
      if (!closed) {
        closed = true;
        stats.closeCount += 1;
      }
      return realDb.close();
    };
  }

  return { FaultDatabaseSync, stats };
}

test('R33-05: CACHE_WRITE_TOKEN_ALIAS_KEYS and EXTERNAL_JSON_NUMERIC_USAGE_KEYS cover all cache write aliases and converge provisional-to-final upgrades without alias tearing', () => {
  const requiredWriteAliases = [
    'cacheCreationInputTokens',
    'cacheWriteTokens',
    'cacheCreationTokens',
    'cacheCreation',
    'cacheWrite'
  ];
  assert.equal(Array.isArray(storage.CACHE_WRITE_TOKEN_ALIAS_KEYS), true);
  assert.equal(storage.EXTERNAL_JSON_NUMERIC_USAGE_KEYS instanceof Set, true);
  for (const key of requiredWriteAliases) {
    assert.equal(storage.CACHE_WRITE_TOKEN_ALIAS_KEYS.includes(key), true, `missing alias ${key} in CACHE_WRITE_TOKEN_ALIAS_KEYS`);
    assert.equal(storage.EXTERNAL_JSON_NUMERIC_USAGE_KEYS.has(key), true, `missing alias ${key} in EXTERNAL_JSON_NUMERIC_USAGE_KEYS`);
  }

  const provisionalRecord = {
    callId: 'cw-upgrade-down',
    status: 'provisional',
    provisional: true,
    inputTokens: 1200,
    cacheCreationInputTokens: 640,
    cacheWriteTokens: 640,
    cacheCreationTokens: 640,
    cacheCreation: 640,
    cacheWrite: 640,
    cache_creation_input_tokens: 640,
    cache_creation_tokens: 640,
    outputTokens: 120,
    totalTokens: 1960,
    timestamp: 1700000001000
  };

  const finalSingleAliasDownward = storage.mergeExternalJsonCallRecord(provisionalRecord, {
    callId: 'cw-upgrade-down',
    status: 'final',
    inputTokens: 1200,
    cacheWrite: 280,
    outputTokens: 160,
    totalTokens: 1640,
    timestamp: 1700000005000
  });

  assert.equal(finalSingleAliasDownward.changed, true);
  assert.equal(finalSingleAliasDownward.merged.status, 'final');
  assert.equal(finalSingleAliasDownward.merged.provisional, undefined);
  for (const key of [...requiredWriteAliases, 'cache_creation_input_tokens', 'cache_creation_tokens']) {
    assert.equal(finalSingleAliasDownward.merged[key], 280, `${key} must converge to authoritative final value 280`);
  }

  const finalFlagProvisionalRecord = {
    callId: 'cw-final-flag-provisional',
    status: 'final',
    provisional: true,
    cacheCreationInputTokens: 800,
    cacheWriteTokens: 800
  };
  const settledFromFlagProvisional = storage.mergeExternalJsonCallRecord(finalFlagProvisionalRecord, {
    callId: 'cw-final-flag-provisional',
    status: 'final',
    provisional: false,
    cacheCreationTokens: 350
  });
  assert.equal(settledFromFlagProvisional.changed, true);
  assert.equal(settledFromFlagProvisional.merged.provisional, false);
  assert.equal(settledFromFlagProvisional.merged.cacheCreationInputTokens, 350);
  assert.equal(settledFromFlagProvisional.merged.cacheWriteTokens, 350);
  assert.equal(settledFromFlagProvisional.merged.cacheCreationTokens, 350);

  const finalExplicitZero = storage.mergeExternalJsonCallRecord(provisionalRecord, {
    callId: 'cw-upgrade-down',
    status: 'final',
    inputTokens: 1200,
    cacheCreationTokens: 0,
    outputTokens: 100,
    totalTokens: 1300,
    timestamp: 1700000006000
  });

  assert.equal(finalExplicitZero.changed, true);
  for (const key of requiredWriteAliases) {
    assert.equal(finalExplicitZero.merged[key], 0, `${key} must converge to authoritative explicit zero`);
  }

  const divergentProvisional = {
    callId: 'cw-divergent',
    status: 'provisional',
    cacheCreationInputTokens: 150,
    cacheWrite: 420,
    cacheCreationTokens: 310
  };
  const finalWithoutWriteFields = storage.mergeExternalJsonCallRecord(divergentProvisional, {
    callId: 'cw-divergent',
    status: 'final',
    outputTokens: 80
  });
  assert.equal(finalWithoutWriteFields.changed, true);
  assert.equal(finalWithoutWriteFields.merged.cacheCreationInputTokens, 420);
  assert.equal(finalWithoutWriteFields.merged.cacheWrite, 420);
  assert.equal(finalWithoutWriteFields.merged.cacheCreationTokens, 420);

  const nestedBreakdownRecord = storage.mergeExternalJsonCallRecord(
    {
      callId: 'cw-nested-obj',
      status: 'provisional',
      cacheCreation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 50 },
      cacheWriteTokens: 150
    },
    {
      callId: 'cw-nested-obj',
      status: 'final',
      cacheCreationTokens: 90
    }
  );
  assert.equal(nestedBreakdownRecord.changed, true);
  assert.deepEqual(nestedBreakdownRecord.merged.cacheCreation, {
    ephemeral_5m_input_tokens: 100,
    ephemeral_1h_input_tokens: 50
  });
  assert.equal(nestedBreakdownRecord.merged.cacheWriteTokens, 90);
  assert.equal(nestedBreakdownRecord.merged.cacheCreationTokens, 90);
});

test('R33-05: same-rank merges align cache write aliases to maximum value and prevent stale high provisional aliases from corrupting ledger export', () => {
  const peerA = {
    callId: 'cw-peer',
    status: 'provisional',
    cacheCreationInputTokens: 180,
    cacheWrite: 180,
    timestamp: 1700000010000
  };
  const peerB = {
    callId: 'cw-peer',
    status: 'provisional',
    cacheCreationTokens: 510,
    cacheWriteTokens: 510,
    timestamp: 1700000010000
  };

  const forwardMerge = storage.mergeExternalJsonCallRecord(peerA, peerB);
  assert.equal(forwardMerge.changed, true);
  assert.equal(forwardMerge.merged.cacheCreationInputTokens, 510);
  assert.equal(forwardMerge.merged.cacheWrite, 510);
  assert.equal(forwardMerge.merged.cacheCreationTokens, 510);
  assert.equal(forwardMerge.merged.cacheWriteTokens, 510);

  const reverseMerge = storage.mergeExternalJsonCallRecord(peerB, peerA);
  assert.equal(reverseMerge.changed, true);
  assert.equal(reverseMerge.merged.cacheCreationTokens, 510);
  assert.equal(reverseMerge.merged.cacheWriteTokens, 510);
  assert.equal(reverseMerge.merged.cacheCreationInputTokens, 510);
  assert.equal(reverseMerge.merged.cacheWrite, 510);

  const settledFinal = {
    callId: 'cw-final',
    status: 'final',
    cacheCreationTokens: 320,
    cacheWrite: 320,
    timestamp: 1700000020000
  };
  const zeroRegression = storage.mergeExternalJsonCallRecord(settledFinal, {
    callId: 'cw-final',
    status: 'final',
    cacheCreationTokens: 0,
    cacheWrite: 0,
    timestamp: 1700000030000
  });
  assert.equal(zeroRegression.changed, false);
  assert.equal(zeroRegression.merged.cacheCreationTokens, 320);
  assert.equal(zeroRegression.merged.cacheWrite, 320);

  const staleProvisional = storage.mergeExternalJsonCallRecord(settledFinal, {
    callId: 'cw-final',
    status: 'provisional',
    cacheWriteTokens: 999,
    timestamp: 1700000040000
  });
  assert.equal(staleProvisional.changed, false);
  assert.equal(staleProvisional.merged.cacheCreationTokens, 320);

  const tmpDir = createIsolatedDir('ag-r33-cw-sync-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const t0 = Date.UTC(2026, 11, 20, 10, 0, 0);
    const t1 = t0 + 5000;

    storage.writeMapJsonStreamingSync(ledgerJsonPath, { version: '1.0.0', updatedAt: new Date(t0).toISOString() }, 'calls', {
      call_sync_1: {
        callId: 'call_sync_1',
        cascadeId: 'cas-r33-sync',
        source: 'desktop',
        accountScopeKey: 'alice@example.com',
        model: 'claude-opus-4-6',
        status: 'provisional',
        provisional: true,
        inputTokens: 500,
        cacheTokens: 100,
        cacheCreationInputTokens: 900,
        cacheCreationTokens: 900,
        cacheWrite: 900,
        outputTokens: 40,
        totalTokens: 1540,
        date: '2026-12-20',
        timestamp: t0
      }
    });

    const firstMig = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, { force: true });
    assert.equal(firstMig.ok, true);
    assert.equal(firstMig.migrated, true);

    storage.writeMapJsonStreamingSync(ledgerJsonPath, { version: '1.0.0', updatedAt: new Date(t1).toISOString() }, 'calls', {
      call_sync_1: {
        callId: 'call_sync_1',
        cascadeId: 'cas-r33-sync',
        source: 'desktop',
        accountScopeKey: 'alice@example.com',
        model: 'claude-opus-4-6',
        status: 'final',
        inputTokens: 500,
        cacheReadTokens: 220,
        cacheWrite: 140,
        outputTokens: 90,
        totalTokens: 950,
        date: '2026-12-20',
        timestamp: t1
      }
    });
    const bumpTime1 = new Date(Date.now() + 3000);
    fs.utimesSync(ledgerJsonPath, bumpTime1, bumpTime1);

    const secondMig = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath);
    assert.equal(secondMig.ok, true);
    assert.equal(secondMig.syncedExternalJson, true);
    assert.equal(secondMig.mergedCalls, 1);

    const allData = storage.readSqliteLedgerAllSync(ledgerJsonPath);
    const syncedRec = allData.calls.call_sync_1;
    assert.equal(syncedRec.status, 'final');
    assert.equal(syncedRec.cacheTokens, 220);
    assert.equal(syncedRec.cacheReadTokens, 220);
    assert.equal(syncedRec.cacheCreationInputTokens, 140);
    assert.equal(syncedRec.cacheCreationTokens, 140);
    assert.equal(syncedRec.cacheWrite, 140);

    const exportQuery = queryFilteredLedgerRecords(
      { status: 'all', source: 'all', accountScopeKey: 'all' },
      { ledgerJsonPath }
    );
    assert.equal(exportQuery.ok, true);
    assert.equal(exportQuery.records.length, 1);
    assert.equal(exportQuery.records[0].cacheReadTokens, 220);
    assert.equal(exportQuery.records[0].cacheWriteTokens, 140);

    const bumpTime2 = new Date(Date.now() + 6000);
    fs.utimesSync(ledgerJsonPath, bumpTime2, bumpTime2);
    const thirdMig = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath);
    assert.equal(thirdMig.ok, true);
    assert.equal(thirdMig.syncedExternalJson, true);
    assert.equal(thirdMig.mergedCalls, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R33-06: custom { db } handle and constructor pass through writeSqliteLedgerAllSync, upsertSqliteLedgerCallsSync, and withPricingDatabaseSync without closing handle or touching disk', () => {
  const emptyGuardDir = createIsolatedDir('ag-r33-memdb-guard-');
  const memDb = new NativeDatabaseSync(':memory:');
  try {
    const phantomJsonPath = path.join(emptyGuardDir, 'should_not_exist', 'pricing_ledger_v1.json');

    const writeRes = storage.writeSqliteLedgerAllSync(phantomJsonPath, {
      version: '1.0.0',
      updatedAt: '2026-12-25T00:00:00Z',
      calls: {
        mem_1: {
          callId: 'mem_1',
          cascadeId: 'cas-mem-1',
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-3-pro',
          inputTokens: 100,
          outputTokens: 50,
          totalTokens: 150,
          status: 'final',
          date: '2026-12-25',
          timestamp: Date.UTC(2026, 11, 25, 0, 0, 0)
        }
      }
    }, { db: memDb });

    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.written, 1);
    assert.deepEqual(fs.readdirSync(emptyGuardDir), []);

    const upsertRes = storage.upsertSqliteLedgerCallsSync(null, {
      version: '1.0.0',
      updatedAt: '2026-12-25T00:05:00Z',
      upserts: [
        {
          key: 'mem_2',
          value: {
            callId: 'mem_2',
            cascadeId: 'cas-mem-1',
            stepIndex: 2,
            source: 'cli',
            model: 'claude-opus-4-6',
            inputTokens: 300,
            cacheWriteTokens: 120,
            outputTokens: 80,
            totalTokens: 500,
            status: 'final',
            date: '2026-12-25',
            timestamp: Date.UTC(2026, 11, 25, 0, 5, 0)
          }
        }
      ],
      deletes: ['mem_1']
    }, { db: memDb });

    assert.equal(upsertRes.ok, true);
    assert.equal(upsertRes.upserted, 1);
    assert.equal(upsertRes.deleted, 1);
    assert.deepEqual(fs.readdirSync(emptyGuardDir), []);

    let actionAttempts = 0;
    const writeMetaRes = storage.withPricingDatabaseSync(null, false, (db) => {
      actionAttempts += 1;
      db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)').run('custom_marker', `attempt_${actionAttempts}`);
      if (actionAttempts === 1) {
        throw makeSqliteBusyError('SQLITE_BUSY: transient lock inside action');
      }
      return { ok: true, marker: `attempt_${actionAttempts}` };
    }, { db: memDb, busyRetries: 1, busyRetryBaseDelayMs: 0 });
    assert.deepEqual(writeMetaRes, { ok: true, marker: 'attempt_2' });
    assert.equal(actionAttempts, 2);

    const readVerify = storage.withPricingDatabaseSync(null, true, (db) => {
      const rows = db.prepare('SELECT call_key, source FROM calls ORDER BY call_key').all();
      const markerRow = db.prepare('SELECT value FROM ledger_meta WHERE key = ?').get('custom_marker');
      return { rows, marker: markerRow ? markerRow.value : null };
    }, { db: memDb });

    assert.equal(readVerify.marker, 'attempt_2');
    assert.equal(readVerify.rows.length, 1);
    assert.equal(readVerify.rows[0].call_key, 'mem_2');
    assert.equal(readVerify.rows[0].source, 'cli');

    const memAll = storage.readSqliteLedgerAllSync(null, { db: memDb });
    assert.ok(memAll);
    assert.deepEqual(Object.keys(memAll.calls), ['mem_2']);
    assert.deepEqual(fs.readdirSync(emptyGuardDir), []);

    const ctorViaDbProp = createFaultInjectingDatabaseSync(0);
    assert.equal(storage.resolveSqliteDatabaseSync({ db: ctorViaDbProp.FaultDatabaseSync }), ctorViaDbProp.FaultDatabaseSync);

    const unavailableWrite = storage.writeSqliteLedgerAllSync(phantomJsonPath, { calls: {} }, { db: null });
    assert.equal(unavailableWrite.ok, false);
    assert.equal(unavailableWrite.error, 'sqlite_unavailable');

    const unavailableUpsert = storage.upsertSqliteLedgerCallsSync(phantomJsonPath, { upserts: [] }, { DatabaseSync: null });
    assert.equal(unavailableUpsert.ok, false);
    assert.equal(unavailableUpsert.error, 'sqlite_unavailable');

    const unavailableWithDb = storage.withPricingDatabaseSync(phantomJsonPath, false, () => ({ ok: true }), { db: null });
    assert.equal(unavailableWithDb.ok, false);
    assert.equal(unavailableWithDb.reason, 'sqlite_unavailable');
  } finally {
    try { memDb.close(); } catch { }
    fs.rmSync(emptyGuardDir, { recursive: true, force: true });
  }
});

test('R33-06: { stateDir, busyRetries } and custom DatabaseSync propagate through withSqliteBusyRetrySync in total isolation', () => {
  const rootDir = createIsolatedDir('ag-r33-statedir-retry-');
  const stateDirA = path.join(rootDir, 'state-a');
  const stateDirB = path.join(rootDir, 'state-b');
  const stateDirC = path.join(rootDir, 'state-c');
  const stateDirRel = path.join(rootDir, 'state-rel');
  const untouchedDir = path.join(rootDir, 'untouched');
  fs.mkdirSync(untouchedDir, { recursive: true });

  try {
    const faultWriteOk = createFaultInjectingDatabaseSync(2);
    const writeRes = storage.writeSqliteLedgerAllSync(null, {
      version: '1.0.0',
      updatedAt: '2026-12-25T01:00:00Z',
      calls: {
        s_a1: {
          callId: 's_a1',
          source: 'desktop',
          model: 'gemini-3-pro',
          inputTokens: 200,
          outputTokens: 60,
          totalTokens: 260,
          status: 'final',
          date: '2026-12-25',
          timestamp: Date.UTC(2026, 11, 25, 1, 0, 0)
        }
      }
    }, {
      stateDir: stateDirA,
      DatabaseSync: faultWriteOk.FaultDatabaseSync,
      busyRetries: 2,
      busyTimeoutMs: 2345,
      busyRetryBaseDelayMs: 0
    });

    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.written, 1);
    assert.equal(writeRes.sqlitePath, path.join(stateDirA, 'pricing_ledger_v1.sqlite'));
    assert.equal(fs.existsSync(path.join(stateDirA, 'pricing_ledger_v1.sqlite')), true);
    assert.equal(faultWriteOk.stats.injectedBusyCount, 2);
    assert.equal(faultWriteOk.stats.openCount, 3);
    assert.ok(faultWriteOk.stats.busyTimeoutValues.includes(2345));

    const relWriteRes = storage.writeSqliteLedgerAllSync('custom_named.json', {
      version: '1.0.0',
      calls: { r1: { callId: 'r1', inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
    }, { stateDir: stateDirRel });
    assert.equal(relWriteRes.ok, true);
    assert.equal(relWriteRes.sqlitePath, path.join(stateDirRel, 'custom_named.sqlite'));
    assert.equal(fs.existsSync(path.join(stateDirRel, 'custom_named.sqlite')), true);
    assert.equal(fs.existsSync(path.join(process.cwd(), 'custom_named.sqlite')), false);

    const faultWriteExhausted = createFaultInjectingDatabaseSync(2);
    const writeFailRes = storage.writeSqliteLedgerAllSync(null, {
      calls: {}
    }, {
      stateDir: stateDirA,
      DatabaseSync: faultWriteExhausted.FaultDatabaseSync,
      busyRetries: 1,
      busyRetryBaseDelayMs: 0
    });
    assert.equal(writeFailRes.ok, false);
    assert.equal(writeFailRes.code, 'SQLITE_BUSY');
    assert.equal(faultWriteExhausted.stats.openCount, 2);

    const faultUpsertOk = createFaultInjectingDatabaseSync(2);
    const upsertRes = storage.upsertSqliteLedgerCallsSync(null, {
      version: '1.0.0',
      updatedAt: '2026-12-25T02:00:00Z',
      upserts: [
        {
          key: 's_b1',
          value: {
            callId: 's_b1',
            source: 'cli',
            model: 'gemini-3-pro',
            inputTokens: 400,
            outputTokens: 100,
            totalTokens: 500,
            status: 'final',
            date: '2026-12-25',
            timestamp: Date.UTC(2026, 11, 25, 2, 0, 0)
          }
        }
      ]
    }, {
      stateDir: stateDirB,
      DatabaseSync: faultUpsertOk.FaultDatabaseSync,
      busyRetries: 2,
      busyTimeoutMs: 3456,
      busyRetryBaseDelayMs: 0
    });

    assert.equal(upsertRes.ok, true);
    assert.equal(upsertRes.upserted, 1);
    assert.equal(upsertRes.sqlitePath, path.join(stateDirB, 'pricing_ledger_v1.sqlite'));
    assert.equal(faultUpsertOk.stats.injectedBusyCount, 2);
    assert.equal(faultUpsertOk.stats.openCount, 3);
    assert.ok(faultUpsertOk.stats.busyTimeoutValues.includes(3456));

    const faultUpsertZeroRetry = createFaultInjectingDatabaseSync(1);
    const upsertZeroFail = storage.upsertSqliteLedgerCallsSync(null, {
      upserts: []
    }, {
      stateDir: stateDirB,
      DatabaseSync: faultUpsertZeroRetry.FaultDatabaseSync,
      busyRetries: 0,
      busyRetryBaseDelayMs: 0
    });
    assert.equal(upsertZeroFail.ok, false);
    assert.equal(upsertZeroFail.code, 'SQLITE_BUSY');
    assert.equal(faultUpsertZeroRetry.stats.openCount, 1);

    const faultWithDbWrite = createFaultInjectingDatabaseSync(2);
    const withDbWriteRes = storage.withPricingDatabaseSync(null, false, (db) => {
      db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)').run('state_c_flag', 'active');
      return { ok: true, count: 1 };
    }, {
      stateDir: stateDirC,
      DatabaseSync: faultWithDbWrite.FaultDatabaseSync,
      busyRetries: 2,
      busyTimeoutMs: 4567,
      busyRetryBaseDelayMs: 0
    });
    assert.deepEqual(withDbWriteRes, { ok: true, count: 1 });
    assert.equal(fs.existsSync(path.join(stateDirC, 'pricing_ledger_v1.sqlite')), true);
    assert.equal(faultWithDbWrite.stats.injectedBusyCount, 2);
    assert.ok(faultWithDbWrite.stats.busyTimeoutValues.includes(4567));

    const faultWithDbRead = createFaultInjectingDatabaseSync(2);
    const withDbReadRes = storage.withPricingDatabaseSync(null, true, (db) => {
      const row = db.prepare('SELECT value FROM ledger_meta WHERE key = ?').get('state_c_flag');
      return row ? row.value : null;
    }, {
      stateDir: stateDirC,
      DatabaseSync: faultWithDbRead.FaultDatabaseSync,
      busyRetries: 2,
      busyTimeoutMs: 1890,
      busyRetryBaseDelayMs: 0
    });
    assert.equal(withDbReadRes, 'active');
    assert.equal(faultWithDbRead.stats.injectedBusyCount, 2);
    assert.equal(faultWithDbRead.stats.openCount, 3);
    assert.ok(faultWithDbRead.stats.busyTimeoutValues.includes(1890));

    const stateCData = storage.readSqliteLedgerAllSync(null, { stateDir: stateDirB });
    assert.ok(stateCData);
    assert.deepEqual(Object.keys(stateCData.calls), ['s_b1']);

    assert.deepEqual(fs.readdirSync(untouchedDir), []);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
