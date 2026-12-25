'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const autoguard = require('../lib/meter-autoguard');
const rehydrate = require('../lib/meter-rehydrate');
const launcherConfig = require('../lib/launcher-config');
const autostart = require('../lib/autostart');

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  });
  return dir;
}

test('R23-05: changeAutoGuard 接入 hooks.json 同目录跨进程锁并防止与 Rehydrate/Anti-Silence 并发互相覆盖', async (t) => {
  const root = makeTmpDir(t, 'rsi-w23-r2305-lock-');
  const stateDir = path.join(root, 'state');
  const configDir = path.join(root, 'gemini-config');
  fs.mkdirSync(configDir, { recursive: true });
  const hooksJsonPath = path.join(configDir, 'hooks.json');
  const lockPath = path.join(configDir, '.hooks.json.lock');

  fs.writeFileSync(hooksJsonPath, JSON.stringify({
    'existing-custom-hook': { enabled: true }
  }, null, 2) + '\n', 'utf8');

  const nodeProbe = () => ({ ok: true, command: 'node', version: process.version });
  const pyProbe = () => ({ ok: true, command: 'python3', executable: '/usr/bin/python3', version: '3.12' });
  const nativeProbe = () => ({ ok: false, reason: 'not_installed' });

  const [agRes, rhRes, nudgeRes] = await Promise.all([
    autoguard.applyAutoGuardAsync({
      stateDir,
      configDir,
      mode: 'strict_auto',
      _nodeProbe: nodeProbe
    }),
    rehydrate.applyRehydrateAsync({
      stateDir,
      configDir,
      _pythonProbe: pyProbe,
      _nativeProbe: nativeProbe
    }),
    rehydrate.applyAntiSilenceNudgeAsync({
      stateDir,
      configDir,
      _pythonProbe: pyProbe,
      _nativeProbe: nativeProbe
    })
  ]);

  assert.equal(agRes.ok, true);
  assert.equal(rhRes.ok, true);
  assert.equal(nudgeRes.ok, true);

  const mergedHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  assert.equal(mergedHooks['existing-custom-hook']?.enabled, true);
  assert.equal(mergedHooks[autoguard.HOOK_NAME]?.enabled, true);
  assert.equal(mergedHooks[rehydrate.HOOK_NAME]?.enabled, true);
  assert.equal(mergedHooks[rehydrate.NUDGE_HOOK_NAME]?.enabled, true);
  assert.equal(fs.existsSync(lockPath), false);

  fs.writeFileSync(lockPath, JSON.stringify({
    pid: process.pid,
    nonce: 'external-holder-nonce',
    createdAt: Date.now()
  }) + '\n', 'utf8');

  const busyRes = autoguard.disableAutoGuard({
    stateDir,
    configDir,
    _nodeProbe: nodeProbe,
    _hooksLockTimeoutMs: 40,
    _hooksLockPollMs: 10
  });
  assert.equal(busyRes.ok, false);
  assert.equal(busyRes.reason, 'busy');
  assert.equal(busyRes.errorKey, 'rehydrate.err.hooksLockBusy');

  setTimeout(() => {
    const cur = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    cur['concurrent-writer-hook'] = { enabled: true, marker: 'written-under-lock' };
    fs.writeFileSync(hooksJsonPath, JSON.stringify(cur, null, 2) + '\n', 'utf8');
    try { fs.unlinkSync(lockPath); } catch {}
  }, 60);

  const waitedDisable = await autoguard.disableAutoGuardAsync({
    stateDir,
    configDir,
    _nodeProbe: nodeProbe,
    _hooksLockTimeoutMs: 2000,
    _hooksLockPollMs: 10
  });
  assert.equal(waitedDisable.ok, true);
  assert.equal(waitedDisable.status.status, 'disabled');

  const finalHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  assert.equal(finalHooks['concurrent-writer-hook']?.marker, 'written-under-lock');
  assert.equal(finalHooks[autoguard.HOOK_NAME]?.enabled, false);
  assert.equal(finalHooks[rehydrate.HOOK_NAME]?.enabled, true);
  assert.equal(finalHooks[rehydrate.NUDGE_HOOK_NAME]?.enabled, true);
});

test('R23-05: resolveNodeForHook 与 resolveNodeForHookAsync 启用短 TTL 负缓存，自定义路径或过期时重探', async (t) => {
  autoguard.clearAutoGuardCachesForTest();
  t.after(() => autoguard.clearAutoGuardCachesForTest());

  assert.equal(autoguard.NODE_PROBE_NEGATIVE_CACHE_TTL_MS, 15000);

  let now = 1_000_000;
  let syncSpawns = 0;
  const syncFailing = () => {
    syncSpawns += 1;
    throw new Error('ENOENT');
  };
  const baseSyncOpts = {
    platform: 'win32',
    envNode: '',
    envPath: 'C:\\empty-path-for-neg-cache-test',
    _candidates: ['node'],
    _now: () => now,
    _execFileSync: syncFailing
  };

  const f1 = autoguard.resolveNodeForHook(baseSyncOpts);
  assert.deepEqual(f1, { ok: false, command: null, version: null });
  assert.equal(syncSpawns, 1);

  now += 5000;
  const f2 = autoguard.resolveNodeForHook(baseSyncOpts);
  assert.deepEqual(f2, { ok: false, command: null, version: null });
  assert.equal(syncSpawns, 1);

  const customHit = autoguard.resolveNodeForHook({
    ...baseSyncOpts,
    nodePath: 'D:\\custom\\node.exe',
    _candidates: ['D:\\custom\\node.exe'],
    _execFileSync: (cmd) => {
      syncSpawns += 1;
      return cmd === 'D:\\custom\\node.exe' ? 'v22.12.0\n' : '';
    }
  });
  assert.equal(customHit.ok, true);
  assert.equal(customHit.command, 'D:\\custom\\node.exe');
  assert.equal(syncSpawns, 2);

  now += 15000;
  const afterExpiry = autoguard.resolveNodeForHook({
    ...baseSyncOpts,
    _execFileSync: () => {
      syncSpawns += 1;
      return 'v22.14.0\n';
    }
  });
  assert.equal(afterExpiry.ok, true);
  assert.equal(afterExpiry.version, 'v22.14.0');
  assert.equal(syncSpawns, 3);

  autoguard.clearAutoGuardCachesForTest();
  let asyncSpawns = 0;
  const baseAsyncOpts = {
    platform: 'win32',
    envNode: '',
    envPath: 'C:\\empty-path-async-neg-test',
    _candidates: ['node'],
    _now: () => now,
    _execFile: (_cmd, _args, _opts, cb) => {
      asyncSpawns += 1;
      cb(new Error('ENOENT'), '');
    }
  };

  const a1 = await autoguard.resolveNodeForHookAsync(baseAsyncOpts);
  assert.equal(a1.ok, false);
  assert.equal(asyncSpawns, 1);

  now += 8000;
  const a2 = await autoguard.resolveNodeForHookAsync(baseAsyncOpts);
  assert.equal(a2.ok, false);
  assert.equal(asyncSpawns, 1);

  now += 15000;
  const a3 = await autoguard.resolveNodeForHookAsync({
    ...baseAsyncOpts,
    _execFile: (_cmd, _args, _opts, cb) => {
      asyncSpawns += 1;
      cb(null, 'v22.15.0\n');
    }
  });
  assert.equal(a3.ok, true);
  assert.equal(a3.version, 'v22.15.0');
  assert.equal(asyncSpawns, 2);
});

test('R23-05: escapeCmdSetVal 将 % 转义为 %% 并确保双引号与元字符安全', () => {
  assert.equal(autoguard.escapeCmdSetVal('C:\\a%TEMP%b&c"d(e)^f|g<h>i'), 'C:\\a%%TEMP%%b^&c^"d^(e^)^^f^|g^<h^>i');

  const cmdWithPercentAndQuote = autoguard.buildAutoGuardHookCommand(
    'C:\\Tools\\100%Node"Dir\\node.exe',
    'C:\\Users\\Alice Bob\\.gemini\\config\\hooks\\auto_guard_hook.js',
    'win32'
  );
  assert.ok(cmdWithPercentAndQuote.startsWith('set PATH=C:\\Tools\\100%%Node^"Dir;%PATH%&&node.exe '));

  const fallbackCallCmd = autoguard.buildAutoGuardHookCommand(
    'C:\\Tools;Semi\\%PATH%\\node "x".exe',
    'C:\\Users\\Alice\\.gemini\\config\\hooks\\auto_guard_hook.js',
    'win32'
  );
  assert.ok(fallbackCallCmd.startsWith('call "C:\\Tools;Semi\\%%PATH%%\\node ""x"".exe" '));
});

test('R23-06: Windows 重启严禁 tasklist 同名盲杀，严格限定 ExecutablePath 且排除 ELECTRON_RUN_AS_NODE 子进程', (t) => {
  const tmp = makeTmpDir(t, 'rsi-w23-r2306-relaunch-');
  const calls = [];
  const targetExe = 'C:\\Users\\dev\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe';
  const res = launcherConfig.relaunchDesktopHost({
    platform: 'win32',
    stateDir: tmp,
    homeDir: tmp,
    execPath: targetExe,
    cdpEnabled: true,
    proxySpec: { enabled: false },
    _nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _existsSync: () => true,
    _spawn: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { unref() {} };
    }
  });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);

  const workerJsPath = path.join(tmp, 'launchers', 'relaunch-worker.js');
  const workerPsPath = path.join(tmp, 'launchers', 'relaunch-worker.ps1');
  const workerJsSrc = fs.readFileSync(workerJsPath, 'utf8');
  const workerPsSrc = fs.readFileSync(workerPsPath, 'utf8');

  assert.equal(workerJsSrc.includes('tasklist.exe'), false);
  assert.equal(workerJsSrc.includes('IMAGENAME eq'), false);
  assert.equal(workerJsSrc.includes('powershell.exe'), false);
  assert.ok(workerJsSrc.includes('Get-CimInstance Win32_Process'));
  assert.ok(workerJsSrc.includes('ExecutablePath'));
  assert.ok(workerJsSrc.includes('CommandLine'));
  assert.ok(workerJsSrc.includes('electron_run_as_node'));

  assert.ok(workerPsSrc.includes('Get-TargetHostProcs'));
  assert.ok(workerPsSrc.includes('ELECTRON_RUN_AS_NODE'));
  assert.ok(workerPsSrc.includes('Format-Win32Arg'));

  const syntaxCheck = spawnSync(process.execPath, ['--check', workerJsPath], { encoding: 'utf8', windowsHide: true });
  assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);

  const filtered = launcherConfig.filterWindowsTargetProcessEntries([
    {
      ProcessId: 1001,
      ExecutablePath: 'c:/Users/dev/AppData/Local/Programs/Antigravity/Antigravity.exe',
      CommandLine: '"C:\\Users\\dev\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --remote-debugging-port=58322'
    },
    {
      ProcessId: 1002,
      ExecutablePath: 'D:\\AntigravityContextViewer\\antigravity-test\\Antigravity.exe',
      CommandLine: '"D:\\AntigravityContextViewer\\antigravity-test\\Antigravity.exe"'
    },
    {
      ProcessId: 1003,
      ExecutablePath: targetExe,
      CommandLine: '"C:\\Users\\dev\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --type=utility ELECTRON_RUN_AS_NODE=1 cli.js watch'
    },
    {
      ProcessId: 1004,
      ExecutablePath: '',
      CommandLine: 'Antigravity.exe'
    },
    {
      ProcessId: 1005,
      ExecutablePath: 'E:\\SecondAccount\\Antigravity.exe',
      CommandLine: '"E:\\SecondAccount\\Antigravity.exe"'
    },
    {
      ProcessId: process.pid,
      ExecutablePath: targetExe,
      CommandLine: '"C:\\Users\\dev\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe"'
    }
  ], targetExe, process.pid);

  assert.deepEqual(filtered, [1001]);

  const macCalls = [];
  launcherConfig.relaunchDesktopHost({
    platform: 'darwin',
    stateDir: tmp,
    homeDir: tmp,
    execPath: '/Applications/Antigravity.app',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    _existsSync: () => true,
    _spawn: (cmd, args) => {
      macCalls.push({ cmd, args });
      return { unref() {} };
    }
  });
  assert.equal(macCalls.length, 1);
  assert.equal(macCalls[0].args[1].includes('\r\n'), false);
  assert.ok(macCalls[0].args[1].includes('\n'));
});

test('R23-06: Windows CommandLineToArgvW 参数转义与 PowerShell Format-Win32Arg 正确翻倍反斜杠', (t) => {
  assert.equal(launcherConfig.quoteWindowsCommandLineArg(''), '""');
  assert.equal(launcherConfig.quoteWindowsCommandLineArg('plain'), 'plain');
  assert.equal(launcherConfig.quoteWindowsCommandLineArg('C:\\Program Files\\App\\'), '"C:\\Program Files\\App\\\\"');
  assert.equal(launcherConfig.quoteWindowsCommandLineArg('a "quoted" b'), '"a \\"quoted\\" b"');
  assert.equal(launcherConfig.quoteWindowsCommandLineArg('x\\"y\\\\'), '"x\\\\\\"y\\\\\\\\"');

  if (process.platform === 'win32') {
    const tmp = makeTmpDir(t, 'rsi-w23-r2306-ps-arg-');
    launcherConfig.relaunchDesktopHost({
      platform: 'win32',
      stateDir: tmp,
      homeDir: tmp,
      execPath: 'D:\\Dummy\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _nodePath: '',
      _existsSync: () => true,
      _spawn: () => ({ unref() {} })
    });
    const workerPsSrc = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-worker.ps1'), 'utf8');
    const fnMatch = workerPsSrc.match(/function Format-Win32Arg[\s\S]*?\r?\n\}/);
    assert.ok(fnMatch, 'relaunch-worker.ps1 必须定义 Format-Win32Arg');

    const psExe = launcherConfig.resolveWindowsPowerShellExe(process.env);
    const verifyScript = [
      fnMatch[0],
      '$psi = New-Object System.Diagnostics.ProcessStartInfo',
      `$psi.FileName = '${process.execPath.replace(/'/g, "''")}'`,
      '$psi.UseShellExecute = $false',
      '$psi.RedirectStandardOutput = $true',
      '$psi.CreateNoWindow = $true',
      '$rawArgs = @("-e", "console.log(JSON.stringify(process.argv.slice(1)))", "C:\\Program Files\\My Dir\\", "say ""hello"" world", "a\\""b\\\\", "")',
      '$esc = @(); foreach ($x in $rawArgs) { $esc += (Format-Win32Arg $x) }',
      '$psi.Arguments = ($esc -join " ")',
      '$p = [System.Diagnostics.Process]::Start($psi)',
      '$out = $p.StandardOutput.ReadToEnd()',
      '$p.WaitForExit()',
      'Write-Output $out'
    ].join('\n');

    const r = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', verifyScript], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000
    });
    assert.equal(r.status, 0, r.stderr);
    const parsed = JSON.parse(String(r.stdout || '').trim());
    assert.deepEqual(parsed, [
      'C:\\Program Files\\My Dir\\',
      'say "hello" world',
      'a\\"b\\\\',
      ''
    ]);
  }
});

test('R23-07: buildWindowsRunCommand 透传 options，拒绝裸 Electron GUI 直写自启并支持 CommandLineToArgvW 转义', async (t) => {
  assert.equal(autostart.quoteWindowsArg(''), '""');
  assert.equal(autostart.quoteWindowsArg('C:\\tools\\cli.js'), 'C:\\tools\\cli.js');
  assert.equal(autostart.quoteWindowsArg('C:\\Program Files\\App\\'), '"C:\\Program Files\\App\\\\"');
  assert.equal(autostart.quoteWindowsArg('say "hi"'), '"say \\"hi\\""');
  assert.equal(autostart.quoteWindowsArg('dir\\"tail\\'), '"dir\\\\\\"tail\\\\"');

  const fakeStandaloneNode = 'C:\\Program Files\\nodejs\\node.exe';
  const fakeWinElectron = 'C:\\Users\\tester\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe';
  const cmdWithForwardedOpts = autostart.buildWindowsRunCommand({
    platform: 'win32',
    scriptPath: 'C:\\Program Files\\Viewer\\cli.js',
    port: 58322,
    _isElectron: true,
    _execPath: fakeWinElectron,
    env: { ProgramFiles: 'C:\\Program Files', PATH: '' },
    _existsSync: (p) => String(p).toLowerCase() === fakeStandaloneNode.toLowerCase(),
    _probeNodeVersion: () => 'v22.14.0\n'
  });
  assert.equal(
    cmdWithForwardedOpts,
    '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\Viewer\\cli.js" watch --port 58322'
  );

  const wrappedWinElectron = autostart.buildWindowsRunCommand({
    platform: 'win32',
    scriptPath: 'C:\\My Tools\\cli.js',
    customPath: 'D:\\Test Dir\\',
    _isElectron: true,
    _execPath: fakeWinElectron,
    env: { PATH: '' },
    _existsSync: () => false
  });
  assert.ok(wrappedWinElectron.startsWith('cmd.exe /d /s /c "set ELECTRON_RUN_AS_NODE=1&&'));
  assert.ok(wrappedWinElectron.includes(fakeWinElectron));
  assert.ok(wrappedWinElectron.includes('"D:\\Test Dir\\\\"'));

  assert.throws(() => autostart.buildWindowsRunCommand({
    platform: 'win32',
    scriptPath: 'C:\\tools\\cli.js',
    rejectElectron: true,
    _isElectron: true,
    _execPath: fakeWinElectron,
    env: { PATH: '' },
    _existsSync: () => false
  }), (err) => err && err.code === 'EAUTOSTART_ELECTRON_GUI_BLOCKED');

  const regCalls = [];
  const execStub = (file, args) => {
    regCalls.push([file, ...args]);
    if (file === 'reg' && args[0] === 'query') throw new Error('not found');
    return '';
  };
  const rejectedWin = await autostart.enableAutostart({
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    exec: execStub,
    scriptPath: 'C:\\tools\\cli.js',
    rejectElectron: true,
    _isElectron: true,
    _execPath: fakeWinElectron,
    env: { PATH: '' },
    _existsSync: () => false
  });
  assert.equal(rejectedWin.ok, false);
  assert.equal(rejectedWin.action, 'rejected');
  assert.equal(rejectedWin.code, 'EAUTOSTART_ELECTRON_GUI_BLOCKED');
  assert.equal(regCalls.some((c) => c[0] === 'reg' && c[1] === 'add'), false);

  const fakeMacElectron = '/Applications/Antigravity.app/Contents/MacOS/Antigravity';
  const macPlistWrapped = autostart.buildLaunchAgentPlist({
    platform: 'darwin',
    homeDir: '/tmp/home-electron-wrap',
    scriptPath: '/opt/viewer/cli.js',
    skipMacManagerFallback: true,
    _isElectron: true,
    _execPath: fakeMacElectron,
    env: { PATH: '' },
    _existsSync: () => false
  });
  assert.match(macPlistWrapped, /<key>ELECTRON_RUN_AS_NODE<\/key>\s*<string>1<\/string>/);

  assert.throws(() => autostart.buildLaunchAgentPlist({
    platform: 'darwin',
    homeDir: '/tmp/home-electron-reject',
    scriptPath: '/opt/viewer/cli.js',
    skipMacManagerFallback: true,
    rejectElectron: true,
    _isElectron: true,
    _execPath: fakeMacElectron,
    env: { PATH: '' },
    _existsSync: () => false
  }), (err) => err && err.code === 'EAUTOSTART_ELECTRON_GUI_BLOCKED');

  const macHome = makeTmpDir(t, 'rsi-w23-r2307-mac-reject-');
  const rejectedMac = await autostart.enableAutostart({
    platform: 'darwin',
    homeDir: macHome,
    exec: () => '',
    scriptPath: path.join(macHome, 'cli.js'),
    skipMacManagerFallback: true,
    rejectElectron: true,
    _isElectron: true,
    _execPath: fakeMacElectron,
    env: { PATH: '' },
    _existsSync: () => false
  });
  assert.equal(rejectedMac.ok, false);
  assert.equal(rejectedMac.action, 'rejected');
  assert.equal(rejectedMac.code, 'EAUTOSTART_ELECTRON_GUI_BLOCKED');
  assert.equal(fs.existsSync(autostart.resolveAutostartTarget({ platform: 'darwin', homeDir: macHome }).file), false);

  if (process.platform === 'win32') {
    const testCmd = `cmd.exe /d /s /c "set ELECTRON_RUN_AS_NODE=1&&${autostart.quoteWindowsArg(process.execPath)} -e ${autostart.quoteWindowsArg('console.log(JSON.stringify({env:process.env.ELECTRON_RUN_AS_NODE,args:process.argv.slice(1)}))')} ${autostart.quoteWindowsArg('C:\\Dir With Space\\')} ${autostart.quoteWindowsArg('say "ok"')}"`;
    const r = spawnSync('cmd.exe', ['/d', '/s', '/c', testCmd.slice('cmd.exe /d /s /c '.length)], {
      encoding: 'utf8',
      windowsHide: true,
      windowsVerbatimArguments: true,
      timeout: 6000
    });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(String(r.stdout || '').trim());
    assert.equal(out.env, '1');
    assert.deepEqual(out.args, ['C:\\Dir With Space\\', 'say "ok"']);
  }
});
