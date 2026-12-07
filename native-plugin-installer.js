'use strict';

/**
 * 插件安装、卸载与旧版补丁还原模块 (native-plugin-installer.js)
 * 职责：
 * 1. 将插件文件部署至 Antigravity 插件目录 `~/.gemini/config/plugins/context-meter/`；
 * 2. 检测历史补丁写入 `app.asar` 的痕迹，支持按需恢复默认 `app.asar`；
 * 3. 停用旧版外置 `watch` 自启项、停止存活的旧 `watch` 守护并清理失效 `.live-session.json`，避免与 Sidecar 进程冲突；
 * 4. 按挂载模式同步桌面端快捷方式调试参数，卸载时剥离受管参数并移除插件目录。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { getStateDir, findAsarPath, isIsolatedTestPath } = require('./asar-engine');
const { inspectDiskModules, PROJECT_VERSION } = require('./modules-config');
const { disableAutostart, getAutostartStatus } = require('./autostart');
const { restore, tryHotDispose } = require('./restore');
const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require('./launcher-config');

const PLUGIN_FOLDER_NAME = 'context-meter';
const NATIVE_PLUGIN_MARKER_FILE = '.context-meter-native-plugin.json';

/**
 * 插件包包含的相对文件清单（跨平台通用）
 */
const NATIVE_PLUGIN_FILES = [
  'plugin.json',
  'mcp_config.json',
  'package.json',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'README.md',
  'README.en.md',
  'assets/logo.png',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/sidecar-ui.html',
  'sidecars/panel/sidecar-ui.js',
  'sidecars/panel/sidecar-ui.css',
  'cli.js',
  'install.js',
  'restore.js',
  'native-plugin-installer.js',
  'launcher-config.js',
  'cloudcode-proxy.js',
  'live-host.js',
  'live-i18n.js',
  'local-api.js',
  'host-recovery.js',
  'host-guard.js',
  'meter-core.js',
  'meter-renderer.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-proxy.js',
  'meter-cli-launcher.js',
  'meter-cli-monitor.js',
  'meter-cli-adapter.js',
  'meter-cli-companion.js',
  'meter-cli-ui.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-rehydrate.js',
  'meter-autoguard.js',
  'meter-accounts.js',
  'meter-task-quota.js',
  'meter-next-prompt.js',
  'meter-session-export.js',
  'meter-file-reveal.js',
  'meter-main.js',
  'autostart.js',
  'macos-binary-utils.js',
  'attachment_scan.py',
  'asar-engine.js',
  'modules-config.js',
  'modular-installer.js',
  'i18n/zh-CN.json',
  'i18n/i18n-runtime.js',
  'rehydrate/README.md',
  'rehydrate/rehydrate_after_compact.py',
  'autoguard/auto_guard_hook.js',
  'unlock/README.md',
  'unlock/language-server/README.md',
  'unlock/language-server/patch-language_server.py',
  'unlock/agy-cli/README.md',
  'unlock/agy-cli/README-Windows.md',
  'unlock/agy-cli/FINDINGS.md',
  'unlock/agy-cli/agy-patch.py',
  'unlock/agy-cli/apply.sh',
  'unlock/agy-cli/verify_tui.py',
  'install-plugin.bat',
  'install-plugin.sh',
  'uninstall-plugin.bat',
  'uninstall-plugin.sh'
];

function resolveNativePluginDir(options = {}) {
  if (options.pluginDir) return path.resolve(String(options.pluginDir));
  if (process.env.AG_METER_PLUGIN_DIR && String(process.env.AG_METER_PLUGIN_DIR).trim()) {
    return path.resolve(String(process.env.AG_METER_PLUGIN_DIR).trim());
  }
  const homeDir = options.homeDir || os.homedir();
  return path.join(homeDir, '.gemini', 'config', 'plugins', PLUGIN_FOLDER_NAME);
}

function sameDir(a, b, platform = process.platform) {
  const ra = path.resolve(String(a || ''));
  const rb = path.resolve(String(b || ''));
  return platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/**
 * 探测宿主 app.asar 是否残留旧版改盘补丁，以及原生插件当前安装状态
 */
function inspectNativeMigrationStatus(options = {}) {
  const pluginDir = resolveNativePluginDir(options);
  const stateDir = options.stateDir || getStateDir();
  const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
  let installedMarker = null;
  try {
    if (fs.existsSync(markerPath)) {
      installedMarker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    }
  } catch { }
  const hasSidecarJson = fs.existsSync(path.join(pluginDir, 'sidecars', 'panel', 'sidecar.json'));
  const hasPluginJson = fs.existsSync(path.join(pluginDir, 'plugin.json'));

  let asarPath = null;
  try { asarPath = findAsarPath(options.customPath || null); } catch { }
  let legacyAsarPatched = false;
  let diskModules = null;
  if (asarPath && fs.existsSync(asarPath)) {
    try {
      diskModules = inspectDiskModules(asarPath);
      legacyAsarPatched = Boolean(
        diskModules?.meter ||
        diskModules?.proxy ||
        diskModules?.proxyReady ||
        diskModules?.chinese ||
        diskModules?.chineseReady
      );
    } catch { }
  }

  let legacyAutostartEnabled = false;
  try {
    const autoSt = getAutostartStatus({ homeDir: options.homeDir, platform: options.platform });
    legacyAutostartEnabled = Boolean(autoSt?.enabled);
  } catch { }

  return {
    ok: true,
    pluginDir,
    pluginInstalled: Boolean(hasPluginJson && hasSidecarJson),
    installedVersion: installedMarker?.version || null,
    asarPath,
    legacyAsarPatched,
    legacyAutostartEnabled,
    diskModules,
    stateDir
  };
}

/**
 * 将历史补丁版 app.asar 还原为原始文件（保留插件目录）
 */
async function restoreLegacyPatchedAsar(options = {}) {
  const status = inspectNativeMigrationStatus(options);
  if (!status.asarPath || !fs.existsSync(status.asarPath)) {
    return { ok: true, restored: false, reason: 'asar_not_found' };
  }
  if (!status.legacyAsarPatched) {
    return { ok: true, restored: false, reason: 'already_clean', asarPath: status.asarPath };
  }
  if (
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(status.asarPath)
  ) {
    return { ok: false, blocked: true, reason: 'test_mode_isolated', asarPath: status.asarPath };
  }

  try {
    const res = await restore({
      path: status.asarPath,
      stateDir: options.stateDir,
      homeDir: options.homeDir,
      platform: options.platform,
      skipPluginUnregistration: true,
      inPlace: options.inPlace === true
    });
    return { ok: true, restored: true, asarPath: status.asarPath, detail: res };
  } catch (err) {
    return { ok: false, restored: false, asarPath: status.asarPath, error: err.message };
  }
}

/**
 * 安装或更新插件至 `~/.gemini/config/plugins/context-meter/`
 */
async function installNativePlugin(options = {}) {
  const sourceDir = path.resolve(String(options.sourceDir || __dirname));
  const pluginDir = resolveNativePluginDir(options);
  const platform = options.platform || process.platform;
  const stateDir = options.stateDir || getStateDir();

  if (
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(pluginDir)
  ) {
    throw new Error(`测试模式禁止写入非隔离原生插件目录: ${pluginDir}`);
  }

  const copiedFiles = [];
  const skippedMissing = [];

  if (!sameDir(sourceDir, pluginDir, platform)) {
    fs.mkdirSync(pluginDir, { recursive: true });
    for (const rel of NATIVE_PLUGIN_FILES) {
      const srcFile = path.join(sourceDir, rel);
      if (!fs.existsSync(srcFile)) {
        skippedMissing.push(rel);
        continue;
      }
      const destFile = path.join(pluginDir, rel);
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.copyFileSync(srcFile, destFile);
      if (rel.endsWith('.sh') && platform !== 'win32') {
        try { fs.chmodSync(destFile, 0o755); } catch { }
      }
      copiedFiles.push(rel);
    }
    // 兼容 Windows 窗口辅助程序（如果源目录存在；若文件正被运行占用则保留既有版本避免中断安装）
    const winHelperRel = 'scripts/cli-window-helper.exe';
    const winHelperSrc = path.join(sourceDir, winHelperRel);
    if (fs.existsSync(winHelperSrc)) {
      const winHelperDest = path.join(pluginDir, winHelperRel);
      fs.mkdirSync(path.dirname(winHelperDest), { recursive: true });
      try {
        fs.copyFileSync(winHelperSrc, winHelperDest);
        copiedFiles.push(winHelperRel);
      } catch (copyErr) {
        if (!fs.existsSync(winHelperDest)) {
          throw copyErr;
        }
      }
    }
  }

  const marker = {
    managedBy: 'antigravity-context-viewer',
    edition: 'native-plugin',
    version: options.version || PROJECT_VERSION,
    installedAt: new Date().toISOString(),
    sourceDir
  };
  fs.writeFileSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE), JSON.stringify(marker, null, 2), 'utf8');

  // 停用旧版外置 watch 自启项、停止存活的旧 watch 守护并清理无主 .live-session.json
  let autostartCleaned = false;
  let legacyWatchStopped = false;
  if (options.disableLegacyAutostart !== false) {
    try {
      const st = getAutostartStatus({ homeDir: options.homeDir, platform });
      if (st?.enabled) {
        const dRes = await disableAutostart({ homeDir: options.homeDir, platform, exec: options._autostartExec });
        autostartCleaned = Boolean(dRes && dRes.ok !== false);
      }
    } catch {
      autostartCleaned = false;
    }
    try {
      const stopFn = typeof options._stopWatchDaemon === 'function'
        ? options._stopWatchDaemon
        : require('./cli').stopWatchDaemon;
      if (typeof stopFn === 'function') {
        const stopRes = await stopFn({ stateDir });
        legacyWatchStopped = Boolean(stopRes && stopRes.stopped);
      }
    } catch { }
    try {
      const liveSessionFile = path.join(stateDir, '.live-session.json');
      if (fs.existsSync(liveSessionFile)) {
        const parsed = JSON.parse(fs.readFileSync(liveSessionFile, 'utf8'));
        const pid = Number(parsed?.pid || 0);
        let alive = false;
        if (Number.isInteger(pid) && pid > 0) {
          try {
            process.kill(pid, 0);
            alive = true;
          } catch (e) {
            alive = e?.code === 'EPERM';
          }
        }
        if (!alive) {
          fs.unlinkSync(liveSessionFile);
        }
      }
    } catch { }
  }

  // 按需还原旧版 app.asar 补丁
  let asarMigration = { ok: true, restored: false, reason: 'skipped' };
  if (options.restoreLegacyAsar === true) {
    asarMigration = await restoreLegacyPatchedAsar(options);
  } else {
    const migSnap = inspectNativeMigrationStatus(options);
    asarMigration = {
      ok: true,
      restored: false,
      legacyAsarPatched: migSnap.legacyAsarPatched,
      asarPath: migSnap.asarPath
    };
  }

  // 完整模式默认补齐快捷方式调试端口与代理启动参数
  let launcherResult = null;
  if (options.configureLauncher !== false) {
    const cdpEnabled = options.mountMode !== 'sidecar-only';
    const proxySpec = resolveEffectiveProxyLaunchSpec({ stateDir });
    launcherResult = configureDesktopLaunchEntries({
      platform,
      homeDir: options.homeDir,
      stateDir,
      cdpEnabled,
      proxySpec,
      allowInTest: options.allowInTest,
      _runPowerShell: options._runPowerShell
    });
  }

  return {
    ok: true,
    edition: 'native-plugin',
    version: marker.version,
    pluginDir,
    copiedCount: copiedFiles.length,
    skippedMissing,
    autostartCleaned,
    legacyWatchStopped,
    asarMigration,
    launcherResult
  };
}

/**
 * 卸载插件（清理窗口注入、还原快捷方式并移除插件目录）
 */
async function uninstallNativePlugin(options = {}) {
  const sourceDir = path.resolve(String(options.sourceDir || __dirname));
  const pluginDir = resolveNativePluginDir(options);
  const platform = options.platform || process.platform;
  const stateDir = options.stateDir || getStateDir();

  if (
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(pluginDir)
  ) {
    throw new Error(`测试模式禁止删除非隔离原生插件目录: ${pluginDir}`);
  }

  let disposedWindows = false;
  if (options.skipHotDispose !== true) {
    try {
      disposedWindows = await tryHotDispose({ appDataDir: options.appDataDir, port: options.port });
    } catch { }
  }

  let launcherCleaned = null;
  if (options.cleanLauncher !== false) {
    launcherCleaned = configureDesktopLaunchEntries({
      platform,
      homeDir: options.homeDir,
      stateDir,
      cdpEnabled: false,
      proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
      allowInTest: options.allowInTest,
      _runPowerShell: options._runPowerShell
    });
  }

  let removed = false;
  let protectedReason = null;
  if (fs.existsSync(pluginDir)) {
    if (sameDir(sourceDir, pluginDir, platform)) {
      protectedReason = 'same_dir_protected';
    } else if (fs.existsSync(path.join(pluginDir, '.git')) && options.forceRemoveGit !== true) {
      protectedReason = 'git_repo_protected';
    } else if (!fs.existsSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE)) && options.force !== true) {
      protectedReason = 'unmanaged_protected';
    } else {
      fs.rmSync(pluginDir, { recursive: true, force: true });
      removed = true;
    }
  }

  return {
    ok: true,
    pluginDir,
    removed,
    protectedReason,
    disposedWindows,
    launcherCleaned
  };
}

module.exports = {
  PLUGIN_FOLDER_NAME,
  NATIVE_PLUGIN_MARKER_FILE,
  NATIVE_PLUGIN_FILES,
  resolveNativePluginDir,
  inspectNativeMigrationStatus,
  restoreLegacyPatchedAsar,
  installNativePlugin,
  uninstallNativePlugin
};
