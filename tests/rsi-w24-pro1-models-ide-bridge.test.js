'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const {
  createModels,
  readConfig,
  saveConfig,
  writeConfig,
  saveQuickEffort,
  extractCustomModelBrandMeta
} = require('../lib/custom-models');

const {
  buildIdeStatusSummary,
  createIdeBridge,
  startIdeBridgeServer,
  isAllowedBridgeOrigin
} = require('../lib/ide-bridge');

const {
  getPluginSettings,
  savePluginSettings,
  fetchQuotaSnapshotFromHost,
  resetSharedAutoQuotaGateForTest
} = require('../lib/meter-collector');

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

test('R24-01a: 单槽位模型锚定并持久化 baseEffort，内联切档与再保存前后 slug 恒定且 selectDirect 正常命中', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r2401a-slug-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'models.json');

  const panelInitial = saveConfig(
    {
      enabled: true,
      providers: [
        {
          id: 'p_single',
          name: 'Single Slot Provider',
          preset: 'deepseek',
          protocol: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-r2401a-secret',
          enabled: true,
          models: [
            { id: 'deepseek-reasoner', slot: 1610, effort: 'high', thinking: true },
            { id: 'plain-single', slot: 1611 }
          ]
        },
        {
          id: 'p_claude',
          name: 'Claude Budget Provider',
          preset: 'claude',
          protocol: 'claude',
          baseUrl: 'https://api.anthropic.com/v1',
          apiKey: 'sk-claude-secret',
          enabled: true,
          models: [
            { id: 'claude-sonnet-4-5', slot: 1612, budget: 2048, thinking: true }
          ]
        }
      ]
    },
    cfgFile
  );

  assert.equal(panelInitial.providers[0].models[0].baseEffort, 'high');
  assert.equal(panelInitial.providers[0].models[1].baseEffort, 'none');
  assert.equal(panelInitial.providers[1].models[0].baseEffort, 'none');

  const diskInitial = readConfig(cfgFile);
  assert.equal(diskInitial.providers[0].models[0].baseEffort, 'high');
  assert.equal(diskInitial.providers[0].models[1].baseEffort, 'none');

  const initialRow = createModels(diskInitial).select({ model: 'MODEL_PLACEHOLDER_M1610' });
  const initialPlainRow = createModels(diskInitial).select({ model: 'MODEL_PLACEHOLDER_M1611' });
  const anchoredSlug = initialRow.slug;
  const anchoredPlainSlug = initialPlainRow.slug;
  assert.ok(anchoredSlug.startsWith('cv-'));
  assert.ok(anchoredPlainSlug.startsWith('cv-'));

  for (const [nextEffort, expectedThinking] of [
    ['low', true],
    ['none', false],
    ['high', true],
    ['medium', true]
  ]) {
    const quickPanel = saveQuickEffort(1610, nextEffort, cfgFile);
    assert.equal(quickPanel.providers[0].models[0].effort, nextEffort);
    assert.equal(quickPanel.providers[0].models[0].baseEffort, 'high');

    const latestConfig = readConfig(cfgFile);
    assert.equal(latestConfig.providers[0].models[0].baseEffort, 'high');
    const cm = createModels(latestConfig);
    const routedBySlug = cm.select({ model: anchoredSlug });
    assert.ok(routedBySlug);
    assert.equal(routedBySlug.slug, anchoredSlug);
    assert.equal(routedBySlug.effort, nextEffort);
    assert.equal(routedBySlug.thinking, expectedThinking);
  }

  saveQuickEffort(1611, 'high', cfgFile);
  saveQuickEffort(1611, 'none', cfgFile);
  const plainAfterQuick = createModels(readConfig(cfgFile)).select({ model: anchoredPlainSlug });
  assert.ok(plainAfterQuick);
  assert.equal(plainAfterQuick.slug, anchoredPlainSlug);
  assert.equal(plainAfterQuick.effort, 'none');

  const panelRoundTrip = saveQuickEffort(1610, 'low', cfgFile);
  panelRoundTrip.providers[0].models[0].label = 'Renamed Single';
  panelRoundTrip.providers[0].models[0].effort = 'max';
  const savedAfterRoundTrip = saveConfig(panelRoundTrip, cfgFile);
  assert.equal(savedAfterRoundTrip.providers[0].models[0].baseEffort, 'high');
  const routedAfterSave = createModels(readConfig(cfgFile)).select({ model: anchoredSlug });
  assert.ok(routedAfterSave);
  assert.equal(routedAfterSave.slug, anchoredSlug);
  assert.equal(routedAfterSave.effort, 'max');

  const legacyFile = path.join(tmpDir, 'legacy-models.json');
  writeConfig(
    {
      enabled: true,
      providers: [
        {
          id: 'p_legacy',
          protocol: 'chat',
          baseUrl: 'https://example.org/v1',
          apiKey: 'sk-legacy',
          enabled: true,
          models: [
            { id: 'legacy-model', slot: 1615, effort: 'high', thinking: true }
          ]
        }
      ]
    },
    legacyFile
  );
  const legacyInitialSlug = createModels(readConfig(legacyFile)).select({ model: 'MODEL_PLACEHOLDER_M1615' }).slug;
  saveQuickEffort(1615, 'low', legacyFile);
  const legacyDisk = readConfig(legacyFile);
  assert.equal(legacyDisk.providers[0].models[0].baseEffort, 'high');
  const legacyRouted = createModels(legacyDisk).select({ model: legacyInitialSlug });
  assert.ok(legacyRouted);
  assert.equal(legacyRouted.slug, legacyInitialSlug);
  assert.equal(legacyRouted.effort, 'low');
});

test('R24-01b: 单模型切至 none 后 extractCustomModelBrandMeta 保持 supportsEffort 为 true 且可切回档位', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r2401b-meta-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgFile = path.join(tmpDir, 'models.json');

  saveConfig(
    {
      enabled: true,
      providers: [
        {
          id: 'p_custom',
          name: 'Custom Relay',
          protocol: 'chat',
          baseUrl: 'https://example.org/v1',
          apiKey: 'sk-meta-secret',
          enabled: true,
          models: [
            { id: 'custom-thinker', label: 'Custom Thinker', slot: 1620, effort: 'high', thinking: true },
            { id: 'deepseek-v4.1-flash', label: 'DeepSeek Flash', slot: 1621, effort: 'high', thinking: true }
          ]
        }
      ]
    },
    cfgFile
  );

  saveQuickEffort(1620, 'none', cfgFile);
  saveQuickEffort(1621, 'none', cfgFile);

  const metaAtNone = extractCustomModelBrandMeta(readConfig(cfgFile));
  const customMeta = metaAtNone.find((item) => item.slot === 1620);
  const deepseekMeta = metaAtNone.find((item) => item.slot === 1621);
  assert.ok(customMeta);
  assert.equal(customMeta.effort, 'none');
  assert.equal(customMeta.supportsEffort, true);
  assert.ok(deepseekMeta);
  assert.equal(deepseekMeta.effort, 'none');
  assert.equal(deepseekMeta.supportsEffort, true);

  saveQuickEffort(1620, 'medium', cfgFile);
  const metaAfterRestore = extractCustomModelBrandMeta(readConfig(cfgFile));
  const restoredCustom = metaAfterRestore.find((item) => item.slot === 1620);
  assert.equal(restoredCustom.effort, 'medium');
  assert.equal(restoredCustom.supportsEffort, true);

  const rawMeta = extractCustomModelBrandMeta({
    enabled: true,
    providers: [
      {
        id: 'p_raw',
        protocol: 'chat',
        baseUrl: 'https://example.org/v1',
        apiKey: 'sk-raw',
        enabled: true,
        models: [
          { id: 'plain-llama-8b', label: 'Plain Llama', slot: 1622, thinking: false },
          { id: 'gpt-5-mini', label: 'GPT-5 Mini', slot: 1623, thinking: false },
          { id: 'custom-explicit-off', label: 'Explicit Off', slot: 1624, effort: 'none', thinking: false },
          { id: 'custom-base-anchored', label: 'Base Anchored', slot: 1625, baseEffort: 'high', thinking: false }
        ]
      }
    ]
  });
  assert.equal(rawMeta.find((item) => item.slot === 1622).supportsEffort, false);
  assert.equal(rawMeta.find((item) => item.slot === 1623).supportsEffort, true);
  assert.equal(rawMeta.find((item) => item.slot === 1624).supportsEffort, true);
  assert.equal(rawMeta.find((item) => item.slot === 1625).supportsEffort, true);
});

test('R24-02a: buildIdeStatusSummary 与 /ide-status-summary 补齐 enforceAutoQuotaGate 与 stateDir，关闭自动查额后 0 次远端请求', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r2402a-quota-gate-'));
  const stateDir = path.join(tmpDir, 'state');
  const homeDir = path.join(tmpDir, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  t.after(() => {
    resetSharedAutoQuotaGateForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const savedOff = savePluginSettings(
    { uiPreferences: { autoQuotaRefreshEnabled: false } },
    { stateDir, homeDir }
  );
  assert.equal(savedOff.ok, true);
  resetSharedAutoQuotaGateForTest({ enabled: true, intervalMin: 5 });

  let remoteQuotaRpcCalls = 0;
  const mockConnect = async () => ({
    origin: 'http://127.0.0.1:41999',
    call: async (method) => {
      if (String(method).includes('Trajector')) {
        return {
          trajectorySummaries: {
            '11111111-1111-1111-1111-111111111111': { summary: 'Demo', lastModifiedTime: 1700000000000, stepCount: 2 }
          }
        };
      }
      remoteQuotaRpcCalls += 1;
      return { userStatus: { email: 'gate@example.com', cascadeModelConfigData: { clientModelConfigs: [] } } };
    },
    getUserStatus: async () => {
      remoteQuotaRpcCalls += 1;
      return { userStatus: { email: 'gate@example.com', cascadeModelConfigData: { clientModelConfigs: [] } } };
    },
    getQuotaSummary: async () => {
      remoteQuotaRpcCalls += 1;
      return {};
    }
  });

  const capturedQuotaCalls = [];
  const summarySpyRes = await buildIdeStatusSummary({
    stateDir,
    homeDir,
    listIdeSessions: async () => ({
      connected: true,
      activeOrigin: 'http://127.0.0.1:41999',
      activeHostKind: 'vscode',
      activeSessionId: 'sess-1',
      sessions: [{ id: 'sess-1', title: 'Demo' }]
    }),
    collect: async () => ({ latest: { model: 'gemini-4-neon:high', low: 100, high: 100 } }),
    getPluginSettings: (opts) => getPluginSettings(opts),
    fetchQuotaSnapshotFromHost: async (opts) => {
      capturedQuotaCalls.push(opts);
      return await fetchQuotaSnapshotFromHost(opts);
    },
    connect: mockConnect
  });

  assert.equal(summarySpyRes.ok, true);
  assert.equal(capturedQuotaCalls.length, 1);
  assert.equal(capturedQuotaCalls[0].enforceAutoQuotaGate, true);
  assert.equal(capturedQuotaCalls[0].stateDir, stateDir);
  assert.equal(capturedQuotaCalls[0].homeDir, homeDir);
  assert.equal(capturedQuotaCalls[0].manual, false);
  assert.equal(capturedQuotaCalls[0].isBackground, true);
  assert.equal(remoteQuotaRpcCalls, 0);

  const bridge = createIdeBridge({
    stateDir,
    homeDir,
    discoverLiveDaemonHubs: () => [
      { origin: 'http://127.0.0.1:41999', pid: 41999, csrfToken: 'tok-gate', mtimeMs: 1 }
    ],
    inspectProcessCommandLines: async () => new Map([[41999, 'agy.exe --hub']]),
    connect: mockConnect,
    collect: async () => ({ latest: { model: 'gemini-4-neon:high', low: 100, high: 100 } })
  });
  t.after(() => bridge.dispose());

  remoteQuotaRpcCalls = 0;
  const pollSummary = await bridge.dispatch('/ide-status-summary', { force: true });
  assert.equal(pollSummary.ok, true);
  assert.equal(pollSummary.connected, true);
  assert.equal(remoteQuotaRpcCalls, 0);

  remoteQuotaRpcCalls = 0;
  const manualSummary = await buildIdeStatusSummary({
    stateDir,
    homeDir,
    manual: true,
    force: true,
    listIdeSessions: async () => ({
      connected: true,
      activeOrigin: 'http://127.0.0.1:41999',
      activeHostKind: 'vscode',
      activeSessionId: 'sess-1',
      sessions: [{ id: 'sess-1', title: 'Demo' }]
    }),
    collect: async () => ({ latest: { model: 'gemini-4-neon:high', low: 100, high: 100 } }),
    fetchQuotaSnapshotFromHost,
    connect: mockConnect
  });
  assert.equal(manualSummary.ok, true);
  assert.ok(remoteQuotaRpcCalls >= 1);
});

test('R24-02b: LOOPBACK_ORIGIN_RE 与桥接 HTTP 服务同时放行 127.0.0.1、localhost 与 [::1]，严格拦截伪造与外部 Origin', async (t) => {
  for (const allowed of [
    'http://127.0.0.1:8080',
    'https://127.0.0.1:63643',
    'http://localhost:3000',
    'https://LOCALHOST:5173',
    'http://[::1]:3000',
    'https://[::1]:63643',
    'vscode-webview://1234abcd'
  ]) {
    assert.equal(isAllowedBridgeOrigin(allowed), true, allowed);
  }

  for (const blocked of [
    'http://[::1].evil.com:3000',
    'http://127.0.0.1.evil.com:3000',
    'http://localhost.evil.com:3000',
    'http://evil-localhost:3000',
    'http://[::1]:3000/path',
    'http://[::1]:3000@evil.com',
    'http://::1:3000',
    'https://evil.example.com'
  ]) {
    assert.equal(isAllowedBridgeOrigin(blocked), false, blocked);
  }

  const bridge = createIdeBridge({
    discoverLiveDaemonHubs: () => [],
    getPluginSettings: () => ({ panelLanguage: 'zh-CN' })
  });
  const srv = await startIdeBridgeServer({ bridge, token: 'tok-r2402b' });
  t.after(async () => {
    await srv.close();
    bridge.dispose();
  });

  const okIpv6 = await postBridgeJson(srv.baseUrl, '/runtime-info', {}, {
    'X-AG-Context-Token': srv.token,
    Origin: 'http://[::1]:43210'
  });
  assert.equal(okIpv6.status, 200);
  assert.equal(okIpv6.headers['access-control-allow-origin'], 'http://[::1]:43210');

  const okIpv6Https = await postBridgeJson(srv.baseUrl, '/runtime-info', {}, {
    'X-AG-Context-Token': srv.token,
    Origin: 'https://[::1]:63643'
  });
  assert.equal(okIpv6Https.status, 200);
  assert.equal(okIpv6Https.headers['access-control-allow-origin'], 'https://[::1]:63643');

  const badSpoofedIpv6 = await postBridgeJson(srv.baseUrl, '/runtime-info', {}, {
    'X-AG-Context-Token': srv.token,
    Origin: 'http://[::1].evil.com:43210'
  });
  assert.equal(badSpoofedIpv6.status, 403);

  const badSpoofedLocalhost = await postBridgeJson(srv.baseUrl, '/runtime-info', {}, {
    'X-AG-Context-Token': srv.token,
    Origin: 'http://localhost.evil.com:43210'
  });
  assert.equal(badSpoofedLocalhost.status, 403);
});

test('R24-02c: createIdeBridge 全链路透传 options.stateDir 与 options.homeDir 至设置读写与账号管理器', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r2402c-sandbox-'));
  const stateDir = path.join(tmpDir, 'sandbox-state');
  const homeDir = path.join(tmpDir, 'sandbox-home');
  const decoyDir = path.join(tmpDir, 'decoy-escape');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(decoyDir, { recursive: true });
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const seenGetSettings = [];
  const seenSaveSettings = [];
  const seenAccountsMgr = [];
  const seenQuotaOpts = [];

  const mockMgr = {
    detectCurrentActiveAccount: async () => ({ email: 'sandbox@example.com' }),
    getOverviewState: () => ({ activeAccountEmail: 'sandbox@example.com', accounts: [], accountSessions: [] }),
    syncActiveHostQuotaSnapshot() {}
  };

  const spyBridge = createIdeBridge({
    stateDir,
    homeDir,
    discoverLiveDaemonHubs: () => [
      { origin: 'http://127.0.0.1:42001', pid: 42001, csrfToken: 'tok-sandbox', mtimeMs: 1 }
    ],
    inspectProcessCommandLines: async () => new Map([[42001, 'agy.exe --hub']]),
    connect: async () => ({
      origin: 'http://127.0.0.1:42001',
      call: async () => ({
        trajectorySummaries: {
          '22222222-2222-2222-2222-222222222222': { summary: 'Sandbox', lastModifiedTime: 1700000000000, stepCount: 1 }
        }
      })
    }),
    collect: async () => ({ latest: { model: 'gemini-4-neon:high', low: 100, high: 100 } }),
    getPluginSettings: (opts) => {
      seenGetSettings.push(opts);
      return { panelLanguage: 'zh-CN' };
    },
    savePluginSettings: async (payload, opts) => {
      seenSaveSettings.push({ payload, opts });
      return { ok: true };
    },
    getSharedAccountsManager: (opts) => {
      seenAccountsMgr.push(opts);
      return mockMgr;
    },
    dispatchAccountsAction: async () => ({ ok: true }),
    recordModelCallsAsync: async () => ({ ok: true, changed: false }),
    fetchQuotaSnapshotFromHost: async (opts) => {
      seenQuotaOpts.push(opts);
      return { ok: true, email: 'sandbox@example.com', snapshot: { pools: [] } };
    }
  });
  t.after(() => spyBridge.dispose());

  await spyBridge.dispatch('/get-settings', { settingsPath: decoyDir, targetDir: decoyDir, agDir: decoyDir });
  await spyBridge.dispatch('/save-settings', { uiPreferences: { panelLanguage: 'en' } });
  await spyBridge.dispatch('/ide-status-summary', {});
  await spyBridge.dispatch('/record-calls', { calls: [] });
  await spyBridge.dispatch('/accounts-overview', {});
  await spyBridge.dispatch('/accounts-action', { action: 'refresh_quota' });
  await spyBridge.dispatch('/quota', { manual: true });

  assert.equal(seenGetSettings.length, 2);
  for (const call of seenGetSettings) {
    assert.equal(call.stateDir, stateDir);
    assert.equal(call.homeDir, homeDir);
    assert.equal('settingsPath' in call, false);
    assert.equal('targetDir' in call, false);
    assert.equal('agDir' in call, false);
  }

  assert.equal(seenSaveSettings.length, 1);
  assert.equal(seenSaveSettings[0].opts.stateDir, stateDir);
  assert.equal(seenSaveSettings[0].opts.homeDir, homeDir);

  assert.equal(seenAccountsMgr.length, 4);
  for (const call of seenAccountsMgr) {
    assert.equal(call.stateDir, stateDir);
    assert.equal(call.homeDir, homeDir);
  }

  assert.equal(seenQuotaOpts.length, 2);
  for (const call of seenQuotaOpts) {
    assert.equal(call.stateDir, stateDir);
    assert.equal(call.homeDir, homeDir);
    assert.equal(call.enforceAutoQuotaGate, true);
  }

  const realSettingsBridge = createIdeBridge({
    stateDir,
    homeDir,
    discoverLiveDaemonHubs: () => []
  });
  t.after(() => realSettingsBridge.dispose());

  const saveRes = await realSettingsBridge.dispatch('/save-settings', {
    uiPreferences: { panelLanguage: 'ja', autoQuotaRefreshEnabled: false }
  });
  assert.equal(saveRes.ok, true);
  assert.equal(fs.existsSync(path.join(stateDir, 'custom_plan_v1.json')), true);
  assert.equal(fs.existsSync(path.join(decoyDir, 'custom_plan_v1.json')), false);

  const readRes = await realSettingsBridge.dispatch('/get-settings', {
    settingsPath: decoyDir,
    targetDir: decoyDir
  });
  assert.equal(readRes.panelLanguage, 'ja');
  assert.equal(readRes.autoQuotaRefreshEnabled, false);
});
