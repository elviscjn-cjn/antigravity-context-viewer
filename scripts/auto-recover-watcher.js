'use strict';
/**
 * Antigravity Context Viewer Windows 事件驱动自动自愈守护进程
 *
 * 适用场景：使用 `node cli.js install`（改盘模式）的 Windows 用户。
 * 职责：
 * 1. 监听 Antigravity resources 目录（宿主自动更新覆盖 app.asar 时立即触发）；
 * 2. 监听 Antigravity 运行态目录（每次启动客户端时触发一次带冷却防抖的轻量健康检查）；
 * 3. 先执行只读 `node cli.js recover --check-only --json`：
 *    - 健康状态直接静默返回；
 *    - 命中预检拦截（结构变化/冲突）时仅弹窗告警，绝不强行写盘；
 *    - 需要恢复时执行 `node cli.js recover --json`，成功或失败均弹出 Windows 气泡通知。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MAX_LOG_BYTES = 200 * 1024;
const DEBOUNCE_MS = 3500;
const STARTUP_CHECK_COOLDOWN_MS = 60 * 1000;

function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    asarPath: process.env.ANTIGRAVITY_ASAR_PATH || null,
    once: false,
    notify: true,
    testNotify: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') {
      opts.once = true;
    } else if (arg === '--no-notify') {
      opts.notify = false;
    } else if (arg === '--test-notify') {
      opts.testNotify = true;
    } else if (arg === '--path' && i + 1 < argv.length) {
      opts.asarPath = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--path=')) {
      opts.asarPath = arg.slice('--path='.length);
    }
  }
  return opts;
}

function resolveWatcherPaths(options = {}) {
  const repoDir = options.repoDir || path.resolve(__dirname, '..');
  const cliPath = options.cliPath || path.join(repoDir, 'cli.js');
  const homeDir = options.homeDir || os.homedir();
  const localAppData =
    options.localAppData ||
    process.env.LOCALAPPDATA ||
    path.join(homeDir, 'AppData', 'Local');

  let stateDir = options.stateDir || null;
  if (!stateDir) {
    try {
      const { getStateDir } = require(path.join(repoDir, 'asar-engine'));
      stateDir = getStateDir();
    } catch {
      stateDir = path.join(localAppData, 'AntigravityContextMeter');
    }
  }

  let resolvedAsarPath = options.asarPath ? path.resolve(String(options.asarPath)) : null;
  if (!resolvedAsarPath && !options.skipFindAsar) {
    try {
      const { findAsarPath } = require(path.join(repoDir, 'install'));
      resolvedAsarPath = findAsarPath(null);
    } catch {
      resolvedAsarPath = null;
    }
  }

  const resourcesDir =
    options.resourcesDir ||
    (resolvedAsarPath
      ? path.dirname(resolvedAsarPath)
      : path.join(localAppData, 'Programs', 'antigravity', 'resources'));
  const agyRuntimeDir = options.agyRuntimeDir || path.join(homeDir, '.gemini', 'antigravity');

  return {
    repoDir,
    cliPath,
    stateDir,
    logPath: path.join(stateDir, 'auto-recover.log'),
    pidPath: path.join(stateDir, 'auto-recover-watcher.pid'),
    asarPath: resolvedAsarPath,
    resourcesDir,
    agyRuntimeDir
  };
}

function appendLog(logPath, line, maxBytes = MAX_LOG_BYTES) {
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > maxBytes) {
      const buf = fs.readFileSync(logPath, 'utf8');
      fs.writeFileSync(logPath, buf.slice(-Math.floor(maxBytes / 2)), 'utf8');
    }
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // 忽略日志写入异常，避免影响守护进程运行
  }
}

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireSingleInstanceLock(pidPath, options = {}) {
  const currentPid = options.pid || process.pid;
  const checkAlive = options.isPidAlive || isPidAlive;
  fs.mkdirSync(path.dirname(pidPath), { recursive: true });
  if (fs.existsSync(pidPath)) {
    const oldPid = Number(String(fs.readFileSync(pidPath, 'utf8')).trim());
    if (oldPid && oldPid !== currentPid && checkAlive(oldPid)) {
      return { acquired: false, existingPid: oldPid };
    }
  }
  fs.writeFileSync(pidPath, String(currentPid), 'utf8');
  const cleanup = () => {
    try {
      if (fs.existsSync(pidPath) && Number(fs.readFileSync(pidPath, 'utf8').trim()) === currentPid) {
        fs.unlinkSync(pidPath);
      }
    } catch {
      // 忽略清理异常
    }
  };
  if (options.registerSignals !== false) {
    process.on('exit', cleanup);
    process.on('SIGINT', () => {
      cleanup();
      process.exit(0);
    });
    process.on('SIGTERM', () => {
      cleanup();
      process.exit(0);
    });
  }
  return { acquired: true, cleanup };
}

function buildNotificationScript(title, message, isError = false) {
  const safeTitle = String(title ?? '').replace(/'/g, "''");
  const safeMsg = String(message ?? '').replace(/'/g, "''");
  const iconType = isError ? 'Warning' : 'Info';
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$n = New-Object System.Windows.Forms.NotifyIcon',
    '$n.Icon = [System.Drawing.SystemIcons]::Information',
    `$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::${iconType}`,
    `$n.BalloonTipTitle = '${safeTitle}'`,
    `$n.BalloonTipText = '${safeMsg}'`,
    '$n.Visible = $true',
    '$n.ShowBalloonTip(10000)',
    'Start-Sleep -Milliseconds 10500',
    '$n.Dispose()'
  ].join('; ');
}

function showWindowsNotification(title, message, isError = false, options = {}) {
  if (options.platform && options.platform !== 'win32') return false;
  if (!options.platform && process.platform !== 'win32') return false;
  const run = options.spawnSync || spawnSync;
  try {
    const psScript = buildNotificationScript(title, message, isError);
    run('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      windowsHide: true,
      timeout: 20000
    });
    return true;
  } catch (e) {
    if (options.logPath) {
      appendLog(options.logPath, `WARN notification failed: ${e.message}`);
    }
    return false;
  }
}

function parseJsonFromOutput(rawOut) {
  const text = String(rawOut || '');
  const idx = text.indexOf('{');
  const endIdx = text.lastIndexOf('}');
  if (idx < 0 || endIdx <= idx) return null;
  try {
    return JSON.parse(text.slice(idx, endIdx + 1));
  } catch {
    return null;
  }
}

function buildRecoverCliArgs(cliPath, extraArgs, asarPath) {
  const args = [cliPath, 'recover', ...extraArgs];
  if (asarPath) {
    args.push('--path', asarPath);
  }
  return args;
}

function runCheckAndRecover(triggerReason, ctx = {}) {
  const paths = ctx.paths || resolveWatcherPaths(ctx);
  const run = ctx.spawnSync || spawnSync;
  const notifyFn =
    ctx.notify === false
      ? () => false
      : ctx.notifyFn ||
        ((title, message, isError) =>
          showWindowsNotification(title, message, isError, { logPath: paths.logPath }));
  const log = (line) => appendLog(paths.logPath, line);

  if (!fs.existsSync(paths.cliPath)) {
    log(`ERROR cli.js not found: ${paths.cliPath}`);
    return { action: 'missing_cli' };
  }

  try {
    // 1. 先执行轻量只读检查，健康状态直接静默退出
    const chkArgs = buildRecoverCliArgs(
      paths.cliPath,
      ['--check-only', '--json'],
      ctx.explicitAsarPath || null
    );
    const chk = run(process.execPath, chkArgs, {
      cwd: paths.repoDir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000
    });
    const chkParsed = parseJsonFromOutput((chk.stdout || '').trim());
    const state = chkParsed?.state || chkParsed?.inspected?.state || 'unknown';
    const needsRecovery = Boolean(chkParsed?.needsRecovery ?? chkParsed?.inspected?.needsRecovery);
    const hostVer = chkParsed?.hostVersion || chkParsed?.inspected?.hostVersion || 'unknown';
    const blocked = Boolean(chkParsed?.preflight?.blocked ?? chkParsed?.inspected?.preflight?.blocked);

    if (!needsRecovery && state === 'healthy') {
      if (triggerReason === 'boot' || triggerReason === 'once') {
        log(`trigger=${triggerReason} state=healthy host=v${hostVer} action=noop`);
      }
      return { action: 'noop', state, hostVersion: hostVer };
    }

    if (blocked) {
      const guidance =
        chkParsed?.preflight?.guidance ||
        chkParsed?.preflight?.reason ||
        '检测到重大结构变更或冲突，已拦截';
      log(`trigger=${triggerReason} state=${state} host=v${hostVer} action=blocked reason=${guidance}`);
      notifyFn(
        'Antigravity 插件自愈已拦截',
        `检测到宿主 v${hostVer} 存在结构变更或冲突，未执行写盘，请手动运行 node cli.js check 排查。`,
        true
      );
      return { action: 'blocked', state, hostVersion: hostVer, reason: guidance };
    }

    if (!needsRecovery && state === 'not_installed') {
      log(`trigger=${triggerReason} state=${state} host=v${hostVer} action=skip_not_installed`);
      return { action: 'skip_not_installed', state, hostVersion: hostVer };
    }

    // 2. 需要恢复且预检通过，执行无损 recover
    log(`trigger=${triggerReason} state=${state} host=v${hostVer} starting recover...`);
    const recArgs = buildRecoverCliArgs(paths.cliPath, ['--json'], ctx.explicitAsarPath || null);
    const rec = run(process.execPath, recArgs, {
      cwd: paths.repoDir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 180000
    });
    const recParsed = parseJsonFromOutput((rec.stdout || '').trim());
    const action = recParsed?.action || 'unknown';
    const recHostVer = recParsed?.hostVersion || hostVer;

    if (rec.status === 0 && (action === 'recovered' || recParsed?.changed)) {
      log(`trigger=${triggerReason} code=0 action=${action} host=v${recHostVer} changed=true`);
      notifyFn(
        'Antigravity 插件已自动恢复',
        `检测到更新至 v${recHostVer}，已自动恢复上下文查看器与已启用模块。请完全退出并重启 Antigravity 生效。`,
        false
      );
      return { action: 'recovered', hostVersion: recHostVer, changed: true };
    }

    if (rec.status === 0 && action === 'noop') {
      log(`trigger=${triggerReason} code=0 action=noop host=v${recHostVer} changed=false`);
      return { action: 'noop', hostVersion: recHostVer, changed: false };
    }

    const errMsg = recParsed?.error || (rec.stderr || rec.stdout || '').trim().slice(0, 180);
    log(
      `trigger=${triggerReason} code=${rec.status} action=${action} host=v${recHostVer} error=${errMsg}`
    );
    notifyFn(
      'Antigravity 插件自动恢复失败',
      `宿主 v${recHostVer} 自动恢复失败（${action}），已跳过写盘，详情请查看 auto-recover.log。`,
      true
    );
    return { action: 'failed', hostVersion: recHostVer, error: errMsg };
  } catch (e) {
    log(`ERROR runCheckAndRecover(${triggerReason}): ${e.message}`);
    return { action: 'error', error: e.message };
  }
}

function startWatcher(cliOpts = parseCliArgs()) {
  const paths = resolveWatcherPaths({ asarPath: cliOpts.asarPath });

  if (cliOpts.testNotify) {
    showWindowsNotification(
      'Antigravity 插件自动监听已启用',
      '后续每次 Antigravity 更新或启动时将自动检测插件状态，未生效时自动恢复并提醒重启。',
      false,
      { logPath: paths.logPath }
    );
    return { mode: 'test-notify' };
  }

  if (cliOpts.once) {
    return runCheckAndRecover('once', {
      paths,
      explicitAsarPath: cliOpts.asarPath,
      notify: cliOpts.notify
    });
  }

  const lock = acquireSingleInstanceLock(paths.pidPath);
  if (!lock.acquired) {
    return { mode: 'already_running', existingPid: lock.existingPid };
  }

  let isChecking = false;
  let debounceTimer = null;
  let lastStartupCheckAt = 0;

  const triggerRecover = (reason) => {
    if (isChecking) return;
    isChecking = true;
    try {
      runCheckAndRecover(reason, {
        paths,
        explicitAsarPath: cliOpts.asarPath,
        notify: cliOpts.notify
      });
    } finally {
      isChecking = false;
    }
  };

  const scheduleCheck = (reason, isStartupEvent = false) => {
    if (isStartupEvent) {
      const now = Date.now();
      if (now - lastStartupCheckAt < STARTUP_CHECK_COOLDOWN_MS) return;
      lastStartupCheckAt = now;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      triggerRecover(reason);
    }, DEBOUNCE_MS);
  };

  appendLog(paths.logPath, `watcher started (pid=${process.pid}, resources=${paths.resourcesDir})`);
  triggerRecover('boot');

  // 监听 1：Antigravity resources 目录中的 app.asar 变动（软件更新覆盖瞬间触发）
  if (fs.existsSync(paths.resourcesDir)) {
    try {
      fs.watch(paths.resourcesDir, { persistent: true }, (_eventType, filename) => {
        if (!filename || String(filename).toLowerCase().includes('app.asar')) {
          scheduleCheck('asar_changed', false);
        }
      });
    } catch (e) {
      appendLog(paths.logPath, `WARN watch resourcesDir failed: ${e.message}`);
    }
  } else {
    appendLog(paths.logPath, `WARN resourcesDir not found: ${paths.resourcesDir}`);
  }

  // 监听 2：Antigravity 运行态目录变动（每次启动软件后触发一次轻量检查，60s 冷却防抖）
  if (fs.existsSync(paths.agyRuntimeDir)) {
    try {
      fs.watch(paths.agyRuntimeDir, { persistent: true }, (_eventType, filename) => {
        const name = String(filename || '').toLowerCase();
        if (name === 'antigravity_state.pbtxt' || name === 'daemon') {
          scheduleCheck('app_activity', true);
        }
      });
    } catch (e) {
      appendLog(paths.logPath, `WARN watch agyRuntimeDir failed: ${e.message}`);
    }
  }

  return { mode: 'watching', pid: process.pid, paths };
}

if (require.main === module) {
  startWatcher();
}

module.exports = {
  MAX_LOG_BYTES,
  DEBOUNCE_MS,
  STARTUP_CHECK_COOLDOWN_MS,
  parseCliArgs,
  resolveWatcherPaths,
  appendLog,
  isPidAlive,
  acquireSingleInstanceLock,
  buildNotificationScript,
  showWindowsNotification,
  parseJsonFromOutput,
  buildRecoverCliArgs,
  runCheckAndRecover,
  startWatcher
};
