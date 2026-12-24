'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const asarEngine = require('../lib/asar-engine');
const modularInstaller = require('../lib/modular-installer');
const unlock = require('../lib/meter-context-unlock');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createTrackingRawFs() {
  const counts = {
    openSync: 0,
    readSync: 0,
    closeSync: 0,
    writeSync: 0,
    mkdirSync: 0,
    writeFileSync: 0,
    copyFileSync: 0,
    readdirSync: 0,
    readlinkSync: 0,
    statSync: 0,
    existsSync: 0,
    renameSync: 0,
    unlinkSync: 0,
    fsyncSync: 0
  };
  const trackedFs = {
    openSync(...args) { counts.openSync += 1; return fs.openSync(...args); },
    readSync(...args) { counts.readSync += 1; return fs.readSync(...args); },
    closeSync(...args) { counts.closeSync += 1; return fs.closeSync(...args); },
    writeSync(...args) { counts.writeSync += 1; return fs.writeSync(...args); },
    mkdirSync(...args) { counts.mkdirSync += 1; return fs.mkdirSync(...args); },
    writeFileSync(...args) { counts.writeFileSync += 1; return fs.writeFileSync(...args); },
    copyFileSync(...args) { counts.copyFileSync += 1; return fs.copyFileSync(...args); },
    readdirSync(...args) { counts.readdirSync += 1; return fs.readdirSync(...args); },
    readlinkSync(...args) { counts.readlinkSync += 1; return fs.readlinkSync(...args); },
    statSync(...args) { counts.statSync += 1; return fs.statSync(...args); },
    existsSync(...args) { counts.existsSync += 1; return fs.existsSync(...args); },
    readFileSync(...args) { return fs.readFileSync(...args); },
    renameSync(...args) { counts.renameSync += 1; return fs.renameSync(...args); },
    unlinkSync(...args) { counts.unlinkSync += 1; return fs.unlinkSync(...args); },
    fsyncSync(...args) { counts.fsyncSync += 1; return fs.fsyncSync(...args); }
  };
  return { trackedFs, counts };
}

function createMockGoBinary() {
  const buf = Buffer.alloc(1024 * 64, 0);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c);

  const pe = 0x80;
  buf.write('PE\0\0', pe, 'ascii');
  buf.writeUInt16LE(0x8664, pe + 4);
  buf.writeUInt16LE(1, pe + 6);
  buf.writeUInt32LE(0x67101122, pe + 8);
  buf.writeUInt16LE(0xf0, pe + 20);

  const opt = pe + 24;
  buf.writeBigUInt64LE(0x140000000n, opt + 24);
  buf.writeUInt32LE(0x10000, opt + 56);

  const sect = opt + 0xf0;
  buf.write('.text\0\0\0', sect, 'ascii');
  buf.writeUInt32LE(0x1000, sect + 8);
  buf.writeUInt32LE(0x1000, sect + 12);
  buf.writeUInt32LE(0xe000, sect + 16);
  buf.writeUInt32LE(0x200, sect + 20);

  const textOff = 0x200;
  const clampOrig = Buffer.from('81fa00e80300be00e803000f42f2', 'hex');
  const defOrig = Buffer.from('c7400c00e80300', 'hex');

  const fn3aOff = textOff + 0x100;
  buf.set(clampOrig, fn3aOff + 0x20);
  buf.set(defOrig, fn3aOff + 0x60);

  const fn3bOff = textOff + 0x300;
  const callDisp = 0x500 - (0x300 + 0x10 + 5);
  buf[fn3bOff + 0x10] = 0xe8;
  buf.writeInt32LE(callDisp, fn3bOff + 0x11);
  buf[fn3bOff + 0x15] = 0x84;
  buf[fn3bOff + 0x16] = 0xc0;
  buf[fn3bOff + 0x17] = 0x75;
  buf[fn3bOff + 0x18] = 0x08;

  const pclnBase = 0x1000;
  buf.set(Buffer.from([0xf1, 0xff, 0xff, 0xff, 0x00, 0x00]), pclnBase);
  buf[pclnBase + 6] = 1;
  buf[pclnBase + 7] = 8;
  buf.writeBigUInt64LE(1005n, pclnBase + 8);
  buf.writeBigUInt64LE(0x80n, pclnBase + 32);
  buf.writeBigUInt64LE(0x400n, pclnBase + 64);

  const fnstart = pclnBase + 0x80;
  const name1 = 'cortex/utils.GetCheckpointConfig\0';
  const name2 = 'cortex/config.applyFeatureProviderCheckpointOverrideConfig\0';
  const name3 = 'cortex/config.selectCheckpointExperimentKey\0';
  buf.write(name1, fnstart, 'ascii');
  buf.write(name2, fnstart + name1.length, 'ascii');
  buf.write(name3, fnstart + name1.length + name2.length, 'ascii');

  const pclnArray = pclnBase + 0x400;
  const recBase = pclnBase + 0x800;

  buf.writeUInt32LE(0x100, pclnArray + 0);
  buf.writeUInt32LE(0x400, pclnArray + 4);
  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeInt32LE(0, recBase + 0);
  buf.writeInt32LE(0, recBase + 4);

  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeUInt32LE(0x420, pclnArray + 12);
  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeInt32LE(0, recBase + 0x20);
  buf.writeInt32LE(name1.length, recBase + 0x24);

  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeUInt32LE(0x440, pclnArray + 20);
  buf.writeUInt32LE(0x700, pclnArray + 24);
  buf.writeInt32LE(0, recBase + 0x40);
  buf.writeInt32LE(name1.length + name2.length, recBase + 0x44);

  return buf;
}

test('R17-03A: builtinAsar 打包、解包与流式哈希校验统一走注入 _rawFs', async (t) => {
  const root = makeTempDir('rsi-w17-asar-rawfs-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const srcDir = path.join(root, 'nested.asar', 'src');
  const distDir = path.join(srcDir, 'dist');
  const unpackedDir = path.join(srcDir, 'native');
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(unpackedDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'demo', version: '2.43.1' }), 'utf8');
  fs.writeFileSync(path.join(distDir, 'utils.js'), 'exports.ok = true;\n', 'utf8');
  fs.writeFileSync(path.join(unpackedDir, 'bin.dat'), Buffer.from('unpacked-payload-1234'));

  const outAsar = path.join(root, 'out', 'app.asar');
  const packTracker = createTrackingRawFs();
  await asarEngine.builtinAsar.createPackageWithOptions(srcDir, outAsar, {
    _rawFs: packTracker.trackedFs,
    unpackedPaths: new Set(['native/bin.dat'])
  });

  assert.ok(fs.existsSync(outAsar));
  assert.ok(fs.existsSync(path.join(outAsar + '.unpacked', 'native', 'bin.dat')));
  assert.ok(packTracker.counts.readdirSync >= 3);
  assert.ok(packTracker.counts.openSync >= 6);
  assert.ok(packTracker.counts.readSync >= 4);
  assert.ok(packTracker.counts.closeSync >= 6);
  assert.ok(packTracker.counts.copyFileSync >= 1);
  assert.ok(packTracker.counts.renameSync >= 1);

  const extractDir = path.join(root, 'extracted.asar', 'tree');
  const extractTracker = createTrackingRawFs();
  asarEngine.builtinAsar.extractAll(outAsar, extractDir, {
    _rawFs: extractTracker.trackedFs
  });

  assert.equal(fs.readFileSync(path.join(extractDir, 'dist', 'utils.js'), 'utf8'), 'exports.ok = true;\n');
  assert.equal(fs.readFileSync(path.join(extractDir, 'native', 'bin.dat'), 'utf8'), 'unpacked-payload-1234');
  assert.ok(extractTracker.counts.mkdirSync >= 3);
  assert.ok(extractTracker.counts.writeFileSync >= 2);
  assert.ok(extractTracker.counts.copyFileSync >= 1);
  assert.ok(extractTracker.counts.openSync >= 2);
});

test('R17-03A: resolveAsarTarget 全部路径分支将 platform 透传至 computeAsarTargetKey', (t) => {
  const root = makeTempDir('rsi-w17-asar-platform-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const upperDir = path.join(root, 'UpperHost', 'resources');
  const lowerDir = path.join(root, 'upperhost', 'resources');
  fs.mkdirSync(upperDir, { recursive: true });
  const upperAsar = path.join(upperDir, 'app.asar');
  const lowerAsar = path.join(lowerDir, 'app.asar');
  fs.writeFileSync(upperAsar, Buffer.alloc(32, 1));

  const explicitLinuxUpper = asarEngine.resolveAsarTarget(upperAsar, {
    platform: 'linux',
    useRecordedManifest: false,
    useElectronSelf: false
  });
  const explicitLinuxLower = asarEngine.resolveAsarTarget(lowerAsar, {
    platform: 'linux',
    useRecordedManifest: false,
    useElectronSelf: false
  });
  const explicitWinUpper = asarEngine.resolveAsarTarget(upperAsar, {
    platform: 'win32',
    useRecordedManifest: false,
    useElectronSelf: false
  });
  const explicitWinLower = asarEngine.resolveAsarTarget(lowerAsar, {
    platform: 'win32',
    useRecordedManifest: false,
    useElectronSelf: false
  });

  assert.equal(explicitLinuxUpper.targetKey, asarEngine.computeAsarTargetKey(upperAsar, 'linux'));
  assert.equal(explicitLinuxLower.targetKey, asarEngine.computeAsarTargetKey(lowerAsar, 'linux'));
  assert.notEqual(explicitLinuxUpper.targetKey, explicitLinuxLower.targetKey);
  assert.equal(explicitWinUpper.targetKey, asarEngine.computeAsarTargetKey(upperAsar, 'win32'));
  assert.equal(explicitWinUpper.targetKey, explicitWinLower.targetKey);

  const envLinux = asarEngine.resolveAsarTarget(null, {
    platform: 'linux',
    env: { AG_ASAR_PATH: upperAsar },
    useRecordedManifest: false,
    useElectronSelf: false
  });
  assert.equal(envLinux.source, 'env_ag_asar_path');
  assert.equal(envLinux.targetKey, asarEngine.computeAsarTargetKey(upperAsar, 'linux'));

  const extraLinux = asarEngine.resolveAsarTarget(null, {
    platform: 'linux',
    env: {},
    useRecordedManifest: false,
    useElectronSelf: false,
    extraCandidates: [upperAsar]
  });
  assert.equal(extraLinux.source, 'extra_candidate');
  assert.equal(extraLinux.targetKey, asarEngine.computeAsarTargetKey(upperAsar, 'linux'));

  const hostSelfLinux = asarEngine.resolveAsarTarget(null, {
    platform: 'linux',
    env: {},
    useRecordedManifest: false,
    resourcesPath: upperDir
  });
  assert.equal(hostSelfLinux.source, 'electron_host_self');
  assert.equal(hostSelfLinux.targetKey, asarEngine.computeAsarTargetKey(upperAsar, 'linux'));

  const missingLinux = asarEngine.resolveAsarTarget(path.join(root, 'MissingUpper', 'app.asar'), {
    platform: 'linux',
    useRecordedManifest: false,
    useElectronSelf: false
  });
  assert.equal(missingLinux.ok, false);
  assert.equal(
    missingLinux.targetKey,
    asarEngine.computeAsarTargetKey(path.join(root, 'MissingUpper', 'app.asar'), 'linux')
  );
});

test('R17-03B: modular-installer 直启代理探测超时收敛至 1200ms 且原子写入 launch-proxy-status.json', (t) => {
  const root = makeTempDir('rsi-w17-proxy-atomic-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const code = modularInstaller.generateProxyUtilsCode();
  assert.match(code, /timeout:\s*1200/);
  assert.doesNotMatch(code, /timeout:\s*7000/);
  assert.match(code, /'--max-wait',\s*'900'/);

  const stateDir = path.join(root, 'state-timeout');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
    version: 1,
    modules: { proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:18999', bypassList: 'localhost' } }
  }), 'utf8');

  const writeTargets = [];
  const renamePairs = [];
  const spawnCalls = [];
  const fakeFs = Object.assign({}, fs, {
    writeFileSync(filePath, ...rest) {
      writeTargets.push(String(filePath));
      return fs.writeFileSync(filePath, ...rest);
    },
    renameSync(from, to) {
      renamePairs.push([String(from), String(to)]);
      return fs.renameSync(from, to);
    }
  });
  const fakeCp = {
    spawnSync(cmd, args, opts) {
      spawnCalls.push({ cmd, args, opts });
      const err = new Error('probe timed out');
      err.code = 'ETIMEDOUT';
      return { status: null, stdout: '', stderr: '', error: err };
    }
  };
  const switches = [];
  const fakeElectron = {
    app: {
      commandLine: { appendSwitch: (k, v) => switches.push([k, v]) },
      on: () => {},
      whenReady: () => Promise.resolve()
    },
    session: { defaultSession: { setProxy: async () => {} } }
  };
  const fakeEnv = {
    ...process.env,
    HTTP_PROXY: '',
    HTTPS_PROXY: '',
    ALL_PROXY: '',
    AG_METER_NO_TUN_LAUNCH: '',
    AG_METER_PROXY_BYPASSED: '',
    AG_METER_STATE_DIR: stateDir
  };
  const sandboxGlobal = {};
  const runner = new Function('require', 'process', 'globalThis', '__dirname', 'console', code);
  runner(
    (id) => {
      if (id === 'electron') return fakeElectron;
      if (id === 'fs') return fakeFs;
      if (id === 'child_process') return fakeCp;
      return require(id);
    },
    { ...process, env: fakeEnv, execPath: process.execPath },
    sandboxGlobal,
    path.join(__dirname, '..', 'lib'),
    console
  );

  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].opts.timeout, 1200);
  assert.equal(switches.length, 0);
  assert.equal(fakeEnv.HTTP_PROXY, '');
  assert.equal(sandboxGlobal.__AG_PROXY_BOOT_INFO__.bypassed, true);
  assert.equal(sandboxGlobal.__AG_PROXY_BOOT_INFO__.bypassReason, 'proxy_probe_timeout');

  const statusPath = path.join(stateDir, 'launch-proxy-status.json');
  assert.equal(writeTargets.includes(statusPath), false);
  assert.equal(renamePairs.length, 1);
  assert.equal(renamePairs[0][1], statusPath);
  assert.match(path.basename(renamePairs[0][0]), /^\.launch-proxy-status\.json\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  const statusJson = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  assert.equal(statusJson.bypassed, true);
  assert.equal(statusJson.reason, 'proxy_probe_timeout');
  assert.deepEqual(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')), []);
});

test('R17-03B: cleanUtilsSource 兼容 CRLF、单引号、带参 catch、重命名常量与压缩格式窗口钩子清理', () => {
  const bundledInjected = [
    '"use strict";',
    "try { require('./meter-main').ensureProxyEnvironment(process.env); } catch (e) {}",
    'function setupNodeWrapper(env) {',
    "  try { require('./meter-main').ensureProxyEnvironment(env); } catch (_err) {}",
    '  return env;',
    '}',
    'async function invokeWindowLoadUrl(win, url) {',
    "  try { url = await require('./meter-main').resolveStaleHubUrlBeforeLoad(url, win); } catch (e) {}",
    '  return win.loadURL(url);',
    '}',
    'function createWindow(url, storageManager, options) {',
    '  if (storageManager) globalThis.__agDefaultStorageManager = storageManager; else if (globalThis.__agDefaultStorageManager) storageManager = globalThis.__agDefaultStorageManager;',
    '  const win = new BrowserWindow({',
    "    titleBarStyle: 'hidden',",
    '    autoHideMenuBar: true,',
    '    width: 1200',
    '  });',
    "  try { require('./meter-main').installContextMeter(win); } catch (e) {}",
    '  void loadHubWindowUrl(win, url);',
    '  return win;',
    '}',
    'function focusExisting(wins) {',
    '  wins[0].focus();',
    "  try { require('./meter-main').installContextMeter(wins[0]); require('./meter-main').ensureMeterInjected(wins[0], { force: false, softEvent: true, trigger: 'focus-hook' }); } catch (e) {}",
    '}',
    'function openBundled(port) {',
    "  let _mWin = createWindow(`${c_2.WINDOW_ORIGIN}:${port}/`);try{require('./meter-main').installContextMeter(_mWin);require('./meter-main').ensureMeterInjected(_mWin,{force:true});}catch(err){}",
    '}',
    'function openInlineMenu() {',
    '  return { titleBarStyle: "hidden", autoHideMenuBar: true, frame: false };',
    '}'
  ].join('\r\n');

  const cleaned = modularInstaller.cleanUtilsSource(bundledInjected);
  assert.equal(cleaned.includes('installContextMeter'), false);
  assert.equal(cleaned.includes('ensureMeterInjected'), false);
  assert.equal(cleaned.includes('ensureProxyEnvironment'), false);
  assert.equal(cleaned.includes('resolveStaleHubUrlBeforeLoad'), false);
  assert.equal(cleaned.includes('__agDefaultStorageManager'), false);
  assert.equal(cleaned.includes('autoHideMenuBar'), false);
  assert.equal(cleaned.includes('_mWin'), false);
  assert.ok(cleaned.includes('createWindow(`${c_2.WINDOW_ORIGIN}:${port}/`);'));
  assert.equal(modularInstaller.diagnoseCleanStructure(cleaned).ok, true);
});

test('R17-04 P0: syncExternalContextConfigs 支持 JSONC 解析且非空损坏文件严禁清空覆写', (t) => {
  const homeDir = makeTempDir('rsi-w17-jsonc-safe-');
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }));

  const cfgDir = path.join(homeDir, '.gemini', 'config');
  const cliDir = path.join(homeDir, '.gemini', 'antigravity-cli');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });

  const cfgPath = path.join(cfgDir, 'config.json');
  const cliSettingsPath = path.join(cliDir, 'settings.json');

  const validJsonc = [
    '\uFEFF{',
    '  // user endpoint comment',
    '  "endpoint": "https://example.com/v1/*keep*/",',
    '  /* block comment',
    '     with multiple lines */',
    '  "theme": "obsidian",',
    '  "nested": {',
    '    "arr": [1, 2, 3,],',
    '  },',
    '}'
  ].join('\n');
  fs.writeFileSync(cfgPath, validJsonc, 'utf8');

  const corruptedContent = '{\n  "importantToken": "do-not-wipe",\n  "broken": [1, 2,\n';
  fs.writeFileSync(cliSettingsPath, corruptedContent, 'utf8');

  const readBefore = unlock.readExternalContextConfig({ homeDir });
  assert.equal(readBefore.configContextWindow, null);

  const warnings = [];
  const loggedWarnings = [];
  const synced = unlock.syncExternalContextConfigs('fixed', 512000, {
    homeDir,
    syncConfigFiles: true,
    warnings,
    _warn: (msg) => loggedWarnings.push(msg)
  });

  assert.equal(synced.includes(cfgPath), true);
  assert.equal(synced.includes(cliSettingsPath), false);
  assert.equal(synced.some((p) => p.endsWith('context-mode.json')), true);

  const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.equal(parsedCfg.endpoint, 'https://example.com/v1/*keep*/');
  assert.equal(parsedCfg.theme, 'obsidian');
  assert.deepEqual(parsedCfg.nested.arr, [1, 2, 3]);
  assert.equal(parsedCfg.contextWindow, '512K');

  assert.equal(fs.readFileSync(cliSettingsPath, 'utf8'), corruptedContent);
  assert.ok(warnings.length >= 1);
  assert.ok(loggedWarnings.length >= 1);

  fs.writeFileSync(cfgPath, '{\n  // comment only contextWindow\n  "contextWindow": "900K",\n}\n', 'utf8');
  const readJsoncWindow = unlock.readExternalContextConfig({ homeDir });
  assert.equal(readJsoncWindow.configContextWindow, '900K');

  const commentOnlyContent = '// keep my manual notes\n/* do not overwrite */\n';
  fs.writeFileSync(cfgPath, commentOnlyContent, 'utf8');
  const warnings2 = [];
  const synced2 = unlock.syncExternalContextConfigs('fixed', 900000, {
    homeDir,
    syncConfigFiles: true,
    warnings: warnings2,
    _warn: () => {}
  });
  assert.equal(synced2.includes(cfgPath), false);
  assert.equal(fs.readFileSync(cfgPath, 'utf8'), commentOnlyContent);
  assert.ok(warnings2.length >= 1);
});

test('R17-04: applyUnlock 与 applyUnlockAsync 首次生成 .orig 经随机临时文件 + fsync + 原子 rename 落盘并复用有效备份', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return t.skip('applyUnlock only runs on win32/darwin');
  }
  const root = makeTempDir('rsi-w17-orig-atomic-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const mockBin = createMockGoBinary();
  const origSha = crypto.createHash('sha256').update(mockBin).digest('hex');

  const syncBinPath = path.join(root, 'sync_language_server.exe');
  const syncBackupDir = path.join(root, 'sync-backups');
  fs.writeFileSync(syncBinPath, mockBin);

  let syncFsyncCount = 0;
  const syncRenamedFrom = [];
  const syncRes = unlock.applyUnlock({
    targetPath: syncBinPath,
    backupDir: syncBackupDir,
    mode: 'fixed',
    limitTokens: 512000,
    skipProcessCheck: true,
    _backupWriteOpts: {
      fsyncSync(fd) {
        syncFsyncCount += 1;
        return fs.fsyncSync(fd);
      },
      renameSync(from, to) {
        syncRenamedFrom.push([from, to]);
        return fs.renameSync(from, to);
      }
    }
  });
  assert.equal(syncRes.ok, true, syncRes.error);
  assert.equal(syncFsyncCount, 1);
  assert.equal(syncRenamedFrom.length, 1);
  assert.match(path.basename(syncRenamedFrom[0][0]), /^\..+\.orig\..+\.tmp$/);
  assert.equal(syncRenamedFrom[0][1], syncRes.backupPath);
  assert.equal(fs.readdirSync(syncBackupDir).filter((f) => f.endsWith('.tmp')).length, 0);

  let reuseFsyncCount = 0;
  let reuseRenameCount = 0;
  const reuseSync = unlock.ensureOrigBackupSync(syncRes.backupPath, mockBin, origSha, {
    fsyncSync(fd) {
      reuseFsyncCount += 1;
      return fs.fsyncSync(fd);
    },
    renameSync(from, to) {
      reuseRenameCount += 1;
      return fs.renameSync(from, to);
    }
  });
  assert.equal(reuseSync.ok, true);
  assert.equal(reuseSync.reused, true);
  assert.equal(reuseFsyncCount, 0);
  assert.equal(reuseRenameCount, 0);

  const asyncBinPath = path.join(root, 'async_language_server.exe');
  const asyncBackupDir = path.join(root, 'async-backups');
  fs.writeFileSync(asyncBinPath, mockBin);

  let asyncFsyncCount = 0;
  const asyncRenamedFrom = [];
  const asyncRes = await unlock.applyUnlockAsync({
    targetPath: asyncBinPath,
    backupDir: asyncBackupDir,
    mode: 'dynamic',
    skipProcessCheck: true,
    useMainThread: true,
    _backupWriteOpts: {
      async fsync(fd) {
        asyncFsyncCount += 1;
        fs.fsyncSync(fd);
      },
      async rename(from, to) {
        asyncRenamedFrom.push([from, to]);
        return fs.promises.rename(from, to);
      }
    }
  });
  assert.equal(asyncRes.ok, true, asyncRes.error);
  assert.equal(asyncFsyncCount, 1);
  assert.equal(asyncRenamedFrom.length, 1);
  assert.match(path.basename(asyncRenamedFrom[0][0]), /^\..+\.orig\..+\.tmp$/);
  assert.equal(asyncRenamedFrom[0][1], asyncRes.backupPath);
  assert.equal(fs.readdirSync(asyncBackupDir).filter((f) => f.endsWith('.tmp')).length, 0);

  let asyncReuseFsyncCount = 0;
  let asyncReuseRenameCount = 0;
  const reuseAsync = await unlock.ensureOrigBackupAsync(asyncRes.backupPath, mockBin, origSha, {
    async fsync() {
      asyncReuseFsyncCount += 1;
    },
    async rename(from, to) {
      asyncReuseRenameCount += 1;
      return fs.promises.rename(from, to);
    }
  });
  assert.equal(reuseAsync.ok, true);
  assert.equal(reuseAsync.reused, true);
  assert.equal(asyncReuseFsyncCount, 0);
  assert.equal(asyncReuseRenameCount, 0);
});

test('R17-04: 状态清单读写加文件锁互斥且静态缓存键在 Linux 区分大小写', (t) => {
  const root = makeTempDir('rsi-w17-lock-cache-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const backupDir = path.join(root, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const manifestPath = path.join(backupDir, 'manifest.json');
  const lockPath = `${manifestPath}.lock`;

  unlock.saveManifest({ configuredMode: 'fixed', configuredLimitTokens: 512000 }, backupDir);
  assert.equal(fs.existsSync(lockPath), false);
  const loaded = unlock.loadManifest(backupDir);
  assert.equal(loaded.configuredLimitTokens, 512000);
  assert.equal(fs.existsSync(lockPath), false);

  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, ts: Date.now(), nonce: 'held-lock' }), 'utf8');
  assert.throws(
    () => unlock.saveManifest(
      { configuredMode: 'dynamic' },
      backupDir,
      { lockOptions: { timeoutMs: 80, pollMs: 10, staleMs: 60000 } }
    ),
    /写锁超时/
  );
  fs.unlinkSync(lockPath);

  unlock.saveManifest({ configuredMode: 'dynamic' }, backupDir);
  assert.equal(unlock.loadManifest(backupDir).configuredMode, 'dynamic');
  assert.equal(fs.existsSync(lockPath), false);

  const linuxUpper = unlock.normalizeUnlockStaticCacheKey('/opt/Antigravity/language_server', 'linux');
  const linuxLower = unlock.normalizeUnlockStaticCacheKey('/opt/antigravity/language_server', 'linux');
  assert.notEqual(linuxUpper, linuxLower);

  const winUpper = unlock.normalizeUnlockStaticCacheKey('C:\\Antigravity\\language_server.exe', 'win32');
  const winLower = unlock.normalizeUnlockStaticCacheKey('c:\\antigravity\\language_server.exe', 'win32');
  assert.equal(winUpper, winLower);

  unlock.invalidateUnlockCache();
  const samplePath = path.join(root, 'MixedCase.bin');
  fs.writeFileSync(samplePath, Buffer.from('not-a-valid-pe-binary'));
  const res1 = unlock.analyzeBinary(samplePath, { backupDir, platform: 'linux', skipProcessCheck: true });
  assert.equal(res1.status, 'unsupported');
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 1);
  unlock.invalidateUnlockCache(samplePath.toLowerCase(), 'linux');
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 1);
  unlock.invalidateUnlockCache(samplePath, 'linux');
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 0);
});
