'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const launcherConfig = require(path.join(rootDir, 'lib', 'launcher-config.js'));
const collector = require(path.join(rootDir, 'lib', 'meter-collector.js'));
const { NATIVE_PLUGIN_FILES } = require(path.join(rootDir, 'lib', 'native-plugin-installer.js'));

function findPosixShellExecutable() {
  const candidates = process.platform === 'win32'
    ? [
        'sh',
        ...(process.env.LOCALAPPDATA ? [
          path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'sh.exe'),
          path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'usr', 'bin', 'sh.exe')
        ] : []),
        'C:\\Program Files\\Git\\bin\\sh.exe',
        'C:\\Program Files\\Git\\usr\\bin\\sh.exe',
        'D:\\Rust\\w64devkit\\bin\\sh.exe'
      ]
    : ['/bin/sh', 'sh'];
  for (const cand of candidates) {
    const res = spawnSync(cand, ['-c', 'exit 0'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    if (!res.error && res.status === 0) return cand;
  }
  return null;
}

function writeStreamAsync(stream, chunk) {
  return new Promise((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
    stream.end(chunk);
  });
}

test('Xiao11wa #3: relaunchDesktopHost Linux/macOS POSIX shell script has zero then; syntax errors and passes sh -n', () => {
  const launcherSrc = fs.readFileSync(path.join(rootDir, 'lib', 'launcher-config.js'), 'utf8');
  assert.equal(launcherSrc.includes("].join('; ')"), false);

  const shExe = findPosixShellExecutable();
  assert.ok(shExe, 'POSIX sh executable must be available for sh -n syntax verification');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-posix-'));
  try {
    const scenarios = [
      { platform: 'linux', proxyEnabled: true, proxyUrl: 'http://127.0.0.1:7890' },
      { platform: 'linux', proxyEnabled: false, proxyUrl: '' },
      { platform: 'darwin', proxyEnabled: true, proxyUrl: 'http://127.0.0.1:7890' }
    ];
    for (const sc of scenarios) {
      let capturedCmd = '';
      const res = launcherConfig.relaunchDesktopHost({
        platform: sc.platform,
        allowInTest: true,
        stateDir: tmpDir,
        execPath: sc.platform === 'darwin' ? '/Applications/Antigravity.app' : '/usr/bin/antigravity',
        cdpEnabled: true,
        proxySpec: sc.proxyEnabled
          ? { enabled: true, proxyUrl: sc.proxyUrl, chromiumBypass: 'localhost;127.0.0.1', envNoProxy: 'localhost,127.0.0.1' }
          : { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
        _existsSync: () => true,
        _spawn: (cmd, args) => {
          assert.equal(cmd, '/bin/sh');
          assert.equal(args[0], '-c');
          capturedCmd = args[1];
          return { unref() {} };
        }
      });
      assert.equal(res.ok, true);
      assert.ok(capturedCmd.length > 0);
      assert.doesNotMatch(capturedCmd, /\bthen\s*;/);
      const syntaxCheck = spawnSync(shExe, ['-n'], {
        input: capturedCmd,
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true
      });
      assert.ifError(syntaxCheck.error);
      assert.equal(syntaxCheck.status, 0, `sh -n failed for ${sc.platform} proxy=${sc.proxyEnabled}: ${syntaxCheck.stderr}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Xiao11wa #3: Windows custom install path shortcut discovery and --remote-debugging-port sync', { skip: process.platform !== 'win32' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-win-lnk-'));
  try {
    const customParent = path.join(tmpDir, 'AntigravityContextViewer');
    const customAppDir = path.join(customParent, 'antigravity-test');
    const customAsar = path.join(customAppDir, 'resources', 'app.asar');
    const customExe = path.join(customAppDir, 'Antigravity.exe');
    const extraShortcutDir = path.join(tmpDir, 'custom-links');
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(path.dirname(customAsar), { recursive: true });
    fs.mkdirSync(extraShortcutDir, { recursive: true });
    fs.writeFileSync(customAsar, 'mock-asar', 'utf8');
    fs.writeFileSync(customExe, 'mock-exe', 'utf8');

    const resolvedExe = launcherConfig.resolveDesktopExecutable({
      platform: 'win32',
      asarPath: customAsar
    });
    assert.equal(resolvedExe.toLowerCase(), path.win32.resolve(customExe).toLowerCase());

    const inInstallDirLnk = path.join(customAppDir, 'CustomTestClient.lnk');
    const inExtraDirLnk = path.join(extraShortcutDir, 'MyPortableAgy.lnk');
    const psExe = launcherConfig.resolveWindowsPowerShellExe(process.env);
    const createScript = [
      '$ws = New-Object -ComObject WScript.Shell',
      '$s1 = $ws.CreateShortcut($env:LNK1); $s1.TargetPath = $env:TARGET_EXE; $s1.Arguments = "--existing-flag"; $s1.Save()',
      '$s2 = $ws.CreateShortcut($env:LNK2); $s2.TargetPath = $env:TARGET_EXE; $s2.Arguments = ""; $s2.Save()'
    ].join('; ');
    const created = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', createScript], {
      env: { ...process.env, LNK1: inInstallDirLnk, LNK2: inExtraDirLnk, TARGET_EXE: customExe },
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.ifError(created.error);
    assert.equal(created.status, 0, created.stderr);

    const cfgRes = launcherConfig.configureDesktopLaunchEntries({
      platform: 'win32',
      allowInTest: true,
      stateDir,
      asarPath: customAsar,
      cdpEnabled: true,
      proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
      skipDefaultScanDirs: true,
      extraScanDirs: [extraShortcutDir]
    });
    assert.equal(cfgRes.ok, true, cfgRes.error);
    const updatedLower = cfgRes.updated.map(p => p.toLowerCase());
    assert.ok(updatedLower.includes(inInstallDirLnk.toLowerCase()));
    assert.ok(updatedLower.includes(inExtraDirLnk.toLowerCase()));

    const readArgsScript = [
      '$ws = New-Object -ComObject WScript.Shell',
      '@{ a1 = $ws.CreateShortcut($env:LNK1).Arguments; a2 = $ws.CreateShortcut($env:LNK2).Arguments } | ConvertTo-Json -Compress'
    ].join('; ');
    const inspectAfterEnable = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', readArgsScript], {
      env: { ...process.env, LNK1: inInstallDirLnk, LNK2: inExtraDirLnk },
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(inspectAfterEnable.status, 0, inspectAfterEnable.stderr);
    const parsedArgs = JSON.parse(inspectAfterEnable.stdout.trim());
    assert.match(parsedArgs.a1, /--existing-flag/);
    assert.match(parsedArgs.a1, /--remote-debugging-port=0/);
    assert.match(parsedArgs.a2, /--remote-debugging-port=0/);

    const disableRes = launcherConfig.configureDesktopLaunchEntries({
      platform: 'win32',
      allowInTest: true,
      stateDir,
      asarPath: customAsar,
      cdpEnabled: false,
      proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
      skipDefaultScanDirs: true,
      extraScanDirs: [extraShortcutDir]
    });
    assert.equal(disableRes.ok, true, disableRes.error);
    const inspectAfterDisable = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', readArgsScript], {
      env: { ...process.env, LNK1: inInstallDirLnk, LNK2: inExtraDirLnk },
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    const parsedAfterDisable = JSON.parse(inspectAfterDisable.stdout.trim());
    assert.equal(parsedAfterDisable.a1.trim(), '--existing-flag');
    assert.equal(parsedAfterDisable.a2.trim(), '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Xiao11wa #1 & #2: repo aliases case-insensitivity, redirect whitelist, rate-limit detection and deterministic 10-asset fallback', async () => {
  assert.equal(collector.OFFICIAL_REPO, 'elvisc06/antigravity-context-viewer');
  assert.deepEqual(collector.OFFICIAL_REPO_ALIASES, [
    'elvisc06/antigravity-context-viewer',
    'elviscjn-cjn/antigravity-context-viewer'
  ]);

  assert.equal(
    collector.isOfficialAssetDownloadUrl(
      'https://github.com/ElvisC06/Antigravity-Context-Viewer/releases/download/v1.1.36/checksums.txt',
      'checksums.txt',
      'v1.1.36'
    ),
    true
  );
  assert.equal(
    collector.isOfficialAssetDownloadUrl(
      'https://github.com/ELVISCJN-CJN/Antigravity-Context-Viewer/releases/download/v1.1.36/checksums.txt',
      'checksums.txt',
      'v1.1.36'
    ),
    true
  );
  assert.equal(
    collector.isOfficialAssetDownloadUrl(
      'https://github.com/untrusted/antigravity-context-viewer/releases/download/v1.1.36/checksums.txt',
      'checksums.txt',
      'v1.1.36'
    ),
    false
  );

  const mixedCaseAtom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <link rel="alternate" href="https://github.com/ElvisC06/Antigravity-Context-Viewer/releases/tag/v1.1.36"/>
    <title>v1.1.36</title>
    <updated>2026-12-25T00:00:00Z</updated>
  </entry>
</feed>`;
  assert.equal(collector.parseReleasesAtom(mixedCaseAtom)[0].tag_name, 'v1.1.36');
  assert.equal(
    collector.parseLatestReleaseHtml('', 'https://github.com/ElvisC06/Antigravity-Context-Viewer/releases/tag/v1.1.36')[0].tag_name,
    'v1.1.36'
  );
  assert.equal(
    collector.parseExpandedAssetsHtml(
      '<a href="/ElvisC06/Antigravity-Context-Viewer/releases/download/v1.1.36/checksums.txt">cs</a>',
      'v1.1.36'
    ).length,
    1
  );

  assert.equal(collector.isAllowedDownloadRedirectUrl('https://github.com/elvisc06/antigravity-context-viewer/releases/tag/v1.1.36'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://api.github.com/repositories/1079825753/releases'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://release-assets.githubusercontent.com/asset.zip'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://objects.githubusercontent.com/github-production-release-asset-2e65be/x'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://github-production-release-asset-2e65be.s3.amazonaws.com/asset.zip'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://s3.amazonaws.com/github-production-release-asset-2e65be/asset.zip'), true);
  assert.equal(collector.isAllowedDownloadRedirectUrl('https://evil.example.com/asset.zip'), false);
  assert.equal(collector.isAllowedDownloadRedirectUrl('http://github.com/elvisc06/antigravity-context-viewer'), false);

  const err403 = Object.assign(new Error('GitHub HTTP 403: API rate limit exceeded'), {
    statusCode: 403,
    headers: { 'x-ratelimit-remaining': '0' }
  });
  const err429 = Object.assign(new Error('GitHub HTTP 429: Too Many Requests'), { statusCode: 429 });
  const errHeaderOnly = Object.assign(new Error('GitHub HTTP 403'), {
    statusCode: 403,
    headers: { 'X-RateLimit-Remaining': '0' }
  });
  const errAuth = Object.assign(new Error('GitHub HTTP 403: Bad credentials'), { statusCode: 403 });
  assert.equal(collector.isGithubRateLimitError(err403), true);
  assert.equal(collector.isGithubRateLimitError(err429), true);
  assert.equal(collector.isGithubRateLimitError(errHeaderOnly), true);
  assert.equal(collector.isGithubRateLimitError(null, '{"message":"API rate limit exceeded"}'), true);
  assert.equal(collector.isGithubRateLimitError(errAuth), false);

  const chkRes = await collector.checkUpdateAsync({
    currentVersion: '1.1.35',
    installedVersion: '1.1.35',
    force: true,
    _requestGithubUrl: async (url) => {
      if (url === collector.OFFICIAL_RELEASES_API) throw err403;
      if (url === collector.OFFICIAL_RELEASES_ATOM) return mixedCaseAtom;
      if (url.includes('/expanded_assets/v1.1.36')) return '<div></div>';
      throw new Error(`Unexpected URL: ${url}`);
    }
  });
  assert.equal(chkRes.ok, true);
  assert.equal(chkRes.hasUpdate, true);
  assert.equal(chkRes.latestVersion, '1.1.36');
  assert.equal(chkRes.source, 'atom');
  assert.equal(chkRes.apiRateLimited, true);
  assert.match(chkRes.rateLimitNotice, /限流|403|429/);
  assert.equal(chkRes.assetsSource, 'deterministic_tag_fallback');
  assert.equal(chkRes.assets.length, 10);
  const expectedAssetNames = [
    'antigravity-context-viewer_1.1.36_plugin.zip',
    'antigravity-context-viewer_1.1.36_native-plugin.zip',
    'antigravity-context-viewer_1.1.36_windows_amd64.zip',
    'antigravity-context-viewer_1.1.36_windows_arm64.zip',
    'antigravity-context-viewer_1.1.36_darwin_amd64.zip',
    'antigravity-context-viewer_1.1.36_darwin_arm64.zip',
    'antigravity-context-viewer_1.1.36_linux_amd64.zip',
    'antigravity-context-viewer_1.1.36_linux_arm64.zip',
    'antigravity-context-viewer_1.1.36.vsix',
    'checksums.txt'
  ];
  assert.deepEqual(chkRes.assets.map(a => a.name), expectedAssetNames);
  for (const asset of chkRes.assets) {
    assert.equal(
      asset.browser_download_url,
      `https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.36/${asset.name}`
    );
  }

  await assert.rejects(
    collector.resolveAssetsForWebRelease(
      { tagName: 'invalid-tag-name', assets: [] },
      async () => '<div></div>'
    ),
    /结构异常|手动下载/
  );

  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-apply-'));
  try {
    const version = '1.1.36';
    const osName = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
    const archName = { x64: 'amd64', arm64: 'arm64' }[process.arch];
    const zipName = `antigravity-context-viewer_${version}_${osName}_${archName}.zip`;
    const zipPayload = Buffer.from('deterministic-fallback-zip-payload');
    const zipSha = crypto.createHash('sha256').update(zipPayload).digest('hex');
    const applyRes = await collector.applyUpdateAsync({
      currentVersion: '1.1.35',
      version,
      stateDir,
      liveOnly: true,
      _requestGithubUrl: async (url, opts = {}) => {
        if (url === collector.OFFICIAL_RELEASES_API) throw err403;
        if (url === collector.OFFICIAL_RELEASES_ATOM) return mixedCaseAtom;
        if (url.includes('/expanded_assets/v1.1.36')) throw new Error('GitHub HTTP 503');
        if (url === `https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.36/checksums.txt` && opts.streamTo) {
          await writeStreamAsync(opts.streamTo, `${zipSha}  ${zipName}\n`);
          return;
        }
        if (url === `https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.36/${zipName}` && opts.streamTo) {
          await writeStreamAsync(opts.streamTo, zipPayload);
          return;
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
      _extractZip: (_, dest) => {
        for (const file of collector.LIVE_RUNTIME_FILES) {
          const target = path.join(dest, file);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, file === 'package.json' ? JSON.stringify({ name: 'antigravity-context-viewer', version }) : 'ok');
        }
      },
      _spawn: () => { throw new Error('liveOnly must not spawn installer'); }
    });
    assert.equal(applyRes.ok, true, applyRes.error);
    assert.equal(applyRes.version, version);
    assert.equal(applyRes.liveStaged, true);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('Xiao11wa #4: check-release-manifest enforces custom-models.js + static dependency graph and isolated NATIVE_PLUGIN_FILES loads cleanly', () => {
  const realCheck = spawnSync(process.execPath, ['scripts/check-release-manifest.js'], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });
  assert.ifError(realCheck.error);
  assert.equal(realCheck.status, 0, realCheck.stderr);

  const isoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-native-iso-'));
  try {
    const resolveRepoFile = (rel) => {
      const candidates = [
        path.join(rootDir, rel),
        path.join(rootDir, 'lib', rel),
        path.join(rootDir, 'docs', 'readme', rel),
        path.join(rootDir, 'scripts', 'installers', rel)
      ];
      return candidates.find(p => fs.existsSync(p));
    };
    for (const rel of NATIVE_PLUGIN_FILES) {
      const src = resolveRepoFile(rel);
      assert.ok(src, `NATIVE_PLUGIN_FILES source must exist: ${rel}`);
      const dst = path.join(isoDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    assert.equal(fs.existsSync(path.join(isoDir, 'custom-models.js')), true);
    const loadCheck = spawnSync(process.execPath, ['-e', [
      "const path = require('node:path');",
      "const root = process.cwd();",
      "require(path.join(root, 'custom-models.js'));",
      "require(path.join(root, 'live-host.js'));",
      "require(path.join(root, 'native-plugin-installer.js'));",
      "console.log('ISO_OK');"
    ].join(' ')], {
      cwd: isoDir,
      env: { ...process.env, AG_METER_TEST_MODE: '1' },
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.ifError(loadCheck.error);
    assert.equal(loadCheck.status, 0, loadCheck.stderr);
    assert.match(loadCheck.stdout, /ISO_OK/);
  } finally {
    fs.rmSync(isoDir, { recursive: true, force: true });
  }

  const manifestTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-manifest-neg-'));
  try {
    const copyRepoRel = (rel) => {
      const src = path.join(rootDir, rel);
      const dst = path.join(manifestTmp, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    };
    const packSrc = fs.readFileSync(path.join(rootDir, 'scripts', 'package-release.js'), 'utf8');
    const commonFiles = [...packSrc.match(/const COMMON_FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    for (const rel of new Set([...commonFiles, ...NATIVE_PLUGIN_FILES])) {
      const candidates = [
        path.join(rootDir, rel),
        path.join(rootDir, 'lib', rel),
        path.join(rootDir, 'docs', 'readme', rel),
        path.join(rootDir, 'scripts', 'installers', rel)
      ];
      const src = candidates.find(p => fs.existsSync(p));
      if (!src) continue;
      const dst = path.join(manifestTmp, path.relative(rootDir, src));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    copyRepoRel('scripts/check-release-manifest.js');
    copyRepoRel('scripts/package-release.js');
    copyRepoRel('ide/vscode/package.json');

    const nativePath = path.join(manifestTmp, 'lib', 'native-plugin-installer.js');
    const nativeWithoutCustomModels = fs.readFileSync(nativePath, 'utf8').replace(/^\s*'custom-models\.js',?\r?\n/m, '');
    fs.writeFileSync(nativePath, nativeWithoutCustomModels, 'utf8');
    const missingCustomModelsRun = spawnSync(process.execPath, ['scripts/check-release-manifest.js'], {
      cwd: manifestTmp,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(missingCustomModelsRun.status, 1);
    assert.match(missingCustomModelsRun.stderr, /custom-models\.js/);

    fs.copyFileSync(path.join(rootDir, 'lib', 'native-plugin-installer.js'), nativePath);
    const nativeWithoutCli = fs.readFileSync(nativePath, 'utf8').replace(/^\s*'cli\.js',?\r?\n/m, '');
    fs.writeFileSync(nativePath, nativeWithoutCli, 'utf8');
    const missingStaticDepRun = spawnSync(process.execPath, ['scripts/check-release-manifest.js'], {
      cwd: manifestTmp,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true
    });
    assert.equal(missingStaticDepRun.status, 1);
    assert.match(missingStaticDepRun.stderr, /Missing static runtime dependency in NATIVE_PLUGIN_FILES: cli\.js/);
  } finally {
    fs.rmSync(manifestTmp, { recursive: true, force: true });
  }
});

test('R10-09: loadPricingLedger filters non-plain dirty entries, SQLite hot path prunes excess speed samples and syncs throttled account partitions', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro4-r10-09-'));
  try {
    const dirtyDir = path.join(tmpDir, 'dirty-json');
    fs.mkdirSync(dirtyDir, { recursive: true });
    const dirtyLedgerPath = collector.getPricingLedgerPath(dirtyDir);
    fs.writeFileSync(dirtyLedgerPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-25T00:00:00Z',
      calls: {
        validCall: { callId: 'validCall', model: 'gemini-3-pro', inputTokens: 100, outputTokens: 20, totalTokens: 120, date: '2026-12-25' },
        nullEntry: null,
        stringEntry: 'corrupt-string',
        numberEntry: 12345,
        arrayEntry: ['not', 'an', 'object']
      }
    }), 'utf8');
    const loadedDirty = collector.loadPricingLedger(dirtyDir, { disableSqlite: true });
    assert.deepEqual(Object.keys(loadedDirty.calls), ['validCall']);

    const sqlDir = path.join(tmpDir, 'sqlite-hot');
    fs.mkdirSync(sqlDir, { recursive: true });
    collector.resetSqlitePartitionSyncThrottleForTest();
    const scopeA = 'acct_aaaaaaaaaaaaaaaa';
    const scopeB = 'acct_bbbbbbbbbbbbbbbb';
    const partDir = path.join(sqlDir, 'account_ledgers');

    const r1 = collector.recordModelCalls([
      {
        callId: 'sql-call-a1',
        cascadeId: 'cas-a',
        model: 'claude-sonnet-4-5',
        modelExactId: 'claude-sonnet-4-5',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        date: '2026-12-25',
        timestamp: 1766620801000,
        durationSec: 2,
        tps: 25,
        accountScopeKey: scopeA,
        accountAttributionConfidence: 'explicit_account_email',
        accountEmail: 'a@example.com'
      },
      {
        callId: 'sql-call-b1',
        cascadeId: 'cas-b',
        model: 'claude-sonnet-4-5',
        modelExactId: 'claude-sonnet-4-5',
        inputTokens: 120,
        outputTokens: 60,
        totalTokens: 180,
        date: '2026-12-25',
        timestamp: 1766620802000,
        durationSec: 2,
        tps: 30,
        accountScopeKey: scopeB,
        accountAttributionConfidence: 'explicit_account_email',
        accountEmail: 'b@example.com'
      }
    ], {
      agDir: sqlDir,
      useSqlite: true,
      maxSpeedSamplesPerModel: 3,
      partitionSyncThrottleMs: 60000
    });
    assert.equal(r1.ok, true, r1.error);
    assert.equal(fs.existsSync(path.join(partDir, `${scopeA}.json`)), true);
    assert.equal(fs.existsSync(path.join(partDir, `${scopeB}.json`)), true);
    const partA1 = JSON.parse(fs.readFileSync(path.join(partDir, `${scopeA}.json`), 'utf8'));
    assert.deepEqual(Object.keys(partA1.calls), ['sql-call-a1']);

    const r2 = collector.recordModelCalls([
      {
        callId: 'sql-call-a2',
        cascadeId: 'cas-a',
        model: 'claude-sonnet-4-5',
        modelExactId: 'claude-sonnet-4-5',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        date: '2026-12-25',
        timestamp: 1766620803000,
        durationSec: 2,
        tps: 31,
        accountScopeKey: scopeA,
        accountAttributionConfidence: 'explicit_account_email',
        accountEmail: 'a@example.com'
      }
    ], {
      agDir: sqlDir,
      useSqlite: true,
      maxSpeedSamplesPerModel: 3,
      partitionSyncThrottleMs: 60000
    });
    assert.equal(r2.ok, true, r2.error);
    const partA2Throttled = JSON.parse(fs.readFileSync(path.join(partDir, `${scopeA}.json`), 'utf8'));
    assert.equal(Object.keys(partA2Throttled.calls).length, 1);

    const r3 = collector.recordModelCalls([
      {
        callId: 'sql-call-a3',
        cascadeId: 'cas-a',
        model: 'claude-sonnet-4-5',
        modelExactId: 'claude-sonnet-4-5',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        date: '2026-12-25',
        timestamp: 1766620804000,
        durationSec: 2,
        tps: 32,
        accountScopeKey: scopeA,
        accountAttributionConfidence: 'explicit_account_email',
        accountEmail: 'a@example.com'
      },
      {
        callId: 'sql-call-a4',
        cascadeId: 'cas-a',
        model: 'claude-sonnet-4-5',
        modelExactId: 'claude-sonnet-4-5',
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        date: '2026-12-25',
        timestamp: 1766620805000,
        durationSec: 2,
        tps: 33,
        accountScopeKey: scopeA,
        accountAttributionConfidence: 'explicit_account_email',
        accountEmail: 'a@example.com'
      }
    ], {
      agDir: sqlDir,
      useSqlite: true,
      maxSpeedSamplesPerModel: 3,
      partitionSyncThrottleMs: 0
    });
    assert.equal(r3.ok, true, r3.error);

    assert.equal(fs.existsSync(path.join(partDir, `${scopeB}.json`)), true);
    const partA3Synced = JSON.parse(fs.readFileSync(path.join(partDir, `${scopeA}.json`), 'utf8'));
    assert.deepEqual(Object.keys(partA3Synced.calls).sort(), ['sql-call-a1', 'sql-call-a2', 'sql-call-a3', 'sql-call-a4']);

    const fullSqliteLedger = collector.loadPricingLedger(sqlDir, { useSqlite: true });
    const withActiveSpeed = Object.entries(fullSqliteLedger.calls)
      .filter(([, rec]) => rec && (rec.tps != null || rec.durationSec != null))
      .map(([k]) => k)
      .sort();
    assert.deepEqual(withActiveSpeed, ['sql-call-a2', 'sql-call-a3', 'sql-call-a4']);
    assert.equal(fullSqliteLedger.calls['sql-call-a1'].tps, undefined);
    assert.equal(fullSqliteLedger.calls['sql-call-a1'].speedArchive.tps, 25);
    assert.equal(fullSqliteLedger.calls['sql-call-b1'].tps, undefined);
    assert.equal(fullSqliteLedger.calls['sql-call-b1'].speedArchive.tps, 30);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
