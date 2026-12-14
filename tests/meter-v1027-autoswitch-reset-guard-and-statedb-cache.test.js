'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const accounts = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Round 25-1: inspectPoolMetric 与 evaluateAutoSwitch 窗口别名互认、已过 resetAtMs 防误切与确定性时钟', async () => {
  const tmpDir = makeSandboxDir('ag-v1027-r25-autoswitch-');
  try {
    const stateDir = path.join(tmpDir, 'state');
    const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
    const credStore = {
      getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '', oauthCredsPath: '' }),
      readWindowsSystemCredential: () => null,
      readMacKeychainCredential: () => null,
      captureSnapshot: () => ({ email: 'a@example.com' }),
      applyCredential: () => ({ ok: true }),
      restoreSnapshot: () => ({ ok: true })
    };
    const mgr = accounts.createAccountsManager({
      stateDir,
      credentialStore: credStore,
      getHostUserStatus: async () => ({ email: 'a@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });

    // 1. 窗口别名双向互认：后端返回 five_hour / 7d，分别用 5H / weekly 查询
    const aliasSnap = {
      fetchedAtMs: nowMs - 60_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          {
            bucketId: 'b1',
            windowKey: 'five_hour',
            remainingFraction: 0.42,
            resetAtMs: nowMs + 3 * 3600_000
          },
          {
            bucketId: 'b2',
            windowKey: '7d',
            windowShort: '7D',
            remainingFraction: 0.78,
            resetAtMs: nowMs + 4 * 86400_000
          }
        ]
      }]
    };
    const m5h = mgr.inspectPoolMetric(aliasSnap, 'shared_gemini_main', '5H', { nowMs });
    assert.equal(m5h.ok, true);
    assert.equal(m5h.windowKey, '5h');
    assert.equal(Math.round(m5h.remPct), 42);

    const m7d = mgr.inspectPoolMetric(aliasSnap, 'shared_gemini_main', 'weekly', { nowMs });
    assert.equal(m7d.ok, true);
    assert.equal(m7d.windowKey, '7d');
    assert.equal(Math.round(m7d.remPct), 78);

    // 2. 无 resetAtMs 的 five_hour 桶超过 5 小时窗口期，在 assumeResetWhenExpired=true 下正确推断为 100%
    const expiredByWinSnap = {
      fetchedAtMs: nowMs - 6 * 3600_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        buckets: [{ bucketId: 'b1', windowKey: 'five_hour', remainingFraction: 0.04 }]
      }]
    };
    const assumed = mgr.inspectPoolMetric(expiredByWinSnap, 'shared_gemini_main', '5h', {
      nowMs,
      assumeResetWhenExpired: true
    });
    assert.equal(assumed.ok, true);
    assert.equal(assumed.assumedReset, true);
    assert.equal(assumed.pct, 100);

    // 3. 高危防误切验证：resetAtMs <= nowMs 但上游未置 isResetPassed 时，
    // assumeResetWhenExpired=false 必须返回 target_window_reset_passed，严禁误触自动切号
    const expiredResetSnap = {
      fetchedAtMs: nowMs - 10 * 60_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{
          bucketId: 'b1',
          windowKey: 'five_hour',
          remainingFraction: 0.03,
          resetAtMs: nowMs - 5_000,
          isResetPassed: false
        }]
      }]
    };
    const blockedMetric = mgr.inspectPoolMetric(expiredResetSnap, 'shared_gemini_main', '5h', {
      nowMs,
      assumeResetWhenExpired: false
    });
    assert.equal(blockedMetric.ok, false);
    assert.equal(blockedMetric.reason, 'target_window_reset_passed');

    const futureExp = new Date(nowMs + 3600_000).toISOString();
    mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
    mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
    await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: aliasSnap, nowMs });
    await mgr.updateAutoSwitchConfig({
      enabled: true,
      targets: ['shared_gemini_main:5h'],
      thresholdPct: 10,
      debounceSec: 0,
      candidates: ['b@example.com']
    });

    const evalRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: expiredResetSnap,
      syncState: 'fresh',
      nowMs,
      skipTokenRefresh: true
    });
    assert.equal(evalRes.action, 'blocked');
    assert.equal(evalRes.reason, 'target_window_reset_passed');

    // 4. restartPending 120s 保护严格遵守 ctx.nowMs（不受宿主真实 Date.now() 干扰）
    const storeFile = path.join(stateDir, 'accounts_v1.json');
    const stJson = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    stJson.autoSwitchStatus = {
      ...(stJson.autoSwitchStatus || {}),
      state: 'switched',
      lastResult: { restartPending: true, atMs: nowMs - 30_000 }
    };
    fs.writeFileSync(storeFile, JSON.stringify(stJson));

    const blockedByRestart = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: aliasSnap,
      syncState: 'fresh',
      nowMs
    });
    assert.equal(blockedByRestart.action, 'blocked');
    assert.equal(blockedByRestart.reason, 'client_restart_pending');

    const afterCooldown = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: aliasSnap,
      syncState: 'fresh',
      nowMs: nowMs + 130_000
    });
    assert.equal(afterCooldown.action, 'ok_above_threshold');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 25-2: readStateDbItems/writeStateDbItems 多键集并存缓存、忽略 0 字节 WAL 与写后全键失效零脏读', () => {
  const tmpDir = makeSandboxDir('ag-v1027-r25-statedb-');
  try {
    const dbPath = path.join(tmpDir, 'state.vscdb');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT);');
    db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('kA', 'val-aaaa');
    db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('kB', 'val-bbbb');
    db.close();

    // 同库交替查两组不同 keys，均驻留缓存不互相覆盖
    const beforeSize = accounts.getStateDbItemsCacheSizeForTest();
    const r1 = accounts.readStateDbItems(dbPath, ['kA']);
    const r2 = accounts.readStateDbItems(dbPath, ['kB', 'kA']);
    assert.equal(r1.kA, 'val-aaaa');
    assert.equal(r2.kB, 'val-bbbb');
    assert.ok(accounts.getStateDbItemsCacheSizeForTest() >= beforeSize + 2 || accounts.getStateDbItemsCacheSizeForTest() === 32);

    // 写入 0 字节空 -wal 不触发假失效，读回仍正确
    fs.writeFileSync(`${dbPath}-wal`, Buffer.alloc(0));
    const r1Again = accounts.readStateDbItems(dbPath, ['kA']);
    assert.equal(r1Again.kA, 'val-aaaa');

    // 同毫秒等长覆写 kA 与 kB：必须清空同库所有键集缓存，零脏读
    const wr = accounts.writeStateDbItems(dbPath, { kA: 'val-1111', kB: 'val-2222' });
    assert.equal(wr.ok, true);

    const r1New = accounts.readStateDbItems(dbPath, ['kA']);
    const r2New = accounts.readStateDbItems(dbPath, ['kB', 'kA']);
    assert.equal(r1New.kA, 'val-1111');
    assert.equal(r2New.kA, 'val-1111');
    assert.equal(r2New.kB, 'val-2222');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 25-3: collectTokenHistoryAsync 打通 speedRecords/recentRequestLogs/recentModelUsage 写缓存别名与大小写无关 scopeKey，并封顶 origin 缓存', async () => {
  const tmpDir = makeSandboxDir('ag-v1027-r25-collector-');
  try {
    const stateDir = path.join(tmpDir, 'state');
    const agDir = path.join(tmpDir, 'antigravity');
    const agCliDir = path.join(tmpDir, 'antigravity-cli');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(path.join(agDir, 'conversations'), { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    const nowMs = Date.now();
    const todayIso = new Date(nowMs - 120_000).toISOString();
    const todayDate = todayIso.slice(0, 10);
    const email = 'r25-user@example.com';
    const scopeLower = collector.buildAccountScopeKey(email);
    const scopeUpper = scopeLower.toUpperCase();

    // 构造携带 cacheCreationTokens / cacheWrite 别名及大写 accountScopeKey 的 SQLite 账本记录
    const upsertRes = storage.upsertSqliteLedgerCallsSync(ledgerPath, {
      upserts: [
        {
          key: 'call-r25-cw-1',
          value: {
            callId: 'call-r25-cw-1',
            cascadeId: 'cas-r25-1',
            stepIndex: 0,
            source: 'desktop',
            accountScopeKey: scopeUpper,
            model: 'claude-opus-5-5',
            modelExactId: 'claude-opus-5-5',
            inputTokens: 10_000,
            cacheCreationTokens: 40_000,
            cacheReadTokens: 50_000,
            outputTokens: 200,
            durationSec: 2.0,
            ttftSec: 0.4,
            streamingSec: 1.6,
            tps: 100,
            streamingTps: 125,
            status: 'final',
            date: todayDate,
            created_at: todayIso,
            timestamp: nowMs - 120_000
          }
        },
        {
          key: 'call-r25-cw-2',
          value: {
            callId: 'call-r25-cw-2',
            cascadeId: 'cas-r25-1',
            stepIndex: 1,
            source: 'cli',
            accountScopeKey: scopeUpper,
            model: 'claude-sonnet-5-5',
            modelExactId: 'claude-sonnet-5-5',
            inputTokens: 5_000,
            cacheWrite: 15_000,
            cacheReadTokens: 20_000,
            outputTokens: 100,
            durationSec: 1.0,
            ttftSec: 0.2,
            streamingSec: 0.8,
            tps: 100,
            streamingTps: 125,
            status: 'final',
            date: todayDate,
            created_at: todayIso,
            timestamp: nowMs - 60_000
          }
        }
      ]
    });
    assert.equal(upsertRes.ok, true);

    collector.clearIncrementalReadCachesForTest();
    const res = await collector.collectTokenHistoryAsync({
      useWorker: false,
      skipWslDiscovery: true,
      force: true,
      stateDir,
      homeDir: tmpDir,
      agDir,
      agCliDir,
      livePlanStatus: { userEmail: email, cascadeModelConfigs: [] }
    });

    // 1. speedRecords 完整保留 cacheCreationTokens 与 cacheWrite 别名
    const sp1 = (res.speedRecords || []).find(r => r.callId === 'call-r25-cw-1');
    const sp2 = (res.speedRecords || []).find(r => r.callId === 'call-r25-cw-2');
    assert.ok(sp1, 'speedRecords 应包含 call-r25-cw-1');
    assert.ok(sp2, 'speedRecords 应包含 call-r25-cw-2');
    assert.equal(sp1.cacheCreationTokens, 40_000);
    assert.equal(sp2.cacheCreationTokens, 15_000);

    // 2. recentRequestLogs 完整透出 cacheCreationInputTokens 且 cacheReadPct 分母含写缓存
    const log1 = (res.recentRequestLogs || []).find(r => r.callId === 'call-r25-cw-1');
    const log2 = (res.recentRequestLogs || []).find(r => r.callId === 'call-r25-cw-2');
    assert.ok(log1 && log2);
    assert.equal(log1.cacheCreationInputTokens, 40_000);
    // 50000 / (10000 + 50000 + 40000) = 50.0%（若漏算写缓存会虚高为 83.3%）
    assert.equal(log1.cacheReadPct, 50.0);
    assert.equal(log2.cacheCreationInputTokens, 15_000);
    assert.equal(log2.cacheReadPct, 50.0);
    assert.ok(Number(log1.costUSD) > 0, 'recentRequestLogs 应正确计算含写缓存成本');

    // 3. recentModelUsage 不因大写 ACCT_... scopeKey 误过滤，且完整保留写缓存
    const rmu1 = (res.recentModelUsage || []).find(r => r.id === 'call-r25-cw-1');
    const rmu2 = (res.recentModelUsage || []).find(r => r.id === 'call-r25-cw-2');
    assert.ok(rmu1, '大写 accountScopeKey 不应导致 recentModelUsage 漏计');
    assert.ok(rmu2, '大写 accountScopeKey 不应导致 recentModelUsage 漏计');
    assert.equal(rmu1.cacheCreationInputTokens, 40_000);
    assert.equal(rmu2.cacheCreationInputTokens, 15_000);

    // 4. 运行时缓存边界监控包含 csrfTokenByOrigin 与 latestCollectSeqByOrigin 硬上限
    const bounds = collector.getRuntimeCacheBoundsStatsForTest();
    assert.equal(typeof bounds.sizes.csrfTokenByOrigin, 'number');
    assert.equal(typeof bounds.sizes.latestCollectSeqByOrigin, 'number');
    assert.equal(bounds.limits.csrfTokenByOrigin, 32);
    assert.equal(bounds.limits.latestCollectSeqByOrigin, 32);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
