'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const accountsMod = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

test('Round 2-1: 大会话流式末步覆盖走 O(1) 原地刷新（timelineStreamingInPlaceUpdates）且与冷全量解析零漂移', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-inplace-'));
  try {
    const cid = '33333333-4444-5555-6666-777777777777';
    const txPath = path.join(tmpDir, `${cid}.jsonl`);
    const lines = [];
    for (let i = 0; i < 400; i++) {
      const ts = new Date(Date.UTC(2026, 11, 14, 1, 0, i)).toISOString();
      lines.push(JSON.stringify({ type: 'USER_INPUT', step_index: i * 2, content: `Turn ${i}`, created_at: ts }));
      lines.push(JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: i * 2 + 1,
        model: 'gemini-4-neon',
        input_tokens: 1000,
        cache_read_tokens: 2000,
        output_tokens: 100,
        status: 'COMPLETED',
        created_at: ts
      }));
    }
    // 末尾新增一条正在流式吐字的 RUNNING 记录（step_index = 801）
    const streamStep = 801;
    const streamStartIso = new Date(Date.UTC(2026, 11, 14, 2, 0, 0)).toISOString();
    lines.push(JSON.stringify({ type: 'USER_INPUT', step_index: 800, content: 'Final streaming turn', created_at: streamStartIso }));
    lines.push(JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: streamStep,
      model: 'gemini-4-neon',
      input_tokens: 5000,
      cache_read_tokens: 15000,
      output_tokens: 50,
      status: 'RUNNING',
      created_at: streamStartIso
    }));
    fs.writeFileSync(txPath, lines.join('\n') + '\n', 'utf8');

    collector.clearIncrementalReadCachesForTest();
    const init = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    assert.equal(init.calls.length, 401);
    assert.equal(init.calls[400].outputTokens, 50);
    assert.equal(init.calls[400].status, 'streaming');

    // 连续 5 次流式输出覆盖同一步骤（4 次 RUNNING + 1 次 COMPLETED）
    for (let s = 1; s <= 5; s++) {
      const updateLine = JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: streamStep,
        model: 'gemini-4-neon',
        input_tokens: 5000,
        cache_read_tokens: 15000,
        output_tokens: 50 + s * 100,
        status: s === 5 ? 'COMPLETED' : 'RUNNING',
        created_at: new Date(Date.UTC(2026, 11, 14, 2, 0, s * 2)).toISOString()
      });
      fs.appendFileSync(txPath, updateLine + '\n', 'utf8');
      const res = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
      assert.equal(res.calls.length, 401, '流式覆盖同一步骤不得重复产出多条 call');
      assert.equal(res.calls[400].outputTokens, 50 + s * 100);
      assert.equal(res.calls[400].status, s === 5 ? 'final' : 'streaming');
    }

    const st = collector.getIncrementalReadStatsForTest();
    assert.equal(st.transcriptFullReads, 1);
    assert.equal(st.timelineStreamingInPlaceUpdates, 5, '5 次流式末步覆盖必须全部走 O(1) 原地刷新');

    // 冷启动全量比对：零数据漂移
    collector.clearIncrementalReadCachesForTest();
    const cold = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    assert.equal(cold.calls.length, 401);
    assert.equal(cold.calls[400].outputTokens, 550);
    assert.equal(cold.calls[400].status, 'final');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 2-2: 跨时区日切（UTC+8 跨年凌晨 / UTC+14 / UTC-12）精确归属，彻底根治 UTC 日期错位', () => {
  // 2026-12-31T16:30:00Z：在 UTC 是 2026-12-31，在北京 UTC+8 是 2027-01-01 00:30，在 UTC+14 是 2027-01-01 06:30，在 UTC-12 是 2026-12-31 04:30
  const crossYearUtcMs = Date.UTC(2026, 11, 31, 16, 30, 0);
  assert.equal(core.formatLocalDateStr(new Date(crossYearUtcMs), 480), '2027-01-01');
  assert.equal(core.formatLocalDateStr(new Date(crossYearUtcMs), 840), '2027-01-01');
  assert.equal(core.formatLocalDateStr(new Date(crossYearUtcMs), -720), '2026-12-31');
  assert.equal(collector.formatLocalDateKey(new Date(crossYearUtcMs), { tzOffsetMinutes: 480 }), '2027-01-01');
  assert.equal(collector.formatLocalDateKey(new Date(crossYearUtcMs), { tzOffsetMinutes: -300 }), '2026-12-31');

  const payload = {
    dailyMapBySource: {
      all: {
        '2026-12-31': { total: 50000, input: 40000, cache: 5000, output: 5000, steps: 5 },
        '2027-01-01': { total: 12000, input: 10000, cache: 1000, output: 1000, steps: 2 }
      }
    }
  };
  // 北京时间跨年凌晨 00:30：todayTokens 必须命中 2027-01-01 (12000)，yearTokens 也必须仅含 2027 年 (12000)
  const bjNorm = core.normalizeTokenHistoryPayload(payload, { nowMs: crossYearUtcMs, tzOffsetMinutes: 480 });
  assert.equal(bjNorm.summary.todayTokens, 12000);
  assert.equal(bjNorm.summary.monthTokens, 12000);
  assert.equal(bjNorm.summary.yearTokens, 12000);

  // 美东冬令时 UTC-5 仍是 2026-12-31 11:30：todayTokens 必须命中 2026-12-31 (50000)
  const nyNorm = core.normalizeTokenHistoryPayload(payload, { nowMs: crossYearUtcMs, tzOffsetMinutes: -300 });
  assert.equal(nyNorm.summary.todayTokens, 50000);
  assert.equal(nyNorm.summary.yearTokens, 50000);

  // computeAccountApiUsageSummary 跨时区 todayApiCostUsd 精确日切
  const acct = [{ accountScopeKey: 'tz@example.com', email: 'tz@example.com', quotaSnapshot: { pools: [] } }];
  const calls = [
    { accountScopeKey: 'tz@example.com', model: 'gemini-4-neon', inputTokens: 1_000_000, timestampMs: Date.UTC(2026, 11, 31, 15, 0, 0) }, // 北京 23:00 (昨天)，美东 10:00 (今天)
    { accountScopeKey: 'tz@example.com', model: 'gemini-4-neon', inputTokens: 2_000_000, timestampMs: Date.UTC(2026, 11, 31, 16, 15, 0) } // 北京 00:15 (今天)，美东 11:15 (今天)
  ];
  const bjSummary = collector.computeAccountApiUsageSummary(acct, { nowMs: crossYearUtcMs, tzOffsetMinutes: 480, calls });
  assert.equal(bjSummary['tz@example.com'].todayApiCostUsd, 6.0, '北京时间 00:30 仅 00:15 的 $6 计入今日');
  const nySummary = collector.computeAccountApiUsageSummary(acct, { nowMs: crossYearUtcMs, tzOffsetMinutes: -300, calls });
  assert.equal(nySummary['tz@example.com'].todayApiCostUsd, 9.0, '美东时间 11:30 两笔共 $9 均在今日');
});

test('Round 2-3: accounts_v1.json 损坏自动隔离与 .bak.json 自愈恢复、僵尸写锁自动回收与配额采样去抖', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-storeheal-'));
  try {
    const mgr1 = accountsMod.createAccountsManager({ stateDir: tmpDir, pluginSettingsDir: tmpDir });
    mgr1.addAccountWithCredential({ email: 'keep1@example.com', name: 'Keep 1', accessToken: 'a1', refreshToken: 'r1' });
    mgr1.addAccountWithCredential({ email: 'keep2@example.com', name: 'Keep 2', accessToken: 'a2', refreshToken: 'r2' });

    const storePath = path.join(tmpDir, 'accounts_v1.json');
    const bakPath = path.join(tmpDir, 'accounts_v1.bak.json');
    assert.equal(fs.existsSync(storePath), true);
    assert.equal(fs.existsSync(bakPath), true, '二次保存后应轮换生成 accounts_v1.bak.json 备份');

    // 再保存一次确保 .bak.json 也包含两个账号（或至少 keep1），然后故意截断破坏主文件
    mgr1.updateAutoSwitchConfig({ enabled: false });
    fs.writeFileSync(storePath, '{"version":1,"accounts":{"corrupt_truncated', 'utf8');

    // 新实例读取：必须从 .bak.json 自愈恢复全部 2 个账号，并把坏主文件隔离为 .corrupt-*.json
    const mgr2 = accountsMod.createAccountsManager({ stateDir: tmpDir, pluginSettingsDir: tmpDir });
    const ov = mgr2.getOverviewState();
    assert.equal(ov.accounts.length, 2, '主文件损坏时必须从备份完整自愈恢复 2 个账号，严禁静默清零');
    const corruptFiles = fs.readdirSync(tmpDir).filter(f => f.startsWith('accounts_v1.corrupt-'));
    assert.equal(corruptFiles.length, 1, '损坏原文件应被隔离保留以备排查');

    // 写入一个已过期死锁（acquiredAtMs 设为 60 秒前），验证 saveStore 自动清理僵尸锁并正常落盘
    const lockPath = path.join(tmpDir, 'accounts_v1.lock');
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, token: 'stale-dead-lock', acquiredAtMs: Date.now() - 60000 }), 'utf8');
    mgr2.addAccountWithCredential({ email: 'keep3@example.com', name: 'Keep 3', accessToken: 'a3', refreshToken: 'r3' });
    assert.equal(mgr2.getOverviewState().accounts.length, 3);
    assert.equal(fs.existsSync(lockPath), false, '落盘完成后写锁必须干净释放');

    // 配额采样去抖：500ms 内重复同步完全相同的快照，应跳过多余区间写入与账本扫描
    let queryCalls = 0;
    const baseMs = Date.UTC(2026, 11, 14, 10, 0, 0);
    const makeSnap = (frac) => ({
      fetchedAtMs: baseMs,
      snapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          remainingFraction: frac,
          resetTimeIso: '2026-12-14T15:00:00.000Z',
          buckets: [{ windowKey: '5h', remainingFraction: frac, resetTimeIso: '2026-12-14T15:00:00.000Z' }]
        }]
      }
    });
    const qCb = () => { queryCalls += 1; return { requestCount: 1, totalTokens: 5000 }; };
    mgr2.syncActiveHostQuotaSnapshot(makeSnap(0.9), 'keep1@example.com', { nowMs: baseMs, queryLocalUsageInWindow: qCb });
    mgr2.syncActiveHostQuotaSnapshot(makeSnap(0.9), 'keep1@example.com', { nowMs: baseMs + 500, queryLocalUsageInWindow: qCb });
    assert.equal(queryCalls, 0, '500ms 内读数完全一致的重复采样必须被去抖跳过，不触发冗余账本扫描');
    mgr2.syncActiveHostQuotaSnapshot(makeSnap(0.85), 'keep1@example.com', { nowMs: baseMs + 5000, queryLocalUsageInWindow: qCb });
    assert.equal(queryCalls, 1, '读数真正下降且超过去抖窗后正常记录区间');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 2-4: pricing_ledger_v1.json 损坏时自动从 .bak.json 自愈恢复，绝不以空账本覆盖历史', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-ledgerheal-'));
  try {
    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const bakPath = path.join(tmpDir, 'pricing_ledger_v1.bak.json');
    const validLedger = {
      version: '1.0.0',
      updatedAt: '2026-12-14T00:00:00.000Z',
      calls: {
        'resp_live_001': {
          callId: 'resp_live_001',
          model: 'gemini-4-neon',
          inputTokens: 100000,
          outputTokens: 10000,
          totalTokens: 110000,
          costUsd: 0.45,
          date: '2026-12-14',
          created_at: '2026-12-14T00:00:00.000Z'
        }
      }
    };
    fs.writeFileSync(bakPath, JSON.stringify(validLedger), 'utf8');
    fs.writeFileSync(ledgerPath, '{"version":"1.0.0","calls":{"broken_half_written', 'utf8');

    const loaded = collector.loadPricingLedger(tmpDir, { disableSqlite: true });
    assert.ok(loaded && loaded.calls && loaded.calls.resp_live_001, '主账本损坏时必须从 .bak.json 完整自愈恢复历史调用');
    assert.equal(loaded.calls.resp_live_001.totalTokens, 110000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
