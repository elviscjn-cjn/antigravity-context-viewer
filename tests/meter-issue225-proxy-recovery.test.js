'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const { spawn, spawnSync } = require('node:child_process');

const { parseAndValidateProxyUrl, normalizeProxyUrl } = require('../lib/meter-proxy');
const { testProxyHealth, loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const {
  stripManagedProxyEnv,
  buildDesktopLaunchEnv,
  patchLinuxDesktopEntry,
  ensureWindowsProxyLauncherFiles,
  buildWindowsShortcutPatchPsScript,
  installNativeMacLauncherApp,
  configureDesktopLaunchEntries
} = require('../lib/launcher-config');
const { createLiveRequestHandler } = require('../lib/live-host');

function scopeAndAssertIsolatedWindowsPatchPsScript(psScript, { scanDirReplacement, mockRunKey }) {
  const scoped = String(psScript || '')
    .replace(
      /\$zhDesktop = \[string\]::new[\s\S]*?Add-ScanDir \(\[Environment\]::GetFolderPath\('CommonPrograms'\)\) \$true \$true/,
      scanDirReplacement
    )
    .replace(
      /\$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'/,
      `$runKey = '${mockRunKey}'`
    );
  const forbiddenPatterns = [
    /CurrentVersion\\+Run/i,
    /GetFolderPath\('DesktopDirectory'\)/i,
    /GetFolderPath\('Programs'\)/i,
    /GetFolderPath\('StartMenu'\)/i,
    /GetFolderPath\('Startup'\)/i,
    /GetFolderPath\('CommonDesktopDirectory'\)/i,
    /GetFolderPath\('CommonPrograms'\)/i,
    /User Pinned\\+TaskBar/i,
    /Join-Path \$env:USERPROFILE/i
  ];
  for (const re of forbiddenPatterns) {
    assert.ok(!re.test(scoped), `isolated PowerShell script must not match ${re}`);
  }
  assert.ok(scoped.includes(`$runKey = '${mockRunKey}'`), 'isolated PowerShell script must point $runKey to mock key');
  return scoped;
}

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

    const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'proxy:disable'], {
      cwd: path.resolve(__dirname, '..'),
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

test('proxy enable/modify/disable preserves CDP flag across standard, dual, and sidecar-only modes on Linux, macOS, and Windows', async () => {
  const proxyOnSpec = {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7897',
    redactedProxyUrl: 'http://127.0.0.1:7897',
    chromiumBypass: 'localhost;127.0.0.1',
    envNoProxy: 'localhost,127.0.0.1'
  };
  const proxyModifiedSpec = {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7898',
    redactedProxyUrl: 'http://127.0.0.1:7898',
    chromiumBypass: 'localhost;127.0.0.1',
    envNoProxy: 'localhost,127.0.0.1'
  };
  const proxyOffSpec = { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' };

  // 1) Linux: standard (untouched), dual (keeps CDP), sidecar-only (no CDP added)
  const tmpLin = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-preserve-lin-'));
  try {
    const appDir = path.join(tmpLin, '.local', 'share', 'applications');
    fs.mkdirSync(appDir, { recursive: true });

    // Standard: untouched entry stays byte-identical on disable
    const stdDesktop = path.join(appDir, 'antigravity-standard.desktop');
    const stdRaw = '[Desktop Entry]\nName=Antigravity\nExec=/usr/bin/antigravity %U\n';
    fs.writeFileSync(stdDesktop, stdRaw, 'utf8');
    const stdOff = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmpLin,
      stateDir: tmpLin,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true
    });
    assert.equal(stdOff.ok, true);
    assert.deepEqual(stdOff.updated, []);
    assert.equal(fs.readFileSync(stdDesktop, 'utf8'), stdRaw);

    // Dual mode (has CDP) + Sidecar-only mode (no CDP) side-by-side
    const dualDesktop = path.join(appDir, 'antigravity-dual.desktop');
    const sidecarDesktop = path.join(appDir, 'antigravity-sidecar.desktop');
    const dualRaw = '[Desktop Entry]\nName=Antigravity Dual\nExec=/usr/bin/antigravity %U --remote-debugging-port=0\n';
    const sidecarRaw = '[Desktop Entry]\nName=Antigravity Sidecar\nExec=/usr/bin/antigravity %U\n';
    fs.unlinkSync(stdDesktop);
    fs.writeFileSync(dualDesktop, dualRaw, 'utf8');
    fs.writeFileSync(sidecarDesktop, sidecarRaw, 'utf8');

    const linOn = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmpLin,
      stateDir: tmpLin,
      cdpMode: 'preserve',
      proxySpec: proxyOnSpec,
      allowInTest: true
    });
    assert.equal(linOn.ok, true);
    const wrapperContent = fs.readFileSync(linOn.wrapperPath, 'utf8');
    assert.ok(!wrapperContent.includes('--remote-debugging-port=0'), 'preserve wrapper must not hardcode CDP');
    assert.ok(fs.readFileSync(dualDesktop, 'utf8').includes('--remote-debugging-port=0'));
    assert.ok(!fs.readFileSync(sidecarDesktop, 'utf8').includes('--remote-debugging-port=0'));

    // Modify proxy URL: both entries retain original CDP state
    const linMod = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmpLin,
      stateDir: tmpLin,
      cdpMode: 'preserve',
      proxySpec: proxyModifiedSpec,
      allowInTest: true
    });
    assert.equal(linMod.ok, true);
    assert.ok(fs.readFileSync(linMod.wrapperPath, 'utf8').includes('127.0.0.1:7898'));
    assert.ok(fs.readFileSync(dualDesktop, 'utf8').includes('--remote-debugging-port=0'));
    assert.ok(!fs.readFileSync(sidecarDesktop, 'utf8').includes('--remote-debugging-port=0'));

    // Disable proxy: both entries restore exact original Exec=
    const linOff = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmpLin,
      stateDir: tmpLin,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true
    });
    assert.equal(linOff.ok, true);
    assert.equal(fs.readFileSync(dualDesktop, 'utf8'), dualRaw);
    assert.equal(fs.readFileSync(sidecarDesktop, 'utf8'), sidecarRaw);
  } finally {
    fs.rmSync(tmpLin, { recursive: true, force: true });
  }

  // 2) macOS: standard (no launcher created on disable), dual (keeps CDP launcher), sidecar-only (no CDP, removed on disable)
  const tmpMac = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-preserve-mac-'));
  try {
    const macDir = path.join(tmpMac, 'Applications');
    const stateStd = path.join(tmpMac, 'state-std');
    const stdOff = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateStd,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(stdOff.ok, true);
    assert.deepEqual(stdOff.updated, []);
    assert.equal(fs.existsSync(stdOff.appPath), false, 'disabling proxy on macOS must not create launcher when absent');

    // Sidecar-only: no prior launcher -> enable creates proxy-only launcher without CDP -> disable removes it
    const stateSidecar = path.join(tmpMac, 'state-sidecar');
    const sidecarOn = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateSidecar,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOnSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(sidecarOn.ok, true);
    const sidecarScript = fs.readFileSync(path.join(sidecarOn.appPath, 'Contents', 'MacOS', 'launch'), 'utf8');
    assert.ok(sidecarScript.includes('127.0.0.1:7897'));
    assert.ok(!sidecarScript.includes('--remote-debugging-port=0'), 'sidecar-only macOS launcher must not add CDP');

    const sidecarOff = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateSidecar,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(sidecarOff.ok, true);
    assert.equal(fs.existsSync(sidecarOn.appPath), false, 'disabling sidecar-only proxy should remove temporary launcher');

    // Dual mode: existing CDP launcher -> enable adds proxy & keeps CDP -> disable clears proxy & keeps CDP
    const stateDual = path.join(tmpMac, 'state-dual');
    installNativeMacLauncherApp({
      homeDir: tmpMac,
      stateDir: stateDual,
      macLauncherDir: macDir,
      cdpEnabled: true,
      proxySpec: proxyOffSpec,
      sign: false
    });
    const dualOn = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateDual,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOnSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(dualOn.ok, true);
    const dualOnScript = fs.readFileSync(path.join(dualOn.appPath, 'Contents', 'MacOS', 'launch'), 'utf8');
    assert.ok(dualOnScript.includes('--remote-debugging-port=0'));
    assert.ok(dualOnScript.includes('127.0.0.1:7897'));

    const dualOff = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateDual,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(dualOff.ok, true);
    assert.equal(fs.existsSync(dualOn.appPath), true, 'dual mode launcher must remain after disabling proxy');
    const dualOffScript = fs.readFileSync(path.join(dualOn.appPath, 'Contents', 'MacOS', 'launch'), 'utf8');
    assert.ok(dualOffScript.includes('--remote-debugging-port=0'), 'dual mode launcher must retain CDP');
    assert.ok(!dualOffScript.includes('--proxy-server='));

    // Second disable on clean dual launcher is a no-op
    const dualOffAgain = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmpMac,
      stateDir: stateDual,
      macLauncherDir: macDir,
      cdpMode: 'preserve',
      proxySpec: proxyOffSpec,
      allowInTest: true,
      sign: false
    });
    assert.equal(dualOffAgain.ok, true);
    assert.deepEqual(dualOffAgain.updated, []);
  } finally {
    fs.rmSync(tmpMac, { recursive: true, force: true });
  }

  // 3) Windows: isolated shortcut directory (never touches real host shortcuts or registry)
  if (process.platform === 'win32') {
    const tmpWin = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-preserve-win-'));
    try {
      const lnkDir = path.join(tmpWin, 'shortcuts');
      fs.mkdirSync(lnkDir, { recursive: true });
      const fakeExe = path.join(tmpWin, 'Antigravity.exe');
      fs.writeFileSync(fakeExe, '', 'utf8');
      const dualLnk = path.join(lnkDir, 'Dual.lnk');
      const sidecarLnk = path.join(lnkDir, 'Sidecar.lnk');
      const untouchedLnk = path.join(lnkDir, 'Standard.lnk');

      const createScript = [
        '$ws = New-Object -ComObject WScript.Shell',
        `$s1 = $ws.CreateShortcut('${dualLnk.replace(/'/g, "''")}')`,
        `$s1.TargetPath = '${fakeExe.replace(/'/g, "''")}'`,
        `$s1.Arguments = '--remote-debugging-port=0 --user-flag=dual'`,
        '$s1.Save()',
        `$s2 = $ws.CreateShortcut('${sidecarLnk.replace(/'/g, "''")}')`,
        `$s2.TargetPath = '${fakeExe.replace(/'/g, "''")}'`,
        `$s2.Arguments = '--user-flag=sidecar'`,
        '$s2.Save()',
        `$s3 = $ws.CreateShortcut('${untouchedLnk.replace(/'/g, "''")}')`,
        `$s3.TargetPath = '${fakeExe.replace(/'/g, "''")}'`,
        `$s3.Arguments = '--user-flag=std'`,
        '$s3.Save()'
      ].join('\n');
      const mkRes = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', createScript], {
        encoding: 'utf8',
        windowsHide: true
      });
      assert.equal(mkRes.status, 0, mkRes.stderr);

      const readLnk = (p) => {
        const r = spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          `$ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut('${p.replace(/'/g, "''")}'); @{ target=$sc.TargetPath; args=$sc.Arguments } | ConvertTo-Json -Compress`
        ], { encoding: 'utf8', windowsHide: true });
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(r.stdout.trim());
      };

      const runIsolatedPatch = (stateDir, cdpMode, proxySpec) => {
        const res = configureDesktopLaunchEntries({
          platform: 'win32',
          stateDir,
          execPath: fakeExe,
          cdpMode,
          proxySpec,
          allowInTest: true,
          _runPowerShell: (psScript, psEnv) => {
            const scoped = scopeAndAssertIsolatedWindowsPatchPsScript(psScript, {
              scanDirReplacement: `Add-ScanDir '${lnkDir.replace(/'/g, "''")}' $false $false`,
              mockRunKey: 'HKCU:\\Software\\AntigravityContextMeter_NonExistent_TestKey'
            });
            const execRes = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped], {
              encoding: 'utf8',
              windowsHide: true,
              env: psEnv
            });
            assert.equal(execRes.status, 0, execRes.stderr);
            return execRes.stdout;
          }
        });
        return res;
      };

      // Standard: untouched shortcuts must stay byte-identical on disable
      const untouchedBefore = fs.readFileSync(untouchedLnk);
      const winStdOff = runIsolatedPatch(path.join(tmpWin, 'state-std'), 'preserve', proxyOffSpec);
      assert.equal(winStdOff.ok, true);
      assert.deepEqual(winStdOff.updated, []);
      assert.equal(Buffer.compare(fs.readFileSync(untouchedLnk), untouchedBefore), 0);

      // Dual & Sidecar-only: wrap on enable, restore on disable preserving exact CDP flag
      const stateWin = path.join(tmpWin, 'state-win');
      const winOn = runIsolatedPatch(stateWin, 'preserve', proxyOnSpec);
      assert.equal(winOn.ok, true);
      assert.ok(readLnk(dualLnk).target.toLowerCase().endsWith('wscript.exe'));
      assert.ok(readLnk(sidecarLnk).target.toLowerCase().endsWith('wscript.exe'));
      const winCfg = JSON.parse(fs.readFileSync(path.join(stateWin, 'launchers', 'launch-config.json'), 'utf8'));
      assert.equal(winCfg.cdpMode, 'preserve');
      assert.equal(winCfg.cdpEnabled, false);
      const winRecs = JSON.parse(fs.readFileSync(path.join(stateWin, 'launchers', 'shortcut-records.json'), 'utf8'));
      const recValues = Object.values(winRecs);
      const dualRec = recValues.find(r => r.lnkPath === dualLnk);
      const sidecarRec = recValues.find(r => r.lnkPath === sidecarLnk);
      assert.equal(dualRec.hadManagedCdp, true);
      assert.equal(sidecarRec.hadManagedCdp, false);

      const winOff = runIsolatedPatch(stateWin, 'preserve', proxyOffSpec);
      assert.equal(winOff.ok, true);
      const dualRestored = readLnk(dualLnk);
      const sidecarRestored = readLnk(sidecarLnk);
      assert.equal(dualRestored.target.toLowerCase(), fakeExe.toLowerCase());
      assert.equal(dualRestored.args, '--remote-debugging-port=0 --user-flag=dual');
      assert.equal(sidecarRestored.target.toLowerCase(), fakeExe.toLowerCase());
      assert.equal(sidecarRestored.args, '--user-flag=sidecar');
    } finally {
      fs.rmSync(tmpWin, { recursive: true, force: true });
    }
  }

  // 4) live-host wiring: standard mode never touches launcher on enable; all modes pass cdpMode='preserve'
  const tmpHost = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-preserve-host-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_STATE_DIR = tmpHost;
  process.env.AG_METER_TEST_MODE = '1';
  const { server: mockProxy, port: proxyPort } = await startMockHttpProxyServer();
  let stdSrv = null;
  let pluginSrv = null;
  try {
    const stdCalls = [];
    stdSrv = http.createServer(createLiveRequestHandler({
      secret: 'test-token-225',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      nativeSidecarMode: false,
      onConfigureLauncher: async (spec) => { stdCalls.push(spec); return { ok: true }; }
    }));
    await new Promise(r => stdSrv.listen(0, '127.0.0.1', r));
    const stdPort = stdSrv.address().port;

    const stdEnable = await postJson(stdPort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `http://127.0.0.1:${proxyPort}` }
    });
    assert.equal(stdEnable.ok, true);
    assert.equal(stdCalls.length, 0, 'standard mode proxy enable must not modify shortcuts');

    const stdDisable = await postJson(stdPort, '/toggle-module', {
      name: 'proxy',
      enable: false,
      opts: {}
    });
    assert.equal(stdDisable.ok, true);
    assert.equal(stdCalls.length, 1);
    assert.equal(stdCalls[0].cdpMode, 'preserve');
    assert.equal(stdCalls[0].cdpEnabled, undefined);

    const pluginCalls = [];
    pluginSrv = http.createServer(createLiveRequestHandler({
      secret: 'test-token-225',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      nativeSidecarMode: true,
      getNativeBridgeState: () => ({ mountMode: 'sidecar-only' }),
      onConfigureLauncher: async (spec) => { pluginCalls.push(spec); return { ok: true }; }
    }));
    await new Promise(r => pluginSrv.listen(0, '127.0.0.1', r));
    const pluginPort = pluginSrv.address().port;

    const pEnable = await postJson(pluginPort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `http://127.0.0.1:${proxyPort}` }
    });
    assert.equal(pEnable.ok, true);
    const pDisable = await postJson(pluginPort, '/toggle-module', {
      name: 'proxy',
      enable: false,
      opts: {}
    });
    assert.equal(pDisable.ok, true);
    assert.equal(pluginCalls.length, 2);
    assert.equal(pluginCalls[0].cdpMode, 'preserve');
    assert.equal(pluginCalls[1].cdpMode, 'preserve');
  } finally {
    if (stdSrv) await new Promise(r => stdSrv.close(r));
    if (pluginSrv) await new Promise(r => pluginSrv.close(r));
    await new Promise(r => mockProxy.close(r));
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir; else delete process.env.AG_METER_STATE_DIR;
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode; else delete process.env.AG_METER_TEST_MODE;
    fs.rmSync(tmpHost, { recursive: true, force: true });
  }

  // 5) CLI proxy:enable / proxy:set / proxy:disable never pass hardcoded cdpEnabled: true
  const runCliAsync = (cliArgs, env) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'cli.js'), ...cliArgs], {
      cwd: path.resolve(__dirname, '..'),
      windowsHide: true,
      env
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d.toString(); });
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  const { server: cliMockProxy, port: cliProxyPort } = await startMockHttpProxyServer();
  const tmpCli = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-preserve-cli-'));
  try {
    const cliEnv = { ...process.env, AG_METER_STATE_DIR: tmpCli, AG_METER_TEST_MODE: '1' };
    const fakeAsarPath = path.join(tmpCli, 'no-asar', 'app.asar');
    const enRes = await runCliAsync(['proxy:enable', '--path', fakeAsarPath, '--proxy-url', `http://127.0.0.1:${cliProxyPort}`], cliEnv);
    assert.equal(enRes.status, 0, enRes.stderr || enRes.stdout);
    const setRes = await runCliAsync(['proxy:set', `http://127.0.0.1:${cliProxyPort}`, '--path', fakeAsarPath], cliEnv);
    assert.equal(setRes.status, 0, setRes.stderr || setRes.stdout);
    const disRes = await runCliAsync(['proxy:disable', '--path', fakeAsarPath], cliEnv);
    assert.equal(disRes.status, 0, disRes.stderr || disRes.stdout);
    const meterMainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
    const cliSrc = fs.readFileSync(path.join(__dirname, '..', 'cli.js'), 'utf8');
    const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
    assert.ok(!/configureDesktopLaunchEntries\(\s*\{\s*cdpEnabled:\s*true/.test(meterMainSrc));
    assert.ok(!/configureDesktopLaunchEntries\(\s*\{\s*cdpEnabled:\s*true/.test(cliSrc));
    assert.ok(!/onConfigureLauncher\(\s*\{\s*cdpEnabled,\s*proxySpec\s*\}\s*\)/.test(liveHostSrc.slice(liveHostSrc.indexOf("if (mod === 'proxy')"), liveHostSrc.indexOf("if (req.url === '/runtime-info')"))));
  } finally {
    await new Promise(r => cliMockProxy.close(r));
    fs.rmSync(tmpCli, { recursive: true, force: true });
  }
});

test('Windows HKCU Run login entry preserves origValue arguments across proxy enable and disable', () => {
  if (process.platform !== 'win32') return;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-run-origvalue-'));
  try {
    const recordsPath = path.join(tmpDir, 'shortcut-records.json');
    const regStorePath = path.join(tmpDir, 'mock-run-reg.json');
    const fakeExe = path.join(tmpDir, 'Antigravity.exe');
    const fakeVbs = path.join(tmpDir, 'ag-context-meter-launch.vbs');
    const origRunValue = `"${fakeExe}" --hidden --profile=work --remote-debugging-port=9222`;
    const origSidecarRunValue = `"${fakeExe}" --minimized --flag=keep`;
    fs.writeFileSync(regStorePath, JSON.stringify({
      AntigravityWork: origRunValue,
      AntigravitySidecar: origSidecarRunValue
    }, null, 2), 'utf8');

    const runMockedPs = ({ proxyEnable, cdpMode }) => {
      const baseScript = buildWindowsShortcutPatchPsScript();
      const mockRunKey = 'HKCU:\\Software\\AntigravityContextMeter_Mock_Run';
      const mockPrelude = `
$script:__mockRegFile = '${regStorePath.replace(/'/g, "''")}'
$script:__mockRunKey = '${mockRunKey}'
function Test-Path {
  param([string]$Path, [string]$LiteralPath, [string]$PathType)
  if ($Path -eq $script:__mockRunKey -or $LiteralPath -eq $script:__mockRunKey) { return $true }
  if ($LiteralPath) {
    if ($PathType) { return Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath -PathType $PathType }
    return Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath
  }
  if ($PathType) { return Microsoft.PowerShell.Management\\Test-Path -Path $Path -PathType $PathType }
  return Microsoft.PowerShell.Management\\Test-Path -Path $Path
}
function Get-ItemProperty {
  param([string]$Path)
  if ($Path -eq $script:__mockRunKey) {
    $raw = [System.IO.File]::ReadAllText($script:__mockRegFile, [System.Text.Encoding]::UTF8)
    return ($raw | ConvertFrom-Json)
  }
  return Microsoft.PowerShell.Management\\Get-ItemProperty -Path $Path
}
function Set-ItemProperty {
  param([string]$Path, [string]$Name, [object]$Value)
  if ($Path -eq $script:__mockRunKey) {
    $raw = [System.IO.File]::ReadAllText($script:__mockRegFile, [System.Text.Encoding]::UTF8)
    $obj = $raw | ConvertFrom-Json
    $map = @{}
    foreach ($p in $obj.PSObject.Properties) { $map[$p.Name] = [string]$p.Value }
    $map[$Name] = [string]$Value
    [System.IO.File]::WriteAllText($script:__mockRegFile, ($map | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding($false)))
    return
  }
  Microsoft.PowerShell.Management\\Set-ItemProperty -Path $Path -Name $Name -Value $Value
}
`;
      const scoped = mockPrelude + '\n' + scopeAndAssertIsolatedWindowsPatchPsScript(baseScript, {
        scanDirReplacement: '# scanDirs intentionally empty in isolated mock registry test',
        mockRunKey
      });
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped], {
        encoding: 'utf8',
        windowsHide: true,
        env: {
          ...process.env,
          AG_LAUNCHER_CDP_MODE: cdpMode,
          AG_LAUNCHER_CDP_ENABLE: cdpMode === 'enable' ? '1' : '0',
          AG_LAUNCHER_LEGACY_CDP_ENABLE: '0',
          AG_LAUNCHER_PROXY_ENABLE: proxyEnable ? '1' : '0',
          AG_LAUNCHER_PROXY_VBS: proxyEnable ? fakeVbs : '',
          AG_LAUNCHER_RECORDS_PATH: recordsPath,
          AG_LAUNCHER_TARGET_EXE: fakeExe
        }
      });
      assert.equal(r.status, 0, r.stderr || r.stdout);
      return JSON.parse(r.stdout.trim());
    };

    // 1) Enable proxy: writes origValue into shortcut-records.json and wraps mocked HKCU\Run values
    const onRes = runMockedPs({ proxyEnable: true, cdpMode: 'preserve' });
    assert.equal(onRes.ok, true);
    const wrappedReg = JSON.parse(fs.readFileSync(regStorePath, 'utf8'));
    assert.ok(wrappedReg.AntigravityWork.includes('ag-context-meter-launch.vbs'));
    assert.ok(wrappedReg.AntigravitySidecar.includes('ag-context-meter-launch.vbs'));
    const savedRecs = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
    assert.equal(savedRecs['HKCU\\Run\\AntigravityWork']?.origValue, origRunValue);
    assert.equal(savedRecs['HKCU\\Run\\AntigravitySidecar']?.origValue, origSidecarRunValue);

    // 2) Modify/re-run proxy while enabled (also verify legacy .lnk record without origValue is preserved)
    savedRecs.legacyLnkId = {
      lnkPath: 'C:\\Legacy\\Antigravity.lnk',
      targetPath: fakeExe,
      arguments: '--legacy-flag',
      workingDirectory: tmpDir,
      iconLocation: `${fakeExe},0`
    };
    fs.writeFileSync(recordsPath, JSON.stringify(savedRecs, null, 2), 'utf8');
    const midRes = runMockedPs({ proxyEnable: true, cdpMode: 'preserve' });
    assert.equal(midRes.ok, true);

    // 3) Disable proxy: must read origValue from shortcut-records.json and restore full original arguments
    const offRes = runMockedPs({ proxyEnable: false, cdpMode: 'preserve' });
    assert.equal(offRes.ok, true);
    const restoredReg = JSON.parse(fs.readFileSync(regStorePath, 'utf8'));
    assert.equal(restoredReg.AntigravityWork, origRunValue);
    assert.equal(restoredReg.AntigravitySidecar, origSidecarRunValue);

    // Legacy .lnk record remains intact after Run entries are restored and cleaned
    const finalRecs = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
    assert.equal(finalRecs.legacyLnkId?.arguments, '--legacy-flag');
    assert.equal(finalRecs['HKCU\\Run\\AntigravityWork'], undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('proxy health check supports SOCKS5 auth, slow/502 upstream, 407, closed port, https mismatch, and never leaks passwords', async () => {
  const EXPECTED_USER = 'alice/dev';
  const EXPECTED_PASS = 'Secr@t:Pass#99';
  const WRONG_PASS = 'WrongP@ss77';
  const ENC_USER = encodeURIComponent(EXPECTED_USER);
  const ENC_PASS = encodeURIComponent(EXPECTED_PASS);
  const ENC_WRONG = encodeURIComponent(WRONG_PASS);

  // 1) Mock SOCKS5 server requiring RFC 1929 username/password auth
  const socksAuthSrv = net.createServer((sock) => {
    let stage = 'greeting';
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nMethods = buf[1];
        if (buf.length < 2 + nMethods) return;
        const methods = buf.subarray(2, 2 + nMethods);
        buf = buf.subarray(2 + nMethods);
        if (methods.includes(0x02)) {
          stage = 'auth';
          sock.write(Buffer.from([0x05, 0x02]));
        } else {
          sock.write(Buffer.from([0x05, 0xff]));
          sock.end();
        }
        return;
      }
      if (stage === 'auth') {
        if (buf.length < 2) return;
        const uLen = buf[1];
        if (buf.length < 2 + uLen + 1) return;
        const pLen = buf[2 + uLen];
        if (buf.length < 3 + uLen + pLen) return;
        const u = buf.subarray(2, 2 + uLen).toString('utf8');
        const p = buf.subarray(3 + uLen, 3 + uLen + pLen).toString('utf8');
        buf = buf.subarray(3 + uLen + pLen);
        if (u === EXPECTED_USER && p === EXPECTED_PASS) {
          stage = 'connect';
          sock.write(Buffer.from([0x01, 0x00]));
        } else {
          sock.write(Buffer.from([0x01, 0x01]));
          sock.end();
        }
        return;
      }
      if (stage === 'connect') {
        if (buf.length < 5) return;
        stage = 'http';
        buf = Buffer.alloc(0);
        sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 80]));
        return;
      }
      if (stage === 'http') {
        sock.write('HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n');
        sock.end();
      }
    });
  });
  await new Promise((r) => socksAuthSrv.listen(0, '127.0.0.1', r));
  const socksPort = socksAuthSrv.address().port;

  // 2) Mock slow-upstream HTTP proxy (accepts TCP immediately, delays CONNECT response past probe timeout)
  const slowTimers = new Set();
  const slowSockets = new Set();
  const trackSlowSocket = (sock) => {
    if (!sock) return;
    slowSockets.add(sock);
    sock.once('close', () => slowSockets.delete(sock));
  };
  const slowProxySrv = http.createServer((_req, res) => {
    trackSlowSocket(res.socket);
    const t = setTimeout(() => {
      slowTimers.delete(t);
      try { res.writeHead(204); res.end(); } catch { }
    }, 6000);
    t.unref();
    slowTimers.add(t);
  });
  slowProxySrv.on('connection', trackSlowSocket);
  slowProxySrv.on('connect', (_req, clientSocket) => {
    trackSlowSocket(clientSocket);
    const t = setTimeout(() => {
      slowTimers.delete(t);
      try {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        clientSocket.end();
      } catch { }
    }, 6000);
    t.unref();
    slowTimers.add(t);
  });
  await new Promise((r) => slowProxySrv.listen(0, '127.0.0.1', r));
  const slowPort = slowProxySrv.address().port;

  // 3) Mock 502 HTTP proxy (proxy port healthy, upstream unavailable)
  const badGwSrv = http.createServer((_req, res) => {
    res.writeHead(502);
    res.end();
  });
  badGwSrv.on('connect', (_req, clientSocket) => {
    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
    clientSocket.end();
  });
  await new Promise((r) => badGwSrv.listen(0, '127.0.0.1', r));
  const badGwPort = badGwSrv.address().port;

  // 4) Mock 407 HTTP proxy (requires Basic Proxy-Authorization)
  const expectedAuthHeader = `Basic ${Buffer.from(`${EXPECTED_USER}:${EXPECTED_PASS}`).toString('base64')}`;
  const auth407Srv = http.createServer((req, res) => {
    if (req.headers['proxy-authorization'] === expectedAuthHeader) {
      res.writeHead(204);
      res.end();
    } else {
      res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="proxy"' });
      res.end();
    }
  });
  auth407Srv.on('connect', (req, clientSocket) => {
    if (req.headers['proxy-authorization'] === expectedAuthHeader) {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    } else {
      clientSocket.write('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="proxy"\r\n\r\n');
    }
    clientSocket.end();
  });
  await new Promise((r) => auth407Srv.listen(0, '127.0.0.1', r));
  const auth407Port = auth407Srv.address().port;

  // 5) Guaranteed closed port
  const closedSrv = net.createServer();
  await new Promise((r) => closedSrv.listen(0, '127.0.0.1', r));
  const closedPort = closedSrv.address().port;
  await new Promise((r) => closedSrv.close(r));

  // 6) Plain HTTP proxy for https:// mistype test
  const { server: plainHttpSrv, port: plainHttpPort } = await startMockHttpProxyServer();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-proxy-health-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_STATE_DIR = tmpDir;
  process.env.AG_METER_TEST_MODE = '1';
  let liveSrv = null;

  try {
    const initialCfg = loadModulesConfig();
    initialCfg.modules.proxy.enabled = false;
    initialCfg.modules.proxy.proxyUrl = 'http://127.0.0.1:7897';
    saveModulesConfig(initialCfg);

    liveSrv = http.createServer(createLiveRequestHandler({
      secret: 'test-token-225',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      nativeSidecarMode: true,
      onConfigureLauncher: async (spec) => ({ ok: true, spec })
    }));
    await new Promise((r) => liveSrv.listen(0, '127.0.0.1', r));
    const livePort = liveSrv.address().port;

    const assertNoPasswordLeak = (obj) => {
      const s = JSON.stringify(obj);
      assert.ok(!s.includes(EXPECTED_PASS), 'response must not leak raw password');
      assert.ok(!s.includes(ENC_PASS), 'response must not leak encoded password');
      assert.ok(!s.includes(WRONG_PASS), 'response must not leak wrong password');
      assert.ok(!s.includes(ENC_WRONG), 'response must not leak encoded wrong password');
    };

    // Case A: SOCKS5 auth missing credentials -> proxy_auth_required (not port unreachable)
    const socksNoAuth = await testProxyHealth(`socks5://127.0.0.1:${socksPort}`, { connectOnly: true, timeout: 1500 });
    assert.equal(socksNoAuth.proxyReachable, true);
    assert.equal(socksNoAuth.authFailed, true);
    assert.equal(socksNoAuth.errorCode, 'proxy_auth_required');

    // Case B: SOCKS5 wrong password -> proxy_auth_failed, blocked on enable, no password leak
    const socksWrongUrl = `socks5://${ENC_USER}:${ENC_WRONG}@127.0.0.1:${socksPort}`;
    const socksWrongProbe = await testProxyHealth(socksWrongUrl, { connectOnly: true, timeout: 1500 });
    assert.equal(socksWrongProbe.proxyReachable, true);
    assert.equal(socksWrongProbe.authFailed, true);
    assert.equal(socksWrongProbe.errorCode, 'proxy_auth_failed');
    assertNoPasswordLeak(socksWrongProbe);

    const socksWrongEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: socksWrongUrl }
    });
    assert.equal(socksWrongEnable.ok, false);
    assert.equal(socksWrongEnable.status, 'proxy_auth_failed');
    assert.equal(socksWrongEnable.errorCode, 'proxy_auth_failed');
    assertNoPasswordLeak(socksWrongEnable);
    assert.equal(loadModulesConfig().modules.proxy.enabled, false);

    // Case C: SOCKS5 right password (URL-encoded) -> succeeds both connectOnly and full check, no password leak
    const socksOkUrl = `socks5://${ENC_USER}:${ENC_PASS}@127.0.0.1:${socksPort}`;
    const socksOkProbe = await testProxyHealth(socksOkUrl, { timeout: 2000 });
    assert.equal(socksOkProbe.configValid, true);
    assert.equal(socksOkProbe.proxyReachable, true);
    assert.equal(socksOkProbe.internetReachable, true);
    assert.equal(socksOkProbe.authFailed, false);
    assertNoPasswordLeak(socksOkProbe);

    const socksOkEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: socksOkUrl }
    });
    assert.equal(socksOkEnable.ok, true);
    assertNoPasswordLeak(socksOkEnable);
    assert.equal(loadModulesConfig().modules.proxy.enabled, true);

    // Case D: Slow upstream HTTP proxy -> proxyReachable=true, upstreamSlow=true, allowed to enable with warning
    const slowProbe = await testProxyHealth(`http://127.0.0.1:${slowPort}`, { connectOnly: true, timeout: 400 });
    assert.equal(slowProbe.proxyReachable, true);
    assert.equal(slowProbe.upstreamSlow, true);
    assert.equal(slowProbe.warningCode, 'proxy_upstream_slow');

    const slowEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `http://127.0.0.1:${slowPort}` }
    });
    assert.equal(slowEnable.ok, true);
    assert.equal(slowEnable.warningCode, 'proxy_upstream_slow');
    assert.match(slowEnable.messageCode, /^proxy_enabled_upstream_slow_/);

    // Case E: 502 HTTP proxy -> proxyReachable=true, upstreamError=true, allowed to enable with warning
    const badGwProbe = await testProxyHealth(`http://127.0.0.1:${badGwPort}`, { connectOnly: true, timeout: 1500 });
    assert.equal(badGwProbe.proxyReachable, true);
    assert.equal(badGwProbe.upstreamError, true);
    assert.equal(badGwProbe.httpStatus, 502);
    assert.equal(badGwProbe.warningCode, 'proxy_upstream_unreachable');

    const badGwEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `http://127.0.0.1:${badGwPort}` }
    });
    assert.equal(badGwEnable.ok, true);
    assert.equal(badGwEnable.warningCode, 'proxy_upstream_unreachable');
    assert.match(badGwEnable.messageCode, /^proxy_enabled_upstream_unreachable_/);

    // Case F: 407 HTTP proxy -> requires auth / auth failed -> rejected; valid creds -> allowed
    const h407NoCred = await testProxyHealth(`http://127.0.0.1:${auth407Port}`, { connectOnly: true, timeout: 1500 });
    assert.equal(h407NoCred.proxyReachable, true);
    assert.equal(h407NoCred.authFailed, true);
    assert.equal(h407NoCred.httpStatus, 407);
    assert.equal(h407NoCred.errorCode, 'proxy_auth_required');

    const h407Wrong = await testProxyHealth(`http://${ENC_USER}:${ENC_WRONG}@127.0.0.1:${auth407Port}`, { connectOnly: true, timeout: 1500 });
    assert.equal(h407Wrong.authFailed, true);
    assert.equal(h407Wrong.httpStatus, 407);
    assert.equal(h407Wrong.errorCode, 'proxy_auth_failed');
    assertNoPasswordLeak(h407Wrong);

    const h407Ok = await testProxyHealth(`http://${ENC_USER}:${ENC_PASS}@127.0.0.1:${auth407Port}`, { timeout: 1500 });
    assert.equal(h407Ok.proxyReachable, true);
    assert.equal(h407Ok.internetReachable, true);
    assert.equal(h407Ok.authFailed, false);
    assertNoPasswordLeak(h407Ok);

    // Case G: Closed port -> rejected, preserves previous proxyUrl
    const prevSavedUrl = loadModulesConfig().modules.proxy.proxyUrl;
    const closedEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `http://127.0.0.1:${closedPort}` }
    });
    assert.equal(closedEnable.ok, false);
    assert.equal(closedEnable.status, 'proxy_unreachable');
    assert.equal(closedEnable.errorCode, 'proxy_port_unreachable');
    assert.equal(loadModulesConfig().modules.proxy.proxyUrl, prevSavedUrl);

    // Case H: https:// mistyped for plain HTTP proxy with password -> rejected, suggests http:// without password
    const httpsBadEnable = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: `https://${ENC_USER}:${ENC_PASS}@127.0.0.1:${plainHttpPort}` }
    });
    assert.equal(httpsBadEnable.ok, false);
    assert.equal(httpsBadEnable.protocolMismatch, 'https_to_http');
    assert.equal(httpsBadEnable.errorCode, 'proxy_https_to_http');
    assert.equal(httpsBadEnable.suggestedProxyUrl, `http://127.0.0.1:${plainHttpPort}`);
    assertNoPasswordLeak(httpsBadEnable);
  } finally {
    for (const t of slowTimers) clearTimeout(t);
    slowTimers.clear();
    for (const s of slowSockets) {
      try { s.destroy(); } catch { }
    }
    slowSockets.clear();
    if (liveSrv) {
      try { liveSrv.closeAllConnections?.(); } catch { }
      await new Promise((r) => liveSrv.close(r));
    }
    for (const srv of [slowProxySrv, badGwSrv, auth407Srv, plainHttpSrv]) {
      try { srv.closeAllConnections?.(); } catch { }
    }
    await Promise.all([
      new Promise((r) => socksAuthSrv.close(r)),
      new Promise((r) => slowProxySrv.close(r)),
      new Promise((r) => badGwSrv.close(r)),
      new Promise((r) => auth407Srv.close(r)),
      new Promise((r) => plainHttpSrv.close(r))
    ]);
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir; else delete process.env.AG_METER_STATE_DIR;
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode; else delete process.env.AG_METER_TEST_MODE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('all 20 panel languages localize every proxy status code without Chinese leakage or regex branching', () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');

  // Ensure main.js no longer relies on Chinese regex matching to choose proxy feedback wording
  assert.ok(!/监听\|No-TUN\|完全退出/.test(mainSrc), 'main.js must not branch proxy feedback on Chinese regex');
  assert.ok(!/连接测试通过/.test(mainSrc), 'main.js must not match Chinese proxy success strings');

  const extraBundles = {};
  for (const fname of fs.readdirSync(localesDir)) {
    if (!fname.endsWith('.json')) continue;
    const code = fname.slice(0, -5);
    extraBundles[code] = JSON.parse(fs.readFileSync(path.join(localesDir, fname), 'utf8'));
  }

  const sandbox = {
    window: { __AG_LOCALE_BUNDLES__: extraBundles },
    globalThis: {},
    console,
    Intl,
    URL,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    Math
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;
  vm.runInNewContext(`${i18nSrc}\n;globalThis.__exports = { PANEL_LANGUAGES, PROXY_STATUS_CODE_KEY_MAP, formatProxyStatusMessage, tForLang };`, sandbox);

  const { PANEL_LANGUAGES, PROXY_STATUS_CODE_KEY_MAP, formatProxyStatusMessage, tForLang } = sandbox.__exports;
  assert.equal(PANEL_LANGUAGES.length, 21);

  const samplePayloads = Object.keys(PROXY_STATUS_CODE_KEY_MAP).map((code) => ({
    code,
    payload: {
      messageCode: code,
      errorCode: code,
      messageParams: {
        endpoint: '127.0.0.1:7897',
        url: 'http://127.0.0.1:7897',
        suggestedProxyUrl: 'http://127.0.0.1:7897',
        detectedSystemProxy: code === 'proxy_port_unreachable' ? 'http://127.0.0.1:7890' : null,
        httpStatus: code.includes('upstream_unreachable') ? 502 : null
      }
    }
  }));

  const hanRe = /[\u4e00-\u9fff]/;
  const zhOutputs = new Map();
  for (const { code, payload } of samplePayloads) {
    zhOutputs.set(code, formatProxyStatusMessage(payload, '', 'zh-CN'));
  }
  const zhAuthPort = tForLang('zh-CN', 'settings.proxy.resAuthFailed');

  for (const langObj of PANEL_LANGUAGES) {
    const lang = langObj.code;
    const authPortLabel = tForLang(lang, 'settings.proxy.resAuthFailed');
    assert.ok(authPortLabel && authPortLabel.length > 0, `empty resAuthFailed for ${lang}`);
    if (lang !== 'zh-CN' && lang !== 'zh-TW' && lang !== 'ja') {
      assert.ok(!hanRe.test(authPortLabel), `unexpected Han characters in ${lang} settings.proxy.resAuthFailed: ${authPortLabel}`);
    } else if (lang === 'zh-TW' || lang === 'ja') {
      assert.notEqual(authPortLabel, zhAuthPort, `${lang} settings.proxy.resAuthFailed must not equal Simplified Chinese`);
    }

    for (const { code, payload } of samplePayloads) {
      const rendered = formatProxyStatusMessage(payload, '', lang);
      assert.ok(rendered && rendered.length > 0, `empty message for ${lang} / ${code}`);
      assert.ok(!/\{(?:endpoint|url|suggested|sysProxy)\}/.test(rendered), `unreplaced placeholder in ${lang} / ${code}: ${rendered}`);
      if (lang !== 'zh-CN' && lang !== 'zh-TW' && lang !== 'ja') {
        assert.ok(!hanRe.test(rendered), `unexpected Han characters in ${lang} / ${code}: ${rendered}`);
      } else if (lang === 'zh-TW' || lang === 'ja') {
        assert.notEqual(rendered, zhOutputs.get(code), `${lang} / ${code} must not fall back to Simplified Chinese: ${rendered}`);
      }
    }
  }
});

test('mode switches followed by proxy modify/disable preserve final launch args across Windows shortcuts, Run, Linux, and macOS', () => {
  const proxyP1 = {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7897',
    redactedProxyUrl: 'http://127.0.0.1:7897',
    chromiumBypass: 'localhost;127.0.0.1',
    envNoProxy: 'localhost,127.0.0.1'
  };
  const proxyP2 = {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7898',
    redactedProxyUrl: 'http://127.0.0.1:7898',
    chromiumBypass: 'localhost;127.0.0.1',
    envNoProxy: 'localhost,127.0.0.1'
  };
  const proxyOff = { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' };

  function tokenizeCmd(raw) {
    const out = [];
    const s = String(raw || '').trim();
    let cur = '';
    let quote = '';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === quote) quote = '';
        else cur += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (cur) { out.push(cur); cur = ''; }
      } else {
        cur += ch;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  function hasManagedCdp(args) {
    return args.includes('--remote-debugging-port=0');
  }
  function hasCustomCdp9222(args) {
    return args.includes('--remote-debugging-port=9222');
  }
  function hasProxyArg(args, url) {
    return args.includes(`--proxy-server=${url}`);
  }

  // 1) Windows: real .lnk + mocked HKCU\Run + real ag-context-meter-launch.mjs spawn capture
  if (process.platform === 'win32') {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-matrix-win-'));
    const spawnProbePath = path.join(tmpRoot, 'capture-spawn-loader.mjs');
    fs.writeFileSync(spawnProbePath, [
      "import { registerHooks } from 'node:module';",
      "registerHooks({",
      "  load(url, context, nextLoad) {",
      "    if (url === 'node:child_process') {",
      "      return {",
      "        format: 'module',",
      "        shortCircuit: true,",
      "        source: `export function spawn(cmd, args, opts) { process.stdout.write(JSON.stringify({ cmd, args, proxyEnv: opts?.env?.HTTP_PROXY || '' })); return { unref() {} }; } export function spawnSync() { return { status: 0, stdout: '', stderr: '' }; }`",
      "      };",
      "    }",
      "    return nextLoad(url, context);",
      "  }",
      "});"
    ].join('\n'), 'utf8');

    const runRunnerCapture = (runnerPath, passArgs) => {
      const r = spawnSync(process.execPath, ['--import', require('node:url').pathToFileURL(spawnProbePath).href, runnerPath, ...passArgs], {
        encoding: 'utf8',
        windowsHide: true
      });
      assert.equal(r.status, 0, `runner capture failed: ${r.stderr || r.stdout}`);
      return JSON.parse(r.stdout.trim());
    };

    const createWinHarness = (caseName, initArgs) => {
      const caseDir = path.join(tmpRoot, caseName);
      const lnkDir = path.join(caseDir, 'shortcuts');
      const stateDir = path.join(caseDir, 'state');
      const regStorePath = path.join(caseDir, 'mock-run-reg.json');
      const fakeExe = path.join(caseDir, 'Antigravity.exe');
      fs.mkdirSync(lnkDir, { recursive: true });
      fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync(fakeExe, '', 'utf8');
      const lnkPath = path.join(lnkDir, 'App.lnk');
      const createPs = [
        '$ws = New-Object -ComObject WScript.Shell',
        `$sc = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}')`,
        `$sc.TargetPath = '${fakeExe.replace(/'/g, "''")}'`,
        `$sc.Arguments = '${String(initArgs || '').replace(/'/g, "''")}'`,
        '$sc.Save()'
      ].join('\n');
      const mk = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', createPs], {
        encoding: 'utf8',
        windowsHide: true
      });
      assert.equal(mk.status, 0, mk.stderr);
      const origRunCmd = initArgs ? `"${fakeExe}" ${initArgs}` : `"${fakeExe}"`;
      fs.writeFileSync(regStorePath, JSON.stringify({ AntigravityLogin: origRunCmd }, null, 2), 'utf8');

      const readLnk = () => {
        const r = spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          `$ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}'); @{ target=$sc.TargetPath; args=$sc.Arguments } | ConvertTo-Json -Compress`
        ], { encoding: 'utf8', windowsHide: true });
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(r.stdout.trim());
      };

      const applyStep = (cdpMode, proxySpec) => {
        return configureDesktopLaunchEntries({
          platform: 'win32',
          stateDir,
          execPath: fakeExe,
          cdpMode,
          proxySpec,
          allowInTest: true,
          _runPowerShell: (psScript, psEnv) => {
            const mockPrelude = `
$script:__mockRegFile = '${regStorePath.replace(/'/g, "''")}'
$script:__mockRunKey = 'HKCU:\\Software\\AntigravityContextMeter_Mock_Run'
function Test-Path {
  param([string]$Path, [string]$LiteralPath, [string]$PathType)
  if ($Path -eq $script:__mockRunKey -or $LiteralPath -eq $script:__mockRunKey) { return $true }
  if ($LiteralPath) {
    if ($PathType) { return Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath -PathType $PathType }
    return Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath
  }
  if ($PathType) { return Microsoft.PowerShell.Management\\Test-Path -Path $Path -PathType $PathType }
  return Microsoft.PowerShell.Management\\Test-Path -Path $Path
}
function Get-ItemProperty {
  param([string]$Path)
  if ($Path -eq $script:__mockRunKey) {
    $raw = [System.IO.File]::ReadAllText($script:__mockRegFile, [System.Text.Encoding]::UTF8)
    return ($raw | ConvertFrom-Json)
  }
  return Microsoft.PowerShell.Management\\Get-ItemProperty -Path $Path
}
function Set-ItemProperty {
  param([string]$Path, [string]$Name, [object]$Value)
  if ($Path -eq $script:__mockRunKey) {
    $raw = [System.IO.File]::ReadAllText($script:__mockRegFile, [System.Text.Encoding]::UTF8)
    $obj = $raw | ConvertFrom-Json
    $map = @{}
    foreach ($p in $obj.PSObject.Properties) { $map[$p.Name] = [string]$p.Value }
    $map[$Name] = [string]$Value
    [System.IO.File]::WriteAllText($script:__mockRegFile, ($map | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding($false)))
    return
  }
  Microsoft.PowerShell.Management\\Set-ItemProperty -Path $Path -Name $Name -Value $Value
}
`;
            const scoped = mockPrelude + '\n' + scopeAndAssertIsolatedWindowsPatchPsScript(psScript, {
              scanDirReplacement: `Add-ScanDir '${lnkDir.replace(/'/g, "''")}' $false $false`,
              mockRunKey: 'HKCU:\\Software\\AntigravityContextMeter_Mock_Run'
            });
            const execRes = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped], {
              encoding: 'utf8',
              windowsHide: true,
              env: psEnv
            });
            assert.equal(execRes.status, 0, execRes.stderr || execRes.stdout);
            return execRes.stdout;
          }
        });
      };

      const resolveFinalLaunch = () => {
        const runnerPath = path.join(stateDir, 'launchers', 'ag-context-meter-launch.mjs');
        const lnk = readLnk();
        let lnkFinalArgs;
        if (lnk.target.toLowerCase().endsWith('wscript.exe')) {
          const tokens = tokenizeCmd(lnk.args);
          const vbsIdx = tokens.findIndex(t => t.toLowerCase().endsWith('ag-context-meter-launch.vbs'));
          assert.ok(vbsIdx >= 0, `expected vbs in lnk args: ${lnk.args}`);
          const cap = runRunnerCapture(runnerPath, tokens.slice(vbsIdx + 1));
          assert.equal(cap.cmd.toLowerCase(), fakeExe.toLowerCase());
          lnkFinalArgs = cap.args;
        } else {
          assert.equal(lnk.target.toLowerCase(), fakeExe.toLowerCase());
          lnkFinalArgs = tokenizeCmd(lnk.args);
        }

        const regObj = JSON.parse(fs.readFileSync(regStorePath, 'utf8'));
        const runVal = regObj.AntigravityLogin;
        let runFinalArgs;
        if (runVal.toLowerCase().includes('ag-context-meter-launch.vbs')) {
          const tokens = tokenizeCmd(runVal);
          const vbsIdx = tokens.findIndex(t => t.toLowerCase().endsWith('ag-context-meter-launch.vbs'));
          assert.ok(vbsIdx >= 0, `expected vbs in Run value: ${runVal}`);
          const cap = runRunnerCapture(runnerPath, tokens.slice(vbsIdx + 1));
          assert.equal(cap.cmd.toLowerCase(), fakeExe.toLowerCase());
          runFinalArgs = cap.args;
        } else {
          const tokens = tokenizeCmd(runVal);
          assert.equal(tokens[0].toLowerCase(), fakeExe.toLowerCase());
          runFinalArgs = tokens.slice(1);
        }
        return { lnkFinalArgs, runFinalArgs, lnk, runVal };
      };

      return { stateDir, lnkPath, fakeExe, applyStep, resolveFinalLaunch };
    };

    try {
      // Seq 1: enable + proxyOn -> modify (preserve) -> disable proxy (preserve)
      const s1 = createWinHarness('seq1', '--user-flag=s1');
      s1.applyStep('enable', proxyP1);
      let st = s1.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq1 step1 lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasProxyArg(st.lnkFinalArgs, proxyP1.proxyUrl), true);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq1 step1 run: ${st.runFinalArgs}`);
      assert.ok(st.runFinalArgs.includes('--user-flag=s1'), `seq1 step1 run keeps user flag: ${st.runFinalArgs}`);

      s1.applyStep('preserve', proxyP2);
      st = s1.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq1 modify lnk must keep CDP: ${st.lnkFinalArgs}`);
      assert.equal(hasProxyArg(st.lnkFinalArgs, proxyP2.proxyUrl), true);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq1 modify run must keep CDP: ${st.runFinalArgs}`);
      assert.equal(hasProxyArg(st.runFinalArgs, proxyP2.proxyUrl), true);

      s1.applyStep('preserve', proxyOff);
      st = s1.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq1 off lnk must keep CDP: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq1 off run must keep CDP: ${st.runFinalArgs}`);
      assert.ok(st.runFinalArgs.includes('--user-flag=s1'));

      // Seq 2: enable + proxyOff -> enable proxy (preserve) -> enable (proxyOn) -> modify (preserve) -> off (preserve)
      const s2 = createWinHarness('seq2', '--user-flag=s2');
      s2.applyStep('enable', proxyOff);
      s2.applyStep('preserve', proxyP1);
      s2.applyStep('enable', proxyP1);
      s2.applyStep('preserve', proxyP2);
      st = s2.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq2 modify lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasProxyArg(st.lnkFinalArgs, proxyP2.proxyUrl), true);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq2 modify run: ${st.runFinalArgs}`);
      s2.applyStep('preserve', proxyOff);
      st = s2.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq2 off lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq2 off run: ${st.runFinalArgs}`);

      // Seq 3: enable + proxyOn -> disable (proxyOn) -> modify (preserve) -> off (preserve)
      const s3 = createWinHarness('seq3', '--remote-debugging-port=0 --user-flag=s3');
      s3.applyStep('enable', proxyP1);
      s3.applyStep('disable', proxyP1);
      st = s3.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), false, `seq3 disable lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), false, `seq3 disable run: ${st.runFinalArgs}`);
      s3.applyStep('preserve', proxyP2);
      st = s3.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), false, `seq3 modify lnk must stay disabled: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), false, `seq3 modify run must stay disabled: ${st.runFinalArgs}`);
      s3.applyStep('preserve', proxyOff);
      st = s3.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), false, `seq3 off lnk must stay disabled: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), false, `seq3 off run must stay disabled: ${st.runFinalArgs}`);

      // Seq 4: disable + proxyOn -> enable (proxyOn) -> modify (preserve) -> off (preserve)
      const s4 = createWinHarness('seq4', '--remote-debugging-port=0 --user-flag=s4');
      s4.applyStep('disable', proxyP1);
      st = s4.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), false, `seq4 step1 lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), false, `seq4 step1 run: ${st.runFinalArgs}`);
      s4.applyStep('enable', proxyP1);
      s4.applyStep('preserve', proxyP2);
      st = s4.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq4 modify lnk must stay enabled: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq4 modify run must stay enabled: ${st.runFinalArgs}`);
      s4.applyStep('preserve', proxyOff);
      st = s4.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq4 off lnk must stay enabled: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq4 off run must stay enabled: ${st.runFinalArgs}`);

      // Seq 5: legacy record (no hadManagedCdp field, launch-config.json has cdpMode=enable, cdpEnabled=true)
      const s5 = createWinHarness('seq5', '--user-flag=legacy');
      s5.applyStep('enable', proxyP1);
      const recFile5 = path.join(s5.stateDir, 'launchers', 'shortcut-records.json');
      const rawRec5 = JSON.parse(fs.readFileSync(recFile5, 'utf8'));
      for (const k of Object.keys(rawRec5)) {
        delete rawRec5[k].hadManagedCdp;
      }
      fs.writeFileSync(recFile5, JSON.stringify(rawRec5, null, 2), 'utf8');
      s5.applyStep('preserve', proxyP2);
      st = s5.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq5 legacy modify lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq5 legacy modify run: ${st.runFinalArgs}`);
      s5.applyStep('preserve', proxyOff);
      st = s5.resolveFinalLaunch();
      assert.equal(hasManagedCdp(st.lnkFinalArgs), true, `seq5 legacy off lnk: ${st.lnkFinalArgs}`);
      assert.equal(hasManagedCdp(st.runFinalArgs), true, `seq5 legacy off run: ${st.runFinalArgs}`);

      // Seq 6: fixed user port 9222 must never be modified or duplicated across all sequences
      const assertFixed9222 = (label, args) => {
        assert.equal(hasCustomCdp9222(args), true, `${label} lost port 9222: ${args}`);
        assert.equal(hasManagedCdp(args), false, `${label} must not add port 0 alongside 9222: ${args}`);
        assert.ok(args.includes('--user-flag=fixed'), `${label} lost user flag: ${args}`);
      };
      const s6 = createWinHarness('seq6', '--remote-debugging-port=9222 --user-flag=fixed');
      for (const [stepName, mode, spec] of [
        ['enable+P1', 'enable', proxyP1],
        ['modify+P2', 'preserve', proxyP2],
        ['disable+P2', 'disable', proxyP2],
        ['modifyAfterDisable+P1', 'preserve', proxyP1],
        ['enableAgain+P1', 'enable', proxyP1],
        ['modifyAfterEnable+P2', 'preserve', proxyP2],
        ['off', 'preserve', proxyOff],
        ['disableDirect', 'disable', proxyOff],
        ['enableDirect', 'enable', proxyOff]
      ]) {
        s6.applyStep(mode, spec);
        st = s6.resolveFinalLaunch();
        assertFixed9222(`win6 lnk ${stepName}`, st.lnkFinalArgs);
        assertFixed9222(`win6 run ${stepName}`, st.runFinalArgs);
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 2) Linux: real .desktop + wrapper.sh final exec args across all 6 sequences
  const tmpLin = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-matrix-lin-'));
  try {
    const createLinHarness = (caseName, initExecArgs) => {
      const homeDir = path.join(tmpLin, caseName);
      const stateDir = path.join(homeDir, 'state');
      const appDir = path.join(homeDir, '.local', 'share', 'applications');
      fs.mkdirSync(appDir, { recursive: true });
      const desktopPath = path.join(appDir, 'antigravity.desktop');
      const execLine = initExecArgs ? `/opt/Antigravity/antigravity ${initExecArgs} %U` : '/opt/Antigravity/antigravity %U';
      fs.writeFileSync(desktopPath, `[Desktop Entry]\nName=Antigravity\nExec=${execLine}\n`, 'utf8');

      const applyStep = (cdpMode, proxySpec) => configureDesktopLaunchEntries({
        platform: 'linux',
        homeDir,
        stateDir,
        execPath: '/opt/Antigravity/antigravity',
        cdpMode,
        proxySpec,
        allowInTest: true
      });

      const resolveFinalArgs = () => {
        const content = fs.readFileSync(desktopPath, 'utf8');
        const execMatch = content.match(/^Exec=(.+)$/m);
        assert.ok(execMatch, `missing Exec= in ${content}`);
        const tokens = tokenizeCmd(execMatch[1]).filter(t => t !== '%U' && t !== '%F');
        const wrapperPath = path.join(stateDir, 'launchers', 'antigravity-context-meter-launch.sh');
        if (tokens[0] && tokens[0].includes('antigravity-context-meter-launch.sh')) {
          const wrapperRaw = fs.readFileSync(wrapperPath, 'utf8');
          const execSh = wrapperRaw.match(/^\s*exec\s+(.+)$/m);
          assert.ok(execSh, `missing exec in wrapper: ${wrapperRaw}`);
          const wrapperTokens = tokenizeCmd(execSh[1]).filter(t => t !== '$@');
          return [...wrapperTokens.slice(1), ...tokens.slice(1)];
        }
        return tokens.slice(1);
      };

      return { stateDir, desktopPath, applyStep, resolveFinalArgs };
    };

    // Seq 1
    const l1 = createLinHarness('seq1', '--ozone-platform=wayland');
    l1.applyStep('enable', proxyP1);
    assert.equal(hasManagedCdp(l1.resolveFinalArgs()), true, `lin seq1 step1: ${l1.resolveFinalArgs()}`);
    assert.equal(hasProxyArg(l1.resolveFinalArgs(), proxyP1.proxyUrl), true);
    l1.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(l1.resolveFinalArgs()), true, `lin seq1 modify: ${l1.resolveFinalArgs()}`);
    assert.equal(hasProxyArg(l1.resolveFinalArgs(), proxyP2.proxyUrl), true);
    l1.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(l1.resolveFinalArgs()), true, `lin seq1 off: ${l1.resolveFinalArgs()}`);
    assert.ok(l1.resolveFinalArgs().includes('--ozone-platform=wayland'));

    // Seq 2
    const l2 = createLinHarness('seq2', '');
    l2.applyStep('enable', proxyOff);
    l2.applyStep('preserve', proxyP1);
    l2.applyStep('enable', proxyP1);
    l2.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(l2.resolveFinalArgs()), true, `lin seq2 modify: ${l2.resolveFinalArgs()}`);
    l2.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(l2.resolveFinalArgs()), true, `lin seq2 off: ${l2.resolveFinalArgs()}`);

    // Seq 3
    const l3 = createLinHarness('seq3', '--remote-debugging-port=0');
    l3.applyStep('enable', proxyP1);
    l3.applyStep('disable', proxyP1);
    assert.equal(hasManagedCdp(l3.resolveFinalArgs()), false, `lin seq3 disable: ${l3.resolveFinalArgs()}`);
    l3.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(l3.resolveFinalArgs()), false, `lin seq3 modify: ${l3.resolveFinalArgs()}`);
    l3.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(l3.resolveFinalArgs()), false, `lin seq3 off: ${l3.resolveFinalArgs()}`);

    // Seq 4
    const l4 = createLinHarness('seq4', '--remote-debugging-port=0');
    l4.applyStep('disable', proxyP1);
    assert.equal(hasManagedCdp(l4.resolveFinalArgs()), false, `lin seq4 step1: ${l4.resolveFinalArgs()}`);
    l4.applyStep('enable', proxyP1);
    l4.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(l4.resolveFinalArgs()), true, `lin seq4 modify: ${l4.resolveFinalArgs()}`);
    l4.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(l4.resolveFinalArgs()), true, `lin seq4 off: ${l4.resolveFinalArgs()}`);

    // Seq 5: legacy string record + old wrapper with --remote-debugging-port=0
    const l5 = createLinHarness('seq5', '');
    l5.applyStep('enable', proxyP1);
    const linRecPath = path.join(l5.stateDir, 'launchers', 'linux-desktop-records.json');
    const linWrapPath = path.join(l5.stateDir, 'launchers', 'antigravity-context-meter-launch.sh');
    fs.writeFileSync(linRecPath, JSON.stringify({ [l5.desktopPath]: '/opt/Antigravity/antigravity %U' }, null, 2), 'utf8');
    fs.writeFileSync(l5.desktopPath, `[Desktop Entry]\nName=Antigravity\nExec="${linWrapPath}" %U\n`, 'utf8');
    fs.writeFileSync(linWrapPath, `#!/usr/bin/env sh\nexec '/opt/Antigravity/antigravity' --remote-debugging-port=0 --proxy-server='${proxyP1.proxyUrl}' "$@"\n`, 'utf8');
    l5.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(l5.resolveFinalArgs()), true, `lin seq5 legacy modify: ${l5.resolveFinalArgs()}`);
    l5.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(l5.resolveFinalArgs()), true, `lin seq5 legacy off: ${l5.resolveFinalArgs()}`);

    // Seq 6: fixed user port 9222
    const l6 = createLinHarness('seq6', '--remote-debugging-port=9222 --ozone-platform=wayland');
    for (const [stepName, mode, spec] of [
      ['enable+P1', 'enable', proxyP1],
      ['modify+P2', 'preserve', proxyP2],
      ['disable+P2', 'disable', proxyP2],
      ['modifyAfterDisable+P1', 'preserve', proxyP1],
      ['enableAgain+P1', 'enable', proxyP1],
      ['off', 'preserve', proxyOff]
    ]) {
      l6.applyStep(mode, spec);
      const args = l6.resolveFinalArgs();
      assert.equal(hasCustomCdp9222(args), true, `lin6 ${stepName} lost 9222: ${args}`);
      assert.equal(hasManagedCdp(args), false, `lin6 ${stepName} added 0: ${args}`);
      assert.ok(args.includes('--ozone-platform=wayland'), `lin6 ${stepName} lost wayland: ${args}`);
    }
  } finally {
    fs.rmSync(tmpLin, { recursive: true, force: true });
  }

  // 3) macOS: native launcher final exec args across sequences 1-4
  const tmpMac = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cdp-matrix-mac-'));
  try {
    const createMacHarness = (caseName) => {
      const homeDir = path.join(tmpMac, caseName);
      const stateDir = path.join(homeDir, 'state');
      const macDir = path.join(homeDir, 'Applications');
      const applyStep = (cdpMode, proxySpec) => configureDesktopLaunchEntries({
        platform: 'darwin',
        homeDir,
        stateDir,
        macLauncherDir: macDir,
        cdpMode,
        proxySpec,
        allowInTest: true,
        sign: false
      });
      const resolveFinalArgs = () => {
        const scriptPath = path.join(macDir, 'Antigravity (Context Viewer).app', 'Contents', 'MacOS', 'launch');
        if (!fs.existsSync(scriptPath)) return null;
        const raw = fs.readFileSync(scriptPath, 'utf8');
        const m = raw.match(/^\s*exec\s+"\$TARGET_BIN"\s*(.*)$/m);
        assert.ok(m, `missing exec in mac launch: ${raw}`);
        return tokenizeCmd(m[1]).filter(t => t !== '$@');
      };
      return { applyStep, resolveFinalArgs };
    };

    const m1 = createMacHarness('seq1');
    m1.applyStep('enable', proxyP1);
    m1.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(m1.resolveFinalArgs()), true);
    assert.equal(hasProxyArg(m1.resolveFinalArgs(), proxyP2.proxyUrl), true);
    m1.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(m1.resolveFinalArgs()), true);
    assert.equal(hasProxyArg(m1.resolveFinalArgs(), proxyP2.proxyUrl), false);

    const m3 = createMacHarness('seq3');
    m3.applyStep('enable', proxyP1);
    m3.applyStep('disable', proxyP1);
    assert.equal(hasManagedCdp(m3.resolveFinalArgs()), false);
    m3.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(m3.resolveFinalArgs()), false);
    m3.applyStep('preserve', proxyOff);
    assert.equal(m3.resolveFinalArgs(), null);

    const m4 = createMacHarness('seq4');
    m4.applyStep('disable', proxyP1);
    assert.equal(hasManagedCdp(m4.resolveFinalArgs()), false);
    m4.applyStep('enable', proxyP1);
    m4.applyStep('preserve', proxyP2);
    assert.equal(hasManagedCdp(m4.resolveFinalArgs()), true);
    m4.applyStep('preserve', proxyOff);
    assert.equal(hasManagedCdp(m4.resolveFinalArgs()), true);
  } finally {
    fs.rmSync(tmpMac, { recursive: true, force: true });
  }
});

test('authenticated proxy emits desktop-window limitation warning across probe, toggle, combined slow upstream, CLI, and 20 languages without password leaks', async () => {
  const USER = 'u_limit';
  const PASS = 'P@ssLimit#88';
  const ENC_PASS = encodeURIComponent(PASS);
  const expectedAuth = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`;

  // Fast authenticated HTTP proxy
  const fastAuthSrv = http.createServer((req, res) => {
    if (req.headers['proxy-authorization'] === expectedAuth) {
      res.writeHead(204);
      res.end();
    } else {
      res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="fast"' });
      res.end();
    }
  });
  fastAuthSrv.on('connect', (req, sock) => {
    if (req.headers['proxy-authorization'] === expectedAuth) {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    } else {
      sock.write('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="fast"\r\n\r\n');
    }
    sock.end();
  });
  await new Promise(r => fastAuthSrv.listen(0, '127.0.0.1', r));
  const fastPort = fastAuthSrv.address().port;

  // Slow-upstream authenticated HTTP proxy
  const slowTimers = new Set();
  const slowSockets = new Set();
  const slowAuthSrv = http.createServer((_req, res) => {
    if (res.socket) slowSockets.add(res.socket);
    const t = setTimeout(() => {
      slowTimers.delete(t);
      try { res.writeHead(204); res.end(); } catch { }
    }, 5000);
    t.unref();
    slowTimers.add(t);
  });
  slowAuthSrv.on('connect', (_req, sock) => {
    slowSockets.add(sock);
    const t = setTimeout(() => {
      slowTimers.delete(t);
      try { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); sock.end(); } catch { }
    }, 5000);
    t.unref();
    slowTimers.add(t);
  });
  await new Promise(r => slowAuthSrv.listen(0, '127.0.0.1', r));
  const slowPort = slowAuthSrv.address().port;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-auth-limit-'));
  const prevState = process.env.AG_METER_STATE_DIR;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_STATE_DIR = tmpDir;
  process.env.AG_METER_TEST_MODE = '1';
  let liveSrv = null;

  const assertNoLeak = (raw) => {
    const s = typeof raw === 'string' ? raw : JSON.stringify(raw);
    assert.ok(!s.includes(PASS), 'output must not leak raw password');
    assert.ok(!s.includes(ENC_PASS), 'output must not leak encoded password');
  };

  try {
    const fastUrl = `http://${USER}:${ENC_PASS}@127.0.0.1:${fastPort}`;
    const slowUrl = `http://${USER}:${ENC_PASS}@127.0.0.1:${slowPort}`;

    // 1) testProxyHealth on fast authenticated proxy
    const fastProbe = await testProxyHealth(fastUrl, { timeout: 2000 });
    assert.equal(fastProbe.proxyReachable, true);
    assert.equal(fastProbe.internetReachable, true);
    assert.equal(fastProbe.hasCredentials, true);
    assert.equal(fastProbe.warningCode, 'proxy_auth_chromium_unsupported');
    assert.deepEqual(fastProbe.warningCodes, ['proxy_auth_chromium_unsupported']);
    assert.match(fastProbe.warning, /不支持带用户名和密码/);
    assertNoLeak(fastProbe);

    // 2) testProxyHealth on slow authenticated proxy -> BOTH warnings present
    const slowProbe = await testProxyHealth(slowUrl, { connectOnly: true, timeout: 400 });
    assert.equal(slowProbe.proxyReachable, true);
    assert.equal(slowProbe.upstreamSlow, true);
    assert.equal(slowProbe.warningCode, 'proxy_upstream_slow');
    assert.deepEqual(slowProbe.warningCodes, ['proxy_upstream_slow', 'proxy_auth_chromium_unsupported']);
    assert.match(slowProbe.warning, /响应较慢/);
    assert.match(slowProbe.warning, /不支持带用户名和密码/);
    assertNoLeak(slowProbe);

    // 3) live-host /toggle-module enable & modify (including slow upstream + auth)
    liveSrv = http.createServer(createLiveRequestHandler({
      secret: 'test-token-225',
      getAllowedOrigins: () => ['http://127.0.0.1:41000'],
      nativeSidecarMode: true,
      onConfigureLauncher: async (spec) => ({ ok: true, spec })
    }));
    await new Promise(r => liveSrv.listen(0, '127.0.0.1', r));
    const livePort = liveSrv.address().port;

    const enRes = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: fastUrl }
    });
    assert.equal(enRes.ok, true);
    assert.ok(Array.isArray(enRes.warningCodes) && enRes.warningCodes.includes('proxy_auth_chromium_unsupported'));
    assert.match(enRes.message, /不支持带用户名和密码/);
    assertNoLeak(enRes);

    const modRes = await postJson(livePort, '/toggle-module', {
      name: 'proxy',
      enable: true,
      opts: { proxyUrl: slowUrl }
    });
    assert.equal(modRes.ok, true);
    assert.equal(modRes.warningCode, 'proxy_upstream_slow');
    assert.deepEqual(modRes.warningCodes, ['proxy_upstream_slow', 'proxy_auth_chromium_unsupported']);
    assert.match(modRes.message, /响应较慢/);
    assert.match(modRes.message, /不支持带用户名和密码/);
    assertNoLeak(modRes);

    // 4) formatProxyStatusMessage renders both upstream_slow and auth_chromium_unsupported in zh-CN & en
    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
    const sandbox = { window: { __AG_LOCALE_BUNDLES__: {} }, globalThis: {}, console, Intl, URL, Object, Array, Map, Set, RegExp, String, Number, Boolean, Math };
    sandbox.globalThis = sandbox;
    sandbox.window.globalThis = sandbox;
    vm.runInNewContext(`${i18nSrc}\n;globalThis.__fmt = formatProxyStatusMessage;`, sandbox);
    const zhCombined = sandbox.__fmt(modRes, '', 'zh-CN');
    assert.match(zhCombined, /响应较慢/);
    assert.match(zhCombined, /不支持带用户名和密码/);
    const enCombined = sandbox.__fmt(modRes, '', 'en');
    assert.match(enCombined, /responding slowly/i);
    assert.match(enCombined, /does not support proxy URLs with a username or password/i);

    // 5) CLI proxy:enable, proxy:set, proxy:test
    const runCli = (cliArgs) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(__dirname, '..', 'cli.js'), ...cliArgs], {
        cwd: path.resolve(__dirname, '..'),
        windowsHide: true,
        env: { ...process.env, AG_METER_STATE_DIR: tmpDir, AG_METER_TEST_MODE: '1' }
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', d => { stdout += d.toString(); });
      child.stderr.on('data', d => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', status => resolve({ status, stdout, stderr }));
    });
    const fakeAsar = path.join(tmpDir, 'no-asar', 'app.asar');
    const cliEn = await runCli(['proxy:enable', '--path', fakeAsar, '--proxy-url', fastUrl]);
    assert.equal(cliEn.status, 0, cliEn.stderr || cliEn.stdout);
    assert.match(cliEn.stdout, /不支持带用户名和密码/);
    assertNoLeak(cliEn.stdout + cliEn.stderr);

    const cliSet = await runCli(['proxy:set', slowUrl, '--path', fakeAsar]);
    assert.equal(cliSet.status, 0, cliSet.stderr || cliSet.stdout);
    assert.match(cliSet.stdout, /响应较慢/);
    assert.match(cliSet.stdout, /不支持带用户名和密码/);
    assertNoLeak(cliSet.stdout + cliSet.stderr);

    const cliTest = await runCli(['proxy:test', fastUrl]);
    assert.equal(cliTest.status, 0, cliTest.stderr || cliTest.stdout);
    assert.match(cliTest.stdout, /不支持带用户名和密码/);
    assertNoLeak(cliTest.stdout + cliTest.stderr);
  } finally {
    for (const t of slowTimers) clearTimeout(t);
    for (const s of slowSockets) { try { s.destroy(); } catch { } }
    if (liveSrv) { try { liveSrv.closeAllConnections?.(); } catch { } await new Promise(r => liveSrv.close(r)); }
    try { fastAuthSrv.closeAllConnections?.(); } catch { }
    try { slowAuthSrv.closeAllConnections?.(); } catch { }
    await Promise.all([
      new Promise(r => fastAuthSrv.close(r)),
      new Promise(r => slowAuthSrv.close(r))
    ]);
    if (prevState !== undefined) process.env.AG_METER_STATE_DIR = prevState; else delete process.env.AG_METER_STATE_DIR;
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode; else delete process.env.AG_METER_TEST_MODE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
