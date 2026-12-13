'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const hostGuard = require('../lib/host-guard');
const liveHost = require('../lib/live-host');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const { getTargetGuardPaths, writeTargetGuardLock } = require('../lib/host-guard');
const settingsUi = require('../src/renderer/context-settings-ui');

function makeWinRegistryStub(initialCommand = null) {
  let registeredCmd = initialCommand;
  const calls = [];
  const exec = (file, args = []) => {
    calls.push([file, ...args]);
    const cmd = String(file || '').toLowerCase();
    const op = String(args[0] || '').toLowerCase();
    if (cmd === 'reg' && op === 'query') {
      if (!registeredCmd) {
        const err = new Error('ERROR: The system was unable to find the specified registry key or value.');
        err.stderr = err.message;
        throw err;
      }
      return `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    AntigravityContextMeter    REG_SZ    ${registeredCmd}\r\n`;
    }
    if (cmd === 'reg' && op === 'delete') {
      registeredCmd = null;
      return 'The operation completed successfully.\r\n';
    }
    if (cmd === 'reg' && op === 'add') {
      const idx = args.indexOf('/d');
      registeredCmd = idx >= 0 ? String(args[idx + 1] || '') : 'registered';
      return 'The operation completed successfully.\r\n';
    }
    return '';
  };
  return {
    exec,
    calls,
    isRegistered: () => Boolean(registeredCmd),
    getCommand: () => registeredCmd
  };
}

async function postJson(port, route, body, token, origin) {
  return await new Promise((resolve, reject) => {
    const raw = JSON.stringify(body || {});
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw),
        'Origin': origin,
        'X-AG-Context-Token': token
      }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    req.write(raw);
    req.end();
  });
}

async function startTestBridgeServer({ nativeSidecarMode, autostartExec }) {
  const secret = 'issue268-test-secret-token-0123456789';
  const origin = 'http://127.0.0.1:41268';
  const handler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    getAllowedOrigins: () => [origin],
    startedAt: Date.now(),
    nativeSidecarMode,
    backendSource: nativeSidecarMode ? 'native-sidecar' : 'live-host',
    _hostGuardExec: autostartExec
  });
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    port,
    secret,
    origin,
    close: () => new Promise(resolve => server.close(() => resolve()))
  };
}

test('Issue #268 用例 1: 原生插件模式下请求 /host-guard-status 返回 official_plugin_managed 且无误判漂移', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue268-case1-'));
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;

  const regStub = makeWinRegistryStub(null);
  const srv = await startTestBridgeServer({
    nativeSidecarMode: true,
    autostartExec: regStub.exec
  });

  t.after(async () => {
    await srv.close();
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(root, { recursive: true, force: true });
  });

  const res = await postJson(srv.port, '/host-guard-status', {}, srv.secret, srv.origin);
  assert.equal(res.status, 200);
  assert.equal(res.json?.ok, true);
  assert.equal(res.json?.enabled, false);
  assert.equal(res.json?.nativePluginMode, true);
  assert.equal(res.json?.managedByOfficialPlugin, true);
  assert.equal(res.json?.status, 'official_plugin_managed');
  assert.equal(res.json?.configDrift, false);
  assert.equal(res.json?.needsRecovery, false);
  assert.equal(res.json?.backendSource, 'native-sidecar');
  assert.equal(res.json?.supportBoundary?.diskPatchPolicy, 'official_plugin_managed');
  assert.equal(res.json?.supportBoundary?.officialEntryAutoRecover, true);
});

test('Issue #268 用例 2: 原生插件模式下 /host-guard-action enable/recover 被拦截且不写 enabled:true、不注册自启、不拉起守护', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue268-case2-'));
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;

  const regStub = makeWinRegistryStub(null);
  const srv = await startTestBridgeServer({
    nativeSidecarMode: true,
    autostartExec: regStub.exec
  });

  t.after(async () => {
    await srv.close();
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(root, { recursive: true, force: true });
  });

  const initCfg = loadModulesConfig({ stateDir, platform: 'win32' });
  initCfg.modules.hostGuard = {
    ...(initCfg.modules.hostGuard || {}),
    enabled: false,
    preference: 'default',
    disabledBy: null
  };
  saveModulesConfig(initCfg, { stateDir });

  const enableRes = await postJson(srv.port, '/host-guard-action', { action: 'enable' }, srv.secret, srv.origin);
  assert.equal(enableRes.status, 200);
  assert.equal(enableRes.json?.ok, false);
  assert.equal(enableRes.json?.unsupportedInNativePlugin, true);
  assert.equal(enableRes.json?.action, 'managed_by_official_plugin');
  assert.equal(enableRes.json?.overview?.enabled, false);
  assert.equal(enableRes.json?.overview?.nativePluginMode, true);
  assert.equal(enableRes.json?.overview?.status, 'official_plugin_managed');

  const recoverRes = await postJson(srv.port, '/host-guard-action', { action: 'recover' }, srv.secret, srv.origin);
  assert.equal(recoverRes.status, 200);
  assert.equal(recoverRes.json?.ok, false);
  assert.equal(recoverRes.json?.unsupportedInNativePlugin, true);
  assert.equal(recoverRes.json?.action, 'managed_by_official_plugin');

  // 底层 enableHostGuard 直接调用也必须硬拦截
  let spawned = false;
  const directEnable = await hostGuard.enableHostGuard({
    stateDir,
    isNativePlugin: true,
    exec: regStub.exec,
    _spawnDaemon: () => {
      spawned = true;
      return { ok: true, pid: 12345 };
    }
  });
  assert.equal(directEnable.ok, false);
  assert.equal(directEnable.unsupportedInNativePlugin, true);
  assert.equal(directEnable.action, 'managed_by_official_plugin');
  assert.equal(spawned, false, '原生插件模式下绝不可拉起外置守护进程');

  // 未注册任何自启、未生成 VBS、modules.json 未被篡改为 enabled:true 或 preference:enabled
  assert.equal(regStub.isRegistered(), false);
  assert.equal(regStub.calls.some(c => c[0] === 'reg' && c[1] === 'add'), false);
  assert.equal(fs.existsSync(path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME)), false);
  const afterCfg = loadModulesConfig({ stateDir, platform: 'win32' });
  assert.equal(afterCfg.modules.hostGuard.enabled, false);
  assert.equal(afterCfg.modules.hostGuard.preference, 'default');
});

test('Issue #268 用例 3: 存量已踩坑用户升级重启 Sidecar 自动自愈清理 VBS/自启/guard.lock/.live-session.json 且零 403', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue268-case3-'));
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;

  // 1. 模拟旧版 1.0.23 原生插件用户误开启宿主守护后的残留现场
  const cfg = loadModulesConfig({ stateDir, platform: 'win32' });
  cfg.modules.hostGuard = {
    ...(cfg.modules.hostGuard || {}),
    enabled: true,
    preference: 'enabled',
    disabledBy: null,
    legacyPromptHandled: true
  };
  saveModulesConfig(cfg, { stateDir });

  const vbsPath = path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME);
  fs.writeFileSync(vbsPath, 'WScript.Echo "stale launcher"\r\n', 'utf8');

  const targetPaths = getTargetGuardPaths(stateDir, 'default');
  fs.mkdirSync(path.dirname(targetPaths.lockPath), { recursive: true });
  writeTargetGuardLock(stateDir, 'default', { pid: 999999, mode: 'persistent', targetKey: 'default' });
  assert.equal(fs.existsSync(targetPaths.lockPath), true);

  const staleLiveSessionPath = path.join(stateDir, '.live-session.json');
  fs.writeFileSync(staleLiveSessionPath, JSON.stringify({
    pid: 999999,
    port: 49999,
    token: 'stale-external-token'
  }), 'utf8');

  const regStub = makeWinRegistryStub(`wscript.exe //B "${vbsPath}"`);
  assert.equal(regStub.isRegistered(), true);

  const sidecarUrl = pathToFileURL(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs')).href;
  const sidecarMod = await import(sidecarUrl);

  const runtime = await sidecarMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    reconcileHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: 'win32',
    autostartExec: regStub.exec,
    _execFileSync: () => ''
  });

  t.after(async () => {
    await runtime.shutdown({ disposeWindows: false });
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(root, { recursive: true, force: true });
  });

  // 2. 验证启动即自愈结果
  const bridgeState = runtime.getNativeBridgeState();
  assert.equal(bridgeState.healedExternalHostGuard, true, '启动应自动触发外部冲突宿主守护自愈');
  assert.equal(fs.existsSync(vbsPath), false, '残留 host-guard-launcher.vbs 必须被删除');
  assert.equal(regStub.isRegistered(), false, '残留 Windows 自启注册表项必须被注销');
  assert.equal(fs.existsSync(targetPaths.lockPath), false, '残留 guard.lock 必须被清理');
  assert.equal(fs.existsSync(staleLiveSessionPath), false, '残留的死外置 .live-session.json 必须被清理');

  const healedCfg = loadModulesConfig({ stateDir, platform: 'win32' });
  assert.equal(healedCfg.modules.hostGuard.enabled, false);
  assert.equal(healedCfg.modules.hostGuard.preference, 'default');
  assert.equal(healedCfg.modules.hostGuard.disabledBy, null);

  // 3. 验证内嵌 live-host 通过 Sidecar API 正常响应 /host-guard-status 与 /scan，零 403 Forbidden
  const statusRes = await runtime.dispatchPanelApi('/api/invoke', {
    route: '/host-guard-status',
    body: {}
  });
  assert.equal(statusRes?.ok, true);
  assert.equal(statusRes?.enabled, false);
  assert.equal(statusRes?.nativePluginMode, true);
  assert.equal(statusRes?.status, 'official_plugin_managed');
  assert.equal(statusRes?.configDrift, false);

  const scanRes = await runtime.dispatchPanelApi('/api/invoke', {
    route: '/scan',
    body: { id: '00000000-0000-0000-0000-000000000000' }
  });
  assert.ok(scanRes && typeof scanRes === 'object');
  assert.notEqual(String(scanRes.error || ''), 'Forbidden');
  assert.equal(String(scanRes.error || '').includes('403'), false);
});

test('Issue #268 用例 4: 前端设置页在 nativePluginMode 下开关为 unchecked+disabled，元信息显示官方插件托管且无误导文案', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');

  // 确认渲染层源码包含原生插件判定与前端防误点拦截逻辑
  assert.ok(mainSrc.includes('function isNativePluginHostGuardStatus(hg)'));
  assert.ok(mainSrc.includes("t('ns.hostGuard.statusPluginManaged')"));
  assert.ok(mainSrc.includes("t('ns.hostGuard.pluginManagedNote')"));
  assert.ok(i18nSrc.includes("'ns.hostGuard.statusPluginManaged'"));
  assert.ok(i18nSrc.includes("'ns.hostGuard.pluginManagedNote'"));

  // 验证 context-settings-ui 渲染设置页 DOM 状态映射
  const swEl = {
    id: 'ag-ns-sw-hostGuardEnabled',
    attrs: { 'data-ag-ns-switch': 'hostGuardEnabled' },
    classList: { toggle() {} },
    disabled: false,
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    closest() { return null; }
  };
  const swStatusEl = {
    id: 'ag-ns-status-hostGuardEnabled',
    hidden: true,
    textContent: '',
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }
  };
  const hgBadgeEl = { hidden: true, textContent: '', className: '' };
  const hgMetaEl = { hidden: true, textContent: '' };
  const hgRecoverBtn = { hidden: false, disabled: false };
  const hgLegacyPrompt = { hidden: false, style: {} };

  const containerEl = {
    id: 'ag-ns-root',
    querySelectorAll: (sel) => {
      if (sel === '[data-ag-ns-switch]') return [swEl];
      return [];
    },
    querySelector: (sel) => {
      if (sel === '[data-ag-ns-sw-status="hostGuardEnabled"]') return swStatusEl;
      return null;
    }
  };
  const nodeMap = {
    'ag-ns-root': containerEl,
    'ag-ns-sw-hostGuardEnabled': swEl,
    'ag-ns-status-hostGuardEnabled': swStatusEl,
    'ag-ns-host-guard-badge': hgBadgeEl,
    'ag-ns-host-guard-meta': hgMetaEl,
    'ag-ns-btn-host-guard-recover': hgRecoverBtn,
    'ag-ns-host-guard-legacy-prompt': hgLegacyPrompt
  };
  const mockRoot = {
    getElementById: (id) => nodeMap[id] || null,
    querySelectorAll: (sel) => containerEl.querySelectorAll(sel),
    querySelector: (sel) => containerEl.querySelector(sel)
  };

  const pluginNote = '当前为官方原生插件模式，客户端更新后由宿主插件系统自动加载，无需外部恢复守护';
  settingsUi.renderContextSettingsUI(mockRoot, {
    settings: {
      hostGuardEnabled: false
    },
    status: {
      switchFeedback: {
        hostGuardEnabled: {
          busy: false,
          tone: 'info',
          text: '官方插件托管',
          disabled: true
        }
      },
      hostGuardDynamicBadgeText: '',
      hostGuardBadgeClass: '',
      hostGuardMetaText: `v2.40.0 · ${pluginNote}`,
      hostGuardShowRecover: false,
      hostGuardLegacyPromptNeeded: false,
      hostGuardBusy: false
    }
  });

  assert.equal(swEl.attrs['aria-checked'], 'false');
  assert.equal(swEl.disabled, true);
  assert.equal(swStatusEl.hidden, false);
  assert.equal(swStatusEl.textContent, '官方插件托管');
  assert.equal(swStatusEl.attrs['data-tone'], 'info');
  assert.equal(hgBadgeEl.hidden, true);
  assert.equal(hgMetaEl.hidden, false);
  assert.ok(hgMetaEl.textContent.includes('v2.40.0'));
  assert.ok(hgMetaEl.textContent.includes(pluginNote));
  assert.equal(hgMetaEl.textContent.includes('自启未注册'), false);
  assert.equal(hgMetaEl.textContent.includes('守护未运行'), false);
  assert.equal(hgRecoverBtn.hidden, true);
  assert.equal(hgLegacyPrompt.hidden, true);
});

test('Issue #268 用例 5: Windows 与 Linux 标准 ASAR 模式零回归（新装默认 enabled:true 且可正常手动开关）', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue268-case5-'));
  const winStateDir = path.join(root, 'win-state');
  const linuxStateDir = path.join(root, 'linux-state');
  fs.mkdirSync(winStateDir, { recursive: true });
  fs.mkdirSync(linuxStateDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const winReg = makeWinRegistryStub(null);

  // 1. Windows 与 Linux 标准版新装默认 enabled:true
  const winDefault = hostGuard.getHostGuardOverview({
    stateDir: winStateDir,
    platform: 'win32',
    isNativePlugin: false,
    exec: winReg.exec
  });
  assert.equal(winDefault.enabled, true);
  assert.equal(winDefault.nativePluginMode, false);
  assert.equal(winDefault.managedByOfficialPlugin, false);

  const linuxDefault = hostGuard.getHostGuardOverview({
    stateDir: linuxStateDir,
    platform: 'linux',
    isNativePlugin: false
  });
  assert.equal(linuxDefault.enabled, true);
  assert.equal(linuxDefault.nativePluginMode, false);

  // 2. 标准版支持正常手动关闭再重新开启
  const disabled = await hostGuard.disableHostGuard({
    stateDir: winStateDir,
    platform: 'win32',
    isNativePlugin: false,
    exec: winReg.exec,
    _execFileSync: () => ''
  });
  assert.equal(disabled.ok, true);
  assert.equal(disabled.overview.enabled, false);
  assert.equal(disabled.overview.disabledBy, 'user');

  const enabled = await hostGuard.enableHostGuard({
    stateDir: winStateDir,
    platform: 'win32',
    isNativePlugin: false,
    exec: winReg.exec,
    skipRuntimeSync: true,
    spawnDaemon: false,
    _execFileSync: () => ''
  });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.action, 'enabled');
  assert.equal(enabled.overview.enabled, true);
  assert.equal(enabled.overview.nativePluginMode, false);
  assert.equal(winReg.isRegistered(), true);
});
