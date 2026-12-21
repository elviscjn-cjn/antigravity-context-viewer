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
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { getStateDir, findAsarPath, isIsolatedTestPath, getRawFs, computeAsarTargetKey, normalizeTargetPathForCompare } = require('./asar-engine');
const { inspectDiskModules, invalidateDiskModulesCache, PROJECT_VERSION } = require('./modules-config');
const { disableAutostart, getAutostartStatus, resolveNodePath, isElectronExecutable } = require('./autostart');
const { restore, tryHotDispose, atomicReplaceAsarFromVerifiedBackup } = require('./restore');
const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require('./launcher-config');

const PLUGIN_FOLDER_NAME = 'context-viewer';
const LEGACY_PLUGIN_FOLDER_NAME = 'context-meter';
const NATIVE_PLUGIN_MARKER_FILE = '.context-meter-native-plugin.json';
const LEGACY_MANAGED_MARKER_FILE = '.managed-by-context-meter';
const PENDING_ASAR_RESTORE_FILE = '.pending-asar-restore.json';
const DEFAULT_SOURCE_ROOT = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
  ? path.resolve(__dirname, '..')
  : __dirname;

function resolveNativeSourceFile(sourceDir, rel) {
  const candidates = [
    path.join(sourceDir, rel),
    path.join(sourceDir, 'lib', rel),
    path.join(sourceDir, 'docs', 'readme', rel),
    path.join(sourceDir, 'scripts', 'installers', rel)
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return candidates[0];
}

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
  'custom-generation.js',
  'model-pricing.js',
  'provider-catalog.js',
  'custom-models.js',
  'model-icons.js',
  'role-picker.js',
  'swarm-native-bridge.js',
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
  'native-bin.js',
  'meter-autoguard.js',
  'meter-accounts.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-task-quota.js',
  'meter-quota-ledger.js',
  'meter-next-prompt.js',
  'meter-quota-autostart.js',
  'meter-step-translator.js',
  'meter-session-export.js',
  'meter-file-reveal.js',
  'meter-media-preview.js',
  'meter-main.js',
  'autostart.js',
  'macos-binary-utils.js',
  'wsl-bridge-utils.js',
  'attachment_scan.py',
  'asar-engine.js',
  'modules-config.js',
  'modular-installer.js',
  'i18n/zh-CN.json',
  'i18n/i18n-runtime.js',
  'rehydrate/README.md',
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/silent_turn_nudge.py',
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

const sourcePluginDigestCache = new Map();
const MAX_PLUGIN_DIGEST_CACHE = 160;

function clearPluginInstallerCaches() {
  sourcePluginDigestCache.clear();
}

function getCachedPluginSourceDigest(srcFile, srcStat) {
  const resolved = path.resolve(srcFile);
  const cached = sourcePluginDigestCache.get(resolved);
  if (cached && cached.mtimeMs === srcStat.mtimeMs && cached.size === srcStat.size) {
    return cached.sha256;
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
  if (sourcePluginDigestCache.size >= MAX_PLUGIN_DIGEST_CACHE && !sourcePluginDigestCache.has(resolved)) {
    const oldest = sourcePluginDigestCache.keys().next().value;
    if (oldest !== undefined) sourcePluginDigestCache.delete(oldest);
  }
  sourcePluginDigestCache.set(resolved, { mtimeMs: srcStat.mtimeMs, size: srcStat.size, sha256 });
  return sha256;
}

function syncSinglePluginFile(srcFile, destFile, options = {}) {
  const fsOps = options.fsOps || fs;
  const copyFileSync = typeof fsOps.copyFileSync === 'function' ? fsOps.copyFileSync : fs.copyFileSync;
  const renameSync = typeof fsOps.renameSync === 'function' ? fsOps.renameSync : fs.renameSync;
  const platform = options.platform || process.platform;
  const ensureExecutable = options.ensureExecutable === true && platform !== 'win32';
  const recordRollback = options.recordRollback === true;

  const srcStat = fs.lstatSync(srcFile);
  let destStat = null;
  try {
    destStat = fs.lstatSync(destFile);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  const existedBefore = Boolean(destStat);
  if (destStat && destStat.isFile() && !destStat.isSymbolicLink() && destStat.size === srcStat.size) {
    const srcSha = getCachedPluginSourceDigest(srcFile, srcStat);
    const destSha = crypto.createHash('sha256').update(fs.readFileSync(destFile)).digest('hex');
    if (srcSha === destSha) {
      if (ensureExecutable && (destStat.mode & 0o111) !== 0o111) {
        try { fs.chmodSync(destFile, 0o755); } catch { }
      }
      return { written: false, unchanged: true, existedBefore: true, previousBytes: null };
    }
  }

  let previousBytes = null;
  if (recordRollback && destStat && destStat.isFile() && !destStat.isSymbolicLink()) {
    previousBytes = fs.readFileSync(destFile);
  }

  const parentDir = path.dirname(destFile);
  fs.mkdirSync(parentDir, { recursive: true });
  if (destStat && destStat.isSymbolicLink()) {
    fs.unlinkSync(destFile);
  }

  const tmpFile = path.join(
    parentDir,
    `.ag-plug-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`
  );
  try {
    copyFileSync(srcFile, tmpFile);
    if (ensureExecutable) {
      try { fs.chmodSync(tmpFile, 0o755); } catch { }
    }
    try {
      renameSync(tmpFile, destFile);
    } catch (renameErr) {
      if (renameErr && (renameErr.code === 'EPERM' || renameErr.code === 'EBUSY' || renameErr.code === 'EACCES')) {
        copyFileSync(srcFile, destFile);
        if (ensureExecutable) {
          try { fs.chmodSync(destFile, 0o755); } catch { }
        }
      } else {
        throw renameErr;
      }
    }
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch { }
  }

  return { written: true, unchanged: false, existedBefore, previousBytes };
}

function cleanupPluginTempResidue(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  try {
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        cleanupPluginTempResidue(full);
      } else if (/^\.ag-plug-\d+-[0-9a-f]+\.tmp$/i.test(ent.name)) {
        try { fs.unlinkSync(full); } catch { }
      }
    }
  } catch { }
}

function ensurePluginManifestName(pluginDir, expectedName, rollbackList = null) {
  if (!expectedName) return;
  const manifestPath = path.join(pluginDir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) return;
  const rawBefore = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(rawBefore.toString('utf8'));
  if (!manifest || typeof manifest !== 'object') return;
  if (manifest.name !== expectedName) {
    if (Array.isArray(rollbackList)) {
      rollbackList.push({ destFile: manifestPath, existedBefore: true, previousBytes: rawBefore });
    }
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

function isAlivePid(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function readPendingAsarRestoreState(stateDir, targetAsarPath = null, platform = process.platform) {
  try {
    const p = path.join(stateDir, PENDING_ASAR_RESTORE_FILE);
    if (!fs.existsSync(p)) return null;
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!data || typeof data !== 'object' || !data.targetAsar) return null;
    const ageMs = Date.now() - Number(data.scheduledAtMs || 0);
    if (!(ageMs >= 0 && ageMs < 10 * 60 * 1000)) {
      try { fs.unlinkSync(p); } catch { }
      return null;
    }
    if (data.pid && !isAlivePid(data.pid)) {
      try { fs.unlinkSync(p); } catch { }
      return null;
    }
    if (targetAsarPath && normalizeTargetPathForCompare(data.targetAsar, platform) !== normalizeTargetPathForCompare(targetAsarPath, platform)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function markManifestRestoredAfterDeferred(manifestPath, targetAsar, targetKey) {
  if (!manifestPath || !fs.existsSync(manifestPath)) return;
  try {
    const info = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const nowIso = new Date().toISOString();
    const targetCmp = normalizeTargetPathForCompare(targetAsar);
    if (!info.installed || normalizeTargetPathForCompare(info.installed) === targetCmp) {
      info.restoredAt = nowIso;
      info.uninstalled = true;
      info.inPlaceCleaned = false;
      info.restoring = false;
    }
    const key = targetKey || computeAsarTargetKey(targetAsar);
    if (info.targets && typeof info.targets === 'object' && info.targets[key]) {
      info.targets[key] = {
        ...info.targets[key],
        restoredAt: nowIso,
        uninstalled: true,
        inPlaceCleaned: false,
        restoring: false,
        updatedAt: nowIso
      };
    }
    fs.writeFileSync(manifestPath, JSON.stringify(info, null, 2), 'utf8');
  } catch { }
}

/**
 * 退出后延迟恢复任务：等待运行中的客户端释放 app.asar 锁，原子写回已校验的原版备份并复核 SHA256。
 */
async function runPendingAsarRestoreWorker(payload = {}) {
  const rawFs = payload._rawFs || getRawFs();
  const targetAsar = payload.targetAsar ? path.resolve(String(payload.targetAsar)) : null;
  const backupPath = payload.backupPath ? path.resolve(String(payload.backupPath)) : null;
  const expectedSha256 = String(payload.expectedSha256 || '').trim().toLowerCase();
  const stateDir = payload.stateDir ? path.resolve(String(payload.stateDir)) : getStateDir();
  const manifestPath = payload.manifestPath ? path.resolve(String(payload.manifestPath)) : path.join(stateDir, 'installation.json');
  const maxWaitMs = Math.max(500, Number(payload.maxWaitMs || 5 * 60 * 1000));
  const pollIntervalMs = Math.max(30, Number(payload.pollIntervalMs || 500));
  const pendingStateFile = path.join(stateDir, PENDING_ASAR_RESTORE_FILE);

  const cleanupPendingFile = () => {
    try { if (fs.existsSync(pendingStateFile)) fs.unlinkSync(pendingStateFile); } catch { }
  };

  if (!targetAsar || !backupPath || !expectedSha256) {
    cleanupPendingFile();
    return { ok: false, restored: false, code: 'invalid_payload' };
  }

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() <= deadline) {
    if (!rawFs.existsSync(backupPath)) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: 'backup_missing' };
    }
    const actualBackupSha = crypto.createHash('sha256').update(rawFs.readFileSync(backupPath)).digest('hex');
    if (actualBackupSha !== expectedSha256) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: 'backup_checksum_mismatch' };
    }
    if (rawFs.existsSync(targetAsar)) {
      const currentSha = crypto.createHash('sha256').update(rawFs.readFileSync(targetAsar)).digest('hex');
      if (currentSha === expectedSha256) {
        markManifestRestoredAfterDeferred(manifestPath, targetAsar, payload.targetKey);
        cleanupPendingFile();
        return { ok: true, restored: true, alreadyRestored: true, restoredSha256: expectedSha256 };
      }
    }
    try {
      atomicReplaceAsarFromVerifiedBackup(backupPath, targetAsar, expectedSha256, rawFs);
      try {
        const resHelper = path.join(path.dirname(targetAsar), 'bin', 'cli-window-helper.exe');
        if (fs.existsSync(resHelper)) fs.unlinkSync(resHelper);
      } catch { }
      markManifestRestoredAfterDeferred(manifestPath, targetAsar, payload.targetKey);
      cleanupPendingFile();
      return { ok: true, restored: true, restoredSha256: expectedSha256 };
    } catch (err) {
      if (err && (err.asarLocked || err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
        await new Promise((r) => setTimeout(r, pollIntervalMs));
        continue;
      }
      cleanupPendingFile();
      return { ok: false, restored: false, code: err?.restoreCode || 'restore_failed', error: err?.message || String(err) };
    }
  }
  cleanupPendingFile();
  return { ok: false, restored: false, code: 'wait_timeout' };
}

function resolveDeferredRestoreNodeBin(options = {}) {
  const candidate = resolveNodePath(null, { platform: options.platform || process.platform });
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  return process.execPath;
}

/**
 * Windows 下使用 WMI Win32_Process.Create 拉起隐藏独立进程，脱离 Electron 宿主 Job Object，
 * 确保客户端完全退出释放 app.asar 锁后该恢复进程继续存活并完成原子替换。
 */
function spawnDeferredWin32Detached(commandLine) {
  const psEscapedCmd = String(commandLine || '').replace(/'/g, "''");
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    `$cmd = '${psEscapedCmd}'`,
    '$si = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly',
    '$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; ProcessStartupInformation = $si }',
    'if ($res.ReturnValue -ne 0) { throw ("Win32_Process.Create failed: " + $res.ReturnValue) }',
    'Write-Output ("WMI_PID=" + $res.ProcessId)'
  ].join('\n');
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  const out = execFileSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle', 'Hidden',
    '-EncodedCommand', encoded
  ], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  const m = String(out || '').match(/WMI_PID=(\d+)/);
  return m ? Number(m[1]) : null;
}

function writeWin32FallbackRestoreScript(stateDir, pendingPath) {
  const scriptPath = path.join(stateDir, '.pending-asar-restore-worker.ps1');
  const psBody = [
    '$ErrorActionPreference = "Stop"',
    `$pendingPath = ${JSON.stringify(pendingPath)}`,
    'if (-not (Test-Path -LiteralPath $pendingPath)) { exit 0 }',
    '$cfg = Get-Content -LiteralPath $pendingPath -Raw -Encoding UTF8 | ConvertFrom-Json',
    '$target = [string]$cfg.targetAsar',
    '$backup = [string]$cfg.backupPath',
    '$expected = ([string]$cfg.expectedSha256).ToLower()',
    '$manifest = [string]$cfg.manifestPath',
    '$tkey = [string]$cfg.targetKey',
    '$deadline = [DateTime]::UtcNow.AddMinutes(5)',
    'while ([DateTime]::UtcNow -lt $deadline) {',
    '  if (-not (Test-Path -LiteralPath $backup)) { break }',
    '  $bsha = (Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLower()',
    '  if ($bsha -ne $expected) { break }',
    '  $tmp = Join-Path (Split-Path -Parent $target) ((Split-Path -Leaf $target) + ".ag-restore-" + $PID + ".tmp")',
    '  try {',
    '    Copy-Item -LiteralPath $backup -Destination $tmp -Force',
    '    $tsha = (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash.ToLower()',
    '    if ($tsha -ne $expected) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue; break }',
    '    Move-Item -LiteralPath $tmp -Destination $target -Force',
    '    $fsha = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLower()',
    '    if ($fsha -eq $expected) {',
    '      $helper = Join-Path (Join-Path (Split-Path -Parent $target) "bin") "cli-window-helper.exe"',
    '      if (Test-Path -LiteralPath $helper) { Remove-Item -LiteralPath $helper -Force -ErrorAction SilentlyContinue }',
    '      if ($manifest -and (Test-Path -LiteralPath $manifest)) {',
    '        try {',
    '          $m = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json',
    '          $nowIso = [DateTime]::UtcNow.ToString("o")',
    '          $m | Add-Member -NotePropertyName restoredAt -NotePropertyValue $nowIso -Force',
    '          $m | Add-Member -NotePropertyName uninstalled -NotePropertyValue $true -Force',
    '          $m | Add-Member -NotePropertyName inPlaceCleaned -NotePropertyValue $false -Force',
    '          $m | Add-Member -NotePropertyName restoring -NotePropertyValue $false -Force',
    '          if ($m.targets -and $tkey -and ($m.targets.PSObject.Properties.Name -contains $tkey)) {',
    '            $m.targets.$tkey | Add-Member -NotePropertyName restoredAt -NotePropertyValue $nowIso -Force',
    '            $m.targets.$tkey | Add-Member -NotePropertyName uninstalled -NotePropertyValue $true -Force',
    '            $m.targets.$tkey | Add-Member -NotePropertyName inPlaceCleaned -NotePropertyValue $false -Force',
    '            $m.targets.$tkey | Add-Member -NotePropertyName restoring -NotePropertyValue $false -Force',
    '          }',
    '          $m | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $manifest -Encoding UTF8',
    '        } catch {}',
    '      }',
    '      break',
    '    }',
    '  } catch {',
    '    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }',
    '    Start-Sleep -Milliseconds 500',
    '  }',
    '}',
    'Remove-Item -LiteralPath $pendingPath -Force -ErrorAction SilentlyContinue',
    'Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue'
  ].join('\r\n');
  fs.writeFileSync(scriptPath, psBody, 'utf8');
  return scriptPath;
}

function spawnDeferredAsarRestore(payload, options = {}) {
  if (typeof options._spawnDeferredRestore === 'function') {
    return options._spawnDeferredRestore(payload);
  }
  const platform = options.platform || process.platform;
  const stateDir = payload.stateDir || getStateDir();
  fs.mkdirSync(stateDir, { recursive: true });
  const pendingPath = path.join(stateDir, PENDING_ASAR_RESTORE_FILE);
  const record = {
    ...payload,
    scheduledAtMs: Date.now(),
    pid: null
  };
  fs.writeFileSync(pendingPath, JSON.stringify(record, null, 2), 'utf8');

  const nodeBin = resolveDeferredRestoreNodeBin(options);
  if (platform === 'win32') {
    try {
      const useStandaloneNode = Boolean(nodeBin && !isElectronExecutable(nodeBin) && fs.existsSync(nodeBin));
      let cmdLine = '';
      if (useStandaloneNode) {
        cmdLine = `"${nodeBin}" "${__filename}" --run-pending-asar-restore "${pendingPath}"`;
      } else {
        const psWorker = writeWin32FallbackRestoreScript(stateDir, pendingPath);
        cmdLine = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${psWorker}"`;
      }
      const wmiPid = spawnDeferredWin32Detached(cmdLine);
      if (wmiPid) {
        record.pid = wmiPid;
        record.detachedVia = 'wmi';
        try { fs.writeFileSync(pendingPath, JSON.stringify(record, null, 2), 'utf8'); } catch { }
        return { ok: true, pid: wmiPid, pendingPath, detachedVia: 'wmi' };
      }
    } catch { }
  }

  const spawnEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  let child = null;
  try {
    child = spawn(nodeBin, [__filename, '--run-pending-asar-restore', pendingPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: spawnEnv
    });
    if (child && typeof child.on === 'function') {
      child.on('error', () => {});
    }
  } catch (err) {
    try { fs.unlinkSync(pendingPath); } catch { }
    return { ok: false, error: err?.message || 'failed_to_spawn_deferred_worker' };
  }
  if (!child || !child.pid) {
    try { fs.unlinkSync(pendingPath); } catch { }
    return { ok: false, error: 'failed_to_spawn_deferred_worker' };
  }
  record.pid = child.pid;
  try { fs.writeFileSync(pendingPath, JSON.stringify(record, null, 2), 'utf8'); } catch { }
  try { child.unref(); } catch { }
  return { ok: true, pid: child.pid, pendingPath, detachedVia: 'spawn' };
}

/**
 * 探测宿主 app.asar 是否残留旧版改盘补丁，以及原生插件当前安装状态
 */
function inspectNativeMigrationStatus(options = {}) {
  const rawFs = options._rawFs || getRawFs();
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
  if (asarPath && rawFs.existsSync(asarPath)) {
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

  const pendingRestore = legacyAsarPatched
    ? readPendingAsarRestoreState(stateDir, asarPath, options.platform || process.platform)
    : null;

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
    restoreScheduled: Boolean(pendingRestore),
    pendingRestorePid: pendingRestore?.pid || null,
    legacyAutostartEnabled,
    diskModules,
    stateDir
  };
}

/**
 * 将历史补丁版 app.asar 还原为官方原始文件（保留插件目录）
 * 严格要求存在通过 SHA256 校验的同版本官方原版备份；运行中文件被占用时绝不写一半，改为安排退出后原子完成。
 */
async function restoreLegacyPatchedAsar(options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const status = inspectNativeMigrationStatus(options);
  if (!status.asarPath || !rawFs.existsSync(status.asarPath)) {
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

  // 写回原版前停掉针对该目标的旧标准版自动恢复守护，防止恢复后被守护误判为宿主更新重新打补丁
  if (options.stopHostGuard !== false) {
    try {
      const { stopHostGuardDaemon } = require('./host-guard');
      if (typeof stopHostGuardDaemon === 'function') {
        stopHostGuardDaemon({ stateDir: status.stateDir, customPath: status.asarPath, silent: true });
      }
    } catch { }
  }

  try {
    const res = await restore({
      path: status.asarPath,
      stateDir: options.stateDir,
      homeDir: options.homeDir,
      platform: options.platform,
      skipPluginUnregistration: true,
      requireVerifiedBackup: true,
      inPlace: false,
      _rawFs: rawFs
    });
    invalidateDiskModulesCache();
    return {
      ok: true,
      restored: true,
      asarPath: status.asarPath,
      restoredSha256: res?.restoredSha256 || null,
      detail: res
    };
  } catch (err) {
    const code = err?.restoreCode || (err?.asarLocked ? 'file_in_use' : 'restore_failed');
    if (code === 'file_in_use' && err?.backupPath && err?.expectedSha256 && options.scheduleAfterExit !== false) {
      const payload = {
        targetAsar: status.asarPath,
        backupPath: err.backupPath,
        expectedSha256: err.expectedSha256,
        stateDir: status.stateDir,
        manifestPath: err.manifestPath || path.join(status.stateDir, 'installation.json'),
        targetKey: err.targetKey || computeAsarTargetKey(status.asarPath)
      };
      const spawned = spawnDeferredAsarRestore(payload, options);
      if (spawned && spawned.ok) {
        return {
          ok: true,
          restored: false,
          scheduledAfterExit: true,
          code: 'scheduled_after_exit',
          asarPath: status.asarPath,
          expectedSha256: err.expectedSha256,
          pid: spawned.pid || null
        };
      }
      return {
        ok: false,
        restored: false,
        locked: true,
        code: 'file_in_use',
        asarPath: status.asarPath,
        error: err.message
      };
    }
    return {
      ok: false,
      restored: false,
      code,
      asarPath: status.asarPath,
      ...(err?.backupHostVer ? { backupHostVer: err.backupHostVer } : {}),
      ...(err?.targetHostVer ? { targetHostVer: err.targetHostVer } : {}),
      error: err.message
    };
  }
}

/**
 * 安装或更新插件至 `~/.gemini/config/plugins/context-viewer/`
 * 若检测到受管的旧版 `context-meter` 插件目录，则在校验新目录后安全迁出备份并迁移启用状态；
 * 任何迁移步骤失败均完整回滚到迁移前状态。
 */
async function installNativePlugin(options = {}) {
  let sourceDir = path.resolve(String(options.sourceDir || DEFAULT_SOURCE_ROOT));
  if (!fs.existsSync(path.join(sourceDir, 'plugin.json')) && fs.existsSync(path.join(sourceDir, '..', 'plugin.json'))) {
    sourceDir = path.resolve(sourceDir, '..');
  }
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
  const writtenFiles = [];
  const unchangedFiles = [];
  const skippedMissing = [];
  const rollbackEntries = [];
  let legacyBackupDir = null;
  let legacyMoved = false;
  let configMigration = { migrated: false, originalRaw: null };
  let rewrittenPathRefs = [];

  try {
    if (!sameDir(sourceDir, pluginDir, platform)) {
      fs.mkdirSync(pluginDir, { recursive: true });
      for (const rel of NATIVE_PLUGIN_FILES) {
        const srcFile = resolveNativeSourceFile(sourceDir, rel);
        if (!fs.existsSync(srcFile)) {
          skippedMissing.push(rel);
          continue;
        }
        const destFile = path.join(pluginDir, rel);
        const syncRes = syncSinglePluginFile(srcFile, destFile, {
          fsOps: options._fsOps,
          platform,
          ensureExecutable: rel.endsWith('.sh'),
          recordRollback: targetExistedBefore
        });
        if (syncRes.written) {
          writtenFiles.push(rel);
          if (targetExistedBefore) {
            rollbackEntries.push({
              destFile,
              existedBefore: syncRes.existedBefore,
              previousBytes: syncRes.previousBytes
            });
          }
        } else {
          unchangedFiles.push(rel);
        }
        copiedFiles.push(rel);
      }
      // 兼容 Windows 窗口辅助程序（如果源目录存在；若文件正被运行占用则保留既有版本避免中断安装）
      const winHelperRel = 'scripts/cli-window-helper.exe';
      const winHelperSrc = path.join(sourceDir, winHelperRel);
      if (fs.existsSync(winHelperSrc)) {
        const winHelperDest = path.join(pluginDir, winHelperRel);
        try {
          const helperSync = syncSinglePluginFile(winHelperSrc, winHelperDest, {
            fsOps: options._fsOps,
            platform,
            ensureExecutable: false,
            recordRollback: targetExistedBefore
          });
          if (helperSync.written) {
            writtenFiles.push(winHelperRel);
            if (targetExistedBefore) {
              rollbackEntries.push({
                destFile: winHelperDest,
                existedBefore: helperSync.existedBefore,
                previousBytes: helperSync.previousBytes
              });
            }
          } else {
            unchangedFiles.push(winHelperRel);
          }
          copiedFiles.push(winHelperRel);
        } catch (copyErr) {
          if (!fs.existsSync(winHelperDest)) {
            throw copyErr;
          }
        }
      }
    }

    const expectedPluginName = resolveExpectedPluginName(pluginDir, options.pluginName);
    ensurePluginManifestName(pluginDir, expectedPluginName, targetExistedBefore ? rollbackEntries : null);

    try {
      const { installNativeBinary } = require('./native-bin');
      installNativeBinary({ sourceRoot: sourceDir, stateDir, platform });
    } catch { }

    const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
    if (targetExistedBefore && !sameDir(sourceDir, pluginDir, platform)) {
      const markerExisted = fs.existsSync(markerPath);
      rollbackEntries.push({
        destFile: markerPath,
        existedBefore: markerExisted,
        previousBytes: markerExisted ? fs.readFileSync(markerPath) : null
      });
    }
    const marker = {
      managedBy: 'antigravity-context-viewer',
      edition: 'native-plugin',
      pluginName: expectedPluginName || path.basename(pluginDir),
      version: options.version || PROJECT_VERSION,
      installedAt: new Date().toISOString(),
      sourceDir
    };
    fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), 'utf8');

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
    // 任意安装或迁移步骤失败时回滚至操作前状态并清理临时文件
    if (configMigration && configMigration.migrated && configMigration.originalRaw !== null) {
      try { fs.writeFileSync(officialConfigPath, configMigration.originalRaw, 'utf8'); } catch { }
    }
    if (legacyMoved && legacyBackupDir && fs.existsSync(legacyBackupDir) && !fs.existsSync(legacyPluginDir)) {
      try { moveDirectoryOutOfPlugins(legacyBackupDir, legacyPluginDir); } catch { }
    } else if (!legacyMoved && legacyBackupDir && fs.existsSync(legacyBackupDir)) {
      try { fs.rmSync(legacyBackupDir, { recursive: true, force: true }); } catch { }
    }
    if (!sameDir(sourceDir, pluginDir, platform)) {
      if (!targetExistedBefore && fs.existsSync(pluginDir)) {
        try { fs.rmSync(pluginDir, { recursive: true, force: true }); } catch { }
      } else if (targetExistedBefore && fs.existsSync(pluginDir)) {
        cleanupPluginTempResidue(pluginDir);
        for (let i = rollbackEntries.length - 1; i >= 0; i--) {
          const item = rollbackEntries[i];
          try {
            if (item.existedBefore && item.previousBytes !== null) {
              fs.writeFileSync(item.destFile, item.previousBytes);
            } else if (!item.existedBefore && fs.existsSync(item.destFile)) {
              fs.unlinkSync(item.destFile);
            }
          } catch { }
        }
      }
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
        : (fs.existsSync(path.join(__dirname, 'cli.js')) ? require('./cli') : require('../cli')).stopWatchDaemon;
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
    writtenCount: writtenFiles.length,
    unchangedCount: unchangedFiles.length,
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
  const sourceDir = path.resolve(String(options.sourceDir || DEFAULT_SOURCE_ROOT));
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

if (require.main === module && process.argv.includes('--run-pending-asar-restore')) {
  process.noAsar = true;
  const idx = process.argv.indexOf('--run-pending-asar-restore');
  const payloadFile = idx >= 0 ? process.argv[idx + 1] : null;
  if (payloadFile && fs.existsSync(payloadFile)) {
    try {
      const payload = JSON.parse(fs.readFileSync(payloadFile, 'utf8'));
      runPendingAsarRestoreWorker(payload).catch(() => { });
    } catch { }
  }
}

module.exports = {
  PLUGIN_FOLDER_NAME,
  LEGACY_PLUGIN_FOLDER_NAME,
  NATIVE_PLUGIN_MARKER_FILE,
  NATIVE_PLUGIN_FILES,
  clearPluginInstallerCaches,
  resolveNativePluginDir,
  resolveLegacyPluginDir,
  inspectNativeMigrationStatus,
  restoreLegacyPatchedAsar,
  runPendingAsarRestoreWorker,
  resolveDeferredRestoreNodeBin,
  installNativePlugin,
  uninstallNativePlugin
};
