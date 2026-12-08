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

const PLUGIN_FOLDER_NAME = 'context-viewer';
const LEGACY_PLUGIN_FOLDER_NAME = 'context-meter';
const NATIVE_PLUGIN_MARKER_FILE = '.context-meter-native-plugin.json';
const LEGACY_MANAGED_MARKER_FILE = '.managed-by-context-meter';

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
  'sidecars/panel/sidecar-i18n.json',
  'cli.js',
  'install.js',
  'restore.js',
  'native-plugin-installer.js',
  'launcher-config.js',
  'launch-proxy-probe.js',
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

function resolveLegacyPluginDir(pluginDir, options = {}) {
  if (options.legacyPluginDir) return path.resolve(String(options.legacyPluginDir));
  const resolved = path.resolve(String(pluginDir || resolveNativePluginDir(options)));
  if (path.basename(resolved).toLowerCase() === LEGACY_PLUGIN_FOLDER_NAME) return null;
  return path.join(path.dirname(resolved), LEGACY_PLUGIN_FOLDER_NAME);
}

function hasManagedPluginMarker(dirPath) {
  return fs.existsSync(path.join(dirPath, NATIVE_PLUGIN_MARKER_FILE))
    || fs.existsSync(path.join(dirPath, LEGACY_MANAGED_MARKER_FILE));
}

function ensurePluginManifestName(pluginDir, expectedName) {
  if (!expectedName) return;
  const manifestPath = path.join(pluginDir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) return;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || typeof manifest !== 'object') return;
  if (manifest.name !== expectedName) {
    manifest.name = expectedName;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
}

function resolveExpectedPluginName(pluginDir, explicitName) {
  const cleanExplicit = String(explicitName || '').trim();
  if (cleanExplicit) return cleanExplicit;
  const base = path.basename(path.resolve(String(pluginDir || ''))).toLowerCase();
  if (base === LEGACY_PLUGIN_FOLDER_NAME) return LEGACY_PLUGIN_FOLDER_NAME;
  if (base === PLUGIN_FOLDER_NAME) return PLUGIN_FOLDER_NAME;
  return null;
}

function verifyInstalledPluginIntegrity(pluginDir) {
  const required = [
    'plugin.json',
    'cli.js',
    'meter-renderer.js',
    path.join('sidecars', 'panel', 'sidecar.json'),
    path.join('sidecars', 'panel', 'main.mjs'),
    NATIVE_PLUGIN_MARKER_FILE
  ];
  for (const rel of required) {
    const full = path.join(pluginDir, rel);
    if (!fs.existsSync(full) || fs.statSync(full).size <= 0) {
      throw new Error(`新插件目录校验失败，缺少关键文件: ${rel}`);
    }
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  if (!manifest || !String(manifest.name || '').trim()) {
    throw new Error('新插件目录校验失败，plugin.json 缺少有效的 name 字段');
  }
  return true;
}

function moveDirectoryOutOfPlugins(srcDir, destDir, fsOps = {}) {
  const renameSync = typeof fsOps.renameSync === 'function' ? fsOps.renameSync : fs.renameSync;
  const cpSync = typeof fsOps.cpSync === 'function' ? fsOps.cpSync : fs.cpSync;
  const rmSync = typeof fsOps.rmSync === 'function' ? fsOps.rmSync : fs.rmSync;
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  try {
    renameSync(srcDir, destDir);
    return { method: 'rename' };
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      cpSync(srcDir, destDir, { recursive: true, force: true });
      if (!fs.existsSync(path.join(destDir, 'plugin.json'))) {
        throw new Error('跨卷备份旧插件目录校验失败');
      }
      rmSync(srcDir, { recursive: true, force: true });
      return { method: 'copy_remove' };
    }
    throw err;
  }
}

function migrateOfficialConfigPluginEntry(configPath, backupDir) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { migrated: false, reason: 'config_not_found', originalRaw: null };
  }
  const originalRaw = fs.readFileSync(configPath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(originalRaw);
  } catch (err) {
    throw new Error(`无法解析宿主配置文件 ${configPath}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.plugins || typeof parsed.plugins !== 'object') {
    return { migrated: false, reason: 'no_plugins_section', originalRaw };
  }
  if (!Object.prototype.hasOwnProperty.call(parsed.plugins, LEGACY_PLUGIN_FOLDER_NAME)) {
    return { migrated: false, reason: 'legacy_entry_absent', originalRaw };
  }
  // 备份原始 config.json，仅迁移本插件的启用项（绝不复制或伪造 sidecars 与 projects 记录）
  if (backupDir) {
    fs.mkdirSync(backupDir, { recursive: true });
    fs.writeFileSync(path.join(backupDir, 'config.json.bak'), originalRaw, 'utf8');
  }
  const legacyEntry = parsed.plugins[LEGACY_PLUGIN_FOLDER_NAME];
  const existingNewEntry = parsed.plugins[PLUGIN_FOLDER_NAME];
  const nextEntry = (existingNewEntry && typeof existingNewEntry === 'object') ? { ...existingNewEntry } : {};
  if (legacyEntry && typeof legacyEntry === 'object' && typeof legacyEntry.enabled === 'boolean') {
    nextEntry.enabled = legacyEntry.enabled;
  }
  parsed.plugins[PLUGIN_FOLDER_NAME] = nextEntry;
  delete parsed.plugins[LEGACY_PLUGIN_FOLDER_NAME];
  fs.writeFileSync(configPath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
  return {
    migrated: true,
    preservedEnabled: typeof nextEntry.enabled === 'boolean' ? nextEntry.enabled : null,
    originalRaw
  };
}

function rewriteLegacyPluginPathReferences({ legacyPluginDir, newPluginDir, homeDir, stateDir }) {
  const updatedFiles = [];
  if (!legacyPluginDir || !newPluginDir) return updatedFiles;
  const oldNormWin = legacyPluginDir.replace(/\//g, '\\');
  const newNormWin = newPluginDir.replace(/\//g, '\\');
  const oldNormPosix = legacyPluginDir.replace(/\\/g, '/');
  const newNormPosix = newPluginDir.replace(/\\/g, '/');
  const oldJsonEsc = oldNormWin.replace(/\\/g, '\\\\');
  const newJsonEsc = newNormWin.replace(/\\/g, '\\\\');

  const candidateFiles = [];
  if (homeDir) {
    candidateFiles.push(
      path.join(homeDir, '.gemini', 'settings.json'),
      path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
      path.join(homeDir, '.gemini', 'config', 'mcp_config.json')
    );
  }
  if (stateDir) {
    candidateFiles.push(
      path.join(stateDir, 'launchers', 'launch-config.json'),
      path.join(stateDir, 'launchers', 'mac-launch-config.json'),
      path.join(stateDir, 'launchers', 'shortcut-records.json')
    );
  }

  for (const filePath of candidateFiles) {
    try {
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
      const raw = fs.readFileSync(filePath, 'utf8');
      let next = raw;
      if (next.includes(oldJsonEsc)) next = next.split(oldJsonEsc).join(newJsonEsc);
      if (next.includes(oldNormWin)) next = next.split(oldNormWin).join(newNormWin);
      if (next.includes(oldNormPosix)) next = next.split(oldNormPosix).join(newNormPosix);
      if (next !== raw) {
        fs.writeFileSync(filePath, next, 'utf8');
        updatedFiles.push(filePath);
      }
    } catch { }
  }
  return updatedFiles;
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
  const legacyPluginDir = resolveLegacyPluginDir(pluginDir, options);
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
  const legacyPluginPresent = Boolean(
    legacyPluginDir &&
    !sameDir(legacyPluginDir, pluginDir, options.platform || process.platform) &&
    fs.existsSync(path.join(legacyPluginDir, 'plugin.json'))
  );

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
    legacyPluginDir,
    legacyPluginPresent,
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
 * 安装或更新插件至 `~/.gemini/config/plugins/context-viewer/`
 * 若检测到受管的旧版 `context-meter` 插件目录，则在校验新目录后安全迁出备份并迁移启用状态；
 * 任何迁移步骤失败均完整回滚到迁移前状态。
 */
async function installNativePlugin(options = {}) {
  const sourceDir = path.resolve(String(options.sourceDir || __dirname));
  const pluginDir = resolveNativePluginDir(options);
  const legacyPluginDir = resolveLegacyPluginDir(pluginDir, options);
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const stateDir = options.stateDir || getStateDir();
  const officialConfigPath = options.configPath
    ? path.resolve(String(options.configPath))
    : (process.env.AG_OFFICIAL_CONFIG_PATH
      ? path.resolve(String(process.env.AG_OFFICIAL_CONFIG_PATH))
      : path.join(homeDir, '.gemini', 'config', 'config.json'));

  if (
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(pluginDir)
  ) {
    throw new Error(`测试模式禁止写入非隔离原生插件目录: ${pluginDir}`);
  }

  // 预检同级旧插件目录：仅当存在受管标记且不含 .git 时允许自动迁移，否则中止并提示原因
  const shouldMigrateLegacy = Boolean(
    options.skipLegacyFolderMigration !== true &&
    legacyPluginDir &&
    !sameDir(legacyPluginDir, pluginDir, platform) &&
    !sameDir(legacyPluginDir, sourceDir, platform) &&
    fs.existsSync(legacyPluginDir)
  );
  if (shouldMigrateLegacy) {
    if (fs.existsSync(path.join(legacyPluginDir, '.git'))) {
      throw new Error(`检测到旧插件目录包含 .git 仓库，已中止迁移安装以防误动源码目录: ${legacyPluginDir}`);
    }
    if (!hasManagedPluginMarker(legacyPluginDir)) {
      throw new Error(`检测到旧插件目录缺少受管标记 (${NATIVE_PLUGIN_MARKER_FILE})，拒绝自动移动，请先手动备份并移走: ${legacyPluginDir}`);
    }
  }

  const targetExistedBefore = fs.existsSync(pluginDir);
  const copiedFiles = [];
  const skippedMissing = [];
  let legacyBackupDir = null;
  let legacyMoved = false;
  let configMigration = { migrated: false, originalRaw: null };
  let rewrittenPathRefs = [];

  try {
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

    const expectedPluginName = resolveExpectedPluginName(pluginDir, options.pluginName);
    ensurePluginManifestName(pluginDir, expectedPluginName);

    const marker = {
      managedBy: 'antigravity-context-viewer',
      edition: 'native-plugin',
      pluginName: expectedPluginName || path.basename(pluginDir),
      version: options.version || PROJECT_VERSION,
      installedAt: new Date().toISOString(),
      sourceDir
    };
    fs.writeFileSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE), JSON.stringify(marker, null, 2), 'utf8');

    // 先校验新目录完整性，再迁移旧文件夹到 plugins 目录以外的备份目录
    if (shouldMigrateLegacy) {
      verifyInstalledPluginIntegrity(pluginDir);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupBase = options.migrationBackupDir
        ? path.resolve(String(options.migrationBackupDir))
        : path.join(stateDir, 'plugin-migration-backups');
      legacyBackupDir = path.join(backupBase, `${LEGACY_PLUGIN_FOLDER_NAME}-${stamp}`);
      moveDirectoryOutOfPlugins(legacyPluginDir, legacyBackupDir, options._fsOps);
      legacyMoved = true;

      configMigration = migrateOfficialConfigPluginEntry(officialConfigPath, path.join(backupBase, `config-${stamp}`));
      rewrittenPathRefs = rewriteLegacyPluginPathReferences({
        legacyPluginDir,
        newPluginDir: pluginDir,
        homeDir,
        stateDir
      });
    }
  } catch (err) {
    // 任意迁移步骤失败时完整回滚至迁移前状态
    if (configMigration && configMigration.migrated && configMigration.originalRaw !== null) {
      try { fs.writeFileSync(officialConfigPath, configMigration.originalRaw, 'utf8'); } catch { }
    }
    if (legacyMoved && legacyBackupDir && fs.existsSync(legacyBackupDir) && !fs.existsSync(legacyPluginDir)) {
      try { moveDirectoryOutOfPlugins(legacyBackupDir, legacyPluginDir); } catch { }
    } else if (!legacyMoved && legacyBackupDir && fs.existsSync(legacyBackupDir)) {
      try { fs.rmSync(legacyBackupDir, { recursive: true, force: true }); } catch { }
    }
    if (shouldMigrateLegacy && !targetExistedBefore && fs.existsSync(pluginDir) && !sameDir(sourceDir, pluginDir, platform)) {
      try { fs.rmSync(pluginDir, { recursive: true, force: true }); } catch { }
    }
    const lockCodes = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);
    if (shouldMigrateLegacy && err && lockCodes.has(err.code)) {
      const wrapped = new Error(
        `旧插件文件夹正被占用，无法迁移 (${err.code}): ${legacyPluginDir}。已完整回滚，请先完全退出 Antigravity 客户端，再重新运行 install-plugin。`
      );
      wrapped.code = err.code;
      wrapped.cause = err;
      throw wrapped;
    }
    throw err;
  }

  const marker = JSON.parse(fs.readFileSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE), 'utf8'));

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

  // 完整模式默认补齐快捷方式调试端口与代理启动参数，同时将旧版启动脚本升级到带启动前代理探测的新版
  let launcherResult = null;
  const installedProbeScriptPath = path.join(pluginDir, 'launch-proxy-probe.js');
  if (options.configureLauncher !== false) {
    const cdpEnabled = options.mountMode !== 'sidecar-only';
    const proxySpec = resolveEffectiveProxyLaunchSpec({ stateDir });
    launcherResult = configureDesktopLaunchEntries({
      platform,
      homeDir: options.homeDir,
      stateDir,
      cdpEnabled,
      proxySpec,
      probeScriptPath: installedProbeScriptPath,
      allowInTest: options.allowInTest,
      _runPowerShell: options._runPowerShell
    });
    // 若用户此前生成过独立的免 TUN 启动器且代理已开启，顺带刷新为带启动前检测的新版脚本
    try {
      const standaloneName = platform === 'win32' ? 'launch-antigravity-no-tun.vbs' : 'launch-antigravity-no-tun.sh';
      const standalonePath = path.join(stateDir, standaloneName);
      if (proxySpec.enabled && fs.existsSync(standalonePath)) {
        const { createStandaloneNoTunLauncher } = require('./meter-proxy');
        createStandaloneNoTunLauncher({
          platform,
          stateDir,
          outDir: stateDir,
          proxyUrl: proxySpec.proxyUrl,
          noProxy: proxySpec.envNoProxy,
          probeScriptPath: installedProbeScriptPath,
          createShortcut: false,
          createMacApp: false
        });
      }
    } catch { }
  }

  return {
    ok: true,
    edition: 'native-plugin',
    version: marker.version,
    pluginDir,
    copiedCount: copiedFiles.length,
    skippedMissing,
    legacyMigration: {
      attempted: shouldMigrateLegacy,
      migrated: legacyMoved,
      legacyPluginDir: shouldMigrateLegacy ? legacyPluginDir : null,
      backupDir: legacyBackupDir,
      configMigrated: Boolean(configMigration.migrated),
      preservedEnabled: configMigration.preservedEnabled ?? null,
      rewrittenPathRefs
    },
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

  const legacyPluginDir = resolveLegacyPluginDir(pluginDir, options);
  const dirsToCheck = [pluginDir];
  if (!options.pluginDir && legacyPluginDir && !sameDir(legacyPluginDir, pluginDir, platform)) {
    dirsToCheck.push(legacyPluginDir);
  }

  let removed = false;
  const removedDirs = [];
  let protectedReason = null;
  for (const dirTarget of dirsToCheck) {
    if (!fs.existsSync(dirTarget)) continue;
    if (sameDir(sourceDir, dirTarget, platform)) {
      protectedReason = 'same_dir_protected';
    } else if (fs.existsSync(path.join(dirTarget, '.git')) && options.forceRemoveGit !== true) {
      protectedReason = 'git_repo_protected';
    } else if (!hasManagedPluginMarker(dirTarget) && options.force !== true) {
      protectedReason = 'unmanaged_protected';
    } else {
      fs.rmSync(dirTarget, { recursive: true, force: true });
      removed = true;
      removedDirs.push(dirTarget);
    }
  }

  return {
    ok: true,
    pluginDir,
    removed,
    removedDirs,
    protectedReason,
    disposedWindows,
    launcherCleaned
  };
}

module.exports = {
  PLUGIN_FOLDER_NAME,
  LEGACY_PLUGIN_FOLDER_NAME,
  NATIVE_PLUGIN_MARKER_FILE,
  NATIVE_PLUGIN_FILES,
  resolveNativePluginDir,
  resolveLegacyPluginDir,
  inspectNativeMigrationStatus,
  restoreLegacyPatchedAsar,
  installNativePlugin,
  uninstallNativePlugin
};
