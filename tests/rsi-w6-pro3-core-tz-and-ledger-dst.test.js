'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const core = require('../lib/meter-core');
const ledger = require('../lib/meter-quota-ledger');

const ROOT = path.resolve(__dirname, '..');

test('buildUsageOverviewReconciliation 动态按时间戳与显式 tzOffsetMinutes 重算日历键且不被旧静态 date 短路', () => {
  const ts1 = Date.UTC(2026, 11, 14, 17, 30, 0);
  const ts2 = Date.parse('2026-12-14T18:15:00.000Z');
  const ts3 = Date.parse('2026-12-15T02:45:00+08:00');
  const calls = [
    {
      callId: 'tz-1',
      date: '2026-12-15',
      timestampMs: ts1,
      model: 'claude-opus-5-5',
      inputTokens: 1000,
      outputTokens: 200,
      status: 'final'
    },
    {
      callId: 'tz-2',
      date: '2026-12-15',
      createdAt: '2026-12-14T18:15:00.000Z',
      model: 'claude-sonnet-5-5',
      inputTokens: 2000,
      outputTokens: 300,
      status: 'final'
    },
    {
      callId: 'tz-3',
      date: '2026-12-15',
      created_at: '2026-12-15T02:45:00+08:00',
      model: 'gemini-4-neon',
      inputTokens: 3000,
      outputTokens: 400,
      status: 'final'
    },
    {
      callId: 'tz-date-only',
      date: '2026-12-15',
      model: 'gemini-4-neon',
      inputTokens: 500,
      outputTokens: 100,
      status: 'final'
    }
  ];

  const westTz = -420;
  const expectedWestDay = ledger.resolveLocalDayAndSlot(ts1, westTz).dayYmd;
  assert.equal(expectedWestDay, '2026-12-14');
  assert.equal(ledger.resolveLocalDayAndSlot(ts2, westTz).dayYmd, expectedWestDay);
  assert.equal(ledger.resolveLocalDayAndSlot(ts3, westTz).dayYmd, expectedWestDay);

  const westAll = core.buildUsageOverviewReconciliation(calls, { tzOffsetMinutes: westTz });
  assert.equal(westAll.dailyBuckets['2026-12-14']?.requests, 3);
  assert.equal(westAll.dailyBuckets['2026-12-14']?.tokens, 6900);
  assert.equal(westAll.dailyBuckets['2026-12-15']?.requests, 1);
  assert.equal(westAll.dailyBuckets['2026-12-15']?.tokens, 600);

  const westDayOnly = core.buildUsageOverviewReconciliation(calls, {
    startDate: '2026-12-14',
    endDate: '2026-12-14',
    tzOffsetMinutes: westTz
  });
  assert.equal(westDayOnly.requests.total, 3);

  const eastAll = core.buildUsageOverviewReconciliation(calls, { tzOffsetMinutes: 480 });
  assert.equal(eastAll.dailyBuckets['2026-12-15']?.requests, 4);
  assert.equal(eastAll.dailyBuckets['2026-12-14'], undefined);

  const legacyFallback = core.buildUsageOverviewReconciliation(calls, {});
  assert.equal(legacyFallback.dailyBuckets['2026-12-15']?.requests, 4);
  assert.equal(legacyFallback.dailyBuckets['2026-12-14'], undefined);
});

test('parseSpeedDateRange 与 summarizeSpeedByModel 支持 tzOffsetMinutes 并避免西半球纯日期记录被误杀', () => {
  const westTz = -420;
  const r1 = core.parseSpeedDateRange({ start: '2026-04-01', end: '2026-04-01' }, { tzOffsetMinutes: westTz });
  const r2 = core.parseSpeedDateRange({ start: '2026-04-01', end: '2026-04-01', tzOffsetMinutes: westTz });
  assert.deepEqual(r1, {
    startMs: Date.UTC(2026, 3, 1, 7, 0, 0),
    endMs: Date.UTC(2026, 3, 2, 7, 0, 0)
  });
  assert.deepEqual(r2, r1);
  assert.equal(core.parseSpeedDateRange({ start: '2026-02-30', end: '2026-03-01' }, { tzOffsetMinutes: westTz }), null);

  const calls = [
    {
      callId: 'spd-prev-day',
      status: 'final',
      modelExactId: 'gemini-4-neon',
      date: '2026-03-31',
      outputTokens: 300,
      durationSec: 3
    },
    {
      callId: 'spd-same-day-date',
      status: 'final',
      modelExactId: 'gemini-4-neon',
      date: '2026-04-01',
      outputTokens: 400,
      durationSec: 4
    },
    {
      callId: 'spd-same-day-created',
      status: 'final',
      modelExactId: 'gemini-4-neon',
      createdAt: '2026-04-01',
      outputTokens: 500,
      durationSec: 5
    },
    {
      callId: 'spd-next-day',
      status: 'final',
      modelExactId: 'gemini-4-neon',
      date: '2026-04-02',
      outputTokens: 600,
      durationSec: 6
    }
  ];

  const byRange = core.summarizeSpeedByModel(calls, { ...r1, tzOffsetMinutes: westTz, fullHistory: true });
  assert.equal(byRange.length, 1);
  assert.equal(byRange[0].count, 2);

  const byDateRangeOpt = core.summarizeSpeedByModel(calls, {
    dateRange: { start: '2026-04-01', end: '2026-04-01' },
    tzOffsetMinutes: westTz,
    fullHistory: true
  });
  assert.equal(byDateRangeOpt.length, 1);
  assert.equal(byDateRangeOpt[0].count, 2);

  const nowWestEveningMs = Date.UTC(2026, 3, 2, 2, 0, 0);
  const byCalDay = core.summarizeSpeedByModel(calls.slice(0, 3), {
    days: 1,
    calendarDays: true,
    nowMs: nowWestEveningMs,
    tzOffsetMinutes: westTz,
    fullHistory: true
  });
  assert.equal(byCalDay.length, 1);
  assert.equal(byCalDay[0].count, 2);

  const childScript = `
    const core = require('./lib/meter-core');
    const calls = [
      { callId: 'a', status: 'final', modelExactId: 'gemini-4-neon', date: '2026-03-31', outputTokens: 200, durationSec: 2 },
      { callId: 'b', status: 'final', modelExactId: 'gemini-4-neon', date: '2026-04-01', outputTokens: 200, durationSec: 2 },
      { callId: 'c', status: 'final', modelExactId: 'gemini-4-neon', createdAt: '2026-04-01', outputTokens: 200, durationSec: 2 }
    ];
    const range = core.parseSpeedDateRange({ start: '2026-04-01', end: '2026-04-01' });
    const resRange = core.summarizeSpeedByModel(calls, { ...range, fullHistory: true });
    const resCal = core.summarizeSpeedByModel(calls, {
      days: 1,
      calendarDays: true,
      nowMs: Date.UTC(2026, 3, 2, 2, 0, 0),
      fullHistory: true
    });
    process.stdout.write(JSON.stringify({ rangeCount: resRange[0]?.count || 0, calCount: resCal[0]?.count || 0 }));
  `;
  const childOut = execFileSync(process.execPath, ['-e', childScript], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, TZ: 'America/Los_Angeles', AG_METER_TEST_MODE: '1' }
  });
  assert.deepEqual(JSON.parse(childOut), { rangeCount: 2, calCount: 2 });
});

test('reconcileDailyUsageStateFromRawSnapshots 跨越秋季 25 小时 DST 回拨日与春季 23 小时前跳日不漏修边界存活日', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agv-w6-pro3-dst-'));
  try {
    const childScript = `
      const path = require('node:path');
      const ledger = require('./lib/meter-quota-ledger');
      const tmpDir = process.env.TEST_TMP_DIR;
      const fallLedgerPath = path.join(tmpDir, 'fall-pricing-ledger.json');
      const springLedgerPath = path.join(tmpDir, 'spring-pricing-ledger.json');
      const acct = 'acct_0123456789abcdef';
      const fallOpts = { stateDir: tmpDir, ledgerJsonPath: fallLedgerPath };
      const springOpts = { stateDir: tmpDir, ledgerJsonPath: springLedgerPath };

      const seedDay = (targetOpts, y, m, d, resetOffsetHours) => {
        const t1 = new Date(y, m - 1, d, 10, 0, 0).getTime();
        const t2 = new Date(y, m - 1, d, 11, 0, 0).getTime();
        const resetAtMs = t1 + resetOffsetHours * 3600000;
        ledger.ingestHostQuotaSnapshotToLedger({
          isFresh: true,
          source: 'host_quota_summary',
          accountScopeKey: acct,
          fetchedAtMs: t1,
          pools: {
            shared_gemini_main: {
              source: 'host_quota_summary',
              buckets: {
                '5h': { source: 'host_quota_summary', remainingFraction: 0.9, resetAtMs, precisionDecimals: 5 }
              }
            }
          }
        }, targetOpts);
        ledger.ingestHostQuotaSnapshotToLedger({
          isFresh: true,
          source: 'host_quota_summary',
          accountScopeKey: acct,
          fetchedAtMs: t2,
          pools: {
            shared_gemini_main: {
              source: 'host_quota_summary',
              buckets: {
                '5h': { source: 'host_quota_summary', remainingFraction: 0.7, resetAtMs, precisionDecimals: 5 }
              }
            }
          }
        }, targetOpts);
      };

      seedDay(fallOpts, 2026, 10, 21, 5);
      seedDay(fallOpts, 2026, 10, 22, 5);
      seedDay(fallOpts, 2026, 11, 5, 5);

      const fallNowMs = new Date(2026, 10, 5, 12, 0, 0).getTime();
      const fallState = {
        accountingVersion: 1,
        accounts: {
          [acct]: {
            days: {
              '2026-10-21': { quota: {}, samples: 1, checkpoints: [] },
              '2026-10-22': { quota: {}, samples: 1, checkpoints: [] },
              '2026-11-05': { quota: {}, samples: 1, checkpoints: [] }
            },
            last: {}
          }
        }
      };
      const fallRes = ledger.reconcileDailyUsageStateFromRawSnapshots(fallState, {
        ...fallOpts,
        nowMs: fallNowMs,
        keepDays: 14
      });

      seedDay(springOpts, 2026, 2, 23, 5);
      seedDay(springOpts, 2026, 2, 24, 5);
      seedDay(springOpts, 2026, 3, 10, 5);

      const springNowMs = new Date(2026, 2, 10, 12, 0, 0).getTime();
      const springState = {
        accountingVersion: 1,
        accounts: {
          [acct]: {
            days: {
              '2026-02-23': { quota: {}, samples: 1, checkpoints: [] },
              '2026-02-24': { quota: {}, samples: 1, checkpoints: [] },
              '2026-03-10': { quota: {}, samples: 1, checkpoints: [] }
            },
            last: {}
          }
        }
      };
      const springRes = ledger.reconcileDailyUsageStateFromRawSnapshots(springState, {
        ...springOpts,
        nowMs: springNowMs,
        keepDays: 14
      });

      process.stdout.write(JSON.stringify({
        fallRepaired: fallRes.repaired,
        fallRootV: fallRes.state.accountingVersion,
        fallExpiredV: fallRes.state.accounts[acct].days['2026-10-21'].accountingVersion || 0,
        fallBoundaryV: fallRes.state.accounts[acct].days['2026-10-22'].accountingVersion || 0,
        fallBoundaryPp: fallRes.state.accounts[acct].days['2026-10-22'].quota?.shared_gemini_main?.['5h']?.pp || 0,
        springRepaired: springRes.repaired,
        springExpiredV: springRes.state.accounts[acct].days['2026-02-23'].accountingVersion || 0,
        springBoundaryV: springRes.state.accounts[acct].days['2026-02-24'].accountingVersion || 0,
        springBoundaryPp: springRes.state.accounts[acct].days['2026-02-24'].quota?.shared_gemini_main?.['5h']?.pp || 0
      }));
    `;
    const out = execFileSync(process.execPath, ['-e', childScript], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, TZ: 'America/New_York', TEST_TMP_DIR: tmpDir, AG_METER_TEST_MODE: '1' }
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.fallRepaired, true);
    assert.equal(parsed.fallRootV, 2);
    assert.equal(parsed.fallExpiredV, 0);
    assert.equal(parsed.fallBoundaryV, 2);
    assert.equal(parsed.fallBoundaryPp, 20);
    assert.equal(parsed.springRepaired, true);
    assert.equal(parsed.springExpiredV, 0);
    assert.equal(parsed.springBoundaryV, 2);
    assert.equal(parsed.springBoundaryPp, 20);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveLocalDayAndSlot 在午夜 DST 跳变与模糊/缺失午夜宿主行为下始终保持单调闭合', () => {
  const realZones = [
    { tz: 'America/Havana', windows: [[Date.UTC(2026, 2, 7, 18), Date.UTC(2026, 2, 9, 6)], [Date.UTC(2026, 10, 1, 0), Date.UTC(2026, 10, 2, 6)]] },
    { tz: 'America/Santiago', windows: [[Date.UTC(2026, 3, 4, 18), Date.UTC(2026, 3, 6, 6)], [Date.UTC(2026, 8, 5, 18), Date.UTC(2026, 8, 7, 6)]] },
    { tz: 'America/New_York', windows: [[Date.UTC(2026, 2, 7, 18), Date.UTC(2026, 2, 9, 6)], [Date.UTC(2026, 10, 1, 0), Date.UTC(2026, 10, 2, 6)]] }
  ];
  const probeScript = `
    const ledger = require('./lib/meter-quota-ledger');
    const windows = JSON.parse(process.env.WINDOWS_JSON);
    const errors = [];
    for (const [start, end] of windows) {
      let prev = null;
      for (let ts = start; ts < end; ts += 15 * 60000) {
        const cur = ledger.resolveLocalDayAndSlot(ts);
        if (!(cur.slotStartMs <= ts && ts < cur.slotEndMs)) {
          errors.push({ kind: 'bounds', ts, cur });
        }
        const beforeBoundary = ledger.resolveLocalDayAndSlot(cur.slotStartMs - 1);
        const atEndBoundary = ledger.resolveLocalDayAndSlot(cur.slotEndMs);
        if (beforeBoundary.slotEndMs !== cur.slotStartMs) {
          errors.push({ kind: 'left_gap', ts, beforeBoundary, cur });
        }
        if (atEndBoundary.slotStartMs !== cur.slotEndMs) {
          errors.push({ kind: 'right_gap', ts, cur, atEndBoundary });
        }
        if (prev && (prev.dayYmd !== cur.dayYmd || prev.slotIdx !== cur.slotIdx)) {
          if (prev.slotEndMs !== cur.slotStartMs) {
            errors.push({ kind: 'transition_gap', ts, prev, cur });
          }
        }
        prev = cur;
      }
    }
    process.stdout.write(JSON.stringify(errors));
  `;
  for (const item of realZones) {
    const out = execFileSync(process.execPath, ['-e', probeScript], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, TZ: item.tz, WINDOWS_JSON: JSON.stringify(item.windows), AG_METER_TEST_MODE: '1' }
    });
    assert.deepEqual(JSON.parse(out), [], `unexpected slot boundary errors in ${item.tz}`);
  }

  const ledgerSrc = fs.readFileSync(path.join(ROOT, 'lib/meter-quota-ledger.js'), 'utf8');
  const loadWithCustomDate = (CustomDate) => {
    const mod = { exports: {} };
    const sandbox = {
      module: mod,
      exports: mod.exports,
      require: (id) => {
        if (id.startsWith('./') || id.startsWith('../')) {
          return require(path.resolve(ROOT, 'lib', id));
        }
        return require(id);
      },
      Date: CustomDate,
      Math,
      Number,
      String,
      Object,
      Array,
      Map,
      Set,
      RangeError,
      Promise,
      JSON,
      setTimeout,
      clearTimeout,
      console,
      process
    };
    vm.runInNewContext(ledgerSrc, sandbox);
    return mod.exports;
  };

  const RealDate = Date;
  const fallShiftUtc = Date.UTC(2026, 10, 1, 5, 0, 0);
  class AmbiguousMidnightLateDate {
    constructor(...args) {
      if (args.length === 1) {
        this._ms = Number(args[0]);
      } else if (args.length >= 3) {
        const [y, m, d, h = 0, min = 0, sec = 0, ms = 0] = args;
        const wallUtc = RealDate.UTC(y, m, d, h, min, sec, ms);
        const offsetMin = (y === 2026 && m === 10 && d === 1 && h === 0) ? -300 : (wallUtc + 240 * 60000 < fallShiftUtc + 240 * 60000 ? -240 : -300);
        this._ms = wallUtc - offsetMin * 60000;
      } else {
        this._ms = RealDate.now();
      }
    }
    static UTC(...args) { return RealDate.UTC(...args); }
    static now() { return RealDate.now(); }
    static parse(s) { return RealDate.parse(s); }
    _localOffsetMin() {
      return this._ms < fallShiftUtc ? -240 : -300;
    }
    _shifted() { return new RealDate(this._ms + this._localOffsetMin() * 60000); }
    getTime() { return this._ms; }
    valueOf() { return this._ms; }
    getFullYear() { return this._shifted().getUTCFullYear(); }
    getMonth() { return this._shifted().getUTCMonth(); }
    getDate() { return this._shifted().getUTCDate(); }
    getHours() { return this._shifted().getUTCHours(); }
    getUTCFullYear() { return new RealDate(this._ms).getUTCFullYear(); }
    getUTCMonth() { return new RealDate(this._ms).getUTCMonth(); }
    getUTCDate() { return new RealDate(this._ms).getUTCDate(); }
    getUTCHours() { return new RealDate(this._ms).getUTCHours(); }
  }

  const fallLedger = loadWithCustomDate(AmbiguousMidnightLateDate);
  const firstMidnightHalf = Date.UTC(2026, 10, 1, 4, 30, 0);
  const secondMidnightHalf = Date.UTC(2026, 10, 1, 5, 30, 0);
  const prevNightLate = Date.UTC(2026, 10, 1, 3, 30, 0);
  const sPrev = fallLedger.resolveLocalDayAndSlot(prevNightLate);
  const sFirst = fallLedger.resolveLocalDayAndSlot(firstMidnightHalf);
  const sSecond = fallLedger.resolveLocalDayAndSlot(secondMidnightHalf);
  assert.equal(sPrev.dayYmd, '2026-10-31');
  assert.equal(sPrev.slotIdx, 3);
  assert.ok(sPrev.slotStartMs <= prevNightLate && prevNightLate < sPrev.slotEndMs);
  assert.equal(sPrev.slotEndMs, Date.UTC(2026, 10, 1, 4, 0, 0));
  assert.equal(sFirst.dayYmd, '2026-11-01');
  assert.equal(sFirst.slotIdx, 0);
  assert.ok(sFirst.slotStartMs <= firstMidnightHalf && firstMidnightHalf < sFirst.slotEndMs);
  assert.equal(sFirst.slotStartMs, Date.UTC(2026, 10, 1, 4, 0, 0));
  assert.equal(sFirst.slotEndMs, Date.UTC(2026, 10, 1, 11, 0, 0));
  assert.deepEqual(sSecond, sFirst);

  const springShiftUtc = Date.UTC(2026, 2, 8, 5, 0, 0);
  class SpringGapBackwardDate {
    constructor(...args) {
      if (args.length === 1) {
        this._ms = Number(args[0]);
      } else if (args.length >= 3) {
        const [y, m, d, h = 0, min = 0, sec = 0, ms = 0] = args;
        const wallUtc = RealDate.UTC(y, m, d, h, min, sec, ms);
        const offsetMin = (y === 2026 && m === 2 && d === 8 && h === 0) ? -240 : (wallUtc < RealDate.UTC(2026, 2, 8, 0) ? -300 : -240);
        this._ms = wallUtc - offsetMin * 60000;
      } else {
        this._ms = RealDate.now();
      }
    }
    static UTC(...args) { return RealDate.UTC(...args); }
    static now() { return RealDate.now(); }
    static parse(s) { return RealDate.parse(s); }
    _localOffsetMin() {
      return this._ms < springShiftUtc ? -300 : -240;
    }
    _shifted() { return new RealDate(this._ms + this._localOffsetMin() * 60000); }
    getTime() { return this._ms; }
    valueOf() { return this._ms; }
    getFullYear() { return this._shifted().getUTCFullYear(); }
    getMonth() { return this._shifted().getUTCMonth(); }
    getDate() { return this._shifted().getUTCDate(); }
    getHours() { return this._shifted().getUTCHours(); }
    getUTCFullYear() { return new RealDate(this._ms).getUTCFullYear(); }
    getUTCMonth() { return new RealDate(this._ms).getUTCMonth(); }
    getUTCDate() { return new RealDate(this._ms).getUTCDate(); }
    getUTCHours() { return new RealDate(this._ms).getUTCHours(); }
  }

  const springLedger = loadWithCustomDate(SpringGapBackwardDate);
  const preJumpLate = Date.UTC(2026, 2, 8, 4, 30, 0);
  const postJumpFirst = Date.UTC(2026, 2, 8, 5, 30, 0);
  const spPrev = springLedger.resolveLocalDayAndSlot(preJumpLate);
  const spNext = springLedger.resolveLocalDayAndSlot(postJumpFirst);
  assert.equal(spPrev.dayYmd, '2026-03-07');
  assert.equal(spPrev.slotIdx, 3);
  assert.ok(spPrev.slotStartMs <= preJumpLate && preJumpLate < spPrev.slotEndMs);
  assert.equal(spPrev.slotEndMs, springShiftUtc);
  assert.equal(spNext.dayYmd, '2026-03-08');
  assert.equal(spNext.slotIdx, 0);
  assert.ok(spNext.slotStartMs <= postJumpFirst && postJumpFirst < spNext.slotEndMs);
  assert.equal(spNext.slotStartMs, springShiftUtc);
  assert.equal(spNext.slotEndMs, Date.UTC(2026, 2, 8, 10, 0, 0));
});
