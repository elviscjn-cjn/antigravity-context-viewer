'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/renderer/daily-usage-compare');

const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const snap = (acct, ts, f5, f7, opts = {}) => ({
  schemaVersion: 1,
  accountScopeKey: acct,
  fetchedAtMs: ts,
  isFresh: opts.isFresh !== false,
  pools: {
    shared_gemini_main: {
      poolKey: 'shared_gemini_main',
      buckets: {
        '5h': { windowKey: '5h', remainingFraction: f5, resetAtMs: opts.reset5 ?? at(2026, 12, 1, 20) },
        weekly: { windowKey: 'weekly', remainingFraction: f7, resetAtMs: opts.reset7 ?? at(2026, 12, 6, 0) }
      }
    }
  }
});

test('额度记账：同窗口剩余下降记为百分点消耗，5H 与 7D 分开，恢复与重置不记负消耗', () => {
  const s = D.createEmptyState();
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 9), 0.90, 0.50));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 10), 0.85, 0.48));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 11), 0.80, 0.47));
  const day = s.accounts.A.days['2026-12-01'];
  assert.equal(D.sumQuota(day, '5h').pp, 10);
  assert.equal(D.sumQuota(day, 'weekly').pp, 3);
  // 5H 窗口重置（resetAt 变化、剩余回到 100%）：不计负消耗，基线重设；之后的下降照常累计
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 12), 1.0, 0.46, { reset5: at(2026, 12, 1, 17) }));
  assert.equal(D.sumQuota(day, '5h').pp, 10, '重置不计负消耗');
  assert.equal(D.sumQuota(day, 'weekly').pp, 4);
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 13), 0.97, 0.46, { reset5: at(2026, 12, 1, 17) }));
  assert.equal(D.sumQuota(day, '5h').pp, 13);
  // 剩余上升但重置时间未变（恢复）：同样不记负值
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 14), 0.99, 0.46, { reset5: at(2026, 12, 1, 17) }));
  assert.equal(D.sumQuota(day, '5h').pp, 13);
  // 非新鲜快照不参与
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 15), 0.10, 0.10, { isFresh: false }));
  assert.equal(D.sumQuota(day, '5h').pp, 13);
});

test('跨零点与账号隔离：跨零点的下降记到后一天并标估算；不同账号互不混入；无快照为未知、有快照无下降为 0', () => {
  const s = D.createEmptyState();
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 30, 23, 50), 0.70, 0.40));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 0, 10), 0.66, 0.40));
  const d1 = s.accounts.A.days['2026-12-01'];
  assert.equal(D.sumQuota(d1, '5h').pp, 4);
  assert.equal(D.sumQuota(d1, '5h').estimated, true, '跨零点标估算');
  assert.equal(D.sumQuota(d1, 'weekly').pp, 0, '有样本无下降为真 0');
  D.applyQuotaSnapshot(s, snap('B', at(2026, 12, 1, 1), 0.50, 0.50));
  D.applyQuotaSnapshot(s, snap('B', at(2026, 12, 1, 2), 0.20, 0.50));
  assert.equal(D.sumQuota(s.accounts.A.days['2026-12-01'], '5h').pp, 4, '账号 B 的消耗不混入 A');
  assert.equal(D.sumQuota(s.accounts.B.days['2026-12-01'], '5h').pp, 30);
  assert.equal(D.sumQuota(null, '5h').pp, null, '无记录为未知');
});

test('今日与昨日同一时刻对比：按当天经过时间插值，昨日无更早检查点时不可比较；效率按每百分点 Token 计算', () => {
  const s = D.createEmptyState();
  // 昨日：09:00 / 12:00 / 20:00 三个检查点（Token 累计与 5H 累计消耗）
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 30, 8), 1.0, 0.6));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 30, 9), 0.9, 0.58));
  D.recordCheckpoint(s, 'A', at(2026, 11, 30, 9), { total: 1000 });
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 30, 12), 0.7, 0.55));
  D.recordCheckpoint(s, 'A', at(2026, 11, 30, 12), { total: 4000 });
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 30, 20), 0.5, 0.5));
  D.recordCheckpoint(s, 'A', at(2026, 11, 30, 20), { total: 9000 });
  // 今日 10:30：Token 6000、5H 已耗 15pp
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 9), 0.95, 0.5));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 10, 30), 0.80, 0.49));
  const tokens = { '2026-11-30': { input: 2000, cache: 6500, output: 500, total: 9000 }, '2026-12-01': { input: 1000, cache: 4800, output: 200, total: 6000 } };
  const cmp = D.buildDailyComparison(s, 'A', at(2026, 12, 1, 10, 30), tokens);
  assert.equal(cmp.today.tokens, 6000);
  assert.equal(cmp.today.q5, 15);
  assert.equal(cmp.today.q7, 1);
  // 昨日 10:30 在 09:00(1000) 与 12:00(4000) 之间插值 = 2500
  assert.equal(Math.round(cmp.yesterdaySameTime.tokens), 2500);
  assert.equal(cmp.yesterdaySameTime.estimated, true);
  assert.equal(Math.round(cmp.delta.tokens), 3500);
  assert.equal(cmp.yesterdayFull.tokens, 9000);
  assert.equal(cmp.yesterdayFull.q5, 50);
  assert.equal(cmp.efficiency.today5, 400, '今日每 1pp 5H 对应 400 Token');
  // 效率只用与额度记账同一时段的 Token：昨日全天 9000 减去首个检查点 1000，再除以 50pp
  assert.equal(cmp.efficiency.yesterday5, 160);
  // 早于昨日首个检查点：不可比较
  const early = D.buildDailyComparison(s, 'A', at(2026, 12, 1, 8, 0), tokens);
  assert.equal(early.yesterdaySameTime.tokens, null);
  assert.equal(early.delta.tokens, null);
  // 无历史账号：全部未知但今日 Token 照常
  const fresh = D.buildDailyComparison(D.createEmptyState(), 'Z', at(2026, 12, 1, 10), tokens);
  assert.equal(fresh.today.q5, null);
  assert.equal(fresh.yesterdayFull.q5, null);
});

test('持久化与清理：重启后从存储恢复，超过保留天数的记录被清理', () => {
  const mem = new Map();
  const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  const s = D.createEmptyState();
  D.applyQuotaSnapshot(s, snap('A', at(2026, 11, 1, 9), 0.9, 0.9));
  D.applyQuotaSnapshot(s, snap('A', at(2026, 12, 1, 9), 0.9, 0.9));
  D.saveState(storage, s);
  const back = D.loadState(storage);
  assert.ok(back.accounts.A.days['2026-12-01']);
  D.pruneOldDays(back, at(2026, 12, 1, 12));
  assert.equal(back.accounts.A.days['2026-11-01'], undefined);
  assert.ok(back.accounts.A.days['2026-12-01']);
  assert.deepEqual(D.loadState({ getItem: () => '{bad json' }), D.createEmptyState());
});

test('同周期宿主副本上下振荡不触发棘轮复计，跨零点回落保留低水位估算标记', () => {
  const s = D.createEmptyState();
  const r7 = at(2026, 12, 27, 5, 46);
  const r5 = at(2026, 12, 21, 15, 30);
  // 模拟真实宿主副本 0.45pp 反复抖动（20 次来回振荡，净消耗仅 2.0pp）
  const seq = [
    [10, 0, 0.992], [10, 2, 0.9875], [10, 4, 0.992], [10, 6, 0.9875],
    [10, 8, 0.992], [10, 10, 0.9875], [10, 12, 0.992], [10, 14, 0.982],
    [10, 16, 0.9865], [10, 18, 0.982], [10, 20, 0.9865], [10, 22, 0.972]
  ];
  for (const [h, m, f7] of seq) {
    D.applyQuotaSnapshot(s, snap('acct_osc', at(2026, 12, 21, h, m), 0.95, f7, { reset5: r5, reset7: r7 }));
  }
  const day = s.accounts.acct_osc.days['2026-12-21'];
  assert.equal(D.sumQuota(day, 'weekly').pp, 2, '反复上下振荡总计必须守恒为 2pp 而非虚高');

  // 跨零点中间夹杂一次副本反弹：00:05 真正跌破昨日 23:55 的低水位时仍正确标记 estimated
  D.applyQuotaSnapshot(s, snap('acct_osc', at(2026, 12, 21, 23, 55), 0.95, 0.970, { reset5: r5, reset7: r7 }));
  D.applyQuotaSnapshot(s, snap('acct_osc', at(2026, 12, 22, 0, 1), 0.95, 0.974, { reset5: r5, reset7: r7 }));
  const applied = D.applyQuotaSnapshot(s, snap('acct_osc', at(2026, 12, 22, 0, 5), 0.95, 0.965, { reset5: r5, reset7: r7 }));
  assert.equal(applied.length, 1);
  assert.equal(applied[0].crossesMidnight, true);
  assert.equal(Number(applied[0].pp.toFixed(4)), 0.5);
  assert.equal(D.sumQuota(s.accounts.acct_osc.days['2026-12-22'], 'weekly').estimated, true);

  // 服务端重置延迟 2 秒（仍返回旧 resetAtMs）：不误判重置，随后真正推进时正常重置
  const lagReset = at(2026, 12, 22, 10, 0);
  const nextReset = at(2026, 12, 22, 15, 0);
  D.applyQuotaSnapshot(s, snap('acct_lag', at(2026, 12, 22, 9, 55), 0.95, 0.90, { reset5: lagReset, reset7: r7 }));
  D.applyQuotaSnapshot(s, snap('acct_lag', lagReset + 2000, 0.94, 0.90, { reset5: lagReset, reset7: r7 }));
  assert.equal(D.sumQuota(s.accounts.acct_lag.days['2026-12-22'], '5h').pp, 1);
  // 即使超过 5 分钟滞后，同 resetAtMs 的微小反弹（<=5pp）也不得重设基线导致回落复计
  D.applyQuotaSnapshot(s, snap('acct_lag', lagReset + 360000, 0.945, 0.90, { reset5: lagReset, reset7: r7 }));
  D.applyQuotaSnapshot(s, snap('acct_lag', lagReset + 420000, 0.94, 0.90, { reset5: lagReset, reset7: r7 }));
  assert.equal(D.sumQuota(s.accounts.acct_lag.days['2026-12-22'], '5h').pp, 1);
  D.applyQuotaSnapshot(s, snap('acct_lag', lagReset + 600000, 0.98, 0.90, { reset5: nextReset, reset7: r7 }));
  D.applyQuotaSnapshot(s, snap('acct_lag', lagReset + 900000, 0.96, 0.90, { reset5: nextReset, reset7: r7 }));
  assert.equal(D.sumQuota(s.accounts.acct_lag.days['2026-12-22'], '5h').pp, 3);
});

test('旧版 v1 虚高 daily_usage_compare_v1.json 通过原始快照单次自愈并覆盖陈旧 localStorage，半日截断快照不丢数据', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const ledger = require('../lib/meter-quota-ledger');
  const collector = require('../lib/meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-daily-repair-'));
  try {
    const acct = 'acct_0123456789abcdef';
    const r7 = at(2026, 12, 27, 5, 46);
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const pushRaw = (day, h, m, f7) => {
      const ts = at(2026, 12, day, h, m);
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: ts,
        pools: {
          shared_gemini_main: {
            source: 'host_quota_summary',
            buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f7, resetAtMs: r7, precisionDecimals: 5 } }
          }
        }
      }, { stateDir: tmpDir, ledgerJsonPath });
    };
    // 2026-12-20 完整原始快照：0.990 <-> 0.985 振荡后净降到 0.950 (真实 4pp)
    pushRaw(20, 10, 0, 0.990);
    pushRaw(20, 11, 0, 0.985);
    pushRaw(20, 12, 0, 0.990);
    pushRaw(20, 14, 0, 0.970);
    pushRaw(20, 18, 0, 0.950);
    // 2026-12-21 仅录到 10:00（模拟中途关闭定时采样，随后在线记录持续到 18:00）
    pushRaw(21, 9, 0, 0.950);
    pushRaw(21, 10, 0, 0.940);

    const inflatedV1 = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 18, 0), frac: 0.900, resetAtMs: r7 } },
          days: {
            '2026-12-20': {
              quota: { shared_gemini_main: { weekly: { pp: 28.0, events: 50, estimated: false } } },
              estimated: false, samples: 50,
              checkpoints: [
                { t: 11 * 3600000, tokens: 10000, q5: null, q7: 8.0 },
                { t: 18 * 3600000, tokens: 40000, q5: null, q7: 28.0 }
              ]
            },
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 6.5, events: 20, estimated: false } } },
              estimated: false, samples: 20,
              checkpoints: [
                { t: 18 * 3600000, tokens: 60000, q5: null, q7: 6.5 }
              ]
            }
          }
        }
      }
    };
    fs.writeFileSync(path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE), JSON.stringify(inflatedV1));
    const repaired = collector.loadDailyUsageCompareState({ stateDir: tmpDir, agDir: tmpDir, nowMs: at(2026, 12, 21, 18, 5) });
    assert.equal(repaired.accountingVersion, undefined, '仍有半日截断存活日未修复时不得提前盖章根 accountingVersion=2');
    assert.equal(repaired.accounts[acct].days['2026-12-20'].accountingVersion, 2, '完整覆盖日应标记日级 accountingVersion=2');
    assert.equal(repaired.accounts[acct].days['2026-12-21'].accountingVersion, undefined, '被跳过的半日截断日保持未修复状态');
    assert.equal(D.sumQuota(repaired.accounts[acct].days['2026-12-20'], 'weekly').pp, 4, '完整覆盖日应从 28pp 修复为真实 4pp');
    assert.equal(repaired.accounts[acct].days['2026-12-20'].checkpoints[1].tokens, 40000, '保留原有 Token 检查点');
    assert.equal(repaired.accounts[acct].days['2026-12-20'].checkpoints[1].q7, 4, '同步修复检查点 q7');
    assert.equal(D.sumQuota(repaired.accounts[acct].days['2026-12-21'], 'weekly').pp, 6.5, '半日截断原始快照不覆盖更晚的在线记录');

    // 与陈旧虚高的 localStorage 合并时，日级 v2 校准日仍取代旧版 v1 的 28pp
    const merged = D.mergeStates(repaired, inflatedV1, at(2026, 12, 21, 18, 5));
    assert.equal(D.sumQuota(merged.accounts[acct].days['2026-12-20'], 'weekly').pp, 4);
    assert.equal(merged.accounts[acct].days['2026-12-20'].accountingVersion, 2);

    // 后续 2026-12-21 补齐原始快照后，再次加载应完成最后一日自愈并正式将根升至 accountingVersion=2
    pushRaw(21, 18, 0, 0.910);
    const fullyRepaired = collector.loadDailyUsageCompareState({ stateDir: tmpDir, agDir: tmpDir, nowMs: at(2026, 12, 21, 18, 5) });
    assert.equal(fullyRepaired.accountingVersion, 2, '全部存活现有日完成修复后正式升级根 accountingVersion=2');
    assert.equal(fullyRepaired.accounts[acct].days['2026-12-21'].accountingVersion, 2);
    assert.equal(D.sumQuota(fullyRepaired.accounts[acct].days['2026-12-21'], 'weekly').pp, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeStates 保护 >5pp 合法恢复新基线、同步 <=5pp 低水位 minTs 且不注入全空检查点', () => {
  const r7 = at(2026, 12, 27, 5, 46);
  // 1) 同周期发生 >5pp 合法恢复：较旧记录的旧低水位 0.50 绝不能拉回较新记录的 0.80 基线
  const olderSt = {
    schemaVersion: 1,
    accounts: {
      acct_rec: {
        last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 10, 0), frac: 0.50, minFrac: 0.50, minTs: at(2026, 12, 21, 10, 0), resetAtMs: r7 } },
        days: {}
      }
    }
  };
  const newerSt = {
    schemaVersion: 1,
    accounts: {
      acct_rec: {
        last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 10, 10), frac: 0.80, minFrac: 0.80, minTs: at(2026, 12, 21, 10, 10), resetAtMs: r7 } },
        days: {}
      }
    }
  };
  const m1 = D.mergeStates(olderSt, newerSt, at(2026, 12, 21, 10, 15));
  assert.equal(m1.accounts.acct_rec.last['shared_gemini_main|weekly'].minFrac, 0.80);
  D.applyQuotaSnapshot(m1, snap('acct_rec', at(2026, 12, 21, 10, 20), 0.90, 0.60, { reset7: r7 }));
  assert.equal(D.sumQuota(m1.accounts.acct_rec.days['2026-12-21'], 'weekly').pp, 20, '恢复后的真实下降不得被旧低水位吞掉');

  // 2) 同周期 <=5pp 副本反弹：合并后保留旧低水位与旧 minTs，跨零点回落仍准确标记 crossesMidnight
  const prevNight = {
    schemaVersion: 1,
    accounts: {
      acct_mid: {
        last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 23, 55), frac: 0.90, minFrac: 0.90, minTs: at(2026, 12, 21, 23, 55), resetAtMs: r7 } },
        days: {}
      }
    }
  };
  const nextMorningBounce = {
    schemaVersion: 1,
    accounts: {
      acct_mid: {
        last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 22, 0, 1), frac: 0.904, resetAtMs: r7 } },
        days: {}
      }
    }
  };
  const m2 = D.mergeStates(prevNight, nextMorningBounce, at(2026, 12, 22, 0, 2));
  assert.equal(m2.accounts.acct_mid.last['shared_gemini_main|weekly'].minFrac, 0.90);
  assert.equal(m2.accounts.acct_mid.last['shared_gemini_main|weekly'].minTs, at(2026, 12, 21, 23, 55));
  const applied = D.applyQuotaSnapshot(m2, snap('acct_mid', at(2026, 12, 22, 0, 5), 0.90, 0.895, { reset7: r7 }));
  assert.equal(applied.length, 1);
  assert.equal(applied[0].crossesMidnight, true);

  // 3) v2 覆盖 v1 合并检查点时，legacy 中的纯额度检查点（tokens: null）不生成全 null 空点
  const v2Day = {
    schemaVersion: 1,
    accountingVersion: 2,
    accounts: {
      acct_cp: {
        last: {},
        days: { '2026-12-21': { accountingVersion: 2, quota: {}, estimated: false, samples: 1, checkpoints: [{ t: 60000, tokens: 1000, q5: 1, q7: 0.5 }] } }
      }
    }
  };
  const v1Day = {
    schemaVersion: 1,
    accounts: {
      acct_cp: {
        last: {},
        days: { '2026-12-21': { quota: {}, estimated: false, samples: 1, checkpoints: [{ t: 600000, tokens: null, q5: 99, q7: 88 }] } }
      }
    }
  };
  const m3 = D.mergeStates(v2Day, v1Day, at(2026, 12, 21, 12, 0));
  assert.equal(m3.accounts.acct_cp.days['2026-12-21'].checkpoints.length, 1);
});

test('reconcileDailyUsageStateFromRawSnapshots 保留跨零点 minTs、去重样本数、保护全跳过日且 WAL 写入立即失效缓存', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const ledger = require('../lib/meter-quota-ledger');
  const collector = require('../lib/meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-daily-edge-'));
  try {
    const acct = 'acct_fedcba9876543210';
    const r7 = at(2026, 12, 27, 5, 46);
    const r5 = at(2026, 12, 22, 5, 0);
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const pushDual = (day, h, m, f5, f7) => {
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, 12, day, h, m),
        pools: {
          shared_gemini_main: {
            source: 'host_quota_summary',
            buckets: {
              '5h': { source: 'host_quota_summary', remainingFraction: f5, resetAtMs: r5, precisionDecimals: 5 },
              weekly: { source: 'host_quota_summary', remainingFraction: f7, resetAtMs: r7, precisionDecimals: 5 }
            }
          }
        }
      }, { stateDir: tmpDir, ledgerJsonPath });
    };

    // 仅录到 10:00 的截断日：唯一一天被 30m 保护跳过时，绝不可误报 repaired=true 或盖章 accountingVersion=2
    pushDual(21, 9, 0, 0.95, 0.90);
    pushDual(21, 10, 0, 0.94, 0.89);
    const truncatedOnly = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 18, 0), frac: 0.85, resetAtMs: r7 } },
          days: {
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 15, events: 5, estimated: false } } },
              estimated: false, samples: 5,
              checkpoints: [{ t: 18 * 3600000, tokens: 50000, q5: 10, q7: 15 }]
            }
          }
        }
      }
    };
    const skipRes = ledger.reconcileDailyUsageStateFromRawSnapshots(truncatedOnly, { stateDir: tmpDir, ledgerJsonPath });
    assert.equal(skipRes.repaired, false);
    assert.equal(skipRes.state.accountingVersion, undefined);

    // 补全 2026-12-21 到 23:55，再加 2026-12-22 00:01 反弹 + 00:05 真实回落
    pushDual(21, 23, 55, 0.90, 0.85);
    pushDual(22, 0, 1, 0.904, 0.854); // 跨零点副本反弹
    pushDual(22, 0, 5, 0.895, 0.845); // 真实跌破前夜低水位
    const v1File = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: {},
          days: {
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 30, events: 20, estimated: false } } },
              estimated: false, samples: 1,
              checkpoints: [
                { t: 8 * 3600000, tokens: 0, q5: 0, q7: 0 }, // 早于 09:00 首条 raw 快照的合法 0 起点
                { t: 23 * 3600000 + 56 * 60000, tokens: 50000, q5: 25, q7: 30 }
              ]
            },
            '2026-12-22': {
              quota: { shared_gemini_main: { weekly: { pp: 5, events: 4, estimated: false } } },
              estimated: false, samples: 1,
              checkpoints: [{ t: 6 * 60000, tokens: 6000, q5: 3, q7: 5 }]
            }
          }
        }
      }
    };
    fs.writeFileSync(path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE), JSON.stringify(v1File));
    const load1 = collector.loadDailyUsageCompareState({ stateDir: tmpDir, agDir: tmpDir, nowMs: at(2026, 12, 22, 0, 10) });
    assert.equal(load1.accountingVersion, 2);
    assert.equal(load1.accounts[acct].days['2026-12-21'].samples, 3, '3 次快照不得按 2 窗口翻倍为 6');
    assert.equal(load1.accounts[acct].days['2026-12-21'].checkpoints[0].q7, 0, '早于首条快照的 0 起点检查点必须保留 0');
    assert.equal(load1.accounts[acct].days['2026-12-22'].estimated, true, '跨零点夹杂反弹后回落必须识别 crossesMidnight');
    assert.equal(load1.accounts[acct].last['shared_gemini_main|weekly'].minTs, at(2026, 12, 22, 0, 5));

    // 在 WAL 模式下继续写入新快照（不改 daily_usage_compare_v1.json），验证缓存按 WAL 变化失效
    pushDual(22, 0, 15, 0.885, 0.835);
    const load2 = collector.loadDailyUsageCompareState({ stateDir: tmpDir, agDir: tmpDir, nowMs: at(2026, 12, 22, 0, 20) });
    assert.equal(D.sumQuota(load2.accounts[acct].days['2026-12-22'], 'weekly').pp, 1.5, 'WAL 追加快照必须令修复缓存立即失效');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('meter-task-quota 在 5H 重置 2 秒滞后（含下降与小幅反弹）绝不误触发 post_reset 向今日用量灌水', () => {
  const tq = require('../lib/meter-task-quota');
  const reset5 = at(2026, 12, 22, 10, 0);
  const reset7 = at(2026, 12, 27, 5, 46);
  const mkSnap = (ts, f5, f7) => tq.normalizeHostQuotaSnapshot({
    ok: true,
    email: 'lag@example.com',
    accountScopeKey: 'acct_lag_tq',
    identityVerified: true,
    fetchedAtMs: ts,
    lastSuccessAtMs: ts,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs: ts,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        sourceType: 'quota_summary_and_configs',
        buckets: [
          { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', remainingFraction: f5, resetAtMs: reset5, resetTimeIso: new Date(reset5).toISOString() },
          { bucketId: 'gemini_7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: f7, resetAtMs: reset7, resetTimeIso: new Date(reset7).toISOString() }
        ]
      }]
    }
  }, { nowMs: ts });
  const prevSnap = mkSnap(at(2026, 12, 22, 9, 55), 0.90, 0.85);
  const lagDropSnap = mkSnap(reset5 + 2000, 0.89, 0.848);
  const lagBounceSnap = mkSnap(reset5 + 2000, 0.904, 0.854);

  // 1) 单轮计算在 2 秒滞后期间仍按同周期实测 1pp 而非 reset_crossed
  const obs = tq.evaluateTaskQuotaDelta({
    startSnapshot: prevSnap,
    endSnapshot: lagDropSnap,
    taskMeta: { taskId: 't-lag-1', sessionId: 's1', poolKey: 'shared_gemini_main', taskStatus: 'completed' },
    nowMs: reset5 + 2000
  });
  assert.equal(obs.windows['5h'].status, 'observed');
  assert.equal(obs.windows['5h'].deltaPp, 1);

  // 2) 估算轮次落在 reset5+1s：滞后下降走同周期 1pp（不走 post_reset 灌入 11pp）
  const cal = {};
  const estTurnA = tq.createEstimatedTurnQuotaObservation({
    taskId: 't-est-a', sessionId: 's1', accountScopeKey: 'acct_lag_tq', poolKey: 'shared_gemini_main',
    turnTokens: 100000, startedAtMs: reset5 + 1000, endedAtMs: reset5 + 1500, calibrationStore: cal, nowMs: reset5 + 1500
  });
  const recA = tq.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevSnap, nextRealSnap: lagDropSnap, estimatedTurns: [estTurnA], calibrationStore: cal, nowMs: reset5 + 2000
  });
  assert.equal(recA.windowReports['shared_gemini_main:5h'].crossedReset, false);
  assert.equal(recA.turns[0].windows['5h'].deltaPp, 1);
  assert.equal(recA.dailyAdjustments.some(a => a.segment === 'post_reset'), false);

  // 3) 滞后 + 同周期副本小幅反弹：resetBoundaryMs 必须为 null，绝不向 dailyAdjustments 推送 post_reset (9.6pp)
  const estTurnB = tq.createEstimatedTurnQuotaObservation({
    taskId: 't-est-b', sessionId: 's1', accountScopeKey: 'acct_lag_tq', poolKey: 'shared_gemini_main',
    turnTokens: 100000, startedAtMs: reset5 + 1000, endedAtMs: reset5 + 1500, calibrationStore: cal, nowMs: reset5 + 1500
  });
  const recB = tq.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevSnap, nextRealSnap: lagBounceSnap, estimatedTurns: [estTurnB], calibrationStore: cal, nowMs: reset5 + 2000
  });
  assert.equal(recB.windowReports['shared_gemini_main:5h'].resetBoundaryMs, null);
  assert.equal(recB.dailyAdjustments.some(a => a.segment === 'post_reset'), false);

  // 4) 端到端串联 daily-usage-compare：2 秒滞后下降仅计 1pp，绝不被 post_reset 叠加 11pp 成 12pp
  const dailySt = D.createEmptyState();
  D.applyQuotaSnapshot(dailySt, prevSnap);
  D.applyEstimatedTurnQuota(dailySt, { accountKey: 'acct_lag_tq', poolKey: 'shared_gemini_main', windowKey: '5h', pp: 1.5, ts: reset5 + 1500 });
  D.reconcileDailyUsageFromRealSnapshot(dailySt, lagDropSnap, { adjustments: recA.dailyAdjustments, tokensNow: { total: 100000 } });
  assert.equal(D.sumQuota(dailySt.accounts.acct_lag_tq.days['2026-12-22'], '5h').pp, 1);
});

test('reconcileDailyUsageStateFromRawSnapshots 不复活已裁剪/超期旧日，且现存日全部被跳过时绝不盖章根 accountingVersion=2', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const ledger = require('../lib/meter-quota-ledger');
  const collector = require('../lib/meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-daily-no-resurrect-'));
  try {
    const acct = 'acct_1122334455667788';
    const r7Old = at(2026, 11, 8, 5, 46);
    const r7Cur = at(2026, 12, 27, 5, 46);
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const pushRaw = (mo, day, h, m, f7, r7) => {
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, mo, day, h, m),
        pools: {
          shared_gemini_main: {
            source: 'host_quota_summary',
            buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f7, resetAtMs: r7, precisionDecimals: 5 } }
          }
        }
      }, { stateDir: tmpDir, ledgerJsonPath });
    };
    // 1) 超出 14 天保留窗口的旧日 (2026-11-01)
    pushRaw(11, 1, 10, 0, 0.98, r7Old);
    pushRaw(11, 1, 12, 0, 0.95, r7Old);
    // 2) 保留窗口内但已从 acct.days 删除/缺失的历史日 (2026-12-20)
    pushRaw(12, 20, 10, 0, 0.99, r7Cur);
    pushRaw(12, 20, 18, 0, 0.95, r7Cur);
    // 3) 现存存活日 (2026-12-21)，但原始快照只录到 10:00（比现有检查点 18:00 早 >30 分钟，被守卫跳过）
    pushRaw(12, 21, 9, 0, 0.95, r7Cur);
    pushRaw(12, 21, 10, 0, 0.94, r7Cur);

    const nowMs = at(2026, 12, 21, 18, 5);
    const liveOnlyTruncated = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 18, 0), frac: 0.90, resetAtMs: r7Cur } },
          days: {
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 6.5, events: 10, estimated: false } } },
              estimated: false, samples: 10,
              checkpoints: [{ t: 18 * 3600000, tokens: 60000, q5: null, q7: 6.5 }]
            }
          }
        }
      }
    };

    // 直接调用 reconcile：绝不可复活缺失的 2026-12-20 或超期的 2026-11-01，更不可在现存日全跳过时返回 repaired=true / accountingVersion=2
    const directRes = ledger.reconcileDailyUsageStateFromRawSnapshots(liveOnlyTruncated, {
      stateDir: tmpDir, ledgerJsonPath, nowMs, keepDays: 14
    });
    assert.equal(directRes.repaired, false);
    assert.equal(directRes.state.accountingVersion, undefined);
    assert.equal(directRes.state.accounts[acct].days['2026-12-20'], undefined, '缺失的历史日绝不可被复活');
    assert.equal(directRes.state.accounts[acct].days['2026-11-01'], undefined, '超出保留窗口的旧日绝不可被复活');
    assert.equal(directRes.state.accounts[acct].days['2026-12-21'].accountingVersion, undefined);
    assert.equal(D.sumQuota(directRes.state.accounts[acct].days['2026-12-21'], 'weekly').pp, 6.5);

    // 若 acct.days 中仍残留一条超期旧日 (2026-11-01) + 一条被跳过的存活日 (2026-12-21)：超期日绝不计为有效修复
    const withExpiredDay = JSON.parse(JSON.stringify(liveOnlyTruncated));
    withExpiredDay.accounts[acct].days['2026-11-01'] = {
      quota: { shared_gemini_main: { weekly: { pp: 25, events: 20, estimated: false } } },
      estimated: false, samples: 20,
      checkpoints: [{ t: 12 * 3600000, tokens: 10000, q5: null, q7: 25 }]
    };
    const expiredRes = ledger.reconcileDailyUsageStateFromRawSnapshots(withExpiredDay, {
      stateDir: tmpDir, ledgerJsonPath, nowMs, keepDays: 14
    });
    assert.equal(expiredRes.repaired, false);
    assert.equal(expiredRes.state.accountingVersion, undefined);
    assert.equal(expiredRes.state.accounts[acct].days['2026-12-20'], undefined);

    // 通过 collector.loadDailyUsageCompareState 端到端加载：超期日被裁剪、缺失日不复活、根版本保持未升级
    fs.writeFileSync(path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE), JSON.stringify(withExpiredDay));
    const loaded = collector.loadDailyUsageCompareState({ stateDir: tmpDir, agDir: tmpDir, nowMs });
    assert.equal(loaded.accountingVersion, undefined);
    assert.equal(loaded.accounts[acct].days['2026-11-01'], undefined);
    assert.equal(loaded.accounts[acct].days['2026-12-20'], undefined);
    assert.equal(loaded.accounts[acct].days['2026-12-21'].accountingVersion, undefined);
    assert.equal(D.sumQuota(loaded.accounts[acct].days['2026-12-21'], 'weekly').pp, 6.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncDailyUsageCompareState 在磁盘仍为 v1 时，即使 incoming 等于内存修复后的 v2 状态也必须落盘持久化', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const ledger = require('../lib/meter-quota-ledger');
  const collector = require('../lib/meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-daily-sync-persist-v2-'));
  try {
    const acct = 'acct_9988776655443322';
    const r7 = at(2026, 12, 27, 5, 46);
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const pushRaw = (h, m, f7) => {
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, 12, 20, h, m),
        pools: {
          shared_gemini_main: {
            source: 'host_quota_summary',
            buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f7, resetAtMs: r7, precisionDecimals: 5 } }
          }
        }
      }, { stateDir: tmpDir, ledgerJsonPath });
    };
    pushRaw(10, 0, 0.990);
    pushRaw(11, 0, 0.985);
    pushRaw(12, 0, 0.990);
    pushRaw(18, 0, 0.950); // 真实消耗 4pp

    const v1OnDisk = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 20, 18, 0), frac: 0.950, resetAtMs: r7 } },
          days: {
            '2026-12-20': {
              quota: { shared_gemini_main: { weekly: { pp: 28.0, events: 50, estimated: false } } },
              estimated: false, samples: 50,
              checkpoints: [{ t: 18 * 3600000, tokens: 40000, q5: null, q7: 28.0 }]
            }
          }
        }
      }
    };
    const filePath = path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE);
    const nowMs = at(2026, 12, 21, 9, 0);
    const opts = { stateDir: tmpDir, agDir: tmpDir, nowMs };
    fs.writeFileSync(filePath, JSON.stringify(v1OnDisk));

    // 1) loadDailyUsageCompareState 在内存中将 v1 修复为 v2（磁盘仍是 v1）
    const repairedInMem = collector.loadDailyUsageCompareState(opts);
    assert.equal(repairedInMem.accountingVersion, 2);
    assert.equal(D.sumQuota(repairedInMem.accounts[acct].days['2026-12-20'], 'weekly').pp, 4);
    assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).accountingVersion, undefined, '只读 load 绝不直接修改磁盘');

    // 2) 只读 sync 仍不写盘
    const roRes = collector.syncDailyUsageCompareState({ state: repairedInMem, readOnly: true, nowMs }, opts);
    assert.equal(roRes.ok, true);
    assert.equal(roRes.persisted, false);
    assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).accountingVersion, undefined);

    // 3) 写模式 sync 传入与内存修复结果完全一致的 v2 状态：必须落盘升级磁盘文件为 v2（不可误判 unchanged）
    const syncRes = collector.syncDailyUsageCompareState({ state: repairedInMem, nowMs }, opts);
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.persisted, true, '磁盘仍为 v1 时首次写模式同步必须持久化 v2 修复结果');
    assert.notEqual(syncRes.unchanged, true);
    const diskAfter = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(diskAfter.accountingVersion, 2);
    assert.equal(diskAfter.accounts[acct].days['2026-12-20'].accountingVersion, 2);
    assert.equal(D.sumQuota(diskAfter.accounts[acct].days['2026-12-20'], 'weekly').pp, 4);

    // 4) 磁盘已完成升级后再次传入同一 v2 状态：正确命中 unchanged 跳过冗余写盘
    const syncAgain = collector.syncDailyUsageCompareState({ state: syncRes.state, nowMs }, opts);
    assert.equal(syncAgain.ok, true);
    assert.equal(syncAgain.persisted, false);
    assert.equal(syncAgain.unchanged, true);

    // 5) 场景补测：磁盘被还原为 v1 且未提前 load，直接用旧 v1 localStorage 发起写模式 sync 也应一次落盘为 v2
    fs.writeFileSync(filePath, JSON.stringify(v1OnDisk));
    const directSyncFromV1 = collector.syncDailyUsageCompareState({ state: v1OnDisk, nowMs }, opts);
    assert.equal(directSyncFromV1.ok, true);
    assert.equal(directSyncFromV1.persisted, true);
    const diskAfter2 = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(diskAfter2.accountingVersion, 2);
    assert.equal(D.sumQuota(diskAfter2.accounts[acct].days['2026-12-20'], 'weekly').pp, 4);

    // 6) 部分日修复与后续收敛闭环：2026-12-20 可修复、2026-12-21 半日截断被跳过
    //    首次 sync 仅持久化 2026-12-20 的日级 v2（根不提前盖章 2），二次 sync 命中 unchanged 不重复写盘；
    //    随后校验两种收敛路径：(a) 跳过日自然过期超出 14 天后自动收敛升根 v2；(b) 跳过日补齐快照后修复并升根 v2。
    const r7Cur = r7;
    ledger.ingestHostQuotaSnapshotToLedger({
      isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, 12, 21, 10, 0),
      pools: {
        shared_gemini_main: {
          source: 'host_quota_summary',
          buckets: { weekly: { source: 'host_quota_summary', remainingFraction: 0.940, resetAtMs: r7Cur, precisionDecimals: 5 } }
        }
      }
    }, { stateDir: tmpDir, ledgerJsonPath });
    const partialV1OnDisk = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 18, 0), frac: 0.900, resetAtMs: r7Cur } },
          days: {
            '2026-12-20': {
              quota: { shared_gemini_main: { weekly: { pp: 28.0, events: 50, estimated: false } } },
              estimated: false, samples: 50,
              checkpoints: [{ t: 18 * 3600000, tokens: 40000, q5: null, q7: 28.0 }]
            },
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 6.5, events: 10, estimated: false } } },
              estimated: false, samples: 10,
              checkpoints: [{ t: 18 * 3600000, tokens: 60000, q5: null, q7: 6.5 }]
            }
          }
        }
      }
    };
    const partialNowMs = at(2026, 12, 21, 18, 5);
    const partialOpts = { stateDir: tmpDir, agDir: tmpDir, nowMs: partialNowMs };
    fs.writeFileSync(filePath, JSON.stringify(partialV1OnDisk));
    const partialLoaded = collector.loadDailyUsageCompareState(partialOpts);
    assert.equal(partialLoaded.accountingVersion, undefined);
    assert.equal(partialLoaded.accounts[acct].days['2026-12-20'].accountingVersion, 2);
    assert.equal(partialLoaded.accounts[acct].days['2026-12-21'].accountingVersion, undefined);

    const partialSync1 = collector.syncDailyUsageCompareState({ state: partialLoaded, nowMs: partialNowMs }, partialOpts);
    assert.equal(partialSync1.ok, true);
    assert.equal(partialSync1.persisted, true, '部分日修复首次写模式 sync 必须将已修日落盘');
    const diskPartial = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(diskPartial.accountingVersion, undefined);
    assert.equal(diskPartial.accounts[acct].days['2026-12-20'].accountingVersion, 2);
    assert.equal(D.sumQuota(diskPartial.accounts[acct].days['2026-12-20'], 'weekly').pp, 4);

    // 再次同步相同状态且 SQLite 未补齐：必须命中 unchanged，绝不循环写盘
    const partialSync2 = collector.syncDailyUsageCompareState({ state: partialSync1.state, nowMs: partialNowMs }, partialOpts);
    assert.equal(partialSync2.ok, true);
    assert.equal(partialSync2.persisted, false);
    assert.equal(partialSync2.unchanged, true);

    // (a) 次日由真实 v2 applyQuotaSnapshot 自然创建 2026-12-22（自动带日级 accountingVersion=2），
    //     当未修复的 2026-12-21 自然滚出 14 天保留窗口后自动收敛升级根 accountingVersion=2
    const onlyV2Surviving = JSON.parse(JSON.stringify(diskPartial));
    D.applyQuotaSnapshot(onlyV2Surviving, snap(acct, at(2026, 12, 22, 10, 0), 0.90, 0.89, { reset7: r7Cur }));
    assert.equal(onlyV2Surviving.accounts[acct].days['2026-12-22'].accountingVersion, 2, '跨日新建天应自动标记日级 accountingVersion=2');
    const expiredConvergence = ledger.reconcileDailyUsageStateFromRawSnapshots(onlyV2Surviving, {
      stateDir: tmpDir, ledgerJsonPath, nowMs: at(2027, 1, 5, 12, 0), keepDays: 14
    });
    assert.equal(expiredConvergence.repaired, true);
    assert.equal(expiredConvergence.state.accountingVersion, 2);

    // (b) 当 2026-12-21 补齐快照后，下一次写模式 sync 自动完成修复并将根升至 accountingVersion=2 落盘
    ledger.ingestHostQuotaSnapshotToLedger({
      isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, 12, 21, 18, 0),
      pools: {
        shared_gemini_main: {
          source: 'host_quota_summary',
          buckets: { weekly: { source: 'host_quota_summary', remainingFraction: 0.910, resetAtMs: r7Cur, precisionDecimals: 5 } }
        }
      }
    }, { stateDir: tmpDir, ledgerJsonPath });
    const partialSync3 = collector.syncDailyUsageCompareState({ state: partialSync1.state, nowMs: partialNowMs }, partialOpts);
    assert.equal(partialSync3.ok, true);
    assert.equal(partialSync3.persisted, true);
    const diskFinal = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(diskFinal.accountingVersion, 2);
    assert.equal(diskFinal.accounts[acct].days['2026-12-21'].accountingVersion, 2);
    assert.equal(D.sumQuota(diskFinal.accounts[acct].days['2026-12-21'], 'weekly').pp, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeStates/syncDailyUsageCompareState 严防旧 v1 回流提前锁死根 v2、防 v1 反污染根 v2 新日，并校验头尾截断守卫与 SQLite writeEpoch 递增', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const ledger = require('../lib/meter-quota-ledger');
  const collector = require('../lib/meter-collector');
  const storage = require('../lib/meter-storage');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-daily-v2-hardening-'));
  try {
    const acct = 'acct_aabb112233445566';
    const r7 = at(2026, 12, 27, 5, 46);
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerJsonPath);
    const pushRaw = (day, h, m, f7) => ledger.ingestHostQuotaSnapshotToLedger({
      isFresh: true, source: 'host_quota_summary', accountScopeKey: acct, fetchedAtMs: at(2026, 12, day, h, m),
      pools: {
        shared_gemini_main: {
          source: 'host_quota_summary',
          buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f7, resetAtMs: r7, precisionDecimals: 5 } }
        }
      }
    }, { stateDir: tmpDir, ledgerJsonPath });

    // 1) withPricingDatabaseSync 每次写入都必须严格递增 sqliteWriteEpoch（而非仅首次建库递增）
    pushRaw(19, 10, 0, 0.99);
    const ep1 = storage.getSqliteWriteEpoch(sqlitePath);
    pushRaw(19, 18, 0, 0.96); // 2026-12-19 真实消耗 3pp
    const ep2 = storage.getSqliteWriteEpoch(sqlitePath);
    pushRaw(20, 10, 0, 0.96);
    const ep3 = storage.getSqliteWriteEpoch(sqlitePath);
    pushRaw(20, 18, 0, 0.92); // 2026-12-20 真实消耗 4pp
    assert.ok(ep1 > 0 && ep2 > ep1 && ep3 > ep2, `expected monotonic sqliteWriteEpoch, got ${ep1}, ${ep2}, ${ep3}`);

    // 2) 磁盘已升根 v2（仅含 12-20），旧版 v1 localStorage 回流带来未修复的 12-19（虚高 28pp）：
    //    纯 mergeStates 绝不提前给含未验证旧日的合并态盖章根 v2；
    //    syncDailyUsageCompareState 应即刻利用 SQLite 校准 12-19 为 3pp 并保持根 v2 落盘。
    const diskV2 = {
      schemaVersion: 1,
      accountingVersion: 2,
      accounts: {
        [acct]: {
          last: {},
          days: {
            '2026-12-20': {
              accountingVersion: 2,
              quota: { shared_gemini_main: { weekly: { pp: 4, events: 2, estimated: false } } },
              estimated: false, samples: 2,
              checkpoints: [{ t: 18 * 3600000, tokens: 1000, q5: null, q7: 4 }]
            }
          }
        }
      }
    };
    const legacyBackflow = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: {},
          days: {
            '2026-12-19': {
              quota: { shared_gemini_main: { weekly: { pp: 28, events: 40, estimated: false } } },
              estimated: false, samples: 40,
              checkpoints: [{ t: 18 * 3600000, tokens: 1000, q5: null, q7: 28 }]
            }
          }
        }
      }
    };
    const pureMerged = D.mergeStates(diskV2, legacyBackflow, at(2026, 12, 21, 9, 0));
    assert.equal(pureMerged.accountingVersion, undefined, '合并引入未验证 v1 存活日时绝不可继续盖章根 v2');
    assert.equal(pureMerged.accounts[acct].days['2026-12-20'].accountingVersion, 2);
    assert.equal(pureMerged.accounts[acct].days['2026-12-19'].accountingVersion, undefined);

    const filePath = path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE);
    const nowMs = at(2026, 12, 21, 9, 0);
    const opts = { stateDir: tmpDir, agDir: tmpDir, nowMs };
    fs.writeFileSync(filePath, JSON.stringify(diskV2));
    const syncBackflow = collector.syncDailyUsageCompareState({ state: legacyBackflow, nowMs }, opts);
    assert.equal(syncBackflow.ok, true);
    assert.equal(syncBackflow.persisted, true);
    assert.equal(syncBackflow.state.accountingVersion, 2);
    assert.equal(D.sumQuota(syncBackflow.state.accounts[acct].days['2026-12-19'], 'weekly').pp, 3, '旧 v1 回流日必须在当次 sync 中立即校准为 3pp');
    const reloaded = collector.loadDailyUsageCompareState(opts);
    assert.equal(reloaded.accountingVersion, 2);
    assert.equal(D.sumQuota(reloaded.accounts[acct].days['2026-12-19'], 'weekly').pp, 3);

    // 3) 已升根 v2 的状态创建新日（即使旧格式未显式写日级 accountingVersion），合并旧版 v1 虚高态绝不被反污染
    const v2RootOnly = { schemaVersion: 1, accountingVersion: 2, accounts: {} };
    D.applyQuotaSnapshot(v2RootOnly, snap(acct, at(2026, 12, 22, 10, 0), 0.95, 0.90, { reset7: r7 }));
    D.applyQuotaSnapshot(v2RootOnly, snap(acct, at(2026, 12, 22, 11, 0), 0.95, 0.86, { reset7: r7 }));
    assert.equal(v2RootOnly.accounts[acct].days['2026-12-22'].accountingVersion, 2);
    delete v2RootOnly.accounts[acct].days['2026-12-22'].accountingVersion; // 模拟缺省日级标记的根 v2 新日
    const staleV1Today = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: {},
          days: {
            '2026-12-22': {
              quota: { shared_gemini_main: { weekly: { pp: 25, events: 30, estimated: false } } },
              estimated: false, samples: 30, checkpoints: []
            }
          }
        }
      }
    };
    const mergedNewDay = D.mergeStates(v2RootOnly, staleV1Today, at(2026, 12, 22, 12, 0));
    assert.equal(mergedNewDay.accountingVersion, 2);
    assert.equal(D.sumQuota(mergedNewDay.accounts[acct].days['2026-12-22'], 'weekly').pp, 4, '根 v2 新日必须压倒旧版 v1 虚高值');

    // 4) 冷启动空 localStorage 在 hydrate 前抢先收到 1 次快照，绝不可打日级 v2 覆盖后端尚未升级的今日记录
    const coldLocal = D.createEmptyState();
    D.applyQuotaSnapshot(coldLocal, snap(acct, at(2026, 12, 22, 17, 5), 0.90, 0.80, { reset7: r7 }));
    assert.equal(coldLocal.accounts[acct].days['2026-12-22'].accountingVersion, undefined);
    const serverV1Today = {
      schemaVersion: 1,
      accounts: {
        [acct]: {
          last: {},
          days: {
            '2026-12-22': {
              quota: { shared_gemini_main: { weekly: { pp: 12, events: 15, estimated: false } } },
              estimated: false, samples: 15, checkpoints: []
            }
          }
        }
      }
    };
    const hydratedCold = D.mergeStates(serverV1Today, coldLocal, at(2026, 12, 22, 17, 6));
    assert.equal(D.sumQuota(hydratedCold.accounts[acct].days['2026-12-22'], 'weekly').pp, 12, '冷启动空壳快照不得抹零后端当日既有记录');

    // 5) 头部截断守卫：SQLite 14:00 才起录，而上午 10:00/12:00 已有非零消耗检查点，绝不可拿 14:00~14:30 的 1pp 抹掉上午 10pp
    const acctHead = 'acct_headtrunc000001';
    for (const [h, m, f] of [[14, 0, 0.90], [14, 30, 0.89]]) {
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acctHead, fetchedAtMs: at(2026, 12, 21, h, m),
        pools: { shared_gemini_main: { source: 'host_quota_summary', buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f, resetAtMs: r7, precisionDecimals: 5 } } } }
      }, { stateDir: tmpDir, ledgerJsonPath });
    }
    const headTruncState = {
      schemaVersion: 1,
      accounts: {
        [acctHead]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 14, 30), frac: 0.89, resetAtMs: r7 } },
          days: {
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 11, events: 12, estimated: false } } },
              estimated: false, samples: 12, firstTs: at(2026, 12, 21, 8, 0),
              checkpoints: [
                { t: 10 * 3600000, tokens: 50000, q5: 4, q7: 5 },
                { t: 14 * 3600000 + 30 * 60000, tokens: 100000, q5: 9, q7: 11 }
              ]
            }
          }
        }
      }
    };
    const headRes = ledger.reconcileDailyUsageStateFromRawSnapshots(headTruncState, {
      stateDir: tmpDir, ledgerJsonPath, nowMs: at(2026, 12, 21, 14, 35), keepDays: 14
    });
    assert.equal(headRes.repaired, false);
    assert.equal(headRes.state.accountingVersion, undefined);
    assert.equal(D.sumQuota(headRes.state.accounts[acctHead].days['2026-12-21'], 'weekly').pp, 11);

    // 6) 尾部守卫兜底：checkpoints 为空但同日 acct.last 为 18:00，远晚于 SQLite 10:00 快照时同样跳过保护
    const acctTail = 'acct_tailnolastcp001';
    for (const [h, f] of [[9, 0.95], [10, 0.94]]) {
      ledger.ingestHostQuotaSnapshotToLedger({
        isFresh: true, source: 'host_quota_summary', accountScopeKey: acctTail, fetchedAtMs: at(2026, 12, 21, h, 0),
        pools: { shared_gemini_main: { source: 'host_quota_summary', buckets: { weekly: { source: 'host_quota_summary', remainingFraction: f, resetAtMs: r7, precisionDecimals: 5 } } } }
      }, { stateDir: tmpDir, ledgerJsonPath });
    }
    const tailNoCpState = {
      schemaVersion: 1,
      accounts: {
        [acctTail]: {
          last: { 'shared_gemini_main|weekly': { ts: at(2026, 12, 21, 18, 0), frac: 0.88, resetAtMs: r7 } },
          days: {
            '2026-12-21': {
              quota: { shared_gemini_main: { weekly: { pp: 7, events: 8, estimated: false } } },
              estimated: false, samples: 8, checkpoints: []
            }
          }
        }
      }
    };
    const tailNoCpRes = ledger.reconcileDailyUsageStateFromRawSnapshots(tailNoCpState, {
      stateDir: tmpDir, ledgerJsonPath, nowMs: at(2026, 12, 21, 18, 5), keepDays: 14
    });
    assert.equal(tailNoCpRes.repaired, false);
    assert.equal(tailNoCpRes.state.accountingVersion, undefined);
    assert.equal(D.sumQuota(tailNoCpRes.state.accounts[acctTail].days['2026-12-21'], 'weekly').pp, 7);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
