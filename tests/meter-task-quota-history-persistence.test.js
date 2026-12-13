'use strict';
/**
 * 逐轮额度快照本地持久化回归（任务 1）
 *
 * 覆盖：
 * 1. 记录并结算逐轮额度快照 → 落盘 → 模拟重启（清空内存 + 新建 tracker）→ 读回历史轮次仍返回完整 5H / 7D 消耗与前后快照
 * 2. 按 taskId 去重合并（内存新快照覆盖磁盘旧快照，不产生重复轮次）
 * 3. 容量上限（按会话 / 总条数滚动保留）
 * 4. 落盘内容脱敏：无明文邮箱 / Token / 凭据，只保留 accountMasked 与 accountScopeKey
 * 5. 持久化文件损坏 / 结构化垃圾数据时安全降级为空，不抛错、不阻断采集
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const taskQuota = require('../lib/meter-task-quota');
const collector = require('../lib/meter-collector');

const T0 = 1795679000000;

function makeTmpStateDir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ag-tq-hist-${tag}-`));
  return dir;
}

/** 构造宿主额度快照（走 normalizeHostQuotaSnapshot 的真实契约） */
function makeHostQuotaPayload({ email = 'demo.worker@example.com', g5h = 1, g7d = 0.85, fetchedAtMs = T0 } = {}) {
  return {
    ok: true,
    email,
    accountScopeKey: collector.buildAccountScopeKey(email),
    identityVerified: true,
    fetchedAtMs,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs,
      pools: [
        {
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          sourceType: 'quota_summary_and_configs',
          buckets: [
            { bucketId: 'gemini-5h', windowKey: '5h', remainingFraction: g5h, resetTimeIso: '2026-12-01T09:00:00Z' },
            { bucketId: 'gemini-weekly', windowKey: 'weekly', remainingFraction: g7d, resetTimeIso: '2026-12-07T09:00:00Z' }
          ]
        }
      ]
    }
  };
}

/** 走真实 tracker 记录一轮：提交前快照 → 开始 → 结束快照 → 结算 */
function recordSettledTurn({ tracker, taskId, sessionId, hostEmail, start5h = 1, start7d = 0.85, drop5hPp = 2.5, drop7dPp = 1.25, turnStepIndex = 3, lastCallId = 'call-a' }) {
  const startRaw = makeHostQuotaPayload({ email: hostEmail, g5h: start5h, g7d: start7d, fetchedAtMs: T0 });
  const endRaw = makeHostQuotaPayload({
    email: hostEmail,
    g5h: start5h - drop5hPp / 100,
    g7d: start7d - drop7dPp / 100,
    fetchedAtMs: T0 + 20000
  });
  tracker.recordSnapshot(startRaw, { nowMs: T0 });
  tracker.beginTask({
    taskId,
    sessionId,
    accountScopeKey: startRaw.accountScopeKey,
    poolKey: 'shared_gemini_main',
    modelId: 'gemini-4-neon-medium',
    nowMs: T0 + 500
  });
  const obs = tracker.finishTask(taskId, { taskStatus: 'completed', endSnapshot: endRaw, nowMs: T0 + 20000 });
  return {
    ...obs,
    turnStepIndex,
    lastCallId,
    callIds: [lastCallId]
  };
}

function readHistoryFile(stateDir) {
  const file = path.join(stateDir, taskQuota.TASK_QUOTA_HISTORY_FILE);
  return { file, exists: fs.existsSync(file), text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' };
}

test('逐轮额度快照：结算 → 落盘 → 模拟重启新建 tracker → 历史轮次仍返回完整 5H/7D 与前后快照', () => {
  const stateDir = makeTmpStateDir('restart');
  try {
    collector.resetTaskQuotaHistoryForTest();
    const trackerA = taskQuota.createTaskQuotaTracker({ syncWindowMs: 60000 });
    const historyA = collector.getSessionTaskQuotaHistory();
    const sessHist = new Map();
    historyA.set('sess-restart', sessHist);

    const obs = recordSettledTurn({ tracker: trackerA, taskId: 'sess-restart::user_7', sessionId: 'sess-restart', hostEmail: 'demo.worker@example.com' });
    assert.equal(obs.windows['5h'].status, 'observed');
    assert.equal(obs.windows['5h'].deltaPp, 2.5);
    assert.equal(obs.windows.weekly.status, 'observed');
    assert.equal(obs.windows.weekly.deltaPp, 1.25);
    sessHist.set(obs.taskId, obs);

    const saved = collector.flushTaskQuotaHistoryToDisk({ stateDir });
    assert.equal(saved.ok, true, `落盘失败: ${JSON.stringify(saved)}`);
    const { file, exists, text } = readHistoryFile(stateDir);
    assert.equal(exists, true, `必须生成 ${taskQuota.TASK_QUOTA_HISTORY_FILE}`);
    assert.equal(saved.path, file);
    assert.ok(saved.bytes > 0);
    assert.ok(JSON.parse(text).sessions.length === 1);

    // 关键：文件里不得有明文邮箱 / 凭据
    assert.ok(!text.includes('demo.worker@example.com'), '严禁写入明文邮箱');
    assert.ok(!/access[_-]?token|refresh[_-]?token|id[_-]?token|authorization|cookie|password/i.test(text), '严禁写入 Token 或凭据');
    assert.ok(text.includes('acct_'), '必须保留哈希后的 accountScopeKey');

    // 模拟重启：清空内存与加载状态，再新建一个全新 tracker（等价于新进程里的 collector）
    collector.resetTaskQuotaHistoryForTest();
    const trackerB = taskQuota.createTaskQuotaTracker({ syncWindowMs: 60000 });
    assert.equal(collector.getSessionTaskQuotaHistory().size, 0, '重置后内存历史必须为空');
    assert.equal(trackerB.getTaskObservation('sess-restart::user_7', T0 + 21000), null, '新 tracker 不认识旧 taskId');

    const restored = collector.ensureTaskQuotaHistoryLoaded({ stateDir });
    assert.equal(restored, true, '必须从磁盘恢复出历史轮次');

    const restoredHist = collector.getSessionTaskQuotaHistory().get('sess-restart');
    assert.ok(restoredHist, '必须恢复出该会话的历史');
    const back = restoredHist.get('sess-restart::user_7');
    assert.ok(back, '必须恢复出该轮次');
    assert.equal(back.windows['5h'].status, 'observed');
    assert.equal(back.windows['5h'].deltaPp, 2.5, '重启后 5H 消耗必须完整');
    assert.equal(back.windows.weekly.status, 'observed');
    assert.equal(back.windows.weekly.deltaPp, 1.25, '重启后 7D 消耗必须完整');
    assert.equal(back.windows['5h'].before.remainingPct, 100);
    assert.equal(back.windows['5h'].after.remainingPct, 97.5);
    assert.equal(back.windows.weekly.before.remainingPct, 85);
    assert.equal(back.windows.weekly.after.remainingPct, 83.75);
    assert.equal(back.turnStepIndex, 3, '轮次索引必须保留（尾部按轮匹配）');
    assert.equal(back.lastCallId, 'call-a');
    assert.deepEqual(back.callIds, ['call-a']);
    assert.equal(back.accountMasked, taskQuota.maskAccountIdentity('demo.worker@example.com'));
    assert.match(back.accountScopeKey, /^acct_/);

    // 恢复后的历史能直接渲染成尾标（5H / 7D 双窗口都要有消耗）
    const compact = taskQuota.formatTaskQuotaCompact(back, 'zh-CN');
    assert.ok(compact.includes('5H −2.5%'), `尾标必须显示 5H 消耗: ${compact}`);
    assert.ok(compact.includes('7D −1.3%'), `尾标必须显示 7D 消耗: ${compact}`);

    const detail = taskQuota.formatTaskQuotaDetail(back, 'zh-CN');
    assert.equal(detail.windows['5h'].deltaPp, 2.5);
    assert.equal(detail.windows.weekly.deltaPp, 1.25);
    assert.equal(detail.windows['5h'].rangeText, '100% -> 97.5%');
    assert.equal(detail.windows.weekly.rangeText, '85% -> 83.8%');
    assert.equal(detail.windows['5h'].deltaText, '2.5 百分点');
    assert.equal(detail.windows.weekly.deltaText, '1.3 百分点');
  } finally {
    collector.resetTaskQuotaHistoryForTest();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('逐轮额度快照：磁盘旧轮 + 内存新轮按 taskId 去重合并且互不覆盖，重复扫描不重复刷盘', () => {
  const stateDir = makeTmpStateDir('merge');
  try {
    collector.resetTaskQuotaHistoryForTest();
    const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 60000 });
    const history = collector.getSessionTaskQuotaHistory();
    const sessHist = new Map();
    history.set('sess-merge', sessHist);

    const turn1 = recordSettledTurn({ tracker, taskId: 'sess-merge::user_3', sessionId: 'sess-merge', hostEmail: 'merge@example.com', turnStepIndex: 3, lastCallId: 'call-3' });
    sessHist.set(turn1.taskId, turn1);
    assert.equal(collector.flushTaskQuotaHistoryToDisk({ stateDir }).ok, true);

    // 第二个进程（重启后）：载入旧轮，并结算新的一轮
    collector.resetTaskQuotaHistoryForTest();
    assert.equal(collector.ensureTaskQuotaHistoryLoaded({ stateDir }), true);
    const tracker2 = taskQuota.createTaskQuotaTracker({ syncWindowMs: 60000 });
    const turn2 = recordSettledTurn({
      tracker: tracker2,
      taskId: 'sess-merge::user_9',
      sessionId: 'sess-merge',
      hostEmail: 'merge@example.com',
      start5h: 0.965,
      start7d: 0.83,
      drop5hPp: 4,
      drop7dPp: 2,
      turnStepIndex: 9,
      lastCallId: 'call-9'
    });
    const hist = collector.getSessionTaskQuotaHistory().get('sess-merge');
    hist.set(turn2.taskId, turn2);

    assert.equal(collector.flushTaskQuotaHistoryToDisk({ stateDir }).ok, true);
    const payload = JSON.parse(readHistoryFile(stateDir).text);
    const entries = payload.sessions[0].entries;
    assert.equal(entries.length, 2, '两轮不同 taskId 必须都在');
    assert.deepEqual(entries.map(e => e.taskId), ['sess-merge::user_3', 'sess-merge::user_9'], '按旧 → 新顺序落盘');
    // 内容签名去重：没有新变化时不再重复写盘
    const again = collector.flushTaskQuotaHistoryToDisk({ stateDir });
    assert.equal(again.skipped, true);
    assert.equal(again.reason, 'unchanged');

    // 同一 taskId 的新观测覆盖旧观测（去重后仍只有一条）
    const merged = taskQuota.mergeTaskQuotaHistoryEntries([turn1], [{ ...turn1, turnStepIndex: 4 }]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].turnStepIndex, 4, '内存新快照覆盖磁盘旧快照');
  } finally {
    collector.resetTaskQuotaHistoryForTest();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('逐轮额度快照：按会话 / 总条数滚动保留最近记录，文件不会无限膨胀', () => {
  const history = new Map();
  const sessA = new Map();
  for (let i = 0; i < 30; i++) {
    sessA.set(`t-${i}`, {
      taskId: `t-${i}`,
      windows: { '5h': { status: 'observed', deltaPp: 1, after: { sampledAtMs: T0 + i * 1000 } } },
      turnStepIndex: i
    });
  }
  history.set('sess-a', sessA);
  for (let s = 0; s < 20; s++) {
    const m = new Map();
    m.set(`big-${s}`, {
      taskId: `big-${s}`,
      windows: { '5h': { status: 'observed', deltaPp: 1, after: { sampledAtMs: T0 + s * 1000 } } }
    });
    history.set(`sess-${s}`, m);
  }
  const payload = taskQuota.buildTaskQuotaHistoryPayload(history, { nowMs: T0 });
  assert.ok(payload.sessions.length <= taskQuota.TASK_QUOTA_HISTORY_MAX_SESSIONS, '会话数必须有上限');
  assert.ok(payload.totalEntries <= taskQuota.TASK_QUOTA_HISTORY_MAX_TOTAL_ENTRIES, '总条数必须有上限');
  const sessAPayload = payload.sessions.find(s => s.sessionId === 'sess-a');
  if (sessAPayload) {
    assert.ok(sessAPayload.entries.length <= taskQuota.TASK_QUOTA_HISTORY_MAX_ENTRIES_PER_SESSION, '单会话条数必须有上限');
    assert.equal(sessAPayload.entries[sessAPayload.entries.length - 1].taskId, 't-29', '滚动保留的是最近记录');
  }
});

test('逐轮额度快照：持久化文件损坏 / 垃圾结构时安全降级为空，不抛错、不阻断采集', () => {
  const stateDir = makeTmpStateDir('corrupt');
  const file = path.join(stateDir, taskQuota.TASK_QUOTA_HISTORY_FILE);
  try {
    const cases = [
      { name: '半截 JSON', content: '{"schemaVersion":1,"sessions":[{"sessionId":"s",' },
      { name: '空文件', content: '' },
      { name: '非对象根节点', content: '["nope"]' },
      { name: '会话字段类型全错', content: JSON.stringify({ schemaVersion: 1, sessions: [{ sessionId: 42, entries: 'nope' }] }) },
      { name: '条目缺少 windows', content: JSON.stringify({ schemaVersion: 1, sessions: [{ sessionId: 's', entries: [{ taskId: 'x' }] }] }) },
      { name: '未来版本', content: JSON.stringify({ schemaVersion: 99, sessions: [{ sessionId: 's', entries: [{ taskId: 'x', windows: {} }] }] }) }
    ];
    for (const c of cases) {
      collector.resetTaskQuotaHistoryForTest();
      fs.writeFileSync(file, c.content, 'utf8');
      let restored = null;
      assert.doesNotThrow(() => { restored = collector.ensureTaskQuotaHistoryLoaded({ stateDir }); }, `${c.name}: 载入不得抛错`);
      assert.equal(restored, false, `${c.name}: 必须降级为空`);
      assert.equal(collector.getSessionTaskQuotaHistory().size, 0, `${c.name}: 内存历史保持为空`);
      // 损坏文件不得阻断后续写入（新轮次仍能正常落盘）
      const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 60000 });
      const hist = new Map();
      collector.getSessionTaskQuotaHistory().set('sess-after-corrupt', hist);
      const obs = recordSettledTurn({ tracker, taskId: 'sess-after-corrupt::user_1', sessionId: 'sess-after-corrupt', hostEmail: 'x@example.com' });
      hist.set(obs.taskId, obs);
      const res = collector.flushTaskQuotaHistoryToDisk({ stateDir });
      assert.equal(res.ok, true, `${c.name}: 损坏后必须仍能写入新历史`);
      const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(payload.sessions[0].entries[0].windows['5h'].deltaPp, 2.5);
    }
  } finally {
    collector.resetTaskQuotaHistoryForTest();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('逐轮额度快照：序列化白名单剔除明文邮箱与凭据，账号标识只留脱敏字段', () => {
  const dirty = {
    taskId: 'sess-x::user_1',
    sessionId: 'sess-x',
    accountScopeKey: 'acct_deadbeefdeadbeef',
    accountMasked: 'ev***er@example.com',
    email: 'demo.worker@example.com',
    accessToken: 'ya29.SECRET',
    nested: { idToken: 'SECRET', cookie: 'a=b', userEmail: 'leak@example.com', note: 'contact leak@example.com now' },
    windows: { '5h': { status: 'observed', deltaPp: 1, note: 'from leak@example.com' } }
  };
  const out = taskQuota.serializeTaskQuotaHistoryEntry(dirty);
  const text = JSON.stringify(out);
  assert.equal(out.accountMasked, 'ev***er@example.com');
  assert.equal(out.accountScopeKey, 'acct_deadbeefdeadbeef');
  assert.ok(!text.includes('demo.worker@example.com'), '明文邮箱必须剔除');
  assert.ok(!text.includes('leak@example.com'), '嵌套明文邮箱必须剔除');
  assert.ok(!/SECRET|ya29/.test(text), 'Token 必须剔除');
  assert.ok(!/idToken|cookie|userEmail/.test(text), '凭据类字段必须剔除');
  assert.ok(text.includes('ev***er@example.com'), '脱敏邮箱原样保留');
  // 解析侧同样过滤（防手工篡改的磁盘文件把明文塞回内存）
  const parsed = taskQuota.parseTaskQuotaHistoryPayload({
    schemaVersion: 1,
    sessions: [{ sessionId: 's', entries: [{ ...dirty, email: 'evil@example.com' }] }]
  });
  assert.equal(parsed.ok, true);
  assert.ok(!JSON.stringify(parsed).includes('evil@example.com'));
});

test('采集器接线：首次扫描前载入历史、观测变化后防抖落盘、使用原子写实现', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
  assert.match(src, /ensureTaskQuotaHistoryLoaded\(\{ stateDir: options && options\.stateDir \}\)/);
  assert.match(src, /scheduleTaskQuotaHistorySave\(\{ stateDir: options && options\.stateDir \}\)/);
  assert.match(src, /safeWriteJsonSync\(filePath, payload, \{/);
  assert.match(src, /validate: \(data\) => Boolean\(data && Array\.isArray\(data\.sessions\)\)/);
  assert.match(src, /const TASK_QUOTA_HISTORY_SAVE_DEBOUNCE_MS = 1200;/);
  assert.match(src, /signature === taskQuotaHistoryLastSignature/);
  // 文件路径与账本 / 价格缓存同目录策略
  const stateDir = makeTmpStateDir('path');
  try {
    assert.equal(
      collector.resolveTaskQuotaHistoryPath({ stateDir }),
      path.join(path.resolve(stateDir), taskQuota.TASK_QUOTA_HISTORY_FILE)
    );
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('逐轮额度基线回补：后端晚于提交检测到新一轮时，用同账号 120s 内的最近额度拉取作基线，过旧缓存不用', () => {
  const email = 'baseline.seed@example.com';
  const scopeKey = collector.buildAccountScopeKey(email);
  const tracker = collector.getTaskQuotaTracker();
  const origin = 'https://127.0.0.1:59999';
  try {
    // 1. 提交前 30s 的拉取结果可作基线 → 结算后不再是 missing_start
    collector.setCachedQuotaStateForTest(origin, makeHostQuotaPayload({ email, g5h: 0.9, g7d: 0.8, fetchedAtMs: T0 + 1000000 }));
    assert.strictEqual(collector.seedTaskQuotaBaselineFromCache(scopeKey, T0 + 1030000), true);
    tracker.beginTask({ taskId: 'seed-ok', sessionId: 's-seed', accountScopeKey: scopeKey, poolKey: 'shared_gemini_main', nowMs: T0 + 1030000 });
    const done = tracker.finishTask('seed-ok', {
      taskStatus: 'completed',
      endSnapshot: makeHostQuotaPayload({ email, g5h: 0.88, g7d: 0.795, fetchedAtMs: T0 + 1060000 }),
      nowMs: T0 + 1060000
    });
    assert.notStrictEqual(done.windows['5h'].status, 'missing_start', '有基线时 5H 不得记为 missing_start');

    // 2. 10 分钟前的旧缓存不得冒充基线
    const email2 = 'baseline.stale@example.com';
    const scope2 = collector.buildAccountScopeKey(email2);
    collector.setCachedQuotaStateForTest(origin, makeHostQuotaPayload({ email: email2, fetchedAtMs: T0 + 2000000 }));
    assert.strictEqual(collector.seedTaskQuotaBaselineFromCache(scope2, T0 + 2000000 + 10 * 60 * 1000), false);
    // 3. 开始之后才拉到的结果不得回填为基线
    assert.strictEqual(collector.seedTaskQuotaBaselineFromCache(scope2, T0 + 2000000 - 5000), false);
  } finally {
    collector.setCachedQuotaStateForTest(origin, null);
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
  assert.match(src, /seedTaskQuotaBaselineFromCache\(activeQuotaScopeKey, scannedAt\);\s*taskQuotaObservation = sharedTaskQuotaTracker\.beginTask\(/, 'beginTask 前必须先尝试回补基线');
});

test('短回合补记：两次扫描之间就已结束的回合，按真实起止时刻用开始前/结束后拉取结算，且只补记 10 分钟内', () => {
  const email = 'retro.turn@example.com';
  const scopeKey = collector.buildAccountScopeKey(email);
  const start = T0 + 5000000;
  const end = start + 4000;
  // 提交前 20s 一次拉取、结束后 15s 一次拉取（结束后那次覆盖了追踪器里的“最新快照”）
  collector.rememberQuotaFetchForTaskQuota(makeHostQuotaPayload({ email, g5h: 0.9, g7d: 0.8, fetchedAtMs: start - 20000 }));
  collector.rememberQuotaFetchForTaskQuota(makeHostQuotaPayload({ email, g5h: 0.898, g7d: 0.7994, fetchedAtMs: end + 15000 }));
  const obs = collector.recordRetroTaskQuota({ taskId: 'retro-1', sessionId: 's-retro', accountScopeKey: scopeKey, poolKey: 'shared_gemini_main', startMs: start, endMs: end, nowMs: end + 30000 });
  assert.ok(obs, '应建立补记任务');
  assert.strictEqual(obs.taskStatus, 'completed');
  assert.notStrictEqual(obs.windows['5h'].status, 'missing_start', '开始前 120s 内的拉取应作为基线');
  assert.notStrictEqual(obs.windows['5h'].status, 'pending_sync', '结束后 90s 内的拉取应完成结算');
  // 同一回合不重复补记；超过 10 分钟的旧回合不补记
  assert.strictEqual(collector.recordRetroTaskQuota({ taskId: 'retro-1', sessionId: 's-retro', accountScopeKey: scopeKey, startMs: start, endMs: end, nowMs: end + 40000 }), null);
  assert.strictEqual(collector.recordRetroTaskQuota({ taskId: 'retro-old', sessionId: 's-retro', accountScopeKey: scopeKey, startMs: start, endMs: end, nowMs: start + 11 * 60 * 1000 }), null);
});

test('待同步回合在额度拉取结算后立即刷新历史条目（不等下一次会话扫描，退出前即可落盘为已结算）', () => {
  const email = 'pending.refresh@example.com';
  const scopeKey = collector.buildAccountScopeKey(email);
  const tracker = collector.getTaskQuotaTracker();
  const start = T0 + 9000000;
  tracker.recordSnapshot(makeHostQuotaPayload({ email, g5h: 0.9, g7d: 0.8, fetchedAtMs: start - 10000 }), { nowMs: start - 10000 });
  tracker.beginTask({ taskId: 'pending-1', sessionId: 's-pending', accountScopeKey: scopeKey, poolKey: 'shared_gemini_main', nowMs: start });
  const pendingObs = tracker.finishTask('pending-1', { taskStatus: 'completed', nowMs: start + 3000 });
  assert.strictEqual(pendingObs.windows['5h'].status, 'pending_sync');
  const hist = collector.getSessionTaskQuotaHistory();
  hist.set('s-pending', new Map([['pending-1', { ...pendingObs, turnStepIndex: 9, lastCallId: 'c9', callIds: ['c9'] }]]));
  tracker.recordSnapshot(makeHostQuotaPayload({ email, g5h: 0.897, g7d: 0.799, fetchedAtMs: start + 20000 }), { nowMs: start + 20000 });
  const changed = collector.refreshPendingTaskQuotaHistory(start + 21000);
  assert.ok(changed >= 1, '应刷新至少一条待同步条目');
  const entry = hist.get('s-pending').get('pending-1');
  assert.notStrictEqual(entry.windows['5h'].status, 'pending_sync', '结算后历史条目不得仍为待同步');
  assert.strictEqual(entry.turnStepIndex, 9, '刷新时保留轮次元数据');
  hist.delete('s-pending');
});

test('渲染层逐轮额度回传：只采纳已结算观测、覆盖后端缺样本条目但不覆盖后端已结算结果，且落盘字段脱敏', () => {
  const hist = collector.getSessionTaskQuotaHistory();
  const sid = 's-renderer-merge';
  const obsSettled = {
    taskId: `${sid}::call-x`, sessionId: sid, taskStatus: 'completed', accountMasked: 'r***@example.com',
    email: 'leak@example.com',
    windows: { '5h': { windowKey: '5h', status: 'observed', consumedPp: 0.2 }, weekly: { windowKey: 'weekly', status: 'observed', consumedPp: 0.06 } }
  };
  // 后端已有该轮 missing_start 条目 → 渲染层结算结果应取代它
  hist.set(sid, new Map([[`${sid}::user_12`, { taskId: `${sid}::user_12`, sessionId: sid, turnStepIndex: 12, windows: { '5h': { status: 'missing_start' }, weekly: { status: 'missing_start' } } }]]));
  const r1 = collector.mergeRendererTaskQuotaObservation({ observation: obsSettled, sessionId: sid, turnStepIndex: 12, callIds: ['call-x'] });
  assert.strictEqual(r1.merged, true);
  const merged = hist.get(sid).get(`${sid}::user_12`);
  assert.strictEqual(merged.windows['5h'].status, 'observed');
  assert.strictEqual(merged.turnStepIndex, 12);
  assert.ok(!JSON.stringify(merged).includes('leak@example.com'), '回传内容中的邮箱不得进入持久化条目');
  // 后端已结算 → 不覆盖
  hist.get(sid).set(`${sid}::user_13`, { taskId: `${sid}::user_13`, sessionId: sid, turnStepIndex: 13, windows: { '5h': { status: 'observed_zero' }, weekly: { status: 'observed_zero' } } });
  const r2 = collector.mergeRendererTaskQuotaObservation({ observation: obsSettled, sessionId: sid, turnStepIndex: 13 });
  assert.strictEqual(r2.merged, false);
  assert.strictEqual(hist.get(sid).get(`${sid}::user_13`).windows['5h'].status, 'observed_zero');
  // 未结算 → 不采纳
  const r3 = collector.mergeRendererTaskQuotaObservation({ observation: { ...obsSettled, windows: { '5h': { status: 'pending_sync' } } }, sessionId: sid, turnStepIndex: 14 });
  assert.strictEqual(r3.merged, false);
  // 非法载荷
  assert.strictEqual(collector.mergeRendererTaskQuotaObservation({}).ok, false);
  hist.delete(sid);
  const main = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  assert.match(main, /ipcMain\.handle\('context-meter:record-task-quota'[\s\S]{0,200}isLocalMainFrameSender\(event\)/, 'IPC 必须校验发送方');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'lib', 'modular-installer.js'), 'utf8');
  assert.ok(preload.includes('recordTaskQuota: (payload) => electron_1.ipcRenderer.invoke("context-meter:record-task-quota", payload)'));
  const lh = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  assert.ok(lh.includes("'/record-task-quota'"));
});

test('重启恢复：上次退出时仍待同步且同步窗口已过的条目标记为缺结束样本，不再永久「待同步」', () => {
  const stateDir = makeTmpStateDir('expired-pending');
  try {
    collector.resetTaskQuotaHistoryForTest();
    const sid = 'sess-expired';
    const pastDeadline = Date.now() - 60000;
    const futureDeadline = Date.now() + 60000;
    collector.getSessionTaskQuotaHistory().set(sid, new Map([
      [`${sid}::user_1`, { schemaVersion: 1, taskId: `${sid}::user_1`, sessionId: sid, taskStatus: 'completed', turnStepIndex: 1, windows: { '5h': { windowKey: '5h', status: 'pending_sync', syncWindowDeadlineMs: pastDeadline }, weekly: { windowKey: 'weekly', status: 'observed', consumedPp: 0.1 } } }],
      [`${sid}::user_3`, { schemaVersion: 1, taskId: `${sid}::user_3`, sessionId: sid, taskStatus: 'completed', turnStepIndex: 3, windows: { '5h': { windowKey: '5h', status: 'pending_sync', syncWindowDeadlineMs: futureDeadline } } }]
    ]));
    assert.equal(collector.flushTaskQuotaHistoryToDisk({ stateDir }).ok, true);
    collector.resetTaskQuotaHistoryForTest();
    assert.equal(collector.ensureTaskQuotaHistoryLoaded({ stateDir }), true);
    const hist = collector.getSessionTaskQuotaHistory().get(sid);
    assert.equal(hist.get(`${sid}::user_1`).windows['5h'].status, 'missing_end', '过期待同步应标记为缺结束样本');
    assert.equal(hist.get(`${sid}::user_1`).windows.weekly.status, 'observed', '已结算窗口保持不变');
    assert.equal(hist.get(`${sid}::user_3`).windows['5h'].status, 'pending_sync', '尚在同步窗口内的保持待同步');
  } finally {
    collector.resetTaskQuotaHistoryForTest();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});
