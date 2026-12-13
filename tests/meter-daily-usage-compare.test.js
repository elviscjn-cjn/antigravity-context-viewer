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
