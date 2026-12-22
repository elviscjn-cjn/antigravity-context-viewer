'use strict';
/**
 * 原生插件在线更新状态机与热重载自动转生效回归测试：
 * 1. nativePluginUpdated / replugRequired 在热重载完成前归入 pending_restart（展示 update.nativeUpdatedRestart），
 *    不再被 diskInstalled:false 误归类为 downloaded（“已暂存至免改盘更新目录 / node cli.js live”）；
 * 2. 当渲染层与后台均对齐目标版本（热重载成功）后，自动切为 active 并展示 update.doneHotFull；
 * 3. checkUpdateAsync 在 nativePlugin:true + liveOnly:true 下返回 nativePluginUpdated 而非 livePendingReload；
 * 4. 真实 Headless Chromium 验证新版 meter-renderer.js 热重注后通过 sessionStorage 交接键自动确认 active 生效态。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const core = require('../lib/meter-core');
const { checkUpdateAsync } = require('../lib/meter-collector');
const { installNativePlugin } = require('../lib/native-plugin-installer');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

test('1. computeStrictUpdateState 区分原生插件更新与纯免改盘暂存，并在前后端版本对齐后自动转 active', () => {
  // 1a. 原生插件刚完成磁盘替换、尚未热重载完成 -> pending_restart + nativePluginUpdated: true（绝非 downloaded）
  const nativePending = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.97',
    backendVersion: '1.0.97',
    backendSource: 'native-sidecar',
    pendingUpdateRestart: true,
    applyResult: {
      ok: true,
      diskInstalled: false,
      nativePluginUpdated: true,
      downloaded: true,
      targetVersion: '1.0.99',
      version: '1.0.99',
      mode: 'native-plugin',
      restartRequired: false,
      replugRequired: true
    }
  });
  assert.equal(nativePending.stage, 'pending_restart', '原生插件更新不得误判为 downloaded（免改盘暂存）');
  assert.equal(nativePending.nativePluginUpdated, true);
  assert.equal(nativePending.activeConfirmed, false);

  // 1b. 仅后台 Sidecar 已热重载到新版、主窗口前端仍停留在旧版 -> 保持 pending_restart，不假报 active
  const halfReloaded = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.97',
    backendVersion: '1.0.99',
    backendSource: 'native-sidecar',
    backendVersionMismatch: true,
    pendingUpdateRestart: true,
    applyResult: {
      ok: true,
      diskInstalled: false,
      nativePluginUpdated: true,
      targetVersion: '1.0.99',
      version: '1.0.99',
      mode: 'native-plugin',
      replugRequired: true
    }
  });
  assert.equal(halfReloaded.stage, 'pending_restart', '前后端版本未同时对齐前不得假报 active');
  assert.equal(halfReloaded.nativePluginUpdated, true);

  // 1c. 前后端均已热重载对齐目标版本 -> 自动切入 active，即便 pendingUpdateRestart 尚未手动清除
  const nativeHotActive = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.99',
    backendVersion: '1.0.99',
    backendSource: 'native-sidecar',
    backendVersionMismatch: false,
    pendingUpdateRestart: true,
    applyResult: {
      ok: true,
      diskInstalled: false,
      nativePluginUpdated: true,
      targetVersion: '1.0.99',
      version: '1.0.99',
      mode: 'native-plugin',
      replugRequired: true
    }
  });
  assert.equal(nativeHotActive.stage, 'active', '前后端对齐目标版本后必须自动切为 active（更新完成）');
  assert.equal(nativeHotActive.activeConfirmed, true);
  assert.equal(nativeHotActive.nativePluginUpdated, true);

  // 1d. 纯免改盘 live/watch 暂存仍保持 downloaded，避免回归
  const liveOnly = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.97',
    backendVersion: '1.0.97',
    backendSource: 'live-host',
    applyResult: {
      ok: true,
      diskInstalled: false,
      liveStaged: true,
      downloaded: true,
      mode: 'live',
      version: '1.0.99',
      liveInjected: false
    }
  });
  assert.equal(liveOnly.stage, 'downloaded');
  assert.equal(liveOnly.nativePluginUpdated, false);
});

test('2. checkUpdateAsync 在 nativePlugin + liveOnly 模式下已安装新版待重载时返回 nativePluginUpdated 而非 livePendingReload', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-native-upd-chk-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });
  const pluginDir = path.join(tmpDir, 'plugins', 'context-viewer');
  const stateDir = path.join(tmpDir, 'state');
  const homeDir = path.join(tmpDir, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });

  const inst = await installNativePlugin({
    sourceDir: ROOT,
    pluginDir,
    stateDir,
    homeDir,
    configureLauncher: false,
    disableLegacyAutostart: false,
    allowNonIsolatedInTest: true
  });
  assert.equal(inst.ok, true, '隔离目录部署完整原生插件应成功');

  const mockReleases = [
    {
      tag_name: `v${PKG_VERSION}`,
      name: `v${PKG_VERSION}`,
      body: 'release notes',
      prerelease: false,
      draft: false,
      assets: []
    }
  ];
  const mockFetcher = async () => JSON.stringify(mockReleases);

  const checkRes = await checkUpdateAsync({
    force: true,
    currentVersion: '1.0.97',
    rendererVersion: '1.0.97',
    liveOnly: true,
    nativePlugin: true,
    runningPluginDir: pluginDir,
    homeDir,
    stateDir,
    _requestGithubUrl: mockFetcher
  });

  assert.equal(checkRes.ok, true);
  assert.equal(checkRes.hasUpdate, false);
  assert.equal(checkRes.installedVersion, PKG_VERSION);
  assert.equal(checkRes.livePendingReload, undefined, '原生插件模式不得返回免改盘 livePendingReload');
  assert.equal(checkRes.nativePluginUpdated, true);
  assert.equal(checkRes.replugRequired, true);
  assert.equal(checkRes.mode, 'native-plugin');

  const strictFromCheck = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.97',
    backendVersion: '1.0.97',
    checkResult: checkRes
  });
  assert.equal(strictFromCheck.stage, 'pending_restart');
  assert.equal(strictFromCheck.nativePluginUpdated, true);
});

test('3. 宿主设置页在原生插件更新待重载态展示 update.nativeUpdatedRestart，热重载完成后切为 update.doneHotFull', () => {
  const hostSettingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  assert.match(
    hostSettingsSrc,
    /upd\.nativePluginUpdated\s*\?\s*'update\.nativeUpdatedRestart'\s*:\s*'update\.doneDisk'/,
    'host-settings.js 必须在 pending_restart + nativePluginUpdated 时使用 update.nativeUpdatedRestart'
  );
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /isNativePluginPending\s*\?\s*t\('update\.nativeUpdatedRestart'/,
    'main.js 更新弹窗必须在 nativePluginUpdated 待重载时使用 update.nativeUpdatedRestart 而非 doneLiveSynced'
  );
});

test('4. 真实 Headless Chromium：原生插件热重注新版渲染层后通过 sessionStorage 交接自动转入 active 并展示免重启热加载完成文案', async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return;
  }

  const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const RENDERER_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  const cid = '46604660-4660-4660-8660-466046604660';
  const ver = PKG_VERSION;
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'full',
    dockPosition: 'popover',
    panelDockMode: 'popover',
    themeMode: 'dark',
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'full',
      dockPosition: 'popover',
      panelDockMode: 'popover',
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true
    }
  });
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><script>
    sessionStorage.setItem('ag_meter_pending_native_hot_update_v1', JSON.stringify({
      targetVersion: ${JSON.stringify(ver)},
      fromVersion: '1.0.97',
      at: Date.now()
    }));
    window.contextMeterAPI = {
      getSettings: async () => (${settingsJson}),
      saveSettings: async () => ({ ok: true }),
      getRuntimeInfo: async () => ({ ok: true, version: ${JSON.stringify(ver)}, backendVersion: ${JSON.stringify(ver)}, backendSource: 'native-sidecar', platform: 'darwin', mode: 'native-plugin' }),
      checkUpdate: async () => ({ ok: true, hasUpdate: false, currentVersion: ${JSON.stringify(ver)}, installedVersion: ${JSON.stringify(ver)}, latestVersion: ${JSON.stringify(ver)} }),
      applyUpdate: async () => ({ ok: true, nativePluginUpdated: true, version: ${JSON.stringify(ver)} }),
      scan: async () => ({ ok: true, data: { conversation: ${JSON.stringify(cid)}, backendVersion: ${JSON.stringify(ver)}, backendSource: 'native-sidecar', turns: [] } }),
      getTurnState: async () => ({ ok: true, data: { turns: [] } }),
      getQuota: async () => ({ ok: true, data: { snapshot: null } }),
      getAccountsOverview: async () => ({ ok: true, accounts: [] }),
      getModulesStatus: async () => ({ ok: true, data: { modules: {} } }),
      getCloudCodeContextStatus: async () => ({ ok: true, enabled: false, running: false })
    };
  </script><script src="/meter-core.js"></script></head><body><script src="/meter-renderer.js"></script></body></html>`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-native-hotupd-'));
  const profileDir = path.join(tmpDir, 'profile');
  const localAppDataDir = path.join(tmpDir, 'AppData', 'Local');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.mkdirSync(localAppDataDir, { recursive: true });
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });

  const port = server.address().port;
  const browserEnv = { ...process.env };
  if (process.platform === 'win32') {
    browserEnv.USERPROFILE = tmpDir;
    browserEnv.LOCALAPPDATA = localAppDataDir;
  }
  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
    '--window-size=1200,800',
    `http://127.0.0.1:${port}/c/${cid}`
  ], { stdio: 'ignore', windowsHide: true, env: browserEnv });

  let cdp = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) {
      try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { }
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const dbgPort = Number(fs.readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      const tabs = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((entry) => entry.type === 'page' && String(entry.url || '').startsWith(`http://127.0.0.1:${port}`));
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevToolsActivePort 应就绪');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);

  const out = await cdp.evaluate(`(async () => {
    await new Promise((r) => setTimeout(r, 500));
    window.__AGContextMeter.applyInheritedHotReloadStateForTest?.({
      updateState: {
        targetVersion: ${JSON.stringify(ver)},
        activatedTarget: false,
        actionPhase: 'idle'
      }
    });
    await window.__AGContextMeter.checkUpdate?.(false);
    const strict = window.__AGContextMeter.getStrictUpdateState?.() || null;
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const popTitleAfterAuto = sr.getElementById('up-pop-title')?.textContent || '';
    const popStatus = sr.getElementById('up-pop-status')?.textContent || '';
    const popBody = sr.getElementById('up-pop-body')?.textContent || '';
    await window.__AGContextMeter.checkUpdate?.(true);
    const strictAfterManual = window.__AGContextMeter.getStrictUpdateState?.() || null;
    const popTitleAfterManual = sr.getElementById('up-pop-title')?.textContent || '';
    return {
      handoffRemaining: sessionStorage.getItem('ag_meter_pending_native_hot_update_v1'),
      strict,
      popTitleAfterAuto,
      popStatus,
      popBody,
      strictAfterManual,
      popTitleAfterManual
    };
  })()`);

  assert.equal(out.handoffRemaining, null, '热重载确认后必须消费并清除 sessionStorage 交接标记');
  assert.equal(out.strict?.stage, 'active', `前后端均对齐 ${ver} 后应自动切为 active，实测=${JSON.stringify(out.strict)}`);
  assert.equal(out.strict?.activeConfirmed, true);
  assert.equal(out.strict?.nativePluginUpdated, true);
  assert.equal(out.popTitleAfterAuto, '更新已完成', '后台自动自检在热重载刚确认后应保留更新已完成提示');
  assert.match(out.popBody, /免重启热加载|hot-reloaded/i, `更新完成提示语应展示免重启热加载生效文案，实测=${out.popBody}`);
  assert.doesNotMatch(out.popBody, /免改盘更新目录|cli\.js live/, '不得出现过时的免改盘暂存提示');
  assert.equal(out.strictAfterManual?.stage, 'latest', '用户随后再次手动检查更新且无新版本时应恢复为 latest');
  assert.equal(out.popTitleAfterManual, '已是最新版本', '用户随后再次手动检查更新时应呈现已是最新版本');
});
