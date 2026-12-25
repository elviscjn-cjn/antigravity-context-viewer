'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const nativeInstaller = require('../lib/native-plugin-installer');
const hostGuard = require('../lib/host-guard');
const { computeAsarTargetKey } = require('../lib/asar-engine');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-w16-pro1-${prefix}-`));
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function runPowerShellScript(script, timeoutMs = 15000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return execFileSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle', 'Hidden',
    '-EncodedCommand', encoded
  ], { encoding: 'utf8', windowsHide: true, timeout: timeoutMs });
}

test('R16-01A: writeWin32FallbackRestoreScript 顶部先探测 app.asar 独占写锁并在释放前零临时文件空转', async (t) => {
  const tmp = makeTempDir('ps-lockprobe');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const targetAsar = path.join(tmp, 'app.asar');
  const backupAsar = path.join(tmp, 'app.asar.bak');
  const manifestPath = path.join(tmp, 'installation.json');
  const pendingPath = path.join(tmp, '.pending-asar-restore.json');
  const targetKey = computeAsarTargetKey(targetAsar);

  const backupPayload = Buffer.from('original-clean-asar-bytes-w16-pro1', 'utf8');
  const expectedSha = sha256Buffer(backupPayload);
  fs.writeFileSync(backupAsar, backupPayload);
  fs.writeFileSync(targetAsar, Buffer.from('patched-asar-bytes-w16-pro1', 'utf8'));
  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: targetAsar,
    uninstalled: false,
    restoring: true,
    targets: {
      [targetKey]: { installed: targetAsar, uninstalled: false, restoring: true }
    }
  }, null, 2), 'utf8');
  fs.writeFileSync(pendingPath, JSON.stringify({
    targetAsar,
    backupPath: backupAsar,
    expectedSha256: expectedSha,
    manifestPath,
    targetKey,
    scheduledAtMs: Date.now()
  }, null, 2), 'utf8');

  const psPath = nativeInstaller.writeWin32FallbackRestoreScript(tmp, pendingPath);
  const psBody = fs.readFileSync(psPath, 'utf8');

  const whileIdx = psBody.indexOf('while ([DateTime]::UtcNow -lt $deadline)');
  const openProbeIdx = psBody.indexOf('[System.IO.File]::Open($target, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)');
  const continueIdx = psBody.indexOf('continue', openProbeIdx);
  const hashIdx = psBody.indexOf('Get-FileHash -LiteralPath $backup -Algorithm SHA256');
  const copyIdx = psBody.indexOf('Copy-Item -LiteralPath $backup -Destination $tmp -Force');

  assert.ok(whileIdx >= 0);
  assert.ok(openProbeIdx > whileIdx);
  assert.ok(continueIdx > openProbeIdx);
  assert.ok(hashIdx > continueIdx);
  assert.ok(copyIdx > hashIdx);
  assert.ok(psBody.includes('$probeStream.Dispose()'));

  if (process.platform !== 'win32') return;

  const lockHolderScript = [
    `$p = ${JSON.stringify(targetAsar)}`,
    '$fs = [System.IO.File]::Open($p, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)',
    'Write-Output "LOCK_ACQUIRED"',
    '[Console]::Out.Flush()',
    'Start-Sleep -Milliseconds 1300',
    '$fs.Dispose()',
    'Write-Output "LOCK_RELEASED"'
  ].join('\n');
  const lockEncoded = Buffer.from(lockHolderScript, 'utf16le').toString('base64');

  const lockChild = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', lockEncoded
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('lock holder startup timeout')), 8000);
    lockChild.stdout.on('data', (chunk) => {
      out += chunk.toString('utf8');
      if (out.includes('LOCK_ACQUIRED')) {
        clearTimeout(timer);
        resolve();
      }
    });
    lockChild.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  // Windows PowerShell 5.1 cannot load the Utility module from a PowerShell 7 host.
  // Rebuild its default module path so the real worker can call Get-FileHash.
  const workerEnv = { ...process.env };
  for (const key of Object.keys(workerEnv)) {
    if (key.toLowerCase() === 'psmodulepath') delete workerEnv[key];
  }
  const workerChild = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', psPath
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: workerEnv });

  const lockClosed = new Promise((resolve) => lockChild.once('close', resolve));
  const workerClosed = new Promise((resolve) => workerChild.once('close', resolve));
  let workerStderr = '';
  workerChild.stderr.on('data', chunk => { workerStderr += chunk.toString(); });
  let sawTempWhileLocked = false;
  const pollStopAt = Date.now() + 800;
  while (Date.now() < pollStopAt) {
    const entries = fs.readdirSync(tmp);
    if (entries.some((name) => name.includes('.ag-restore-'))) {
      sawTempWhileLocked = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.equal(sawTempWhileLocked, false);

  const [lockExit, workerExit] = await Promise.all([lockClosed, workerClosed]);
  assert.equal(lockExit, 0);
  assert.equal(workerExit, 0, workerStderr);

  assert.equal(sha256Buffer(fs.readFileSync(targetAsar)), expectedSha);
  const manifestBytes = fs.readFileSync(manifestPath);
  assert.notEqual(manifestBytes[0], 0xef);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  assert.equal(manifest.uninstalled, true);
  assert.equal(manifest.restoring, false);
  assert.equal(manifest.targets[targetKey].uninstalled, true);
  assert.equal(fs.existsSync(pendingPath), false);
});

test('R16-01B: migrateOfficialConfigPluginEntry 支持 JSONC 注释与尾逗号并保留原始备份', (t) => {
  const tmp = makeTempDir('jsonc-migrate');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const configPath = path.join(tmp, 'config.json');
  const backupDir = path.join(tmp, 'backup');
  const rawJsonc = '\uFEFF{\n'
    + '  // 用户自定义注释\n'
    + '  "endpoint": "https://example.com/a//b/*not-comment*/",\n'
    + '  "note": "escaped \\"quote\\" and trailing, }", /* 行尾块注释 */\n'
    + '  "tags": [\n'
    + '    "alpha",\n'
    + '    "beta",\n'
    + '  ],\n'
    + '  /* 多行块注释\n'
    + '     保留旧插件禁用态 */\n'
    + '  "plugins": {\n'
    + '    "context-meter": {\n'
    + '      "enabled": false, // 明确禁用\n'
    + '    },\n'
    + '  },\n'
    + '}\n';
  fs.writeFileSync(configPath, rawJsonc, 'utf8');

  const res = nativeInstaller.migrateOfficialConfigPluginEntry(configPath, backupDir);
  assert.equal(res.migrated, true);
  assert.equal(res.preservedEnabled, false);
  assert.equal(res.originalRaw, rawJsonc);

  const migrated = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(migrated.endpoint, 'https://example.com/a//b/*not-comment*/');
  assert.equal(migrated.note, 'escaped "quote" and trailing, }');
  assert.deepEqual(migrated.tags, ['alpha', 'beta']);
  assert.equal(migrated.plugins['context-viewer'].enabled, false);
  assert.equal(Object.prototype.hasOwnProperty.call(migrated.plugins, 'context-meter'), false);
  assert.equal(fs.readFileSync(path.join(backupDir, 'config.json.bak'), 'utf8'), rawJsonc);

  const brokenPath = path.join(tmp, 'broken.json');
  fs.writeFileSync(brokenPath, '{"plugins": { /* unclosed comment', 'utf8');
  assert.throws(() => nativeInstaller.migrateOfficialConfigPluginEntry(brokenPath, backupDir));
});

test('R16-01C: markManifestRestoredAfterDeferred 通过 withFileLockSync 串行原子读写防止并发丢写', async (t) => {
  const tmp = makeTempDir('manifest-lock');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const manifestPath = path.join(tmp, 'installation.json');
  const targetAsar = path.join(tmp, 'app.asar');
  const targetKey = computeAsarTargetKey(targetAsar);
  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: targetAsar,
    uninstalled: false,
    restoring: true,
    targets: {
      [targetKey]: { installed: targetAsar, uninstalled: false, restoring: true }
    }
  }, null, 2), 'utf8');

  const lockCalls = [];
  nativeInstaller.markManifestRestoredAfterDeferred(manifestPath, targetAsar, targetKey, {
    withFileLockSync(lockedPath, fn) {
      lockCalls.push(lockedPath);
      return fn();
    }
  });
  assert.deepEqual(lockCalls, [manifestPath]);
  const updatedFirst = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(updatedFirst.uninstalled, true);
  assert.equal(updatedFirst.restoring, false);
  assert.equal(updatedFirst.targets[targetKey].uninstalled, true);

  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: targetAsar,
    uninstalled: false,
    restoring: true,
    targets: {
      [targetKey]: { installed: targetAsar, uninstalled: false, restoring: true }
    }
  }, null, 2), 'utf8');

  const storageModPath = path.resolve(__dirname, '..', 'lib', 'meter-storage.js');
  const holderScript = [
    `const fs = require('fs');`,
    `const { withFileLockSync } = require(${JSON.stringify(storageModPath)});`,
    `const p = ${JSON.stringify(manifestPath)};`,
    `withFileLockSync(p, () => {`,
    `  process.stdout.write('HELD\\n');`,
    `  const arr = new Int32Array(new SharedArrayBuffer(4));`,
    `  Atomics.wait(arr, 0, 0, 350);`,
    `  const cur = JSON.parse(fs.readFileSync(p, 'utf8'));`,
    `  cur.concurrentWriterTag = 'preserved-under-lock';`,
    `  fs.writeFileSync(p, JSON.stringify(cur, null, 2), 'utf8');`,
    `}, 5000);`
  ].join('\n');

  const holder = spawn(process.execPath, ['-e', holderScript], {
    env: { ...process.env, AG_METER_TEST_MODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });

  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('lock holder timeout')), 5000);
    holder.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.includes('HELD')) {
        clearTimeout(timer);
        resolve();
      }
    });
    holder.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const startedAt = Date.now();
  nativeInstaller.markManifestRestoredAfterDeferred(manifestPath, targetAsar, targetKey);
  const elapsedMs = Date.now() - startedAt;
  const exitCode = await new Promise((resolve) => holder.on('close', (code) => resolve(code)));
  assert.equal(exitCode, 0);
  assert.ok(elapsedMs >= 200);

  const finalManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(finalManifest.concurrentWriterTag, 'preserved-under-lock');
  assert.equal(finalManifest.uninstalled, true);
  assert.equal(finalManifest.restoring, false);
  assert.equal(finalManifest.targets[targetKey].uninstalled, true);
});

test('R16-02A: readOfficialPluginEnabledState 精准解析含 JSONC 注释与尾逗号的禁用态', (t) => {
  const tmp = makeTempDir('hostguard-jsonc');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const cfgPath = path.join(tmp, 'config.json');
  fs.writeFileSync(cfgPath, '\uFEFF{\n'
    + '  // 顶部注释\n'
    + '  "proxyUrl": "http://127.0.0.1:7890/*keep*/",\n'
    + '  "plugins": {\n'
    + '    /* 禁用上下文插件 */\n'
    + '    "context-viewer": {\n'
    + '      "enabled": false,\n'
    + '    },\n'
    + '  },\n'
    + '}\n', 'utf8');

  const state = hostGuard.readOfficialPluginEnabledState({ configPath: cfgPath, bypassCache: true });
  assert.equal(state.ok, true);
  assert.equal(state.exists, true);
  assert.equal(state.explicit, true);
  assert.equal(state.enabled, false);
  assert.equal(state.readError, undefined);

  const legacyCfgPath = path.join(tmp, 'legacy-config.json');
  fs.writeFileSync(legacyCfgPath, '{\n  "plugins": {\n    // 旧名称兼容\n    "context-meter": { "enabled": false, },\n  },\n}', 'utf8');
  const legacyState = hostGuard.readOfficialPluginEnabledState({ configPath: legacyCfgPath, bypassCache: true });
  assert.equal(legacyState.enabled, false);
  assert.equal(legacyState.explicit, true);
  assert.equal(legacyState.pluginName, 'context-meter');
  assert.equal(legacyState.readError, undefined);

  const invalidCfgPath = path.join(tmp, 'invalid-config.json');
  fs.writeFileSync(invalidCfgPath, '{ "plugins": { "context-viewer": { "enabled": } } }', 'utf8');
  const fallbackState = hostGuard.readOfficialPluginEnabledState({ configPath: invalidCfgPath, bypassCache: true });
  assert.equal(fallbackState.enabled, true);
  assert.equal(fallbackState.explicit, false);
  assert.ok(Boolean(fallbackState.readError));
});

test('R16-02B: quoteWin32Argv 与 spawnPersistentGuardDaemon 严格遵循 CommandLineToArgvW 反斜杠翻倍规范', (t) => {
  const tmp = makeTempDir('win32-argv');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  assert.equal(hostGuard.quoteWin32Argv(''), '""');
  assert.equal(hostGuard.quoteWin32Argv('D:\\dir\\'), '"D:\\dir\\\\"');
  assert.equal(hostGuard.quoteWin32Argv('D:\\dir\\\\'), '"D:\\dir\\\\\\\\"');
  assert.equal(hostGuard.quoteWin32Argv('C:\\Program Files\\My App\\'), '"C:\\Program Files\\My App\\\\"');
  assert.equal(hostGuard.quoteWin32Argv('a"b'), '"a\\"b"');
  assert.equal(hostGuard.quoteWin32Argv('a\\"b'), '"a\\\\\\"b"');
  assert.equal(hostGuard.quoteWin32Argv('a\\\\"b'), '"a\\\\\\\\\\"b"');

  const edgeArgs = [
    'C:\\Program Files\\nodejs\\node.exe',
    'C:\\Users\\demo user\\cli.js',
    '--state-dir',
    'D:\\state with space\\',
    '--path',
    'E:\\nested\\trailing\\\\',
    '--quote-test',
    'val"with\\slash\\"and\\\\"end\\'
  ];
  const fullCmdLine = edgeArgs.map(hostGuard.quoteWin32Argv).join(' ');

  if (process.platform === 'win32') {
    const psVerify = [
      '$sig = @"',
      '[DllImport("shell32.dll", SetLastError = true)]',
      'public static extern IntPtr CommandLineToArgvW([MarshalAs(UnmanagedType.LPWStr)] string lpCmdLine, out int pNumArgs);',
      '[DllImport("kernel32.dll")]',
      'public static extern IntPtr LocalFree(IntPtr hMem);',
      '"@',
      '$t = Add-Type -MemberDefinition $sig -Name Win32ArgvCheckW16 -Namespace AcvTest -PassThru',
      `$cmd = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String(${JSON.stringify(Buffer.from(fullCmdLine, 'utf8').toString('base64'))}))`,
      '$argc = 0',
      '$ptr = $t::CommandLineToArgvW($cmd, [ref]$argc)',
      'try {',
      '  $items = @()',
      '  for ($i = 0; $i -lt $argc; $i++) {',
      '    $pStr = [System.Runtime.InteropServices.Marshal]::ReadIntPtr($ptr, $i * [IntPtr]::Size)',
      '    $items += [System.Runtime.InteropServices.Marshal]::PtrToStringUni($pStr)',
      '  }',
      '  ConvertTo-Json -InputObject $items -Compress',
      '} finally {',
      '  if ($ptr -ne [IntPtr]::Zero) { [void]$t::LocalFree($ptr) }',
      '}'
    ].join('\n');
    const parsedOut = runPowerShellScript(psVerify).trim();
    assert.deepEqual(JSON.parse(parsedOut), edgeArgs);
  }

  const stateDirWithSpace = path.join(tmp, 'state dir');
  fs.mkdirSync(stateDirWithSpace, { recursive: true });
  const fakeCli = path.join(tmp, 'cli.js');
  const fakeNode = path.join(tmp, 'node.exe');
  fs.writeFileSync(fakeCli, 'process.exit(0);\n', 'utf8');
  fs.writeFileSync(fakeNode, 'fake-node-binary', 'utf8');
  const rootTargetWithTrailingSlash = path.parse(tmp).root;

  let capturedCmdLine = null;
  const spawnRes = hostGuard.spawnPersistentGuardDaemon({
    platform: 'win32',
    stateDir: stateDirWithSpace,
    targetPath: rootTargetWithTrailingSlash,
    nodePath: fakeNode,
    cliPath: fakeCli,
    skipSingleInstanceCheck: true,
    useWmi: true,
    _existsSync: (p) => fs.existsSync(p),
    _launchBridgeViaWin32Wmi: (cmdLine) => {
      capturedCmdLine = cmdLine;
      return { ok: true, pid: 42424 };
    }
  });

  assert.equal(spawnRes.ok, true);
  assert.equal(spawnRes.method, 'win32_wmi_hidden');
  assert.equal(spawnRes.pid, 42424);
  assert.ok(typeof capturedCmdLine === 'string');
  assert.ok(capturedCmdLine.includes(hostGuard.quoteWin32Argv(rootTargetWithTrailingSlash)));
  assert.ok(capturedCmdLine.includes(hostGuard.quoteWin32Argv(stateDirWithSpace)));
  assert.ok(capturedCmdLine.includes(`"${rootTargetWithTrailingSlash}\\"`));
});

test('R16-02C: sendSystemNotification 的 escXml 滤除 XML 1.0 非法控制字符且通过 WinRT LoadXml 校验', () => {
  const capturedCalls = [];
  const res = hostGuard.sendSystemNotification({
    kind: 'recovered',
    title: 'Title\x00\x01\x07\x08\x0b\x0c\x0e\x1b[31m\x1f\x7f <A&B> "Q" \'S\'',
    body: 'Line1\tTabbed\r\nLine2\x00\x02\x1b\x7f & <tag>'
  }, {
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: (exe, args) => {
      capturedCalls.push({ exe, args });
      if (String(exe).toLowerCase().includes('reg')) return '';
      return 'TOAST_SENT_OK\n';
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.method, 'win32_toast');

  const psCall = capturedCalls.find((c) => Array.isArray(c.args) && c.args.includes('-EncodedCommand'));
  assert.ok(psCall);
  const encIdx = psCall.args.indexOf('-EncodedCommand');
  const psScript = Buffer.from(psCall.args[encIdx + 1], 'base64').toString('utf16le');

  const xmlMatch = psScript.match(/\$xml = '([\s\S]*?)'\n\$doc = New-Object/);
  assert.ok(xmlMatch);
  const xmlText = xmlMatch[1].replace(/''/g, "'");

  assert.equal(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(xmlText), false);
  assert.ok(xmlText.includes('Title[31m &lt;A&amp;B&gt; &quot;Q&quot; &apos;S&apos;'));
  assert.ok(xmlText.includes('Line1\tTabbed\r\nLine2 &amp; &lt;tag&gt;'));

  if (process.platform === 'win32') {
    const validateXmlPs = [
      '$ErrorActionPreference = "Stop"',
      '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
      `$xml = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String(${JSON.stringify(Buffer.from(xmlText, 'utf8').toString('base64'))}))`,
      '$doc = New-Object Windows.Data.Xml.Dom.XmlDocument',
      '$doc.LoadXml($xml)',
      'Write-Output "XML_VALID_OK"'
    ].join('\n');
    const xmlOut = runPowerShellScript(validateXmlPs);
    assert.ok(xmlOut.includes('XML_VALID_OK'));
  }
});
