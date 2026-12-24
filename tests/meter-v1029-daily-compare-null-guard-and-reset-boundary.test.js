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

  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 9, 0), {});
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 10, 0), { total: 2000 });
  D.recordCheckpoint(s, 'ACCT_DAILY', at(2026, 12, 13, 12, 0), { total: 6000 });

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
    '2026-12-14': { input: 500, cacheWrite: 1500, cache: 2500, output: 500 }
  };

  const cmpEarly = D.buildDailyComparison(s, 'acct_daily', at(2026, 12, 14, 9, 30), tokensByDay);
  assert.equal(cmpEarly.yesterdaySameTime.tokens, null, 'tokens:null 检查点绝不可被 Number(null) 当 0 参与插值');

  const cmp = D.buildDailyComparison(s, 'acct_daily', at(2026, 12, 14, 11, 0), tokensByDay);
  assert.equal(cmp.today.tokens, 5000, '应将 cacheWrite 计入今日总 Token');
  assert.equal(cmp.today.cacheWrite, 1500);
  assert.equal(cmp.yesterdayFull.tokens, 6000, '应将 cacheWrite 计入昨日总 Token');
  assert.equal(Math.round(cmp.yesterdaySameTime.tokens), 4000);
  assert.equal(cmp.efficiency.today5, 400, '首个有效检查点必须跳过 tokens:null');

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
    const resetAt = t0 + 5 * 60 * 1000;
    const t1 = t0 + 10 * 60 * 1000;

    mgr.addAccountWithCredential({
      email: 'reset.cross@example.com',
      name: 'Reset Cross',
      accessToken: 'tok-rc',
      refreshToken: 'ref-rc'
    });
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
