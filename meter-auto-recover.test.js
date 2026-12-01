'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  parseCliArgs,
  parseJsonFromOutput,
  appendLog,
  acquireSingleInstanceLock,
  buildNotificationScript,
  runCheckAndRecover
} = require('./scripts/auto-recover-watcher');

const {
  TASK_NAME,
  buildTaskCommand,
  parseTaskStatusOutput,
  getAutoRecoverTaskStatus,
  enableAutoRecoverTask,
  disableAutoRecoverTask,
  parseTaskCliArgs
} = require('./scripts/auto-recover-task');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('auto-recover 1: CLI 参数解析与 JSON 输出提取', () => {
  const parsed = parseCliArgs(['--once', '--no-notify', '--path', 'C:\\Custom\\app.asar']);
  assert.equal(parsed.once, true);
  assert.equal(parsed.notify, false);
  assert.equal(parsed.asarPath, 'C:\\Custom\\app.asar');

  const eqParsed = parseCliArgs(['--test-notify', '--path=D:\\Apps\\app.asar']);
  assert.equal(eqParsed.testNotify, true);
  assert.equal(eqParsed.asarPath, 'D:\\Apps\\app.asar');

  assert.deepEqual(
    parseJsonFromOutput('some prefix log\n{"state":"healthy","needsRecovery":false}\ntrailing'),
    { state: 'healthy', needsRecovery: false }
  );
  assert.equal(parseJsonFromOutput('no json here'), null);
});

test('auto-recover 2: 单实例 PID 锁防重与过期 PID 接管', () => {
  const dir = makeTempDir('acv-lock-');
  const pidPath = path.join(dir, 'auto-recover-watcher.pid');
  try {
    // 存活中的旧实例应阻止二次启动
    fs.writeFileSync(pidPath, '4242', 'utf8');
    const blocked = acquireSingleInstanceLock(pidPath, {
      pid: 9999,
      isPidAlive: (p) => p === 4242,
      registerSignals: false
    });
    assert.equal(blocked.acquired, false);
    assert.equal(blocked.existingPid, 4242);

    // 已退出的旧 PID 应允许接管并写入新 PID
    const acquired = acquireSingleInstanceLock(pidPath, {
      pid: 9999,
      isPidAlive: () => false,
      registerSignals: false
    });
    assert.equal(acquired.acquired, true);
    assert.equal(fs.readFileSync(pidPath, 'utf8'), '9999');

    acquired.cleanup();
    assert.equal(fs.existsSync(pidPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auto-recover 3: 日志超过阈值自动截断滚动', () => {
  const dir = makeTempDir('acv-log-');
  const logPath = path.join(dir, 'auto-recover.log');
  try {
    fs.writeFileSync(logPath, 'A'.repeat(300), 'utf8');
    appendLog(logPath, 'fresh-entry', 200);
    const content = fs.readFileSync(logPath, 'utf8');
    assert.ok(content.includes('fresh-entry'));
    assert.ok(content.length < 200);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auto-recover 4: 通知脚本正确转义单引号并区分 Info/Warning', () => {
  const infoScript = buildNotificationScript("It's OK", "Host 'v2.35'", false);
  assert.ok(infoScript.includes('ToolTipIcon]::Info'));
  assert.ok(infoScript.includes("It''s OK"));
  assert.ok(infoScript.includes("Host ''v2.35''"));

  const warnScript = buildNotificationScript('Alert', 'Blocked', true);
  assert.ok(warnScript.includes('ToolTipIcon]::Warning'));
});

test('auto-recover 5: 状态机覆盖 healthy / blocked / recovered / failed 四种路径', () => {
  const dir = makeTempDir('acv-state-');
  const fakeCli = path.join(dir, 'cli.js');
  fs.writeFileSync(fakeCli, '// stub', 'utf8');
  const paths = {
    repoDir: dir,
    cliPath: fakeCli,
    stateDir: dir,
    logPath: path.join(dir, 'auto-recover.log'),
    pidPath: path.join(dir, 'auto-recover-watcher.pid')
  };

  try {
    // 5.1 healthy -> 静默返回，不执行 recover，不弹窗
    {
      const calls = [];
      const notifications = [];
      const res = runCheckAndRecover('boot', {
        paths,
        spawnSync: (_cmd, args) => {
          calls.push(args);
          return {
            status: 0,
            stdout: JSON.stringify({ state: 'healthy', needsRecovery: false, hostVersion: '2.35.0' })
          };
        },
        notifyFn: (...n) => notifications.push(n)
      });
      assert.equal(res.action, 'noop');
      assert.equal(calls.length, 1);
      assert.equal(notifications.length, 0);
    }

    // 5.2 preflight blocked -> 仅告警不写盘
    {
      const calls = [];
      const notifications = [];
      const res = runCheckAndRecover('asar_changed', {
        paths,
        spawnSync: (_cmd, args) => {
          calls.push(args);
          return {
            status: 0,
            stdout: JSON.stringify({
              state: 'overwritten_by_host_update',
              needsRecovery: true,
              hostVersion: '2.99.0',
              preflight: { blocked: true, reason: 'structure_changed' }
            })
          };
        },
        notifyFn: (...n) => notifications.push(n)
      });
      assert.equal(res.action, 'blocked');
      assert.equal(calls.length, 1);
      assert.equal(notifications.length, 1);
      assert.equal(notifications[0][2], true);
    }

    // 5.3 需要恢复 -> 调用 recover --json --path ... 并弹成功通知
    {
      const calls = [];
      const notifications = [];
      const res = runCheckAndRecover('asar_changed', {
        paths,
        explicitAsarPath: 'D:\\Custom\\resources\\app.asar',
        spawnSync: (_cmd, args) => {
          calls.push(args);
          if (args.includes('--check-only')) {
            return {
              status: 0,
              stdout: JSON.stringify({
                state: 'overwritten_by_host_update',
                needsRecovery: true,
                hostVersion: '2.36.0',
                preflight: { blocked: false }
              })
            };
          }
          return {
            status: 0,
            stdout: JSON.stringify({ action: 'recovered', hostVersion: '2.36.0', changed: true })
          };
        },
        notifyFn: (...n) => notifications.push(n)
      });
      assert.equal(res.action, 'recovered');
      assert.equal(calls.length, 2);
      assert.ok(calls[0].includes('--path'));
      assert.ok(calls[1].includes('D:\\Custom\\resources\\app.asar'));
      assert.equal(notifications.length, 1);
      assert.equal(notifications[0][2], false);
    }

    // 5.4 recover 失败 -> 弹告警通知
    {
      const notifications = [];
      const res = runCheckAndRecover('asar_changed', {
        paths,
        spawnSync: (_cmd, args) => {
          if (args.includes('--check-only')) {
            return {
              status: 0,
              stdout: JSON.stringify({
                state: 'overwritten_by_host_update',
                needsRecovery: true,
                hostVersion: '2.36.0',
                preflight: { blocked: false }
              })
            };
          }
          return { status: 1, stdout: '', stderr: 'EBUSY: resource busy or locked' };
        },
        notifyFn: (...n) => notifications.push(n)
      });
      assert.equal(res.action, 'failed');
      assert.equal(notifications.length, 1);
      assert.equal(notifications[0][2], true);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auto-recover 6: 计划任务命令构造、状态解析与非 Windows 保护', () => {
  const cmd = buildTaskCommand({
    launcherPath: 'C:\\My Tools\\scripts\\auto-recover-launcher.vbs',
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    asarPath: 'D:\\Antigravity App\\resources\\app.asar',
    notify: false
  });
  assert.ok(cmd.startsWith('wscript.exe //B //Nologo "C:\\My Tools\\scripts\\auto-recover-launcher.vbs"'));
  assert.ok(cmd.includes('--node "C:\\Program Files\\nodejs\\node.exe"'));
  assert.ok(cmd.includes('--path "D:\\Antigravity App\\resources\\app.asar"'));
  assert.ok(cmd.endsWith('--no-notify'));

  const enStatus = parseTaskStatusOutput(
    'TaskName: \\AntigravityContextViewerAutoRecover\nStatus: Ready\nTask To Run: wscript.exe //B //Nologo "C:\\a.vbs"'
  );
  assert.equal(enStatus.registered, true);
  assert.equal(enStatus.status, 'Ready');
  assert.ok(enStatus.taskToRun.includes('wscript.exe'));

  const zhStatus = parseTaskStatusOutput(
    '任务名: \\AntigravityContextViewerAutoRecover\n状态: 就绪\n要运行的任务: wscript.exe //B //Nologo "C:\\a.vbs"'
  );
  assert.equal(zhStatus.registered, true);
  assert.equal(zhStatus.status, '就绪');

  const mac = getAutoRecoverTaskStatus({ platform: 'darwin', skipFindAsar: true });
  assert.equal(mac.supported, false);
  assert.equal(mac.enabled, false);
});

test('auto-recover 7: 计划任务 enable / status / disable 全流程（stub）', () => {
  const dir = makeTempDir('acv-task-');
  const paths = {
    repoDir: dir,
    cliPath: path.join(dir, 'cli.js'),
    stateDir: dir,
    logPath: path.join(dir, 'auto-recover.log'),
    pidPath: path.join(dir, 'auto-recover-watcher.pid')
  };

  try {
    let registeredCmd = null;
    const spawned = [];
    const killed = [];
    const exec = (_file, args) => {
      if (args[0] === '/create') {
        const trIdx = args.indexOf('/tr');
        registeredCmd = args[trIdx + 1];
        return 'SUCCESS';
      }
      if (args[0] === '/query') {
        if (!registeredCmd) throw new Error('not found');
        return `Status: Ready\nTask To Run: ${registeredCmd}`;
      }
      if (args[0] === '/delete') {
        registeredCmd = null;
        return 'SUCCESS';
      }
      return '';
    };

    const en = enableAutoRecoverTask({
      platform: 'win32',
      paths,
      exec,
      nodePath: 'C:\\Program Files\\nodejs\\node.exe',
      launcherPath: 'C:\\repo\\scripts\\auto-recover-launcher.vbs',
      spawn: (bin, args) => {
        spawned.push([bin, ...args]);
        return { unref() {} };
      }
    });
    assert.equal(en.ok, true);
    assert.equal(en.enabled, true);
    assert.equal(en.taskName, TASK_NAME);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0][0], 'wscript.exe');

    // 模拟 watcher 正在运行
    fs.writeFileSync(paths.pidPath, '7788', 'utf8');
    const st = getAutoRecoverTaskStatus({
      platform: 'win32',
      paths,
      exec,
      isPidAlive: (p) => p === 7788
    });
    assert.equal(st.running, true);
    assert.equal(st.pid, 7788);

    const dis = disableAutoRecoverTask({
      platform: 'win32',
      paths,
      exec,
      isPidAlive: (p) => p === 7788,
      killPid: (p) => killed.push(p)
    });
    assert.equal(dis.ok, true);
    assert.equal(dis.action, 'disabled');
    assert.equal(dis.enabled, false);
    assert.deepEqual(killed, [7788]);

    const cliOpts = parseTaskCliArgs(['enable', '--path=D:\\app.asar', '--no-start', '--json']);
    assert.equal(cliOpts.cmd, 'enable');
    assert.equal(cliOpts.asarPath, 'D:\\app.asar');
    assert.equal(cliOpts.startNow, false);
    assert.equal(cliOpts.json, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
