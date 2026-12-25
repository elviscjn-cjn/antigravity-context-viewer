const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const accountsMod = require('../lib/meter-accounts');
const collectorMod = require('../lib/meter-collector');

const {
  AUTO_SWITCH_QUOTA_TARGETS,
  AUTO_SWITCH_TARGET_ORDER,
  DEFAULT_AUTO_SWITCH_CONFIG,
  validateAutoSwitchQuotaTarget,
  normalizeAutoSwitchTargets,
  formatWebhookPoolLabel,
  createAccountsManager
} = accountsMod;

function makeTempDir(prefix = 'ag-w25-pro3-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMemoryCredStore(initialEmail = 'a@example.com') {
  const futureExp = new Date(Date.now() + 3600000).toISOString();
  let state = {
    email: initialEmail,
    accessToken: `acc-${initialEmail}`,
    refreshToken: `ref-${initialEmail}`,
    expiresAt: futureExp
  };
  return {
    getPaths: () => ({}),
    captureSnapshot: () => ({ ...state }),
    applyCredential: (next) => {
      state = { ...next };
      return { ok: true, stage: 'done' };
    },
    restoreSnapshot: (snap) => {
      if (snap) state = { ...snap };
      return { ok: true };
    },
    readActiveCredential: () => ({ ...state })
  };
}

function makePoolSnap(poolEntries, nowMs) {
  return {
    fetchedAtMs: nowMs,
    pools: poolEntries.map((entry) => ({
      poolKey: entry.poolKey,
      title: entry.title || entry.poolKey,
      remainingFraction: entry.rem5h,
      buckets: [
        ...(entry.rem5h !== undefined ? [{
          bucketId: `${entry.poolKey}-5h`,
          windowKey: '5h',
          windowShort: '5h',
          remainingFraction: entry.rem5h,
          ...(entry.resetAtIso5h ? { resetAtIso: entry.resetAtIso5h } : {}),
          ...(entry.resetTimeIso5h ? { resetTimeIso: entry.resetTimeIso5h } : {}),
          ...(entry.resetAtMs5h ? { resetAtMs: entry.resetAtMs5h } : {})
        }] : []),
        ...(entry.rem7d !== undefined ? [{
          bucketId: `${entry.poolKey}-7d`,
          windowKey: '7d',
          windowShort: '7d',
          remainingFraction: entry.rem7d,
          ...(entry.resetAtIso7d ? { resetAtIso: entry.resetAtIso7d } : {}),
          ...(entry.resetTimeIso7d ? { resetTimeIso: entry.resetTimeIso7d } : {}),
          ...(entry.resetAtMs7d ? { resetAtMs: entry.resetAtMs7d } : {})
        }] : [])
      ]
    }))
  };
}

function buildCloudCodeFetch(handler) {
  return async (url, init) => {
    const u = String(url);
    if (u.includes('loadCodeAssist')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ cloudaicompanionProject: 'proj-w25', paidTier: { id: 'g1-pro-tier' } })
      };
    }
    if (u.includes('fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ models: {} })
      };
    }
    if (u.includes('retrieveUserQuotaSummary')) {
      const payload = await handler(u, init);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(payload)
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };
}

function startLocalWebhookServer() {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let jsonBody = null;
      try { jsonBody = JSON.parse(rawBody); } catch { }
      received.push({ method: req.method, url: req.url, rawBody, jsonBody });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/hook`,
        received,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
  });
}

test('R25-05: AUTO_SWITCH_QUOTA_TARGETS 纳入 shared_gemini_helium 5h/7d 并保持默认配置兼容', () => {
  const targetKeys = AUTO_SWITCH_QUOTA_TARGETS.map((t) => t.targetKey);
  assert.deepEqual(targetKeys, [
    'shared_gemini_main:5h',
    'shared_gemini_main:7d',
    'shared_gemini_helium:5h',
    'shared_gemini_helium:7d',
    'shared_3p_pool:5h',
    'shared_3p_pool:7d'
  ]);
  assert.deepEqual(AUTO_SWITCH_TARGET_ORDER, targetKeys);

  assert.equal(DEFAULT_AUTO_SWITCH_CONFIG.poolKey, 'shared_gemini_main');
  assert.equal(DEFAULT_AUTO_SWITCH_CONFIG.windowKey, '5h');
  assert.deepEqual(DEFAULT_AUTO_SWITCH_CONFIG.targets, ['shared_gemini_main:5h']);

  const h5 = validateAutoSwitchQuotaTarget('shared_gemini_helium', '5h');
  assert.equal(h5.valid, true);
  assert.equal(h5.targetKey, 'shared_gemini_helium:5h');
  assert.equal(h5.dynamic, undefined);

  const h7 = validateAutoSwitchQuotaTarget('shared_gemini_helium', 'weekly');
  assert.equal(h7.valid, true);
  assert.equal(h7.targetKey, 'shared_gemini_helium:7d');
  assert.equal(h7.dynamic, undefined);

  const hPrimary = validateAutoSwitchQuotaTarget('shared_gemini_helium', 'primary');
  assert.equal(hPrimary.valid, false);

  const normalized = normalizeAutoSwitchTargets([
    'shared_3p_pool:5h',
    'shared_gemini_helium:7d',
    'shared_gemini_main:5h',
    'shared_gemini_helium:5h',
    'shared_gemini_helium:5h',
    'shared_gemini_carbon:7d'
  ]);
  assert.deepEqual(normalized, [
    'shared_gemini_main:5h',
    'shared_gemini_helium:5h',
    'shared_gemini_helium:7d',
    'shared_3p_pool:5h',
    'shared_gemini_carbon:7d'
  ]);
});

test('R25-05: formatWebhookPoolLabel 映射 Gemini Helium 与 Gemini Carbon 并贯通自动切号 Webhook', async (t) => {
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_main', windowKey: '5h' }), 'Gemini 5H');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_main', windowKey: '7d' }), 'Gemini 7D');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_helium', windowKey: '5h' }), 'Gemini Helium 5H');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_helium', windowKey: 'weekly' }), 'Gemini Helium 7D');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_carbon', windowKey: '5h' }), 'Gemini Carbon 5H');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_gemini_carbon', windowKey: '7d' }), 'Gemini Carbon 7D');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_3p_pool', windowKey: '5h' }), 'Claude / GPT 5H');
  assert.equal(formatWebhookPoolLabel({ poolKey: 'shared_3p_pool', windowKey: '7d' }), 'Claude / GPT 7D');

  const tmpDir = makeTempDir('ag-w25-pro3-wh-');
  const srv = await startLocalWebhookServer();
  t.after(async () => {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const nowMs = Date.now();
  const futureExp = new Date(nowMs + 3600000).toISOString();
  assert.equal(collectorMod.savePluginSettings({
    webhookNotification: {
      enabled: true,
      provider: 'generic',
      url: srv.url,
      events: {
        quotaLow: true,
        switchSucceeded: true,
        switchFailed: true
      }
    }
  }, tmpDir).ok, true);

  const mgr = createAccountsManager({
    stateDir: tmpDir,
    agDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: 'b@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  const seed = mgr.loadStore();
  seed.activeAccountEmail = 'a@example.com';
  seed.accounts['b@example.com'].quotaSnapshot = makePoolSnap([
    { poolKey: 'shared_gemini_helium', rem5h: 0.9, rem7d: 0.85, resetAtIso5h: new Date(nowMs + 3600000).toISOString(), resetAtIso7d: new Date(nowMs + 86400000).toISOString() },
    { poolKey: 'shared_gemini_carbon', rem5h: 0.9, rem7d: 0.88, resetAtIso5h: new Date(nowMs + 3600000).toISOString(), resetAtIso7d: new Date(nowMs + 86400000).toISOString() }
  ], nowMs);
  seed.accounts['b@example.com'].lastQuotaUpdatedAtMs = nowMs;
  mgr.saveStore(seed);

  const cfgHelium = mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_helium:5h'],
    thresholdPct: 15,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });
  assert.equal(cfgHelium.ok, true);
  assert.deepEqual(cfgHelium.autoSwitch.targets, ['shared_gemini_helium:5h']);

  const resHelium = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_helium', rem5h: 0.05, resetAtIso5h: new Date(nowMs + 3600000).toISOString() }
    ], nowMs),
    syncState: 'fresh',
    skipCandidateRefresh: true,
    nowMs,
    _awaitWebhookForTest: true,
    _webhookCooldownMs: 0,
    switchFn: async (target) => ({ ok: true, email: target })
  });
  assert.equal(resHelium.ok, true);
  assert.equal(resHelium.action, 'switched');
  assert.equal(resHelium.toEmail, 'b@example.com');

  const heliumLow = srv.received.find((r) => r.jsonBody?.event === 'quota_low');
  const heliumSw = srv.received.find((r) => r.jsonBody?.event === 'switch_succeeded');
  assert.equal(heliumLow?.jsonBody?.poolLabel, 'Gemini Helium 5H');
  assert.equal(heliumSw?.jsonBody?.poolLabel, 'Gemini Helium 5H');

  const stReset = mgr.loadStore();
  stReset.activeAccountEmail = 'a@example.com';
  stReset.autoSwitchStatus.lastSwitchAtMs = 0;
  mgr.saveStore(stReset);

  mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_carbon:7d'],
    thresholdPct: 15,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const resCarbon = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_carbon', rem7d: 0.04, resetAtIso7d: new Date(nowMs + 86400000).toISOString() }
    ], nowMs + 20000),
    syncState: 'fresh',
    skipCandidateRefresh: true,
    nowMs: nowMs + 20000,
    _awaitWebhookForTest: true,
    _webhookCooldownMs: 0,
    switchFn: async (target) => ({ ok: true, email: target })
  });
  assert.equal(resCarbon.ok, true);
  assert.equal(resCarbon.action, 'switched');
  const carbonSw = srv.received.filter((r) => r.jsonBody?.event === 'switch_succeeded')[1];
  assert.equal(carbonSw?.jsonBody?.poolLabel, 'Gemini Carbon 7D');
});

test('R25-06 (b): 异步刷新候选期间用户手动切换账号后立即安全中止，严禁二次切走新账号', async (t) => {
  const tmpDir = makeTempDir('ag-w25-pro3-race-manual-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let clockMs = Date.now();
  const futureExp = new Date(clockMs + 3600000).toISOString();
  let hostEmail = 'a@example.com';
  const refreshedTokens = new Set();
  let didManualSwitch = false;
  let manualSwitchResult = null;
  let switchExecutorCalls = 0;

  let mgr;
  mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    nowMs: () => clockMs,
    getHostUserStatus: async () => ({ email: hostEmail }),
    restartLanguageServers: async () => ({ ok: true }),
    fetch: buildCloudCodeFetch(async (_u, init) => {
      const auth = String(init?.headers?.Authorization || '');
      if (auth) refreshedTokens.add(auth);
      if (!didManualSwitch) {
        didManualSwitch = true;
        clockMs += 2500;
        hostEmail = 'c@example.com';
        manualSwitchResult = await mgr.switchActiveAccount('c@example.com', {
          skipTokenRefresh: true,
          nowMs: clockMs
        });
      }
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.95,
            resetTime: new Date(clockMs + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'c@example.com', accessToken: 'tc', refreshToken: 'rc', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'd@example.com', accessToken: 'td', refreshToken: 'rd', expiresAt: futureExp });

  const s0 = mgr.loadStore();
  s0.activeAccountEmail = 'a@example.com';
  s0.accounts['a@example.com'].quotaSnapshot = makePoolSnap([
    { poolKey: 'shared_gemini_main', rem5h: 0.05, resetAtIso5h: new Date(clockMs + 3600000).toISOString() }
  ], clockMs);
  s0.accounts['a@example.com'].lastQuotaUpdatedAtMs = clockMs;
  mgr.saveStore(s0);

  mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com', 'd@example.com']
  });

  const evalRes = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.05, resetAtIso5h: new Date(clockMs + 3600000).toISOString() }
    ], clockMs),
    syncState: 'fresh',
    switchFn: async (target) => {
      switchExecutorCalls += 1;
      return { ok: true, email: target };
    }
  });

  assert.equal(manualSwitchResult?.ok, true);
  assert.equal(refreshedTokens.has('Bearer tb'), true);
  assert.equal(refreshedTokens.has('Bearer td'), false);
  assert.equal(switchExecutorCalls, 0);
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.action, 'aborted_active_changed');
  assert.equal(evalRes.reason, 'active_account_changed_during_eval');
  assert.equal(evalRes.state, 'watching');
  assert.equal(evalRes.activeAccountEmail, 'c@example.com');
  assert.equal(mgr.loadStore().activeAccountEmail, 'c@example.com');
});

test('R25-06 (b): 异步刷新期间外部改盘切号同样安全中止且绝不触发二次切号', async (t) => {
  const tmpDir = makeTempDir('ag-w25-pro3-race-ext-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let clockMs = Date.now();
  const futureExp = new Date(clockMs + 3600000).toISOString();
  let switchExecutorCalls = 0;

  let mgr;
  mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    getNowMs: () => clockMs,
    fetch: buildCloudCodeFetch(async () => {
      clockMs += 1800;
      const diskPath = mgr.getPaths().storePath;
      const raw = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      raw.activeAccountEmail = 'c@example.com';
      fs.writeFileSync(diskPath, JSON.stringify(raw, null, 2), 'utf8');
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.92,
            resetTime: new Date(clockMs + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'c@example.com', accessToken: 'tc', refreshToken: 'rc', expiresAt: futureExp });
  const s0 = mgr.loadStore();
  s0.activeAccountEmail = 'a@example.com';
  mgr.saveStore(s0);

  mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const res = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.04, resetAtIso5h: new Date(clockMs + 3600000).toISOString() }
    ], clockMs),
    syncState: 'fresh',
    switchFn: async () => {
      switchExecutorCalls += 1;
      return { ok: true, email: 'b@example.com' };
    }
  });

  assert.equal(switchExecutorCalls, 0);
  assert.equal(res.action, 'aborted_active_changed');
  assert.equal(res.reason, 'active_account_changed_during_eval');
  assert.equal(mgr.loadStore().activeAccountEmail, 'c@example.com');
});

test('R25-06 (a+c): 异步刷新等待期间主账号跨过 resetAtIso 重置回满额（含动态时钟与固定基准耗时）立即取消切号回到 watching', async (t) => {
  const tmpDir1 = makeTempDir('ag-w25-pro3-reset-dyn-');
  const tmpDir2 = makeTempDir('ag-w25-pro3-reset-fixed-');
  t.after(() => {
    fs.rmSync(tmpDir1, { recursive: true, force: true });
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  });

  let clockMs = Date.now();
  const futureExp = new Date(clockMs + 3600000).toISOString();
  let swCalls1 = 0;

  const mgr1 = createAccountsManager({
    stateDir: tmpDir1,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    nowMs: () => clockMs,
    fetch: buildCloudCodeFetch(async () => {
      clockMs += 5000;
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.94,
            resetTime: new Date(clockMs + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgr1.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr1.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  const s1 = mgr1.loadStore();
  s1.activeAccountEmail = 'a@example.com';
  mgr1.saveStore(s1);
  mgr1.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const resetIso1 = new Date(clockMs + 2000).toISOString();
  const res1 = await mgr1.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.04, resetAtIso5h: resetIso1 }
    ], clockMs),
    syncState: 'fresh',
    switchFn: async () => {
      swCalls1 += 1;
      return { ok: true, email: 'b@example.com' };
    }
  });

  assert.equal(swCalls1, 0);
  assert.equal(res1.ok, true);
  assert.equal(res1.action, 'ok_above_threshold');
  assert.equal(res1.state, 'watching');
  assert.equal(res1.reason, 'active_window_reset_during_eval');
  assert.equal(res1.remainingPct, 100);
  assert.equal(mgr1.loadStore().autoSwitchStatus.state, 'watching');

  const fixedBaseMs = Date.now();
  let swCalls2 = 0;
  const mgr2 = createAccountsManager({
    stateDir: tmpDir2,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    fetch: buildCloudCodeFetch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 65));
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.94,
            resetTime: new Date(fixedBaseMs + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgr2.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr2.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  const s2 = mgr2.loadStore();
  s2.activeAccountEmail = 'a@example.com';
  mgr2.saveStore(s2);
  mgr2.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const res2 = await mgr2.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.04, resetAtIso5h: new Date(fixedBaseMs + 25).toISOString() }
    ], fixedBaseMs),
    syncState: 'fresh',
    nowMs: fixedBaseMs,
    switchFn: async () => {
      swCalls2 += 1;
      return { ok: true, email: 'b@example.com' };
    }
  });

  assert.equal(swCalls2, 0);
  assert.equal(res2.ok, true);
  assert.equal(res2.action, 'ok_above_threshold');
  assert.equal(res2.state, 'watching');
  assert.equal(res2.reason, 'active_window_reset_during_eval');
});

test('R25-06 (c): 刷新期间关闭开关中止切号，且未中止时严格使用 latestCfg 与推进后时间戳评估候选并选号', async (t) => {
  const tmpDirDisable = makeTempDir('ag-w25-pro3-disable-');
  const tmpDirLatest = makeTempDir('ag-w25-pro3-latestcfg-');
  t.after(() => {
    fs.rmSync(tmpDirDisable, { recursive: true, force: true });
    fs.rmSync(tmpDirLatest, { recursive: true, force: true });
  });

  let clockDisable = Date.now();
  const futureExp = new Date(clockDisable + 3600000).toISOString();
  let swDisableCalls = 0;

  let mgrDisable;
  mgrDisable = createAccountsManager({
    stateDir: tmpDirDisable,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    nowMs: () => clockDisable,
    fetch: buildCloudCodeFetch(async () => {
      clockDisable += 2000;
      mgrDisable.updateAutoSwitchConfig({ enabled: false });
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.95,
            resetTime: new Date(clockDisable + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgrDisable.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgrDisable.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  const sd = mgrDisable.loadStore();
  sd.activeAccountEmail = 'a@example.com';
  mgrDisable.saveStore(sd);
  mgrDisable.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const disableRes = await mgrDisable.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.05, resetAtIso5h: new Date(clockDisable + 3600000).toISOString() }
    ], clockDisable),
    syncState: 'fresh',
    switchFn: async () => {
      swDisableCalls += 1;
      return { ok: true, email: 'b@example.com' };
    }
  });
  assert.equal(swDisableCalls, 0);
  assert.equal(disableRes.ok, true);
  assert.equal(disableRes.action, 'noop');
  assert.equal(disableRes.state, 'disabled');
  assert.equal(disableRes.reason, 'auto_switch_disabled');

  const baseClockLatest = Date.now();
  let clockLatest = baseClockLatest;
  let switchedTarget = null;
  let capturedSwitchNowMs = null;

  let mgrLatest;
  mgrLatest = createAccountsManager({
    stateDir: tmpDirLatest,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    fetch: buildCloudCodeFetch(async () => {
      clockLatest += 4000;
      mgrLatest.updateAutoSwitchConfig({ strategy: 'candidate_order' });
      return {
        groups: [{
          displayName: 'Gemini Models',
          buckets: [{
            bucketId: 'gemini-5h',
            window: '5h',
            remainingFraction: 0.99,
            resetTime: new Date(clockLatest + 4 * 3600000).toISOString()
          }]
        }]
      };
    })
  });

  mgrLatest.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgrLatest.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  mgrLatest.addAccountWithCredential({ email: 'c@example.com', accessToken: 'tc', refreshToken: 'rc', expiresAt: futureExp });

  const sl = mgrLatest.loadStore();
  sl.activeAccountEmail = 'a@example.com';
  sl.accounts['b@example.com'].quotaSnapshot = makePoolSnap([
    { poolKey: 'shared_gemini_main', rem5h: 0.50, resetAtIso5h: new Date(clockLatest + 3600000).toISOString() }
  ], clockLatest);
  sl.accounts['b@example.com'].lastQuotaUpdatedAtMs = clockLatest;
  mgrLatest.saveStore(sl);

  mgrLatest.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    strategy: 'highest_quota',
    candidates: ['b@example.com', 'c@example.com']
  });

  const latestRes = await mgrLatest.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_main', rem5h: 0.04, resetAtIso5h: new Date(clockLatest + 3600000).toISOString() }
    ], clockLatest),
    syncState: 'fresh',
    getNowMs: () => clockLatest,
    switchFn: async (target, opts) => {
      switchedTarget = target;
      capturedSwitchNowMs = opts.nowMs;
      return { ok: true, email: target };
    }
  });

  assert.equal(latestRes.ok, true);
  assert.equal(latestRes.action, 'switched');
  assert.equal(switchedTarget, 'b@example.com');
  assert.equal(capturedSwitchNowMs, baseClockLatest + 4000);
  assert.equal(mgrLatest.loadStore().autoSwitchStatus.lastSwitchAtMs, baseClockLatest + 4000);
});

test('R25-06 (a+c): 刷新期间推进后时间戳使候选过期重置满额、且双目标仅一池重置时另一池仍准确触发切号', async (t) => {
  const tmpDir = makeTempDir('ag-w25-pro3-dual-reset-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let clockMs = Date.now();
  const futureExp = new Date(clockMs + 3600000).toISOString();
  let chosenEmail = null;
  let capturedSwitchCtx = null;

  const mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async () => ({ allowed: true }),
    nowMs: () => clockMs,
    fetch: buildCloudCodeFetch(async () => {
      clockMs += 4000;
      return {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [{
              bucketId: 'gemini-5h',
              window: '5h',
              remainingFraction: 0.02,
              resetTime: new Date(clockMs + 4 * 3600000).toISOString()
            }]
          },
          {
            displayName: 'Claude / GPT',
            buckets: [{
              bucketId: '3p-5h',
              window: '5h',
              remainingFraction: 0.02,
              resetTime: new Date(clockMs + 4 * 3600000).toISOString()
            }]
          }
        ]
      };
    })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'c@example.com', accessToken: 'tc', refreshToken: 'rc', expiresAt: futureExp });

  const s0 = mgr.loadStore();
  s0.activeAccountEmail = 'a@example.com';
  s0.accounts['b@example.com'].quotaSnapshot = makePoolSnap([
    { poolKey: 'shared_gemini_helium', rem5h: 0.02, resetAtIso5h: new Date(clockMs + 2000).toISOString() },
    { poolKey: 'shared_3p_pool', rem5h: 0.85, resetAtIso5h: new Date(clockMs + 3600000).toISOString() }
  ], clockMs);
  s0.accounts['b@example.com'].lastQuotaUpdatedAtMs = clockMs;
  mgr.saveStore(s0);

  mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_helium:5h', 'shared_3p_pool:5h'],
    thresholdPct: 10,
    debounceSec: 0,
    cooldownSec: 10,
    strategy: 'highest_quota',
    candidates: ['b@example.com', 'c@example.com']
  });

  const res = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makePoolSnap([
      { poolKey: 'shared_gemini_helium', rem5h: 0.03, resetAtIso5h: new Date(clockMs + 2000).toISOString() },
      { poolKey: 'shared_3p_pool', rem5h: 0.06, resetAtIso5h: new Date(clockMs + 3600000).toISOString() }
    ], clockMs),
    syncState: 'fresh',
    switchFn: async (target, opts) => {
      chosenEmail = target;
      capturedSwitchCtx = opts.switchContext;
      return { ok: true, email: target };
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.action, 'switched');
  assert.equal(chosenEmail, 'b@example.com');
  assert.deepEqual(res.triggeredTargets, ['shared_3p_pool:5h']);
  assert.equal(capturedSwitchCtx.poolKey, 'shared_3p_pool');
});
