'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const D = require('../src/renderer/daily-usage-compare');
const collector = require('../lib/meter-collector');

const at = (y, mo, d, h, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();

function makeTempStateDir(prefix) {
  const root = process.env.TEMP || process.env.TMP || os.tmpdir();
  return fs.mkdtempSync(path.join(root, prefix));
}

function makeQuotaSnap(acct, ts, f5, f7, opts = {}) {
  return {
    schemaVersion: 1,
    accountScopeKey: acct,
    fetchedAtMs: ts,
    isFresh: opts.isFresh !== false,
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        buckets: {
          '5h': { windowKey: '5h', remainingFraction: f5, resetAtMs: opts.reset5 ?? at(2026, 12, 19, 23, 0) },
          weekly: { windowKey: 'weekly', remainingFraction: f7, resetAtMs: opts.reset7 ?? at(2026, 12, 25, 0, 0) }
        }
      }
    }
  };
}

test('后端持久化与随机端口重启恢复：新端口 localStorage 为空时通过 daily_usage_compare_v1.json 无损恢复昨日同刻对比', () => {
  const tmpDir = makeTempStateDir('acv-daily-sync-');
  try {
    const acct = 'acct_0123456789abcdef';
    const nowMs = at(2026, 12, 19, 10, 30, 0);

    // 1. 模拟旧端口窗口在昨日与今日收集到额度快照和盘中检查点并同步落盘
    const oldPortState = D.createEmptyState();
    D.applyQuotaSnapshot(oldPortState, makeQuotaSnap(acct, at(2026, 12, 18, 8, 0), 1.0, 0.9));
    D.applyQuotaSnapshot(oldPortState, makeQuotaSnap(acct, at(2026, 12, 18, 9, 0), 0.9, 0.88));
    D.recordCheckpoint(oldPortState, acct, at(2026, 12, 18, 9, 0), { total: 100000 });
    D.applyQuotaSnapshot(oldPortState, makeQuotaSnap(acct, at(2026, 12, 18, 12, 0), 0.7, 0.84));
    D.recordCheckpoint(oldPortState, acct, at(2026, 12, 18, 12, 0), { total: 400000 });

    // 超期 20 天前旧记录应被自动清理
    D.applyQuotaSnapshot(oldPortState, makeQuotaSnap(acct, at(2026, 11, 20, 9, 0), 0.9, 0.9));

    const saveRes = collector.syncDailyUsageCompareState(
      { state: oldPortState, nowMs },
      { stateDir: tmpDir }
    );
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.persisted, true);
    assert.ok(fs.existsSync(path.join(tmpDir, collector.DAILY_USAGE_COMPARE_FILE)));
    assert.equal(saveRes.state.accounts[acct].days['2026-11-20'], undefined, '超过 14 天的历史记录应被裁剪');

    // 2. 模拟 Antigravity 2.x 随机端口重启：新端口 localStorage 完全为空
    const emptySyncRes = collector.syncDailyUsageCompareState(
      { state: D.createEmptyState(), nowMs },
      { stateDir: tmpDir }
    );
    assert.equal(emptySyncRes.ok, true);
    assert.ok(emptySyncRes.state.accounts[acct].days['2026-12-18'], '空状态绝不可覆盖已有后端历史');

    // 3. 新窗口合并后端状态 + 今日新快照后立即对比昨日同刻 10:30
    const coldLocalState = D.createEmptyState();
    const restored = D.mergeStates(emptySyncRes.state, coldLocalState, nowMs);
    D.applyQuotaSnapshot(restored, makeQuotaSnap(acct, at(2026, 12, 19, 9, 0), 0.95, 0.84));
    D.applyQuotaSnapshot(restored, makeQuotaSnap(acct, at(2026, 12, 19, 10, 30), 0.78, 0.80));

    const dailyMap = {
      '2026-12-18': { input: 100000, cache: 280000, output: 20000, total: 400000 },
      '2026-12-19': { input: 80000, cache: 240000, output: 30000, total: 350000 }
    };
    const cmp = D.buildDailyComparison(restored, acct, nowMs, dailyMap);
    assert.equal(cmp.today.tokens, 350000);
    assert.equal(Math.round(cmp.yesterdaySameTime.tokens), 250000);
    assert.equal(Math.round(cmp.delta.tokens), 100000);
    assert.equal(Math.round(cmp.yesterdaySameTime.q5), 20);
    assert.equal(Math.round(cmp.delta.q5), -3);
    assert.equal(Math.round(cmp.yesterdaySameTime.q7), 4);
    assert.equal(Math.round(cmp.delta.q7), 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('账本 1 分钟分时桶 + task_quota_history_v1.json 权威回填：冷启动零 checkpoint 也能精确对比昨日同刻，且昨日下午首用时今日上午昨日同刻为 0', () => {
  const acct = 'acct_fedcba9876543210';
  const nowMorning = new Date(2026, 11, 19, 9, 30, 0);
  const nowMidday = new Date(2026, 11, 19, 14, 30, 30);

  // 昨日 14:00 (min=840) 有 100k token，14:30 (min=870) 有 60k token，18:00 (min=1080) 有 200k token
  // 另加一条纯 date 无精确时间记录，验证 resolveCallPreciseTimestampMs 不会误塞入 08:00 分钟桶
  const finalCallsEntries = [
    ['c1', {
      accountScopeKey: acct,
      date: '2026-12-18',
      timestamp: at(2026, 12, 18, 14, 0, 10),
      inputTokens: 20000, cacheTokens: 75000, outputTokens: 5000, totalTokens: 100000
    }],
    ['c2', {
      accountScopeKey: acct,
      date: '2026-12-18',
      created_at: new Date(at(2026, 12, 18, 14, 30, 5)).toISOString(),
      inputTokens: 10000, cacheTokens: 45000, outputTokens: 5000, totalTokens: 60000
    }],
    ['c3', {
      accountScopeKey: acct,
      date: '2026-12-18',
      timestamp: at(2026, 12, 18, 18, 0, 0),
      inputTokens: 50000, cacheTokens: 140000, outputTokens: 10000, totalTokens: 200000
    }],
    ['c_date_only', {
      accountScopeKey: acct,
      date: '2026-12-18',
      inputTokens: 1000, cacheTokens: 0, outputTokens: 0, totalTokens: 1000
    }],
    ['c_today_1', {
      accountScopeKey: acct,
      date: '2026-12-19',
      timestamp: at(2026, 12, 19, 9, 15, 0),
      inputTokens: 30000, cacheTokens: 80000, outputTokens: 10000, totalTokens: 120000
    }]
  ];

  // task_quota_history_v1 载荷：同时覆盖真实生产格式（windows.after.sampledAtMs + accountSegments）与顶层 endedAtMs
  const taskQuotaHistory = {
    schemaVersion: 1,
    sessions: [{
      sessionId: 'sess-1',
      entries: [
        {
          taskId: 't-y1',
          accountScopeKey: acct,
          accountSegments: [{
            segmentIndex: 0,
            accountScopeKey: acct,
            startedAtMs: at(2026, 12, 18, 14, 10, 0),
            endedAtMs: at(2026, 12, 18, 14, 15, 0),
            windows: {
              '5h': { status: 'observed', attributedDeltaPp: 8, after: { sampledAtMs: at(2026, 12, 18, 14, 15, 0) } },
              weekly: { status: 'observed', realDeltaPp: 2, after: { sampledAtMs: at(2026, 12, 18, 14, 15, 0) } }
            }
          }],
          windows: {
            '5h': { status: 'observed', attributedDeltaPp: 8, after: { sampledAtMs: at(2026, 12, 18, 14, 15, 0) } },
            weekly: { status: 'observed', realDeltaPp: 2, after: { sampledAtMs: at(2026, 12, 18, 14, 15, 0) } }
          }
        },
        {
          taskId: 't-y2',
          accountScopeKey: acct,
          windows: {
            '5h': { status: 'observed', attributedDeltaPp: 12, after: { sampledAtMs: at(2026, 12, 18, 18, 10, 0) } },
            weekly: { status: 'observed', estimatedDeltaPp: 3, after: { sampledAtMs: at(2026, 12, 18, 18, 10, 0) } }
          }
        },
        {
          taskId: 't-today1',
          accountScopeKey: acct,
          endedAtMs: at(2026, 12, 19, 9, 20, 0),
          windows: {
            '5h': { status: 'observed', attributedDeltaPp: 5 },
            weekly: { status: 'observed', attributedDeltaPp: 1 }
          }
        }
      ]
    }]
  };

  assert.equal(collector.resolveCallPreciseTimestampMs({ date: '2026-12-18' }), null, '纯日期字符串不得误当精确分时时间戳');

  const todayStartMs = new Date(2026, 11, 19).getTime();
  const yesterdayStartMs = new Date(2026, 11, 18).getTime();
  const tqBuckets = collector.collectTaskQuotaIntradayBuckets({
    todayKey: '2026-12-19',
    yesterdayKey: '2026-12-18',
    todayStartMs,
    yesterdayStartMs,
    options: { taskQuotaHistory }
  });

  const breakdown = collector.buildAccountUsageBreakdown({
    finalCallsEntries,
    taskQuotaIntradayByAccount: tqBuckets,
    now: nowMorning
  });
  const accUsage = breakdown.byAccount[acct];
  assert.ok(accUsage && accUsage.intradayBackfill, 'usageByAccount 应附带 1 分钟分时回填 intradayBackfill');
  assert.equal(accUsage.intradayBackfill.bucketMinutes, 1);
  assert.equal(accUsage.intradayBackfill.hasHistoryBeforeToday, true);
  assert.equal(accUsage.intradayBackfill.yesterdayTokenBuckets1m[840], 100000);
  assert.equal(accUsage.intradayBackfill.yesterdayTokenBuckets1m[870], 60000);
  assert.equal(accUsage.intradayBackfill.yesterdayTokenBuckets1m[480], undefined, '纯 date 记录绝不能错落至 08:00 (480)');

  // 场景 A：新端口 localStorage 完全为空，今天上午 09:30 点开「每日」（早于昨日首条 14:00 记录）
  const emptyState = D.createEmptyState();
  const cmpMorning = D.buildDailyComparison(emptyState, acct, nowMorning.getTime(), accUsage.dailyMap, {
    intradayBackfill: accUsage.intradayBackfill
  });
  assert.equal(cmpMorning.today.tokens, 120000);
  assert.equal(cmpMorning.yesterdaySameTime.tokens, 0, '权威账本确认昨日 09:30 前无请求时昨日同刻应为确凿 0 而非 null');
  assert.equal(cmpMorning.delta.tokens, 120000, '今日有消耗时应算出正增量');
  assert.equal(cmpMorning.today.q5, 5, '冷启动无实时快照时应从 task_quota_history 回填今日 5H 消耗');
  assert.equal(cmpMorning.today.q7, 1, '冷启动无实时快照时应从 task_quota_history 回填今日 7D 消耗');
  assert.equal(cmpMorning.yesterdaySameTime.q5, 0, '昨日 09:30 前无任务消耗时 5H 昨日同刻应为 0');
  assert.equal(cmpMorning.yesterdaySameTime.q7, 0, '昨日 09:30 前无任务消耗时 7D 昨日同刻应为 0');
  assert.equal(cmpMorning.delta.q5, 5);
  assert.equal(cmpMorning.delta.q7, 1);

  // 场景 B：今天 14:30:30 点开「每日」：昨日 14:00 (100k) 全量 + 14:30 (60k) 半分钟插值 = 130k；5H 昨日 14:15 已耗 8% / 7D 2%
  const cmpMidday = D.buildDailyComparison(emptyState, acct, nowMidday.getTime(), accUsage.dailyMap, {
    intradayBackfill: accUsage.intradayBackfill
  });
  assert.equal(Math.round(cmpMidday.yesterdaySameTime.tokens), 130000);
  assert.equal(Math.round(cmpMidday.delta.tokens), -10000);
  assert.equal(cmpMidday.yesterdaySameTime.q5, 8);
  assert.equal(cmpMidday.yesterdaySameTime.q7, 2);
  assert.equal(cmpMidday.delta.q5, -3);
  assert.equal(cmpMidday.delta.q7, -1);
  assert.equal(cmpMidday.yesterdayFull.q5, 20);
  assert.equal(cmpMidday.yesterdayFull.q7, 5);
});

test('账号键大小写/邮箱归一化、多窗格克隆栏 daily 胶囊、对比卡片升级与前端门禁校验', () => {
  // 1. 大小写不敏感匹配与 mergeStates 归一化
  const stA = D.createEmptyState();
  D.applyQuotaSnapshot(stA, makeQuotaSnap('ACCT_AABBCCDD11223344', at(2026, 12, 18, 9, 0), 1.0, 0.9));
  D.applyQuotaSnapshot(stA, makeQuotaSnap('ACCT_AABBCCDD11223344', at(2026, 12, 18, 10, 0), 0.85, 0.86));
  D.recordCheckpoint(stA, 'ACCT_AABBCCDD11223344', at(2026, 12, 18, 10, 0), { total: 50000 });
  const merged = D.mergeStates(stA, D.createEmptyState(), at(2026, 12, 19, 10, 0));
  const cmpCase = D.buildDailyComparison(merged, 'acct_aabbccdd11223344', at(2026, 12, 19, 10, 0), {
    '2026-12-18': { total: 50000 },
    '2026-12-19': { total: 80000 }
  });
  assert.equal(cmpCase.yesterdaySameTime.tokens, 50000);
  assert.equal(cmpCase.yesterdaySameTime.q5, 15);
  assert.equal(cmpCase.delta.tokens, 30000);

  // 2. 源码关键结构与门禁检查（克隆栏 daily 胶囊、pointer-events:auto、双轨对比条、刷新按钮、IPC/HTTP 路由、字重与选择器门禁）
  const root = path.resolve(__dirname, '..');
  const mainJs = fs.readFileSync(path.join(root, 'src/renderer/main.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  const meterMainJs = fs.readFileSync(path.join(root, 'lib/meter-main.js'), 'utf8');
  const liveHostJs = fs.readFileSync(path.join(root, 'lib/live-host.js'), 'utf8');
  const installerJs = fs.readFileSync(path.join(root, 'lib/modular-installer.js'), 'utf8');

  assert.ok(mainJs.includes("const dailyBtn = makeBtn('daily', 'csb-daily-pill');"), '多窗格克隆栏必须创建 daily 胶囊');
  assert.ok(mainJs.includes('data-csb-role\', \'daily-text\'') || mainJs.includes("dailyTxt.setAttribute('data-csb-role', 'daily-text')"), '克隆栏必须包含 daily-text 同步节点');
  assert.ok(mainJs.includes('function syncPaneCloneDailyPills('), 'renderDailyUsagePill 必须同步所有克隆栏 daily 胶囊');
  assert.ok(mainJs.includes('function resolveDailyAccountLookup('), '渲染器必须包含邮箱/大小写/acct_xxx 账号键归一化匹配');
  assert.ok(mainJs.includes('csb-daily-bars') && mainJs.includes('csb-daily-refresh-btn'), '对比卡片必须包含双轨可视化微条与手动即时刷新按钮');
  assert.ok(mainJs.includes("card.style.pointerEvents = allowInteractive ? 'auto' : 'none'"), '固定展开 #csb-card-daily 时必须允许 pointer-events: auto');

  assert.ok(meterMainJs.includes("ipcMain.handle('context-meter:sync-daily-usage-compare'"), '主进程必须暴露 sync-daily-usage-compare IPC');
  assert.ok(liveHostJs.includes("'/sync-daily-usage-compare'"), 'live-host 必须暴露 /sync-daily-usage-compare 路由');
  assert.ok(installerJs.includes('syncDailyUsageCompare:'), 'preload contextMeterAPI 必须暴露 syncDailyUsageCompare');

  // 3. 门禁校验：新增样式与源文件严禁 CRLF、font-weight >= 600、SF Pro Rounded、:has(
  const dailyCssStart = stylesCss.indexOf('.csb-daily-pill .csb-text {');
  const dailyCssEnd = stylesCss.indexOf('.ag-rp-session-mount {', dailyCssStart);
  assert.ok(dailyCssStart > 0 && dailyCssEnd > dailyCssStart);
  const dailyCssSlice = stylesCss.slice(dailyCssStart, dailyCssEnd);
  assert.ok(dailyCssSlice.length > 100);
  assert.ok(!/font-weight\s*:\s*(?:[6-9]\d\d|bold)\b/i.test(dailyCssSlice), '每日对比卡片样式严禁使用 font-weight >= 600 或 bold');
  assert.ok(!/SF Pro Rounded/i.test(dailyCssSlice), '样式严禁使用 SF Pro Rounded');
  assert.ok(!/:has\(/i.test(dailyCssSlice), '样式严禁使用 :has( 选择器');
  for (const rel of [
    'src/renderer/daily-usage-compare.js',
    'src/renderer/main.js',
    'src/renderer/styles.css',
    'lib/meter-collector.js',
    'lib/meter-main.js',
    'lib/live-host.js',
    'lib/ide-bridge.js',
    'lib/modular-installer.js'
  ]) {
    const raw = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!raw.includes('\r\n'), `${rel} 必须保持 LF (\\n) 换行`);
  }
});
