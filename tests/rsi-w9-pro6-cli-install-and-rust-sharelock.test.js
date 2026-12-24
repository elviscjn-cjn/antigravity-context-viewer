'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const cp = require('node:child_process');

const cli = require('../cli');
const installMod = require('../lib/install');
const { builtinAsar } = require('../lib/asar-engine');

const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempDir(prefix = 'acv-r9-pro6-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildMinimalCleanAsar(destAsarPath) {
  const srcDir = makeTempDir('acv-r9-asar-src-');
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(srcDir, 'package.json'),
      JSON.stringify({ name: 'antigravity', version: '2.36.0' }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(srcDir, 'dist', 'utils.js'),
      [
        '"use strict";',
        'function setupNodeWrapper(env) {',
        '  return env;',
        '}',
        'function createWindow(url, storageManager, options) {',
        '  void win.loadURL(url);',
        '}'
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(srcDir, 'dist', 'preload.js'),
      '"use strict";\nconst electron_1 = require("electron");\n',
      'utf8'
    );
    return builtinAsar.createPackageWithOptions(srcDir, destAsarPath, {});
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

test('R9-01: cli.js preserves shebang, includes --target-pid & --proxy-script, splits --flag=value, last-wins duplicates, and rejects flag-as-value with missing_flag_value', (t) => {
  const cliSource = fs.readFileSync(path.join(REPO_ROOT, 'cli.js'), 'utf8');
  assert.ok(cliSource.startsWith('#!/usr/bin/env node\n') || cliSource.startsWith('#!/usr/bin/env node\r\n'));

  assert.equal(cli.CLI_VALUE_FLAGS.has('--target-pid'), true);
  assert.equal(cli.CLI_VALUE_FLAGS.has('--proxy-script'), true);

  const pStatusline = cli.parseCliArgs(['statusline', '--target-pid=43210', '--state-dir=/tmp/a', '--state-dir=/tmp/b']);
  assert.equal(pStatusline.showHelp, false);
  assert.equal(pStatusline.cmd, 'statusline');
  assert.equal(cli.getParsedFlagValue(pStatusline, '--target-pid'), '43210');
  assert.equal(cli.getParsedFlagValue(pStatusline, '--state-dir'), '/tmp/b');

  const pInstallCli = cli.parseCliArgs(['install-cli', '--proxy-script', '/opt/a.cmd', '--proxy-script=/opt/b.cmd']);
  assert.equal(pInstallCli.showHelp, false);
  assert.equal(pInstallCli.cmd, 'install-cli');
  assert.equal(cli.getParsedFlagValue(pInstallCli, '--proxy-script'), '/opt/b.cmd');

  const pEqWithEqualsInVal = cli.parseCliArgs(['proxy:enable', '--proxy-url=http://u:p=1@127.0.0.1:7890']);
  assert.equal(pEqWithEqualsInVal.showHelp, false);
  assert.equal(cli.getParsedFlagValue(pEqWithEqualsInVal, '--proxy-url'), 'http://u:p=1@127.0.0.1:7890');

  const pAliasLastWins = cli.parseCliArgs(['launch-cli', '-a', 'first@example.com', '--account=second@example.com']);
  assert.equal(pAliasLastWins.showHelp, false);
  assert.equal(cli.getParsedFlagValue(pAliasLastWins, '--account', '-a'), 'second@example.com');

  const pMissingNextIsFlag = cli.parseCliArgs(['install', '--state-dir', '--force']);
  assert.equal(pMissingNextIsFlag.showHelp, true);
  assert.equal(pMissingNextIsFlag.exitCode, 1);
  assert.equal(pMissingNextIsFlag.reason, 'missing_flag_value');
  assert.equal(pMissingNextIsFlag.unknownArg, '--state-dir');

  const pMissingEqEmpty = cli.parseCliArgs(['status', '--port=']);
  assert.equal(pMissingEqEmpty.showHelp, true);
  assert.equal(pMissingEqEmpty.reason, 'missing_flag_value');
  assert.equal(pMissingEqEmpty.unknownArg, '--port');

  const pMissingTail = cli.parseCliArgs(['install', '--port']);
  assert.equal(pMissingTail.showHelp, true);
  assert.equal(pMissingTail.reason, 'missing_value');
  assert.equal(pMissingTail.unknownArg, '--port');

  const scratchCwd = makeTempDir('acv-r901-cwd-');
  t.after(() => fs.rmSync(scratchCwd, { recursive: true, force: true }));
  const childRes = cp.spawnSync(process.execPath, [path.join(REPO_ROOT, 'cli.js'), 'install', '--state-dir', '--force'], {
    cwd: scratchCwd,
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, AG_METER_TEST_MODE: '1' }
  });
  assert.equal(childRes.status, 1);
  assert.match(childRes.stderr, /missing_flag_value/);
  assert.equal(fs.existsSync(path.join(scratchCwd, '--force')), false);
});

test('R9-02: runMacDockLauncher reads runtimeI18nActive without 6000ms timeout and runLiveCommand injects Chinese runtime i18n', async (t) => {
  const stateDir = makeTempDir('acv-r902-dock-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(stateDir, 'modules.json'),
    JSON.stringify({ modules: { chinese: { enabled: true, language: 'zh-CN' } } }, null, 2),
    'utf8'
  );

  assert.equal(cli.isLiveRuntimeI18nActive({ runtimeI18nActive: true }), true);
  assert.equal(cli.isLiveRuntimeI18nActive({ runtimeI18nActive: false, i18nActive: true }), false);
  assert.equal(cli.isLiveRuntimeI18nActive({ i18nActive: true }), true);
  assert.equal(cli.isLiveRuntimeI18nActive(null), false);

  let runLiveCalls = 0;
  const startedAt = Date.now();
  const dockExisting = await cli.runMacDockLauncher(null, { port: 58321 }, {
    platform: 'darwin',
    stateDir,
    ensureWatcher: false,
    mountWaitMs: 4000,
    _activateHost: () => {},
    _queryLiveWindow: async () => ({
      running: true,
      pageFound: true,
      cdpPort: 58321,
      active: true,
      runtimeI18nActive: true
    }),
    _runLiveCommand: async () => {
      runLiveCalls++;
      return { ok: true };
    }
  });
  const elapsedExisting = Date.now() - startedAt;
  assert.equal(dockExisting.ok, true);
  assert.equal(dockExisting.i18nActive, true);
  assert.equal(runLiveCalls, 0);
  assert.ok(elapsedExisting < 1000);

  let pollCount = 0;
  const launchStart = Date.now();
  const dockLaunched = await cli.runMacDockLauncher(null, { port: 58325 }, {
    platform: 'darwin',
    stateDir,
    ensureWatcher: false,
    mountWaitMs: 6000,
    mountPollMs: 10,
    _hostTarget: { platform: 'darwin', appBundlePath: '/Applications/Antigravity.app', execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    _isHostRunning: async () => false,
    _isPortFree: async () => true,
    _launchHost: async () => ({ launchMethod: 'direct_binary', pid: 1001 }),
    _activateHost: () => {},
    _queryLiveWindow: async () => {
      pollCount++;
      if (pollCount === 1) return { running: false, pageFound: false };
      return {
        running: true,
        pageFound: true,
        cdpPort: 58325,
        active: true,
        runtimeI18nActive: true
      };
    },
    _runLiveCommand: async () => {
      runLiveCalls++;
      return { ok: true };
    }
  });
  const elapsedLaunch = Date.now() - launchStart;
  assert.equal(dockLaunched.ok, true);
  assert.equal(dockLaunched.mounted, true);
  assert.equal(dockLaunched.i18nActive, true);
  assert.equal(runLiveCalls, 0);
  assert.ok(elapsedLaunch < 1500);

  let i18nCalls = 0;
  let capturedI18nOpts = null;
  const liveRes = await cli.runLiveCommand(
    {
      port: 58326,
      stateDir,
      _queryLiveWindow: async () => ({ running: true, cdpEnabled: true, pageFound: true, cdpPort: 58326, origin: 'https://127.0.0.1:1', origins: ['https://127.0.0.1:1'] }),
      _ensureBridge: async () => ({ ready: true, liveInfo: { port: 58399, token: 't', origin: 'https://127.0.0.1:1' }, backendSource: 'live-host' }),
      _hotInject: async () => ({ ok: true, injectedCount: 1, windowCount: 1 })
    },
    null,
    {
      source: 'cli-launcher',
      _injectRuntimeI18n: async (opts) => {
        i18nCalls++;
        capturedI18nOpts = opts;
        return { ok: true, injectedCount: 1, skippedCount: 0, targetCount: 1 };
      }
    }
  );
  assert.equal(liveRes.ok, true);
  assert.equal(i18nCalls, 1);
  assert.equal(liveRes.runtimeI18n?.ok, true);
  assert.equal(capturedI18nOpts?.port, 58326);
  assert.equal(capturedI18nOpts?.chineseConfig?.shouldInject, true);
});

test('R9-02: statusline parses chunked nested-brace JSON up to 64KB and rejects oversized payloads safely', async () => {
  assert.equal(cli.STATUSLINE_STDIN_MAX_BYTES, 64 * 1024);

  const nestedPayload = {
    workspace: {
      current_dir: 'C:\\work\\{nested}\\project',
      meta: { branch: 'main', flags: { strict: true } }
    },
    model: {
      id: 'gemini-4-neon',
      display_name: 'Gemini Neon'
    },
    pad: 'a'.repeat(5000),
    session_id: 'sess-nested-64k'
  };
  const serialized = JSON.stringify(nestedPayload);
  const stream = new PassThrough();
  const readPromise = cli.readStatuslineStdinJson(stream, { maxBytes: cli.STATUSLINE_STDIN_MAX_BYTES, timeoutMs: 500 });
  stream.write(serialized.slice(0, serialized.indexOf('}') + 1));
  await new Promise((r) => setTimeout(r, 15));
  stream.write(serialized.slice(serialized.indexOf('}') + 1, 2500));
  await new Promise((r) => setTimeout(r, 15));
  stream.write(serialized.slice(2500));
  const parsed = await readPromise;
  assert.deepEqual(parsed, nestedPayload);

  const oversizedStream = new PassThrough();
  const oversizedPromise = cli.readStatuslineStdinJson(oversizedStream, { maxBytes: cli.STATUSLINE_STDIN_MAX_BYTES, timeoutMs: 200 });
  oversizedStream.write('{"big":"' + 'x'.repeat(65 * 1024) + '"}');
  oversizedStream.end();
  const oversizedResult = await oversizedPromise;
  assert.equal(oversizedResult, null);

  const slTmp = makeTempDir('acv-r902-sl-');
  try {
    const slProc = cp.spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'cli.js'), 'statusline', '--target-pid=987654', `--state-dir=${slTmp}`, `--ag-dir=${slTmp}`, `--cli-dir=${slTmp}`],
      {
        input: serialized,
        encoding: 'utf8',
        timeout: 10000,
        env: { ...process.env, AG_METER_TEST_MODE: '1' }
      }
    );
    assert.equal(slProc.status, 0, slProc.stderr);
    const { getProcessSessionBinding } = require('../lib/meter-cli-companion');
    const bound = getProcessSessionBinding(987654, { stateDir: slTmp });
    assert.equal(bound?.sessionId, 'sess-nested-64k');
  } finally {
    fs.rmSync(slTmp, { recursive: true, force: true });
  }
});

test('R9-02: detached spawn helpers attach null-safe error listener without crashing on async ENOENT/EACCES', async (t) => {
  const stateDir = makeTempDir('acv-r902-spawn-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const captured = [];
  const makeErrorChild = (code) => () => {
    const child = new EventEmitter();
    child.pid = 54321;
    child.unref = () => {};
    setImmediate(() => {
      const err = new Error(`mock ${code}`);
      err.code = code;
      child.emit('error', err);
    });
    return child;
  };

  const relaunchRes = cli.relaunchTargetHostAfterRecovery(path.join(stateDir, 'missing.exe'), {
    _spawn: makeErrorChild('ENOENT'),
    onSpawnError: (err) => captured.push({ where: 'relaunch', code: err.code })
  });
  assert.equal(relaunchRes.ok, true);

  const dockRes = await cli.runMacDockLauncher(null, { port: 58330 }, {
    platform: 'darwin',
    stateDir,
    ensureWatcher: true,
    _spawnWatch: makeErrorChild('EACCES'),
    onSpawnError: (err) => captured.push({ where: 'dock-watch', code: err.code }),
    _activateHost: () => {},
    _queryLiveWindow: async () => ({
      running: true,
      pageFound: true,
      cdpPort: 58330,
      active: true,
      runtimeI18nActive: true
    })
  });
  assert.equal(dockRes.ok, true);

  const minimalObj = cli.attachDetachedSpawnSafely({ pid: 99, unref() {} });
  assert.equal(minimalObj.pid, 99);
  assert.equal(cli.attachDetachedSpawnSafely(null), null);

  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(
    captured.sort((a, b) => a.where.localeCompare(b.where)),
    [
      { where: 'dock-watch', code: 'EACCES' },
      { where: 'relaunch', code: 'ENOENT' }
    ]
  );
});

test('R9-03: install target-dir writability probe short-circuits EROFS/EACCES before unpack and distinguishes file lock', async (t) => {
  const tmpDir = makeTempDir('acv-r903-probe-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const asarPath = path.join(tmpDir, 'app.asar');
  const stateDir = path.join(tmpDir, 'state');
  await buildMinimalCleanAsar(asarPath);

  for (const errCode of ['EROFS', 'EACCES']) {
    let copyCalled = false;
    const readOnlyRawFs = new Proxy(fs, {
      get(target, prop) {
        if (prop === 'writeFileSync') {
          return (p, ...rest) => {
            if (String(p).includes('.ag-write-probe-')) {
              const e = new Error(`${errCode}: read-only target dir`);
              e.code = errCode;
              throw e;
            }
            return target.writeFileSync(p, ...rest);
          };
        }
        if (prop === 'copyFileSync') {
          return (...args) => {
            copyCalled = true;
            return target.copyFileSync(...args);
          };
        }
        const v = target[prop];
        return typeof v === 'function' ? v.bind(target) : v;
      }
    });

    await assert.rejects(
      () => installMod.install({ path: asarPath, stateDir, noHotInject: true, _rawFs: readOnlyRawFs }),
      (err) => {
        assert.equal(err.code, errCode);
        assert.equal(err.targetDirReadOnly, true);
        assert.equal(err.asarLocked, false);
        assert.match(err.message, /无盘降级指引/);
        assert.match(err.message, /node cli\.js live/);
        return true;
      }
    );
    assert.equal(copyCalled, false);
  }
});

test('R9-03: installation.json and 64-entry LRU .new-doc-script-ids.json write atomically, postLiveHttpJson uses Buffer.concat, and explicit options ignore process.argv', async (t) => {
  const tmpDir = makeTempDir('acv-r903-atomic-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let map = {};
  for (let i = 1; i <= 70; i++) {
    map = installMod.pruneNewDocScriptIdsMap(map, `target-${i}`, [`id-${i}`], 64);
  }
  assert.equal(Object.keys(map).length, 64);
  assert.equal(map['target-1'], undefined);
  assert.equal(map['target-6'], undefined);
  assert.deepEqual(map['target-7'], ['id-7']);
  assert.deepEqual(map['target-70'], ['id-70']);

  map = installMod.pruneNewDocScriptIdsMap(map, 'target-7', ['id-7-refreshed'], 64);
  map = installMod.pruneNewDocScriptIdsMap(map, 'target-71', ['id-71'], 64);
  assert.equal(Object.keys(map).length, 64);
  assert.deepEqual(map['target-7'], ['id-7-refreshed']);
  assert.equal(map['target-8'], undefined);

  const atomicTarget = path.join(tmpDir, 'nested', 'installation.json');
  installMod.writeFileAtomicallySync(atomicTarget, JSON.stringify({ ok: true, seq: 1 }), 'utf8');
  assert.equal(JSON.parse(fs.readFileSync(atomicTarget, 'utf8')).seq, 1);
  const leftovers = fs.readdirSync(path.dirname(atomicTarget)).filter((f) => f.endsWith('.tmp'));
  assert.equal(leftovers.length, 0);

  const installSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'install.js'), 'utf8');
  assert.equal(installSrc.includes('fs.writeFileSync(manifestPath'), false);
  assert.equal(installSrc.includes('fs.writeFileSync(idStoreFile'), false);

  const payloadObj = { ok: true, label: '中文多字节边界测试🚀', backendVersion: '1.1.35' };
  const payloadBuf = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const splitAt = payloadBuf.indexOf(Buffer.from('中', 'utf8')) + 1;
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write(payloadBuf.subarray(0, splitAt));
    setTimeout(() => {
      res.end(payloadBuf.subarray(splitAt));
    }, 10);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const srvPort = srv.address().port;

  const jsonRes = await installMod.postLiveHttpJson(srvPort, 'tok-1', '/runtime-info', 'https://127.0.0.1:1', {}, 2500);
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.label, payloadObj.label);

  const asarPath = path.join(tmpDir, 'app.asar');
  const stateDir = path.join(tmpDir, 'state-argv');
  await buildMinimalCleanAsar(asarPath);
  const savedArgv = process.argv.slice();
  process.argv = [
    process.execPath,
    'script.js',
    '--enable-chinese',
    '--enable-proxy',
    '--proxy-url',
    'http://127.0.0.1:9999',
    '--pure-meter-only'
  ];
  try {
    const manifest = await installMod.install({
      path: asarPath,
      stateDir,
      noHotInject: true,
      skipGuardRefresh: true,
      skipPluginRegistration: true
    });
    assert.equal(manifest.enabledModules.includes('chinese'), false);
    assert.equal(manifest.enabledModules.includes('proxy'), false);
    const savedCfg = JSON.parse(fs.readFileSync(path.join(stateDir, 'modules.json'), 'utf8'));
    assert.equal(savedCfg.modules.chinese.enabled, false);
    assert.equal(savedCfg.modules.proxy.enabled, false);
    assert.notEqual(savedCfg.modules.proxy.proxyUrl, 'http://127.0.0.1:9999');
  } finally {
    process.argv = savedArgv;
  }
});

test('R9-05 & R9-06: acv-native Rust source enforces share_mode(0x7), open_rb_nofollow in attach, checked TIFF math, 16MiB bounded reader, and nudge 1-byte lookback', () => {
  const readRs = (rel) => fs.readFileSync(path.join(REPO_ROOT, 'native', 'acv-native', 'src', rel), 'utf8');

  const fsguardRs = readRs('fsguard.rs');
  assert.match(fsguardRs, /FILE_SHARE_ALL:\s*u32\s*=\s*0x7/);
  assert.match(fsguardRs, /\.share_mode\(FILE_SHARE_ALL\)/);

  const attachModRs = readRs(path.join('attach', 'mod.rs'));
  assert.match(attachModRs, /open_rb_nofollow\(path\)/);
  assert.equal(attachModRs.includes('fs::metadata(path)'), false);
  assert.equal(attachModRs.includes('fs::read(path)'), false);

  const attachImgRs = readRs(path.join('attach', 'image.rs'));
  assert.match(attachImgRs, /open_rb_nofollow\(path\)/);
  assert.equal(attachImgRs.includes('File::open(path)'), false);
  assert.match(attachImgRs, /\.checked_mul\(12\)/);
  assert.match(attachImgRs, /\.checked_mul\(20\)/);
  assert.match(attachImgRs, /\.checked_add\(/);

  const attachPdfRs = readRs(path.join('attach', 'pdf.rs'));
  assert.match(attachPdfRs, /open_rb_nofollow\(path\)/);
  assert.equal(attachPdfRs.includes('fs::read(path)'), false);

  const scanRs = readRs(path.join('hook', 'rehydrate', 'scan.rs'));
  assert.match(scanRs, /MAX_LINE_BYTES:\s*usize\s*=\s*16\s*\*\s*1024\s*\*\s*1024/);
  assert.match(scanRs, /DEADLINE_CHECK_BYTES:\s*usize\s*=\s*64\s*\*\s*1024/);
  assert.match(scanRs, /pub fn read_bounded_line/);
  assert.equal(scanRs.includes('read_until('), false);

  const streamRs = readRs(path.join('hook', 'rehydrate', 'stream.rs'));
  assert.match(streamRs, /read_bounded_line\(/);
  assert.match(streamRs, /BoundedLineRead::Incomplete/);
  assert.equal(streamRs.includes('read_until('), false);

  const nudgeRs = readRs(path.join('hook', 'nudge.rs'));
  assert.match(nudgeRs, /size - tail_bytes - 1/);
  assert.match(nudgeRs, /raw\[0\] == b'\\n'/);
});
