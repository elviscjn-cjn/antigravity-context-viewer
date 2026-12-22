'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  buildWindowsShortcutPatchPsScript,
  configureDesktopLaunchEntries
} = require('../lib/launcher-config');

function computeShortcutId(lnkPath) {
  return crypto
    .createHash('sha1')
    .update(String(lnkPath).toLowerCase(), 'utf8')
    .digest('hex')
    .slice(0, 12);
}

function scopeIsolatedPsScript(psScript, { lnkDir, mockRunKey }) {
  const escapedDir = String(lnkDir).replace(/'/g, "''");
  const scoped = String(psScript || '')
    .replace(
      /\$zhDesktop = \[string\]::new[\s\S]*?Add-ScanDir \(\[Environment\]::GetFolderPath\('CommonPrograms'\)\) \$true \$true/,
      `Add-ScanDir '${escapedDir}' $false $false`
    )
    .replace(
      /\$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'/,
      `$runKey = '${mockRunKey}'`
    );

  const forbidden = [
    /CurrentVersion\\+Run/i,
    /GetFolderPath\('DesktopDirectory'\)/i,
    /GetFolderPath\('Programs'\)/i,
    /GetFolderPath\('StartMenu'\)/i,
    /GetFolderPath\('Startup'\)/i,
    /GetFolderPath\('CommonDesktopDirectory'\)/i,
    /GetFolderPath\('CommonPrograms'\)/i,
    /User Pinned\\+TaskBar/i,
    /Join-Path \$env:USERPROFILE/i
  ];
  for (const re of forbidden) {
    assert.ok(!re.test(scoped), `isolated PowerShell script must not match ${re}`);
  }
  assert.ok(scoped.includes(`$runKey = '${mockRunKey}'`), 'isolated script must redirect HKCU Run key');
  return scoped;
}

function readWindowsShortcut(lnkPath) {
  const escaped = String(lnkPath).replace(/'/g, "''");
  const cmd = [
    '$ws = New-Object -ComObject WScript.Shell',
    `$sc = $ws.CreateShortcut('${escaped}')`,
    '@{ target=[string]$sc.TargetPath; args=[string]$sc.Arguments; workDir=[string]$sc.WorkingDirectory; icon=[string]$sc.IconLocation } | ConvertTo-Json -Compress'
  ].join('; ');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(String(res.stdout || '').trim());
}

function createWindowsShortcut(lnkPath, { targetPath, args = '', workingDirectory = '', iconLocation = null }) {
  const lines = [
    '$ErrorActionPreference = "Stop"',
    '$ws = New-Object -ComObject WScript.Shell',
    `$sc = $ws.CreateShortcut('${String(lnkPath).replace(/'/g, "''")}')`,
    `$sc.TargetPath = '${String(targetPath).replace(/'/g, "''")}'`
  ];
  if (args) {
    lines.push(`$sc.Arguments = '${String(args).replace(/'/g, "''")}'`);
  }
  if (workingDirectory) {
    lines.push(`$sc.WorkingDirectory = '${String(workingDirectory).replace(/'/g, "''")}'`);
  }
  if (iconLocation !== null) {
    lines.push(`$sc.IconLocation = '${String(iconLocation).replace(/'/g, "''")}'`);
  }
  lines.push('$sc.Save()');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lines.join('\n')], {
    encoding: 'utf8',
    windowsHide: true
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
}

test('cross-platform contract: Windows shortcut patch script validates IconLocation, resolves fallbacks, self-heals, and refreshes icon cache silently', () => {
  const script = buildWindowsShortcutPatchPsScript();

  assert.match(script, /function Test-ValidShortcutIconLocation\(/, 'must define Test-ValidShortcutIconLocation');
  assert.match(script, /function Resolve-RealAntigravityIconLocation\(/, 'must define Resolve-RealAntigravityIconLocation');

  for (const blockedLeaf of ['wscript.exe', 'cscript.exe', 'cmd.exe', 'powershell.exe', 'pwsh.exe', 'conhost.exe']) {
    assert.ok(script.includes(`'${blockedLeaf}'`), `bad icon leaf blocklist must include ${blockedLeaf}`);
  }

  // Must not retain the buggy naive check that treated COM default ",0" as a valid icon location
  assert.ok(
    !script.includes("$sc.IconLocation -and $sc.IconLocation -notmatch 'wscript\\.exe'"),
    'must not treat COM default ",0" as valid IconLocation'
  );

  // Must verify file existence on disk and include all 6 fallback resolution steps
  assert.match(script, /Test-Path -LiteralPath \$iconPath/, 'must verify icon file exists on disk');
  assert.ok(script.includes("savedRec['targetPath']"), 'fallback step 1: savedRec.targetPath');
  assert.ok(script.includes('$isDirect -and $target'), 'fallback step 2: direct target');
  assert.ok(script.includes('$sc.WorkingDirectory'), 'fallback step 3: shortcut WorkingDirectory');
  assert.ok(script.includes("savedRec['workingDirectory']"), 'fallback step 4: savedRec.workingDirectory');
  assert.ok(script.includes('$fallbackExe'), 'fallback step 5: targetExeFallback');
  assert.ok(script.includes("Programs\\Antigravity\\Antigravity.exe"), 'fallback step 6: LOCALAPPDATA default Antigravity.exe');

  // Must include silent ie4uinit -show guarded by test isolation flag
  assert.ok(script.includes('ie4uinit.exe'), 'must reference ie4uinit.exe for icon cache refresh');
  assert.ok(script.includes("'-show'"), 'must pass -show to ie4uinit.exe');
  assert.ok(script.includes('-WindowStyle Hidden'), 'must invoke ie4uinit.exe hidden without window flash');
  assert.ok(script.includes('AG_LAUNCHER_SKIP_ICON_REFRESH'), 'must guard ie4uinit behind test isolation flag');

  // Verify configureDesktopLaunchEntries passes AG_LAUNCHER_SKIP_ICON_REFRESH=1 in test-isolated invocations
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-icon-contract-'));
  try {
    let capturedEnv = null;
    const res = configureDesktopLaunchEntries({
      platform: 'win32',
      stateDir: path.join(tmpDir, 'state'),
      execPath: path.join(tmpDir, 'Antigravity.exe'),
      cdpMode: 'preserve',
      proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
      allowInTest: true,
      _runPowerShell: (_psScript, psEnv) => {
        capturedEnv = psEnv;
        return JSON.stringify({ ok: true, updated: [], configured: [], readOnly: [], proxyWrapped: [], iconRepaired: false });
      }
    });
    assert.equal(res.ok, true);
    assert.equal(capturedEnv.AG_LAUNCHER_SKIP_ICON_REFRESH, '1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows real COM: wrapping default ",0" shortcut preserves real Antigravity.exe,0 icon and avoids wscript.exe fallback', () => {
  if (process.platform !== 'win32') return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-win-icon-wrap-'));
  try {
    const lnkDir = path.join(tmpDir, 'shortcuts');
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(lnkDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });

    const fakeExe = path.join(tmpDir, 'Antigravity.exe');
    fs.writeFileSync(fakeExe, 'MZ-fake-antigravity-exe', 'utf8');

    const lnkPath = path.join(lnkDir, 'Antigravity.lnk');
    // Intentionally omit IconLocation so WScript.Shell COM stores/returns default ",0"
    createWindowsShortcut(lnkPath, {
      targetPath: fakeExe,
      workingDirectory: tmpDir
    });

    const before = readWindowsShortcut(lnkPath);
    assert.equal(before.target.toLowerCase(), fakeExe.toLowerCase());
    assert.equal(before.icon, ',0', 'Windows COM default IconLocation on new shortcut should be ",0"');

    const proxyOnSpec = {
      enabled: true,
      proxyUrl: 'http://127.0.0.1:7897',
      redactedProxyUrl: 'http://127.0.0.1:7897',
      chromiumBypass: 'localhost;127.0.0.1',
      envNoProxy: 'localhost,127.0.0.1'
    };

    const runSync = (proxySpec) => configureDesktopLaunchEntries({
      platform: 'win32',
      stateDir,
      execPath: fakeExe,
      cdpMode: 'preserve',
      proxySpec,
      allowInTest: true,
      _runPowerShell: (psScript, psEnv) => {
        const scoped = scopeIsolatedPsScript(psScript, {
          lnkDir,
          mockRunKey: 'HKCU:\\Software\\AntigravityContextMeter_NonExistent_IconTest'
        });
        const r = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped],
          { encoding: 'utf8', windowsHide: true, env: psEnv }
        );
        assert.equal(r.status, 0, r.stderr || r.stdout);
        return r.stdout;
      }
    });

    const expectedIcon = `${fakeExe},0`;
    const wrapRes = runSync(proxyOnSpec);
    assert.equal(wrapRes.ok, true);
    assert.equal(wrapRes.iconRepaired, true);
    assert.ok(wrapRes.updated.some((p) => p.toLowerCase() === lnkPath.toLowerCase()));

    const after = readWindowsShortcut(lnkPath);
    assert.ok(after.target.toLowerCase().endsWith('wscript.exe'), `TargetPath should be wscript.exe, got: ${after.target}`);
    assert.notEqual(after.icon, ',0', 'Wrapped shortcut IconLocation must never remain ",0"');
    assert.equal(after.icon.toLowerCase(), expectedIcon.toLowerCase(), `IconLocation must equal ${expectedIcon}`);

    const recordsPath = path.join(stateDir, 'launchers', 'shortcut-records.json');
    const records = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
    const scId = computeShortcutId(lnkPath);
    assert.ok(records[scId], 'shortcut-records.json must contain record for wrapped shortcut');
    assert.equal(
      String(records[scId].iconLocation).toLowerCase(),
      expectedIcon.toLowerCase(),
      'Persisted shortcut-records.json iconLocation must be real Antigravity.exe,0'
    );

    // Second sync must be idempotent (no unnecessary rewrite or icon repair)
    const idempotentRes = runSync(proxyOnSpec);
    assert.equal(idempotentRes.ok, true);
    assert.deepEqual(idempotentRes.updated, []);
    assert.equal(idempotentRes.iconRepaired, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows real COM: self-heals historically polluted wscript.exe shortcut with ",0" IconLocation and poisoned backup JSON', () => {
  if (process.platform !== 'win32') return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-win-icon-heal-'));
  try {
    const lnkDir = path.join(tmpDir, 'shortcuts');
    const stateDir = path.join(tmpDir, 'state');
    const launchersDir = path.join(stateDir, 'launchers');
    fs.mkdirSync(lnkDir, { recursive: true });
    fs.mkdirSync(launchersDir, { recursive: true });

    const fakeExe = path.join(tmpDir, 'Antigravity.exe');
    fs.writeFileSync(fakeExe, 'MZ-fake-antigravity-exe', 'utf8');

    const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
    const vbsPath = path.join(launchersDir, 'ag-context-meter-launch.vbs');
    const lnkPath = path.join(lnkDir, 'Antigravity.lnk');
    const scId = computeShortcutId(lnkPath);
    const desiredArgs = `//B //Nologo "${vbsPath}" --ag-shortcut-id=${scId}`;

    // Simulate a legacy broken wrapped shortcut: TargetPath=wscript.exe, IconLocation=",0", WorkingDirectory=<tmpDir>
    createWindowsShortcut(lnkPath, {
      targetPath: wscriptExe,
      args: desiredArgs,
      workingDirectory: tmpDir,
      iconLocation: ',0'
    });

    // Also add a second broken shortcut whose IconLocation was explicitly polluted to wscript.exe,0
    const lnkWscriptIcon = path.join(lnkDir, 'Antigravity-WscriptIcon.lnk');
    const scId2 = computeShortcutId(lnkWscriptIcon);
    createWindowsShortcut(lnkWscriptIcon, {
      targetPath: wscriptExe,
      args: `//B //Nologo "${vbsPath}" --ag-shortcut-id=${scId2}`,
      workingDirectory: tmpDir,
      iconLocation: `${wscriptExe},0`
    });

    // Poison shortcut-records.json with ",0" and omit targetPath on scId so WorkingDirectory fallback is also verified
    const recordsPath = path.join(launchersDir, 'shortcut-records.json');
    fs.writeFileSync(
      recordsPath,
      JSON.stringify(
        {
          [scId]: {
            lnkPath,
            arguments: '',
            workingDirectory: tmpDir,
            iconLocation: ',0',
            hadManagedCdp: false
          },
          [scId2]: {
            lnkPath: lnkWscriptIcon,
            targetPath: fakeExe,
            arguments: '',
            workingDirectory: tmpDir,
            iconLocation: `${wscriptExe},0`,
            hadManagedCdp: false
          }
        },
        null,
        2
      ),
      'utf8'
    );

    const beforeBroken = readWindowsShortcut(lnkPath);
    assert.ok(beforeBroken.target.toLowerCase().endsWith('wscript.exe'));
    assert.equal(beforeBroken.icon, ',0');

    const proxyOnSpec = {
      enabled: true,
      proxyUrl: 'http://127.0.0.1:7897',
      redactedProxyUrl: 'http://127.0.0.1:7897',
      chromiumBypass: 'localhost;127.0.0.1',
      envNoProxy: 'localhost,127.0.0.1'
    };
    const proxyOffSpec = {
      enabled: false,
      proxyUrl: '',
      redactedProxyUrl: '',
      chromiumBypass: '',
      envNoProxy: ''
    };

    const runSync = (proxySpec, execPathArg) => configureDesktopLaunchEntries({
      platform: 'win32',
      stateDir,
      execPath: execPathArg,
      cdpMode: 'preserve',
      proxySpec,
      allowInTest: true,
      _runPowerShell: (psScript, psEnv) => {
        const scoped = scopeIsolatedPsScript(psScript, {
          lnkDir,
          mockRunKey: 'HKCU:\\Software\\AntigravityContextMeter_NonExistent_HealTest'
        });
        const r = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped],
          { encoding: 'utf8', windowsHide: true, env: psEnv }
        );
        assert.equal(r.status, 0, r.stderr || r.stdout);
        return r.stdout;
      }
    });

    // Pass a non-existent fallback exe so WorkingDirectory resolution must find <tmpDir>\Antigravity.exe
    const missingFallbackExe = path.join(tmpDir, 'nonexistent', 'Antigravity.exe');
    const healRes = runSync(proxyOnSpec, missingFallbackExe);
    assert.equal(healRes.ok, true);
    assert.equal(healRes.iconRepaired, true);

    const expectedIcon = `${fakeExe},0`;
    const healed1 = readWindowsShortcut(lnkPath);
    const healed2 = readWindowsShortcut(lnkWscriptIcon);
    assert.ok(healed1.target.toLowerCase().endsWith('wscript.exe'));
    assert.equal(healed1.icon.toLowerCase(), expectedIcon.toLowerCase(), 'Broken ",0" shortcut must self-heal to Antigravity.exe,0');
    assert.equal(healed2.icon.toLowerCase(), expectedIcon.toLowerCase(), 'Broken wscript.exe,0 shortcut must self-heal to Antigravity.exe,0');

    const healedRecords = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
    assert.equal(
      String(healedRecords[scId].iconLocation).toLowerCase(),
      expectedIcon.toLowerCase(),
      'Poisoned backup JSON ",0" must be cleaned to real Antigravity.exe,0'
    );
    assert.equal(
      String(healedRecords[scId2].iconLocation).toLowerCase(),
      expectedIcon.toLowerCase(),
      'Poisoned backup JSON wscript.exe,0 must be cleaned to real Antigravity.exe,0'
    );

    // Re-running after self-heal must be completely idempotent
    const secondRun = runSync(proxyOnSpec, missingFallbackExe);
    assert.equal(secondRun.ok, true);
    assert.deepEqual(secondRun.updated, []);
    assert.equal(secondRun.iconRepaired, false);

    // Re-poison backup JSON and shortcut icon to ",0" and verify restore branch also heals to "$restoreExe,0"
    healedRecords[scId2].iconLocation = ',0';
    fs.writeFileSync(recordsPath, JSON.stringify(healedRecords, null, 2), 'utf8');
    createWindowsShortcut(lnkWscriptIcon, {
      targetPath: wscriptExe,
      args: `//B //Nologo "${vbsPath}" --ag-shortcut-id=${scId2}`,
      workingDirectory: tmpDir,
      iconLocation: ',0'
    });

    const restoreRes = runSync(proxyOffSpec, fakeExe);
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.iconRepaired, true);
    const restored2 = readWindowsShortcut(lnkWscriptIcon);
    assert.equal(restored2.target.toLowerCase(), fakeExe.toLowerCase());
    assert.equal(restored2.icon.toLowerCase(), expectedIcon.toLowerCase(), 'Restore branch must write "$restoreExe,0" instead of poisoned ",0"');
    const cleanedAfterRestore = JSON.parse(fs.readFileSync(recordsPath, 'utf8'));
    assert.equal(String(cleanedAfterRestore[scId2].iconLocation).toLowerCase(), expectedIcon.toLowerCase());
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows real COM: preserves valid user-customized .ico icon and validates helper edge cases in PowerShell', () => {
  if (process.platform !== 'win32') return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-win-icon-custom-'));
  try {
    const lnkDir = path.join(tmpDir, 'shortcuts');
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(lnkDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });

    const fakeExe = path.join(tmpDir, 'Antigravity.exe');
    const customIco = path.join(tmpDir, 'custom-brand.ico');
    fs.writeFileSync(fakeExe, 'MZ-fake-antigravity-exe', 'utf8');
    fs.writeFileSync(customIco, 'fake-ico-bytes', 'utf8');

    const lnkPath = path.join(lnkDir, 'AntigravityCustom.lnk');
    createWindowsShortcut(lnkPath, {
      targetPath: fakeExe,
      workingDirectory: tmpDir,
      iconLocation: `${customIco},0`
    });

    const proxyOnSpec = {
      enabled: true,
      proxyUrl: 'http://127.0.0.1:7897',
      redactedProxyUrl: 'http://127.0.0.1:7897',
      chromiumBypass: 'localhost;127.0.0.1',
      envNoProxy: 'localhost,127.0.0.1'
    };

    const res = configureDesktopLaunchEntries({
      platform: 'win32',
      stateDir,
      execPath: fakeExe,
      cdpMode: 'preserve',
      proxySpec: proxyOnSpec,
      allowInTest: true,
      _runPowerShell: (psScript, psEnv) => {
        const scoped = scopeIsolatedPsScript(psScript, {
          lnkDir,
          mockRunKey: 'HKCU:\\Software\\AntigravityContextMeter_NonExistent_CustomIconTest'
        });
        const r = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scoped],
          { encoding: 'utf8', windowsHide: true, env: psEnv }
        );
        assert.equal(r.status, 0, r.stderr || r.stdout);
        return r.stdout;
      }
    });
    assert.equal(res.ok, true);

    const wrapped = readWindowsShortcut(lnkPath);
    assert.ok(wrapped.target.toLowerCase().endsWith('wscript.exe'));
    assert.equal(wrapped.icon.toLowerCase(), `${customIco},0`.toLowerCase(), 'Valid custom .ico icon must be preserved');

    // Also unit-test Test-ValidShortcutIconLocation directly in PowerShell against all blocked hosts and edge inputs
    const baseScript = buildWindowsShortcutPatchPsScript();
    const helperEnd = baseScript.indexOf('function Get-ShortcutId');
    assert.ok(helperEnd > 0);
    const helperBlock = baseScript.slice(0, helperEnd);
    const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    const probePs = `${helperBlock}
$results = @{
  empty = (Test-ValidShortcutIconLocation '')
  commaZero = (Test-ValidShortcutIconLocation ',0')
  commaOne = (Test-ValidShortcutIconLocation ',1')
  wscript = (Test-ValidShortcutIconLocation '${path.join(sys32, 'wscript.exe').replace(/'/g, "''")},0')
  cscript = (Test-ValidShortcutIconLocation '${path.join(sys32, 'cscript.exe').replace(/'/g, "''")},0')
  cmd = (Test-ValidShortcutIconLocation '${path.join(sys32, 'cmd.exe').replace(/'/g, "''")},0')
  powershell = (Test-ValidShortcutIconLocation '${path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe').replace(/'/g, "''")},0')
  pwsh = (Test-ValidShortcutIconLocation 'C:\\Program Files\\PowerShell\\7\\pwsh.exe,0')
  conhost = (Test-ValidShortcutIconLocation '${path.join(sys32, 'conhost.exe').replace(/'/g, "''")},0')
  missing = (Test-ValidShortcutIconLocation '${path.join(tmpDir, 'does-not-exist.exe').replace(/'/g, "''")},0')
  validExe = (Test-ValidShortcutIconLocation '${fakeExe.replace(/'/g, "''")},0')
  validIco = (Test-ValidShortcutIconLocation '${customIco.replace(/'/g, "''")},0')
}
$results | ConvertTo-Json -Compress
`;
    const probeRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', probePs],
      { encoding: 'utf8', windowsHide: true }
    );
    assert.equal(probeRes.status, 0, probeRes.stderr || probeRes.stdout);
    const checks = JSON.parse(String(probeRes.stdout || '').trim());
    assert.equal(checks.empty, false);
    assert.equal(checks.commaZero, false);
    assert.equal(checks.commaOne, false);
    assert.equal(checks.wscript, false);
    assert.equal(checks.cscript, false);
    assert.equal(checks.cmd, false);
    assert.equal(checks.powershell, false);
    assert.equal(checks.pwsh, false);
    assert.equal(checks.conhost, false);
    assert.equal(checks.missing, false);
    assert.equal(checks.validExe, true);
    assert.equal(checks.validIco, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
