'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const { parseAndValidateProxyUrl, normalizeProxyUrl } = require('./meter-proxy');
const { testProxyHealth, loadModulesConfig, saveModulesConfig } = require('./modules-config');
const {
  stripManagedProxyEnv,
  buildDesktopLaunchEnv,
  patchLinuxDesktopEntry,
  ensureWindowsProxyLauncherFiles,
  configureDesktopLaunchEntries
} = require('./launcher-config');
const { createLiveRequestHandler } = require('./live-host');

function startMockHttpProxyServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(204);
      res.end();
    });
    server.on('connect', (_req, clientSocket) => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      clientSocket.end();
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function postJson(port, urlPath, body, token = 'test-token-225') {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw),
        Origin: 'http://127.0.0.1:41000',
        'X-AG-Context-Token': token
      }
    }, (res) => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.end(raw);
  });
}

test('parseAndValidateProxyUrl normalizes missing slashes and protocol-less loopback endpoints', () => {
  assert.equal(normalizeProxyUrl('https:127.0.0.1:4781'), 'https://127.0.0.1:4781');
  assert.equal(normalizeProxyUrl('http:/127.0.0.1:7897'), 'http://127.0.0.1:7897');
  assert.equal(normalizeProxyUrl('127.0.0.1:4781'), 'http://127.0.0.1:4781');
  assert.equal(normalizeProxyUrl('localhost:7897'), 'http://localhost:7897');
  assert.equal(normalizeProxyUrl('[::1]:7897'), 'http://[::1]:7897');

  const r1 = parseAndValidateProxyUrl('https:127.0.0.1:4781');
  assert.equal(r1.ok, true);
  assert.equal(r1.value, 'https://127.0.0.1:4781');
  assert.equal(r1.protocol, 'https:');
  assert.equal(r1.port, 4781);

  const r2 = parseAndValidateProxyUrl('127.0.0.1:4781');
  assert.equal(r2.ok, true);
  assert.equal(r2.value, 'http://127.0.0.1:4781');
  assert.equal(r2.protocol, 'http:');
  assert.equal(r2.port, 4781);

  const r3 = parseAndValidateProxyUrl('socks5:127.0.0.1:1080');
  assert.equal(r3.ok, true);
  assert.equal(r3.value, 'socks5://127.0.0.1:1080');

  assert.equal(parseAndValidateProxyUrl('ftp://127.0.0.1:7897').ok, false);
  assert.equal(parseAndValidateProxyUrl('ftp:127.0.0.1:7897').ok, false);
  assert.equal(parseAndValidateProxyUrl('not_a_valid_url').ok, false);
  assert.equal(parseAndValidateProxyUrl('127.0.0.1:99999').ok, false);
});

test('testProxyHealth fails TLS on plain HTTP loopback proxy and suggests http://', async () => {
  const { server, port } = await startMockHttpProxyServer();
  try {
    const httpRes = await testProxyHealth(`127.0.0.1:${port}`, { connectOnly: true, timeout: 2000 });
    assert.equal(httpRes.configValid, true);
    assert.equal(httpRes.normalizedProxyUrl, `http://127.0.0.1:${port}`);
    assert.equal(httpRes.proxyReachable, true);

    const httpsMistyped = await testProxyHealth(`https:127.0.0.1:${port}`, { connectOnly: true, timeout: 2000 });
    assert.equal(httpsMistyped.configValid, true);
    assert.equal(httpsMistyped.normalizedProxyUrl, `https://127.0.0.1:${port}`);
    assert.equal(httpsMistyped.proxyReachable, false);
    assert.equal(httpsMistyped.protocolMismatch, 'https_to_http');
    assert.equal(httpsMistyped.suggestedProxyUrl, `http://127.0.0.1:${port}`);
    assert.match(httpsMistyped.error, /http:\/\/127\.0\.0\.1:/);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('live-host /toggle-module blocks unreachable or protocol-mismatched proxy and preserves previous settings', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue225-live-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_STATE_DIR = tmpDir;
  process.env.AG_METER_TEST_MODE = '1';

  const { server: mockProxy, port: proxyPort } = await startMockHttpProxyServer();
  let liveHost = null;
  try {
    const initialCfg = loadModulesConfig();
    initialCfg.modules.proxy.enabled = false;
    initialCfg.modules.proxy.proxyUrl = 'http://127.0.0.1:7897';
    saveModulesConfig(initialCfg);

    const handler = createLiveRequestHandler({
      secret: 'test-token-225',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      nativeSidecarMode: true,
      onConfigureLauncher: async (spec) => ({ ok: true, spec })
    });
    const server = http.createServer(handler);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    liveHost = {
      port: server.address().port,
      close: () => new Promise(r => server.close(r))
    };

    // 1) 错误协议 https:127.0.0.1:<httpPort>：应拒绝启用、保留原配置并建议改为 http://
    const failRes = await postJson(liveHost.port, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `https:127.0.0.1:${proxyPort}` }
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.status, 'proxy_unreachable');
    assert.equal(failRes.suggestedProxyUrl, `http://127.0.0.1:${proxyPort}`);
    assert.equal(failRes.protocolMismatch, 'https_to_http');
    const afterFail = loadModulesConfig();
    assert.equal(afterFail.modules.proxy.enabled, false);
    assert.equal(afterFail.modules.proxy.proxyUrl, 'http://127.0.0.1:7897');

    // 2) 无协议 127.0.0.1:<httpPort>：规范为 http:// 并通过连通测试后保存启用
    const okRes = await postJson(liveHost.port, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `127.0.0.1:${proxyPort}` }
    });
    assert.equal(okRes.ok, true);
    const afterOk = loadModulesConfig();
    assert.equal(afterOk.modules.proxy.enabled, true);
    assert.equal(afterOk.modules.proxy.proxyUrl, `http://127.0.0.1:${proxyPort}`);

    // 3) 关闭代理并恢复直连
    const offRes = await postJson(liveHost.port, '/toggle-module', {
      name: 'proxy',
      enable: false,
      opts: {}
    });
    assert.equal(offRes.ok, true);
    assert.equal(loadModulesConfig().modules.proxy.enabled, false);
  } finally {
    if (liveHost) { try { await liveHost.close(); } catch { } }
    await new Promise(r => mockProxy.close(r));
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir; else delete process.env.AG_METER_STATE_DIR;
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode; else delete process.env.AG_METER_TEST_MODE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('disabling proxy clears plugin-managed env vars and launch args without removing user proxy settings', () => {
  // 1) 插件写入的环境变量（带 AG_METER_NO_TUN_LAUNCH=1）会被清理
  const pluginEnv = {
    PATH: '/usr/bin',
    HTTP_PROXY: 'https://127.0.0.1:4781',
    HTTPS_PROXY: 'https://127.0.0.1:4781',
    ALL_PROXY: 'https://127.0.0.1:4781',
    NO_PROXY: 'localhost,127.0.0.1',
    NODE_USE_ENV_PROXY: '1',
    AG_METER_NO_TUN_LAUNCH: '1'
  };
  const cleanedPlugin = buildDesktopLaunchEnv(pluginEnv, { enabled: false });
  assert.equal(cleanedPlugin.HTTP_PROXY, undefined);
  assert.equal(cleanedPlugin.HTTPS_PROXY, undefined);
  assert.equal(cleanedPlugin.ALL_PROXY, undefined);
  assert.equal(cleanedPlugin.NO_PROXY, undefined);
  assert.equal(cleanedPlugin.AG_METER_NO_TUN_LAUNCH, undefined);
  assert.equal(cleanedPlugin.PATH, '/usr/bin');

  // 2) 用户自行设置的代理环境变量（无 AG_METER_NO_TUN_LAUNCH=1）必须完整保留
  const userEnv = {
    PATH: '/usr/bin',
    HTTP_PROXY: 'http://127.0.0.1:10809',
    HTTPS_PROXY: 'http://127.0.0.1:10809'
  };
  const keptUser = buildDesktopLaunchEnv(userEnv, { enabled: false });
  assert.equal(keptUser.HTTP_PROXY, 'http://127.0.0.1:10809');
  assert.equal(keptUser.HTTPS_PROXY, 'http://127.0.0.1:10809');
  assert.equal(stripManagedProxyEnv(userEnv).cleared, false);

  // 3) Linux .desktop 中用户自己写的 --proxy-server 在关闭插件代理时不被误删
  const userDesktop = '[Desktop Entry]\nName=Antigravity\nExec=/usr/bin/antigravity --proxy-server=http://127.0.0.1:10809 %U\n';
  const patchedUser = patchLinuxDesktopEntry(userDesktop, {
    cdpEnabled: true,
    proxySpec: { enabled: false }
  });
  assert.match(patchedUser.content, /--proxy-server=http:\/\/127\.0\.0\.1:10809/);

  // 4) Windows launcher launch-config.json 在关闭代理时同步将 proxyEnabled 置为 false 且清空 proxyUrl
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue225-win-'));
  try {
    ensureWindowsProxyLauncherFiles({
      stateDir: tmpState,
      execPath: 'D:\\Mock\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: true, proxyUrl: 'https://127.0.0.1:4781', chromiumBypass: 'localhost', envNoProxy: 'localhost' }
    });
    const cfgFile = path.join(tmpState, 'launchers', 'launch-config.json');
    assert.equal(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).proxyEnabled, true);

    configureDesktopLaunchEntries({
      platform: 'win32',
      stateDir: tmpState,
      execPath: 'D:\\Mock\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
      _runPowerShell: () => JSON.stringify({ ok: true, updated: [], configured: [], readOnly: [], proxyWrapped: [] })
    });
    const disabledCfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    assert.equal(disabledCfg.proxyEnabled, false);
    assert.equal(disabledCfg.proxyUrl, '');
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('cli.js proxy:disable recovers direct connection without requiring ASAR patching', () => {
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue225-cli-'));
  try {
    const prevState = process.env.AG_METER_STATE_DIR;
    process.env.AG_METER_STATE_DIR = tmpState;
    try {
      const cfg = loadModulesConfig();
      cfg.modules.proxy.enabled = true;
      cfg.modules.proxy.proxyUrl = 'https:127.0.0.1:4781';
      saveModulesConfig(cfg);
    } finally {
      if (prevState !== undefined) process.env.AG_METER_STATE_DIR = prevState; else delete process.env.AG_METER_STATE_DIR;
    }

    const res = spawnSync(process.execPath, [path.join(__dirname, 'cli.js'), 'proxy:disable'], {
      cwd: __dirname,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        AG_METER_STATE_DIR: tmpState,
        AG_METER_TEST_MODE: '1'
      }
    });
    assert.equal(res.status, 0, `proxy:disable should exit 0, stderr=${res.stderr}, stdout=${res.stdout}`);
    assert.match(res.stdout, /已关闭免 TUN 代理/);
    const saved = JSON.parse(fs.readFileSync(path.join(tmpState, 'modules.json'), 'utf8'));
    assert.equal(saved.modules.proxy.enabled, false);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});
