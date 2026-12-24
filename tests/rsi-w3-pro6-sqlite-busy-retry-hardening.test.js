'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');

const storage = require('../lib/meter-storage');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-rsi-w3-pro6-${prefix}-`));
}

function makeBusyError(kind = 'busy') {
  if (kind === 'locked') {
    const err = new Error('database table is locked');
    err.code = 'SQLITE_LOCKED';
    err.errcode = 6;
    return err;
  }
  if (kind === 'snapshot') {
    const err = new Error('database is locked');
    err.code = 'ERR_SQLITE_ERROR';
    err.errcode = 517;
    return err;
  }
  const err = new Error('database is locked');
  err.code = 'ERR_SQLITE_ERROR';
  err.errcode = 5;
  err.errstr = 'database is locked';
  return err;
}

function seedHotAndColdLedger(dir) {
  const ledgerJsonPath = path.join(dir, 'pricing_ledger_v1.json');
  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const oldMs = nowMs - 45 * 86400000;
  const scope = 'acct_sqlite_busy_001';
  const calls = {
    hot_1: {
      callId: 'hot_1',
      responseId: 'hot_1',
      cascadeId: '11111111-1111-4111-8111-111111111111',
      stepIndex: 1,
      source: 'cli',
      accountScopeKey: scope,
      isPriced: false,
      inputTokens: 110,
      outputTokens: 30,
      date: '2026-12-20',
      timestamp: nowMs - 3000
    },
    hot_2: {
      callId: 'hot_2',
      responseId: 'hot_2',
      cascadeId: '11111111-1111-4111-8111-111111111111',
      stepIndex: 2,
      source: 'desktop',
      accountScopeKey: scope,
      isPriced: true,
      inputTokens: 210,
      outputTokens: 40,
      date: '2026-12-20',
      timestamp: nowMs - 2000
    },
    hot_3: {
      callId: 'hot_3',
      responseId: 'hot_3',
      cascadeId: '11111111-1111-4111-8111-111111111111',
      stepIndex: 3,
      source: 'cli',
      accountScopeKey: scope,
      isPriced: false,
      inputTokens: 310,
      outputTokens: 50,
      date: '2026-12-20',
      timestamp: nowMs - 1000
    },
    cold_1: {
      callId: 'cold_1',
      responseId: 'cold_1',
      cascadeId: '22222222-2222-4222-8222-222222222222',
      stepIndex: 1,
      source: 'cli',
      accountScopeKey: scope,
      isPriced: true,
      inputTokens: 410,
      outputTokens: 60,
      date: '2026-11-05',
      timestamp: oldMs - 2000
    },
    cold_2: {
      callId: 'cold_2',
      responseId: 'cold_2',
      cascadeId: '22222222-2222-4222-8222-222222222222',
      stepIndex: 2,
      source: 'desktop',
      accountScopeKey: scope,
      isPriced: true,
      inputTokens: 510,
      outputTokens: 70,
      date: '2026-11-05',
      timestamp: oldMs - 1000
    }
  };
  const writeRes = storage.writeSqliteLedgerAllSync(ledgerJsonPath, {
    version: '1.0.0',
    updatedAt: '2026-12-20T12:00:00Z',
    calls
  });
  assert.equal(writeRes.ok, true);

  const archRes = storage.archiveOldSqliteLedgerCallsSync(ledgerJsonPath, {
    retentionDays: 30,
    nowMs
  });
  assert.equal(archRes.ok, true);
  assert.equal(archRes.archivedCount, 2);
  assert.equal(archRes.remainingCount, 3);

  const hotPath = storage.getPricingLedgerSqlitePath(ledgerJsonPath);
  const coldPath = storage.getPricingLedgerColdArchivePath(ledgerJsonPath);
  const coldDb = new DatabaseSync(coldPath);
  try {
    const dupCols = storage.extractSqliteCallRowColumns('hot_1', {
      ...calls.hot_1,
      inputTokens: 999
    });
    coldDb.prepare(
      'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(...dupCols);
  } finally {
    coldDb.close();
  }

  return { ledgerJsonPath, hotPath, coldPath, scope, nowMs, oldMs };
}

function createFaultInjectingDatabaseSync(config = {}) {
  const stats = {
    openCount: 0,
    readOnlyOpenCount: 0,
    readWriteOpenCount: 0,
    closeCount: 0,
    beginCount: 0,
    commitCount: 0,
    rollbackCount: 0,
    queryOnlyPragmaCount: 0,
    iteratorReturnCount: 0,
    injectedErrors: 0
  };
  let metaQueryAttempts = 0;
  let iterateAttemptsByPath = new Map();

  function FaultInjectingDatabaseSync(dbPath, options) {
    const isReadOnly = Boolean(options && options.readOnly);
    stats.openCount += 1;
    if (isReadOnly) stats.readOnlyOpenCount += 1;
    else stats.readWriteOpenCount += 1;

    const realDb = new DatabaseSync(dbPath, options);
    let closed = false;

    this.exec = (sql) => {
      const normalized = String(sql || '').trim().toUpperCase();
      if (normalized.includes('PRAGMA QUERY_ONLY = ON')) stats.queryOnlyPragmaCount += 1;
      if (normalized.startsWith('BEGIN')) stats.beginCount += 1;
      if (normalized === 'COMMIT') stats.commitCount += 1;
      if (normalized === 'ROLLBACK') stats.rollbackCount += 1;
      return realDb.exec(sql);
    };

    this.prepare = (sql) => {
      const realStmt = realDb.prepare(sql);
      const isMetaQuery = /FROM\s+ledger_meta/i.test(String(sql || ''));
      const isCallsQuery = /FROM\s+calls/i.test(String(sql || ''));
      return {
        all: (...args) => {
          if (isMetaQuery && config.failMetaBusyCount > 0) {
            metaQueryAttempts += 1;
            if (metaQueryAttempts <= config.failMetaBusyCount) {
              stats.injectedErrors += 1;
              throw makeBusyError(metaQueryAttempts % 2 === 0 ? 'locked' : 'busy');
            }
          }
          return realStmt.all(...args);
        },
        get: (...args) => realStmt.get(...args),
        run: (...args) => realStmt.run(...args),
        iterate: (...args) => {
          const realIter = realStmt.iterate(...args);
          if (!isCallsQuery) return realIter;
          const matchesPath = !config.targetDbPath || path.resolve(dbPath) === path.resolve(config.targetDbPath);
          if (!matchesPath) return realIter;
          const attemptNo = (iterateAttemptsByPath.get(dbPath) || 0) + 1;
          iterateAttemptsByPath.set(dbPath, attemptNo);
          let yielded = 0;
          const wrapped = {
            next: () => {
              if (config.failFirstStepAttempts > 0 && attemptNo <= config.failFirstStepAttempts && yielded === 0) {
                stats.injectedErrors += 1;
                throw makeBusyError(attemptNo % 2 === 0 ? 'locked' : 'busy');
              }
              if (
                config.failMidStreamAttempt === attemptNo
                && Number.isInteger(config.failAfterRows)
                && yielded === config.failAfterRows
              ) {
                stats.injectedErrors += 1;
                throw makeBusyError('snapshot');
              }
              const step = realIter.next();
              if (!step.done) yielded += 1;
              return step;
            },
            return: (val) => {
              stats.iteratorReturnCount += 1;
              return typeof realIter.return === 'function'
                ? realIter.return(val)
                : { done: true, value: val };
            },
            [Symbol.iterator]() {
              return this;
            }
          };
          return wrapped;
        }
      };
    };

    this.close = () => {
      if (!closed) {
        closed = true;
        stats.closeCount += 1;
      }
      return realDb.close();
    };
  }

  return { FaultInjectingDatabaseSync, stats };
}

function holdExclusiveLockInWorker(dbPath, holdMs) {
  const signal = new Int32Array(new SharedArrayBuffer(8));
  const workerCode = `
    const { workerData } = require('node:worker_threads');
    const { DatabaseSync } = require('node:sqlite');
    const signal = new Int32Array(workerData.sab);
    const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
    const db = new DatabaseSync(workerData.dbPath);
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
      db.exec('PRAGMA locking_mode = EXCLUSIVE;');
      db.exec('BEGIN EXCLUSIVE;');
      db.exec("UPDATE ledger_meta SET value = value WHERE key = 'schema_version';");
      Atomics.store(signal, 0, 1);
      Atomics.notify(signal, 0, 1);
      Atomics.wait(sleepBuf, 0, 0, workerData.holdMs);
      db.exec('COMMIT;');
      db.exec('PRAGMA locking_mode = NORMAL;');
    } finally {
      try { db.close(); } catch { }
      Atomics.store(signal, 1, 1);
      Atomics.notify(signal, 1, 1);
    }
  `;
  const worker = new Worker(workerCode, {
    eval: true,
    workerData: { dbPath, holdMs, sab: signal.buffer }
  });
  const waitRes = Atomics.wait(signal, 0, 0, 5000);
  assert.notEqual(waitRes, 'timed-out', 'worker failed to acquire exclusive SQLite lock');
  return {
    waitUntilDone: async () => {
      await new Promise((resolve, reject) => {
        worker.once('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`lock worker exited with code ${code}`));
        });
        worker.once('error', reject);
      });
    }
  };
}

test('ensureSqliteLedgerMigratedSync 只读预检遇到瞬时 SQLITE_BUSY/LOCKED 自动退避重试且不抢写锁', () => {
  const dir = makeTempDir('migrate-precheck');
  try {
    const { ledgerJsonPath } = seedHotAndColdLedger(dir);

    const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({
      failMetaBusyCount: 2
    });
    const roRes = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, {
      readOnly: true,
      DatabaseSync: FaultInjectingDatabaseSync,
      busyTimeoutMs: 10,
      busyRetryBaseDelayMs: 5,
      maxBusyAttempts: 5
    });
    assert.equal(roRes.ok, true);
    assert.equal(roRes.alreadyReady, true);
    assert.equal(stats.injectedErrors, 2);
    assert.equal(stats.readOnlyOpenCount, 3);
    assert.equal(stats.readWriteOpenCount, 0);
    assert.equal(stats.closeCount, stats.openCount);
    assert.equal(stats.commitCount + stats.rollbackCount, stats.beginCount);
    assert.equal(stats.queryOnlyPragmaCount, 3);

    const { FaultInjectingDatabaseSync: rwFaultDb, stats: rwStats } = createFaultInjectingDatabaseSync({
      failMetaBusyCount: 2
    });
    const rwRes = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, {
      DatabaseSync: rwFaultDb,
      busyTimeoutMs: 10,
      busyRetryBaseDelayMs: 5,
      maxBusyAttempts: 5
    });
    assert.equal(rwRes.ok, true);
    assert.equal(rwRes.alreadyReady, true);
    assert.equal(rwStats.readOnlyOpenCount, 3);
    assert.equal(rwStats.readWriteOpenCount, 0);

    const { FaultInjectingDatabaseSync: exhaustedDb, stats: exhaustedStats } = createFaultInjectingDatabaseSync({
      failMetaBusyCount: 10
    });
    const exhaustedRes = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, {
      DatabaseSync: exhaustedDb,
      busyTimeoutMs: 10,
      busyRetryBaseDelayMs: 2,
      maxBusyAttempts: 3
    });
    assert.equal(exhaustedRes.ok, false);
    assert.equal(exhaustedRes.reason, 'sqlite_busy');
    assert.equal(exhaustedStats.readOnlyOpenCount, 3);
    assert.equal(exhaustedStats.readWriteOpenCount, 0);
    assert.equal(exhaustedStats.closeCount, exhaustedStats.openCount);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readSqliteLedgerAllSync 与 readSqliteColdArchiveAllSync 在首步及中途 SQLITE_BUSY 下自动重试不丢整本账本', () => {
  const dir = makeTempDir('read-all');
  try {
    const { ledgerJsonPath, hotPath, coldPath } = seedHotAndColdLedger(dir);

    const { FaultInjectingDatabaseSync: hotFirstStepDb, stats: hotStats } = createFaultInjectingDatabaseSync({
      targetDbPath: hotPath,
      failFirstStepAttempts: 2
    });
    const hotData = storage.readSqliteLedgerAllSync(ledgerJsonPath, {
      DatabaseSync: hotFirstStepDb,
      busyTimeoutMs: 10,
      busyRetryBaseDelayMs: 5,
      maxBusyAttempts: 5
    });
    assert.ok(hotData);
    assert.deepEqual(Object.keys(hotData.calls).sort(), ['hot_1', 'hot_2', 'hot_3']);
    assert.equal(hotStats.injectedErrors, 2);
    assert.equal(hotStats.openCount, 3);
    assert.equal(hotStats.closeCount, 3);
    assert.equal(hotStats.rollbackCount, 2);
    assert.equal(hotStats.commitCount, 1);

    const { FaultInjectingDatabaseSync: coldMidDb, stats: coldStats } = createFaultInjectingDatabaseSync({
      targetDbPath: coldPath,
      failMidStreamAttempt: 1,
      failAfterRows: 1
    });
    const coldData = storage.readSqliteColdArchiveAllSync(ledgerJsonPath, {
      DatabaseSync: coldMidDb,
      busyTimeoutMs: 10,
      busyRetryBaseDelayMs: 5,
      maxBusyAttempts: 5
    });
    assert.ok(coldData);
    assert.deepEqual(Object.keys(coldData.calls).sort(), ['cold_1', 'cold_2', 'hot_1']);
    assert.equal(coldStats.injectedErrors, 1);
    assert.equal(coldStats.iteratorReturnCount, 1);
    assert.equal(coldStats.closeCount, coldStats.openCount);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('4 个 forEachSqliteLedger* 流式函数在首步与中途 SQLITE_BUSY 重试时绝不重复发射也绝不漏发', () => {
  const dir = makeTempDir('foreach-idempotent');
  try {
    const { ledgerJsonPath, hotPath, scope, nowMs } = seedHotAndColdLedger(dir);

    {
      const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({
        targetDbPath: hotPath,
        failFirstStepAttempts: 1,
        failMidStreamAttempt: 2,
        failAfterRows: 2
      });
      const seen = [];
      const res = storage.forEachSqliteLedgerCallSync(
        ledgerJsonPath,
        (call, key, tier) => {
          seen.push({ key, tier, inputTokens: call.inputTokens });
        },
        {
          includeHot: true,
          includeColdArchive: true,
          requireHot: true,
          DatabaseSync: FaultInjectingDatabaseSync,
          busyTimeoutMs: 10,
          busyRetryBaseDelayMs: 5,
          maxBusyAttempts: 5
        }
      );
      assert.equal(res.ok, true);
      assert.equal(res.hotOk, true);
      assert.equal(res.coldOk, true);
      assert.equal(res.scanned, 5);
      assert.deepEqual(seen.map(x => x.key).sort(), ['cold_1', 'cold_2', 'hot_1', 'hot_2', 'hot_3']);
      const hot1Entry = seen.find(x => x.key === 'hot_1');
      assert.equal(hot1Entry.tier, 'hot');
      assert.equal(hot1Entry.inputTokens, 110);
      assert.equal(stats.injectedErrors, 2);
      assert.equal(stats.iteratorReturnCount, 2);
      assert.equal(stats.closeCount, stats.openCount);
    }

    {
      const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({
        targetDbPath: hotPath,
        failFirstStepAttempts: 1,
        failMidStreamAttempt: 2,
        failAfterRows: 1
      });
      const unpricedKeys = [];
      const res = storage.forEachSqliteLedgerHotCallsSync(
        ledgerJsonPath,
        {
          unpricedOnly: true,
          DatabaseSync: FaultInjectingDatabaseSync,
          busyTimeoutMs: 10,
          busyRetryBaseDelayMs: 5,
          maxBusyAttempts: 5
        },
        (_call, key) => {
          unpricedKeys.push(key);
        }
      );
      assert.equal(res.ok, true);
      assert.equal(res.scanned, 2);
      assert.equal(res.version, '1.0.0');
      assert.deepEqual(unpricedKeys.sort(), ['hot_1', 'hot_3']);
      assert.equal(stats.injectedErrors, 2);
      assert.equal(stats.closeCount, stats.openCount);
    }

    {
      const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({
        targetDbPath: hotPath,
        failFirstStepAttempts: 1,
        failMidStreamAttempt: 2,
        failAfterRows: 2
      });
      const windowKeys = [];
      const res = storage.forEachSqliteLedgerCallsInWindowSync(
        ledgerJsonPath,
        {
          accountScopeKey: scope,
          startMs: nowMs - 10000,
          endMs: nowMs + 10000,
          includeHot: true,
          includeColdArchive: true,
          requireHot: true,
          DatabaseSync: FaultInjectingDatabaseSync,
          busyTimeoutMs: 10,
          busyRetryBaseDelayMs: 5,
          maxBusyAttempts: 5
        },
        (_call, key) => {
          windowKeys.push(key);
        }
      );
      assert.equal(res.ok, true);
      assert.equal(res.hotOk, true);
      assert.equal(res.scanned, 3);
      assert.deepEqual(windowKeys.sort(), ['hot_1', 'hot_2', 'hot_3']);
      assert.equal(stats.injectedErrors, 2);
      assert.equal(stats.closeCount, stats.openCount);
    }

    {
      const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({
        targetDbPath: hotPath,
        failFirstStepAttempts: 1,
        failMidStreamAttempt: 2,
        failAfterRows: 1
      });
      const cliKeys = [];
      const res = storage.forEachSqliteLedgerCallsBySourceSync(
        ledgerJsonPath,
        'cli',
        (_call, key) => {
          cliKeys.push(key);
        },
        {
          includeHot: true,
          includeColdArchive: true,
          requireHot: true,
          DatabaseSync: FaultInjectingDatabaseSync,
          busyTimeoutMs: 10,
          busyRetryBaseDelayMs: 5,
          maxBusyAttempts: 5
        }
      );
      assert.equal(res.ok, true);
      assert.equal(res.hotOk, true);
      assert.equal(res.coldOk, true);
      assert.equal(res.scanned, 3);
      assert.deepEqual(cliKeys.sort(), ['cold_1', 'hot_1', 'hot_3']);
      assert.equal(stats.injectedErrors, 2);
      assert.equal(stats.closeCount, stats.openCount);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('用户 onCall 回调自身抛错（即使包含 database is locked 文案）不会触发无意义重试并能安全释放事务与连接', () => {
  const dir = makeTempDir('callback-err');
  try {
    const { ledgerJsonPath } = seedHotAndColdLedger(dir);
    const { FaultInjectingDatabaseSync, stats } = createFaultInjectingDatabaseSync({});
    let invocations = 0;
    const res = storage.forEachSqliteLedgerHotCallsSync(
      ledgerJsonPath,
      {
        DatabaseSync: FaultInjectingDatabaseSync,
        busyTimeoutMs: 10,
        busyRetryBaseDelayMs: 5,
        maxBusyAttempts: 5
      },
      () => {
        invocations += 1;
        throw new Error('user callback failed: database is locked');
      }
    );
    assert.equal(res.ok, false);
    assert.equal(invocations, 1);
    assert.equal(stats.openCount, 1);
    assert.equal(stats.closeCount, 1);
    assert.equal(stats.rollbackCount, 1);
    assert.equal(stats.iteratorReturnCount, 1);
    assert.match(res.error, /user callback failed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('真实 node:sqlite + worker_threads 跨线程排他写锁并发下所有只读与 4 个流式接口自动退避重试成功', async () => {
  const dir = makeTempDir('real-worker-busy');
  try {
    const { ledgerJsonPath, hotPath, scope, nowMs } = seedHotAndColdLedger(dir);

    const runUnderRealLock = async (fn) => {
      const observer = createFaultInjectingDatabaseSync({});
      const lock = holdExclusiveLockInWorker(hotPath, 80);
      try {
        const result = fn({
          DatabaseSync: observer.FaultInjectingDatabaseSync,
          busyTimeoutMs: 5,
          busyRetryBaseDelayMs: 25,
          maxBusyAttempts: 6
        });
        assert.ok(observer.stats.openCount >= 2, `expected real SQLITE_BUSY retry, got openCount=${observer.stats.openCount}`);
        assert.ok(observer.stats.rollbackCount >= 1, `expected rollback on real SQLITE_BUSY, got rollbackCount=${observer.stats.rollbackCount}`);
        assert.ok(observer.stats.commitCount >= 1, `expected commit after retry, got commitCount=${observer.stats.commitCount}`);
        assert.equal(observer.stats.closeCount, observer.stats.openCount);
        return result;
      } finally {
        await lock.waitUntilDone();
      }
    };

    const migRes = await runUnderRealLock((retryOpts) =>
      storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, { readOnly: true, ...retryOpts })
    );
    assert.equal(migRes.ok, true);
    assert.equal(migRes.alreadyReady, true);

    const allData = await runUnderRealLock((retryOpts) =>
      storage.readSqliteLedgerAllSync(ledgerJsonPath, retryOpts)
    );
    assert.ok(allData);
    assert.deepEqual(Object.keys(allData.calls).sort(), ['hot_1', 'hot_2', 'hot_3']);

    const allStreamKeys = [];
    const allStreamRes = await runUnderRealLock((retryOpts) =>
      storage.forEachSqliteLedgerCallSync(
        ledgerJsonPath,
        (_call, key) => allStreamKeys.push(key),
        { includeHot: true, includeColdArchive: true, requireHot: true, ...retryOpts }
      )
    );
    assert.equal(allStreamRes.ok, true);
    assert.equal(allStreamRes.scanned, 5);
    assert.deepEqual(allStreamKeys.sort(), ['cold_1', 'cold_2', 'hot_1', 'hot_2', 'hot_3']);

    const hotKeys = [];
    const hotStreamRes = await runUnderRealLock((retryOpts) =>
      storage.forEachSqliteLedgerHotCallsSync(
        ledgerJsonPath,
        retryOpts,
        (_call, key) => hotKeys.push(key)
      )
    );
    assert.equal(hotStreamRes.ok, true);
    assert.equal(hotStreamRes.scanned, 3);
    assert.deepEqual(hotKeys.sort(), ['hot_1', 'hot_2', 'hot_3']);

    const winKeys = [];
    const winRes = await runUnderRealLock((retryOpts) =>
      storage.forEachSqliteLedgerCallsInWindowSync(
        ledgerJsonPath,
        {
          accountScopeKey: scope,
          startMs: nowMs - 10000,
          endMs: nowMs + 10000,
          requireHot: true,
          ...retryOpts
        },
        (_call, key) => winKeys.push(key)
      )
    );
    assert.equal(winRes.ok, true);
    assert.equal(winRes.scanned, 3);
    assert.deepEqual(winKeys.sort(), ['hot_1', 'hot_2', 'hot_3']);

    const srcKeys = [];
    const srcRes = await runUnderRealLock((retryOpts) =>
      storage.forEachSqliteLedgerCallsBySourceSync(
        ledgerJsonPath,
        'cli',
        (_call, key) => srcKeys.push(key),
        { includeHot: true, includeColdArchive: true, requireHot: true, ...retryOpts }
      )
    );
    assert.equal(srcRes.ok, true);
    assert.equal(srcRes.scanned, 3);
    assert.deepEqual(srcKeys.sort(), ['cold_1', 'hot_1', 'hot_3']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
