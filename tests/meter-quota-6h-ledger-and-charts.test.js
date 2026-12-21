'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ledger = require('../lib/meter-quota-ledger');

const at = (hour, minute = 0, day = 19) => Date.UTC(2026, 11, day, hour, minute);
const today = '2026-12-19';
const tomorrow = '2026-12-20';

test('local slots are calendar boundaries, including midnight and fractional-hour zones', () => {
  assert.deepEqual(ledger.resolveLocalDayAndSlot(at(0, 14), 345), {
    dayYmd: today, slotIdx: 0, slotStartMs: at(-6, 15), slotEndMs: at(0, 15)
  });
  assert.equal(ledger.resolveLocalDayAndSlot(at(0, 15), 345).slotIdx, 1);
  assert.equal(ledger.resolveLocalDayAndSlot(at(0, 0), -120).dayYmd, '2026-12-18');
  assert.deepEqual(ledger.resolveLocalDayAndSlot(at(23, 59), 0), {
    dayYmd: today, slotIdx: 3, slotStartMs: at(18), slotEndMs: at(24)
  });
  assert.equal(ledger.resolveLocalDayAndSlot(at(24), 0).dayYmd, tomorrow);
});

const source = 'host_quota_summary';
const pool = 'shared_gemini_main';
const thirdParty = 'shared_3p_pool';
const account = 'acct_0123456789abcdef';
const other = 'acct_0123456789abcdea';
const sample = (hour, frac, reset = at(48), extra = {}) => ({
  source, sampledAtMs: at(hour), remainingFraction: frac, resetAtMs: reset, precisionDecimals: 2,
  accountScopeKey: account, poolKey: pool, windowKey: 'weekly', ...extra
});
function step(prevCursor, nextSample, callWeightsBySlot) {
  return ledger.computeSnapshotTransition({ prevCursor, nextSample, callWeightsBySlot, tzOffsetMinutes: 0 });
}

test('only fresh ordered server fractions from one account, pool and window can move the cursor', () => {
  const init = step(null, sample(0, 1));
  assert.equal(init.slotDeltas.length, 0);
  const first = step(init.nextCursor, sample(1, .95));
  const second = step(first.nextCursor, sample(2, .915));
  assert.equal(first.slotDeltas[0].deltaPp + second.slotDeltas[0].deltaPp, 8.5);
  assert.equal(second.slotDeltas[0].estimated, false);
  for (const bad of [
    { source: 'host_user_status' }, { isFresh: false }, { accountScopeKey: other }, { poolKey: thirdParty },
    { windowKey: '5h' }, { remainingFraction: NaN }, { remainingFraction: null }, { remainingFraction: 1.01 },
    { sampledAtMs: at(1) }, { sampledAtMs: at(2) }
  ]) {
    const res = step(second.nextCursor, sample(3, .8, null, bad));
    assert.equal(res.boundaryRecord, null);
    assert.deepEqual(res.nextCursor, second.nextCursor);
    assert.deepEqual(res.slotDeltas, []);
  }
});

test('cross-midnight sleep conserves consumption, applies interval weights and flags only estimated changes', () => {
  const prev = step(null, sample(23, .8)).nextCursor;
  const diff = frac => sample(33, frac);
  assert.deepEqual(step(prev, diff(.8)).slotDeltas, []);
  assert.deepEqual(step(prev, diff(.8 - 1e-11)).slotDeltas, []);
  assert.deepEqual(step(prev, diff(.7)).slotDeltas, [
    { dayYmd: tomorrow, slotIdx: 1, deltaPp: 10, estimated: true, resetCrossed: false }
  ]);
  const divided = step(prev, diff(.658), [
    { dayYmd: today, slotIdx: 3, weight: 3 }, { dayYmd: tomorrow, slotIdx: 1, weight: 1 },
    { dayYmd: today, slotIdx: 0, weight: 5 }, { dayYmd: tomorrow, slotIdx: 0, weight: -99 }
  ]);
  assert.deepEqual(divided.slotDeltas.map(x => [x.dayYmd, x.slotIdx, x.deltaPp, x.estimated]), [
    [today, 3, 10.65, true], [tomorrow, 1, 3.55, true]
  ]);
});

test('a reset retains consumption before it and starts a new cycle without negative corrections', () => {
  let prev = null;
  const deltas = [];
  for (const item of [sample(12, .12, at(15)), sample(14, .05, at(15)), sample(15, 1), sample(18, .92)]) {
    const res = step(prev, item);
    prev = res.nextCursor;
    deltas.push(...res.slotDeltas);
  }
  assert.equal(deltas.reduce((n, d) => n + d.deltaPp, 0), 15);
  assert.equal(deltas.filter(d => d.resetCrossed).length, 1);
  assert.ok(deltas.every(d => d.deltaPp >= 0));
  const before = step(null, sample(9, .3, at(11))).nextCursor;
  const after = step(before, sample(13, .98, at(35))).slotDeltas[0];
  assert.deepEqual([after.deltaPp, after.resetCrossed, after.estimated], [2, true, true]);
  assert.equal(step(before, sample(10, .25, at(11, 1))).slotDeltas[0].deltaPp, 5);
  assert.equal(step(before, sample(10, .25, at(11, 2))).slotDeltas[0].deltaPp, 75);
  // Same resetAtMs before expiry is a same-cycle rebound/recovery, never a cycle reset.
  assert.deepEqual(step(before, sample(10, .4, at(11))).slotDeltas, []);
  assert.equal(step(before, sample(10, .4, at(35))).slotDeltas[0].deltaPp, 60);
  assert.equal(step(before, sample(11, .2, null)).slotDeltas[0].deltaPp, 80);
});

const storage = require('../lib/meter-storage');
const { DatabaseSync } = require('node:sqlite');
function localState() {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-quota-period-'));
  return { stateDir, tzOffsetMinutes: 0, ledgerJsonPath: path.join(stateDir, 'pricing_ledger_v1.json') };
}
function readDb(opts, fn, writable = false) {
  const db = new DatabaseSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath), { readOnly: !writable });
  try { return fn(db); } finally { db.close(); }
}
function snap(hour, fraction, edits = {}) {
  return {
    isFresh: true, source, accountScopeKey: account, fetchedAtMs: at(hour),
    pools: { [pool]: { source, buckets: { weekly: {
      remainingFraction: fraction, resetAtMs: at(60), source, precisionDecimals: 2
    } } } }, ...edits
  };
}
function summary(opts, edits = {}) {
  return ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: account, startDayYmd: today, endDayYmd: tomorrow, ...edits });
}

test('idempotent WAL upgrade preserves existing calls and records a 14.2pp account drop once across task concurrency', () => {
  const opts = localState();
  readDb(opts, db => {
    db.exec(`CREATE TABLE calls(call_key TEXT PRIMARY KEY, payload TEXT NOT NULL,
      account_scope_key TEXT, date TEXT, timestamp INTEGER, cascade_id_lower TEXT,
      model_exact_id TEXT, response_id TEXT, step_index INTEGER, source TEXT);
      INSERT INTO calls(call_key, payload) VALUES ('preserved', '{}');
      CREATE TABLE ledger_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO ledger_meta VALUES('schema_version','1');`);
  }, true);
  const ingest = s => ledger.ingestHostQuotaSnapshotToLedger(s, opts);
  assert.equal(ingest(snap(1, 1)).ok, true);
  assert.equal(ingest(snap(2, .858, { isApportionable: false, status: 'concurrent_ambiguous' })).accepted, 1);
  assert.equal(ingest(snap(2, .858)).accepted, 0);
  assert.equal(ingest(snap(1, .12)).accepted, 0);
  const day = summary(opts).byPool[pool].dailyMap[today];
  assert.deepEqual([day.totalPp, day.estimated, day.resetCrossed, day.precisionDecimals], [14.2, false, false, 2]);
  assert.deepEqual(day.slots.map(s => [s.pp, s.samples]), [[14.2, 2], [0, 0], [0, 0], [0, 0]]);
  readDb(opts, db => {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    for (const [table, count] of Object.entries({
      calls: 1, quota_boundary_snapshots: 2, quota_ledger_cursors: 1, quota_slot_ledger: 1
    })) assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, count, table);
    assert.equal(db.prepare('SELECT payload FROM calls').get().payload, '{}');
  });
});

test('cross-slot estimates use only this account and pool in (previous, next], with a separate local subagent share', () => {
  const opts = localState();
  const insert = (key, h, n, edits = {}) => ({
    key, value: { accountScopeKey: account, timestamp: at(h), model: 'gemini-4-flash', totalTokens: n, ...edits }
  });
  assert.equal(storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts: [
    insert('too-early', 22, 1000), insert('p', 23, 300), insert('c', 25, 200, { parentCascadeId: 'p' }),
    insert('s', 33, 100, { parent_cascade_id: 'p' }), insert('m', 33, 300, { source: 'cli' }),
    insert('other', 24, 2700, { accountScopeKey: other }), insert('third', 26, 1000, { model: 'claude-haiku' }),
    insert('bad', 27, 800, { accountAttributionConfidence: 'unattributed' })
  ] }).ok, true);
  ledger.ingestHostQuotaSnapshotToLedger(snap(22, .94), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(33, .85), opts);
  const out = summary(opts);
  const map = out.byPool[pool].dailyMap;
  assert.equal(map[today].totalPp, 3);
  assert.deepEqual(map[tomorrow].slots.map(s => s.pp), [2, 4, 0, 0]);
  assert.deepEqual(map[tomorrow].slots.map(s => s.estimated), [true, true, false, false]);
  assert.equal(map[tomorrow].subagentTokenSharePct, 50);
  assert.deepEqual(out.tokenSlots[tomorrow], [1200, 400, 0, 0]);
  assert.equal(summary(opts, { includeSubagentSplit: false }).byPool[pool].dailyMap[tomorrow].subagentTokenSharePct, null);
  assert.deepEqual(summary(opts, { accountScopeKey: other }).pools, []);
  assert.equal(summary(opts, { startDayYmd: '2026-11-31' }).ok, false);
});

test('poll deduplication compares against the last recorded observation, never against a moving cursor', () => {
  const opts = localState();
  const push = (minute, triggerKind, fraction = .8) => ledger.ingestHostQuotaSnapshotToLedger(
    snap(1, fraction, { fetchedAtMs: at(1, minute) }), { ...opts, triggerKind });
  for (let i = 0; i <= 5; i++) push(i, 'poll');
  push(6, 'boundary');
  push(7, 'turn', .79);
  push(8, 'poll', .79);
  readDb(opts, db => {
    assert.deepEqual(db.prepare('SELECT trigger_kind FROM quota_boundary_snapshots ORDER BY snapshot_id').all()
      .map(r => r.trigger_kind), ['poll', 'poll', 'boundary', 'turn']);
    assert.equal(db.prepare('SELECT last_ts_ms FROM quota_ledger_cursors').get().last_ts_ms, at(1, 8));
    assert.equal(db.prepare('SELECT last_ts_ms FROM quota_slot_ledger').get().last_ts_ms, at(1, 8));
  });
  const row = summary(opts).byPool[pool].dailyMap[today];
  assert.deepEqual([row.totalPp, row.slots[0].samples], [1, 4]);
});

test('5H, weekly, other pools and accounts are isolated, and a failing cursor write rolls back the entire snapshot', () => {
  const opts = localState();
  const ingest = snap => ledger.ingestHostQuotaSnapshotToLedger(snap, opts);
  const pack = (hour, v) => {
    const s = snap(hour, v);
    s.pools[pool].buckets['5h'] = { source, remainingFraction: v / 2 };
    s.pools[thirdParty] = { buckets: { weekly: { source, remainingFraction: v / 4 } } };
    return s;
  };
  ingest(pack(0, 1));
  ingest(snap(0, .8, { accountScopeKey: other }));
  for (const edit of [{ source: 'host_user_status' }, { isFresh: false }, { accountScopeKey: 'anonymous' }]) {
    assert.equal(ingest(snap(1, .3, edit)).accepted, 0);
  }
  const mixed = pack(1, .3);
  mixed.pools[pool].buckets.weekly.source = 'host_user_status';
  mixed.pools[pool].buckets['5h'].source = 'host_user_status';
  mixed.pools[thirdParty].noPermission = true;
  assert.equal(ingest(mixed).accepted, 0);
  readDb(opts, db => db.exec(`CREATE TRIGGER fail_write BEFORE INSERT ON quota_ledger_cursors
    WHEN new.pool_key='shared_3p_pool' BEGIN SELECT RAISE(ABORT, 'rollback'); END`), true);
  assert.equal(ingest(pack(2, .6)).ok, false);
  assert.equal(summary(opts).byPool[pool].dailyMap[today].totalPp, 0);
  readDb(opts, db => {
    assert.equal(db.prepare('SELECT COUNT(*) n FROM quota_boundary_snapshots').get().n, 4);
    db.exec('DROP TRIGGER fail_write');
  }, true);
  assert.equal(ingest(pack(2, .6)).accepted, 3);
  ingest(snap(2, .7, { accountScopeKey: other }));
  assert.equal(summary(opts).byPool[pool].dailyMap[today].totalPp, 40);
  assert.equal(summary(opts).byPool[thirdParty].dailyMap[today].totalPp, 10);
  assert.equal(summary(opts, { windowKey: '5h' }).byPool[pool].dailyMap[today].totalPp, 20);
  assert.equal(summary(opts, { accountScopeKey: other }).byPool[pool].dailyMap[today].totalPp, 10);
});

test('single import of the 14-day cache keeps original daily totals as estimates and never seeds an authoritative cursor', () => {
  const opts = localState();
  const cache = path.join(opts.stateDir, 'daily_usage_compare_v1.json');
  const legacy = JSON.stringify({ schemaVersion: 1, accounts: {
    [account]: { days: {
      [today]: { quota: { [pool]: { weekly: { pp: 7.123456 }, '5h': { pp: 113.5 } } }, samples: 6 }
    }, last: { [pool + '|weekly']: { ts: at(16), frac: .8 } } },
    [other]: { days: { [today]: { quota: { [thirdParty]: { weekly: { pp: 2.2 } } } } } }
  } });
  fs.writeFileSync(cache, legacy);
  assert.equal(summary(opts).ok, true);
  assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
  ledger.ingestHostQuotaSnapshotToLedger(snap(25, .58), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(26, .52), opts);
  assert.equal(fs.readFileSync(cache, 'utf8'), legacy);
  assert.equal(summary(opts).byPool[pool].dailyMap[today].totalPp, 7.123456);
  assert.equal(summary(opts).byPool[pool].dailyMap[today].estimated, true);
  assert.equal(summary(opts, { windowKey: '5h' }).byPool[pool].dailyMap[today].totalPp, 113.5);
  assert.equal(summary(opts).byPool[pool].dailyMap[tomorrow].totalPp, 6);
  assert.equal(summary(opts, { accountScopeKey: other }).byPool[thirdParty].dailyMap[today].totalPp, 2.2);
  const exported = JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: account }));
  assert.equal(exported.slots.reduce((total, s) => total + s.consumed_pp, 0).toFixed(6), '126.623456');
  assert.equal(exported.snapshots.length, 2);
  assert.ok(exported.snapshots.every(r => r.source === source));
  assert.equal(JSON.stringify(exported).includes(other), false);
  assert.equal(JSON.stringify(exported).includes('payload'), false);
});

test('boundary clock targets local hh:00:05, runs at most once on resume, recalculates days and detaches', () => {
  const { EventEmitter } = require('node:events');
  const powerMonitor = new EventEmitter();
  let now = at(5, 30);
  let next, delay, granularity = '6h';
  const due = [];
  const clock = ledger.scheduleNextBoundaryTimer({
    nowFn: () => now, tzOffsetMinutes: 0, powerMonitor, granularity: () => granularity,
    setTimer(fn, ms) { next = fn; delay = ms; return fn; },
    clearTimer(fn) { if (fn === next) next = null; },
    onBoundaryDue(info) { due.push(info); }
  });
  assert.equal(delay, 1805000);
  now = at(6) + 5000;
  next();
  assert.deepEqual(due.map(b => b.slotIdx), [1]);
  assert.equal(delay, 21600000);
  now = at(20);
  powerMonitor.emit('resume');
  powerMonitor.emit('resume');
  assert.deepEqual(due.map(b => b.slotIdx), [1, 3]);
  granularity = 'daily';
  clock.reschedule();
  assert.equal(delay, 14405000);
  now = at(24) + 5000;
  next();
  assert.equal(delay, 21600000); // a live preference can change between processes
  assert.equal(due.at(-1).dayYmd, tomorrow);
  clock.dispose();
  assert.equal(next, null);
  assert.equal(powerMonitor.listenerCount('resume'), 0);
});

test('independent WAL writers share one account cursor per scope with no lost rows or lock failures', async () => {
  const { Worker } = require('node:worker_threads');
  const opts = localState();
  const workerCode = `
    const { workerData: d, parentPort } = require('node:worker_threads');
    const api = require(d.src);
    parentPort.postMessage(d.items.map(item => api.ingestHostQuotaSnapshotToLedger(item, d.opts)));
  `;
  const run = (key) => new Promise((resolve, reject) => {
    const items = [snap(1, .9), snap(2, .86), snap(3, .8)].map(s => ({ ...s, accountScopeKey: key }));
    const child = new Worker(workerCode, { eval: true, workerData: { opts, items, src: require.resolve('../lib/meter-quota-ledger') } });
    child.once('error', reject);
    child.once('message', resolve);
    child.once('exit', code => { if (code !== 0) reject(new Error('worker exited ' + code)); });
  });
  const results = await Promise.all([run(account), run(other), run(account)]);
  assert.ok(results.flat().every(r => r.ok));
  for (const key of [account, other]) assert.equal(summary(opts, { accountScopeKey: key }).byPool[pool].dailyMap[today].totalPp, 10);
  assert.equal(readDb(opts, db => db.prepare('SELECT COUNT(*) AS n FROM quota_boundary_snapshots').get().n), 6);
});

const collector = require('../lib/meter-collector');
const fixture = (nowMs, fraction, opts) => ({
  agDir: opts.stateDir, stateDir: opts.stateDir, nowMs, source: 'boundary_clock', force: true,
  userStatus: { userStatus: { email: 'test.quota@example.invalid', cascadeModelConfigData: {
    clientModelConfigs: [{ label: 'Gemini 4 Hydrogen (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M28' },
      quotaInfo: { remainingFraction: .21 } }]
  } } },
  quotaSummary: { response: { groups: [{ groupId: 'gemini', displayName: 'Gemini Pro & Flash',
    buckets: [{ bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: fraction, resetTime: new Date(at(144)).toISOString() }] }] } }
});

test('collector opt-in stores real summary buckets only, with cleaned independent daily/6h settings', async () => {
  const opts = localState();
  const settings = () => collector.getPluginSettings(opts);
  assert.equal(settings().scheduledQuotaSnapshotEnabled, false);
  assert.equal(settings().quotaSnapshotGranularity, '6h');
  await collector.fetchQuotaSnapshotFromHost(fixture(at(0), 1, opts));
  assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
  const save = prefs => collector.savePluginSettings(prefs, opts);
  assert.equal(save({ scheduledQuotaSnapshotEnabled: true, quotaSnapshotGranularity: 'daily' }).ok, true);
  assert.equal(settings().scheduledQuotaSnapshotEnabled, true);
  assert.equal(settings().quotaSnapshotGranularity, 'daily');
  const first = await collector.fetchQuotaSnapshotFromHost(fixture(at(1), .9, opts));
  const last = await collector.fetchQuotaSnapshotFromHost(fixture(at(2), .814, opts));
  assert.ok(first.ok && first.identityVerified && last.ok);
  const data = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: first.accountScopeKey,
    startDayYmd: '2026-12-18', endDayYmd: tomorrow });
  assert.deepEqual(data.pools, [pool]);
  assert.equal(Object.values(data.byPool[pool].dailyMap).reduce((a, d) => a + d.totalPp, 0), 8.6);
  const fake = { ...fixture(at(3), 0, opts), quotaSummary: { groups: [] } };
  await collector.fetchQuotaSnapshotFromHost(fake);
  assert.equal(readDb(opts, db => db.prepare('SELECT COUNT(*) n FROM quota_boundary_snapshots').get().n), 2);
  assert.equal(save({ uiPreferences: { scheduledQuotaSnapshotEnabled: 'true', quotaSnapshotGranularity: 'hour' } }).ok, true);
  assert.equal(settings().scheduledQuotaSnapshotEnabled, false);
  assert.equal(settings().quotaSnapshotGranularity, '6h');
});

test('ledger bridge validates local IPC senders and serves the same bounded read-only account summary in Live and IDE', async t => {
  const opts = localState();
  const old = process.env.AG_DIR;
  process.env.AG_DIR = opts.stateDir;
  t.after(() => { if (old === undefined) delete process.env.AG_DIR; else process.env.AG_DIR = old; });
  ledger.ingestHostQuotaSnapshotToLedger(snap(1, .92), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(2, .9), opts);
  const { registerMeterIpcHandlers } = require('../lib/meter-main');
  const { generateMeterPreloadCode } = require('../lib/modular-installer');
  const { createLiveRequestHandler } = require('../lib/live-host');
  const { createIdeBridge } = require('../lib/ide-bridge');
  const { createServer } = require('node:http');
  const origin = 'http://127.0.0.1:49999';
  const frame = { url: origin };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  const handlers = new Map();
  registerMeterIpcHandlers({ handle: (key, handler) => handlers.set(key, handler) });
  const ipc = handlers.get('context-meter:get-quota-ledger');
  assert.equal(typeof ipc, 'function');
  assert.match(generateMeterPreloadCode(), /getQuotaLedger:.*context-meter:get-quota-ledger/);
  const query = { accountScopeKey: account, startDayYmd: today, endDayYmd: tomorrow,
    ledgerJsonPath: 'must-be-ignored-by-bridge', stateDir: 'must-be-ignored-by-bridge' };
  await assert.rejects(ipc({ ...event, senderFrame: { url: origin } }, query));
  assert.equal((await ipc(event, { ...query, accountScopeKey: 'anonymous' })).ok, false);
  const read = await ipc(event, query);
  assert.equal(read.byPool[pool].dailyMap[today].totalPp, 2);
  const ide = createIdeBridge();
  t.after(() => ide.dispose());
  const key = 'test-bridge';
  const server = createServer(createLiveRequestHandler({
    api: { origin, call: async () => ({}) }, secret: key, getAllowedOrigins: () => [origin]
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (route, payload, code = key) => fetch('http://127.0.0.1:' + server.address().port + route, {
    method: 'POST', body: JSON.stringify(payload), headers: {
      Origin: origin, 'Content-Type': 'application/json', 'X-AG-Context-Token': code
    }
  });
  assert.equal(ide.capabilities.quotaLedger, true);
  assert.equal((await ide.dispatch('/get-quota-ledger', query)).byPool[pool].dailyMap[today].totalPp, 2);
  assert.equal((await post('/get-quota-ledger', query, 'wrong')).ok, false);
  const live = await post('/get-quota-ledger', query);
  assert.equal(live.status, 200);
  assert.equal((await live.json()).byPool[pool].dailyMap[today].totalPp, 2);
});

test('scheduled refresh requires a separate explicit opt-in and live account and is claimed once across hosts', async () => {
  const opts = localState();
  const due = { dayYmd: today, slotIdx: 1 };
  const calls = [];
  let active = { accountScopeKey: account, origin: 'http://127.0.0.1:53322' };
  const run = (slot = due) => collector.refreshQuotaLedgerBoundary(slot, {
    ...opts, resolveActive: () => active, fetchQuota: async p => { calls.push(p); return { ok: true }; }
  });
  assert.equal((await run()).skipped, 'disabled');
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true, autoQuotaRefreshEnabled: false }, opts);
  active.suspended = true;
  assert.equal((await run()).skipped, 'no_active_account');
  active = null;
  assert.equal((await run()).skipped, 'no_active_account');
  active = { accountScopeKey: account, origin: 'http://127.0.0.1:53322' };
  await Promise.all([run(), run()]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].source, 'boundary_clock');
  assert.equal(calls[0].isBackground, true);
  assert.equal(calls[0].force, true);
  assert.notEqual(calls[0].manual, true);
  assert.equal(calls[0].expectedAccountScopeKey, account);
  assert.equal(collector.getPluginSettings(opts).autoQuotaRefreshEnabled, false);
  collector.savePluginSettings({ quotaSnapshotGranularity: 'daily' }, opts);
  assert.equal((await run({ dayYmd: today, slotIdx: 2 })).skipped, 'daily_only');
  await run({ dayYmd: tomorrow, slotIdx: 0 });
  assert.equal(calls.length, 2);
});

test('headless single snapshot respects suspension and direct-query settings, returns no account details, export never refreshes', async () => {
  const opts = localState();
  const email = 'test.quota@example.invalid';
  let refreshes = 0;
  const record = { email, isActive: true, suspended: true };
  const manager = {
    getOverviewState: () => ({ accounts: [record], activeAccountEmail: email }),
    async refreshAccountQuota() {
      refreshes++;
      const got = await collector.fetchQuotaSnapshotFromHost(fixture(at(7), .78, opts));
      return { ok: true, account: { ...record, quotaSnapshot: got.snapshot }, fetchedAtMs: got.fetchedAtMs };
    }
  };
  const run = (extra = {}) => collector.runQuotaSnapshot({ ...opts, manager, ...extra });
  assert.equal((await run()).ok, false);
  record.suspended = false;
  assert.equal((await run()).reason, 'direct_query_disabled');
  assert.equal(refreshes, 0);
  collector.savePluginSettings({ directBackupAccountQuotaQueryEnabled: true }, opts);
  const result = await run();
  assert.equal(result.accepted, 1);
  assert.equal(JSON.stringify(result).includes(email), false);
  const exported = await run({ exportOnly: true });
  assert.equal(exported.snapshots[0].trigger_kind, 'cli');
  assert.equal(JSON.stringify(exported).includes(email), false);
  assert.equal(refreshes, 1);
});

function activityPage(data, navState, hour = 23, legacy = false, extraOpts = {}) {
  const vm = require('node:vm');
  const directory = path.join(__dirname, '..', 'src', 'renderer');
  const store = new Map();
  const savedHostPayloads = [];
  const winListeners = {};
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attrs = {};
      this.className = '';
      this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; }, getPropertyValue(k) { return this[k] || ''; } };
      this.classList = {
        toggle: (c, force) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
          else if (force) set.add(c);
          else set.delete(c);
          this.className = [...set].join(' ');
        },
        add: (...cs) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => set.add(c));
          this.className = [...set].join(' ');
        },
        remove: (...cs) => {
          const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => set.delete(c));
          this.className = [...set].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.listeners = {};
      this.ownerDocument = doc;
    }
    getRootNode() { return doc; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(n) {
      if (n.tagName === 'fragment') { for (const c of n.children) this.appendChild(c); }
      else { this.children.push(n); n.parentNode = this; }
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    fire(k, extra = {}) { for (const fn of this.listeners[k] || []) fn({ target: this, stopPropagation() {}, preventDefault() {}, ...extra }); }
    click() { if (!this.disabled) this.fire('click'); }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() { return { width: 800, height: 200, left: 0, top: 0 }; }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
      if (selector === '*') return nodes;
      const attrs = Array.from(selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
      const classes = Array.from(selector.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
      return nodes.filter(c => {
        if (!attrs.length && !classes.length) return false;
        const okAttr = attrs.every(([, k, v]) => k in c.attrs && (v === undefined || c.attrs[k] === v));
        const okCls = classes.every(cls => c.classList.contains(cls));
        return okAttr && okCls;
      });
    }
    querySelector(k) { return this.querySelectorAll(k)[0] || null; }
  }
  const doc = {
    createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    createTextNode: v => Object.assign(new Element('text'), { textContent: v }),
    createDocumentFragment: () => new Element('fragment')
  };
  doc.head = new Element('head');
  const mount = new Element('main');
  class MockCustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  }
  const winObj = {
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  const { saveBridge, ...renderExtraOpts } = extraOpts || {};
  const context = vm.createContext({
    document: doc, window: winObj, CustomEvent: MockCustomEvent, console, setTimeout, clearTimeout,
    userActionSeq: 0,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [2026, 11, 19, hour])); }
      static now() { return new Date(2026, 11, 19, hour).getTime(); }
    },
    __AG_NORMALIZE_PANEL_LANG__: lang => lang,
    saveSettingsPayloadBridge: saveBridge || (async (payload) => { savedHostPayloads.push(payload); return { ok: true }; }),
    localStorage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v) }
  });
  for (const name of legacy ? ['heatmap.js'] : ['heatmap.js', 'quota-activity.js']) {
    const src = fs.readFileSync(path.join(directory, name), 'utf8');
    vm.runInContext(name === 'heatmap.js' ? src.slice(src.indexOf('const OM_PROFILE_HM_STYLE_ID')) : src, context, { filename: name });
  }
  const ctrl = context.window.renderProfileHeatmapInto(mount, data, {
    lang: 'en', todayStr: today, navState, subviews: legacy ? { day: 'daily_slots_line' } : undefined,
    ...renderExtraOpts
  });
  return {
    ctrl, mount, store, savedHostPayloads, win: winObj, CustomEvent: MockCustomEvent, context,
    get: query => mount.querySelector(query), all: query => mount.querySelectorAll(query)
  };
}

function activityFixture() {
  const dailyMap = {};
  for (let i = 0; i < 40; i++) {
    const day = new Date(at(0, 0, 19 - i)).toISOString().slice(0, 10);
    const totalPp = [25, 15, 5, 4.99, 0][i % 5];
    dailyMap[day] = { totalPp, subagentTokenSharePct: 32, estimated: i === 0, resetCrossed: i === 0,
      slots: [1, 2, 3, 4].map((n, slotIdx) => ({ slotIdx, samples: 2, pp: totalPp * n / 10 })) };
  }
  return {
    dailyMap: { [today]: { total: 50000000 } }, todayStr: today, quotaLedger: {
      accountScopeKey: account, pools: [thirdParty, pool], tokenSlots: { [today]: [4, 7, 10, 22] },
      byPool: { [pool]: { dailyMap }, [thirdParty]: { dailyMap: { [today]: { totalPp: 1, slots: [] } } } }
    }
  };
}

test('profile switches a single pool across all three calendars with independent percentage thresholds and four-slot inspection', async () => {
  const { get, ctrl, all, store, savedHostPayloads } = activityPage(activityFixture());
  const tokens = ctrl.getHeatThresholdConfig();
  get('[data-om-metric="quota"]').click();
  assert.equal(get('[data-om-quota-pool]').value, pool);
  for (const view of ['daily_classic', 'daily_1', 'daily_2']) {
    ctrl.setSubview('day', view);
    for (const [date, level] of [['19', 4], ['18', 3], ['17', 2], ['16', 1], ['15', 0]]) {
      assert.equal(get('[data-om-hm-cell="true"][data-date="2026-12-' + date + '"]').getAttribute('data-level'), String(level));
    }
    assert.equal(all('[data-quota-range]').length, 5);
    assert.ok(all('[data-quota-range]').every(n => (n.getAttribute('data-range-label') || '').includes('%')));
    const cell = get('[data-om-hm-cell="true"][data-date="' + today + '"]');
    cell.click();
    assert.equal(all('[data-quota-slot]').length, 4);
    assert.ok(get('[data-quota-detail="' + today + '"]'));
    assert.ok(get('[data-quota-share]').textContent.includes('32%'));
    assert.ok(get('[data-quota-estimated]') && get('[data-quota-reset]'));
    cell.click();
  }
  get('[data-om-hm-palette-toggle="true"]').click();
  assert.ok(get('[data-om-hm-quota-threshold-bar="true"]'));
  get('[data-quota-scale="quantile"]').click();
  assert.equal(JSON.parse(store.get('ag_quota_heat_threshold_config_v1')).mode, 'quantile');
  assert.equal(savedHostPayloads.at(-1)?.uiPreferences?.quotaHeatThresholdConfig?.mode, 'quantile');
  get('[data-quota-scale="custom"]').click();
  const inputs = all('[data-quota-cut]');
  assert.equal(inputs.length, 3);
  inputs.forEach((input, i) => { input.value = [10, 20, 30][i]; });
  get('[data-quota-apply="true"]').click();
  await new Promise(r => setImmediate(r));
  assert.equal(get('[data-om-hm-cell="true"][data-date="' + today + '"]').getAttribute('data-level'), '3');
  assert.deepEqual([...savedHostPayloads.at(-1)?.uiPreferences?.quotaHeatThresholdConfig?.thresholdsPct], [10, 20, 30]);
  const selector = get('[data-om-quota-pool]');
  selector.value = thirdParty;
  selector.fire('change');
  assert.equal(get('[data-om-hm-cell="true"][data-date="' + today + '"]').getAttribute('data-level'), '1');
  get('[data-om-metric="tokens"]').click();
  assert.deepEqual(ctrl.getHeatThresholdConfig(), tokens);
  assert.equal(get('[data-om-quota-pool]'), null);
  ctrl.destroy();
});

test('slot lines show observed points, trends, keyboard inspection, toggles and a bounded history comparison', () => {
  const { ctrl, get, all } = activityPage(activityFixture());
  get('[data-om-v-subview="daily_slots_line"]').click();
  assert.ok(get('[data-qa-chart="compare"]').getAttribute('viewBox'));
  assert.equal(all('[data-qa-point="today"]').length, 4);
  assert.ok(get('[data-qa-line="today"]').getAttribute('d').includes('C'));
  get('[data-om-metric="quota"]').click();
  assert.equal(all('[data-qa-line]').length, 3);
  assert.equal(all('[data-qa-point="mean"]').length, 4);
  const date = get('[data-qa-compare-date]');
  date.value = '2026-12-11';
  get('[data-qa-add-date]').click();
  assert.equal(all('[data-qa-line]').length, 4);
  assert.equal(get('[data-qa-add-date]').disabled, true);
  get('[data-qa-mode="trend"]').click();
  assert.equal(all('[data-qa-point]').length, 28);
  for (const n of [14, 30, 7]) {
    get('[data-qa-span="' + n + '"]').click();
    assert.equal(all('[data-qa-point]').length, 4 * n);
    assert.equal(all('[data-qa-line]').length, 4);
  }
  get('[data-qa-toggle="0"]').click();
  assert.equal(all('[data-qa-line]').length, 3);
  const target = get('[data-qa-inspect="6"]');
  target.fire('focus');
  assert.equal(all('[data-qa-reading]').length, 4);
  assert.ok(get('[data-qa-total]').textContent.includes('25%'));
  target.fire('keydown', { key: 'ArrowLeft' });
  assert.ok(get('[data-qa-total]').textContent.includes('15%'));
  for (const range of ['week', 'month', 'year', 'all']) {
    ctrl.setRange(range);
    assert.equal(get('[data-om-hm-stage]').getAttribute('data-om-hm-stage'), range);
    assert.equal(get('[data-om-quota-pool]').value, pool);
    if (range !== 'month') assert.ok(get('[data-om-v-subbar="true"]'), `${range} keeps original subview bar in quota mode`);
  }
  ctrl.destroy();
});

test('slot lines leave unknown times blank, keep observed zeros, and handle no snapshots', () => {
  const fixture = activityFixture();
  const day = fixture.quotaLedger.byPool[pool].dailyMap[today];
  day.slots = [{ slotIdx: 0, samples: 1, pp: 0 }, { slotIdx: 2, samples: 1, pp: 13 }];
  const { ctrl, get, all } = activityPage(fixture);
  get('[data-om-metric="quota"]').click();
  get('[data-om-v-subview="daily_slots_line"]').click();
  assert.equal(all('[data-qa-point="today"]').length, 2);
  assert.equal(/[CL]/.test(get('[data-qa-line="today"]').getAttribute('d')), false);
  ctrl.update({ quotaLedger: { pools: [], byPool: {} } });
  assert.equal(all('[data-qa-point]').length, 0);
  assert.ok(get('[data-qa-empty]'));
  ctrl.destroy();
});

test('quota calendars page by their own span and provide a single keyboard entry per grid', () => {
  const data = activityFixture();
  data.quotaLedger.byPool[pool].dailyMap['2026-06-28'] = { totalPp: 7, slots: [] };
  const { ctrl, get, all } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  for (const view of ['daily_classic', 'daily_1', 'daily_2']) {
    ctrl.setSubview('day', view);
    const cells = all('[data-om-hm-cell]');
    const tabbable = cells.filter(n => n.tabIndex === 0);
    assert.equal(tabbable.length, 1);
    assert.equal(tabbable[0].getAttribute('data-date'), today);
    tabbable[0].fire('keydown', { key: view === 'daily_2' ? 'ArrowLeft' : 'ArrowUp' });
    const prev = get('[data-date="2026-12-18"]');
    assert.equal(prev.ownerDocument.activeElement, prev);
    assert.equal(prev.tabIndex, 0);
    if (view === 'daily_classic') continue;
    assert.equal(get('[data-om-hm-nav="prev"]').disabled, false);
    get('[data-om-hm-nav="prev"]').click();
    assert.ok(get('[data-date="2026-06-28"]'));
    assert.equal(get('[data-om-hm-nav="next"]').disabled, false);
    get('[data-om-hm-nav="next"]').click();
    assert.ok(get('[data-date="' + today + '"]'));
  }
  ctrl.destroy();
});

test('profile resolves only a trusted account, rejects stale results and preserves Token selection during background reads', async () => {
  const { loadProfileQuotaLedger } = require('../src/renderer/insights-and-views');
  const calls = [];
  const get = async query => {
    calls.push(query);
    return { ok: true, accountScopeKey: account, pools: [pool], byPool: { [pool]: { dailyMap: {} } } };
  };
  for (const scope of ['external', 'unattributed', '', 'bad@example.invalid']) {
    assert.equal(await loadProfileQuotaLedger({ scope, active: account, get }), null);
  }
  assert.equal(calls.length, 0);
  const data = await loadProfileQuotaLedger({ scope: 'all', active: account, source: 'cli', get });
  assert.equal(data.activeOnly, true);
  assert.equal(calls[0].accountScopeKey, account);
  assert.equal(calls[0].tokenSource, 'cli');
  assert.equal(await loadProfileQuotaLedger({ scope: other, active: account, get }), null);
  assert.equal(calls[1].accountScopeKey, other);
  assert.equal(await loadProfileQuotaLedger({ scope: account, get: () => { throw Error('offline'); } }), null);
  const { ctrl, get: element } = activityPage({ dailyMap: {}, todayStr: today });
  const prior = element('[data-om-metric="quota"]');
  ctrl.setQuotaLedger(data);
  assert.equal(element('[data-om-metric="quota"]'), prior);
  prior.click();
  assert.equal(element('[data-om-quota-pool]').value, pool);
  assert.ok(element('[data-qa-active-only]'));
  ctrl.destroy();
  ctrl.setQuotaLedger(data);
});

test('local history worker reads hot and archived slots once, filters Token sources and never filters server totals', async () => {
  const opts = localState();
  const records = (key, n, source, edits = {}) => ({
    key, value: { accountScopeKey: account, source, timestamp: at(12), model: 'gemini-4-flash', totalTokens: n, ...edits }
  });
  const hot = records('p', 90, 'desktop');
  storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts: [
    hot, records('c', 30, 'cli', { parentCascadeId: 'p' }), records('b', 1, 'cli', { accountScopeKey: other })
  ] });
  ledger.ingestHostQuotaSnapshotToLedger(snap(9, 1), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(15, .67), opts);
  const moved = storage.archiveOldSqliteLedgerCallsSync(opts.ledgerJsonPath, { nowMs: at(48), retentionDays: 1 });
  assert.equal(moved.archivedCount, 3);
  storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts: [hot] });
  const out = summary(opts, { tokenSource: 'cli' });
  assert.deepEqual(out.tokenSlots[today], [0, 0, 30, 0]);
  assert.equal(out.byPool[pool].dailyMap[today].totalPp, 33);
  assert.equal(out.byPool[pool].dailyMap[today].subagentTokenSharePct, 25);
  assert.deepEqual(summary(opts).tokenSlots[today], [0, 0, 120, 0]);
  assert.deepEqual(summary(opts, { includeTokenSlots: false }).tokenSlots, {});
  const query = { accountScopeKey: account, startDayYmd: '2026-12-18', endDayYmd: tomorrow, tokenSource: 'cli' };
  const pending = collector.getQuotaLedger(query, opts);
  assert.equal(typeof pending.then, 'function');
  const fromWorker = await pending;
  assert.equal(fromWorker.tokenSource, 'cli');
  assert.equal(Object.values(fromWorker.tokenSlots).flat().reduce((a, b) => a + b, 0), 30);
  assert.equal(JSON.stringify(fromWorker).includes('parentCascadeId'), false);
});

test('read-only ledger export and Token slots work before quota recording is enabled, without upgrading an old database', () => {
  const opts = localState();
  assert.deepEqual(JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: account })).slots, []);
  assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
  readDb(opts, db => {
    db.exec('CREATE TABLE calls(call_key TEXT PRIMARY KEY, payload TEXT, timestamp INTEGER, account_scope_key TEXT, source TEXT, model_exact_id TEXT)');
    db.prepare('INSERT INTO calls VALUES(?,?,?,?,?,?)').run('test', '{"totalTokens":42}', at(1), account, 'desktop', 'gemini');
  }, true);
  assert.deepEqual(summary(opts).tokenSlots[today], [42, 0, 0, 0]);
  assert.deepEqual(JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: account })).snapshots, []);
  assert.equal(readDb(opts, db => db.prepare("SELECT 1 FROM sqlite_schema WHERE name='quota_slot_ledger'").get()), undefined);
});

test('scheduled snapshots have independent accessible and searchable native controls', () => {
  const ui = require('../src/renderer/context-settings-ui');
  const html = ui.buildNativeSettingsPageHtml();
  const start = html.indexOf('id="ag-ns-sec-quota-prefs"');
  const rows = html.slice(start, html.indexOf('id="ag-ns-row-shortcuts"', start));
  assert.ok(rows.includes('data-ag-ns-switch="scheduledQuotaSnapshotEnabled"'));
  assert.ok(rows.includes('aria-describedby="ag-ns-desc-scheduledQuotaSnapshotEnabled"'));
  assert.ok(rows.includes('data-ag-ns-seg="quotaSnapshotGranularity"'));
  assert.ok(rows.includes('data-val="6h"') && rows.includes('data-val="daily"'));
  const index = ui.buildPluginSettingsSearchIndex({ lang: 'en', t: k => k });
  for (const key of ['scheduledQuotaSnapshotEnabled', 'quotaSnapshotGranularity']) {
    assert.ok(index.some(item => item.targetId === 'ag-ns-row-' + key));
  }
});

test('packaged VSIX contains meter-quota-ledger.js as a standalone runtime dependency', () => {
  const { VSCODE_RUNTIME_FILES } = require('../scripts/build-vscode');
  assert.ok(VSCODE_RUNTIME_FILES.includes('meter-quota-ledger.js'));
});

test('a delayed settings response cannot mask the saved scheduledQuotaSnapshotEnabled consent', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/renderer/main.js'), 'utf8');
  const start = main.indexOf('let scheduledQuotaSnapshotEnabled = false;');
  const end = main.indexOf('let autoQuotaRefreshEnabled', start);
  assert.ok(start > 0 && end > start);
  const consent = require('node:vm').runInNewContext(
    'let userActionSeq=0;\n' + main.slice(start, end) + '\n({ save: changeQuotaSnapshotSetting, revision: () => userActionSeq })', {
      syncHostSettingsUi() {},
      saveSettingsPayloadBridge: () => waitForSave
    });
  let finish;
  const waitForSave = new Promise(resolve => { finish = resolve; });
  const before = consent.revision();
  const pending = consent.save('scheduledQuotaSnapshotEnabled', true);
  const during = consent.revision();
  finish({ ok: true, uiPreferences: { quotaAutoStart: { weeklyEnabled: true }, scheduledQuotaSnapshotEnabled: true } });
  await pending;
  // restoreSettingsFromHost discards receipts predating a user action.
  assert.ok(during > before && consent.revision() > during);
});


test('host accounting skips disabled or invalid fractions before display clamping', async () => {
  const opts = localState();
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true }, opts);
  const first = await collector.fetchQuotaSnapshotFromHost(fixture(at(1), .88, opts));
  await collector.fetchQuotaSnapshotFromHost(fixture(at(2), -1, opts));
  const disabled = fixture(at(3), 0, opts);
  disabled.quotaSummary.response.groups[0].buckets[0].disabled = true;
  await collector.fetchQuotaSnapshotFromHost(disabled);
  await collector.fetchQuotaSnapshotFromHost(fixture(at(4), 1.1, opts));
  await collector.fetchQuotaSnapshotFromHost(fixture(at(5), .8, opts));
  const data = summary(opts, { accountScopeKey: first.accountScopeKey, startDayYmd: '2026-12-18' });
  assert.equal(Object.values(data.byPool[pool].dailyMap).reduce((sum, d) => sum + d.totalPp, 0), 8);
  assert.equal(readDb(opts, db => db.prepare('SELECT COUNT(*) n FROM quota_boundary_snapshots').get().n), 2);
});

test('JSON-only token slots use the same time, account and source filters without migrating the ledger', () => {
  const opts = localState();
  const c = { totalTokens: 17, model: 'gemini-4-neon', timestamp: at(0), accountScopeKey: account };
  const raw = JSON.stringify({ calls: {
    a: c, b: { ...c, timestamp: at(7) / 1000, source: 'cli' }, d: { ...c, timestamp: at(24, 0, 22) },
    x: { ...c, accountScopeKey: 'acct_1234567890abcdef' }, y: { ...c, accountAttributionConfidence: 'unattributed' }
  } });
  fs.writeFileSync(opts.ledgerJsonPath, raw);
  assert.deepEqual(summary(opts).tokenSlots[today], [17, 17, 0, 0]);
  assert.deepEqual(summary(opts, { tokenSource: 'cli' }).tokenSlots[today], [0, 17, 0, 0]);
  assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
  assert.equal(fs.readFileSync(opts.ledgerJsonPath, 'utf8'), raw);
});

test('boundary claim rechecks the live account and opt-in after asynchronous work', async () => {
  for (const cause of ['disabled', 'changed', 'signed_out']) {
    const opts = localState();
    collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true }, opts);
    let lookup = 0, sent = 0;
    const origin = 'http://127.0.0.1:44300';
    await collector.refreshQuotaLedgerBoundary({ dayYmd: today, slotIdx: 2 }, {
      ...opts, resolveActive() {
        if (++lookup === 1) {
          if (cause === 'disabled') collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: false }, opts);
          return { origin, accountScopeKey: account };
        }
        return cause === 'signed_out' ? null : { origin, accountScopeKey: cause === 'changed' ? 'acct_1234567890abcdef' : account };
      },
      fetchQuota: () => { sent++; }
    });
    assert.equal(sent, 0);
  }
});

test('account manager remembers a required verification until a successful refresh', async () => {
  const { createAccountsManager } = require('../lib/meter-accounts');
  const email = 'validation@example.invalid';
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-validation-'));
  const setup = () => createAccountsManager({
    stateDir, credentialStore: {
      getPaths: () => ({}), readWindowsSystemCredential: () => null, readMacKeychainCredential: () => null
    },
    directBackupAccountQuotaQueryEnabled: true,
    fetch: async url => String(url).includes('loadCodeAssist')
      ? { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'mock-project' }) }
      : { ok: false, status: 403, text: async () => 'VALIDATION_REQUIRED' }
  });
  const mgr = setup();
  mgr.addAccountWithCredential({ email, accessToken: 'stub', refreshToken: 'stub', expiresAt: new Date(Date.now() + 3600000).toISOString() });
  const res = await mgr.refreshAccountQuota(email, { forceCloudCode: true });
  assert.equal(res.ok, false);
  const restored = setup();
  const view = () => restored.getOverviewState().accounts.find(a => a.email === email);
  assert.equal(view().authInvalid, false);
  assert.equal(view().validationRequired, true);
  const verified = await restored.refreshAccountQuota(email, { explicitVerify: true, mockQuotaSnapshot: { pools: [] } });
  assert.ok(verified.ok);
  assert.equal(view().validationRequired, false);
});


function capacitySample(opts, rows, calls, poolKey = pool) {
  const upserts = calls.map(([hour, model, usage], i) => ({
    key: 'call-' + i, value: { accountScopeKey: account, timestamp: at(hour), model, ...usage }
  }));
  assert.ok(storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts }).ok);
  for (const [hour, frac, resetHour = 60] of rows) {
    const sample = snap(hour, frac);
    sample.pools[poolKey] = sample.pools[pool];
    if (poolKey !== pool) delete sample.pools[pool];
    sample.pools[poolKey].buckets.weekly.resetAtMs = at(resetHour);
    assert.ok(ledger.ingestHostQuotaSnapshotToLedger(sample, opts).ok);
  }
}

test('weekly capacity aligns account and pool calls with raw drops, carrying plateaus and avoiding double-counted thought', () => {
  const opts = localState();
  const neon = 'gemini-4-neon';
  capacitySample(opts, [[1, 1], [3, 1], [4, .9], [6, .7], [8, .64]], [
    [1, neon, { inputTokens: 9999 }], // open left edge
    [2, 'gemini-3.8-flash', { inputTokens: 1000, source: 'cli' }],
    [3, neon, { inputTokens: 9900, accountScopeKey: other }],
    [4, 'claude-sonnet-5-5', { inputTokens: 9900 }],
    [5, neon, { inputTokens: 9900, billingSource: 'byok' }],
    [5, neon, { inputTokens: 9900, isExternal: true }],
    [5, neon, { inputTokens: 9900, billingSource: 'payg' }],
    [6, 'MODEL_PLACEHOLDER_M532', { inputTokens: 2000, outputTokens: 100, thinkingTokens: 80, cacheTokens: 1000 }],
    [9, neon, { inputTokens: 9000 }]
  ]);
  const result = summary(opts, { tokenSource: 'desktop' }).byPool[pool].weeklyCapacity;
  assert.deepEqual([result.matchedPp, result.matchedTokens, result.intervals, result.pricedPp], [30, 4100, 2, 30]);
  assert.equal(result.tokensPerPp, 137);
  assert.equal(result.approxTotalTokens, Math.round(4100 / .30));
  assert.equal(result.unmatchedPp, 6);
  const models = Object.fromEntries(result.models.map(m => [m.modelKey, m.equivalentTokens]));
  assert.deepEqual(models, {
    'gemini-4-neon': Math.round(4100 * 8400 / (10650 * .3)),
    'gemini-4-hydrogen': Math.round(4100 * 8400 / (5325 * .3)),
    'gemini-3.8-flash': Math.round(4100 * 8400 / (2700 * .3))
  });
  assert.equal(JSON.stringify(result).includes('call-'), false);
});

test('weekly capacity rejects resets, unobserved gaps and dust; partial prices never receive the entire quota drop', () => {
  const opts = localState();
  const h = 'gemini-4-hydrogen';
  capacitySample(opts, [[0, 1, 2], [2, .9], [3, .8], [4, .75], [5, .7], [31, .6], [32, .95]], [
    [1, h, { inputTokens: 70000 }], [3, h, { inputTokens: 500 }], [4, h, { totalTokens: 300 }],
    [5, h, { inputTokens: 400 }], [5, 'gemini-unknown', { inputTokens: 300 }],
    [6, h, { inputTokens: 50000 }], [32, h, { inputTokens: 50000 }]
  ]);
  const caps = summary(opts).byPool[pool].weeklyCapacity;
  assert.deepEqual([caps.matchedPp, caps.pricedPp, caps.matchedTokens, caps.approxTotalTokens], [20, 10, 1500, 7500]);
  assert.equal(caps.models.find(m => m.modelKey === h).equivalentTokens, 5000);
  const tiny = localState();
  capacitySample(tiny, [[0, 1], [1, .999]], [[1, h, { inputTokens: 1 }]]);
  const weak = summary(tiny).byPool[pool].weeklyCapacity;
  assert.equal(weak.approxTotalTokens, null);
  assert.deepEqual(weak.models, []);
});

test('weekly capacity uses a common price date and source-specific cache writes', () => {
  const opts = localState();
  const flash = 'gemini-3.8-flash';
  capacitySample(opts, [[0, .9], [1, .8]], [[1, flash, { inputTokens: 1000 }]]);
  const cap = endDayYmd => summary(opts, { endDayYmd }).byPool[pool].weeklyCapacity;
  const project = date => cap(date).models.find(m => m.modelKey === flash).equivalentTokens;
  assert.equal(project('2026-12-31'), 10000);
  assert.equal(project('2027-01-01'), 10000);
  assert.equal(cap('2027-01-16').approxTotalTokens, null);
  const third = localState();
  capacitySample(third, [[0, 1], [1, .95], [2, .90]], [
    [1, 'claude-opus-5-5', { cacheCreationInputTokens: 800, cacheTokens: 1000, outputTokens: 100 }],
    [2, 'gpt-oss-120b', { inputTokens: 300 }]
  ], thirdParty);
  const r = summary(third).byPool[thirdParty].weeklyCapacity;
  assert.deepEqual([r.matchedPp, r.pricedPp, r.matchedTokens], [10, 5, 2200]);
  assert.deepEqual(Object.fromEntries(r.models.map(x => [x.modelKey, x.equivalentTokens])), {
    'claude-opus-5-5': 38000, 'claude-sonnet-5-5': 76000
  });
});

test('quota totals and paging follow the visible weeks and four-month calendar including sparse history', () => {
  const data = activityFixture();
  const days = data.quotaLedger.byPool[pool].dailyMap = {};
  // Saturday 19 Dec. One sample in the latest week, one only visible on the 16-week runway.
  for (const [day, value] of [['2026-12-19', 8], ['2026-10-11', 4], ['2026-08-30', 2], ['2026-06-01', 1]]) {
    days[day] = { totalPp: value, slots: [] };
  }
  const { ctrl, get } = activityPage(data);
  const total = () => Number(get('[data-summary-quota-pp]').getAttribute('data-summary-quota-pp'));
  const range = () => get('[data-om-hm-win-range]').textContent;
  get('[data-om-metric="quota"]').click();
  ctrl.setRange('week');
  ctrl.setSubview('week', 'weekly_1');
  assert.equal(total(), 8, 'do not include the six hidden weeks in the 10-week ranking');
  assert.equal(range(), '2026.10.12 – 2026.12.19');
  get('[data-om-hm-nav="prev"]').click();
  assert.equal(range(), '2026.08.03 – 2026.10.11');
  assert.equal(total(), 6);
  get('[data-om-hm-nav="next"]').click();
  ctrl.setSubview('week', 'weekly_2');
  assert.equal(range(), '2026.08.31 – 2026.12.19');
  assert.equal(total(), 12);
  ctrl.setRange('day');
  ctrl.setSubview('day', 'daily_2');
  assert.equal(total(), 12);
  get('[data-om-hm-nav="prev"]').click();
  assert.equal(total(), 3, 'an earlier calendar page cannot count later dates');
  get('[data-om-hm-nav="next"]').click();
  ctrl.setSubview('day', 'daily_1');
  assert.equal(range(), '2026.08.10 – 2026.12.19');
  assert.equal(total(), 14);
  ctrl.destroy();
});

test('empty quota charts label missing measurements and keep month axes without inventing zero readings', () => {
  const data = activityFixture();
  data.quotaLedger.byPool[pool].dailyMap = {};
  const { ctrl, get, all } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  ctrl.setRange('month');
  for (const id of ['pulse', 'ridgeline', 'dial']) {
    get('[data-om-hm-month-view-btn="' + id + '"]').click();
    assert.ok(get('[data-om-hm-month-stage="' + id + '"]'), id);
    assert.ok(get('[data-om-hm-unobserved-dot="2026-12-14"]'));
    assert.equal(all('[data-om-hm-observed-zero]').length, 0);
    assert.equal(get('[data-summary-observed-days]').getAttribute('data-summary-observed-days'), '0');
    assert.ok(get('[data-qa-sampling-hint]'));
  }
  for (const [range, views] of [['day', ['daily_1', 'daily_2']], ['week', ['weekly_1', 'weekly_2']], ['year', ['yearly_1', 'yearly_2']]]) {
    ctrl.setRange(range);
    for (const id of views) {
      ctrl.setSubview(range, id);
      const words = get('[data-om-hm-stage]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
      assert.doesNotMatch(words, /\b0\s*\/\s*0\b|0\/0d|NaN|Infinity/, id);
    }
  }
  ctrl.destroy();
});

test('weekly capacity always uses millions without changing the quota percentage or losing small samples', () => {
  const data = activityFixture();
  const cap = data.quotaLedger.byPool[pool].weeklyCapacity = {
    startDayYmd: '2026-11-23', priceDate: today, matchedPp: 10.491722, pricedPp: 10.491722, intervals: 93,
    matchedTokens: 328220415, approxTotalTokens: 3130000000, tokensPerPp: 31300000,
    models: [{ modelKey: 'gemini-4-neon', equivalentTokens: 3000000000 }]
  };
  const { ctrl, get, context } = activityPage(data);
  context.__AG_T_FOR_LANG__ = (lang, key, vars) => {
    if (key === 'quotaActivity.sample') return [vars.count, vars.pp, vars.tokens].join(' / ');
    if (key === 'quotaActivity.perPoint') return vars.tokens;
    return null;
  };
  get('[data-om-metric="quota"]').click();
  assert.equal(get('[data-qa-capacity-total]').textContent.trim(), '≈ 3130M Token');
  assert.equal(get('[data-qa-sample]').textContent.split(' · ').at(-1), '93 / 10.491722 / 328.22M');
  assert.equal(get('.om-qa-rate').textContent, '31.3M');
  assert.equal(get('[data-qa-equiv="gemini-4-neon"]').textContent, '≈ 3000M Token');
  assert.match(get('[data-qa-sample]').title, /328,220,415/);
  cap.tokensPerPp = 1;
  ctrl.setQuotaLedger(data.quotaLedger);
  assert.equal(get('.om-qa-rate').textContent, '0.000001M');
  ctrl.destroy();
});

test('a single quota day keeps every native range and subview when switching quota and Token back and forth', () => {
  const data = activityFixture();
  const reading = { totalPp: 51.227588, estimated: false, resetCrossed: true, slots: [] };
  data.quotaLedger.byPool[pool].dailyMap = { '2026-12-14': reading };
  const { ctrl, get } = activityPage(data);
  const views = {
    day: { daily_classic: 'data-om-v-daily-classic', daily_1: 'data-om-v-microbars', daily_2: 'data-om-v-daily-bento', daily_slots_line: 'data-qa-mode' },
    week: { weekly_1: 'data-om-v-weekly-list', weekly_2: 'data-om-v-weekly-runway' },
    month: { pulse: 'data-om-hm-month-envelope', ridgeline: 'data-om-hm-ridge-svg', dial: 'data-om-hm-dial-svg' },
    year: { yearly_1: 'data-om-v-yearly-trio', yearly_2: 'data-om-v-yearly-bento' },
    all: { cum_1: 'data-om-hm-cum-ruler', cum_2: 'data-om-v-cum-milestones', cum_3: 'data-om-v-cum-slicer', cum_4: 'data-om-v-cum-buckets' }
  };
  for (const [range, entries] of Object.entries(views)) {
    get('[data-om-hm-range="' + range + '"]').click();
    for (const [id, marker] of Object.entries(entries)) {
      const selector = range === 'month' ? 'data-om-hm-month-view-btn' : 'data-om-v-subview';
      get('[' + selector + '="' + id + '"]').click();
      for (const metric of ['tokens', 'quota', 'tokens']) {
        get('[data-om-metric="' + metric + '"]').click();
        assert.equal(get('[data-om-hm-range="' + range + '"]').getAttribute('aria-selected'), 'true');
        assert.ok(get('[' + marker + ']'), metric + ' / ' + id);
        assert.equal(get('[data-om-quota-pool]')?.value === pool, metric === 'quota');
      }
    }
  }
  ctrl.destroy();
});

test('weekly capacity shows only this pool under quota, clears old totals on pool switch or sign-out, and tolerates older bridges', () => {
  const fixture = activityFixture();
  fixture.quotaLedger.byPool[pool].weeklyCapacity = {
    startDayYmd: '2026-11-22', priceDate: today, matchedPp: 20, pricedPp: 10, unmatchedPp: 2, matchedTokens: 2000000,
    tokensPerPp: 100000, approxTotalTokens: 10000000, intervals: 3, models: [{ modelKey: 'gemini-4-neon', equivalentTokens: 5000000 }]
  };
  fixture.quotaLedger.byPool[thirdParty].weeklyCapacity = { matchedPp: 0, intervals: 0, models: [] };
  const { get, ctrl } = activityPage(fixture);
  assert.equal(get('[data-qa-capacity]'), null);
  get('[data-om-metric="quota"]').click();
  assert.match(get('[data-qa-capacity-total]').textContent, /10M Token/);
  assert.equal(get('[data-qa-coverage]').getAttribute('data-qa-coverage'), '45.5');
  assert.equal(get('[data-qa-sample]').parentNode.tagName, 'summary');
  assert.notEqual(get('[data-qa-caveat]').parentNode.tagName, 'details');
  delete fixture.quotaLedger.byPool[pool].weeklyCapacity.pricedPp;
  ctrl.setQuotaLedger(fixture.quotaLedger);
  assert.equal(get('[data-qa-coverage]').getAttribute('data-qa-coverage'), '');
  assert.doesNotMatch(get('[data-qa-coverage]').textContent, /NaN/);
  Object.assign(fixture.quotaLedger.byPool[pool].weeklyCapacity, { matchedPp: 180, pricedPp: 180, unmatchedPp: 0 });
  ctrl.setQuotaLedger(fixture.quotaLedger);
  assert.equal(get('[data-qa-coverage]').getAttribute('data-qa-coverage'), '100');
  assert.match(get('[data-qa-equiv="gemini-4-neon"]').textContent, /5M Token/);
  const select = get('[data-om-quota-pool]');
  select.value = thirdParty;
  select.fire('change');
  assert.equal(get('[data-qa-capacity-total]'), null);
  assert.equal(get('[data-qa-equiv]'), null);
  assert.ok(get('[data-qa-insufficient]'));
  ctrl.setQuotaLedger(null);
  assert.equal(get('[data-qa-capacity]'), null);
  ctrl.setQuotaLedger(activityFixture().quotaLedger);
  assert.equal(get('[data-qa-capacity]'), null);
  ctrl.destroy();
});

test('weekly capacity excludes the 5h window and reports unpriced writes without substituting input rates', () => {
  const opts = localState();
  const s = snap(1, 1);
  s.pools[pool].buckets['5h'] = { ...s.pools[pool].buckets.weekly };
  ledger.ingestHostQuotaSnapshotToLedger(s, opts);
  capacitySample(opts, [[2, .9]], [[2, 'gemini-4-neon', { cacheCreationInputTokens: 1200 }]]);
  assert.equal(summary(opts, { windowKey: '5h' }).byPool[pool].weeklyCapacity, undefined);
  const estimate = summary(opts).byPool[pool].weeklyCapacity;
  assert.equal(estimate.approxTotalTokens, 12000);
  assert.equal(estimate.pricedPp, 0);
  assert.deepEqual(estimate.models, []);
});

test('weekly estimates and split weights ignore external IDs, reserved provider slots and calls billed outside the quota', async () => {
  const opts = localState();
  opts.customModelsFile = path.join(opts.stateDir, 'providers.json');
  fs.writeFileSync(opts.customModelsFile, JSON.stringify({
    providers: [{ id: 'test', models: [{ id: 'gpt-6.3-astra', slot: 1650, label: 'Astra' }] }],
    retiredPricing: [{ id: 'retired', slot: 1649 }]
  }), { mode: 0o600 });
  const local = 'gemini-4-neon';
  const ext = { inputTokens: 5000, modelLabel: 'Gemini 4 Neon', agentRole: 'subagent' };
  capacitySample(opts, [[0, 1], [7, .9]], [
    [1, 'custom-hermes-node-gpt-6-3-astra-abc-medium', { ...ext, modelExactId: 'MODEL_PLACEHOLDER_M532' }],
    [2, 'cv-0123456789abcdef0123', ext],
    [2, local, { ...ext, externalModel: true }],
    [3, 'MODEL_PLACEHOLDER_M1650', ext],
    [4, 'MODEL_PLACEHOLDER_M1649', ext],
    [5, local, { ...ext, billingSource: 'byok' }],
    [5, local, { ...ext, billingSource: 'overage' }],
    [7, local, { inputTokens: 1000 }]
  ]);
  const out = summary(opts);
  const day = out.byPool[pool].dailyMap[today];
  assert.deepEqual(day.slots.map(s => s.pp), [0, 10, 0, 0]);
  assert.equal(day.subagentTokenSharePct, 0);
  assert.deepEqual(out.tokenSlots[today], [10000, 1000, 0, 0]); // local Token view includes native non-subscription calls
  assert.equal(out.byPool[pool].weeklyCapacity.approxTotalTokens, 10000);
  const viaWorker = await require('../lib/meter-collector').getQuotaLedger({
    accountScopeKey: account, startDayYmd: today, endDayYmd: today, customModelsFile: 'untrusted.json'
  }, { ...opts, agDir: opts.stateDir });
  assert.equal(viaWorker.byPool[pool].weeklyCapacity.approxTotalTokens, 10000);
});

test('weekly price estimates accept the alternate cache creation field and a recorded one-hour write', () => {
  const opts = localState();
  capacitySample(opts, [[0, 1], [1, .9]], [
    [1, 'claude-opus-5-5', { inputTokens: 200, cacheCreationTokens: 800, cache_creation: { ephemeral_1h_input_tokens: 800 } }]
  ], thirdParty);
  const cap = summary(opts).byPool[thirdParty].weeklyCapacity;
  assert.equal(cap.approxTotalTokens, 10000);
  assert.equal(cap.models.find(m => m.modelKey === 'claude-sonnet-5-5').equivalentTokens, 20000);
});

test('live BYOK markers survive parsing without copying credentials and subagent flags match the billing center', () => {
  const core = require('../lib/meter-core');
  const opts = localState();
  const name = 'gemini-4-neon';
  const marked = [{ authMode: 'api_key' }, { personalApiKeyUsed: true }, { billingSource: 'byok' },
    { billingSource: 'payg' }, { billingSource: 'ai_credits' }, { isOverage: true }];
  const extras = marked.map((tag, i) => {
    const row = { ...tag, transient: 'discard-me', chatModel: { model: name, responseId: 'test-' + i,
      usage: { inputTokens: 9900, outputTokens: 23 } } };
    const parsed = core.parseGeneratorCall(row, 'sample');
    assert.ok(!JSON.stringify(parsed).includes('discard-me'));
    return [2, name, { ...parsed, timestamp: at(2) }];
  });
  capacitySample(opts, [[0, 1], [4, .9]], [
    ...extras, [4, name, { uncachedInput: 200, cacheWriteTokens: 50, isSubagent: true }],
    [4, name, { inputTokens: 200, subagentId: 'agent' }], [4, name, { inputTokens: 200, subagentType: 'browser' }],
    [4, name, { inputTokens: 200, source: 'subagent' }], [4, name, { inputTokens: 200 }]
  ]);
  const item = summary(opts).byPool[pool];
  assert.equal(item.weeklyCapacity.approxTotalTokens, 10000);
  assert.equal(item.dailyMap[today].subagentTokenSharePct, 80);
});

test('a pending account switch never claims a boundary slot or issues a CLI query', async t => {
  const opts = localState();
  const email = 'boundary@example.invalid';
  const manager = {
    getOverviewState: () => ({ accounts: [{ email, isActive: true }], switchInProgress: true, activeAccountEmail: email }),
    isSwitchInFlight: () => true
  };
  t.mock.method(require('../lib/meter-accounts'), 'getSharedAccountsManager', () => manager);
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true, directBackupAccountQuotaQueryEnabled: true }, opts);
  let reads = 0;
  await collector.refreshQuotaLedgerBoundary({ dayYmd: today, slotIdx: 1 }, {
    ...opts, getOrigins: () => ['http://127.0.0.1:42881'], fetchQuota: () => { reads++; }
  });
  assert.equal(reads, 0);
  assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
  assert.equal((await collector.runQuotaSnapshot({ ...opts, manager, dryRun: true })).ok, false);
});

test('IDE background quota work pins daemon authentication to its chosen live origin', async t => {
  const localApi = require('../lib/local-api');
  const { createIdeBridge } = require('../lib/ide-bridge');
  let captured;
  t.mock.method(collector, 'startQuotaBoundaryClock', options => {
    captured = options;
    return () => {};
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-ide-'));
  const origin = 'http://127.0.0.1:43321';
  const requests = [];
  fs.writeFileSync(path.join(root, 'hub_test.json'), JSON.stringify({
    httpPort: 43321, csrfToken: 'fixture-local', pid: process.pid
  }));
  fs.writeFileSync(path.join(root, 'ls_test.json'), JSON.stringify({
    httpPort: 43322, csrfToken: 'fixture-other', pid: process.pid
  }));
  const bridge = createIdeBridge({ daemonDir: root, isPidAlive: pid => pid === process.pid, connect: async opts => {
    assert.equal(opts.allowDaemonFallback, false);
    assert.ok(!await opts.resolveCsrfToken('http://127.0.0.1:43322'));
    return localApi.connect({ ...opts, authBootstrap: null, sessionFetch: async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, origin);
      if (endpoint.pathname === '/') return { status: 404, text: async () => '' };
      requests.push([endpoint.pathname, init.headers['x-codeium-csrf-token']]);
      return { status: 200, text: async () => '{}' };
    } });
  } });
  t.after(() => bridge.dispose());
  const client = await captured.connect({ origin });
  assert.equal(client.origin, origin);
  await client.call('GetUserStatus', {});
  assert.deepEqual(requests, [['/exa.language_server_pb.LanguageServerService/GetUserStatus', 'fixture-local']]);
  await assert.rejects(captured.connect({ origin: 'https://example.invalid' }));
});


test('weekly estimates align price dates for the entire model mix across a tariff change', () => {
  const opts = localState();
  const flash = 'gemini-3.8-flash';
  const neon = 'gemini-4-neon';
  capacitySample(opts, [[1, 1], [2, .9], [4, .8]], [
    [2, flash, { inputTokens: 1000 }], [4, neon, { inputTokens: 1000 }]
  ]);
  const amounts = endDayYmd => Object.fromEntries(summary(opts, { endDayYmd })
    .byPool[pool].weeklyCapacity.models.map(r => [r.modelKey, r.equivalentTokens]));
  assert.equal(amounts('2026-12-31')[flash], 25000);
  assert.equal(amounts('2027-01-01')[flash], 15000);
  assert.equal(amounts('2027-01-01')[neon], 7500);
});

test('weekly estimates suppress coarse or poorly covered samples and require enough priced drops', () => {
  const h = 'gemini-4-hydrogen';
  function evaluate(rows, calls, decimals = 0) {
    const opts = localState();
    capacitySample(opts, rows, calls.map(([hour, inputTokens, model]) => [hour, model || h, { inputTokens }]));
    readDb(opts, db => db.prepare('UPDATE quota_boundary_snapshots SET precision_decimals=?').run(decimals), true);
    return summary(opts).byPool[pool].weeklyCapacity;
  }
  const first = [[1, 1], [2, .99]];
  for (const cap of [
    evaluate(first, [[2, 100]]), evaluate([[1, 1], [2, .9]], [[2, 1000]]),
    evaluate([...first, [3, .96]], [[2, 100], [3, 300]]),
    evaluate([...first, [3, .95], [4, .89]], [[2, 100], [3, 400]]),
    evaluate([[1, 1], [2, .94], [3, .87]], [[2, 1000]], 2)
  ]) {
    assert.equal(cap.approxTotalTokens, null);
    assert.deepEqual(cap.models, []);
  }
  const enough = evaluate([...first, [3, .95]], [[2, 100], [3, 400]]);
  assert.equal(enough.approxTotalTokens, 10000);
  assert.equal(enough.models.find(x => x.modelKey === h).equivalentTokens, 10000);
  const mixed = evaluate([...first, [3, .95], [4, .89]], [[2, 100], [3, 400], [4, 600, 'gemini-unknown']]);
  assert.equal(mixed.approxTotalTokens, 10000);
  assert.deepEqual(mixed.models, []);
});

test('weekly prices use native billed model tiers outside the display list and skip corrupt intervals', () => {
  const model = 'gemini-3.1-pro-preview';
  const opts = localState();
  capacitySample(opts, [[0, 1], [1, .8]], [[1, model, { inputTokens: 200000, cacheTokens: 1 }]]);
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.equal(cap.pricedPp, 20);
  assert.equal(cap.models.find(r => r.modelKey === 'gemini-4-neon').equivalentTokens,
    Math.round(200001 * 5 * (200000 * 4 + .4) / (200000 * 3 + .15)));
  for (const bad of [{ outputTokens: -1 }, { inputTokens: -1, cacheTokens: 100 },
    { inputTokens: Number.MAX_SAFE_INTEGER + 1 }, { inputTokens: 'bad', outputTokens: 4 }]) {
    const data = localState();
    capacitySample(data, [[0, 1], [3, .9], [4, .8]], [
      [1, model, { inputTokens: 100 }], [2, model, bad], [4, model, { inputTokens: 120 }]
    ]);
    const report = summary(data);
    const capacity = report.byPool[pool].weeklyCapacity;
    assert.deepEqual([capacity.matchedTokens, capacity.matchedPp, capacity.unmatchedPp], [120, 10, 10]);
    assert.deepEqual(report.tokenSlots, {});
    assert.equal(report.tokenStartDayYmd, undefined);
    assert.equal(report.tokenEndDayYmd, undefined);
    assert.equal(report.byPool[pool].dailyMap[today].subagentTokenSharePct, null);
  }
});

test('reset precision follows the new cycle slot and never labels an observed zero as estimated', () => {
  const prev = step(null, sample(14, .2, at(15), { sampledAtMs: at(14, 55) })).nextCursor;
  const late = step(prev, sample(23, .8)).slotDeltas;
  assert.deepEqual(late, [{ dayYmd: today, slotIdx: 3, deltaPp: 20, estimated: true, resetCrossed: true }]);
  const early = step(null, sample(10, .1, at(15))).nextCursor;
  const full = step(early, sample(15, 1, at(50), { sampledAtMs: at(15, 5) })).slotDeltas[0];
  assert.deepEqual([full.deltaPp, full.estimated, full.resetCrossed], [0, false, true]);
});

test('oneof quota summaries distinguish omitted fractions from explicit exhaustion', async () => {
  const opts = localState();
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true }, opts);
  const first = await collector.fetchQuotaSnapshotFromHost(fixture(at(1), .5, opts));
  const empty = fixture(at(2), 0, opts);
  delete empty.quotaSummary.response.groups[0].buckets[0].remainingFraction;
  await collector.fetchQuotaSnapshotFromHost(empty);
  await collector.fetchQuotaSnapshotFromHost(fixture(at(3), 0, opts));
  const out = summary(opts, { accountScopeKey: first.accountScopeKey, startDayYmd: '2026-12-18' });
  assert.equal(Object.values(out.byPool[pool].dailyMap).reduce((n, d) => n + d.totalPp, 0), 50);
  assert.deepEqual(readDb(opts, db => db.prepare('SELECT remaining_fraction AS f FROM quota_boundary_snapshots ORDER BY sampled_at_ms')
    .all().map(row => row.f)), [.5, 0]);
});

test('token averages count recorded idle days but leave unqueried days and quota gaps blank', () => {
  const data = activityFixture();
  Object.assign(data.quotaLedger, { tokenSlots: { [today]: [70, 0, 0, 0] }, tokenStartDayYmd: '2026-12-13', tokenEndDayYmd: today });
  const { ctrl, get, all } = activityPage(data);
  get('[data-om-v-subview="daily_slots_line"]').click();
  get('[data-qa-inspect="0"]').fire('focus');
  assert.match(get('[data-qa-reading="mean"]').textContent, /10$/);
  get('[data-qa-mode="trend"]').click();
  get('[data-qa-span="14"]').click();
  assert.equal(all('[data-qa-point]').length, 28);
  ctrl.destroy();
});


test('profile reads only 30 days of call payloads, retaining older quota and fetching comparison dates on demand', async () => {
  const opts = localState();
  const old = '2026-10-01';
  const stamp = Date.parse(old + 'T12:00:00Z');
  const history = { accountScopeKey: account, model: 'gemini-4-neon', inputTokens: 42, source: 'cli', timestamp: stamp };
  storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts: [{ key: 'old', value: history }] });
  ledger.ingestHostQuotaSnapshotToLedger(snap(0, 1, { fetchedAtMs: stamp - 5000 }), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(1, .95, { fetchedAtMs: stamp + 5000 }), opts);
  storage.archiveOldSqliteLedgerCallsSync(opts.ledgerJsonPath, { nowMs: at(0), retentionDays: 1 });
  const cold = new DatabaseSync(storage.getPricingLedgerColdArchivePath(opts.ledgerJsonPath));
  try {
    cold.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<20000)
      INSERT INTO calls(call_key, account_scope_key, timestamp, payload)
      SELECT 'old-'||n, ?, ?, ? FROM seq`).run(account, stamp - 86400000, JSON.stringify(history));
  } finally { cold.close(); }
  const { loadProfileQuotaLedger } = require('../src/renderer/insights-and-views');
  const queries = [];
  const result = await loadProfileQuotaLedger({ scope: account, source: 'cli', get: query => {
    queries.push(query);
    return ledger.queryQuotaPeriodSummary({ ...opts, endDayYmd: today, ...query });
  } });
  assert.equal(result.byPool[pool].dailyMap[old].totalPp, 5);
  assert.deepEqual(result.tokenSlots, {});
  assert.equal(result.tokenStartDayYmd, '2026-11-20');
  assert.equal(result.tokenEndDayYmd, today);
  assert.equal(queries.length, 1);
  const { get, ctrl } = activityPage({ ...activityFixture(), quotaLedger: result });
  get('[data-om-v-subview="daily_slots_line"]').click();
  get('[data-qa-compare-date]').value = old;
  get('[data-qa-add-date]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(queries.length, 2);
  assert.equal(queries[1].startDayYmd, old);
  assert.equal(queries[1].endDayYmd, old);
  assert.equal(queries[1].tokenSource, 'cli');
  get('[data-qa-inspect="2"]').fire('focus');
  assert.match(get('[data-qa-reading="' + old + '"]').textContent, /42$/);
  ctrl.destroy();
});

test('unreadable cold rows never become observed zeros or confident capacity estimates', () => {
  const opts = localState();
  capacitySample(opts, [[1, 1], [2, .9]], [[2, 'gemini-4-neon', { inputTokens: 10 }]]);
  fs.writeFileSync(storage.getPricingLedgerColdArchivePath(opts.ledgerJsonPath), 'broken archive');
  const out = summary(opts);
  assert.equal(out.byPool[pool].dailyMap[today].totalPp, 10);
  assert.equal(out.byPool[pool].weeklyCapacity?.approxTotalTokens ?? null, null);
  assert.equal(out.tokenStartDayYmd, undefined);
  assert.deepEqual(out.tokenSlots, {});
  assert.equal(summary(localState()).tokenStartDayYmd, undefined);
});


test('billing provenance tags and whole-percent float artifacts cannot inflate weekly estimates', () => {
  const { parseGeneratorCall } = require('../lib/meter-core');
  const model = 'gemini-4-neon';
  const opts = localState();
  const markers = [{ requestSource: 'pay_as_you_go' }, { authSource: 'ai_credits' },
    { billingSource: 'subscription', quotaModel: 'payg_usage' }, { metadata: { billingSource: 'credits' } },
    { billingSource: 'external' }, { billingSource: 'subscription', personalApiKeyUsed: true },
    { billingSource: 'subscription', credentialType: 'api_key' },
    { billingSource: 'subscription', endpoint: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', apiEndpoint: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', endpoint: 'https://cloudcode-pa.googleapis.com',
      apiServerUrl: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', metadata: { credentialType: 'apikey' } },
    { chatModel: { billingSource: 'subscription', metadata: { endpoint: 'https://generativelanguage.googleapis.com' } } },
    { chatModel: { billingSource: 'overage' } }, { chatModel: { authMode: 'api_key' } },
    { chatModel: { quota_info: { is_payg: true } } }, { modelInfo: { auth_source: 'byok' } },
    { billingSource: 'subscription', personal_api_key_used: true }, { request_source: 'ai_credits' }];
  const ignored = markers.map((tag, i) => {
    const call = parseGeneratorCall({ ...tag, chatModel: { ...tag.chatModel, model,
      responseId: 'call' + i, usage: { inputTokens: 9000, outputTokens: 10 } } }, 'sample');
    return [1, model, { ...call, timestamp: at(1) }];
  });
  capacitySample(opts, [[0, .58], [2, .57]], [...ignored, [2, model, { inputTokens: 100 }]]);
  readDb(opts, db => db.prepare('UPDATE quota_boundary_snapshots SET precision_decimals=5').run(), true);
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.equal(cap.matchedTokens, 100);
  assert.equal(cap.approxTotalTokens, null);
});


test('the desktop watcher reuses only a current local sender on its own loopback origin', async () => {
  const localApi = require('../lib/local-api');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const start = src.indexOf('const quotaWindows = new Set();');
  const end = src.indexOf('\n}', src.indexOf('async function connectLocalQuotaWindow(', start));
  assert.ok(start > 0 && end > start);
  const origin = 'http://127.0.0.1:42204';
  const remoteOrigin = 'http://127.0.0.1:42205';
  const local = { getURL: () => origin + '/workspace' };
  const remote = { getURL: () => remoteOrigin, remote: true };
  const reads = [];
  const requireLocalApi = () => ({ ...localApi, connect: opts => {
    assert.equal(opts.allowDaemonFallback, false);
    return localApi.connect({ ...opts, authBootstrap: null, sessionFetch: async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, origin);
      if (endpoint.pathname === '/') return { status: 200, text: async () => '<html></html>' };
      reads.push(init.headers['x-codeium-csrf-token']);
      return { status: 200, text: async () => '{}' };
    } });
  } });
  const harness = require('node:vm').runInNewContext(src.slice(start, end + 2)
    + '\n({ quotaWindows, localQuotaWindows, connectLocalQuotaWindow })', {
    require: requireLocalApi, normalizeLoopbackOrigin: localApi.normalizeLoopbackOrigin,
    getWindowWebContents: w => w.sender, isRemoteSenderSession: wc => wc.remote,
    buildSenderOriginAuthOptions: ({ sender }, expected) => ({
      getCapturedCsrfToken: raw => sender === local && raw === expected ? 'fixture-local' : null
    }),
    createSenderCsrfResolver: () => undefined
  });
  harness.quotaWindows.add({ sender: remote });
  harness.quotaWindows.add({ sender: local });
  assert.deepEqual(Array.from(harness.localQuotaWindows(), item => item.origin), [origin]);
  await assert.rejects(harness.connectLocalQuotaWindow({ origin: remoteOrigin }));
  const client = await harness.connectLocalQuotaWindow({ origin });
  await client.call('GetUserStatus', {});
  assert.deepEqual(reads, ['fixture-local']);
  local.isDestroyed = () => true;
  await assert.rejects(harness.connectLocalQuotaWindow({ origin }));
  assert.equal(harness.localQuotaWindows().length, 0);
});

test('a pending restart elsewhere in the account overview protects the still active old account', async t => {
  const email = 'probe@example.invalid';
  const next = 'next@example.invalid';
  const state = {
    accounts: [{ email, isActive: true, pendingManualRestart: false }, { email: next, isActive: false, pendingManualRestart: true }],
    switchInProgress: false, activeAccountEmail: email, pendingRestartTargetEmail: next, pendingManualRestart: true
  };
  const manager = { getOverviewState: () => state, isSwitchInFlight: () => false };
  t.mock.method(require('../lib/meter-accounts'), 'getSharedAccountsManager', () => manager);
  const opts = localState();
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true, directBackupAccountQuotaQueryEnabled: true }, opts);
  let reads = 0;
  for (const manual of [true, false]) {
    state.pendingManualRestart = manual;
    await collector.refreshQuotaLedgerBoundary({ dayYmd: today, slotIdx: 0 }, {
      ...opts, getOrigins: () => ['http://127.0.0.1:42209'], fetchQuota: () => { reads++; }
    });
    assert.equal(reads, 0);
    assert.equal((await collector.runQuotaSnapshot({ ...opts, manager, dryRun: true })).ok, false);
  }
});


test('deriving a weekly budget retains multi-day plateaus without extrapolating from a minority of observations', () => {
  const daily = localState();
  const model = 'gemini-4-neon';
  capacitySample(daily, [[0, .9], [24, .9], [48, .89]], [
    [12, model, { inputTokens: 600 }], [35, model, { inputTokens: 400 }]
  ]);
  const cap = summary(daily, { endDayYmd: '2026-12-21' }).byPool[pool].weeklyCapacity;
  assert.equal(cap.matchedTokens, 1000);
  assert.equal(cap.matchedPp, 1);
  const partial = localState();
  capacitySample(partial, [[0, 1], [3, .91], [5, .86], [6, .8]], [
    [5, 'gemini-4-flash', { inputTokens: 500 }], [6, model, { inputTokens: 600 }]
  ]);
  const mixed = summary(partial).byPool[pool].weeklyCapacity;
  assert.equal(mixed.approxTotalTokens, 10000);
  assert.deepEqual([mixed.unmatchedPp, mixed.matchedPp, mixed.pricedPp], [9, 11, 6]);
  assert.deepEqual(mixed.models, []);
});

test('date-only legacy calls have no slot and cannot be aligned to a drop at the SQLite UTC-midnight fallback', () => {
  const opts = { ...localState(), tzOffsetMinutes: 480 };
  const item = { accountScopeKey: account, model: 'gemini-4-neon', date: today };
  const calls = { d: { ...item, inputTokens: 9900 }, precise: { ...item, inputTokens: 100, timestamp: at(-3) } };
  fs.writeFileSync(opts.ledgerJsonPath, JSON.stringify({ calls }));
  assert.deepEqual(summary(opts).tokenSlots[today], [100, 0, 0, 0]);
  storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, {
    upserts: Object.entries(calls).map(([key, value]) => ({ key, value }))
  });
  ledger.ingestHostQuotaSnapshotToLedger(snap(-4, 1), opts);
  ledger.ingestHostQuotaSnapshotToLedger(snap(1, .9), opts);
  const out = summary(opts);
  assert.deepEqual(out.tokenSlots[today], [100, 0, 0, 0]);
  assert.deepEqual(out.byPool[pool].dailyMap[today].slots.map(s => s.pp), [10, 0, 0, 0]);
  assert.equal(out.byPool[pool].weeklyCapacity.approxTotalTokens, 1000);
  assert.equal(JSON.parse(fs.readFileSync(opts.ledgerJsonPath, 'utf8')).calls.d.inputTokens, 9900);
});

test('a repeated response can acquire durable billing, external and agent flags without more tokens', () => {
  const { parseGeneratorCall } = require('../lib/meter-core');
  for (const [flag, key, value] of [[{ authMode: 'api_key' }, 'billingSource', 'personal_api_key'],
    [{ billingSource: 'credits' }, 'billingSource', 'overage'], [{ externalModel: true }, 'externalModel', true],
    [{ subagentId: 'child' }, 'agentRole', 'subagent']]) {
    const opts = localState();
    const record = (extra, input = 9900) => {
      const raw = { ...extra, chatModel: { responseId: 'same-response', model: 'gemini-4-neon',
        usage: { inputTokens: input, outputTokens: 23 } } };
      const parsed = parseGeneratorCall(raw, 'same-cascade');
      const entry = { ...parsed, stepIndex: 1, accountScopeKey: account, accountAttributionConfidence: 'session_window_verified',
        timestamp: at(3), date: today, created_at: new Date(at(3)).toISOString(), dateSource: 'transcript' };
      return collector.recordModelCalls([entry], { agDir: opts.stateDir, useSqlite: true });
    };
    assert.ok(record({}).ok);
    assert.equal(record(flag).changed, true, key);
    assert.ok(record({ billingSource: 'subscription' }, 10000).ok);
    const rows = readDb(opts, db => db.prepare('SELECT payload FROM calls').all().map(r => JSON.parse(r.payload)));
    assert.equal(rows.length, 1);
    assert.equal(rows[0][key], value, key);
    assert.equal(rows[0].inputTokens, 10000);
    assert.equal(record(flag, 10000).changed, false);
  }
});

test('a stale unrelated save cannot opt the user back into scheduled reads', () => {
  const opts = localState();
  const save = args => collector.savePluginSettings(args, opts);
  assert.ok(save({ scheduledQuotaSnapshotEnabled: true, quotaSnapshotGranularity: 'daily' }).ok);
  const old = collector.loadCustomPlanSettings(opts.stateDir, { readOnly: true });
  assert.equal(old.uiPreferences.scheduledQuotaSnapshotEnabled, true);
  assert.ok(save({ scheduledQuotaSnapshotEnabled: false, quotaSnapshotGranularity: '6h' }).ok);
  old.uiPreferences.heatPreset = 'red';
  assert.ok(collector.saveCustomPlanSettings(old, opts.stateDir));
  const prefs = collector.loadCustomPlanSettings(opts.stateDir, { readOnly: true }).uiPreferences;
  assert.equal(prefs.scheduledQuotaSnapshotEnabled, false);
  assert.equal(prefs.quotaSnapshotGranularity, '6h');
  assert.equal(prefs.heatPreset, 'red');
});

test('a different process changing snapshot granularity cannot relabel a non-midnight slot as midnight', () => {
  let now = at(5, 30), granularity = '6h', next;
  const seen = [];
  const clock = ledger.scheduleNextBoundaryTimer({
    nowFn: () => now, tzOffsetMinutes: 0, granularity: () => granularity,
    setTimer(fn) { next = fn; return fn; }, clearTimer() {},
    onBoundaryDue(info) { seen.push(info.slotIdx); }
  });
  granularity = 'daily';
  now = at(6) + 5000;
  next();
  assert.deepEqual(seen, []);
  granularity = '6h';
  now = at(12) + 5000;
  next();
  assert.deepEqual(seen, [2]);
  clock.dispose();
});

test('legacy zero usage does not become estimated consumption', () => {
  const opts = localState();
  fs.writeFileSync(path.join(opts.stateDir, 'daily_usage_compare_v1.json'), JSON.stringify({ schemaVersion: 1, accounts: {
    [account]: { days: { [today]: { quota: { [pool]: { weekly: { pp: 0 } } } } } }
  } }));
  ledger.ingestHostQuotaSnapshotToLedger(snap(25, .9), opts);
  assert.equal(summary(opts).byPool[pool].dailyMap[today]?.estimated ?? false, false);
});


test('historical previews are local and an explicit selection retries an empty reply without discarding keyboard focus', async () => {
  const data = activityFixture();
  const old = '2026-11-14';
  const calls = [];
  const led = data.quotaLedger;
  delete led.tokenSlots;
  delete led.byPool[pool].dailyMap[old].subagentTokenSharePct;
  led.tokenStartDayYmd = '2026-11-20';
  led.loadDay = async date => {
    calls.push(date);
    if (calls.length === 1) return null;
    return { accountScopeKey: account, tokenStartDayYmd: date, tokenEndDayYmd: date,
      tokenSlots: { [date]: [0, 7, 0, 2] }, byPool: { [pool]: { dailyMap: { [date]: { subagentTokenSharePct: 33 } } } } };
  };
  const { ctrl, get } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  ctrl.setSubview('day', 'daily_classic');
  const query = '[data-om-hm-cell="true"][data-date="' + old + '"]';
  const cell = get(query);
  cell.fire('mouseenter');
  cell.focus();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
  cell.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [old]);
  cell.click();
  cell.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [old, old]);
  assert.ok(get(query) === cell);
  assert.ok(cell.ownerDocument.activeElement === cell);
  assert.match(get('[data-quota-share]').textContent, /33%/);
  cell.fire('mouseleave');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  ctrl.destroy();
});

test('async ledger mount preserves the previous page in the non-default pool', () => {
  const data = activityFixture();
  const ledger = data.quotaLedger;
  delete data.quotaLedger;
  ledger.byPool[thirdParty].dailyMap['2025-11-01'] = { totalPp: 16, slots: [] };
  const { ctrl, get } = activityPage(data, { activityMetric: 'quota', activityPool: thirdParty, pageOffset: -1 });
  ctrl.setQuotaLedger(ledger);
  assert.equal(get('[data-om-quota-pool]').value, thirdParty);
  assert.equal(ctrl.getState().pageOffset, -1);
  assert.equal(get('[data-date="2025-11-01"]').getAttribute('data-level'), '3');
  ctrl.destroy();
});

test('collapsed weekly estimates identify excluded usage and refuse nonfinite totals', () => {
  const data = activityFixture();
  const cap = data.quotaLedger.byPool[pool].weeklyCapacity = { approxTotalTokens: Infinity, unmatchedPp: 4, models: [] };
  const { ctrl, get } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  assert.ok(!get('[data-qa-capacity-total]'));
  assert.equal(get('[data-qa-insufficient]').parentNode.tagName, 'summary');
  cap.approxTotalTokens = 2000000;
  ctrl.setQuotaLedger(data.quotaLedger);
  const title = get('[data-qa-capacity-total]').parentNode;
  assert.equal(title.tagName, 'summary');
  assert.ok(title.querySelector('[data-qa-excluded]'));
  ctrl.destroy();
});

test('relative labels suppress floating point tails and Arabic time ranges use dynamic direction isolation', () => {
  const data = activityFixture();
  const days = data.quotaLedger.byPool[pool].dailyMap;
  for (const day of Object.values(days)) day.totalPp = 0.1 + 0.2;
  const { ctrl, get } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  get('[data-om-hm-palette-toggle="true"]').click();
  get('[data-quota-scale="quantile"]').click();
  assert.match(get('[data-om-hm-lvl-range="1"]').textContent, /0\.3%/);
  assert.match(get('[data-quota-range="1"]').getAttribute('data-range-label'), /0\.3%/);
  ctrl.setLang('ar');
  get('[data-om-hm-cell="true"][data-date="' + today + '"]').click();
  assert.match(get('[data-quota-slot="0"]').children[0].textContent, /\u206600–06\u2069/);
  ctrl.destroy();
});


test('wall clock slots stay on local boundaries on both DST changes', () => {
  const code = `
    const ledger = require('./lib/meter-quota-ledger');
    const slots = [new Date(2026, 2, 8), new Date(2026, 10, 1)].map(date => {
      const s = ledger.resolveLocalDayAndSlot(+date);
      return [(s.slotEndMs - s.slotStartMs) / 3600000, new Date(s.slotEndMs).getHours()];
    });
    process.stdout.write(JSON.stringify(slots));
  `;
  const result = require('node:child_process').execFileSync(process.execPath, ['-e', code], {
    cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, TZ: 'America/New_York' }
  });
  assert.deepEqual(JSON.parse(result), [[5, 6], [7, 6]]);
});

test('quota-snapshot export accepts one explicit account and never falls back to a different identity', () => {
  const { stateDir } = localState();
  const exportFrom = (...args) => require('node:child_process').spawnSync(process.execPath, [
    path.join(__dirname, '..', 'cli.js'), 'quota-snapshot', '--export', '--state-dir', stateDir, ...args
  ], { encoding: 'utf8', timeout: 15000, env: { ...process.env, AG_METER_STATE_DIR: stateDir, AG_CONTEXT_VIEWER_STATE_DIR: stateDir } });
  const email = 'history@example.invalid';
  for (const arg of ['--account', '-a']) {
    const result = exportFrom(arg, email);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).accountScopeKey, collector.buildAccountScopeKey(email));
    assert.ok(!result.stdout.includes(email));
  }
  for (const name of ['--account=', '-a=']) {
    const invalid = exportFrom(name + email);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /未知或无效参数/);
    assert.doesNotMatch(invalid.stdout, /accountScopeKey|no_active_account/);
  }
  for (const args of [['--account', '  '], ['--account', email, '-a', 'other@example.invalid']]) {
    assert.equal(exportFrom(...args).status, 1);
  }
});

test('a disabled mirror cannot hide an authoritative weekly reading, but duplicate active windows remain ambiguous', async () => {
  const opts = localState();
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true }, opts);
  for (const [hour, flags] of [[1, { disabled: true }], [2, { noPermission: true }], [3, {}]]) {
    const input = fixture(at(hour), .9 - .01 * hour, opts);
    const buckets = input.quotaSummary.response.groups[0].buckets;
    buckets.unshift({ ...buckets[0], ...flags, remainingFraction: .2 });
    await collector.fetchQuotaSnapshotFromHost(input);
  }
  const result = readDb(opts, db => db.prepare('SELECT remaining_fraction AS f FROM quota_boundary_snapshots ORDER BY sampled_at_ms').all());
  assert.deepEqual(result.map(r => r.f), [.89, .88]);
});

test('an omitted resetTime cannot erase a known boundary or extend pricing across a reset', () => {
  const opts = localState();
  storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts: [10, 12].map((hour, i) => ({
    key: 'reset-' + i, value: { accountScopeKey: account, timestamp: at(hour),
      model: 'gemini-4-neon', inputTokens: (i + 1) * 1000 }
  })) });
  for (const [hour, left, reset] of [[9, .8, 12], [11, .78, null], [13, .75, 180]]) {
    const raw = snap(hour, left);
    raw.pools[pool].buckets.weekly.resetAtMs = reset && at(reset);
    assert.ok(ledger.ingestHostQuotaSnapshotToLedger(raw, opts).ok);
  }
  const result = summary(opts).byPool[pool];
  assert.equal(result.dailyMap[today].totalPp, 27);
  assert.equal(result.dailyMap[today].resetCrossed, true);
  assert.equal(result.weeklyCapacity.matchedPp, 2);
  // Pre-upgrade raw samples with a gap must also exclude the reset.
  readDb(opts, db => db.prepare('UPDATE quota_boundary_snapshots SET reset_at_ms=NULL WHERE sampled_at_ms=?').run(at(11)), true);
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedTokens, 1000);
});

test('incomplete same-pool history falls back to the observed slot without distorting weights', () => {
  for (const broken of ['payload', 'count']) {
    const opts = localState();
    const upserts = [2, 8].map((hour, i) => ({ key: 'row' + i, value: { accountScopeKey: account,
      timestamp: at(hour), model: 'gemini-4-neon', inputTokens: !i || broken === 'payload' ? 1200 : -1 } }));
    assert.ok(storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, { upserts }).ok);
    if (broken === 'payload') readDb(opts, db => db.prepare("UPDATE calls SET payload='{' WHERE call_key='row1'").run(), true);
    assert.ok(ledger.ingestHostQuotaSnapshotToLedger(snap(1, .9), opts).ok);
    assert.ok(ledger.ingestHostQuotaSnapshotToLedger(snap(9, .8), opts).ok);
    const day = summary(opts).byPool[pool].dailyMap[today];
    assert.equal(day.slots[0].pp, 0, broken);
    assert.equal(day.slots[1].pp, 10);
    assert.equal(day.slots[1].estimated, true);
  }
});

test('Claude one-hour writes survive parsing and duplicate merges before mixed-model pricing', () => {
  const { parseGeneratorCall } = require('../lib/meter-core');
  const opts = localState();
  const record = (model, usage, extra = {}) => {
    const raw = { ...extra, chatModel: { responseId: model, model, usage } };
    const entry = { ...parseGeneratorCall(raw, 'mixed-' + model), stepIndex: 1, accountScopeKey: account,
      accountAttributionConfidence: 'session_window_verified', timestamp: at(3), date: today,
      created_at: new Date(at(3)).toISOString(), dateSource: 'transcript' };
    return collector.recordModelCalls([entry], { agDir: opts.stateDir, useSqlite: true });
  };
  const opus = 'claude-opus-5-5';
  const sonnet = 'claude-sonnet-5-5';
  const write = { cacheCreationInputTokens: 1000, inputTokens: 0 };
  assert.ok(record(opus, write).ok);
  assert.equal(record(opus, { ...write, cache_creation: { ephemeral_1h_input_tokens: 1000 } }).changed, true);
  assert.equal(record(opus, write).changed, false);
  for (const old of [0, 200]) {
    assert.equal(record(opus, { ...write, cacheCreationInputTokens: 200,
      cache_creation: { ephemeral_1h_input_tokens: old } }).changed, false);
  }
  assert.ok(record(sonnet, { inputTokens: 1000 }).ok);
  capacitySample(opts, [[1, 1], [4, .9]], [], thirdParty);
  const cap = summary(opts).byPool[thirdParty].weeklyCapacity;
  assert.deepEqual(cap.models.map(m => m.equivalentTokens), [33333, 16667]);
  assert.equal(cap.matchedTokens, 2000);
  // Two incompatible splits for the same total are not a price sample.
  // Replaying either one cannot silently clear the ambiguity.
  assert.equal(record(opus, { ...write, cache_creation: { ephemeral_1h_input_tokens: 0 } }).changed, true);
  assert.equal(record(opus, { ...write, cache_creation: { ephemeral_1h_input_tokens: 1000 } }).changed, false);
  const conflict = summary(opts).byPool[thirdParty].weeklyCapacity;
  assert.equal(conflict.matchedTokens, 2000);
  assert.equal(conflict.pricedPp, 0);
  assert.deepEqual(conflict.models, []);
});

test('float32 whole percentages need the same repeated evidence as integer percentages', () => {
  const opts = localState();
  capacitySample(opts, [[0, Math.fround(.58)], [2, Math.fround(.56)]], [[1, 'gemini-4-neon', { inputTokens: 1000 }]]);
  readDb(opts, db => db.prepare('UPDATE quota_boundary_snapshots SET precision_decimals=5').run(), true);
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.approxTotalTokens, null);
});

test('a disabled mirror in a later group cannot overwrite a valid sample', async () => {
  const opts = localState();
  collector.savePluginSettings({ scheduledQuotaSnapshotEnabled: true }, opts);
  const input = fixture(at(2), .79, opts);
  const groups = input.quotaSummary.response.groups;
  groups.push({ ...groups[0], disabled: true, buckets: [{ ...groups[0].buckets[0], remainingFraction: 1 }] });
  await collector.fetchQuotaSnapshotFromHost(input);
  const values = readDb(opts, db => db.prepare('SELECT remaining_fraction AS f FROM quota_boundary_snapshots').all());
  assert.deepEqual(values.map(row => row.f), [.79]);
});


test('both live boundary clocks exclude remote and self origins and authenticate only the requested local hub', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  const primary = 'http://127.0.0.1:41261';
  const secondary = 'http://127.0.0.1:41262';
  const remote = 'http://127.0.0.1:41263';
  const self = 'http://127.0.0.1:41264';
  const start = src.indexOf('function liveQuotaProbeOptions(');
  const end = src.indexOf('\n}', start);
  assert.ok(start > 0 && end > start);
  const bindings = [...src.matchAll(/server\.once\('close', require\('\.\/meter-collector'\)\.startQuotaBoundaryClock\(([\s\S]*?)\)\);/g)];
  assert.equal(bindings.length, 2);
  for (const [index, match] of bindings.entries()) {
    const api = { origin: primary, call() { throw Error('No live calls'); } };
    const hooks = vm.runInNewContext(src.slice(start, end + 2) + '\n' + match[1], {
      api, currentOrigins: [remote, primary, secondary, ...(index ? [self] : [])],
      cdpBridgeMgr: { isRemoteOrigin: value => value === remote }, getBridgeOrigin: () => self,
      normalizeLoopbackOrigin: require('../lib/local-api').normalizeLoopbackOrigin,
      resolveDaemonHubForOrigin: value => value === secondary ? 'fixture-only' : null,
      connect: async opts => {
        assert.equal(opts.origin, secondary);
        assert.equal(opts.allowDaemonFallback, false);
        assert.equal(await opts.resolveCsrfToken(secondary), 'fixture-only');
        assert.ok(!await opts.resolveCsrfToken(primary));
        return { origin: opts.origin };
      }
    });
    assert.deepEqual(Array.from(hooks.getOrigins()), [primary, secondary]);
    assert.equal(await hooks.connect({ origin: primary }), api);
    assert.equal((await hooks.connect({ origin: secondary })).origin, secondary);
    for (const origin of [remote, self, 'https://example.invalid']) await assert.rejects(hooks.connect({ origin }));
  }
});

test('desktop boundary clock still starts and stops when powerMonitor is unavailable', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const start = src.indexOf('      if (!disposeQuotaClock) {');
  const end = src.indexOf('\n      }', start);
  const shutdown = src.indexOf('      disposeQuotaClock?.();');
  assert.ok(start > 0 && end > start && shutdown > end);
  let started = 0, stopped = 0;
  const host = vm.createContext({
    disposeQuotaClock: null, connectLocalQuotaWindow() {},
    require(name) {
      if (name === 'electron') return { get powerMonitor() { throw Error('unavailable'); } };
      return { startQuotaBoundaryClock(opts) {
        assert.equal(opts.powerMonitor, undefined);
        started++;
        return () => stopped++;
      } };
    }
  });
  for (let n = 0; n < 2; n++) vm.runInContext(src.slice(start, end + 8), host);
  assert.equal(started, 1);
  vm.runInContext(src.slice(shutdown, src.indexOf('\n', src.indexOf('disposeQuotaClock = null;', shutdown))), host);
  assert.equal(stopped, 1);
  assert.equal(host.disposeQuotaClock, null);
});


test('future Token slots do not count as zeros in the time series or its 7-day mean', () => {
  const data = activityFixture();
  const slots = { [today]: [70, 0, 0, 0], '2026-12-18': [70, 0, 60, 60] };
  Object.assign(data.quotaLedger, { tokenSlots: slots, tokenStartDayYmd: '2026-12-13', tokenEndDayYmd: today });
  const { ctrl, get, all } = activityPage(data, {}, 8);
  get('[data-om-v-subview="daily_slots_line"]').click();
  assert.equal(all('[data-qa-point="today"]').length, 2);
  get('[data-qa-inspect="2"]').fire('focus');
  assert.match(get('[data-qa-reading="today"]').textContent, /—$/);
  assert.match(get('[data-qa-reading="mean"]').textContent, /10$/);
  get('[data-qa-mode="trend"]').click();
  assert.equal(all('[data-qa-point]').length, 26);
  ctrl.destroy();
});

test('profile remount keeps the span, series, compared dates and weekly estimate disclosure', () => {
  const data = activityFixture();
  data.quotaLedger.byPool[pool].weeklyCapacity = { matchedTokens: 12000, matchedPp: 10, pricedPp: 10,
    intervals: 4, approxTotalTokens: 120000, tokensPerPp: 1200, startDayYmd: '2026-11-22', priceDate: today };
  let page = activityPage(data);
  const press = () => page.get('[data-om-v-subview="daily_slots_line"]').click();
  press();
  page.get('[data-om-metric="quota"]').click();
  page.get('[data-qa-compare-date]').value = '2026-12-11';
  page.get('[data-qa-add-date]').click();
  page.get('[data-qa-mode="trend"]').click();
  page.get('[data-qa-span="30"]').click();
  page.get('[data-qa-toggle="0"]').click();
  const disclosure = page.get('[data-qa-capacity]');
  disclosure.open = true;
  disclosure.fire('toggle');
  const state = page.ctrl.getState();
  page.ctrl.destroy();
  page = activityPage(data, state);
  press();
  assert.equal(page.get('[data-qa-span="30"]')?.getAttribute('aria-pressed'), 'true');
  assert.equal(page.get('[data-qa-toggle="0"]').getAttribute('aria-pressed'), 'false');
  assert.equal(page.get('[data-qa-capacity]').open, true);
  assert.equal(page.all('[data-qa-point]').length, 90);
  page.get('[data-qa-mode="compare"]').click();
  assert.ok(page.get('[data-qa-remove="2026-12-11"]'));
  page.ctrl.destroy();
});

test('a rejected quota schedule save restores the controls and informs the user', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const start = src.indexOf('  let scheduledQuotaSnapshotEnabled = false;');
  const end = src.indexOf('\n  }', src.indexOf('  async function changeQuotaSnapshotSetting(', start));
  assert.ok(start > 0 && end > start);
  const messages = [];
  const sandbox = vm.createContext({
    userActionSeq: 0, t: key => key, syncHostSettingsUi() {},
    showNativeSettingsToast: value => messages.push(value),
    saveSettingsPayloadBridge: async () => { throw Error('disconnected'); }
  });
  vm.runInContext(src.slice(start, end + 4), sandbox);
  await sandbox.changeQuotaSnapshotSetting('scheduledQuotaSnapshotEnabled', true);
  assert.deepEqual(messages, ['prefs.saveError']);
  assert.equal(vm.runInContext('quotaSnapshotSaving || scheduledQuotaSnapshotEnabled', sandbox), false);
});

function writeOldQuota(opts, entries) {
  const tq = require('../lib/meter-task-quota');
  const history = tq.buildTaskQuotaHistoryPayload({ s1: entries });
  const filename = path.join(opts.stateDir, tq.TASK_QUOTA_HISTORY_FILE);
  fs.writeFileSync(filename, JSON.stringify(history));
  return filename;
}
function oldQuota(id, t1, t2, f1, f2) {
  const tq = require('../lib/meter-task-quota');
  const norm = (h, f) => tq.normalizeHostQuotaSnapshot({
    fetchedAtMs: at(h), accountScopeKey: account, ok: true, isFresh: true,
    pools: [{ poolKey: pool, sourceType: 'quota_summary_and_configs', buckets: [
      { bucketId: 'gemini-weekly', windowKey: 'weekly', remainingFraction: f, resetAtMs: at(60) }
    ] }]
  }, { nowMs: at(h), accountScopeKey: account });
  const entry = tq.evaluateTaskQuotaDelta({
    startSnapshot: norm(t1, f1), endSnapshot: norm(t2, f2), nowMs: at(t2),
    taskMeta: { taskId: id, sessionId: 's1', poolKey: pool, accountScopeKey: account }
  });
  assert.ok(['observed', 'observed_zero'].includes(entry.windows.weekly.status), entry.windows.weekly.status);
  return entry;
}

test('prior weekly readings use original task endpoints once, not apportioned shares, and stop at the first ledger observation', () => {
  const opts = localState();
  const neon = 'gemini-4-neon';
  capacitySample(opts, [[7, .8], [9, .7]], [
    [1, neon, { inputTokens: 999 }], [2, neon, { inputTokens: 600 }],
    [4, neon, { inputTokens: 400 }], [6, neon, { inputTokens: 1000 }], [8, neon, { inputTokens: 3000 }]
  ]);
  const a = oldQuota('a', 3, 5, 1, .9);
  Object.assign(a.windows.weekly, { status: 'reconciled_real', reconciledFromReal: true,
    attributionKind: 'reconciled_from_real_diff', reasonCode: 'reconciled_real_diff', deltaPp: 3 });
  const dup = structuredClone(a);
  dup.taskId = 'b';
  dup.windows.weekly.deltaPp = 7;
  const file = writeOldQuota(opts, [a, dup, oldQuota('flat', 1, 3, 1, 1),
    oldQuota('c', 5, 7, .9, .8), oldQuota('overlaps', 6, 8, .85, .75), oldQuota('dup', 7, 9, .8, .7)]);
  const before = fs.readFileSync(file, 'utf8');
  const item = summary(opts).byPool[pool];
  const cap = item.weeklyCapacity;
  assert.deepEqual([cap.intervals, cap.priorIntervals, cap.matchedTokens, cap.matchedPp], [3, 2, 5000, 30]);
  assert.equal(cap.approxTotalTokens, 16667);
  assert.equal(cap.models.find(m => m.modelKey === neon).equivalentTokens, 16667);
  assert.equal(item.dailyMap[today].totalPp, 10);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(readDb(opts, db => db.prepare('SELECT COUNT(*) AS n FROM quota_boundary_snapshots').get().n), 2);
  assert.equal(JSON.stringify(cap).includes('s1'), false);
});

test('prior weekly readings can bootstrap a new ledger without treating disconnected gaps as measured usage', () => {
  const opts = localState();
  capacitySample(opts, [[11, .5]], [ [2, 'gemini-4-hydrogen', { inputTokens: 1000 }],
    [4, 'gemini-4-hydrogen', { inputTokens: 99999 }], [6, 'gemini-4-hydrogen', { inputTokens: 1000 }] ]);
  writeOldQuota(opts, [oldQuota('a', 1, 3, 1, .9), oldQuota('b', 5, 7, .8, .7)]);
  const item = summary(opts).byPool[pool];
  assert.deepEqual([item.weeklyCapacity.approxTotalTokens, item.weeklyCapacity.matchedPp, item.weeklyCapacity.priorIntervals], [10000, 20, 2]);
  assert.equal(item.dailyMap[today].totalPp, 0);
  const fixture = activityFixture();
  fixture.quotaLedger.byPool[pool].weeklyCapacity = item.weeklyCapacity;
  const { get, ctrl } = activityPage(fixture);
  get('[data-om-metric="quota"]').click();
  assert.equal(get('[data-qa-prior]').getAttribute('data-qa-prior'), '2');
  assert.equal(get('[data-qa-prior]').parentNode.tagName, 'summary');
  ctrl.destroy();
});

test('prior weekly readings discard ambiguous, estimated, conflicting and post-reset task history', () => {
  const opts = localState();
  capacitySample(opts, [[11, .5]], [[2, 'gemini-4-neon', { inputTokens: 1000 }], [6, 'gemini-4-neon', { inputTokens: 1000 }]]);
  for (const mutate of [
    (e, w) => { w.status = 'estimated'; }, (e, w) => { w.before.source = 'host_user_status'; },
    (e, w) => { w.after.sampledAtMs = null; }, (e, w) => { w.after.bucketId = '5h'; },
    (e, w) => { w.before.resetAtMs = String(at(60)); }, (e, w) => { w.settled = 'false'; },
    (e, w) => { w.before.resetAtMs = at(2); }, (e, w) => { w.after.resetAtMs = at(72); },
    (e, w) => { w.before.remainingFraction = null; }, e => { e.accountSwitched = true; },
    e => { e.accountScopeKey = other; }, e => { e.poolKey = thirdParty; },
    (e, w) => { Object.assign(w, { status: 'reconciled_real', attributionKind: 'reconciled_post_reset_real', reconciledSegment: 'post_reset' }); }
  ]) {
    const a = oldQuota('a', 1, 3, 1, .9);
    mutate(a, a.windows.weekly);
    writeOldQuota(opts, [a]);
    assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedPp, 0, String(mutate));
  }
  const file = writeOldQuota(opts, [oldQuota('a', 1, 3, 1, .9), oldQuota('clash', 1, 3, 1, .8)]);
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedPp, 0);
  fs.writeFileSync(file, '{');
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedPp, 0);
});


test('calendar totals mark estimates and explain why usage across resets can exceed one weekly allowance', () => {
  const fixture = activityFixture();
  fixture.quotaLedger.byPool[pool].dailyMap = {
    '2026-12-12': { totalPp: 90 },
    [today]: { totalPp: 35, resetCrossed: true, estimated: true },
    [tomorrow]: { totalPp: 42 }
  };
  const { get, ctrl } = activityPage(fixture);
  get('[data-om-metric="quota"]').click();
  ctrl.setSubview('day', 'daily_2');
  assert.equal(get('[data-qa-month-total="2026-12"]')?.textContent, '≈ 125%');
  assert.equal(get('[data-qa-month-total="2026-11"]')?.textContent, '—');
  assert.ok(get('[data-qa-accrual]'));
  ctrl.setRange('year');
  assert.match(get('[data-qa-period-total]').textContent, /≈ 125%$/);
  assert.ok(get('[data-qa-accrual]'));
  ctrl.destroy();
});

test('matching plateaus cross the task and ledger boundary without losing early tokens', () => {
  for (const first of [3, 4]) {
    const opts = localState();
    capacitySample(opts, [[first, .9444], [6, .9244]], [
      [2, 'gemini-4-neon', { inputTokens: 600 }], [5, 'gemini-4-neon', { inputTokens: 400 }]
    ]);
    writeOldQuota(opts, [oldQuota('flat', 1, 3, .9444, .9444)]);
    const cap = summary(opts).byPool[pool].weeklyCapacity;
    assert.deepEqual([cap.matchedTokens, cap.matchedPp, cap.approxTotalTokens], [1000, 2, 50000]);
    const changed = oldQuota('other-cycle', 1, 3, .9444, .9444);
    changed.windows.weekly.before.resetAtMs = changed.windows.weekly.after.resetAtMs = at(4);
    writeOldQuota(opts, [changed]);
    assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedTokens, 400);
  }
});

test('coarse task observations carry calls over short idle gaps and reject disconnected single steps', () => {
  const opts = localState();
  const entries = [], calls = [], disconnected = [];
  for (let i = 0; i < 5; i++) {
    const h = i * 6, balance = (100 - i) / 100;
    entries.push(oldQuota('flat-' + i, h, h + 1, balance, balance),
      oldQuota('step-' + i, h + 2, h + 3, balance, (99 - i) / 100));
    calls.push([h + 1, 'gemini-4-neon', { inputTokens: 900 }], [h + 3, 'gemini-4-neon', { inputTokens: 100 }]);
    disconnected.push(oldQuota('solo-' + i, h + 2, h + 3, (90 - 2 * i) / 100, (89 - 2 * i) / 100));
  }
  capacitySample(opts, [[31, .70]], calls);
  writeOldQuota(opts, entries);
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.deepEqual([cap.matchedTokens, cap.matchedPp, cap.approxTotalTokens], [5000, 5, 100000]);
  assert.equal(cap.models.find(m => m.modelKey === 'gemini-4-neon').equivalentTokens, 100000);
  writeOldQuota(opts, disconnected);
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.approxTotalTokens, null);
});

test('whole float32 readings compare as integer percentages for real and phantom drops', () => {
  for (const prior of [true, false]) {
    for (const phantom of [true, false]) {
      const opts = localState();
      const [a, b, c] = phantom ? [.90, Math.fround(.90), .84] : [.90, .88, .85].map(Math.fround);
      capacitySample(opts, prior ? [[7, .75]] : [[1, a], [3, b], [5, c]], [
        [2, 'gemini-4-neon', { inputTokens: 600 }], [4, 'gemini-4-neon', { inputTokens: 400 }]
      ]);
      if (prior) writeOldQuota(opts, [oldQuota('a', 1, 3, a, b), oldQuota('b', 3, 5, b, c)]);
      else readDb(opts, db => db.prepare('UPDATE quota_boundary_snapshots SET precision_decimals=5').run(), true);
      const cap = summary(opts).byPool[pool].weeklyCapacity;
      assert.equal(cap.intervals, phantom ? 1 : 2);
      assert.equal(cap.matchedPp, phantom ? 6 : 5);
      assert.equal(cap.approxTotalTokens, phantom ? null : 20000);
      if (!prior) {
        assert.equal(summary(opts).byPool[pool].dailyMap[today].totalPp, phantom ? 6 : 5);
        assert.equal(readDb(opts, db => db.prepare('SELECT remaining_fraction AS f FROM quota_boundary_snapshots ORDER BY sampled_at_ms LIMIT 1 OFFSET 1').get().f), b);
      }
    }
  }
});

test('weekly task estimates work read-only before recording starts and accept host fallback ids', () => {
  for (const json of [true, false]) {
    const opts = localState();
    const model = 'gemini-4-neon';
    if (json) {
      const calls = { a: { timestamp: at(2), accountScopeKey: account, model, inputTokens: 600 },
        b: { timestamp: at(4), accountScopeKey: account, model, inputTokens: 400 } };
      fs.writeFileSync(opts.ledgerJsonPath, JSON.stringify({ calls }));
    } else capacitySample(opts, [], [[2, model, { inputTokens: 600 }], [4, model, { inputTokens: 400 }]]);
    const entries = [oldQuota('a', 1, 3, 1, .97), oldQuota('b', 3, 5, .97, .95)];
    for (const { windows: { weekly: w } } of entries) w.before.bucketId = w.after.bucketId = 'bucket-0';
    const file = writeOldQuota(opts, entries);
    const before = fs.readFileSync(file, 'utf8');
    const raw = json && fs.readFileSync(opts.ledgerJsonPath, 'utf8');
    const item = summary(opts).byPool[pool];
    assert.equal(item?.weeklyCapacity?.approxTotalTokens, 20000);
    const page = activityPage({ ...activityFixture(), quotaLedger: summary(opts) });
    page.get('[data-om-metric="quota"]').click();
    assert.ok(page.get('[data-qa-capacity-total]'));
    page.ctrl.destroy();
    assert.deepEqual(item.dailyMap, {});
    assert.equal(item.weeklyCapacity.priorIntervals, 2);
    assert.deepEqual(summary(opts, { poolKey: thirdParty }).pools, []);
    assert.deepEqual(summary(opts, { windowKey: '5h' }).pools, []);
    assert.deepEqual(summary(opts, { accountScopeKey: other }).pools, []);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    if (json) {
      assert.equal(fs.readFileSync(opts.ledgerJsonPath, 'utf8'), raw);
      assert.equal(fs.existsSync(storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath)), false);
    }
    for (const { windows: { weekly: w } } of entries) w.before.bucketId = w.after.bucketId = 'main-5h';
    writeOldQuota(opts, entries);
    assert.deepEqual(summary(opts).pools, []);
  }
});

test('a stalled profile read leaves no cache hit, retries after backoff and discards stale accounts', async () => {
  const { createProfileQuotaSync } = require('../src/renderer/insights-and-views');
  let clock = 1, version = 1, active = account, calls = 0, held;
  const results = [];
  const query = { scope: 'all', active: '', source: 'all', get: async q => {
    calls++;
    if (calls === 1) return { ok: false };
    if (calls === 3) return new Promise(resolve => { held = resolve; });
    return { ok: true, accountScopeKey: q.accountScopeKey };
  } };
  const sync = createProfileQuotaSync({ query, activeScope: () => active,
    getRevision: () => version, current: () => true, now: () => clock,
    apply: result => results.push(result?.accountScopeKey || null) });
  await Promise.all([sync(), sync()]);
  clock += 14999;
  await sync();
  assert.equal(calls, 1);
  clock++;
  await sync();
  assert.equal(results.at(-1), account);
  await sync();
  assert.equal(calls, 2);
  version++;
  const stale = sync();
  active = other;
  await sync();
  assert.deepEqual(results.slice(-2), [null, other]);
  held({ ok: true, accountScopeKey: account });
  await stale;
  assert.equal(results.at(-1), other);
  active = '';
  await sync();
  clock += 60000;
  await sync();
  assert.equal(results.at(-1), null);
  assert.equal(calls, 4);
});

test('future observations remain blank and cannot skew relative calendar levels', () => {
  const data = activityFixture();
  data.quotaLedger.byPool[pool].dailyMap = {
    '2026-12-16': { totalPp: 1 }, '2026-12-17': { totalPp: 2 },
    '2026-12-18': { totalPp: 3 }, [today]: { totalPp: 4 }, [tomorrow]: { totalPp: 99 }
  };
  const { get, ctrl } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  ctrl.setSubview('day', 'daily_2');
  get('[data-om-hm-palette-toggle="true"]').click();
  get('[data-quota-scale="quantile"]').click();
  const future = get('[data-om-hm-cell][data-date="' + tomorrow + '"]');
  assert.equal(future.disabled, true);
  assert.equal(future.getAttribute('data-observed'), 'false');
  assert.equal(future.getAttribute('data-level'), '0');
  assert.equal(get('[data-date="' + today + '"]').getAttribute('data-level'), '4');
  assert.match(get('[data-om-hm-lvl-range="1"]').textContent, /1%/);
  assert.match(get('[data-quota-range="1"]').getAttribute('data-range-label'), /1%/);
  assert.equal(get('[data-qa-month-total="2026-12"]').textContent, '10%');
  ctrl.destroy();
});

test('older profiles without the activity bundle show a selected calendar for a saved line view', () => {
  const { get, ctrl } = activityPage(activityFixture(), null, 23, true);
  assert.equal(get('[data-om-v-subview="daily_slots_line"]'), null);
  assert.equal(get('[data-om-v-subview="daily_classic"]').getAttribute('aria-pressed'), 'true');
  assert.equal(get('[data-om-v-subbar]').getAttribute('data-active-subview'), 'daily_classic');
  ctrl.destroy();
});

test('an intermediate flat sample keeps a task drop within the maximum sample gap', () => {
  const opts = localState();
  capacitySample(opts, [], [[1, 'gemini-4-neon', { inputTokens: 1000 }],
    [26, 'gemini-4-neon', { inputTokens: 1000 }]]);
  writeOldQuota(opts, [oldQuota('a', 0, 1, 1, .9), oldQuota('b', 24, 27, .9, .8)]);
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.deepEqual([cap.intervals, cap.matchedPp, cap.matchedTokens], [2, 20, 2000]);
});

test('a flat tail cannot legitimize isolated coarse drops with no earlier plateau', () => {
  const opts = localState();
  const entries = [], calls = [];
  for (let i = 0; i < 5; i++) {
    const h = i * 6, after = (89 - i * 2) / 100;
    entries.push(oldQuota('first-' + i, h, h + 1, (90 - i * 2) / 100, after),
      oldQuota('flat-' + i, h + 1, h + 3, after, after));
    calls.push([h + 1, 'gemini-4-neon', { inputTokens: 100 }], [h + 3, 'gemini-4-neon', { inputTokens: 5000 }]);
  }
  capacitySample(opts, [[30, .81]], calls);
  writeOldQuota(opts, entries);
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.equal(cap.approxTotalTokens, null);
  assert.equal(cap.unmatchedPp, 5);
});

test('a missing deadline cannot hide conflicting resets on duplicate task endpoints', () => {
  const opts = localState();
  capacitySample(opts, [[11, .50]], [[2, 'gemini-4-neon', { inputTokens: 1000 }]]);
  const entries = [at(60), null, at(72)].map((reset, i) => {
    const e = oldQuota('dup-' + i, 1, 3, .9, .8);
    e.windows.weekly.before.resetAtMs = e.windows.weekly.after.resetAtMs = reset;
    return e;
  });
  writeOldQuota(opts, entries);
  assert.equal(summary(opts).byPool[pool].weeklyCapacity.matchedPp, 0);
});

test('a damaged call row cannot expose partial token slots or an empty history-only pool', () => {
  const opts = localState();
  const m = 'gemini-4-neon';
  capacitySample(opts, [], [[2, m, { inputTokens: 500 }], [4, m, { inputTokens: 600 }]]);
  writeOldQuota(opts, [oldQuota('a', 1, 3, 1, .9), oldQuota('b', 3, 5, .9, .8)]);
  assert.ok(summary(opts).byPool[pool].weeklyCapacity.approxTotalTokens);
  readDb(opts, db => db.prepare("UPDATE calls SET payload='{' WHERE timestamp=?").run(at(4)), true);
  const out = summary(opts);
  assert.equal(out.ok, true);
  assert.deepEqual(out.tokenSlots, {});
  assert.deepEqual(out.pools, []);
  assert.equal(out.byPool[pool], undefined);
  assert.equal(out.tokenStartDayYmd, undefined);
});

test('all 5 ranges x 15 original author views render natively in quota mode with real data and controls', () => {
  const data = activityFixture();
  const dm = data.quotaLedger.byPool[pool].dailyMap;
  delete dm['2026-12-14'];
  dm['2026-12-12'] = {
    totalPp: 135.5, estimated: false, resetCrossed: true, subagentTokenSharePct: 18,
    slots: [
      { slotIdx: 0, samples: 2, pp: 30 },
      { slotIdx: 1, samples: 2, pp: 45.5, resetCrossed: true },
      { slotIdx: 2, samples: 2, pp: 60 },
      { slotIdx: 3, samples: 1, pp: 0 }
    ]
  };
  const { ctrl, get, all } = activityPage(data);
  get('[data-om-metric="quota"]').click();

  // 1. Day: all 4 subviews
  for (const sub of ['daily_classic', 'daily_1', 'daily_2', 'daily_slots_line']) {
    ctrl.setSubview('day', sub);
    assert.equal(get('[data-om-hm-stage]').getAttribute('data-om-v-active-subview'), sub);
  }
  ctrl.setSubview('day', 'daily_1');
  assert.ok(get('[data-om-v-microbars="true"]'));
  assert.ok(get('[data-om-hm-cell="true"][data-date="2026-12-14"]').classList.contains('is-unobserved'));
  assert.equal(get('[data-om-hm-cell="true"][data-date="2026-12-15"]').classList.contains('is-unobserved'), false);
  assert.equal(get('[data-om-hm-cell="true"][data-date="2026-12-15"]').getAttribute('data-observed'), 'true');

  // 2. Week: weekly_1 + weekly_2 + week detail expansion
  ctrl.setRange('week');
  ctrl.setSubview('week', 'weekly_1');
  assert.ok(get('[data-om-v-weekly-list="true"]'));
  assert.ok(all('[data-om-hm-week-bar="true"]').length >= 1);
  assert.ok(all('[data-quota-day-cell="true"].is-unobserved').length >= 1);
  get('[data-om-hm-week-bar="true"]').click();
  assert.ok(get('[data-om-hm-week-detail="true"]'));
  ctrl.setSubview('week', 'weekly_2');
  assert.ok(get('[data-om-v-weekly-runway="true"]'));
  assert.ok(all('[data-quota-day-cell="true"]').length >= 7);

  // 3. Month: pulse + ridgeline + dial + hybrid/linear/cumulative/alignment + adaptive >100% ceiling + spline breaks
  ctrl.setRange('month');
  assert.ok(get('[data-om-hm-month-shell="true"]'));
  for (const mv of ['pulse', 'ridgeline', 'dial']) {
    get('[data-om-hm-month-view-btn="' + mv + '"]').click();
    assert.equal(get('[data-om-hm-month-shell="true"]').getAttribute('data-om-hm-month-view'), mv);
    if (mv === 'pulse') {
      const envLbl = get('[data-om-hm-month-envelope="true"]').textContent;
      assert.match(envLbl, /%/, 'hybrid envelope uses % ticks');
      assert.doesNotMatch(envLbl, /[KM]\b/, 'never renders Token K/M ticks in quota mode');
      assert.ok(get('[data-om-hm-unobserved-dot="2026-12-14"]'));
      assert.ok(get('[data-om-hm-observed-zero="2026-12-15"]'));
      const splineD = get('[data-om-hm-pulse-line="true"]')?.getAttribute('d') || '';
      assert.ok((splineD.match(/M\s/g) || []).length >= 2, 'pulse spline breaks across unobserved date');
      get('[data-om-hm-month-scale-btn="linear"]').click();
      assert.match(get('[data-om-hm-month-envelope="true"]').textContent, /136%|135/);
      get('[data-om-hm-month-scale-btn="hybrid"]').click();
      get('[data-om-hm-month-toggle="cumulative"]').click();
      assert.ok(get('[data-om-hm-cum-line="true"]'));
      get('[data-om-hm-month-toggle="cumulative"]').click();
    } else if (mv === 'ridgeline') {
      assert.ok(get('[data-om-hm-ridge-svg="true"]'));
      assert.ok(all('[data-om-hm-ridge-line]').length >= 1);
      assert.ok(get('[data-om-hm-unobserved-dot="2026-12-14"]'));
      get('[data-om-hm-month-align-btn="rolling"]').click();
      assert.equal(ctrl.getState().monthAlignMonSun, false);
      get('[data-om-hm-month-align-btn="natural"]').click();
    } else if (mv === 'dial') {
      assert.ok(get('[data-om-hm-dial-svg="true"]'));
      const peaksEl = get('[data-om-hm-dial-peaks="true"]');
      assert.ok(peaksEl);
      const peaksTxt = peaksEl.querySelectorAll('*').map(n => n.textContent || '').join(' ');
      assert.match(peaksTxt, /135\.5%|136%/);
      assert.ok(get('[data-om-hm-unobserved-dot="2026-12-14"]'));
    }
  }
  assert.equal(get('[data-om-hm-summary="true"]').getAttribute('data-summary-observed-days'), '18');

  // 4. Year: yearly_1 + yearly_2 + month-end estimate + month detail
  ctrl.setRange('year');
  ctrl.setSubview('year', 'yearly_1');
  assert.ok(get('[data-om-v-yearly-trio="true"]'));
  assert.match(get('[data-qa-period-total="true"]').textContent, /%/);
  assert.ok(get('[data-qa-year-projected="true"]'));
  get('[data-om-hm-year-month="2026-12"]').click();
  assert.ok(get('[data-om-hm-month-detail="true"]'));
  ctrl.setSubview('year', 'yearly_2');
  assert.ok(get('[data-om-v-yearly-bento="true"]'));
  assert.ok(get('.om-v-hatch'), 'yearly_2 renders observed-pace month-end projection hatch');

  // 5. All: cum_1 + cum_2 + cum_3 (slot/pool/month/week) + cum_4 (5 quota tiers)
  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_1');
  assert.ok(get('[data-om-hm-cum="true"]'));
  assert.ok(get('[data-om-hm-cum-ruler="true"]'));
  const rulerText = get('[data-om-hm-cum-ruler="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
  assert.match(rulerText, /100% \(1w\)/);

  ctrl.setSubview('all', 'cum_2');
  assert.ok(get('[data-om-v-cum-milestones="true"]'));

  ctrl.setSubview('all', 'cum_3');
  assert.ok(get('[data-om-v-cum-slicer="true"]'));
  for (const dim of ['slot', 'pool', 'month', 'week']) {
    get('[data-om-v-slice-dim="' + dim + '"]').click();
    assert.equal(get('[data-om-v-slice-dim="' + dim + '"]').getAttribute('aria-pressed'), 'true');
  }
  assert.ok(all('[data-quota-day-cell="true"]').length >= 1);

  ctrl.setSubview('all', 'cum_4');
  assert.ok(get('[data-om-v-cum-buckets="true"]'));
  for (const b of ['l4', 'l3', 'l2', 'l1', 'zero']) {
    assert.ok(get('[data-om-v-bucket="' + b + '"]'), `cum_4 quota bucket ${b} exists`);
  }
  ctrl.destroy();
});

test('palette drawer quota thresholds validate, preview live across views, handle IME/Escape/Enter, sync events, and persist via collector', async () => {
  const data = activityFixture();
  const { ctrl, get, all, savedHostPayloads, win, CustomEvent } = activityPage(data);
  get('[data-om-metric="quota"]').click();
  get('[data-om-hm-palette-toggle="true"]').click();
  get('[data-quota-scale="custom"]').click();

  const inputs = all('[data-quota-cut]');
  inputs[0].fire('compositionstart');
  inputs[0].value = '99';
  inputs[0].fire('input');
  assert.equal(get('[data-quota-error="true"]').hidden, true);
  inputs[0].fire('compositionend');
  assert.equal(get('[data-quota-error="true"]').hidden, false);
  assert.equal(inputs[0].getAttribute('aria-invalid'), 'true');

  inputs[0].fire('keydown', { key: 'Escape' });
  assert.equal(get('[data-quota-error="true"]').hidden, true);
  assert.equal(inputs[0].value, '5');

  const beforeSaves = savedHostPayloads.length;
  inputs[0].value = '2.5';
  inputs[1].value = '10.25';
  inputs[2].value = '30.5';
  inputs[2].fire('input');
  assert.equal(savedHostPayloads.length, beforeSaves, 'live preview does not persist until apply/Enter');
  assert.equal(get('[data-om-hm-cell="true"][data-date="' + today + '"]').getAttribute('data-level'), '3');
  assert.match(get('[data-om-hm-lvl-range="1"]').textContent, /2\.5%/);

  inputs[2].fire('keydown', { key: 'Enter' });
  await new Promise(r => setImmediate(r));
  assert.equal(savedHostPayloads.length, beforeSaves + 1);
  assert.deepEqual(JSON.parse(JSON.stringify(ctrl.getQuotaHeatThresholdConfig())), { mode: 'custom', thresholdsPct: [2.5, 10.25, 30.5] });

  win.dispatchEvent(new CustomEvent('ag-quota-heatmap-threshold-change', {
    detail: { mode: 'custom', thresholdsPct: [10, 5, 20] }
  }));
  assert.deepEqual([...ctrl.getQuotaHeatThresholdConfig().thresholdsPct], [2.5, 10.25, 30.5]);
  win.dispatchEvent(new CustomEvent('ag-quota-heatmap-threshold-change', {
    detail: { mode: 'custom', thresholdsPct: [3, 12, 24] }
  }));
  assert.deepEqual([...ctrl.getQuotaHeatThresholdConfig().thresholdsPct], [3, 12, 24]);

  get('[data-om-hm-preset="green"]').click();
  assert.equal(ctrl.getState().heatPreset, 'green');
  assert.equal(all('[data-om-hm-legend-lvl]').length, 5);

  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_4');
  const cInputs = all('[data-quota-cut]');
  cInputs[0].value = '1';
  cInputs[1].value = '2';
  cInputs[2].value = '3';
  cInputs[2].fire('input');
  assert.match(get('[data-om-v-bucket="l4"]').querySelector('[data-om-v-bucket-name="true"]').textContent, /≥ 3%/);
  ctrl.destroy();

  const collector = require('../lib/meter-collector');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-quota-thresh-'));
  try {
    // Reject invalid non-increasing thresholds on a fresh store
    const freshBad = collector.savePluginSettings({
      uiPreferences: { quotaHeatThresholdConfig: { mode: 'custom', thresholdsPct: [20, 10, 30] } }
    }, { stateDir: tmpDir });
    assert.equal(freshBad.uiPreferences.quotaHeatThresholdConfig, undefined);
    // Persist valid custom decimal thresholds
    const saved = collector.savePluginSettings({
      uiPreferences: { quotaHeatThresholdConfig: { mode: 'custom', thresholdsPct: [2.5, 10.25, 30.5] } }
    }, { stateDir: tmpDir });
    assert.deepEqual(saved.uiPreferences.quotaHeatThresholdConfig, { mode: 'custom', thresholdsPct: [2.5, 10.25, 30.5] });
    const loaded = collector.getPluginSettings({ stateDir: tmpDir });
    assert.deepEqual(loaded.uiPreferences.quotaHeatThresholdConfig, { mode: 'custom', thresholdsPct: [2.5, 10.25, 30.5] });
    // Invalid update preserves previously saved valid config
    const preserved = collector.savePluginSettings({
      uiPreferences: { quotaHeatThresholdConfig: { mode: 'custom', thresholdsPct: [20, 10, 30] } }
    }, { stateDir: tmpDir });
    assert.deepEqual(preserved.uiPreferences.quotaHeatThresholdConfig, { mode: 'custom', thresholdsPct: [2.5, 10.25, 30.5] });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('quota mode shows sampling-off / empty guidance with settings action while keeping footer and weekly capacity intact', () => {
  let openedSettings = 0;
  const emptyData = {
    dailyMap: {}, todayStr: today,
    quotaLedger: { accountScopeKey: account, pools: [], byPool: {} }
  };
  const { ctrl, get } = activityPage(emptyData, null, 23, false, {
    scheduledQuotaSnapshotEnabled: false,
    onOpenQuotaSettings: () => { openedSettings += 1; }
  });
  get('[data-om-metric="quota"]').click();
  assert.ok(get('[data-qa-sampling-hint="true"]'));
  const btn = get('[data-qa-open-settings="true"]');
  assert.ok(btn);
  btn.click();
  assert.equal(openedSettings, 1);
  assert.ok(get('[data-om-hm-summary="true"]'));
  assert.ok(get('[data-om-hm-legend="true"]'));
  assert.ok(get('[data-om-hm-palette-toggle="true"]'));
  ctrl.destroy();
});

test('quota mode isolates RTL math, reverts invalid draft previews, syncs fresh preset colors, serializes async saves, and prevents Token copy leaks', async () => {
  const data = activityFixture();
  const pendingWrites = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const saveLog = [];
  const saveBridge = (payload) => {
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    saveLog.push(JSON.parse(JSON.stringify(payload)));
    return new Promise((resolve) => {
      pendingWrites.push((res = { ok: true }) => {
        inFlight -= 1;
        resolve(res);
      });
    });
  };
  const { ctrl, get, all, context } = activityPage(data, null, 23, false, { saveBridge });
  get('[data-om-metric="quota"]').click();

  // 1. Async boot restore updates mounted chart before any local edit, without triggering a host write
  assert.equal(context.omQuotaRestoreThresholdConfig({ mode: 'custom', thresholdsPct: [4, 14, 28] }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(ctrl.getQuotaHeatThresholdConfig())), { mode: 'custom', thresholdsPct: [4, 14, 28] });
  assert.equal(saveLog.length, 0);

  // 2. Open drawer: verify cuts label uses (%) not (M), and invalid draft reverts live preview
  ctrl.setSubview('day', 'daily_2');
  get('[data-om-hm-palette-toggle="true"]').click();
  const customRowText = get('[data-om-hm-threshold-custom="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
  assert.match(customRowText, /\(%\)/);
  assert.doesNotMatch(customRowText, /\(M\)/);

  // Switch preset in place (purple -> green) on day range, then preview valid draft -> must use fresh green scale!
  const beforeColor = get('[data-om-hm-cell="true"][data-date="' + today + '"]').getAttribute('data-heat-color');
  get('[data-om-hm-preset="green"]').click();
  const greenL3 = ctrl.getState().effectiveScale[3];
  const greenL4 = ctrl.getState().effectiveScale[4];
  assert.notEqual(greenL3, beforeColor);

  const inputs = all('[data-quota-cut]');
  inputs[0].value = '2';
  inputs[1].value = '10';
  inputs[2].value = '30';
  inputs[2].fire('input');
  const todayCell = get('[data-om-hm-cell="true"][data-date="' + today + '"]');
  assert.equal(todayCell.getAttribute('data-level'), '3');
  assert.equal(todayCell.getAttribute('data-heat-color'), greenL3, 'live preview after preset switch uses fresh green color');
  assert.match(get('[data-om-hm-lvl-range="1"]').textContent, /< 2%/);

  // Typing invalid cut MUST revert live preview back to committed [4, 14, 28]
  inputs[0].value = '20';
  inputs[0].fire('input');
  assert.equal(get('[data-quota-error="true"]').hidden, false);
  assert.match(get('[data-om-hm-lvl-range="1"]').textContent, /< 4%/, 'invalid draft reverts legend/drawer preview to committed scale');
  assert.equal(todayCell.getAttribute('data-level'), '3');
  assert.equal(todayCell.getAttribute('data-heat-color'), greenL3);

  // 3. Serialized writes + userActionSeq + late boot response cannot overwrite active local edit
  const seq0 = context.userActionSeq;
  ctrl.setQuotaHeatThresholdConfig({ mode: 'custom', thresholdsPct: [3, 12, 24] });
  assert.ok(context.userActionSeq > seq0);
  ctrl.setQuotaHeatThresholdConfig({ mode: 'custom', thresholdsPct: [2, 8, 18] });
  assert.equal(maxConcurrent, 1, 'at most one host save in flight at a time');
  assert.equal(saveLog.length, 1);
  // Late boot restore arrives while write is still in flight -> ignored!
  assert.equal(context.omQuotaRestoreThresholdConfig({ mode: 'custom', thresholdsPct: [9, 19, 29] }), false);
  assert.deepEqual([...ctrl.getQuotaHeatThresholdConfig().thresholdsPct], [2, 8, 18]);
  // Finish first write -> queued latest write flushes with [2, 8, 18]
  pendingWrites.shift()({ ok: true });
  await new Promise(r => setImmediate(r));
  assert.equal(saveLog.length, 2);
  assert.deepEqual(saveLog[1].uiPreferences.quotaHeatThresholdConfig.thresholdsPct, [2, 8, 18]);
  assert.equal(maxConcurrent, 1);
  pendingWrites.shift()({ ok: true });
  await new Promise(r => setImmediate(r));
  assert.equal(todayCell.getAttribute('data-heat-color') !== '', true);
  assert.equal(greenL4 !== '', true);

  // 4. Zero Token-unit copy leaks & ≈ + formatting across views
  // daily_1 & daily_2 banners must not say "Total Tokens"
  assert.doesNotMatch(get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' '), /Total Tokens/);
  ctrl.setSubview('day', 'daily_1');
  assert.doesNotMatch(get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' '), /Total Tokens/);
  ctrl.setRange('week');
  ctrl.setSubview('week', 'weekly_2');
  assert.doesNotMatch(get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' '), /Total Tokens/);
  assert.ok(all('[data-quota-day-cell="true"]').every(el => (el.getAttribute('data-heat-color') || '').startsWith('#')));
  ctrl.setRange('year');
  ctrl.setSubview('year', 'yearly_2');
  assert.doesNotMatch(get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' '), /Total Tokens/);
  ctrl.setRange('all');
  ctrl.setSubview('all', 'cum_1');
  const rulerAllTxt = get('[data-om-hm-cum-ruler="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
  assert.match(rulerAllTxt, /10% – 10000%/);
  assert.doesNotMatch(rulerAllTxt, /10M|100B/);
  ctrl.setSubview('all', 'cum_3');
  const waterBannerTxt = get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
  assert.doesNotMatch(waterBannerTxt, /\+≈/, 'estimated delta places ≈ before +');
  assert.match(waterBannerTxt, /≈ \+25%/);
  ctrl.setSubview('all', 'cum_4');
  assert.doesNotMatch(get('[data-om-v-banner="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' '), /Total Tokens/);
  assert.ok(all('[data-quota-day-cell="true"]').every(el => (el.getAttribute('data-heat-color') || '').startsWith('#')));
  for (const b of ['l4', 'l3', 'l2', 'l1', 'zero']) {
    const card = get('[data-om-v-bucket="' + b + '"]');
    assert.ok(card.getAttribute('data-range-label') && card.getAttribute('data-range-label') !== 'undefined');
    assert.ok(card.title && card.title !== 'undefined');
  }

  // 5. Arabic RTL math isolation on drawer rangeLabels, legend, cum_4 buckets, and cum_1 ruler
  ctrl.setLang('ar');
  for (let l = 1; l <= 4; l++) {
    const lbl = get('[data-om-hm-lvl-range="' + l + '"]').textContent;
    assert.ok(lbl.startsWith('\u2066') && lbl.endsWith('\u2069'), `RTL rangeLabel L${l} wrapped in LRI/PDI`);
  }
  for (const b of ['l4', 'l3', 'l2', 'l1']) {
    const bName = get('[data-om-v-bucket="' + b + '"]').querySelector('[data-om-v-bucket-name="true"]').textContent;
    assert.ok(bName.startsWith('\u2066') && bName.endsWith('\u2069'), `RTL cum_4 bucket ${b} wrapped in LRI/PDI`);
  }
  ctrl.setSubview('all', 'cum_1');
  const arRulerTxt = get('[data-om-hm-cum-ruler="true"]').querySelectorAll('*').map(n => n.textContent || '').join(' ');
  assert.ok(arRulerTxt.includes('\u2066100% (1w)\u2069'));
  assert.ok(arRulerTxt.includes('\u206610% – 10000%\u2069'));
  ctrl.destroy();
});

test('same-cycle host replica oscillations never fabricate resets or inflate weekly slot consumption', () => {
  const opts = localState();
  const resetAt = Date.UTC(2026, 11, 26, 21, 46, 52);
  // Real-world Google backend oscillation pattern: same resetAtMs, remainingFraction
  // ping-pongs by ~0.45pp across 20 polls while dropping only 3pp net (0.992 -> 0.962).
  const series = [
    [0, 0.9920], [1, 0.9875], [2, 0.9920], [3, 0.9875], [4, 0.9920],
    [5, 0.9875], [6, 0.9920], [7, 0.9850], [8, 0.9895], [9, 0.9840],
    [10, 0.9885], [11, 0.9800], [12, 0.9845], [13, 0.9750], [14, 0.9795],
    [15, 0.9700], [16, 0.9745], [17, 0.9660], [18, 0.9705], [19, 0.9620]
  ];
  for (const [min, frac] of series) {
    const s = snap(1, frac, { fetchedAtMs: at(1, min) });
    s.pools[pool].buckets.weekly.resetAtMs = resetAt;
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(s, opts).ok, true);
  }
  const day = summary(opts).byPool[pool].dailyMap[today];
  assert.equal(day.resetCrossed, false, 'same resetAtMs oscillations must never mark resetCrossed');
  assert.equal(day.totalPp, 3, 'conservation invariant: total consumed equals (first - min) * 100');
  assert.equal(day.slots[0].pp, 3);
  assert.equal(day.slots[0].resetCrossed, false);

  // Subsequent same-cycle rebound with omitted resetAtMs must preserve the known reset deadline and low-water mark.
  const reboundMissingReset = snap(1, 0.9665, { fetchedAtMs: at(1, 25) });
  reboundMissingReset.pools[pool].buckets.weekly.resetAtMs = null;
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(reboundMissingReset, opts).ok, true);
  const dipBack = snap(1, 0.9620, { fetchedAtMs: at(1, 26) });
  dipBack.pools[pool].buckets.weekly.resetAtMs = resetAt;
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(dipBack, opts).ok, true);
  const after = summary(opts).byPool[pool].dailyMap[today];
  assert.equal(after.totalPp, 3);
  assert.equal(after.resetCrossed, false);
});

test('server rollover lag with unchanged resetAtMs avoids premature double-reset, then resets once on rollover', () => {
  const reset1 = at(10, 0);
  const reset2 = at(15, 0);
  const c0 = step(null, sample(9, 0.95, reset1, { sampledAtMs: at(9, 50) })).nextCursor;
  // 2 seconds past reset1, server still returns reset1 (clock skew / rollover lag)
  const lag = step(c0, sample(10, 0.94, reset1, { sampledAtMs: reset1 + 2000 }));
  assert.deepEqual(lag.slotDeltas, [{ dayYmd: today, slotIdx: 1, deltaPp: 1, estimated: false, resetCrossed: false }]);

  // Path A: server rolls over with new future reset2 -> single reset
  const rolledA = step(lag.nextCursor, sample(10, 0.98, reset2, { sampledAtMs: reset1 + 600000 }));
  assert.equal(rolledA.slotDeltas.length, 1);
  assert.equal(rolledA.slotDeltas[0].resetCrossed, true);
  assert.equal(rolledA.slotDeltas[0].deltaPp, 2);

  // Path B: server rolls over to full untouched cycle with resetAtMs = null -> single reset, next tick is clean
  const rolledB = step(lag.nextCursor, sample(10, 1.0, null, { sampledAtMs: reset1 + 600000 }));
  assert.equal(rolledB.slotDeltas.length, 1);
  assert.equal(rolledB.slotDeltas[0].resetCrossed, true);
  assert.equal(rolledB.slotDeltas[0].deltaPp, 0);
  const afterB = step(rolledB.nextCursor, sample(10, 0.99, reset2, { sampledAtMs: reset1 + 900000 }));
  assert.equal(afterB.slotDeltas[0].resetCrossed, false);
  assert.equal(afterB.slotDeltas[0].deltaPp, 1);

  // Path C: even beyond 5m grace, a tiny same-resetAtMs replica bounce (<=5pp) must NOT fabricate a full cycle reset
  const lateBounce = step(lag.nextCursor, sample(10, 0.945, reset1, { sampledAtMs: reset1 + 600000 }));
  assert.deepEqual(lateBounce.slotDeltas, []);
  assert.equal(lateBounce.nextCursor.cycleMinFrac, 0.94);
  // Whereas a >5pp recovery or full reset past 5m grace with unchanged resetAtMs DOES mark reset
  const lateRealReset = step(lag.nextCursor, sample(10, 1.0, reset1, { sampledAtMs: reset1 + 600000 }));
  assert.equal(lateRealReset.slotDeltas.length, 1);
  assert.equal(lateRealReset.slotDeltas[0].resetCrossed, true);
  assert.equal(lateRealReset.slotDeltas[0].deltaPp, 0);
});

test('cross-slot apportioning anchors at cycleMinTs when an intervening same-cycle rebound crosses a slot boundary', () => {
  const opts = localState();
  const resetAt = at(96);
  // Call happened at 05:58 (slot 0) before the 06:00 boundary; slot 1 had no calls.
  assert.equal(storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, {
    upserts: [{ key: 'pre-boundary', value: { accountScopeKey: account, timestamp: at(5, 58), model: 'gemini-4-neon', totalTokens: 5000 } }]
  }).ok, true);
  for (const [h, m, f] of [[5, 55, 0.900], [6, 1, 0.904], [6, 5, 0.895]]) {
    const s = snap(h, f, { fetchedAtMs: at(h, m) });
    s.pools[pool].buckets.weekly.resetAtMs = resetAt;
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(s, opts).ok, true);
  }
  const day = summary(opts).byPool[pool].dailyMap[today];
  assert.equal(day.totalPp, 0.5);
  assert.equal(day.slots[0].pp, 0.5, 'drop attributed to slot 0 where the call occurred');
  assert.equal(day.slots[1].pp, 0);
});

test('weeklyCapacity upper monotonic envelope eliminates replica-oscillation inflation and keeps exact token/pp ratio', () => {
  const opts = localState();
  const neon = 'gemini-4-neon';
  const resetAt = Date.UTC(2026, 11, 26, 21, 46, 52);
  // True consumption: 0.990 -> 0.950 (4.0pp) across 4 hours, 400,000 tokens -> 100,000 tokens/pp -> 10,000,000 weekly capacity.
  // Interleave repeated -0.45pp replica dips that bounce right back up.
  const calls = [
    [1, 30, 100000],
    [2, 30, 100000],
    [3, 30, 100000],
    [4, 30, 100000]
  ];
  assert.equal(storage.upsertSqliteLedgerCallsSync(opts.ledgerJsonPath, {
    upserts: calls.map(([h, m, tok], i) => ({
      key: 'osc-' + i,
      value: { accountScopeKey: account, timestamp: at(h, m), model: neon, inputTokens: tok }
    }))
  }).ok, true);
  const rawSnaps = [
    [1, 0, 0.99257],
    [1, 10, 0.98807], // idle replica dip (-0.45pp)
    [1, 20, 0.99257], // bounce back (+0.45pp)
    [2, 0, 0.98257],  // real -1pp drop (100k tokens)
    [2, 10, 0.97807], // idle replica dip
    [2, 20, 0.98257], // bounce back
    [3, 0, 0.97257],  // real -1pp drop (100k tokens)
    [3, 10, 0.96807], // idle replica dip
    [3, 20, 0.97257], // bounce back
    [4, 0, 0.96257],  // real -1pp drop (100k tokens)
    [4, 10, 0.95807], // idle replica dip
    [4, 20, 0.96257], // bounce back
    [5, 0, 0.95257]   // real -1pp drop (100k tokens)
  ];
  for (const [h, m, f] of rawSnaps) {
    const s = snap(h, f, { fetchedAtMs: at(h, m) });
    s.pools[pool].buckets.weekly.resetAtMs = resetAt;
    s.pools[pool].buckets.weekly.precisionDecimals = 5;
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(s, opts).ok, true);
  }
  const cap = summary(opts).byPool[pool].weeklyCapacity;
  assert.equal(cap.matchedPp, 4);
  assert.equal(cap.unmatchedPp, 0);
  assert.equal(cap.matchedTokens, 400000);
  assert.equal(cap.tokensPerPp, 100000);
  assert.equal(cap.approxTotalTokens, 10000000);

  // Off-envelope transient dip before real call: [0.90123, 0.88123 (idle dip), 0.89123 (100k tokens)]
  // Endpoints MUST sit on the upper envelope (0.90123 -> 0.89123), never on the off-envelope dip at t1!
  const opts2 = localState();
  assert.equal(storage.upsertSqliteLedgerCallsSync(opts2.ledgerJsonPath, {
    upserts: [{ key: 'after-dip', value: { accountScopeKey: account, timestamp: at(1, 25), model: neon, inputTokens: 100000 } }]
  }).ok, true);
  for (const [m, f] of [[0, 0.90123], [10, 0.88123], [30, 0.89123]]) {
    const s = snap(1, f, { fetchedAtMs: at(1, m) });
    s.pools[pool].buckets.weekly.resetAtMs = resetAt;
    s.pools[pool].buckets.weekly.precisionDecimals = 5;
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(s, opts2).ok, true);
  }
  const cap2 = summary(opts2).byPool[pool].weeklyCapacity;
  assert.equal(cap2.matchedPp, 1);
  assert.equal(cap2.unmatchedPp, 0);
  assert.equal(cap2.matchedTokens, 100000);
  assert.equal(cap2.approxTotalTokens, 10000000);

  // Multi-step same-cycle refund totaling >5pp (0.80 -> 0.83 -> 0.86) must break the run against runMinFrac
  const opts3 = localState();
  assert.equal(storage.upsertSqliteLedgerCallsSync(opts3.ledgerJsonPath, {
    upserts: [
      { key: 'seg1', value: { accountScopeKey: account, timestamp: at(1, 30), model: neon, inputTokens: 150000 } },
      { key: 'seg2', value: { accountScopeKey: account, timestamp: at(4, 30), model: neon, inputTokens: 160000 } }
    ]
  }).ok, true);
  for (const [h, f] of [[1, 0.95], [2, 0.80], [3, 0.83], [4, 0.86], [5, 0.70]]) {
    const s = snap(h, f, { fetchedAtMs: at(h, 0) });
    s.pools[pool].buckets.weekly.resetAtMs = resetAt;
    s.pools[pool].buckets.weekly.precisionDecimals = 5;
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(s, opts3).ok, true);
  }
  const cap3 = summary(opts3).byPool[pool].weeklyCapacity;
  // Run 1 ends at [0.95, 0.80, 0.83] (12pp matched) and Run 2 is [0.86, 0.70] (16pp matched); never swallowed into [0.95 -> 0.86]
  assert.ok(cap3.matchedPp >= 28 && cap3.matchedPp <= 31, `expected segmented matchedPp >= 28, got ${cap3.matchedPp}`);
  assert.equal(cap3.matchedTokens, 310000);
});

test('legacy v1 corrupted quota_slot_ledger heals read-only on query/export and rebuilds atomically on next write', () => {
  const opts = localState();
  const resetAt = Date.UTC(2026, 11, 26, 21, 46, 52);
  // Seed a legacy v1 DB (no quota_ledger_accounting_v2 meta, no cycle_min_* cursor columns)
  // with a prior backfill-only day (2026-12-18) plus corrupted 2026-12-19 slot rows (586%, reset_crossed=1)
  // alongside authentic raw snapshots in quota_boundary_snapshots.
  readDb(opts, db => {
    db.exec(`
      CREATE TABLE calls (
        call_key TEXT PRIMARY KEY, payload TEXT NOT NULL, account_scope_key TEXT,
        date TEXT, timestamp INTEGER, cascade_id_lower TEXT, model_exact_id TEXT,
        response_id TEXT, step_index INTEGER, source TEXT
      );
      CREATE TABLE ledger_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO ledger_meta VALUES ('schema_version', '1');
      CREATE TABLE quota_boundary_snapshots (
        snapshot_id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        day_ymd TEXT NOT NULL, slot_idx INTEGER NOT NULL, trigger_kind TEXT NOT NULL,
        sampled_at_ms INTEGER NOT NULL, remaining_fraction REAL NOT NULL,
        precision_decimals INTEGER NOT NULL DEFAULT 0, reset_at_ms INTEGER, source TEXT NOT NULL
      );
      CREATE TABLE quota_slot_ledger (
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        day_ymd TEXT NOT NULL, slot_idx INTEGER NOT NULL,
        consumed_pp REAL NOT NULL DEFAULT 0, sample_count INTEGER NOT NULL DEFAULT 0,
        start_fraction REAL, end_fraction REAL, min_precision_decimals INTEGER NOT NULL DEFAULT 0,
        estimated INTEGER NOT NULL DEFAULT 0, reset_crossed INTEGER NOT NULL DEFAULT 0,
        first_ts_ms INTEGER, last_ts_ms INTEGER, updated_at_ms INTEGER NOT NULL,
        PRIMARY KEY (account_scope_key, pool_key, window_key, day_ymd, slot_idx)
      );
      CREATE TABLE quota_ledger_cursors (
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        last_ts_ms INTEGER NOT NULL, last_fraction REAL NOT NULL,
        last_reset_at_ms INTEGER, last_precision_decimals INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account_scope_key, pool_key, window_key)
      );
    `);
    // Legacy backfill-only day before first raw snapshot (must be preserved!)
    db.prepare(`INSERT INTO quota_slot_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(account, pool, 'weekly', '2026-12-18', 2, 4.5, 0, null, null, 0, 1, 0, null, null, at(1, 0, 18));
    // Corrupted v1 row on 2026-12-19 claiming 586% and reset_crossed = 1
    db.prepare(`INSERT INTO quota_slot_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(account, pool, 'weekly', today, 0, 586.72, 4, 0.90, 0.88, 5, 1, 1, at(1, 0), at(1, 3), at(1, 3));
    const insSnap = db.prepare(`INSERT INTO quota_boundary_snapshots
      (account_scope_key,pool_key,window_key,day_ymd,slot_idx,trigger_kind,sampled_at_ms,remaining_fraction,precision_decimals,reset_at_ms,source)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    for (const [m, f] of [[0, 0.900], [1, 0.895], [2, 0.900], [3, 0.880]]) {
      insSnap.run(account, pool, 'weekly', today, 0, 'turn', at(1, m), f, 5, resetAt, source);
    }
    db.prepare(`INSERT INTO quota_ledger_cursors VALUES (?,?,?,?,?,?,?)`)
      .run(account, pool, 'weekly', at(1, 3), 0.880, resetAt, 5);
  }, true);

  // 1. Read-only query heals immediately without writing to disk
  const ro = summary(opts, { startDayYmd: '2026-12-18', endDayYmd: today });
  assert.equal(ro.byPool[pool].dailyMap['2026-12-18'].totalPp, 4.5, 'preserves prior backfill-only day');
  assert.equal(ro.byPool[pool].dailyMap[today].totalPp, 2, 'replays raw snapshots cleanly');
  assert.equal(ro.byPool[pool].dailyMap[today].resetCrossed, false);
  const exported = JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: account }));
  assert.equal(exported.slots.find(s => s.day_ymd === today).consumed_pp, 2);
  assert.equal(readDb(opts, db => db.prepare("SELECT value FROM ledger_meta WHERE key='quota_ledger_accounting_v2'").get()), undefined);

  // 2. Next write atomically upgrades cursor schema, rebuilds quota_slot_ledger, and stamps v2
  const rebound = snap(1, 0.884, { fetchedAtMs: at(1, 10) });
  rebound.pools[pool].buckets.weekly.resetAtMs = resetAt;
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(rebound, opts).ok, true);
  readDb(opts, db => {
    assert.equal(db.prepare("SELECT value FROM ledger_meta WHERE key='quota_ledger_accounting_v2'").get().value, '1');
    const row = db.prepare(`SELECT consumed_pp, reset_crossed FROM quota_slot_ledger WHERE day_ymd=?`).get(today);
    assert.deepEqual([row.consumed_pp, row.reset_crossed], [2, 0]);
    const legacyRow = db.prepare(`SELECT consumed_pp FROM quota_slot_ledger WHERE day_ymd='2026-12-18'`).get();
    assert.equal(legacyRow.consumed_pp, 4.5);
    const cur = db.prepare(`SELECT last_fraction, cycle_min_fraction FROM quota_ledger_cursors`).get();
    assert.deepEqual([cur.last_fraction, cur.cycle_min_fraction], [0.884, 0.88]);
  });
});

test('classic 52-week heatmap month axis never skips January on Dec 23..Dec 21 or any month across leap/non-leap years', () => {
  const data = activityFixture();
  data.todayStr = '2026-12-21';
  data.quotaLedger.byPool[pool].dailyMap = {
    '2026-12-20': { totalPp: 9.37, estimated: false, resetCrossed: false, slots: [] },
    '2026-12-21': { totalPp: 8.19, estimated: false, resetCrossed: false, slots: [] }
  };
  const { ctrl, get, all } = activityPage(data);
  ctrl.setLang('zh-CN');
  get('[data-om-metric="quota"]').click();
  const labels = all('.om-hm-month-item').map(el => el.textContent.trim());
  assert.deepEqual(labels, ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']);
  // Also verify every single day of a leap year (2024) and non-leap year (2026) never skips an interior month
  for (const [yr, days] of [[2024, 366], [2026, 365]]) {
    for (let i = 0; i < days; i += 3) {
      const dt = new Date(yr, 0, 1 + i);
      const ymd = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      data.todayStr = ymd;
      ctrl.update(data);
      const mNums = all('.om-hm-month-item').map(el => Number(el.textContent.replace(/[^\d]/g, '')));
      assert.ok(mNums.length >= 11 && mNums.length <= 13, `${ymd}: got ${mNums.join(',')}`);
      for (let k = 1; k < mNums.length; k++) {
        assert.equal(mNums[k], (mNums[k - 1] % 12) + 1, `${ymd}: skipped month between ${mNums[k - 1]} and ${mNums[k]}`);
      }
      const lefts = all('.om-hm-month-item').map(el => parseInt(el.style.left, 10));
      for (let k = 1; k < lefts.length; k++) {
        assert.ok(lefts[k] - lefts[k - 1] >= 42, `${ymd}: month labels overlap at ${lefts[k - 1]} and ${lefts[k]}`);
      }
    }
  }
  ctrl.destroy();
});

test('concurrent v1->v2 writers upgrading quota_ledger_cursors never fail with duplicate column errors', async () => {
  const { Worker } = require('node:worker_threads');
  const opts = localState();
  const resetAt = Date.UTC(2026, 11, 26, 21, 46, 52);
  readDb(opts, db => {
    db.exec(`
      CREATE TABLE calls (
        call_key TEXT PRIMARY KEY, payload TEXT NOT NULL, account_scope_key TEXT,
        date TEXT, timestamp INTEGER, cascade_id_lower TEXT, model_exact_id TEXT,
        response_id TEXT, step_index INTEGER, source TEXT
      );
      CREATE TABLE ledger_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO ledger_meta VALUES ('schema_version', '1');
      CREATE TABLE quota_boundary_snapshots (
        snapshot_id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        day_ymd TEXT NOT NULL, slot_idx INTEGER NOT NULL, trigger_kind TEXT NOT NULL,
        sampled_at_ms INTEGER NOT NULL, remaining_fraction REAL NOT NULL,
        precision_decimals INTEGER NOT NULL DEFAULT 0, reset_at_ms INTEGER, source TEXT NOT NULL
      );
      CREATE TABLE quota_slot_ledger (
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        day_ymd TEXT NOT NULL, slot_idx INTEGER NOT NULL,
        consumed_pp REAL NOT NULL DEFAULT 0, sample_count INTEGER NOT NULL DEFAULT 0,
        start_fraction REAL, end_fraction REAL, min_precision_decimals INTEGER NOT NULL DEFAULT 0,
        estimated INTEGER NOT NULL DEFAULT 0, reset_crossed INTEGER NOT NULL DEFAULT 0,
        first_ts_ms INTEGER, last_ts_ms INTEGER, updated_at_ms INTEGER NOT NULL,
        PRIMARY KEY (account_scope_key, pool_key, window_key, day_ymd, slot_idx)
      );
      CREATE TABLE quota_ledger_cursors (
        account_scope_key TEXT NOT NULL, pool_key TEXT NOT NULL, window_key TEXT NOT NULL,
        last_ts_ms INTEGER NOT NULL, last_fraction REAL NOT NULL,
        last_reset_at_ms INTEGER, last_precision_decimals INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account_scope_key, pool_key, window_key)
      );
    `);
    db.prepare(`INSERT INTO quota_boundary_snapshots
      (account_scope_key,pool_key,window_key,day_ymd,slot_idx,trigger_kind,sampled_at_ms,remaining_fraction,precision_decimals,reset_at_ms,source)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(account, pool, 'weekly', today, 0, 'turn', at(1, 0), 0.90, 5, resetAt, source);
    db.prepare(`INSERT INTO quota_slot_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(account, pool, 'weekly', today, 0, 500, 1, 0.90, 0.90, 5, 1, 1, at(1, 0), at(1, 0), at(1, 0));
    db.prepare(`INSERT INTO quota_ledger_cursors VALUES (?,?,?,?,?,?,?)`)
      .run(account, pool, 'weekly', at(1, 0), 0.90, resetAt, 5);
  }, true);
  const workerCode = `
    const { workerData: d, parentPort } = require('node:worker_threads');
    const api = require(d.src);
    parentPort.postMessage(api.ingestHostQuotaSnapshotToLedger(d.item, d.opts));
  `;
  const runWorker = (min, frac) => new Promise((resolve, reject) => {
    const item = snap(1, frac, { fetchedAtMs: at(1, min) });
    item.pools[pool].buckets.weekly.resetAtMs = resetAt;
    const child = new Worker(workerCode, { eval: true, workerData: { opts, item, src: require.resolve('../lib/meter-quota-ledger') } });
    child.once('error', reject);
    child.once('message', resolve);
    child.once('exit', code => { if (code !== 0) reject(new Error('worker exited ' + code)); });
  });
  const res = await Promise.all([runWorker(2, 0.89), runWorker(3, 0.88), runWorker(4, 0.87)]);
  assert.ok(res.every(r => r && r.ok === true), JSON.stringify(res));
  const day = summary(opts).byPool[pool].dailyMap[today];
  assert.equal(day.resetCrossed, false);
  assert.ok(day.totalPp > 0 && day.totalPp <= 3.0001, `expected <=3pp after v2 heal, got ${day.totalPp}`);
});

test('compact classic heatmap renderHeatmapGrid also renders complete 1月..12月 on 2025-12-23..2026-12-21', () => {
  const vm = require('node:vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'heatmap.js'), 'utf8');
  const mkNode = (tag) => {
    const attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      style: {},
      className: '',
      textContent: '',
      title: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { node.children.push(c); return c; },
      replaceChildren(...cs) { node.children = [...cs]; },
      addEventListener() {}
    };
    return node;
  };
  const colsBox = mkNode('div');
  const monthsBox = mkNode('div');
  const todayDt = new Date(2026, 11, 21);
  const winStart = new Date(2025, 11, 23);
  const pad2 = n => String(n).padStart(2, '0');
  const fmtYmd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const ctx = vm.createContext({
    Intl, Date, Math, Array, Object, Map, Set, Number, String, Boolean, WeakMap,
    document: { createElement: mkNode },
    window: { addEventListener() {}, removeEventListener() {} },
    el: id => (id === 'h-grid-cols' ? colsBox : id === 'h-months' ? monthsBox : null),
    t: k => k,
    currentPanelLanguage: 'zh-CN',
    getPanelDateLocale: () => 'zh-CN',
    ANTIGRAVITY_TOKEN_DATA: { dailyMap: { '2026-12-21': { total: 1e6, input: 1e5, output: 1e5, cache: 8e5 } } },
    computeTimelineWindow: () => ({ today: todayDt, winStart, winEnd: todayDt, totalDays: 364, firstStr: '2026-12-21' }),
    formatLocalYmd: fmtYmd,
    addDays: (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n),
    getEffectiveHeatmapScale: () => ['#eee', '#c6e48b', '#7bc96f', '#239a3b', '#196127'],
    getLvl: v => (v > 0 ? 1 : 0),
    updateSummaryBar: () => {},
    hidePopover: () => {},
    cumLinkedDailyDate: null,
    cumLockedKey: null,
    cumExpandedWeekKey: null,
    state: {},
    syncTokenHistoryFromHost: () => {},
    omHmLoadHeatThresholdConfig: () => ({ mode: 'auto', thresholdsM: [3, 15, 60] }),
    omHmBuildClassicScaleSpec: () => ({ fallbackToAbsolute: true, exactLabels: null, resolveLevel: v => (v > 0 ? 1 : 0) })
  });
  const compactSlice = src.slice(0, src.indexOf('function renderHeatmapWeekly('));
  vm.runInContext(compactSlice + '\nthis.__renderHeatmapGrid = renderHeatmapGrid;', ctx);
  ctx.__renderHeatmapGrid(true);
  const labels = monthsBox.children.map(el => el.textContent.trim());
  assert.deepEqual(labels, ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']);
  const lefts = monthsBox.children.map(el => parseInt(el.style.left, 10));
  for (let i = 1; i < lefts.length; i++) {
    assert.ok(lefts[i] - lefts[i - 1] >= 39, `compact month labels overlap at ${lefts[i - 1]} and ${lefts[i]}`);
  }
});
