'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

const accountsMod = require('../lib/meter-accounts');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitForCondition(predicate, label = 'condition', maxTicks = 500) {
  for (let i = 0; i < maxTicks; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function makeMockCredStore() {
  const mem = new Map();
  return {
    get: (k) => mem.get(k) || null,
    set: (k, v) => { mem.set(k, v); return true; },
    delete: (k) => mem.delete(k)
  };
}

function makeMockQuotaSnapshot(g5h, gWk, p5h, pWk) {
  const now = Date.now();
  return {
    pools: [
      {
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', remainingFraction: g5h / 100, resetTime: new Date(now + 3600000).toISOString() },
          { windowKey: 'weekly', remainingFraction: gWk / 100, resetTime: new Date(now + 86400000).toISOString() }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        buckets: [
          { windowKey: '5h', remainingFraction: p5h / 100, resetTime: new Date(now + 3600000).toISOString() },
          { windowKey: 'weekly', remainingFraction: pWk / 100, resetTime: new Date(now + 86400000).toISOString() }
        ]
      }
    ]
  };
}

function loadHostSettingsContext({ windowObj = {}, onSetTimeout = null } = {}) {
  const hostSettingsSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'),
    'utf8'
  );
  const trackedSetTimeout = (fn, delay, ...args) => {
    if (typeof onSetTimeout === 'function') onSetTimeout(delay);
    return setTimeout(fn, delay, ...args);
  };
  const ctx = {
    console,
    setTimeout: trackedSetTimeout,
    clearTimeout,
    Date,
    Math,
    RegExp,
    Object,
    Array,
    Map,
    Set,
    WeakSet,
    Symbol,
    Promise,
    Number,
    String,
    Boolean,
    window: windowObj,
    document: undefined
  };
  vm.createContext(ctx);
  vm.runInContext(hostSettingsSrc, ctx, { filename: 'host-settings.js' });
  return ctx;
}

test('runBoundedWorkerPool caps concurrency and preserves deterministic output order', async () => {
  assert.equal(accountsMod.DEFAULT_ACCOUNT_REFRESH_CONCURRENCY, 4);
  const items = Array.from({ length: 8 }, (_, i) => i);
  const gates = items.map(() => createDeferred());
  const started = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const poolPromise = accountsMod.runBoundedWorkerPool(items, async (_val, idx) => {
    started.push(idx);
    inFlight += 1;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    await gates[idx].promise;
    inFlight -= 1;
    return `item-${idx}`;
  });

  await waitForCondition(() => started.length === 4, 'initial 4 workers started');
  assert.equal(inFlight, 4, 'default worker pool concurrency must cap at 4');
  assert.equal(maxInFlight, 4, 'default worker pool concurrency must be 4');

  // Complete out of order: finish item 3 and item 1 first, then drain remaining.
  gates[3].resolve();
  gates[1].resolve();
  await waitForCondition(() => started.length === 6, 'next 2 items dispatched after 2 complete');
  assert.equal(maxInFlight, 4, 'in-flight workers must never exceed 4');

  for (const idx of [5, 0, 4, 2, 7, 6]) {
    gates[idx].resolve();
  }
  const out = await poolPromise;

  assert.equal(inFlight, 0);
  assert.equal(maxInFlight, 4, 'default worker pool concurrency must be 4');
  assert.deepEqual(out, items.map((i) => `item-${i}`), 'results must preserve input order');

  // Custom concurrency = 2
  const customGates = items.map(() => createDeferred());
  const customStarted = [];
  let customInFlight = 0;
  let customMaxInFlight = 0;
  const customPromise = accountsMod.runBoundedWorkerPool(items, async (_val, idx) => {
    customStarted.push(idx);
    customInFlight += 1;
    if (customInFlight > customMaxInFlight) customMaxInFlight = customInFlight;
    await customGates[idx].promise;
    customInFlight -= 1;
    return idx * 2;
  }, { concurrency: 2 });

  await waitForCondition(() => customStarted.length === 2, 'initial 2 custom workers started');
  assert.equal(customInFlight, 2);
  assert.equal(customMaxInFlight, 2, 'custom concurrency option must be respected');

  for (let i = 0; i < customGates.length; i++) {
    customGates[i].resolve();
  }
  const customOut = await customPromise;
  assert.equal(customMaxInFlight, 2, 'custom concurrency option must never exceed 2');
  assert.deepEqual(customOut, items.map((i) => i * 2));
});

test('dispatchAccountsAction batch refresh_quota uses bounded worker pool and preserves st.accounts order and firstError', async () => {
  const accounts = [
    { email: 'acct0@example.com', isActive: true, hasRefreshToken: true, suspended: false },
    { email: 'suspended@example.com', isActive: false, hasRefreshToken: true, suspended: true },
    { email: 'missing@example.com', isActive: false, hasRefreshToken: false, hasAccessToken: false, suspended: false },
    { email: 'acct1-fail-slow@example.com', isActive: false, hasRefreshToken: true, suspended: false },
    { email: 'acct2-ok@example.com', isActive: false, hasRefreshToken: true, suspended: false },
    { email: 'acct3-fail-fast@example.com', isActive: false, hasRefreshToken: true, suspended: false },
    { email: 'acct4-ok@example.com', isActive: false, hasRefreshToken: true, suspended: false },
    { email: 'acct5-ok@example.com', isActive: false, hasRefreshToken: true, suspended: false }
  ];

  const gatesByEmail = new Map();
  for (const acc of accounts) {
    gatesByEmail.set(acc.email, createDeferred());
  }

  let inFlight = 0;
  let maxInFlight = 0;
  const startedEmails = [];
  const mockMgr = {
    getOverviewState: () => ({ accounts }),
    refreshAccountQuota: async (email) => {
      startedEmails.push(email);
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await gatesByEmail.get(email).promise;
      inFlight -= 1;
      if (email === 'acct1-fail-slow@example.com') {
        return { ok: false, error: 'FIRST_ORDER_ERROR' };
      }
      if (email === 'acct3-fail-fast@example.com') {
        return { ok: false, error: 'LATER_FAST_ERROR' };
      }
      return { ok: true, status: 'updated' };
    }
  };

  const actionPromise = accountsMod.dispatchAccountsAction(mockMgr, { action: 'refresh_quota', force: true });

  // First 4 eligible accounts start concurrently.
  await waitForCondition(() => startedEmails.length === 4, 'first 4 eligible accounts started');
  assert.equal(inFlight, 4);
  assert.equal(maxInFlight, 4);

  // Resolve acct3-fail-fast BEFORE acct1-fail-slow to deterministically verify firstError follows st.accounts order.
  gatesByEmail.get('acct3-fail-fast@example.com').resolve();
  gatesByEmail.get('acct2-ok@example.com').resolve();
  await waitForCondition(() => startedEmails.length === 6, 'remaining 2 eligible accounts dispatched');
  assert.equal(maxInFlight, 4, 'batch refresh_quota must never exceed 4 concurrent workers');

  gatesByEmail.get('acct4-ok@example.com').resolve();
  gatesByEmail.get('acct5-ok@example.com').resolve();
  gatesByEmail.get('acct0@example.com').resolve();
  gatesByEmail.get('acct1-fail-slow@example.com').resolve();

  const res = await actionPromise;

  assert.equal(maxInFlight, 4, 'batch refresh_quota must execute up to 4 concurrent workers (fails if sequential)');
  assert.equal(res.ok, false);
  assert.equal(res.partialOk, true);
  assert.equal(res.successCount, 4);
  assert.equal(res.failCount, 2);
  assert.equal(res.skippedSuspended, 1);
  assert.equal(res.skippedMissingCred, 1);
  assert.match(res.error, /FIRST_ORDER_ERROR/, 'firstError must match the first failing account in st.accounts order');
  assert.deepEqual(
    res.results.map((r) => r.email),
    [
      'acct0@example.com',
      'missing@example.com',
      'acct1-fail-slow@example.com',
      'acct2-ok@example.com',
      'acct3-fail-fast@example.com',
      'acct4-ok@example.com',
      'acct5-ok@example.com'
    ],
    'results must match exact st.accounts order excluding suspended accounts'
  );
  assert.equal(res.results[1].skipped, true);
  assert.equal(res.results[1].reason, 'missing_refresh_token');
});

test('20-account batch refresh avoids head-of-line blocking under bounded concurrency and persists 20/20 accounts', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pool-bench-'));
  const stateDir = path.join(tmpRoot, 'state');
  const agDir = path.join(tmpRoot, 'ag');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });

  const nowMs = Date.now();
  const futureExpIso = new Date(nowMs + 3600 * 1000).toISOString();
  const accountCount = 20;
  const slowEmail = 'user00@example.com';
  const accountsObj = {};
  for (let i = 0; i < accountCount; i++) {
    const email = `user${String(i).padStart(2, '0')}@example.com`;
    accountsObj[email] = {
      email,
      accountScopeKey: accountsMod.buildAccountScopeKey(email),
      name: `User ${i}`,
      projectId: `proj-${i}`,
      tierId: 'g1-pro-tier',
      tierName: 'Google AI Pro',
      credential: {
        accessToken: `access-token-${email}`,
        refreshToken: `refresh-token-${email}`,
        expiresAt: futureExpIso
      }
    };
  }

  const storePath = path.join(stateDir, 'accounts_v1.json');
  fs.writeFileSync(storePath, JSON.stringify({
    version: 1,
    activeAccountEmail: null,
    accounts: accountsObj,
    autoSwitch: {},
    keepalive: {}
  }, null, 2), 'utf8');

  // Direct Cloud Code query enabled so standby accounts hit mocked fetch directly.
  fs.writeFileSync(path.join(stateDir, 'plugin_settings.json'), JSON.stringify({
    directBackupAccountQuotaQueryEnabled: true
  }, null, 2), 'utf8');

  const slowGate = createDeferred();
  const initialNormalGates = [];
  let activeLoadCalls = 0;
  let maxConcurrentLoadCalls = 0;
  let slowReleased = false;
  let completedNormalBeforeSlow = 0;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const auth = String(init.headers?.Authorization || init.headers?.authorization || '');
    const email = auth.replace(/^Bearer access-token-/, '');
    const isSlow = email === slowEmail;

    if (u.includes(':loadCodeAssist')) {
      activeLoadCalls += 1;
      if (activeLoadCalls > maxConcurrentLoadCalls) maxConcurrentLoadCalls = activeLoadCalls;
      if (isSlow) {
        await slowGate.promise;
      } else if (initialNormalGates.length < 3) {
        const g = createDeferred();
        initialNormalGates.push(g);
        await g.promise;
      } else {
        await new Promise((resolve) => setImmediate(resolve));
      }
      activeLoadCalls -= 1;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          cloudaicompanionProject: `proj-${email}`,
          paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }
        })
      };
    }
    if (u.includes(':fetchAvailableModels')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          models: {
            'gemini-4-neon-high': { displayName: 'Gemini Neon', model: 'gemini-4-neon-high', quotaInfo: { remainingFraction: 0.85 } }
          }
        })
      };
    }
    if (u.includes(':retrieveUserQuotaSummary')) {
      if (!isSlow && !slowReleased) {
        completedNormalBeforeSlow += 1;
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          groups: [
            {
              groupId: 'gemini-main',
              displayName: 'Gemini',
              buckets: [
                { bucketId: '5h', window: '5h', remainingFraction: 0.85, resetTime: new Date(nowMs + 4 * 3600 * 1000).toISOString() }
              ]
            }
          ]
        })
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  try {
    const mgr = accountsMod.createAccountsManager({
      agDir,
      stateDir,
      credentialStore: makeMockCredStore(),
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret',
      fetch: mockFetch
    });

    const actionPromise = accountsMod.dispatchAccountsAction(mgr, {
      action: 'refresh_quota',
      force: true,
      directBackupAccountQuotaQueryEnabled: true
    });

    // Wait until 4 concurrent loadCodeAssist calls are simultaneously in flight (1 slow + 3 normal).
    await waitForCondition(() => activeLoadCalls === 4 && initialNormalGates.length === 3, '4 concurrent workers in flight');
    assert.equal(maxConcurrentLoadCalls, 4, 'must saturate default concurrency bound of 4');

    // Release the 3 initial normal accounts while slowEmail remains blocked; the 3 free workers must drain all 19 normal accounts.
    for (const g of initialNormalGates) g.resolve();
    await waitForCondition(() => completedNormalBeforeSlow === accountCount - 1, 'all 19 normal accounts complete while slow account is blocked');
    assert.equal(completedNormalBeforeSlow, accountCount - 1, 'all 19 normal accounts must complete without head-of-line blocking from slow account');
    assert.equal(maxConcurrentLoadCalls, 4, 'worker pool must never exceed 4 concurrent calls');

    // Now release the slow account and verify full completion + persistence.
    slowReleased = true;
    slowGate.resolve();
    const res = await actionPromise;

    assert.equal(res.ok, true, `20-account batch refresh must succeed: ${res.error || ''}`);
    assert.equal(res.successCount, accountCount);
    assert.equal(res.failCount, 0);
    assert.equal(res.results.length, accountCount);
    assert.equal(maxConcurrentLoadCalls, 4, 'must run 4 concurrent workers');

    // Verify 20/20 accounts persisted cleanly to accounts_v1.json with zero lost updates.
    const persisted = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    let persistedCount = 0;
    for (let i = 0; i < accountCount; i++) {
      const email = `user${String(i).padStart(2, '0')}@example.com`;
      const rec = persisted.accounts[email];
      assert.ok(rec && rec.quotaSnapshot && rec.lastQuotaUpdatedAtMs >= nowMs, `account ${email} must be persisted`);
      persistedCount += 1;
    }
    assert.equal(persistedCount, accountCount);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('hydrateMissingAvatars fetches remote avatars concurrently up to worker limit and respects maxCount', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-avatar-pool-'));
  const stateDir = path.join(tmpRoot, 'state');
  const agDir = path.join(tmpRoot, 'ag');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });

  // 1x1 transparent PNG
  const pngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );

  let activeReqs = 0;
  let maxActiveReqs = 0;
  let totalReqs = 0;
  const firstWaveResponses = [];

  const sendPng = (res) => {
    activeReqs -= 1;
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': pngBuf.length });
    res.end(pngBuf);
  };

  const imgServer = http.createServer((_req, res) => {
    activeReqs += 1;
    totalReqs += 1;
    if (activeReqs > maxActiveReqs) maxActiveReqs = activeReqs;
    // Hold the first 4 requests until all 4 arrive concurrently, then flush immediately.
    if (totalReqs <= 4) {
      firstWaveResponses.push(res);
      if (firstWaveResponses.length === 4) {
        while (firstWaveResponses.length) sendPng(firstWaveResponses.shift());
      }
      return;
    }
    sendPng(res);
  });
  await new Promise((resolve) => imgServer.listen(0, '127.0.0.1', resolve));
  const imgPort = imgServer.address().port;

  try {
    const mgr = accountsMod.createAccountsManager({
      stateDir,
      appDataDir: agDir,
      hostEnv: 'prod'
    });
    const storePath = mgr.getPaths().storePath;
    const accountsObj = {};
    for (let i = 0; i < 8; i++) {
      const email = `avatar${i}@example.com`;
      accountsObj[email] = {
        email,
        name: `Avatar ${i}`,
        profilePictureUrl: `http://127.0.0.1:${imgPort}/photo-${i}.png`
      };
    }
    fs.writeFileSync(storePath, JSON.stringify({
      version: 2,
      accounts: accountsObj,
      autoSwitch: {},
      keepalive: {}
    }, null, 2), 'utf8');

    const hydrated = await mgr.hydrateMissingAvatars({ force: true, limit: 6, allowRemoteFetch: true });
    assert.equal(hydrated.ok, true);
    assert.equal(hydrated.tried, 6, 'must respect maxCount limit=6');
    assert.equal(hydrated.updated, 6, 'all 6 remote avatars must persist without lost store writes');
    assert.equal(totalReqs, 6);
    assert.equal(maxActiveReqs, 4, 'must fetch remote avatars concurrently up to default worker limit 4');

    const persisted = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    const dataUriCount = Object.values(persisted.accounts)
      .filter((a) => typeof a.profilePictureUrl === 'string' && a.profilePictureUrl.startsWith('data:image/png;base64,'))
      .length;
    assert.equal(dataUriCount, 6);
  } finally {
    imgServer.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('renderer refreshAllAccounts runs bounded concurrent workers without throttle timers, updates live progress, and cancels cleanly', async () => {
  const scheduledDelays = [];
  const ctx = loadHostSettingsContext({
    onSetTimeout: (delay) => scheduledDelays.push(delay)
  });

  const accountsFixture = [];
  for (let i = 0; i < 8; i++) {
    accountsFixture.push({
      email: `acct${i}@example.com`,
      isActive: i === 0,
      hasRefreshToken: i !== 7,
      suspended: false,
      quotaSnapshot: makeMockQuotaSnapshot(50, 50, 50, 50)
    });
  }

  const gatesByEmail = new Map(accountsFixture.map((a) => [a.email, createDeferred()]));
  let inFlight = 0;
  let maxInFlight = 0;
  const startedEmails = [];
  const observedDoneCounts = [];
  let ctrl = null;
  ctrl = ctx.createHostSettingsController({
    getAccountsPageSnapshot: () => ({
      lang: 'en',
      hideEmail: false,
      busy: false,
      accounts: accountsFixture
    }),
    refreshSingleAccountForAll: async (acc) => {
      startedEmails.push(acc.email);
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      if (ctrl) {
        const st = ctrl.getRefreshAllStateForTest();
        if (st.running) observedDoneCounts.push(st.done);
      }
      await gatesByEmail.get(acc.email).promise;
      inFlight -= 1;
      if (acc.email === 'acct3@example.com') {
        return { ok: false, error: 'HTTP 429' };
      }
      return { ok: true };
    }
  });

  const refreshPromise = ctrl.refreshAllAccounts();
  await waitForCondition(() => startedEmails.length === 4, 'first 4 renderer workers started');
  assert.equal(inFlight, 4);
  assert.equal(maxInFlight, 4, 'refreshAllAccounts must run up to 4 concurrent workers (fails if reverted to sequential)');

  // Complete first account -> next queued account must dispatch immediately with zero throttle timers.
  gatesByEmail.get('acct0@example.com').resolve();
  await waitForCondition(() => startedEmails.length === 5, '5th account dispatched immediately without throttle');
  assert.equal(scheduledDelays.filter((d) => Number(d) >= 100 && Number(d) <= 1000).length, 0, 'refreshAllAccounts must not schedule inter-account throttle timers');

  // Complete remaining accounts out of order (acct3 fails, acct7 lacks refresh token).
  for (const email of ['acct3@example.com', 'acct2@example.com', 'acct4@example.com', 'acct5@example.com', 'acct6@example.com', 'acct1@example.com']) {
    gatesByEmail.get(email).resolve();
  }
  const res = await refreshPromise;

  assert.equal(inFlight, 0);
  assert.equal(maxInFlight, 4, 'refreshAllAccounts must cap concurrency at 4');
  assert.ok(observedDoneCounts.some((d) => d > 0 && d < 8), 'live done/total progress must advance while workers are running');
  assert.equal(res.total, 8);
  assert.equal(res.done, 8);
  assert.equal(res.okCount, 6);
  assert.equal(res.failCount, 2);
  assert.equal(res.partialOk, true);
  assert.deepEqual(
    res.errors.map((e) => e.email),
    ['acct3@example.com', 'acct7@example.com'],
    'errors must preserve deterministic account order'
  );

  // Cancellation test: 10 accounts, 4 workers; cancel deterministically once 4 have started.
  const cancelAccounts = Array.from({ length: 10 }, (_, i) => ({
    email: `cancel${i}@example.com`,
    isActive: i === 0,
    hasRefreshToken: true,
    suspended: false
  }));
  const cancelGates = new Map(cancelAccounts.map((a) => [a.email, createDeferred()]));
  let startedCount = 0;
  let cancelMaxInFlight = 0;
  let cancelInFlight = 0;
  const ctrlCancel = ctx.createHostSettingsController({
    getAccountsPageSnapshot: () => ({
      lang: 'en',
      accounts: cancelAccounts
    }),
    refreshSingleAccountForAll: async (acc) => {
      startedCount += 1;
      cancelInFlight += 1;
      if (cancelInFlight > cancelMaxInFlight) cancelMaxInFlight = cancelInFlight;
      await cancelGates.get(acc.email).promise;
      cancelInFlight -= 1;
      return { ok: true };
    }
  });

  const cancelPromise = ctrlCancel.refreshAllAccounts();
  await waitForCondition(() => startedCount === 4, 'initial 4 cancel workers started');
  assert.equal(cancelMaxInFlight, 4, 'initial batch should start 4 concurrent workers');
  ctrlCancel.cancelRefreshAllAccounts();
  for (let i = 0; i < 4; i++) {
    cancelGates.get(`cancel${i}@example.com`).resolve();
  }
  const cancelRes = await cancelPromise;
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelMaxInFlight, 4, 'initial batch should start 4 concurrent workers');
  assert.equal(startedCount, 4, 'cancelling must stop dispatching queued accounts 4..9');
  assert.equal(cancelRes.done, 4, 'done count must reflect completed in-flight accounts');
});

test('renderer refreshAllAccounts serializes no-IPC onAccountsPageAction fallback without busyBlocked drops and keeps bounded parallelism over IPC', async () => {
  const sixAccounts = Array.from({ length: 6 }, (_, i) => ({
    email: `fallback${i}@example.com`,
    isActive: i === 2,
    hasRefreshToken: true,
    suspended: false,
    quotaSnapshot: makeMockQuotaSnapshot(60, 60, 60, 60)
  }));

  // 1) No-IPC fallback: window.contextMeterAPI is absent and refreshSingleAccountForAll is omitted.
  // Mimic src/renderer/main.js performAccountAction's accountsUiState.busy guard.
  const noIpcCtx = loadHostSettingsContext({ windowObj: {} });
  let mainBusy = false;
  let fallbackInFlight = 0;
  let fallbackMaxInFlight = 0;
  let busyBlockedCount = 0;
  const refreshedOrder = [];

  const noIpcCtrl = noIpcCtx.createHostSettingsController({
    getAccountsPageSnapshot: () => ({
      lang: 'en',
      hideEmail: false,
      busy: mainBusy,
      accounts: sixAccounts
    }),
    onAccountsPageAction: async (actionName, payload) => {
      assert.equal(actionName, 'refreshAccount');
      if (mainBusy) {
        busyBlockedCount += 1;
        return { ok: false, busy: true, error: 'busyBlocked' };
      }
      mainBusy = true;
      fallbackInFlight += 1;
      if (fallbackInFlight > fallbackMaxInFlight) fallbackMaxInFlight = fallbackInFlight;
      try {
        await new Promise((resolve) => setImmediate(resolve));
        refreshedOrder.push(payload.email);
        return { ok: true };
      } finally {
        fallbackInFlight -= 1;
        mainBusy = false;
      }
    }
  });

  const fallbackRes = await noIpcCtrl.refreshAllAccounts();
  assert.equal(fallbackMaxInFlight, 1, 'no-IPC onAccountsPageAction fallback must serialize to 1 in-flight request');
  assert.equal(busyBlockedCount, 0, 'no-IPC fallback must not trigger busyBlocked rejections');
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.total, 6);
  assert.equal(fallbackRes.done, 6);
  assert.equal(fallbackRes.okCount, 6);
  assert.equal(fallbackRes.failCount, 0);
  assert.deepEqual(
    refreshedOrder,
    [
      'fallback2@example.com',
      'fallback0@example.com',
      'fallback1@example.com',
      'fallback3@example.com',
      'fallback4@example.com',
      'fallback5@example.com'
    ],
    'all 6 accounts must refresh in active-first order in the no-IPC fallback'
  );

  // 2) IPC transport available: window.contextMeterAPI.accountsAction preserves bounded concurrency = 4.
  const ipcGates = new Map(sixAccounts.map((a) => [a.email, createDeferred()]));
  let ipcInFlight = 0;
  let ipcMaxInFlight = 0;
  const ipcStarted = [];
  const ipcCtx = loadHostSettingsContext({
    windowObj: {
      contextMeterAPI: {
        accountsAction: async (payload) => {
          assert.equal(payload.action, 'refresh_quota');
          ipcStarted.push(payload.email);
          ipcInFlight += 1;
          if (ipcInFlight > ipcMaxInFlight) ipcMaxInFlight = ipcInFlight;
          await ipcGates.get(payload.email).promise;
          ipcInFlight -= 1;
          return { ok: true };
        }
      }
    }
  });

  const ipcCtrl = ipcCtx.createHostSettingsController({
    getAccountsPageSnapshot: () => ({
      lang: 'en',
      hideEmail: false,
      busy: false,
      accounts: sixAccounts
    }),
    onAccountsPageAction: () => {
      throw new Error('onAccountsPageAction fallback must not be used when IPC accountsAction is available');
    }
  });

  const ipcPromise = ipcCtrl.refreshAllAccounts();
  await waitForCondition(() => ipcStarted.length === 4, 'IPC transport starts 4 concurrent workers');
  assert.equal(ipcMaxInFlight, 4, 'IPC transport must retain bounded parallelism of 4');
  for (const acc of sixAccounts) {
    ipcGates.get(acc.email).resolve();
  }
  const ipcRes = await ipcPromise;
  assert.equal(ipcMaxInFlight, 4, 'IPC transport must cap concurrency at 4');
  assert.equal(ipcRes.ok, true);
  assert.equal(ipcRes.okCount, 6);
  assert.equal(ipcRes.failCount, 0);
});
