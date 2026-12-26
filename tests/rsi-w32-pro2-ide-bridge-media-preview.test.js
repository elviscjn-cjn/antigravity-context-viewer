'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const childProcess = require('node:child_process');

const {
  buildIdeStatusSummary,
  createIdeBridge,
  startIdeBridgeServer,
  isAllowedBridgeOrigin
} = require('../lib/ide-bridge');

const {
  listSiblingMedia,
  readLocalMediaSlice,
  releaseMediaTicket,
  handleMediaRequest,
  isIpv6LoopbackOrigin,
  isVscodeWebviewMediaOrigin,
  resetIpv6LoopbackProbeCacheForTest
} = require('../lib/meter-media-preview');

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const VALID_MP4 = Buffer.concat([
  Buffer.from('000000206674797069736f6d00000000', 'hex'),
  Buffer.alloc(2048, 0x33)
]);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDirSafe(dir) {
  try {
    const target = process.platform === 'win32' && !dir.startsWith('\\\\?\\') ? '\\\\?\\' + path.win32.resolve(dir) : dir;
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  }
}

function postBridgeJson(baseUrl, routePath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(routePath, baseUrl);
    const payload = JSON.stringify(body || {});
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    req.end(payload);
  });
}

test('R32-03a: createIdeBridge forwards sandbox stateDir/homeDir/agDir to every route, summary scan, and background timers without polluting host globals', async (t) => {
  const root = makeTempDir('ag-r3203-sandbox-');
  const stateDir = path.join(root, 'sandbox-state');
  const homeDir = path.join(root, 'sandbox-home');
  const daemonDir = path.join(root, 'sandbox-daemon');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(daemonDir, { recursive: true });
  t.after(() => rmDirSafe(root));

  const seen = {
    collect: [],
    collectTurnState: [],
    collectSessionTimelineAsync: [],
    getTokenHistoryResponse: [],
    recordModelCallsAsync: [],
    quotaAutoStartAction: [],
    mergeRendererTaskQuotaObservation: [],
    syncDailyUsageCompareState: [],
    getConnectorNames: [],
    personalInstructions: [],
    projectMemoryRequest: [],
    getSessionExportMetaAsync: [],
    exportSessionTranscriptAsync: [],
    handleComposerDraftsAction: [],
    syncPricingCatalogAsync: [],
    checkUpdateAsync: [],
    getQuotaLedger: [],
    fetchQuotaSnapshotFromHost: [],
    boundaryClock: [],
    autoStartHost: []
  };

  const mockOrigin = 'http://127.0.0.1:43219';
  const sessionId = '11111111-2222-3333-4444-555555555555';
  const mockMgr = {
    detectCurrentActiveAccount: async () => ({ email: 'sandbox@example.com' }),
    getOverviewState: () => ({
      activeAccountEmail: 'sandbox@example.com',
      accounts: [{ email: 'sandbox@example.com', isActive: true }],
      accountSessions: []
    }),
    syncActiveHostQuotaSnapshot() {}
  };

  const bridge = createIdeBridge({
    stateDir,
    homeDir,
    daemonDir,
    discoverLiveDaemonHubs: () => [{ origin: mockOrigin, pid: 43219, csrfToken: 'tok-r32', mtimeMs: 1 }],
    inspectProcessCommandLines: async () => new Map([[43219, 'agy.exe --hub']]),
    connect: async () => ({
      origin: mockOrigin,
      call: async () => ({
        trajectorySummaries: {
          [sessionId]: { summary: 'R32 Sandbox', lastModifiedTime: 1700000000000, stepCount: 2 }
        }
      })
    }),
    getSharedAccountsManager: () => mockMgr,
    collect: async (_origin, _id, opts) => {
      seen.collect.push(opts);
      return { latest: { model: 'gemini-4-neon:high', actual: 1200, budget: 200000 } };
    },
    collectTurnState: async (_origin, _id, opts) => {
      seen.collectTurnState.push(opts);
      return { status: 'IDLE' };
    },
    collectSessionTimelineAsync: async (_id, opts) => {
      seen.collectSessionTimelineAsync.push(opts);
      return { requests: [] };
    },
    getTokenHistoryResponse: async (opts) => {
      seen.getTokenHistoryResponse.push(opts);
      return { ok: true, data: { totalTokens: 0 } };
    },
    recordModelCallsAsync: async (_calls, opts) => {
      seen.recordModelCallsAsync.push(opts);
      return { ok: true, changed: false };
    },
    quotaAutoStartAction: async (_req, opts) => {
      seen.quotaAutoStartAction.push(opts);
      return { ok: true };
    },
    mergeRendererTaskQuotaObservation: (_req, opts) => {
      seen.mergeRendererTaskQuotaObservation.push(opts);
      return { ok: true, merged: true };
    },
    syncDailyUsageCompareState: (_req, opts) => {
      seen.syncDailyUsageCompareState.push(opts);
      return { ok: true, persisted: false };
    },
    getConnectorNames: async (homeArg) => {
      seen.getConnectorNames.push(homeArg);
      return { ok: true, connectors: [] };
    },
    personalInstructions: (_req, homeArg) => {
      seen.personalInstructions.push(homeArg);
      return { ok: true, text: '' };
    },
    projectMemoryRequest: async (_origin, _req, opts) => {
      seen.projectMemoryRequest.push(opts);
      return { ok: true, notes: [] };
    },
    getSessionExportMetaAsync: async (_cid, opts) => {
      seen.getSessionExportMetaAsync.push(opts);
      return { ok: true, totalTurns: 1 };
    },
    exportSessionTranscriptAsync: async (_req, opts) => {
      seen.exportSessionTranscriptAsync.push(opts);
      return { ok: true, content: '# Demo' };
    },
    handleComposerDraftsAction: (_req, opts) => {
      seen.handleComposerDraftsAction.push(opts);
      return { ok: true, action: 'get', scopeKey: 'demo', draft: null };
    },
    syncPricingCatalogAsync: async (opts) => {
      seen.syncPricingCatalogAsync.push(opts);
      return { ok: true };
    },
    checkUpdateAsync: async (opts) => {
      seen.checkUpdateAsync.push(opts);
      return { ok: true, hasUpdate: false };
    },
    getQuotaLedger: async (_req, opts) => {
      seen.getQuotaLedger.push(opts);
      return { ok: true, summary: {} };
    },
    fetchQuotaSnapshotFromHost: async (opts) => {
      seen.fetchQuotaSnapshotFromHost.push(opts);
      return { ok: true, email: 'sandbox@example.com', snapshot: { pools: [] } };
    },
    startQuotaBoundaryClock: (opts) => {
      seen.boundaryClock.push(opts);
      return () => {};
    },
    startQuotaAutoStartHost: (opts) => {
      seen.autoStartHost.push(opts);
      return { dispose() {} };
    }
  });
  t.after(() => bridge.dispose());

  await bridge.dispatch('/ide-status-summary', {});
  await bridge.dispatch('/scan', { id: sessionId });
  await bridge.dispatch('/turn-state', { id: sessionId });
  await bridge.dispatch('/session-timeline', { id: sessionId });
  await bridge.dispatch('/token-history', {});
  await bridge.dispatch('/record-calls', { calls: [] });
  await bridge.dispatch('/quota-autostart-action', { action: 'status' });
  await bridge.dispatch('/record-task-quota', { sessionId, observation: { windows: {} } });
  await bridge.dispatch('/sync-daily-usage-compare', { readOnly: true });
  await bridge.dispatch('/connector-names', {});
  await bridge.dispatch('/personal-instructions', { action: 'read' });
  await bridge.dispatch('/project-memory', { action: 'read', conversation: sessionId });
  await bridge.dispatch('/export-session-meta', { conversationId: sessionId });
  await bridge.dispatch('/export-session', { conversationId: sessionId, format: 'md' });
  await bridge.dispatch('/composer-drafts', { action: 'get', scopeKey: 'demo' });
  await bridge.dispatch('/sync-pricing', {});
  await bridge.dispatch('/check-update', {});
  await bridge.dispatch('/get-quota-ledger', { accountScopeKey: 'acct_0123456789abcdef' });
  await bridge.dispatch('/quota', { manual: true });

  const assertStorageOpts = (opts, label) => {
    assert.ok(opts && typeof opts === 'object', label);
    assert.equal(opts.stateDir, stateDir, `${label}.stateDir`);
    assert.equal(opts.homeDir, homeDir, `${label}.homeDir`);
    assert.equal(opts.agDir, stateDir, `${label}.agDir`);
    assert.equal(opts.daemonDir, daemonDir, `${label}.daemonDir`);
  };

  assert.equal(seen.collect.length, 2);
  seen.collect.forEach((o, i) => assertStorageOpts(o, `collect[${i}]`));
  assertStorageOpts(seen.collectTurnState[0], 'collectTurnState');
  assertStorageOpts(seen.collectSessionTimelineAsync[0], 'collectSessionTimelineAsync');
  assert.equal(seen.collectSessionTimelineAsync[0].includeWsl, false);
  assertStorageOpts(seen.getTokenHistoryResponse[0], 'getTokenHistoryResponse');
  assert.equal(seen.getTokenHistoryResponse[0].includeWsl, false);
  assertStorageOpts(seen.recordModelCallsAsync[0], 'recordModelCallsAsync');
  assertStorageOpts(seen.quotaAutoStartAction[0], 'quotaAutoStartAction');
  assertStorageOpts(seen.mergeRendererTaskQuotaObservation[0], 'mergeRendererTaskQuotaObservation');
  assertStorageOpts(seen.syncDailyUsageCompareState[0], 'syncDailyUsageCompareState');
  assert.equal(seen.getConnectorNames[0], homeDir);
  assert.equal(seen.personalInstructions[0], homeDir);
  assertStorageOpts(seen.projectMemoryRequest[0], 'projectMemoryRequest');
  assert.equal(seen.projectMemoryRequest[0].pluginMode, true);
  assert.equal(seen.getSessionExportMetaAsync[0].homeDir, homeDir);
  assert.equal(seen.getSessionExportMetaAsync[0].appDataDir, stateDir);
  assert.equal(seen.getSessionExportMetaAsync[0].includeWsl, false);
  assert.equal(seen.exportSessionTranscriptAsync[0].homeDir, homeDir);
  assert.equal(seen.exportSessionTranscriptAsync[0].appDataDir, stateDir);
  assert.equal(seen.exportSessionTranscriptAsync[0].includeWsl, false);
  assertStorageOpts(seen.handleComposerDraftsAction[0], 'handleComposerDraftsAction');
  assertStorageOpts(seen.syncPricingCatalogAsync[0], 'syncPricingCatalogAsync');
  assertStorageOpts(seen.checkUpdateAsync[0], 'checkUpdateAsync');
  assertStorageOpts(seen.getQuotaLedger[0], 'getQuotaLedger');
  assert.equal(seen.fetchQuotaSnapshotFromHost.length, 2);
  seen.fetchQuotaSnapshotFromHost.forEach((o, i) => assertStorageOpts(o, `quota[${i}]`));

  assertStorageOpts(seen.boundaryClock[0], 'startQuotaBoundaryClock');
  assert.equal(typeof seen.boundaryClock[0].resolveActive, 'function');
  assertStorageOpts(seen.autoStartHost[0], 'startQuotaAutoStartHost');
  assert.equal(typeof seen.autoStartHost[0].resolveActive, 'function');

  const directCollectCalls = [];
  const summaryRes = await buildIdeStatusSummary({
    stateDir,
    homeDir,
    daemonDir,
    listIdeSessions: async () => ({
      connected: true,
      activeOrigin: mockOrigin,
      activeHostKind: 'vscode',
      activeSessionId: sessionId,
      sessions: [{ id: sessionId, title: 'R32 Summary' }]
    }),
    collect: async (_o, _id, opts) => {
      directCollectCalls.push(opts);
      return { latest: { model: 'gemini-4-neon:high', actual: 500, budget: 100000 } };
    },
    fetchQuotaSnapshotFromHost: async () => ({ ok: true, snapshot: { pools: [] } }),
    getPluginSettings: () => ({})
  });
  assert.equal(summaryRes.ok, true);
  assert.equal(directCollectCalls.length, 1);
  assertStorageOpts(directCollectCalls[0], 'buildIdeStatusSummary.collect');

  const realRoot = makeTempDir('ag-r3203-real-io-');
  const realState = path.join(realRoot, 'state');
  const realHome = path.join(realRoot, 'home');
  fs.mkdirSync(realState, { recursive: true });
  fs.mkdirSync(path.join(realHome, '.gemini', 'config'), { recursive: true });
  fs.writeFileSync(
    path.join(realHome, '.gemini', 'config', 'mcp_config.json'),
    JSON.stringify({ mcpServers: { sandbox_mcp_only: { command: 'node' } } }),
    'utf8'
  );
  t.after(() => rmDirSafe(realRoot));

  const realBridge = createIdeBridge({
    stateDir: realState,
    homeDir: realHome,
    discoverLiveDaemonHubs: () => []
  });
  t.after(() => realBridge.dispose());

  const connRes = await realBridge.dispatch('/connector-names', {});
  assert.equal(connRes.ok, true);
  assert.deepEqual(connRes.connectors, ['sandbox_mcp_only']);

  const savePi = await realBridge.dispatch('/personal-instructions', {
    action: 'save',
    previous: '',
    text: 'Sandbox isolated rule'
  });
  assert.equal(savePi.ok, true);
  const sandboxRuleFile = path.join(realHome, '.gemini', 'config', 'rules', 'context-viewer-reply-preferences.md');
  assert.equal(fs.existsSync(sandboxRuleFile), true);
  const readPi = await realBridge.dispatch('/personal-instructions', { action: 'read' });
  assert.equal(readPi.ok, true);
  assert.equal(readPi.text, 'Sandbox isolated rule');

  const recRes = await realBridge.dispatch('/record-calls', {
    calls: [{
      callId: 'r32-real-call-001',
      cascadeId: sessionId,
      model: 'gemini-4-neon:high',
      inputTokens: 120,
      outputTokens: 80,
      totalTokens: 200,
      timestampMs: Date.now(),
      source: 'ide'
    }]
  });
  assert.equal(recRes.ok, true);
  assert.equal(recRes.changed, true);
  assert.equal(
    fs.existsSync(path.join(realState, 'pricing_ledger_v1.json'))
      || fs.existsSync(path.join(realState, 'pricing_ledger_v1.sqlite')),
    true
  );

  const histRes = await realBridge.dispatch('/token-history', { force: true });
  assert.equal(histRes.ok, true);
  assert.ok(histRes.data && histRes.data.summary);
  assert.equal(histRes.data.summary.totalConversations, 0);
  assert.equal(histRes.data.summary.costEstimate.pricedRequestsCount, 1);
  assert.equal(histRes.data.summary.costEstimate.pricedTokens, 200);
});

test('R32-03b: locked createIdeBridge rejects payload attempts to override stateDir/cliProfilesDir/homeDir/agDir on /launch-cli', async (t) => {
  const root = makeTempDir('ag-r3203-lock-');
  const lockedStateDir = path.join(root, 'locked-state');
  const lockedHomeDir = path.join(root, 'locked-home');
  const decoyStateDir = path.join(root, 'decoy-state');
  const decoyProfilesDir = path.join(root, 'decoy-profiles');
  const decoyHomeDir = path.join(root, 'decoy-home');
  for (const d of [lockedStateDir, lockedHomeDir, decoyStateDir, decoyProfilesDir, decoyHomeDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  t.after(() => rmDirSafe(root));

  const launchCalls = [];
  const bridge = createIdeBridge({
    stateDir: lockedStateDir,
    homeDir: lockedHomeDir,
    discoverLiveDaemonHubs: () => [],
    launchCliSession: async (req) => {
      launchCalls.push(req);
      return { ok: true, dryRun: true, cwd: req.cwd || root };
    }
  });
  t.after(() => bridge.dispose());

  const forbiddenPayloads = [
    { dryRun: true, cwd: root, stateDir: decoyStateDir },
    { dryRun: true, cwd: root, cliProfilesDir: decoyProfilesDir },
    { dryRun: true, cwd: root, homeDir: decoyHomeDir },
    { dryRun: true, cwd: root, agDir: decoyStateDir },
    { dryRun: true, cwd: root, settingsPath: path.join(decoyStateDir, 'custom_plan_v1.json') },
    { dryRun: true, cwd: root, targetDir: decoyStateDir }
  ];

  for (const payload of forbiddenPayloads) {
    const blocked = await bridge.dispatch('/launch-cli', payload);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.code, 'STORAGE_OVERRIDE_FORBIDDEN');
  }
  assert.equal(launchCalls.length, 0);

  const allowed = await bridge.dispatch('/launch-cli', { dryRun: true, cwd: root });
  assert.equal(allowed.ok, true);
  assert.equal(launchCalls.length, 1);
  assert.equal(launchCalls[0].stateDir, lockedStateDir);
  assert.equal(launchCalls[0].homeDir, lockedHomeDir);
  assert.equal(launchCalls[0].agDir, lockedStateDir);
  assert.equal(launchCalls[0].cliProfilesDir, path.join(lockedHomeDir, '.gemini', 'antigravity-cli', 'profiles'));

  const homeOnlyCalls = [];
  const homeOnlyBridge = createIdeBridge({
    homeDir: lockedHomeDir,
    discoverLiveDaemonHubs: () => [],
    launchCliSession: async (req) => {
      homeOnlyCalls.push(req);
      return { ok: true, dryRun: true };
    }
  });
  t.after(() => homeOnlyBridge.dispose());

  const homeOverrideBlocked = await homeOnlyBridge.dispatch('/launch-cli', {
    dryRun: true,
    stateDir: decoyStateDir
  });
  assert.equal(homeOverrideBlocked.ok, false);
  assert.equal(homeOverrideBlocked.statusCode, 403);
  assert.equal(homeOnlyCalls.length, 0);

  const homeOnlyAllowed = await homeOnlyBridge.dispatch('/launch-cli', { dryRun: true });
  assert.equal(homeOnlyAllowed.ok, true);
  assert.equal(homeOnlyCalls.length, 1);
  assert.equal(homeOnlyCalls[0].homeDir, lockedHomeDir);
  assert.equal(homeOnlyCalls[0].stateDir, path.join(lockedHomeDir, '.gemini', 'antigravity'));

  fs.writeFileSync(
    path.join(decoyStateDir, 'custom_plan_v1.json'),
    JSON.stringify({ version: '1.0.0', uiPreferences: { panelLanguage: 'fr' } }),
    'utf8'
  );
  const settingsOut = await bridge.dispatch('/get-settings', {
    stateDir: decoyStateDir,
    homeDir: decoyHomeDir,
    settingsPath: path.join(decoyStateDir, 'custom_plan_v1.json'),
    targetDir: decoyStateDir,
    agDir: decoyStateDir
  });
  assert.notEqual(settingsOut.panelLanguage, 'fr');
});

test('R32-04a: vscode-webview://, originless bridge calls, and IPv6 [::1] video tickets stream safely while blocking untrusted cross-origin requests with 403', async (t) => {
  const dir = makeTempDir('ag-r3204-video-');
  const videoFile = path.join(dir, 'sample.mp4');
  fs.writeFileSync(videoFile, VALID_MP4);
  t.after(() => {
    resetIpv6LoopbackProbeCacheForTest();
    rmDirSafe(dir);
  });

  assert.equal(isAllowedBridgeOrigin('http://[::1]'), true);
  assert.equal(isAllowedBridgeOrigin('https://[::1]:63643'), true);
  assert.equal(isAllowedBridgeOrigin('vscode-webview://1a2b3c4d'), true);
  assert.equal(isAllowedBridgeOrigin('http://127.0.0.1:70000'), false);
  assert.equal(isAllowedBridgeOrigin('http://evil.example'), false);
  assert.equal(isVscodeWebviewMediaOrigin('vscode-webview://1a2b3c4d'), true);
  assert.equal(isIpv6LoopbackOrigin('http://[::1]:4488'), true);

  const webviewOrigin = 'vscode-webview://ag-ext-webview-01';
  const wvSlice = await readLocalMediaSlice(videoFile, { origin: webviewOrigin });
  assert.equal(wvSlice.ok, true);
  assert.equal(wvSlice.kind, 'video');
  t.after(() => releaseMediaTicket(wvSlice.ticket));

  const wvWithOrigin = await fetch(wvSlice.url, { headers: { Origin: webviewOrigin, Range: 'bytes=4-11' } });
  assert.equal(wvWithOrigin.status, 206);
  assert.equal(wvWithOrigin.headers.get('access-control-allow-origin'), webviewOrigin);
  assert.equal(await wvWithOrigin.text(), 'ftypisom');

  const wvWithoutOrigin = await fetch(wvSlice.url, { headers: { Range: 'bytes=4-11' } });
  assert.equal(wvWithoutOrigin.status, 206);
  assert.equal(await wvWithoutOrigin.text(), 'ftypisom');

  assert.equal((await fetch(wvSlice.url, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await fetch(wvSlice.url, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await fetch(wvSlice.url, { headers: { Origin: 'vscode-webview://other-webview' } })).status, 403);
  assert.equal((await fetch(wvSlice.url + 'tampered', { headers: { Origin: webviewOrigin } })).status, 403);

  const evilDenied = await readLocalMediaSlice(videoFile, { origin: 'https://evil.example' });
  assert.equal(evilDenied.ok, true);
  assert.equal(evilDenied.kind, 'metadata');
  assert.equal(evilDenied.ticket, undefined);

  const bridge = createIdeBridge({
    stateDir: dir,
    homeDir: dir,
    discoverLiveDaemonHubs: () => []
  });
  const srv = await startIdeBridgeServer({ bridge, token: 'tok-r3204-media' });
  t.after(async () => {
    await srv.close();
    bridge.dispose();
  });

  const wvHttpRes = await postBridgeJson(
    srv.baseUrl,
    '/read-local-media',
    { path: videoFile },
    { 'X-AG-Context-Token': srv.token, Origin: 'vscode-webview://ag-ext-webview-02' }
  );
  assert.equal(wvHttpRes.status, 200);
  assert.equal(wvHttpRes.json.kind, 'video');
  t.after(() => releaseMediaTicket(wvHttpRes.json.ticket));
  assert.equal((await fetch(wvHttpRes.json.url, { headers: { Range: 'bytes=4-7' } })).status, 206);
  assert.equal((await fetch(wvHttpRes.json.url, { headers: { Origin: 'http://evil.example' } })).status, 403);

  const originlessDirect = await bridge.dispatch('/read-local-media', { path: videoFile });
  assert.equal(originlessDirect.ok, true);
  assert.equal(originlessDirect.kind, 'video');
  t.after(() => releaseMediaTicket(originlessDirect.ticket));
  assert.equal((await fetch(originlessDirect.url, { headers: { Range: 'bytes=4-11' } })).status, 206);
  assert.equal((await fetch(originlessDirect.url, { headers: { Origin: 'vscode-webview://ag-ext-webview-03', Range: 'bytes=4-7' } })).status, 206);
  assert.equal((await fetch(originlessDirect.url, { headers: { Origin: 'http://127.0.0.1:4488', Range: 'bytes=4-7' } })).status, 206);
  assert.equal((await fetch(originlessDirect.url, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await fetch(originlessDirect.url, { headers: { Origin: 'https://evil.example' } })).status, 403);

  resetIpv6LoopbackProbeCacheForTest();
  const ipv6Origin = 'http://[::1]:4488';
  const v6FallbackSlice = await readLocalMediaSlice(videoFile, {
    origin: ipv6Origin,
    ticketOptions: {
      probeConnect: async () => false
    }
  });
  assert.equal(v6FallbackSlice.ok, true);
  assert.equal(v6FallbackSlice.kind, 'video');
  t.after(() => releaseMediaTicket(v6FallbackSlice.ticket));
  assert.match(v6FallbackSlice.url, /^http:\/\/127\.0\.0\.1:\d+\/media\/[0-9a-f]{64}$/);
  const v6FallbackFetch = await fetch(v6FallbackSlice.url, { headers: { Origin: ipv6Origin, Range: 'bytes=4-11' } });
  assert.equal(v6FallbackFetch.status, 206);
  assert.equal(await v6FallbackFetch.text(), 'ftypisom');
  assert.equal((await fetch(v6FallbackSlice.url, { headers: { Origin: 'https://evil.example' } })).status, 403);
  releaseMediaTicket(v6FallbackSlice.ticket);

  resetIpv6LoopbackProbeCacheForTest();
  const ipv6BindOrigin = 'http://[::1]:4499';
  let observedPreferV6 = false;
  let boundV6Address = false;
  const v6NativeSlice = await readLocalMediaSlice(videoFile, {
    origin: ipv6BindOrigin,
    ticketOptions: {
      listenServer: async (server, preferIpv6) => {
        observedPreferV6 = preferIpv6;
        try {
          await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '::1', resolve);
          });
          boundV6Address = true;
        } catch {
          await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
          });
        }
      }
    }
  });
  assert.equal(v6NativeSlice.ok, true);
  assert.equal(v6NativeSlice.kind, 'video');
  assert.equal(observedPreferV6, true);
  t.after(() => releaseMediaTicket(v6NativeSlice.ticket));
  if (boundV6Address) {
    assert.match(v6NativeSlice.url, /^http:\/\/\[::1\]:\d+\/media\/[0-9a-f]{64}$/);
  } else {
    assert.match(v6NativeSlice.url, /^http:\/\/127\.0\.0\.1:\d+\/media\/[0-9a-f]{64}$/);
  }

  const originlessHelperRes = await handleMediaRequest('/read-local-media', { path: videoFile }, '', { allowOriginless: true });
  assert.equal(originlessHelperRes.ok, true);
  assert.equal(originlessHelperRes.kind, 'video');
  releaseMediaTicket(originlessHelperRes.ticket);
});

test('R32-04b: sibling media listing spawns zero child processes, supports >260 char paths, and blocks junctions/reparse points', async (t) => {
  const root = makeTempDir('ag-r3204-fs-');
  t.after(() => rmDirSafe(root));

  let deepDir = root;
  for (let i = 0; i < 6; i += 1) {
    deepDir = path.join(deepDir, `nested_dir_${i}_${'x'.repeat(42)}`);
  }
  const mkdirTarget = process.platform === 'win32' ? '\\\\?\\' + path.win32.resolve(deepDir) : deepDir;
  fs.mkdirSync(mkdirTarget, { recursive: true });

  const fileA = path.join(deepDir, 'frame_01.png');
  const fileB = path.join(deepDir, 'frame_02.png');
  const writeLong = (filePath, data) => {
    const p = process.platform === 'win32' ? '\\\\?\\' + path.win32.resolve(filePath) : filePath;
    fs.writeFileSync(p, data);
  };
  writeLong(fileA, VALID_PNG);
  writeLong(fileB, VALID_PNG);
  assert.ok(fileA.length > 260, `expected path > 260 chars, got ${fileA.length}`);

  const externalTarget = path.join(root, 'external-dir');
  fs.mkdirSync(externalTarget, { recursive: true });
  fs.writeFileSync(path.join(externalTarget, 'secret.png'), VALID_PNG);

  const scanDir = path.join(root, 'scan-dir');
  fs.mkdirSync(scanDir, { recursive: true });
  const legitImg = path.join(scanDir, 'legit_1.png');
  const legitImg2 = path.join(scanDir, 'legit_2.png');
  fs.writeFileSync(legitImg, VALID_PNG);
  fs.writeFileSync(legitImg2, VALID_PNG);
  fs.mkdirSync(path.join(scanDir, 'fake_dir.png'));
  fs.symlinkSync(
    externalTarget,
    path.join(scanDir, 'junction_escape.png'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );

  const untrustedAncestor = path.join(root, 'untrusted-junction');
  fs.symlinkSync(
    externalTarget,
    untrustedAncestor,
    process.platform === 'win32' ? 'junction' : 'dir'
  );

  let spawnCount = 0;
  let execFileCount = 0;
  let execCount = 0;
  const origSpawn = childProcess.spawn;
  const origExecFile = childProcess.execFile;
  const origExec = childProcess.exec;
  childProcess.spawn = function patchedSpawn(...args) {
    spawnCount += 1;
    return origSpawn.apply(this, args);
  };
  childProcess.execFile = function patchedExecFile(...args) {
    execFileCount += 1;
    return origExecFile.apply(this, args);
  };
  childProcess.exec = function patchedExec(...args) {
    execCount += 1;
    return origExec.apply(this, args);
  };

  try {
    const longList = await listSiblingMedia(fileA);
    assert.equal(longList.ok, true);
    assert.deepEqual(longList.items.map(x => x.name), ['frame_01.png', 'frame_02.png']);
    assert.equal(longList.index, 0);
    assert.equal(spawnCount, 0);

    const longRead = await readLocalMediaSlice(fileB);
    assert.equal(longRead.ok, true);
    assert.equal(longRead.kind, 'image');
    assert.equal(longRead.mime, 'image/png');
    assert.equal(spawnCount, 0);

    const safeList = await listSiblingMedia(legitImg);
    assert.equal(safeList.ok, true);
    assert.deepEqual(safeList.items.map(x => x.name), ['legit_1.png', 'legit_2.png']);

    const junctionBlockedRead = await readLocalMediaSlice(path.join(untrustedAncestor, 'secret.png'));
    assert.equal(junctionBlockedRead.ok, false);
    assert.equal(junctionBlockedRead.reason, 'symlink_unsafe');

    const junctionBlockedList = await listSiblingMedia(path.join(untrustedAncestor, 'secret.png'));
    assert.equal(junctionBlockedList.ok, false);
    assert.equal(junctionBlockedList.reason, 'symlink_unsafe');

    assert.ok(spawnCount <= (process.platform === 'win32' ? 1 : 0));
    assert.equal(execFileCount, 0);
    assert.equal(execCount, 0);
  } finally {
    childProcess.spawn = origSpawn;
    childProcess.execFile = origExecFile;
    childProcess.exec = origExec;
  }
});
