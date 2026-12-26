'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { getStateDir, findAsarPath, isIsolatedTestPath, getRawFs, computeAsarTargetKey, normalizeTargetPathForCompare } = require('./asar-engine');
const { parseSemver, compareVersions } = require('./meter-core');
const { inspectDiskModules, invalidateDiskModulesCache, PROJECT_VERSION } = require('./modules-config');
const { disableAutostart, getAutostartStatus, resolveNodePath, isElectronExecutable } = require('./autostart');
const { restore, tryHotDispose } = require('./restore');
const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require('./launcher-config');
const { withFileLockSync } = require('./meter-storage');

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

const NATIVE_PLUGIN_FILES = [
  'plugin.json',
  'mcp_config.json',
  'package.json',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'README.md',
  'README.zh-CN.md',
  'README.en.md',
  'assets/logo.png',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/single-flight-cache.mjs',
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
  'meter-config-sync.js',
  'meter-task-quota.js',
  'meter-quota-ledger.js',
  'meter-next-prompt.js',
  'meter-quota-autostart.js',
  'meter-step-translator.js',
  'meter-github-http.js',
  'meter-star-badge.js',
  'meter-community-submit.js',
  'meter-metrics-spec.js',
  'meter-session-batch.js',
  'meter-session-bookmarks.js',
  'meter-sidebar-decorations.js',
  'meter-session-storage-stats.js',
  'meter-session-search-index.js',
  'meter-session-export.js',
  'meter-ledger-export.js',
  'meter-file-reveal.js',
  'meter-workspace-fs.js',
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
  'rehydrate/empty_response_guard.py',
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

const HOST_RELOAD_TRIGGER_FILES = [
  'sidecars/panel/single-flight-cache.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/main.mjs',
  'sidecars/panel/sidecar.json',
  'mcp_config.json',
  'package.json',
  'plugin.json'
];
const HOST_RELOAD_TRIGGER_SET = new Set(HOST_RELOAD_TRIGGER_FILES);

const REQUIRED_NATIVE_PLUGIN_FILES = Array.from(new Set([
  'plugin.json',
  'package.json',
  'mcp_config.json',
  'meter-renderer.js',
  'assets/logo.png',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/single-flight-cache.mjs',
  'sidecars/panel/sidecar-ui.html',
  'sidecars/panel/sidecar-ui.js',
  'sidecars/panel/sidecar-ui.css',
  'sidecars/panel/sidecar-i18n.json',
  'i18n/zh-CN.json',
  'i18n/i18n-runtime.js',
  'autoguard/auto_guard_hook.js',
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/empty_response_guard.py',
  'rehydrate/silent_turn_nudge.py',
  ...NATIVE_PLUGIN_FILES.filter(rel => !rel.includes('/') && rel.endsWith('.js'))
]));

const TEMP_RESIDUE_FILE_RE = /^\.ag-plug-.+\.tmp$/i;
const BACKUP_ASIDE_FILE_RE = /^\.ag-old-.+\.bak$/i;
const LOCK_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [15, 35, 75];
const SYNC_SLEEP_ARRAY = typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

function stripUtf8Bom(raw) {
  if (Buffer.isBuffer(raw)) return raw.toString('utf8').replace(/^\uFEFF/, '');
  return String(raw ?? '').replace(/^\uFEFF/, '');
}

function parseJsonText(raw) {
  return JSON.parse(stripUtf8Bom(raw));
}

function stripJsoncCommentsAndTrailingCommas(raw) {
  const src = stripUtf8Bom(raw);
  let noComments = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      noComments += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      noComments += ch;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      if (i < src.length) noComments += '\n';
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const closeIdx = src.indexOf('*/', i + 2);
      if (closeIdx === -1) {
        noComments += src.slice(i);
        break;
      }
      noComments += ' ';
      i = closeIdx + 1;
      continue;
    }
    noComments += ch;
  }

  let out = '';
  inStr = false;
  esc = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j++;
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseJsoncText(raw) {
  return JSON.parse(stripJsoncCommentsAndTrailingCommas(raw));
}

function sleepSyncShort(ms) {
  const delayMs = Math.max(0, Math.trunc(Number(ms) || 0));
  if (delayMs <= 0) return;
  if (SYNC_SLEEP_ARRAY) {
    try {
      Atomics.wait(SYNC_SLEEP_ARRAY, 0, 0, delayMs);
      return;
    } catch { }
  }
  const end = Date.now() + delayMs;
  while (Date.now() < end) { }
}

function renameWithShortBackoffSync(renameSync, srcPath, destPath, options = {}) {
  const delays = Array.isArray(options.renameRetryDelaysMs) ? options.renameRetryDelaysMs : RENAME_RETRY_DELAYS_MS;
  const sleepFn = typeof options.sleepSyncFn === 'function' ? options.sleepSyncFn : sleepSyncShort;
  let lastErr = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      renameSync(srcPath, destPath);
      return attempt;
    } catch (err) {
      lastErr = err;
      if (!err || !LOCK_ERROR_CODES.has(err.code) || attempt >= delays.length) {
        throw err;
      }
      sleepFn(delays[attempt]);
    }
  }
  throw lastErr;
}

function writeFileAtomicSync(filePath, content, options = {}) {
  const fsOps = options.fsOps || fs;
  const writeFileSync = typeof fsOps.writeFileSync === 'function' ? fsOps.writeFileSync : fs.writeFileSync;
  const renameSync = typeof fsOps.renameSync === 'function' ? fsOps.renameSync : fs.renameSync;
  const unlinkSync = typeof fsOps.unlinkSync === 'function' ? fsOps.unlinkSync : fs.unlinkSync;
  const existsSync = typeof fsOps.existsSync === 'function' ? fsOps.existsSync : fs.existsSync;
  const mkdirSync = typeof fsOps.mkdirSync === 'function' ? fsOps.mkdirSync : fs.mkdirSync;
  const parentDir = path.dirname(filePath);
  mkdirSync(parentDir, { recursive: true });
  const tmpFile = path.join(
    parentDir,
    `.ag-plug-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`
  );
  try {
    if (Buffer.isBuffer(content)) {
      writeFileSync(tmpFile, content);
    } else {
      writeFileSync(tmpFile, content, 'utf8');
    }
    fsyncFileBestEffort(tmpFile, options.fsOps);
    renameWithShortBackoffSync(renameSync, tmpFile, filePath, options);
  } catch (err) {
    try {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    } catch { }
    throw err;
  }
}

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

function fsyncFileBestEffort(filePath, fsOps) {
  const isRealFs = !fsOps || fsOps === fs;
  const openFn = isRealFs ? fs.openSync : (typeof fsOps.openSync === 'function' ? fsOps.openSync : null);
  const fsyncFn = isRealFs ? fs.fsyncSync : (typeof fsOps.fsyncSync === 'function' ? fsOps.fsyncSync : null);
  const closeFn = isRealFs ? fs.closeSync : (typeof fsOps.closeSync === 'function' ? fsOps.closeSync : null);
  if (!openFn || !fsyncFn || !closeFn) return false;
  let fd = null;
  try {
    fd = openFn(filePath, 'r+');
    fsyncFn(fd);
    return true;
  } catch (err) {
    if (fd === null && err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      try {
        fd = openFn(filePath, 'r');
        fsyncFn(fd);
        return true;
      } catch { }
    }
    return false;
  } finally {
    if (fd !== null) {
      try { closeFn(fd); } catch { }
    }
  }
}

function stagePluginFile(srcFile, destFile, options = {}) {
  const fsOps = options.fsOps || fs;
  const copyFileSync = typeof fsOps.copyFileSync === 'function' ? fsOps.copyFileSync : fs.copyFileSync;
  const writeFileSync = typeof fsOps.writeFileSync === 'function' ? fsOps.writeFileSync : fs.writeFileSync;
  const platform = options.platform || process.platform;
  const ensureExecutable = options.ensureExecutable === true && platform !== 'win32';
  const recordRollback = options.recordRollback === true;
  const transformedBytes = Buffer.isBuffer(options.transformedBytes) ? options.transformedBytes : null;

  const srcStat = transformedBytes ? null : fs.lstatSync(srcFile);
  const srcSize = transformedBytes ? transformedBytes.length : srcStat.size;
  let destStat = null;
  try {
    destStat = fs.lstatSync(destFile);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  const existedBefore = Boolean(destStat);
  let srcSha = null;
  const getSrcSha = () => {
    if (srcSha) return srcSha;
    srcSha = transformedBytes
      ? crypto.createHash('sha256').update(transformedBytes).digest('hex')
      : getCachedPluginSourceDigest(srcFile, srcStat);
    return srcSha;
  };

  if (destStat && destStat.isFile() && !destStat.isSymbolicLink() && destStat.size === srcSize) {
    const expectedSha = getSrcSha();
    const destSha = crypto.createHash('sha256').update(fs.readFileSync(destFile)).digest('hex');
    if (expectedSha === destSha) {
      if (ensureExecutable && (destStat.mode & 0o111) !== 0o111) {
        try { fs.chmodSync(destFile, 0o755); } catch { }
      }
      return {
        staged: false,
        written: false,
        unchanged: true,
        existedBefore: true,
        previousBytes: null,
        srcFile,
        destFile,
        tmpFile: null,
        transformedBytes,
        ensureExecutable,
        size: srcSize,
        sha256: expectedSha
      };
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
    if (transformedBytes) {
      writeFileSync(tmpFile, transformedBytes);
    } else {
      copyFileSync(srcFile, tmpFile);
    }
    if (ensureExecutable) {
      try { fs.chmodSync(tmpFile, 0o755); } catch { }
    }
    fsyncFileBestEffort(tmpFile, options.fsOps);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch { }
    throw err;
  }

  return {
    staged: true,
    written: false,
    unchanged: false,
    existedBefore,
    previousBytes,
    srcFile,
    destFile,
    tmpFile,
    transformedBytes,
    ensureExecutable,
    size: srcSize,
    sha256: options.computeDigest === true ? getSrcSha() : null
  };
}

function commitStagedPluginFile(staged, options = {}) {
  const fsOps = options.fsOps || fs;
  const copyFileSync = typeof fsOps.copyFileSync === 'function' ? fsOps.copyFileSync : fs.copyFileSync;
  const writeFileSync = typeof fsOps.writeFileSync === 'function' ? fsOps.writeFileSync : fs.writeFileSync;
  const renameSync = typeof fsOps.renameSync === 'function' ? fsOps.renameSync : fs.renameSync;
  const unlinkSync = typeof fsOps.unlinkSync === 'function' ? fsOps.unlinkSync : fs.unlinkSync;
  const existsSync = typeof fsOps.existsSync === 'function' ? fsOps.existsSync : fs.existsSync;
  const { srcFile, destFile, tmpFile, transformedBytes, ensureExecutable } = staged;
  const parentDir = path.dirname(destFile);

  try {
    renameWithShortBackoffSync(renameSync, tmpFile, destFile, options);
    return { method: 'rename', backupAsideFile: null };
  } catch (renameErr) {
    if (!renameErr || !LOCK_ERROR_CODES.has(renameErr.code)) {
      throw renameErr;
    }
    let backupAsideFile = null;
    let movedAside = false;
    if (existsSync(destFile)) {
      backupAsideFile = path.join(
        parentDir,
        `.ag-old-${process.pid}-${crypto.randomBytes(4).toString('hex')}.bak`
      );
      try {
        renameWithShortBackoffSync(renameSync, destFile, backupAsideFile, options);
        movedAside = true;
      } catch {
        backupAsideFile = null;
        movedAside = false;
      }
    }
    if (movedAside) {
      try {
        renameWithShortBackoffSync(renameSync, tmpFile, destFile, options);
        try {
          if (existsSync(backupAsideFile)) unlinkSync(backupAsideFile);
        } catch { }
        return { method: 'rename_aside', backupAsideFile };
      } catch (secondErr) {
        if (!existsSync(destFile) && backupAsideFile && existsSync(backupAsideFile)) {
          try { renameWithShortBackoffSync(renameSync, backupAsideFile, destFile, options); } catch { }
        }
        if (!secondErr || !LOCK_ERROR_CODES.has(secondErr.code)) {
          throw secondErr;
        }
      }
    }
    if (transformedBytes) {
      writeFileSync(destFile, transformedBytes);
    } else {
      copyFileSync(srcFile, destFile);
    }
    if (ensureExecutable) {
      try { fs.chmodSync(destFile, 0o755); } catch { }
    }
    return { method: 'copy_fallback', backupAsideFile: null };
  }
}

function syncSinglePluginFile(srcFile, destFile, options = {}) {
  const staged = stagePluginFile(srcFile, destFile, options);
  if (staged.unchanged) {
    return {
      written: false,
      unchanged: true,
      existedBefore: true,
      previousBytes: null,
      size: staged.size,
      sha256: staged.sha256
    };
  }
  try {
    const commitRes = commitStagedPluginFile(staged, options);
    return {
      written: true,
      unchanged: false,
      existedBefore: staged.existedBefore,
      previousBytes: staged.previousBytes,
      method: commitRes.method,
      backupAsideFile: commitRes.backupAsideFile,
      size: staged.size,
      sha256: staged.sha256
    };
  } finally {
    try {
      const unlinkSync = options.fsOps && typeof options.fsOps.unlinkSync === 'function' ? options.fsOps.unlinkSync : fs.unlinkSync;
      const existsSync = options.fsOps && typeof options.fsOps.existsSync === 'function' ? options.fsOps.existsSync : fs.existsSync;
      if (staged.tmpFile && existsSync(staged.tmpFile)) unlinkSync(staged.tmpFile);
    } catch { }
  }
}

function findPluginTempResidues(dirPath, baseDir = dirPath, acc = []) {
  if (!dirPath || !fs.existsSync(dirPath)) return acc;
  try {
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        findPluginTempResidues(full, baseDir, acc);
      } else if (TEMP_RESIDUE_FILE_RE.test(ent.name)) {
        acc.push(path.relative(baseDir, full).replace(/\\/g, '/'));
      }
    }
  } catch { }
  return acc;
}

function cleanupPluginTempResidue(dirPath, options = {}) {
  const result = { tempRemoved: 0, backupRemoved: 0, lockedBackups: 0 };
  if (!dirPath || !fs.existsSync(dirPath)) return result;
  const fsOps = options.fsOps || fs;
  const unlinkSync = typeof fsOps.unlinkSync === 'function' ? fsOps.unlinkSync : fs.unlinkSync;
  const walk = (cur) => {
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (TEMP_RESIDUE_FILE_RE.test(ent.name)) {
        try {
          unlinkSync(full);
          result.tempRemoved += 1;
        } catch { }
      } else if (BACKUP_ASIDE_FILE_RE.test(ent.name)) {
        try {
          unlinkSync(full);
          result.backupRemoved += 1;
        } catch {
          result.lockedBackups += 1;
        }
      }
    }
  };
  walk(dirPath);
  return result;
}

function normalizeExtractedSemver(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parsed = parseSemver(raw.trim());
  if (!parsed) return null;
  return parsed.prerelease
    ? `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.prerelease}`
    : `${parsed.major}.${parsed.minor}.${parsed.patch}`;
}

function extractVersionFromRendererText(snippet) {
  if (!snippet || typeof snippet !== 'string') return null;
  const patterns = [
    /\bconst\s+METER_VERSION\s*=\s*['"]v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)['"]/,
    /\bMETER_VERSION\s*[:=]\s*['"]v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)['"]/,
    /\bconst\s+METER_RENDERER_VERSION\s*=\s*['"]v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)['"]/,
    /\bconst\s+METER_DISPLAY_VERSION\s*=\s*['"]v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)['"]/
  ];
  for (const re of patterns) {
    const m = snippet.match(re);
    if (m && m[1]) {
      const norm = normalizeExtractedSemver(m[1]);
      if (norm) return norm;
    }
  }
  return null;
}

function extractRendererBundleVersion(rendererPath) {
  if (!rendererPath) return null;
  let fd = null;
  try {
    const st = fs.statSync(rendererPath);
    if (!st.isFile() || st.size <= 0) return null;
    fd = fs.openSync(rendererPath, 'r');
    const headLen = Math.min(st.size, 16384);
    const headBuf = Buffer.allocUnsafe(headLen);
    const headRead = fs.readSync(fd, headBuf, 0, headLen, 0);
    if (headRead > 0) {
      const headVer = extractVersionFromRendererText(headBuf.subarray(0, headRead).toString('utf8'));
      if (headVer) return headVer;
    }
    if (st.size > headLen) {
      const tailLen = Math.min(st.size - headLen, 16384);
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const tailRead = fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      if (tailRead > 0) {
        const tailVer = extractVersionFromRendererText(tailBuf.subarray(0, tailRead).toString('utf8'));
        if (tailVer) return tailVer;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { }
    }
  }
}

function isAllZeroFilePrefix(filePath, sampleBytes = 64) {
  let fd = null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size <= 0) return false;
    const len = Math.min(st.size, sampleBytes);
    const buf = Buffer.allocUnsafe(len);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, len, 0);
    if (bytesRead <= 0) return false;
    for (let i = 0; i < bytesRead; i++) {
      if (buf[i] !== 0) return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { }
    }
  }
}

function inspectNativePluginIntegrity(pluginDirInput, options = {}) {
  const pluginDir = pluginDirInput ? path.resolve(String(pluginDirInput)) : resolveNativePluginDir(options);
  const missingFiles = [];
  const mismatchedFiles = [];
  const reasons = [];
  let pluginVersion = null;
  let packageVersion = null;
  let markerVersion = null;
  let rendererVersion = null;
  let markerData = null;

  if (!pluginDir || !fs.existsSync(pluginDir)) {
    return {
      healthy: false,
      repairNeeded: true,
      pluginDir,
      pluginVersion: null,
      packageVersion: null,
      markerVersion: null,
      rendererVersion: null,
      missingFiles: ['plugin.json'],
      mismatchedFiles: [],
      tempResidues: [],
      reasons: ['plugin_dir_missing']
    };
  }

  const requiredFiles = Array.isArray(options.requiredFiles) && options.requiredFiles.length > 0
    ? options.requiredFiles
    : REQUIRED_NATIVE_PLUGIN_FILES;
  const missingSet = new Set();
  for (const rel of requiredFiles) {
    const full = path.join(pluginDir, rel);
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || st.size <= 0) {
        missingSet.add(rel);
      }
    } catch {
      missingSet.add(rel);
    }
  }
  for (const rel of missingSet) missingFiles.push(rel);
  if (missingFiles.length > 0) {
    reasons.push(`missing_or_empty_files:${missingFiles.length}`);
  }

  const tempResidues = findPluginTempResidues(pluginDir);
  if (tempResidues.length > 0) {
    reasons.push(`temp_residue_files:${tempResidues.length}`);
  }

  const readJsonVersion = (relPath) => {
    const full = path.join(pluginDir, relPath);
    if (!fs.existsSync(full)) return { exists: false, version: null, data: null, invalidJson: false };
    try {
      const parsed = parseJsonText(fs.readFileSync(full, 'utf8'));
      const ver = normalizeExtractedSemver(parsed?.version);
      return { exists: true, version: ver, data: parsed, invalidJson: false };
    } catch {
      return { exists: true, version: null, data: null, invalidJson: true };
    }
  };

  const pluginJsonInfo = readJsonVersion('plugin.json');
  pluginVersion = pluginJsonInfo.version;
  if (pluginJsonInfo.invalidJson) reasons.push('invalid_plugin_json');

  const pkgJsonInfo = readJsonVersion('package.json');
  packageVersion = pkgJsonInfo.version;
  if (pkgJsonInfo.invalidJson) reasons.push('invalid_package_json');

  const markerInfo = readJsonVersion(NATIVE_PLUGIN_MARKER_FILE);
  markerVersion = markerInfo.version;
  markerData = markerInfo.data;
  if (markerInfo.invalidJson) reasons.push('invalid_marker_json');

  const mismatchedSet = new Set();
  const rendererPath = path.join(pluginDir, 'meter-renderer.js');
  if (fs.existsSync(rendererPath)) {
    if (isAllZeroFilePrefix(rendererPath)) {
      mismatchedSet.add('meter-renderer.js');
      reasons.push('renderer_zero_bytes');
    } else {
      rendererVersion = extractRendererBundleVersion(rendererPath);
    }
  }

  const anchorVersion = pluginVersion || packageVersion || markerVersion;
  const coreTripletAligned = Boolean(
    missingFiles.length === 0
    && tempResidues.length === 0
    && !pluginJsonInfo.invalidJson
    && !pkgJsonInfo.invalidJson
    && !markerInfo.invalidJson
    && !mismatchedSet.has('meter-renderer.js')
    && pluginVersion
    && packageVersion
    && rendererVersion
    && compareVersions(pluginVersion, packageVersion) === 0
    && compareVersions(rendererVersion, pluginVersion) === 0
  );
  let markerReconciled = false;
  if (
    coreTripletAligned
    && options.autoReconcileStaleMarker === true
    && (!markerInfo.exists || !markerVersion || compareVersions(pluginVersion, markerVersion) !== 0)
  ) {
    const freshDigests = {};
    let allRequiredReadable = true;
    for (const rel of requiredFiles) {
      const cleanRel = String(rel).replace(/\\/g, '/');
      const full = path.join(pluginDir, rel);
      try {
        const buf = fs.readFileSync(full);
        freshDigests[cleanRel] = {
          size: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex')
        };
      } catch {
        allRequiredReadable = false;
        break;
      }
    }
    if (allRequiredReadable) {
      const expectedName = resolveExpectedPluginName(pluginDir, pluginJsonInfo.data?.name) || path.basename(pluginDir);
      const nextMarkerPayload = {
        managedBy: 'antigravity-context-viewer',
        edition: 'native-plugin',
        pluginName: expectedName,
        version: pluginVersion,
        rendererVersion,
        installedAt: markerData?.installedAt || new Date().toISOString(),
        reconciledAt: new Date().toISOString(),
        ...(markerVersion ? { reconciledFromVersion: markerVersion } : {}),
        fileDigests: freshDigests
      };
      const markerFullPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
      try {
        writeFileAtomicSync(markerFullPath, JSON.stringify(nextMarkerPayload, null, 2) + '\n', options);
        markerVersion = pluginVersion;
        markerData = nextMarkerPayload;
        markerReconciled = true;
      } catch { }
    }
  }

  if (pluginVersion && packageVersion && compareVersions(pluginVersion, packageVersion) !== 0) {
    reasons.push(`version_mismatch:plugin=${pluginVersion},package=${packageVersion}`);
  }
  if (pluginVersion && markerVersion && compareVersions(pluginVersion, markerVersion) !== 0) {
    reasons.push(`version_mismatch:plugin=${pluginVersion},marker=${markerVersion}`);
  }
  if (!pluginVersion && packageVersion && markerVersion && compareVersions(packageVersion, markerVersion) !== 0) {
    reasons.push(`version_mismatch:package=${packageVersion},marker=${markerVersion}`);
  }
  if (anchorVersion && rendererVersion && compareVersions(rendererVersion, anchorVersion) !== 0) {
    mismatchedSet.add('meter-renderer.js');
    reasons.push(`renderer_version_mismatch:renderer=${rendererVersion},plugin=${anchorVersion}`);
  }
  const markerRendererVersion = normalizeExtractedSemver(markerData?.rendererVersion);
  if (markerRendererVersion && rendererVersion && compareVersions(rendererVersion, markerRendererVersion) !== 0) {
    mismatchedSet.add('meter-renderer.js');
    reasons.push(`marker_renderer_mismatch:renderer=${rendererVersion},markerRenderer=${markerRendererVersion}`);
  }

  const digests = markerData && typeof markerData.fileDigests === 'object' && markerData.fileDigests !== null
    ? markerData.fileDigests
    : null;
  if (digests) {
    let digestMismatchCount = 0;
    for (const [rawRel, expected] of Object.entries(digests)) {
      if (!expected || typeof expected !== 'object') continue;
      const rel = String(rawRel).replace(/\\/g, '/');
      if (!rel || rel.startsWith('/') || rel.includes('..')) continue;
      const full = path.join(pluginDir, rel);
      let st;
      try {
        st = fs.statSync(full);
      } catch {
        if (!missingSet.has(rel)) {
          missingSet.add(rel);
          missingFiles.push(rel);
        }
        continue;
      }
      if (!st.isFile()) {
        if (!missingSet.has(rel)) {
          missingSet.add(rel);
          missingFiles.push(rel);
        }
        continue;
      }
      const expectedSize = Number(expected.size);
      if (Number.isFinite(expectedSize) && expectedSize >= 0 && st.size !== expectedSize) {
        mismatchedSet.add(rel);
        digestMismatchCount += 1;
        continue;
      }
      const expectedSha = typeof expected.sha256 === 'string' ? expected.sha256.trim().toLowerCase() : '';
      if (expectedSha && /^[0-9a-f]{64}$/.test(expectedSha)) {
        try {
          const actualSha = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
          if (actualSha !== expectedSha) {
            mismatchedSet.add(rel);
            digestMismatchCount += 1;
          }
        } catch {
          mismatchedSet.add(rel);
          digestMismatchCount += 1;
        }
      }
    }
    if (digestMismatchCount > 0) {
      reasons.push(`digest_mismatch:${digestMismatchCount}`);
    }
    if (missingFiles.length > 0 && !reasons.some(r => r.startsWith('missing_or_empty_files:'))) {
      reasons.push(`missing_or_empty_files:${missingFiles.length}`);
    }
  }

  for (const rel of mismatchedSet) mismatchedFiles.push(rel);

  const healthy = reasons.length === 0 && missingFiles.length === 0 && mismatchedFiles.length === 0 && tempResidues.length === 0;
  return {
    healthy,
    repairNeeded: !healthy,
    ...(markerReconciled ? { markerReconciled: true } : {}),
    pluginDir,
    pluginVersion,
    packageVersion,
    markerVersion,
    rendererVersion,
    missingFiles,
    mismatchedFiles,
    tempResidues,
    reasons
  };
}

function ensurePluginManifestName(pluginDir, expectedName, rollbackList = null, options = {}) {
  if (!expectedName) return { changed: false };
  const manifestPath = path.join(pluginDir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) return { changed: false };
  const rawBefore = fs.readFileSync(manifestPath);
  const manifest = parseJsonText(rawBefore);
  if (!manifest || typeof manifest !== 'object') return { changed: false };
  if (manifest.name !== expectedName) {
    if (Array.isArray(rollbackList)) {
      rollbackList.push({ destFile: manifestPath, existedBefore: true, previousBytes: rawBefore });
    }
    manifest.name = expectedName;
    const outBuf = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    writeFileAtomicSync(manifestPath, outBuf, options);
    return {
      changed: true,
      size: outBuf.length,
      sha256: crypto.createHash('sha256').update(outBuf).digest('hex')
    };
  }
  return { changed: false };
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
  const manifest = parseJsonText(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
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

function migrateOfficialConfigPluginEntry(configPath, backupDir, options = {}) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { migrated: false, reason: 'config_not_found', originalRaw: null };
  }
  const originalRaw = fs.readFileSync(configPath, 'utf8');
  let parsed;
  try {
    parsed = parseJsoncText(originalRaw);
  } catch (err) {
    throw new Error(`无法解析宿主配置文件 ${configPath}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.plugins || typeof parsed.plugins !== 'object') {
    return { migrated: false, reason: 'no_plugins_section', originalRaw };
  }
  if (!Object.prototype.hasOwnProperty.call(parsed.plugins, LEGACY_PLUGIN_FOLDER_NAME)) {
    return { migrated: false, reason: 'legacy_entry_absent', originalRaw };
  }
  if (backupDir) {
    writeFileAtomicSync(path.join(backupDir, 'config.json.bak'), originalRaw);
  }
  const legacyEntry = parsed.plugins[LEGACY_PLUGIN_FOLDER_NAME];
  const existingNewEntry = parsed.plugins[PLUGIN_FOLDER_NAME];
  const nextEntry = (existingNewEntry && typeof existingNewEntry === 'object') ? { ...existingNewEntry } : {};
  if (legacyEntry && typeof legacyEntry === 'object' && typeof legacyEntry.enabled === 'boolean') {
    nextEntry.enabled = legacyEntry.enabled;
  }
  parsed.plugins[PLUGIN_FOLDER_NAME] = nextEntry;
  delete parsed.plugins[LEGACY_PLUGIN_FOLDER_NAME];
  writeFileAtomicSync(configPath, JSON.stringify(parsed, null, 2) + '\n', options);
  return {
    migrated: true,
    preservedEnabled: typeof nextEntry.enabled === 'boolean' ? nextEntry.enabled : null,
    originalRaw
  };
}

function rewriteLegacyPluginPathReferences({
  legacyPluginDir,
  newPluginDir,
  homeDir,
  stateDir,
  rollbackSnapshots = null,
  fsOps = null,
  throwOnWriteError = false
}) {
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
    let originalBytes;
    try {
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
      originalBytes = fs.readFileSync(filePath);
    } catch {
      continue;
    }
    const raw = originalBytes.toString('utf8');
    let next = raw;
    if (next.includes(oldJsonEsc)) next = next.split(oldJsonEsc).join(newJsonEsc);
    if (next.includes(oldNormWin)) next = next.split(oldNormWin).join(newNormWin);
    if (next.includes(oldNormPosix)) next = next.split(oldNormPosix).join(newNormPosix);
    if (next !== raw) {
      if (Array.isArray(rollbackSnapshots)) {
        rollbackSnapshots.push({ filePath, originalBytes });
      }
      try {
        writeFileAtomicSync(filePath, next, { fsOps });
        updatedFiles.push(filePath);
      } catch (err) {
        if (throwOnWriteError) throw err;
      }
    }
  }
  return updatedFiles;
}

function sameDir(a, b, platform = process.platform) {
  const ra = path.resolve(String(a || ''));
  const rb = path.resolve(String(b || ''));
  return platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

const STREAM_HASH_CHUNK_BYTES = 256 * 1024;

function isAlivePid(pid, options = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  const platform = options.platform || process.platform;
  const killFn = typeof options.killFn === 'function' ? options.killFn : ((p, sig) => process.kill(p, sig));
  const execFileSyncFn = typeof options.execFileSyncFn === 'function' ? options.execFileSyncFn : execFileSync;
  try {
    killFn(n, 0);
    return true;
  } catch (err) {
    if (err?.code !== 'EPERM') return false;
    if (platform !== 'win32') return true;
    try {
      const out = String(execFileSyncFn('tasklist.exe', ['/FI', `PID eq ${n}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000
      }) || '');
      const pidRowRe = new RegExp(`^"[^"]*","${n}"`, 'm');
      return pidRowRe.test(out);
    } catch {
      return true;
    }
  }
}

function computeFileSha256Stream(filePath, rawFs = getRawFs(), chunkBytes = STREAM_HASH_CHUNK_BYTES) {
  const effectiveFs = rawFs || getRawFs();
  if (typeof effectiveFs.createReadStream === 'function') {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = effectiveFs.createReadStream(filePath, { highWaterMark: chunkBytes });
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }
  if (
    typeof effectiveFs.openSync === 'function'
    && typeof effectiveFs.readSync === 'function'
    && typeof effectiveFs.closeSync === 'function'
  ) {
    let fd = null;
    try {
      const hash = crypto.createHash('sha256');
      const buf = Buffer.allocUnsafe(chunkBytes);
      fd = effectiveFs.openSync(filePath, 'r');
      let pos = 0;
      while (true) {
        const bytesRead = effectiveFs.readSync(fd, buf, 0, buf.length, pos);
        if (!bytesRead || bytesRead <= 0) break;
        hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
        pos += bytesRead;
      }
      return Promise.resolve(hash.digest('hex'));
    } catch (err) {
      return Promise.reject(err);
    } finally {
      if (fd !== null) {
        try { effectiveFs.closeSync(fd); } catch { }
      }
    }
  }
  try {
    return Promise.resolve(crypto.createHash('sha256').update(effectiveFs.readFileSync(filePath)).digest('hex'));
  } catch (err) {
    return Promise.reject(err);
  }
}

function probeAsarLockReleased(targetAsar, rawFs = getRawFs()) {
  const effectiveFs = rawFs || getRawFs();
  if (!effectiveFs.existsSync(targetAsar)) {
    return { locked: false, exists: false };
  }
  if (typeof effectiveFs.openSync !== 'function' || typeof effectiveFs.closeSync !== 'function') {
    return { locked: false, exists: true };
  }
  let fd = null;
  try {
    fd = effectiveFs.openSync(targetAsar, 'r+');
    return { locked: false, exists: true };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { locked: false, exists: false };
    }
    if (err && LOCK_ERROR_CODES.has(err.code)) {
      return { locked: true, exists: true, code: err.code };
    }
    throw err;
  } finally {
    if (fd !== null) {
      try { effectiveFs.closeSync(fd); } catch { }
    }
  }
}

async function atomicReplaceAsarStreaming(backupPath, targetFile, expectedSha, rawFs = getRawFs()) {
  const effectiveFs = rawFs || getRawFs();
  const targetDir = path.dirname(targetFile);
  const targetBase = path.basename(targetFile);
  const stamp = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tmpFile = path.join(targetDir, `${targetBase}.ag-restore-${stamp}.tmp`);
  try {
    effectiveFs.copyFileSync(backupPath, tmpFile);
    const tmpSha = await computeFileSha256Stream(tmpFile, effectiveFs);
    if (tmpSha !== expectedSha) {
      const mismatchErr = new Error('Temporary restore archive checksum mismatch');
      mismatchErr.restoreCode = 'backup_checksum_mismatch';
      throw mismatchErr;
    }
    try {
      effectiveFs.renameSync(tmpFile, targetFile);
    } catch (err) {
      if (err && LOCK_ERROR_CODES.has(err.code)) {
        const lockErr = new Error(`Target archive locked: ${targetFile}`);
        lockErr.code = err.code;
        lockErr.asarLocked = true;
        lockErr.restoreCode = 'file_in_use';
        throw lockErr;
      }
      throw err;
    }
    const finalSha = await computeFileSha256Stream(targetFile, effectiveFs);
    if (finalSha !== expectedSha) {
      const verifyErr = new Error('Restored file checksum mismatch');
      verifyErr.restoreCode = 'restore_checksum_mismatch';
      throw verifyErr;
    }
    return expectedSha;
  } finally {
    try {
      if (effectiveFs.existsSync(tmpFile)) effectiveFs.unlinkSync(tmpFile);
    } catch { }
  }
}

function readPendingAsarRestoreState(stateDir, targetAsarPath = null, platform = process.platform) {
  try {
    const p = path.join(stateDir, PENDING_ASAR_RESTORE_FILE);
    if (!fs.existsSync(p)) return null;
    const data = parseJsonText(fs.readFileSync(p, 'utf8'));
    if (!data || typeof data !== 'object' || !data.targetAsar) return null;
    const ageMs = Date.now() - Number(data.scheduledAtMs || 0);
    if (!(ageMs >= 0 && ageMs < 10 * 60 * 1000)) {
      try { fs.unlinkSync(p); } catch { }
      return null;
    }
    if (data.pid && !isAlivePid(data.pid, { platform })) {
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

function markManifestRestoredAfterDeferred(manifestPath, targetAsar, targetKey, options = {}) {
  if (!manifestPath || !fs.existsSync(manifestPath)) return;
  const lockFn = typeof options.withFileLockSync === 'function' ? options.withFileLockSync : withFileLockSync;
  try {
    lockFn(manifestPath, () => {
      if (!fs.existsSync(manifestPath)) return;
      const info = parseJsonText(fs.readFileSync(manifestPath, 'utf8'));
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
      writeFileAtomicSync(manifestPath, JSON.stringify(info, null, 2));
    });
  } catch { }
}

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

  let verifiedBackupMeta = null;
  const verifyBackupOnceOrOnChange = async () => {
    if (!rawFs.existsSync(backupPath)) {
      return { ok: false, code: 'backup_missing' };
    }
    let st = null;
    if (typeof rawFs.statSync === 'function') {
      try {
        st = rawFs.statSync(backupPath);
      } catch (err) {
        if (err && err.code === 'ENOENT') return { ok: false, code: 'backup_missing' };
        throw err;
      }
    }
    if (
      verifiedBackupMeta
      && st
      && verifiedBackupMeta.size === st.size
      && verifiedBackupMeta.mtimeMs === st.mtimeMs
    ) {
      return { ok: true, size: verifiedBackupMeta.size, recomputed: false };
    }
    const actualBackupSha = await computeFileSha256Stream(backupPath, rawFs);
    if (actualBackupSha !== expectedSha256) {
      return { ok: false, code: 'backup_checksum_mismatch' };
    }
    verifiedBackupMeta = {
      size: st ? st.size : null,
      mtimeMs: st ? st.mtimeMs : null,
      sha256: actualBackupSha
    };
    return { ok: true, size: verifiedBackupMeta.size, recomputed: true };
  };

  try {
    const initialBackupCheck = await verifyBackupOnceOrOnChange();
    if (!initialBackupCheck.ok) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: initialBackupCheck.code };
    }
  } catch (err) {
    cleanupPendingFile();
    return { ok: false, restored: false, code: 'restore_failed', error: err?.message || String(err) };
  }

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() <= deadline) {
    if (!rawFs.existsSync(backupPath)) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: 'backup_missing' };
    }
    let lockProbe;
    try {
      lockProbe = probeAsarLockReleased(targetAsar, rawFs);
    } catch (err) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: 'restore_failed', error: err?.message || String(err) };
    }
    if (lockProbe.locked) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));
      continue;
    }

    let backupCheck;
    try {
      backupCheck = await verifyBackupOnceOrOnChange();
    } catch (err) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: 'restore_failed', error: err?.message || String(err) };
    }
    if (!backupCheck.ok) {
      cleanupPendingFile();
      return { ok: false, restored: false, code: backupCheck.code };
    }

    if (lockProbe.exists && rawFs.existsSync(targetAsar)) {
      let shouldHashTarget = true;
      if (backupCheck.size !== null && typeof rawFs.statSync === 'function') {
        try {
          const targetStat = rawFs.statSync(targetAsar);
          if (targetStat.size !== backupCheck.size) {
            shouldHashTarget = false;
          }
        } catch { }
      }
      if (shouldHashTarget) {
        try {
          const currentSha = await computeFileSha256Stream(targetAsar, rawFs);
          if (currentSha === expectedSha256) {
            markManifestRestoredAfterDeferred(manifestPath, targetAsar, payload.targetKey);
            cleanupPendingFile();
            return { ok: true, restored: true, alreadyRestored: true, restoredSha256: expectedSha256 };
          }
        } catch (err) {
          if (err && LOCK_ERROR_CODES.has(err.code)) {
            await new Promise((r) => setTimeout(r, pollIntervalMs));
            continue;
          }
        }
      }
    }

    try {
      if (typeof payload._atomicReplaceFn === 'function') {
        await payload._atomicReplaceFn(backupPath, targetAsar, expectedSha256, rawFs);
      } else {
        await atomicReplaceAsarStreaming(backupPath, targetAsar, expectedSha256, rawFs);
      }
      try {
        const resHelper = path.join(path.dirname(targetAsar), 'bin', 'cli-window-helper.exe');
        if (fs.existsSync(resHelper)) fs.unlinkSync(resHelper);
      } catch { }
      markManifestRestoredAfterDeferred(manifestPath, targetAsar, payload.targetKey);
      cleanupPendingFile();
      return { ok: true, restored: true, restoredSha256: expectedSha256 };
    } catch (err) {
      if (err && (err.asarLocked || LOCK_ERROR_CODES.has(err.code))) {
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

function isAsarVirtualPath(p) {
  return /\.asar(?:[\\/]|$)/i.test(String(p || ''));
}

function isAbsoluteAnyPlatform(p) {
  const s = String(p || '').trim();
  if (!s) return false;
  return path.isAbsolute(s) || path.win32.isAbsolute(s) || path.posix.isAbsolute(s);
}

function isRealDiskDirectory(dirPath) {
  const p = String(dirPath || '').trim();
  if (!p || isAsarVirtualPath(p)) return false;
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isRealDiskFile(filePath) {
  const p = String(filePath || '').trim();
  if (!p || isAsarVirtualPath(p)) return false;
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDeferredRestoreTestEnvironment() {
  return process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || Boolean(process.env.NODE_TEST_CONTEXT);
}

function resolveDeferredRestoreWorkerScript(stateDir, options = {}) {
  const rawScript = String(options.scriptPath || options._scriptPath || __filename).trim();
  if (rawScript && !isAsarVirtualPath(rawScript)) {
    return { ok: true, scriptPath: rawScript, resolvedFromExternal: false };
  }
  const candidates = [];
  if (stateDir) {
    candidates.push(
      path.join(stateDir, 'live-runtime', 'native-plugin-installer.js'),
      path.join(stateDir, 'live-runtime', 'lib', 'native-plugin-installer.js')
    );
  }
  const canProbePluginDir = Boolean(
    options.pluginDir
    || options.homeDir
    || (process.env.AG_METER_PLUGIN_DIR && String(process.env.AG_METER_PLUGIN_DIR).trim())
    || (!isIsolatedTestPath(stateDir) && !isDeferredRestoreTestEnvironment())
  );
  if (canProbePluginDir) {
    try {
      const pluginDir = resolveNativePluginDir(options);
      if (pluginDir) {
        candidates.push(
          path.join(pluginDir, 'native-plugin-installer.js'),
          path.join(pluginDir, 'lib', 'native-plugin-installer.js')
        );
      }
    } catch { }
  }
  for (const cand of candidates) {
    if (isRealDiskFile(cand)) {
      return { ok: true, scriptPath: path.resolve(cand), resolvedFromExternal: true };
    }
  }
  return {
    ok: false,
    scriptPath: rawScript,
    errorCode: 'deferred_script_in_asar',
    error: '未找到可用的外部延迟恢复脚本组件，请重新执行一次插件安装'
  };
}

function resolveDeferredRestoreNodeBin(options = {}) {
  const explicit = typeof options.nodeBin === 'string' && options.nodeBin.trim()
    ? options.nodeBin.trim()
    : (typeof options.nodePath === 'string' && options.nodePath.trim() ? options.nodePath.trim() : '');
  if (explicit) {
    return explicit;
  }
  const candidate = resolveNodePath(null, {
    platform: options.platform || process.platform,
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    ...(options._existsSync !== undefined ? { _existsSync: options._existsSync } : {}),
    ...(options._execPath !== undefined ? { _execPath: options._execPath } : {}),
    ...(options._isElectron !== undefined ? { _isElectron: options._isElectron } : {}),
    ...(options._probeNodeVersion !== undefined ? { _probeNodeVersion: options._probeNodeVersion } : {}),
    ...(options._execFileSync !== undefined ? { _execFileSync: options._execFileSync } : {})
  });
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  return process.execPath;
}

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

function writeWin32FallbackRestoreScript(stateDir, pendingPath, options = {}) {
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
    '$backupVerified = $false',
    '$backupVerifiedSize = -1',
    '$backupVerifiedTicks = -1',
    'while ([DateTime]::UtcNow -lt $deadline) {',
    '  if (-not (Test-Path -LiteralPath $backup)) { break }',
    '  if (Test-Path -LiteralPath $target) {',
    '    $probeLocked = $false',
    '    $probeStream = $null',
    '    try {',
    '      $probeStream = [System.IO.File]::Open($target, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)',
    '    } catch [System.IO.FileNotFoundException] {',
    '      $probeLocked = $false',
    '    } catch [System.IO.DirectoryNotFoundException] {',
    '      $probeLocked = $false',
    '    } catch {',
    '      $probeLocked = $true',
    '    } finally {',
    '      if ($null -ne $probeStream) { $probeStream.Dispose() }',
    '    }',
    '    if ($probeLocked) {',
    '      Start-Sleep -Milliseconds 500',
    '      continue',
    '    }',
    '  }',
    '  $bItem = Get-Item -LiteralPath $backup',
    '  if (-not $backupVerified -or $bItem.Length -ne $backupVerifiedSize -or $bItem.LastWriteTimeUtc.Ticks -ne $backupVerifiedTicks) {',
    '    $bsha = (Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLower()',
    '    if ($bsha -ne $expected) { break }',
    '    $backupVerified = $true',
    '    $backupVerifiedSize = $bItem.Length',
    '    $backupVerifiedTicks = $bItem.LastWriteTimeUtc.Ticks',
    '  }',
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
    '        $mTmp = $null',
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
    '          $mTmp = Join-Path (Split-Path -Parent $manifest) ((Split-Path -Leaf $manifest) + ".ag-manifest-" + $PID + ".tmp")',
    '          $jsonText = ($m | ConvertTo-Json -Depth 12) + "`n"',
    '          [System.IO.File]::WriteAllText($mTmp, $jsonText, [System.Text.UTF8Encoding]::new($false))',
    '          Move-Item -LiteralPath $mTmp -Destination $manifest -Force',
    '        } catch {',
    '          if ($mTmp -and (Test-Path -LiteralPath $mTmp)) { Remove-Item -LiteralPath $mTmp -Force -ErrorAction SilentlyContinue }',
    '        }',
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
  writeFileAtomicSync(scriptPath, psBody, { fsOps: options?._fsOps || options?.fsOps });
  return scriptPath;
}

function spawnDeferredAsarRestore(payload, options = {}) {
  if (typeof options._spawnDeferredRestore === 'function') {
    return options._spawnDeferredRestore(payload);
  }
  const platform = options.platform || process.platform;
  const stateDir = payload.stateDir || getStateDir();
  const atomicOpts = { fsOps: options._fsOps || options.fsOps };
  const hasInjectedSpawn = typeof options._spawn === 'function';
  const hasExplicitNodeBin = typeof options.nodeBin === 'string' && options.nodeBin.trim().length > 0;
  const nodeBin = String(resolveDeferredRestoreNodeBin(options) || '').trim();

  if (
    !nodeBin
    || isAsarVirtualPath(nodeBin)
    || ((!hasInjectedSpawn || hasExplicitNodeBin) && !options._existsSync && isAbsoluteAnyPlatform(nodeBin) && !isRealDiskFile(nodeBin))
  ) {
    return {
      ok: false,
      pid: null,
      errorCode: 'deferred_node_missing',
      error: '未找到延迟恢复所需的独立 Node 运行时',
      nodeBin: nodeBin || null
    };
  }

  const resolvedScript = resolveDeferredRestoreWorkerScript(stateDir, options);
  if (!resolvedScript.ok) {
    return {
      ok: false,
      pid: null,
      errorCode: resolvedScript.errorCode,
      error: resolvedScript.error,
      scriptPath: resolvedScript.scriptPath
    };
  }
  const workerScriptPath = resolvedScript.scriptPath;

  fs.mkdirSync(stateDir, { recursive: true });
  const pendingPath = path.join(stateDir, PENDING_ASAR_RESTORE_FILE);
  const record = {
    ...payload,
    scheduledAtMs: Date.now(),
    pid: null
  };
  writeFileAtomicSync(pendingPath, JSON.stringify(record, null, 2), atomicOpts);

  if (
    platform === 'win32'
    && options.useWmi !== false
    && !hasInjectedSpawn
    && (!isDeferredRestoreTestEnvironment() || options.useWmi === true)
  ) {
    try {
      const useStandaloneNode = Boolean(nodeBin && !isElectronExecutable(nodeBin) && isRealDiskFile(nodeBin) && isRealDiskFile(workerScriptPath));
      let cmdLine = '';
      if (useStandaloneNode) {
        cmdLine = `"${nodeBin}" "${workerScriptPath}" --run-pending-asar-restore "${pendingPath}"`;
      } else {
        const psWorker = writeWin32FallbackRestoreScript(stateDir, pendingPath, options);
        cmdLine = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${psWorker}"`;
      }
      const wmiPid = spawnDeferredWin32Detached(cmdLine);
      if (wmiPid) {
        record.pid = wmiPid;
        record.detachedVia = 'wmi';
        try { writeFileAtomicSync(pendingPath, JSON.stringify(record, null, 2), atomicOpts); } catch { }
        return { ok: true, pid: wmiPid, pendingPath, scriptPath: workerScriptPath, detachedVia: 'wmi' };
      }
    } catch { }
  }

  const spawnCwd = isRealDiskDirectory(path.dirname(workerScriptPath))
    ? path.dirname(workerScriptPath)
    : (isRealDiskDirectory(stateDir) ? stateDir : os.tmpdir());
  const spawnEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  let child = null;
  if (hasInjectedSpawn) {
    try {
      child = options._spawn(nodeBin, [workerScriptPath, '--run-pending-asar-restore', pendingPath], {
        cwd: spawnCwd,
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
      return {
        ok: false,
        pid: null,
        errorCode: err?.code === 'ENOENT' ? 'deferred_node_missing' : 'deferred_spawn_failed',
        error: err?.message || 'failed_to_spawn_deferred_worker'
      };
    }
  } else {
    try {
      child = spawn(nodeBin, [workerScriptPath, '--run-pending-asar-restore', pendingPath], {
        cwd: spawnCwd,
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
      return {
        ok: false,
        pid: null,
        errorCode: err?.code === 'ENOENT' ? 'deferred_node_missing' : 'deferred_spawn_failed',
        error: err?.message || 'failed_to_spawn_deferred_worker'
      };
    }
  }
  if (!child || !child.pid) {
    try { fs.unlinkSync(pendingPath); } catch { }
    return {
      ok: false,
      pid: null,
      errorCode: 'deferred_spawn_failed',
      error: 'failed_to_spawn_deferred_worker'
    };
  }
  record.pid = child.pid;
  try { writeFileAtomicSync(pendingPath, JSON.stringify(record, null, 2), atomicOpts); } catch { }
  try { child.unref(); } catch { }
  return { ok: true, pid: child.pid, pendingPath, scriptPath: workerScriptPath, detachedVia: 'spawn' };
}

function inspectNativeMigrationStatus(options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const platform = options.platform || process.platform;
  const pluginDir = resolveNativePluginDir(options);
  const legacyPluginDir = resolveLegacyPluginDir(pluginDir, options);
  const stateDir = options.stateDir || getStateDir({
    homeDir: options.homeDir,
    platform,
    ...(options.env !== undefined ? { env: options.env } : {})
  });
  const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
  let installedMarker = null;
  try {
    if (fs.existsSync(markerPath)) {
      installedMarker = parseJsonText(fs.readFileSync(markerPath, 'utf8'));
    }
  } catch { }
  const hasSidecarJson = fs.existsSync(path.join(pluginDir, 'sidecars', 'panel', 'sidecar.json'));
  const hasPluginJson = fs.existsSync(path.join(pluginDir, 'plugin.json'));
  const legacyPluginPresent = Boolean(
    legacyPluginDir &&
    !sameDir(legacyPluginDir, pluginDir, platform) &&
    fs.existsSync(path.join(legacyPluginDir, 'plugin.json'))
  );

  let asarPath = null;
  try {
    const findAsarFn = typeof options._findAsarPath === 'function' ? options._findAsarPath : findAsarPath;
    asarPath = findAsarFn(options.customPath || options.asarPath || options.path || null, {
      stateDir,
      homeDir: options.homeDir,
      platform,
      ...(options.localAppData !== undefined ? { localAppData: options.localAppData } : {}),
      ...(options.programFiles !== undefined ? { programFiles: options.programFiles } : {}),
      ...(options.extraCandidates !== undefined ? { extraCandidates: options.extraCandidates } : {}),
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.useElectronSelf !== undefined ? { useElectronSelf: options.useElectronSelf } : {}),
      ...(options.useRecordedManifest !== undefined ? { useRecordedManifest: options.useRecordedManifest } : {}),
      ...(options._rawFs ? { fs: rawFs } : {})
    });
  } catch { }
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
    ? readPendingAsarRestoreState(stateDir, asarPath, platform)
    : null;

  let legacyAutostartEnabled = false;
  try {
    const autoSt = getAutostartStatus({ homeDir: options.homeDir, platform, exec: options._autostartExec });
    legacyAutostartEnabled = Boolean(autoSt?.enabled);
  } catch { }

  const pluginInstalled = Boolean(hasPluginJson && hasSidecarJson);
  let pluginIntegrity = null;
  if (pluginInstalled) {
    try {
      pluginIntegrity = inspectNativePluginIntegrity(pluginDir, {
        ...options,
        autoReconcileStaleMarker: options.autoReconcileStaleMarker !== false
      });
    } catch { }
    if (pluginIntegrity?.markerReconciled) {
      try {
        if (fs.existsSync(markerPath)) {
          installedMarker = parseJsonText(fs.readFileSync(markerPath, 'utf8'));
        }
      } catch { }
    }
  }

  const resolvedInstalledVersion = (pluginIntegrity && pluginIntegrity.healthy && pluginIntegrity.pluginVersion)
    ? pluginIntegrity.pluginVersion
    : (installedMarker?.version || pluginIntegrity?.pluginVersion || null);

  return {
    ok: true,
    pluginDir,
    legacyPluginDir,
    legacyPluginPresent,
    pluginInstalled,
    installedVersion: resolvedInstalledVersion,
    ...(pluginIntegrity ? { pluginIntegrity } : {}),
    asarPath,
    legacyAsarPatched,
    restoreScheduled: Boolean(pendingRestore),
    pendingRestorePid: pendingRestore?.pid || null,
    legacyAutostartEnabled,
    diskModules,
    stateDir
  };
}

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

  if (options.stopHostGuard !== false) {
    try {
      const hostGuardMod = require('./host-guard');
      const stopGuardFn = typeof options._stopHostGuardDaemon === 'function'
        ? options._stopHostGuardDaemon
        : hostGuardMod.stopHostGuardDaemon;
      if (typeof stopGuardFn === 'function') {
        await stopGuardFn({
          stateDir: status.stateDir,
          homeDir: options.homeDir,
          platform: options.platform || process.platform,
          customPath: status.asarPath,
          asarPath: status.asarPath,
          silent: true,
          ...(typeof options._autostartExec === 'function' ? { exec: options._autostartExec } : {}),
          ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
        });
      }
    } catch { }
  }

  try {
    const res = await restore({
      path: status.asarPath,
      stateDir: status.stateDir,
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
  const fsOps = options._fsOps || options.fsOps;
  const copiedFiles = [];
  const writtenFiles = [];
  const unchangedFiles = [];
  const skippedMissing = [];
  const rollbackEntries = [];
  const fileDigests = {};
  const requiredSet = new Set(REQUIRED_NATIVE_PLUGIN_FILES);
  const expectedPluginName = resolveExpectedPluginName(pluginDir, options.pluginName);
  let legacyBackupDir = null;
  let legacyMoved = false;
  let configMigration = { migrated: false, originalRaw: null };
  let rewrittenPathRefs = [];
  const rewrittenPathSnapshots = [];

  const buildManifestBytesWithExpectedName = (srcManifestPath) => {
    if (!expectedPluginName || !fs.existsSync(srcManifestPath)) return null;
    try {
      const rawBuf = fs.readFileSync(srcManifestPath);
      const parsed = parseJsonText(rawBuf);
      if (parsed && typeof parsed === 'object' && parsed.name !== expectedPluginName) {
        parsed.name = expectedPluginName;
        return Buffer.from(JSON.stringify(parsed, null, 2) + '\n', 'utf8');
      }
    } catch { }
    return null;
  };

  try {
    if (!sameDir(sourceDir, pluginDir, platform)) {
      fs.mkdirSync(pluginDir, { recursive: true });
      cleanupPluginTempResidue(pluginDir, { fsOps });

      const phase1Files = NATIVE_PLUGIN_FILES.filter(rel => !HOST_RELOAD_TRIGGER_SET.has(rel));
      const phase2Files = HOST_RELOAD_TRIGGER_FILES.filter(rel => NATIVE_PLUGIN_FILES.includes(rel));

      for (const rel of phase1Files) {
        const srcFile = resolveNativeSourceFile(sourceDir, rel);
        if (!fs.existsSync(srcFile)) {
          skippedMissing.push(rel);
          continue;
        }
        const destFile = path.join(pluginDir, rel);
        const needDigest = requiredSet.has(rel);
        const syncRes = syncSinglePluginFile(srcFile, destFile, {
          fsOps,
          platform,
          ensureExecutable: rel.endsWith('.sh'),
          recordRollback: targetExistedBefore,
          computeDigest: needDigest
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
        if (needDigest && syncRes.sha256) {
          fileDigests[rel] = { size: syncRes.size, sha256: syncRes.sha256 };
        }
        copiedFiles.push(rel);
      }

      const winHelperRel = 'scripts/cli-window-helper.exe';
      const winHelperSrc = path.join(sourceDir, winHelperRel);
      if (fs.existsSync(winHelperSrc)) {
        const winHelperDest = path.join(pluginDir, winHelperRel);
        try {
          const helperSync = syncSinglePluginFile(winHelperSrc, winHelperDest, {
            fsOps,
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

      try {
        const { installNativeBinary } = require('./native-bin');
        installNativeBinary({ sourceRoot: sourceDir, stateDir, platform });
      } catch { }

      const stagedPhase2 = [];
      let markerStaged = null;
      const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
      try {
        for (const rel of phase2Files) {
          const srcFile = resolveNativeSourceFile(sourceDir, rel);
          if (!fs.existsSync(srcFile)) {
            skippedMissing.push(rel);
            continue;
          }
          const destFile = path.join(pluginDir, rel);
          const transformedBytes = rel === 'plugin.json' ? buildManifestBytesWithExpectedName(srcFile) : null;
          const needDigest = requiredSet.has(rel);
          const staged = stagePluginFile(srcFile, destFile, {
            fsOps,
            platform,
            ensureExecutable: rel.endsWith('.sh'),
            recordRollback: targetExistedBefore,
            transformedBytes,
            computeDigest: needDigest
          });
          stagedPhase2.push({ rel, staged });
          if (needDigest && staged.sha256) {
            fileDigests[rel] = { size: staged.size, sha256: staged.sha256 };
          }
        }

        if (!fileDigests['plugin.json'] && fs.existsSync(path.join(pluginDir, 'plugin.json'))) {
          ensurePluginManifestName(pluginDir, expectedPluginName, targetExistedBefore ? rollbackEntries : null, { fsOps });
          const existingManifestBuf = fs.readFileSync(path.join(pluginDir, 'plugin.json'));
          fileDigests['plugin.json'] = {
            size: existingManifestBuf.length,
            sha256: crypto.createHash('sha256').update(existingManifestBuf).digest('hex')
          };
        }

        const rendererVersion = extractRendererBundleVersion(path.join(pluginDir, 'meter-renderer.js'));
        const buildMarkerBytes = () => Buffer.from(JSON.stringify({
          managedBy: 'antigravity-context-viewer',
          edition: 'native-plugin',
          pluginName: expectedPluginName || path.basename(pluginDir),
          version: options.version || PROJECT_VERSION,
          ...(rendererVersion ? { rendererVersion } : {}),
          installedAt: new Date().toISOString(),
          sourceDir,
          fileDigests
        }, null, 2), 'utf8');
        const markerBytes = buildMarkerBytes();
        markerStaged = stagePluginFile(markerPath, markerPath, {
          fsOps,
          platform,
          ensureExecutable: false,
          recordRollback: targetExistedBefore,
          transformedBytes: markerBytes
        });

        for (const { rel, staged } of stagedPhase2) {
          if (staged.unchanged) {
            unchangedFiles.push(rel);
          } else {
            commitStagedPluginFile(staged, { fsOps, platform });
            writtenFiles.push(rel);
            if (targetExistedBefore) {
              rollbackEntries.push({
                destFile: staged.destFile,
                existedBefore: staged.existedBefore,
                previousBytes: staged.previousBytes
              });
            }
          }
          copiedFiles.push(rel);
        }

        const manifestFixRes = ensurePluginManifestName(pluginDir, expectedPluginName, targetExistedBefore ? rollbackEntries : null, { fsOps });
        let markerNeedsAtomicRefresh = Boolean(manifestFixRes && manifestFixRes.changed);
        if (markerNeedsAtomicRefresh) {
          fileDigests['plugin.json'] = {
            size: manifestFixRes.size,
            sha256: manifestFixRes.sha256
          };
        } else if (requiredSet.has('plugin.json')) {
          const finalManifestPath = path.join(pluginDir, 'plugin.json');
          if (fs.existsSync(finalManifestPath)) {
            const finalManifestBuf = fs.readFileSync(finalManifestPath);
            const finalManifestSha = crypto.createHash('sha256').update(finalManifestBuf).digest('hex');
            if (
              !fileDigests['plugin.json']
              || fileDigests['plugin.json'].size !== finalManifestBuf.length
              || fileDigests['plugin.json'].sha256 !== finalManifestSha
            ) {
              fileDigests['plugin.json'] = {
                size: finalManifestBuf.length,
                sha256: finalManifestSha
              };
              markerNeedsAtomicRefresh = true;
            }
          }
        }

        if (markerNeedsAtomicRefresh) {
          const unlinkSync = fsOps && typeof fsOps.unlinkSync === 'function' ? fsOps.unlinkSync : fs.unlinkSync;
          const existsSync = fsOps && typeof fsOps.existsSync === 'function' ? fsOps.existsSync : fs.existsSync;
          if (markerStaged && markerStaged.tmpFile && existsSync(markerStaged.tmpFile)) {
            try { unlinkSync(markerStaged.tmpFile); } catch { }
          }
          const markerExistedBefore = markerStaged ? markerStaged.existedBefore : fs.existsSync(markerPath);
          const markerPrevBytes = markerStaged && markerStaged.previousBytes !== null
            ? markerStaged.previousBytes
            : (targetExistedBefore && markerExistedBefore && fs.existsSync(markerPath) ? fs.readFileSync(markerPath) : null);
          writeFileAtomicSync(markerPath, buildMarkerBytes(), { fsOps });
          if (targetExistedBefore) {
            rollbackEntries.push({
              destFile: markerPath,
              existedBefore: markerExistedBefore,
              previousBytes: markerPrevBytes
            });
          }
        } else if (markerStaged && !markerStaged.unchanged) {
          commitStagedPluginFile(markerStaged, { fsOps, platform });
          if (targetExistedBefore) {
            rollbackEntries.push({
              destFile: markerPath,
              existedBefore: markerStaged.existedBefore,
              previousBytes: markerStaged.previousBytes
            });
          }
        }
      } finally {
        const unlinkSync = fsOps && typeof fsOps.unlinkSync === 'function' ? fsOps.unlinkSync : fs.unlinkSync;
        const existsSync = fsOps && typeof fsOps.existsSync === 'function' ? fsOps.existsSync : fs.existsSync;
        for (const { staged } of stagedPhase2) {
          try {
            if (staged && staged.tmpFile && existsSync(staged.tmpFile)) unlinkSync(staged.tmpFile);
          } catch { }
        }
        try {
          if (markerStaged && markerStaged.tmpFile && existsSync(markerStaged.tmpFile)) unlinkSync(markerStaged.tmpFile);
        } catch { }
      }
    } else {
      ensurePluginManifestName(pluginDir, expectedPluginName, null, { fsOps });
      try {
        const { installNativeBinary } = require('./native-bin');
        installNativeBinary({ sourceRoot: sourceDir, stateDir, platform });
      } catch { }
      for (const rel of REQUIRED_NATIVE_PLUGIN_FILES) {
        const full = path.join(pluginDir, rel);
        try {
          const st = fs.statSync(full);
          if (st.isFile()) {
            fileDigests[rel] = {
              size: st.size,
              sha256: crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')
            };
          }
        } catch { }
      }
      const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
      const rendererVersion = extractRendererBundleVersion(path.join(pluginDir, 'meter-renderer.js'));
      const markerPayload = {
        managedBy: 'antigravity-context-viewer',
        edition: 'native-plugin',
        pluginName: expectedPluginName || path.basename(pluginDir),
        version: options.version || PROJECT_VERSION,
        ...(rendererVersion ? { rendererVersion } : {}),
        installedAt: new Date().toISOString(),
        sourceDir,
        fileDigests
      };
      syncSinglePluginFile(markerPath, markerPath, {
        fsOps,
        platform,
        transformedBytes: Buffer.from(JSON.stringify(markerPayload, null, 2), 'utf8')
      });
    }

    if (shouldMigrateLegacy) {
      verifyInstalledPluginIntegrity(pluginDir);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupBase = options.migrationBackupDir
        ? path.resolve(String(options.migrationBackupDir))
        : path.join(stateDir, 'plugin-migration-backups');
      legacyBackupDir = path.join(backupBase, `${LEGACY_PLUGIN_FOLDER_NAME}-${stamp}`);
      moveDirectoryOutOfPlugins(legacyPluginDir, legacyBackupDir, fsOps);
      legacyMoved = true;

      configMigration = migrateOfficialConfigPluginEntry(officialConfigPath, path.join(backupBase, `config-${stamp}`), { fsOps });
      rewrittenPathRefs = rewriteLegacyPluginPathReferences({
        legacyPluginDir,
        newPluginDir: pluginDir,
        homeDir,
        stateDir,
        rollbackSnapshots: rewrittenPathSnapshots,
        fsOps,
        throwOnWriteError: true
      });
    }

    if (!sameDir(sourceDir, pluginDir, platform)) {
      cleanupPluginTempResidue(pluginDir, { fsOps });
    }
  } catch (err) {
    for (let i = rewrittenPathSnapshots.length - 1; i >= 0; i--) {
      const snap = rewrittenPathSnapshots[i];
      try {
        writeFileAtomicSync(snap.filePath, snap.originalBytes);
      } catch {
        try { fs.writeFileSync(snap.filePath, snap.originalBytes); } catch { }
      }
    }
    if (configMigration && configMigration.migrated && configMigration.originalRaw !== null) {
      try {
        writeFileAtomicSync(officialConfigPath, configMigration.originalRaw);
      } catch {
        try { fs.writeFileSync(officialConfigPath, configMigration.originalRaw, 'utf8'); } catch { }
      }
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
              try {
                writeFileAtomicSync(item.destFile, item.previousBytes);
              } catch {
                fs.writeFileSync(item.destFile, item.previousBytes);
              }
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

  const marker = parseJsonText(fs.readFileSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE), 'utf8'));

  let autostartCleaned = false;
  let legacyWatchStopped = false;
  if (options.disableLegacyAutostart !== false) {
    try {
      const st = getAutostartStatus({ homeDir: options.homeDir, platform, exec: options._autostartExec });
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
        const parsed = parseJsonText(fs.readFileSync(liveSessionFile, 'utf8'));
        const pid = Number(parsed?.pid || 0);
        const alive = isAlivePid(pid, { platform });
        if (!alive) {
          fs.unlinkSync(liveSessionFile);
        }
      }
    } catch { }
  }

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

async function uninstallNativePlugin(options = {}) {
  const sourceDir = path.resolve(String(options.sourceDir || DEFAULT_SOURCE_ROOT));
  const pluginDir = resolveNativePluginDir(options);
  const platform = options.platform || process.platform;
  const stateDir = options.stateDir || getStateDir({
    homeDir: options.homeDir,
    platform,
    ...(options.env !== undefined ? { env: options.env } : {})
  });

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
      const hotDisposeFn = typeof options._tryHotDispose === 'function' ? options._tryHotDispose : tryHotDispose;
      disposedWindows = await hotDisposeFn({
        appDataDir: options.appDataDir,
        port: options.port,
        stateDir,
        homeDir: options.homeDir,
        platform,
        ...(options.env !== undefined ? { env: options.env } : {}),
        ...(Array.isArray(options.targetPages) ? { targetPages: options.targetPages } : {}),
        ...(typeof options._createCdpClient === 'function' ? { _createCdpClient: options._createCdpClient } : {})
      });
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
      const payload = parseJsonText(fs.readFileSync(payloadFile, 'utf8'));
      runPendingAsarRestoreWorker(payload).catch(() => { });
    } catch { }
  }
}

module.exports = {
  PLUGIN_FOLDER_NAME,
  LEGACY_PLUGIN_FOLDER_NAME,
  NATIVE_PLUGIN_MARKER_FILE,
  NATIVE_PLUGIN_FILES,
  HOST_RELOAD_TRIGGER_FILES,
  REQUIRED_NATIVE_PLUGIN_FILES,
  clearPluginInstallerCaches,
  cleanupPluginTempResidue,
  stagePluginFile,
  commitStagedPluginFile,
  syncSinglePluginFile,
  stripJsoncCommentsAndTrailingCommas,
  parseJsoncText,
  migrateOfficialConfigPluginEntry,
  markManifestRestoredAfterDeferred,
  writeWin32FallbackRestoreScript,
  rewriteLegacyPluginPathReferences,
  extractRendererBundleVersion,
  inspectNativePluginIntegrity,
  isAlivePid,
  computeFileSha256Stream,
  probeAsarLockReleased,
  resolveNativePluginDir,
  resolveLegacyPluginDir,
  inspectNativeMigrationStatus,
  restoreLegacyPatchedAsar,
  runPendingAsarRestoreWorker,
  spawnDeferredAsarRestore,
  resolveDeferredRestoreNodeBin,
  resolveDeferredRestoreWorkerScript,
  installNativePlugin,
  uninstallNativePlugin
};
