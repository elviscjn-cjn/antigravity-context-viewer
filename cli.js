#!/usr/bin/env node
'use strict';
process.noAsar = true;

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, execFileSync } = require('child_process');
const LIB_DIR = fs.existsSync(path.join(__dirname, 'lib', 'meter-core.js')) ? path.join(__dirname, 'lib') : __dirname;
const resolveLibModule = (modName) => path.join(LIB_DIR, modName);
const resolveBundleLibFile = (baseDir, filename) => {
  const flatPath = path.join(baseDir, filename);
  if (fs.existsSync(flatPath)) return flatPath;
  const libPath = path.join(baseDir, 'lib', filename);
  return fs.existsSync(libPath) ? libPath : flatPath;
};
const {
  loadAsarEngine,
  getStateDir,
  getAppDataDir,
  isIsolatedTestPath,
  resolveAsarTarget,
  computeAsarTargetKey,
  normalizeTargetPathForCompare
} = require(resolveLibModule('asar-engine'));
const { inspectMacAsarIntegrity } = require(resolveLibModule('macos-binary-utils'));
const { discoverAntigravityCdp, createCdpClient, parseExplicitPort, normalizeLoopbackOrigin, HANS_CANDIDATE_PORTS } = require(resolveLibModule('local-api'));
const {
  install,
  findAsarPath,
  tryHotInject,
  tryHotInjectDetailed,
  probeLiveHostRuntimeInfo,
  shutdownLiveHostGracefully,
  extractAsarFile,
  getRendererBuildId,
  getHostCoreBuildId,
  getWatchBundleBuildId
} = require(resolveLibModule('install'));
const { restore, tryHotDispose } = require(resolveLibModule('restore'));
const { resolvePython, syncLiveRuntimeBundle, getStagedLiveRuntime, OFFICIAL_REPO } = require(resolveLibModule('meter-collector'));
const { compareVersions } = require(resolveLibModule('meter-core'));
const { renameFileWithTransientRetrySync, unlinkTempWithDeferredRetry } = require(resolveLibModule('meter-storage'));
const { PROJECT_VERSION } = require(resolveLibModule('modules-config'));
const { redactProxyUrl } = require(resolveLibModule('meter-proxy'));
const { analyzeBinary, analyzeBinaryAsync, applyUnlock, restoreUnlock, detectCliBinary, AUTHOR_INFO } = require(resolveLibModule('meter-context-unlock'));
const {
  isAllowedPluginIframeUrl,
  buildEmptyRuntimeI18nProbe,
  resolveRuntimeChineseConfig,
  buildRuntimeI18nBundle,
  injectRuntimeI18nIntoTargets,
  probeRuntimeI18nTargets
} = require(resolveLibModule('live-i18n'));
const {
  parseDevToolsActivePortFile,
  filterWorkbenchCdpPages,
  discoverCdpTargetsWithBrowserFallback,
  createPageCdpClientWithBrowserFallback,
  openCdpClientWithTimeout,
  evaluateCdpValueWithTimeout,
  isCdpEvaluateTimeoutError,
  buildFrozenPageDiagnosticMessage,
  createFrozenPageLiveError
} = require(resolveLibModule('live-host'));

const asar = loadAsarEngine();

function attachDetachedSpawnSafely(child, onError = null) {
  if (!child || typeof child !== 'object') return child;
  if (typeof child.on === 'function') {
    child.on('error', (err) => {
      if (typeof onError === 'function') {
        try { onError(err); } catch {}
      }
    });
  }
  if (typeof child.unref === 'function') {
    try { child.unref(); } catch {}
  }
  return child;
}

function isLiveRuntimeI18nActive(snap) {
  if (!snap || typeof snap !== 'object') return false;
  return Boolean(snap.runtimeI18nActive ?? snap.i18nActive);
}

const STATUSLINE_STDIN_MAX_BYTES = 64 * 1024;

function isCompleteJsonObjectText(text) {
  if (typeof text !== 'string' || !text) return false;
  let started = false;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!started) {
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\ufeff') continue;
      if (ch !== '{') return false;
      started = true;
      depth = 1;
      continue;
    }
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return true;
    }
  }
  return false;
}

function readStatuslineStdinJson(stdinStream = process.stdin, options = {}) {
  const maxBytes = Number.isInteger(options.maxBytes) && options.maxBytes > 0
    ? options.maxBytes
    : STATUSLINE_STDIN_MAX_BYTES;
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : 120;
  if (!stdinStream || stdinStream.isTTY) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    let exceeded = false;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof stdinStream.removeListener === 'function') {
        stdinStream.removeListener('data', onData);
        stdinStream.removeListener('end', onEnd);
        stdinStream.removeListener('error', onError);
      }
      try {
        if (typeof stdinStream.pause === 'function') stdinStream.pause();
      } catch {}
      resolve(value);
    };

    const tryParseCurrent = () => {
      if (exceeded || totalBytes === 0) return null;
      const raw = Buffer.concat(chunks, totalBytes).toString('utf8').trim();
      if (!raw || !raw.startsWith('{')) return null;
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    };

    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      if (totalBytes + buf.length > maxBytes) {
        exceeded = true;
        finish(null);
        return;
      }
      chunks.push(buf);
      totalBytes += buf.length;
      const decoded = Buffer.concat(chunks, totalBytes).toString('utf8');
      if (isCompleteJsonObjectText(decoded)) {
        const parsed = tryParseCurrent();
        if (parsed) {
          finish(parsed);
        }
      }
    };

    const onEnd = () => {
      finish(tryParseCurrent());
    };

    const onError = () => {
      finish(null);
    };

    const timer = setTimeout(() => {
      finish(tryParseCurrent());
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    stdinStream.on('data', onData);
    stdinStream.on('end', onEnd);
    stdinStream.on('error', onError);
    if (typeof stdinStream.resume === 'function') stdinStream.resume();
  });
}

function isPidAliveForUser(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch {
    return false;
  }
}

function getWatchPidPath(stateDir = null) {
  return path.join(stateDir || getStateDir(), 'watch.pid');
}

function getWatchMetaPath(stateDir = null) {
  return path.join(stateDir || getStateDir(), 'watch-meta.json');
}

function writePrivateJsonAtomicSync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fsImpl = opts.fs || fs;
  const resolved = path.resolve(String(targetPath));
  const dir = path.dirname(resolved);
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);
  const indent = opts.indent !== undefined ? opts.indent : 2;
  const serialized = (indent === null ? JSON.stringify(data) : JSON.stringify(data, null, indent)) + (opts.trailingNewline === false ? '' : '\n');
  fsImpl.mkdirSync(dir, { recursive: true });
  try {
    fsImpl.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    if (typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(tmpPath, 0o600); } catch {}
    }
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, opts);
    return { ok: true, path: resolved };
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    throw err;
  }
}

function readWatchMetaInfo(stateDir = null) {
  const metaPath = getWatchMetaPath(stateDir);
  try {
    if (!fs.existsSync(metaPath)) return null;
    const raw = fs.readFileSync(metaPath, 'utf8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      pid: Number.isInteger(Number(parsed.pid)) && Number(parsed.pid) > 0 ? Number(parsed.pid) : null,
      script: typeof parsed.script === 'string' ? parsed.script : null,
      version: typeof parsed.version === 'string' ? parsed.version : null,
      repo: typeof parsed.repo === 'string' ? parsed.repo : null,
      buildId: typeof parsed.buildId === 'string' ? parsed.buildId : null,
      rendererBuildId: typeof parsed.rendererBuildId === 'string' ? parsed.rendererBuildId : null,
      hostBuildId: typeof parsed.hostBuildId === 'string' ? parsed.hostBuildId : null,
      rendererMtimeMs: Number.isFinite(parsed.rendererMtimeMs) ? parsed.rendererMtimeMs : null,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
    };
  } catch {
    return null;
  }
}

function readWatchLockInfo(stateDir = null) {
  const pidPath = getWatchPidPath(stateDir);
  try {
    if (!fs.existsSync(pidPath)) return null;
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const n = Number(parsed?.pid);
      if (!Number.isInteger(n) || n <= 0) return null;
      return {
        pid: n,
        format: 'json',
        script: typeof parsed.script === 'string' ? parsed.script : null,
        version: typeof parsed.version === 'string' ? parsed.version : null,
        repo: typeof parsed.repo === 'string' ? parsed.repo : null,
        buildId: typeof parsed.buildId === 'string' ? parsed.buildId : null,
        rendererBuildId: typeof parsed.rendererBuildId === 'string' ? parsed.rendererBuildId : null
      };
    }
    const n = parseInt(raw, 10);
    if (!Number.isInteger(n) || n <= 0) return null;
    return { pid: n, format: 'legacy', script: null, version: null, repo: null, buildId: null, rendererBuildId: null };
  } catch {
    return null;
  }
}

function readWatchPid(stateDir = null) {
  const info = readWatchLockInfo(stateDir);
  return info ? info.pid : null;
}

function inspectProcessCommandPosix(pid, customInspector = null) {
  if (typeof customInspector === 'function') {
    try { return String(customInspector(pid) || ''); } catch { return ''; }
  }
  if (process.platform === 'win32') return '';
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function shouldTakeOverWatchLock(lockInfo, options = {}) {
  if (!lockInfo || !lockInfo.pid) return false;
  const expectedScript = path.resolve(options.watchScript || __filename);
  const expectedVersion = options.expectedVersion || PROJECT_VERSION;
  const expectedRepo = options.expectedRepo || OFFICIAL_REPO;
  const hasExplicitBuildId = options.expectedBuildId !== undefined;
  const expectedBuildId = hasExplicitBuildId
    ? options.expectedBuildId
    : (options.expectedBundleBuildId !== undefined
      ? options.expectedBundleBuildId
      : getWatchBundleBuildId(options.bundleDir || null));

  if (lockInfo.format === 'json') {
    const sameScript = Boolean(lockInfo.script && path.resolve(lockInfo.script) === expectedScript);
    const sameVersion = lockInfo.version === expectedVersion;
    const sameRepo = lockInfo.repo === expectedRepo;
    const sameBuildId = !expectedBuildId || lockInfo.buildId === expectedBuildId;
    if (!(sameScript && sameVersion && sameRepo && sameBuildId)) {
      return true;
    }
    if (!hasExplicitBuildId && options.stateDir && options.requireWatchMeta !== false) {
      const meta = readWatchMetaInfo(options.stateDir);
      if (!meta) return true;
      if (meta.pid && Number(meta.pid) !== Number(lockInfo.pid)) return true;
      if (expectedBuildId && meta.buildId !== expectedBuildId) return true;
    }
    return false;
  }

  if (process.platform !== 'win32' || typeof options._inspectProcessCommand === 'function') {
    const cmd = inspectProcessCommandPosix(lockInfo.pid, options._inspectProcessCommand);
    if (!cmd) return false;
    if (cmd.includes('cli.js') && cmd.includes('watch')) {
      return !cmd.includes(expectedScript) || Boolean(expectedBuildId);
    }
  }
  return false;
}

async function terminateProcessGracefully(pid, graceMs = 2000) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n === process.pid) return false;
  if (!isPidAliveForUser(n)) return false;
  try {
    process.kill(n, 'SIGTERM');
  } catch {
    return false;
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!isPidAliveForUser(n)) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  if (isPidAliveForUser(n)) {
    try { process.kill(n, 'SIGKILL'); } catch {}
  }
  return true;
}

async function stopLiveBridge(options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const statePath = path.join(stateDir, '.live-session.json');
  const legacyPath = path.join(__dirname, '.live-session.json');
  let stopped = false;
  let stoppedPid = null;
  for (const liveFile of Array.from(new Set([statePath, legacyPath]))) {
    if (!fs.existsSync(liveFile)) continue;
    try {
      const info = JSON.parse(fs.readFileSync(liveFile, 'utf8'));
      if (info && info.pid) {
        await shutdownLiveHostGracefully(info);
        stopped = true;
        stoppedPid = info.pid;
      }
    } catch {}
    try { if (fs.existsSync(liveFile)) fs.unlinkSync(liveFile); } catch {}
  }
  return { stopped, pid: stoppedPid };
}

const DEFAULT_MANUAL_CDP_PORT = (Array.isArray(HANS_CANDIDATE_PORTS) && HANS_CANDIDATE_PORTS[0]) || 58321;

function resolveAntigravityHostTarget(customPath = null, options = {}) {
  if (options && options._hostTarget) return options._hostTarget;
  const platform = (options && options.platform) || process.platform;
  let asarPath = null;
  try { asarPath = findAsarPath(customPath); } catch {}
  if (!asarPath) {
    return {
      platform,
      asarPath: null,
      appBundlePath: platform === 'darwin' ? '/Applications/Antigravity.app' : null,
      execPath: platform === 'win32' ? 'Antigravity.exe' : 'antigravity'
    };
  }
  if (platform === 'darwin') {
    const bundleCandidate = path.resolve(asarPath, '..', '..', '..');
    const isAppBundle = bundleCandidate.toLowerCase().endsWith('.app');
    const appBundlePath = isAppBundle ? bundleCandidate : null;
    let exeName = isAppBundle ? path.basename(bundleCandidate, '.app') : 'Antigravity';
    if (appBundlePath) {
      try {
        const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
        if (fs.existsSync(plistPath)) {
          const plistRaw = fs.readFileSync(plistPath, 'utf8');
          const m = plistRaw.match(/<key>\s*CFBundleExecutable\s*<\/key>\s*<string>\s*([^<\s][^<]*?)\s*<\/string>/);
          if (m && m[1]) exeName = m[1].trim();
        }
      } catch {}
    }
    const execPath = appBundlePath
      ? path.join(appBundlePath, 'Contents', 'MacOS', exeName)
      : path.resolve(asarPath, '..', '..', 'MacOS', exeName);
    return { platform, asarPath, appBundlePath, execPath };
  }
  const installDir = path.resolve(asarPath, '..', '..');
  if (platform === 'win32') {
    const candidates = ['Antigravity.exe', 'antigravity.exe'].map(n => path.join(installDir, n));
    const execPath = candidates.find(p => fs.existsSync(p)) || candidates[0];
    return { platform, asarPath, appBundlePath: null, execPath };
  }
  const candidates = ['antigravity', 'Antigravity'].map(n => path.join(installDir, n));
  const execPath = candidates.find(p => fs.existsSync(p)) || candidates[0];
  return { platform, asarPath, appBundlePath: null, execPath };
}

function formatDirectMacCdpLaunchCommand(target = null, port = DEFAULT_MANUAL_CDP_PORT) {
  const exe = target?.execPath || '/Applications/Antigravity.app/Contents/MacOS/Antigravity';
  return `"${exe}" --remote-debugging-port=${port}`;
}

function formatManualCdpLaunchCommand(target = null, port = DEFAULT_MANUAL_CDP_PORT) {
  const platform = target?.platform || process.platform;
  if (platform === 'darwin') {
    const appRef = target?.appBundlePath || '/Applications/Antigravity.app';
    return appRef === '/Applications/Antigravity.app'
      ? `open -a Antigravity --args --remote-debugging-port=${port}`
      : `open -a "${appRef}" --args --remote-debugging-port=${port}`;
  }
  if (platform === 'win32') {
    const exe = target?.execPath || 'Antigravity.exe';
    return `& "${exe}" --remote-debugging-port=${port}`;
  }
  const exe = target?.execPath || 'antigravity';
  return `"${exe}" --remote-debugging-port=${port}`;
}

function buildManualCdpRestartGuidance(customPath = null, options = {}) {
  const port = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT) || DEFAULT_MANUAL_CDP_PORT;
  const target = resolveAntigravityHostTarget(customPath, options);
  const cmd = formatManualCdpLaunchCommand(target, port);
  const effectivePlatform = target?.platform || options.platform || process.platform;
  const persistHint = effectivePlatform === 'darwin'
    ? '   或使用带受控重启的免改盘守护：node cli.js watch --persistent --live-only --relaunch（如需改盘免 CDP 端口，请使用 node cli.js install --force-mac-asar，签名将变为 adhoc）'
    : '   或改用持久化安装（免 CDP 调试端口）：node cli.js install';
  return {
    port,
    command: cmd,
    lines: [
      '检测到 Antigravity 客户端正在运行，但未开启 CDP 远程调试端口（v2.33.0+ 默认关闭）。',
      '   为避免中断当前会话与未保存状态，插件不会自动结束您的客户端进程。',
      '   请手动完全退出 Antigravity（macOS 按 Cmd + Q / Windows 右键托盘退出 / Linux 请完全关闭客户端窗口与进程），然后使用以下命令重新启动：',
      `   ${cmd}`,
      persistHint
    ]
  };
}

const DEFAULT_LAUNCH_CDP_PORT = DEFAULT_MANUAL_CDP_PORT;

function isRunningInsideAntigravitySession(env = process.env) {
  if (!env || typeof env !== 'object') return false;
  return Boolean(
    env.ANTIGRAVITY_AGENT ||
    env.ANTIGRAVITY_CONVERSATION_ID ||
    env.ANTIGRAVITY_LS_ADDRESS ||
    env.ANTIGRAVITY_VSCODE_HOST ||
    env.ANTIGRAVITY_CLI_ALIAS
  );
}

function listWindowsProcessesByImageName(exeBase, options = {}) {
  if (options && typeof options._listWindowsProcesses === 'function') {
    return options._listWindowsProcesses(exeBase);
  }
  const safeName = String(exeBase || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeName) return null;
  try {
    const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || process.env.WINDIR || 'C:\\Windows';
    const sysPs = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const psExe = fs.existsSync(sysPs) ? sysPs : 'powershell.exe';
    const psScript = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      `$list = @(Get-CimInstance Win32_Process -Filter "Name='${safeName}'" | ForEach-Object {`,
      "  $ts = $null",
      "  if ($_.CreationDate) { try { $ts = [int64]([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } catch {} }",
      "  [PSCustomObject]@{ pid = [int]$_.ProcessId; executablePath = $_.ExecutablePath; commandLine = $_.CommandLine; creationDateMs = $ts }",
      "})",
      "if ($list.Count -eq 0) { Write-Output '[]' } else { $list | ConvertTo-Json -Compress -Depth 3 }"
    ].join('\n');
    const out = execFileSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      timeout: options.timeoutMs || 4000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const raw = String(out || '').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
  } catch {
    return null;
  }
}

function inspectWindowsTargetHostProcesses(customPath = null, options = {}) {
  let target = null;
  try {
    target = resolveAntigravityHostTarget(customPath, options);
  } catch {
    return { ok: false, running: false, pids: [], mainPids: [], hasUpdatedFlag: false, newestMainAgeMs: null, execPath: null };
  }
  if (!target || !target.execPath) {
    return { ok: false, running: false, pids: [], mainPids: [], hasUpdatedFlag: false, newestMainAgeMs: null, execPath: null };
  }
  const exeBase = path.basename(target.execPath);
  const hasDir = path.dirname(target.execPath) !== '.' && path.dirname(target.execPath) !== '';
  const expectedNorm = hasDir ? normalizeTargetPathForCompare(target.execPath) : null;
  const procs = listWindowsProcessesByImageName(exeBase, options);
  if (procs === null) {
    return { ok: false, running: false, pids: [], mainPids: [], hasUpdatedFlag: false, newestMainAgeMs: null, execPath: target.execPath };
  }
  const matched = procs.filter(p => {
    if (!p) return false;
    const cmd = String(p.commandLine || '');
    if (/(?:^|\s)--import=|sidecar_sdk|ELECTRON_RUN_AS_NODE/i.test(cmd)) {
      return false;
    }
    if (expectedNorm) {
      if (!p.executablePath) return false;
      return normalizeTargetPathForCompare(p.executablePath) === expectedNorm;
    }
    return true;
  });
  const nowMs = typeof options._now === 'function' ? options._now() : Date.now();
  const pids = [];
  const mainPids = [];
  const mainProcesses = [];
  let hasUpdatedFlag = false;
  let newestMainAgeMs = null;
  let newestMainCreationMs = null;
  for (const p of matched) {
    const pid = Number(p.pid);
    if (Number.isInteger(pid) && pid > 0) pids.push(pid);
    const cmd = String(p.commandLine || '');
    const isChildHelper = /--type=/i.test(cmd);
    if (!isChildHelper) {
      if (Number.isInteger(pid) && pid > 0) {
        mainPids.push(pid);
        mainProcesses.push({
          pid,
          creationDateMs: Number.isFinite(Number(p.creationDateMs)) ? Number(p.creationDateMs) : null
        });
      }
      if (/(?:^|\s)--updated(?:\s|$)/i.test(cmd)) {
        hasUpdatedFlag = true;
      }
      if (Number.isFinite(Number(p.creationDateMs))) {
        const createdMs = Number(p.creationDateMs);
        const age = Math.max(0, nowMs - createdMs);
        if (newestMainAgeMs === null || age < newestMainAgeMs) {
          newestMainAgeMs = age;
          newestMainCreationMs = createdMs;
        }
      }
    }
  }
  return {
    ok: true,
    running: matched.length > 0,
    pids,
    mainPids,
    mainProcesses,
    hasUpdatedFlag,
    newestMainAgeMs,
    newestMainCreationMs,
    execPath: target.execPath
  };
}

function inspectHostMainProcessIdentity(customPath = null, options = {}) {
  if (options && typeof options._inspectHostProcessIdentity === 'function') {
    const injected = options._inspectHostProcessIdentity(customPath, options);
    if (!injected || typeof injected !== 'object') {
      return { ok: false, pid: null, startTime: null, processKey: null, reason: 'missing_start_time' };
    }
    const pid = Number(injected.pid);
    const startTime = injected.startTime != null ? String(injected.startTime).trim() : '';
    if (!injected.ok || !Number.isInteger(pid) || pid <= 0 || !startTime) {
      return {
        ok: false,
        pid: Number.isInteger(pid) && pid > 0 ? pid : null,
        startTime: startTime || null,
        processKey: null,
        reason: injected.reason || 'missing_start_time'
      };
    }
    return {
      ok: true,
      pid,
      startTime,
      processKey: injected.processKey || `${pid}:${startTime}`
    };
  }

  let target = null;
  try {
    target = resolveAntigravityHostTarget(customPath, options);
  } catch {}
  const platform = target?.platform || options.platform || process.platform;

  if (platform === 'win32') {
    const snap = inspectWindowsTargetHostProcesses(customPath, options);
    if (!snap || !snap.ok || !snap.running || !Array.isArray(snap.mainProcesses) || snap.mainProcesses.length === 0) {
      return { ok: false, pid: null, startTime: null, processKey: null, reason: 'not_running' };
    }
    const sorted = [...snap.mainProcesses].sort((a, b) => a.pid - b.pid);
    const primary = sorted.find(p => Number.isFinite(p.creationDateMs)) || sorted[0];
    if (!primary || !Number.isInteger(primary.pid) || primary.pid <= 0 || !Number.isFinite(primary.creationDateMs)) {
      return {
        ok: false,
        pid: primary && Number.isInteger(primary.pid) ? primary.pid : null,
        startTime: null,
        processKey: null,
        reason: 'missing_start_time'
      };
    }
    const startTime = String(primary.creationDateMs);
    return { ok: true, pid: primary.pid, startTime, processKey: `${primary.pid}:${startTime}` };
  }

  const execFileRunner = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  let psOut = '';
  try {
    psOut = String(execFileRunner('ps', ['-ax', '-o', 'pid=,lstart=,command='], {
      encoding: 'utf8',
      timeout: options.timeoutMs || 3000,
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
      stdio: ['ignore', 'pipe', 'ignore']
    }) || '');
  } catch {
    return { ok: false, pid: null, startTime: null, processKey: null, reason: 'missing_start_time' };
  }

  const expectedExec = target?.execPath ? String(target.execPath).toLowerCase() : '';
  const expectedBundle = target?.appBundlePath ? `${String(target.appBundlePath).toLowerCase()}/contents/macos/` : '';
  const matches = [];
  for (const rawLine of psOut.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^(\d+)\s+([A-Z][a-z]{2}\s+[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const startTime = m[2].replace(/\s+/g, ' ').trim();
    const cmd = m[3];
    const cmdLower = cmd.toLowerCase();
    if (!Number.isInteger(pid) || pid <= 0 || !startTime) continue;
    if (/--type=|helper\b|sidecar_sdk|--import=|electron_run_as_node/i.test(cmd)) continue;

    let isTarget = false;
    if (expectedExec && cmdLower.includes(expectedExec)) {
      isTarget = true;
    } else if (expectedBundle && cmdLower.includes(expectedBundle)) {
      isTarget = true;
    } else if (!expectedExec && /(?:^|\/)antigravity(?:\s|$)/i.test(cmd)) {
      isTarget = true;
    }
    if (isTarget) {
      matches.push({ pid, startTime });
    }
  }
  if (matches.length === 0) {
    return { ok: false, pid: null, startTime: null, processKey: null, reason: 'missing_start_time' };
  }
  matches.sort((a, b) => a.pid - b.pid);
  const chosen = matches[0];
  return {
    ok: true,
    pid: chosen.pid,
    startTime: chosen.startTime,
    processKey: `${chosen.pid}:${chosen.startTime}`
  };
}

function collectOwnedSidecarDescendants(mainPids, allProcesses = []) {
  const mainSet = new Set(
    (Array.isArray(mainPids) ? mainPids : [])
      .map(n => Number(n))
      .filter(n => Number.isInteger(n) && n > 0)
  );
  if (mainSet.size === 0 || !Array.isArray(allProcesses) || allProcesses.length === 0) {
    return [];
  }
  const byPid = new Map();
  for (const p of allProcesses) {
    const pid = Number(p?.pid);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    byPid.set(pid, {
      pid,
      parentPid: Number(p?.parentPid || 0),
      name: String(p?.name || ''),
      commandLine: String(p?.commandLine || ''),
      creationDateMs: Number.isFinite(Number(p?.creationDateMs)) ? Number(p.creationDateMs) : null
    });
  }

  const lsOwnerMap = new Map();
  for (const p of byPid.values()) {
    if (mainSet.has(p.parentPid) && /^language_server(?:\.exe)?$/i.test(p.name)) {
      lsOwnerMap.set(p.pid, p.parentPid);
    }
  }
  if (lsOwnerMap.size === 0) return [];

  const wrapperOwnerMap = new Map();
  const wrapperItems = [];
  for (const p of byPid.values()) {
    if (lsOwnerMap.has(p.parentPid) && /^cmd(?:\.exe)?$/i.test(p.name) && /agy-node|sidecar_sdk|--import=/i.test(p.commandLine)) {
      const mainPid = lsOwnerMap.get(p.parentPid);
      wrapperOwnerMap.set(p.pid, { lsPid: p.parentPid, mainPid });
      wrapperItems.push({ ...p, lsPid: p.parentPid, mainPid, role: 'wrapper_cmd' });
    }
  }

  const sidecarItems = [];
  for (const p of byPid.values()) {
    if (wrapperOwnerMap.has(p.pid)) continue;
    if (!/(?:^|\s)--import=|sidecar_sdk/i.test(p.commandLine)) continue;
    if (wrapperOwnerMap.has(p.parentPid)) {
      const owner = wrapperOwnerMap.get(p.parentPid);
      sidecarItems.push({ ...p, lsPid: owner.lsPid, mainPid: owner.mainPid, role: 'sidecar' });
    } else if (lsOwnerMap.has(p.parentPid)) {
      sidecarItems.push({ ...p, lsPid: p.parentPid, mainPid: lsOwnerMap.get(p.parentPid), role: 'sidecar' });
    }
  }

  return [...sidecarItems, ...wrapperItems];
}

function filterVerifiedOrphanSidecars(recorded = [], currentProcesses = []) {
  if (!Array.isArray(recorded) || recorded.length === 0 || !Array.isArray(currentProcesses) || currentProcesses.length === 0) {
    return [];
  }
  const liveByPid = new Map();
  for (const p of currentProcesses) {
    const pid = Number(p?.pid);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    liveByPid.set(pid, {
      pid,
      parentPid: Number(p?.parentPid || 0),
      name: String(p?.name || ''),
      commandLine: String(p?.commandLine || ''),
      creationDateMs: Number.isFinite(Number(p?.creationDateMs)) ? Number(p.creationDateMs) : null
    });
  }
  const verified = [];
  for (const rec of recorded) {
    if (!rec) continue;
    const pid = Number(rec.pid);
    const mainPid = Number(rec.mainPid);
    const lsPid = Number(rec.lsPid);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    if ((Number.isInteger(mainPid) && mainPid > 0 && liveByPid.has(mainPid))
      || (Number.isInteger(lsPid) && lsPid > 0 && liveByPid.has(lsPid))) {
      continue;
    }
    const cur = liveByPid.get(pid);
    if (!cur) continue;
    if (rec.creationDateMs === null || cur.creationDateMs === null) continue;
    if (Math.abs(cur.creationDateMs - rec.creationDateMs) > 1000) continue;
    const recCmd = String(rec.commandLine || '').trim();
    const curCmd = String(cur.commandLine || '').trim();
    if (!recCmd || recCmd !== curCmd) continue;
    if (!/sidecar_sdk|--import=|agy-node/i.test(curCmd)) continue;
    verified.push(rec);
  }
  return verified;
}

function listWindowsHostTreeProcesses(options = {}) {
  if (typeof options._listProcessTree === 'function') {
    return options._listProcessTree();
  }
  if (process.platform !== 'win32') return [];
  try {
    const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || process.env.WINDIR || 'C:\\Windows';
    const sysPs = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const psExe = fs.existsSync(sysPs) ? sysPs : 'powershell.exe';
    const psCmd = [
      '$items = @(Get-CimInstance Win32_Process -Filter "Name=\'Antigravity.exe\' OR Name=\'language_server.exe\' OR Name=\'cmd.exe\'" -ErrorAction SilentlyContinue | ForEach-Object {',
      '  $ts = $null; if ($_.CreationDate) { $ts = [int64][DateTimeOffset]$_.CreationDate.ToUniversalTime().ToUnixTimeMilliseconds() }',
      '  [PSCustomObject]@{ pid=[int]$_.ProcessId; parentPid=[int]$_.ParentProcessId; name=[string]$_.Name; commandLine=[string]$_.CommandLine; creationDateMs=$ts }',
      '})',
      '$items | ConvertTo-Json -Compress -Depth 3'
    ].join('; ');
    const out = execFileSync(psExe, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psCmd], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const trimmed = String(out || '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function stopVerifiedOrphanSidecars(verifiedItems = [], options = {}) {
  if (!Array.isArray(verifiedItems) || verifiedItems.length === 0) return [];
  if (typeof options._stopVerifiedSidecarPids === 'function') {
    await options._stopVerifiedSidecarPids(verifiedItems);
    return verifiedItems.map(it => it.pid);
  }
  const stopped = [];
  const sidecars = verifiedItems.filter(it => it.role === 'sidecar');
  const wrappers = verifiedItems.filter(it => it.role !== 'sidecar');
  for (const item of sidecars) {
    try {
      process.kill(item.pid);
      stopped.push(item.pid);
    } catch { }
  }
  if (sidecars.length > 0 && wrappers.length > 0) {
    await new Promise(r => setTimeout(r, 250));
  }
  for (const item of wrappers) {
    if (!isPidAliveForUser(item.pid)) continue;
    try {
      process.kill(item.pid);
      stopped.push(item.pid);
    } catch { }
  }
  return stopped;
}

async function closeWindowsTargetHostGracefully(customPath, options = {}) {
  const timeoutMs = Math.max(150, Number(options.timeoutMs || 6000));
  const inspectFn = typeof options._inspectWindowsTarget === 'function'
    ? () => options._inspectWindowsTarget()
    : () => inspectWindowsTargetHostProcesses(customPath, options);
  const snap = await inspectFn();
  if (!snap || !snap.running) return { ok: true, alreadyStopped: true, graceful: true };
  const pidsToClose = snap.mainPids.length ? snap.mainPids : snap.pids;
  const preTree = listWindowsHostTreeProcesses(options);
  const recordedSidecars = collectOwnedSidecarDescendants(pidsToClose, preTree);

  if (typeof options._closePids === 'function') {
    await options._closePids(pidsToClose, 'graceful');
  } else {
    try {
      const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || process.env.WINDIR || 'C:\\Windows';
      const sysPs = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const psExe = fs.existsSync(sysPs) ? sysPs : 'powershell.exe';
      const pidList = pidsToClose.filter(n => Number.isInteger(n) && n > 0).join(',');
      if (pidList) {
        const psScript = [
          'Add-Type -TypeDefinition @"',
          'using System; using System.Runtime.InteropServices;',
          'public class AgGracefulQuit {',
          '  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);',
          '  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);',
          '}',
          '"@',
          `foreach ($id in @(${pidList})) {`,
          '  try {',
          '    $p = Get-Process -Id $id -ErrorAction SilentlyContinue',
          '    if (-not $p) { continue }',
          '    for ($w = 0; $w -lt 10 -and $p.MainWindowHandle -eq [IntPtr]::Zero; $w++) { Start-Sleep -Milliseconds 150; $p.Refresh() }',
          '    if ($p.MainWindowHandle -ne [IntPtr]::Zero) {',
          '      $res = [IntPtr]::Zero',
          '      $ok = [AgGracefulQuit]::SendMessageTimeout($p.MainWindowHandle, 0x0011, [IntPtr]::Zero, [IntPtr]::Zero, 2, 2000, [ref]$res)',
          '      if ($ok -ne [IntPtr]::Zero -and $res -ne [IntPtr]::Zero) {',
          '        $null = [AgGracefulQuit]::PostMessage($p.MainWindowHandle, 0x0016, [IntPtr]1, [IntPtr]::Zero)',
          '      }',
          '    } else {',
          '      $null = $p.CloseMainWindow()',
          '    }',
          '  } catch {}',
          '}'
        ].join('\n');
        const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
        execFileSync(psExe, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
          timeout: 5000,
          windowsHide: true,
          stdio: 'ignore'
        });
      }
    } catch {}
  }

  const gracefulDeadline = Date.now() + timeoutMs;
  while (Date.now() < gracefulDeadline) {
    const cur = await inspectFn();
    if (!cur || !cur.running) {
      let cleanedSidecarPids = [];
      if (recordedSidecars.length > 0) {
        const settleMs = Math.max(0, Number(options.sidecarSettleMs ?? 800));
        if (settleMs > 0) await new Promise(r => setTimeout(r, settleMs));
        const postTree = listWindowsHostTreeProcesses(options);
        const verified = filterVerifiedOrphanSidecars(recordedSidecars, postTree);
        if (verified.length > 0) {
          cleanedSidecarPids = await stopVerifiedOrphanSidecars(verified, options);
        }
      }
      return { ok: true, graceful: true, cleanedSidecarPids };
    }
    await new Promise(r => setTimeout(r, 150));
  }

  return { ok: false, graceful: false, reason: 'graceful_close_timeout' };
}

function relaunchTargetHostAfterRecovery(execPath, options = {}) {
  if (!execPath) return { ok: false, reason: 'missing_exec_path' };
  const cleanEnv = buildCleanHostLaunchEnv(options.env || process.env);
  for (const key of Object.keys(cleanEnv)) {
    if (key.toUpperCase() === 'AG_METER_STATE_DIR') {
      delete cleanEnv[key];
    }
  }
  if (typeof options._relaunchHost === 'function') {
    return options._relaunchHost(execPath, cleanEnv);
  }
  try {
    const spawnFn = typeof options._spawn === 'function' ? options._spawn : spawn;
    const child = spawnFn(execPath, [], {
      cwd: path.dirname(execPath),
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      env: cleanEnv
    });
    attachDetachedSpawnSafely(child, options.onSpawnError);
    return { ok: Boolean(child && child.pid), pid: child?.pid || null };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

async function isAntigravityHostRunning(customPath = null, options = {}) {
  if (options && typeof options._isHostRunning === 'function') {
    return Boolean(await options._isHostRunning());
  }
  if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && typeof options._listWindowsProcesses !== 'function') {
    return false;
  }
  let target = null;
  try {
    target = resolveAntigravityHostTarget(customPath, options);
  } catch {
    return false;
  }
  if (!target || !target.execPath) return false;
  if (target.platform === 'darwin') {
    try {
      const { listMacProcessesSync } = require(resolveLibModule('macos-binary-utils'));
      const expectedExec = path.resolve(target.execPath);
      return listMacProcessesSync().some(p => p && p.path && path.resolve(p.path) === expectedExec);
    } catch {
      return false;
    }
  }
  if (target.platform === 'win32') {
    const inspected = inspectWindowsTargetHostProcesses(customPath, { ...options, _hostTarget: target });
    if (inspected.ok) {
      return inspected.running;
    }
    try {
      const exeBase = path.basename(target.execPath);
      const out = execFileSync('tasklist.exe', ['/FI', `IMAGENAME eq ${exeBase}`, '/NH', '/FO', 'CSV'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      return String(out || '').toLowerCase().includes(`"${exeBase.toLowerCase()}"`);
    } catch {
      return false;
    }
  }
  try {
    const out = execFileSync('ps', ['-ax', '-o', 'args='], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const expectedExec = path.resolve(target.execPath);
    return String(out || '').split(/\r?\n/).some(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.includes('--type=')) return false;
      return trimmed === expectedExec || trimmed.startsWith(expectedExec + ' ');
    });
  } catch {
    return false;
  }
}

function isLoopbackPortFree(port) {
  return new Promise(resolve => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

async function pickAvailableCdpPort(preferredPort = null, options = {}) {
  const isPortFreeFn = (options && typeof options._isPortFree === 'function')
    ? options._isPortFree
    : isLoopbackPortFree;
  const explicit = parseExplicitPort(preferredPort ?? options?.port ?? process.env.AG_CDP_PORT);
  if (explicit) {
    if (options.checkPortOccupied) {
      const free = await isPortFreeFn(explicit);
      if (!free) {
        const err = new Error(`指定的 CDP 端口 ${explicit} 已被其他进程占用，请改用其他 --port 端口`);
        err.code = 'CDP_PORT_OCCUPIED';
        err.port = explicit;
        throw err;
      }
    }
    return explicit;
  }
  if (options && typeof options._pickPort === 'function') {
    return Number(await options._pickPort()) || DEFAULT_LAUNCH_CDP_PORT;
  }
  if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !options._isPortFree) {
    return DEFAULT_LAUNCH_CDP_PORT;
  }
  const pool = Array.isArray(HANS_CANDIDATE_PORTS) && HANS_CANDIDATE_PORTS.length
    ? HANS_CANDIDATE_PORTS
    : [DEFAULT_LAUNCH_CDP_PORT];
  for (const candidate of pool) {
    if (await isPortFreeFn(candidate)) return candidate;
  }
  if (!options._isPortFree) {
    const dynamicPort = await new Promise(resolve => {
      const srv = net.createServer();
      srv.unref();
      srv.once('error', () => resolve(null));
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const p = addr && typeof addr === 'object' ? addr.port : null;
        srv.close(() => resolve(p));
      });
    });
    if (parseExplicitPort(dynamicPort)) return dynamicPort;
  }
  return DEFAULT_LAUNCH_CDP_PORT;
}

function buildCleanHostLaunchEnv(baseEnv = process.env) {
  const cleanEnv = { ...(baseEnv || {}) };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  for (const key of Object.keys(cleanEnv)) {
    if (key.startsWith('ANTIGRAVITY_')) {
      delete cleanEnv[key];
    }
  }
  return cleanEnv;
}

function resolveSavedProxyLaunchSpec(options = {}) {
  try {
    const { loadModulesConfig } = require(resolveLibModule('modules-config'));
    const { buildHostProxyLaunchSpec } = require(resolveLibModule('meter-proxy'));
    const cfg = loadModulesConfig(options.stateDir || null);
    const proxyCfg = cfg?.modules?.proxy || {};
    const shouldEnable = options.noTun === true || Boolean(proxyCfg.enabled);
    if (!shouldEnable) return { enabled: false, spec: null };
    const spec = buildHostProxyLaunchSpec({
      proxyUrl: options.proxyUrl || proxyCfg.proxyUrl || undefined,
      noProxy: options.noProxy !== undefined ? options.noProxy : proxyCfg.bypassList,
      baseEnv: options.baseEnv
    });
    return { enabled: true, spec };
  } catch {
    return { enabled: false, spec: null };
  }
}

function isHostRunningWithProxyArg(target, options = {}) {
  if (typeof options._isHostRunningWithProxy === 'function') {
    return Boolean(options._isHostRunningWithProxy(target));
  }
  if (!target || !target.execPath || process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') {
    return false;
  }
  try {
    const uid = typeof process.getuid === 'function' ? String(process.getuid()) : '';
    const psArgs = uid ? ['-ww', '-U', uid, '-o', 'command='] : ['-ww', '-eo', 'command='];
    const out = execFileSync('ps', psArgs, {
      encoding: 'utf8',
      timeout: 4000,
      env: { ...process.env, LC_ALL: 'C' }
    });
    const exe = String(target.execPath).trim();
    for (const rawLine of String(out || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if ((line === exe || line.startsWith(`${exe} `)) && !/ --type=/.test(line)) {
        if (line.includes(' --proxy-server=')) return true;
      }
    }
  } catch { }
  return false;
}

async function launchAntigravityHostWithCdp(target, port, options = {}) {
  if (options && typeof options._launchHost === 'function') {
    return options._launchHost(target, port);
  }
  if (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') {
    throw new Error('Test mode blocks launching real Antigravity host');
  }
  if (!target) {
    throw new Error('未找到 Antigravity 客户端安装路径');
  }
  const cleanEnv = buildCleanHostLaunchEnv(options.env || process.env);
  const proxyLaunch = resolveSavedProxyLaunchSpec({ ...options, baseEnv: cleanEnv });
  const launchEnv = proxyLaunch.enabled && proxyLaunch.spec?.env ? proxyLaunch.spec.env : cleanEnv;
  const proxyArgs = proxyLaunch.enabled && Array.isArray(proxyLaunch.spec?.args) ? proxyLaunch.spec.args : [];
  const cdpArg = `--remote-debugging-port=${port}`;
  const launchArgs = [cdpArg, ...proxyArgs];
  const spawnFn = typeof options._spawn === 'function' ? options._spawn : spawn;
  if (target.platform === 'darwin') {
    if (target.execPath && fs.existsSync(target.execPath) && options.preferOpenCommand !== true) {
      const child = spawnFn(target.execPath, launchArgs, {
        detached: true,
        stdio: 'ignore',
        env: launchEnv
      });
      attachDetachedSpawnSafely(child, options.onSpawnError);
      return { launchMethod: 'direct_binary', execPath: target.execPath, args: launchArgs, pid: child?.pid || null };
    }
    if (target.appBundlePath) {
      execFileSync('open', ['-n', '-a', target.appBundlePath, '--args', ...launchArgs], {
        stdio: 'ignore',
        timeout: 10000,
        env: launchEnv
      });
      return { launchMethod: 'open_bundle', appBundlePath: target.appBundlePath, args: launchArgs, pid: null };
    }
  }
  const child = spawnFn(target.execPath, launchArgs, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env: launchEnv
  });
  attachDetachedSpawnSafely(child, options.onSpawnError);
  return { launchMethod: 'direct_binary', execPath: target.execPath, args: launchArgs, pid: child?.pid || null };
}

async function activateAntigravityHostWindow(target, options = {}) {
  if (options && typeof options._activateHost === 'function') {
    return options._activateHost(target);
  }
  if (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') {
    throw new Error('Test mode blocks activating real Antigravity host');
  }
  if (!target || target.platform !== 'darwin' || !target.appBundlePath) {
    return false;
  }
  const cleanEnv = buildCleanHostLaunchEnv(options.env || process.env);
  execFileSync('open', ['-a', target.appBundlePath], {
    stdio: 'ignore',
    timeout: 10000,
    env: cleanEnv
  });
  return true;
}

async function quitAntigravityHostGracefully(target, customPath = null, options = {}) {
  const activeEnv = (options && options.env) || process.env;
  if (isRunningInsideAntigravitySession(activeEnv)) {
    throw new Error('当前位于 Antigravity 内部会话中，禁止自动关闭宿主进程');
  }
  if (options && typeof options._quitHost === 'function') {
    await options._quitHost(target);
  } else {
    if (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') {
      throw new Error('Test mode blocks quitting real Antigravity host');
    }
    if (target?.platform === 'darwin') {
      execFileSync('osascript', [
        '-e', 'on run argv',
        '-e', 'tell application (item 1 of argv) to quit',
        '-e', 'end run',
        '--',
        target.appBundlePath || 'Antigravity'
      ], {
        stdio: 'ignore',
        timeout: 8000
      });
    } else if (target?.platform === 'win32' && target.execPath) {
      const processes = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        '$target = [IO.Path]::GetFullPath($env:AG_METER_QUIT_EXE); ' +
        'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -ieq $target -and $_.CommandLine -notmatch "(^| )--type=" } | ' +
        'ForEach-Object { $_.ProcessId }'
      ], {
        encoding: 'utf8',
        env: { ...process.env, AG_METER_QUIT_EXE: target.execPath },
        timeout: 5000,
        windowsHide: true
      });
      const pids = String(processes).split(/\s+/).filter(pid => /^[1-9]\d*$/.test(pid));
      if (pids.length) execFileSync('taskkill.exe', pids.flatMap(pid => ['/PID', pid]), {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true
      });
    } else if (target?.execPath) {
      const out = execFileSync('ps', ['-ax', '-o', 'pid=,args='], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const expectedExec = path.resolve(target.execPath);
      for (const line of String(out || '').split(/\r?\n/)) {
        const m = line.trim().match(/^(\d+)\s+(.*)$/);
        if (!m) continue;
        const pid = Number(m[1]);
        const argsStr = m[2].trim();
        if (argsStr.includes('--type=')) continue;
        if (argsStr === expectedExec || argsStr.startsWith(expectedExec + ' ')) {
          try { process.kill(pid, 'SIGTERM'); } catch {}
        }
      }
    }
  }

  const quitTimeoutMs = options.quitTimeoutMs ?? 10000;
  const quitPollMs = options.quitPollMs ?? 200;
  const deadline = Date.now() + quitTimeoutMs;
  while (Date.now() <= deadline) {
    const stillRunning = await isAntigravityHostRunning(customPath, { ...options, _hostTarget: target });
    if (!stillRunning) {
      const settleMs = options.relaunchSettleMs ?? ((options && typeof options._quitHost === 'function') ? 0 : 300);
      if (settleMs > 0) await new Promise(r => setTimeout(r, settleMs));
      return true;
    }
    await new Promise(r => setTimeout(r, quitPollMs));
  }
  return false;
}

async function confirmInteractiveRelaunch(options = {}) {
  if (options && options.relaunch === true) return true;
  if (options && typeof options._confirmRelaunch === 'function') {
    return Boolean(await options._confirmRelaunch());
  }
  const stdin = (options && options.stdin) || process.stdin;
  const stdout = (options && options.stdout) || process.stdout;
  if (!stdin || !stdout || !stdin.isTTY || !stdout.isTTY) {
    return false;
  }
  const rl = readline.createInterface({ input: stdin, output: stdout });
  return new Promise(resolve => {
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      try { rl.close(); } catch {}
      resolve(val);
    };
    rl.on('SIGINT', () => {
      try { stdout.write('\n'); } catch {}
      finish(false);
    });
    rl.on('close', () => finish(false));
    rl.question(
      '检测到 Antigravity 正在运行但未开启 CDP 调试端口（v2.33.0+ 默认关闭）。\n是否自动重启客户端并挂载看板？[Y/n] ',
      answer => {
        const normalized = String(answer || '').trim().toLowerCase();
        finish(normalized === '' || normalized === 'y' || normalized === 'yes');
      }
    );
  });
}

async function waitForLiveWindowReady(cdpOptions = {}, options = {}) {
  const queryFn = (options && typeof options._queryLiveWindow === 'function')
    ? options._queryLiveWindow
    : queryLiveWindow;
  const timeoutMs = options.launchTimeoutMs ?? 20000;
  const pollMs = options.launchPollMs ?? 350;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const snap = await queryFn(cdpOptions);
    if (snap && snap.running && snap.pageFound && !snap.pageFrozen) {
      return snap;
    }
    await new Promise(r => setTimeout(r, pollMs));
  }
  return null;
}

async function ensureLiveWindowAvailable(customPath = null, cdpOptions = {}, options = {}) {
  const queryFn = (options && typeof options._queryLiveWindow === 'function')
    ? options._queryLiveWindow
    : queryLiveWindow;

  const initial = await queryFn(cdpOptions);
  if (initial && initial.running && initial.pageFound) {
    if (initial.pageFrozen === true) {
      const effectivePort = initial.cdpPort || parseExplicitPort(cdpOptions.port) || null;
      return {
        ok: false,
        reason: 'page_frozen',
        cdpEnabled: true,
        pageFound: true,
        pageFrozen: true,
        port: effectivePort,
        windowCount: initial.windowCount || 1,
        diagnostic: initial.diagnostic || buildFrozenPageDiagnosticMessage({
          port: effectivePort,
          windowCount: initial.windowCount || 1,
          includePortFlag: Boolean(cdpOptions.port)
        }),
        live: initial
      };
    }
    return { ok: true, live: initial, action: 'connected', port: initial.cdpPort };
  }
  if (initial && initial.running && initial.cdpEnabled !== false && !initial.pageFound) {
    let targetForActivate = null;
    try {
      targetForActivate = resolveAntigravityHostTarget(customPath, options);
    } catch {}
    const effectivePlatform = targetForActivate?.platform || options.platform || process.platform;
    const canActivateMacDock = Boolean(
      options.autoLaunch !== false &&
      effectivePlatform === 'darwin' &&
      (typeof options._activateHost === 'function' || targetForActivate?.appBundlePath)
    );
    const probeOptsExisting = {
      ...cdpOptions,
      ...(initial.cdpPort && !cdpOptions.port ? { port: initial.cdpPort } : {})
    };
    const readyFromExistingPort = await waitForLiveWindowReady(probeOptsExisting, {
      ...options,
      launchTimeoutMs: options.pageReadyTimeoutMs ?? (canActivateMacDock ? 800 : 5000)
    });
    if (readyFromExistingPort) {
      return { ok: true, live: readyFromExistingPort, action: 'connected', port: readyFromExistingPort.cdpPort || initial.cdpPort };
    }
    if (canActivateMacDock) {
      if (!options.silent) {
        console.log('检测到 Antigravity 已在后台驻留但暂无打开窗口，正在唤醒主窗口...');
      }
      try {
        await activateAntigravityHostWindow(targetForActivate, options);
        const readyAfterActivate = await waitForLiveWindowReady(probeOptsExisting, options);
        if (readyAfterActivate) {
          return {
            ok: true,
            live: readyAfterActivate,
            action: 'activated',
            port: readyAfterActivate.cdpPort || initial.cdpPort
          };
        }
      } catch {}
    }
    return {
      ok: false,
      reason: 'no_open_window',
      manualCmd: null,
      port: initial.cdpPort || cdpOptions.port || null,
      live: initial
    };
  }

  let target = null;
  try {
    target = resolveAntigravityHostTarget(customPath, options);
  } catch {}
  const procRunning = await isAntigravityHostRunning(customPath, { ...options, _hostTarget: target });
  const hostRunning = Boolean(
    procRunning ||
    (initial && initial.running && initial.cdpEnabled === false && (initial.discoverySource !== 'daemon_hub' || !target))
  );

  let launchPort;
  try {
    launchPort = await pickAvailableCdpPort(cdpOptions.port, {
      ...options,
      checkPortOccupied: !hostRunning
    });
  } catch (portErr) {
    if (portErr && portErr.code === 'CDP_PORT_OCCUPIED') {
      return { ok: false, reason: 'port_occupied', error: portErr.message, port: portErr.port };
    }
    throw portErr;
  }

  const manualCmd = formatManualCdpLaunchCommand(target, launchPort);
  const probeOpts = {
    ...cdpOptions,
    port: cdpOptions.port || launchPort,
    strictPort: Boolean(cdpOptions.strictPort)
  };

  if (!hostRunning) {
    if (options.autoLaunch === false) {
      return { ok: false, reason: 'host_not_running', manualCmd, port: launchPort };
    }
    if (!target || (!options._launchHost && !target.asarPath && !fs.existsSync(target.execPath || ''))) {
      return { ok: false, reason: 'host_not_found', manualCmd, port: launchPort };
    }
    if (!options.silent) {
      console.log(`未检测到运行中的 Antigravity，正在带调试端口 (${launchPort}) 启动客户端...`);
    }
    await launchAntigravityHostWithCdp(target, launchPort, options);
    const readyLive = await waitForLiveWindowReady(probeOpts, options);
    if (readyLive) {
      return { ok: true, live: readyLive, action: 'launched', port: readyLive.cdpPort || launchPort };
    }
    return { ok: false, reason: 'launch_timeout', manualCmd, port: launchPort };
  }

  const activeEnv = (options && options.env) || process.env;
  if (isRunningInsideAntigravitySession(activeEnv)) {
    return { ok: false, reason: 'cdp_disabled_inside_host', manualCmd, port: launchPort };
  }

  const confirmed = await confirmInteractiveRelaunch(options);
  if (!confirmed) {
    return { ok: false, reason: 'cdp_disabled_needs_relaunch', manualCmd, port: launchPort };
  }

  if (!target) {
    return { ok: false, reason: 'host_not_found', manualCmd, port: launchPort };
  }
  if (!options.silent) {
    console.log(`正在退出 Antigravity 并带调试端口 (${launchPort}) 重新启动...`);
  }
  const quitOk = await quitAntigravityHostGracefully(target, customPath, options);
  if (!quitOk) {
    return { ok: false, reason: 'relaunch_quit_timeout', manualCmd, port: launchPort };
  }
  await launchAntigravityHostWithCdp(target, launchPort, options);
  const readyLive = await waitForLiveWindowReady(probeOpts, options);
  if (readyLive) {
    return { ok: true, live: readyLive, action: 'relaunched', port: readyLive.cdpPort || launchPort };
  }
  return { ok: false, reason: 'launch_timeout', manualCmd, port: launchPort };
}

function discoverHostOriginsWithoutCdp(options = {}) {
  const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
  const hasExplicitScope = Boolean(
    options.daemonDir ||
    options.homeDir ||
    options.stateDir ||
    options._discoverDaemonHubOrigins ||
    isIsolatedTestPath(options.appDataDir)
  );
  if (isTestEnv && !hasExplicitScope) {
    return { runningWithoutCdp: false, origins: [], hubCount: 0, discoverySource: null };
  }

  let hubs = [];
  if (typeof options._discoverDaemonHubOrigins === 'function') {
    hubs = options._discoverDaemonHubOrigins(options) || [];
  } else {
    try {
      const { discoverDaemonHubOrigins } = require(resolveLibModule('meter-accounts'));
      hubs = discoverDaemonHubOrigins({
        ...(options.daemonDir ? { daemonDir: options.daemonDir } : {}),
        ...(options.homeDir ? { homeDir: options.homeDir } : {}),
        ...(typeof options.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {})
      });
    } catch { }
  }

  const origins = [];
  for (const h of (Array.isArray(hubs) ? hubs : [])) {
    const norm = normalizeLoopbackOrigin(h?.origin);
    if (norm && !origins.includes(norm)) origins.push(norm);
  }
  if (origins.length > 0) {
    return {
      runningWithoutCdp: true,
      origins,
      hubCount: hubs.length,
      discoverySource: 'daemon_hub'
    };
  }

  try {
    const stateDir = options.stateDir || getStateDir();
    const liveFile = path.join(stateDir, '.live-session.json');
    if (fs.existsSync(liveFile)) {
      const info = JSON.parse(fs.readFileSync(liveFile, 'utf8'));
      const pidAlive = info?.pid && isPidAliveForUser(info.pid);
      if (pidAlive) {
        const candidates = [...(Array.isArray(info.origins) ? info.origins : []), info.origin].filter(Boolean);
        for (const c of candidates) {
          const norm = normalizeLoopbackOrigin(c);
          if (norm && !origins.includes(norm)) origins.push(norm);
        }
        if (origins.length > 0) {
          return {
            runningWithoutCdp: true,
            origins,
            hubCount: 0,
            discoverySource: 'live_session'
          };
        }
      }
    }
  } catch { }

  if (typeof options._isHostRunning === 'function') {
    try {
      if (options._isHostRunning()) {
        return { runningWithoutCdp: true, origins: [], hubCount: 0, discoverySource: 'host_process' };
      }
    } catch { }
  }

  return { runningWithoutCdp: false, origins: [], hubCount: 0, discoverySource: null };
}

function resolvePositiveProbeTimeoutMs(raw, fallbackMs = 4000) {
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 20) return Math.floor(num);
  return fallbackMs;
}

function extractSafeTargetOrigin(rawUrl) {
  const loop = normalizeLoopbackOrigin(rawUrl);
  if (loop) return loop;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsedOrigin = new URL(rawUrl.trim()).origin;
    return parsedOrigin && parsedOrigin !== 'null' ? parsedOrigin : rawUrl.trim();
  } catch {
    return rawUrl.trim();
  }
}

async function invokeHotInjectWithBrowserFallback(options = {}) {
  const appData = getAppDataDir(options);
  if (
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') &&
    !options.port &&
    !options.appDataDir &&
    !options.devToolsActivePortPath &&
    !Array.isArray(options.targetPages)
  ) {
    if (!isIsolatedTestPath(appData)) {
      return {
        ok: false,
        reason: 'test_mode_isolated',
        windowCount: 0,
        injectedCount: 0,
        backendSource: options.backendSource || null,
        backendVersion: options.backendVersion || null,
        backendVerified: false,
        windows: []
      };
    }
  }

  let targets = null;
  let discoveredPort = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT) || null;
  if (Array.isArray(options.targetPages) && options.targetPages.length > 0) {
    targets = filterWorkbenchCdpPages(options.targetPages);
  } else {
    try {
      const discovered = await discoverCdpTargetsWithBrowserFallback(options);
      discoveredPort = discovered.port || discoveredPort;
      targets = filterWorkbenchCdpPages(discovered.pages);
    } catch (cdpErr) {
      const msg = String(cdpErr?.message || '');
      const reason = (cdpErr?.code === 'NO_PAGE_TARGETS' || msg.includes('未找到 Antigravity 主窗口'))
        ? 'no_page_targets'
        : (msg.includes('连接信息无效') ? 'invalid_cdp_port' : 'cdp_not_enabled');
      return {
        ok: false,
        reason,
        windowCount: 0,
        injectedCount: 0,
        backendSource: options.backendSource || null,
        backendVersion: options.backendVersion || null,
        backendVerified: false,
        windows: []
      };
    }
  }

  if (!targets || targets.length === 0) {
    return {
      ok: false,
      reason: 'no_page_targets',
      cdpEnabled: Boolean(discoveredPort),
      cdpPort: discoveredPort,
      windowCount: 0,
      injectedCount: 0,
      backendSource: options.backendSource || null,
      backendVersion: options.backendVersion || null,
      backendVerified: false,
      windows: []
    };
  }

  const clientFactory = typeof options._createCdpClient === 'function'
    ? options._createCdpClient
    : (wsUrl, wsOpts) => createPageCdpClientWithBrowserFallback(wsUrl, { ...options, ...wsOpts });

  const report = await tryHotInjectDetailed({
    ...options,
    ...(discoveredPort && !options.port ? { port: discoveredPort } : {}),
    targetPages: targets,
    _createCdpClient: clientFactory
  });

  if (
    report &&
    !report.ok &&
    report.windowCount > 0 &&
    Array.isArray(report.windows) &&
    report.windows.length > 0 &&
    report.windows.every((w) => !w.injected && isCdpEvaluateTimeoutError(w.error))
  ) {
    report.reason = 'page_frozen';
    report.cdpEnabled = true;
    report.cdpPort = discoveredPort;
    report.pageFound = true;
    report.pageFrozen = true;
    report.diagnostic = buildFrozenPageDiagnosticMessage({
      port: discoveredPort,
      windowCount: report.windowCount,
      includePortFlag: Boolean(options.port)
    });
  }

  return report;
}

async function queryLiveWindow(options = {}) {
  try {
    const appData = getAppDataDir(options);
    const hasIsolatedOpts = Boolean(
      options.port ||
      options.appDataDir ||
      options.devToolsActivePortPath ||
      options.homeDir ||
      options.daemonDir ||
      options._discoverDaemonHubOrigins ||
      options._discoverCdp
    );
    if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !hasIsolatedOpts) {
      if (!isIsolatedTestPath(appData)) {
        return { running: false };
      }
    }
    const discovered = await discoverCdpTargetsWithBrowserFallback(options);
    const matchedTargets = filterWorkbenchCdpPages(discovered.pages);
    const pluginIframes = (Array.isArray(discovered.allPages) ? discovered.allPages : [])
      .filter(p => p && p.type === 'iframe' && isAllowedPluginIframeUrl(p.url, options))
      .map(p => ({ id: p.id || null, url: p.url, hasWs: Boolean(p.webSocketDebuggerUrl) }));
    const port = discovered.port;
    if (matchedTargets.length === 0) {
      return {
        running: true,
        cdpEnabled: true,
        cdpPort: port,
        pageFound: false,
        origins: [],
        ...(discovered.discoveryTransport ? { discoveryTransport: discovered.discoveryTransport } : {}),
        pluginIframes,
        pluginIframeCount: pluginIframes.length
      };
    }
    const origins = Array.from(new Set(matchedTargets.map(p => normalizeLoopbackOrigin(p.url)).filter(Boolean)));
    const lightProbe = Boolean(options.lightProbe);
    const defaultProbeTimeout = resolvePositiveProbeTimeoutMs(process.env.AG_CDP_EVAL_TIMEOUT_MS, 4000);
    const connectTimeoutMs = resolvePositiveProbeTimeoutMs(options.connectTimeoutMs ?? options.cdpTimeoutMs, defaultProbeTimeout);
    const evalTimeoutMs = resolvePositiveProbeTimeoutMs(options.evalTimeoutMs ?? options.cdpTimeoutMs, defaultProbeTimeout);
    const clientFactory = typeof options._createCdpClient === 'function'
      ? options._createCdpClient
      : (wsUrl, wsOpts) => createPageCdpClientWithBrowserFallback(wsUrl, { ...options, ...wsOpts });

    const probeExpression = `(async () => {
        const light = ${lightProbe ? 'true' : 'false'};
        const s = light ? null : window.__AGContextMeter?.snapshot();
        const root = light ? null : document.getElementById('ag-context-meter')?.shadowRoot;
        let ipcRuntimeInfo = null;
        if (typeof window.contextMeterAPI?.getRuntimeInfo === 'function') {
          try { ipcRuntimeInfo = await window.contextMeterAPI.getRuntimeInfo(); } catch {}
        }
        const bootBackend = window.__AGContextMeterBootBackend || null;
        const backendStatus = typeof window.__AGContextMeter?.getBackendStatusForTest === 'function'
          ? window.__AGContextMeter.getBackendStatusForTest()
          : null;
        const quotaState = (!light && typeof window.__AGContextMeter?.getModelQuotaStateForTest === 'function')
          ? window.__AGContextMeter.getModelQuotaStateForTest()
          : null;
        const pluginSuspended = Boolean(
          window.__AGContextMeter?.isPluginSuspended?.()
          || window.__AGContextMeterPluginGate?.isSuspended?.()
        );
        return {
          active: Boolean(window.__AGContextMeter),
          domMounted: Boolean(document.getElementById('ag-context-meter')),
          pluginSuspended,
          version: window.__AGContextMeter?.version || null,
          rendererBuildId: window.__AGContextMeterHotReloadContext?.rendererBuildId || null,
          hasIpcBridge: Boolean(window.contextMeterAPI?.scan && window.contextMeterAPI?.saveSettings && window.contextMeterAPI?.launchCli && window.contextMeterAPI?.getContextUnlockStatus),
          hasQuotaIpcBridge: Boolean(window.contextMeterAPI?.getQuota),
          hasAccountsIpcBridge: Boolean(window.contextMeterAPI?.getAccountsOverview && window.contextMeterAPI?.accountsAction),
          hasRehydrateIpcBridge: Boolean(window.contextMeterAPI?.getRehydrateStatus && (!ipcRuntimeInfo?.capabilities || ipcRuntimeInfo.capabilities.rehydrate === true)),
          hasRestartBridge: Boolean(window.contextMeterAPI?.restartHost),
          ipcBackendVersion: ipcRuntimeInfo?.backendVersion || bootBackend?.backendVersion || null,
          liveBridgeAttached: window.__AGContextMeterLive ? {
            version: window.__AGContextMeterLive.version || null,
            port: window.__AGContextMeterLive.port || null,
            backendSource: window.__AGContextMeterLive.backendSource || 'live-host'
          } : null,
          effectiveBackendSource: backendStatus?.backendSource || (ipcRuntimeInfo?.backendVersion ? 'electron-ipc' : null),
          effectiveBackendVersion: backendStatus?.backendVersion || quotaState?.state?.collectorVersion || ipcRuntimeInfo?.backendVersion || null,
          badgeText: root?.getElementById('amount')?.textContent || null,
          route: s?.route || null,
          latest: s?.latest || null,
          runtimeI18nActive: Boolean(window.__AGY_I18N_INITIALIZED__),
          runtimeI18nMode: window.__AGY_RUNTIME_I18N_META__?.mode || null,
          runtimeI18nBuildHash: window.__AGY_RUNTIME_I18N_META__?.buildHash || null,
          runtimeI18nConfigSig: window.__AGY_RUNTIME_I18N_META__?.configSig || null
        };
      })()`;

    const frozenErrors = [];
    const otherErrors = [];
    for (const candTarget of matchedTargets) {
      let client = null;
      try {
        client = await openCdpClientWithTimeout(clientFactory, candTarget.webSocketDebuggerUrl, connectTimeoutMs);
        const status = await evaluateCdpValueWithTimeout(client, probeExpression, evalTimeoutMs, 'evaluate');
        return {
          running: true,
          cdpEnabled: true,
          cdpPort: port,
          pageFound: true,
          origin: extractSafeTargetOrigin(candTarget.url),
          origins,
          windowCount: matchedTargets.length,
          ...(discovered.discoveryTransport ? { discoveryTransport: discovered.discoveryTransport } : {}),
          pluginIframes,
          pluginIframeCount: pluginIframes.length,
          ...(status || {})
        };
      } catch (probeErr) {
        if (isCdpEvaluateTimeoutError(probeErr)) {
          frozenErrors.push(probeErr);
        } else {
          otherErrors.push(probeErr);
        }
      } finally {
        if (client) {
          try { client.close(); } catch {}
        }
      }
    }

    if (frozenErrors.length > 0 && otherErrors.length === 0) {
      const primaryTarget = (discovered.page && matchedTargets.includes(discovered.page))
        ? discovered.page
        : matchedTargets[0];
      const firstFrozenErr = frozenErrors[0];
      return {
        running: true,
        cdpEnabled: true,
        cdpPort: port,
        pageFound: true,
        pageFrozen: true,
        active: false,
        origin: extractSafeTargetOrigin(primaryTarget.url),
        origins,
        windowCount: matchedTargets.length,
        frozenWindowCount: frozenErrors.length,
        ...(discovered.discoveryTransport ? { discoveryTransport: discovered.discoveryTransport } : {}),
        pluginIframes,
        pluginIframeCount: pluginIframes.length,
        reason: 'page_frozen',
        diagnostic: buildFrozenPageDiagnosticMessage({
          port,
          windowCount: matchedTargets.length,
          includePortFlag: Boolean(options.port)
        }),
        error: firstFrozenErr?.message || String(firstFrozenErr)
      };
    }

    throw otherErrors[0] || frozenErrors[0] || new Error('CDP page evaluation failed');
  } catch (e) {
    const strictExplicitPort = Boolean(options.strictPort === true && parseExplicitPort(options.port ?? process.env.AG_CDP_PORT));
    let cdpFree = { runningWithoutCdp: false, origins: [], hubCount: 0, discoverySource: null };
    if (!strictExplicitPort) {
      cdpFree = discoverHostOriginsWithoutCdp(options);
    } else if (options.customPath) {
      try {
        const exactRunning = await isAntigravityHostRunning(options.customPath, options);
        if (exactRunning) {
          cdpFree = { runningWithoutCdp: true, origins: [], hubCount: 0, discoverySource: 'host_process' };
        }
      } catch {}
    }
    const isNoPageTargets = Boolean(
      e &&
      (e.code === 'NO_PAGE_TARGETS' || String(e.message || '').includes('未找到 Antigravity 主窗口'))
    );
    if (isNoPageTargets) {
      const explicitPort = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT);
      let inferredPort = e.cdpPort || explicitPort || null;
      let inferredFromPortFile = Boolean(e.fromDevToolsPortFile);
      if (!inferredPort) {
        const portFileInfo = parseDevToolsActivePortFile(options);
        if (portFileInfo.valid) {
          inferredPort = portFileInfo.port;
          inferredFromPortFile = true;
        }
      }
      if (inferredPort) {
        let hostConfirmed = Boolean(
          (explicitPort && explicitPort === inferredPort) ||
          inferredFromPortFile ||
          cdpFree.runningWithoutCdp
        );
        if (!hostConfirmed) {
          try {
            hostConfirmed = await isAntigravityHostRunning(options.customPath || null, options);
          } catch {}
        }
        if (hostConfirmed) {
          return {
            running: true,
            cdpEnabled: true,
            cdpPort: inferredPort,
            pageFound: false,
            windowCount: 0,
            origin: cdpFree.origins[0] || null,
            origins: cdpFree.origins,
            discoverySource: inferredFromPortFile ? 'devtools_port' : (cdpFree.discoverySource || 'cdp_port'),
            reason: 'no_page_targets',
            error: e.message
          };
        }
      }
    }
    if (cdpFree.runningWithoutCdp) {
      return {
        running: true,
        cdpEnabled: false,
        pageFound: false,
        origin: cdpFree.origins[0] || null,
        origins: cdpFree.origins,
        discoverySource: cdpFree.discoverySource,
        reason: 'cdp_not_enabled',
        error: e.message
      };
    }
    return { running: false, cdpEnabled: false, pageFound: false, origins: [], error: e.message };
  }
}

function hasRehydrateCapability(caps) {
  if (Array.isArray(caps)) return caps.includes('rehydrate');
  return Boolean(caps && typeof caps === 'object' && caps.rehydrate === true);
}

function buildWin32DetachedBridgePowerShellScript(cmdLine, currentDir) {
  const escCmd = String(cmdLine || '').replace(/'/g, "''");
  const escCwd = String(currentDir || '').replace(/'/g, "''");
  return [
    "$ErrorActionPreference = 'Stop'",
    "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }",
    "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{",
    `  CommandLine = '${escCmd}'`,
    `  CurrentDirectory = '${escCwd}'`,
    "  ProcessStartupInformation = $si",
    "}",
    "if ($null -eq $r -or [int]$r.ReturnValue -ne 0) {",
    "  $rv = if ($null -eq $r) { 'null' } else { $r.ReturnValue }",
    "  Write-Error (\"WMI_CREATE_FAILED:\" + $rv)",
    "  exit 1",
    "}",
    "if (-not $r.ProcessId) {",
    "  Write-Error \"WMI_CREATE_FAILED:missing_pid\"",
    "  exit 1",
    "}",
    "Write-Output (\"WMI_PID:\" + $r.ProcessId)"
  ].join('\n');
}

function launchBridgeViaWin32Wmi(cmdLine, currentDir, env = process.env, options = {}) {
  const { spawnSync } = require('child_process');
  const runSpawnSync = options._spawnSync || spawnSync;
  const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || process.env.WINDIR || 'C:\\Windows';
  const sysPs = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const psExe = fs.existsSync(sysPs) ? sysPs : 'powershell.exe';
  const psCmd = buildWin32DetachedBridgePowerShellScript(cmdLine, currentDir);

  let wmiRes;
  try {
    wmiRes = runSpawnSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
      windowsHide: true,
      timeout: options.timeoutMs || 4000,
      encoding: 'utf8',
      env
    });
  } catch (err) {
    return { ok: false, pid: null, error: `WMI_SPAWN_ERROR:${err?.message || err}` };
  }

  const stdout = String(wmiRes?.stdout || '').trim();
  const stderr = String(wmiRes?.stderr || '').trim();
  const mPid = stdout.match(/(?:^|\r?\n)(?:WMI_PID:)?(\d+)\s*$/);
  const parsedPid = mPid ? Number(mPid[1]) : NaN;
  if (wmiRes && !wmiRes.error && wmiRes.status === 0 && Number.isInteger(parsedPid) && parsedPid > 0) {
    return { ok: true, pid: parsedPid, error: null };
  }

  const mCode = (stderr + '\n' + stdout).match(/WMI_CREATE_FAILED:([A-Za-z0-9_-]+)/);
  const rawErr = wmiRes?.error?.message || (mCode ? `WMI_CREATE_FAILED:${mCode[1]}` : (stderr || `status=${wmiRes?.status}`));
  return {
    ok: false,
    pid: null,
    error: String(rawErr).replace(/\s+/g, ' ').slice(0, 200)
  };
}

function sampleTargetHostPids(target, options = {}) {
  if (options && typeof options._getHostPids === 'function') {
    try {
      const list = options._getHostPids(target);
      return Array.isArray(list) ? list.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
    } catch {
      return [];
    }
  }
  if (!target || !target.execPath) return [];
  if (target.platform === 'darwin' && process.platform === 'darwin') {
    try {
      const { listMacProcessesSync } = require(resolveLibModule('macos-binary-utils'));
      const expectedExec = path.resolve(target.execPath);
      return listMacProcessesSync()
        .filter(p => p && p.path && path.resolve(p.path) === expectedExec && Number.isInteger(p.pid) && p.pid > 0)
        .map(p => p.pid);
    } catch {
      return [];
    }
  }
  return [];
}

function timingSafeWatchTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function startWatchRestartControlServer(onRestartRequest) {
  return new Promise((resolve, reject) => {
    const token = crypto.randomBytes(32).toString('hex');
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/restart-host' || !timingSafeWatchTokenEqual(req.headers['x-ag-watch-token'], token)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, supported: false, error: 'Forbidden' }));
        return;
      }
      let body = '';
      let tooLarge = false;
      req.setEncoding('utf8');
      req.on('data', chunk => {
        if (tooLarge) return;
        body += chunk;
        if (Buffer.byteLength(body) > 16384) {
          tooLarge = true;
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, supported: true, error: 'Payload too large' }));
          req.destroy();
        }
      });
      req.on('end', async () => {
        if (tooLarge) return;
        try {
          const payload = body ? JSON.parse(body) : {};
          const out = await onRestartRequest(payload && typeof payload === 'object' ? payload : {});
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out && typeof out === 'object' ? out : { ok: false, supported: true, error: 'Invalid handler response' }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, supported: true, error: err?.message || 'Watch restart control error' }));
        }
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.unref?.();
      const addr = server.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      let closed = false;
      resolve({
        url: `http://127.0.0.1:${port}/restart-host`,
        port,
        token,
        close: () => new Promise((done) => {
          if (closed) return done();
          closed = true;
          try {
            server.close(() => done());
            setTimeout(() => done(), 200).unref();
          } catch {
            done();
          }
        })
      });
    });
  });
}

async function ensureLiveBridgeIfNeeded(liveSnapshot = null, options = {}) {
  const probeFn = typeof options?._probeLiveHost === 'function' ? options._probeLiveHost : probeLiveHostRuntimeInfo;
  const live = liveSnapshot || await queryLiveWindow(options);
  if (!live.running || !live.pageFound) {
    return { needed: false, ready: false, reason: 'no_running_window', liveInfo: null, previousLiveInfo: null };
  }
  const bundleRoot = options.bundleDir ? path.resolve(options.bundleDir) : __dirname;
  let currentPkgVersion = null;
  try {
    currentPkgVersion = JSON.parse(fs.readFileSync(path.join(bundleRoot, 'package.json'), 'utf8')).version || null;
  } catch {}

  const stateDir = options.stateDir || getStateDir();
  const statePath = path.join(stateDir, '.live-session.json');
  const legacyPath = path.join(bundleRoot, '.live-session.json');
  const liveSessionPath = fs.existsSync(statePath) ? statePath : legacyPath;

  let existingInfo = null;
  if (fs.existsSync(liveSessionPath)) {
    try {
      existingInfo = JSON.parse(fs.readFileSync(liveSessionPath, 'utf8'));
    } catch {}
  }

  const expectedOrigins = Array.isArray(live.origins) && live.origins.length
    ? live.origins
    : (live.origin ? [live.origin] : []);

  const electronIpcAligned = Boolean(
    live.hasIpcBridge &&
    live.hasQuotaIpcBridge &&
    (live.hasAccountsIpcBridge !== undefined ? live.hasAccountsIpcBridge : true) &&
    live.hasRehydrateIpcBridge &&
    currentPkgVersion &&
    live.ipcBackendVersion === currentPkgVersion
  );
  if (electronIpcAligned) {
    return {
      needed: false,
      ready: true,
      backendSource: 'electron-ipc',
      backendVersion: live.ipcBackendVersion,
      clearStaleLiveBridge: true,
      liveInfo: null,
      previousLiveInfo: existingInfo
    };
  }

  const coversAllOrigins = (info) => {
    if (!info) return false;
    const covered = new Set([...(Array.isArray(info.origins) ? info.origins : []), info.origin].filter(Boolean));
    return expectedOrigins.every(o => covered.has(o));
  };

  const expectedHostBuildId = getHostCoreBuildId(bundleRoot);
  const bridgeCdpPort = parseExplicitPort(liveSnapshot?.cdpPort ?? options.port ?? process.env.AG_CDP_PORT);
  const watchCtrl = (
    options.watchControl &&
    typeof options.watchControl === 'object' &&
    options.watchControl.url &&
    options.watchControl.token &&
    Number.isInteger(Number(options.watchControl.pid)) &&
    Number(options.watchControl.pid) > 0
  ) ? {
    url: String(options.watchControl.url),
    token: String(options.watchControl.token),
    pid: Number(options.watchControl.pid),
    mode: String(options.watchControl.mode || (options.persistent ? 'persistent' : 'watch'))
  } : null;
  const hasRestartCap = (caps) => (
    Array.isArray(caps)
      ? caps.includes('restartHost')
      : Boolean(caps && typeof caps === 'object' && caps.restartHost === true)
  );
  if (existingInfo && existingInfo.pid) {
    const info = existingInfo;
    let pidAlive = false;
    try { process.kill(info.pid, 0); pidAlive = true; } catch {}
    const infoBuildMatch = !expectedHostBuildId || !info.hostBuildId || info.hostBuildId === expectedHostBuildId;
    const infoCdpPort = parseExplicitPort(info.cdpPort);
    const cdpPortMatch = !bridgeCdpPort || infoCdpPort === bridgeCdpPort;
    const infoWatchMatch = !watchCtrl || (Number(info.watchPid) === watchCtrl.pid && hasRestartCap(info.capabilities));
    if (pidAlive && coversAllOrigins(info) && info.hasQuota && (!currentPkgVersion || info.version === currentPkgVersion) && infoBuildMatch && cdpPortMatch && infoWatchMatch) {
      const probe = await probeFn(info, expectedOrigins[0]);
      const probeBuildMatch = !expectedHostBuildId || !probe?.hostBuildId || probe?.hostBuildId === expectedHostBuildId;
      const probeCdpPortMatch = !bridgeCdpPort || !probe?.cdpPort || parseExplicitPort(probe.cdpPort) === bridgeCdpPort;
      const probeWatchMatch = !watchCtrl || hasRestartCap(probe?.capabilities);
      if (probe && probe.ok && hasRehydrateCapability(probe.capabilities) && (!currentPkgVersion || probe.backendVersion === currentPkgVersion) && probeBuildMatch && probeCdpPortMatch && probeWatchMatch) {
        return {
          needed: true,
          ready: true,
          reused: true,
          backendSource: 'live-host',
          backendVersion: probe.backendVersion || info.version,
          liveInfo: { ...info, capabilities: probe.capabilities || info.capabilities },
          previousLiveInfo: null
        };
      }
    }
  }

  const stagingStamp = path.join(stateDir, `.live-session.staging.${process.pid}.${Date.now()}.json`);
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    if (fs.existsSync(stagingStamp)) fs.unlinkSync(stagingStamp);
  } catch {}

  const liveRuntimeScript = path.join(stateDir, 'live-runtime', 'live-host.js');
  const effectiveBundleSourceDir = process.env.AG_BUNDLE_SOURCE_DIR || options.bundleDir || __dirname;
  let syncedRuntimeDir = null;
  try {
    syncedRuntimeDir = syncLiveRuntimeBundle(bundleRoot, {
      version: currentPkgVersion,
      stateDir,
      bundleDir: effectiveBundleSourceDir
    });
  } catch {}
  const hostEntryScript = (syncedRuntimeDir && fs.existsSync(liveRuntimeScript))
    ? liveRuntimeScript
    : (fs.existsSync(liveRuntimeScript) && !bundleRoot.toLowerCase().includes(os.tmpdir().toLowerCase())
      ? liveRuntimeScript
      : resolveBundleLibFile(bundleRoot, 'live-host.js'));

  const knownCdpPort = parseExplicitPort(live.cdpPort ?? options.port ?? process.env.AG_CDP_PORT);
  const strictCdpPort = Boolean(options.strictPort && knownCdpPort);
  const childEnv = {
    ...process.env,
    ...(options.stateDir ? { AG_METER_STATE_DIR: stateDir } : {}),
    ...(options.appDataDir ? { APPDATA: options.appDataDir } : {}),
    ...(effectiveBundleSourceDir && path.resolve(effectiveBundleSourceDir) !== path.resolve(path.dirname(liveRuntimeScript))
      ? { AG_BUNDLE_SOURCE_DIR: effectiveBundleSourceDir }
      : {}),
    ...(bridgeCdpPort ? { AG_CDP_PORT: String(bridgeCdpPort) } : {}),
    ...(strictCdpPort ? { AG_CDP_STRICT_PORT: '1' } : {}),
    AG_LIVE_STAMP_PATH: stagingStamp,
    ...(expectedOrigins.length ? { AG_LIVE_ORIGINS: JSON.stringify(expectedOrigins) } : {}),
    ...(knownCdpPort ? { AG_LIVE_CDP_PORT: String(knownCdpPort) } : {}),
    ...(watchCtrl ? {
      AG_LIVE_WATCH_CTRL_URL: watchCtrl.url,
      AG_LIVE_WATCH_CTRL_TOKEN: watchCtrl.token,
      AG_LIVE_WATCH_PID: String(watchCtrl.pid),
      AG_LIVE_WATCH_MODE: watchCtrl.mode
    } : {})
  };
  delete childEnv.ELECTRON_RUN_AS_NODE;

  const originsB64 = expectedOrigins.length
    ? Buffer.from(JSON.stringify(expectedOrigins), 'utf8').toString('base64')
    : '';
  const hostArgs = [hostEntryScript, '--stamp', stagingStamp];
  if (originsB64) hostArgs.push('--origins-b64', originsB64);
  if (options.stateDir) hostArgs.push('--state-dir', stateDir);
  if (knownCdpPort) hostArgs.push('--cdp-port', String(knownCdpPort));
  if (strictCdpPort) hostArgs.push('--strict-port');

  let spawnedChild = null;
  let spawnedPid = null;
  let newInfo = null;
  let wmiError = null;
  try {
    const canBreakawayWmi = options._enableWin32Wmi === true || (
      !options._spawn
      && !watchCtrl
      && !strictCdpPort
      && process.platform === 'win32'
      && process.env.AG_METER_TEST_MODE !== '1'
      && process.env.NODE_ENV !== 'test'
      && !process.env.AG_METER_STATE_DIR
      && !process.env.AG_DIR
    );
    if (canBreakawayWmi) {
      const cmdLine = [process.execPath, ...hostArgs]
        .map(a => `"${String(a).replace(/"/g, '""')}"`)
        .join(' ');
      const wmiAttempt = launchBridgeViaWin32Wmi(cmdLine, path.dirname(hostEntryScript), childEnv, {
        _spawnSync: options._wmiSpawnSync
      });
      if (wmiAttempt.ok && wmiAttempt.pid) {
        spawnedPid = wmiAttempt.pid;
      } else {
        wmiError = wmiAttempt.error || 'WMI_CREATE_FAILED:unknown';
        if (typeof options.onWmiFallback === 'function') {
          try { options.onWmiFallback(wmiError); } catch {}
        }
      }
    }
    if (!spawnedPid) {
      const spawnFn = options._spawn || spawn;
      spawnedChild = spawnFn(process.execPath, hostArgs, {
        cwd: path.dirname(hostEntryScript),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: childEnv
      });
      attachDetachedSpawnSafely(spawnedChild, options.onSpawnError);
      spawnedPid = spawnedChild?.pid || null;
    }

    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 150));
      if (!fs.existsSync(stagingStamp)) continue;
      try {
        const cand = JSON.parse(fs.readFileSync(stagingStamp, 'utf8'));
        if (cand && cand.pid && cand.port && cand.token) {
          process.kill(cand.pid, 0);
          const probe = await probeFn(cand, cand.origin || expectedOrigins[0]);
          if (probe && probe.ok && hasRehydrateCapability(probe.capabilities) && (!currentPkgVersion || probe.backendVersion === currentPkgVersion)) {
            newInfo = {
              ...cand,
              version: probe.backendVersion || cand.version || currentPkgVersion,
              backendSource: 'live-host',
              capabilities: probe.capabilities || cand.capabilities || null,
              origins: probe.origins || cand.origins || expectedOrigins
            };
            break;
          }
        }
      } catch {}
    }
  } catch {}

  try { if (fs.existsSync(stagingStamp)) fs.unlinkSync(stagingStamp); } catch {}

  if (!newInfo) {
    const killPid = spawnedPid || spawnedChild?.pid;
    if (killPid) {
      try { process.kill(killPid); } catch {}
    }
    return {
      needed: true,
      ready: false,
      reason: 'live_host_probe_failed',
      liveInfo: null,
      previousLiveInfo: existingInfo
    };
  }

  try {
    writePrivateJsonAtomicSync(statePath, newInfo, { fs: options._fs });
  } catch {}

  const prevToShutdown = (existingInfo && existingInfo.pid && existingInfo.pid !== newInfo.pid)
    ? existingInfo
    : null;
  return {
    needed: true,
    ready: true,
    reused: false,
    backendSource: 'live-host',
    backendVersion: newInfo.version,
    liveInfo: newInfo,
    previousLiveInfo: prevToShutdown,
    statePath
  };
}

async function rollbackPreparedLiveBridge(bridgePrep) {
  if (!bridgePrep || bridgePrep.reused || !bridgePrep.liveInfo) return { rolledBack: false };
  const statePath = bridgePrep.statePath || path.join(getStateDir(), '.live-session.json');
  try {
    await shutdownLiveHostGracefully(bridgePrep.liveInfo);
  } catch {}
  try {
    if (bridgePrep.previousLiveInfo) {
      writePrivateJsonAtomicSync(statePath, bridgePrep.previousLiveInfo);
    } else if (fs.existsSync(statePath)) {
      const cur = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (cur && cur.pid === bridgePrep.liveInfo.pid) {
        fs.unlinkSync(statePath);
      }
    }
  } catch {}
  return { rolledBack: true };
}

function resolveWatchLaunchFlags({ persistent = false, noLaunch = false, relaunch = false } = {}) {
  const isPersistent = Boolean(persistent);
  const isNoLaunch = Boolean(noLaunch);
  const isRelaunch = Boolean(relaunch);
  return {
    autoLaunch: isPersistent ? (isRelaunch && !isNoLaunch) : !isNoLaunch,
    relaunch: isRelaunch,
    autoBootstrapHost: isPersistent ? isRelaunch : (!isNoLaunch || isRelaunch)
  };
}

function requestCascadeSummariesDirect(origin, csrfToken, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    try {
      const targetUrl = new URL('/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories', origin);
      const client = targetUrl.protocol === 'https:' ? https : http;
      const bodyStr = '{}';
      const req = client.request(
        targetUrl,
        {
          agent: false,
          rejectUnauthorized: false,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(bodyStr)),
            'Connect-Protocol-Version': '1',
            ...(csrfToken ? { 'x-codeium-csrf-token': csrfToken } : {})
          }
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            if ((res.statusCode || 0) >= 400) return reject(new Error(`HTTP ${res.statusCode}`));
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
            } catch (e) {
              reject(e);
            }
          });
        }
      );
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      req.end(bodyStr);
    } catch (e) {
      reject(e);
    }
  });
}

async function detectRunningConversationsWithoutCdp(options = {}) {
  if (typeof options._hasActiveConversation === 'function') {
    return Boolean(await options._hasActiveConversation(options));
  }
  const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
  const hasExplicitScope = Boolean(
    options.daemonDir ||
    options.homeDir ||
    options._discoverDaemonHubOrigins ||
    isIsolatedTestPath(options.appDataDir)
  );
  if (isTestEnv && !hasExplicitScope) return false;

  let hubs = [];
  if (typeof options._discoverDaemonHubOrigins === 'function') {
    hubs = options._discoverDaemonHubOrigins(options) || [];
  } else {
    try {
      const { discoverDaemonHubOrigins } = require(resolveLibModule('meter-accounts'));
      hubs = discoverDaemonHubOrigins({
        ...(options.daemonDir ? { daemonDir: options.daemonDir } : {}),
        ...(options.homeDir ? { homeDir: options.homeDir } : {}),
        ...(typeof options.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {})
      });
    } catch { }
  }
  for (const hub of hubs) {
    if (!hub || !hub.origin) continue;
    try {
      const data = await requestCascadeSummariesDirect(hub.origin, hub.csrfToken || '', 1500);
      const summaries = data?.trajectorySummaries || {};
      for (const summary of Object.values(summaries)) {
        if (summary && summary.status === 'CASCADE_RUN_STATUS_RUNNING') {
          return true;
        }
      }
    } catch { }
  }
  return false;
}

async function checkSafeHostAutoRestartGate({ stateDir, targetKey, hostVer, shaKey, autoCycledShas, hostGuard, options, checkInsideHostSession = true }) {
  if (checkInsideHostSession) {
    const activeEnv = (options && options.env) || process.env;
    if (isRunningInsideAntigravitySession(activeEnv)) {
      return { eligible: false, reason: 'inside_host_session' };
    }
  }
  if (
    (autoCycledShas && shaKey && autoCycledShas.has(shaKey))
    || (hostGuard && hostGuard.hasAutoRestartedForVersion(stateDir, targetKey, hostVer, shaKey))
  ) {
    return { eligible: false, reason: 'already_auto_restarted' };
  }
  const hasRunningConversation = await detectRunningConversationsWithoutCdp(options);
  if (hasRunningConversation) {
    return { eligible: false, reason: 'active_conversation_running' };
  }
  return { eligible: true, reason: 'ok' };
}

async function tryAutoRecoverBeforeLaunch(customPath = null, options = {}, contextLabel = 'launch') {
  try {
    if (
      options.liveOnly === true
      || contextLabel === 'live'
      || contextLabel === 'watch'
      || contextLabel === 'proxy:launch'
    ) {
      return { skipped: true, reason: 'live_mode_no_asar_write' };
    }
    const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
    if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !customPath && !options.stateDir) {
      return { skipped: true, reason: 'test_mode_isolated' };
    }
    if (isRunningInsideAntigravitySession(options)) {
      return { skipped: true, reason: 'inside_host_session' };
    }
    const hostRunning = await isAntigravityHostRunning(customPath, options);
    if (hostRunning) {
      return { skipped: true, reason: 'host_running' };
    }
    const { inspectHostRecoveryState, recoverHostInstallation } = require(resolveLibModule('host-recovery'));
    const inspected = inspectHostRecoveryState({ asarPath: customPath, stateDir });
    if (inspected.state !== 'overwritten_by_host_update' && inspected.state !== 'stale_host_version') {
      return { skipped: true, state: inspected.state };
    }
    if (inspected.preflight?.blocked) {
      if (!options.silent) {
        console.log(`恢复检查已拦截 (${contextLabel}): ${inspected.preflight.guidance}`);
      }
      return { ok: false, action: 'blocked', reason: inspected.preflight.reason, inspected };
    }
    const res = await recoverHostInstallation({
      asarPath: inspected.asarPath,
      stateDir,
      noHotInject: true
    });
    if (res.ok && res.changed && !options.silent) {
      console.log(`检测到宿主更新覆盖 (v${res.hostVersion})，已备份新版并自动恢复已启用的插件配置 (${contextLabel})`);
    } else if (res.action === 'locked' && !options.silent) {
      console.log(`已跳过自动恢复 (${contextLabel}): ${res.error}`);
    }
    return res;
  } catch (e) {
    return { skipped: true, error: e?.message || String(e) };
  }
}

async function runWatchDaemon(options = {}) {
  const { loadModulesConfig } = require(resolveLibModule('modules-config'));
  const stateDir = options.stateDir || getStateDir();
  const rootDir = options.bundleDir ? path.resolve(options.bundleDir) : __dirname;
  const pidPath = getWatchPidPath(stateDir);
  const metaPath = getWatchMetaPath(stateDir);
  const expectedScript = path.resolve(options.watchScript || __filename);
  const expectedVersion = options.expectedVersion || PROJECT_VERSION;
  const expectedRepo = options.expectedRepo || OFFICIAL_REPO;
  const rendererFilePath = resolveBundleLibFile(rootDir, 'meter-renderer.js');

  const getRendererMtimeMs = () => {
    try {
      return fs.statSync(rendererFilePath).mtimeMs;
    } catch {
      return null;
    }
  };

  let activeRendererBuildId = options.expectedBuildId !== undefined
    ? options.expectedBuildId
    : getRendererBuildId(rendererFilePath);
  let activeBundleBuildId = options.expectedBuildId !== undefined
    ? options.expectedBuildId
    : (options.expectedBundleBuildId !== undefined ? options.expectedBundleBuildId : getWatchBundleBuildId(rootDir));
  const startupBundleBuildId = activeBundleBuildId;
  const startupHostBuildId = getHostCoreBuildId(rootDir);
  const startedAtIso = new Date().toISOString();

  const isPersistent = Boolean(options.persistent);
  const hostGuard = isPersistent ? require(resolveLibModule('host-guard')) : null;
  const targetResolved = isPersistent
    ? resolveAsarTarget(options.customPath || null, { stateDir, platform: options.platform || process.platform })
    : null;
  const targetKey = targetResolved?.targetKey
    || (options.customPath ? computeAsarTargetKey(path.resolve(String(options.customPath))) : 'default');
  const guardTracker = isPersistent ? hostGuard.createGuardTracker() : null;
  let guardRecoveryCount = 0;
  let lastGuardTick = null;
  let guardFsWatcher = null;
  let guardFsWatcherDir = null;
  const autoCycledUpdatedShas = new Set();
  let lastBuildCheckAt = 0;
  let lastDevToolsPortSig = null;

  const statDevToolsPortFile = () => {
    try {
      const p = path.join(getAppDataDir(options), 'Antigravity', 'DevToolsActivePort');
      const st = fs.statSync(p);
      return `${st.size}:${Math.floor(Number(st.mtimeMs) || 0)}`;
    } catch {
      return 'missing';
    }
  };

  const discoverFn = typeof options._discoverWindow === 'function'
    ? options._discoverWindow
    : () => queryLiveWindow({ ...options, lightProbe: true });

  let replacedPid = null;
  const existingTargetLock = isPersistent ? hostGuard.readTargetGuardLock(stateDir, targetKey) : null;
  const existingLock = (existingTargetLock && existingTargetLock.pid && isPidAliveForUser(existingTargetLock.pid))
    ? { format: 'json', ...existingTargetLock }
    : (isPersistent && options.customPath ? null : readWatchLockInfo(stateDir));
  const existingPid = existingLock ? existingLock.pid : null;
  if (existingPid && existingPid !== process.pid && isPidAliveForUser(existingPid)) {
    const takeoverOpts = {
      ...options,
      stateDir,
      bundleDir: rootDir,
      watchScript: expectedScript,
      expectedVersion,
      expectedRepo,
      expectedBundleBuildId: activeBundleBuildId
    };
    if (shouldTakeOverWatchLock(existingLock, takeoverOpts)) {
      if (!options.silent) {
        console.log(`检测到旧版或异源守护进程 (PID ${existingPid})，正在接管...`);
      }
      await terminateProcessGracefully(existingPid, 2000);
      await stopLiveBridge({ stateDir });
      try { if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath); } catch {}
      await new Promise(r => setTimeout(r, 60));
      replacedPid = existingPid;
    } else {
      if (options.autoBootstrapHost && !isPersistent) {
        const curSnap = await discoverFn();
        if (!curSnap || !curSnap.running || !curSnap.pageFound) {
          await ensureLiveWindowAvailable(options.customPath || null, options, {
            ...options,
            _queryLiveWindow: () => discoverFn()
          });
        }
      }
      if (!options.silent) {
        console.log(`已有运行中的守护进程 (PID ${existingPid})，本次实例自动退出。`);
      }
      return { ok: true, alreadyRunning: true, pid: existingPid };
    }
  }

  fs.mkdirSync(stateDir, { recursive: true });
  const persistWatchLockAndMeta = () => {
    const rendererMtimeMs = getRendererMtimeMs();
    if (!isPersistent || !options.customPath) {
      writePrivateJsonAtomicSync(pidPath, {
        pid: process.pid,
        script: expectedScript,
        version: expectedVersion,
        repo: expectedRepo,
        buildId: activeBundleBuildId,
        rendererBuildId: activeRendererBuildId,
        mode: isPersistent ? 'persistent' : 'watch',
        targetKey
      }, { indent: null, fs: options._fs });
      writePrivateJsonAtomicSync(metaPath, {
        pid: process.pid,
        script: expectedScript,
        version: expectedVersion,
        repo: expectedRepo,
        buildId: activeBundleBuildId,
        rendererBuildId: activeRendererBuildId,
        hostBuildId: startupHostBuildId,
        rendererMtimeMs,
        mode: isPersistent ? 'persistent' : 'watch',
        targetKey,
        startedAt: startedAtIso,
        updatedAt: new Date().toISOString()
      }, { indent: 2, fs: options._fs });
    }
    if (isPersistent && hostGuard) {
      hostGuard.writeTargetGuardLock(stateDir, targetKey, {
        pid: process.pid,
        targetPath: targetResolved?.asarPath || options.customPath || null,
        mode: 'persistent',
        script: expectedScript,
        version: expectedVersion,
        repo: expectedRepo,
        buildId: activeBundleBuildId,
        startedAt: startedAtIso
      });
    }
  };
  persistWatchLockAndMeta();

  if (options.autoRecover === true && !isPersistent && !options.liveOnly && !options._discoverWindow && !options._ensureLiveWindow && !options._hotInject) {
    await tryAutoRecoverBeforeLaunch(options.customPath || null, { ...options, stateDir }, 'watch');
  }

  const startupTimeoutMs = options.startupTimeoutMs ?? Number(process.env.AG_WATCH_STARTUP_TIMEOUT_MS || 60000);
  const startupPollMs = options.startupPollMs ?? Number(process.env.AG_WATCH_STARTUP_POLL_MS || 1000);
  const pollIntervalMs = options.pollIntervalMs ?? Number(process.env.AG_WATCH_POLL_MS || 3000);
  const maxConsecutiveMisses = options.maxConsecutiveMisses ?? Number(process.env.AG_WATCH_MAX_MISSES || 3);
  const maxCycles = options.maxCycles ?? Infinity;

  let stopped = false;
  let selfReloaded = false;
  let wakeSleep = null;
  const nowFn = typeof options._now === 'function' ? options._now : () => Date.now();
  const sleep = typeof options._sleep === 'function'
    ? (ms) => options._sleep(ms)
    : (ms => new Promise(resolve => {
      const timer = setTimeout(() => {
        wakeSleep = null;
        resolve();
      }, ms);
      wakeSleep = () => {
        clearTimeout(timer);
        wakeSleep = null;
        resolve();
      };
    }));

  const requestStop = () => {
    stopped = true;
    if (wakeSleep) wakeSleep();
  };

  const onSigInt = () => requestStop();
  const onSigTerm = () => requestStop();
  if (options.handleSignals !== false) {
    process.on('SIGINT', onSigInt);
    process.on('SIGTERM', onSigTerm);
  }
  if (options.signal && typeof options.signal.addEventListener === 'function') {
    if (options.signal.aborted) requestStop();
    else options.signal.addEventListener('abort', requestStop, { once: true });
  }

  const cleanupLockfile = () => {
    try {
      if (readWatchPid(stateDir) === process.pid) {
        if (fs.existsSync(pidPath)) fs.unlinkSync(pidPath);
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      }
      if (isPersistent && hostGuard) {
        hostGuard.releaseTargetGuardLock(stateDir, targetKey, process.pid);
      }
    } catch {}
  };

  const startedAt = Date.now();
  let windowEverSeen = false;
  let consecutiveMisses = 0;
  let injectedCount = 0;
  let runtimeI18nInjectedCount = 0;
  let disposedCount = 0;
  let cycles = 0;
  let exitReason = 'stopped';
  let cdpRestartPrompted = false;
  let cdpPromptCount = 0;
  let warnedMissingCdp = false;
  let prefetchedLive = null;
  let lastKnownCdpPort = parseExplicitPort(options.port ?? process.env.AG_CDP_PORT) || null;
  let controlledRestartState = null;
  let controlledRestartCount = 0;
  const controlledRestartHistory = [];
  const seenPluginIframes = new Map();
  const i18nFailureState = new Map();
  const iframeReverifyIntervalMs = Number.isFinite(options.iframeReverifyIntervalMs) ? options.iframeReverifyIntervalMs : 15000;
  const i18nRetryBaseMs = Number.isFinite(options.i18nRetryBaseMs) ? options.i18nRetryBaseMs : Math.max(pollIntervalMs, 1000);
  const stopBridgeFn = typeof options._stopLiveBridge === 'function'
    ? options._stopLiveBridge
    : (opts) => stopLiveBridge(opts);

  let watchControlServer = null;
  let watchControl = null;
  const enableControlledRestart = options.allowControlledRestart !== false && !isRunningInsideAntigravitySession(options.env || process.env);
  if (enableControlledRestart) {
    try {
      watchControlServer = await startWatchRestartControlServer((payload) => {
        if (stopped) {
          return { ok: false, supported: false, reason: 'watch_stopping', error: '免改盘守护进程正在退出，无法自动重启客户端' };
        }
        if (controlledRestartState && controlledRestartState.inFlight) {
          return {
            ok: true,
            supported: true,
            accepted: true,
            duplicate: true,
            requestId: controlledRestartState.requestId,
            port: controlledRestartState.preferredPort || null
          };
        }
        if (isRunningInsideAntigravitySession(options.env || process.env)) {
          return {
            ok: false,
            supported: false,
            reason: 'inside_host_session',
            error: '当前位于 Antigravity 内部会话中，禁止自动重启宿主进程'
          };
        }
        let target = null;
        try {
          target = resolveAntigravityHostTarget(options.customPath || null, options);
        } catch { }
        const hasValidTarget = Boolean(
          target && (
            typeof options._launchHost === 'function' ||
            target.asarPath ||
            target.appBundlePath ||
            (target.execPath && fs.existsSync(target.execPath))
          )
        );
        if (!hasValidTarget) {
          return {
            ok: false,
            supported: true,
            reason: 'host_not_found',
            error: '未找到目标 Antigravity 客户端安装路径，无法自动重启'
          };
        }
        const preferredPort = parseExplicitPort(payload?.preferredCdpPort) || lastKnownCdpPort || parseExplicitPort(options.port) || null;
        const requestId = `wr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        controlledRestartState = {
          requestId,
          trigger: typeof payload?.trigger === 'string' && payload.trigger.trim() ? payload.trigger.trim() : 'account_switch',
          reason: typeof payload?.reason === 'string' && payload.reason.trim() ? payload.reason.trim() : 'account_switch',
          requestedAt: Date.now(),
          target,
          preferredPort,
          pendingExecution: true,
          inFlight: true
        };
        if (wakeSleep) wakeSleep();
        return {
          ok: true,
          supported: true,
          accepted: true,
          requestId,
          port: preferredPort,
          mode: isPersistent ? 'persistent' : 'watch'
        };
      });
      watchControl = {
        url: watchControlServer.url,
        token: watchControlServer.token,
        pid: process.pid,
        mode: isPersistent ? 'persistent' : 'watch'
      };
      if (typeof options.onWatchControlReady === 'function') {
        try { options.onWatchControlReady({ ...watchControl }); } catch { }
      }
    } catch {
      watchControlServer = null;
      watchControl = null;
    }
  }

  const ensureBridgeFn = typeof options._ensureBridge === 'function'
    ? (liveSnap) => options._ensureBridge(liveSnap, { ...options, stateDir, bundleDir: rootDir, ...(watchControl ? { watchControl } : {}) })
    : (liveSnap) => ensureLiveBridgeIfNeeded(liveSnap, { ...options, stateDir, bundleDir: rootDir, ...(watchControl ? { watchControl } : {}) });
  const hotInjectFn = typeof options._hotInject === 'function'
    ? (injectOpts) => options._hotInject({ ...options, ...injectOpts, stateDir, bundleDir: rootDir })
    : (injectOpts) => invokeHotInjectWithBrowserFallback({ ...options, ...injectOpts, stateDir, bundleDir: rootDir });
  const hotDisposeFn = typeof options._hotDispose === 'function'
    ? options._hotDispose
    : () => tryHotDispose(options);
  const injectRuntimeI18nFn = typeof options._injectRuntimeI18n === 'function'
    ? options._injectRuntimeI18n
    : (i18nOpts) => injectRuntimeI18nIntoTargets({
        _discoverCdp: discoverCdpTargetsWithBrowserFallback,
        _createCdpClient: createPageCdpClientWithBrowserFallback,
        ...options,
        ...i18nOpts,
        stateDir
      });

  const closeGuardFsWatcher = () => {
    if (guardFsWatcher) {
      try { guardFsWatcher.close(); } catch {}
      guardFsWatcher = null;
      guardFsWatcherDir = null;
    }
  };
  const ensureGuardFsWatcher = (asarPath) => {

    if ((options.platform || process.platform) === 'win32') return;
    if (!isPersistent || !asarPath || options.disableFsWatch === true || maxCycles !== Infinity) return;
    const resDir = path.dirname(path.resolve(String(asarPath)));
    const watchDir = fs.existsSync(resDir) ? resDir : path.dirname(resDir);
    if (!watchDir || !fs.existsSync(watchDir)) return;
    if (guardFsWatcher && guardFsWatcherDir === watchDir) return;
    closeGuardFsWatcher();
    try {
      guardFsWatcherDir = watchDir;
      guardFsWatcher = fs.watch(watchDir, { persistent: false }, (_eventType, filename) => {
        if (!filename || String(filename).toLowerCase().includes('asar') || String(filename).toLowerCase() === 'resources') {
          if (wakeSleep) wakeSleep();
        }
      });
      guardFsWatcher.on('error', () => {
        closeGuardFsWatcher();
      });
    } catch {
      closeGuardFsWatcher();
    }
  };

  const resolveSafeRelaunchVersionInfo = () => {
    if (lastGuardTick?.inspected && (lastGuardTick.inspected.hostVersion || lastGuardTick.inspected.asarSha256)) {
      const ver = lastGuardTick.inspected.hostVersion || '';
      const sha = lastGuardTick.inspected.asarSha256 || `${ver}:${lastGuardTick.targetPath || targetKey}`;
      return { hostVer: ver, shaKey: sha };
    }
    if (typeof options._inspectRecovery === 'function') {
      try {
        const inspected = options._inspectRecovery(options.customPath || null, { stateDir });
        if (inspected && (inspected.hostVersion || inspected.asarSha256)) {
          const ver = inspected.hostVersion || '';
          const sha = inspected.asarSha256 || `${ver}:${options.customPath || targetKey}`;
          return { hostVer: ver, shaKey: sha };
        }
      } catch {}
    }
    let target = null;
    try { target = resolveAntigravityHostTarget(options.customPath || null, options); } catch {}
    const asarPath = target?.asarPath || options.customPath || null;
    if (hostGuard && asarPath) {
      try {
        const inspected = hostGuard.inspectTargetAsarState(asarPath, { stateDir });
        if (inspected && (inspected.hostVersion || inspected.asarSha256)) {
          const ver = inspected.hostVersion || '';
          const sha = inspected.asarSha256 || `${ver}:${asarPath}`;
          return { hostVer: ver, shaKey: sha };
        }
      } catch {}
    }
    return { hostVer: 'unknown', shaKey: `unknown:${asarPath || targetKey}` };
  };

  const watchPlatform = options.platform || process.platform;
  const attemptedTakeoverProcessKeys = new Set();
  const activeConversationPollIntervalMs = Math.max(10000, Number(options.activeConversationPollIntervalMs || 10000));
  let consecutiveTakeoverFailures = 0;
  let takeoverHalted = false;
  let takeoverHaltNotified = false;
  let waitingActiveConvProcessKey = null;
  let lastActiveConvCheckAt = -Infinity;

  const resetTakeoverFailureState = () => {
    consecutiveTakeoverFailures = 0;
    takeoverHalted = false;
    takeoverHaltNotified = false;
    waitingActiveConvProcessKey = null;
    lastActiveConvCheckAt = -Infinity;
  };

  const recordTakeoverFailure = (reason, extra = {}) => {
    try {
      const postProc = inspectHostMainProcessIdentity(options.customPath || null, {
        ...options,
        platform: watchPlatform
      });
      if (postProc && postProc.ok && postProc.processKey) {
        attemptedTakeoverProcessKeys.add(postProc.processKey);
      }
    } catch {}
    consecutiveTakeoverFailures += 1;
    if (consecutiveTakeoverFailures >= 2) {
      takeoverHalted = true;
      if (!takeoverHaltNotified && hostGuard && typeof hostGuard.sendSystemNotification === 'function') {
        takeoverHaltNotified = true;
        const { hostVer } = resolveSafeRelaunchVersionInfo();
        try {
          hostGuard.sendSystemNotification({
            kind: 'relaunch_stopped',
            version: hostVer && hostVer !== 'unknown' ? hostVer : ''
          }, {
            platform: watchPlatform,
            stateDir,
            lang: options.lang,
            _sendNotification: options._sendNotification,
            _execFileSync: options._execFileSync
          });
        } catch {}
      }
    }
    return { attempted: true, ok: false, reason, ...extra };
  };

  const trySafePersistentCdpRelaunch = async () => {
    if (!isPersistent || options.relaunch !== true) return { attempted: false, ok: false, reason: 'disabled' };
    if (isRunningInsideAntigravitySession(options.env || process.env)) {
      return { attempted: false, ok: false, reason: 'inside_host_session' };
    }
    if (takeoverHalted) {
      return { attempted: false, ok: false, reason: 'takeover_halted' };
    }
    let target = null;
    try { target = resolveAntigravityHostTarget(options.customPath || null, options); } catch {}
    if (!target) {
      return { attempted: false, ok: false, reason: 'host_not_found' };
    }
    if (hostGuard && typeof hostGuard.checkHostInstallerRunning === 'function') {
      try {
        const instCheck = await hostGuard.checkHostInstallerRunning(target.asarPath || options.customPath || null, {
          platform: watchPlatform,
          _isInstallerRunning: options._isInstallerRunning,
          _execFileSync: options._execFileSync
        });
        if (instCheck && (instCheck.running || instCheck.uncertain)) {
          return { attempted: false, ok: false, reason: instCheck.uncertain ? 'installer_uncertain' : 'installer_running' };
        }
      } catch {}
    }

    const procId = inspectHostMainProcessIdentity(options.customPath || null, {
      ...options,
      platform: watchPlatform
    });
    if (!procId || !procId.ok || !procId.pid || !procId.startTime || !procId.processKey) {
      return { attempted: false, ok: false, reason: 'missing_start_time' };
    }
    if (attemptedTakeoverProcessKeys.has(procId.processKey)) {
      return { attempted: false, ok: false, reason: 'already_taken_over_process' };
    }

    const nowTs = nowFn();
    if (
      waitingActiveConvProcessKey === procId.processKey
      && Number.isFinite(lastActiveConvCheckAt)
      && (nowTs - lastActiveConvCheckAt) < activeConversationPollIntervalMs
    ) {
      return { attempted: false, ok: false, reason: 'active_conversation_waiting' };
    }
    lastActiveConvCheckAt = nowTs;
    const hasRunningConversation = await detectRunningConversationsWithoutCdp(options);
    if (hasRunningConversation) {
      waitingActiveConvProcessKey = procId.processKey;
      return { attempted: false, ok: false, reason: 'active_conversation_running' };
    }
    waitingActiveConvProcessKey = null;

    attemptedTakeoverProcessKeys.add(procId.processKey);
    let launchPort = null;
    try {
      launchPort = await pickAvailableCdpPort(options.port, {
        ...options,
        checkPortOccupied: false
      });
    } catch (portErr) {
      return recordTakeoverFailure('port_occupied', { error: portErr?.message || 'CDP 端口不可用' });
    }
    if (!options.silent) {
      console.log(`检测到 Antigravity 已在运行但未开启 CDP，正在正常关闭并带调试端口 (${launchPort}) 重开一次...`);
    }
    let quitOk = false;
    try {
      quitOk = await quitAntigravityHostGracefully(target, options.customPath || null, {
        ...options,
        _hostTarget: target
      });
    } catch {
      quitOk = false;
    }
    if (!quitOk) {
      return recordTakeoverFailure('relaunch_quit_timeout');
    }
    await stopBridgeFn({ stateDir });
    try {
      await launchAntigravityHostWithCdp(target, launchPort, options);
    } catch (launchErr) {
      return recordTakeoverFailure('launch_failed', { error: launchErr?.message || String(launchErr) });
    }
    const probeOpts = {
      ...options,
      port: options.port || launchPort,
      strictPort: Boolean(options.strictPort)
    };
    const readyLive = await waitForLiveWindowReady(probeOpts, {
      ...options,
      _queryLiveWindow: () => discoverFn()
    });
    if (readyLive) {
      resetTakeoverFailureState();
      return { attempted: true, ok: true, live: readyLive, port: readyLive.cdpPort || launchPort };
    }
    return recordTakeoverFailure('launch_timeout', { port: launchPort });
  };

  if (options.autoBootstrapHost && !(isPersistent && options.relaunch === true && options.autoLaunch === false)) {
    const bootstrapped = await ensureLiveWindowAvailable(options.customPath || null, options, {
      ...options,
      _queryLiveWindow: () => discoverFn()
    });
    if (bootstrapped.ok && bootstrapped.live) {
      prefetchedLive = bootstrapped.live;
    } else if (!bootstrapped.ok && bootstrapped.reason === 'port_occupied') {
      if (!options.silent) {
        console.error(`守护进程启动失败: ${bootstrapped.error || 'CDP 端口被占用'}`);
      }
      exitReason = 'port_occupied';
      if (options.handleSignals !== false) {
        process.off('SIGINT', onSigInt);
        process.off('SIGTERM', onSigTerm);
      }
      if (watchControlServer) {
        await watchControlServer.close();
        watchControlServer = null;
      }
      cleanupLockfile();
      return {
        ok: false,
        pid: process.pid,
        replacedPid,
        exitReason,
        cycles,
        injectedCount,
        disposedCount,
        cdpPromptCount,
        selfReloaded,
        controlledRestartCount,
        controlledRestartHistory
      };
    } else if (!bootstrapped.ok && (bootstrapped.reason === 'cdp_disabled_inside_host' || bootstrapped.reason === 'cdp_disabled_needs_relaunch' || bootstrapped.reason === 'relaunch_quit_timeout')) {
      warnedMissingCdp = true;
      cdpRestartPrompted = true;
      cdpPromptCount++;
      if (!options.silent) {
        const portArg = options.port ? ` --port ${options.port}` : '';
        console.warn('检测到 Antigravity 正在运行但未开启 CDP 调试端口（v2.33.0+ 默认关闭）。');
        console.warn(`请在外部终端运行 node cli.js watch${portArg} --relaunch 重启守护，或手动退出客户端后执行: ${bootstrapped.manualCmd}`);
      }
    }
  }

  try {
    while (!stopped && cycles < maxCycles) {
      cycles++;

      if (controlledRestartState && controlledRestartState.pendingExecution) {
        const reqCtx = controlledRestartState;
        reqCtx.pendingExecution = false;
        const dispatchDelayMs = Number.isFinite(Number(options.restartDispatchDelayMs))
          ? Math.max(0, Number(options.restartDispatchDelayMs))
          : 120;
        if (dispatchDelayMs > 0) {
          await new Promise(r => setTimeout(r, dispatchDelayMs));
        }
        const restartStartedAt = new Date().toISOString();
        const preRestartPids = sampleTargetHostPids(reqCtx.target, options);
        if (!options.silent) {
          console.log(`[${restartStartedAt}] 收到受控重启请求 (${reqCtx.trigger})，开始优雅退出并带 CDP 端口重启目标客户端...`);
        }
        let quitOk = false;
        let quitError = null;
        try {
          quitOk = await quitAntigravityHostGracefully(reqCtx.target, options.customPath || null, {
            ...options,
            _hostTarget: reqCtx.target
          });
        } catch (qErr) {
          quitError = qErr?.message || String(qErr);
        }
        if (!quitOk) {
          const failEntry = {
            ok: false,
            requestId: reqCtx.requestId,
            mode: isPersistent ? 'persistent' : 'watch',
            trigger: reqCtx.trigger,
            reason: quitError ? 'quit_failed' : 'relaunch_quit_timeout',
            error: quitError || '等待 Antigravity 优雅退出超时，未强制终止进程，请手动重启客户端',
            startedAt: restartStartedAt,
            finishedAt: new Date().toISOString(),
            preRestartPids,
            postRestartPids: [],
            restartCount: controlledRestartCount
          };
          controlledRestartHistory.push(failEntry);
          if (!options.silent) {
            console.error(`[${failEntry.finishedAt}] 受控重启中止: ${failEntry.error}`);
          }
          controlledRestartState = null;
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(pollIntervalMs);
          continue;
        }

        await stopBridgeFn({ stateDir });

        let launchPort = null;
        try {
          if (reqCtx.preferredPort) {
            try {
              launchPort = await pickAvailableCdpPort(reqCtx.preferredPort, {
                ...options,
                checkPortOccupied: true
              });
            } catch (portErr) {
              if (options.strictPort) throw portErr;
              launchPort = await pickAvailableCdpPort(null, { ...options, checkPortOccupied: false });
            }
          } else {
            launchPort = await pickAvailableCdpPort(options.port, { ...options, checkPortOccupied: Boolean(options.strictPort) });
          }
        } catch (portErr) {
          const failEntry = {
            ok: false,
            requestId: reqCtx.requestId,
            mode: isPersistent ? 'persistent' : 'watch',
            trigger: reqCtx.trigger,
            reason: 'port_occupied',
            error: portErr?.message || '重启目标 CDP 端口不可用',
            startedAt: restartStartedAt,
            finishedAt: new Date().toISOString(),
            preRestartPids,
            postRestartPids: [],
            restartCount: controlledRestartCount
          };
          controlledRestartHistory.push(failEntry);
          if (!options.silent) {
            console.error(`[${failEntry.finishedAt}] 受控重启中止: ${failEntry.error}`);
          }
          controlledRestartState = null;
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(pollIntervalMs);
          continue;
        }

        let launchMeta = null;
        try {
          launchMeta = await launchAntigravityHostWithCdp(reqCtx.target, launchPort, options);
          controlledRestartCount += 1;
        } catch (launchErr) {
          const failEntry = {
            ok: false,
            requestId: reqCtx.requestId,
            mode: isPersistent ? 'persistent' : 'watch',
            trigger: reqCtx.trigger,
            reason: 'launch_failed',
            error: launchErr?.message || '重新拉起 Antigravity 客户端失败',
            startedAt: restartStartedAt,
            finishedAt: new Date().toISOString(),
            preRestartPids,
            postRestartPids: [],
            port: launchPort,
            restartCount: controlledRestartCount
          };
          controlledRestartHistory.push(failEntry);
          if (!options.silent) {
            console.error(`[${failEntry.finishedAt}] 受控重启失败: ${failEntry.error}`);
          }
          controlledRestartState = null;
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(pollIntervalMs);
          continue;
        }

        const probeAfterRestartOpts = {
          ...options,
          port: launchPort,
          strictPort: Boolean(options.strictPort)
        };
        const discoverAfterRestart = typeof options._discoverWindow === 'function'
          ? () => options._discoverWindow(probeAfterRestartOpts)
          : () => queryLiveWindow({ ...probeAfterRestartOpts, lightProbe: true });

        let readyLive = await waitForLiveWindowReady(probeAfterRestartOpts, {
          ...options,
          _queryLiveWindow: () => discoverAfterRestart()
        });
        if (!readyLive) {
          const postSnap = await discoverAfterRestart();
          const effectivePlatform = reqCtx.target?.platform || options.platform || process.platform;
          if (
            postSnap &&
            postSnap.running &&
            postSnap.cdpEnabled !== false &&
            !postSnap.pageFound &&
            effectivePlatform === 'darwin' &&
            (typeof options._activateHost === 'function' || reqCtx.target?.appBundlePath)
          ) {
            try {
              await activateAntigravityHostWindow(reqCtx.target, options);
              readyLive = await waitForLiveWindowReady(probeAfterRestartOpts, {
                ...options,
                _queryLiveWindow: () => discoverAfterRestart()
              });
            } catch { }
          }
        }

        const sampledPostPids = sampleTargetHostPids(reqCtx.target, options);
        const postRestartPids = sampledPostPids.length
          ? sampledPostPids
          : (Number.isInteger(Number(launchMeta?.pid)) && Number(launchMeta.pid) > 0 ? [Number(launchMeta.pid)] : []);

        if (!readyLive) {
          const failEntry = {
            ok: false,
            requestId: reqCtx.requestId,
            mode: isPersistent ? 'persistent' : 'watch',
            trigger: reqCtx.trigger,
            reason: 'launch_timeout',
            error: '客户端已重启，但等待 CDP 主窗口就绪超时',
            startedAt: restartStartedAt,
            finishedAt: new Date().toISOString(),
            preRestartPids,
            postRestartPids,
            port: launchPort,
            restartCount: controlledRestartCount
          };
          controlledRestartHistory.push(failEntry);
          if (!options.silent) {
            console.error(`[${failEntry.finishedAt}] 受控重启重连超时: ${failEntry.error}`);
          }
          controlledRestartState = null;
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(pollIntervalMs);
          continue;
        }

        const reconnectedAt = new Date().toISOString();
        const okEntry = {
          ok: true,
          requestId: reqCtx.requestId,
          mode: isPersistent ? 'persistent' : 'watch',
          trigger: reqCtx.trigger,
          startedAt: restartStartedAt,
          reconnectedAt,
          preRestartPids,
          postRestartPids,
          port: readyLive.cdpPort || launchPort,
          restartCount: controlledRestartCount
        };
        controlledRestartHistory.push(okEntry);
        if (!options.silent) {
          console.log(`[${reconnectedAt}] 受控重启完成，已重新连接 CDP (端口 ${okEntry.port})，正在恢复插件挂载...`);
        }
        prefetchedLive = readyLive;
        lastKnownCdpPort = readyLive.cdpPort || launchPort;
        windowEverSeen = true;
        consecutiveMisses = 0;
        controlledRestartState = null;
      }

      const nowCycleMs = Date.now();
      const shouldSkipIdleBuildCheck = Boolean(
        isPersistent
        && lastGuardTick?.idleFastPath === true
        && lastBuildCheckAt > 0
        && (nowCycleMs - lastBuildCheckAt) < 30000
      );
      if (!shouldSkipIdleBuildCheck) {
        lastBuildCheckAt = nowCycleMs;
        const currentHostBuildId = getHostCoreBuildId(rootDir);
        const currentRendererBuildId = options.expectedBuildId !== undefined
          ? options.expectedBuildId
          : getRendererBuildId(rendererFilePath);
        const currentBundleBuildId = options.expectedBuildId !== undefined
          ? options.expectedBuildId
          : (options.expectedBundleBuildId !== undefined ? options.expectedBundleBuildId : getWatchBundleBuildId(rootDir));

        const staged = getStagedLiveRuntime({ stateDir });
        const stagedScript = staged && compareVersions(staged.version, expectedVersion) > 0 ? path.join(staged.dir, 'cli.js') : null;
        const hostCoreChanged = Boolean(startupHostBuildId && currentHostBuildId && currentHostBuildId !== startupHostBuildId);
        const bundleChangedForPersistent = Boolean(isPersistent && startupBundleBuildId && currentBundleBuildId && currentBundleBuildId !== startupBundleBuildId);
        if (stagedScript || hostCoreChanged || bundleChangedForPersistent) {
          const isTestEnv = process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test';
          const shouldSelfReload = options.selfReloadOnHostChange === true ||
            (!isTestEnv && options.selfReloadOnHostChange !== false && maxCycles === Infinity);
          if (shouldSelfReload) {
            if (!options.silent) {
              console.log(`检测到核心宿主脚本已更新 (${startupHostBuildId} -> ${currentHostBuildId})，正在重启守护进程...`);
            }
            await stopLiveBridge({ stateDir });
            cleanupLockfile();
            const reloadArgs = [stagedScript || expectedScript, 'watch', '--no-launch'];
            if (isPersistent) reloadArgs.push('--persistent', '--silent');
            if (options.liveOnly) reloadArgs.push('--live-only');
            if (options.relaunch === true) reloadArgs.push('--relaunch');
            if (options.port) reloadArgs.push('--port', String(options.port));
            if (options.customPath) reloadArgs.push('--path', options.customPath);
            if (options.stateDir) reloadArgs.push('--state-dir', stateDir);
            if (options.chinese === true) reloadArgs.push('--chinese');
            else if (options.chinese === false) reloadArgs.push('--no-chinese');
            const reloadSpawner = options._spawnSelfReload || spawn;
            const child = reloadSpawner(process.execPath, reloadArgs, {
              detached: true,
              stdio: 'ignore',
              windowsHide: true,
              env: { ...process.env, AG_METER_STATE_DIR: stateDir }
            });
            attachDetachedSpawnSafely(child, options.onSpawnError);
            selfReloaded = true;
            exitReason = 'host_bundle_reloaded';
            break;
          }
        }

        if (currentRendererBuildId !== activeRendererBuildId || currentBundleBuildId !== activeBundleBuildId) {
          activeRendererBuildId = currentRendererBuildId;
          activeBundleBuildId = currentBundleBuildId;
          persistWatchLockAndMeta();
        }
      }

      if (isPersistent && hostGuard) {
        const effectivePlatform = options.platform || process.platform;
        const canRunWindowsTargetInspect = (process.env.AG_METER_TEST_MODE !== '1' && process.env.NODE_ENV !== 'test')
          || typeof options._inspectWindowsTarget === 'function';
        const allowFreshAutoCycle = effectivePlatform === 'win32'
          && !options.liveOnly
          && options.autoCycleFreshUpdate !== false
          && canRunWindowsTargetInspect;
        const guardEvalBase = {
          stateDir,
          customPath: options.customPath || null,
          platform: effectivePlatform,
          liveOnly: Boolean(options.liveOnly),
          debounceStableChecks: options.debounceStableChecks ?? 2,
          deferAutoCycleNotification: allowFreshAutoCycle,
          tracker: guardTracker,
          _resolveTarget: options._resolveTarget,
          _statFile: options._statFile,
          _inspectRecovery: options._inspectRecovery,
          _recoverHost: options._recoverHost,
          _isHostRunning: options._isHostRunning,
          _isInstallerRunning: options._isInstallerRunning,
          _sendNotification: options._sendNotification,
          _existsSync: options._existsSync,
          _readFileSync: options._readFileSync,
          _execFileSync: options._execFileSync
        };
        lastGuardTick = await hostGuard.evaluateGuardTick(guardEvalBase);
        if (lastGuardTick?.targetPath) {
          ensureGuardFsWatcher(lastGuardTick.targetPath);
        }
        if (lastGuardTick?.action === 'recovered') {
          guardRecoveryCount++;
        }

        const maxFreshAgeMs = Math.max(5000, Number(options.freshUpdateMaxAgeMs || 45000));
        const sendFallbackRestartNotification = (kind, hostVer, notifyKey) => {
          if (notifyKey && guardTracker.lastNotifiedKey === notifyKey) return null;
          if (notifyKey) guardTracker.lastNotifiedKey = notifyKey;
          const notifRes = hostGuard.sendSystemNotification({
            kind: kind === 'ready_restart_required' ? 'ready_restart_required' : 'restart_required',
            version: hostVer || ''
          }, {
            platform: effectivePlatform,
            stateDir,
            lang: options.lang,
            _sendNotification: options._sendNotification,
            _execFileSync: options._execFileSync
          });
          if (notifRes.ok) {
            hostGuard.writeTargetGuardState(stateDir, targetKey, {
              lastNotification: notifRes.record
            });
            return notifRes.record;
          }
          return null;
        };

        const checkFreshAutoCycleEligible = async (procSnap, hostVer, shaKey, isOverwritten, compatBlocked) => {
          if (!allowFreshAutoCycle) return { eligible: false, reason: 'disabled' };
          if (!isOverwritten) return { eligible: false, reason: 'not_overwritten' };
          if (compatBlocked) return { eligible: false, reason: 'compat_blocked' };
          if (!procSnap || !procSnap.ok || !procSnap.running) return { eligible: false, reason: 'host_not_running' };
          if (procSnap.hasUpdatedFlag !== true) return { eligible: false, reason: 'missing_updated_flag' };
          const hasValidAge = typeof procSnap.newestMainAgeMs === 'number'
            && Number.isFinite(procSnap.newestMainAgeMs)
            && procSnap.newestMainAgeMs >= 0;
          if (!hasValidAge) return { eligible: false, reason: 'unknown_start_time' };
          if (procSnap.newestMainAgeMs > maxFreshAgeMs) return { eligible: false, reason: 'window_too_old' };
          const commonGate = await checkSafeHostAutoRestartGate({
            stateDir,
            targetKey,
            hostVer,
            shaKey,
            autoCycledShas: autoCycledUpdatedShas,
            hostGuard,
            options,
            checkInsideHostSession: false
          });
          if (!commonGate.eligible) {
            return commonGate;
          }
          const instCheck = await hostGuard.checkHostInstallerRunning(lastGuardTick.targetPath, {
            platform: effectivePlatform,
            _isInstallerRunning: options._isInstallerRunning,
            _execFileSync: options._execFileSync
          });
          if (instCheck.running || instCheck.uncertain) {
            return { eligible: false, reason: instCheck.uncertain ? 'installer_uncertain' : 'installer_running' };
          }
          return { eligible: true, reason: 'ok' };
        };

        if (
          allowFreshAutoCycle
          && lastGuardTick?.action === 'defer_until_host_exit'
          && lastGuardTick?.inspected?.state === 'overwritten_by_host_update'
          && !lastGuardTick?.inspected?.preflight?.blocked
        ) {
          const hostVer = lastGuardTick.inspected.hostVersion || '';
          const updateShaKey = lastGuardTick.inspected.asarSha256 || `${hostVer}:${lastGuardTick.targetPath}`;
          const procSnap = typeof options._inspectWindowsTarget === 'function'
            ? await options._inspectWindowsTarget(lastGuardTick.targetPath)
            : inspectWindowsTargetHostProcesses(lastGuardTick.targetPath, { platform: effectivePlatform });
          const gate = await checkFreshAutoCycleEligible(procSnap, hostVer, updateShaKey, true, false);
          if (gate.eligible) {
            autoCycledUpdatedShas.add(updateShaKey);
            hostGuard.markAutoRestartedForVersion(stateDir, targetKey, hostVer, updateShaKey);
            hostGuard.appendGuardDiagnosticLog(stateDir, {
              event: 'fresh_update_auto_cycle_start',
              targetKey,
              hostVersion: hostVer,
              status: 'recovering_fresh_update',
              reason: 'nsis_updated_window_detected',
              asarSha256Prefix: updateShaKey,
              detail: `ageMs=${procSnap.newestMainAgeMs}, mainPids=${(procSnap.mainPids || []).join(',')}`
            });
            const closeRes = await closeWindowsTargetHostGracefully(lastGuardTick.targetPath, {
              platform: effectivePlatform,
              timeoutMs: options.freshUpdateCloseTimeoutMs || 6000,
              _inspectWindowsTarget: typeof options._inspectWindowsTarget === 'function'
                ? () => options._inspectWindowsTarget(lastGuardTick.targetPath)
                : undefined,
              _closePids: options._closePids
            });
            if (closeRes.ok) {
              let postCycleTick = null;
              for (let attempt = 0; attempt < 5; attempt++) {
                postCycleTick = await hostGuard.evaluateGuardTick({
                  ...guardEvalBase,
                  deferAutoCycleNotification: false,
                  debounceStableChecks: 1
                });
                if (postCycleTick?.action !== 'locked_deferred') break;
                await new Promise(r => setTimeout(r, 400));
              }
              lastGuardTick = postCycleTick;
              if (postCycleTick?.action === 'recovered') {
                guardRecoveryCount++;
              }
              const relaunchRes = relaunchTargetHostAfterRecovery(procSnap.execPath, {
                _relaunchHost: options._relaunchHost
              });
              hostGuard.appendGuardDiagnosticLog(stateDir, {
                event: postCycleTick?.ok ? 'fresh_update_auto_cycle_recovered' : 'fresh_update_auto_cycle_relaunch_fallback',
                targetKey,
                hostVersion: postCycleTick?.lastRecovery?.hostVersion || hostVer,
                status: postCycleTick?.status || 'unknown',
                action: postCycleTick?.action || 'unknown',
                durationMs: postCycleTick?.durationMs,
                asarSha256Prefix: postCycleTick?.lastRecovery?.patchedAsarSha256 || updateShaKey,
                detail: `relaunched=${Boolean(relaunchRes?.ok)}, pid=${relaunchRes?.pid || 'none'}`
              });
            } else {
              const notifRecord = sendFallbackRestartNotification('restart_required', hostVer, lastGuardTick.notifyKey || `defer:${updateShaKey}`);
              hostGuard.appendGuardDiagnosticLog(stateDir, {
                event: 'fresh_update_auto_cycle_aborted_notified',
                targetKey,
                hostVersion: hostVer,
                status: 'waiting_host_exit_for_recovery',
                reason: closeRes.reason || 'graceful_close_timeout',
                asarSha256Prefix: updateShaKey,
                detail: notifRecord ? `notified=${notifRecord.kind}` : undefined
              });
            }
          } else if (lastGuardTick.pendingDeferNotify) {
            const notifRecord = sendFallbackRestartNotification('restart_required', hostVer, lastGuardTick.notifyKey || `defer:${updateShaKey}`);
            hostGuard.appendGuardDiagnosticLog(stateDir, {
              event: 'fresh_update_auto_cycle_skipped_notified',
              targetKey,
              hostVersion: hostVer,
              status: 'waiting_host_exit_for_recovery',
              reason: gate.reason,
              asarSha256Prefix: updateShaKey,
              detail: notifRecord ? `notified=${notifRecord.kind}` : undefined
            });
          }
        }

        const canCheckPostRecoveryStaleWindow = Boolean(
          allowFreshAutoCycle
          && lastGuardTick?.action === 'recovered'
          && lastGuardTick?.lastRecovery?.fromState === 'overwritten_by_host_update'
        );
        if (canCheckPostRecoveryStaleWindow) {
          const hostVer = lastGuardTick.lastRecovery.hostVersion || '';
          const recShaKey = lastGuardTick.lastRecovery.previousAsarSha256
            || lastGuardTick.lastRecovery.patchedAsarSha256
            || `${hostVer}:${lastGuardTick.targetPath}`;
          const procSnap = typeof options._inspectWindowsTarget === 'function'
            ? await options._inspectWindowsTarget(lastGuardTick.targetPath)
            : inspectWindowsTargetHostProcesses(lastGuardTick.targetPath, { platform: effectivePlatform });
          let diskPatchedMtimeMs = Date.now();
          try {
            if (lastGuardTick.targetPath && fs.existsSync(lastGuardTick.targetPath)) {
              diskPatchedMtimeMs = fs.statSync(lastGuardTick.targetPath).mtimeMs || diskPatchedMtimeMs;
            }
          } catch {}
          const createdMs = Number.isFinite(Number(procSnap?.newestMainCreationMs)) ? Number(procSnap.newestMainCreationMs) : null;
          const bootedBeforeOrDuringPatch = createdMs === null || createdMs <= (diskPatchedMtimeMs + 1500);
          if (procSnap && procSnap.ok && procSnap.running && bootedBeforeOrDuringPatch) {
            const gate = await checkFreshAutoCycleEligible(procSnap, hostVer, recShaKey, true, false);
            if (gate.eligible) {
              autoCycledUpdatedShas.add(recShaKey);
              hostGuard.markAutoRestartedForVersion(stateDir, targetKey, hostVer, recShaKey);
              const closeRes = await closeWindowsTargetHostGracefully(lastGuardTick.targetPath, {
                platform: effectivePlatform,
                timeoutMs: options.freshUpdateCloseTimeoutMs || 6000,
                _inspectWindowsTarget: typeof options._inspectWindowsTarget === 'function'
                  ? () => options._inspectWindowsTarget(lastGuardTick.targetPath)
                  : undefined,
                _closePids: options._closePids
              });
              if (closeRes.ok) {
                const relaunchRes = relaunchTargetHostAfterRecovery(procSnap.execPath, {
                  _relaunchHost: options._relaunchHost
                });
                hostGuard.appendGuardDiagnosticLog(stateDir, {
                  event: 'post_recovery_stale_window_restarted',
                  targetKey,
                  hostVersion: hostVer,
                  status: 'healthy',
                  reason: 'host_started_before_patch_commit',
                  asarSha256Prefix: lastGuardTick.lastRecovery.patchedAsarSha256 || recShaKey,
                  detail: `relaunched=${Boolean(relaunchRes?.ok)}, pid=${relaunchRes?.pid || 'none'}`
                });
              } else {
                const notifRecord = sendFallbackRestartNotification('ready_restart_required', hostVer, `postrec:${recShaKey}`);
                hostGuard.appendGuardDiagnosticLog(stateDir, {
                  event: 'post_recovery_stale_window_notified',
                  targetKey,
                  hostVersion: hostVer,
                  status: 'healthy',
                  reason: closeRes.reason || 'graceful_close_timeout',
                  asarSha256Prefix: lastGuardTick.lastRecovery.patchedAsarSha256 || recShaKey,
                  detail: notifRecord ? `notified=${notifRecord.kind}` : undefined
                });
              }
            } else {
              const notifRecord = sendFallbackRestartNotification('ready_restart_required', hostVer, `postrec:${recShaKey}`);
              hostGuard.appendGuardDiagnosticLog(stateDir, {
                event: 'post_recovery_stale_window_notified',
                targetKey,
                hostVersion: hostVer,
                status: 'healthy',
                reason: gate.reason,
                asarSha256Prefix: lastGuardTick.lastRecovery.patchedAsarSha256 || recShaKey,
                detail: notifRecord ? `notified=${notifRecord.kind}` : undefined
              });
            }
          }
        }
      }

      const currentDevToolsSig = isPersistent && !options.liveOnly && !options.port && typeof options._discoverWindow !== 'function'
        ? statDevToolsPortFile()
        : null;
      const skipIdleCdpProbe = Boolean(
        !prefetchedLive
        && isPersistent
        && !options.liveOnly
        && !options.port
        && typeof options._discoverWindow !== 'function'
        && lastGuardTick?.idleFastPath === true
        && !windowEverSeen
        && currentDevToolsSig === lastDevToolsPortSig
      );
      if (currentDevToolsSig !== null) {
        lastDevToolsPortSig = currentDevToolsSig;
      }

      const live = prefetchedLive || (skipIdleCdpProbe ? { running: false, cdpEnabled: false, pageFound: false, skippedIdle: true } : await discoverFn());
      prefetchedLive = null;
      const hasWindow = Boolean(live && live.running && live.pageFound);
      const hostResidentWithoutWindow = Boolean(
        live &&
        live.running &&
        live.cdpEnabled === true &&
        !live.pageFound
      );

      if (!hasWindow) {
        if (isPersistent) {
          if (live && live.running && live.cdpEnabled === false) {
            if (options.relaunch === true) {
              const relaunched = await trySafePersistentCdpRelaunch();
              if (relaunched.ok && relaunched.live) {
                prefetchedLive = relaunched.live;
                lastKnownCdpPort = relaunched.port || lastKnownCdpPort;
                cdpRestartPrompted = false;
                warnedMissingCdp = false;
                consecutiveMisses = 0;
                continue;
              }
              if (
                relaunched.reason === 'active_conversation_running'
                || relaunched.reason === 'active_conversation_waiting'
                || relaunched.reason === 'installer_running'
                || relaunched.reason === 'installer_uncertain'
              ) {
                if (cycles >= maxCycles) {
                  exitReason = 'max_cycles';
                  break;
                }
                await sleep(pollIntervalMs);
                continue;
              }
            }
            if (!cdpRestartPrompted && !warnedMissingCdp) {
              cdpRestartPrompted = true;
              cdpPromptCount++;
              if (!options.silent) {
                const guidance = buildManualCdpRestartGuidance(options.customPath || null, options);
                for (const line of guidance.lines) {
                  console.log(line);
                }
              }
            }
          } else if (!(live && live.running)) {
            cdpRestartPrompted = false;
            warnedMissingCdp = false;
          }
          if (hostResidentWithoutWindow) {
            resetTakeoverFailureState();
            consecutiveMisses = 0;
          } else if (windowEverSeen) {
            consecutiveMisses++;
            if (consecutiveMisses >= maxConsecutiveMisses) {
              await stopLiveBridge({ stateDir });
              windowEverSeen = false;
              consecutiveMisses = 0;
            }
          }
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          const isStabilizing = lastGuardTick && (
            lastGuardTick.action === 'wait_update_stable'
            || lastGuardTick.action === 'wait_debounce'
            || lastGuardTick.action === 'wait_incomplete_write'
          );
          await sleep(isStabilizing ? Math.min(pollIntervalMs, 250) : pollIntervalMs);
          continue;
        }
        if (live && live.running && live.cdpEnabled === false && !cdpRestartPrompted && !warnedMissingCdp) {
          cdpRestartPrompted = true;
          cdpPromptCount++;
          if (!options.silent) {
            const guidance = buildManualCdpRestartGuidance(options.customPath || null, options);
            for (const line of guidance.lines) {
              console.log(line);
            }
          }
        }
        if (!windowEverSeen) {
          if (!hostResidentWithoutWindow && !warnedMissingCdp && !(live && live.running && live.cdpEnabled === false)) {
            const hostRunning = await isAntigravityHostRunning(options.customPath || null, options);
            if (hostRunning) {
              warnedMissingCdp = true;
              cdpRestartPrompted = true;
              cdpPromptCount++;
              if (!options.silent) {
                let target = null;
                try { target = resolveAntigravityHostTarget(options.customPath || null, options); } catch {}
                const portHint = options.port || DEFAULT_LAUNCH_CDP_PORT;
                const portArg = options.port ? ` --port ${options.port}` : '';
                const manualCmd = formatManualCdpLaunchCommand(target, portHint);
                console.warn('检测到 Antigravity 正在运行但未开启 CDP 调试端口（v2.33.0+ 默认关闭）。');
                console.warn(`请在外部终端运行 node cli.js watch${portArg} --relaunch 重启守护，或手动退出客户端后执行: ${manualCmd}`);
              }
            }
          }
          if (!hostResidentWithoutWindow && Date.now() - startedAt >= startupTimeoutMs) {
            exitReason = (live && live.running && live.cdpEnabled === false) ? 'cdp_not_enabled' : 'startup_timeout';
            break;
          }
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(startupPollMs);
          continue;
        }

        if (hostResidentWithoutWindow) {
          consecutiveMisses = 0;
          if (cycles >= maxCycles) {
            exitReason = 'max_cycles';
            break;
          }
          await sleep(Math.min(pollIntervalMs, 1000));
          continue;
        }

        consecutiveMisses++;
        if (consecutiveMisses >= maxConsecutiveMisses) {
          exitReason = 'window_closed';
          break;
        }
        if (cycles >= maxCycles) {
          exitReason = 'max_cycles';
          break;
        }
        await sleep(pollIntervalMs);
        continue;
      }

      windowEverSeen = true;
      warnedMissingCdp = false;
      cdpRestartPrompted = false;
      consecutiveMisses = 0;
      resetTakeoverFailureState();
      if (live.cdpPort) lastKnownCdpPort = live.cdpPort;
      if (live.pageFrozen === true) {
        if (cycles >= maxCycles) {
          exitReason = 'max_cycles';
          break;
        }
        await sleep(pollIntervalMs);
        continue;
      }

      let meterEnabled = true;
      let modCfgSnapshot = null;
      try {
        modCfgSnapshot = loadModulesConfig({ stateDir });
        if (modCfgSnapshot?.modules?.meter?.enabled === false) {
          meterEnabled = false;
        }
      } catch {}

      let officialPluginEnabled = true;
      try {
        const defaultStateDir = getStateDir();
        const isIsolatedStateDir = Boolean(
          options.stateDir &&
          defaultStateDir &&
          path.resolve(String(options.stateDir)) !== path.resolve(String(defaultStateDir))
        );
        if (options.officialConfigPath || options.homeDir || !isIsolatedStateDir) {
          const { readOfficialPluginEnabledState } = require(resolveLibModule('host-guard'));
          const officialPluginState = readOfficialPluginEnabledState({
            configPath: options.officialConfigPath,
            homeDir: options.homeDir
          });
          if (officialPluginState && officialPluginState.enabled === false) {
            officialPluginEnabled = false;
          }
        }
      } catch {}

      if (!meterEnabled) {
        const didDispose = await hotDisposeFn();
        if (didDispose) disposedCount++;
        await stopLiveBridge({ stateDir });
      } else {
        const expectedOrigins = Array.isArray(live.origins) && live.origins.length
          ? live.origins
          : (live.origin ? [live.origin] : []);
        let coveredByLiveSession = false;
        let activeLiveSessionPort = null;
        try {
          const lp = path.join(stateDir, '.live-session.json');
          if (fs.existsSync(lp)) {
            const info = JSON.parse(fs.readFileSync(lp, 'utf8'));
            const covered = new Set([...(Array.isArray(info?.origins) ? info.origins : []), info?.origin].filter(Boolean));
            const watchRestartBound = !watchControl || typeof options._ensureBridge === 'function' || (
              Number(info?.watchPid) === process.pid &&
              (Array.isArray(info?.capabilities) ? info.capabilities.includes('restartHost') : info?.capabilities?.restartHost === true)
            );
            coveredByLiveSession = Boolean(
              info?.pid &&
              isPidAliveForUser(info.pid) &&
              info?.version === expectedVersion &&
              watchRestartBound &&
              expectedOrigins.every(o => covered.has(o))
            );
            if (coveredByLiveSession && info?.port) {
              activeLiveSessionPort = Number(info.port);
            }
          }
        } catch {}

        const livePortMismatched = Boolean(
          activeLiveSessionPort &&
          live.liveBridgeAttached &&
          live.liveBridgeAttached.port &&
          Number(live.liveBridgeAttached.port) !== activeLiveSessionPort
        );
        const rendererBuildMismatched = Boolean(
          activeRendererBuildId &&
          live.rendererBuildId &&
          live.rendererBuildId !== activeRendererBuildId
        );
        const needsBridge = Boolean(
          (!live.hasIpcBridge || live.ipcBackendVersion !== expectedVersion) &&
          (!coveredByLiveSession || !live.liveBridgeAttached || live.liveBridgeAttached.version !== expectedVersion || livePortMismatched)
        );
        const needsInject = Boolean(
          !live.active ||
          (live.domMounted === false && !live.pluginSuspended) ||
          live.version !== expectedVersion ||
          rendererBuildMismatched ||
          (live.effectiveBackendVersion && live.effectiveBackendVersion !== expectedVersion) ||
          needsBridge
        );

        if (needsBridge || needsInject) {
          if (!officialPluginEnabled) {
            if (needsBridge) {
              await ensureBridgeFn(live);
            }
          } else {
            const bridgePrep = await ensureBridgeFn(live);
            const report = await hotInjectFn({
              source: 'cli-watch',
              liveInfo: bridgePrep?.liveInfo || null,
              liveVerified: Boolean(bridgePrep?.ready && bridgePrep?.liveInfo),
              preferLiveHost: Boolean(bridgePrep?.ready && bridgePrep?.backendSource === 'live-host'),
              clearStaleLiveBridge: Boolean(bridgePrep?.clearStaleLiveBridge)
            });
            if (report?.ok) {
              injectedCount += Number(report.injectedCount || 1);
              if (bridgePrep?.previousLiveInfo) {
                await shutdownLiveHostGracefully(bridgePrep.previousLiveInfo);
              }
            } else if (bridgePrep && !bridgePrep.reused && bridgePrep.liveInfo) {
              await rollbackPreparedLiveBridge(bridgePrep);
            }
          }
        }
      }

      const canRunRuntimeI18n = typeof options._injectRuntimeI18n === 'function' || !options._discoverWindow || Boolean(options.port);
      if (canRunRuntimeI18n) {
        const i18nCfg = resolveRuntimeChineseConfig({
          stateDir,
          modulesConfig: modCfgSnapshot,
          ...(typeof options.chinese === 'boolean' ? { enabled: options.chinese } : {})
        });
        if (i18nCfg.shouldInject) {
          const i18nBundle = buildRuntimeI18nBundle({ rootDir, chineseConfig: i18nCfg });
          const expectedIframeSig = `${i18nBundle.buildHash}|${i18nBundle.configSig}`;
          const pluginIframes = Array.isArray(live.pluginIframes) ? live.pluginIframes : [];
          const activeIframeKeys = new Set();
          for (const pf of pluginIframes) {
            const key = pf.id || pf.url;
            if (key) activeIframeKeys.add(key);
          }
          for (const key of seenPluginIframes.keys()) {
            if (!activeIframeKeys.has(key)) seenPluginIframes.delete(key);
          }
          for (const key of i18nFailureState.keys()) {
            if (key !== '__main__' && !activeIframeKeys.has(key)) i18nFailureState.delete(key);
          }
          if (!live.runtimeI18nActive) {
            seenPluginIframes.clear();
            i18nFailureState.delete('__main__');
          }

          const nowMs = Date.now();
          const isReadyForRetry = (key) => {
            const st = i18nFailureState.get(key);
            if (!st) return true;
            if (st.reloadRequiredSig === expectedIframeSig) return false;
            return nowMs >= st.nextRetryAt;
          };
          const recordFailure = (key, reloadRequired) => {
            const prev = i18nFailureState.get(key) || { count: 0, nextRetryAt: 0, reloadRequiredSig: null };
            const count = prev.count + 1;
            const delay = Math.min(30000, i18nRetryBaseMs * Math.pow(2, Math.min(count - 1, 4)));
            i18nFailureState.set(key, {
              count,
              nextRetryAt: Date.now() + delay,
              reloadRequiredSig: reloadRequired ? expectedIframeSig : prev.reloadRequiredSig
            });
          };

          const rawMainNeeds = Boolean(
            !live.runtimeI18nActive ||
            live.runtimeI18nBuildHash !== i18nBundle.buildHash ||
            live.runtimeI18nConfigSig !== i18nBundle.configSig
          );
          const mainNeedsI18n = rawMainNeeds && isReadyForRetry('__main__');
          const iframeNeedsI18n = pluginIframes.some(pf => {
            if (pf.hasWs === false) return false;
            const key = pf.id || pf.url;
            if (!key || !isReadyForRetry(key)) return false;
            const seen = seenPluginIframes.get(key);
            if (!seen) return true;
            if (seen.sig !== expectedIframeSig || seen.url !== (pf.url || '')) return true;
            return (nowMs - seen.checkedAt) >= iframeReverifyIntervalMs;
          });

          if (mainNeedsI18n || iframeNeedsI18n) {
            try {
              const i18nRes = await injectRuntimeI18nFn({
                rootDir,
                chineseConfig: i18nCfg,
                port: live.cdpPort || options.port,
                ...(options.strictPort ? { strictPort: true } : {})
              });
              if (i18nRes && typeof i18nRes.injectedCount === 'number') {
                runtimeI18nInjectedCount += i18nRes.injectedCount;
              }
              const targetResults = Array.isArray(i18nRes?.targets) ? i18nRes.targets : [];
              if (targetResults.length > 0) {
                for (const t of targetResults) {
                  const key = t.type === 'page' ? '__main__' : (t.id || t.url);
                  if (t.ok) {
                    if (t.type === 'iframe' && key) {
                      seenPluginIframes.set(key, {
                        sig: expectedIframeSig,
                        url: t.url || '',
                        checkedAt: Date.now()
                      });
                    }
                    if (key) i18nFailureState.delete(key);
                  } else if (key) {
                    if (t.type === 'iframe') seenPluginIframes.delete(key);
                    recordFailure(key, Boolean(t.reloadRequired));
                  }
                }
              } else if (!i18nRes?.ok && !i18nRes?.skipped) {
                recordFailure('__main__', Boolean(i18nRes?.reloadRequired));
              }
            } catch {
              recordFailure('__main__', false);
            }
          }
        } else {
          seenPluginIframes.clear();
          i18nFailureState.clear();
        }
      }

      if (cycles >= maxCycles) {
        exitReason = 'max_cycles';
        break;
      }
      await sleep(pollIntervalMs);
    }
  } finally {
    closeGuardFsWatcher();
    if (options.handleSignals !== false) {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
    }
    if (watchControlServer) {
      await watchControlServer.close();
      watchControlServer = null;
    }
    if (!selfReloaded) {
      if (exitReason === 'window_closed' || exitReason === 'stopped' || exitReason === 'startup_timeout' || exitReason === 'cdp_not_enabled') {
        await stopBridgeFn({ stateDir });
      }
      cleanupLockfile();
    }
  }

  return {
    ok: true,
    pid: process.pid,
    replacedPid,
    exitReason,
    cycles,
    injectedCount,
    runtimeI18nInjectedCount,
    disposedCount,
    cdpPromptCount,
    selfReloaded,
    persistent: isPersistent,
    guardRecoveryCount,
    lastGuardTick,
    controlledRestartCount,
    controlledRestartHistory
  };
}

async function stopWatchDaemon(options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const inTestMode = process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || Boolean(process.env.NODE_TEST_CONTEXT);
  if (inTestMode && !isIsolatedTestPath(stateDir)) {
    throw new Error(`测试模式拒绝在真实状态目录执行 stopWatchDaemon: ${stateDir}`);
  }
  const pidPath = getWatchPidPath(stateDir);
  const metaPath = getWatchMetaPath(stateDir);
  const watchPid = readWatchPid(stateDir);
  let watchStopped = false;

  if (watchPid && isPidAliveForUser(watchPid)) {
    watchStopped = await terminateProcessGracefully(watchPid, 2500);
  }
  try {
    if (fs.existsSync(pidPath)) fs.unlinkSync(pidPath);
  } catch {}
  try {
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  } catch {}

  const stoppedTargetPids = [];
  try {
    const targetsDir = path.join(stateDir, 'targets');
    if (fs.existsSync(targetsDir)) {
      const targetEntries = fs.readdirSync(targetsDir, { withFileTypes: true });
      const filterKey = options.customPath ? computeAsarTargetKey(path.resolve(String(options.customPath))) : null;
      for (const ent of targetEntries) {
        if (!ent.isDirectory()) continue;
        if (filterKey && ent.name !== filterKey) continue;
        const lockFile = path.join(targetsDir, ent.name, 'guard.lock');
        if (!fs.existsSync(lockFile)) continue;
        try {
          const lk = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
          if (lk?.pid && lk.pid !== process.pid && isPidAliveForUser(lk.pid)) {
            const stopped = await terminateProcessGracefully(lk.pid, 2500);
            if (stopped) {
              watchStopped = true;
              stoppedTargetPids.push(lk.pid);
            }
          }
        } catch {}
        try { fs.unlinkSync(lockFile); } catch {}
      }
    }
  } catch {}

  const bridgeRes = await stopLiveBridge({ stateDir });
  return {
    ok: true,
    watchStopped,
    watchPid: watchPid || stoppedTargetPids[0] || null,
    stoppedTargetPids,
    liveBridgeStopped: bridgeRes.stopped,
    liveBridgePid: bridgeRes.pid
  };
}

async function cmdStatus(customPath, cdpOptions = {}) {
  const effectiveStateDir = cdpOptions.stateDir || getStateDir();
  let asarPath = null;
  let targetSource = 'not_found';
  let targetKey = null;
  let recordedTargetMissing = false;
  let version = null;
  let asarPatched = false;
  let diskVersion = null;
  let diskRendererBuildId = null;
  let pluginVersion = null;
  try {
    pluginVersion = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || null;
  } catch {}
  try {
    const resolved = resolveAsarTarget(customPath, { stateDir: effectiveStateDir });
    targetSource = resolved.source || 'not_found';
    targetKey = resolved.targetKey || null;
    recordedTargetMissing = Boolean(resolved.recordedTargetMissing);
    if (resolved.ok && resolved.asarPath) {
      asarPath = resolved.asarPath;
      version = JSON.parse(extractAsarFile(asarPath, 'package.json').toString('utf8')).version;
      const utilsSource = extractAsarFile(asarPath, 'dist/utils.js').toString('utf8');
      asarPatched = utilsSource.includes('installContextMeter(win)');
      if (asarPatched) {
        try {
          const rBuf = extractAsarFile(asarPath, 'dist/meter-renderer.js');
          diskRendererBuildId = crypto.createHash('sha256').update(rBuf).digest('hex').slice(0, 16);
        } catch {}
      }
      try {
        const manifestRaw = extractAsarFile(asarPath, 'dist/meter-manifest.json');
        const mObj = JSON.parse(manifestRaw.toString('utf8'));
        if (mObj?.version) diskVersion = mObj.version;
      } catch {}
      if (!diskVersion && asarPatched) {
        const mPath = path.join(effectiveStateDir, 'installation.json');
        if (fs.existsSync(mPath)) {
          const inst = JSON.parse(fs.readFileSync(mPath, 'utf8'));
          if (inst?.meterVersion) diskVersion = inst.meterVersion;
        }
      }
    }
  } catch {}

  const live = await queryLiveWindow(cdpOptions);
  let macAsarIntegrity = null;
  if (asarPath) {
    try {
      const integ = inspectMacAsarIntegrity(asarPath, cdpOptions);
      if (integ.isMacAppBundle) macAsarIntegrity = integ;
    } catch {}
  }
  let liveSessionInfo = null;
  try {
    const lp = path.join(effectiveStateDir, '.live-session.json');
    if (fs.existsSync(lp)) {
      const raw = JSON.parse(fs.readFileSync(lp, 'utf8'));
      liveSessionInfo = { port: raw.port, pid: raw.pid, version: raw.version, backendSource: raw.backendSource || 'live-host', origins: raw.origins || (raw.origin ? [raw.origin] : []) };
    }
  } catch {}
  const watchPid = readWatchPid(effectiveStateDir);
  const py = resolvePython();
  let runtimeI18n = null;
  try {
    runtimeI18n = (live?.cdpEnabled && !live?.pageFrozen)
      ? await probeRuntimeI18nTargets({
          _discoverCdp: discoverCdpTargetsWithBrowserFallback,
          _createCdpClient: createPageCdpClientWithBrowserFallback,
          ...cdpOptions,
          stateDir: effectiveStateDir,
          port: live.cdpPort || cdpOptions.port
        })
      : buildEmptyRuntimeI18nProbe({ stateDir: effectiveStateDir });
  } catch {}
  let hostRecovery = null;
  let hostGuardOverview = null;
  try {
    const { inspectHostRecoveryState } = require(resolveLibModule('host-recovery'));
    const rec = inspectHostRecoveryState({ asarPath: asarPath || customPath, stateDir: effectiveStateDir, ...cdpOptions });
    hostRecovery = {
      state: rec.state,
      needsRecovery: Boolean(rec.needsRecovery),
      reason: rec.reason || null,
      hostRecordedVersion: rec.manifestVersion || null,
      hostDiskVersion: rec.hostVersion || null,
      targetSource: rec.targetSource || targetSource,
      targetKey: rec.targetKey || targetKey,
      preflightBlocked: Boolean(rec.preflight?.blocked),
      preflightReason: rec.preflight?.reason || null,
      guidance: rec.preflight?.guidance || null,
      backupsByVersionCount: Object.keys(rec.backupsByVersion || {}).length
    };
  } catch {}
  try {
    const { getHostGuardOverview } = require(resolveLibModule('host-guard'));
    hostGuardOverview = getHostGuardOverview({ asarPath: asarPath || customPath, stateDir: effectiveStateDir, ...cdpOptions });
  } catch {}
  const effectiveWatcherPid = (watchPid && isPidAliveForUser(watchPid))
    ? watchPid
    : (hostGuardOverview?.daemonRunning ? hostGuardOverview.daemonPid : null);
  const report = {
    pluginVersion,
    diskVersion: diskVersion || null,
    diskRendererBuildId,
    asarPath,
    targetSource,
    targetKey,
    recordedTargetMissing,
    antigravityVersion: version,
    asarPatched,
    ...(macAsarIntegrity ? { macAsarIntegrity } : {}),
    ...(hostRecovery ? { hostRecovery } : {}),
    ...(hostGuardOverview ? { hostGuard: hostGuardOverview } : {}),
    watcherRunning: Boolean(effectiveWatcherPid),
    watcherPid: effectiveWatcherPid,
    versions: {
      diskVersion: diskVersion || null,
      diskRendererBuildId,
      rendererVersion: live.version || null,
      ipcBackendVersion: live.ipcBackendVersion || null,
      liveHostVersion: liveSessionInfo?.version || null,
      effectiveBackendSource: live.effectiveBackendSource || live.liveBridgeAttached?.backendSource || null,
      effectiveBackendVersion: live.effectiveBackendVersion || live.liveBridgeAttached?.version || null
    },
    liveSession: liveSessionInfo,
    liveWindow: live,
    ...(runtimeI18n ? { runtimeI18n } : {}),
    pythonAttachmentScanner: py || 'unavailable (optional)'
  };
  console.log(JSON.stringify(report, null, 2));
  return report;
}

async function cmdCheck(customPath, cdpOptions = {}) {
  let pluginVersion = 'unknown';
  try {
    pluginVersion = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || 'unknown';
  } catch {}
  console.log(`Antigravity 对话上下文查看器 v${pluginVersion}: 正在执行环境预检...`);
  console.log(`  - Node.js 运行时: ${process.version} (${process.execPath})`);
  let asarPath = null;
  try {
    asarPath = findAsarPath(customPath);
    const version = JSON.parse(asar.extractFile(asarPath, 'package.json').toString('utf8')).version;
    console.log(`  - Antigravity 路径: ${asarPath} (v${version})`);
  } catch (e) {
    console.error(`  Antigravity 路径探测失败: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  const macIntegrity = inspectMacAsarIntegrity(asarPath, cdpOptions);
  if (macIntegrity.isMacAppBundle) {
    console.log(`  - macOS ASAR 完整性 (ElectronAsarIntegrity): ${macIntegrity.hasAsarIntegrity === true ? `已启用 (${macIntegrity.integrityAlgorithm || 'SHA256'})` : (macIntegrity.hasAsarIntegrity === false ? '未启用' : '未知/不可读')}`);
    console.log(`  - macOS 代码签名: ${macIntegrity.signatureStatus}${macIntegrity.teamIdentifier ? ` (TeamIdentifier=${macIntegrity.teamIdentifier})` : ''}${macIntegrity.hardenedRuntime ? ' [Hardened Runtime]' : ''}`);
    console.log(`  - macOS 推荐入口: ${macIntegrity.recommendedEntry} (${macIntegrity.reason})`);
  }
  const py = resolvePython();
  console.log(`  - Python 附件深度解析器: ${py || '未检测到（基础上下文统计不受影响）'}`);
  let hasPreflightBlocker = false;
  try {
    const { inspectHostRecoveryState } = require(resolveLibModule('host-recovery'));
    const rec = inspectHostRecoveryState({ asarPath, stateDir: cdpOptions.stateDir || getStateDir(), ...cdpOptions });
    const recLabel = rec.state === 'healthy'
      ? '正常'
      : (rec.state === 'not_installed' ? '未安装（全新宿主）' : `需要恢复 (${rec.state}: ${rec.reason})`);
    console.log(`  - 宿主覆盖/恢复探测: ${recLabel}`);
    console.log(`  - 入口结构与语法预检: ${rec.preflight?.structureValid ? '通过' : `未通过 (${rec.preflight?.structureStage || rec.preflight?.reason || 'unknown'})`}`);
    if (rec.needsRecovery && !rec.preflight?.blocked) {
      console.log('    建议执行: node cli.js recover');
    } else if (rec.preflight?.blocked) {
      hasPreflightBlocker = true;
      console.error(`    写前拦截 [阶段=${rec.preflight.structureStage || rec.preflight.reason || 'blocked'}]: ${rec.preflight.guidance}`);
    }
  } catch (e) {
    hasPreflightBlocker = true;
    console.error(`  宿主结构预检异常: ${e?.message || e}`);
  }
  const queryFn = typeof cdpOptions._queryLiveWindow === 'function' ? cdpOptions._queryLiveWindow : queryLiveWindow;
  const live = await queryFn(cdpOptions);
  if (live.running && live.cdpEnabled !== false) {
    const windowNote = live.pageFrozen
      ? '，已定位主窗口但当前处于系统锁屏或后台休眠冻结状态'
      : (live.pageFound ? '' : '，当前暂无打开的主窗口');
    console.log(`  - 运行中窗口 CDP 状态: 已连接 (端口 ${live.cdpPort}${windowNote})`);
  } else {
    const procRunning = await isAntigravityHostRunning(customPath, cdpOptions);
    const hostRunning = procRunning || Boolean(live.running && live.cdpEnabled === false && live.discoverySource !== 'daemon_hub');
    if (hostRunning) {
      let target = null;
      try { target = resolveAntigravityHostTarget(customPath, cdpOptions); } catch {}
      const portHint = cdpOptions.port || DEFAULT_LAUNCH_CDP_PORT;
      const portArg = cdpOptions.port ? ` --port ${cdpOptions.port}` : '';
      const manualCmd = formatManualCdpLaunchCommand(target, portHint);
      console.log(`  - 运行中窗口状态: 客户端正在运行，但未开启 CDP 调试端口（可运行 node cli.js live${portArg} --relaunch 自动重开挂载，或手动执行: ${manualCmd}）`);
    } else {
      console.log('  - 运行中窗口 CDP 状态: 客户端未运行（运行 node cli.js live 或 watch 可自动带调试端口启动并挂载）');
    }
  }
  if (hasPreflightBlocker) {
    console.error('环境预检未通过，当前目标存在写前拦截条件，请按上方提示处理（勿直接改盘）。');
    process.exitCode = 1;
    return;
  }
  console.log('环境预检通过。');
}

async function cmdLive(customPath = null, cdpOptions = {}, options = {}) {
  const bundleRoot = options.bundleDir ? path.resolve(options.bundleDir) : __dirname;
  let meterVersion = null;
  try {
    meterVersion = JSON.parse(fs.readFileSync(path.join(bundleRoot, 'package.json'), 'utf8')).version || null;
  } catch {}
  const ensured = await ensureLiveWindowAvailable(customPath, cdpOptions, {
    autoLaunch: options.autoLaunch !== false,
    relaunch: Boolean(options.relaunch),
    ...options
  });
  if (!ensured.ok) {
    if (options.quietNoWindow || process.env.AG_QUIET_NO_WINDOW === '1') {
      if (process.env.AG_EMIT_INSTALL_META === '1') {
        console.log('__AG_INSTALL_META__=' + JSON.stringify({
          meterVersion,
          liveInjected: false,
          backendHotReloaded: false,
          backendVersion: null,
          backendSource: null,
          liveHostPid: null,
          reason: ensured.reason || 'no_running_window',
          ...(ensured.pageFrozen ? { cdpEnabled: true, pageFound: true, pageFrozen: true } : {})
        }));
      }
      return {
        ok: false,
        skipped: true,
        reason: ensured.reason || 'no_running_window',
        manualCmd: ensured.manualCmd || null,
        ...(ensured.pageFrozen ? { cdpEnabled: true, pageFound: true, pageFrozen: true, port: ensured.port || null } : {})
      };
    }
    if (ensured.reason === 'page_frozen' || ensured.pageFrozen === true) {
      throw createFrozenPageLiveError({
        port: ensured.port || cdpOptions.port,
        windowCount: ensured.windowCount || ensured.live?.windowCount || 1,
        includePortFlag: Boolean(cdpOptions.port)
      });
    }
    const portArg = cdpOptions.port ? ` --port ${cdpOptions.port}` : '';
    if (ensured.reason === 'port_occupied') {
      throw new Error(ensured.error || `指定的 CDP 端口 (${ensured.port}) 已被其他进程占用`);
    }
    if (ensured.reason === 'cdp_disabled_inside_host') {
      throw new Error(
        `检测到 Antigravity 正在运行但未开启 CDP 调试端口（v2.33.0+ 默认关闭；当前位于客户端内部会话，已阻止自动重启宿主）。请在外部终端运行: node cli.js live${portArg} --relaunch（或手动退出后执行: ${ensured.manualCmd}）`
      );
    }
    if (ensured.reason === 'cdp_disabled_needs_relaunch') {
      throw new Error(
        `检测到 Antigravity 正在运行但未开启 CDP 调试端口（v2.33.0+ 默认关闭）。请运行 node cli.js live${portArg} --relaunch 自动重开并挂载，或手动退出后执行: ${ensured.manualCmd}`
      );
    }
    if (ensured.reason === 'relaunch_quit_timeout') {
      throw new Error(
        `等待 Antigravity 优雅退出超时，未强制终止进程。请手动退出客户端后重新运行 node cli.js live（或执行: ${ensured.manualCmd}）`
      );
    }
    if (ensured.reason === 'launch_timeout') {
      throw new Error('已拉起 Antigravity，但等待主窗口 CDP 就绪超时。请待窗口加载完成后重试 node cli.js live。');
    }
    throw new Error('未检测到运行中的 Antigravity 主窗口，请先打开 Antigravity 或使用 node cli.js watch。');
  }

  const effectiveCdpOptions = {
    ...cdpOptions,
    ...(ensured.port && !cdpOptions.port ? { port: ensured.port } : {}),
    ...(options.stateDir ? { stateDir: options.stateDir } : {}),
    ...(options.bundleDir ? { bundleDir: bundleRoot } : {})
  };
  const ensureBridgeFn = typeof options._ensureBridge === 'function' ? options._ensureBridge : ensureLiveBridgeIfNeeded;
  const hotInjectFn = typeof options._hotInject === 'function' ? options._hotInject : invokeHotInjectWithBrowserFallback;

  const bridgePrep = await ensureBridgeFn(ensured.live, effectiveCdpOptions);
  let report;
  try {
    report = await hotInjectFn({
      ...effectiveCdpOptions,
      source: options.source || (process.env.AG_EMIT_INSTALL_META === '1' ? 'cli-live-update' : 'cli-live'),
      liveInfo: bridgePrep.liveInfo || null,
      liveVerified: Boolean(bridgePrep.ready && bridgePrep.liveInfo),
      preferLiveHost: Boolean(bridgePrep.ready && bridgePrep.backendSource === 'live-host'),
      clearStaleLiveBridge: Boolean(bridgePrep.clearStaleLiveBridge)
    });
  } catch (liveErr) {
    await rollbackPreparedLiveBridge(bridgePrep);
    throw liveErr;
  }
  if (!report.ok) {
    await rollbackPreparedLiveBridge(bridgePrep);
    if (report.pageFrozen === true || report.reason === 'page_frozen') {
      throw createFrozenPageLiveError({
        port: ensured.port || cdpOptions.port,
        windowCount: report.windowCount || ensured.live?.windowCount || 1,
        includePortFlag: Boolean(cdpOptions.port)
      });
    }
    throw new Error('未检测到运行中的 Antigravity 主窗口，请先打开 Antigravity 或使用 node cli.js watch。');
  }
  const deferKillPid = Number(process.env.AG_DEFER_KILL_LIVE_HOST_PID || 0);
  if (bridgePrep.previousLiveInfo && (!deferKillPid || Number(bridgePrep.previousLiveInfo.pid) !== deferKillPid)) {
    await shutdownLiveHostGracefully(bridgePrep.previousLiveInfo);
  }
  let runtimeI18nReport = null;
  const canRunRuntimeI18n = typeof options._injectRuntimeI18n === 'function' || !options._hotInject;
  if (canRunRuntimeI18n) {
    const i18nCfg = resolveRuntimeChineseConfig({
      stateDir: options.stateDir,
      ...(typeof options.chinese === 'boolean' ? { enabled: options.chinese } : {})
    });
    if (i18nCfg.shouldInject) {
      const injectFn = typeof options._injectRuntimeI18n === 'function'
        ? options._injectRuntimeI18n
        : injectRuntimeI18nIntoTargets;
      runtimeI18nReport = await injectFn({
        _discoverCdp: discoverCdpTargetsWithBrowserFallback,
        _createCdpClient: createPageCdpClientWithBrowserFallback,
        ...effectiveCdpOptions,
        stateDir: options.stateDir,
        chineseConfig: i18nCfg
      });
    }
  }
  if (!options.silent) {
    console.log(`已通过 CDP 热注入当前运行的 ${report.injectedCount}/${report.windowCount} 个 Antigravity 窗口。`);
    if (runtimeI18nReport?.ok && runtimeI18nReport.targetCount > 0) {
      console.log(`已同步通过 CDP 注入运行时简体中文界面 (${runtimeI18nReport.injectedCount} 新注入 / ${runtimeI18nReport.skippedCount} 已激活，共 ${runtimeI18nReport.targetCount} 个目标)`);
    }
  }
  const reportBackendVersion = report.backendVersion || bridgePrep.backendVersion || meterVersion;
  const reportBackendSource = report.backendSource || bridgePrep.backendSource || null;
  const backendAligned = Boolean(meterVersion ? reportBackendVersion === meterVersion : bridgePrep.ready);
  if (process.env.AG_EMIT_INSTALL_META === '1') {
    console.log('__AG_INSTALL_META__=' + JSON.stringify({
      meterVersion,
      liveInjected: true,
      backendHotReloaded: backendAligned,
      backendVersion: reportBackendVersion,
      backendSource: reportBackendSource,
      liveHostPid: bridgePrep.liveInfo?.pid || null
    }));
  }
  return { ...report, ...(runtimeI18nReport ? { runtimeI18n: runtimeI18nReport } : {}), action: ensured.action, port: ensured.port, backendVersion: reportBackendVersion, backendSource: reportBackendSource };
}

async function cmdUpdate(customPath = null, cdpOptions = {}, options = {}) {
  const { checkUpdateAsync, applyUpdateAsync } = require(resolveLibModule('meter-collector'));
  const checkFn = typeof options._checkUpdate === 'function' ? options._checkUpdate : checkUpdateAsync;
  const applyFn = typeof options._applyUpdate === 'function' ? options._applyUpdate : applyUpdateAsync;
  const checkOnly = Boolean(options.checkOnly);
  const wantJson = Boolean(options.json);
  const silent = Boolean(options.silent);

  let targetMode = null;
  if (options.wantInstall) {
    targetMode = 'install';
  } else if (options.wantLive || options.wantWatch) {
    targetMode = 'live';
  } else {
    let diskPatched = false;
    let macBlocked = false;
    try {
      const inspectFn = options._inspectDiskModules || require(resolveLibModule('modules-config')).inspectDiskModules;
      const disk = inspectFn(customPath || null);
      diskPatched = Boolean(disk && (disk.meter || disk.chinese || disk.proxy));
      const asarToCheck = disk?.asarPath || customPath || null;
      if (asarToCheck && ((options.platform || process.platform) === 'darwin') && !options.forceMacAsar) {
        const macInfo = inspectMacAsarIntegrity(asarToCheck);
        macBlocked = Boolean(macInfo && macInfo.isMacAppBundle && macInfo.hasAsarIntegrity === true);
      }
    } catch {}
    targetMode = (diskPatched && !macBlocked) ? 'install' : 'live';
  }

  const checkOpts = {
    force: true,
    ...(targetMode === 'live' ? { liveOnly: true } : {}),
    ...(customPath ? { asarPath: customPath } : {}),
    ...(options.stateDir ? { stateDir: options.stateDir } : {}),
    ...(options.agDir ? { agDir: options.agDir } : {}),
    ...(options.beta === true ? { allowBetaUpdates: true } : {}),
    ...(options._requestGithubUrl ? { _requestGithubUrl: options._requestGithubUrl } : {}),
    ...(options._inspectDiskModules ? { _inspectDiskModules: options._inspectDiskModules } : {})
  };
  const chk = await checkFn(checkOpts);
  if (!chk || chk.ok === false) {
    throw new Error(chk?.error || '检查官方更新失败');
  }

  if (checkOnly) {
    if (wantJson) {
      console.log(JSON.stringify(chk, null, 2));
    } else if (!silent) {
      if (chk.hasUpdate) {
        console.log(`发现新版本: v${chk.currentVersion} -> v${chk.latestVersion} (${chk.htmlUrl || ''})`);
        if (chk.releaseNotes) {
          console.log('--- 更新摘要 ---');
          console.log(chk.releaseNotes);
        }
      } else {
        console.log(`当前已是最新版本 (v${chk.installedVersion || chk.currentVersion})`);
      }
    }
    return chk;
  }

  if (!chk.hasUpdate) {
    const activeVer = chk.installedVersion || chk.currentVersion;
    if (!wantJson && !silent) {
      console.log(`当前已是最新版本 (v${activeVer})`);
    }
    let followUp = null;
    if (options.wantLive) {
      followUp = await cmdLive(customPath, cdpOptions, {
        autoLaunch: !options.noLaunch,
        relaunch: Boolean(options.relaunch),
        silent: wantJson || silent,
        ...(options.stateDir ? { stateDir: options.stateDir } : {}),
        ...(options._liveOpts || {})
      });
    } else if (options.wantWatch) {
      followUp = await runWatchDaemon({
        ...cdpOptions,
        customPath,
        ...(options.stateDir ? { stateDir: options.stateDir } : {}),
        autoBootstrapHost: !options.noLaunch,
        autoLaunch: !options.noLaunch,
        relaunch: Boolean(options.relaunch),
        silent: wantJson || silent,
        ...(options._watchOpts || {})
      });
    }
    const out = { ok: true, upToDate: true, mode: targetMode, version: activeVer, followUp };
    if (wantJson) console.log(JSON.stringify(out, null, 2));
    return out;
  }

  if (!wantJson && !silent) {
    console.log(`发现新版本 v${chk.currentVersion} -> v${chk.latestVersion} (${targetMode === 'live' ? '免改盘模式' : '持久化安装模式'})，正在下载并校验 SHA-256...`);
  }
  const applyRes = await applyFn({
    version: chk.latestVersion,
    currentVersion: chk.currentVersion,
    allowBetaUpdates: Boolean(options.beta || chk.allowBetaUpdates || chk.prerelease),
    prerelease: Boolean(chk.prerelease),
    mode: targetMode,
    liveOnly: targetMode === 'live',
    targetPath: customPath || undefined,
    stateDir: options.stateDir || undefined,
    agDir: options.agDir || undefined,
    bundleDir: options.bundleDir || __dirname,
    cdpPort: cdpOptions.port || undefined,
    autoLaunch: Boolean(options.wantLive && !options.noLaunch),
    relaunch: Boolean(options.relaunch),
    skipLiveReload: Boolean(options.wantWatch || options.skipLiveReload),
    forceMacAsar: Boolean(options.forceMacAsar),
    allowIntegrityOverride: Boolean(options.forceMacAsar),
    ...(options._requestGithubUrl ? { _requestGithubUrl: options._requestGithubUrl } : {}),
    ...(options._extractZip ? { _extractZip: options._extractZip } : {}),
    ...(options._spawn ? { _spawn: options._spawn } : {})
  });

  if (!applyRes || !applyRes.ok) {
    throw new Error(applyRes?.error || '更新安装失败');
  }

  const stagedInfo = targetMode === 'live'
    ? getStagedLiveRuntime(options.stateDir ? { stateDir: options.stateDir } : {})
    : null;
  const resolvedLiveRuntimeDir = applyRes.liveRuntimeDir || stagedInfo?.dir || null;

  let liveFollowUp = null;
  if (targetMode === 'live' && !options.wantWatch && !options.skipLiveReload && !applyRes.liveInjected && (options.wantLive || options._liveOpts)) {
    try {
      liveFollowUp = await cmdLive(customPath, cdpOptions, {
        autoLaunch: Boolean(options.wantLive && !options.noLaunch),
        relaunch: Boolean(options.relaunch),
        quietNoWindow: !options.wantLive,
        silent: wantJson || silent,
        source: 'cli-live-update',
        ...(options.stateDir ? { stateDir: options.stateDir } : {}),
        ...(resolvedLiveRuntimeDir ? { bundleDir: resolvedLiveRuntimeDir } : {}),
        ...(options._liveOpts || {})
      });
    } catch (liveErr) {
      if (options.wantLive) throw liveErr;
    }
  }

  const effectiveLiveInjected = Boolean(applyRes.liveInjected || liveFollowUp?.ok);
  if (!wantJson && !silent) {
    if (applyRes.mode === 'live' || targetMode === 'live') {
      console.log(`已下载校验并暂存免改盘运行时至 v${applyRes.version}`);
      if (applyRes.bundleSynced && applyRes.bundleDir) {
        console.log(`   - 本地独立发行包已同步更新: ${applyRes.bundleDir}`);
      } else if (applyRes.bundleSkippedReason === 'git_worktree') {
        console.log('   - 检测到当前位于 Git 源码仓库，已保护工作区源码不被覆盖（仅同步 live-runtime）');
      }
      if (!options.wantWatch) {
        if (effectiveLiveInjected) {
          console.log(`   - 运行中窗口热刷新: 界面与后台已即时切换至 v${applyRes.version}`);
        } else {
          console.log('   - 运行中窗口热刷新: 当前未检测到开启 CDP 的窗口（由 watch 自动切换，或运行 node cli.js live 加载新版）');
        }
      }
    } else {
      console.log(`已完成持久化升级至 v${applyRes.version}${effectiveLiveInjected ? '（运行中窗口已即时生效）' : '（重启客户端后完整生效）'}`);
    }
  }

  let watchResult = null;
  if (options.wantWatch) {
    const nextBundleDir = (applyRes.bundleSynced && applyRes.bundleDir)
      ? applyRes.bundleDir
      : (resolvedLiveRuntimeDir || undefined);
    const nextWatchScript = (nextBundleDir && fs.existsSync(path.join(nextBundleDir, 'cli.js')))
      ? path.join(nextBundleDir, 'cli.js')
      : undefined;
    watchResult = await runWatchDaemon({
      ...cdpOptions,
      customPath,
      ...(options.stateDir ? { stateDir: options.stateDir } : {}),
      ...(nextBundleDir ? { bundleDir: nextBundleDir } : {}),
      ...(nextWatchScript ? { watchScript: nextWatchScript } : {}),
      ...(applyRes.version ? { expectedVersion: applyRes.version } : {}),
      autoBootstrapHost: !options.noLaunch,
      autoLaunch: !options.noLaunch,
      relaunch: Boolean(options.relaunch),
      silent: wantJson || silent,
      ...(options._watchOpts || {})
    });
  }

  const finalOut = {
    ...applyRes,
    mode: applyRes.mode || targetMode,
    liveInjected: effectiveLiveInjected,
    ...(resolvedLiveRuntimeDir && !applyRes.liveRuntimeDir ? { liveRuntimeDir: resolvedLiveRuntimeDir } : {}),
    upToDate: false,
    ...(liveFollowUp ? { liveFollowUp } : {}),
    ...(watchResult ? { watchResult } : {})
  };
  if (wantJson) console.log(JSON.stringify(finalOut, null, 2));
  return finalOut;
}

async function runMacDockLauncher(customPath = null, cdpOptions = {}, options = {}) {
  const stateDir = options.stateDir || getStateDir();
  const target = resolveAntigravityHostTarget(customPath, options);
  const queryFn = typeof options._queryLiveWindow === 'function' ? options._queryLiveWindow : queryLiveWindow;
  const runLiveFn = typeof options._runLiveCommand === 'function' ? options._runLiveCommand : runLiveCommand;
  const activateHost = () => {
    if (typeof options._activateHost === 'function') {
      try { options._activateHost(target); } catch { }
      return;
    }
    if (target?.platform !== 'darwin' || process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') return;
    try {
      const appRef = target.appBundlePath || 'Antigravity';
      execFileSync('osascript', [
        '-e', 'on run argv',
        '-e', 'tell application (item 1 of argv) to activate',
        '-e', 'end run',
        '--',
        appRef
      ], { stdio: 'ignore', timeout: 5000 });
    } catch { }
  };

  let watchPid = readWatchPid(stateDir);
  let watcherStarted = false;
  let watcherRunning = Boolean(watchPid && isPidAliveForUser(watchPid));
  if (!watcherRunning && options.ensureWatcher !== false) {
    const staged = getStagedLiveRuntime({ stateDir });
    const watchScript = options.watchScript
      || (staged && compareVersions(staged.version, PROJECT_VERSION) > 0 ? path.join(staged.dir, 'cli.js') : __filename);
    const watchArgs = [watchScript, 'watch', '--persistent', '--live-only', '--no-launch'];
    if (cdpOptions.port) watchArgs.push('--port', String(cdpOptions.port));
    if (customPath) watchArgs.push('--path', customPath);
    const spawner = typeof options._spawnWatch === 'function' ? options._spawnWatch : spawn;
    let stdioOpt = 'ignore';
    let logFd = null;
    try {
      const logPath = path.join(os.homedir(), 'Library', 'Logs', 'antigravity-context-meter.log');
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      logFd = fs.openSync(logPath, 'a');
      stdioOpt = ['ignore', logFd, logFd];
    } catch { }
    try {
      const child = spawner(process.execPath, watchArgs, {
        detached: true,
        stdio: stdioOpt,
        windowsHide: true,
        env: { ...process.env, AG_METER_STATE_DIR: stateDir }
      });
      attachDetachedSpawnSafely(child, options.onSpawnError);
      watcherStarted = true;
      watchPid = child?.pid || readWatchPid(stateDir);
      watcherRunning = Boolean(watchPid);
    } finally {
      if (logFd != null) {
        try { fs.closeSync(logFd); } catch { }
      }
    }
  }

  const forceRelaunch = options.forceRelaunch === true;
  const noTunMode = options.noTun === true;
  const initialLive = await queryFn(cdpOptions);
  const effectiveCdpPort = cdpOptions.port || initialLive?.cdpPort || initialLive?.port || null;
  if (!forceRelaunch && initialLive && initialLive.running && initialLive.pageFound) {
    if (noTunMode && !isHostRunningWithProxyArg(target, options)) {
      if (options.relaunch === false) {
        return {
          ok: false,
          reason: 'host_missing_notun_args',
          error: '检测到当前 Antigravity 宿主未携带免 TUN 代理参数；请先完全退出 Antigravity（Cmd + Q），再点击 Antigravity (No-TUN) 重新启动。',
          watcherRunning,
          watcherPid: watchPid || null,
          hostPath: target?.execPath || null
        };
      }
    } else {
      let mounted = Boolean(initialLive.active);
      let i18nActive = isLiveRuntimeI18nActive(initialLive);
      const { loadModulesConfig } = require(resolveLibModule('modules-config'));
      const modCfg = loadModulesConfig(stateDir);
      const desiredChineseEnabled = Boolean(modCfg?.modules?.chinese?.enabled && String(modCfg?.modules?.chinese?.language || '').toLowerCase() !== 'en');
      if (!mounted || (desiredChineseEnabled && !i18nActive)) {
        try {
          const rep = await runLiveFn({ ...cdpOptions, port: effectiveCdpPort, stateDir }, customPath, { ...options, source: 'cli-launcher' });
          mounted = Boolean(rep?.ok);
          if (mounted) {
            const snapAfter = await queryFn({ ...cdpOptions, port: effectiveCdpPort, stateDir }).catch(() => null);
            if (snapAfter) i18nActive = isLiveRuntimeI18nActive(snapAfter);
            else if (rep?.runtimeI18n?.ok) i18nActive = true;
          }
        } catch { }
      }
      activateHost();
      return {
        ok: true,
        mode: 'focused_existing_cdp',
        port: effectiveCdpPort,
        mounted,
        i18nActive,
        watcherRunning,
        watcherStarted,
        watcherPid: watchPid || null,
        hostPath: target?.execPath || null,
        appBundlePath: target?.appBundlePath || null
      };
    }
  }

  const hostRunning = Boolean(
    (initialLive && initialLive.running) ||
    await isAntigravityHostRunning(customPath, { ...options, _hostTarget: target })
  );

  let mode = 'launched_with_cdp';
  if (hostRunning) {
    if (options.relaunch === false) {
      const portHint = effectiveCdpPort || DEFAULT_LAUNCH_CDP_PORT;
      return {
        ok: false,
        reason: noTunMode ? 'host_missing_notun_args' : 'cdp_not_enabled',
        error: noTunMode
          ? '检测到当前 Antigravity 宿主未携带免 TUN 代理或 CDP 调试参数；请先完全退出 Antigravity（Cmd + Q），再点击 Antigravity (No-TUN) 重新启动。'
          : 'Antigravity 正在运行但未开启 CDP 调试端口（已指定 --no-relaunch）。',
        manualCmd: formatManualCdpLaunchCommand(target, portHint),
        watcherRunning,
        watcherPid: watchPid || null,
        hostPath: target?.execPath || null
      };
    }
    if (isRunningInsideAntigravitySession(options.env || process.env)) {
      return {
        ok: false,
        reason: 'inside_antigravity_session',
        error: '当前位于 Antigravity 内部会话中，禁止自动重启宿主；请在外部终端执行或在 Dock 外部单击启动器。',
        watcherRunning,
        watcherPid: watchPid || null,
        hostPath: target?.execPath || null
      };
    }
    const quitOk = await quitAntigravityHostGracefully(target, customPath, options);
    if (!quitOk) {
      return {
        ok: false,
        reason: 'relaunch_quit_timeout',
        error: '等待旧 Antigravity 窗口退出超时，请确认无未保存弹窗后重试。',
        watcherRunning,
        watcherPid: watchPid || null,
        hostPath: target?.execPath || null
      };
    }
    mode = 'relaunched_with_cdp';
  }

  let port;
  try {
    port = await pickAvailableCdpPort(effectiveCdpPort, { ...options, checkPortOccupied: Boolean(effectiveCdpPort) });
  } catch (err) {
    return {
      ok: false,
      reason: err?.code === 'CDP_PORT_OCCUPIED' ? 'port_occupied' : 'port_pick_failed',
      error: err?.message || String(err),
      watcherRunning,
      watcherPid: watchPid || null,
      hostPath: target?.execPath || null
    };
  }

  await launchAntigravityHostWithCdp(target, port, options);
  const ready = await waitForLiveWindowReady({ ...cdpOptions, port }, options);
  if (!ready) {
    return {
      ok: false,
      reason: 'launch_timeout',
      port,
      error: `已拉起 Antigravity (--remote-debugging-port=${port})，但等待窗口就绪超时。`,
      watcherRunning,
      watcherPid: watchPid || null,
      hostPath: target?.execPath || null
    };
  }

  let mounted = Boolean(ready.active);
  let i18nActive = isLiveRuntimeI18nActive(ready);
  const { loadModulesConfig } = require(resolveLibModule('modules-config'));
  const modCfg = loadModulesConfig(stateDir);
  const desiredChineseEnabled = Boolean(modCfg?.modules?.chinese?.enabled && String(modCfg?.modules?.chinese?.language || '').toLowerCase() !== 'en');
  const settleDeadline = Date.now() + (options.mountWaitMs ?? 6000);
  while ((!mounted || (desiredChineseEnabled && !i18nActive)) && Date.now() < settleDeadline) {
    await new Promise(r => setTimeout(r, options.mountPollMs ?? 300));
    const snap = await queryFn({ ...cdpOptions, port, stateDir });
    if (snap && snap.running && snap.pageFound && snap.active) {
      mounted = true;
      i18nActive = isLiveRuntimeI18nActive(snap);
      if (!desiredChineseEnabled || i18nActive) {
        break;
      }
    }
  }
  if (!mounted || (desiredChineseEnabled && !i18nActive)) {
    try {
      const rep = await runLiveFn({ ...cdpOptions, port, stateDir }, customPath, { ...options, source: 'cli-launcher' });
      mounted = Boolean(rep?.ok);
      if (mounted) {
        const snapAfter = await queryFn({ ...cdpOptions, port, stateDir }).catch(() => null);
        if (snapAfter) i18nActive = isLiveRuntimeI18nActive(snapAfter);
        else if (rep?.runtimeI18n?.ok) i18nActive = true;
      }
    } catch { }
  }

  activateHost();
  const finalWatchPid = readWatchPid(stateDir) || watchPid || null;
  return {
    ok: true,
    mode,
    port,
    mounted,
    i18nActive,
    watcherRunning: Boolean(finalWatchPid && (options._spawnWatch ? true : isPidAliveForUser(finalWatchPid))),
    watcherStarted,
    watcherPid: finalWatchPid,
    hostPath: target?.execPath || null,
    appBundlePath: target?.appBundlePath || null,
    launchArg: `--remote-debugging-port=${port}`
  };
}

async function runLiveCommand(cdpOptions = {}, customPath = null, options = {}) {
  if (typeof cdpOptions === 'string' || (cdpOptions === null && typeof customPath === 'object' && customPath !== null)) {
    const tmp = cdpOptions;
    cdpOptions = customPath || {};
    customPath = typeof tmp === 'string' ? tmp : null;
  }
  const extraOpts = options && typeof options === 'object' ? options : {};
  const effectiveStateDir = extraOpts.stateDir || cdpOptions.stateDir;
  const effectiveSource = extraOpts.source || cdpOptions.source || 'cli-live';
  const queryFn = typeof cdpOptions._queryLiveWindow === 'function'
    ? cdpOptions._queryLiveWindow
    : (typeof extraOpts._queryLiveWindow === 'function' ? extraOpts._queryLiveWindow : queryLiveWindow);
  const liveBefore = await queryFn(cdpOptions);
  if (liveBefore.running && liveBefore.pageFound && liveBefore.pageFrozen === true) {
    throw createFrozenPageLiveError({
      port: liveBefore.cdpPort || cdpOptions.port,
      windowCount: liveBefore.windowCount || 1,
      includePortFlag: Boolean(cdpOptions.port)
    });
  }
  if (liveBefore.running && liveBefore.cdpEnabled === false && !liveBefore.pageFound) {
    const guidance = buildManualCdpRestartGuidance(customPath, cdpOptions);
    const err = new Error(guidance.lines.join('\n'));
    err.code = 'CDP_NOT_ENABLED';
    err.guidance = guidance;
    throw err;
  }
  const ensureBridgeFn = typeof cdpOptions._ensureBridge === 'function'
    ? cdpOptions._ensureBridge
    : (typeof extraOpts._ensureBridge === 'function' ? extraOpts._ensureBridge : ensureLiveBridgeIfNeeded);
  const bridgePrep = await ensureBridgeFn(liveBefore, cdpOptions);
  const hotInjectOverride = typeof cdpOptions._hotInject === 'function'
    ? cdpOptions._hotInject
    : (typeof extraOpts._hotInject === 'function' ? extraOpts._hotInject : null);
  let report;
  try {
    const injectFn = hotInjectOverride || invokeHotInjectWithBrowserFallback;
    report = await injectFn({
      ...cdpOptions,
      source: effectiveSource,
      liveInfo: bridgePrep.liveInfo || null,
      liveVerified: Boolean(bridgePrep.ready && bridgePrep.liveInfo),
      preferLiveHost: Boolean(bridgePrep.ready && bridgePrep.backendSource === 'live-host'),
      clearStaleLiveBridge: Boolean(bridgePrep.clearStaleLiveBridge)
    });
  } catch (liveErr) {
    await rollbackPreparedLiveBridge(bridgePrep);
    throw liveErr;
  }
  if (!report.ok) {
    await rollbackPreparedLiveBridge(bridgePrep);
    if (report.pageFrozen === true || report.reason === 'page_frozen') {
      throw createFrozenPageLiveError({
        port: report.cdpPort || liveBefore?.cdpPort || cdpOptions.port,
        windowCount: report.windowCount || liveBefore?.windowCount || 1,
        includePortFlag: Boolean(cdpOptions.port)
      });
    }
    if (report.reason === 'cdp_not_enabled') {
      const guidance = buildManualCdpRestartGuidance(customPath, cdpOptions);
      const err = new Error(guidance.lines.join('\n'));
      err.code = 'CDP_NOT_ENABLED';
      err.guidance = guidance;
      throw err;
    }
    throw new Error('未检测到运行中的 Antigravity 主窗口，请先打开 Antigravity 或使用 node cli.js watch。');
  }
  if (bridgePrep.previousLiveInfo) {
    await shutdownLiveHostGracefully(bridgePrep.previousLiveInfo);
  }
  let runtimeI18nReport = null;
  const injectRuntimeI18nOverride = typeof extraOpts._injectRuntimeI18n === 'function'
    ? extraOpts._injectRuntimeI18n
    : (typeof cdpOptions._injectRuntimeI18n === 'function' ? cdpOptions._injectRuntimeI18n : null);
  const canRunRuntimeI18n = Boolean(injectRuntimeI18nOverride) || !hotInjectOverride;
  if (canRunRuntimeI18n) {
    const chineseOpt = typeof extraOpts.chinese === 'boolean' ? extraOpts.chinese : cdpOptions.chinese;
    const i18nCfg = resolveRuntimeChineseConfig({
      stateDir: effectiveStateDir,
      ...(typeof chineseOpt === 'boolean' ? { enabled: chineseOpt } : {})
    });
    if (i18nCfg.shouldInject) {
      const injectFn = injectRuntimeI18nOverride || injectRuntimeI18nIntoTargets;
      const effectivePort = cdpOptions.port || liveBefore?.cdpPort || liveBefore?.port || undefined;
      try {
        runtimeI18nReport = await injectFn({
          _discoverCdp: discoverCdpTargetsWithBrowserFallback,
          _createCdpClient: createPageCdpClientWithBrowserFallback,
          ...cdpOptions,
          ...(effectivePort ? { port: effectivePort } : {}),
          ...(effectiveStateDir ? { stateDir: effectiveStateDir } : {}),
          ...(extraOpts.rootDir ? { rootDir: extraOpts.rootDir } : {}),
          ...(extraOpts.bundleDir ? { rootDir: path.resolve(extraOpts.bundleDir) } : {}),
          chineseConfig: i18nCfg
        });
      } catch (i18nErr) {
        runtimeI18nReport = { ok: false, error: i18nErr?.message || String(i18nErr) };
      }
    }
  }
  return runtimeI18nReport ? { ...report, runtimeI18n: runtimeI18nReport } : report;
}

const CLI_VALUE_FLAGS = new Set([
  '--path', '--backup', '--port', '--proxy-url', '--bypass', '--out', '--name',
  '--mode', '--limit', '--tier', '--title', '--context', '--brand', '--lang',
  '--account', '-a', '--model', '--since', '--until', '--session', '--cwd', '--interval', '--cli-path',
  '--ag-dir', '--cli-dir', '--state-dir', '--plugin-dir', '--target-pid', '--proxy-script'
]);

const CLI_BOOLEAN_FLAGS = new Set([
  '--force', '--all', '--cli', '--no-cli-sync', '--no-sync', '--previous', '--in-place', '--no-shortcut',
  '--export', '--today', '--week', '--month', '--json', '--csv', '--compact', '--once', '--dry-run',
  '--clear', '--sync-cli-settings', '--no-open', '--relaunch', '--force-relaunch', '--no-launch', '--force-mac-asar', '--disk-only',
  '--check', '--check-only', '--beta', '--live', '--watch', '--install', '--quiet-no-window', '--silent', '--persistent', '--live-only', '--no-daemon', '--no-autostart', '--chinese', '--no-chinese', '--keep-alive',
  '--add-to-dock', '--keep-dock', '--no-relaunch', '--no-tun',
  '--sidecar-only', '--restore-asar', '--no-launcher', '--keep-launcher', '--pure-meter-only'
]);

const CLI_COMMAND_CATALOG = [
  {
    id: 'recommended-setup',
    title: {
      en: 'Recommended Setup',
      'zh-CN': '推荐安装与插件'
    },
    commands: [
      {
        name: 'install-plugin',
        args: '[--sidecar-only] [--restore-asar] [--no-launcher] [--plugin-dir <dir>]',
        desc: {
          en: '[Recommended] Install disk-free plugin to ~/.gemini/config/plugins/context-viewer (no app.asar patch)',
          'zh-CN': '[推荐] 免改盘安装插件到 ~/.gemini/config/plugins/context-viewer（不修改 app.asar）'
        }
      },
      {
        name: 'migrate-to-plugin',
        args: '[--plugin-dir <dir>]',
        desc: {
          en: 'Install plugin and restore legacy app.asar patch',
          'zh-CN': '安装插件并还原旧版 app.asar 补丁'
        }
      },
      {
        name: 'uninstall-plugin',
        args: '[--keep-launcher] [--plugin-dir <dir>]',
        desc: {
          en: 'Uninstall plugin and strip managed launch arguments',
          'zh-CN': '卸载插件并剥离受管启动参数'
        }
      },
      {
        name: 'plugin-status',
        args: '[--plugin-dir <dir>]',
        desc: {
          en: 'Show plugin install status, debug port, and launcher proxy status',
          'zh-CN': '查看插件安装状态、调试端口与代理启动器状态'
        }
      },
      {
        name: 'install',
        args: '[--path <app.asar>] [--pure-meter-only] [--force-mac-asar]',
        desc: {
          en: 'Legacy persistent app.asar patch and hot-inject into running window',
          'zh-CN': '旧版持久化 app.asar 补丁安装并热注入当前运行窗口'
        }
      }
    ]
  },
  {
    id: 'live-monitoring',
    title: {
      en: 'Live & Monitoring',
      'zh-CN': '实时挂载、守护与监控'
    },
    commands: [
      {
        name: 'live',
        args: '[--port <port>] [--relaunch] [--no-launch] [--chinese]',
        desc: {
          en: 'Disk-free CDP hot attach (auto-launches or relaunches if debug port is closed)',
          'zh-CN': '免改盘 CDP 热挂载（未开启调试端口时支持自动拉起/重开）'
        }
      },
      {
        name: 'watch',
        args: '[--port <port>] [--relaunch] [--no-launch] [--persistent] [--live-only] [--chinese]',
        desc: {
          en: 'Disk-free or persistent watch daemon for automatic re-attach and recovery',
          'zh-CN': '免改盘或常驻恢复守护模式'
        }
      },
      {
        name: 'stop-watch',
        args: '',
        desc: {
          en: 'Stop the running watch daemon and local bridge service',
          'zh-CN': '停止正在运行的 watch 守护进程与本地桥接服务'
        }
      },
      {
        name: 'ui',
        args: '[--port <port>] [--no-open]',
        desc: {
          en: 'Start standalone local web dashboard on 127.0.0.1 (independent of desktop app)',
          'zh-CN': '启动独立本地可视化看板（仅监听 127.0.0.1，脱离桌面端独立运行）'
        }
      },
      {
        name: 'dashboard',
        args: '[--port <port>] [--no-open]',
        desc: {
          en: 'Alias for ui; start the standalone local web dashboard on 127.0.0.1',
          'zh-CN': 'ui 命令别名：启动独立本地可视化看板（仅监听 127.0.0.1）'
        }
      },
      {
        name: 'guard-status',
        args: '[--path <app.asar>] [--json]',
        desc: {
          en: 'Inspect post-update host guard status and boundaries',
          'zh-CN': '查看宿主更新后自动恢复常驻状态与边界'
        }
      },
      {
        name: 'guard:enable',
        args: '[--path <app.asar>] [--port <port>] [--live-only]',
        desc: {
          en: 'Enable host-update auto-recovery guard and silent login autostart',
          'zh-CN': '一次性启用宿主更新常驻守护与静默登录自启'
        }
      },
      {
        name: 'guard:disable',
        args: '[--path <app.asar>]',
        desc: {
          en: 'Disable host-update guard and clean up login autostart and background processes',
          'zh-CN': '停用宿主更新常驻守护并清理登录自启与后台进程'
        }
      },
      {
        name: 'autostart-status',
        args: '',
        desc: {
          en: 'Check login autostart status (macOS LaunchAgent / Windows Run key)',
          'zh-CN': '查看登录自启状态（macOS LaunchAgent 与 Windows Run 键）'
        }
      },
      {
        name: 'autostart:enable',
        args: '[--port <port>] [--live-only] [--no-launch] [--relaunch] [--chinese] [--keep-alive] [--force]',
        desc: {
          en: 'Register login autostart to run disk-free watch attach on sign-in',
          'zh-CN': '写入登录自启项，登录后自动执行 watch 免改盘挂载'
        }
      },
      {
        name: 'autostart:disable',
        args: '',
        desc: {
          en: 'Remove login autostart entry without stopping the current watch process',
          'zh-CN': '移除登录自启项（不影响当前正在运行的 watch）'
        }
      },
      {
        name: 'launcher:install',
        args: '[--port <port>] [--add-to-dock]',
        desc: {
          en: 'Create macOS Dock/Finder one-click launch-and-attach .app launcher',
          'zh-CN': '生成 macOS Dock/Finder 一键启动挂载入口 (.app)'
        }
      },
      {
        name: 'launcher:status',
        args: '[--json]',
        desc: {
          en: 'Check macOS Dock launcher installation and pinned status',
          'zh-CN': '查看 macOS Dock 启动器安装与固定状态'
        }
      },
      {
        name: 'launcher:remove',
        args: '[--keep-dock]',
        desc: {
          en: 'Remove macOS Dock .app launcher',
          'zh-CN': '移除 macOS Dock 启动器 (.app)'
        }
      },
      {
        name: 'launcher:run',
        args: '[--port <port>] [--no-tun] [--force-relaunch]',
        desc: {
          en: 'Launch and attach Antigravity via the macOS Dock launcher',
          'zh-CN': '通过 Dock 启动器拉起并挂载 Antigravity'
        }
      }
    ]
  },
  {
    id: 'cli-companion',
    title: {
      en: 'CLI Companion',
      'zh-CN': 'CLI 终端伴侣与用量'
    },
    commands: [
      {
        name: 'install-cli',
        args: '',
        desc: {
          en: 'Integrate agy CLI wrapper for live terminal context display (preserves proxy, args, and exit code)',
          'zh-CN': '适配终端直接敲 agy 即常驻显示本会话上下文（保留代理、参数与退出码）'
        }
      },
      {
        name: 'restore-cli',
        args: '',
        desc: {
          en: 'Losslessly restore agy launch script and settings.json status line',
          'zh-CN': '无损还原 agy 启动脚本与 settings.json 状态行'
        }
      },
      {
        name: 'status-cli',
        args: '',
        desc: {
          en: 'Inspect agy launch chain and terminal live monitor status',
          'zh-CN': '查看 agy 启动链路与终端常驻监控状态'
        }
      },
      {
        name: 'statusline',
        args: '',
        desc: {
          en: 'Print a compact single-line metric summary for terminal statusLine rendering',
          'zh-CN': '输出供终端状态行 (agy statusLine) 渲染的紧凑指标单行'
        }
      },
      {
        name: 'monitor',
        args: '[--session <id>] [--cwd <dir>] [--compact] [--interval <ms>] [--once] [--json]',
        desc: {
          en: 'Live terminal monitor for CLI session context and token usage',
          'zh-CN': '终端常驻监视 CLI 会话上下文与用量（独立于桌面客户端）'
        }
      },
      {
        name: 'usage',
        args: '[daily|monthly] [--today|--week|--month|--all] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--account <q>] [--model <q>] [--json|--csv]',
        desc: {
          en: 'Read-only terminal query of cumulative, daily, or monthly token usage and reference costs (supports CSV/JSON export)',
          'zh-CN': '在终端只读查询累计/按日/按月 Token 消耗与参考费用（口径与面板一致，支持 CSV/JSON 导出）'
        }
      },
      {
        name: 'quota-snapshot',
        args: '[--account <email>] [--export]',
        desc: {
          en: 'Query quota once and record to local ledger (--export reads local ledger only)',
          'zh-CN': '查询一次额度并记账（需已开启直查）；--export 仅读取本地账本'
        }
      },
      {
        name: 'launch-cli',
        args: '[--account <email>] [--model <id>] [--cwd <dir>] [--dry-run] [--json]',
        desc: {
          en: 'Launch isolated agy CLI with a specific account without overwriting desktop credentials',
          'zh-CN': '以指定账号独立启动 agy CLI（凭据隔离，不覆盖桌面客户端）'
        }
      },
      {
        name: 'context-set',
        args: '--model <id> --mode <default|fixed|dynamic> [--limit N] [--clear] [--sync-cli-settings]',
        desc: {
          en: 'Configure per-model CLI context window preference',
          'zh-CN': '配置 CLI 按模型自定义上下文偏好'
        }
      },
      {
        name: 'context-status',
        args: '[--model <id>] [--json]',
        desc: {
          en: 'Inspect per-model CLI context preferences and binary gate status',
          'zh-CN': '查看 CLI 按模型上下文偏好与二进制门禁状态'
        }
      }
    ]
  },
  {
    id: 'proxy-network',
    title: {
      en: 'Proxy & Network',
      'zh-CN': '代理与网络'
    },
    commands: [
      {
        name: 'proxy:enable',
        args: '[--proxy-url <url>] [--path <app.asar>]',
        desc: {
          en: 'Enable TUN-free proxy after validating reachability and update launch entries',
          'zh-CN': '校验并开启免 TUN 代理，同时同步启动入口'
        }
      },
      {
        name: 'proxy:disable',
        args: '',
        desc: {
          en: 'Disable TUN-free proxy and remove managed proxy launch arguments',
          'zh-CN': '关闭免 TUN 代理并清除插件写入的代理启动参数'
        }
      },
      {
        name: 'proxy:set',
        args: '<url> [--path <app.asar>]',
        desc: {
          en: 'Save or update the configured proxy URL (http/https/socks5)',
          'zh-CN': '设置或更新代理地址（支持 http/https/socks5）'
        }
      },
      {
        name: 'proxy:test',
        args: '[url]',
        desc: {
          en: 'Run layered connectivity health checks against the configured or given proxy URL',
          'zh-CN': '分层检测已配置或指定代理地址的连通性'
        }
      },
      {
        name: 'proxy:launch',
        args: '[url] [--bypass <list>] [--port <cdp>]',
        desc: {
          en: 'Launch Antigravity directly with a local proxy without modifying app.asar',
          'zh-CN': '免改盘直接以本地代理启动 Antigravity（不改 app.asar，跨版本可用）'
        }
      },
      {
        name: 'proxy:launcher',
        args: '[url] [--no-shortcut]',
        desc: {
          en: 'Generate a standalone TUN-free launcher script (includes desktop shortcut on Windows)',
          'zh-CN': '生成独立免 TUN 启动器（Windows 默认附桌面快捷方式）'
        }
      }
    ]
  },
  {
    id: 'kernel-extensions',
    title: {
      en: 'Kernel & Extensions',
      'zh-CN': '内核增强与扩展'
    },
    commands: [
      {
        name: 'modules',
        args: '[--path <app.asar>]',
        desc: {
          en: 'Show unified status overview of installed modules (meter, localization, proxy)',
          'zh-CN': '查看 Antigravity 统一模块状态总览（监控、汉化、代理）'
        }
      },
      {
        name: 'chinese:enable',
        args: '[--live]',
        desc: {
          en: 'Enable Simplified Chinese client UI (uses disk-free CDP injection with --live or macOS protection)',
          'zh-CN': '开启客户端简体中文界面（--live 或 macOS 签名保护下自动走 CDP 免改盘注入）'
        }
      },
      {
        name: 'chinese:disable',
        args: '[--live]',
        desc: {
          en: 'Disable Simplified Chinese client UI (reload or restart window in disk-free mode)',
          'zh-CN': '关闭客户端简体中文界面（免改盘模式下刷新或重启窗口恢复英文）'
        }
      },
      {
        name: 'unlock-status',
        args: '[--cli] [--path <bin>]',
        desc: {
          en: 'Check desktop and agy CLI context-limit unlock status',
          'zh-CN': '检查桌面端与 agy CLI 上下文调整状态'
        }
      },
      {
        name: 'unlock',
        args: '[--cli] --mode <default|fixed|dynamic> [--limit N]',
        desc: {
          en: 'Adjust desktop or CLI context length limit',
          'zh-CN': '调整上下文长度上限'
        }
      },
      {
        name: 'unlock-restore',
        args: '[--cli] [--path <bin>]',
        desc: {
          en: 'Restore original official binary',
          'zh-CN': '恢复官方原版二进制'
        }
      },
      {
        name: 'enhance-status',
        args: '',
        desc: {
          en: 'Check system prompt slimming and Chinese title kernel enhancement status',
          'zh-CN': '检查系统提示词精简与中文标题内核状态'
        }
      },
      {
        name: 'enhance',
        args: '[--tier 0-4] [--title on|off] [--context default|512k|900k|dynamic] [--lang zh-CN|en] [--brand english|hidden|translated]',
        desc: {
          en: 'Configure kernel prompt slimming, title localization, and context presets',
          'zh-CN': '配置系统提示词精简、中文标题与上下文预设'
        }
      },
      {
        name: 'enhance-restore',
        args: '',
        desc: {
          en: 'Restore default system prompt, English title, and default context settings',
          'zh-CN': '还原系统提示词、英文标题与默认上下文'
        }
      },
      {
        name: 'rehydrate-status',
        args: '',
        desc: {
          en: 'Check AGY lossy-compression rehydrate hook and Python 3.10+ status',
          'zh-CN': '检查「改善 AGY 有损压缩」与 Python 3.10+ 状态'
        }
      },
      {
        name: 'rehydrate:enable',
        args: '',
        desc: {
          en: 'Enable AGY lossy-compression rehydrate hook in hooks.json',
          'zh-CN': '开启「改善 AGY 有损压缩」（写入 hooks.json）'
        }
      },
      {
        name: 'rehydrate:disable',
        args: '',
        desc: {
          en: 'Disable AGY lossy-compression rehydrate hook while keeping scripts',
          'zh-CN': '停用「改善 AGY 有损压缩」（保留脚本与其他配置）'
        }
      },
      {
        name: 'rehydrate:remove',
        args: '',
        desc: {
          en: 'Uninstall AGY lossy-compression rehydrate hook and remove scripts',
          'zh-CN': '卸载移除「改善 AGY 有损压缩」并清理脚本'
        }
      },
      {
        name: 'rehydrate:install-python',
        args: '',
        desc: {
          en: 'Install or verify the Python 3.10+ runtime required by rehydrate',
          'zh-CN': '自动安装或校验「改善 AGY 有损压缩」所需的 Python 3.10+ 运行环境'
        }
      },
      {
        name: 'autoguard-status',
        args: '',
        desc: {
          en: 'Check Auto smart-approval guard hook status',
          'zh-CN': '检查「Auto 智能审批护栏 (Win10 可用)」状态'
        }
      },
      {
        name: 'autoguard:enable',
        args: '[--mode smart|strict_auto|guard_only]',
        desc: {
          en: 'Enable Auto smart-approval PreToolUse hook and input bar option',
          'zh-CN': '开启 Auto 智能审批 PreToolUse Hook 与输入栏选项'
        }
      },
      {
        name: 'autoguard:disable',
        args: '',
        desc: {
          en: 'Disable Auto smart-approval guard while keeping scripts',
          'zh-CN': '停用 Auto 智能审批（保留脚本与其他配置）'
        }
      },
      {
        name: 'autoguard:remove',
        args: '',
        desc: {
          en: 'Uninstall Auto smart-approval guard and clean up hook scripts',
          'zh-CN': '卸载移除 Auto 智能审批并清理 Hook 脚本'
        }
      }
    ]
  },
  {
    id: 'diagnostics-recovery',
    title: {
      en: 'Diagnostics & Recovery',
      'zh-CN': '诊断、更新与恢复'
    },
    commands: [
      {
        name: 'status',
        args: '[--port <port>]',
        desc: {
          en: 'Inspect installation status and live conversation context usage',
          'zh-CN': '查看安装状态与当前对话实时上下文用量'
        }
      },
      {
        name: 'check',
        args: '[--port <port>]',
        desc: {
          en: 'Run prerequisite environment health checks',
          'zh-CN': '执行前置环境健康检查'
        }
      },
      {
        name: 'update',
        args: '[--check] [--beta] [--live|--watch|--install] [--json]',
        desc: {
          en: 'Check and apply verified updates (disk-free hot refresh without modifying Git repos)',
          'zh-CN': '在线检查并校验更新（免改盘同步热刷新，不误改 Git 仓库）'
        }
      },
      {
        name: 'recover',
        args: '[--path <app.asar>] [--check-only] [--json]',
        desc: {
          en: 'Detect host update overwrites and automatically recover plugin configuration',
          'zh-CN': '检测并在宿主更新覆盖后自动备份恢复插件配置'
        }
      },
      {
        name: 'restore',
        args: '[--all]',
        desc: {
          en: 'Uninstall legacy app.asar patch and restore backup (--all also restores kernel enhancements)',
          'zh-CN': '卸载并恢复备份（--all 含还原内核增强）'
        }
      },
      {
        name: 'uninstall',
        args: '[--all]',
        desc: {
          en: 'Alias for restore; uninstall legacy app.asar patch and restore backup',
          'zh-CN': 'restore 命令别名：卸载并恢复备份（--all 含还原内核增强）'
        }
      }
    ]
  }
];

const CLI_KNOWN_COMMANDS = new Set(
  CLI_COMMAND_CATALOG.flatMap(group => group.commands.map(entry => entry.name))
);

const CLI_POS_ARG_COMMANDS = new Set(['proxy:set', 'proxy:test', 'proxy:launch', 'proxy:launcher']);
const CLI_USAGE_SUBMODES = new Set(['daily', 'monthly']);

function normalizeCliLocale(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.startsWith('zh')) return 'zh-CN';
  return 'en';
}

function extractLangFlagFromArgs(args = []) {
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i] ?? '');
    if (a === '--lang' && i + 1 < args.length) {
      const next = String(args[i + 1] ?? '').trim();
      if (next && !next.startsWith('-')) return next;
    } else if (a.startsWith('--lang=')) {
      const val = a.slice('--lang='.length).trim();
      if (val) return val;
    }
  }
  return null;
}

function resolveCliLocale(args = [], env = process.env, systemLocale) {
  const fromFlag = extractLangFlagFromArgs(args);
  if (fromFlag) return normalizeCliLocale(fromFlag);

  const envSources = [env?.LC_ALL, env?.LC_MESSAGES, env?.LANG];
  for (const candidate of envSources) {
    const normalized = normalizeCliLocale(candidate);
    if (normalized) return normalized;
  }

  let detectedSystem = systemLocale;
  if (detectedSystem === undefined) {
    try {
      detectedSystem = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      detectedSystem = 'en';
    }
  }
  return normalizeCliLocale(detectedSystem) || 'en';
}

function formatUsage({ locale, args = [], env = process.env, systemLocale } = {}) {
  const resolvedLocale = normalizeCliLocale(locale) || resolveCliLocale(args, env, systemLocale);
  const isZh = resolvedLocale === 'zh-CN';
  const lines = isZh
    ? [
        'Antigravity Context Viewer 命令行工具',
        '用法: node cli.js <command> [options]',
        '',
        '推荐免改盘安装（不修改 app.asar）:',
        '  node cli.js install-plugin',
        '',
        '通用选项:',
        '  -h, --help          显示帮助信息并退出',
        '  --lang <zh-CN|en>   指定帮助显示语言'
      ]
    : [
        'Antigravity Context Viewer CLI',
        'Usage: node cli.js <command> [options]',
        '',
        'Recommended disk-free setup (does not patch app.asar):',
        '  node cli.js install-plugin',
        '',
        'Global Options:',
        '  -h, --help          Show this help message and exit',
        '  --lang <en|zh-CN>   Override CLI help language'
      ];

  for (const group of CLI_COMMAND_CATALOG) {
    lines.push('');
    lines.push(`${isZh ? group.title['zh-CN'] : group.title.en}:`);
    for (const entry of group.commands) {
      const invocation = entry.args ? `node cli.js ${entry.name} ${entry.args}` : `node cli.js ${entry.name}`;
      const description = isZh ? entry.desc['zh-CN'] : entry.desc.en;
      if (invocation.length <= 42) {
        lines.push(`  ${invocation.padEnd(44)}${description}`);
      } else {
        lines.push(`  ${invocation}`);
        lines.push(`                                              ${description}`);
      }
    }
  }

  return lines.join('\n');
}

function formatCliArgError(parsedArgs, locale = 'en') {
  const isZh = normalizeCliLocale(locale) === 'zh-CN';
  const arg = parsedArgs?.unknownArg ?? '';
  switch (parsedArgs?.reason) {
    case 'missing_command':
      return isZh
        ? `缺少子命令，请先指定命令再传参数: ${arg}`
        : `Missing command before option: ${arg}`;
    case 'missing_flag_value':
      return isZh
        ? `缺少参数值 (missing_flag_value): ${arg}`
        : `Missing value for option (missing_flag_value): ${arg}`;
    case 'missing_value':
      return isZh
        ? `参数缺少值: ${arg}`
        : `Missing value for option: ${arg}`;
    case 'unknown_command':
      return isZh
        ? `未知命令: ${arg}`
        : `Unknown command: ${arg}`;
    case 'unknown_flag':
      return isZh
        ? `未知参数: ${arg}`
        : `Unknown option: ${arg}`;
    case 'unexpected_arg':
      return isZh
        ? `多余参数: ${arg}`
        : `Unexpected argument: ${arg}`;
    default:
      return isZh
        ? `未知或无效参数: ${arg}`
        : `Unknown or invalid argument: ${arg}`;
  }
}

function printUsage(options = {}) {
  console.log(formatUsage(options));
}

function parseCliArgs(args = []) {
  if (!Array.isArray(args) || args.length === 0) {
    return { cmd: 'help', showHelp: true, exitCode: 0, reason: 'no_args', unknownArg: null };
  }

  for (let i = 0; i < args.length; i++) {
    const a = String(args[i] ?? '');
    if (a === '--help' || a === '-h') {
      return { cmd: 'help', showHelp: true, exitCode: 0, reason: 'help', unknownArg: null };
    }
  }

  let cmd = null;
  let positionalExtraCount = 0;
  const flagValues = Object.create(null);
  const booleanFlags = Object.create(null);
  const flagOccurrences = Object.create(null);
  const flagEntries = [];
  const positionals = [];
  const normalizedArgs = [];

  for (let i = 0; i < args.length; i++) {
    const a = String(args[i] ?? '');
    if (a.startsWith('-')) {
      const eqIdx = a.indexOf('=');
      if (eqIdx > 0) {
        const flagName = a.slice(0, eqIdx);
        const eqValue = a.slice(eqIdx + 1);
        if (CLI_VALUE_FLAGS.has(flagName)) {
          if (!eqValue.trim() || eqValue.startsWith('-')) {
            return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'missing_flag_value', unknownArg: flagName };
          }
          flagValues[flagName] = eqValue;
          flagOccurrences[flagName] = (flagOccurrences[flagName] || 0) + 1;
          flagEntries.push([flagName, eqValue]);
          normalizedArgs.push(flagName, eqValue);
          continue;
        }
        return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'unknown_flag', unknownArg: a };
      }
      if (CLI_VALUE_FLAGS.has(a)) {
        if (i + 1 >= args.length) {
          return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'missing_value', unknownArg: a };
        }
        const nextVal = String(args[i + 1] ?? '');
        if (!nextVal.trim() || nextVal.startsWith('-')) {
          return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'missing_flag_value', unknownArg: a };
        }
        flagValues[a] = nextVal;
        flagOccurrences[a] = (flagOccurrences[a] || 0) + 1;
        flagEntries.push([a, nextVal]);
        normalizedArgs.push(a, nextVal);
        i++;
        continue;
      }
      if (CLI_BOOLEAN_FLAGS.has(a)) {
        booleanFlags[a] = true;
        normalizedArgs.push(a);
        continue;
      }
      return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'unknown_flag', unknownArg: a };
    }
    if (!cmd) {
      const lower = a.toLowerCase();
      if (!CLI_KNOWN_COMMANDS.has(lower)) {
        return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'unknown_command', unknownArg: a };
      }
      cmd = lower;
      normalizedArgs.push(lower);
      continue;
    }
    if (cmd === 'usage' && positionalExtraCount === 0 && CLI_USAGE_SUBMODES.has(a.toLowerCase())) {
      positionalExtraCount++;
      positionals.push(a.toLowerCase());
      normalizedArgs.push(a.toLowerCase());
      continue;
    }
    if (CLI_POS_ARG_COMMANDS.has(cmd) && positionalExtraCount === 0) {
      positionalExtraCount++;
      positionals.push(a);
      normalizedArgs.push(a);
      continue;
    }
    return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'unexpected_arg', unknownArg: a };
  }

  if (!cmd) {
    return { cmd: 'unknown', showHelp: true, exitCode: 1, reason: 'missing_command', unknownArg: String(args[0] ?? '') };
  }

  return {
    cmd,
    showHelp: false,
    exitCode: 0,
    reason: null,
    unknownArg: null,
    flagValues,
    booleanFlags,
    flagOccurrences,
    flagEntries,
    positionals,
    normalizedArgs
  };
}

function getParsedFlagValue(parsedArgs, ...flagNames) {
  if (!parsedArgs || typeof parsedArgs !== 'object') return undefined;
  const entries = Array.isArray(parsedArgs.flagEntries) ? parsedArgs.flagEntries : null;
  if (entries) {
    for (let i = entries.length - 1; i >= 0; i--) {
      if (flagNames.includes(entries[i][0])) {
        return entries[i][1];
      }
    }
  }
  const vals = parsedArgs.flagValues;
  if (vals) {
    for (let i = flagNames.length - 1; i >= 0; i--) {
      if (Object.prototype.hasOwnProperty.call(vals, flagNames[i])) {
        return vals[flagNames[i]];
      }
    }
  }
  return undefined;
}

function formatCliInstallTerminalHint(platform = process.platform) {
  if (platform === 'win32') {
    return '普通 CMD / PowerShell 直接输入 agy 即可在窗口标题栏与状态行实时常驻显示上下文！';
  }
  if (platform === 'darwin') {
    return 'macOS 终端（zsh / bash）直接输入 agy 即可在窗口标题栏与状态行实时常驻显示上下文！';
  }
  return '终端（bash / zsh）直接输入 agy 即可在窗口标题栏与状态行实时常驻显示上下文！';
}

async function main() {
  const args = process.argv.slice(2);
  const parsedArgs = parseCliArgs(args);
  if (parsedArgs.showHelp) {
    const locale = resolveCliLocale(args);
    if (parsedArgs.unknownArg || parsedArgs.exitCode !== 0) {
      console.error(formatCliArgError(parsedArgs, locale));
    }
    printUsage({ locale });
    process.exitCode = parsedArgs.exitCode ?? 1;
    return;
  }
  const cmd = parsedArgs.cmd;
  const getFlag = (...names) => getParsedFlagValue(parsedArgs, ...names);
  const hasFlag = (name) => Boolean(parsedArgs.booleanFlags && parsedArgs.booleanFlags[name]);
  if (cmd === 'live' || cmd === 'watch') {
    const staged = getStagedLiveRuntime();
    if (staged && compareVersions(staged.version, PROJECT_VERSION) > 0) {
      const code = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(staged.dir, 'cli.js'), ...args], { stdio: 'inherit' });
        child.once('error', reject);
        child.once('close', code => resolve(code ?? 1));
      });
      process.exitCode = code;
      return;
    }
  }
  const customPath = getFlag('--path') ?? null;
  const customBackup = getFlag('--backup') ?? null;
  const rawPortFlag = getFlag('--port');
  const explicitPort = rawPortFlag !== undefined ? parseExplicitPort(rawPortFlag) : null;
  if (rawPortFlag !== undefined && !explicitPort) {
    throw new Error(`无效的 --port 参数: ${rawPortFlag}`);
  }
  const customStateDir = getFlag('--state-dir') ?? null;
  const resolvedStateDir = customStateDir ? path.resolve(customStateDir) : null;
  if (resolvedStateDir && !process.env.AG_METER_STATE_DIR) {
    process.env.AG_METER_STATE_DIR = resolvedStateDir;
  }
  if (cmd === 'quota-snapshot') {
    const accountOccurrences = (parsedArgs.flagOccurrences?.['--account'] || 0) + (parsedArgs.flagOccurrences?.['-a'] || 0);
    const accountArg = getFlag('--account', '-a');
    if (accountOccurrences > 1 || (accountOccurrences === 1 && !String(accountArg || '').trim())) {
      console.log(JSON.stringify({ ok: false, reason: 'invalid_account' }));
      process.exitCode = 1;
      return;
    }
    const result = await require(resolveLibModule('meter-collector')).runQuotaSnapshot({
      account: accountOccurrences === 1 ? accountArg : undefined,
      exportOnly: hasFlag('--export'), dryRun: hasFlag('--dry-run'),
      ...(resolvedStateDir ? { stateDir: resolvedStateDir } : {})
    });
    console.log(JSON.stringify(result));
    if (result.ok === false) process.exitCode = 1;
    return;
  }
  const cdpOptions = {
    ...(explicitPort ? { port: explicitPort, strictPort: true } : {}),
    ...(resolvedStateDir ? { stateDir: resolvedStateDir } : {})
  };
  const isForce = args.includes('--force');
  const isRelaunch = args.includes('--relaunch');
  const isNoLaunch = args.includes('--no-launch');
  const isForceMacAsar = args.includes('--force-mac-asar');
  const isCliTarget = args.includes('--cli');

  const resolveUnlockCliOrCustomTarget = () => {
    if (customPath) return customPath;
    if (!isCliTarget) return null;
    const cliBin = detectCliBinary(null);
    if (!cliBin) {
      throw new Error('未检测到 Antigravity CLI (agy) 可执行文件，请使用 --path <bin> 显式指定或将 agy 加入 PATH。');
    }
    return cliBin;
  };

  const printUnlockStatusBlock = (st, headerLabel) => {
    console.log(headerLabel);
    console.log(`- 目标文件: ${st.targetPath || '未检测到'}`);
    console.log(`- 目标架构: ${st.arch || '未知'} (${st.format || '未知'}, ${st.mode || '未知'})`);
    console.log(`- 磁盘模式: ${st.configuredSummary || '未知'}`);
    console.log(`- 运行状态: [${st.statusText || st.status}] ${st.details || st.reason || ''}`);
    if (st.scopeNotice) console.log(`- 作用范围: ${st.scopeNotice}`);
    if (st.backupInfo) {
      console.log(`- 备份文件: ${st.backupInfo.backupPath}${st.backupStaleReason ? ` (${st.backupStaleReason})` : ''}`);
    }
    console.log(`- ${st.author?.credit || AUTHOR_INFO.credit} (${st.author?.url || AUTHOR_INFO.url})`);
  };

  if (cmd === 'install') {
    const meterVersion = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
    console.log(`Antigravity 对话上下文查看器 v${meterVersion}: 正在安装上下文可视化组件...`);
    const diskOnly = args.includes('--disk-only') || process.env.AG_EMIT_INSTALL_META === '1';
    const liveBefore = diskOnly ? {} : await queryLiveWindow(cdpOptions);
    const bridgePrep = diskOnly ? {} : await ensureLiveBridgeIfNeeded(liveBefore, cdpOptions);
    const hotInjectOptions = {
      ...cdpOptions,
      source: 'cli-install',
      liveInfo: bridgePrep.liveInfo || null,
      liveVerified: Boolean(bridgePrep.ready && bridgePrep.liveInfo),
      preferLiveHost: Boolean(bridgePrep.ready && bridgePrep.backendSource === 'live-host'),
      clearStaleLiveBridge: Boolean(bridgePrep.clearStaleLiveBridge)
    };
    let manifest;
    try {
      manifest = await install({
        path: customPath,
        backup: customBackup,
        stateDir: resolvedStateDir || undefined,
        force: isForce,
        pureMeterOnly: args.includes('--pure-meter-only'),
        allowIntegrityOverride: isForceMacAsar,
        hotInjectOptions,
        noHotInject: diskOnly
      });
    } catch (installErr) {
      await rollbackPreparedLiveBridge(bridgePrep);
      throw installErr;
    }

    if (manifest.liveInjected && bridgePrep.previousLiveInfo) {
      await shutdownLiveHostGracefully(bridgePrep.previousLiveInfo);
    } else if (!manifest.liveInjected) {
      await rollbackPreparedLiveBridge(bridgePrep);
    }

    const reportBackendVersion = manifest.hotInjectReport?.backendVersion || bridgePrep.backendVersion || null;
    const reportBackendSource = manifest.hotInjectReport?.backendSource || bridgePrep.backendSource || null;
    const backendAligned = Boolean(
      manifest.liveInjected &&
      reportBackendVersion === meterVersion
    );
    const hasStaleMainProcess = Boolean(
      manifest.liveInjected &&
      !backendAligned &&
      liveBefore.running &&
      liveBefore.hasIpcBridge
    );
    console.log(`插件 v${manifest.meterVersion} 安装完成 (Antigravity 宿主 v${manifest.version})`);
    console.log(`ASAR 持久化注入完成: ${manifest.installed} (校验 ${manifest.originalFilesVerified} 个原文件)`);
    if (manifest.pluginRegistration?.repoProtected && manifest.pluginRegistration.warning) {
      console.warn(`提示: ${manifest.pluginRegistration.warning}`);
      if (manifest.pluginRegistration.manualMigrationCommand) {
        console.warn(`   如需迁移为受管注册，请手动确认并执行: ${manifest.pluginRegistration.manualMigrationCommand}`);
      }
    }
    const { loadModulesConfig, inspectDiskModules } = require(resolveLibModule('modules-config'));
    const cfg = loadModulesConfig(resolvedStateDir ? { stateDir: resolvedStateDir } : {});
    const {
      resolveHostGuardPreference,
      refreshHostGuardAfterUpgrade,
      getHostGuardOverview
    } = require(resolveLibModule('host-guard'));
    let guardFallbackError = null;
    const guardPref = resolveHostGuardPreference(cfg?.modules?.hostGuard, { platform: process.platform });
    if (guardPref.effectiveEnabled && !manifest.guardSync?.refresh?.refreshed && manifest.guardSync?.refresh?.ok !== false) {
      try {
        const fallbackRes = await refreshHostGuardAfterUpgrade({
          asarPath: manifest.installed,
          stateDir: resolvedStateDir || undefined,
          sourceDir: __dirname
        });
        if (fallbackRes && fallbackRes.ok === false) {
          guardFallbackError = fallbackRes.error || '守护进程未能正常启动';
        }
      } catch (guardErr) {
        guardFallbackError = guardErr?.message || String(guardErr);
      }
    }
    const guardOverview = getHostGuardOverview({
      asarPath: manifest.installed,
      stateDir: resolvedStateDir || undefined
    });
    const guardStartError = guardFallbackError
      || (manifest.guardSync?.ok === false ? manifest.guardSync.error : null)
      || (manifest.guardSync?.refresh?.ok === false ? (manifest.guardSync.refresh.error || manifest.guardSync.refresh.detail?.error) : null)
      || guardOverview?.lastError
      || null;
    const disk = inspectDiskModules(manifest.installed);
    console.log('模块状态报告:');
    console.log('   - 上下文与 Token 监控:');
    console.log(`     * 配置状态: [配置: ${cfg.modules.meter.enabled ? '已开启' : '已关闭'}]`);
    console.log(`     * 磁盘注入: ${disk.meter ? '已注入' : '未注入'} (磁盘版本 v${manifest.meterVersion})`);
    if (manifest.liveInjected && backendAligned) {
      console.log(`     * 运行中加载: 界面与后台已同步热加载为 v${meterVersion} (${reportBackendSource === 'live-host' ? '外置 Live-Host 接管，无需重启' : 'Electron IPC 已对齐，无需重启'})`);
    } else if (manifest.liveInjected) {
      console.log(`     * 运行中加载: 界面已热挂载为 v${meterVersion}，但当前后台仍为旧版 (${reportBackendVersion || liveBefore.version || '未知'}，请重启客户端以加载新版主进程模块)`);
    } else {
      console.log('     * 运行中加载: 未连接到支持热挂载的运行中窗口（如客户端未使用调试端口启动），请重启客户端后生效');
    }

    console.log('   - 宿主更新后自动恢复:');
    const prefLabel = guardOverview?.enabled
      ? '已开启'
      : (guardOverview?.legacyDisabledPromptNeeded ? '待在面板确认（旧版关闭）' : '已关闭');
    console.log(`     * 配置状态: [配置: ${prefLabel}]`);
    console.log(`     * 守护进程: ${guardOverview?.daemonRunning ? `运行中 (PID ${guardOverview.daemonPid})` : '未运行'}`);
    console.log(`     * 开机自启: ${guardOverview?.autostartRegistered ? '已注册' : (guardOverview?.autostartSupported ? '未注册' : '当前平台不支持')}`);
    if (guardStartError) {
      console.warn(`     * 启动警告: 自动恢复守护启动失败 (${guardStartError})`);
    } else if (guardOverview?.enabled && !guardOverview?.daemonRunning) {
      console.warn('     * 启动警告: 已开启自动恢复，但未检测到运行中的守护进程，请运行 node cli.js guard:enable 排查');
    }

    console.log('   - 客户端界面汉化 (桌面客户端):');
    console.log(`     * 配置状态: [配置: ${cfg.modules.chinese.enabled ? '已开启' : '已关闭'}]`);
    console.log(`     * 磁盘组件: ${disk.chineseReady ? '已注入（支持配置门禁与离线切换）' : (disk.chinese ? '磁盘注入不完整' : '未注入')}`);
    console.log(`     * 生效说明: ${cfg.modules.chinese.enabled ? '重启 Antigravity 客户端后加载中文' : '默认保持官方原生英文，可在客户端面板中随时开启并重启生效'}`);

    console.log('   - 免 TUN 网络直连 (本地代理):');
    console.log(`     * 配置状态: [配置: ${cfg.modules.proxy.enabled ? '已开启' : '已关闭'}] (代理: ${redactProxyUrl(cfg.modules.proxy.proxyUrl) || '未配置'})`);
    console.log(`     * 磁盘组件: ${disk.proxyReady ? '已注入（支持 Session 代理与环境变量拦截）' : (disk.proxy ? '磁盘注入不完整' : '未注入')}`);
    console.log(`     * 生效说明: ${cfg.modules.proxy.enabled ? '需通过 node cli.js proxy:test 测试连通性' : '跟随系统默认网络栈，可在客户端面板中随时配置并开启'}`);
    console.log(`     * 模型请求验证: 待通过真实在线会话验证 (分层标定，未发送请求前不宣称生效)`);
    console.log(`运行中窗口热挂载状态: ${manifest.liveInjected ? (backendAligned ? '已即时生效（无需重启）' : '界面已挂载但后台需重启对齐') : '将在下次启动 Antigravity 时自动生效'}`);
    if (!diskOnly) {
      const { reapplySavedEnhanceIfDrifted } = require(resolveLibModule('host-recovery'));
      const enhRe = await reapplySavedEnhanceIfDrifted({ stateDir: resolvedStateDir || undefined });
      if (enhRe.reapplied) {
        console.log('   - 内核增强（中文标题/提示词档位）: 检测到客户端更新后补丁丢失，已按保存的配置重新写入');
      } else if (enhRe.attempted && enhRe.ok === false) {
        console.warn(`   - 内核增强: 补回失败 (${enhRe.error || enhRe.result?.error || '未知原因'})，可退出 Antigravity/agy 后运行 node cli.js enhance --title on 重试`);
      }
    }
    if (process.env.AG_EMIT_INSTALL_META === '1') {
      console.log('__AG_INSTALL_META__=' + JSON.stringify({
        meterVersion: manifest.meterVersion,
        liveInjected: Boolean(manifest.liveInjected),
        backendHotReloaded: Boolean(backendAligned),
        backendVersion: reportBackendVersion,
        backendSource: reportBackendSource,
        hasStaleMainProcess,
        hotInjectReport: manifest.hotInjectReport || null
      }));
    }
  } else if (cmd === 'recover') {
    const { recoverHostInstallation } = require(resolveLibModule('host-recovery'));
    const isCheckOnly = args.includes('--check-only');
    const wantJson = args.includes('--json');
    const isSilent = args.includes('--silent');
    const res = await recoverHostInstallation({
      asarPath: customPath,
      stateDir: resolvedStateDir || undefined,
      checkOnly: isCheckOnly,
      force: isForce,
      forceMacAsar: isForceMacAsar,
      silent: isSilent
    });
    if (wantJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (!isSilent) {
      if (isCheckOnly) {
        const st = res.inspected || {};
        console.log(`恢复状态检查: ${st.state || 'unknown'} | 宿主: v${st.hostVersion || 'unknown'} | 需要恢复: ${st.needsRecovery ? '是' : '否'}`);
        if (st.preflight?.blocked) {
          console.log(`写入前预检拦截 (${st.preflight.reason}): ${st.preflight.guidance}`);
        }
      } else if (res.action === 'recovered') {
        console.log(`已恢复宿主 v${res.hostVersion} 上的插件与模块配置 (原状态: ${res.previousState})`);
        if (res.versionBackupPath) console.log(`   - 版本备份: ${res.versionBackupPath}`);
      } else if (res.action === 'noop') {
        if (res.enhanceRecovery?.reapplied) {
          console.log('插件安装状态正常；检测到内核增强（中文标题/提示词档位）已被客户端更新覆盖，已按保存的配置重新写入。');
        } else if (res.enhanceRecovery?.ok === false) {
          console.warn(`插件安装状态正常，但内核增强补回失败: ${res.enhanceRecovery.error || res.enhanceRecovery.result?.error || '未知原因'}`);
        } else {
          console.log('当前安装状态正常，无需变更。');
        }
      } else if (res.action === 'blocked') {
        console.error(`写入前检查未通过: ${res.guidance || res.reason}`);
      } else if (res.action === 'locked') {
        console.error(`目标文件被占用，请退出 Antigravity 后重试: ${res.error}`);
      } else {
        console.log(`恢复执行结果 (${res.action}): ${res.reason || res.error || ''}`);
      }
    }
    if (isCheckOnly) {
      if (res.inspected?.state === 'host_missing') process.exitCode = 1;
    } else if (!res.ok && res.action !== 'skipped') {
      process.exitCode = 1;
    }
  } else if (cmd === 'update') {
    await cmdUpdate(customPath, cdpOptions, {
      checkOnly: hasFlag('--check') || hasFlag('--check-only'),
      beta: hasFlag('--beta'),
      wantLive: hasFlag('--live'),
      wantWatch: hasFlag('--watch'),
      wantInstall: hasFlag('--install'),
      relaunch: isRelaunch,
      noLaunch: isNoLaunch,
      forceMacAsar: isForceMacAsar,
      json: hasFlag('--json'),
      silent: hasFlag('--silent'),
      stateDir: customStateDir || undefined
    });
  } else if (cmd === 'live') {
    const chineseOpt = hasFlag('--chinese') ? true : (hasFlag('--no-chinese') ? false : undefined);
    await cmdLive(customPath, cdpOptions, {
      relaunch: isRelaunch,
      autoRecover: false,
      liveOnly: true,
      autoLaunch: !isNoLaunch,
      quietNoWindow: hasFlag('--quiet-no-window'),
      ...(typeof chineseOpt === 'boolean' ? { chinese: chineseOpt } : {})
    });
  } else if (cmd === 'watch') {
    const isPersistent = hasFlag('--persistent');
    const isLiveOnly = hasFlag('--live-only');
    const isSilent = hasFlag('--silent');
    const chineseOpt = hasFlag('--chinese') ? true : (hasFlag('--no-chinese') ? false : undefined);
    if (!isSilent) {
      console.log(
        isPersistent
          ? 'Antigravity 对话上下文查看器: 宿主更新常驻守护模式启动中...'
          : 'Antigravity 对话上下文查看器: 免改盘守护模式启动中（不修改 app.asar，保留官方原始签名）...'
      );
    }
    const watchLaunchFlags = resolveWatchLaunchFlags({
      persistent: isPersistent,
      noLaunch: isNoLaunch,
      relaunch: isRelaunch
    });
    const res = await runWatchDaemon({
      ...cdpOptions,
      customPath,
      ...(customStateDir ? { stateDir: customStateDir } : {}),
      persistent: isPersistent,
      liveOnly: isLiveOnly,
      silent: isSilent,
      autoRecover: false,
      autoBootstrapHost: watchLaunchFlags.autoBootstrapHost,
      autoLaunch: watchLaunchFlags.autoLaunch,
      relaunch: watchLaunchFlags.relaunch,
      ...(typeof chineseOpt === 'boolean' ? { chinese: chineseOpt } : {})
    });
    if (!isSilent && !res.alreadyRunning && !res.selfReloaded) {
      console.log(`守护模式已停止 (${res.exitReason})，已清理临时桥接状态。`);
    }
  } else if (cmd === 'guard-status' || cmd === 'guard:enable' || cmd === 'guard:disable') {
    const { getHostGuardOverview, enableHostGuard, disableHostGuard } = require(resolveLibModule('host-guard'));
    const wantJson = hasFlag('--json');
    const isLiveOnly = hasFlag('--live-only');
    const noDaemon = hasFlag('--no-daemon');
    const noAutostart = hasFlag('--no-autostart');
    if (cmd === 'guard:enable') {
      const res = await enableHostGuard({
        asarPath: customPath,
        stateDir: customStateDir || undefined,
        port: cdpOptions.port,
        liveOnly: isLiveOnly,
        spawnDaemon: !noDaemon,
        registerAutostart: !noAutostart
      });
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (!res.ok) {
        console.error(`宿主更新常驻守护启用失败: ${res.error || res.action}`);
      } else {
        console.log(`已启用宿主更新常驻守护 · 模式: ${res.overview?.mode} · 目标: ${res.overview?.targetPath || '待识别'}`);
        console.log(`   - 持久化运行包: ${res.runtime?.cliPath}`);
        console.log(`   - 登录自启注册: ${res.overview?.autostartRegistered ? '已注册' : '未注册'} · ${res.overview?.autostartKind || 'none'}`);
        console.log(`   - 后台守护进程: ${res.daemon?.pid ? `PID ${res.daemon.pid}` : (res.overview?.daemonRunning ? `PID ${res.overview.daemonPid}` : '待登录或手动启动')}`);
        console.log(`   - 支持边界: ${res.overview?.supportBoundary?.note || ''}`);
      }
      if (!res.ok) process.exitCode = 1;
    } else if (cmd === 'guard:disable') {
      const res = await disableHostGuard({
        asarPath: customPath,
        stateDir: customStateDir || undefined
      });
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`已停用宿主更新常驻守护并清理登录自启与后台进程`);
      }
    } else {
      const overview = getHostGuardOverview({
        asarPath: customPath,
        stateDir: customStateDir || undefined
      });
      if (wantJson) {
        console.log(JSON.stringify(overview, null, 2));
      } else {
        console.log(`宿主更新常驻恢复状态: ${overview.enabled ? '已启用' : '未启用'} · 当前状态: ${overview.status}`);
        console.log(`   - 目标路径: ${overview.targetPath || '未检测到'} · 来源: ${overview.targetSource}`);
        console.log(`   - 宿主版本: 记录 v${overview.hostRecordedVersion || '未知'} / 磁盘 v${overview.hostDiskVersion || '未知'}`);
        console.log(`   - 磁盘补丁: ${overview.diskPatched ? '已注入' : '未注入'} · renderer=${overview.diskRendererBuildId || '无'}`);
        console.log(`   - 后台守护: ${overview.daemonRunning ? `运行中 PID ${overview.daemonPid}` : '未运行'} · 登录自启: ${overview.autostartRegistered ? '已注册' : '未注册'}`);
        if (overview.waitingReason) console.log(`   - 等待原因: ${overview.waitingReason}`);
        if (overview.lastRecovery) console.log(`   - 上次恢复: ${overview.lastRecovery.ok ? '成功' : '失败'} @ ${overview.lastRecovery.at} · v${overview.lastRecovery.hostVersion || '未知'}`);
        console.log(`   - 脱敏日志: ${overview.logPath}`);
      }
    }
  } else if (cmd === 'stop-watch') {
    const res = await stopWatchDaemon(resolvedStateDir ? { stateDir: resolvedStateDir } : {});
    if (res.watchStopped || res.liveBridgeStopped) {
      console.log(`已停止守护进程与本地桥接服务 (watch: ${res.watchStopped ? res.watchPid : '未运行'}, live-host: ${res.liveBridgeStopped ? res.liveBridgePid : '未运行'})`);
    } else {
      console.log('当前没有正在运行的 watch 或 live-host 进程。');
    }
  } else if (cmd === 'autostart-status' || cmd === 'autostart:enable' || cmd === 'autostart:disable') {
    const { getAutostartStatus, enableAutostart, disableAutostart } = require(resolveLibModule('autostart'));
    const isPersistent = args.includes('--persistent');
    const isLiveOnly = args.includes('--live-only');
    const isKeepAlive = args.includes('--keep-alive');
    const isForce = args.includes('--force');
    const chineseOpt = args.includes('--chinese') ? true : (args.includes('--no-chinese') ? false : undefined);
    const autostartOptions = {
      port: cdpOptions.port,
      persistent: isPersistent,
      noLaunch: isPersistent || isNoLaunch,
      relaunch: isRelaunch,
      keepAlive: isKeepAlive,
      chinese: chineseOpt,
      detectChinese: chineseOpt === undefined,
      silent: isPersistent || args.includes('--silent'),
      liveOnly: isLiveOnly,
      force: isForce,
      customPath: customPath || undefined,
      stateDir: cdpOptions.stateDir || undefined
    };
    if (cmd === 'autostart:enable') {
      const res = await enableAutostart(autostartOptions);
      if (!res.ok) {
        console.error(`登录自启写入失败: ${res.reason || res.kind}`);
        process.exitCode = 1;
      } else if (res.action === 'already_enabled') {
        console.log(`登录自启已存在，未做改动: ${res.command}`);
      } else {
        console.log(`已写入登录自启 · ${res.action}: ${res.file || 'HKCU Run 键'}`);
        console.log(`   命令: ${res.command}`);
        if (res.warning) console.log(`   提示: ${res.warning}`);
        console.log('   提示: 下次登录会自动执行 watch；本会话如需立即生效，在外部终端运行 node cli.js watch。');
      }
    } else if (cmd === 'autostart:disable') {
      const res = await disableAutostart(autostartOptions);
      if (!res.ok) {
        console.error(`登录自启移除失败: ${res.reason || res.kind}`);
        process.exitCode = 1;
      } else if (res.action === 'already_disabled') {
        console.log('当前没有登录自启项，无需移除。');
      } else {
        console.log(`已移除登录自启: ${res.file || 'HKCU Run 键'}`);
      }
    } else {
      const res = getAutostartStatus(autostartOptions);
      if (!res.supported) {
        console.log(`${res.reason}`);
      } else {
        console.log(`登录自启状态: ${res.enabled ? '已启用' : '未启用'} · ${res.kind}`);
        if (res.file) console.log(`   - 配置位置: ${res.file}`);
        if (res.command) console.log(`   - 命令: ${res.command}`);
      }
    }
  } else if (cmd === 'launcher:install' || cmd === 'launcher:status' || cmd === 'launcher:remove' || cmd === 'launcher:run') {
    const {
      getMacDockLauncherStatus,
      installMacDockLauncher,
      removeMacDockLauncher
    } = require(resolveLibModule('autostart'));
    const launcherOpts = {
      port: cdpOptions.port,
      asarPath: customPath || undefined,
      outDir: getFlag('--out'),
      name: getFlag('--name'),
      version: PROJECT_VERSION
    };
    if (cmd === 'launcher:install') {
      const hostTarget = resolveAntigravityHostTarget(customPath || null);
      const res = installMacDockLauncher({
        ...launcherOpts,
        sourceAppPath: hostTarget?.appBundlePath || '/Applications/Antigravity.app',
        addToDock: hasFlag('--add-to-dock'),
        noRelaunch: hasFlag('--no-relaunch')
      });
      const wantJson = hasFlag('--json');
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (!res.ok) {
        console.error(`macOS Dock 启动器安装失败: ${res.reason || res.error || '当前平台不支持'}`);
        process.exitCode = 1;
      } else {
        console.log(`已生成 macOS 一键启动并挂载入口: ${res.appPath}`);
        console.log(`   - 图标复制: ${res.iconCopied ? '已同步官方 Antigravity 图标' : '默认图标'}`);
        console.log(`   - 本地签名: ${res.signed ? '已完成 ad-hoc 签名' : (res.signWarning ? `未签名 (${res.signWarning})` : '跳过')}`);
        console.log(`   - Dock 固定状态: ${res.inDock ? (res.addedToDock ? '已自动固定到 Dock' : '已在 Dock 中') : '未固定（可拖入 Dock 或加 --add-to-dock）'}`);
        if (res.dockError) console.warn(`   Dock 写入提示: ${res.dockError}`);
        console.log('   - 说明: 全程零修改官方 /Applications/Antigravity.app，退出后单击此入口即可带 CDP 启动并自动挂载看板。');
      }
      if (!res.ok) process.exitCode = 1;
    } else if (cmd === 'launcher:status') {
      const wantJson = hasFlag('--json');
      const res = getMacDockLauncherStatus(launcherOpts);
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (!res.supported) {
        console.log(`${res.reason}`);
      } else {
        console.log(`macOS Dock 启动器状态: ${res.installed ? '已安装' : '未安装'}`);
        console.log(`   - 应用路径: ${res.appPath}`);
        console.log(`   - 已固定到 Dock: ${res.inDock ? '是' : '否'}`);
      }
    } else if (cmd === 'launcher:remove') {
      const wantJson = hasFlag('--json');
      const res = removeMacDockLauncher({
        ...launcherOpts,
        removeFromDock: !hasFlag('--keep-dock')
      });
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (!res.ok) {
        console.error(`移除失败: ${res.reason || res.error || '当前平台不支持'}`);
        process.exitCode = 1;
      } else if (!res.existed && !res.dockRemoved) {
        console.log(`未检测到已安装的启动器: ${res.appPath}`);
      } else {
        console.log(`已移除 macOS Dock 启动器: ${res.appPath}${res.dockRemoved ? '（并已从 Dock 移除）' : ''}`);
      }
      if (!res.ok) process.exitCode = 1;
    } else if (cmd === 'launcher:run') {
      const wantJson = hasFlag('--json');
      const res = await runMacDockLauncher(customPath, cdpOptions, {
        relaunch: !hasFlag('--no-relaunch'),
        forceRelaunch: hasFlag('--force-relaunch') || hasFlag('--relaunch'),
        noTun: hasFlag('--no-tun')
      });
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.ok) {
        console.log(`[${res.mode}] Antigravity 已启动/激活并挂载 (port=${res.port || 'existing'}, mounted=${res.mounted}, i18nActive=${Boolean(res.i18nActive)}, watchPid=${res.watcherPid || 'none'})`);
      } else {
        console.error(`Dock 启动器运行失败 (${res.reason || 'error'}): ${res.error || '未知错误'}`);
      }
      if (!res.ok) process.exitCode = 1;
    }
  } else if (cmd === 'restore' || cmd === 'uninstall') {
    const restoreAll = hasFlag('--all');
    const res = await restore({ path: customPath, force: isForce, allowIntegrityOverride: isForceMacAsar, ...(customStateDir ? { stateDir: customStateDir } : {}), ...cdpOptions });
    const effectiveStateDir = customStateDir || getStateDir();
    let shouldDisableGlobalGuard = !customPath;
    if (customPath && res?.restored) {
      try {
        const { loadModulesConfig } = require(resolveLibModule('modules-config'));
        const { normalizeTargetPathForCompare } = require(resolveLibModule('asar-engine'));
        const cfg = loadModulesConfig({ stateDir: effectiveStateDir });
        const guardTarget = cfg?.modules?.hostGuard?.targetPath;
        if (!guardTarget || normalizeTargetPathForCompare(guardTarget) === normalizeTargetPathForCompare(res.restored)) {
          shouldDisableGlobalGuard = true;
        }
      } catch {
        shouldDisableGlobalGuard = true;
      }
    }
    if (shouldDisableGlobalGuard) {
      try {
        const { stopHostGuardForUninstall } = require(resolveLibModule('host-guard'));
        await stopHostGuardForUninstall({ stateDir: effectiveStateDir, asarPath: res?.restored || customPath || undefined });
      } catch {}
      await stopWatchDaemon({ stateDir: effectiveStateDir });
      try {
        const { disableAutostart } = require(resolveLibModule('autostart'));
        const aRes = await disableAutostart({});
        if (!aRes.ok && aRes.supported !== false) {
          console.warn(`登录自启清理失败: ${aRes.reason || aRes.error || '请检查登录项'}`);
        } else if (aRes.ok && aRes.action === 'disabled') {
          console.log(`已同步移除登录自启: ${aRes.file || 'HKCU Run 键'}`);
        }
      } catch (error) {
        console.warn(`登录自启清理失败: ${error.message}`);
      }
    } else if (res?.restored) {
      try {
        const { readTargetGuardLock, writeTargetGuardState, releaseTargetGuardLock } = require(resolveLibModule('host-guard'));
        const targetKey = computeAsarTargetKey(res.restored);
        const lock = readTargetGuardLock(effectiveStateDir, targetKey);
        if (lock?.pid && lock.pid !== process.pid && isPidAliveForUser(lock.pid)) {
          await terminateProcessGracefully(lock.pid, 2000);
          releaseTargetGuardLock(effectiveStateDir, targetKey, lock.pid);
        }
        writeTargetGuardState(effectiveStateDir, targetKey, {
          status: 'disabled',
          waitingReason: 'uninstalled_by_user',
          daemonPid: null
        });
      } catch {}
    }
    console.log(`已完成卸载还原: ${res.restored}`);
    if (restoreAll) {
      try {
        const { restoreAllEnhance } = require(resolveLibModule('meter-enhance'));
        const eRes = restoreAllEnhance({});
        if (eRes.ok) {
          console.log('已同步恢复内核系统提示词、中文标题及上下文默认状态。');
        } else {
          console.log(`内核还原部分未执行: ${eRes.error}`);
        }
      } catch (e) {
        console.log(`内核还原异常: ${e.message}`);
      }
      try {
        const { restoreCliAdapter } = require(resolveLibModule('meter-cli-adapter'));
        const cRes = restoreCliAdapter({});
        if (cRes.ok && cRes.scriptRestored) {
          console.log('已同步恢复 CLI 代理启动脚本与终端状态行配置。');
        }
      } catch (e) {
        console.log(`CLI 适配还原异常: ${e.message}`);
      }
      try {
        const { restoreAutoGuard } = require(resolveLibModule('meter-autoguard'));
        const gRes = restoreAutoGuard({});
        if (gRes.ok && gRes.changed) {
          console.log('已同步恢复 Auto 智能审批 Hook 配置。');
        }
      } catch (e) {
        console.log(`Auto Guard 还原异常: ${e.message}`);
      }
    }
    console.log('模块清理与运行时状态说明:');
    console.log(`   - 磁盘处理方式: ${res.inPlaceCleaned ? '原位移除插件挂载（保留宿主其他修改）' : '官方原版备份整包还原'}`);
    console.log('   - 磁盘清理状态:');
    console.log('     * 上下文与 Token 监控: 磁盘代码已移除');
    console.log('     * 客户端界面汉化: 磁盘注入已移除');
    console.log('     * 免 TUN 网络直连: 磁盘代理拦截已移除');
    console.log('   - 运行中残留与重启说明:');
    console.log(`     * 上下文监控: ${res.hotDisposed ? '已通过 CDP 即时销毁运行实例' : '运行实例需重启客户端以清理'}`);
    console.log('     * 界面汉化: 运行中已渲染 DOM 受客户端页面内存缓存影响，需完全重启客户端以恢复英文界面');
    console.log('     * 代理环境: 运行中进程已加载的 process.env 环境变量与 Electron session 代理无法即时热撤销，需完全重启客户端以退出代理环境');
  } else if (cmd === 'unlock-status') {
    const explicitTarget = resolveUnlockCliOrCustomTarget();
    if (explicitTarget) {
      const header = isCliTarget && !customPath
        ? '正在检测 Antigravity CLI (agy) 上下文调整状态...'
        : '正在检测 Antigravity 后端上下文调整状态...';
      const st = await analyzeBinaryAsync(explicitTarget);
      printUnlockStatusBlock(st, header);
    } else {
      const st = await analyzeBinaryAsync(null);
      printUnlockStatusBlock(st, '正在检测 Antigravity 后端上下文调整状态...');
      const cliBin = detectCliBinary(null);
      if (cliBin && (!st.targetPath || path.resolve(cliBin) !== path.resolve(st.targetPath))) {
        const cliSt = await analyzeBinaryAsync(cliBin);
        console.log('');
        printUnlockStatusBlock(cliSt, '检测到 Antigravity CLI (agy) 独立可执行文件:');
        console.log('  可通过 `node cli.js unlock --cli --mode ...` / `unlock-restore --cli` 单独管理 CLI');
      }
    }
  } else if (cmd === 'unlock') {
    const modeVal = getFlag('--mode');
    const limitVal = getFlag('--limit');
    const noCliSync = hasFlag('--no-cli-sync') || hasFlag('--no-sync');
    const targetBin = resolveUnlockCliOrCustomTarget();
    console.log(`正在执行 ${isCliTarget && !customPath ? 'Antigravity CLI (agy)' : 'Antigravity 后端'}上下文长度调整...`);
    console.log(`${AUTHOR_INFO.credit} (${AUTHOR_INFO.url})`);
    console.log(`提示: ${AUTHOR_INFO.disclaimer}`);
    const res = applyUnlock({ targetPath: targetBin, mode: modeVal, limitTokens: limitVal, syncConfigFiles: true, syncCliConfigs: !noCliSync });
    if (!res.ok) {
      throw new Error(res.error);
    }
    console.log(`${res.message || '调整完成。'}`);
    if (res.warnings?.length) {
      for (const w of res.warnings) console.log(`提示: ${w}`);
    }
    if (res.backupPath) console.log(`原版备份已保存至: ${res.backupPath}`);
  } else if (cmd === 'unlock-restore') {
    const noCliSync = args.includes('--no-cli-sync') || args.includes('--no-sync');
    const targetBin = resolveUnlockCliOrCustomTarget();
    console.log(`正在恢复 ${isCliTarget && !customPath ? 'Antigravity CLI (agy)' : 'Antigravity 官方原版'}二进制...`);
    const res = restoreUnlock({ targetPath: targetBin, syncConfigFiles: true, syncCliConfigs: !noCliSync });
    if (!res.ok) {
      throw new Error(res.error);
    }
    console.log(`${res.message || '恢复完成。'}`);
  } else if (cmd === 'enhance-status') {
    const { getEnhanceStatus } = require(resolveLibModule('meter-enhance'));
    const st = getEnhanceStatus();
    console.log(JSON.stringify(st, null, 2));
  } else if (cmd === 'enhance') {
    const { applyEnhancePatch } = require(resolveLibModule('meter-enhance'));
    const tierVal = getFlag('--tier');
    const titleVal = getFlag('--title');
    const ctxVal = getFlag('--context');
    const limitVal = getFlag('--limit');
    const brandVal = getFlag('--brand');
    const langVal = getFlag('--lang');
    if (brandVal || langVal) {
      const { loadModulesConfig, saveModulesConfig, normalizeBrandTitle, normalizeClientLanguage } = require(resolveLibModule('modules-config'));
      const stateOpt = resolvedStateDir ? { stateDir: resolvedStateDir } : {};
      const cfg = loadModulesConfig(stateOpt);
      if (langVal) {
        const nl = normalizeClientLanguage(langVal, cfg.modules.chinese.enabled);
        cfg.modules.chinese.language = nl;
        cfg.modules.chinese.enabled = nl === 'zh-CN';
      }
      if (brandVal) {
        cfg.modules.chinese.brandTitle = normalizeBrandTitle(brandVal);
      }
      cfg.modules.chinese.lastUpdated = new Date().toISOString();
      saveModulesConfig(cfg, stateOpt);
      console.log(`已更新界面语言/品牌配置: language=${cfg.modules.chinese.language}, brandTitle=${cfg.modules.chinese.brandTitle}（重启客户端后生效）`);
    }
    if (tierVal !== undefined || titleVal !== undefined || ctxVal !== undefined) {
      const res = applyEnhancePatch({
        promptTier: tierVal,
        chineseTitle: titleVal,
        contextMode: ctxVal,
        contextLimitTokens: limitVal ? Number(limitVal) : undefined
      });
      if (!res.ok) throw new Error(res.error);
      for (const l of (res.logs || [])) console.log('  ', l);
      console.log('内核增强应用完成。');
    }
  } else if (cmd === 'enhance-restore') {
    const { restoreAllEnhance } = require(resolveLibModule('meter-enhance'));
    const res = restoreAllEnhance({});
    if (!res.ok) throw new Error(res.error);
    console.log('已还原官方原版系统提示词、英文会话标题与默认上下文上限。');
  } else if (cmd === 'rehydrate-status') {
    const { getRehydrateStatus } = require(resolveLibModule('meter-rehydrate'));
    const st = getRehydrateStatus();
    console.log('改善 AGY 有损压缩 (Post-Compact Rehydration):');
    console.log(`   - 状态: ${st.status}`);
    console.log(`   - Hook 注册: ${st.hookRegistered ? '已注册' : '未注册'}`);
    console.log(`   - 恢复脚本: ${st.scriptInstalled ? '已部署' : '未部署'}`);
    console.log(`   - Python 3.10+: ${st.pythonReady ? `就绪 (${st.pythonVersion || '可用'})` : '未就绪'}`);
  } else if (cmd === 'rehydrate:enable') {
    const { applyRehydrate } = require(resolveLibModule('meter-rehydrate'));
    const res = applyRehydrate();
    if (!res.ok) throw new Error(res.error);
    console.log('已开启「改善 AGY 有损压缩」。');
  } else if (cmd === 'rehydrate:disable') {
    const { disableRehydrate } = require(resolveLibModule('meter-rehydrate'));
    const res = disableRehydrate();
    if (!res.ok) throw new Error(res.error);
    console.log('已停用「改善 AGY 有损压缩」。');
  } else if (cmd === 'rehydrate:remove') {
    const { restoreRehydrate } = require(resolveLibModule('meter-rehydrate'));
    const res = restoreRehydrate({ force: true });
    if (!res.ok) throw new Error(res.error);
    console.log('已卸载移除「改善 AGY 有损压缩」。');
  } else if (cmd === 'rehydrate:install-python') {
    const { installPythonRuntimeAsync } = require(resolveLibModule('meter-rehydrate'));
    const res = await installPythonRuntimeAsync();
    if (!res.ok) throw new Error(res.error);
    console.log(`Python 运行环境就绪: Python ${res.python?.version || '3.10+'} (${res.python?.executable || res.python?.command || ''})`);
  } else if (cmd === 'autoguard-status') {
    const { getAutoGuardStatus } = require(resolveLibModule('meter-autoguard'));
    const st = getAutoGuardStatus();
    if (args.includes('--json')) {
      console.log(JSON.stringify(st, null, 2));
    } else {
      console.log('Auto 智能审批护栏 (Win10 可用):');
      console.log(`   - 状态: ${st.status} (模式: ${st.mode})`);
      console.log(`   - Hook 注册: ${st.hookRegistered ? '已注册' : '未注册'}`);
      console.log(`   - Hook 脚本: ${st.scriptInstalled ? '已部署' : '未部署'}`);
      console.log(`   - Node 运行时: ${st.nodeReady ? `就绪 (${st.nodeVersion || '可用'})` : '未就绪'}`);
    }
  } else if (cmd === 'autoguard:enable') {
    const { applyAutoGuard } = require(resolveLibModule('meter-autoguard'));
    const modeVal = getFlag('--mode');
    const res = applyAutoGuard(modeVal ? { mode: modeVal } : {});
    if (!res.ok) throw new Error(res.error);
    console.log(`已开启 Auto 智能审批护栏 (模式: ${res.status?.mode || 'smart'})。`);
  } else if (cmd === 'autoguard:disable') {
    const { disableAutoGuard } = require(resolveLibModule('meter-autoguard'));
    const res = disableAutoGuard();
    if (!res.ok) throw new Error(res.error);
    console.log('已停用 Auto 智能审批护栏。');
  } else if (cmd === 'autoguard:remove') {
    const { restoreAutoGuard } = require(resolveLibModule('meter-autoguard'));
    const res = restoreAutoGuard({ force: true });
    if (!res.ok) throw new Error(res.error);
    console.log('已卸载移除 Auto 智能审批护栏。');
  } else if (cmd === 'modules') {
    const { loadModulesConfig, detectAndMigrateLegacyConfigs } = require(resolveLibModule('modules-config'));
    const cfg = loadModulesConfig(resolvedStateDir ? { stateDir: resolvedStateDir } : {});
    const asarPath = findAsarPath(customPath);
    let asarUtils = '';
    let asarPreload = '';
    try {
      asarUtils = asar.extractFile(asarPath, 'dist/utils.js').toString('utf8');
      asarPreload = asar.extractFile(asarPath, 'dist/preload.js').toString('utf8');
    } catch {}

    console.log('Antigravity 统一模块状态总览:');
    console.log('1. 上下文与 Token 监控 (Context Viewer):');
    console.log(`   - 配置状态: ${cfg.modules.meter.enabled ? '已启用' : '已禁用'}`);
    console.log(`   - 磁盘注入: ${asarUtils.includes('installContextMeter') ? '已注入' : '未注入'}`);

    console.log('2. 客户端界面汉化 (Chinese Desktop):');
    console.log(`   - 配置状态: ${cfg.modules.chinese.enabled ? '已启用' : '已禁用'}`);
    console.log(`   - 磁盘注入: ${asarPreload.includes('Antigravity Chinese Localization') ? '已注入' : '未注入'}`);
    if (cfg.modules.chinese.migratedFrom) {
      console.log(`   - 迁移来源: ${cfg.modules.chinese.migratedFrom}`);
    }

    console.log('3. 免 TUN 网络直连 (ProxyNoTun):');
    console.log(`   - 配置状态: ${cfg.modules.proxy.enabled ? '已启用' : '已禁用'}`);
    console.log(`   - 代理地址: ${cfg.modules.proxy.proxyUrl || '未配置'}`);
    console.log(`   - 绕过列表: ${cfg.modules.proxy.bypassList || '默认'}`);
    console.log(`   - 磁盘注入: ${asarUtils.includes('Antigravity Proxy NoTun') ? '已注入' : '未注入'}`);
    if (cfg.modules.proxy.migratedFrom) {
      console.log(`   - 迁移来源: ${cfg.modules.proxy.migratedFrom}`);
    }
  } else if (cmd === 'chinese:enable' || cmd === 'chinese:disable') {
    const { loadModulesConfig, saveModulesConfig } = require(resolveLibModule('modules-config'));
    const stateOpt = resolvedStateDir ? { stateDir: resolvedStateDir } : {};
    const cfg = loadModulesConfig(stateOpt);
    const enable = cmd === 'chinese:enable';
    const nextLang = enable ? 'zh-CN' : 'en';
    const nextUpdatedAt = new Date().toISOString();

    let useRuntimeOnly = args.includes('--live');
    let fallbackNotice = null;
    if (!useRuntimeOnly && process.platform === 'darwin' && !isForceMacAsar) {
      try {
        const targetAsar = findAsarPath(customPath);
        const macIntegrity = inspectMacAsarIntegrity(targetAsar);
        if (macIntegrity.isMacAppBundle) {
          if (macIntegrity.patchRisk === 'blocked_integrity') {
            useRuntimeOnly = true;
            fallbackNotice = '检测到 macOS ElectronAsarIntegrity 保护，已自动切换为免改盘 CDP 运行时模式（不修改 app.asar）。';
          } else if (macIntegrity.patchRisk === 'blocked_signature') {
            useRuntimeOnly = true;
            fallbackNotice = '检测到 macOS 官方应用签名保护，已自动切换为免改盘 CDP 运行时模式（不修改 app.asar）。';
          } else if (macIntegrity.patchRisk === 'unknown_signature') {
            useRuntimeOnly = true;
            fallbackNotice = '未能读取完整 macOS 签名/完整性信息，为保护应用包完整性已自动切换为免改盘 CDP 运行时模式（不修改 app.asar）。';
          }
        }
      } catch {
        if (!customPath) {
          try {
            const liveProbe = await queryLiveWindow(cdpOptions);
            if (liveProbe?.running && liveProbe.cdpEnabled !== false) {
              useRuntimeOnly = true;
              fallbackNotice = '未定位到默认安装路径但检测到运行中的 CDP 窗口，已自动切换为免改盘 CDP 运行时模式。';
            }
          } catch {}
        }
      }
    }

    if (useRuntimeOnly) {
      if (fallbackNotice) console.log(fallbackNotice);
      cfg.modules.chinese.enabled = enable;
      cfg.modules.chinese.language = nextLang;
      cfg.modules.chinese.lastUpdated = nextUpdatedAt;
      saveModulesConfig(cfg, stateOpt);
      if (enable) {
        const liveRes = await injectRuntimeI18nIntoTargets({ ...cdpOptions, force: true });
        if (liveRes.ok) {
          console.log(`已开启简体中文配置并立即通过 CDP 注入 ${liveRes.targetCount} 个运行中目标（未修改 app.asar）。`);
        } else if (liveRes.reloadRequired) {
          console.log('已保存简体中文配置（免改盘模式）。检测到窗口存在旧版或外部汉化运行时，请刷新窗口（Cmd/Ctrl+R）后生效。');
        } else {
          console.log('已保存简体中文配置（免改盘模式）。请运行 `node cli.js watch` 或 `node cli.js live` 启动/挂载客户端即可生效。');
        }
      } else {
        console.log('已关闭简体中文配置（未修改 app.asar）。请刷新（Cmd/Ctrl+R）或重启客户端恢复官方英文界面。');
      }
    } else {
      await install({
        path: customPath,
        ...(resolvedStateDir ? { stateDir: resolvedStateDir } : {}),
        allowIntegrityOverride: isForceMacAsar,
        modules: { chinese: { enabled: enable, language: nextLang, lastUpdated: nextUpdatedAt } }
      });
      if (enable) {
        const liveRes = await injectRuntimeI18nIntoTargets({ ...cdpOptions, force: true });
        if (liveRes.ok && liveRes.targetCount > 0) {
          console.log(`已同步通过 CDP 注入当前运行的 ${liveRes.targetCount} 个目标。`);
        }
      }
      console.log(`客户端界面汉化模块已${enable ? '开启' : '关闭'}并完成 ASAR 注入同步。`);
    }
  } else if (cmd === 'proxy:enable' || cmd === 'proxy:disable') {
    const { loadModulesConfig, saveModulesConfig, testProxyHealth, inspectDiskModules, clearLaunchProxyStatus } = require(resolveLibModule('modules-config'));
    const { configureDesktopLaunchEntries, stripManagedProxyEnv, resolveEffectiveProxyLaunchSpec } = require(resolveLibModule('launcher-config'));
    const stateOpt = resolvedStateDir ? { stateDir: resolvedStateDir } : {};
    const cfg = loadModulesConfig(stateOpt);
    const enable = cmd === 'proxy:enable';
    const rawFlagUrl = String(getFlag('--proxy-url') || '').trim();
    let resolvedProxyUrl = null;
    if (enable) {
      const { parseAndValidateProxyUrl } = require(resolveLibModule('meter-proxy'));
      const targetRaw = rawFlagUrl || cfg.modules.proxy.proxyUrl || '';
      const check = parseAndValidateProxyUrl(targetRaw);
      if (!check.ok) {
        throw new Error(check.error || '代理地址格式错误，需包含有效协议(http/https/socks5)与端口(1-65535)');
      }
      resolvedProxyUrl = check.value;
      const safeProxyUrl = redactProxyUrl(resolvedProxyUrl) || `${check.protocol}//${check.hostname}:${check.port}`;
      const probe = await testProxyHealth(resolvedProxyUrl, { timeout: 3000, connectOnly: true });
      if (!probe.configValid || !probe.proxyReachable || probe.authFailed) {
        const hint = probe.suggestedProxyUrl ? `（建议改为 ${probe.suggestedProxyUrl}）` : '';
        throw new Error(`${probe.error || `代理地址 (${safeProxyUrl}) 连接失败`}${hint}；未启用代理，原设置保持不变`);
      }
      cfg.modules.proxy.proxyUrl = resolvedProxyUrl;
      cfg.modules.proxy.enabled = true;
      cfg.modules.proxy.lastUpdated = new Date().toISOString();
      saveModulesConfig(cfg, stateOpt);
      clearLaunchProxyStatus(stateOpt);
      const diskState = inspectDiskModules(customPath || null, stateOpt);
      let launcherRes = null;
      if (diskState.proxyReady) {
        await install({
          path: customPath,
          ...stateOpt,
          modules: { proxy: { enabled: true, proxyUrl: resolvedProxyUrl } }
        });
      } else {
        const proxySpec = resolveEffectiveProxyLaunchSpec({ modulesConfig: cfg, ...stateOpt });
        launcherRes = configureDesktopLaunchEntries({ cdpMode: 'preserve', proxySpec });
      }
      console.log(`免 TUN 代理已开启 (${safeProxyUrl})，重启 Antigravity 后生效。`);
      const enableWarnings = Array.isArray(probe.warnings) && probe.warnings.length
        ? probe.warnings
        : (probe.warning ? [probe.warning] : []);
      for (const w of enableWarnings) {
        console.log(`   - 提示: ${w}`);
      }
      if (launcherRes?.updated?.length) {
        console.log(`   - 已同步启动入口: ${launcherRes.updated.join(', ')}`);
      }
    } else {
      cfg.modules.proxy.enabled = false;
      cfg.modules.proxy.lastUpdated = new Date().toISOString();
      saveModulesConfig(cfg, stateOpt);
      clearLaunchProxyStatus(stateOpt);
      stripManagedProxyEnv(process.env, { inPlace: true });
      const launcherRes = configureDesktopLaunchEntries({
        cdpMode: 'preserve',
        proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' }
      });
      console.log('已关闭免 TUN 代理并清除插件写入的启动参数与环境变量（保留你自己的代理设置）。');
      if (launcherRes?.updated?.length) {
        console.log(`   - 已还原启动入口: ${launcherRes.updated.join(', ')}`);
      }
      if (launcherRes?.ok === false && launcherRes.error) {
        console.log(`   - 注意：部分启动入口未能自动还原 (${launcherRes.error})`);
      }
      console.log('   - 请完全退出 Antigravity（含托盘图标）后重新打开，即可恢复直连登录。');
    }
  } else if (cmd === 'proxy:set') {
    const rawUrl = parsedArgs.positionals?.[0] || null;
    if (!rawUrl) throw new Error('请提供有效的代理地址，例如: node cli.js proxy:set http://127.0.0.1:7890');
    const { parseAndValidateProxyUrl } = require(resolveLibModule('meter-proxy'));
    const check = parseAndValidateProxyUrl(rawUrl);
    if (!check.ok) {
      throw new Error(check.error || '代理地址格式错误，需包含有效协议(http/https/socks5)与端口(1-65535)');
    }
    const newUrl = check.value;
    const safeNewUrl = redactProxyUrl(newUrl) || `${check.protocol}//${check.hostname}:${check.port}`;
    const { loadModulesConfig, saveModulesConfig, testProxyHealth, inspectDiskModules, clearLaunchProxyStatus } = require(resolveLibModule('modules-config'));
    const { configureDesktopLaunchEntries, resolveEffectiveProxyLaunchSpec } = require(resolveLibModule('launcher-config'));
    const stateOpt = resolvedStateDir ? { stateDir: resolvedStateDir } : {};
    const cfg = loadModulesConfig(stateOpt);
    let probe = null;
    if (cfg.modules.proxy.enabled) {
      probe = await testProxyHealth(newUrl, { timeout: 3000, connectOnly: true });
      if (!probe.configValid || !probe.proxyReachable || probe.authFailed) {
        const hint = probe.suggestedProxyUrl ? `（建议改为 ${probe.suggestedProxyUrl}）` : '';
        throw new Error(`${probe.error || `代理地址 (${safeNewUrl}) 连接失败`}${hint}；未修改已启用的代理设置`);
      }
    }
    cfg.modules.proxy.proxyUrl = newUrl;
    cfg.modules.proxy.lastUpdated = new Date().toISOString();
    saveModulesConfig(cfg, stateOpt);
    clearLaunchProxyStatus(stateOpt);
    if (cfg.modules.proxy.enabled) {
      const diskState = inspectDiskModules(customPath || null, stateOpt);
      if (diskState.proxyReady) {
        await install({ path: customPath, ...stateOpt, modules: { proxy: { proxyUrl: newUrl } } });
      } else {
        const proxySpec = resolveEffectiveProxyLaunchSpec({ modulesConfig: cfg, ...stateOpt });
        configureDesktopLaunchEntries({ cdpMode: 'preserve', proxySpec });
      }
    }
    console.log(`代理地址已更新为: ${safeNewUrl}`);
    const setWarnings = Array.isArray(probe?.warnings) && probe.warnings.length
      ? probe.warnings
      : (probe?.warning ? [probe.warning] : []);
    if (!setWarnings.length && (check.username || check.password)) {
      setWarnings.push('客户端主窗口不支持带用户名和密码的代理地址，界面请求不会走这个代理。建议在代理软件里使用不需要密码的本地端口。');
    }
    for (const w of setWarnings) {
      console.log(`   - 提示: ${w}`);
    }
  } else if (cmd === 'proxy:test') {
    const { loadModulesConfig, testProxyHealth } = require(resolveLibModule('modules-config'));
    const cfg = loadModulesConfig(resolvedStateDir ? { stateDir: resolvedStateDir } : {});
    const urlToTest = parsedArgs.positionals?.[0] || cfg.modules.proxy.proxyUrl;
    const safeUrlToTest = redactProxyUrl(urlToTest) || '(未配置)';
    console.log(`正在分层检测代理地址连通性: ${safeUrlToTest}...`);
    const r = await testProxyHealth(urlToTest);
    if (r.normalizedProxyUrl && r.normalizedProxyUrl !== safeUrlToTest) {
      console.log(`  - 规范化地址: ${r.normalizedProxyUrl}`);
    }
    console.log(`  - 1. 配置格式验证: ${r.configValid ? '合法' : '错误'}`);
    console.log(`  - 2. 本地代理端口: ${r.authFailed ? '可连接（需要认证或认证失败）' : (r.proxyReachable ? '可连接' : '无法连接')}`);
    console.log(`  - 3. 实际网络连通: ${r.internetReachable ? '可访问公网' : '无法访问公网 (可能节点无境外连接或响应较慢)'}`);
    console.log(`  - 4. 真实模型请求: 待通过真实在线会话验证 (分层标定)`);
    if (r.suggestedProxyUrl) console.log(`  建议修改为: ${r.suggestedProxyUrl}`);
    if (r.error) console.log(`  原因说明: ${r.error}`);
    const testWarnings = Array.isArray(r.warnings) && r.warnings.length
      ? r.warnings.filter(w => w && w !== r.error)
      : (r.warning && r.warning !== r.error ? [r.warning] : []);
    for (const w of testWarnings) {
      console.log(`  提示信息: ${w}`);
    }
  } else if (cmd === 'proxy:launch' || cmd === 'proxy:launcher') {
    const {
      resolveAntigravityExecutable,
      isProxyLaunchHostRunning,
      buildHostProxyLaunchSpec,
      createStandaloneNoTunLauncher,
      redactProxyUrl
    } = require(resolveLibModule('meter-proxy'));
    const { loadModulesConfig } = require(resolveLibModule('modules-config'));
    const posUrl = parsedArgs.positionals?.[0] || null;
    const cfg = loadModulesConfig(resolvedStateDir ? { stateDir: resolvedStateDir } : {});
    const proxyUrl = getFlag('--proxy-url') || posUrl || cfg?.modules?.proxy?.proxyUrl || '';
    const bypassFlag = getFlag('--bypass');
    const noProxy = bypassFlag !== undefined ? bypassFlag : cfg?.modules?.proxy?.bypassList;

    if (cmd === 'proxy:launch') {
      const exePath = resolveAntigravityExecutable({ asarPath: customPath });
      if (!exePath) throw new Error('未检测到 Antigravity 可执行文件，请通过 --path 指定 app.asar 路径');
      if (isProxyLaunchHostRunning(exePath)) throw new Error('请先完整退出 Antigravity，再使用免 TUN 启动器打开');
      const spec = buildHostProxyLaunchSpec({ proxyUrl, noProxy });
      const proxyLaunchArgs = explicitPort
        ? [...spec.args, `--remote-debugging-port=${explicitPort}`]
        : spec.args;
      const child = spawn(exePath, proxyLaunchArgs, {
        detached: true,
        stdio: 'ignore',
        env: spec.env,
        windowsHide: false
      });
      attachDetachedSpawnSafely(child);
      console.log(`已免改盘启动 Antigravity (PID: ${child.pid || 'unknown'})`);
      console.log(`   - 可执行文件: ${exePath}`);
      console.log(`   - 本地代理: ${redactProxyUrl(spec.proxyUrl)}`);
      console.log('   - 说明: 不修改 app.asar，Antigravity 自动升级后依然可用。');
    } else {
      const res = createStandaloneNoTunLauncher({
        asarPath: customPath,
        proxyUrl,
        noProxy,
        outDir: getFlag('--out'),
        shortcutName: getFlag('--name'),
        createShortcut: !hasFlag('--no-shortcut'),
        recoverCliPath: path.join(__dirname, 'cli.js')
      });
      console.log('已生成独立免 TUN 启动器（不修改 app.asar，跨客户端升级有效）：');
      console.log(`   - 启动脚本: ${res.launcherPath}`);
      if (res.shortcutPath) console.log(`   - ${process.platform === 'darwin' ? '启动应用' : '桌面快捷方式'}: ${res.shortcutPath}`);
      console.log(`   - 目标程序: ${res.exePath}`);
      console.log(`   - 本地代理: ${redactProxyUrl(res.proxyUrl)}`);
    }
  } else if (cmd === 'usage') {
    const { queryCliUsage, formatCliUsageText, formatCliUsageCsv } = require(resolveLibModule('meter-cli-monitor'));
    const wantJson = hasFlag('--json');
    const wantCsv = hasFlag('--csv');
    if (wantJson && wantCsv) {
      console.error('错误: --json 与 --csv 不能同时使用');
      process.exitCode = 1;
    } else {
      const mode = parsedArgs.positionals[0] || 'summary';
      let period = 'all';
      if (hasFlag('--today')) period = 'today';
      else if (hasFlag('--week')) period = 'week';
      else if (hasFlag('--month')) period = 'month';
      const res = await queryCliUsage({
        mode,
        period,
        since: getFlag('--since'),
        until: getFlag('--until'),
        account: getFlag('--account', '-a'),
        model: getFlag('--model'),
        agDir: getFlag('--ag-dir') || undefined,
        agCliDir: getFlag('--cli-dir') || undefined,
        stateDir: getFlag('--state-dir') || undefined,
        readOnly: true
      });
      if (wantJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (wantCsv) {
        if (res.ok) {
          if (res.partialHistory) console.error('部分历史 / Partial history: archive unavailable');
          console.log(formatCliUsageCsv(res));
        } else {
          console.error(res.error || '查询失败');
        }
      } else {
        console.log(formatCliUsageText(res));
      }
      if (!res.ok) process.exitCode = 1;
    }
  } else if (cmd === 'monitor') {
    const { runCliMonitor } = require(resolveLibModule('meter-cli-monitor'));
    const intervalVal = getFlag('--interval');
    await runCliMonitor({
      sessionFilter: getFlag('--session') ?? null,
      cwdFilter: getFlag('--cwd') ?? null,
      compact: hasFlag('--compact'),
      once: hasFlag('--once'),
      json: hasFlag('--json'),
      intervalMs: intervalVal ? Number(intervalVal) : 2000,
      agDir: getFlag('--ag-dir') || undefined,
      agCliDir: getFlag('--cli-dir') || undefined,
      stateDir: getFlag('--state-dir') || undefined,
      readOnly: true
    });
  } else if (cmd === 'launch-cli') {
    const { resolveCliExecutable, launchCliSession, maskLaunchCliResultForDisplay } = require(resolveLibModule('meter-cli-launcher'));
    const cliPathArg = getFlag('--cli-path') ?? null;
    const cwdArg = getFlag('--cwd') ?? null;
    const modelArg = getFlag('--model') ?? null;
    const accountArg = getFlag('--account', '-a') ?? null;
    const dryRun = hasFlag('--dry-run');
    const wantJson = hasFlag('--json');
    const detectRes = resolveCliExecutable(cliPathArg);
    if (!detectRes.ok) {
      if (wantJson) console.log(JSON.stringify(detectRes, null, 2));
      else console.error(`${detectRes.error}`);
      process.exitCode = 1;
      return;
    }
    const rawLaunchRes = await launchCliSession({
      cliPath: detectRes.cliPath,
      cwd: cwdArg || process.cwd(),
      model: modelArg || undefined,
      account: accountArg || undefined,
      stateDir: getFlag('--state-dir') || undefined,
      dryRun
    });
    const launchRes = maskLaunchCliResultForDisplay(rawLaunchRes);
    if (wantJson) {
      console.log(JSON.stringify(launchRes, null, 2));
    } else if (launchRes.ok) {
      const accLabel = launchRes.account ? `, 独立账号: ${launchRes.account}` : '';
      console.log(`CLI ${dryRun ? '预检' : '启动'}成功: ${launchRes.cliPath} (工作区: ${launchRes.cwd}, 模型: ${launchRes.model}${accLabel})`);
      if (launchRes.isolatedDir) {
        console.log(`   凭据隔离: ${launchRes.isolatedDir} (已隔离系统 Keyring，互不覆盖)`);
      }
    } else {
      console.error(`CLI 启动失败: ${launchRes.error}`);
    }
    if (!launchRes.ok) process.exitCode = 1;
  } else if (cmd === 'context-set') {
    const { saveCliModelContextPreference, parseCliWindowString } = require(resolveLibModule('meter-cli-monitor'));
    const modelArg = getFlag('--model') ?? null;
    const modeArg = getFlag('--mode') || 'fixed';
    const limitArg = getFlag('--limit') ?? null;
    const clearFlag = hasFlag('--clear');
    const syncCli = hasFlag('--sync-cli-settings');
    const wantJson = hasFlag('--json');
    const parsedLimit = limitArg != null ? parseCliWindowString(limitArg) : null;
    const res = saveCliModelContextPreference({
      model: modelArg,
      mode: modeArg,
      limitTokens: parsedLimit,
      clear: clearFlag,
      syncCliSettings: syncCli,
      stateDir: getFlag('--state-dir') || undefined,
      agCliDir: getFlag('--cli-dir') || undefined
    });
    if (wantJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.ok) {
      console.log(`已立即保存模型 ${res.model} 的 CLI 上下文偏好 (${res.mode}${res.limitTokens ? `: ${res.limitTokens}` : ''}).`);
      console.log(`   生效时机: ${res.effectiveTiming.explanation}`);
    } else {
      console.error(`保存失败: ${res.error}`);
    }
    if (!res.ok) process.exitCode = 1;
  } else if (cmd === 'context-status') {
    const { resolveCliModelContextBudget } = require(resolveLibModule('meter-cli-monitor'));
    const { getPluginSettings } = require(resolveLibModule('meter-collector'));
    const modelArg = getFlag('--model') ?? null;
    const stateDirArg = getFlag('--state-dir') || undefined;
    const cliDirArg = getFlag('--cli-dir') || undefined;
    const wantJson = hasFlag('--json');
    const cliBin = detectCliBinary(null);
    const cliGate = cliBin ? await analyzeBinaryAsync(cliBin) : null;
    const settingsSnap = getPluginSettings({ stateDir: stateDirArg });
    const resolved = modelArg
      ? resolveCliModelContextBudget(modelArg, { stateDir: stateDirArg, agCliDir: cliDirArg })
      : null;
    const report = {
      ok: true,
      cliBinary: cliBin || null,
      binaryGate: cliGate ? {
        status: cliGate.status,
        mode: cliGate.mode,
        origLimit: cliGate.gate3a?.origLimit || null,
        currentLimit: cliGate.gate3a?.limit ?? null
      } : null,
      contextPreferences: settingsSnap?.contextPreferences || {},
      ...(resolved ? { selectedModelBudget: resolved } : {})
    };
    if (wantJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`CLI 上下文状态 | 二进制: ${cliBin || '未检测到'}${cliGate ? ` (${cliGate.status}, Gate3A=${cliGate.gate3a?.limit ?? '动态'})` : ''}`);
      if (resolved) {
        console.log(`   模型 ${resolved.model}: 有效上限=${resolved.limitTokens ?? '未知'} (来源: ${resolved.budgetSource})`);
      }
      console.log(`   已保存按模型偏好数: ${Object.keys(report.contextPreferences).length}`);
    }
  } else if (cmd === 'ui' || cmd === 'dashboard') {
    const { startCliUiServer } = require(resolveLibModule('meter-cli-ui'));
    const portArg = explicitPort ?? undefined;
    const noOpen = hasFlag('--no-open');
    const stateDirArg = getFlag('--state-dir') || undefined;
    const srv = await startCliUiServer({
      port: portArg,
      noOpen,
      stateDir: stateDirArg
    });
    if (srv.reused) {
      console.log(`Antigravity CLI 看板已复用运行中实例: ${srv.url} (PID: ${srv.pid})`);
    } else {
      console.log(`Antigravity CLI 看板已启动 (仅监听 127.0.0.1): ${srv.url} (PID: ${srv.pid})`);
      console.log('   可脱离 Antigravity 桌面端独立运行，实时监控并发多 CLI 会话. 按 Ctrl+C 退出.');
      await new Promise(() => {});
    }
  } else if (cmd === 'statusline') {
    const { scanCliSessions, formatCliStatusLine, resolveCliModelContextBudget } = require(resolveLibModule('meter-cli-monitor'));
    const { getProcessSessionBinding, recordProcessSessionBinding } = require(resolveLibModule('meter-cli-companion'));
    const stateDirArg = getFlag('--state-dir') || undefined;
    const agDirArg = getFlag('--ag-dir') || undefined;
    const cliDirArg = getFlag('--cli-dir') || undefined;
    const sessionArg = getFlag('--session') || undefined;
    const rawTargetPid = getFlag('--target-pid');
    const pidArg = rawTargetPid !== undefined ? Number(rawTargetPid) : process.ppid;
    const companionPidEnv = Number(process.env.AG_METER_COMPANION_PID || 0);

    let stdinSessionId = null;
    let stdinModel = null;
    let stdinCwd = null;
    if (!process.stdin.isTTY) {
      try {
        const parsed = await readStatuslineStdinJson(process.stdin, {
          maxBytes: STATUSLINE_STDIN_MAX_BYTES,
          timeoutMs: 120
        });
        if (parsed && typeof parsed === 'object') {
          stdinSessionId = parsed.session_id || parsed.sessionId || parsed.conversation_id || null;
          stdinCwd = parsed.cwd || parsed.workspace?.current_dir || parsed.workspace?.project_dir || null;
          if (typeof parsed.model === 'string') {
            stdinModel = parsed.model.trim();
          } else if (parsed.model && typeof parsed.model === 'object') {
            stdinModel = String(parsed.model.id || parsed.model.model || parsed.model.display_name || parsed.model.name || '').trim() || null;
          }
          const bindTarget = stdinSessionId || sessionArg;
          if (bindTarget) {
            if (pidArg) {
              recordProcessSessionBinding({ pid: pidArg, sessionId: bindTarget, cwd: stdinCwd, stateDir: stateDirArg });
            }
            if (Number.isInteger(companionPidEnv) && companionPidEnv > 0 && companionPidEnv !== pidArg) {
              recordProcessSessionBinding({ pid: companionPidEnv, sessionId: bindTarget, cwd: stdinCwd, stateDir: stateDirArg });
            }
          }
        }
      } catch {}
    }

    const scan = scanCliSessions({ stateDir: stateDirArg, agDir: agDirArg, agCliDir: cliDirArg });
    let currentSession = null;

    if (sessionArg) {
      currentSession = scan.sessions?.find(s => s.sessionId === sessionArg || s.shortId === sessionArg) || null;
    }
    if (!currentSession && stdinSessionId) {
      currentSession = scan.sessions?.find(s => s.sessionId === stdinSessionId) || null;
    }
    if (!currentSession) {
      const pidList = [pidArg, companionPidEnv].filter(p => Number.isInteger(p) && p > 0);
      for (const p of pidList) {
        const binding = getProcessSessionBinding(p, { stateDir: stateDirArg });
        if (binding && binding.sessionId) {
          currentSession = scan.sessions?.find(s => s.sessionId === binding.sessionId) || null;
          if (currentSession) break;
        }
      }
    }

    if (currentSession && stdinModel) {
      const budget = resolveCliModelContextBudget([stdinModel, currentSession.model, currentSession.modelLabel], {
        stateDir: stateDirArg,
        agCliDir: cliDirArg
      });
      if (budget.limitTokens) {
        currentSession = {
          ...currentSession,
          model: stdinModel,
          contextLimitTokens: budget.limitTokens,
          contextLimitSource: budget.budgetSource,
          contextPercent: currentSession.contextUsedTokens !== null
            ? Math.min(999, Math.round((currentSession.contextUsedTokens / budget.limitTokens) * 1000) / 10)
            : null
        };
      }
    }

    const line = formatCliStatusLine(currentSession);
    process.stdout.write(line + '\n');
  } else if (cmd === 'install-cli' || (cmd === 'install' && isCliTarget)) {
    const { installCliAdapter } = require(resolveLibModule('meter-cli-adapter'));
    const proxyArg = getFlag('--proxy-script');
    const res = installCliAdapter({ proxyScript: proxyArg });
    if (!res.ok) {
      throw new Error(res.error || 'CLI 终端常驻适配安装失败');
    }
    console.log(`Antigravity CLI 常驻监控安装成功:`);
    console.log(`   - 代理入口脚本: ${res.proxyScript} (已备份至 ${path.basename(res.backupPath)})`);
    console.log(`   - 状态行联动: ${res.statusLineConfigured ? `已注入 ${res.settingsPath}` : '未配置'}`);
    console.log(`   - 终端生效: ${formatCliInstallTerminalHint(process.platform)}`);
  } else if (cmd === 'restore-cli' || (cmd === 'restore' && isCliTarget)) {
    const { restoreCliAdapter } = require(resolveLibModule('meter-cli-adapter'));
    const proxyArg = getFlag('--proxy-script');
    const res = restoreCliAdapter({ proxyScript: proxyArg });
    if (!res.ok) {
      throw new Error(res.error || 'CLI 终端常驻适配还原失败');
    }
    console.log(`Antigravity CLI 常驻监控已还原:`);
    console.log(`   - 代理脚本还原: ${res.scriptRestored ? '已恢复官方原版/备份' : '无需变更'}`);
    console.log(`   - 状态行配置还原: ${res.statusLineRestored ? '已清理 settings.json' : '未配置'}`);
  } else if (cmd === 'status-cli') {
    const { statusCliAdapter } = require(resolveLibModule('meter-cli-adapter'));
    const st = statusCliAdapter();
    console.log(`Antigravity CLI 启动链路与监控状态:`);
    console.log(`   - 代理入口: ${st.proxyScript || '未检测到'}`);
    console.log(`   - 常驻监视状态: ${st.isAdapted ? '已挂接伴随监视' : '未挂接'}`);
    console.log(`   - 原版备份存在: ${st.backupExists ? '是' : '否'}`);
    console.log(`   - agy statusLine 钩子: ${st.statusLineConfigured ? '已启用' : '未启用'}`);
    if (st.chainInfo?.chain?.length) {
      console.log(`   - 完整启动链路:`);
      for (const p of st.chainInfo.chain) {
        console.log(`     * ${p}`);
      }
    }
  } else if (cmd === 'install-plugin' || cmd === 'migrate-to-plugin') {
    const { installNativePlugin } = require(resolveLibModule('native-plugin-installer'));
    const pluginDirArg = getFlag('--plugin-dir');
    const stateDirArg = getFlag('--state-dir');
    const mountMode = hasFlag('--sidecar-only') ? 'sidecar-only' : 'dual';
    const restoreLegacyAsar = cmd === 'migrate-to-plugin' || hasFlag('--restore-asar');
    const configureLauncher = !hasFlag('--no-launcher');
    const res = await installNativePlugin({
      sourceDir: __dirname,
      pluginDir: pluginDirArg,
      ...(stateDirArg ? { stateDir: stateDirArg } : {}),
      mountMode,
      restoreLegacyAsar,
      configureLauncher,
      _stopWatchDaemon: stopWatchDaemon
    });
    console.log(`AGY-Context 插件安装完成 (v${res.version}):`);
    console.log(`   - 插件目录: ${res.pluginDir}`);
    console.log(`   - 挂载模式: ${mountMode === 'dual' ? '完整界面（侧栏 + 主窗口）' : '仅侧栏'}`);
    if (res.autostartCleaned) {
      console.log(`   - 旧版 watch 自启: 已停用`);
    }
    if (res.asarMigration?.restored) {
      console.log(`   - 旧版 app.asar 迁移: 已还原为原始文件 (${res.asarMigration.asarPath})`);
    } else if (res.asarMigration?.legacyAsarPatched) {
      console.log(`   - 提示: 检测到 app.asar 含旧版补丁，可追加 --restore-asar 或在插件侧栏点击「恢复原始 app.asar」`);
    }
    if (res.launcherResult) {
      const updatedCnt = Array.isArray(res.launcherResult.updated) ? res.launcherResult.updated.length : 0;
      const cfgCnt = Array.isArray(res.launcherResult.configured) ? res.launcherResult.configured.length : 0;
      console.log(`   - 快捷方式/启动器同步: 已就绪 ${cfgCnt} 处（本次更新 ${updatedCnt} 处）`);
    }
    console.log(`   - 下一步: 打开 Antigravity 左侧 Customizations / Plugins -> Installed 启用 AGY-Context，并从桌面快捷方式或侧栏「重启客户端」启动生效.`);
  } else if (cmd === 'uninstall-plugin') {
    const { uninstallNativePlugin } = require(resolveLibModule('native-plugin-installer'));
    const pluginDirArg = getFlag('--plugin-dir');
    const stateDirArg = getFlag('--state-dir');
    const res = await uninstallNativePlugin({
      sourceDir: __dirname,
      pluginDir: pluginDirArg,
      ...(stateDirArg ? { stateDir: stateDirArg } : {}),
      cleanLauncher: !hasFlag('--keep-launcher'),
      force: hasFlag('--force')
    });
    console.log(`AGY-Context 插件卸载完成:`);
    console.log(`   - 目标目录: ${res.pluginDir}`);
    console.log(`   - 目录清理: ${res.removed ? '已移除' : (res.protectedReason ? `已跳过 (${res.protectedReason})` : '目录不存在')}`);
    console.log(`   - 快捷方式清理: ${res.launcherCleaned?.ok ? '已剥离受管启动参数' : '跳过'}`);
  } else if (cmd === 'plugin-status') {
    const { inspectNativeMigrationStatus } = require(resolveLibModule('native-plugin-installer'));
    const { inspectLauncherStatus } = require(resolveLibModule('launcher-config'));
    const pluginDirArg = getFlag('--plugin-dir');
    const stateDirArg = getFlag('--state-dir');
    const st = inspectNativeMigrationStatus({
      pluginDir: pluginDirArg,
      ...(stateDirArg ? { stateDir: stateDirArg } : {})
    });
    const lc = inspectLauncherStatus();
    console.log(`AGY-Context 插件状态:`);
    console.log(`   - 插件目录: ${st.pluginDir} (${st.pluginInstalled ? `已安装 v${st.installedVersion || 'unknown'}` : '未安装'})`);
    console.log(`   - 宿主 app.asar 状态: ${st.legacyAsarPatched ? '含旧版补丁（可运行 migrate-to-plugin 恢复）' : '原始文件'}`);
    console.log(`   - 当前调试端口: ${lc.cdpPortDetected ? `端口 ${lc.devToolsPort}` : '未开启（需通过快捷方式或侧栏重启客户端）'}`);
    console.log(`   - 本地启动器代理: ${lc.proxySpec?.enabled ? `已启用 (${lc.proxySpec.proxyUrl})` : '未启用'}`);
  } else if (cmd === 'status') {
    await cmdStatus(customPath, cdpOptions);
  } else if (cmd === 'check') {
    await cmdCheck(customPath, cdpOptions);
  } else {
    printUsage({ locale: resolveCliLocale(args) });
    process.exitCode = 1;
  }
}

module.exports = {
  CLI_VALUE_FLAGS,
  STATUSLINE_STDIN_MAX_BYTES,
  attachDetachedSpawnSafely,
  isLiveRuntimeI18nActive,
  isCompleteJsonObjectText,
  readStatuslineStdinJson,
  parseCliArgs,
  getParsedFlagValue,
  CLI_KNOWN_COMMANDS,
  CLI_COMMAND_CATALOG,
  resolveCliLocale,
  formatUsage,
  printUsage,
  cmdStatus,
  cmdCheck,
  queryLiveWindow,
  invokeHotInjectWithBrowserFallback,
  discoverHostOriginsWithoutCdp,
  buildManualCdpRestartGuidance,
  formatManualCdpLaunchCommand,
  formatDirectMacCdpLaunchCommand,
  terminateProcessGracefully,
  runLiveCommand,
  cmdLive,
  cmdUpdate,
  ensureLiveWindowAvailable,
  isRunningInsideAntigravitySession,
  resolveAntigravityHostTarget,
  listWindowsProcessesByImageName,
  inspectWindowsTargetHostProcesses,
  collectOwnedSidecarDescendants,
  filterVerifiedOrphanSidecars,
  listWindowsHostTreeProcesses,
  stopVerifiedOrphanSidecars,
  closeWindowsTargetHostGracefully,
  relaunchTargetHostAfterRecovery,
  isAntigravityHostRunning,
  pickAvailableCdpPort,
  launchAntigravityHostWithCdp,
  activateAntigravityHostWindow,
  quitAntigravityHostGracefully,
  confirmInteractiveRelaunch,
  waitForLiveWindowReady,
  ensureLiveBridgeIfNeeded,
  startWatchRestartControlServer,
  sampleTargetHostPids,
  rollbackPreparedLiveBridge,
  stopLiveBridge,
  buildWin32DetachedBridgePowerShellScript,
  formatCliInstallTerminalHint,
  launchBridgeViaWin32Wmi,
  runWatchDaemon,
  resolveWatchLaunchFlags,
  inspectHostMainProcessIdentity,
  detectRunningConversationsWithoutCdp,
  checkSafeHostAutoRestartGate,
  runMacDockLauncher,
  resolveSavedProxyLaunchSpec,
  isHostRunningWithProxyArg,
  stopWatchDaemon,
  tryAutoRecoverBeforeLaunch,
  getWatchPidPath,
  getWatchMetaPath,
  writePrivateJsonAtomicSync,
  readWatchMetaInfo,
  readWatchLockInfo,
  readWatchPid,
  shouldTakeOverWatchLock,
  getRendererBuildId,
  getHostCoreBuildId,
  getWatchBundleBuildId,
  tryHotDispose
};

if (require.main === module) {
  main().catch(error => {
    console.error('执行失败:', error.message);
    process.exitCode = 1;
  });
}
