'use strict';
/**
 * Windows 计划任务一键管理工具 (AntigravityContextViewerAutoRecover)
 *
 * 用法：
 *   node scripts/auto-recover-task.js enable [--path "<path-to-app.asar>"] [--no-notify] [--no-start]
 *   node scripts/auto-recover-task.js disable
 *   node scripts/auto-recover-task.js status [--json]
 *
 * 说明：
 * - 面向使用 `node cli.js install`（改盘模式）的 Windows 用户；
 * - 注册当前用户登录时静默触发的 Windows 计划任务，通过 VBS 包装器无黑框运行 auto-recover-watcher.js；
 * - 所有路径均在运行时基于当前仓库与 Node 可执行文件动态生成，不含任何硬编码路径。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { resolveWatcherPaths, isPidAlive } = require('./auto-recover-watcher');

const TASK_NAME = 'AntigravityContextViewerAutoRecover';

function quoteWindowsArg(value) {
  const s = String(value ?? '');
  return /[\s"]/g.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

function buildTaskCommand(options = {}) {
  const launcherPath =
    options.launcherPath || path.join(__dirname, 'auto-recover-launcher.vbs');
  const nodePath = options.nodePath || process.execPath;
  const parts = [
    'wscript.exe',
    '//B',
    '//Nologo',
    quoteWindowsArg(launcherPath),
    '--node',
    quoteWindowsArg(nodePath)
  ];
  if (options.asarPath) {
    parts.push('--path', quoteWindowsArg(options.asarPath));
  }
  if (options.notify === false) {
    parts.push('--no-notify');
  }
  return parts.join(' ');
}

function defaultExec(file, args, opts = {}) {
  return execFileSync(file, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    ...opts
  });
}

function parseTaskStatusOutput(output) {
  const text = String(output || '');
  if (!text.trim()) return { registered: false, taskToRun: null, status: null };
  const taskToRunMatch = text.match(/^(?:Task To Run|要运行的任务)\s*:\s*(.+)$/m);
  const statusMatch = text.match(/^(?:Status|状态)\s*:\s*(.+)$/m);
  return {
    registered: true,
    taskToRun: taskToRunMatch ? taskToRunMatch[1].trim() : null,
    status: statusMatch ? statusMatch[1].trim() : null
  };
}

function readWatcherPid(pidPath) {
  try {
    if (!fs.existsSync(pidPath)) return null;
    const pid = Number(String(fs.readFileSync(pidPath, 'utf8')).trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function getAutoRecoverTaskStatus(options = {}) {
  const platform = options.platform || process.platform;
  const taskName = options.taskName || TASK_NAME;
  const paths = options.paths || resolveWatcherPaths(options);
  const checkAlive = options.isPidAlive || isPidAlive;

  if (platform !== 'win32') {
    return {
      supported: false,
      platform,
      taskName,
      enabled: false,
      running: false,
      pid: null,
      logPath: paths.logPath,
      reason: 'Windows 计划任务自动自愈仅支持 Windows 平台'
    };
  }

  const exec = options.exec || defaultExec;
  let parsed = { registered: false, taskToRun: null, status: null };
  try {
    const out = exec('schtasks.exe', ['/query', '/tn', taskName, '/v', '/fo', 'list']);
    parsed = parseTaskStatusOutput(out);
  } catch {
    parsed = { registered: false, taskToRun: null, status: null };
  }

  const pid = readWatcherPid(paths.pidPath);
  const running = Boolean(pid && checkAlive(pid));

  return {
    supported: true,
    platform,
    taskName,
    enabled: parsed.registered,
    taskStatus: parsed.status,
    command: parsed.taskToRun,
    running,
    pid: running ? pid : null,
    logPath: paths.logPath
  };
}

function enableAutoRecoverTask(options = {}) {
  const platform = options.platform || process.platform;
  const taskName = options.taskName || TASK_NAME;
  if (platform !== 'win32') {
    return {
      ok: false,
      action: 'unsupported',
      ...getAutoRecoverTaskStatus(options)
    };
  }

  const exec = options.exec || defaultExec;
  const command = buildTaskCommand(options);
  exec('schtasks.exe', [
    '/create',
    '/tn',
    taskName,
    '/tr',
    command,
    '/sc',
    'ONLOGON',
    '/f'
  ]);

  let startedNow = false;
  if (options.startNow !== false) {
    const launcherPath =
      options.launcherPath || path.join(__dirname, 'auto-recover-launcher.vbs');
    const nodePath = options.nodePath || process.execPath;
    const wscriptArgs = ['//B', '//Nologo', launcherPath, '--node', nodePath];
    if (options.asarPath) wscriptArgs.push('--path', options.asarPath);
    if (options.notify === false) wscriptArgs.push('--no-notify');
    const spawner = options.spawn || spawn;
    const child = spawner('wscript.exe', wscriptArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    if (child && typeof child.unref === 'function') child.unref();
    startedNow = true;
  }

  return {
    ok: true,
    action: 'enabled',
    startedNow,
    expectedCommand: command,
    ...getAutoRecoverTaskStatus(options)
  };
}

function disableAutoRecoverTask(options = {}) {
  const platform = options.platform || process.platform;
  const taskName = options.taskName || TASK_NAME;
  const paths = options.paths || resolveWatcherPaths(options);
  if (platform !== 'win32') {
    return {
      ok: false,
      action: 'unsupported',
      ...getAutoRecoverTaskStatus(options)
    };
  }

  const exec = options.exec || defaultExec;
  const before = getAutoRecoverTaskStatus(options);
  if (before.enabled) {
    exec('schtasks.exe', ['/delete', '/tn', taskName, '/f']);
  }

  let stoppedPid = null;
  if (options.stopRunning !== false) {
    const pid = readWatcherPid(paths.pidPath);
    const checkAlive = options.isPidAlive || isPidAlive;
    if (pid && checkAlive(pid)) {
      try {
        const killFn = options.killPid || ((targetPid) => process.kill(targetPid, 'SIGTERM'));
        killFn(pid);
        stoppedPid = pid;
      } catch {
        // 忽略已退出进程
      }
    }
  }

  return {
    ok: true,
    action: before.enabled ? 'disabled' : 'already_disabled',
    stoppedPid,
    ...getAutoRecoverTaskStatus(options)
  };
}

function parseTaskCliArgs(argv = process.argv.slice(2)) {
  const cmd = argv[0] || 'status';
  const opts = {
    cmd,
    asarPath: null,
    notify: true,
    startNow: true,
    json: false
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-notify') opts.notify = false;
    else if (arg === '--no-start') opts.startNow = false;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--path' && i + 1 < argv.length) {
      opts.asarPath = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--path=')) {
      opts.asarPath = arg.slice('--path='.length);
    }
  }
  return opts;
}

if (require.main === module) {
  const opts = parseTaskCliArgs();
  let result;
  if (opts.cmd === 'enable') {
    result = enableAutoRecoverTask(opts);
  } else if (opts.cmd === 'disable') {
    result = disableAutoRecoverTask(opts);
  } else if (opts.cmd === 'status') {
    result = getAutoRecoverTaskStatus(opts);
  } else {
    console.error(
      '用法: node scripts/auto-recover-task.js <enable|disable|status> [--path "<app.asar>"] [--no-notify] [--no-start] [--json]'
    );
    process.exit(1);
  }

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.supported) {
    console.log(`ℹ️ ${result.reason}`);
    process.exit(1);
  } else if (opts.cmd === 'enable') {
    console.log(`✅ 已注册 Windows 登录自启任务: ${result.taskName}`);
    console.log(`   命令: ${result.command || result.expectedCommand}`);
    console.log(`   日志: ${result.logPath}`);
  } else if (opts.cmd === 'disable') {
    console.log(
      result.action === 'disabled'
        ? `✅ 已移除 Windows 登录自启任务: ${result.taskName}`
        : `ℹ️ 计划任务 ${result.taskName} 未注册`
    );
    if (result.stoppedPid) {
      console.log(`   已停止后台监听进程 (PID ${result.stoppedPid})`);
    }
  } else {
    console.log(`任务名: ${result.taskName}`);
    console.log(`计划任务: ${result.enabled ? '已启用' : '未启用'}`);
    console.log(`后台监听: ${result.running ? `运行中 (PID ${result.pid})` : '未运行'}`);
    if (result.command) console.log(`启动命令: ${result.command}`);
    console.log(`日志文件: ${result.logPath}`);
  }
}

module.exports = {
  TASK_NAME,
  quoteWindowsArg,
  buildTaskCommand,
  parseTaskStatusOutput,
  getAutoRecoverTaskStatus,
  enableAutoRecoverTask,
  disableAutoRecoverTask,
  parseTaskCliArgs
};
