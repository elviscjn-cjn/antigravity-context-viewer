'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const D = require(path.join(ROOT_DIR, 'src/renderer/daily-usage-compare'));
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('v1.0.29 切片 4-1: daily-usage-compare 免疫 tokens:null 检查点失真、计入 cacheWrite 且支持大小写无关账号与确定性时区', () => {
  const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
  const s = D.createEmptyState();

  // 昨日 09:00 仅配额刷新（tokens: null），10:00 记入 2000，12:00 记入 6000
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 9, 0), {});
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 10, 0), { total: 2000 });
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 12, 0), { total: 6000 });

  // 今日 08:30 仅配额刷新（tokens: null），09:00 记入首个有效 Token 检查点 1000，随后消耗 10pp 5H
  D.applyQuotaSnapshot(s, {
    schemaVersion: 1,
    accountScopeKey: 'ACCT_DAILY',
    fetchedAtMs: at(2026, 12, 14, 8, 30),
    isFresh: true,
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        buckets: { '5h': { windowKey: '5h', remainingFraction: 0.90, resetAtMs: at(2026, 12, 14, 15, 0) } }
      }
    }
  });
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 14, 8, 30), {});
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 14, 9, 0), { total: 1000 });
  D.applyQuotaSnapshot(s, {
    schemaVersion: 1,
    accountScopeKey: 'acct_daily',
    fetchedAtMs: at(2026, 12, 14, 11, 0),
    isFresh: true,
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        buckets: { '5h': { windowKey: '5h', remainingFraction: 0.80, resetAtMs: at(2026, 12, 14, 15, 0) } }
      }
    }
  });

  const tokensByDay = {
    '2026-12-13': { input: 1000, cacheWrite: 2000, cache: 2500, output: 500 },
    '2026-12-14': { input: 500, cacheWrite: 1500, cache: 2500, output: 500 } // 总和 5000（无显式 total 字段）
  };

  // 昨日 09:30 早于首个有效 Token 检查点 10:00 -> 必须返回 null，不能把 09:00 的 null 当 0 插值！
  const cmpEarly = D.buildDailyComparison(s, 'acct_daily', at(2026, 12, 14, 9, 30), tokensByDay);
  assert.equal(cmpEarly.yesterdaySameTime.tokens, null, 'tokens:null 检查点绝不可被 Number(null) 当 0 参与插值');

  // 今日 11:00：大小写无关命中 ACCT_DAILY，昨日同时刻在 10:00(2000)~12:00(6000) 插值 = 4000
  const cmp = D.buildDailyComparison(s, 'acct_daily', at(2026, 12, 14, 11, 0), tokensByDay);
  assert.equal(cmp.today.tokens, 5000, '应将 cacheWrite 计入今日总 Token');
  assert.equal(cmp.today.cacheWrite, 1500);
  assert.equal(cmp.yesterdayFull.tokens, 6000, '应将 cacheWrite 计入昨日总 Token');
  assert.equal(Math.round(cmp.yesterdaySameTime.tokens), 4000);
  // 效率：今日 5000 减去首个有效检查点 1000（跳过 08:30 的 null）= 4000 / 10pp = 400
  assert.equal(cmp.efficiency.today5, 400, '首个有效检查点必须跳过 tokens:null');

  // 验证确定性 tzOffsetMinutes 日切（2026-12-14T23:30Z 在 UTC+8 已是 2026-12-15）
  const utcLateMs = Date.parse('2026-12-14T23:30:00.000Z');
  assert.equal(D.localDayKey(utcLateMs, 480), '2026-12-15');
  assert.equal(D.previousDayKey(utcLateMs, 480), '2026-12-14');
});

test('v1.0.29 切片 4-2: daily-usage-compare 跨过 prev.resetAtMs（即使 cur.resetAtMs 缺失）不记假消耗', () => {
  const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
  const s = D.createEmptyState();
  D.applyQuotaSnapshot(s, {
    schemaVersion: 1,
    accountScopeKey: 'acct_rst',
    fetchedAtMs: at(2026, 12, 14, 10, 0),
    isFresh: true,
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        buckets: {
          '5h': { windowKey: '5h', remainingFraction: 0.80, resetAtMs: at(2026, 12, 14, 12, 0) }
        }
      }
    }
  });
  // 13:00 已跨过 12:00 重置点，新周期已消耗 30% 到 70%，且服务端暂未返回 resetAtMs
  const applied = D.applyQuotaSnapshot(s, {
    schemaVersion: 1,
    accountScopeKey: 'acct_rst',
    fetchedAtMs: at(2026, 12, 14, 13, 0),
    isFresh: true,
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        buckets: {
          '5h': { windowKey: '5h', remainingFraction: 0.70, resetAtMs: null }
        }
      }
    }
  });
  assert.equal(applied.length, 0, '跨过 prev.resetAtMs 后不可把旧周期 80% 减新周期 70% 误记为 10pp 消耗');
  assert.equal(D.sumQuota(s.accounts.acct_rst.days['2026-12-14'], '5h').pp, 0);
});

test('v1.0.29 切片 4-3: AccountsManager.recordQuotaComparisonSample 识别 resetAtMs 跨重置边界，严防新周期跌破旧值被标成连续区间', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-iv-rst-'));
  try {
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      pluginSettingsDir: tmpDir,
      agDir: tmpDir
    });
    const t0 = Date.parse('2026-12-14T10:00:00.000Z');
    const resetAt = t0 + 5 * 60 * 1000; // 10:05 重置
    const t1 = t0 + 10 * 60 * 1000; // 10:10 采样（跨过 10:05 重置，且新周期已烧至 70% < 80%）

    mgr.addAccountWithCredential({
      email: 'reset.cross@example.com',
      name: 'Reset Cross',
      accessToken: 'tok-rc',
      refreshToken: 'ref-rc'
    });
    // 第一次同步：80%，resetAtMs 为 10:05（用 resetAtMs 数值，不带 resetTimeIso）
    mgr.syncActiveHostQuotaSnapshot({
      fetchedAtMs: t0,
      snapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          remainingFraction: 0.80,
          primaryBucket: { windowKey: '5h', remainingFraction: 0.80, resetAtMs: resetAt },
          buckets: [{ windowKey: '5h', remainingFraction: 0.80, resetAtMs: resetAt }]
        }]
      }
    }, 'reset.cross@example.com');

    // 第二次同步：10:10 剩余 70%，暂缺 next resetTimeIso/resetAtMs
    mgr.syncActiveHostQuotaSnapshot({
      fetchedAtMs: t1,
      snapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          remainingFraction: 0.70,
          primaryBucket: { windowKey: '5h', remainingFraction: 0.70 },
          buckets: [{ windowKey: '5h', remainingFraction: 0.70 }]
        }]
      }
    }, 'reset.cross@example.com');

    const overview = mgr.getOverviewState();
    const intervals = overview.quotaIntervals || [];
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].isReliableContinuous, false, '跨过 prev.resetAtMs 的区间必须标记不可靠，不得污染斜率回归');
    assert.ok(intervals[0].splitReason, '应记录切段原因（quota_reset 或 rolling_recovery）');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
