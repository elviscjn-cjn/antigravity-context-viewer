'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const taskQuota = require('../lib/meter-task-quota');
const asarEngine = require('../lib/asar-engine');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function buildAuthoritativeSnap({ accountScopeKey, email = 'u@example.com', fetchedAtMs, pools }) {
  const r5 = fetchedAtMs + 4 * 3600 * 1000;
  const r7 = fetchedAtMs + 6 * 86400 * 1000;
  return {
    ok: true,
    accountScopeKey,
    email,
    identityVerified: true,
    fetchedAtMs,
    lastSuccessAtMs: fetchedAtMs,
    dataFreshness: 'host_default',
    snapshot: {
      fetchedAtMs,
      pools: pools.map(p => ({
        poolKey: p.poolKey,
        title: p.poolKey,
        sourceType: 'quota_summary_and_configs',
        buckets: [
          {
            bucketId: `${p.poolKey}_5h`,
            windowKey: '5h',
            remainingFraction: p.frac5h,
            resetAtMs: r5,
            resetTimeIso: new Date(r5).toISOString()
          },
          {
            bucketId: `${p.poolKey}_7d`,
            windowKey: 'weekly',
            remainingFraction: p.frac7d,
            resetAtMs: r7,
            resetTimeIso: new Date(r7).toISOString()
          }
        ]
      }))
    }
  };
}

test('R29-06A: 回退共享主池的并发主/子任务通过 effectivePoolKey 识别重叠防双倍记账，独立池仍隔离互不误报', () => {
  const scope = 'acct_fallback_overlap';
  const t0 = Date.UTC(2026, 11, 25, 10, 0, 0);

  const mainOnlyStart = buildAuthoritativeSnap({
    accountScopeKey: scope,
    fetchedAtMs: t0,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.90, frac7d: 0.95 }]
  });
  const mainOnlyEnd = buildAuthoritativeSnap({
    accountScopeKey: scope,
    fetchedAtMs: t0 + 8000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.84, frac7d: 0.94 }]
  });

  const normStart = taskQuota.normalizeHostQuotaSnapshot(mainOnlyStart, { nowMs: t0 });
  assert.equal(taskQuota.resolveEffectivePoolKey(normStart, 'shared_gemini_helium'), 'shared_gemini_main');
  assert.equal(taskQuota.resolveEffectivePoolKey(normStart, 'shared_gemini_argon'), 'shared_gemini_main');
  assert.equal(taskQuota.resolveEffectivePoolKey(normStart, 'shared_carbon'), 'shared_gemini_main');
  assert.equal(taskQuota.resolvePoolFromSnapshot(normStart, 'shared_gemini_helium').effectivePoolKey, 'shared_gemini_main');

  const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  tracker.recordSnapshot(mainOnlyStart, { nowMs: t0 });

  tracker.beginTask({
    taskId: 'main-task',
    accountScopeKey: scope,
    modelId: 'gemini-4-neon',
    nowMs: t0 + 100
  });
  tracker.beginTask({
    taskId: 'helium-subtask',
    accountScopeKey: scope,
    modelId: 'gemini-4-helium',
    nowMs: t0 + 300
  });
  tracker.beginTask({
    taskId: 'carbon-subtask',
    accountScopeKey: scope,
    modelId: 'gemini-4-carbon',
    nowMs: t0 + 500
  });
  tracker.beginTask({
    taskId: 'argon-subtask',
    accountScopeKey: scope,
    modelId: 'orchestrator',
    nowMs: t0 + 700
  });

  tracker.finishTask('main-task', { taskStatus: 'completed', nowMs: t0 + 5000 });
  tracker.finishTask('helium-subtask', { taskStatus: 'completed', nowMs: t0 + 5500 });
  tracker.finishTask('carbon-subtask', { taskStatus: 'completed', nowMs: t0 + 6000 });
  tracker.finishTask('argon-subtask', { taskStatus: 'completed', nowMs: t0 + 6500 });

  tracker.recordSnapshot(mainOnlyEnd, { nowMs: t0 + 8000 });

  const obsMain = tracker.getTaskObservation('main-task', t0 + 8000);
  const obsHelium = tracker.getTaskObservation('helium-subtask', t0 + 8000);
  const obsCarbon = tracker.getTaskObservation('carbon-subtask', t0 + 8000);
  const obsArgon = tracker.getTaskObservation('argon-subtask', t0 + 8000);

  assert.equal(obsMain.effectivePoolKey, 'shared_gemini_main');
  assert.equal(obsHelium.poolKey, 'shared_gemini_helium');
  assert.equal(obsHelium.effectivePoolKey, 'shared_gemini_main');
  assert.equal(obsHelium.accountSegments[0].effectivePoolKey, 'shared_gemini_main');
  assert.equal(obsCarbon.effectivePoolKey, 'shared_gemini_main');
  assert.equal(obsArgon.effectivePoolKey, 'shared_gemini_main');

  assert.equal(obsMain.windows['5h'].status, 'concurrent_ambiguous');
  assert.equal(obsHelium.windows['5h'].status, 'concurrent_ambiguous');
  assert.equal(obsCarbon.windows['5h'].status, 'concurrent_ambiguous');
  assert.equal(obsArgon.windows['5h'].status, 'concurrent_ambiguous');
  assert.ok(obsMain.windows['5h'].concurrentTaskIds.includes('helium-subtask'));
  assert.ok(obsMain.windows['5h'].concurrentTaskIds.includes('carbon-subtask'));
  assert.ok(obsMain.windows['5h'].concurrentTaskIds.includes('argon-subtask'));
  assert.ok(obsHelium.windows['5h'].concurrentTaskIds.includes('main-task'));
  assert.ok(obsHelium.windows['5h'].concurrentTaskIds.includes('carbon-subtask'));

  const trackerMidCall = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  trackerMidCall.recordSnapshot(mainOnlyStart, { nowMs: t0 });
  trackerMidCall.beginTask({ taskId: 't-main-mid', accountScopeKey: scope, modelId: 'gemini-4-neon', nowMs: t0 + 100 });
  trackerMidCall.beginTask({ taskId: 't-3p-then-helium', accountScopeKey: scope, modelId: 'claude-sonnet-4', nowMs: t0 + 200 });
  trackerMidCall.recordModelCall('t-3p-then-helium', { modelId: 'gemini-4-helium', nowMs: t0 + 1000 });
  trackerMidCall.finishTask('t-main-mid', { taskStatus: 'completed', endSnapshot: mainOnlyEnd, nowMs: t0 + 8000 });
  const obsMidMain = trackerMidCall.getTaskObservation('t-main-mid', t0 + 8000);
  assert.equal(obsMidMain.windows['5h'].status, 'concurrent_ambiguous');
  assert.ok(obsMidMain.windows['5h'].concurrentTaskIds.includes('t-3p-then-helium'));

  const indepStart = buildAuthoritativeSnap({
    accountScopeKey: 'acct_indep_pools',
    fetchedAtMs: t0,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 0.90, frac7d: 0.95 },
      { poolKey: 'shared_gemini_helium', frac5h: 0.80, frac7d: 0.88 }
    ]
  });
  const indepEnd = buildAuthoritativeSnap({
    accountScopeKey: 'acct_indep_pools',
    fetchedAtMs: t0 + 8000,
    pools: [
      { poolKey: 'shared_gemini_main', frac5h: 0.87, frac7d: 0.94 },
      { poolKey: 'shared_gemini_helium', frac5h: 0.75, frac7d: 0.87 }
    ]
  });

  const indepTracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  indepTracker.recordSnapshot(indepStart, { nowMs: t0 });
  indepTracker.beginTask({ taskId: 'indep-main', accountScopeKey: 'acct_indep_pools', modelId: 'gemini-4-neon', nowMs: t0 + 100 });
  indepTracker.beginTask({ taskId: 'indep-helium', accountScopeKey: 'acct_indep_pools', modelId: 'gemini-4-helium', nowMs: t0 + 200 });
  indepTracker.finishTask('indep-main', { taskStatus: 'completed', nowMs: t0 + 5000 });
  indepTracker.finishTask('indep-helium', { taskStatus: 'completed', nowMs: t0 + 5200 });
  indepTracker.recordSnapshot(indepEnd, { nowMs: t0 + 8000 });

  const obsIndepMain = indepTracker.getTaskObservation('indep-main', t0 + 8000);
  const obsIndepHelium = indepTracker.getTaskObservation('indep-helium', t0 + 8000);
  assert.equal(obsIndepMain.effectivePoolKey, 'shared_gemini_main');
  assert.equal(obsIndepHelium.effectivePoolKey, 'shared_gemini_helium');
  assert.equal(obsIndepMain.windows['5h'].status, 'observed');
  assert.equal(obsIndepMain.windows['5h'].deltaPp, 3);
  assert.deepEqual(obsIndepMain.windows['5h'].concurrentTaskIds, []);
  assert.equal(obsIndepHelium.windows['5h'].status, 'observed');
  assert.equal(obsIndepHelium.windows['5h'].deltaPp, 5);
  assert.deepEqual(obsIndepHelium.windows['5h'].concurrentTaskIds, []);
});

test('R29-06B: reconcileEstimatedTurnsWithRealSnapshot 合并回退池与主池共同分摊杜绝双倍记账', () => {
  const scope = 'acct_reconcile_fallback';
  const t0 = Date.UTC(2026, 11, 25, 11, 0, 0);
  const prevSnap = buildAuthoritativeSnap({
    accountScopeKey: scope,
    fetchedAtMs: t0,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.90, frac7d: 0.95 }]
  });
  const nextSnap = buildAuthoritativeSnap({
    accountScopeKey: scope,
    fetchedAtMs: t0 + 60000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.82, frac7d: 0.93 }]
  });

  const turnMain = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'est-main',
    accountScopeKey: scope,
    poolKey: 'shared_gemini_main',
    turnTokens: 100000,
    startedAtMs: t0 + 5000,
    endedAtMs: t0 + 15000,
    nowMs: t0 + 15000
  });
  const turnHelium = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'est-helium',
    accountScopeKey: scope,
    poolKey: 'shared_gemini_helium',
    turnTokens: 300000,
    startedAtMs: t0 + 20000,
    endedAtMs: t0 + 35000,
    nowMs: t0 + 35000
  });

  const calStore = new Map();
  const rec = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: prevSnap,
    nextRealSnap: nextSnap,
    estimatedTurns: [turnMain, turnHelium],
    calibrationStore: calStore,
    nowMs: t0 + 60000
  });

  assert.equal(rec.ok, true);
  assert.equal(rec.turns[0].windows['5h'].status, 'reconciled_real');
  assert.equal(rec.turns[1].windows['5h'].status, 'reconciled_real');
  assert.equal(rec.turns[0].windows['5h'].deltaPp, 2);
  assert.equal(rec.turns[1].windows['5h'].deltaPp, 6);
  assert.equal(rec.turns[1].effectivePoolKey, 'shared_gemini_main');
  assert.equal(rec.turns[1].windows['5h'].effectivePoolKey, 'shared_gemini_main');
  const sum5h = Number((rec.turns[0].windows['5h'].deltaPp + rec.turns[1].windows['5h'].deltaPp).toFixed(2));
  assert.equal(sum5h, 8);
  const adj5h = rec.dailyAdjustments.filter(a => a.windowKey === '5h');
  assert.equal(adj5h.length, 1);
  assert.equal(adj5h[0].poolKey, 'shared_gemini_main');
  assert.equal(adj5h[0].realDeltaPp, 8);
});

test('R29-06C: recordAccountSwitch 未传旧终点快照时使用校验通过的有界缓存快照封口，拒绝超前/起点复用/异账号缓存', () => {
  const t0 = Date.UTC(2026, 11, 25, 12, 0, 0);

  const tracker = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  const aStart = buildAuthoritativeSnap({
    accountScopeKey: 'acct_a',
    email: 'a@example.com',
    fetchedAtMs: t0,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.90, frac7d: 0.95 }]
  });
  const aBeforeSwitch = buildAuthoritativeSnap({
    accountScopeKey: 'acct_a',
    email: 'a@example.com',
    fetchedAtMs: t0 + 2000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.84, frac7d: 0.94 }]
  });
  const bStart = buildAuthoritativeSnap({
    accountScopeKey: 'acct_b',
    email: 'b@example.com',
    fetchedAtMs: t0 + 3000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.70, frac7d: 0.80 }]
  });
  const bEnd = buildAuthoritativeSnap({
    accountScopeKey: 'acct_b',
    email: 'b@example.com',
    fetchedAtMs: t0 + 7000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.67, frac7d: 0.795 }]
  });

  tracker.recordSnapshot(aStart, { nowMs: t0 });
  tracker.beginTask({ taskId: 't-switch-cached', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 100 });
  tracker.recordSnapshot(aBeforeSwitch, { nowMs: t0 + 2000 });
  tracker.recordSnapshot(bStart, { nowMs: t0 + 3000 });

  tracker.recordAccountSwitch('t-switch-cached', {
    nextAccountScopeKey: 'acct_b',
    nowMs: t0 + 3000
  });
  const obs = tracker.finishTask('t-switch-cached', { taskStatus: 'completed', endSnapshot: bEnd, nowMs: t0 + 7000 });
  assert.equal(obs.accountSegments.length, 2);
  assert.equal(obs.accountSegments[0].windows['5h'].status, 'observed');
  assert.equal(obs.accountSegments[0].windows['5h'].deltaPp, 6);
  assert.equal(obs.accountSegments[0].windows['5h'].after.sampledAtMs, t0 + 2000);
  assert.equal(obs.accountSegments[1].windows['5h'].status, 'observed');
  assert.equal(obs.accountSegments[1].windows['5h'].deltaPp, 3);

  const trackerFuture = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  trackerFuture.recordSnapshot(aStart, { nowMs: t0 });
  trackerFuture.beginTask({ taskId: 't-switch-future', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 100 });
  const aFuture = buildAuthoritativeSnap({
    accountScopeKey: 'acct_a',
    email: 'a@example.com',
    fetchedAtMs: t0 + 5000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.80, frac7d: 0.90 }]
  });
  trackerFuture.recordSnapshot(aFuture, { nowMs: t0 + 5000 });
  trackerFuture.recordAccountSwitch('t-switch-future', {
    nextAccountScopeKey: 'acct_b',
    nextAccountStartSnapshot: bStart,
    nowMs: t0 + 3000
  });
  const futureObs = trackerFuture.finishTask('t-switch-future', { taskStatus: 'completed', endSnapshot: bEnd, nowMs: t0 + 7000 });
  assert.equal(futureObs.accountSegments[0].windows['5h'].after, null);
  assert.equal(futureObs.accountSegments[0].windows['5h'].deltaPp, null);
  const futureObsSettled = trackerFuture.getTaskObservation('t-switch-future', t0 + 45000);
  assert.equal(futureObsSettled.accountSegments[0].windows['5h'].status, 'missing_end');
  assert.equal(futureObsSettled.accountSegments[0].windows['5h'].after, null);

  const trackerNoUpdate = taskQuota.createTaskQuotaTracker({ syncWindowMs: 30000 });
  trackerNoUpdate.recordSnapshot(aStart, { nowMs: t0 });
  trackerNoUpdate.recordSnapshot(bStart, { nowMs: t0 + 2500 });
  trackerNoUpdate.beginTask({ taskId: 't-switch-noupdate', accountScopeKey: 'acct_a', poolKey: 'shared_gemini_main', nowMs: t0 + 100 });
  trackerNoUpdate.recordAccountSwitch('t-switch-noupdate', {
    nextAccountScopeKey: 'acct_b',
    nextAccountStartSnapshot: bStart,
    nowMs: t0 + 3000
  });
  const noUpdateObs = trackerNoUpdate.finishTask('t-switch-noupdate', { taskStatus: 'completed', endSnapshot: bEnd, nowMs: t0 + 7000 });
  assert.equal(noUpdateObs.accountSegments[0].windows['5h'].after, null);
  assert.equal(noUpdateObs.accountSegments[0].windows['5h'].deltaPp, null);
  const noUpdateSettled = trackerNoUpdate.getTaskObservation('t-switch-noupdate', t0 + 45000);
  assert.equal(noUpdateSettled.accountSegments[0].windows['5h'].status, 'missing_end');
});

test('R29-06D: 切号前遗留的无 accountScopeKey 估算轮次不被切号后异账号快照错误对账覆写', () => {
  const t0 = Date.UTC(2026, 11, 25, 13, 0, 0);
  const calStore = new Map();
  taskQuota.updateTokensPerPpCalibration(calStore, {
    accountScopeKey: null,
    poolKey: 'shared_gemini_main',
    windowKey: '5h',
    deltaTokens: 100000,
    deltaPp: 1,
    nowMs: t0 - 10000,
    source: 'seed'
  });

  const orphanTurnNull = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'orphan-null',
    accountScopeKey: null,
    poolKey: 'shared_gemini_main',
    turnTokens: 250000,
    startedAtMs: t0 + 1000,
    endedAtMs: t0 + 2000,
    calibrationStore: calStore,
    nowMs: t0 + 2000
  });
  const orphanTurnEmpty = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'orphan-empty',
    accountScopeKey: '',
    poolKey: 'shared_gemini_main',
    turnTokens: 150000,
    startedAtMs: t0 + 3000,
    endedAtMs: t0 + 4000,
    calibrationStore: calStore,
    nowMs: t0 + 4000
  });
  const acctBTurn = taskQuota.createEstimatedTurnQuotaObservation({
    taskId: 'acct-b-turn',
    accountScopeKey: 'acct_b',
    poolKey: 'shared_gemini_main',
    turnTokens: 200000,
    startedAtMs: t0 + 5000,
    endedAtMs: t0 + 6000,
    calibrationStore: calStore,
    nowMs: t0 + 6000
  });

  const snapB1 = buildAuthoritativeSnap({
    accountScopeKey: 'acct_b',
    email: 'b@example.com',
    fetchedAtMs: t0,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.80, frac7d: 0.90 }]
  });
  const snapB2 = buildAuthoritativeSnap({
    accountScopeKey: 'acct_b',
    email: 'b@example.com',
    fetchedAtMs: t0 + 20000,
    pools: [{ poolKey: 'shared_gemini_main', frac5h: 0.74, frac7d: 0.89 }]
  });

  const rec = taskQuota.reconcileEstimatedTurnsWithRealSnapshot({
    prevRealSnap: snapB1,
    nextRealSnap: snapB2,
    estimatedTurns: [orphanTurnNull, orphanTurnEmpty, acctBTurn],
    calibrationStore: calStore,
    nowMs: t0 + 20000
  });

  assert.equal(rec.ok, true);
  assert.equal(rec.turns[0].windows['5h'].status, 'estimated');
  assert.equal(rec.turns[0].windows['5h'].deltaPp, 2.5);
  assert.equal(rec.turns[0].isEstimated, true);
  assert.equal(rec.turns[1].windows['5h'].status, 'estimated');
  assert.equal(rec.turns[1].windows['5h'].deltaPp, 1.5);
  assert.equal(rec.turns[1].isEstimated, true);
  assert.equal(rec.turns[2].windows['5h'].status, 'reconciled_real');
  assert.equal(rec.turns[2].windows['5h'].deltaPp, 6);
  assert.equal(rec.turns[2].isEstimated, false);
});

test('R29-07A: resolveAsarTarget 在显式隔离 stateDir 存在有效 installation.json 时优先级高于 electron_host_self', (t) => {
  const root = makeTempDir(t, 'ag-r2907-statedir-');
  const hostSelfResDir = path.join(root, 'host-self', 'resources');
  const hostSelfAsar = path.join(hostSelfResDir, 'app.asar');
  const testClientResDir = path.join(root, 'test-client', 'resources');
  const testClientAsar = path.join(testClientResDir, 'app.asar');
  const secondClientResDir = path.join(root, 'second-client', 'resources');
  const secondClientAsar = path.join(secondClientResDir, 'app.asar');
  const isolatedStateDir = path.join(root, 'isolated-state');
  const emptyStateDir = path.join(root, 'empty-state');

  fs.mkdirSync(hostSelfResDir, { recursive: true });
  fs.mkdirSync(testClientResDir, { recursive: true });
  fs.mkdirSync(secondClientResDir, { recursive: true });
  fs.mkdirSync(isolatedStateDir, { recursive: true });
  fs.mkdirSync(emptyStateDir, { recursive: true });

  fs.writeFileSync(hostSelfAsar, 'host-self-asar', 'utf8');
  fs.writeFileSync(testClientAsar, 'test-client-asar', 'utf8');
  fs.writeFileSync(secondClientAsar, 'second-client-asar', 'utf8');

  fs.writeFileSync(
    path.join(isolatedStateDir, 'installation.json'),
    JSON.stringify({ version: '2.43.1', installed: testClientAsar }, null, 2),
    'utf8'
  );

  const resIsolated = asarEngine.resolveAsarTarget(null, {
    stateDir: isolatedStateDir,
    resourcesPath: hostSelfResDir,
    disableSystemProbe: true
  });
  assert.equal(resIsolated.ok, true);
  assert.equal(resIsolated.source, 'recorded_manifest');
  assert.equal(path.resolve(resIsolated.asarPath), path.resolve(testClientAsar));
  assert.equal(resIsolated.recordedTargetMissing, false);

  fs.writeFileSync(
    path.join(isolatedStateDir, 'installation.json'),
    JSON.stringify({
      version: '2.43.1',
      targets: {
        secondary: {
          installed: secondClientAsar,
          version: '2.43.1',
          updatedAt: '2026-12-25T10:00:00.000Z'
        }
      }
    }, null, 2),
    'utf8'
  );
  const resTargetEntry = asarEngine.resolveAsarTarget(null, {
    stateDir: isolatedStateDir,
    resourcesPath: hostSelfResDir,
    disableSystemProbe: true
  });
  assert.equal(resTargetEntry.ok, true);
  assert.equal(resTargetEntry.source, 'recorded_manifest_target');
  assert.equal(path.resolve(resTargetEntry.asarPath), path.resolve(secondClientAsar));

  const missingPath = path.join(root, 'gone-client', 'resources', 'app.asar');
  fs.writeFileSync(
    path.join(isolatedStateDir, 'installation.json'),
    JSON.stringify({ version: '2.43.1', installed: missingPath }, null, 2),
    'utf8'
  );
  const resFallback = asarEngine.resolveAsarTarget(null, {
    stateDir: isolatedStateDir,
    resourcesPath: hostSelfResDir,
    disableSystemProbe: true
  });
  assert.equal(resFallback.ok, true);
  assert.equal(resFallback.source, 'electron_host_self');
  assert.equal(path.resolve(resFallback.asarPath), path.resolve(hostSelfAsar));
  assert.equal(resFallback.recordedTargetMissing, true);
  assert.equal(path.resolve(resFallback.recordedTargetPath), path.resolve(missingPath));

  const resEmpty = asarEngine.resolveAsarTarget(null, {
    stateDir: emptyStateDir,
    resourcesPath: hostSelfResDir,
    disableSystemProbe: true
  });
  assert.equal(resEmpty.ok, true);
  assert.equal(resEmpty.source, 'electron_host_self');
  assert.equal(path.resolve(resEmpty.asarPath), path.resolve(hostSelfAsar));
});

test('R29-07B: 解包异地历史备份归档严禁跨目录嫁接线上客户端 .unpacked，仅读取自身同级或显式/同路径 .unpacked', async (t) => {
  const root = makeTempDir(t, 'ag-r2907-unpacked-iso-');
  const liveSrc = path.join(root, 'live-src');
  const backupSrc = path.join(root, 'backup-src');
  fs.mkdirSync(path.join(liveSrc, 'native'), { recursive: true });
  fs.mkdirSync(path.join(backupSrc, 'native'), { recursive: true });

  const livePayload = Buffer.from('LIVE_243_UNPACKED_BINARY_PAYLOAD', 'utf8');
  const oldPayload = Buffer.from('BACKUP_240_UNPACKED_BINARY_PAYLOAD', 'utf8');
  fs.writeFileSync(path.join(liveSrc, 'package.json'), '{"name":"ag","version":"2.43.1"}', 'utf8');
  fs.writeFileSync(path.join(liveSrc, 'native', 'addon.node'), livePayload);
  fs.writeFileSync(path.join(backupSrc, 'package.json'), '{"name":"ag","version":"2.40.0"}', 'utf8');
  fs.writeFileSync(path.join(backupSrc, 'native', 'addon.node'), oldPayload);

  const liveResDir = path.join(root, 'live-client', 'resources');
  const liveAsar = path.join(liveResDir, 'app.asar');
  await asarEngine.builtinAsar.createPackageWithOptions(liveSrc, liveAsar, {
    unpackedPaths: new Set(['native/addon.node'])
  });

  const backupDir = path.join(root, 'state', 'backups');
  const backupAsar = path.join(backupDir, 'app-2.40.0-abc12345-base.asar');
  await asarEngine.builtinAsar.createPackageWithOptions(backupSrc, backupAsar, {
    unpackedPaths: new Set(['native/addon.node'])
  });
  fs.rmSync(backupAsar + '.unpacked', { recursive: true, force: true });

  const probeOpts = {
    resourcesPath: liveResDir,
    customPath: liveAsar,
    disableSystemProbe: true
  };
  const resolvedCandidate = asarEngine.resolveUnpackedSource(backupAsar, path.join('native', 'addon.node'), fs, probeOpts);
  assert.equal(path.resolve(resolvedCandidate), path.resolve(path.join(backupAsar + '.unpacked', 'native', 'addon.node')));
  assert.equal(fs.existsSync(resolvedCandidate), false);

  assert.throws(
    () => asarEngine.builtinAsar.extractFile(backupAsar, 'native/addon.node', probeOpts),
    err => err && err.code === 'ENOENT' && /Missing unpacked ASAR entry source/i.test(err.message)
  );

  const crossExtractDir = path.join(root, 'extract-cross-blocked');
  assert.throws(
    () => asarEngine.builtinAsar.extractAll(backupAsar, crossExtractDir, probeOpts),
    err => err && err.code === 'ENOENT' && /Missing unpacked ASAR entry source/i.test(err.message)
  );
  assert.equal(fs.existsSync(path.join(crossExtractDir, 'native', 'addon.node')), false);

  const liveExtracted = asarEngine.builtinAsar.extractFile(liveAsar, 'native/addon.node', probeOpts);
  assert.deepEqual(liveExtracted, livePayload);

  const backupOwnUnpacked = path.join(backupAsar + '.unpacked', 'native', 'addon.node');
  fs.mkdirSync(path.dirname(backupOwnUnpacked), { recursive: true });
  fs.writeFileSync(backupOwnUnpacked, oldPayload);
  const backupExtracted = asarEngine.builtinAsar.extractFile(backupAsar, 'native/addon.node', probeOpts);
  assert.deepEqual(backupExtracted, oldPayload);
});

test('R29-07C: createPackageWithOptions 对 Windows EPERM/EBUSY 退避重试且 probeCacheKey 隔离不同 homeDir', async (t) => {
  const root = makeTempDir(t, 'ag-r2907-retry-probe-');
  const srcDir = path.join(root, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'package.json'), '{"name":"retry-test","version":"2.43.1"}', 'utf8');
  fs.writeFileSync(path.join(srcDir, 'index.js'), 'module.exports = 42;\n', 'utf8');

  const destAsar = path.join(root, 'out', 'app.asar');
  fs.mkdirSync(path.dirname(destAsar), { recursive: true });

  let transientAttempts = 0;
  const transientFs = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'renameSync') {
        return function (fromPath, toPath) {
          transientAttempts += 1;
          if (transientAttempts === 1) {
            const err = new Error('EPERM: busy antivirus lock');
            err.code = 'EPERM';
            throw err;
          }
          if (transientAttempts === 2) {
            const err = new Error('EBUSY: resource busy');
            err.code = 'EBUSY';
            throw err;
          }
          return target.renameSync(fromPath, toPath);
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  await asarEngine.builtinAsar.createPackageWithOptions(srcDir, destAsar, {
    _rawFs: transientFs,
    platform: 'win32',
    renameRetryDelaysMs: [1, 1, 1]
  });
  assert.equal(transientAttempts, 3);
  assert.equal(asarEngine.builtinAsar.extractFile(destAsar, 'index.js').toString('utf8'), 'module.exports = 42;\n');
  assert.equal(fs.readdirSync(path.dirname(destAsar)).filter(f => f.includes('.ag-pack-')).length, 0);

  const prevSha = sha256File(destAsar);
  let alwaysBusyAttempts = 0;
  const alwaysBusyFs = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'renameSync') {
        return function () {
          alwaysBusyAttempts += 1;
          const err = new Error('EBUSY: persistent lock');
          err.code = 'EBUSY';
          throw err;
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });
  await assert.rejects(
    () => asarEngine.builtinAsar.createPackageWithOptions(srcDir, destAsar, {
      _rawFs: alwaysBusyFs,
      platform: 'win32',
      renameRetryDelaysMs: [1, 1]
    }),
    err => err && err.code === 'EBUSY'
  );
  assert.equal(alwaysBusyAttempts, 3);
  assert.equal(sha256File(destAsar), prevSha);
  assert.equal(fs.readdirSync(path.dirname(destAsar)).filter(f => f.includes('.ag-pack-')).length, 0);

  let nonTransientAttempts = 0;
  const nonTransientFs = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'renameSync') {
        return function () {
          nonTransientAttempts += 1;
          const err = new Error('EXDEV: cross-device link');
          err.code = 'EXDEV';
          throw err;
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });
  await assert.rejects(
    () => asarEngine.builtinAsar.createPackageWithOptions(srcDir, destAsar, {
      _rawFs: nonTransientFs,
      platform: 'win32',
      renameRetryDelaysMs: [1, 1, 1]
    }),
    err => err && err.code === 'EXDEV'
  );
  assert.equal(nonTransientAttempts, 1);

  const keyA = asarEngine.buildSystemAsarProbeCacheKey('linux', '/home/alice');
  const keyB = asarEngine.buildSystemAsarProbeCacheKey('linux', '/home/bob');
  const keyWinA = asarEngine.buildSystemAsarProbeCacheKey('win32', 'C:\\Users\\Alice');
  const keyWinALower = asarEngine.buildSystemAsarProbeCacheKey('win32', 'c:\\users\\alice');
  assert.notEqual(keyA, keyB);
  assert.equal(keyWinA, keyWinALower);

  asarEngine.clearSystemAsarProbeCache();
  t.after(() => asarEngine.clearSystemAsarProbeCache());

  const homeA = path.join(root, 'home-a');
  const homeB = path.join(root, 'home-b');
  const asarA = path.join(homeA, 'inst', 'resources', 'app.asar');
  const asarB = path.join(homeB, 'inst', 'resources', 'app.asar');
  fs.mkdirSync(path.dirname(asarA), { recursive: true });
  fs.mkdirSync(path.dirname(asarB), { recursive: true });
  fs.writeFileSync(asarA, 'a', 'utf8');
  fs.writeFileSync(asarB, 'b', 'utf8');

  let execCalls = 0;
  const fakeExec = (cmd, args) => {
    execCalls += 1;
    return execCalls === 1 ? path.dirname(path.dirname(asarA)) : path.dirname(path.dirname(asarB));
  };

  const hitA1 = asarEngine.probeInstalledAsarPaths({
    platform: 'win32',
    homeDir: homeA,
    _allowProbeInTest: true,
    _execFileSync: fakeExec
  });
  assert.equal(path.resolve(hitA1), path.resolve(asarA));
  assert.equal(execCalls, 1);

  const hitA2 = asarEngine.probeInstalledAsarPaths({
    platform: 'win32',
    homeDir: homeA,
    _allowProbeInTest: true,
    _execFileSync: fakeExec
  });
  assert.equal(path.resolve(hitA2), path.resolve(asarA));
  assert.equal(execCalls, 1);

  const hitB1 = asarEngine.probeInstalledAsarPaths({
    platform: 'win32',
    homeDir: homeB,
    _allowProbeInTest: true,
    _execFileSync: fakeExec
  });
  assert.equal(path.resolve(hitB1), path.resolve(asarB));
  assert.equal(execCalls, 2);
});
