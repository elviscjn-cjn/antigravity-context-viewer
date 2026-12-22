'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ledger = require('../lib/meter-quota-ledger');
const storage = require('../lib/meter-storage');
const { applyQuotaSnapshot } = require('../src/renderer/daily-usage-compare');

const ACCOUNT = 'acct_reset_hardening';
const POOL = 'shared_gemini_main';
const SOURCE = 'host_quota_summary';
const DAY = '2026-12-21';

function at(hour, min = 0, day = 21) {
  return Date.UTC(2026, 11, day, hour, min, 0);
}

function makeSample(ts, frac, resetAtMs, extra = {}) {
  return {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT,
    poolKey: POOL,
    windowKey: 'weekly',
    sampledAtMs: ts,
    remainingFraction: frac,
    resetAtMs,
    precisionDecimals: 4,
    ...extra
  };
}

function step(prevCursor, nextSample) {
  return ledger.computeSnapshotTransition({ prevCursor, nextSample, tzOffsetMinutes: 0 });
}

function makeTempState() {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-quota-v3-'));
  return {
    stateDir,
    tzOffsetMinutes: 0,
    ledgerJsonPath: path.join(stateDir, 'pricing_ledger_v1.json')
  };
}

function makeSnap(ts, frac, resetAtMs) {
  return {
    isFresh: true,
    source: SOURCE,
    accountScopeKey: ACCOUNT,
    fetchedAtMs: ts,
    pools: {
      [POOL]: {
        source: SOURCE,
        buckets: {
          weekly: {
            remainingFraction: frac,
            resetAtMs,
            source: SOURCE,
            precisionDecimals: 4
          }
        }
      }
    }
  };
}

test('1. 正常跨重置（上周期 45% + 重置 + 新周期 25%）精确合计 70%，绝不出现 170%/185%', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  const seq = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 50), 0.55, r1),
    makeSample(at(12, 5), 1.0, r2),
    makeSample(at(14, 0), 0.75, r2)
  ];
  let cur = null;
  const deltas = [];
  for (const s of seq) {
    const out = step(cur, s);
    cur = out.nextCursor;
    deltas.push(...out.slotDeltas);
  }
  const totalPp = Number(deltas.reduce((a, d) => a + d.deltaPp, 0).toFixed(4));
  assert.equal(totalPp, 70);
  assert.equal(deltas.filter(d => d.resetCrossed).length, 1);
});

test('2. 跨重置瞬态清零过渡帧（0.55 -> 0.00(new reset) -> 1.00 -> 0.75）不把清空 100% 计为用户消费', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  const seq = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 55), 0.55, r1),
    // Server emits transient 0.0 clearing frame at reset boundary before full 1.0 lands
    makeSample(at(12, 1), 0.0, r2),
    makeSample(at(12, 3), 1.0, r2),
    makeSample(at(15, 0), 0.75, r2)
  ];
  let cur = null;
  const deltas = [];
  for (const s of seq) {
    const out = step(cur, s);
    cur = out.nextCursor;
    deltas.push(...out.slotDeltas);
  }
  const totalPp = Number(deltas.reduce((a, d) => a + d.deltaPp, 0).toFixed(4));
  assert.equal(totalPp, 70, '瞬态清零帧不得制造 +100% 幽灵消费');
});

test('3. 跨重置短间隔滞后旧余额帧（0.55 -> 0.55(new reset) -> 1.00 -> 0.75）不重复计费上周期 45%', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  const seq = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 58), 0.55, r1),
    // New resetAtMs delivered 1 minute later while remainingFraction still holds prior 0.55
    makeSample(at(11, 59), 0.55, r2),
    makeSample(at(12, 2), 1.0, r2),
    makeSample(at(15, 0), 0.75, r2)
  ];
  let cur = null;
  const deltas = [];
  for (const s of seq) {
    const out = step(cur, s);
    cur = out.nextCursor;
    deltas.push(...out.slotDeltas);
  }
  const totalPp = Number(deltas.reduce((a, d) => a + d.deltaPp, 0).toFixed(4));
  assert.equal(totalPp, 70, '新周期首帧滞后旧余额不得被重复按 (1 - 0.55) * 100 计费');
});

test('4. 滞后旧副本 resetAtMs 倒退（regressed）被直接丢弃，不倒退游标也不触发二次假重置', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  let cur = step(null, makeSample(at(11, 50), 0.55, r1)).nextCursor;
  // Clean reset to new cycle with 20% spent -> 20pp
  const resetRes = step(cur, makeSample(at(13, 0), 0.80, r2));
  assert.equal(resetRes.slotDeltas[0].deltaPp, 20);
  assert.equal(resetRes.slotDeltas[0].resetCrossed, true);
  cur = resetRes.nextCursor;

  // Stale old replica arrives with regressed resetAtMs = r1 and old fraction 0.55
  const regressed = step(cur, makeSample(at(13, 2), 0.55, r1));
  assert.equal(regressed.boundaryRecord, null, '滞后旧副本必须被丢弃');
  assert.deepEqual(regressed.slotDeltas, []);
  assert.equal(regressed.nextCursor.resetAtMs, r2, '游标 resetAtMs 不得倒退回旧周期');
  assert.equal(regressed.nextCursor.cycleMinFrac, 0.80);

  // Subsequent normal reading at 0.75 on r2 records only the true 5pp increment (never 25pp!)
  const nextRes = step(regressed.nextCursor, makeSample(at(13, 10), 0.75, r2));
  assert.equal(nextRes.slotDeltas[0].deltaPp, 5);
  assert.equal(nextRes.slotDeltas[0].resetCrossed, false);

  // Mirror verification in daily-usage-compare.js applyQuotaSnapshot()
  const ducState = { version: 1, accounts: {} };
  applyQuotaSnapshot(ducState, makeSnap(at(13, 0), 0.80, r2));
  const regApplied = applyQuotaSnapshot(ducState, makeSnap(at(13, 2), 0.55, r1));
  assert.deepEqual(regApplied, [], 'daily-usage-compare 同样必须拦截 resetAtMs 倒退旧副本');
  assert.equal(ducState.accounts[ACCOUNT].last[`${POOL}|weekly`].resetAtMs, r2);
});

test('5. 满额 100% 顺延窗口（1.0 -> 1.0）不误标 resetCrossed', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  const c0 = step(null, makeSample(at(10, 0), 1.0, r1)).nextCursor;
  const slide = step(c0, makeSample(at(13, 0), 1.0, r2));
  assert.deepEqual(slide.slotDeltas, [], '满额 1.0 -> 1.0 顺延不应伪造跨重置标记');
  assert.equal(slide.nextCursor.resetAtMs, r2);
  assert.equal(slide.nextCursor.cycleMinFrac, 1.0);
});

test('6. v2 已打标但被混写污染的脏账本（2026-12-21 131.42%+47.23% -> 真实 14.82%）由 v3 与一致性哨兵自动自愈', () => {
  const opts = makeTempState();
  const r1 = at(12, 0, 27);
  // 1) Ingest clean realistic raw snapshots across 2026-12-21 (0.8988 -> 0.7506 with oscillations, same resetAtMs)
  const points = [
    [at(0, 10), 0.8988],
    [at(4, 0), 0.8555],
    [at(8, 0), 0.8508],
    [at(11, 30), 0.8256],
    [at(13, 0), 0.8300], // same-cycle oscillation rebound
    [at(15, 0), 0.7845],
    [at(19, 0), 0.7880], // same-cycle oscillation rebound
    [at(23, 30), 0.7506]
  ];
  for (const [ts, f] of points) {
    assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(ts, f, r1), opts).ok, true);
  }

  // 2) Simulate historical v2-marked DB polluted by mixed-version writes (131.42% + 47.23% = 185.97%!)
  const dbPath = storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath);
  const rw = new DatabaseSync(dbPath);
  try {
    // Test Scenario A: DB only has v2 marker (not v3 yet)
    rw.prepare("DELETE FROM ledger_meta WHERE key='quota_ledger_accounting_v3'").run();
    rw.prepare(`UPDATE quota_slot_ledger SET consumed_pp=131.418835, reset_crossed=1 WHERE day_ymd=? AND slot_idx=2`).run(DAY);
    rw.prepare(`UPDATE quota_slot_ledger SET consumed_pp=47.231728, reset_crossed=1 WHERE day_ymd=? AND slot_idx=3`).run(DAY);
  } finally {
    rw.close();
  }

  // Read-only query heals immediately without touching disk
  const roV2 = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(roV2.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 14.82);
  assert.equal(roV2.byPool[POOL].dailyMap[DAY].resetCrossed, false);

  // Next write atomically upgrades to v3 and persists healed slots + v2/v3 markers
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(0, 10, 22), 0.7506, r1), opts).ok, true);
  const roCheck = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(roCheck.prepare("SELECT value FROM ledger_meta WHERE key='quota_ledger_accounting_v2'").get().value, '1');
    assert.equal(roCheck.prepare("SELECT value FROM ledger_meta WHERE key='quota_ledger_accounting_v3'").get().value, '1');
    const sumRow = roCheck.prepare(`SELECT ROUND(SUM(consumed_pp),2) AS s, MAX(reset_crossed) AS rc
      FROM quota_slot_ledger WHERE day_ymd=?`).get(DAY);
    assert.equal(sumRow.s, 14.82);
    assert.equal(sumRow.rc, 0);
  } finally {
    roCheck.close();
  }

  // 3) Test Scenario B: Even AFTER v3 marker exists, a rogue older process pollutes quota_slot_ledger again!
  const rw2 = new DatabaseSync(dbPath);
  try {
    rw2.prepare(`UPDATE quota_slot_ledger SET consumed_pp=131.418835, reset_crossed=1 WHERE day_ymd=? AND slot_idx=2`).run(DAY);
  } finally {
    rw2.close();
  }
  // Consistency sentinel heals read-only query AND export immediately
  const roSentinel = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(roSentinel.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 14.82, '已打 v3 标后被混写污染，哨兵必须在只读查询立即自愈');
  assert.equal(roSentinel.byPool[POOL].dailyMap[DAY].resetCrossed, false);
  const exported = JSON.parse(ledger.exportQuotaLedgerJson({ ...opts, accountScopeKey: ACCOUNT }));
  const expTotal = exported.slots.filter(s => s.day_ymd === DAY).reduce((a, s) => a + s.consumed_pp, 0);
  assert.equal(Number(expTotal.toFixed(2)), 14.82, '导出 JSON 同样由一致性哨兵自愈');

  // Next write atomically heals the persisted rows in-place
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(1, 0, 22), 0.7406, r1), opts).ok, true);
  const roCheck2 = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const sumRow = roCheck2.prepare(`SELECT ROUND(SUM(consumed_pp),2) AS s, MAX(reset_crossed) AS rc
      FROM quota_slot_ledger WHERE day_ymd=?`).get(DAY);
    assert.equal(sumRow.s, 14.82, '写入路径一致性哨兵必须将脏行原地原子修复');
    assert.equal(sumRow.rc, 0);
  } finally {
    roCheck2.close();
  }
});

test('7. 跨重置后 1 分钟 expired && advanced 同时为真的滞后旧余额帧必须被拦截，且不吞掉低消耗旧周期新周期消费', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  // Scenario A: expired && advanced both true at 12:01 (1 min past reset)
  const seqA = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 58), 0.55, r1),
    makeSample(at(12, 1), 0.55, r2), // expired=true AND advanced=true, stale balance 0.55
    makeSample(at(12, 3), 1.0, r2),
    makeSample(at(15, 0), 0.75, r2)
  ];
  let curA = null;
  const deltasA = [];
  for (const s of seqA) {
    const out = step(curA, s);
    curA = out.nextCursor;
    deltasA.push(...out.slotDeltas);
  }
  assert.equal(Number(deltasA.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 70);
  assert.equal(deltasA.filter(d => d.resetCrossed).length, 1);

  // Scenario B: low-spend prior cycle (0.97) + stale 0.97 + 1.0 + 0.97 (3% + 3% = 6%, never swallowed to 3%)
  const seqB = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 58), 0.97, r1),
    makeSample(at(12, 1), 0.97, r2),
    makeSample(at(12, 3), 1.0, r2),
    makeSample(at(14, 0), 0.97, r2)
  ];
  let curB = null;
  const deltasB = [];
  for (const s of seqB) {
    const out = step(curB, s);
    curB = out.nextCursor;
    deltasB.push(...out.slotDeltas);
  }
  assert.equal(Number(deltasB.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 6);

  // Mirror verification in daily-usage-compare.js: stale 0.97 must not lock minFrac to 0.97
  const ducState = { version: 1, accounts: {} };
  applyQuotaSnapshot(ducState, makeSnap(at(9, 0), 1.0, r1));
  applyQuotaSnapshot(ducState, makeSnap(at(11, 58), 0.97, r1));
  applyQuotaSnapshot(ducState, makeSnap(at(12, 1), 0.97, r2)); // deferred stale balance
  applyQuotaSnapshot(ducState, makeSnap(at(12, 3), 1.0, r2));  // clean anchor at 1.0
  const postDrop = applyQuotaSnapshot(ducState, makeSnap(at(14, 0), 0.97, r2));
  assert.equal(postDrop.length, 1);
  assert.equal(Number(postDrop[0].pp.toFixed(4)), 3);
});

test('8. 瞬态清零后连续两帧 0.0 或跳过 1.0 直接采到 0.75 仍精确计费 70%，且真实烧光超 30m 仍准确计 100%', () => {
  const r1 = at(12, 0);
  const r2 = at(12, 0, 28);
  // Two transient 0.0 frames followed by direct 0.75 landing (missed 1.0 frame)
  const seqSkip = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 55), 0.55, r1),
    makeSample(at(12, 1), 0.0, r2),
    makeSample(at(12, 2), 0.0, r2),
    makeSample(at(12, 15), 0.75, r2)
  ];
  let cur = null;
  const deltas = [];
  for (const s of seqSkip) {
    const out = step(cur, s);
    cur = out.nextCursor;
    deltas.push(...out.slotDeltas);
  }
  assert.equal(Number(deltas.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 70);
  assert.equal(deltas.filter(d => d.resetCrossed).length, 1);

  // Genuine rapid 100% exhaustion persisted past 30m window is still accounted accurately
  const seqBurn = [
    makeSample(at(9, 0), 1.0, r1),
    makeSample(at(11, 55), 0.55, r1),
    makeSample(at(12, 1), 0.0, r2),
    makeSample(at(12, 35), 0.0, r2)
  ];
  let curBurn = null;
  const deltasBurn = [];
  for (const s of seqBurn) {
    const out = step(curBurn, s);
    curBurn = out.nextCursor;
    deltasBurn.push(...out.slotDeltas);
  }
  assert.equal(Number(deltasBurn.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 145);
});

test('9. v3 写入水位线哨兵：外部老进程写入未超 100% 的静默污染行仍被精准捕获自愈', () => {
  const opts = makeTempState();
  const r1 = at(12, 0, 27);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(8, 0), 1.0, r1), opts).ok, true);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(10, 0), 0.90, r1), opts).ok, true);

  const dbPath = storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath);
  const rw = new DatabaseSync(dbPath);
  try {
    // Rogue older process writes subtle +2pp inflation (< 5pp drop threshold, < 100pp) with a newer updated_at_ms
    rw.prepare(`UPDATE quota_slot_ledger SET consumed_pp=12.0, updated_at_ms=? WHERE day_ymd=? AND slot_idx=1`)
      .run(at(10, 5), DAY);
  } finally {
    rw.close();
  }
  const ro = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(ro.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 10, '越过 v3 水位线的静默污染行必须由只读哨兵自愈');

  // Next write heals disk and advances watermark cleanly
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(11, 0), 0.85, r1), opts).ok, true);
  const ro2 = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(ro2.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 15);
});

test('10. 多账号/多池防洗白：写入 A 账号推进 v3 水位线前必须同步自愈 B 账号/同库其他池的外部静默污染', () => {
  const opts = makeTempState();
  const r1 = at(12, 0, 27);
  const OTHER_ACCOUNT = 'acct_sibling_other';
  const makeOtherSnap = (ts, frac, resetAtMs) => ({
    ...makeSnap(ts, frac, resetAtMs),
    accountScopeKey: OTHER_ACCOUNT
  });
  // Both accounts record clean v3 usage
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(8, 0), 1.0, r1), opts).ok, true);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(9, 0), 0.90, r1), opts).ok, true);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeOtherSnap(at(8, 0), 1.0, r1), opts).ok, true);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeOtherSnap(at(9, 0), 0.80, r1), opts).ok, true);

  // Older process pollutes sibling account B with subtle +3pp inflation and newer updated_at_ms
  const dbPath = storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath);
  const rw = new DatabaseSync(dbPath);
  try {
    rw.prepare(`UPDATE quota_slot_ledger SET consumed_pp=23.0, updated_at_ms=? WHERE account_scope_key=? AND day_ymd=? AND slot_idx=1`)
      .run(at(9, 5), OTHER_ACCOUNT, DAY);
  } finally {
    rw.close();
  }

  // New v3 client ingests ONLY account A (must NOT launder account B when advancing watermark!)
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(10, 0), 0.85, r1), opts).ok, true);

  // Verify account B was healed on disk rather than laundered under the new watermark
  const roB = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: OTHER_ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(roB.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 20, '写入账号 A 时不得洗白兄弟账号 B 的外部污染行');
});

test('11. 隔夜休眠 13 小时后恰好在重置点 +2m 唤醒撞上滞后旧余额必须拦截，且重置 2h 后真实消耗不受影响', () => {
  const prevDayReset = at(12, 0, 21);
  const nextWeekReset = at(12, 0, 28);
  // Prior poll was 23:00 on day 20 (13 hours earlier); wake-up poll at 12:02 on day 21 (only 2m past reset!)
  const seqOvernight = [
    makeSample(at(20, 0, 20), 1.0, prevDayReset),
    makeSample(at(23, 0, 20), 0.55, prevDayReset),
    makeSample(at(12, 2, 21), 0.55, nextWeekReset), // resetElapsedMs=2m <= 5m -> stale pre-reset balance!
    makeSample(at(12, 4, 21), 1.0, nextWeekReset),
    makeSample(at(15, 0, 21), 0.80, nextWeekReset)
  ];
  let cur = null;
  const deltas = [];
  for (const s of seqOvernight) {
    const out = step(cur, s);
    cur = out.nextCursor;
    deltas.push(...out.slotDeltas);
  }
  assert.equal(Number(deltas.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 65, '隔夜休眠重置 +2m 滞后 0.55 应记 45%+20%=65%，绝不虚增 +45%');

  // Mirror check in daily-usage-compare.js (low-spend 0.96 overnight wake-up)
  const ducState = { version: 1, accounts: {} };
  applyQuotaSnapshot(ducState, makeSnap(at(20, 0, 20), 1.0, prevDayReset));
  applyQuotaSnapshot(ducState, makeSnap(at(23, 0, 20), 0.96, prevDayReset));
  applyQuotaSnapshot(ducState, makeSnap(at(12, 2, 21), 0.96, nextWeekReset)); // deferred stale balance
  applyQuotaSnapshot(ducState, makeSnap(at(12, 4, 21), 1.0, nextWeekReset));
  const drop = applyQuotaSnapshot(ducState, makeSnap(at(14, 0, 21), 0.96, nextWeekReset));
  assert.equal(drop.length, 1);
  assert.equal(Number(drop[0].pp.toFixed(4)), 4);

  // Real consumption 2 hours AFTER reset (resetElapsedMs=2h > 5m) is still accurately billed as 45%
  const seqGenuine2h = [
    makeSample(at(20, 0, 20), 1.0, prevDayReset),
    makeSample(at(23, 0, 20), 0.55, prevDayReset),
    makeSample(at(14, 0, 21), 0.55, nextWeekReset)
  ];
  let cur2 = null;
  const deltas2 = [];
  for (const s of seqGenuine2h) {
    const out = step(cur2, s);
    cur2 = out.nextCursor;
    deltas2.push(...out.slotDeltas);
  }
  assert.equal(Number(deltas2.reduce((a, d) => a + d.deltaPp, 0).toFixed(4)), 90, '重置 2 小时后真实消耗到 0.55 仍应计 45%+45%=90%');
});

test('12. 跨 6h 槽位边界落地的滞后旧余额（Slot 1 误记 45% + Slot 2 落地 1.0）即使未超水位线也能被哨兵自愈', () => {
  const opts = makeTempState();
  const r1 = at(11, 58, 21);
  const r2 = at(11, 58, 28);
  // Seed a clean v3 DB first
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(8, 0, 21), 1.0, r1), opts).ok, true);
  assert.equal(ledger.ingestHostQuotaSnapshotToLedger(makeSnap(at(11, 50, 21), 0.55, r1), opts).ok, true);

  const dbPath = storage.getPricingLedgerSqlitePath(opts.ledgerJsonPath);
  const rw = new DatabaseSync(dbPath);
  try {
    // Inject raw snapshots across the 12:00 6h slot boundary: 11:59 stale 0.55 (slot 1), 12:01 full 1.0 (slot 2), 12:15 0.90 (slot 2)
    const insSnap = rw.prepare(`INSERT INTO quota_boundary_snapshots
      (account_scope_key,pool_key,window_key,day_ymd,slot_idx,trigger_kind,sampled_at_ms,remaining_fraction,precision_decimals,reset_at_ms,source)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    insSnap.run(ACCOUNT, POOL, 'weekly', DAY, 1, 'poll', at(11, 59, 21), 0.55, 4, r2, SOURCE);
    insSnap.run(ACCOUNT, POOL, 'weekly', DAY, 2, 'poll', at(12, 1, 21), 1.0, 4, r2, SOURCE);
    insSnap.run(ACCOUNT, POOL, 'weekly', DAY, 2, 'poll', at(12, 15, 21), 0.90, 4, r2, SOURCE);
    // Simulate legacy corrupted slot rows WITH updated_at_ms <= watermarkMs:
    // Slot 1 falsely billed +45% (total 90%) on stale 0.55; Slot 2 billed 10% (1.0 -> 0.90)
    rw.prepare(`UPDATE quota_slot_ledger
      SET consumed_pp=90.0, sample_count=3, end_fraction=0.55, reset_crossed=1, last_ts_ms=?, updated_at_ms=?
      WHERE account_scope_key=? AND pool_key=? AND window_key='weekly' AND day_ymd=? AND slot_idx=1`)
      .run(at(11, 59, 21), at(11, 50, 21), ACCOUNT, POOL, DAY);
    rw.prepare(`INSERT OR REPLACE INTO quota_slot_ledger
      (account_scope_key,pool_key,window_key,day_ymd,slot_idx,consumed_pp,sample_count,start_fraction,end_fraction,min_precision_decimals,estimated,reset_crossed,first_ts_ms,last_ts_ms,updated_at_ms)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(ACCOUNT, POOL, 'weekly', DAY, 2, 10.0, 2, 1.0, 0.90, 4, 0, 0, at(12, 1, 21), at(12, 15, 21), at(11, 50, 21));
  } finally {
    rw.close();
  }

  const ro = ledger.queryQuotaPeriodSummary({ ...opts, accountScopeKey: ACCOUNT, startDayYmd: DAY, endDayYmd: DAY });
  assert.equal(Number(ro.byPool[POOL].dailyMap[DAY].totalPp.toFixed(2)), 55, '跨 6h 槽位边界 0.55->1.0->0.90 滞后旧余额虚增必须被哨兵捕获并自愈为 45%+10%=55%');
  assert.equal(ro.byPool[POOL].dailyMap[DAY].resetCrossed, true, '自愈后当天仍保留真实跨重置标记');
});
