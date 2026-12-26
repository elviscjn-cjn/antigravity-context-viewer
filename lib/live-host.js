'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const { runPublicFileAction } = require('./meter-file-reveal');
const http = require('http');
const crypto = require('crypto');
const REAL_CHILD_PROCESS_SPAWN = require('child_process').spawn;

function isExternalOpenBlockedInTestMode(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const env = opts.env || process.env;
  const inTestEnv = String(env?.AG_METER_TEST_MODE || '').trim() === '1'
    || Boolean(env?.NODE_TEST_CONTEXT);
  if (!inTestEnv) return false;
  const currentSpawn = require('child_process').spawn;
  const customSpawn = opts.spawn;
  const hasControlledFakeSpawn = typeof customSpawn === 'function'
    && customSpawn !== REAL_CHILD_PROCESS_SPAWN
    && customSpawn !== currentSpawn;
  return !hasControlledFakeSpawn;
}
const {
  connect,
  createReadHotPathCache,
  normalizeLoopbackOrigin,
  resolveDaemonHubForOrigin,
  parseExplicitPort,
  getAppDataDir,
  discoverAntigravityCdp,
  createCdpClient,
  HANS_CANDIDATE_PORTS
} = require('./local-api');
const {
  collect,
  collectTurnState,
  getTokenHistoryResponse,
  collectSessionTimelineAsync,
  fetchQuotaSnapshotFromHost,
  evaluateSharedAutoQuotaGate,
  checkUpdateAsync,
  applyUpdateAsync,
  recordModelCallsAsync,
  getPluginSettings,
  savePluginSettings,
  savePluginSettingsAsync,
  stripClientSettingsPathOverrides,
  launchCliSession,
  getContextUnlockStatus,
  applyContextUnlockAsync,
  restoreContextUnlockAsync,
  syncPricingCatalogAsync
} = require('./meter-collector');
const { normalizeProxyUrl, normalizeBypassListForCompare, parseAndValidateProxyUrl, redactProxyUrl, requestWithProxyTunnel } = require('./meter-proxy');
const { getStateDir, findAsarPath, builtinAsar, getRawFs, isIsolatedTestPath } = require('./asar-engine');
const { safeWriteJsonSync } = require('./meter-storage');
const { PROJECT_VERSION, getHostCoreBuildId } = require('./modules-config');
const { compareVersions } = require('./meter-core');

function compareHostSemver(vA, vB) {
  const parse = (raw) => {
    const m = String(raw || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const a = parse(vA);
  const b = parse(vB);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return 0;
}

function isLiveHostTargetVersionAtLeast(currentVersion, targetVersion = '2.34.0') {
  const cmp = compareHostSemver(currentVersion, targetVersion);
  return cmp !== null && cmp >= 0;
}

function resolveLiveHostTargetVersion() {
  const envVer = String(process.env.AG_HOST_VERSION || '').trim();
  if (envVer) return envVer;
  try {
    const stateDir = getStateDir();
    const manifestP = path.join(stateDir, 'installation.json');
    if (fs.existsSync(manifestP)) {
      const m = JSON.parse(fs.readFileSync(manifestP, 'utf8'));
      if (m?.version) return String(m.version);
    }
  } catch { }
  try {
    const rawFs = getRawFs();
    const asarPath = findAsarPath(null);
    if (asarPath && rawFs.existsSync(asarPath)) {
      const pkg = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json').toString('utf8'));
      if (pkg?.version) return String(pkg.version);
    }
  } catch { }
  return '2.34.0';
}

const liveBootProxySnapshot = (() => {
  const bootInfo = (typeof globalThis !== 'undefined' && globalThis.__AG_PROXY_BOOT_INFO__ && globalThis.__AG_PROXY_BOOT_INFO__.injectedAtStartup)
    ? globalThis.__AG_PROXY_BOOT_INFO__
    : null;
  if (bootInfo) {
    return {
      injectedAtStartup: true,
      enabled: Boolean(bootInfo.active && bootInfo.proxyUrl),
      proxyUrl: bootInfo.proxyUrl || null,
      bypassList: typeof bootInfo.bypassList === 'string' ? bootInfo.bypassList : null
    };
  }
  const envProxy = normalizeProxyUrl(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy || '');
  const envBypass = String(process.env.NO_PROXY || process.env.no_proxy || '').trim() || null;
  return {
    injectedAtStartup: false,
    enabled: Boolean(envProxy),
    proxyUrl: envProxy || null,
    bypassList: envBypass
  };
})();

const liveBootChineseSnapshots = new Map();

function resolveLiveBootChineseSnapshot(customAsarPath = null) {
  const key = `${String(process.env.AG_METER_STATE_DIR || '__default__')}|${String(customAsarPath || '__auto__')}`;
  if (liveBootChineseSnapshots.has(key)) return liveBootChineseSnapshots.get(key);
  let snap = { enabled: false, language: 'en' };
  try {
    const { isIsolatedTestPath } = require('./asar-engine');
    const inIsolatedEnv = Boolean(
      process.env.AG_METER_TEST_MODE === '1' ||
      isIsolatedTestPath(process.env.APPDATA) ||
      isIsolatedTestPath(process.env.AG_METER_STATE_DIR)
    );
    if (inIsolatedEnv && !customAsarPath) {
      liveBootChineseSnapshots.set(key, snap);
      return snap;
    }
    const { loadModulesConfig, inspectDiskModules } = require('./modules-config');
    const cfg = loadModulesConfig();
    const disk = inspectDiskModules(customAsarPath || null);
    const ch = cfg?.modules?.chinese || {};
    const diskReady = disk.chineseReady !== undefined ? Boolean(disk.chineseReady) : Boolean(disk.chinese);
    const active = Boolean(ch.enabled && String(ch.language || '').toLowerCase() !== 'en' && diskReady);
    snap = {
      enabled: active,
      language: String(ch.language || (ch.enabled ? 'zh-CN' : 'en'))
    };
  } catch { }
  liveBootChineseSnapshots.set(key, snap);
  return snap;
}
try { resolveLiveBootChineseSnapshot(); } catch { }

const LOOPBACK_ORIGIN_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const LOOPBACK_IPV4_RE = /^127(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function isIpv6LoopbackLiteral(rawAddr) {
  if (typeof rawAddr !== 'string') return false;
  const addr = rawAddr.trim().toLowerCase();
  if (!addr || !addr.includes(':') || !/^[0-9a-f:]+$/.test(addr)) return false;
  if (!net.isIPv6(addr)) return false;
  const doubleParts = addr.split('::');
  if (doubleParts.length > 2) return false;
  const left = doubleParts[0] ? doubleParts[0].split(':') : [];
  const right = doubleParts.length === 2 && doubleParts[1] ? doubleParts[1].split(':') : [];
  const missing = doubleParts.length === 2 ? (8 - left.length - right.length) : 0;
  if (doubleParts.length === 2 ? missing < 1 : left.length !== 8) return false;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return false;
  for (let i = 0; i < 7; i += 1) {
    if (parseInt(groups[i], 16) !== 0) return false;
  }
  return parseInt(groups[7], 16) === 1;
}

function normalizeLoopbackHostValue(rawHost) {
  if (typeof rawHost !== 'string') return null;
  const raw = rawHost.trim().toLowerCase();
  if (!raw || /[\s\x00-\x1f\x7f%]/.test(raw)) return null;
  if (raw.startsWith('[') || raw.endsWith(']')) {
    if (!raw.startsWith('[') || !raw.endsWith(']')) return null;
    return isIpv6LoopbackLiteral(raw.slice(1, -1)) ? '::1' : null;
  }
  if (raw === 'localhost') return 'localhost';
  if (LOOPBACK_IPV4_RE.test(raw)) return raw;
  return isIpv6LoopbackLiteral(raw) ? '::1' : null;
}

function isLoopbackHostname(rawHost) {
  return normalizeLoopbackHostValue(rawHost) !== null;
}

function resolveLoopbackOriginTarget(rawOrigin) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) return null;
  const trimmed = rawOrigin.trim();
  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const hostname = normalizeLoopbackHostValue(parsed.hostname);
    if (!hostname) return null;
    const parsedPort = parsed.port ? Number(parsed.port) : null;
    if (parsedPort !== null && (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)) {
      return null;
    }
    return {
      hostname,
      port: parsedPort,
      protocol: parsed.protocol,
      origin: parsed.origin
    };
  } catch {
    return null;
  }
}

function stripRouteQueryAndHash(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return '/';
  if (/^https?:\/\//i.test(text)) {
    try {
      return new URL(text).pathname || '/';
    } catch { }
  }
  const hashIdx = text.indexOf('#');
  const noHash = hashIdx >= 0 ? text.slice(0, hashIdx) : text;
  const queryIdx = noHash.indexOf('?');
  const pathname = queryIdx >= 0 ? noHash.slice(0, queryIdx) : noHash;
  return pathname || '/';
}

function hasAllowedLoopbackOrigin(allowedSet, candidate) {
  if (!candidate || !(allowedSet instanceof Set)) return false;
  if (allowedSet.has(candidate)) return true;
  const norm = normalizeLoopbackOrigin(candidate);
  if (!norm) return false;
  if (allowedSet.has(norm)) return true;
  try {
    const u = new URL(norm);
    if (!isLoopbackHostname(u.hostname)) return false;
    const portPart = u.port ? `:${u.port}` : '';
    for (const host of LOOPBACK_ORIGIN_HOSTS) {
      if (allowedSet.has(`${u.protocol}//${host}${portPart}`)) return true;
    }
  } catch { }
  return false;
}

function extractCliFlagValue(line, flagName) {
  const escaped = flagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const eqRe = new RegExp(`(?:^|\\s)${escaped}=(?:"([^"]+)"|'([^']+)'|([^\\s"']+))`, 'i');
  const eqMatch = line.match(eqRe);
  if (eqMatch) return (eqMatch[1] || eqMatch[2] || eqMatch[3] || '').trim();
  const spRe = new RegExp(`(?:^|\\s)${escaped}\\s+(?:"([^"]+)"|'([^']+)'|([^\\s"']+))`, 'i');
  const spMatch = line.match(spRe);
  if (spMatch) return (spMatch[1] || spMatch[2] || spMatch[3] || '').trim();
  return '';
}

function isAntigravityMainCommandLine(line) {
  if (!line || /(?:^|\s)--type=/.test(line)) return false;
  return /(?:^|[\\/ "'])Antigravity(?:\.exe)?(?:["']|\s|$)/i.test(line);
}

function parseProxyArgsFromCommandLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!isAntigravityMainCommandLine(line)) return null;
  const rawProxy = extractCliFlagValue(line, '--proxy-server');
  if (!rawProxy) return null;
  const proxyUrl = normalizeProxyUrl(rawProxy);
  if (!proxyUrl) return null;
  const bypass = extractCliFlagValue(line, '--proxy-bypass-list');
  return {
    enabled: true,
    proxyUrl,
    bypassList: bypass || null
  };
}

function readWindowsLauncherProxyFallback(stateDir) {
  const baseDir = String(stateDir || '').trim();
  if (!baseDir) return null;
  let statusProxyUrl = '';
  try {
    const statusPath = path.join(baseDir, 'launch-proxy-status.json');
    if (fs.existsSync(statusPath)) {
      const parsed = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (parsed.bypassed === true) return null;
        const cand = typeof parsed.proxyUrl === 'string' && parsed.proxyUrl.trim()
          ? parsed.proxyUrl.trim()
          : (typeof parsed.proxyUrlRedacted === 'string' ? parsed.proxyUrlRedacted.trim() : '');
        const normStatusUrl = normalizeProxyUrl(cand);
        if (normStatusUrl) statusProxyUrl = normStatusUrl;
      }
    }
  } catch { }
  try {
    const cfgPath = path.join(baseDir, 'launchers', 'launch-config.json');
    if (fs.existsSync(cfgPath)) {
      const launchCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (launchCfg && typeof launchCfg === 'object' && launchCfg.proxyEnabled === true) {
        const proxyUrl = normalizeProxyUrl(launchCfg.proxyUrl || '');
        if (proxyUrl) {
          const rawBypass = typeof launchCfg.chromiumBypass === 'string' && launchCfg.chromiumBypass.trim()
            ? launchCfg.chromiumBypass.trim()
            : (typeof launchCfg.envNoProxy === 'string' && launchCfg.envNoProxy.trim() ? launchCfg.envNoProxy.trim() : null);
          return {
            enabled: true,
            proxyUrl,
            bypassList: rawBypass
          };
        }
      }
    }
  } catch { }
  if (statusProxyUrl) {
    return {
      enabled: true,
      proxyUrl: statusProxyUrl,
      bypassList: null
    };
  }
  return null;
}

function detectRunningHostProxyArgs(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const hasTestInjection = Boolean(
    opts.allowInTest === true
    || typeof opts._execFileSync === 'function'
    || typeof opts.stateDir === 'string'
    || typeof opts.platform === 'string'
    || Array.isArray(opts.processArgv)
  );
  if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !hasTestInjection) {
    return null;
  }
  const platform = opts.platform || process.platform;
  const execSyncFn = typeof opts._execFileSync === 'function'
    ? opts._execFileSync
    : require('child_process').execFileSync;

  if (platform === 'win32') {
    if (Array.isArray(opts.processArgv) && opts.processArgv.length > 0) {
      const fromArgv = parseProxyArgsFromCommandLine(opts.processArgv.join(' '));
      if (fromArgv) return fromArgv;
    }
    let sawMainWithoutProxy = false;
    try {
      const systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
      const psExe = path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const psCmd = "Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | ForEach-Object { $_.CommandLine }";
      const out = execSyncFn(psExe, ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true
      });
      for (const rawLine of String(out || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!isAntigravityMainCommandLine(line)) continue;
        const parsed = parseProxyArgsFromCommandLine(line);
        if (parsed) return parsed;
        sawMainWithoutProxy = true;
      }
    } catch { }
    if (sawMainWithoutProxy) return null;
    const stateDir = typeof opts.stateDir === 'string' && opts.stateDir.trim()
      ? opts.stateDir.trim()
      : getStateDir();
    return readWindowsLauncherProxyFallback(stateDir);
  }

  try {
    const uid = typeof process.getuid === 'function' ? String(process.getuid()) : '';
    const psArgs = uid ? ['-ww', '-U', uid, '-o', 'command='] : ['-ww', '-eo', 'command='];
    const out = execSyncFn('ps', psArgs, {
      encoding: 'utf8',
      timeout: 3000,
      env: { ...process.env, LC_ALL: 'C' },
      windowsHide: true
    });
    for (const rawLine of String(out || '').split(/\r?\n/)) {
      const parsed = parseProxyArgsFromCommandLine(rawLine);
      if (parsed) return parsed;
    }
  } catch { }
  return null;
}

function isLiveDashboardServerAlive(srv) {
  if (!srv || typeof srv !== 'object') return false;
  if (srv.closed === true) return false;
  if (srv.server && typeof srv.server === 'object') {
    return Boolean(srv.server.listening);
  }
  return Boolean(srv.ok && Number.isInteger(Number(srv.port)) && Number(srv.port) > 0);
}

async function ensureLiveDashboardServer(startFn) {
  const pending = globalThis.__agLiveDashboardServerPromise;
  if (pending) {
    try {
      const existing = await pending;
      if (isLiveDashboardServerAlive(existing)) {
        return existing;
      }
    } catch { }
    if (globalThis.__agLiveDashboardServerPromise === pending) {
      globalThis.__agLiveDashboardServerPromise = null;
    }
  }
  const createdPromise = Promise.resolve()
    .then(() => startFn({ host: '127.0.0.1', port: 0, open: false }))
    .then((srv) => {
      if (srv?.server && typeof srv.server.once === 'function') {
        srv.server.once('close', () => {
          if (globalThis.__agLiveDashboardServerPromise === createdPromise) {
            globalThis.__agLiveDashboardServerPromise = null;
          }
        });
      }
      return srv;
    })
    .catch((err) => {
      if (globalThis.__agLiveDashboardServerPromise === createdPromise) {
        globalThis.__agLiveDashboardServerPromise = null;
      }
      throw err;
    });
  globalThis.__agLiveDashboardServerPromise = createdPromise;
  return createdPromise;
}

function closeLiveDashboardServer() {
  const pending = globalThis.__agLiveDashboardServerPromise;
  if (!pending) return Promise.resolve();
  globalThis.__agLiveDashboardServerPromise = null;
  return Promise.resolve(pending)
    .then((srv) => {
      if (!srv || typeof srv !== 'object') return;
      if (typeof srv.close === 'function') {
        srv.close();
      } else if (srv.server) {
        if (typeof srv.server.closeAllConnections === 'function') srv.server.closeAllConnections();
        if (typeof srv.server.closeIdleConnections === 'function') srv.server.closeIdleConnections();
        if (srv.server.listening && typeof srv.server.close === 'function') srv.server.close();
      }
    })
    .catch(() => { });
}

function buildLiveRuntimeModulesMeta(cfg, customAsarPath = null, diskOverride = null) {
  const diskProxy = cfg?.modules?.proxy || {};
  const diskEnabled = Boolean(diskProxy.enabled);
  const diskUrl = normalizeProxyUrl(diskProxy.proxyUrl || '');
  const diskBypass = normalizeBypassListForCompare(diskProxy.bypassList || '');
  const hostProxy = liveBootProxySnapshot.injectedAtStartup
    ? liveBootProxySnapshot
    : (liveBootProxySnapshot.enabled ? liveBootProxySnapshot : (detectRunningHostProxyArgs() || liveBootProxySnapshot));
  const runtimeEnabled = Boolean(hostProxy.enabled);
  const runtimeUrl = normalizeProxyUrl(hostProxy.proxyUrl || '');
  const runtimeBypass = normalizeBypassListForCompare(hostProxy.bypassList || '');
  const proxyNeedsRestart = runtimeEnabled !== diskEnabled ||
    (diskEnabled && runtimeEnabled && (diskUrl !== runtimeUrl || (hostProxy.bypassList !== null && diskBypass !== runtimeBypass)));
  const bootZh = resolveLiveBootChineseSnapshot(customAsarPath);
  const diskCh = cfg?.modules?.chinese || {};
  const diskZhActive = Boolean(diskCh.enabled && String(diskCh.language || '').toLowerCase() !== 'en');
  const diskProxyReady = diskOverride
    ? (diskOverride.proxyReady !== undefined ? Boolean(diskOverride.proxyReady) : Boolean(diskOverride.proxy))
    : false;
  const nativeSidecarMode = Boolean(diskOverride && diskOverride.nativeSidecarMode === true);
  const proxyLiveLaunchSupported = nativeSidecarMode || process.platform === 'darwin';
  return {
    injectedAtStartup: Boolean(liveBootProxySnapshot.injectedAtStartup),
    proxyActive: runtimeEnabled,
    runtimeProxyUrl: redactProxyUrl(runtimeUrl) || null,
    runtimeBypassList: typeof hostProxy.bypassList === 'string' ? hostProxy.bypassList : null,
    proxyNeedsRestart,
    proxyLiveLaunchSupported,
    proxyMode: diskProxyReady ? 'disk-asar' : (nativeSidecarMode ? 'launcher-wrapper' : (proxyLiveLaunchSupported ? 'live-launch' : 'unavailable')),
    chineseActive: Boolean(bootZh.enabled),
    chineseBootLanguage: bootZh.language,
    chineseNeedsRestart: diskZhActive !== Boolean(bootZh.enabled)
  };
}

const MAX_BODY_BYTES = 1024 * 1024;
const COMMUNITY_IMAGE_UPLOAD_MAX_BODY_BYTES = 14 * 1024 * 1024;
const MAX_RECORD_CALLS = 500;
const ALLOWED_ROUTES = [
  '/runtime-info',
  '/scan',
  '/project-memory',
  '/turn-state',
  '/token-history',
  '/session-timeline',
  '/quota',
  '/get-quota-ledger',
  '/record-calls',
  '/quota-autostart-action',
  '/record-task-quota',
  '/sync-daily-usage-compare',
  '/get-settings',
  '/save-settings',
  '/star-badge-status',
  '/star-badge-verify',
  '/community-submit-status',
  '/community-submit-issue',
  '/community-submit-pr',
  '/community-auth-start',
  '/community-auth-poll',
  '/community-auth-cancel',
  '/community-auth-disconnect',
  '/community-lounge-feed',
  '/community-lounge-comment',
  '/community-upload-image',
  '/connector-names',
  '/personal-instructions',
  '/launch-cli',
  '/context-unlock-status',
  '/context-unlock-apply',
  '/context-unlock-restore',
  '/enhance-status',
  '/enhance-apply',
  '/enhance-restore',
  '/restart-language-servers',
  '/rehydrate-status',
  '/rehydrate-apply',
  '/rehydrate-disable',
  '/rehydrate-restore',
  '/rehydrate-install-python',
  '/anti-silence-nudge-status',
  '/anti-silence-nudge-apply',
  '/anti-silence-nudge-disable',
  '/translate-work-steps',
  '/sync-work-steps-rule',
  '/visual-explain-config',
  '/visual-explain-env',
  '/autoguard-status',
  '/autoguard-apply',
  '/autoguard-disable',
  '/autoguard-restore',
  '/modules-status',
  '/toggle-module',
  '/test-proxy',
  '/check-update',
  '/apply-update',
  '/accounts-overview',
  '/accounts-action',
  '/sync-pricing',
  '/open-dashboard-browser',
  '/predict-next-prompt',
  '/host-guard-status',
  '/host-guard-action',
  '/host-theme',
  '/host-install-path',
  '/export-session-meta',
  '/export-session',
  '/export-ledger',
  '/reveal-local-file',
  '/open-local-file',
  '/probe-local-html',
  '/workspace-fs',
  '/read-workspace-file',
  '/write-workspace-file',
  '/composer-drafts',
  '/list-sibling-media',
  '/read-local-media',
  '/read-context-item',
  '/reveal-context-item',
  '/open-context-item',
  '/read-session-file',
  '/open-external',
  '/session-batch-action',
  '/session-storage-stats',
  '/session-storage-reclaim',
  '/session-search-query',
  '/session-tags-action',
  '/session-bookmarks-action',
  '/sidebar-decorations-action',
  '/config-backup-export',
  '/config-backup-preview',
  '/config-backup-import',
  '/config-backup-snapshots',
  '/config-backup-restore-snapshot',
  '/config-sync-status',
  '/config-sync-save',
  '/config-sync-run',
  '/gemini-reset-status',
  '/code-snippet-open-editor',
  '/diag-probe',
  '/launcher-status',
  '/launcher-configure',
  '/launcher-relaunch',
  '/cloudcode-context-status',
  '/cloudcode-context-save',
  '/api/custom-models',
  '/custom-models',
  '/api/swarm-session-status',
  '/swarm-session-status',
  '/native-migration-status',
  '/native-migration-restore-asar',
  '/native-mount-mode',
  '/plugin-state',
  '/attach-cdp-bridge',
  '/shutdown',
  '/restart-host'
];

const DEFAULT_SOURCE_ROOT = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
  ? path.resolve(__dirname, '..')
  : __dirname;
const LIVE_HOST_STARTED_AT = Date.now();
const LIVE_HOST_BUILD_ID = getHostCoreBuildId(DEFAULT_SOURCE_ROOT);

const GEMINI_RESET_STATUS_URL = 'https://gemini-resets.com/api/v1/status?ref=gh-agy-context-viewer';
const GEMINI_RESET_ATTRIBUTION_TEXT = 'Gemini Resets';
const GEMINI_RESET_ATTRIBUTION_URL = 'https://gemini-resets.com/zh-CN?ref=gh-agy-context-viewer';
const GEMINI_RESET_CACHE_TTL_MS = 15 * 60 * 1000;
const GEMINI_RESET_FORCE_MIN_INTERVAL_MS = 15 * 1000;
const GEMINI_RESET_TIMEOUT_MS = 6000;
const GEMINI_RESET_MAX_BYTES = 65536;
const geminiResetStatusCache = new Map();

function sanitizeResetString(val, maxLen = 256) {
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  return String(val).replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

function sanitizeResetText(val, maxLen = 1000) {
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  return String(val).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

function sanitizeResetHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024 || /[\x00-\x1f\x7f]/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function sanitizeResetFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function isLoopbackHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function readHeaderValueCaseInsensitive(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    const val = headers.get(name);
    return typeof val === 'string' ? val.trim() : '';
  }
  const target = String(name).toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) {
      if (Array.isArray(v)) return String(v[0] || '').trim();
      return typeof v === 'string' ? v.trim() : '';
    }
  }
  return '';
}

function normalizeGeminiResetPayload(payload, fetchedAtIso) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errorCode: 'INVALID_PAYLOAD', message: '公告接口返回数据结构无效' };
  }
  const dataRoot = (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data))
    ? payload.data
    : payload;
  const rawLatest = (dataRoot.latest_reset && typeof dataRoot.latest_reset === 'object' && !Array.isArray(dataRoot.latest_reset))
    ? dataRoot.latest_reset
    : ((payload.latest_reset && typeof payload.latest_reset === 'object' && !Array.isArray(payload.latest_reset))
      ? payload.latest_reset
      : ((dataRoot.latestReset && typeof dataRoot.latestReset === 'object' && !Array.isArray(dataRoot.latestReset))
        ? dataRoot.latestReset
        : null));
  const rawUnannounced = (dataRoot.unannounced_reset && typeof dataRoot.unannounced_reset === 'object' && !Array.isArray(dataRoot.unannounced_reset))
    ? dataRoot.unannounced_reset
    : ((payload.unannounced_reset && typeof payload.unannounced_reset === 'object' && !Array.isArray(payload.unannounced_reset))
      ? payload.unannounced_reset
      : ((dataRoot.unannouncedReset && typeof dataRoot.unannouncedReset === 'object' && !Array.isArray(dataRoot.unannouncedReset))
        ? dataRoot.unannouncedReset
        : null));
  const pickResetCandidate = (() => {
    if (rawLatest && rawUnannounced) {
      const tL = Date.parse(String(rawLatest.announced_at ?? rawLatest.announcedAt ?? rawLatest.reset_at ?? rawLatest.detected_at ?? ''));
      const tU = Date.parse(String(rawUnannounced.announced_at ?? rawUnannounced.announcedAt ?? rawUnannounced.detected_at ?? rawUnannounced.reset_at ?? ''));
      if (Number.isFinite(tU) && (!Number.isFinite(tL) || tU > tL)) return rawUnannounced;
    }
    return rawLatest || rawUnannounced || null;
  })();
  const rawStats = (dataRoot.stats && typeof dataRoot.stats === 'object' && !Array.isArray(dataRoot.stats))
    ? dataRoot.stats
    : ((payload.stats && typeof payload.stats === 'object' && !Array.isArray(payload.stats))
      ? payload.stats
      : null);

  let latestReset = null;
  const effLatest = pickResetCandidate;
  if (effLatest) {
    const rawLatest = effLatest;
    const rawSource = (rawLatest.source && typeof rawLatest.source === 'object' && !Array.isArray(rawLatest.source))
      ? rawLatest.source
      : null;
    const announcedAt = sanitizeResetString(
      rawLatest.announced_at ?? rawLatest.announcedAt ?? rawLatest.reset_at ?? rawLatest.resetAt ?? rawLatest.created_at ?? rawLatest.timestamp,
      64
    );
    const text = sanitizeResetText(
      rawLatest.text ?? rawLatest.summary ?? rawLatest.message ?? rawLatest.title,
      1000
    );
    const rawVerification = rawLatest.verification ?? rawLatest.verification_status ?? rawLatest.status;
    const verification = typeof rawVerification === 'boolean'
      ? (rawVerification ? 'verified' : 'unverified')
      : (rawVerification && typeof rawVerification === 'object'
        ? sanitizeResetString(rawVerification.status ?? rawVerification.level ?? rawVerification.state, 64)
        : sanitizeResetString(rawVerification, 64));
    latestReset = {
      id: sanitizeResetString(rawLatest.id, 128),
      kind: sanitizeResetString(rawLatest.kind, 64),
      resetType: sanitizeResetString(rawLatest.reset_type ?? rawLatest.resetType, 64),
      scope: sanitizeResetString(rawLatest.scope, 128),
      announcedAt,
      text,
      verification,
      announced: typeof rawLatest.announced === 'boolean' ? rawLatest.announced : Boolean(announcedAt || text),
      sourceUrl: sanitizeResetHttpsUrl(rawLatest.source_url ?? rawLatest.sourceUrl ?? rawSource?.url ?? rawLatest.url),
      sourceAuthor: sanitizeResetString(rawLatest.source_author ?? rawLatest.sourceAuthor ?? rawSource?.author ?? rawLatest.author, 128)
    };
  }

  const stats = {
    total: sanitizeResetFiniteNumber(rawStats?.total ?? rawStats?.total_resets ?? rawStats?.count),
    lastResetAt: sanitizeResetString(rawStats?.last_reset_at ?? rawStats?.lastResetAt ?? latestReset?.announcedAt, 64) || null,
    daysSinceLast: sanitizeResetFiniteNumber(rawStats?.days_since_last ?? rawStats?.daysSinceLast),
    avgIntervalDays: sanitizeResetFiniteNumber(rawStats?.avg_interval_days ?? rawStats?.avgIntervalDays)
  };

  return {
    ok: true,
    latestReset,
    stats,
    attribution: {
      text: GEMINI_RESET_ATTRIBUTION_TEXT,
      url: GEMINI_RESET_ATTRIBUTION_URL
    },
    fetchedAt: fetchedAtIso,
    fromCache: false
  };
}

async function fetchGeminiResetAnnouncementStatus(opts = {}) {
  const options = (opts && typeof opts === 'object') ? opts : {};
  const env = options.env || process.env;
  const inTestMode = String(env?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(env?.NODE_TEST_CONTEXT);
  const hasCustomFetch = typeof options.fetchImpl === 'function';
  const explicitUpstream = typeof options.upstreamUrl === 'string' && options.upstreamUrl.trim()
    ? options.upstreamUrl.trim()
    : '';
  const hasLoopbackUpstream = Boolean(explicitUpstream && isLoopbackHttpUrl(explicitUpstream));
  const targetUrl = explicitUpstream || GEMINI_RESET_STATUS_URL;
  const force = options.force === true;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const ttlMs = Number.isFinite(Number(options.ttlMs)) && Number(options.ttlMs) > 0
    ? Number(options.ttlMs)
    : GEMINI_RESET_CACHE_TTL_MS;
  const forceMinIntervalMs = Number.isFinite(Number(options.forceMinIntervalMs)) && Number(options.forceMinIntervalMs) >= 0
    ? Number(options.forceMinIntervalMs)
    : GEMINI_RESET_FORCE_MIN_INTERVAL_MS;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
    ? Math.min(GEMINI_RESET_TIMEOUT_MS, Number(options.timeoutMs))
    : GEMINI_RESET_TIMEOUT_MS;
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Math.min(GEMINI_RESET_MAX_BYTES, Number(options.maxBytes))
    : GEMINI_RESET_MAX_BYTES;
  const cacheStore = options.cacheStore instanceof Map ? options.cacheStore : geminiResetStatusCache;

  let slot = cacheStore.get(targetUrl);
  if (!slot) {
    if (cacheStore.size >= 16) {
      const oldestKey = cacheStore.keys().next().value;
      if (oldestKey !== undefined) cacheStore.delete(oldestKey);
    }
    slot = {
      lastGood: null,
      etag: '',
      fetchedAtMs: 0,
      expiresAtMs: 0,
      lastFetchAttemptMs: 0,
      inFlight: null
    };
    cacheStore.set(targetUrl, slot);
  }

  const cachedCopy = slot.lastGood ? { ...slot.lastGood, fromCache: true } : null;

  if (inTestMode && !hasCustomFetch && !hasLoopbackUpstream) {
    return {
      ok: false,
      errorCode: 'TEST_MODE_OFFLINE',
      message: '测试模式下默认禁用外部公告接口请求',
      cached: cachedCopy
    };
  }

  if (!force && slot.lastGood && nowMs < slot.expiresAtMs) {
    return { ...slot.lastGood, fromCache: true };
  }

  if (force && slot.lastGood && slot.lastFetchAttemptMs > 0 && (nowMs - slot.lastFetchAttemptMs) < forceMinIntervalMs) {
    return { ...slot.lastGood, fromCache: true, throttled: true };
  }

  if (slot.inFlight) {
    return await slot.inFlight;
  }

  const headers = {
    Accept: 'application/json',
    'User-Agent': `AntigravityContextViewer/${PROJECT_VERSION}`
  };
  if (slot.etag && slot.lastGood) {
    headers['If-None-Match'] = slot.etag;
  }

  const performFetch = async () => {
    slot.lastFetchAttemptMs = nowMs;
    try {
      let statusCode = 0;
      let responseHeaders = null;
      let bodyText = '';
      let parsedJson = null;

      if (hasCustomFetch) {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timer = null;
        try {
          if (controller) {
            timer = setTimeout(() => controller.abort(), timeoutMs);
            if (typeof timer.unref === 'function') timer.unref();
          }
          const resp = await options.fetchImpl(targetUrl, {
            method: 'GET',
            headers,
            signal: controller ? controller.signal : undefined,
            timeoutMs,
            maxBytes
          });
          statusCode = Number(resp?.status || 0);
          responseHeaders = resp?.headers || null;
          if (statusCode !== 304) {
            if (typeof resp?.arrayBuffer === 'function') {
              const ab = await resp.arrayBuffer();
              if (ab.byteLength > maxBytes) {
                const sizeErr = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                sizeErr.code = 'BODY_TOO_LARGE';
                throw sizeErr;
              }
              bodyText = Buffer.from(ab).toString('utf8');
            } else if (typeof resp?.text === 'function') {
              bodyText = await resp.text();
              if (Buffer.byteLength(bodyText, 'utf8') > maxBytes) {
                const sizeErr = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                sizeErr.code = 'BODY_TOO_LARGE';
                throw sizeErr;
              }
            } else if (typeof resp?.text === 'string') {
              bodyText = resp.text;
              if (Buffer.byteLength(bodyText, 'utf8') > maxBytes) {
                const sizeErr = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                sizeErr.code = 'BODY_TOO_LARGE';
                throw sizeErr;
              }
            } else if (resp && resp.json !== undefined && resp.json !== null) {
              const serialized = JSON.stringify(resp.json);
              if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
                const sizeErr = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                sizeErr.code = 'BODY_TOO_LARGE';
                throw sizeErr;
              }
              bodyText = serialized;
              parsedJson = resp.json;
            }
          }
        } finally {
          if (timer) clearTimeout(timer);
        }
      } else {
        const resp = await requestWithProxyTunnel(targetUrl, {
          method: 'GET',
          headers,
          timeoutMs,
          maxBytes,
          stage: 'gemini-reset-status',
          ...(options.proxyOptions && typeof options.proxyOptions === 'object' ? options.proxyOptions : {})
        });
        statusCode = Number(resp?.status || 0);
        responseHeaders = resp?.headers || null;
        bodyText = typeof resp?.text === 'string' ? resp.text : '';
        parsedJson = resp?.json ?? null;
      }

      const responseEtag = readHeaderValueCaseInsensitive(responseHeaders, 'etag');

      if (statusCode === 304) {
        if (!slot.lastGood) {
          return {
            ok: false,
            errorCode: 'EMPTY_304_CACHE',
            message: '上游返回 304 但本地无可用缓存',
            cached: null
          };
        }
        const refreshedAtIso = new Date(nowMs).toISOString();
        if (responseEtag) slot.etag = responseEtag;
        slot.fetchedAtMs = nowMs;
        slot.expiresAtMs = nowMs + ttlMs;
        slot.lastGood = { ...slot.lastGood, fetchedAt: refreshedAtIso, fromCache: false };
        return { ...slot.lastGood, fromCache: true, notModified: true };
      }

      if (statusCode < 200 || statusCode >= 300) {
        return {
          ok: false,
          errorCode: 'HTTP_ERROR',
          message: `上游公告接口返回状态码 ${statusCode || 'unknown'}`,
          cached: slot.lastGood ? { ...slot.lastGood, fromCache: true } : null
        };
      }

      if (bodyText && Buffer.byteLength(bodyText, 'utf8') > maxBytes) {
        return {
          ok: false,
          errorCode: 'BODY_TOO_LARGE',
          message: `响应体超出大小限制 (>${maxBytes} 字节)`,
          cached: slot.lastGood ? { ...slot.lastGood, fromCache: true } : null
        };
      }

      if (parsedJson === null) {
        try {
          parsedJson = bodyText ? JSON.parse(bodyText) : null;
        } catch {
          return {
            ok: false,
            errorCode: 'INVALID_JSON',
            message: '上游公告接口返回的 JSON 无法解析',
            cached: slot.lastGood ? { ...slot.lastGood, fromCache: true } : null
          };
        }
      }

      const normalized = normalizeGeminiResetPayload(parsedJson, new Date(nowMs).toISOString());
      if (!normalized.ok) {
        return {
          ok: false,
          errorCode: normalized.errorCode || 'INVALID_PAYLOAD',
          message: normalized.message || '公告接口返回数据结构无效',
          cached: slot.lastGood ? { ...slot.lastGood, fromCache: true } : null
        };
      }

      slot.lastGood = normalized;
      if (responseEtag) slot.etag = responseEtag;
      slot.fetchedAtMs = nowMs;
      slot.expiresAtMs = nowMs + ttlMs;
      return normalized;
    } catch (err) {
      const msg = String(err?.message || '公告接口请求失败');
      let errorCode = 'NETWORK_ERROR';
      if (
        err?.code === 'BODY_TOO_LARGE'
        || /超出大小限制/.test(msg)
        || (err?.diagnostics?.httpStatus >= 200 && err?.diagnostics?.httpStatus < 300 && /响应流在完成前中断/.test(msg))
      ) {
        errorCode = 'BODY_TOO_LARGE';
      } else if (err?.code === 'ETIMEDOUT' || err?.name === 'AbortError' || /超时|timeout/i.test(msg)) {
        errorCode = 'TIMEOUT';
      }
      return {
        ok: false,
        errorCode,
        message: msg,
        cached: slot.lastGood ? { ...slot.lastGood, fromCache: true } : null
      };
    }
  };

  const task = performFetch();
  slot.inFlight = task;
  try {
    return await task;
  } finally {
    if (slot.inFlight === task) {
      slot.inFlight = null;
    }
  }
}

async function previewConfigBundleNonBlocking(rawBundle, options = {}) {
  const configSync = require('./meter-config-sync');
  if (typeof configSync.previewConfigBundleAsync === 'function') {
    return await configSync.previewConfigBundleAsync(rawBundle, options);
  }
  const passphrase = typeof options?.passphrase === 'string' ? options.passphrase : '';
  const lockedOrPlain = configSync.previewConfigBundle(rawBundle, { passphrase: '' });
  if (!lockedOrPlain || !lockedOrPlain.ok || !lockedOrPlain.requiresPassphrase || !passphrase) {
    return lockedOrPlain;
  }
  let envelopeObj = rawBundle;
  if (typeof rawBundle === 'string') {
    try {
      envelopeObj = JSON.parse(rawBundle.trim());
    } catch {
      return { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包 JSON 解析失败，文件可能已损坏' };
    }
  }
  const dec = await configSync.decryptConfigBundleAsync(envelopeObj, passphrase);
  if (!dec || !dec.ok) {
    return dec || { ok: false, code: 'ERR_BAD_PASSPHRASE', error: '解密密码错误或密文校验失败' };
  }
  const plainPreview = configSync.previewConfigBundle(dec.bundle, { passphrase: '' });
  if (!plainPreview || !plainPreview.ok) {
    return plainPreview || { ok: false, code: 'ERR_INVALID_BUNDLE', error: '备份包预览失败' };
  }
  return {
    ...plainPreview,
    requiresPassphrase: false,
    meta: {
      ...(plainPreview.meta || {}),
      encrypted: true
    }
  };
}

function hasBundledRuntimeI18nAssets(baseDir = DEFAULT_SOURCE_ROOT) {
  const root = baseDir || DEFAULT_SOURCE_ROOT;
  const hasLiveI18n = fs.existsSync(path.join(root, 'live-i18n.js')) || fs.existsSync(path.join(root, 'lib', 'live-i18n.js'));
  if (!hasLiveI18n) return false;
  const hasDict = fs.existsSync(path.join(root, 'i18n', 'zh-CN.json')) ||
    fs.existsSync(path.join(root, 'src', 'i18n', 'zh-CN.json')) ||
    fs.existsSync(path.join(root, '..', 'i18n', 'zh-CN.json'));
  const hasRuntime = fs.existsSync(path.join(root, 'i18n', 'i18n-runtime.js')) ||
    fs.existsSync(path.join(root, 'src', 'i18n', 'i18n-runtime.js')) ||
    fs.existsSync(path.join(root, '..', 'i18n', 'i18n-runtime.js'));
  return hasDict && hasRuntime;
}
const LIVE_CAPABILITIES = {
  scan: true,
  turnState: true,
  tokenHistory: true,
  sessionTimeline: true,
  quota: true,
  quotaLedger: true,
  recordCalls: true,
  quotaAutoStart: true,
  settings: true,
  launchCli: true,
  contextUnlock: true,
  enhance: true,
  rehydrate: true,
  visualExplain: true,
  visualExplainEnv: true,
  autoguard: true,
  modules: true,
  accounts: true,
  checkUpdate: true,
  applyUpdate: true,
  restartHost: false,
  hotReload: true,
  syncPricing: true,
  predictNextPrompt: true,
  workStepsTranslate: true,
  starBadge: true,
  communitySubmit: true,
  hostGuard: true,
  hostTheme: true,
  hostInstallPath: true,
  exportSession: true,
  revealLocalFile: true,
  openLocalFile: true,
  openContextItem: true,
  workspaceFs: true,
  readWorkspaceFile: true,
  writeWorkspaceFile: true,
  composerDrafts: true,
  listSiblingMedia: true,
  readLocalMedia: true,
  openExternal: true,
  launcherControl: true,
  cloudCodeContextProxy: true,
  nativeMigration: true,
  pluginState: true,
  configBackupSync: true
};

function timingSafeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isLoopbackWatchControlUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'http:' && isLoopbackHostname(u.hostname) && u.pathname === '/restart-host';
  } catch {
    return false;
  }
}

function createWatchRestartClient({
  controlUrl = '',
  controlToken = '',
  watchPid = null,
  watchMode = null,
  isPidAlive = null,
  timeoutMs = 8000
} = {}) {
  const cleanUrl = typeof controlUrl === 'string' ? controlUrl.trim() : '';
  const cleanToken = typeof controlToken === 'string' ? controlToken.trim() : '';
  const cleanPid = Number.isInteger(Number(watchPid)) && Number(watchPid) > 0 ? Number(watchPid) : null;
  const checkPidAlive = typeof isPidAlive === 'function'
    ? isPidAlive
    : (pid) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };

  const isAvailable = () => Boolean(
    isLoopbackWatchControlUrl(cleanUrl) &&
    cleanToken &&
    cleanPid &&
    checkPidAlive(cleanPid)
  );

  const requestRestart = (payload = {}) => new Promise((resolve) => {
    let settled = false;
    const finish = (out) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };
    if (!isAvailable()) {
      finish({
        ok: false,
        supported: false,
        reason: 'live_mode_cannot_auto_restart',
        error: '免改盘守护进程未运行或已断开，无法自动重启客户端'
      });
      return;
    }
    try {
      const targetUrl = new URL(cleanUrl);
      const bodyStr = JSON.stringify({
        ...(payload && typeof payload === 'object' ? payload : {}),
        watchMode: watchMode || null
      });
      const req = http.request({
        hostname: targetUrl.hostname.replace(/^\[|\]$/g, ''),
        port: Number(targetUrl.port) || 80,
        path: targetUrl.pathname,
        method: 'POST',
        agent: false,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
          'X-AG-Watch-Token': cleanToken
        }
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { data += chunk; });
        res.on('error', (err) => {
          finish({
            ok: false,
            supported: false,
            reason: 'watch_control_unreachable',
            error: `守护进程重启控制通道响应中断: ${err?.message || '连接中断'}`
          });
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data || '{}');
            if (parsed && typeof parsed === 'object') {
              finish(parsed);
              return;
            }
          } catch { }
          finish({
            ok: false,
            supported: true,
            reason: 'watch_control_invalid_response',
            error: `守护进程重启控制通道返回异常响应 (HTTP ${res.statusCode || 0})`
          });
        });
      });
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        finish({
          ok: false,
          supported: true,
          reason: 'watch_control_timeout',
          error: '等待守护进程确认受控重启超时'
        });
      });
      req.on('error', (err) => {
        finish({
          ok: false,
          supported: false,
          reason: 'watch_control_unreachable',
          error: `无法连接守护进程重启控制通道: ${err?.message || '连接失败'}`
        });
      });
      req.write(bodyStr);
      req.end();
    } catch (err) {
      finish({
        ok: false,
        supported: false,
        reason: 'watch_control_error',
        error: err?.message || '触发客户端受控重启失败'
      });
    }
  });

  return {
    watchPid: cleanPid,
    watchMode: watchMode || null,
    isAvailable,
    requestRestart
  };
}

function isRemoteSshPageTarget(page) {
  if (!page || typeof page !== 'object') return false;
  if (page.isRemote === true) return true;
  const title = typeof page.title === 'string' ? page.title : '';
  return /\(SSH:/i.test(title);
}

function parseLoopbackWsEndpoint(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) return null;
  if (trimmed.slice(0, 5).toLowerCase() !== 'ws://') return null;
  const afterScheme = trimmed.slice(5);
  const slashIdx = afterScheme.search(/[/?#]/);
  const authority = slashIdx >= 0 ? afterScheme.slice(0, slashIdx) : afterScheme;
  if (!authority || authority.includes('@') || authority.includes('\\')) return null;
  let rawHostPart = '';
  let portPart = '';
  if (authority.startsWith('[')) {
    const m = authority.match(/^(\[[^\]]+\]):([1-9]\d{0,4})$/);
    if (!m) return null;
    rawHostPart = m[1];
    portPart = m[2];
  } else {
    const m = authority.match(/^([^:\[\]]+):([1-9]\d{0,4})$/);
    if (!m) return null;
    rawHostPart = m[1];
    portPart = m[2];
  }
  const port = Number(portPart);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const normRawHost = normalizeLoopbackHostValue(rawHostPart);
  if (!normRawHost) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'ws:' || u.username || u.password || u.hash) return null;
    const normUrlHost = normalizeLoopbackHostValue(u.hostname);
    if (!normUrlHost || normUrlHost !== normRawHost) return null;
    if (u.port !== '' && Number(u.port) !== port) return null;
    return {
      url: u,
      port,
      hostname: normUrlHost,
      formattedHost: normUrlHost === '::1' ? '[::1]' : normUrlHost,
      pathname: u.pathname || '/'
    };
  } catch {
    return null;
  }
}

function isLoopbackDebuggerWsUrl(rawUrl) {
  return parseLoopbackWsEndpoint(rawUrl) !== null;
}

const closedLiveHostCdpClients = new WeakSet();
const DEFAULT_CDP_TARGET_CONCURRENCY = 4;
const MAX_CDP_TARGET_CONCURRENCY = 16;
const MAX_CACHED_BROWSER_WS_PORTS = 32;
const DEFAULT_MAX_CDP_JSON_LIST_BYTES = 8 * 1024 * 1024;
const browserWsEndpointByPort = new Map();
const pageDirectWsUnsupportedPorts = new Set();

function normalizeBrowserWsPath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/devtools/browser/')) return null;
  const suffix = trimmed.slice('/devtools/browser/'.length);
  if (!suffix || /[\s\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function formatWsLoopbackHost(rawHost) {
  if (rawHost === undefined || rawHost === null) return '127.0.0.1';
  const text = typeof rawHost === 'string' ? rawHost.trim() : String(rawHost).trim();
  if (!text) return '127.0.0.1';
  const norm = normalizeLoopbackHostValue(text);
  if (!norm) return null;
  return norm === '::1' ? '[::1]' : norm;
}

function rememberBrowserWsEndpoint(port, browserWsUrl) {
  const validPort = parseExplicitPort(port);
  const ep = parseLoopbackWsEndpoint(browserWsUrl);
  if (!validPort || !ep || ep.port !== validPort) return;
  if (browserWsEndpointByPort.has(validPort)) {
    browserWsEndpointByPort.delete(validPort);
  }
  browserWsEndpointByPort.set(validPort, String(browserWsUrl).trim());
  while (browserWsEndpointByPort.size > MAX_CACHED_BROWSER_WS_PORTS) {
    const oldest = browserWsEndpointByPort.keys().next().value;
    if (oldest === undefined) break;
    browserWsEndpointByPort.delete(oldest);
    pageDirectWsUnsupportedPorts.delete(oldest);
  }
}

function clearBrowserWsEndpointCacheForTest() {
  browserWsEndpointByPort.clear();
  pageDirectWsUnsupportedPorts.clear();
}

function parseDevToolsActivePortFile(options = {}) {
  const explicitFile = typeof options?.devToolsActivePortPath === 'string' && options.devToolsActivePortPath.trim()
    ? options.devToolsActivePortPath.trim()
    : path.join(getAppDataDir(options), 'Antigravity', 'DevToolsActivePort');
  try {
    const raw = fs.readFileSync(explicitFile, 'utf8');
    const lines = raw.split(/\r?\n/);
    const port = parseExplicitPort((lines[0] || '').trim());
    const browserWsPath = normalizeBrowserWsPath(lines[1] || '');
    if (!port) {
      return {
        exists: true,
        valid: false,
        port: null,
        browserWsPath: null,
        browserWsUrl: null,
        error: null
      };
    }
    const wsHost = formatWsLoopbackHost(options?.host ?? options?.hostname);
    const browserWsUrl = browserWsPath && wsHost ? `ws://${wsHost}:${port}${browserWsPath}` : null;
    return {
      exists: true,
      valid: true,
      port,
      browserWsPath,
      browserWsUrl,
      error: null
    };
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return {
        exists: false,
        valid: false,
        port: null,
        browserWsPath: null,
        browserWsUrl: null,
        error: null
      };
    }
    return {
      exists: false,
      valid: false,
      port: null,
      browserWsPath: null,
      browserWsUrl: null,
      error
    };
  }
}

function resolveBrowserWsEndpointForPort(port, options = {}) {
  const validPort = parseExplicitPort(port);
  if (!validPort) return null;
  const directCandidate = options?.browserWebSocketDebuggerUrl || options?.browserWsUrl;
  if (typeof directCandidate === 'string') {
    const ep = parseLoopbackWsEndpoint(directCandidate);
    if (ep && ep.port === validPort) {
      return directCandidate.trim();
    }
  }
  const hasExplicitHost = options && (
    (options.host !== undefined && options.host !== null && String(options.host).trim() !== '') ||
    (options.hostname !== undefined && options.hostname !== null && String(options.hostname).trim() !== '')
  );
  const wsHost = formatWsLoopbackHost(options?.host ?? options?.hostname);
  if (hasExplicitHost && !wsHost) return null;
  const optPath = normalizeBrowserWsPath(options?.browserWsPath);
  if (optPath && wsHost) {
    return `ws://${wsHost}:${validPort}${optPath}`;
  }
  const portFileInfo = parseDevToolsActivePortFile(options);
  if (portFileInfo.valid && portFileInfo.port === validPort && portFileInfo.browserWsPath && wsHost) {
    return `ws://${wsHost}:${validPort}${portFileInfo.browserWsPath}`;
  }
  const cached = browserWsEndpointByPort.get(validPort) || null;
  return cached && isLoopbackDebuggerWsUrl(cached) ? cached : null;
}

function isIgnoredCdpTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('about:') ||
    lower.startsWith('devtools:') ||
    lower.startsWith('chrome-devtools:') ||
    lower.startsWith('chrome-extension:') ||
    lower.startsWith('chrome:') ||
    lower.startsWith('blob:')
  ) {
    return true;
  }
  return lower.includes('agy-loading.invalid');
}

function isIgnoredCdpPageTarget(target) {
  if (!target || typeof target !== 'object') return true;
  const rawType = typeof target.type === 'string' ? target.type.trim().toLowerCase() : '';
  if (rawType && rawType !== 'page') return true;
  const rawUrl = typeof target.url === 'string' ? target.url.trim() : '';
  if (!rawUrl) return true;
  return isIgnoredCdpTargetUrl(rawUrl);
}

function isWorkbenchCdpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || isIgnoredCdpTargetUrl(trimmed)) return false;
  if (normalizeLoopbackOrigin(trimmed)) return true;
  return /(?:^|[\\/])workbench(?:\.[a-z0-9_-]+)?\.html(?:[?#]|$)/i.test(trimmed);
}

function isWorkbenchCdpPageTarget(target) {
  if (isIgnoredCdpPageTarget(target)) return false;
  if (target.webSocketDebuggerUrl !== undefined && target.webSocketDebuggerUrl !== null) {
    if (!isLoopbackDebuggerWsUrl(target.webSocketDebuggerUrl)) return false;
  }
  return isWorkbenchCdpUrl(target.url);
}

function filterWorkbenchCdpPages(pages) {
  if (!Array.isArray(pages) || pages.length === 0) return [];
  return pages.filter((page) => Boolean(page && isWorkbenchCdpPageTarget(page)));
}

function isCdpEvaluateTimeoutError(err) {
  if (!err) return false;
  if (err && typeof err === 'object' && err.code === 'CDP_EVAL_TIMEOUT') return true;
  const msg = typeof err === 'string' ? err : String(err.message || err || '');
  if (!msg) return false;
  if (/\b(?:connect|handshake|port\s+probe)\s+timeout\b/i.test(msg)) return false;
  if (/^CDP\s+call\s+timeout\b/i.test(msg)) {
    return !/Target\.(?:getTargets|attachToTarget)\b/i.test(msg);
  }
  return /\bCDP\s+[a-z0-9_:-]+(?:\s+[a-z0-9_:-]+)?\s+timeout\b/i.test(msg);
}

function buildFrozenPageDiagnosticMessage(options = {}) {
  const port = parseExplicitPort(options?.port ?? options?.cdpPort);
  const portText = port ? ` (${port}) ` : ' ';
  const portFlag = port && options?.includePortFlag ? ` --port ${port}` : '';
  const windowCount = Number.isInteger(Number(options?.windowCount)) && Number(options.windowCount) > 0
    ? Number(options.windowCount)
    : 1;
  return (
    `CDP 调试端口${portText}已连接且已定位 ${windowCount} 个 Antigravity 主窗口，` +
    '但当前窗口处于系统锁屏或后台休眠冻结状态，暂不响应脚本注入（Runtime.evaluate 超时）。' +
    `请唤醒客户端窗口后重试 node cli.js live${portFlag}，或由常驻 Sidecar / watch 守护在窗口恢复活跃后自动完成热注入。`
  );
}

function createFrozenPageLiveError(options = {}) {
  const port = parseExplicitPort(options?.port ?? options?.cdpPort);
  const windowCount = Number.isInteger(Number(options?.windowCount)) && Number(options.windowCount) > 0
    ? Number(options.windowCount)
    : 1;
  const err = new Error(buildFrozenPageDiagnosticMessage({
    port,
    windowCount,
    includePortFlag: Boolean(options?.includePortFlag)
  }));
  err.code = 'CDP_PAGE_FROZEN';
  err.reason = 'page_frozen';
  err.cdpEnabled = true;
  err.pageFound = true;
  err.pageFrozen = true;
  err.cdpPort = port || null;
  err.windowCount = windowCount;
  return err;
}

function resolvePositiveCdpTimeoutMs(value, fallbackMs) {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.max(20, Math.floor(n));
  return fallbackMs;
}

function safeCloseCdpClient(client) {
  if (!client || typeof client !== 'object') return;
  if (closedLiveHostCdpClients.has(client)) return;
  closedLiveHostCdpClients.add(client);
  if (typeof client.close === 'function') {
    try {
      const res = client.close();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {}
    return;
  }
  if (client.ws && typeof client.ws.close === 'function') {
    try {
      const res = client.ws.close();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {}
  }
}

async function openCdpClientWithTimeout(clientFactory, wsUrl, timeoutMs, extraOpts = null) {
  if (!isLoopbackDebuggerWsUrl(wsUrl)) {
    return Promise.reject(new Error('仅允许连接本机回环 CDP WebSocket 地址'));
  }
  const effectiveTimeout = resolvePositiveCdpTimeoutMs(timeoutMs, 4000);
  let timedOut = false;
  let timer = null;
  let connectPromise;
  const factoryOpts = extraOpts && typeof extraOpts === 'object'
    ? { ...extraOpts, timeoutMs: effectiveTimeout }
    : { timeoutMs: effectiveTimeout };
  try {
    connectPromise = Promise.resolve(clientFactory(wsUrl, factoryOpts));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  connectPromise.then((lateClient) => {
    if (timedOut) safeCloseCdpClient(lateClient);
  }, () => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`CDP connect timeout (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      connectPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function callCdpWithTimeout(client, method, params = {}, timeoutMs = 3000, options = {}) {
  const effectiveTimeout = resolvePositiveCdpTimeoutMs(timeoutMs, 3000);
  let timer = null;
  let callPromise;
  try {
    callPromise = Promise.resolve(client.call(method, params, effectiveTimeout));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  callPromise.catch(() => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        if (options.closeOnTimeout !== false) safeCloseCdpClient(client);
        reject(new Error(`CDP call timeout (${method}, ${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      callPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function evaluateCdpValueWithTimeout(client, expression, timeoutMs = 2500, label = 'evaluate', options = {}) {
  const effectiveTimeout = resolvePositiveCdpTimeoutMs(timeoutMs, 2500);
  let timer = null;
  let evalPromise;
  const evalOpts = options.evalOpts && typeof options.evalOpts === 'object'
    ? { ...options.evalOpts, timeoutMs: effectiveTimeout }
    : { timeoutMs: effectiveTimeout };
  try {
    evalPromise = Promise.resolve(client.evaluateValue(expression, evalOpts));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  evalPromise.catch(() => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        if (options.closeOnTimeout !== false) safeCloseCdpClient(client);
        reject(new Error(`CDP ${label} timeout (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      evalPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function evaluateCdpRawWithTimeout(client, expression, timeoutMs = 4000, evalOpts = {}, options = {}) {
  const effectiveTimeout = resolvePositiveCdpTimeoutMs(timeoutMs, 4000);
  let timer = null;
  let evalPromise;
  try {
    evalPromise = Promise.resolve(client.evaluate(expression, { ...evalOpts, timeoutMs: effectiveTimeout }));
  } catch (syncErr) {
    return Promise.reject(syncErr);
  }
  evalPromise.catch(() => {});
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        if (options.closeOnTimeout === true) safeCloseCdpClient(client);
        reject(new Error(`CDP evaluate timeout (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
      if (typeof timer.unref === 'function') timer.unref();
      evalPromise.then(resolve, reject);
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function mapCdpTargetsWithConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(
    1,
    Math.min(MAX_CDP_TARGET_CONCURRENCY, Math.floor(Number(concurrency) || DEFAULT_CDP_TARGET_CONCURRENCY), list.length)
  );
  const results = new Array(list.length);
  let cursor = 0;
  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= list.length) break;
      results[idx] = await worker(list[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

function parsePageTargetFromDebuggerWsUrl(wsUrl) {
  const ep = parseLoopbackWsEndpoint(wsUrl);
  if (!ep) return null;
  const match = ep.pathname.match(/^\/devtools\/page\/([^/?#]+)$/);
  let targetId = null;
  if (match) {
    try {
      targetId = decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  }
  const isBrowserEndpoint = normalizeBrowserWsPath(ep.pathname) !== null;
  return {
    port: ep.port,
    protocol: 'ws:',
    hostname: ep.formattedHost,
    targetId,
    isBrowserEndpoint
  };
}

function isPageWsEndpointFallbackEligibleError(err) {
  if (!err) return false;
  const msg = String(err.message || err || '');
  if (!msg) return false;
  if (/timeout/i.test(msg)) return false;
  if (
    err.code === 'ECONNREFUSED' ||
    err.code === 'EHOSTUNREACH' ||
    err.code === 'ENETUNREACH' ||
    /ECONNREFUSED/i.test(msg)
  ) {
    return false;
  }
  return (
    msg.includes('CDP WebSocket handshake failed:') ||
    msg.includes('CDP WebSocket closed before handshake completed') ||
    msg.includes('CDP WebSocket invalid Sec-WebSocket-Accept')
  );
}

async function createBrowserSessionCdpClient(browserWsUrl, targetId, options = {}) {
  if (!isLoopbackDebuggerWsUrl(browserWsUrl)) {
    throw new Error('仅允许连接本机回环 CDP WebSocket 地址');
  }
  const cleanTargetId = String(targetId || '').trim();
  if (!cleanTargetId) {
    throw new Error('Missing CDP page targetId for browser session attach');
  }
  const baseFactory = typeof options?._baseCreateCdpClient === 'function'
    ? options._baseCreateCdpClient
    : createCdpClient;
  const timeoutMs = resolvePositiveCdpTimeoutMs(options?.timeoutMs, 5000);
  const rawBrowserClient = await openCdpClientWithTimeout(baseFactory, browserWsUrl, timeoutMs, options);
  let attachRes;
  try {
    attachRes = await callCdpWithTimeout(
      rawBrowserClient,
      'Target.attachToTarget',
      { targetId: cleanTargetId, flatten: true },
      timeoutMs,
      { closeOnTimeout: true }
    );
  } catch (attachErr) {
    safeCloseCdpClient(rawBrowserClient);
    throw attachErr;
  }

  const sessionId = typeof attachRes?.sessionId === 'string' ? attachRes.sessionId.trim() : '';
  if (!sessionId || !rawBrowserClient?.ws || typeof rawBrowserClient.ws.send !== 'function') {
    return rawBrowserClient;
  }

  const ws = rawBrowserClient.ws;
  let seq = 100000;
  let closed = false;
  let closeNotified = false;
  const pending = new Map();
  const eventListeners = new Set();
  const closeListeners = new Set();

  const cleanupSession = () => {
    if (closed) return;
    closed = true;
    for (const [, item] of pending) {
      clearTimeout(item.timer);
      try { item.reject(new Error('CDP connection closed')); } catch {}
    }
    pending.clear();
    if (!closeNotified) {
      closeNotified = true;
      for (const fn of Array.from(closeListeners)) {
        try { fn(); } catch {}
      }
    }
    eventListeners.clear();
    closeListeners.clear();
    try { ws.removeEventListener?.('message', onSessionMessage); } catch {}
    try { ws.removeEventListener?.('close', onSessionClose); } catch {}
  };

  const onSessionMessage = (event) => {
    if (closed) return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.id && pending.has(msg.id)) {
      if (msg.sessionId && msg.sessionId !== sessionId) return;
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(item.timer);
      if (msg.error) {
        item.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        item.resolve(msg.result);
      }
      return;
    }
    if (!msg.id && msg.method) {
      if (msg.method === 'Target.detachedFromTarget' && msg.params?.sessionId === sessionId) {
        cleanupSession();
        safeCloseCdpClient(rawBrowserClient);
        return;
      }
      if (msg.sessionId && msg.sessionId !== sessionId) return;
      if (eventListeners.size > 0) {
        for (const fn of Array.from(eventListeners)) {
          try { fn(msg); } catch {}
        }
      }
    }
  };

  const onSessionClose = () => {
    cleanupSession();
  };

  ws.addEventListener('message', onSessionMessage);
  ws.addEventListener('close', onSessionClose);

  return {
    ws,
    sessionId,
    targetId: cleanTargetId,
    onEvent(fn) {
      if (typeof fn !== 'function' || closed) return () => {};
      eventListeners.add(fn);
      return () => { eventListeners.delete(fn); };
    },
    onClose(fn) {
      if (typeof fn !== 'function' || closed) return () => {};
      closeListeners.add(fn);
      return () => { closeListeners.delete(fn); };
    },
    call(method, params = {}, callTimeoutMs = 8000) {
      if (closed || (typeof ws.isClosed === 'function' && ws.isClosed())) {
        return Promise.reject(new Error('CDP connection closed'));
      }
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            reject(new Error(`CDP call timeout: ${method}`));
          }
        }, callTimeoutMs);
        timer?.unref?.();
        pending.set(id, { resolve, reject, timer });
        try {
          ws.send(JSON.stringify({ id, method, params, sessionId }));
        } catch (sendErr) {
          clearTimeout(timer);
          pending.delete(id);
          reject(sendErr);
        }
      });
    },
    evaluate(expression, evalOpts = {}) {
      return this.call(
        'Runtime.evaluate',
        {
          expression,
          returnByValue: evalOpts.returnByValue !== false,
          awaitPromise: evalOpts.awaitPromise !== false
        },
        evalOpts.timeoutMs || 8000
      );
    },
    async evaluateValue(expression, evalOpts = {}) {
      const res = await this.evaluate(expression, evalOpts);
      if (res && res.exceptionDetails) {
        const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'CDP eval exception';
        throw new Error(desc);
      }
      return res?.result?.value;
    },
    getPendingCount() {
      return pending.size;
    },
    isClosed() {
      return closed;
    },
    close() {
      if (!closed && typeof ws.isClosed === 'function' && !ws.isClosed()) {
        try {
          ws.send(JSON.stringify({
            id: ++seq,
            method: 'Target.detachFromTarget',
            params: { sessionId }
          }));
        } catch {}
      }
      cleanupSession();
      safeCloseCdpClient(rawBrowserClient);
    }
  };
}

async function createPageCdpClientWithBrowserFallback(wsUrl, options = {}) {
  if (!isLoopbackDebuggerWsUrl(wsUrl)) {
    throw new Error('仅允许连接本机回环 CDP WebSocket 地址');
  }
  const baseFactory = (
    typeof options?._baseCreateCdpClient === 'function' &&
    options._baseCreateCdpClient !== createPageCdpClientWithBrowserFallback
  )
    ? options._baseCreateCdpClient
    : createCdpClient;
  const parsedInfo = parsePageTargetFromDebuggerWsUrl(wsUrl);
  const explicitTargetId = typeof options?.targetId === 'string' && options.targetId.trim()
    ? options.targetId.trim()
    : (parsedInfo?.targetId || null);

  if (parsedInfo?.isBrowserEndpoint && explicitTargetId) {
    return createBrowserSessionCdpClient(wsUrl, explicitTargetId, {
      ...options,
      _baseCreateCdpClient: baseFactory
    });
  }

  const port = parsedInfo?.port || parseExplicitPort(options?.port);
  const browserWsUrl = port ? resolveBrowserWsEndpointForPort(port, options) : null;

  if (
    browserWsUrl &&
    explicitTargetId &&
    (options?.preferBrowserSession === true || (port && pageDirectWsUnsupportedPorts.has(port)))
  ) {
    return createBrowserSessionCdpClient(browserWsUrl, explicitTargetId, {
      ...options,
      _baseCreateCdpClient: baseFactory
    });
  }

  const startedAt = Date.now();
  const totalTimeoutMs = resolvePositiveCdpTimeoutMs(options?.timeoutMs, 5000);
  try {
    return await baseFactory(wsUrl, options);
  } catch (directErr) {
    if (!browserWsUrl || !explicitTargetId || !isPageWsEndpointFallbackEligibleError(directErr)) {
      throw directErr;
    }
    const remainingMs = Math.max(250, totalTimeoutMs - (Date.now() - startedAt));
    if (port) pageDirectWsUnsupportedPorts.add(port);
    return createBrowserSessionCdpClient(browserWsUrl, explicitTargetId, {
      ...options,
      timeoutMs: remainingMs,
      _baseCreateCdpClient: baseFactory
    });
  }
}

function resolveLoopbackFetchHostsForCdp(options = {}) {
  if (options && (options.host !== undefined || options.hostname !== undefined)) {
    const rawInput = options.host !== undefined ? options.host : options.hostname;
    const rawText = rawInput === undefined || rawInput === null ? '' : String(rawInput).trim();
    if (rawText) {
      const norm = normalizeLoopbackHostValue(rawText);
      if (!norm) {
        throw new Error('仅允许连接本机回环 CDP 地址');
      }
      if (norm === 'localhost') return ['127.0.0.1', '::1'];
      return [norm];
    }
  }
  if (Array.isArray(options?.hosts) && options.hosts.length > 0) {
    const hosts = [];
    for (const item of options.hosts) {
      const norm = normalizeLoopbackHostValue(typeof item === 'string' ? item : String(item ?? ''));
      if (!norm) {
        throw new Error('仅允许连接本机回环 CDP 地址');
      }
      const mapped = norm === 'localhost' ? '127.0.0.1' : norm;
      if (!hosts.includes(mapped)) hosts.push(mapped);
    }
    if (hosts.length > 0) return hosts;
  }
  return ['127.0.0.1', '::1'];
}

function fetchSingleHostCdpJsonList(hostname, port, timeoutMs, maxResponseBytes) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const family = hostname === '::1' ? 6 : 4;
    const req = http.get(
      {
        hostname,
        port,
        path: '/json/list',
        agent: false,
        family
      },
      (res) => {
        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > maxResponseBytes) {
            const err = new Error(`CDP /json/list response exceeded maximum size limit (${maxResponseBytes} bytes)`);
            err.code = 'ERR_HTTP_RESPONSE_TOO_LARGE';
            finish(err);
            res.destroy(err);
            req.destroy(err);
            return;
          }
          chunks.push(buf);
        });
        res.on('error', (err) => finish(err));
        res.on('aborted', () => finish(new Error('CDP /json/list response aborted')));
        res.on('end', () => {
          if (settled) return;
          if (res.statusCode !== 200) {
            finish(new Error(`HTTP ${res.statusCode}`));
            return;
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks, totalBytes).toString('utf8'));
            finish(null, Array.isArray(parsed) ? parsed : []);
          } catch (parseErr) {
            finish(parseErr);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('CDP port probe timeout')));
    req.on('error', (err) => finish(err));
  });
}

async function fetchCdpJsonListOnPort(port, timeoutMs = 1500, options = {}) {
  const hosts = resolveLoopbackFetchHostsForCdp(options);
  const maxBytes = Number.isSafeInteger(options?.maxResponseBytes) && options.maxResponseBytes > 0
    ? options.maxResponseBytes
    : DEFAULT_MAX_CDP_JSON_LIST_BYTES;
  let lastErr = null;
  for (const host of hosts) {
    try {
      return await fetchSingleHostCdpJsonList(host, port, timeoutMs, maxBytes);
    } catch (err) {
      if (!lastErr) lastErr = err;
      const msg = String(err?.message || '');
      if (err?.code === 'ERR_HTTP_RESPONSE_TOO_LARGE' || /^HTTP \d{3}\b/i.test(msg) || err instanceof SyntaxError) {
        throw err;
      }
    }
  }
  throw lastErr || new Error('CDP port probe failed');
}

async function fetchCdpTargetsViaBrowserWs(port, browserWsPathOrUrl, options = {}) {
  const validPort = parseExplicitPort(port);
  if (!validPort) {
    throw new Error('Invalid CDP port for Browser WebSocket discovery');
  }
  let browserWsUrl = null;
  let browserEp = null;
  const trimmedArg = typeof browserWsPathOrUrl === 'string' ? browserWsPathOrUrl.trim() : '';
  if (trimmedArg.slice(0, 5).toLowerCase() === 'ws://') {
    const candEp = parseLoopbackWsEndpoint(trimmedArg);
    if (!candEp || candEp.port !== validPort) {
      throw new Error('仅允许连接本机回环 CDP WebSocket 地址');
    }
    browserWsUrl = trimmedArg;
    browserEp = candEp;
  } else if (trimmedArg.includes('://')) {
    throw new Error('仅允许连接本机回环 CDP WebSocket 地址');
  } else {
    const normPath = normalizeBrowserWsPath(browserWsPathOrUrl);
    if (normPath) {
      const wsHost = formatWsLoopbackHost(options?.host ?? options?.hostname);
      if (!wsHost) {
        throw new Error('仅允许连接本机回环 CDP 地址');
      }
      browserWsUrl = `ws://${wsHost}:${validPort}${normPath}`;
      browserEp = parseLoopbackWsEndpoint(browserWsUrl);
    }
  }
  if (!browserWsUrl || !browserEp) {
    throw new Error('Invalid Browser WebSocket endpoint path');
  }

  const baseFactory = (
    typeof options?._baseCreateCdpClient === 'function' &&
    options._baseCreateCdpClient !== createPageCdpClientWithBrowserFallback
  )
    ? options._baseCreateCdpClient
    : (
      typeof options?._createCdpClient === 'function' &&
      options._createCdpClient !== createPageCdpClientWithBrowserFallback
        ? options._createCdpClient
        : createCdpClient
    );
  const timeoutMs = resolvePositiveCdpTimeoutMs(options?.timeoutMs, 1800);
  const browserClient = await openCdpClientWithTimeout(baseFactory, browserWsUrl, timeoutMs, options);
  let targetRes;
  try {
    targetRes = await callCdpWithTimeout(browserClient, 'Target.getTargets', {}, timeoutMs);
  } finally {
    safeCloseCdpClient(browserClient);
  }

  rememberBrowserWsEndpoint(validPort, browserWsUrl);

  const wsHost = browserEp.formattedHost;
  const rawTargets = Array.isArray(targetRes?.targetInfos)
    ? targetRes.targetInfos
    : (Array.isArray(targetRes?.targets) ? targetRes.targets : []);
  const mapped = [];
  for (const item of rawTargets) {
    if (!item || typeof item !== 'object') continue;
    const targetId = String(item.targetId ?? item.id ?? '').trim();
    const type = typeof item.type === 'string' && item.type.trim() ? item.type.trim() : 'page';
    const title = typeof item.title === 'string' ? item.title : '';
    const url = typeof item.url === 'string' ? item.url : '';
    const itemEp = typeof item.webSocketDebuggerUrl === 'string'
      ? parseLoopbackWsEndpoint(item.webSocketDebuggerUrl)
      : null;
    const directWs = itemEp && itemEp.port === validPort
      ? item.webSocketDebuggerUrl.trim()
      : (targetId ? `ws://${wsHost}:${validPort}/devtools/page/${encodeURIComponent(targetId)}` : '');
    if (!directWs || !isLoopbackDebuggerWsUrl(directWs)) continue;
    mapped.push({
      id: targetId,
      targetId,
      type,
      title,
      url,
      ...(item.attached !== undefined ? { attached: Boolean(item.attached) } : {}),
      ...(item.browserContextId ? { browserContextId: String(item.browserContextId) } : {}),
      webSocketDebuggerUrl: directWs,
      browserWebSocketDebuggerUrl: browserWsUrl
    });
  }
  return mapped;
}

function probeAntigravityWorkbenchOrigin(origin, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const safeOrigin = normalizeLoopbackOrigin(origin);
    if (!safeOrigin) {
      resolve('other');
      return;
    }
    let settled = false;
    const finish = (kind) => {
      if (settled) return;
      settled = true;
      resolve(kind);
    };
    try {
      const transport = safeOrigin.startsWith('https:') ? require('https') : http;
      const req = transport.get(
        `${safeOrigin}/`,
        { agent: false, rejectUnauthorized: false },
        (res) => {
          const chunks = [];
          let bytes = 0;
          res.on('data', (chunk) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytes += buf.length;
            if (bytes <= 512 * 1024) chunks.push(buf);
          });
          res.on('error', () => finish('unreachable'));
          res.on('end', () => {
            if (res.statusCode !== 200) {
              finish('other_http');
              return;
            }
            const html = Buffer.concat(chunks).toString('utf8');
            finish(/window\.__APP_CONFIG__\s*=/.test(html) ? 'antigravity' : 'other_http');
          });
        }
      );
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        finish('unreachable');
      });
      req.on('error', () => finish('unreachable'));
    } catch {
      finish('unreachable');
    }
  });
}

async function prioritizeWorkbenchPages(matchedPages, timeoutMs = 1200) {
  if (!Array.isArray(matchedPages) || matchedPages.length <= 1) {
    return Array.isArray(matchedPages) ? matchedPages : [];
  }
  const uniqueOrigins = Array.from(
    new Set(matchedPages.map((p) => normalizeLoopbackOrigin(p?.url)).filter(Boolean))
  );
  if (uniqueOrigins.length <= 1) return matchedPages;
  const probeTimeout = Math.min(resolvePositiveCdpTimeoutMs(timeoutMs, 1200), 1200);
  const originKinds = new Map();
  await Promise.all(
    uniqueOrigins.map(async (origin) => {
      originKinds.set(origin, await probeAntigravityWorkbenchOrigin(origin, probeTimeout));
    })
  );
  const hasAntigravity = uniqueOrigins.some((origin) => originKinds.get(origin) === 'antigravity');
  if (!hasAntigravity) return matchedPages;
  const filtered = matchedPages.filter((item) => {
    const norm = normalizeLoopbackOrigin(item?.url);
    return !norm || originKinds.get(norm) !== 'other_http';
  });
  return [
    ...filtered.filter((item) => originKinds.get(normalizeLoopbackOrigin(item?.url)) === 'antigravity'),
    ...filtered.filter((item) => originKinds.get(normalizeLoopbackOrigin(item?.url)) !== 'antigravity')
  ];
}

async function discoverCdpTargetsWithBrowserFallback(options = {}) {
  if (
    typeof options?._discoverCdp === 'function' &&
    options._discoverCdp !== discoverCdpTargetsWithBrowserFallback
  ) {
    const { _discoverCdp: customDiscover, ...restOpts } = options;
    const custom = await customDiscover(restOpts);
    const allPages = Array.isArray(custom?.allPages)
      ? custom.allPages
      : (Array.isArray(custom?.pages) ? custom.pages : []);
    const rawPages = Array.isArray(custom?.pages) ? custom.pages : allPages;
    const pages = filterWorkbenchCdpPages(rawPages);
    return {
      ...custom,
      port: custom?.port || parseExplicitPort(options.port) || null,
      page: pages[0] || null,
      pages,
      allPages
    };
  }

  const explicit = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT);
  const inIsolatedTest =
    Boolean(options && (options.appDataDir || options.homeDir || options.platform || options.devToolsActivePortPath)) ||
    process.env.AG_METER_TEST_MODE === '1' ||
    isIsolatedTestPath(process.env.APPDATA) ||
    isIsolatedTestPath(process.env.AG_METER_STATE_DIR);

  const portFileInfo = parseDevToolsActivePortFile(options);
  if (portFileInfo.error) {
    throw portFileInfo.error;
  }
  if (portFileInfo.valid && portFileInfo.browserWsUrl) {
    rememberBrowserWsEndpoint(portFileInfo.port, portFileInfo.browserWsUrl);
  }

  const candidatePorts = [];
  const addPort = (p) => {
    const valid = parseExplicitPort(p);
    if (valid && !candidatePorts.includes(valid)) candidatePorts.push(valid);
  };

  if (explicit) {
    addPort(explicit);
  }
  if (!explicit || options.strictPort !== true) {
    if (portFileInfo.valid) addPort(portFileInfo.port);
    if (!inIsolatedTest && options.includeCandidatePorts !== false && Array.isArray(HANS_CANDIDATE_PORTS)) {
      for (const p of HANS_CANDIDATE_PORTS) addPort(p);
    }
  }

  if (candidatePorts.length === 0) {
    if (portFileInfo.exists && !portFileInfo.valid) {
      throw new Error('Antigravity 本地连接信息无效，请重新打开客户端');
    }
    throw new Error('Antigravity 本地连接尚未就绪，请稍后重试');
  }

  const timeoutMs = resolvePositiveCdpTimeoutMs(options.timeoutMs, 1500);
  let anyPortResponded = false;
  let firstRespondedPort = null;
  let devToolsRespondedPort = null;

  const markPortResponded = (port) => {
    anyPortResponded = true;
    if (!firstRespondedPort) firstRespondedPort = port;
    if (portFileInfo.valid && port === portFileInfo.port) {
      devToolsRespondedPort = port;
    }
  };

  for (const port of candidatePorts) {
    let httpTargets = null;
    try {
      httpTargets = await fetchCdpJsonListOnPort(port, timeoutMs, options);
      markPortResponded(port);
    } catch {
      httpTargets = null;
    }

    if (Array.isArray(httpTargets) && httpTargets.length > 0) {
      const safeHttpTargets = httpTargets.filter((t) => Boolean(t && isLoopbackDebuggerWsUrl(t.webSocketDebuggerUrl)));
      const matchedHttpPages = filterWorkbenchCdpPages(safeHttpTargets);
      if (matchedHttpPages.length > 0) {
        const prioritized = await prioritizeWorkbenchPages(matchedHttpPages, timeoutMs);
        return {
          port,
          page: prioritized[0],
          pages: prioritized,
          allPages: safeHttpTargets,
          discoveryTransport: 'http_json_list'
        };
      }
    }

    const browserWsUrl = resolveBrowserWsEndpointForPort(port, options);
    if (browserWsUrl) {
      try {
        const wsTargets = await fetchCdpTargetsViaBrowserWs(port, browserWsUrl, {
          ...options,
          timeoutMs
        });
        markPortResponded(port);
        const matchedWsPages = filterWorkbenchCdpPages(wsTargets);
        if (matchedWsPages.length > 0) {
          const prioritized = await prioritizeWorkbenchPages(matchedWsPages, timeoutMs);
          return {
            port,
            page: prioritized[0],
            pages: prioritized,
            allPages: wsTargets,
            discoveryTransport: 'browser_ws',
            browserWsUrl
          };
        }
      } catch {
      }
    }
  }

  if (anyPortResponded) {
    const err = new Error('未找到 Antigravity 主窗口，请等待窗口加载后重试');
    err.code = 'NO_PAGE_TARGETS';
    err.cdpPort = devToolsRespondedPort || firstRespondedPort;
    err.fromDevToolsPortFile = Boolean(devToolsRespondedPort);
    throw err;
  }
  if (portFileInfo.exists && !portFileInfo.valid) {
    throw new Error('Antigravity 本地连接信息无效，请重新打开客户端');
  }
  throw new Error('Antigravity 本地连接尚未就绪，请稍后重试');
}

function buildCdpTransportBootstrapScript({
  token = '',
  origin = '',
  version = PROJECT_VERSION,
  capabilities = null,
  bridgeId = '',
  backendSource = 'live-host'
} = {}) {
  const safeCaps = capabilities && typeof capabilities === 'object' ? capabilities : { ...LIVE_CAPABILITIES };
  const safeBackendSource = String(backendSource || 'live-host');
  return `(() => {
    try {
      const bridgeId = ${JSON.stringify(String(bridgeId || ''))};
      const secret = ${JSON.stringify(String(token || ''))};
      const expectedOrigin = ${JSON.stringify(String(origin || ''))};
      const caps = Object.assign({
        embedMode: 'desktop-overlay',
        nativeTitlebar: true,
        nativeSettings: true,
        nextPrompt: true,
        asarInstall: false,
        chineseLocalization: true,
        proxyNoTun: true
      }, ${JSON.stringify(safeCaps)});
      const prevPending = window.__agMeterCdpPending;
      if (prevPending && typeof prevPending.forEach === 'function') {
        prevPending.forEach((entry) => {
          try { if (entry.timer) clearTimeout(entry.timer); } catch {}
          if (entry.onAbort && entry.signal && typeof entry.signal.removeEventListener === 'function') {
            try { entry.signal.removeEventListener('abort', entry.onAbort); } catch {}
          }
          try { entry.reject(new Error('CDP_BRIDGE_REBOUND')); } catch {}
        });
        try { prevPending.clear(); } catch {}
      }
      const pending = new Map();
      let seq = 0;
      window.__agMeterCdpPending = pending;
      window.__agMeterCdpBridgeId = bridgeId;
      window.__agMeterCdpRecv = (rawResp) => {
        try {
          const resp = typeof rawResp === 'string' ? JSON.parse(rawResp) : rawResp;
          if (!resp || !resp.reqId || !pending.has(resp.reqId)) return;
          const item = pending.get(resp.reqId);
          pending.delete(resp.reqId);
          if (item.timer) clearTimeout(item.timer);
          if (item.onAbort && item.signal && typeof item.signal.removeEventListener === 'function') {
            try { item.signal.removeEventListener('abort', item.onAbort); } catch {}
          }
          if (resp.ok === false && resp.httpStatus) {
            const err = new Error(resp.error || ('HTTP ' + resp.httpStatus));
            err.httpStatus = resp.httpStatus;
            err.responseData = resp.data || null;
            item.reject(err);
            return;
          }
          if (resp.transportError) {
            item.reject(new Error(resp.transportError));
            return;
          }
          item.resolve(resp.data);
        } catch {}
      };
      window.__AGContextMeterHostTransport = {
        backendSource: ${JSON.stringify(safeBackendSource)},
        version: ${JSON.stringify(String(version || PROJECT_VERSION))},
        capabilities: caps,
        invoke: (routePath, body = {}, opts = {}) => new Promise((resolve, reject) => {
          if (typeof window.__agMeterCdpSend !== 'function') {
            return reject(new Error('CDP_BRIDGE_UNAVAILABLE'));
          }
          if (opts && opts.signal && opts.signal.aborted) {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            return reject(abortErr);
          }
          const reqId = bridgeId + ':' + (++seq);
          const defaultRouteTimeoutMs = routePath === '/apply-update' ? 300000 : (routePath === '/accounts-action' ? 130000 : (routePath === '/community-upload-image' ? 35000 : 30000));
          const timeoutMs = Number.isFinite(Number(opts && opts.timeoutMs)) ? Math.max(1000, Number(opts.timeoutMs)) : defaultRouteTimeoutMs;
          const entry = { resolve, reject, timer: null, signal: opts && opts.signal || null, onAbort: null };
          entry.timer = setTimeout(() => {
            if (!pending.has(reqId)) return;
            pending.delete(reqId);
            if (entry.onAbort && entry.signal && typeof entry.signal.removeEventListener === 'function') {
              try { entry.signal.removeEventListener('abort', entry.onAbort); } catch {}
            }
            reject(new Error('CDP_BRIDGE_TIMEOUT'));
          }, timeoutMs);
          if (entry.signal && typeof entry.signal.addEventListener === 'function') {
            entry.onAbort = () => {
              if (!pending.has(reqId)) return;
              pending.delete(reqId);
              if (entry.timer) clearTimeout(entry.timer);
              const abortErr = new Error('The operation was aborted.');
              abortErr.name = 'AbortError';
              reject(abortErr);
            };
            entry.signal.addEventListener('abort', entry.onAbort, { once: true });
          }
          pending.set(reqId, entry);
          try {
            window.__agMeterCdpSend(JSON.stringify({
              reqId,
              bridgeId,
              token: secret,
              routePath: String(routePath || ''),
              origin: (window.location && window.location.origin) || expectedOrigin,
              body: body && typeof body === 'object' ? body : {}
            }));
          } catch (sendErr) {
            pending.delete(reqId);
            if (entry.timer) clearTimeout(entry.timer);
            if (entry.onAbort && entry.signal && typeof entry.signal.removeEventListener === 'function') {
              try { entry.signal.removeEventListener('abort', entry.onAbort); } catch {}
            }
            reject(sendErr);
          }
        })
      };
      try {
        window.dispatchEvent(new CustomEvent('ag-context-meter:transport-ready', {
          detail: { bridgeId, backendSource: ${JSON.stringify(safeBackendSource)}, origin: expectedOrigin }
        }));
      } catch {}
      return true;
    } catch {
      return false;
    }
  })()`;
}

function buildCdpRendererQuotaRpcScript(expectedOrigin) {
  return `(async () => {
    try {
      if (window.location && window.location.origin !== ${JSON.stringify(String(expectedOrigin || ''))}) return null;
      if (typeof fetch !== 'function') return null;
      const cfg = window.__APP_CONFIG__;
      let csrf = typeof cfg?.csrfToken === 'string' ? cfg.csrfToken.trim() : '';
      if (!csrf) {
        for (const store of [window.localStorage, window.sessionStorage]) {
          try {
            const v = String(store?.getItem?.('agy_session_csrf_token') || '').trim();
            if (v) { csrf = v; break; }
          } catch {}
        }
      }
      const headers = { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' };
      if (csrf) headers['x-codeium-csrf-token'] = csrf;
      const callRpc = async (method) => {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
        try {
          const resp = await fetch('/exa.language_server_pb.LanguageServerService/' + method, {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: '{}',
            ...(ctrl ? { signal: ctrl.signal } : {})
          });
          if (!resp || !resp.ok) return null;
          return await resp.json();
        } catch {
          return null;
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      const [userStatusRes, quotaSummaryRes] = await Promise.all([
        callRpc('GetUserStatus'),
        callRpc('RetrieveUserQuotaSummary')
      ]);
      if (!userStatusRes && !quotaSummaryRes) return null;
      return { userStatusRes: userStatusRes || null, quotaSummaryRes: quotaSummaryRes || null };
    } catch {
      return null;
    }
  })()`;
}

function buildCdpSessionFetchScript(expectedOrigin, reqUrl, method, headers, bodyText, timeoutMs = 20000) {
  return `(async () => {
    try {
      const expected = ${JSON.stringify(String(expectedOrigin || ''))};
      if (window.location && window.location.origin !== expected) {
        return { ok: false, status: 0, error: 'origin_mismatch' };
      }
      if (typeof fetch !== 'function') {
        return { ok: false, status: 0, error: 'fetch_unavailable' };
      }
      const parsed = new URL(${JSON.stringify(String(reqUrl || ''))}, expected);
      if (parsed.origin !== expected) {
        return { ok: false, status: 0, error: 'cross_origin_blocked' };
      }
      const allowedPath = parsed.pathname === '/' || parsed.pathname.startsWith('/exa.language_server_pb.LanguageServerService/');
      if (!allowedPath) {
        return { ok: false, status: 403, error: 'path_not_allowed' };
      }
      const inHeaders = ${JSON.stringify(headers && typeof headers === 'object' ? headers : {})};
      const finalHeaders = { ...inHeaders };
      if (!finalHeaders['x-codeium-csrf-token'] && !finalHeaders['X-Codeium-Csrf-Token']) {
        let csrf = typeof window.__APP_CONFIG__?.csrfToken === 'string' ? window.__APP_CONFIG__.csrfToken.trim() : '';
        if (!csrf) {
          for (const store of [window.localStorage, window.sessionStorage]) {
            try {
              const v = String(store?.getItem?.('agy_session_csrf_token') || '').trim();
              if (v) { csrf = v; break; }
            } catch {}
          }
        }
        if (csrf && parsed.pathname !== '/') finalHeaders['x-codeium-csrf-token'] = csrf;
      }
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), ${Math.max(1500, Math.min(30000, Number(timeoutMs) || 20000))}) : null;
      try {
        const init = {
          method: ${JSON.stringify(String(method || 'GET').toUpperCase())},
          credentials: 'same-origin',
          headers: finalHeaders,
          ...(ctrl ? { signal: ctrl.signal } : {})
        };
        const rawBody = ${JSON.stringify(bodyText === undefined || bodyText === null ? null : String(bodyText))};
        if (rawBody !== null && init.method !== 'GET' && init.method !== 'HEAD') {
          init.body = rawBody;
        }
        const resp = await fetch(parsed.pathname + parsed.search, init);
        const text = await resp.text();
        if (text.length > 32 * 1024 * 1024) {
          return { ok: false, status: 413, error: 'cdp_session_fetch_payload_too_large' };
        }
        return { ok: Boolean(resp.ok), status: Number(resp.status) || 0, text };
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch (err) {
      return { ok: false, status: 0, error: String(err?.message || err || 'cdp_session_fetch_failed') };
    }
  })()`;
}

function defaultForwardLocalBridgeRequest(port, secret, routePath, origin, body = {}, timeoutMs = undefined) {
  const effectiveTimeoutMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Number(timeoutMs)
    : (routePath === '/apply-update' ? 300000 : (routePath === '/accounts-action' ? 130000 : (routePath === '/community-upload-image' ? 35000 : 28000)));
  return new Promise((resolve) => {
    let settled = false;
    const finish = (out) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };
    try {
      const net = require('net');
      const dataStr = JSON.stringify(body || {});
      const numPort = Number(port);
      const req = http.request({
        hostname: '127.0.0.1',
        port: numPort,
        path: routePath,
        method: 'POST',
        agent: false,
        createConnection: () => net.connect(numPort, '127.0.0.1'),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(dataStr),
          'Origin': origin,
          'X-AG-Context-Token': String(secret || '')
        }
      }, res => {
        const chunks = [];
        res.on('data', c => { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); });
        res.on('error', err => finish({ ok: false, transportError: err?.message || 'CDP_BRIDGE_FORWARD_ERROR' }));
        res.on('end', () => {
          const raw = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : '';
          let parsed = null;
          try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            finish({ ok: true, httpStatus: res.statusCode, data: parsed });
          } else {
            finish({
              ok: false,
              httpStatus: res.statusCode,
              error: parsed?.error || `HTTP ${res.statusCode}`,
              data: parsed
            });
          }
        });
      });
      req.setTimeout(effectiveTimeoutMs, () => {
        req.destroy();
        finish({ ok: false, transportError: 'CDP_BRIDGE_FORWARD_TIMEOUT' });
      });
      req.on('error', err => finish({ ok: false, transportError: err?.message || 'CDP_BRIDGE_FORWARD_ERROR' }));
      req.end(dataStr);
    } catch (err) {
      finish({ ok: false, transportError: err?.message || 'CDP_BRIDGE_FORWARD_ERROR' });
    }
  });
}

function extractCdpTargetBridgeId(reqPayload, reqId = '') {
  const explicit = typeof reqPayload?.bridgeId === 'string' ? reqPayload.bridgeId.trim() : '';
  if (explicit) return explicit;
  const safeReqId = typeof reqId === 'string' ? reqId : '';
  const colonIdx = safeReqId.indexOf(':');
  if (colonIdx <= 0) return '';
  const prefix = safeReqId.slice(0, colonIdx).trim();
  return prefix.startsWith('ag_cdp_') ? prefix : '';
}

function filterSelfOwnedCdpBridgePages(pages = [], verifiedPageMap = null) {
  const filtered = filterWorkbenchCdpPages(pages);
  if (filtered.length === 0) return [];
  if (!verifiedPageMap || typeof verifiedPageMap.get !== 'function') return filtered;
  return filtered.filter((page) => {
    const pageId = page && (page.id || page.webSocketDebuggerUrl);
    if (!pageId) return true;
    const verified = verifiedPageMap.get(pageId);
    return !(verified && verified.ownedByAnother === true);
  });
}

function detachForeignOwnedCdpBridgePages(cdpBridgeMgr, pages = [], verifiedPageMap = null, reinjectOut = null) {
  if (!cdpBridgeMgr || typeof cdpBridgeMgr.detachPage !== 'function') return 0;
  if (!Array.isArray(pages) || pages.length === 0) return 0;
  let detached = 0;
  for (const page of pages) {
    const pageId = page && (page.id || page.webSocketDebuggerUrl);
    if (!pageId) continue;
    const verified = verifiedPageMap && typeof verifiedPageMap.get === 'function'
      ? verifiedPageMap.get(pageId)
      : null;
    const isForeign = verified
      ? verified.ownedByAnother === true
      : Boolean(reinjectOut && reinjectOut.ownedByAnother === true);
    if (isForeign && cdpBridgeMgr.detachPage(pageId)) {
      detached += 1;
    }
  }
  return detached;
}

let nextCdpBridgeSeq = 0;

function createCdpBridgeManager({
  secret,
  getPort,
  getCapabilities = () => ({ ...LIVE_CAPABILITIES }),
  forwardLocalRequest = null,
  createCdpClientFn = createPageCdpClientWithBrowserFallback,
  registerOrigin = null,
  backendSource = 'live-host',
  connectTimeoutMs = null,
  evalTimeoutMs = null,
  probeTimeoutMs = null,
  syncConcurrency = DEFAULT_CDP_TARGET_CONCURRENCY
} = {}) {
  const bridgesByPageId = new Map();
  const bridgesByOrigin = new Map();
  const probedDirectOkByPageId = new Map();
  const attachingPageIds = new Set();
  const probeConnectTimeout = resolvePositiveCdpTimeoutMs(probeTimeoutMs ?? connectTimeoutMs, 2500);
  const probeEvalTimeout = resolvePositiveCdpTimeoutMs(probeTimeoutMs ?? evalTimeoutMs, 2500);
  const attachConnectTimeout = resolvePositiveCdpTimeoutMs(connectTimeoutMs, 4000);
  const attachEvalTimeout = resolvePositiveCdpTimeoutMs(evalTimeoutMs, 3000);
  const reuseCheckTimeout = resolvePositiveCdpTimeoutMs(evalTimeoutMs, 1800);

  const detachOriginEntry = (origin, targetEntry) => {
    if (!origin || bridgesByOrigin.get(origin) !== targetEntry) return;
    bridgesByOrigin.delete(origin);
    for (const candidate of bridgesByPageId.values()) {
      if (candidate && !candidate.closed && candidate !== targetEntry && candidate.origin === origin) {
        bridgesByOrigin.set(origin, candidate);
        break;
      }
    }
  };

  const removeBridgeEntry = (pageId, targetEntry = null) => {
    const existing = bridgesByPageId.get(pageId);
    if (!existing) return;
    if (targetEntry && existing !== targetEntry) return;
    existing.closed = true;
    bridgesByPageId.delete(pageId);
    detachOriginEntry(existing.origin, existing);
    if (existing.closeWaiters && existing.closeWaiters.size > 0) {
      for (const onClosed of Array.from(existing.closeWaiters)) {
        try { onClosed(); } catch {}
      }
      existing.closeWaiters.clear();
    }
    try { existing.unsubEvent?.(); } catch {}
    existing.unsubEvent = null;
    try { existing.unsubClose?.(); } catch {}
    existing.unsubClose = null;
    safeCloseCdpClient(existing.cdp);
  };

  const forwardRequest = (routePath, origin, body) => {
    if (typeof forwardLocalRequest === 'function') {
      return forwardLocalRequest(routePath, origin, body);
    }
    const port = typeof getPort === 'function' ? Number(getPort()) : 0;
    if (!port) return Promise.resolve({ ok: false, transportError: 'LIVE_HOST_PORT_UNAVAILABLE' });
    return defaultForwardLocalBridgeRequest(port, secret, routePath, origin, body);
  };

  const probePageBlocksDirectLoopback = async (page) => {
    if (!page || isIgnoredCdpPageTarget(page) || !isLoopbackDebuggerWsUrl(page.webSocketDebuggerUrl)) return false;
    const port = typeof getPort === 'function' ? Number(getPort()) : 0;
    if (!port) return false;
    let cdp = null;
    try {
      cdp = await openCdpClientWithTimeout(createCdpClientFn, page.webSocketDebuggerUrl, probeConnectTimeout);
      const res = await evaluateCdpValueWithTimeout(
        cdp,
        `(async () => {
          try {
            if (window.__AGContextMeterNeedCdpBridge === true) return true;
            if (document.title && /\\(SSH:/i.test(document.title)) return true;
            const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            const t = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
            try {
              await fetch('http://127.0.0.1:${port}/runtime-info', { method: 'OPTIONS', ...(ctrl ? { signal: ctrl.signal } : {}) });
              return false;
            } catch (e) {
              return Boolean(e && e.name !== 'AbortError');
            } finally {
              if (t) clearTimeout(t);
            }
          } catch { return false; }
        })()`,
        probeEvalTimeout,
        'loopback-probe'
      );
      return res === true;
    } catch {
      return false;
    } finally {
      safeCloseCdpClient(cdp);
    }
  };

  const attachPage = async (page, { force = false } = {}) => {
    if (!page || typeof page !== 'object') return { ok: false, reason: 'invalid_page' };
    if (isIgnoredCdpPageTarget(page)) return { ok: false, skipped: true, reason: 'ignored_non_workbench_target' };
    if (!isLoopbackDebuggerWsUrl(page.webSocketDebuggerUrl)) return { ok: false, reason: 'invalid_ws_url' };
    const pageOrigin = normalizeLoopbackOrigin(page.url);
    if (!pageOrigin) return { ok: false, reason: 'invalid_origin' };
    const pageId = String(page.id || page.webSocketDebuggerUrl);

    const existing = bridgesByPageId.get(pageId);
    if (existing && !existing.closed && existing.wsUrl === page.webSocketDebuggerUrl) {
      try {
        const currentBridgeId = await evaluateCdpValueWithTimeout(
          existing.cdp,
          'window.__agMeterCdpBridgeId || ""',
          reuseCheckTimeout,
          'bridge-check',
          { closeOnTimeout: false }
        );
        if (!force && currentBridgeId === existing.bridgeId) {
          const prevOrigin = existing.origin;
          existing.origin = pageOrigin;
          if (isRemoteSshPageTarget(page)) existing.isRemote = true;
          if (prevOrigin && prevOrigin !== pageOrigin) {
            detachOriginEntry(prevOrigin, existing);
          }
          const mappedOriginEntry = bridgesByOrigin.get(pageOrigin);
          if (!mappedOriginEntry || mappedOriginEntry.closed) {
            bridgesByOrigin.set(pageOrigin, existing);
          }
          if (typeof registerOrigin === 'function') {
            try { registerOrigin(pageOrigin); } catch {}
          }
          return { ok: true, attached: true, reused: true, origin: pageOrigin, bridgeId: existing.bridgeId };
        }
        await callCdpWithTimeout(existing.cdp, 'Runtime.addBinding', { name: '__agMeterCdpSend' }, attachEvalTimeout, { closeOnTimeout: false });
        await evaluateCdpValueWithTimeout(
          existing.cdp,
          buildCdpTransportBootstrapScript({
            token: secret,
            origin: pageOrigin,
            version: PROJECT_VERSION,
            capabilities: getCapabilities(),
            bridgeId: existing.bridgeId,
            backendSource
          }),
          attachEvalTimeout,
          'bridge-rebind',
          { closeOnTimeout: false }
        );
        const prevOrigin = existing.origin;
        existing.origin = pageOrigin;
        if (isRemoteSshPageTarget(page)) existing.isRemote = true;
        if (prevOrigin && prevOrigin !== pageOrigin) {
          detachOriginEntry(prevOrigin, existing);
        }
        bridgesByOrigin.set(pageOrigin, existing);
        if (typeof registerOrigin === 'function') {
          try { registerOrigin(pageOrigin); } catch {}
        }
        return { ok: true, attached: true, rebound: true, origin: pageOrigin, bridgeId: existing.bridgeId };
      } catch {
        removeBridgeEntry(pageId, existing);
      }
    } else if (existing) {
      removeBridgeEntry(pageId, existing);
    }

    if (attachingPageIds.has(pageId)) {
      return { ok: false, reason: 'attach_in_flight' };
    }
    attachingPageIds.add(pageId);
    let cdp = null;
    let createdEntry = null;
    try {
      cdp = await openCdpClientWithTimeout(createCdpClientFn, page.webSocketDebuggerUrl, attachConnectTimeout);
      const bridgeId = `ag_cdp_${process.pid}_${++nextCdpBridgeSeq}`;
      const entry = {
        pageId,
        wsUrl: page.webSocketDebuggerUrl,
        origin: pageOrigin,
        isRemote: isRemoteSshPageTarget(page),
        bridgeId,
        cdp,
        closed: false,
        closeWaiters: new Set(),
        unsubEvent: null,
        unsubClose: null
      };
      createdEntry = entry;
      await callCdpWithTimeout(cdp, 'Runtime.enable', {}, attachEvalTimeout);
      await callCdpWithTimeout(cdp, 'Runtime.addBinding', { name: '__agMeterCdpSend' }, attachEvalTimeout);

      entry.unsubEvent = typeof cdp.onEvent === 'function' ? cdp.onEvent(async (msg) => {
        try {
          if (entry.closed) return;
          if (!msg || msg.method !== 'Runtime.bindingCalled') return;
          const params = msg.params || {};
          if (params.name !== '__agMeterCdpSend' || typeof params.payload !== 'string') return;
          const payloadBytes = Buffer.byteLength(params.payload, 'utf8');
          if (payloadBytes > COMMUNITY_IMAGE_UPLOAD_MAX_BODY_BYTES + 8192) return;
          let reqPayload = null;
          try { reqPayload = JSON.parse(params.payload); } catch { return; }
          const reqId = typeof reqPayload?.reqId === 'string' ? reqPayload.reqId : '';
          if (!reqId) return;
          const targetBridgeId = extractCdpTargetBridgeId(reqPayload, reqId);
          if (targetBridgeId && targetBridgeId !== entry.bridgeId) {
            return;
          }
          const respond = async (respObj) => {
            if (entry.closed) return;
            try {
              await evaluateCdpRawWithTimeout(
                cdp,
                `window.__agMeterCdpRecv && window.__agMeterCdpRecv(${JSON.stringify({ reqId, ...respObj })})`,
                4000,
                { awaitPromise: false }
              );
            } catch {}
          };
          const routePath = typeof reqPayload?.routePath === 'string' ? reqPayload.routePath.trim() : '';
          const bridgeMaxBytes = routePath === '/community-upload-image'
            ? COMMUNITY_IMAGE_UPLOAD_MAX_BODY_BYTES + 8192
            : MAX_BODY_BYTES + 4096;
          if (payloadBytes > bridgeMaxBytes) {
            await respond({ ok: false, httpStatus: 413, error: 'Payload too large' });
            return;
          }
          if (!timingSafeTokenEqual(reqPayload?.token, secret)) {
            await respond({ ok: false, httpStatus: 403, error: 'Forbidden' });
            return;
          }
          if (!ALLOWED_ROUTES.includes(routePath) || routePath === '/attach-cdp-bridge' || routePath === '/shutdown') {
            await respond({ ok: false, httpStatus: 403, error: 'Route not allowed' });
            return;
          }
          const reqOrigin = normalizeLoopbackOrigin(reqPayload?.origin) || entry.origin;
          const res = await forwardRequest(routePath, reqOrigin, reqPayload?.body || {});
          if (entry.closed) return;
          await respond(res);
        } catch { }
      }) : null;

      entry.unsubClose = typeof cdp.onClose === 'function' ? cdp.onClose(() => {
        removeBridgeEntry(pageId, entry);
      }) : null;

      bridgesByPageId.set(pageId, entry);
      bridgesByOrigin.set(pageOrigin, entry);
      probedDirectOkByPageId.delete(pageId);

      await evaluateCdpValueWithTimeout(
        cdp,
        buildCdpTransportBootstrapScript({
          token: secret,
          origin: pageOrigin,
          version: PROJECT_VERSION,
          capabilities: getCapabilities(),
          bridgeId,
          backendSource
        }),
        attachEvalTimeout,
        'bridge-bootstrap'
      );
      if (typeof registerOrigin === 'function') {
        try { registerOrigin(pageOrigin); } catch {}
      }
      return { ok: true, attached: true, origin: pageOrigin, bridgeId };
    } catch (err) {
      if (createdEntry) {
        removeBridgeEntry(pageId, createdEntry);
      } else {
        safeCloseCdpClient(cdp);
      }
      return { ok: false, error: err?.message || String(err) };
    } finally {
      attachingPageIds.delete(pageId);
    }
  };

  const broadcastQuotaSnapshot = async (quotaPayload) => {
    if (!quotaPayload || typeof quotaPayload !== 'object' || !quotaPayload.snapshot) return { ok: false, pushed: 0 };
    const safePayload = {
      ok: true,
      accountScopeKey: quotaPayload.accountScopeKey || null,
      email: quotaPayload.email || null,
      planTierSummary: quotaPayload.planTierSummary || null,
      dataFreshness: quotaPayload.dataFreshness || 'sidecar_push',
      fetchedAtMs: quotaPayload.fetchedAtMs || null,
      lastSuccessAtMs: quotaPayload.lastSuccessAtMs || null,
      snapshot: quotaPayload.snapshot
    };
    const expr = `window.__AGContextMeter && typeof window.__AGContextMeter.applySidecarQuotaSnapshot === 'function' && window.__AGContextMeter.applySidecarQuotaSnapshot(${JSON.stringify(safePayload)})`;
    const entries = Array.from(bridgesByPageId.values());
    const results = await mapCdpTargetsWithConcurrency(entries, syncConcurrency, async (entry) => {
      if (!entry || entry.closed) return false;
      try {
        await evaluateCdpValueWithTimeout(entry.cdp, expr, 2500, 'quota-broadcast', { closeOnTimeout: false });
        return true;
      } catch {
        return false;
      }
    });
    return { ok: true, pushed: results.filter(Boolean).length };
  };

  const syncPages = async (pages = []) => {
    const list = filterWorkbenchCdpPages(pages);
    const aliveIds = new Set(list.map(p => String(p?.id || p?.webSocketDebuggerUrl || '')).filter(Boolean));
    for (const id of Array.from(bridgesByPageId.keys())) {
      if (!aliveIds.has(id)) removeBridgeEntry(id);
    }
    for (const id of Array.from(probedDirectOkByPageId.keys())) {
      if (!aliveIds.has(id)) probedDirectOkByPageId.delete(id);
    }
    await mapCdpTargetsWithConcurrency(list, syncConcurrency, async (page) => {
      if (!page || !isLoopbackDebuggerWsUrl(page.webSocketDebuggerUrl)) return;
      const pageId = String(page.id || page.webSocketDebuggerUrl);
      try {
        if (bridgesByPageId.has(pageId)) {
          await attachPage(page, { force: false });
          return;
        }
        const isRemote = isRemoteSshPageTarget(page);
        if (isRemote) {
          await attachPage(page, { force: false });
          return;
        }
        const pageOrigin = normalizeLoopbackOrigin(page.url);
        const probeSignature = `${pageOrigin || String(page.url || '')}|${isRemote ? '1' : '0'}`;
        if (probedDirectOkByPageId.get(pageId) === probeSignature) return;
        const blocked = await probePageBlocksDirectLoopback(page);
        if (blocked) {
          await attachPage(page, { force: false });
        } else {
          probedDirectOkByPageId.set(pageId, probeSignature);
        }
      } catch { }
    });
  };

  const getRendererRpcFetcher = (rawOrigin) => {
    const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
    if (!safeOrigin) return undefined;
    const entry = bridgesByOrigin.get(safeOrigin);
    if (!entry || entry.closed || !entry.cdp || typeof entry.cdp.evaluateValue !== 'function') return undefined;
    return async (targetOrigin) => {
      if (entry.closed) return null;
      const cleanTarget = normalizeLoopbackOrigin(targetOrigin) || safeOrigin;
      if (cleanTarget !== safeOrigin) return null;
      try {
        const out = await evaluateCdpValueWithTimeout(
          entry.cdp,
          buildCdpRendererQuotaRpcScript(safeOrigin),
          12000,
          'renderer-rpc',
          { closeOnTimeout: false }
        );
        return (out && typeof out === 'object') ? out : null;
      } catch {
        return null;
      }
    };
  };

  const getCdpSessionFetch = (rawOrigin) => {
    const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
    if (!safeOrigin) return undefined;
    const entry = bridgesByOrigin.get(safeOrigin);
    if (!entry || entry.closed || !entry.cdp || typeof entry.cdp.evaluateValue !== 'function') return undefined;
    return async (targetUrl, fetchInit = {}) => {
      if (entry.closed) {
        throw new Error('CDP bridge closed');
      }
      let parsedTarget = null;
      try { parsedTarget = new URL(String(targetUrl || ''), safeOrigin); } catch { }
      if (!parsedTarget || parsedTarget.origin !== safeOrigin) {
        throw new Error('CDP sessionFetch 仅允许访问当前窗口同源地址');
      }
      const method = String(fetchInit?.method || 'GET').toUpperCase();
      const headers = fetchInit?.headers && typeof fetchInit.headers === 'object' ? { ...fetchInit.headers } : {};
      const bodyText = fetchInit?.body !== undefined && fetchInit?.body !== null
        ? (typeof fetchInit.body === 'string' ? fetchInit.body : String(fetchInit.body))
        : null;
      if (fetchInit?.signal?.aborted) {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const evalTimeoutMs = 22000;
      const evalPromise = entry.cdp.evaluateValue(
        buildCdpSessionFetchScript(safeOrigin, parsedTarget.href, method, headers, bodyText, evalTimeoutMs - 2000),
        { timeoutMs: evalTimeoutMs }
      );
      evalPromise.catch(() => {});
      let out;
      const sig = fetchInit?.signal;
      let onAbort = null;
      let onBridgeClosed = null;
      let hardTimer = null;
      const racers = [
        evalPromise,
        new Promise((_, reject) => {
          hardTimer = setTimeout(() => reject(new Error(`CDP sessionFetch timeout (${evalTimeoutMs}ms)`)), evalTimeoutMs);
          if (typeof hardTimer.unref === 'function') hardTimer.unref();
        })
      ];
      if (sig && typeof sig.addEventListener === 'function') {
        racers.push(new Promise((_, reject) => {
          onAbort = () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          };
          sig.addEventListener('abort', onAbort, { once: true });
        }));
      }
      if (entry.closeWaiters) {
        racers.push(new Promise((_, reject) => {
          onBridgeClosed = () => reject(new Error('CDP bridge closed'));
          entry.closeWaiters.add(onBridgeClosed);
        }));
      }
      try {
        out = await Promise.race(racers);
      } finally {
        if (hardTimer) {
          clearTimeout(hardTimer);
          hardTimer = null;
        }
        if (onAbort && sig && typeof sig.removeEventListener === 'function') {
          try { sig.removeEventListener('abort', onAbort); } catch { }
        }
        if (onBridgeClosed && entry.closeWaiters) {
          entry.closeWaiters.delete(onBridgeClosed);
        }
      }
      if (!out || typeof out !== 'object' || Number(out.status || 0) <= 0) {
        throw new Error(out?.error || 'CDP sessionFetch failed');
      }
      const textVal = typeof out.text === 'string' ? out.text : '';
      return {
        ok: Boolean(out.ok),
        status: Number(out.status),
        text: async () => textVal,
        json: async () => JSON.parse(textVal || '{}')
      };
    };
  };

  const getCdpCsrfTokenResolver = (rawOrigin) => {
    const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
    if (!safeOrigin) return undefined;
    const entry = bridgesByOrigin.get(safeOrigin);
    if (!entry || entry.closed || !entry.cdp || typeof entry.cdp.evaluateValue !== 'function') return undefined;
    return async (targetOrigin) => {
      if (entry.closed) return '';
      const cleanTarget = normalizeLoopbackOrigin(targetOrigin) || safeOrigin;
      if (cleanTarget !== safeOrigin) return '';
      try {
        const tok = await evaluateCdpValueWithTimeout(
          entry.cdp,
          `(() => {
            try {
              const c = typeof window.__APP_CONFIG__?.csrfToken === 'string' ? window.__APP_CONFIG__.csrfToken.trim() : '';
              if (c) return c;
              for (const s of [window.localStorage, window.sessionStorage]) {
                try {
                  const v = String(s?.getItem?.('agy_session_csrf_token') || '').trim();
                  if (v) return v;
                } catch {}
              }
            } catch {}
            return '';
          })()`,
          4000,
          'csrf-resolve',
          { closeOnTimeout: false }
        );
        return typeof tok === 'string' ? tok.trim() : '';
      } catch {
        return '';
      }
    };
  };

  const hasBridgeForOrigin = (rawOrigin) => {
    const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
    if (!safeOrigin) return false;
    const entry = bridgesByOrigin.get(safeOrigin);
    return Boolean(entry && !entry.closed);
  };

  const isRemoteOrigin = (rawOrigin) => {
    const safeOrigin = normalizeLoopbackOrigin(rawOrigin);
    if (!safeOrigin) return false;
    for (const candidate of bridgesByPageId.values()) {
      if (candidate && !candidate.closed && candidate.origin === safeOrigin && candidate.isRemote === true) {
        return true;
      }
    }
    return false;
  };

  const detachPage = (pageId) => {
    const key = String(pageId || '');
    if (!key) return false;
    const existed = bridgesByPageId.has(key);
    removeBridgeEntry(key);
    probedDirectOkByPageId.delete(key);
    return existed;
  };

  const closeAll = () => {
    for (const id of Array.from(bridgesByPageId.keys())) {
      removeBridgeEntry(id);
    }
    bridgesByOrigin.clear();
    probedDirectOkByPageId.clear();
    attachingPageIds.clear();
  };

  return {
    attachPage,
    detachPage,
    syncPages,
    getRendererRpcFetcher,
    getCdpSessionFetch,
    getCdpCsrfTokenResolver,
    hasBridgeForOrigin,
    isRemoteOrigin,
    broadcastQuotaSnapshot,
    closeAll,
    getActiveCount: () => bridgesByPageId.size
  };
}

const RECORD_CALLS_HEARTBEAT_STALE_MS = 120000;
const RECORD_CALLS_HEARTBEAT_COOLDOWN_MS = 60000;
const RECORD_CALLS_HEARTBEAT_TIMEOUT_MS = 1500;
const recordCallsHeartbeatByMgr = new WeakMap();

async function resolveRecordCallsAttributionOptions(mgr, opts = {}) {
  if (!mgr || typeof mgr.getOverviewState !== 'function') return {};
  const staleMs = Number.isFinite(Number(opts.staleMs)) ? Number(opts.staleMs) : RECORD_CALLS_HEARTBEAT_STALE_MS;
  const cooldownMs = Number.isFinite(Number(opts.cooldownMs)) ? Number(opts.cooldownMs) : RECORD_CALLS_HEARTBEAT_COOLDOWN_MS;
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : RECORD_CALLS_HEARTBEAT_TIMEOUT_MS;
  const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : Date.now;

  let ov = mgr.getOverviewState();
  let switchInFlight = Boolean(mgr.isSwitchInFlight?.() || ov?.switchInProgress);
  let activeEmail = !switchInFlight ? (ov?.activeAccountEmail || null) : null;
  let sessions = Array.isArray(ov?.accountSessions) ? ov.accountSessions : [];
  const findOpenSession = (list, email) => (email
    ? list.slice().reverse().find(s => s && String(s.email || '').trim().toLowerCase() === String(email).trim().toLowerCase() && s.endAtMs == null)
    : null);
  let openSess = findOpenSession(sessions, activeEmail);

  const nowMs = Number(nowFn());
  const needsHeartbeat = !switchInFlight && (!openSess || (nowMs - Number(openSess.lastVerifiedAtMs || 0)) >= staleMs);
  const lastBeatAt = recordCallsHeartbeatByMgr.get(mgr) || 0;
  if (needsHeartbeat && typeof mgr.detectCurrentActiveAccount === 'function' && (nowMs - lastBeatAt) >= cooldownMs) {
    recordCallsHeartbeatByMgr.set(mgr, nowMs);
    let timer = null;
    try {
      const detected = await Promise.race([
        Promise.resolve().then(() => mgr.detectCurrentActiveAccount()),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
          if (timer && typeof timer.unref === 'function') timer.unref();
        })
      ]);
      if (detected && detected.switchInProgress) {
        switchInFlight = true;
        activeEmail = null;
        openSess = null;
      } else {
        const refreshedOv = mgr.getOverviewState({ bypassCache: true });
        const refreshedSwitch = Boolean(mgr.isSwitchInFlight?.() || refreshedOv?.switchInProgress);
        if (refreshedSwitch) {
          switchInFlight = true;
          activeEmail = null;
          openSess = null;
        } else if (refreshedOv) {
          ov = refreshedOv;
          if (refreshedOv.activeAccountEmail) {
            activeEmail = refreshedOv.activeAccountEmail;
          }
          if (Array.isArray(refreshedOv.accountSessions) && refreshedOv.accountSessions.length > 0) {
            sessions = refreshedOv.accountSessions;
          }
          openSess = findOpenSession(sessions, activeEmail);
        }
      }
    } catch { } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const safeNowMs = Number(nowFn());
  const sameActiveOpenSess = Boolean(
    !switchInFlight &&
    activeEmail &&
    openSess &&
    String(openSess.email || '').trim().toLowerCase() === String(activeEmail).trim().toLowerCase() &&
    openSess.endAtMs == null
  );
  const effectiveVerifiedAtMs = sameActiveOpenSess
    ? Math.max(Number(openSess.lastVerifiedAtMs || 0), safeNowMs)
    : (Number(openSess?.lastVerifiedAtMs || 0) || safeNowMs);

  return {
    accountSessions: sessions,
    ...(!switchInFlight && activeEmail ? {
      confirmedAccountEmail: activeEmail,
      liveConfirmedAccount: {
        email: activeEmail,
        verifiedAtMs: effectiveVerifiedAtMs,
        sessionStartMs: openSess?.startAtMs || safeNowMs
      }
    } : {})
  };
}

function createLiveRequestHandler({
  api,
  secret,
  getAllowedOrigins = null,
  onShutdown = null,
  startedAt = LIVE_HOST_STARTED_AT,
  _applyUpdateAsync = applyUpdateAsync,
  cdpPort = null,
  rootDir = DEFAULT_SOURCE_ROOT,
  _injectRuntimeI18n = null,
  _probeRuntimeI18n = null,
  isHostRestartSupported = null,
  requestHostRestart = null,
  getOpenWindowCount = null,
  getHostPid = null,
  resolveHostVersion = resolveLiveHostTargetVersion,
  getRendererRpcFetcher = null,
  getCdpSessionFetch = null,
  getCdpCsrfTokenResolver = null,
  hasCdpBridgeForOrigin = null,
  isRemoteCdpOrigin = null,
  onAttachCdpBridge = null,
  backendSource = 'live-host',
  nativeSidecarMode = false,
  getBridgeOrigin = null,
  getNativeBridgeState = null,
  onSetNativeMountMode = null,
  onConfigureLauncher = null,
  onRelaunchHost = null,
  _testProxyHealth = null,
  _hostGuardExec = null,
  _spawnExternal = null,
  cloudCodeProxy = null,
  readCacheTtlMs = 250,
  _collect = collect,
  _collectTurnState = collectTurnState,
  _getPluginSettings = getPluginSettings,
  _savePluginSettings = savePluginSettingsAsync || savePluginSettings,
  _configSyncStateDir = null,
  _configSyncTransport = null,
  _fetchGeminiResetStatus = null,
  _startCliUiServer = null
}) {
  const effectiveBackendSource = nativeSidecarMode ? 'native-sidecar' : String(backendSource || 'live-host');
  const cloudCodeRpcOptions = nativeSidecarMode ? { connectOptions: { useSidecarEnv: true } } : {};
  const cloudCodeAutoBindRpcOptions = { ...cloudCodeRpcOptions, yieldToHostFixedProxy: true };
  const readHotCache = createReadHotPathCache({
    defaultTtlMs: readCacheTtlMs,
    maxEntries: 64
  });
  const MUTATING_ROUTES = new Set([
    '/star-badge-verify',
    '/community-submit-issue',
    '/community-submit-pr',
    '/community-auth-start',
    '/community-auth-poll',
    '/community-auth-cancel',
    '/community-auth-disconnect',
    '/community-lounge-comment',
    '/community-upload-image',
    '/record-calls',
    '/record-task-quota',
    '/sync-daily-usage-compare',
    '/quota-autostart-action',
    '/context-unlock-apply',
    '/context-unlock-restore',
    '/enhance-apply',
    '/enhance-restore',
    '/restart-language-servers',
    '/rehydrate-apply',
    '/rehydrate-disable',
    '/rehydrate-restore',
    '/rehydrate-install-python',
    '/anti-silence-nudge-apply',
    '/anti-silence-nudge-disable',
    '/sync-work-steps-rule',
    '/autoguard-apply',
    '/autoguard-disable',
    '/autoguard-restore',
    '/toggle-module',
    '/apply-update',
    '/accounts-action',
    '/sync-pricing',
    '/host-guard-action',
    '/launcher-configure',
    '/launcher-relaunch',
    '/cloudcode-context-save',
    '/native-mount-mode',
    '/native-migration-restore-asar',
    '/session-batch-action',
    '/session-storage-reclaim',
    '/session-tags-action',
    '/session-bookmarks-action',
    '/sidebar-decorations-action',
    '/config-backup-import',
    '/config-backup-restore-snapshot',
    '/config-sync-save',
    '/config-sync-run'
  ]);
  const buildConfigSyncOptions = (reqObj = null) => {
    const opts = {};
    if (typeof _configSyncStateDir === 'string' && _configSyncStateDir.trim()) {
      opts.stateDir = _configSyncStateDir.trim();
    }
    if (typeof _configSyncTransport === 'function') {
      opts.transport = _configSyncTransport;
    }
    if (
      process.env.AG_METER_TEST_MODE === '1'
      && reqObj && typeof reqObj === 'object'
      && typeof reqObj.stateDir === 'string' && reqObj.stateDir.trim()
    ) {
      opts.stateDir = reqObj.stateDir.trim();
    }
    return opts;
  };
  const isTransientAutoInProgressSessionStatusPatch = (rawPatch) => {
    if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) return false;
    const rawRemove = rawPatch.remove !== undefined ? rawPatch.remove : rawPatch.delete;
    if (Array.isArray(rawRemove) && rawRemove.length > 0) return false;
    if (rawRemove && typeof rawRemove === 'object' && Object.keys(rawRemove).length > 0) return false;
    const rawRemoveTs = rawPatch.removeTimestamps || rawPatch.deleteTimestamps;
    if (rawRemoveTs && typeof rawRemoveTs === 'object' && Object.keys(rawRemoveTs).length > 0) return false;
    const upsert = rawPatch.upsert;
    if (!upsert || typeof upsert !== 'object' || Array.isArray(upsert)) return false;
    const vals = Object.values(upsert);
    if (vals.length === 0) return false;
    for (let i = 0; i < vals.length; i += 1) {
      const rec = vals[i];
      if (!rec || typeof rec !== 'object') return false;
      const src = typeof rec.source === 'string' ? rec.source.trim().toLowerCase() : '';
      const st = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
      if (!(src === 'auto' && st === 'in_progress')) return false;
    }
    return true;
  };
  const triggerAutoSyncQuietly = () => {
    try {
      const { notifyConfigChangedForAutoSync } = require('./meter-config-sync');
      notifyConfigChangedForAutoSync(buildConfigSyncOptions());
    } catch { }
  };
  const isMutatingRouteRequest = (routeUrl, reqObj) => {
    const cleanPath = stripRouteQueryAndHash(routeUrl);
    if (MUTATING_ROUTES.has(cleanPath)) return true;
    if (cleanPath === '/host-theme') {
      return String(reqObj?.action || 'get').trim().toLowerCase() === 'set';
    }
    if (cleanPath === '/host-install-path') {
      const act = String(reqObj?.action || 'get').trim().toLowerCase();
      return act === 'set' || act === 'clear';
    }
    if (cleanPath === '/api/custom-models' || cleanPath === '/custom-models') {
      return Boolean(reqObj?.save || reqObj?.saveQuickEffort);
    }
    return false;
  };
  const writeSerializedJsonBuffer = (res, entry) => {
    if (!res || res.writableEnded || res.destroyed) return;
    const buf = entry?.bodyBuffer;
    const statusCode = Number(entry?.statusCode) || 200;
    if (Buffer.isBuffer(buf)) {
      res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Content-Length': buf.length
      });
      res.end(buf);
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(entry ?? {}));
  };
  let activeApplyUpdateCount = 0;
  let deferredShutdownRequested = false;
  const boundCdpPort = parseExplicitPort(cdpPort);
  const resolveHostPid = () => {
    if (typeof getHostPid === 'function') {
      try {
        const pid = Number(getHostPid());
        if (Number.isInteger(pid) && pid > 0) return pid;
      } catch { }
    }
    return null;
  };
  const checkHostRestartSupported = () => {
    if (nativeSidecarMode && typeof onRelaunchHost === 'function') return true;
    if (typeof requestHostRestart !== 'function') return false;
    if (typeof isHostRestartSupported === 'function') {
      try { return Boolean(isHostRestartSupported()); } catch { return false; }
    }
    return true;
  };
  const buildEffectiveCapabilities = () => ({
    ...LIVE_CAPABILITIES,
    restartHost: checkHostRestartSupported(),
    nativePlugin: Boolean(nativeSidecarMode),
    asarInstall: !nativeSidecarMode
  });
  const resolveOpenWindowCount = () => {
    if (typeof getOpenWindowCount === 'function') {
      try {
        const n = Number(getOpenWindowCount());
        if (Number.isFinite(n) && n >= 1) return Math.floor(n);
      } catch { }
    }
    return 1;
  };
  const buildRuntimeI18nOpts = () => ({
    rootDir,
    stateDir: getStateDir(),
    ...(boundCdpPort ? { port: boundCdpPort, strictPort: true } : {})
  });
  let runtimeI18nProbeCache = null;
  const RUNTIME_I18N_PROBE_CACHE_TTL_MS = 30000;
  const getRuntimeI18nFns = () => {
    const liveI18n = (_injectRuntimeI18n && _probeRuntimeI18n) ? null : require('./live-i18n');
    return {
      injectFn: _injectRuntimeI18n || liveI18n.injectRuntimeI18nIntoTargets,
      probeFn: _probeRuntimeI18n || liveI18n.probeRuntimeI18nTargets
    };
  };
  const resolveAllowedSet = () => {
    const set = new Set();
    const addAllowed = (raw) => {
      if (!raw || typeof raw !== 'string') return;
      const trimmed = raw.trim();
      if (!trimmed) return;
      const norm = normalizeLoopbackOrigin(trimmed);
      set.add(norm || trimmed);
    };
    if (typeof getAllowedOrigins === 'function') {
      const list = getAllowedOrigins() || [];
      for (const o of list) addAllowed(o);
    }
    if (Array.isArray(api?.origins)) {
      for (const o of api.origins) addAllowed(o);
    }
    if (api?.origin) addAllowed(api.origin);
    return set;
  };

  const requestHandler = async (req, res) => {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const reqOrigin = normalizeLoopbackOrigin(rawOrigin) || rawOrigin;
    const allowedSet = resolveAllowedSet();
    let parsedReqUrl;
    try {
      parsedReqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    const routePath = stripRouteQueryAndHash(req.url);
    const isLoopbackAttachCtrl = Boolean(
      routePath === '/attach-cdp-bridge' &&
      req.method === 'POST' &&
      normalizeLoopbackOrigin(rawOrigin) &&
      timingSafeTokenEqual(req.headers['x-ag-context-token'], secret)
    );
    if (!isLoopbackAttachCtrl && (!reqOrigin || !hasAllowedLoopbackOrigin(allowedSet, reqOrigin))) { res.writeHead(403); res.end(); return; }
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-AG-Context-Token');
      res.writeHead(204); res.end(); return;
    }
    const isStarBadgeStatusGet = req.method === 'GET' && routePath === '/star-badge-status';
    const isCommunityStatusGet = req.method === 'GET' && routePath === '/community-submit-status';
    const isCommunityLoungeFeedGet = req.method === 'GET' && routePath === '/community-lounge-feed';
    const isConfigBackupSnapshotsGet = req.method === 'GET' && routePath === '/config-backup-snapshots';
    const isConfigSyncStatusGet = req.method === 'GET' && routePath === '/config-sync-status';
    const isGeminiResetStatusGet = req.method === 'GET' && routePath === '/gemini-reset-status';
    if ((!isStarBadgeStatusGet && !isCommunityStatusGet && !isCommunityLoungeFeedGet && !isConfigBackupSnapshotsGet && !isConfigSyncStatusGet && !isGeminiResetStatusGet && req.method !== 'POST') || !ALLOWED_ROUTES.includes(routePath) || !timingSafeTokenEqual(req.headers['x-ag-context-token'], secret)) { res.writeHead(403); res.end(); return; }
    if (isGeminiResetStatusGet) {
      try {
        const forceFlag = parsedReqUrl.searchParams.get('force') === '1' || parsedReqUrl.searchParams.get('force') === 'true';
        const fetcher = typeof _fetchGeminiResetStatus === 'function' ? _fetchGeminiResetStatus : fetchGeminiResetAnnouncementStatus;
        const result = await fetcher({ force: forceFlag });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, errorCode: 'INTERNAL_ERROR', message: err?.message || 'gemini_reset_status_failed', cached: null }));
      }
      return;
    }
    if (isConfigBackupSnapshotsGet) {
      try {
        const { listConfigSnapshots } = require('./meter-config-sync');
        const result = listConfigSnapshots(buildConfigSyncOptions());
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, snapshots: [], error: err?.message || 'config_backup_snapshots_failed' }));
      }
      return;
    }
    if (isConfigSyncStatusGet) {
      try {
        const { getSyncStatus } = require('./meter-config-sync');
        const result = getSyncStatus(buildConfigSyncOptions());
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'config_sync_status_failed' }));
      }
      return;
    }
    if (isCommunityLoungeFeedGet) {
      try {
        const { fetchCommunityLoungeFeed } = require('./meter-community-submit');
        const forceFlag = parsedReqUrl.searchParams.get('force') === '1' || parsedReqUrl.searchParams.get('force') === 'true';
        const fullReloadFlag = parsedReqUrl.searchParams.get('fullReload') === '1' || parsedReqUrl.searchParams.get('fullReload') === 'true';
        const modeParam = parsedReqUrl.searchParams.get('mode') || undefined;
        const stateParam = parsedReqUrl.searchParams.get('state') || undefined;
        const rawNumber = parsedReqUrl.searchParams.get('number');
        const rawPerPage = parsedReqUrl.searchParams.get('perPage');
        const rawLimit = parsedReqUrl.searchParams.get('limit');
        const result = await fetchCommunityLoungeFeed(
          {
            mode: modeParam,
            state: stateParam,
            ...(rawNumber !== null && rawNumber !== '' ? { number: Number(rawNumber) } : {}),
            ...(rawPerPage !== null && rawPerPage !== '' ? { perPage: Number(rawPerPage) } : {}),
            ...(rawLimit !== null && rawLimit !== '' ? { limit: Number(rawLimit) } : {}),
            force: forceFlag,
            ...(fullReloadFlag ? { fullReload: true } : {})
          },
          {
            readSavedToken: () => {
              try { return _getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
            }
          }
        );
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, issueNumber: 161, comments: [], error: err?.message || 'community_lounge_feed_failed' }));
      }
      return;
    }
    if (isCommunityStatusGet) {
      try {
        const { getCommunitySubmitCapability } = require('./meter-collector');
        const forceFlag = parsedReqUrl.searchParams.get('force') === '1' || parsedReqUrl.searchParams.get('force') === 'true';
        const result = await getCommunitySubmitCapability({ force: forceFlag });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, ghAvailable: false, ghAuthenticated: false, ghLogin: '', hasSavedToken: false, error: err?.message || 'community_status_failed' }));
      }
      return;
    }
    if (isStarBadgeStatusGet) {
      try {
        const { getStarBadgeStatusAsync } = require('./meter-collector');
        const forceFlag = parsedReqUrl.searchParams.get('force') === '1' || parsedReqUrl.searchParams.get('force') === 'true';
        const offlineFlag = parsedReqUrl.searchParams.get('offlineOnly') === '1' || parsedReqUrl.searchParams.get('offlineOnly') === 'true';
        const result = await getStarBadgeStatusAsync({ force: forceFlag, offlineOnly: offlineFlag });
        if (result && result.fromCache === false) readHotCache.invalidateAll();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, degraded: true, error: err?.message || 'star_badge_status_failed' }));
      }
      return;
    }
    let body = '';
    let bodyLength = 0;
    let exceeded = false;
    let aborted = false;
    req.on('aborted', () => {
      aborted = true;
      body = '';
    });
    req.on('error', () => {
      aborted = true;
      body = '';
    });
    const routeMaxBytes = routePath === '/community-upload-image'
      ? COMMUNITY_IMAGE_UPLOAD_MAX_BODY_BYTES
      : MAX_BODY_BYTES;
    req.on('data', chunk => {
      if (aborted || exceeded) return;
      bodyLength += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), 'utf8');
      if (bodyLength > routeMaxBytes) {
        exceeded = true;
        body = '';
        res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
        res.end(JSON.stringify({
          ok: false,
          error: routePath === '/community-upload-image' ? '请求体积超出限制（最大 14MB）' : '请求体积超出限制（最大 1MB）'
        }));
        try { req.resume?.(); } catch { }
        return;
      }
      body += chunk;
    });
    req.on('end', async () => {
      if (exceeded || aborted) return;
      let isMutating = false;
      try {
        const request = JSON.parse(body || '{}');
        isMutating = isMutatingRouteRequest(req.url, request);
        if (isMutating) {
          readHotCache.invalidateAll();
        }
        if (routePath === '/quota-autostart-action') {
          const origin = reqOrigin === getBridgeOrigin?.() ? null : reqOrigin;
          const out = await require('./meter-collector').quotaAutoStartAction(request, { origin });
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/record-task-quota') {
          const { mergeRendererTaskQuotaObservation } = require('./meter-collector');
          const out = (body || '').length > 64 * 1024
            ? { ok: false, error: 'payload_too_large' }
            : mergeRendererTaskQuotaObservation(request && typeof request === 'object' ? request : {});
          res.writeHead(out.ok === false ? 400 : 200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/sync-daily-usage-compare') {
          const { syncDailyUsageCompareState } = require('./meter-collector');
          const out = (body || '').length > 512 * 1024
            ? { ok: false, error: 'payload_too_large' }
            : syncDailyUsageCompareState(request && typeof request === 'object' ? request : {});
          res.writeHead(out.ok === false ? 400 : 200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/record-calls') {
          const calls = Array.isArray(request.calls) ? request.calls : [];
          if (calls.length > MAX_RECORD_CALLS) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: `单次入账记录数超出上限（最多 ${MAX_RECORD_CALLS} 条）` }));
            return;
          }
          let recOpts = {};
          try {
            const { getSharedAccountsManager } = require('./meter-accounts');
            const mgr = getSharedAccountsManager({ origin: reqOrigin, executionMode: effectiveBackendSource, getHostProcessPid: resolveHostPid, preserveAuthHooks: true });
            recOpts = await resolveRecordCallsAttributionOptions(mgr);
          } catch { }
          const resCall = await recordModelCallsAsync(calls, recOpts);
          if (resCall && typeof resCall === 'object' && resCall.ok === false) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: false,
              changed: false,
              error: resCall.error || '入账落盘失败',
              ...(resCall.phase ? { phase: resCall.phase } : {}),
              ...(resCall.code ? { code: resCall.code } : {})
            }));
            return;
          }
          const changed = (resCall && typeof resCall === 'object') ? !!resCall.changed : !!resCall;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, changed }));
          return;
        }
        if (routePath === '/connector-names') {
          const result = await require('./meter-storage').getConnectorNames();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/personal-instructions') {
          const result = require('./meter-storage').personalInstructions(request);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/get-settings') {
          const safeRequest = typeof stripClientSettingsPathOverrides === 'function'
            ? stripClientSettingsPathOverrides(request)
            : (request && typeof request === 'object' ? request : {});
          const settingsKey = `/get-settings:${JSON.stringify(safeRequest)}`;
          const serialized = await readHotCache.getOrLoad(
            settingsKey,
            () => {
              const rawResult = _getPluginSettings(safeRequest);
              const result = (rawResult && typeof rawResult === 'object' && !Array.isArray(rawResult))
                ? { ...rawResult }
                : rawResult;
              try {
                const { readHostThemeConfig } = require('./local-api');
                const themeCfg = readHostThemeConfig();
                if (themeCfg && themeCfg.ok && result && typeof result === 'object') {
                  result.hostThemeConfig = themeCfg;
                }
              } catch { }
              return {
                statusCode: 200,
                bodyBuffer: Buffer.from(JSON.stringify(result), 'utf8')
              };
            },
            { bypassCache: request?.force === true }
          );
          writeSerializedJsonBuffer(res, serialized);
          return;
        }
        if (routePath === '/save-settings') {
          const safeRequest = typeof stripClientSettingsPathOverrides === 'function'
            ? stripClientSettingsPathOverrides(request)
            : (request || {});
          const result = await _savePluginSettings(safeRequest);
          const didWrite = Boolean(result && result.ok !== false && result.skipped !== true);
          if (didWrite) {
            if (result.sessionStatusOnly === true) {
              readHotCache.invalidate('/get-settings');
            } else {
              readHotCache.invalidateAll();
            }
            const isTransientOnly = Boolean(
              result.sessionStatusOnly === true
              && (
                result.syncRelevant === false
                || (result.syncRelevant === undefined && isTransientAutoInProgressSessionStatusPatch(safeRequest?.sessionStatusPatch))
              )
            );
            if (!isTransientOnly) {
              triggerAutoSyncQuietly();
            }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/star-badge-status') {
          const { getStarBadgeStatusAsync } = require('./meter-collector');
          const result = await getStarBadgeStatusAsync({
            force: Boolean(request?.force === true),
            offlineOnly: Boolean(request?.offlineOnly === true)
          });
          if (result && result.fromCache === false) readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/star-badge-verify') {
          const { verifyStarBadgeAsync } = require('./meter-collector');
          const result = await verifyStarBadgeAsync({
            username: typeof request?.username === 'string' ? request.username : '',
            oneClick: Boolean(request?.oneClick === true),
            activateTheme: Boolean(request?.activateTheme === true)
          });
          readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-submit-status') {
          const { getCommunitySubmitCapability } = require('./meter-collector');
          const result = await getCommunitySubmitCapability({
            force: Boolean(request?.force === true)
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-submit-issue') {
          const { submitCommunityIssue } = require('./meter-collector');
          const allowTestOverride = Boolean(process.env.NODE_TEST_CONTEXT || process.env.AG_METER_TEST_MODE === '1');
          const result = await submitCommunityIssue({
            title: typeof request?.title === 'string' ? request.title : '',
            category: typeof request?.category === 'string' ? request.category : 'feedback',
            body: typeof request?.body === 'string' ? request.body : '',
            ...(typeof request?.includeEnv === 'boolean' ? { includeEnv: request.includeEnv } : {}),
            ...(request?.minimalTitleOnly === true ? { minimalTitleOnly: true } : {}),
            ...(typeof request?.allowEmptyBody === 'boolean' ? { allowEmptyBody: request.allowEmptyBody } : {}),
            ...(request?.requireBody === true ? { requireBody: true } : {}),
            runtimeMeta: (request?.runtimeMeta && typeof request.runtimeMeta === 'object') ? request.runtimeMeta : {},
            githubToken: typeof request?.githubToken === 'string' ? request.githubToken : '',
            saveToken: request?.saveToken === true,
            clearSavedToken: request?.clearSavedToken === true,
            ...(allowTestOverride && typeof request?.apiBaseUrl === 'string' && request.apiBaseUrl.trim()
              ? { apiBaseUrl: request.apiBaseUrl.trim() }
              : {})
          });
          if (request?.saveToken === true || request?.clearSavedToken === true) readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-submit-pr') {
          const { submitCommunityPr } = require('./meter-collector');
          const result = await submitCommunityPr({
            title: typeof request?.title === 'string' ? request.title : '',
            head: typeof request?.head === 'string' ? request.head : '',
            base: typeof request?.base === 'string' ? request.base : 'main',
            body: typeof request?.body === 'string' ? request.body : '',
            checklistConfirmed: request?.checklistConfirmed !== false && request?.appendChecklist !== false,
            runtimeMeta: (request?.runtimeMeta && typeof request.runtimeMeta === 'object') ? request.runtimeMeta : {},
            githubToken: typeof request?.githubToken === 'string' ? request.githubToken : '',
            saveToken: request?.saveToken === true,
            clearSavedToken: request?.clearSavedToken === true
          });
          if (request?.saveToken === true || request?.clearSavedToken === true) readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-auth-start') {
          const { startGithubBrowserAuth } = require('./meter-collector');
          const result = await startGithubBrowserAuth({
            force: request?.force === true,
            preferEngine: typeof request?.preferEngine === 'string' ? request.preferEngine : 'auto',
            autoOpenBrowser: !isExternalOpenBlockedInTestMode({ env: process.env, spawn: _spawnExternal }) && request?.autoOpenBrowser === true
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-auth-poll') {
          const { pollGithubBrowserAuth } = require('./meter-collector');
          const result = await pollGithubBrowserAuth({
            sessionId: typeof request?.sessionId === 'string' ? request.sessionId : ''
          });
          if (result && result.status === 'authorized') readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-auth-cancel') {
          const { cancelGithubBrowserAuth } = require('./meter-collector');
          const result = cancelGithubBrowserAuth({
            sessionId: typeof request?.sessionId === 'string' ? request.sessionId : ''
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-auth-disconnect') {
          const { disconnectGithubBrowserAuth } = require('./meter-collector');
          const result = disconnectGithubBrowserAuth({
            clearPat: request?.clearPat !== false
          });
          readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-lounge-feed') {
          const { fetchCommunityLoungeFeed } = require('./meter-community-submit');
          const allowTestOverride = Boolean(process.env.NODE_TEST_CONTEXT || process.env.AG_METER_TEST_MODE === '1');
          const result = await fetchCommunityLoungeFeed(
            {
              mode: typeof request?.mode === 'string' ? request.mode : undefined,
              state: typeof request?.state === 'string' ? request.state : undefined,
              number: request?.number,
              force: request?.force === true,
              fullReload: request?.fullReload === true,
              limit: request?.limit,
              perPage: request?.perPage
            },
            {
              ...(allowTestOverride && typeof request?.apiBaseUrl === 'string' && request.apiBaseUrl.trim()
                ? { apiBaseUrl: request.apiBaseUrl.trim() }
                : {}),
              ...(allowTestOverride && typeof request?.stateDir === 'string' && request.stateDir.trim()
                ? { stateDir: request.stateDir.trim() }
                : {}),
              readSavedToken: () => {
                try { return _getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
              }
            }
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-lounge-comment') {
          const { submitCommunityLoungeComment } = require('./meter-community-submit');
          const allowTestOverride = Boolean(process.env.NODE_TEST_CONTEXT || process.env.AG_METER_TEST_MODE === '1');
          const result = await submitCommunityLoungeComment(
            {
              ...(typeof request?.action === 'string' && request.action.trim() ? { action: request.action.trim() } : {}),
              ...(typeof request?.targetType === 'string' && request.targetType.trim() ? { targetType: request.targetType.trim() } : {}),
              ...(request?.commentId !== undefined ? { commentId: request.commentId } : {}),
              ...(typeof request?.content === 'string' ? { content: request.content } : {}),
              number: request?.number,
              body: typeof request?.body === 'string' ? request.body : '',
              githubToken: typeof request?.githubToken === 'string' ? request.githubToken : ''
            },
            {
              ...(allowTestOverride && typeof request?.apiBaseUrl === 'string' && request.apiBaseUrl.trim()
                ? { apiBaseUrl: request.apiBaseUrl.trim() }
                : {}),
              readSavedToken: () => {
                try { return _getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
              }
            }
          );
          readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/community-upload-image') {
          const { uploadCommunityImage } = require('./meter-community-submit');
          const allowTestOverride = Boolean(process.env.NODE_TEST_CONTEXT || process.env.AG_METER_TEST_MODE === '1');
          const result = await uploadCommunityImage(
            {
              ...(typeof request?.dataBase64 === 'string' ? { dataBase64: request.dataBase64 } : {}),
              ...(typeof request?.dataUrl === 'string' ? { dataUrl: request.dataUrl } : {}),
              ...(typeof request?.fileName === 'string' ? { fileName: request.fileName } : {}),
              ...(typeof request?.altText === 'string' ? { altText: request.altText } : {}),
              ...(typeof request?.githubToken === 'string' ? { githubToken: request.githubToken } : {}),
              ...(allowTestOverride && typeof request?.assetsRepoName === 'string' && request.assetsRepoName.trim()
                ? { assetsRepoName: request.assetsRepoName.trim() }
                : {})
            },
            {
              ...(allowTestOverride && typeof request?.apiBaseUrl === 'string' && request.apiBaseUrl.trim()
                ? { apiBaseUrl: request.apiBaseUrl.trim() }
                : {}),
              ...(allowTestOverride && typeof request?.stateDir === 'string' && request.stateDir.trim()
                ? { stateDir: request.stateDir.trim() }
                : {}),
              ...(allowTestOverride && request?.skipGhAuthLookup === true
                ? { skipGhAuthLookup: true }
                : {}),
              readSavedToken: () => {
                try { return _getPluginSettings()?.uiPreferences?.communityGithubPat || ''; } catch { return ''; }
              }
            }
          );
          readHotCache.invalidateAll();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/launch-cli') {
          const result = await launchCliSession(request);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/context-unlock-status') {
          const result = await getContextUnlockStatus(undefined, request || {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: result }));
          return;
        }
        if (routePath === '/context-unlock-apply') {
          const opts = { ...(request || {}) };
          if (opts.syncConfigFiles === undefined && !opts.backupDir) opts.syncConfigFiles = true;
          const result = await applyContextUnlockAsync(opts);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/context-unlock-restore') {
          const opts = { ...(request || {}) };
          if (opts.syncConfigFiles === undefined && !opts.backupDir) opts.syncConfigFiles = true;
          const result = await restoreContextUnlockAsync(opts);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/enhance-status') {
          const { getEnhanceStatusAsync } = require('./meter-enhance');
          const result = await getEnhanceStatusAsync(request || {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: result }));
          return;
        }
        if (routePath === '/enhance-apply') {
          const { applyEnhancePatchAsync } = require('./meter-enhance');
          const result = await applyEnhancePatchAsync(request || {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/enhance-restore') {
          const { restoreAllEnhanceAsync } = require('./meter-enhance');
          const result = await restoreAllEnhanceAsync(request || {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/restart-language-servers') {
          const { restartLanguageServersAsync } = require('./meter-enhance');
          const result = await restartLanguageServersAsync({ includeCli: request?.includeCli === true });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/rehydrate-status') {
          const { getRehydrateStatusAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await getRehydrateStatusAsync(sanitizeRehydrateRendererOptions(request, 'status'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: result }));
          return;
        }
        if (routePath === '/rehydrate-apply') {
          const { applyRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await applyRehydrateAsync(sanitizeRehydrateRendererOptions(request, 'apply'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/rehydrate-disable') {
          const { disableRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await disableRehydrateAsync(sanitizeRehydrateRendererOptions(request, 'disable'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/rehydrate-restore') {
          const { restoreRehydrateAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await restoreRehydrateAsync(sanitizeRehydrateRendererOptions(request, 'restore'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/rehydrate-install-python') {
          const { installPythonRuntimeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await installPythonRuntimeAsync(sanitizeRehydrateRendererOptions(request, 'install-python'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/anti-silence-nudge-status') {
          const { getAntiSilenceNudgeStatusAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await getAntiSilenceNudgeStatusAsync(sanitizeRehydrateRendererOptions(request, 'status'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: result }));
          return;
        }
        if (routePath === '/anti-silence-nudge-apply') {
          const { applyAntiSilenceNudgeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await applyAntiSilenceNudgeAsync(sanitizeRehydrateRendererOptions(request, 'apply'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/anti-silence-nudge-disable') {
          const { disableAntiSilenceNudgeAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await disableAntiSilenceNudgeAsync(sanitizeRehydrateRendererOptions(request, 'disable'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/translate-work-steps') {
          const { translateWorkStepsBatchAsync } = require('./meter-step-translator');
          const safePayload = {
            texts: Array.isArray(request?.texts) ? request.texts.slice(0, 24) : [],
            targetLang: typeof request?.targetLang === 'string' ? request.targetLang : 'zh-CN'
          };
          const result = await translateWorkStepsBatchAsync(safePayload);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/sync-work-steps-rule') {
          const { syncWorkStepsGeminiRuleAsync, sanitizeRehydrateRendererOptions } = require('./meter-rehydrate');
          const result = await syncWorkStepsGeminiRuleAsync(sanitizeRehydrateRendererOptions(request, 'work-steps'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/visual-explain-config') {
          const { handleVisualExplainConfig } = require('./meter-rehydrate');
          const result = await handleVisualExplainConfig(request);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/visual-explain-env') {
          const { handleVisualExplainEnv } = require('./meter-rehydrate');
          const result = await handleVisualExplainEnv(request);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/autoguard-status') {
          const { getAutoGuardStatusAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
          const result = await getAutoGuardStatusAsync(sanitizeAutoGuardRendererOptions(request, 'status'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: result }));
          return;
        }
        if (routePath === '/autoguard-apply') {
          const { applyAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
          const result = await applyAutoGuardAsync(sanitizeAutoGuardRendererOptions(request, 'apply'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/autoguard-disable') {
          const { disableAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
          const result = await disableAutoGuardAsync(sanitizeAutoGuardRendererOptions(request, 'disable'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/autoguard-restore') {
          const { restoreAutoGuardAsync, sanitizeAutoGuardRendererOptions } = require('./meter-autoguard');
          const result = await restoreAutoGuardAsync(sanitizeAutoGuardRendererOptions(request, 'restore'));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/test-proxy') {
          const { testProxyHealth } = require('./modules-config');
          const report = await testProxyHealth(request?.proxyUrl);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, data: report }));
          return;
        }
        if (routePath === '/modules-status') {
          const { loadModulesConfig, inspectDiskModules, readLaunchProxyStatus } = require('./modules-config');
          const cfg = loadModulesConfig();
          const diskRaw = inspectDiskModules(request?.asarPath || null);
          const disk = {
            ...diskRaw,
            nativeSidecarMode: Boolean(nativeSidecarMode),
            proxyLiveLaunchReady: Boolean(nativeSidecarMode || process.platform === 'darwin')
          };
          const runtime = buildLiveRuntimeModulesMeta(cfg, request?.asarPath || null, disk);
          const launchProxyStatus = readLaunchProxyStatus({ modulesConfig: cfg });
          if (!disk.chineseReady && hasBundledRuntimeI18nAssets(rootDir)) {
            const diskZhActive = Boolean(cfg.modules?.chinese?.enabled && String(cfg.modules?.chinese?.language || '').toLowerCase() !== 'en');
            let runtimeChineseActive = false;
            try {
              const nowMs = Date.now();
              if (!request?.forceProbe && runtimeI18nProbeCache && (nowMs - runtimeI18nProbeCache.at) < RUNTIME_I18N_PROBE_CACHE_TTL_MS) {
                runtimeChineseActive = runtimeI18nProbeCache.active;
              } else {
                const { probeFn } = getRuntimeI18nFns();
                const probeRes = await probeFn(buildRuntimeI18nOpts());
                runtimeChineseActive = Boolean(probeRes && probeRes.chineseActiveTargets > 0);
                runtimeI18nProbeCache = { at: Date.now(), active: runtimeChineseActive };
              }
            } catch { }
            runtime.chineseActive = runtimeChineseActive;
            runtime.chineseMode = 'cdp-runtime';
            runtime.chineseRuntimeAvailable = true;
            runtime.chineseNeedsRestart = diskZhActive !== runtimeChineseActive;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            data: cfg,
            disk,
            runtime,
            launchProxyStatus,
            configCorrupted: Boolean(cfg.__configCorrupted),
            configError: cfg.__configError || null,
            corruptedConfigPath: cfg.__corruptedConfigPath || null
          }));
          return;
        }
        if (routePath === '/toggle-module') {
          runtimeI18nProbeCache = null;
          const { loadModulesConfig, saveModulesConfig, inspectDiskModules, normalizeBrandTitle, normalizeClientLanguage, testProxyHealth } = require('./modules-config');
          const cfg = loadModulesConfig();
          const mod = request?.name;
          if (!cfg.modules[mod]) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: `未知模块: ${mod}` }));
            return;
          }
          const extra = request?.opts || {};
          const targetEnable = Boolean(request?.enable);
          const diskRaw = inspectDiskModules(extra.asarPath || null);
          const proxyLiveLaunchSupported = Boolean(nativeSidecarMode || process.platform === 'darwin');
          const disk = {
            ...diskRaw,
            nativeSidecarMode: Boolean(nativeSidecarMode),
            proxyLiveLaunchReady: proxyLiveLaunchSupported
          };
          const hasDiskCapability = mod === 'chinese'
            ? Boolean(disk.chineseReady)
            : (mod === 'proxy' ? Boolean(disk.proxyReady || proxyLiveLaunchSupported) : Boolean(disk.meterReady));

          if (mod === 'chinese' && !hasDiskCapability && hasBundledRuntimeI18nAssets(rootDir)) {
            const nextLang = normalizeClientLanguage(extra.language, targetEnable);
            const nextEnabled = nextLang === 'zh-CN';
            const nextBrand = extra.brandTitle !== undefined
              ? normalizeBrandTitle(extra.brandTitle)
              : normalizeBrandTitle(cfg.modules.chinese?.brandTitle);
            cfg.modules.chinese.language = nextLang;
            cfg.modules.chinese.enabled = nextEnabled;
            cfg.modules.chinese.brandTitle = nextBrand;
            cfg.modules.chinese.lastUpdated = new Date().toISOString();
            saveModulesConfig(cfg);

            const { injectFn, probeFn } = getRuntimeI18nFns();
            const runtime = buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk);
            runtime.chineseMode = 'cdp-runtime';
            runtime.chineseRuntimeAvailable = true;

            if (nextEnabled || nextBrand !== 'english') {
              let injectRes = null;
              try {
                injectRes = await injectFn({
                  ...buildRuntimeI18nOpts(),
                  chineseConfig: { enabled: nextEnabled, language: nextLang, brandTitle: nextBrand, shouldInject: true },
                  force: true
                });
              } catch (err) {
                injectRes = { ok: false, error: err?.message || String(err) };
              }
              const activeNow = Boolean(injectRes?.ok && nextEnabled);
              runtime.chineseActive = activeNow;
              runtime.chineseNeedsRestart = injectRes?.ok ? false : Boolean(nextEnabled);
              const msg = injectRes?.ok
                ? (nextEnabled ? '已通过免改盘 CDP 实时启用简体中文界面，无需重启' : '已实时更新免改盘品牌标题配置，无需重启')
                : (injectRes?.reloadRequired
                  ? '配置已保存，当前窗口存在旧版或外部汉化运行时，请按 Cmd/Ctrl+R 刷新后生效'
                  : '配置已保存（免改盘模式），未能通过 CDP 即时注入当前窗口，请等待 watch 自动挂载或刷新窗口生效');
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                ok: true,
                status: 'config_toggled',
                mode: 'cdp-runtime',
                data: cfg,
                disk,
                runtime,
                restartRequired: Boolean(runtime.chineseNeedsRestart),
                runtimeI18n: injectRes,
                message: msg
              }));
              return;
            }

            let wasActive = false;
            try {
              const probeRes = await probeFn(buildRuntimeI18nOpts());
              wasActive = Boolean(probeRes && probeRes.chineseActiveTargets > 0);
            } catch { }
            runtime.chineseActive = wasActive;
            runtime.chineseNeedsRestart = wasActive;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: true,
              status: 'config_toggled',
              mode: 'cdp-runtime',
              data: cfg,
              disk,
              runtime,
              restartRequired: wasActive,
              message: wasActive
                ? '已关闭免改盘简体中文配置，请按 Cmd/Ctrl+R 刷新或重启窗口恢复官方英文界面'
                : '已保持官方英文界面，无需重启'
            }));
            return;
          }

          if (targetEnable && !hasDiskCapability) {
            const modLabel = mod === 'chinese' ? '汉化' : (mod === 'proxy' ? '免 TUN 代理' : '核心监控');
            const subCmd = mod === 'proxy' ? 'proxy:enable' : (mod === 'chinese' ? 'chinese:enable' : 'install');
            const cmdHint = process.platform === 'win32'
              ? `在插件目录打开终端运行 install.bat 或 node cli.js ${subCmd}`
              : `在插件目录打开终端运行 node cli.js ${subCmd}`;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: false,
              status: 'install_failed',
              data: cfg,
              disk,
              runtime: buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk),
              error: `当前客户端磁盘 ASAR 未注入${modLabel}组件（或组件不完整）。请先完全退出 Antigravity（包含系统托盘），再${cmdHint} 完成持久化注入。`,
              restartRequired: false
            }));
            return;
          }

          resolveLiveBootChineseSnapshot(extra.asarPath || null);
          const prevChineseEnabled = Boolean(cfg.modules.chinese?.enabled);
          const prevChineseLang = cfg.modules.chinese?.language || (prevChineseEnabled ? 'zh-CN' : 'en');
          let proxyProbe = null;
          const redactResponseCfg = (rawCfg) => {
            if (!rawCfg || typeof rawCfg !== 'object') return rawCfg;
            const p = rawCfg.modules?.proxy;
            if (!p || !p.proxyUrl) return rawCfg;
            return {
              ...rawCfg,
              modules: {
                ...rawCfg.modules,
                proxy: {
                  ...p,
                  proxyUrl: redactProxyUrl(p.proxyUrl) || p.proxyUrl
                }
              }
            };
          };
          if (mod === 'chinese') {
            const nextLang = normalizeClientLanguage(extra.language, targetEnable);
            cfg.modules.chinese.language = nextLang;
            cfg.modules.chinese.enabled = nextLang === 'zh-CN';
            if (extra.brandTitle !== undefined) cfg.modules.chinese.brandTitle = normalizeBrandTitle(extra.brandTitle);
            cfg.modules.chinese.lastUpdated = new Date().toISOString();
          } else if (mod === 'proxy') {
            if (targetEnable) {
              const candidateUrl = extra.proxyUrl !== undefined ? extra.proxyUrl : cfg.modules.proxy.proxyUrl;
              if (!candidateUrl || !String(candidateUrl).trim()) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  ok: false,
                  status: 'invalid_config',
                  errorCode: 'proxy_url_empty',
                  messageCode: 'proxy_url_empty',
                  messageParams: {},
                  error: '开启免 TUN 前请填写有效的本地代理地址',
                  data: redactResponseCfg(cfg),
                  disk,
                  runtime: buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk),
                  restartRequired: false
                }));
                return;
              }
              const check = parseAndValidateProxyUrl(candidateUrl);
              if (!check.ok) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  ok: false,
                  status: 'invalid_config',
                  errorCode: check.errorCode || 'proxy_url_invalid_format',
                  messageCode: check.errorCode || 'proxy_url_invalid_format',
                  messageParams: {},
                  error: check.error,
                  data: redactResponseCfg(cfg),
                  disk,
                  runtime: buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk),
                  restartRequired: false
                }));
                return;
              }
              const safeValidatedUrl = redactProxyUrl(check.value) || `${check.protocol}//${check.hostname}:${check.port}`;
              let probe = null;
              try {
                const probeFn = typeof _testProxyHealth === 'function' ? _testProxyHealth : testProxyHealth;
                probe = await probeFn(check.value, { timeout: 3000, connectOnly: true });
              } catch (probeErr) {
                probe = { configValid: true, proxyReachable: false, errorCode: 'proxy_probe_error', error: `代理连接检测异常: ${probeErr?.message || String(probeErr)}` };
              }
              proxyProbe = probe;
              if (!probe || !probe.configValid || !probe.proxyReachable || probe.authFailed) {
                const failCode = probe?.errorCode || (probe?.authFailed ? 'proxy_auth_failed' : 'proxy_port_unreachable');
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  ok: false,
                  status: probe?.authFailed ? 'proxy_auth_failed' : 'proxy_unreachable',
                  errorCode: failCode,
                  messageCode: failCode,
                  messageParams: {
                    endpoint: probe?.endpoint || `${check.hostname}:${check.port}`,
                    url: safeValidatedUrl,
                    suggestedProxyUrl: probe?.suggestedProxyUrl || null,
                    detectedSystemProxy: probe?.detectedSystemProxy || null,
                    httpStatus: probe?.httpStatus || null
                  },
                  error: probe?.error || `代理地址 (${safeValidatedUrl}) 连接失败，已保留原设置`,
                  suggestedProxyUrl: probe?.suggestedProxyUrl || null,
                  detectedSystemProxy: probe?.detectedSystemProxy || null,
                  protocolMismatch: probe?.protocolMismatch || null,
                  httpStatus: probe?.httpStatus || null,
                  probe,
                  data: redactResponseCfg(cfg),
                  disk,
                  runtime: buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk),
                  restartRequired: false
                }));
                return;
              }
              cfg.modules.proxy.proxyUrl = check.value;
            } else if (extra.proxyUrl !== undefined && String(extra.proxyUrl).trim()) {
              const check = parseAndValidateProxyUrl(extra.proxyUrl);
              if (check.ok) cfg.modules.proxy.proxyUrl = check.value;
            }
            cfg.modules.proxy.enabled = targetEnable;
            if (typeof extra.bypassList === 'string') {
              cfg.modules.proxy.bypassList = extra.bypassList.trim();
            }
            cfg.modules.proxy.lastUpdated = new Date().toISOString();
          } else {
            cfg.modules[mod].enabled = targetEnable;
          }
          saveModulesConfig(cfg);
          let launcherSyncOut = null;
          if (mod === 'proxy') {
            if (!targetEnable) {
              try {
                const { stripManagedProxyEnv } = require('./launcher-config');
                stripManagedProxyEnv(process.env, { inPlace: true });
              } catch { }
            }
            if (nativeSidecarMode || !targetEnable) {
              try {
                const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require('./launcher-config');
                const proxySpec = resolveEffectiveProxyLaunchSpec({ modulesConfig: cfg });
                launcherSyncOut = typeof onConfigureLauncher === 'function'
                  ? await onConfigureLauncher({ cdpMode: 'preserve', proxySpec })
                  : configureDesktopLaunchEntries({ cdpMode: 'preserve', proxySpec });
              } catch (syncErr) {
                launcherSyncOut = { ok: false, error: syncErr?.message || String(syncErr) };
              }
            }
          }
          const runtime = buildLiveRuntimeModulesMeta(cfg, extra.asarPath || null, disk);
          const langChanged = mod === 'chinese' && (
            Boolean(cfg.modules.chinese.enabled) !== prevChineseEnabled ||
            cfg.modules.chinese.language !== prevChineseLang
          );
          const brandOnlyUpdate = mod === 'chinese' && extra.brandTitle !== undefined && !langChanged;
          const restartRequired = mod === 'proxy'
            ? Boolean(runtime.proxyNeedsRestart)
            : (brandOnlyUpdate ? false : Boolean(runtime.chineseNeedsRestart));
          let liveToggleMessage = '';
          let messageCode = null;
          const safeProxyUrlForMsg = redactProxyUrl(cfg.modules.proxy.proxyUrl) || '';
          const messageParams = mod === 'proxy'
            ? {
                url: safeProxyUrlForMsg,
                endpoint: proxyProbe?.endpoint || null,
                httpStatus: proxyProbe?.httpStatus || null,
                error: launcherSyncOut && launcherSyncOut.ok === false ? (launcherSyncOut.error || null) : null
              }
            : {};
          if (mod === 'proxy' && cfg.modules.proxy.enabled) {
            if (nativeSidecarMode && launcherSyncOut && launcherSyncOut.ok === false) {
              messageCode = 'proxy_saved_launcher_sync_failed';
              liveToggleMessage = `代理连接测试通过并已保存，但启动器同步失败: ${launcherSyncOut.error || '未知错误'}`;
            } else if (proxyProbe?.upstreamSlow) {
              messageCode = restartRequired ? 'proxy_enabled_upstream_slow_restart' : 'proxy_enabled_upstream_slow_active';
              liveToggleMessage = restartRequired
                ? '代理端口可连接，但上游节点响应较慢，已保存设置，重启 Antigravity 后生效'
                : '代理端口可连接，但上游节点响应较慢，已保存并同步当前状态';
            } else if (proxyProbe?.upstreamError) {
              messageCode = restartRequired ? 'proxy_enabled_upstream_unreachable_restart' : 'proxy_enabled_upstream_unreachable_active';
              liveToggleMessage = restartRequired
                ? `代理端口可连接，但外网或上游暂时不通${proxyProbe.httpStatus ? ` (HTTP ${proxyProbe.httpStatus})` : ''}，已保存设置，重启 Antigravity 后生效`
                : `代理端口可连接，但外网或上游暂时不通${proxyProbe.httpStatus ? ` (HTTP ${proxyProbe.httpStatus})` : ''}，已保存并同步当前状态`;
            } else if (nativeSidecarMode) {
              messageCode = 'proxy_enabled_launcher_updated_restart';
              liveToggleMessage = '代理连接测试通过并已更新启动配置，重启 Antigravity 后生效';
            } else if (process.platform === 'darwin' && !disk.proxyReady) {
              messageCode = 'proxy_enabled_macos_notun_restart';
              liveToggleMessage = '代理连接测试通过并已保存；macOS 模式请完全退出（Cmd+Q）后，通过「Antigravity (No-TUN).app」或 node cli.js live --no-tun 启动以生效';
            } else {
              messageCode = restartRequired ? 'proxy_enabled_restart' : 'proxy_synced_active';
              liveToggleMessage = restartRequired
                ? '代理连接测试通过并已保存，重启 Antigravity 后生效'
                : '已同步回当前运行状态，无需重启';
            }
          } else if (mod === 'proxy' && !cfg.modules.proxy.enabled) {
            if (launcherSyncOut && launcherSyncOut.ok === false) {
              messageCode = 'proxy_disabled_launcher_restore_failed';
              liveToggleMessage = `代理已关闭，但启动器还原失败: ${launcherSyncOut.error || '未知错误'}`;
            } else {
              messageCode = restartRequired ? 'proxy_disabled_restart' : 'proxy_disabled_active';
              liveToggleMessage = restartRequired
                ? '已关闭代理并清除插件写入的启动参数与环境变量，重启 Antigravity 后恢复直连'
                : '已关闭代理并清除插件写入的启动参数与环境变量，已恢复直连';
            }
          }
          const proxyWarningCodes = [];
          if (mod === 'proxy' && cfg.modules.proxy.enabled && proxyProbe) {
            if (Array.isArray(proxyProbe.warningCodes)) {
              for (const wc of proxyProbe.warningCodes) {
                if (wc && !proxyWarningCodes.includes(wc)) proxyWarningCodes.push(wc);
              }
            }
            if (proxyProbe.warningCode && !proxyWarningCodes.includes(proxyProbe.warningCode)) {
              proxyWarningCodes.push(proxyProbe.warningCode);
            }
            if (proxyWarningCodes.includes('proxy_auth_chromium_unsupported')) {
              const authLimitMsg = '客户端主窗口不支持带用户名和密码的代理地址，界面请求不会走这个代理。建议在代理软件里使用不需要密码的本地端口。';
              if (liveToggleMessage && !liveToggleMessage.includes(authLimitMsg)) {
                liveToggleMessage = `${liveToggleMessage} ${authLimitMsg}`;
              } else if (!liveToggleMessage) {
                liveToggleMessage = authLimitMsg;
              }
            }
          }
          const safeLauncherSync = launcherSyncOut && typeof launcherSyncOut === 'object'
            ? {
                ...launcherSyncOut,
                ...(launcherSyncOut.spec?.proxySpec?.proxyUrl
                  ? {
                      spec: {
                        ...launcherSyncOut.spec,
                        proxySpec: {
                          ...launcherSyncOut.spec.proxySpec,
                          proxyUrl: redactProxyUrl(launcherSyncOut.spec.proxySpec.proxyUrl) || ''
                        }
                      }
                    }
                  : {})
              }
            : launcherSyncOut;
          if (mod === 'proxy') {
            try { require('./modules-config').clearLaunchProxyStatus(); } catch { }
          }
          triggerAutoSyncQuietly();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            status: 'config_toggled',
            ...(messageCode ? { messageCode, messageParams } : {}),
            ...(proxyProbe?.warningCode ? { warningCode: proxyProbe.warningCode } : {}),
            ...(proxyWarningCodes.length ? { warningCodes: proxyWarningCodes } : {}),
            ...(Array.isArray(proxyProbe?.warnings) && proxyProbe.warnings.length ? { warnings: proxyProbe.warnings } : {}),
            ...(proxyProbe?.hasCredentials ? { hasCredentials: true } : {}),
            data: redactResponseCfg(cfg),
            disk,
            runtime,
            restartRequired,
            ...(safeLauncherSync ? { launcherSync: safeLauncherSync } : {}),
            ...(liveToggleMessage ? { message: liveToggleMessage } : {})
          }));
          return;
        }
        if (routePath === '/runtime-info') {
          const nativeState = typeof getNativeBridgeState === 'function' ? getNativeBridgeState() : null;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            backendVersion: PROJECT_VERSION,
            hostBuildId: LIVE_HOST_BUILD_ID,
            backendSource: effectiveBackendSource,
            nativePlugin: Boolean(nativeSidecarMode),
            ...(nativeState ? { nativeBridgeState: nativeState } : {}),
            pid: process.pid,
            startedAt,
            cdpPort: boundCdpPort || nativeState?.cdpPort || null,
            capabilities: buildEffectiveCapabilities(),
            origins: Array.from(resolveAllowedSet())
          }));
          return;
        }
        if (routePath === '/check-update') {
          const nativeState = typeof getNativeBridgeState === 'function' ? getNativeBridgeState() : null;
          const reqRendererVer = typeof request?.rendererVersion === 'string' && request.rendererVersion.trim()
            ? request.rendererVersion.trim()
            : (typeof request?.currentVersion === 'string' && request.currentVersion.trim() ? request.currentVersion.trim() : '');
          const result = await checkUpdateAsync({
            force: request?.force === true,
            allowBetaUpdates: typeof request?.allowBetaUpdates === 'boolean' ? request.allowBetaUpdates : undefined,
            ...(typeof request?.updateProxyMode === 'string' ? { updateProxyMode: request.updateProxyMode } : {}),
            ...(typeof request?.updateProxyUrl === 'string' ? { updateProxyUrl: request.updateProxyUrl } : {}),
            currentVersion: PROJECT_VERSION,
            ...(reqRendererVer ? { rendererVersion: reqRendererVer } : {}),
            ...(request?.backendMismatch === true ? { backendMismatch: true } : {}),
            liveOnly: true,
            nativePlugin: Boolean(nativeSidecarMode),
            ...(nativeSidecarMode ? { runningPluginDir: nativeState?.pluginRoot || rootDir || DEFAULT_SOURCE_ROOT } : {})
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/sync-pricing') {
          const result = await syncPricingCatalogAsync({ force: request?.force !== false });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/open-dashboard-browser') {
          const startDashboardFn = typeof _startCliUiServer === 'function'
            ? _startCliUiServer
            : require('./meter-cli-ui').startCliUiServer;
          const rawSid = typeof request?.sessionId === 'string' ? request.sessionId.trim() : '';
          const cleanSid = (rawSid && !/[/\\]|\.\./.test(rawSid)) ? rawSid : '';
          const rawSrc = typeof request?.source === 'string' ? request.source.trim().toLowerCase() : 'desktop';
          const cleanSrc = (rawSrc === 'cli' || rawSrc === 'desktop') ? rawSrc : 'desktop';
          const shouldOpenExternal = request?.openExternal === true;
          const srv = await ensureLiveDashboardServer(startDashboardFn);
          const baseUrl = srv?.baseUrl || srv?.url || `http://127.0.0.1:${srv?.port || 56780}`;
          const dashboardUrl = cleanSid
            ? `${baseUrl}/?sessionId=${encodeURIComponent(cleanSid)}&source=${encodeURIComponent(cleanSrc)}`
            : baseUrl;
          let openedExternal = false;
          if (shouldOpenExternal && !isExternalOpenBlockedInTestMode({ env: process.env, spawn: _spawnExternal })) {
            try {
              const spawnFn = typeof _spawnExternal === 'function' ? _spawnExternal : require('child_process').spawn;
              let child = null;
              if (process.platform === 'win32') {
                child = spawnFn('rundll32.exe', ['url.dll,FileProtocolHandler', dashboardUrl], { detached: true, stdio: 'ignore', windowsHide: true });
              } else if (process.platform === 'darwin') {
                child = spawnFn('open', [dashboardUrl], { detached: true, stdio: 'ignore' });
              } else {
                child = spawnFn('xdg-open', [dashboardUrl], { detached: true, stdio: 'ignore' });
              }
              if (child) {
                if (typeof child.on === 'function') child.on('error', () => {});
                if (typeof child.unref === 'function') child.unref();
                openedExternal = true;
              }
            } catch { }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            baseUrl,
            url: dashboardUrl,
            port: srv?.port || null,
            pid: srv?.pid || null,
            sessionId: cleanSid || null,
            source: cleanSrc,
            openedExternal
          }));
          return;
        }
        if (routePath === '/apply-update') {
          activeApplyUpdateCount += 1;
          let result;
          try {
            const nativeState = typeof getNativeBridgeState === 'function' ? getNativeBridgeState() : null;
            result = await _applyUpdateAsync({
              ...(request || {}),
              version: typeof request?.version === 'string' ? request.version : undefined,
              repair: request?.repair === true,
              allowBetaUpdates: request?.allowBetaUpdates === true || request?.prerelease === true,
              prerelease: request?.prerelease === true,
              ...(typeof request?.updateProxyMode === 'string' ? { updateProxyMode: request.updateProxyMode } : {}),
              ...(typeof request?.updateProxyUrl === 'string' ? { updateProxyUrl: request.updateProxyUrl } : {}),
              currentVersion: PROJECT_VERSION,
              backendSource: effectiveBackendSource,
              nativePlugin: Boolean(nativeSidecarMode || request?.nativePlugin === true),
              ...(nativeSidecarMode ? { runningPluginDir: nativeState?.pluginRoot || rootDir || DEFAULT_SOURCE_ROOT } : {}),
              bundleDir: process.env.AG_BUNDLE_SOURCE_DIR || rootDir || DEFAULT_SOURCE_ROOT,
              callerLiveHostPid: process.pid,
              liveOnly: request?.liveOnly !== undefined ? request.liveOnly === true : true
            });
          } finally {
            activeApplyUpdateCount = Math.max(0, activeApplyUpdateCount - 1);
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          if (((result && result.ok && result.shouldShutdownCallerLiveHost) || deferredShutdownRequested) && typeof onShutdown === 'function') {
            res.once('finish', () => {
              setTimeout(() => {
                try { onShutdown(); } catch { }
              }, 250);
            });
          }
          return;
        }
        if (routePath === '/attach-cdp-bridge') {
          if (typeof onAttachCdpBridge !== 'function') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, supported: false, reason: 'cdp_bridge_unavailable' }));
            return;
          }
          const attachRes = await onAttachCdpBridge(request || {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(attachRes && typeof attachRes === 'object' ? attachRes : { ok: false, error: 'attach_failed' }));
          return;
        }
        if (routePath === '/shutdown') {
          res.setHeader('Content-Type', 'application/json');
          if (activeApplyUpdateCount > 0) {
            deferredShutdownRequested = true;
            res.end(JSON.stringify({ ok: true, shuttingDown: true, deferred: true, deferredForApplyUpdate: true, pid: process.pid, version: PROJECT_VERSION }));
            return;
          }
          res.end(JSON.stringify({ ok: true, shuttingDown: true, pid: process.pid, version: PROJECT_VERSION }));
          if (typeof onShutdown === 'function') {
            setImmediate(() => {
              try { onShutdown(); } catch { }
            });
          }
          return;
        }
        if (routePath === '/restart-host') {
          res.setHeader('Content-Type', 'application/json');
          if (nativeSidecarMode && typeof onRelaunchHost === 'function') {
            try {
              const relaunchOut = await onRelaunchHost({
                trigger: typeof request?.trigger === 'string' && request.trigger.trim() ? request.trigger.trim() : 'manual_restart',
                reason: typeof request?.reason === 'string' && request.reason.trim() ? request.reason.trim() : 'restart_host',
                cdpEnabled: request?.cdpEnabled !== false
              });
              res.end(JSON.stringify(relaunchOut && typeof relaunchOut === 'object' ? relaunchOut : { ok: true, supported: true, relaunching: true }));
            } catch (relaunchErr) {
              res.end(JSON.stringify({ ok: false, supported: true, error: relaunchErr?.message || '触发重启失败' }));
            }
            return;
          }
          if (!checkHostRestartSupported()) {
            res.end(JSON.stringify({ ok: true, supported: false, reason: 'live_mode_cannot_auto_restart' }));
            return;
          }
          try {
            const restartOut = await requestHostRestart({
              trigger: typeof request?.trigger === 'string' && request.trigger.trim() ? request.trigger.trim() : 'manual_restart',
              reason: typeof request?.reason === 'string' && request.reason.trim() ? request.reason.trim() : 'restart_host',
              preferredCdpPort: boundCdpPort || null
            });
            res.end(JSON.stringify(restartOut && typeof restartOut === 'object' ? restartOut : { ok: false, supported: true, error: '受控重启返回无效结果' }));
          } catch (restartErr) {
            res.end(JSON.stringify({ ok: false, supported: true, error: restartErr?.message || '触发受控重启失败' }));
          }
          return;
        }
        const selfBridgeOrigin = typeof getBridgeOrigin === 'function' ? normalizeLoopbackOrigin(getBridgeOrigin()) : null;
        const pickSafeLsOrigin = (candidateRaw) => {
          const cand = normalizeLoopbackOrigin(candidateRaw);
          if (cand && hasAllowedLoopbackOrigin(allowedSet, cand) && (!selfBridgeOrigin || cand !== selfBridgeOrigin)) return cand;
          if (reqOrigin && (!selfBridgeOrigin || reqOrigin !== selfBridgeOrigin)) return reqOrigin;
          for (const o of allowedSet) {
            if (!selfBridgeOrigin || o !== selfBridgeOrigin) return o;
          }
          return null;
        };
        if (routePath === '/token-history') {
          const targetOrigin = pickSafeLsOrigin(request?.origin);
          const safeCsrfToken = (targetOrigin && targetOrigin === reqOrigin && typeof request?.csrfToken === 'string' && request.csrfToken.trim())
            ? request.csrfToken.trim()
            : undefined;
          const historySessionFetch = targetOrigin && typeof getCdpSessionFetch === 'function' ? getCdpSessionFetch(targetOrigin) : undefined;
          const historyCsrfResolver = targetOrigin && typeof getCdpCsrfTokenResolver === 'function' ? getCdpCsrfTokenResolver(targetOrigin) : undefined;
          const result = await getTokenHistoryResponse({
            force: request.force === true,
            knownRevision: request.knownRevision,
            knownAccountKey: request.knownAccountKey,
            ...(targetOrigin ? { origin: targetOrigin } : {}),
            ...(safeCsrfToken ? { csrfToken: safeCsrfToken } : {}),
            ...(historySessionFetch ? { sessionFetch: historySessionFetch } : {}),
            ...(historyCsrfResolver ? { resolveCsrfToken: historyCsrfResolver } : {})
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/session-timeline') {
          const targetOrigin = pickSafeLsOrigin(request?.origin);
          const opts = request?.options && typeof request.options === 'object' ? request.options : request;
          const safeOpts = {
            ...(targetOrigin ? { origin: targetOrigin } : {}),
            force: opts?.force === true,
            ...(Array.isArray(opts?.liveSteps) ? { liveSteps: opts.liveSteps } : {}),
            ...(Array.isArray(opts?.liveCalls) ? { liveCalls: opts.liveCalls } : {}),
            ...(Array.isArray(opts?.cascadeModelConfigs) ? { cascadeModelConfigs: opts.cascadeModelConfigs } : {}),
            ...(opts?.userStatus && typeof opts.userStatus === 'object' ? { userStatus: opts.userStatus } : {})
          };
          const data = await collectSessionTimelineAsync(request?.id || '', safeOpts);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            data: {
              ...(data || {}),
              backendVersion: PROJECT_VERSION,
              backendSource: effectiveBackendSource
            }
          }));
          return;
        }
        if (routePath === '/get-quota-ledger') {
          const out = await require('./meter-collector').getQuotaLedger(request);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/quota') {
          const targetOrigin = pickSafeLsOrigin(request?.origin);
          if (!targetOrigin) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Language Server 尚未就绪' }));
            return;
          }
          const safeCsrfToken = (targetOrigin === reqOrigin && typeof request?.csrfToken === 'string' && request.csrfToken.trim())
            ? request.csrfToken.trim()
            : undefined;
          const fallbackOrigins = Array.from(allowedSet).filter(o => o !== targetOrigin && (!selfBridgeOrigin || o !== selfBridgeOrigin));
          const rendererRpcFetcher = typeof getRendererRpcFetcher === 'function' ? getRendererRpcFetcher(targetOrigin) : undefined;
          const quotaSessionFetch = typeof getCdpSessionFetch === 'function' ? getCdpSessionFetch(targetOrigin) : undefined;
          const quotaCsrfResolver = typeof getCdpCsrfTokenResolver === 'function' ? getCdpCsrfTokenResolver(targetOrigin) : undefined;
          const isRemoteOrigin = typeof hasCdpBridgeForOrigin === 'function' ? Boolean(hasCdpBridgeForOrigin(targetOrigin)) : false;
          const resData = await fetchQuotaSnapshotFromHost({
            force: request.force === true,
            manual: request.manual === true,
            isBackground: request.isBackground === true,
            resetKey: typeof request?.resetKey === 'string' ? request.resetKey : '',
            enforceAutoQuotaGate: true,
            allowEmptyCacheRetry: request?.allowEmptyCacheRetry === true,
            source: typeof request?.source === 'string' ? request.source : undefined,
            expectedAccountScopeKey: typeof request?.expectedAccountScopeKey === 'string' ? request.expectedAccountScopeKey : undefined,
            origin: targetOrigin,
            backendSource: effectiveBackendSource,
            currentModel: request.currentModel || null,
            browsePoolKey: request.browsePoolKey || null,
            ...(safeCsrfToken ? { csrfToken: safeCsrfToken } : {}),
            ...(quotaSessionFetch ? { sessionFetch: quotaSessionFetch } : {}),
            ...(quotaCsrfResolver ? { resolveCsrfToken: quotaCsrfResolver } : {}),
            ...(rendererRpcFetcher ? { rendererRpcFetcher } : {}),
            allowDaemonFallback: true,
            allowHostOriginFallback: true,
            fallbackOrigins
          });
          const { _raw, ...safeData } = resData || {};
          const liveSettingsNow = typeof getPluginSettings === 'function' ? getPluginSettings() : {};
          const autoQuotaEnabledNow = liveSettingsNow?.autoQuotaRefreshEnabled !== false;
          const directBackupQueryEnabledNow = liveSettingsNow?.directBackupAccountQuotaQueryEnabled === true;
          let accountSyncResult = null;
          let syncedAccountsOverview = null;
          try {
            const { getSharedAccountsManager, deriveTrustedAutoSwitchQuotaContext, isNonLiveQuotaCacheResult } = require('./meter-accounts');
            const mgr = getSharedAccountsManager({
              origin: targetOrigin,
              getLiveOrigins: () => Array.from(allowedSet).filter(o => !selfBridgeOrigin || o !== selfBridgeOrigin),
              isRemoteSender: isRemoteOrigin,
              allowDaemonFallback: true,
              allowHostOriginFallback: true,
              ...(quotaSessionFetch ? { sessionFetch: quotaSessionFetch } : {}),
              ...(quotaCsrfResolver ? { resolveCsrfToken: quotaCsrfResolver } : {}),
              ...(rendererRpcFetcher ? { rendererRpcFetcher } : {}),
              executionMode: effectiveBackendSource,
              getHostProcessPid: resolveHostPid
            });
            const switchInFlight = Boolean(mgr.isSwitchInFlight?.());
            const isCachedQuota = typeof isNonLiveQuotaCacheResult === 'function' ? isNonLiveQuotaCacheResult(resData) : false;
            const isDiscardedOrInvalidIdentity = Boolean(
              resData?.staleDiscarded === true ||
              resData?.accountIdentityMismatch === true ||
              resData?.identityVerified === false ||
              resData?.errorKind === 'account_mismatch' ||
              resData?.errorKind === 'unverified_account'
            );
            const sourceEmail = (!switchInFlight && !isDiscardedOrInvalidIdentity && !isCachedQuota)
              ? (resData?.email || _raw?.planStatus?.email || _raw?.userStatus?.email || _raw?.email || resData?.planStatus?.email || null)
              : null;
            const ovBeforeQuotaSync = !switchInFlight ? mgr.getOverviewState?.() : null;
            if (!switchInFlight && !isDiscardedOrInvalidIdentity && !isCachedQuota && sourceEmail && ovBeforeQuotaSync?.pendingRestartTargetEmail) {
              await mgr.detectCurrentActiveAccount();
            }
            const activeDetectedEmail = !switchInFlight
              ? (sourceEmail || (await mgr.detectCurrentActiveAccount())?.email || null)
              : null;
            const trustCtx = deriveTrustedAutoSwitchQuotaContext({
              res: resData,
              raw: _raw,
              activeEmail: activeDetectedEmail
            });
            const shouldSkipAutoSwitchEval = Boolean(
              isDiscardedOrInvalidIdentity ||
              trustCtx.syncState === 'stale_discarded' ||
              trustCtx.syncState === 'account_mismatch' ||
              trustCtx.syncState === 'unverified_account'
            );
            if (!switchInFlight && !shouldSkipAutoSwitchEval && !isCachedQuota && trustCtx.trusted && trustCtx.email && resData?.snapshot) {
              mgr.syncActiveHostQuotaSnapshot(resData, trustCtx.email);
              syncedAccountsOverview = mgr.getOverviewState();
            }
            const ov = syncedAccountsOverview || mgr.getOverviewState();
            if (!switchInFlight && !shouldSkipAutoSwitchEval && ov.autoSwitch?.enabled) {
              const { buildAutoSwitchRuleSignature } = require('./meter-accounts');
              const hostVerNow = typeof resolveHostVersion === 'function' ? resolveHostVersion() : resolveLiveHostTargetVersion();
              const requiresClientRestart = isLiveHostTargetVersionAtLeast(hostVerNow, '2.34.0');
              const autoRestartEnabled = ov.autoSwitch?.autoRestartClient !== false;
              const openWindowCount = resolveOpenWindowCount();
              const hasRestartApi = checkHostRestartSupported();
              const isGeneratingNow = request?.isGenerating === true;
              const hasUnsavedDraft = request?.hasUnsavedDraft === true;
              const canRestart = Boolean(
                requiresClientRestart
                && autoRestartEnabled
                && hasRestartApi
                && !isGeneratingNow
                && !hasUnsavedDraft
                && openWindowCount <= 1
              );
              const blockedRestartReason = !requiresClientRestart
                ? undefined
                : (!autoRestartEnabled
                  ? 'auto_restart_disabled_by_user'
                  : (!hasRestartApi
                    ? 'live_mode_cannot_auto_restart'
                    : (isGeneratingNow
                      ? 'generation_in_progress'
                      : (hasUnsavedDraft
                        ? 'unsaved_draft_present'
                        : (openWindowCount > 1 ? 'multi_window_open' : undefined)))));
              const expectedActiveEmail = (trustCtx.email || activeDetectedEmail)
                ? String(trustCtx.email || activeDetectedEmail).trim().toLowerCase()
                : null;
              const snapshotRuleSig = buildAutoSwitchRuleSignature(ov.autoSwitch);
              const evalSyncState = trustCtx.trusted
                ? 'fresh'
                : (trustCtx.syncState && trustCtx.syncState !== 'fresh' ? trustCtx.syncState : 'untrusted');
              accountSyncResult = await mgr.evaluateAutoSwitch({
                activeEmail: expectedActiveEmail,
                activeSnapshot: resData?.snapshot || null,
                syncState: evalSyncState,
                autoQuotaEnabled: autoQuotaEnabledNow,
                directBackupAccountQuotaQueryEnabled: directBackupQueryEnabledNow,
                autoQuotaGate: (req) => evaluateSharedAutoQuotaGate({
                  manual: false,
                  source: req?.source || 'autoswitch_candidate_backfill',
                  nowMs: req?.nowMs,
                  isBackground: request?.isBackground === true
                }),
                allowLiveCandidateRefresh: autoQuotaEnabledNow && directBackupQueryEnabledNow,
                isGenerating: isGeneratingNow,
                hasUnsavedDraft,
                hasComposerDraft: request?.hasComposerDraft === true,
                openWindowCount,
                requiresClientRestart,
                blockedRestartReason,
                preCommitCheck: async () => {
                  const latestOv = mgr.getOverviewState();
                  if (!latestOv?.autoSwitch?.enabled) {
                    return { ok: false, deferred: true, reason: 'auto_switch_disabled', error: '自动切号已被关闭，取消切换' };
                  }
                  const latestRuleSig = buildAutoSwitchRuleSignature(latestOv.autoSwitch);
                  if (latestRuleSig !== snapshotRuleSig) {
                    return { ok: false, deferred: true, reason: 'rule_changed_before_commit', error: '自动切号规则已变更，已中止旧切换并回滚' };
                  }
                  if (expectedActiveEmail && latestOv.activeAccountEmail && String(latestOv.activeAccountEmail).trim().toLowerCase() !== expectedActiveEmail) {
                    return { ok: false, deferred: true, reason: 'active_account_changed', error: '当前激活账号已发生变化，取消旧上下文切换' };
                  }
                  const latestWinCount = resolveOpenWindowCount();
                  if (latestWinCount > 1) {
                    return { ok: false, deferred: true, reason: 'multi_window_open', error: '检测到新打开的 Antigravity 窗口，已延后切号与重启' };
                  }
                  if (requiresClientRestart && latestOv.autoSwitch?.autoRestartClient !== false && !checkHostRestartSupported()) {
                    return { ok: false, deferred: false, reason: 'live_mode_cannot_auto_restart', error: '免改盘守护进程已离线，当前无法自动重启客户端' };
                  }
                  return { ok: true };
                },
                restartClient: canRestart
                  ? () => (nativeSidecarMode && typeof onRelaunchHost === 'function'
                    ? onRelaunchHost({ trigger: 'auto_switch', reason: 'auto_switch' })
                    : requestHostRestart({ trigger: 'auto_switch', reason: 'auto_switch', preferredCdpPort: boundCdpPort || null }))
                  : undefined
              });
              if (accountSyncResult && typeof accountSyncResult === 'object') {
                accountSyncResult.overview = mgr.getOverviewState();
              }
            }
          } catch { }
          let hostThemeConfig = null;
          try {
            const { readHostThemeConfig } = require('./local-api');
            const cfg = readHostThemeConfig();
            if (cfg && cfg.ok) hostThemeConfig = cfg;
          } catch { }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            data: safeData,
            accountSyncResult,
            ...(syncedAccountsOverview ? { accountsOverview: syncedAccountsOverview } : {}),
            ...(hostThemeConfig ? { hostThemeConfig } : {})
          }));
          return;
        }
        if (routePath === '/accounts-overview') {
          const { getSharedAccountsManager } = require('./meter-accounts');
          const targetOrigin = pickSafeLsOrigin(request?.origin);
          const rendererRpcFetcher = targetOrigin && typeof getRendererRpcFetcher === 'function' ? getRendererRpcFetcher(targetOrigin) : undefined;
          const accSessionFetch = targetOrigin && typeof getCdpSessionFetch === 'function' ? getCdpSessionFetch(targetOrigin) : undefined;
          const accCsrfResolver = targetOrigin && typeof getCdpCsrfTokenResolver === 'function' ? getCdpCsrfTokenResolver(targetOrigin) : undefined;
          const isRemoteOrigin = targetOrigin && typeof hasCdpBridgeForOrigin === 'function' ? Boolean(hasCdpBridgeForOrigin(targetOrigin)) : false;
          const mgr = getSharedAccountsManager({
            origin: targetOrigin || undefined,
            getLiveOrigins: () => Array.from(allowedSet).filter(o => !selfBridgeOrigin || o !== selfBridgeOrigin),
            isRemoteSender: isRemoteOrigin,
            allowDaemonFallback: true,
            allowHostOriginFallback: true,
            ...(accSessionFetch ? { sessionFetch: accSessionFetch } : {}),
            ...(accCsrfResolver ? { resolveCsrfToken: accCsrfResolver } : {}),
            ...(rendererRpcFetcher ? { rendererRpcFetcher } : {}),
            executionMode: effectiveBackendSource,
            getHostProcessPid: resolveHostPid
          });
          await mgr.detectCurrentActiveAccount();
          if (typeof mgr.hydrateMissingAvatars === 'function') {
            void mgr.hydrateMissingAvatars({ limit: 4, allowRemoteFetch: false }).catch(() => { });
          }
          const overviewState = mgr.getOverviewState();
          let accountUsageByScope = {};
          try {
            if (typeof collector.computeAccountApiUsageSummary === 'function') {
              accountUsageByScope = collector.computeAccountApiUsageSummary(overviewState.accounts || []);
            }
          } catch { }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ...overviewState,
            accountUsageByScope,
            openWindowCount: resolveOpenWindowCount()
          }));
          return;
        }
        if (routePath === '/accounts-action') {
          const { getSharedAccountsManager, dispatchAccountsAction, openExternalUrlWithOsFallback } = require('./meter-accounts');
          const targetOrigin = pickSafeLsOrigin(request?.origin);
          const fallbackOrigins = Array.from(allowedSet).filter(o => o !== targetOrigin && (!selfBridgeOrigin || o !== selfBridgeOrigin));
          const rendererRpcFetcher = targetOrigin && typeof getRendererRpcFetcher === 'function' ? getRendererRpcFetcher(targetOrigin) : undefined;
          const accSessionFetch = targetOrigin && typeof getCdpSessionFetch === 'function' ? getCdpSessionFetch(targetOrigin) : undefined;
          const accCsrfResolver = targetOrigin && typeof getCdpCsrfTokenResolver === 'function' ? getCdpCsrfTokenResolver(targetOrigin) : undefined;
          const isRemoteOrigin = targetOrigin && typeof hasCdpBridgeForOrigin === 'function' ? Boolean(hasCdpBridgeForOrigin(targetOrigin)) : false;
          const mgr = getSharedAccountsManager({
            origin: targetOrigin || undefined,
            getLiveOrigins: () => Array.from(allowedSet).filter(o => !selfBridgeOrigin || o !== selfBridgeOrigin),
            isRemoteSender: isRemoteOrigin,
            allowDaemonFallback: true,
            allowHostOriginFallback: true,
            ...(accSessionFetch ? { sessionFetch: accSessionFetch } : {}),
            ...(accCsrfResolver ? { resolveCsrfToken: accCsrfResolver } : {}),
            ...(rendererRpcFetcher ? { rendererRpcFetcher } : {}),
            executionMode: effectiveBackendSource,
            getHostProcessPid: resolveHostPid
          });
          const hostVerNow = typeof resolveHostVersion === 'function' ? resolveHostVersion() : resolveLiveHostTargetVersion();
          const requiresClientRestart = isLiveHostTargetVersionAtLeast(hostVerNow, '2.34.0');
          const hasRestartApi = checkHostRestartSupported();
          const deferRestart = request?.deferRestart === true;
          const canAutoRestart = Boolean(requiresClientRestart && hasRestartApi);
          const restartClient = (!deferRestart && canAutoRestart)
            ? () => (nativeSidecarMode && typeof onRelaunchHost === 'function'
              ? onRelaunchHost({ trigger: 'manual_switch', reason: 'account_switch' })
              : requestHostRestart({ trigger: 'manual_switch', reason: 'account_switch', preferredCdpPort: boundCdpPort || null }))
            : undefined;
          const outRes = await dispatchAccountsAction(mgr, request || {}, {
            openExternal: (targetUrl) => openExternalUrlWithOsFallback(targetUrl),
            restartClient,
            requiresClientRestart,
            canAutoRestart,
            deferRestart,
            executionMode: effectiveBackendSource,
            hostPid: resolveHostPid(),
            allowManualRestartPending: true,
            persistOnVerifyMismatch: request?.persistOnVerifyMismatch !== false,
            fetchActiveHostSnapshot: async ({ force, manual, accountScopeKey }) => fetchQuotaSnapshotFromHost({
              origin: targetOrigin || undefined,
              force: Boolean(force),
              manual: manual !== false,
              source: manual !== false ? 'manual_account_refresh' : 'auto_poll',
              allowDaemonFallback: true,
              allowHostOriginFallback: true,
              fallbackOrigins,
              ...(accountScopeKey ? { expectedAccountScopeKey: accountScopeKey } : {}),
              ...(accSessionFetch ? { sessionFetch: accSessionFetch } : {}),
              ...(accCsrfResolver ? { resolveCsrfToken: accCsrfResolver } : {}),
              ...(rendererRpcFetcher ? { rendererRpcFetcher } : {})
            }),
            openWindowCount: resolveOpenWindowCount()
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(outRes));
          return;
        }
        const effectiveOrigin = pickSafeLsOrigin(request?.origin);
        const effectiveCsrfToken = (effectiveOrigin && effectiveOrigin === reqOrigin && typeof request?.csrfToken === 'string' && request.csrfToken.trim())
          ? request.csrfToken.trim()
          : undefined;
        const effectiveSessionFetch = effectiveOrigin && typeof getCdpSessionFetch === 'function' ? getCdpSessionFetch(effectiveOrigin) : undefined;
        const effectiveCsrfResolver = effectiveOrigin && typeof getCdpCsrfTokenResolver === 'function' ? getCdpCsrfTokenResolver(effectiveOrigin) : undefined;
        if (routePath === '/project-memory') {
          const remoteOrigin = typeof isRemoteCdpOrigin === 'function' ? Boolean(isRemoteCdpOrigin(effectiveOrigin)) : false;
          const local = Boolean(effectiveOrigin && effectiveOrigin === reqOrigin && !remoteOrigin);
          const result = local ? await require('./meter-collector').projectMemoryRequest(effectiveOrigin, request, {
            csrfToken: effectiveCsrfToken,
            resolveCsrfToken: effectiveCsrfResolver,
            sessionFetch: effectiveSessionFetch,
            projectMemoryLocal: true,
            pluginMode: true
          }) : { ok: false, code: 'no-project' };
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
          return;
        }
        if (routePath === '/turn-state') {
          if (!effectiveOrigin) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Language Server 尚未就绪' }));
            return;
          }
          const turnRemoteOrigin = typeof isRemoteCdpOrigin === 'function' ? Boolean(isRemoteCdpOrigin(effectiveOrigin)) : false;
          const turnSessionFetch = turnRemoteOrigin ? effectiveSessionFetch : undefined;
          const turnCacheKey = `/turn-state:${effectiveOrigin}:${String(request?.id || '')}:${effectiveCsrfToken ? '1' : '0'}:${turnRemoteOrigin ? 'r' : 'l'}`;
          const serialized = await readHotCache.getOrLoad(
            turnCacheKey,
            async () => {
              const runTurnState = (sf) => _collectTurnState(effectiveOrigin, request.id, {
                ...(effectiveCsrfToken ? { csrfToken: effectiveCsrfToken } : {}),
                ...(sf ? { sessionFetch: sf } : {}),
                ...(effectiveCsrfResolver ? { resolveCsrfToken: effectiveCsrfResolver } : {})
              });
              let data;
              try {
                data = await runTurnState(turnSessionFetch);
              } catch (directErr) {
                if (!turnSessionFetch && effectiveSessionFetch) {
                  data = await runTurnState(effectiveSessionFetch);
                } else {
                  throw directErr;
                }
              }
              return {
                statusCode: 200,
                bodyBuffer: Buffer.from(JSON.stringify({
                  ok: true,
                  data: {
                    ...(data || {}),
                    backendVersion: PROJECT_VERSION,
                    backendSource: effectiveBackendSource
                  }
                }), 'utf8')
              };
            },
            { bypassCache: request?.force === true }
          );
          writeSerializedJsonBuffer(res, serialized);
          return;
        }
        if (routePath === '/plugin-state') {
          const { readOfficialPluginEnabledState } = require('./host-guard');
          const pluginState = readOfficialPluginEnabledState({
            configPath: typeof request?.configPath === 'string' ? request.configPath : undefined
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...pluginState, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/host-guard-status') {
          const { getHostGuardOverview } = require('./host-guard');
          const out = getHostGuardOverview({
            asarPath: typeof request?.asarPath === 'string' ? request.asarPath : undefined,
            isNativePlugin: Boolean(nativeSidecarMode),
            ...(typeof _hostGuardExec === 'function' ? { exec: _hostGuardExec } : {})
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/host-guard-action') {
          const action = String(request?.action || '').trim().toLowerCase();
          const reqAsarPath = typeof request?.asarPath === 'string' ? request.asarPath : undefined;
          const isNativePlugin = Boolean(nativeSidecarMode);
          const execOpt = typeof _hostGuardExec === 'function' ? { exec: _hostGuardExec } : {};
          const { enableHostGuard, disableHostGuard, getHostGuardOverview } = require('./host-guard');
          const { recoverHostInstallation } = require('./host-recovery');
          let out;
          if (isNativePlugin && (action === 'enable' || action === 'recover')) {
            const preOverview = getHostGuardOverview({
              asarPath: reqAsarPath,
              isNativePlugin: true,
              ...execOpt
            });
            if (preOverview.daemonRunning || preOverview.autostartRegistered || preOverview.silentLauncherExists) {
              try {
                await disableHostGuard({
                  asarPath: reqAsarPath,
                  isNativePlugin: true,
                  resetToPluginDefault: true,
                  reason: 'native_plugin_managed',
                  ...execOpt
                });
              } catch { }
            }
            out = {
              ok: false,
              unsupportedInNativePlugin: true,
              action: 'managed_by_official_plugin',
              error: '官方原生插件模式由 Antigravity 自动托管加载，无需启用外部 ASAR 恢复守护',
              overview: getHostGuardOverview({
                asarPath: reqAsarPath,
                isNativePlugin: true,
                ...execOpt
              })
            };
          } else if (action === 'enable') {
            out = await enableHostGuard({
              asarPath: reqAsarPath,
              port: request?.port ? Number(request.port) : undefined,
              liveOnly: Boolean(request?.liveOnly),
              isNativePlugin,
              ...execOpt
            });
          } else if (action === 'disable') {
            out = await disableHostGuard({
              asarPath: reqAsarPath,
              isNativePlugin,
              ...(isNativePlugin ? { resetToPluginDefault: true, reason: 'native_plugin_managed' } : {}),
              ...execOpt
            });
          } else if (action === 'recover') {
            const rec = await recoverHostInstallation({
              asarPath: reqAsarPath,
              noHotInject: true
            });
            out = {
              ...rec,
              overview: getHostGuardOverview({
                asarPath: reqAsarPath,
                isNativePlugin,
                ...execOpt
              })
            };
          } else if (action === 'check' || action === 'status') {
            out = {
              ok: true,
              overview: getHostGuardOverview({
                asarPath: reqAsarPath,
                isNativePlugin,
                ...execOpt
              })
            };
          } else {
            out = { ok: false, error: '不支持的恢复操作' };
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/host-theme') {
          const { readHostThemeConfig, writeHostThemeMode } = require('./local-api');
          const action = String(request?.action || 'get').trim().toLowerCase();
          const out = action === 'set'
            ? await writeHostThemeMode(request?.mode, {
              origin: effectiveOrigin || undefined,
              ...(effectiveSessionFetch ? { sessionFetch: effectiveSessionFetch } : {}),
              ...(effectiveCsrfResolver ? { resolveCsrfToken: effectiveCsrfResolver } : {})
            })
            : readHostThemeConfig();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/host-install-path') {
          const {
            resolveAsarTarget,
            getConfiguredCustomAsarPath,
            saveConfiguredCustomAsarPath,
            clearConfiguredCustomAsarPath,
            buildHostInstallPathStatusPayload
          } = require('./asar-engine');
          const action = String(request?.action || 'get').trim().toLowerCase();
          let out;
          if (action === 'browse') {
            out = { ok: false, supported: false, error: '当前热挂载桥接不支持原生目录选择器，请直接输入或粘贴安装路径' };
          } else if (action === 'set') {
            const resSave = saveConfiguredCustomAsarPath(request?.path || request?.customPath || '');
            const resolved = resolveAsarTarget(null, {});
            const statusPayload = buildHostInstallPathStatusPayload(resSave?.ok ? resSave.customPath : getConfiguredCustomAsarPath(), resolved);
            out = {
              ...statusPayload,
              ...resSave,
              resolved: statusPayload.resolved,
              effectiveAsarPath: statusPayload.effectiveAsarPath,
              effectiveSource: statusPayload.effectiveSource,
              hostVersion: resSave?.hostVersion || statusPayload.hostVersion
            };
          } else if (action === 'clear') {
            const resClr = clearConfiguredCustomAsarPath();
            const resolved = resolveAsarTarget(null, {});
            const statusPayload = buildHostInstallPathStatusPayload(null, resolved);
            out = {
              ...statusPayload,
              ...resClr,
              resolved: statusPayload.resolved,
              effectiveAsarPath: statusPayload.effectiveAsarPath,
              effectiveSource: statusPayload.effectiveSource,
              hostVersion: statusPayload.hostVersion
            };
          } else {
            const customPath = getConfiguredCustomAsarPath();
            const resolved = resolveAsarTarget(null, {});
            out = {
              ok: true,
              ...buildHostInstallPathStatusPayload(customPath, resolved)
            };
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/predict-next-prompt') {
          const settings = getPluginSettings();
          const isTypingPredictorReq = request?.mode === 'inline' || request?.source === 'typing-predictor';
          const featureAllowed = isTypingPredictorReq
            ? (settings.typingPredictionFx?.predictEnabled !== false)
            : (settings.nextPromptEnabled === true);
          if (!featureAllowed && request?.allowWhenDisabled !== true) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, abstained: true, suggestion: '', reason: 'feature_disabled', requestCount: 0 }));
            return;
          }
          const { predictNextPromptAsync, extractTurnsFromRawSteps } = require('./meter-next-prompt');
          const reqCascadeId = typeof request?.cascadeId === 'string' ? request.cascadeId.trim() : '';
          const validCascadeId = (reqCascadeId && reqCascadeId.toLowerCase() !== 'default' && !reqCascadeId.startsWith('new:')) ? reqCascadeId : '';
          let turns = Array.isArray(request?.turns) ? request.turns : [];
          let turnsSource = turns.length > 0 ? 'renderer_turns' : 'none';
          const hasValidPair = turns.some(t => t && (t.role === 'user' || t.sourceType === 'user') && (t.text || t.content))
            && turns.some(t => t && (t.role === 'assistant' || t.sourceType === 'assistant') && (t.text || t.content));
          if (!hasValidPair && validCascadeId) {
            try {
              const tl = await collectSessionTimelineAsync(validCascadeId, { force: true });
              const tlId = String(tl?.cascadeId || tl?.conversationId || tl?.sessionId || '').trim();
              const idMatches = Boolean(tlId && tlId.toLowerCase() === validCascadeId.toLowerCase());
              if (idMatches) {
                const recentTurns = Array.isArray(tl?.recentConversationTurns) && tl.recentConversationTurns.length > 0
                  ? tl.recentConversationTurns
                  : extractTurnsFromRawSteps(tl?.rawSteps || [], 8);
                if (recentTurns.length > 0) {
                  turns = recentTurns;
                  turnsSource = Array.isArray(tl?.recentConversationTurns) && tl.recentConversationTurns.length > 0
                    ? 'timeline_recent_turns'
                    : 'timeline_raw_steps';
                }
              }
            } catch { }
          }
          const safeInput = {
            mode: request?.mode === 'inline' ? 'inline' : undefined,
            draftPrefix: typeof request?.draftPrefix === 'string' ? request.draftPrefix : undefined,
            contextSummary: typeof request?.contextSummary === 'string' ? request.contextSummary : undefined,
            cascadeId: validCascadeId || undefined,
            turnId: typeof request?.turnId === 'string' ? request.turnId : undefined,
            language: typeof request?.language === 'string' ? request.language : undefined,
            turns,
            preferences: Array.isArray(request?.preferences) ? request.preferences : [],
            verificationEvidence: typeof request?.verificationEvidence === 'string' ? request.verificationEvidence : undefined,
            taskMarkdown: typeof request?.taskMarkdown === 'string' ? request.taskMarkdown : undefined
          };
          const tfx = settings.typingPredictionFx || {};
          const predRes = await predictNextPromptAsync(safeInput, {
            mode: request?.mode === 'inline' ? 'inline' : undefined,
            origin: effectiveOrigin || undefined,
            ...(effectiveSessionFetch ? { sessionFetch: effectiveSessionFetch } : {}),
            ...(effectiveCsrfResolver ? { resolveCsrfToken: effectiveCsrfResolver } : {}),
            model: typeof request?.model === 'string' && request.model.trim() ? request.model.trim() : undefined,
            allowGetModelResponseFallback: request?.allowGetModelResponseFallback !== false,
            predictBackend: request?.predictBackend || tfx.predictBackend || 'host_account',
            predictExternalModel: request?.predictExternalModel ?? tfx.predictExternalModel ?? 'auto',
            predictCustomBaseUrl: request?.predictCustomBaseUrl ?? tfx.predictCustomBaseUrl ?? '',
            predictMaxTokens: request?.predictMaxTokens ?? tfx.predictMaxTokens,
            predictInlineMaxTokens: request?.predictInlineMaxTokens ?? tfx.predictInlineMaxTokens,
            predictReasoningEffort: request?.predictReasoningEffort ?? tfx.predictReasoningEffort,
            predictCustomModel: request?.predictCustomModel ?? tfx.predictCustomModel ?? '',
            predictCustomApiKey: (typeof request?.predictCustomApiKey === 'string' && request.predictCustomApiKey)
              ? request.predictCustomApiKey
              : (tfx.predictCustomApiKey || ''),
            predictStrictIsolation: typeof request?.predictStrictIsolation === 'boolean'
              ? request.predictStrictIsolation
              : (tfx.predictStrictIsolation !== false)
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...predRes, ...(validCascadeId ? { cascadeId: validCascadeId } : {}), turnsSource, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/export-session-meta') {
          const { getSessionExportMetaAsync } = require('./meter-session-export');
          const out = await getSessionExportMetaAsync(request?.conversationId || request?.sessionId || '');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/export-session') {
          const { exportSessionTranscriptAsync } = require('./meter-session-export');
          const out = await exportSessionTranscriptAsync({ ...(request || {}), returnContent: true });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/export-ledger') {
          const { exportLedgerContentAsync, pickLedgerExportRequest } = require('./meter-ledger-export');
          const safeRequest = pickLedgerExportRequest(request, { allowUsageHistory: false });
          const out = await exportLedgerContentAsync(safeRequest);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/composer-drafts') {
          const out = await require('./meter-collector').dispatchComposerDrafts(request);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/list-sibling-media' || routePath === '/read-local-media') {
          const { handleMediaRequest } = require('./meter-media-preview');
          const out = await handleMediaRequest(routePath, request, reqOrigin);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/reveal-local-file') {
          const { revealLocalFileInManager } = require('./meter-file-reveal');
          const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || '');
          const trimmedUri = String(rawUri || '').trim();
          const literalPath = !/^file:/i.test(trimmedUri)
            && !/^https?:\/\//i.test(trimmedUri)
            && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
          const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
          let electronShell = null;
          try { electronShell = require('electron')?.shell || null; } catch { }
          const out = await runPublicFileAction(() => revealLocalFileInManager(effectiveUri, { electronShell, literalPath }), 'reveal_failed');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/open-local-file') {
          const { openLocalFileSafe } = require('./meter-file-reveal');
          const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || request?.url || '');
          const mode = (request && typeof request === 'object' && typeof request.mode === 'string') ? request.mode : 'default';
          const trimmedUri = String(rawUri || '').trim();
          const literalPath = !/^file:/i.test(trimmedUri)
            && !/^https?:\/\//i.test(trimmedUri)
            && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
          const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
          let electronShell = null;
          try { electronShell = require('electron')?.shell || null; } catch { }
          const out = await runPublicFileAction(() => openLocalFileSafe(effectiveUri, { mode, electronShell, literalPath }));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/probe-local-html') {
          const { probeLocalHtmlRisk } = require('./meter-file-reveal');
          const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || '');
          const out = await runPublicFileAction(() => probeLocalHtmlRisk(rawUri, {}), 'probe_failed');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/workspace-fs' || routePath === '/read-workspace-file' || routePath === '/write-workspace-file') {
          const { handleWorkspaceFsAction, readWorkspaceFile, writeWorkspaceFile } = require('./meter-workspace-fs');
          let electronShell = null;
          try { electronShell = require('electron')?.shell || null; } catch { }
          const wsOpts = electronShell ? { electronShell } : {};
          const out = routePath === '/read-workspace-file'
            ? readWorkspaceFile(request, wsOpts)
            : routePath === '/write-workspace-file'
              ? writeWorkspaceFile(request, wsOpts)
              : await handleWorkspaceFsAction(request, wsOpts);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...out, backendVersion: PROJECT_VERSION, backendSource: effectiveBackendSource }));
          return;
        }
        if (routePath === '/read-context-item') {
          const { readContextInventoryItemById } = require('./meter-collector');
          const itemId = typeof request === 'string' ? request : (request?.itemId || '');
          const out = readContextInventoryItemById(itemId);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/reveal-context-item') {
          const { revealContextInventoryItemById } = require('./meter-collector');
          const itemId = typeof request === 'string' ? request : (request?.itemId || '');
          const out = await runPublicFileAction(() => revealContextInventoryItemById(itemId, {}), 'reveal_failed');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/open-context-item') {
          const { openContextInventoryItemById } = require('./meter-collector');
          const itemId = typeof request === 'string' ? request : (request?.itemId || '');
          const mode = (request && typeof request === 'object' && typeof request.mode === 'string') ? request.mode : 'default';
          const out = await runPublicFileAction(() => openContextInventoryItemById(itemId, { mode }));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/read-session-file') {
          const { readSessionTouchedFile } = require('./meter-collector');
          const out = readSessionTouchedFile(request && typeof request === 'object' ? request : {});
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/session-batch-action') {
          try {
            const batchMod = require('./meter-session-batch');
            const dispatchFn = batchMod.dispatchSessionBatchAction || batchMod.handleSessionBatchAction;
            const out = typeof dispatchFn === 'function'
              ? await dispatchFn(request && typeof request === 'object' ? request : {})
              : { ok: false, error: 'session_batch_dispatcher_unavailable' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out || { ok: false }));
          } catch (batchErr) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: batchErr?.message || 'session_batch_failed' }));
          }
          return;
        }
        if (routePath === '/session-storage-stats') {
          let storageMod = null;
          try {
            storageMod = require('./meter-session-storage-stats');
            const rawReq = request && typeof request === 'object' ? request : {};
            const reqBody = typeof storageMod.sanitizeStorageRequestPayload === 'function'
              ? storageMod.sanitizeStorageRequestPayload(rawReq, { allowTestOverrides: process.env.AG_METER_TEST_MODE === '1' })
              : { ...rawReq };
            let out;
            if (typeof storageMod.querySessionStorageStats === 'function') {
              out = await storageMod.querySessionStorageStats(reqBody);
            } else if (reqBody?.conversationId && reqBody?.singleOnly === true && typeof storageMod.scanSessionStorage === 'function') {
              out = await storageMod.scanSessionStorage(reqBody.conversationId, reqBody);
            } else if (typeof storageMod.scanAllSessionsStorage === 'function') {
              out = await storageMod.scanAllSessionsStorage(reqBody);
            } else {
              out = { ok: false, error: 'session_storage_stats_unavailable' };
            }
            const safeOut = typeof storageMod.sanitizeStorageResponseForClient === 'function'
              ? storageMod.sanitizeStorageResponseForClient(out, { fallbackError: 'session_storage_stats_failed' })
              : (out || { ok: false });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeOut));
          } catch (stErr) {
            const safeErr = storageMod && typeof storageMod.buildSanitizedStorageErrorResponse === 'function'
              ? storageMod.buildSanitizedStorageErrorResponse(stErr, 'session_storage_stats_failed')
              : { ok: false, error: 'session_storage_stats_failed' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeErr));
          }
          return;
        }
        if (routePath === '/session-storage-reclaim') {
          let storageMod = null;
          try {
            storageMod = require('./meter-session-storage-stats');
            const rawReq = request && typeof request === 'object' ? request : {};
            const reqBody = typeof storageMod.sanitizeStorageRequestPayload === 'function'
              ? storageMod.sanitizeStorageRequestPayload(rawReq, { allowTestOverrides: process.env.AG_METER_TEST_MODE === '1', clampVaultBackupMax: true })
              : { ...rawReq };
            let out;
            if (typeof storageMod.dispatchStorageCleanupAction === 'function') {
              out = await storageMod.dispatchStorageCleanupAction(reqBody);
              if (out && out.ok !== false && (out.draftsChanged === true || out.bookmarksChanged === true)) {
                triggerAutoSyncQuietly();
              }
            } else if (reqBody.action === 'restore' && typeof storageMod.restoreReclaimedStorage === 'function') {
              out = await storageMod.restoreReclaimedStorage(reqBody.txId, reqBody);
              if (out && out.ok !== false && (out.draftsChanged === true || out.bookmarksChanged === true)) {
                triggerAutoSyncQuietly();
              }
            } else if (reqBody.action === 'listTransactions' && typeof storageMod.listReclaimTransactions === 'function') {
              const txs = await storageMod.listReclaimTransactions(reqBody);
              out = { ok: true, transactions: txs };
            } else if (typeof storageMod.reclaimSessionTempStorage === 'function') {
              out = await storageMod.reclaimSessionTempStorage(reqBody);
            } else {
              out = { ok: false, error: 'session_storage_reclaim_unavailable' };
            }
            const safeOut = typeof storageMod.sanitizeStorageResponseForClient === 'function'
              ? storageMod.sanitizeStorageResponseForClient(out, { fallbackError: 'session_storage_reclaim_failed' })
              : (out || { ok: false });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeOut));
          } catch (recErr) {
            const safeErr = storageMod && typeof storageMod.buildSanitizedStorageErrorResponse === 'function'
              ? storageMod.buildSanitizedStorageErrorResponse(recErr, 'session_storage_reclaim_failed')
              : { ok: false, error: 'session_storage_reclaim_failed' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeErr));
          }
          return;
        }
        if (routePath === '/session-search-query') {
          try {
            const searchMod = require('./meter-session-search-index');
            const searchFn = searchMod.searchSessions || searchMod.dispatchSessionSearch;
            const out = typeof searchFn === 'function'
              ? await searchFn(request && typeof request === 'object' ? request : {})
              : { ok: false, error: 'session_search_unavailable' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out || { ok: false }));
          } catch (srchErr) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: srchErr?.message || 'session_search_failed' }));
          }
          return;
        }
        if (routePath === '/session-tags-action') {
          try {
            const searchMod = require('./meter-session-search-index');
            const tagFn = searchMod.dispatchSessionTagsAction || searchMod.handleSessionTagsAction;
            const out = typeof tagFn === 'function'
              ? await tagFn(request && typeof request === 'object' ? request : {})
              : { ok: false, error: 'session_tags_unavailable' };
            if (out && out.ok !== false && request?.action && request.action !== 'list') {
              triggerAutoSyncQuietly();
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out || { ok: false }));
          } catch (tagErr) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: tagErr?.message || 'session_tags_failed' }));
          }
          return;
        }
        if (routePath === '/session-bookmarks-action') {
          let bmMod = null;
          try {
            bmMod = require('./meter-session-bookmarks');
            const bmFn = bmMod.dispatchSessionBookmarksAction || bmMod.handleSessionBookmarksAction;
            const rawReq = request && typeof request === 'object' ? request : {};
            const reqBody = { ...rawReq };
            delete reqBody.stateDir;
            delete reqBody.storageDir;
            delete reqBody.dataDir;
            delete reqBody.filePath;
            delete reqBody.fs;
            delete reqBody.fsp;
            delete reqBody.customFs;
            delete reqBody.env;
            delete reqBody.homeDir;
            delete reqBody.platform;
            delete reqBody.cliProfilesDir;
            const bmOpts = {};
            if (process.env.AG_METER_TEST_MODE === '1' && typeof rawReq.stateDir === 'string' && rawReq.stateDir.trim()) {
              bmOpts.stateDir = rawReq.stateDir.trim();
            }
            const out = typeof bmFn === 'function'
              ? await bmFn(reqBody, bmOpts)
              : { ok: false, error: 'session_bookmarks_unavailable' };
            if (out && out.ok !== false && out.written === true) {
              triggerAutoSyncQuietly();
            }
            const safeOut = typeof bmMod.sanitizeBookmarksResponseForClient === 'function'
              ? bmMod.sanitizeBookmarksResponseForClient(out, { fallbackError: 'session_bookmarks_failed' })
              : (out || { ok: false });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeOut));
          } catch (bmErr) {
            const safeErr = bmMod && typeof bmMod.sanitizeBookmarksResponseForClient === 'function'
              ? bmMod.sanitizeBookmarksResponseForClient({ ok: false, error: bmErr?.message || 'session_bookmarks_failed' }, { fallbackError: 'session_bookmarks_failed' })
              : { ok: false, error: 'session_bookmarks_failed' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeErr));
          }
          return;
        }
        if (routePath === '/sidebar-decorations-action') {
          let decorMod = null;
          try {
            decorMod = require('./meter-sidebar-decorations');
            const decorFn = decorMod.dispatchSidebarDecorationsAction || decorMod.handleSidebarDecorationsAction;
            const rawReq = request && typeof request === 'object' ? request : {};
            const reqBody = typeof decorMod.stripUntrustedDecorationRequestFields === 'function'
              ? decorMod.stripUntrustedDecorationRequestFields(rawReq)
              : {};
            const decorOpts = {
              ...(typeof decorMod.resolveRuntimeDecorationOptions === 'function'
                ? decorMod.resolveRuntimeDecorationOptions(rawReq)
                : {}),
              clientRequest: true
            };
            const out = typeof decorFn === 'function'
              ? await decorFn(reqBody, decorOpts)
              : { ok: false, error: 'sidebar_decorations_unavailable' };
            const safeOut = typeof decorMod.sanitizeDecorationsResponseForClient === 'function'
              ? decorMod.sanitizeDecorationsResponseForClient(out, { fallbackError: 'sidebar_decorations_failed' })
              : (out || { ok: false });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeOut));
          } catch (decorErr) {
            const safeErr = decorMod && typeof decorMod.sanitizeDecorationsResponseForClient === 'function'
              ? decorMod.sanitizeDecorationsResponseForClient({ ok: false, error: decorErr?.message || 'sidebar_decorations_failed' }, { fallbackError: 'sidebar_decorations_failed' })
              : { ok: false, error: 'sidebar_decorations_failed' };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(safeErr));
          }
          return;
        }
        if (routePath === '/config-backup-export') {
          try {
            const { exportConfigBundleAsync } = require('./meter-config-sync');
            const syncOpts = buildConfigSyncOptions(request);
            const out = await exportConfigBundleAsync({
              ...syncOpts,
              includeCredentials: request?.includeCredentials === true,
              passphrase: typeof request?.passphrase === 'string' ? request.passphrase : '',
              ...(request?.extraUserMetadata && typeof request.extraUserMetadata === 'object'
                ? { extraUserMetadata: request.extraUserMetadata }
                : {})
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_EXPORT_FAILED', error: err?.message || 'config_backup_export_failed' }));
          }
          return;
        }
        if (routePath === '/config-backup-preview') {
          try {
            const out = await previewConfigBundleNonBlocking(request?.bundle, {
              passphrase: typeof request?.passphrase === 'string' ? request.passphrase : ''
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_INVALID_BUNDLE', error: err?.message || 'config_backup_preview_failed' }));
          }
          return;
        }
        if (routePath === '/config-backup-import') {
          try {
            const { importConfigBundleAsync } = require('./meter-config-sync');
            const syncOpts = buildConfigSyncOptions(request);
            const out = await importConfigBundleAsync(request?.bundle, {
              ...syncOpts,
              passphrase: typeof request?.passphrase === 'string' ? request.passphrase : '',
              ...(typeof request?.includeCredentials === 'boolean' ? { includeCredentials: request.includeCredentials } : {})
            });
            if (out && out.ok) readHotCache.invalidateAll();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_IMPORT_FAILED', error: err?.message || 'config_backup_import_failed' }));
          }
          return;
        }
        if (routePath === '/config-backup-snapshots') {
          try {
            const { listConfigSnapshots } = require('./meter-config-sync');
            const out = listConfigSnapshots(buildConfigSyncOptions(request));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, snapshots: [], error: err?.message || 'config_backup_snapshots_failed' }));
          }
          return;
        }
        if (routePath === '/config-backup-restore-snapshot') {
          try {
            const { restoreConfigSnapshot } = require('./meter-config-sync');
            const out = restoreConfigSnapshot(
              typeof request?.snapshotId === 'string' ? request.snapshotId : '',
              buildConfigSyncOptions(request)
            );
            if (out && out.ok) readHotCache.invalidateAll();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_SNAPSHOT_RESTORE_FAILED', error: err?.message || 'config_backup_restore_failed' }));
          }
          return;
        }
        if (routePath === '/config-sync-status') {
          try {
            const { getSyncStatus } = require('./meter-config-sync');
            const out = getSyncStatus(buildConfigSyncOptions(request));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err?.message || 'config_sync_status_failed' }));
          }
          return;
        }
        if (routePath === '/config-sync-save') {
          try {
            const { saveSyncSettings } = require('./meter-config-sync');
            const out = saveSyncSettings(request && typeof request === 'object' ? request : {}, buildConfigSyncOptions(request));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_SYNC_SAVE_FAILED', error: err?.message || 'config_sync_save_failed' }));
          }
          return;
        }
        if (routePath === '/config-sync-run') {
          try {
            const { runConfigSync } = require('./meter-config-sync');
            const out = await runConfigSync(
              {
                action: request?.action,
                passphrase: typeof request?.passphrase === 'string' ? request.passphrase : '',
                force: Boolean(request?.force)
              },
              buildConfigSyncOptions(request)
            );
            if (out && out.ok && String(request?.action || '').toLowerCase() === 'pull') {
              readHotCache.invalidateAll();
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, code: err?.code || 'ERR_SYNC_FAILED', error: err?.message || 'config_sync_run_failed' }));
          }
          return;
        }
        if (routePath === '/gemini-reset-status') {
          try {
            const fetcher = typeof _fetchGeminiResetStatus === 'function' ? _fetchGeminiResetStatus : fetchGeminiResetAnnouncementStatus;
            const out = await fetcher({
              force: Boolean(request?.force === true)
            });
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify({ ok: false, errorCode: 'INTERNAL_ERROR', message: err?.message || 'gemini_reset_status_failed', cached: null }));
          }
          return;
        }
        if (routePath === '/code-snippet-open-editor') {
          try {
            const { openCodeSnippetSafe } = require('./meter-file-reveal');
            const blocked = isExternalOpenBlockedInTestMode({ env: process.env, spawn: _spawnExternal });
            const snippetExt = (typeof request?.ext === 'string' && request.ext.trim())
              ? request.ext
              : ((typeof request?.language === 'string' && request.language.trim()) ? request.language : 'txt');
            const out = await openCodeSnippetSafe(
              {
                content: typeof request?.content === 'string' ? request.content : (typeof request?.code === 'string' ? request.code : ''),
                ext: snippetExt
              },
              {
                blockedInTestMode: blocked,
                ...(typeof _spawnExternal === 'function' ? { spawnProcess: _spawnExternal } : {})
              }
            );
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: Boolean(out?.ok),
              ...(out?.opened ? { opened: true } : {}),
              ...(typeof out?.openedAsText === 'boolean' ? { openedAsText: out.openedAsText } : {}),
              ...(out?.blockedInTestMode ? { blockedInTestMode: true } : {}),
              ...(out?.status ? { status: out.status } : {}),
              ...(out?.filePath ? { filePath: out.filePath } : {}),
              ...(out?.extension ? { extension: out.extension } : {}),
              ...(typeof out?.downgradedExtension === 'boolean' ? { downgradedExtension: out.downgradedExtension } : {}),
              ...(out?.error ? { error: out.error } : {})
            }));
          } catch (edErr) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: edErr?.message || 'open_editor_failed' }));
          }
          return;
        }
        if (routePath === '/open-external') {
          const rawUrl = String(typeof request === 'string' ? request : (request?.url || '')).trim();
          let parsedUrl = null;
          if (rawUrl && !/[\r\n\t\x00-\x1f\x7f]/.test(rawUrl)) {
            try { parsedUrl = new URL(rawUrl); } catch { }
          }
          if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: '仅允许打开 http/https 外部链接' }));
            return;
          }
          if (isExternalOpenBlockedInTestMode({ env: process.env, spawn: _spawnExternal })) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: false,
              blockedInTestMode: true,
              url: parsedUrl.href,
              error: 'Blocked external browser launch in test mode'
            }));
            return;
          }
          let opened = false;
          try {
            const spawnFn = typeof _spawnExternal === 'function' ? _spawnExternal : require('child_process').spawn;
            let child = null;
            if (process.platform === 'win32') {
              child = spawnFn('rundll32.exe', ['url.dll,FileProtocolHandler', parsedUrl.href], { detached: true, stdio: 'ignore', windowsHide: true });
            } else if (process.platform === 'darwin') {
              child = spawnFn('open', [parsedUrl.href], { detached: true, stdio: 'ignore' });
            } else {
              child = spawnFn('xdg-open', [parsedUrl.href], { detached: true, stdio: 'ignore' });
            }
            if (child) {
              if (typeof child.on === 'function') child.on('error', () => {});
              if (typeof child.unref === 'function') child.unref();
              opened = true;
            }
          } catch (openErr) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: openErr?.message || '无法打开外部链接' }));
            return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: opened, url: parsedUrl.href }));
          return;
        }
        if (routePath === '/diag-probe') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, recorded: true }));
          return;
        }
        if (routePath === '/launcher-status') {
          const { inspectLauncherStatus } = require('./launcher-config');
          const status = inspectLauncherStatus();
          const nativeState = typeof getNativeBridgeState === 'function' ? getNativeBridgeState() : null;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, ...status, ...(nativeState ? { nativeBridgeState: nativeState } : {}) }));
          return;
        }
        if (routePath === '/launcher-configure') {
          const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require('./launcher-config');
          const cdpEnabled = request?.cdpEnabled !== false;
          const proxySpec = resolveEffectiveProxyLaunchSpec();
          const out = typeof onConfigureLauncher === 'function'
            ? await onConfigureLauncher({ cdpEnabled, proxySpec })
            : configureDesktopLaunchEntries({ cdpEnabled, proxySpec });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out && typeof out === 'object' ? out : { ok: false }));
          return;
        }
        if (routePath === '/launcher-relaunch') {
          const { relaunchDesktopHost } = require('./launcher-config');
          const cdpEnabled = request?.cdpEnabled !== false;
          const out = typeof onRelaunchHost === 'function'
            ? await onRelaunchHost({ cdpEnabled, reason: request?.reason || 'launcher_relaunch' })
            : relaunchDesktopHost({ cdpEnabled });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out && typeof out === 'object' ? out : { ok: false }));
          return;
        }
        if (routePath === '/native-mount-mode') {
          const nextMode = String(request?.mode || '').trim().toLowerCase() === 'sidecar-only' ? 'sidecar-only' : 'dual';
          let out = { ok: true, mode: nextMode };
          if (typeof onSetNativeMountMode === 'function') {
            out = await onSetNativeMountMode(nextMode);
          } else {
            try {
              savePluginSettings({ nativeMountMode: nextMode });
            } catch { }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out && typeof out === 'object' ? out : { ok: true, mode: nextMode }));
          return;
        }
        if (routePath === '/cloudcode-context-status') {
          const { getSharedCloudCodeProxy } = require('./cloudcode-proxy');
          const proxyObj = cloudCodeProxy || getSharedCloudCodeProxy();
          const st = proxyObj.getStatus();
          const saved = _getPluginSettings();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ok: true,
            ...st,
            savedEnabled: Boolean(saved?.cloudCodeContextProxyEnabled),
            savedAutoRebind: Boolean(saved?.cloudCodeContextAutoRebind),
            savedOverrides: (saved?.cloudCodeContextOverrides && typeof saved.cloudCodeContextOverrides === 'object')
              ? saved.cloudCodeContextOverrides
              : {}
          }));
          return;
        }
        if (routePath === '/cloudcode-context-save') {
          const {
            DEFAULT_CONTEXT_OVERRIDE_SPEC,
            getSharedCloudCodeProxy,
            normalizeContextOverrides
          } = require('./cloudcode-proxy');
          const proxyObj = cloudCodeProxy || getSharedCloudCodeProxy();
          const saved = _getPluginSettings();
          const hasExplicitEnabled = Boolean(request && Object.prototype.hasOwnProperty.call(request, 'enabled'));
          const hasExplicitOverrides = Boolean(request && Object.prototype.hasOwnProperty.call(request, 'overrides'));
          const hasExplicitAutoRebind = Boolean(request && Object.prototype.hasOwnProperty.call(request, 'autoRebind'));
          const nextAutoRebind = hasExplicitAutoRebind
            ? request.autoRebind === true
            : Boolean(saved?.cloudCodeContextAutoRebind);
          if (!hasExplicitEnabled && !hasExplicitOverrides && hasExplicitAutoRebind) {
            proxyObj.setAutoRebind?.(nextAutoRebind);
            await _savePluginSettings({ cloudCodeContextAutoRebind: nextAutoRebind });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: true,
              ...proxyObj.getStatus(),
              savedEnabled: Boolean(saved?.cloudCodeContextProxyEnabled),
              savedAutoRebind: nextAutoRebind,
              savedOverrides: (saved?.cloudCodeContextOverrides && typeof saved.cloudCodeContextOverrides === 'object')
                ? saved.cloudCodeContextOverrides
                : {}
            }));
            return;
          }
          const nextEnabled = request?.enabled === true;
          const rawOverrides = hasExplicitOverrides
            ? request.overrides
            : (saved?.cloudCodeContextOverrides || {});
          let nextOverrides = normalizeContextOverrides(rawOverrides);
          if (nextEnabled && !hasExplicitOverrides && Object.keys(nextOverrides).length === 0) {
            nextOverrides = { '*': DEFAULT_CONTEXT_OVERRIDE_SPEC };
          }
          const out = await proxyObj.applyConfig({
            enabled: nextEnabled,
            overrides: nextOverrides,
            autoRebind: nextAutoRebind,
            syncLs: request?.syncLs !== false,
            ...(nativeSidecarMode ? { rpcOptions: cloudCodeRpcOptions } : {})
          });
          const effectiveSavedEnabled = nextEnabled ? Boolean(out && out.ok) : false;
          await _savePluginSettings({
            cloudCodeContextProxyEnabled: effectiveSavedEnabled,
            cloudCodeContextAutoRebind: nextAutoRebind,
            cloudCodeContextOverrides: nextOverrides
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            ...out,
            savedEnabled: effectiveSavedEnabled,
            savedAutoRebind: nextAutoRebind,
            savedOverrides: nextOverrides
          }));
          return;
        }
        if (routePath === '/api/custom-models' || routePath === '/custom-models') {
          try {
            const customModelsMod = require('./custom-models');
            const catalog = require('./provider-catalog');
            const pricing = require('./model-pricing');
            const { getSharedCloudCodeProxy } = require('./cloudcode-proxy');
            const cfgPath = customModelsMod.resolveCustomModelsConfigPath();
            if (request?.detect) {
              try {
                const entries = await catalog.detect(request.detect, cfgPath);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ ok: true, entries }));
              } catch (err) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ ok: false, error: err?.message || 'detect_failed' }));
              }
              return;
            }
            let savedPanel = null;
            if (request?.saveQuickEffort && typeof request.saveQuickEffort === 'object') {
              savedPanel = customModelsMod.saveQuickEffort(
                request.saveQuickEffort.slot,
                request.saveQuickEffort.effort,
                cfgPath
              );
            } else if (request?.save) {
              savedPanel = customModelsMod.saveConfig(request.save, cfgPath);
            }
            const fullConfig = customModelsMod.readConfig(cfgPath);
            const config = savedPanel || customModelsMod.panelConfig(fullConfig);
            const modelsEnabled = Boolean(customModelsMod.createModels(fullConfig).enabled);
            const proxyObj = cloudCodeProxy || getSharedCloudCodeProxy({ customModels: fullConfig, fixedEndpoint: true });
            if (request?.save || request?.saveQuickEffort) {
              triggerAutoSyncQuietly();
              proxyObj.updateCustomModels?.(fullConfig);
              const cur = proxyObj.getStatus();
              if (modelsEnabled) {
                try {
                  await proxyObj.applyConfig?.({
                    enabled: true,
                    overrides: cur.overrides || {},
                    autoRebind: Boolean(_getPluginSettings()?.cloudCodeContextAutoRebind),
                    syncLs: true,
                    skipProbe: true,
                    ...(nativeSidecarMode ? { rpcOptions: cloudCodeRpcOptions } : {})
                  });
                } catch { }
              }
            }
            const status = proxyObj.getStatus();
            const lsAttached = Boolean(status.languageServerConnected);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              ok: true,
              config,
              presets: catalog.presets,
              prices: pricing.rates,
              status: status.customModels || [],
              brandMeta: customModelsMod.extractCustomModelBrandMeta(fullConfig),
              modelsEnabled,
              connected: lsAttached,
              lsAttached,
              needsLsRestart: Boolean(modelsEnabled && !lsAttached)
            }));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err?.message || 'custom_models_failed' }));
          }
          return;
        }
        if (routePath === '/api/swarm-session-status' || routePath === '/swarm-session-status') {
          try {
            const { getSwarmSessionStatus } = require('./swarm-native-bridge');
            const out = await getSwarmSessionStatus({
              conversationId: request?.conversationId || '',
              ...(request?.appDataDirs ? { appDataDirs: request.appDataDirs } : {}),
              ...(request?.force ? { force: true } : {})
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, hasSwarm: false, sidecarFound: false, error: err?.message || 'swarm_status_failed' }));
          }
          return;
        }
        if (routePath === '/native-migration-status') {
          const { inspectNativeMigrationStatus } = require('./native-plugin-installer');
          const nativeState = typeof getNativeBridgeState === 'function' ? getNativeBridgeState() : null;
          const out = inspectNativeMigrationStatus(
            nativeSidecarMode && nativeState?.pluginRoot
              ? { pluginDir: nativeState.pluginRoot }
              : {}
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath === '/native-migration-restore-asar') {
          const { restoreLegacyPatchedAsar } = require('./native-plugin-installer');
          const out = await restoreLegacyPatchedAsar({ inPlace: request?.inPlace === true });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
          return;
        }
        if (routePath !== '/' && routePath !== '/scan') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        }
        if (!effectiveOrigin) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Language Server 尚未就绪' }));
          return;
        }
        const scanRemoteOrigin = typeof isRemoteCdpOrigin === 'function' ? Boolean(isRemoteCdpOrigin(effectiveOrigin)) : false;
        const scanProjectMemoryLocal = Boolean(effectiveOrigin && effectiveOrigin === reqOrigin && !scanRemoteOrigin);
        const scanSessionFetch = scanRemoteOrigin ? effectiveSessionFetch : undefined;
        const scanCacheKey = `/scan:${effectiveOrigin}:${reqOrigin}:${String(request?.id || '')}:${effectiveCsrfToken ? '1' : '0'}:${scanProjectMemoryLocal ? '1' : '0'}`;
        const serializedScan = await readHotCache.getOrLoad(
          scanCacheKey,
          async () => {
            const runScanCollect = (sf) => _collect(effectiveOrigin, request.id, {
              force: request.force === true,
              ...(effectiveCsrfToken ? { csrfToken: effectiveCsrfToken } : {}),
              ...(sf ? { sessionFetch: sf } : {}),
              ...(effectiveCsrfResolver ? { resolveCsrfToken: effectiveCsrfResolver } : {}),
              projectMemoryLocal: scanProjectMemoryLocal,
              allowHostOriginFallback: true,
              fallbackOrigins: Array.from(allowedSet).filter(o => o !== effectiveOrigin && (!selfBridgeOrigin || o !== selfBridgeOrigin))
            });
            let data;
            try {
              data = await runScanCollect(scanSessionFetch);
            } catch (directErr) {
              if (!scanSessionFetch && effectiveSessionFetch) {
                data = await runScanCollect(effectiveSessionFetch);
              } else {
                throw directErr;
              }
            }
            let ccSnap = null;
            try {
              const { getSharedCloudCodeProxy } = require('./cloudcode-proxy');
              const proxyObj = cloudCodeProxy || getSharedCloudCodeProxy();
              const st = proxyObj.getStatus();
              const hasEnabledCustomModel = Array.isArray(st?.customModels) && st.customModels.some((m) => m && m.enabled);
              if (
                (st?.enabled || hasEnabledCustomModel) &&
                typeof proxyObj.ensureLanguageServerBound === 'function'
              ) {
                void proxyObj.ensureLanguageServerBound(cloudCodeAutoBindRpcOptions).catch(() => {});
              }
              const saved = _getPluginSettings();
              ccSnap = {
                ok: true,
                ...st,
                savedEnabled: Boolean(saved?.cloudCodeContextProxyEnabled),
                savedAutoRebind: Boolean(saved?.cloudCodeContextAutoRebind),
                savedOverrides: (saved?.cloudCodeContextOverrides && typeof saved.cloudCodeContextOverrides === 'object')
                  ? saved.cloudCodeContextOverrides
                  : {}
              };
            } catch { }
            return {
              statusCode: 200,
              bodyBuffer: Buffer.from(JSON.stringify({
                ok: true,
                data: {
                  ...(data || {}),
                  ...(ccSnap ? { cloudCodeContextStatus: ccSnap } : {}),
                  backendVersion: PROJECT_VERSION,
                  backendSource: effectiveBackendSource
                }
              }), 'utf8')
            };
          },
          { bypassCache: request?.force === true }
        );
        writeSerializedJsonBuffer(res, serializedScan);
      }
      catch (e) {
        if (!res.writableEnded && !res.destroyed) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: e.message }));
        }
      } finally {
        if (isMutating) {
          readHotCache.invalidateAll();
        }
      }
    });
  };
  requestHandler.dispose = () => {
    readHotCache.dispose();
    closeLiveDashboardServer();
  };
  requestHandler.invalidateReadCache = () => readHotCache.invalidateAll();
  requestHandler.getReadCacheStats = () => readHotCache.getStats();
  return requestHandler;
}

function getCliArgValue(flagName) {
  const idx = process.argv.indexOf(flagName);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  return '';
}

function resolveLiveHostCdpPort(explicitPort = null) {
  return parseExplicitPort(
    explicitPort ?? (getCliArgValue('--cdp-port') || process.env.AG_CDP_PORT)
  );
}

function parseInitialOriginsEnv() {
  const cliOriginsB64 = getCliArgValue('--origins-b64');
  let raw = String(process.env.AG_LIVE_ORIGINS || '').trim();
  if (!raw && cliOriginsB64) {
    try { raw = Buffer.from(cliOriginsB64, 'base64').toString('utf8').trim(); } catch { }
  }
  if (!raw) return [];
  try {
    if (raw.startsWith('[')) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? Array.from(new Set(parsed.map(normalizeLoopbackOrigin).filter(Boolean)))
        : [];
    }
  } catch { }
  return Array.from(new Set(raw.split(/[,;\s]+/).map(normalizeLoopbackOrigin).filter(Boolean)));
}

async function inspectLiveCdpState(options = {}) {
  try {
    const discovered = await discoverCdpTargetsWithBrowserFallback(options);
    const pages = filterWorkbenchCdpPages(discovered?.pages);
    const allTargets = Array.isArray(discovered?.allPages) ? discovered.allPages : [];
    const origins = Array.from(new Set(pages.map(p => normalizeLoopbackOrigin(p?.url)).filter(Boolean)));
    return {
      cdpPortAlive: true,
      port: discovered?.port || parseExplicitPort(options.port) || null,
      pages,
      allTargets,
      origins,
      ...(discovered?.discoveryTransport ? { discoveryTransport: discovered.discoveryTransport } : {}),
      ...(discovered?.browserWsUrl ? { browserWsUrl: discovered.browserWsUrl } : {})
    };
  } catch (err) {
    if (
      err &&
      (err.code === 'NO_PAGE_TARGETS' || String(err.message || '').includes('未找到 Antigravity 主窗口'))
    ) {
      const portFileInfo = parseDevToolsActivePortFile(options);
      const inferredPort = err.cdpPort || parseExplicitPort(options.port) || (portFileInfo.valid ? portFileInfo.port : null);
      if (inferredPort) {
        return {
          cdpPortAlive: true,
          port: inferredPort,
          pages: [],
          allTargets: [],
          origins: []
        };
      }
    }
    return {
      cdpPortAlive: false,
      port: null,
      pages: [],
      allTargets: [],
      origins: []
    };
  }
}

async function discoverCdpPageOrigins(options = {}) {
  const st = await inspectLiveCdpState(options);
  return st.origins;
}

function isExternalWatchDaemonRunning(stateDir = null) {
  const baseDir = stateDir || getStateDir();
  try {
    const envWatchPid = Number(process.env.AG_LIVE_WATCH_PID || 0);
    if (Number.isInteger(envWatchPid) && envWatchPid > 0 && envWatchPid !== process.pid) {
      try {
        process.kill(envWatchPid, 0);
        return true;
      } catch {}
    }
    const pidFile = path.join(baseDir, 'watch.pid');
    if (fs.existsSync(pidFile)) {
      const raw = fs.readFileSync(pidFile, 'utf8').trim();
      if (raw) {
        const pid = raw.startsWith('{') ? Number(JSON.parse(raw)?.pid) : parseInt(raw, 10);
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
          try {
            process.kill(pid, 0);
            return true;
          } catch {}
        }
      }
    }
    const targetsDir = path.join(baseDir, 'targets');
    if (fs.existsSync(targetsDir)) {
      for (const ent of fs.readdirSync(targetsDir, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const lockFile = path.join(targetsDir, ent.name, 'guard.lock');
        if (!fs.existsSync(lockFile)) continue;
        try {
          const lk = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
          const pid = Number(lk?.pid || 0);
          if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
            process.kill(pid, 0);
            return true;
          }
        } catch {}
      }
    }
    return false;
  } catch {
    return false;
  }
}

const IN_PROCESS_INJECT_LOCKS = new Set();

function parseOwnedLsPort(rawAddr) {
  const text = String(rawAddr || '').trim();
  if (!text || text === 'test.invalid') return null;
  const candidate = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  try {
    const u = new URL(candidate);
    if (!isLoopbackHostname(u.hostname)) return null;
    const port = Number(u.port);
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

function extractWsPort(wsUrl) {
  const ep = parseLoopbackWsEndpoint(wsUrl);
  return ep ? ep.port : null;
}

const PANEL_MISSING_FALLBACK_AFTER_MS = 20000;

function filterOwnedCdpPages(pages, options = {}) {
  const list = filterWorkbenchCdpPages(pages);
  if (list.length === 0) return [];

  const ownedWebPort = parseExplicitPort(options.ownedWebPort ?? options.webPort);
  const allTargets = Array.isArray(options.allTargets) ? options.allTargets : [];
  const defaultCdpPort = parseExplicitPort(options.cdpPort);
  const fallbackState = options.panelFallbackState && typeof options.panelFallbackState === 'object'
    ? options.panelFallbackState
    : null;
  const fallbackAfterMs = Number.isFinite(Number(options.panelFallbackAfterMs)) && Number(options.panelFallbackAfterMs) >= 0
    ? Number(options.panelFallbackAfterMs)
    : PANEL_MISSING_FALLBACK_AFTER_MS;
  const nowMs = typeof options.now === 'function'
    ? Number(options.now())
    : (Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now());

  let sawAnyOwnPluginPanel = false;
  if (allTargets.length > 0) {
    const panelPortRe = /plugin:\/\/[^/]*--panel-(\d+)(?:[/?#]|$)/i;
    const matchedPanelWsPorts = new Set();
    for (const t of allTargets) {
      const u = String(t?.url || '');
      if (!/context-(?:viewer|meter)--panel-/i.test(u)) continue;
      const m = panelPortRe.exec(u);
      if (!m) continue;
      const panelPort = Number(m[1]);
      if (!Number.isInteger(panelPort) || panelPort <= 0) continue;
      sawAnyOwnPluginPanel = true;
      const wsPort = extractWsPort(t?.webSocketDebuggerUrl) || defaultCdpPort || 0;
      if (ownedWebPort && panelPort === ownedWebPort) {
        matchedPanelWsPorts.add(wsPort);
      }
    }
    if (sawAnyOwnPluginPanel) {
      if (fallbackState) fallbackState.firstMissingPanelAt = null;
      if (matchedPanelWsPorts.size === 0) return [];
      return list.filter((p) => {
        const wsPort = extractWsPort(p?.webSocketDebuggerUrl) || defaultCdpPort || 0;
        return matchedPanelWsPorts.has(wsPort);
      });
    }
  }

  const ownedPort = parseOwnedLsPort(options.ownedLsAddress ?? options.lsAddress);
  if (!ownedPort) return list;

  const directMatches = [];
  const matchedWsPorts = new Set();
  for (const p of list) {
    const normOrigin = normalizeLoopbackOrigin(p?.url);
    let urlPort = null;
    if (normOrigin) {
      try { urlPort = Number(new URL(normOrigin).port) || null; } catch { urlPort = null; }
    }
    if (urlPort === ownedPort) {
      directMatches.push(p);
      const wsPort = extractWsPort(p?.webSocketDebuggerUrl);
      if (wsPort) matchedWsPorts.add(wsPort);
    }
  }
  if (directMatches.length === 0) {
    if (!sawAnyOwnPluginPanel && fallbackState) {
      if (fallbackState.firstMissingPanelAt == null) {
        fallbackState.firstMissingPanelAt = nowMs;
      }
      if (nowMs - Number(fallbackState.firstMissingPanelAt) >= fallbackAfterMs) {
        return list;
      }
    }
    return [];
  }

  return list.filter((p) => {
    if (directMatches.includes(p)) return true;
    const wsPort = extractWsPort(p?.webSocketDebuggerUrl);
    return Boolean(wsPort && matchedWsPorts.has(wsPort) && isRemoteSshPageTarget(p));
  });
}

function probeLiveHostOwnerHealth({ port, token, origin, timeoutMs = 1200, _httpRequest = null } = {}) {
  const hasOriginInput = typeof origin === 'string' && origin.trim().length > 0;
  const parsedLoopback = hasOriginInput ? resolveLoopbackOriginTarget(origin) : null;
  if (hasOriginInput && !parsedLoopback) {
    return Promise.resolve(false);
  }
  const hasExplicitPort = port !== undefined && port !== null && port !== '';
  const targetPort = hasExplicitPort ? Number(port) : Number(parsedLoopback?.port || 0);
  if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535 || !token) {
    return Promise.resolve(false);
  }
  const targetHostname = parsedLoopback ? parsedLoopback.hostname : '127.0.0.1';
  const formattedHost = targetHostname === '::1' ? '[::1]' : targetHostname;
  const reqOrigin = parsedLoopback?.port ? parsedLoopback.origin : `http://${formattedHost}:${targetPort}`;
  const requestFn = typeof _httpRequest === 'function' ? _httpRequest : http.request;
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const payload = '{}';
    const req = requestFn({
      hostname: targetHostname,
      port: targetPort,
      path: '/runtime-info',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'Origin': reqOrigin,
        'X-AG-Context-Token': String(token)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) return done(false);
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          done(Boolean(parsed && parsed.ok === true));
        } catch {
          done(false);
        }
      });
    });
    req.setTimeout(Math.max(200, Number(timeoutMs) || 1200), () => {
      try { req.destroy(); } catch { }
      done(false);
    });
    req.on('error', () => done(false));
    req.end(payload);
  });
}

function isPidAliveForLock(pid) {
  const n = Number(pid || 0);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function acquirePageInjectLock(stateDir, lockKey, ttlMs = 10000) {
  const memKey = `${stateDir || ''}:${lockKey}`;
  if (IN_PROCESS_INJECT_LOCKS.has(memKey)) return null;
  IN_PROCESS_INJECT_LOCKS.add(memKey);

  const hash = crypto.createHash('sha1').update(String(lockKey || 'default')).digest('hex').slice(0, 12);
  const lockPath = path.join(stateDir || getStateDir(), `.inject-lock-${hash}.json`);
  const token = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

  const tryCreate = () => {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    const fd = fs.openSync(lockPath, 'wx');
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAtMs: Date.now() }), 'utf8');
    } finally {
      fs.closeSync(fd);
    }
    return true;
  };

  let acquiredFile = false;
  try {
    acquiredFile = tryCreate();
  } catch (err) {
    if (err?.code === 'EEXIST') {
      try {
        const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        const expired = !existing?.createdAtMs || (Date.now() - Number(existing.createdAtMs) > ttlMs);
        const dead = !isPidAliveForLock(existing?.pid);
        if (expired || dead) {
          try { fs.unlinkSync(lockPath); } catch { }
          try { acquiredFile = tryCreate(); } catch { acquiredFile = false; }
        }
      } catch {
        try { fs.unlinkSync(lockPath); } catch { }
        try { acquiredFile = tryCreate(); } catch { acquiredFile = false; }
      }
    }
  }

  if (!acquiredFile) {
    IN_PROCESS_INJECT_LOCKS.delete(memKey);
    return null;
  }

  return () => {
    try {
      const cur = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (cur && cur.token === token) fs.unlinkSync(lockPath);
    } catch { }
    IN_PROCESS_INJECT_LOCKS.delete(memKey);
  };
}

async function inspectPageInjectionState(client, expectedVer, expectedPort, options = {}) {
  const evalTimeoutMs = resolvePositiveCdpTimeoutMs(options.evalTimeoutMs ?? options.cdpTimeoutMs, 2500);
  const res = await evaluateCdpValueWithTimeout(
    client,
    `(() => {
      const m = window.__AGContextMeter;
      const dom = document.getElementById("ag-context-meter");
      const live = window.__AGContextMeterLive;
      const docEl = document.documentElement;
      const domVer = String(
        dom?.getAttribute?.("data-meter-version")
        || docEl?.getAttribute?.("data-ag-meter-version")
        || ""
      ).trim();
      const domSuspended = docEl?.getAttribute?.("data-ag-plugin-suspended") === "true";
      const suspended = Boolean(
        m?.isPluginSuspended?.()
        || window.__AGContextMeterPluginGate?.isSuspended?.()
        || (!m && domSuspended)
      );
      const i18nInit = Boolean(window.__AGY_I18N_INITIALIZED__);
      const i18nMeta = window.__AGY_RUNTIME_I18N_META__ || null;
      const i18nCfg = window.__AGY_I18N_CONFIG__ || null;
      const i18nFields = {
        runtimeI18nActive: i18nInit,
        runtimeI18nChineseActive: Boolean(i18nInit && (!i18nCfg || (i18nCfg.enabled !== false && i18nCfg.language !== "en"))),
        runtimeI18nBuildHash: typeof i18nMeta?.buildHash === "string" ? i18nMeta.buildHash : null,
        runtimeI18nConfigSig: typeof i18nMeta?.configSig === "string" ? i18nMeta.configSig : null
      };
      if (!m || (!dom && !suspended) || !live) {
        if (!m && !live && domVer && (dom || domSuspended)) {
          return {
            mounted: true,
            suspended: domSuspended,
            ownerKind: "preload",
            version: domVer,
            port: 0,
            pid: 0,
            token: "",
            ...i18nFields
          };
        }
        return { mounted: false };
      }
      return {
        mounted: true,
        suspended,
        ownerKind: "live",
        version: String(m.version || live.version || ""),
        port: Number(live.port || 0),
        pid: Number(live.pid || 0),
        token: String(live.token || ""),
        ...i18nFields
      };
    })()`,
    evalTimeoutMs,
    'inspect-injection'
  );
  if (typeof res === 'boolean') {
    return res
      ? { mounted: true, suspended: false, version: expectedVer, port: expectedPort, pid: process.pid, token: '' }
      : { mounted: false };
  }
  if (res && typeof res === 'object' && res.mounted === true) {
    return {
      mounted: true,
      suspended: Boolean(res.suspended),
      ...(typeof res.ownerKind === 'string' && res.ownerKind ? { ownerKind: res.ownerKind } : {}),
      version: String(res.version || ''),
      port: Number(res.port || 0),
      pid: Number(res.pid || 0),
      token: String(res.token || ''),
      ...(typeof res.runtimeI18nActive === 'boolean' ? { runtimeI18nActive: res.runtimeI18nActive } : {}),
      ...(typeof res.runtimeI18nChineseActive === 'boolean' ? { runtimeI18nChineseActive: res.runtimeI18nChineseActive } : {}),
      ...(res.runtimeI18nBuildHash !== undefined ? { runtimeI18nBuildHash: res.runtimeI18nBuildHash } : {}),
      ...(res.runtimeI18nConfigSig !== undefined ? { runtimeI18nConfigSig: res.runtimeI18nConfigSig } : {})
    };
  }
  return { mounted: false };
}

async function evaluatePageNeedsReinject(page, {
  expectedVer,
  expectedPort,
  cdpClientFactory,
  probeOwnerHealthFn,
  connectTimeoutMs = null,
  evalTimeoutMs = null,
  cdpTimeoutMs = null
}) {
  if (!page || !isWorkbenchCdpPageTarget(page) || !isLoopbackDebuggerWsUrl(page.webSocketDebuggerUrl)) {
    return { status: 'ignored_non_workbench', needsInject: false };
  }
  const effectiveConnectTimeout = resolvePositiveCdpTimeoutMs(connectTimeoutMs ?? cdpTimeoutMs, 2500);
  const effectiveEvalTimeout = resolvePositiveCdpTimeoutMs(evalTimeoutMs ?? cdpTimeoutMs, 2500);
  let client = null;
  try {
    client = await openCdpClientWithTimeout(cdpClientFactory, page.webSocketDebuggerUrl, effectiveConnectTimeout);
    const st = await inspectPageInjectionState(client, expectedVer, expectedPort, { evalTimeoutMs: effectiveEvalTimeout });
    if (!st.mounted) {
      return { status: 'missing', needsInject: true };
    }
    const i18nSnap = typeof st.runtimeI18nActive === 'boolean'
      ? {
          runtimeI18nActive: st.runtimeI18nActive,
          runtimeI18nChineseActive: Boolean(st.runtimeI18nChineseActive),
          runtimeI18nBuildHash: st.runtimeI18nBuildHash ?? null,
          runtimeI18nConfigSig: st.runtimeI18nConfigSig ?? null
        }
      : {};
    const verCmp = (expectedVer && st.version) ? compareVersions(expectedVer, st.version) : (expectedVer === st.version ? 0 : null);
    if (st.ownerKind === 'preload') {
      if (verCmp !== null && verCmp > 0) {
        return { status: 'upgrade_older_owner', needsInject: true, ownerPort: 0, ownerVersion: st.version, ownerKind: 'preload' };
      }
      if (verCmp !== null && verCmp < 0) {
        return { status: 'owned_by_newer', needsInject: false, ownedByAnother: true, ownerPort: 0, ownerVersion: st.version, ownerKind: 'preload', ...i18nSnap };
      }
      return { status: 'owned_by_preload', needsInject: false, ownedByAnother: true, ownerPort: 0, ownerVersion: st.version, ownerKind: 'preload', ...i18nSnap };
    }
    if (st.port === expectedPort && verCmp === 0) {
      return { status: 'owned_by_self', needsInject: false, ownerPort: st.port, ...i18nSnap };
    }
    if (verCmp !== null && verCmp > 0) {
      return { status: 'upgrade_older_owner', needsInject: true, ownerPort: st.port, ownerVersion: st.version };
    }
    if (verCmp !== null && verCmp < 0) {
      return { status: 'owned_by_newer', needsInject: false, ownedByAnother: true, ownerPort: st.port, ownerVersion: st.version, ...i18nSnap };
    }
    const pageOrigin = normalizeLoopbackOrigin(page.url) || '';
    const alive = await probeOwnerHealthFn({
      port: st.port,
      pid: st.pid,
      token: st.token,
      origin: pageOrigin
    });
    if (alive) {
      return { status: 'owned_by_active_peer', needsInject: false, ownedByAnother: true, ownerPort: st.port, ...i18nSnap };
    }
    return { status: 'owner_dead_takeover', needsInject: true, ownerPort: st.port };
  } catch (err) {
    if (isCdpEvaluateTimeoutError(err)) {
      return {
        status: 'page_frozen',
        needsInject: false,
        cdpEnabled: true,
        pageFound: true,
        pageFrozen: true,
        error: err?.message || String(err)
      };
    }
    return { status: 'inspect_error', needsInject: false, error: err?.message || String(err) };
  } finally {
    safeCloseCdpClient(client);
  }
}

async function reinjectMissingCdpPagesIfNeeded(cdpState, liveSessionInfo, options = {}) {
  if (!cdpState || !Array.isArray(cdpState.pages) || cdpState.pages.length === 0) {
    return { checked: 0, reinjected: false };
  }
  const stateDir = options.stateDir || getStateDir();
  if (!options._ignoreWatchLock && isExternalWatchDaemonRunning(stateDir)) {
    return { checked: 0, reinjected: false, skippedReason: 'watch_active' };
  }
  try {
    const { loadModulesConfig } = require('./modules-config');
    const cfg = loadModulesConfig({ stateDir });
    if (cfg?.modules?.meter?.enabled === false) {
      return { checked: 0, reinjected: false, skippedReason: 'meter_disabled' };
    }
  } catch { }

  const ownedPages = filterOwnedCdpPages(cdpState.pages, {
    ownedLsAddress: options.ownedLsAddress ?? options.lsAddress,
    ownedWebPort: options.ownedWebPort ?? options.webPort,
    allTargets: options.allTargets ?? cdpState.allTargets,
    cdpPort: cdpState.port,
    panelFallbackState: options.panelFallbackState,
    panelFallbackAfterMs: options.panelFallbackAfterMs,
    now: options.now
  });
  if (ownedPages.length === 0) {
    return { checked: 0, reinjected: false, skippedReason: 'no_owned_pages' };
  }

  const verifiedPageMap = options.verifiedPageMap instanceof Map ? options.verifiedPageMap : null;
  const reverifyIntervalMs = options.reverifyIntervalMs ?? 30000;
  const now = Date.now();
  const cdpClientFactory = typeof options._createCdpClient === 'function'
    ? options._createCdpClient
    : (wsUrl, wsOpts) => createPageCdpClientWithBrowserFallback(wsUrl, { ...options, ...wsOpts });
  const probeOwnerHealthFn = typeof options._probeOwnerHealth === 'function' ? options._probeOwnerHealth : probeLiveHostOwnerHealth;
  const expectedVer = liveSessionInfo?.version || PROJECT_VERSION;
  const expectedPort = Number(liveSessionInfo?.port || 0);
  const connectTimeoutMs = options.connectTimeoutMs ?? options.cdpTimeoutMs ?? null;
  const evalTimeoutMs = options.evalTimeoutMs ?? options.cdpTimeoutMs ?? null;
  const inspectConcurrency = options.inspectConcurrency ?? options.concurrency ?? DEFAULT_CDP_TARGET_CONCURRENCY;

  if (verifiedPageMap) {
    const aliveIds = new Set(ownedPages.map(p => p?.id || p?.webSocketDebuggerUrl).filter(Boolean));
    for (const id of Array.from(verifiedPageMap.keys())) {
      if (!aliveIds.has(id)) verifiedPageMap.delete(id);
    }
  }

  const pagesNeedingInject = [];
  let checked = 0;
  let frozenCount = 0;
  let ownedByAnother = false;
  const pendingInspection = [];
  for (const page of ownedPages) {
    if (!page || !isLoopbackDebuggerWsUrl(page.webSocketDebuggerUrl)) continue;
    const pageId = page.id || page.webSocketDebuggerUrl;
    const prev = verifiedPageMap ? verifiedPageMap.get(pageId) : null;
    if (prev && prev.url === page.url && now - prev.verifiedAt < reverifyIntervalMs) {
      if (prev.ownedByAnother) ownedByAnother = true;
      continue;
    }
    pendingInspection.push({ page, pageId });
  }
  checked = pendingInspection.length;
  const firstPassResults = await mapCdpTargetsWithConcurrency(pendingInspection, inspectConcurrency, async ({ page, pageId }) => {
    const verdict = await evaluatePageNeedsReinject(page, {
      expectedVer,
      expectedPort,
      cdpClientFactory,
      probeOwnerHealthFn,
      connectTimeoutMs,
      evalTimeoutMs
    });
    return { page, pageId, verdict };
  });
  for (const { page, pageId, verdict } of firstPassResults) {
    if (verdict.needsInject) {
      pagesNeedingInject.push(page);
    } else if (verdict.status === 'page_frozen') {
      frozenCount += 1;
    } else if (verdict.status !== 'inspect_error' && verdict.status !== 'ignored_non_workbench') {
      if (verdict.ownedByAnother) ownedByAnother = true;
      if (verifiedPageMap) {
        verifiedPageMap.set(pageId, {
          url: page.url,
          verifiedAt: Date.now(),
          ownedByAnother: Boolean(verdict.ownedByAnother),
          ownerPort: verdict.ownerPort || expectedPort,
          ...(typeof verdict.runtimeI18nActive === 'boolean' ? {
            runtimeI18nActive: verdict.runtimeI18nActive,
            runtimeI18nChineseActive: Boolean(verdict.runtimeI18nChineseActive),
            runtimeI18nBuildHash: verdict.runtimeI18nBuildHash ?? null,
            runtimeI18nConfigSig: verdict.runtimeI18nConfigSig ?? null
          } : {})
        });
      }
    }
  }

  if (pagesNeedingInject.length === 0) {
    const allCheckedFrozen = checked > 0 && frozenCount === checked;
    return {
      checked,
      reinjected: false,
      ownedByAnother,
      ...(frozenCount > 0 ? { frozenCount } : {}),
      ...(allCheckedFrozen ? { pageFrozen: true, cdpEnabled: true, pageFound: true } : {})
    };
  }

  const lockKey = pagesNeedingInject
    .map(p => String(p.id || p.webSocketDebuggerUrl || ''))
    .sort()
    .join('|');
  const releaseLock = acquirePageInjectLock(stateDir, lockKey);
  if (!releaseLock) {
    return { checked, reinjected: false, ownedByAnother: true, skippedReason: 'inject_lock_busy' };
  }

  try {
    const secondPassResults = await mapCdpTargetsWithConcurrency(pagesNeedingInject, inspectConcurrency, async (page) => {
      const verdict = await evaluatePageNeedsReinject(page, {
        expectedVer,
        expectedPort,
        cdpClientFactory,
        probeOwnerHealthFn,
        connectTimeoutMs,
        evalTimeoutMs
      });
      return { page, verdict };
    });
    const finalTargets = [];
    let secondPassFrozen = 0;
    for (const { page, verdict } of secondPassResults) {
      if (verdict.needsInject) {
        finalTargets.push(page);
      } else if (verdict.status === 'page_frozen') {
        secondPassFrozen += 1;
      } else if (verdict.status !== 'inspect_error' && verdict.status !== 'ignored_non_workbench') {
        if (verdict.ownedByAnother) ownedByAnother = true;
        const pageId = page.id || page.webSocketDebuggerUrl;
        if (verifiedPageMap && pageId) {
          verifiedPageMap.set(pageId, {
            url: page.url,
            verifiedAt: Date.now(),
            ownedByAnother: Boolean(verdict.ownedByAnother),
            ownerPort: verdict.ownerPort || expectedPort,
            ...(typeof verdict.runtimeI18nActive === 'boolean' ? {
              runtimeI18nActive: verdict.runtimeI18nActive,
              runtimeI18nChineseActive: Boolean(verdict.runtimeI18nChineseActive),
              runtimeI18nBuildHash: verdict.runtimeI18nBuildHash ?? null,
              runtimeI18nConfigSig: verdict.runtimeI18nConfigSig ?? null
            } : {})
          });
        }
      }
    }
    if (finalTargets.length === 0) {
      const totalFrozen = frozenCount + secondPassFrozen;
      return {
        checked,
        reinjected: false,
        ownedByAnother,
        ...(totalFrozen > 0 ? { frozenCount: totalFrozen } : {}),
        ...(secondPassFrozen === pagesNeedingInject.length && secondPassFrozen > 0 ? { pageFrozen: true, cdpEnabled: true, pageFound: true } : {})
      };
    }

    const hotInjectFn = typeof options._hotInject === 'function'
      ? options._hotInject
      : require('./install').tryHotInjectDetailed;
    const report = await hotInjectFn({
      ...(cdpState.port ? { port: cdpState.port } : {}),
      ...(options.strictPort ? { strictPort: true } : {}),
      ...(options.agDir ? { agDir: options.agDir } : {}),
      targetPages: finalTargets,
      _createCdpClient: cdpClientFactory,
      stateDir,
      bundleDir: options.bundleDir || DEFAULT_SOURCE_ROOT,
      source: 'live-host-reopen',
      liveInfo: liveSessionInfo,
      liveVerified: true,
      preferLiveHost: true
    });
    if (report?.ok && verifiedPageMap) {
      const ts = Date.now();
      for (const page of finalTargets) {
        const pageId = page?.id || page?.webSocketDebuggerUrl;
        if (pageId) {
          verifiedPageMap.set(pageId, {
            url: page.url,
            verifiedAt: ts,
            ownedByAnother: false,
            ownerPort: expectedPort,
            runtimeI18nActive: false,
            runtimeI18nChineseActive: false,
            runtimeI18nBuildHash: null,
            runtimeI18nConfigSig: null
          });
        }
      }
    }
    return { checked, reinjected: Boolean(report?.ok), ownedByAnother: false, report };
  } finally {
    releaseLock();
  }
}

function probeOriginAlive(origin) {
  return new Promise((resolve) => {
    try {
      const safeOrigin = normalizeLoopbackOrigin(origin);
      if (!safeOrigin) return resolve(false);
      const transport = safeOrigin.startsWith('https:') ? require('https') : http;
      const req = transport.request(safeOrigin + '/', { agent: false, rejectUnauthorized: false, method: 'GET' }, res => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      });
      req.setTimeout(2000, () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function liveQuotaProbeOptions(getApi, getOrigins, bridge, self = () => null, method = 'call') {
  const origins = () => Array.from(new Set([getApi()?.origin, ...getOrigins()]
    .map(normalizeLoopbackOrigin).filter(origin => origin && origin !== self() && !bridge.isRemoteOrigin(origin))));
  return {
    getOrigins: origins,
    connect: async ({ origin }) => {
      if (!origins().includes(origin)) throw Error('invalid_quota_origin');
      const api = getApi();
      if (api?.origin === origin && typeof api[method] === 'function') return api;

      const client = await connect({
        origin, allowDaemonFallback: false,
        resolveCsrfToken: requested => normalizeLoopbackOrigin(requested) === origin
          && origins().includes(origin) ? resolveDaemonHubForOrigin(origin) : null
      });
      if (client?.origin !== origin || !origins().includes(origin)) throw Error('quota_origin_changed');
      return client;
    }
  };
}

function persistLiveSessionStamp(stampPath, infoObj, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fileMode = Number.isInteger(opts.mode) && opts.mode > 0 ? opts.mode : 0o600;
  const writeResult = safeWriteJsonSync(stampPath, infoObj, {
    ...opts,
    mode: fileMode
  });
  if (!writeResult || !writeResult.ok) {
    const err = new Error(writeResult?.error || '写入 .live-session.json 失败');
    if (writeResult?.code) err.code = writeResult.code;
    if (writeResult?.phase) err.phase = writeResult.phase;
    throw err;
  }
  const fsImpl = opts.fs || fs;
  if (process.platform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
    try { fsImpl.chmodSync(stampPath, fileMode); } catch { }
  }
  return writeResult;
}

function convergeLiveOrigins(activeOrigins = [], initialOrigins = []) {
  const out = [];
  const seen = new Set();
  for (const list of [activeOrigins, initialOrigins]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const norm = normalizeLoopbackOrigin(raw);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

async function startLiveHost() {

  let cloudCodeProxy = null;
  try {
    const { readConfig, createModels } = require('./custom-models');
    const { getSharedCloudCodeProxy } = require('./cloudcode-proxy');
    const customModels = readConfig();
    if (createModels(customModels).enabled) {
      cloudCodeProxy = getSharedCloudCodeProxy({ customModels });
    }
  } catch {
    cloudCodeProxy = null;
  }
  const cliStateDir = getCliArgValue('--state-dir');
  if (cliStateDir) {
    process.env.AG_METER_STATE_DIR = path.resolve(cliStateDir);
  }
  const cdpPort = resolveLiveHostCdpPort();
  const envOrigins = parseInitialOriginsEnv();
  let currentOrigins = envOrigins;
  let api = null;
  if (currentOrigins.length > 0) {
    let lastConnectErr = null;
    for (const candOrigin of currentOrigins) {
      try {
        api = await connect({ origin: candOrigin });
        break;
      } catch (err) {
        lastConnectErr = err;
      }
    }
    if (!api) {
      try {
        api = await connect(cdpPort ? { port: cdpPort, strictPort: true } : {});
      } catch {
        const cdpSnap = await inspectLiveCdpState(cdpPort ? { port: cdpPort, strictPort: true } : {});
        const hasLiveCdpPage = Boolean(Array.isArray(cdpSnap.pages) && cdpSnap.pages.length > 0);
        if (hasLiveCdpPage) {
          currentOrigins = Array.from(new Set([...(Array.isArray(cdpSnap.origins) ? cdpSnap.origins : []), ...currentOrigins]));
          api = { origin: currentOrigins[0] || '', origins: currentOrigins };
        } else {
          throw lastConnectErr || new Error('Antigravity 本地连接信息尚未就绪，请稍后重试');
        }
      }
    }
    api.origins = api.origin && !currentOrigins.includes(api.origin)
      ? [api.origin, ...currentOrigins]
      : currentOrigins;
  } else {
    try {
      api = await connect(cdpPort ? { port: cdpPort, strictPort: true } : {});
      currentOrigins = Array.isArray(api.origins) && api.origins.length ? api.origins : [api.origin];
    } catch (connectErr) {
      const cdpSnap = await inspectLiveCdpState(cdpPort ? { port: cdpPort, strictPort: true } : {});
      if (Array.isArray(cdpSnap.pages) && cdpSnap.pages.length > 0) {
        currentOrigins = Array.isArray(cdpSnap.origins) ? cdpSnap.origins : [];
        api = { origin: currentOrigins[0] || '', origins: currentOrigins };
      } else {
        throw connectErr;
      }
    }
  }
  const secret = crypto.randomBytes(32).toString('hex');
  const cliStamp = getCliArgValue('--stamp');
  const stampRaw = process.env.AG_LIVE_STAMP_PATH || cliStamp;
  const stamp = stampRaw
    ? path.resolve(stampRaw)
    : path.join(getStateDir(), '.live-session.json');
  const hostPidRaw = Number(process.env.AG_LIVE_HOST_PID || getCliArgValue('--host-pid') || 0);
  const watchHostPid = Number.isInteger(hostPidRaw) && hostPidRaw > 0 ? hostPidRaw : null;
  const initialCdpPort = parseExplicitPort(process.env.AG_LIVE_CDP_PORT || getCliArgValue('--cdp-port'));
  const strictCdpPort = Boolean(process.argv.includes('--strict-port') || process.env.AG_CDP_STRICT_PORT === '1');
  let activeCdpPort = initialCdpPort;
  let activeWindowCount = Math.max(1, currentOrigins.length);
  const watchCtrlClient = createWatchRestartClient({
    controlUrl: process.env.AG_LIVE_WATCH_CTRL_URL || '',
    controlToken: process.env.AG_LIVE_WATCH_CTRL_TOKEN || '',
    watchPid: process.env.AG_LIVE_WATCH_PID || null,
    watchMode: process.env.AG_LIVE_WATCH_MODE || null
  });
  const hasWatchControlBinding = Boolean(watchCtrlClient.watchPid && isLoopbackWatchControlUrl(process.env.AG_LIVE_WATCH_CTRL_URL || '') && String(process.env.AG_LIVE_WATCH_CTRL_TOKEN || '').trim());

  let checkTimer = null;
  let server = null;
  let requestHandler = null;
  let shuttingDown = false;
  let liveSessionInfo = null;
  const verifiedPageMap = new Map();
  let cdpBridgeMgr = null;
  const registerDynamicOrigin = (rawOrigin) => {
    const norm = normalizeLoopbackOrigin(rawOrigin);
    if (!norm) return;
    if (!currentOrigins.includes(norm)) {
      currentOrigins = [...currentOrigins, norm];
      if (liveSessionInfo) {
        liveSessionInfo = { ...liveSessionInfo, origins: currentOrigins };
        try { persistLiveStamp(liveSessionInfo); } catch { }
      }
    }
  };
  const shutdownGracefully = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.removeListener('SIGINT', shutdownGracefully);
    process.removeListener('SIGTERM', shutdownGracefully);
    try { cdpBridgeMgr?.closeAll?.(); } catch { }
    try { requestHandler?.dispose?.(); } catch { }
    try { closeLiveDashboardServer(); } catch { }
    verifiedPageMap.clear();
    if (checkTimer) {
      clearInterval(checkTimer);
      checkTimer = null;
    }
    const primaryStamp = path.join(getStateDir(), '.live-session.json');
    for (const candidateStamp of Array.from(new Set([stamp, primaryStamp]))) {
      try {
        if (fs.existsSync(candidateStamp)) {
          const cur = JSON.parse(fs.readFileSync(candidateStamp, 'utf8'));
          if (cur && cur.pid === process.pid) fs.unlinkSync(candidateStamp);
        }
      } catch { }
    }
    if (server) {
      try {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 500).unref();
      } catch {
        process.exit(0);
      }
    } else {
      process.exit(0);
    }
  };

  process.once('SIGINT', shutdownGracefully);
  process.once('SIGTERM', shutdownGracefully);

  cdpBridgeMgr = createCdpBridgeManager({
    secret,
    getPort: () => server?.address?.()?.port || 0,
    getCapabilities: () => ({
      ...LIVE_CAPABILITIES,
      restartHost: Boolean(hasWatchControlBinding && watchCtrlClient.isAvailable())
    }),
    registerOrigin: registerDynamicOrigin
  });

  requestHandler = createLiveRequestHandler({
    api,
    secret,
    getAllowedOrigins: () => currentOrigins,
    onShutdown: shutdownGracefully,
    startedAt: LIVE_HOST_STARTED_AT,
    cdpPort,
    isHostRestartSupported: hasWatchControlBinding ? () => watchCtrlClient.isAvailable() : null,
    requestHostRestart: hasWatchControlBinding ? (payload) => watchCtrlClient.requestRestart(payload) : null,
    getOpenWindowCount: () => activeWindowCount,
    getHostPid: () => watchHostPid,
    getRendererRpcFetcher: (origin) => cdpBridgeMgr.getRendererRpcFetcher(origin),
    getCdpSessionFetch: (origin) => cdpBridgeMgr.getCdpSessionFetch(origin),
    getCdpCsrfTokenResolver: (origin) => cdpBridgeMgr.getCdpCsrfTokenResolver(origin),
    hasCdpBridgeForOrigin: (origin) => cdpBridgeMgr.hasBridgeForOrigin(origin),
    isRemoteCdpOrigin: (origin) => cdpBridgeMgr.isRemoteOrigin(origin),
    onAttachCdpBridge: async (reqBody) => cdpBridgeMgr.attachPage({
      id: reqBody?.id,
      url: reqBody?.url,
      title: reqBody?.title,
      webSocketDebuggerUrl: reqBody?.webSocketDebuggerUrl,
      isRemote: reqBody?.isRemote === true
    }, { force: reqBody?.force === true }),
    cloudCodeProxy
  });
  server = http.createServer(requestHandler);

  const persistLiveStamp = (infoObj) => persistLiveSessionStamp(stamp, infoObj, { mode: 0o600 });

  server.listen(0, '127.0.0.1', () => {
    server.once('close', require('./meter-collector').startQuotaBoundaryClock(
      liveQuotaProbeOptions(() => api, () => currentOrigins, cdpBridgeMgr)
    ));
    server.once('close', require('./meter-collector').startQuotaAutoStartHost(
      liveQuotaProbeOptions(() => api, () => currentOrigins, cdpBridgeMgr, undefined, 'callQuotaAutoStart')
    ).dispose);
    const effectiveCaps = {
      ...LIVE_CAPABILITIES,
      restartHost: Boolean(hasWatchControlBinding && watchCtrlClient.isAvailable())
    };
    const info = {
      port: server.address().port,
      token: secret,
      pid: process.pid,
      origin: api.origin,
      origins: currentOrigins,
      ...(cdpPort ? { cdpPort } : {}),
      ...(hasWatchControlBinding ? { watchPid: watchCtrlClient.watchPid, watchMode: watchCtrlClient.watchMode } : {}),
      version: PROJECT_VERSION,
      hostBuildId: LIVE_HOST_BUILD_ID,
      backendSource: 'live-host',
      hasQuota: true,
      hasRuntimeInfo: true,
      hasTurnState: true,
      capabilities: Object.keys(effectiveCaps).filter(k => effectiveCaps[k]),
      startedAt: LIVE_HOST_STARTED_AT
    };
    liveSessionInfo = info;
    persistLiveStamp(info);
    console.log('Context Viewer local bridge ready on loopback port ' + info.port);
  });

  let misses = 0;
  let checkBusy = false;
  checkTimer = setInterval(async () => {
    if (shuttingDown || checkBusy) return;
    checkBusy = true;
    try {
      if (watchHostPid) {
        try { process.kill(watchHostPid, 0); } catch {
          shutdownGracefully();
          return;
        }
      }
      const cdpState = await inspectLiveCdpState(
        activeCdpPort
          ? { port: activeCdpPort, ...(strictCdpPort ? { strictPort: true } : {}) }
          : {}
      );
      if (cdpState.port) {
        activeCdpPort = cdpState.port;
      }
      if (cdpState.origins.length > 0) {
        activeWindowCount = Math.max(1, Array.isArray(cdpState.pages) && cdpState.pages.length > 0 ? cdpState.pages.length : cdpState.origins.length);
        const nextOrigins = convergeLiveOrigins(cdpState.origins, envOrigins);
        const originsChanged = nextOrigins.length !== currentOrigins.length || nextOrigins.some((o, i) => o !== currentOrigins[i]);
        currentOrigins = nextOrigins;
        if (liveSessionInfo) {
          liveSessionInfo = { ...liveSessionInfo, origins: currentOrigins };
          if (originsChanged) {
            try { persistLiveStamp(liveSessionInfo); } catch { }
          }
          const preSyncBridgePages = filterSelfOwnedCdpBridgePages(cdpState.pages, verifiedPageMap);
          try {
            await cdpBridgeMgr.syncPages(preSyncBridgePages);
          } catch { }
          const reinjectOut = await reinjectMissingCdpPagesIfNeeded(cdpState, liveSessionInfo, {
            stateDir: getStateDir(),
            bundleDir: DEFAULT_SOURCE_ROOT,
            strictPort: strictCdpPort,
            verifiedPageMap
          });
          try {
            detachForeignOwnedCdpBridgePages(cdpBridgeMgr, cdpState.pages, verifiedPageMap, reinjectOut);
          } catch { }
          if (preSyncBridgePages.length < cdpState.pages.length && reinjectOut && reinjectOut.reinjected) {
            try {
              await cdpBridgeMgr.syncPages(filterSelfOwnedCdpBridgePages(cdpState.pages, verifiedPageMap));
            } catch { }
          }
        }
        misses = 0;
        return;
      }
      if (cdpState.cdpPortAlive) {
        verifiedPageMap.clear();
        misses = 0;
        return;
      }
      if (envOrigins.length > 0) {
        const aliveResults = await Promise.all(envOrigins.map(o => probeOriginAlive(o)));
        if (aliveResults.some(Boolean)) {
          misses = 0;
          return;
        }
      }
      throw new Error('No live Antigravity origins available');
    } catch {
      if (++misses >= 6) {
        shutdownGracefully();
      }
    } finally {
      checkBusy = false;
    }
  }, 2500);
}

if (require.main === module) {
  startLiveHost().catch(e => { console.error(e.message); process.exitCode = 1; });
}

async function startEmbeddedLiveHost(options = {}) {
  const secret = crypto.randomBytes(32).toString('hex');
  const initialOrigins = Array.isArray(options.initialOrigins)
    ? options.initialOrigins.map(normalizeLoopbackOrigin).filter(Boolean)
    : [];
  let currentOrigins = initialOrigins.length ? Array.from(new Set(initialOrigins)) : [];
  let api = options.api || null;
  const refreshLsOrigins = async () => {
    try {
      const detected = await connect({ useSidecarEnv: true });
      if (detected?.origin) {
        api = detected;
        const norm = normalizeLoopbackOrigin(detected.origin);
        if (norm && !currentOrigins.includes(norm)) {
          currentOrigins = [norm, ...currentOrigins];
        }
      }
    } catch { }
  };
  if (!api) {
    await refreshLsOrigins();
    if (!api) {
      api = { origin: currentOrigins[0] || '', origins: currentOrigins };
    }
  }

  let server = null;
  let port = 0;
  let cdpBridgeMgr = null;
  let activeWindowCount = Math.max(1, currentOrigins.length);
  const getBridgeOrigin = () => `http://127.0.0.1:${port || 1}`;
  const registerDynamicOrigin = (rawOrigin) => {
    const norm = normalizeLoopbackOrigin(rawOrigin);
    if (!norm || norm === getBridgeOrigin()) return;
    if (!currentOrigins.includes(norm)) {
      currentOrigins = [...currentOrigins, norm];
    }
  };

  cdpBridgeMgr = createCdpBridgeManager({
    secret,
    getPort: () => port,
    backendSource: 'native-sidecar',
    getCapabilities: () => ({
      ...LIVE_CAPABILITIES,
      restartHost: true,
      nativePlugin: true,
      asarInstall: false
    }),
    registerOrigin: registerDynamicOrigin
  });

  const handler = createLiveRequestHandler({
    api,
    secret,
    getAllowedOrigins: () => {
      const list = [...currentOrigins, getBridgeOrigin()];
      return Array.from(new Set(list.filter(Boolean)));
    },
    startedAt: LIVE_HOST_STARTED_AT,
    cdpPort: options.cdpPort || null,
    getOpenWindowCount: () => activeWindowCount,
    getRendererRpcFetcher: (origin) => cdpBridgeMgr.getRendererRpcFetcher(origin),
    getCdpSessionFetch: (origin) => cdpBridgeMgr.getCdpSessionFetch(origin),
    getCdpCsrfTokenResolver: (origin) => cdpBridgeMgr.getCdpCsrfTokenResolver(origin),
    hasCdpBridgeForOrigin: (origin) => cdpBridgeMgr.hasBridgeForOrigin(origin),
    isRemoteCdpOrigin: (origin) => cdpBridgeMgr.isRemoteOrigin(origin),
    onAttachCdpBridge: async (reqBody) => cdpBridgeMgr.attachPage({
      id: reqBody?.id,
      url: reqBody?.url,
      title: reqBody?.title,
      webSocketDebuggerUrl: reqBody?.webSocketDebuggerUrl,
      isRemote: reqBody?.isRemote === true
    }, { force: reqBody?.force === true }),
    backendSource: 'native-sidecar',
    nativeSidecarMode: true,
    getBridgeOrigin,
    getNativeBridgeState: options.getNativeBridgeState || null,
    onSetNativeMountMode: options.onSetNativeMountMode || null,
    onConfigureLauncher: options.onConfigureLauncher || null,
    onRelaunchHost: options.onRelaunchHost || null,
    _hostGuardExec: options._hostGuardExec || null,
    _spawnExternal: options._spawnExternal || null,
    cloudCodeProxy: options.cloudCodeProxy || null,
    ...(typeof options._getPluginSettings === 'function' ? { _getPluginSettings: options._getPluginSettings } : {}),
    ...(typeof options._savePluginSettings === 'function' ? { _savePluginSettings: options._savePluginSettings } : {}),
    _configSyncStateDir: options._configSyncStateDir || null,
    _configSyncTransport: options._configSyncTransport || null,
    _startCliUiServer: options._startCliUiServer || null
  });

  await new Promise((resolve, reject) => {
    server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      server.once('close', require('./meter-collector').startQuotaBoundaryClock(
        liveQuotaProbeOptions(() => api, () => currentOrigins, cdpBridgeMgr, getBridgeOrigin)
      ));
      server.once('close', require('./meter-collector').startQuotaAutoStartHost(
        liveQuotaProbeOptions(() => api, () => currentOrigins, cdpBridgeMgr, getBridgeOrigin, 'callQuotaAutoStart')
      ).dispose);
      resolve();
    });
  });

  const invokeLocal = async (routePath, body = {}, originOverride = null) => {
    if (currentOrigins.length === 0 && !originOverride && !process.env.NODE_TEST_CONTEXT && process.env.AG_METER_TEST_MODE !== '1') {
      await refreshLsOrigins();
    }
    return await new Promise((resolve, reject) => {
      const cleanRoute = String(routePath || '').startsWith('/') ? String(routePath) : `/${routePath}`;
      const lsOrigin = normalizeLoopbackOrigin(originOverride) || currentOrigins[0] || null;
      const bodyWithOrigin = (body && typeof body === 'object' && !Array.isArray(body))
        ? (lsOrigin && !body.origin ? { ...body, origin: lsOrigin } : body)
        : {};
      const payload = JSON.stringify(bodyWithOrigin);
      const authOrigin = lsOrigin || getBridgeOrigin();
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: cleanRoute,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Origin': authOrigin,
          'X-AG-Context-Token': secret
        }
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve(JSON.parse(text || '{}'));
          } catch {
            resolve({ ok: res.statusCode === 200, statusCode: res.statusCode, raw: text });
          }
        });
      });
      const embeddedTimeoutMs = cleanRoute === '/apply-update'
        ? 300000
        : (cleanRoute === '/accounts-action'
          ? 130000
          : (cleanRoute === '/community-upload-image'
            ? 35000
            : (cleanRoute === '/config-sync-run' ? 30000 : 15000)));
      req.setTimeout(embeddedTimeoutMs, () => { req.destroy(); reject(new Error(`Embedded live-host timeout: ${cleanRoute}`)); });
      req.on('error', reject);
      req.end(payload);
    });
  };

  return {
    port,
    token: secret,
    getOrigins: () => [...currentOrigins],
    registerOrigin: registerDynamicOrigin,
    setWindowCount: (n) => { activeWindowCount = Math.max(1, Number(n) || 1); },
    getLiveInfo: (extra = {}) => ({
      port,
      token: secret,
      pid: process.pid,
      origin: currentOrigins[0] || getBridgeOrigin(),
      origins: [...currentOrigins, getBridgeOrigin()],
      version: PROJECT_VERSION,
      hostBuildId: LIVE_HOST_BUILD_ID,
      backendSource: 'native-sidecar',
      nativePlugin: true,
      hasQuota: true,
      hasRuntimeInfo: true,
      hasTurnState: true,
      ...extra
    }),
    cdpBridgeMgr,
    broadcastQuotaSnapshot: (payload) => cdpBridgeMgr.broadcastQuotaSnapshot(payload),
    invokeLocal,
    async stop() {
      try { cdpBridgeMgr?.closeAll?.(); } catch { }
      try { handler?.dispose?.(); } catch { }
      try { await closeLiveDashboardServer(); } catch { }
      if (server) {
        const srv = server;
        server = null;
        await new Promise((resolve) => {
          try {
            srv.close(() => resolve());
            if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
          } catch {
            resolve();
          }
        });
      }
    }
  };
}

module.exports = {
  ALLOWED_ROUTES,
  LIVE_CAPABILITIES,
  LIVE_HOST_BUILD_ID,
  fetchGeminiResetAnnouncementStatus,
  previewConfigBundleNonBlocking,
  isExternalOpenBlockedInTestMode,
  isLoopbackHostname,
  isLoopbackHost: isLoopbackHostname,
  resolveLoopbackOriginTarget,
  stripRouteQueryAndHash,
  isLoopbackWatchControlUrl,
  normalizeBrowserWsPath,
  formatWsLoopbackHost,
  parseDevToolsActivePortFile,
  resolveBrowserWsEndpointForPort,
  rememberBrowserWsEndpoint,
  clearBrowserWsEndpointCacheForTest,
  isLoopbackDebuggerWsUrl,
  isLoopbackWsUrl: isLoopbackDebuggerWsUrl,
  parsePageTargetFromDebuggerWsUrl,
  isIgnoredCdpTargetUrl,
  isIgnoredCdpPageTarget,
  isWorkbenchCdpUrl,
  isWorkbenchCdpPageTarget,
  filterWorkbenchCdpPages,
  isCdpEvaluateTimeoutError,
  buildFrozenPageDiagnosticMessage,
  createFrozenPageLiveError,
  createBrowserSessionCdpClient,
  createPageCdpClientWithBrowserFallback,
  fetchCdpJsonListOnPort,
  fetchCdpTargetsViaBrowserWs,
  discoverCdpTargetsWithBrowserFallback,
  openCdpClientWithTimeout,
  callCdpWithTimeout,
  evaluateCdpValueWithTimeout,
  hasAllowedLoopbackOrigin,
  detectRunningHostProxyArgs,
  closeLiveDashboardServer,
  isLiveHostTargetVersionAtLeast,
  buildLiveRuntimeModulesMeta,
  createWatchRestartClient,
  isRemoteSshPageTarget,
  buildCdpTransportBootstrapScript,
  extractCdpTargetBridgeId,
  filterSelfOwnedCdpBridgePages,
  detachForeignOwnedCdpBridgePages,
  buildCdpRendererQuotaRpcScript,
  buildCdpSessionFetchScript,
  createCdpBridgeManager,
  createLiveRequestHandler,
  resolveRecordCallsAttributionOptions,
  discoverCdpPageOrigins,
  filterOwnedCdpPages,
  parseInitialOriginsEnv,
  convergeLiveOrigins,
  inspectLiveCdpState,
  isExternalWatchDaemonRunning,
  inspectPageInjectionState,
  evaluatePageNeedsReinject,
  probeLiveHostOwnerHealth,
  reinjectMissingCdpPagesIfNeeded,
  resolveLiveHostCdpPort,
  persistLiveSessionStamp,
  startLiveHost,
  startEmbeddedLiveHost
};
