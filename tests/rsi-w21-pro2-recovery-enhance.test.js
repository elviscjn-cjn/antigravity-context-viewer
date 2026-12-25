'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const { install } = require('../lib/install');
const {
  backupHostAsarByVersion,
  recoverHostInstallation,
  reapplySavedEnhanceIfDrifted,
  clearHostRecoveryCacheForTest
} = require('../lib/host-recovery');
const enhance = require('../lib/meter-enhance');

function buildMockEnhancePe64() {
  const imageBase = 0x140000000n;
  const peOff = 0x80;
  const optSize = 0xf0;
  const secOff = peOff + 24 + optSize;
  const rawPtr = 0x400;
  const vAddr = 0x1000;
  const buf = Buffer.alloc(64 * 1024, 0);

  buf.write('MZ', 0, 'ascii');
  buf.writeUInt32LE(peOff, 0x3c);
  buf.write('PE\x00\x00', peOff, 'ascii');
  buf.writeUInt16LE(0x8664, peOff + 4);
  buf.writeUInt16LE(1, peOff + 6);
  buf.writeUInt32LE(0x66000001, peOff + 8);
  buf.writeUInt16LE(optSize, peOff + 20);
  buf.writeUInt16LE(0x20b, peOff + 24);
  buf.writeBigUInt64LE(imageBase, peOff + 24 + 24);
  buf.writeUInt32LE(0x20000, peOff + 24 + 56);

  buf.write('.rdata', secOff, 'ascii');
  buf.writeUInt32LE(0xf000, secOff + 8);
  buf.writeUInt32LE(vAddr, secOff + 12);
  buf.writeUInt32LE(0xf000, secOff + 16);
  buf.writeUInt32LE(rawPtr, secOff + 20);
  buf.writeUInt32LE(0x40000040, secOff + 36);

  const prefix = 'google3/third_party/jetski/prompt/template_provider/templates/';
  const slots = [
    ['system_prompts/identity.tmpl', 'You are Antigravity, an agentic AI coding assistant.'],
    ['system_prompts/guidelines.tmpl', 'Default guidelines '.repeat(80)],
    ['system_prompts/function_call.tmpl', 'Default function call rules '.repeat(80)],
    ['system_prompts/communication_style.tmpl', 'Default communication style '.repeat(120)],
    ['system_prompts/slash_commands.tmpl', 'Slash commands promo text '.repeat(25)],
    ['system_prompts/plugins.tmpl', 'Plugins promo text '.repeat(25)],
    ['system_prompts/artifacts.tmpl', 'Artifacts legacy template '.repeat(25)]
  ];

  let strCursor = rawPtr + 0x100;
  const entries = [];
  for (const [shortName, content] of slots) {
    const fullName = prefix + shortName;
    const nameOff = strCursor;
    buf.write(fullName, nameOff, 'utf8');
    strCursor += Buffer.byteLength(fullName, 'utf8') + 16;

    const dataOff = strCursor;
    buf.write(content, dataOff, 'utf8');
    const dataLen = Buffer.byteLength(content, 'utf8');
    strCursor += dataLen + 16;

    entries.push({
      nameVa: imageBase + BigInt(vAddr + (nameOff - rawPtr)),
      nameLen: BigInt(Buffer.byteLength(fullName, 'utf8')),
      dataVa: imageBase + BigInt(vAddr + (dataOff - rawPtr)),
      dataLen: BigInt(dataLen)
    });
  }

  let tableCursor = ((strCursor + 63) & ~63) + 0x100;
  for (const e of entries) {
    buf.writeBigUInt64LE(e.nameVa, tableCursor);
    buf.writeBigUInt64LE(e.nameLen, tableCursor + 8);
    buf.writeBigUInt64LE(e.dataVa, tableCursor + 16);
    buf.writeBigUInt64LE(e.dataLen, tableCursor + 24);
    tableCursor += 48;
  }

  let titleCursor = tableCursor + 0x100;
  for (const rule of enhance.CHINESE_TITLE_RULES) {
    buf.write(rule.oldText, titleCursor, 'ascii');
    titleCursor += Buffer.byteLength(rule.oldText, 'ascii') + 32;
  }

  return buf;
}

async function createHostAsarFixture(dir, version = '2.43.1', fileName = 'app.asar') {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w21-pro2-asar-'));
  try {
    fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    const utilsContent = [
      '"use strict";',
      'exports.loadHubWindowUrl = loadHubWindowUrl;',
      'async function loadHubWindowUrl(win, targetUrl, options) {',
      '  await win.loadURL(targetUrl);',
      '}',
      'function setupNodeWrapper(env) {',
      '  return env;',
      '}',
      'function createWindow(url, storageManager, options) {',
      '  const windowOptions = { titleBarStyle: "hidden" };',
      '  const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);',
      '  void loadHubWindowUrl(win, url, { skipBootstrapMint });',
      '  return win;',
      '}'
    ].join('\n');
    fs.writeFileSync(path.join(src, 'dist', 'utils.js'), utilsContent, 'utf8');
    fs.writeFileSync(path.join(src, 'dist', 'preload.js'), 'const { contextBridge } = require("electron");\n', 'utf8');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, fileName);
    await builtinAsar.createPackage(src, out);
    return out;
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
  }
}

function spawnManifestLockHolder(manifestPath, holdMs, patchJson) {
  const modulesConfigPath = path.resolve(__dirname, '..', 'lib', 'modules-config.js');
  const storagePath = path.resolve(__dirname, '..', 'lib', 'meter-storage.js');
  const script = [
    'const fs = require("fs");',
    `const { acquireFileLock } = require(${JSON.stringify(modulesConfigPath)});`,
    `const { safeWriteJsonSync } = require(${JSON.stringify(storagePath)});`,
    `const manifestPath = ${JSON.stringify(manifestPath)};`,
    `const patch = ${JSON.stringify(patchJson)};`,
    'const lock = acquireFileLock(manifestPath, 5000, { emptyGraceMs: 1500, maxStaleMs: 30000 });',
    'process.stdout.write("LOCKED\\n");',
    `setTimeout(() => {`,
    '  try {',
    '    const cur = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};',
    '    const next = {',
    '      ...cur,',
    '      ...patch.top,',
    '      backupsByVersion: { ...(cur.backupsByVersion || {}), ...(patch.backupsByVersion || {}) },',
    '      targets: { ...(cur.targets || {}) }',
    '    };',
    '    if (patch.targetPatch) {',
    '      for (const [k, v] of Object.entries(patch.targetPatch)) {',
    '        const prevT = (next.targets[k] && typeof next.targets[k] === "object") ? next.targets[k] : {};',
    '        next.targets[k] = {',
    '          ...prevT,',
    '          ...v,',
    '          ...(prevT.backupsByVersion || v.backupsByVersion ? { backupsByVersion: { ...(prevT.backupsByVersion || {}), ...(v.backupsByVersion || {}) } } : {})',
    '        };',
    '      }',
    '    }',
    '    safeWriteJsonSync(manifestPath, next);',
    '  } finally {',
    '    lock.release();',
    '  }',
    '  process.exit(0);',
    `}, ${Math.max(50, Number(holdMs) || 220)});`
  ].join('\n');

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script], {
      env: { ...process.env, AG_METER_TEST_MODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stderr = '';
    let settled = false;
    const donePromise = new Promise((resExit, rejExit) => {
      child.on('exit', (code) => {
        if (code === 0) resExit();
        else rejExit(new Error(`lock holder exited with code ${code}: ${stderr}`));
      });
      child.on('error', rejExit);
    });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.stdout.on('data', (chunk) => {
      if (!settled && String(chunk).includes('LOCKED')) {
        settled = true;
        resolve({ child, donePromise });
      }
    });
    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`lock holder exited before acquiring lock (code=${code}): ${stderr}`));
      }
    });
  });
}

test('R21-03-1: host-recovery 漂移重补丁与一键恢复显式透传 stateDir，且 meter-enhance 兼容 agDir 兜底零全局逃逸', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r21-03-statedir-'));
  const prevStateDirEnv = process.env.AG_METER_STATE_DIR;
  t.after(() => {
    if (prevStateDirEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDirEnv;
    enhance.invalidateBinaryCache();
    clearHostRecoveryCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const sentinelGlobalDir = path.join(root, 'sentinel-global-state');
  const isolatedStateDir = path.join(root, 'isolated-state');
  const agDirFallbackState = path.join(root, 'agdir-fallback-state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  fs.mkdirSync(sentinelGlobalDir, { recursive: true });
  process.env.AG_METER_STATE_DIR = sentinelGlobalDir;

  const globalCfg = loadModulesConfig({ stateDir: sentinelGlobalDir });
  globalCfg.modules.enhance.promptTier = 0;
  globalCfg.modules.enhance.chineseTitle = false;
  saveModulesConfig(globalCfg, { stateDir: sentinelGlobalDir });
  const globalModulesBefore = fs.readFileSync(path.join(sentinelGlobalDir, 'modules.json'), 'utf8');

  const pePath = path.join(root, 'bin', 'language_server.exe');
  fs.mkdirSync(path.dirname(pePath), { recursive: true });
  fs.writeFileSync(pePath, buildMockEnhancePe64());
  const enhanceTargets = [{ id: 'desktop', label: 'Mock Desktop PE', path: pePath }];

  const agDirApply = await enhance.applyEnhancePatchAsync(
    { promptTier: 2, chineseTitle: true },
    {
      agDir: agDirFallbackState,
      targets: enhanceTargets,
      platform: 'win32',
      arch: 'x64',
      skipProcessCheck: true,
      useMainThread: true
    }
  );
  assert.equal(agDirApply.ok, true);
  assert.equal(fs.existsSync(path.join(agDirFallbackState, 'modules.json')), true);
  const agDirSaved = loadModulesConfig({ stateDir: agDirFallbackState });
  assert.equal(agDirSaved.modules.enhance.promptTier, 2);
  assert.equal(agDirSaved.modules.enhance.chineseTitle, true);
  assert.equal(
    fs.existsSync(path.join(agDirFallbackState, 'backups', 'context-unlock', 'enhance', 'language_server.exe.orig.bak')),
    true
  );
  assert.equal(fs.readFileSync(path.join(sentinelGlobalDir, 'modules.json'), 'utf8'), globalModulesBefore);
  assert.equal(fs.existsSync(path.join(sentinelGlobalDir, 'backups')), false);

  const agDirStatus = await enhance.getEnhanceStatusAsync({
    agDir: agDirFallbackState,
    targets: enhanceTargets,
    platform: 'win32',
    arch: 'x64',
    skipProcessCheck: true,
    useMainThread: true
  });
  assert.equal(agDirStatus.savedConfig?.promptTier, 2);
  assert.equal(agDirStatus.savedConfig?.chineseTitle, true);

  const activeAsar = await createHostAsarFixture(hostDir, '2.43.0');
  const upgradedCleanAsar = await createHostAsarFixture(root, '2.43.1', 'clean-2431.asar');
  await install({
    path: activeAsar,
    stateDir: isolatedStateDir,
    noHotInject: true,
    pureMeterOnly: true,
    skipGuardRefresh: true
  });

  const isoCfg = loadModulesConfig({ stateDir: isolatedStateDir });
  isoCfg.modules.enhance.promptTier = 1;
  isoCfg.modules.enhance.chineseTitle = true;
  saveModulesConfig(isoCfg, { stateDir: isolatedStateDir });

  fs.writeFileSync(pePath, buildMockEnhancePe64());
  enhance.invalidateBinaryCache();

  const driftedRes = await reapplySavedEnhanceIfDrifted({
    stateDir: isolatedStateDir,
    enhanceTargets,
    _platform: 'win32',
    _arch: 'x64'
  });
  assert.equal(driftedRes.ok, true);
  assert.equal(driftedRes.reapplied, true);
  assert.equal(driftedRes.tierDrift, true);
  assert.equal(driftedRes.titleDrift, true);
  assert.equal(loadModulesConfig({ stateDir: isolatedStateDir }).modules.enhance.promptTier, 1);
  assert.equal(loadModulesConfig({ stateDir: isolatedStateDir }).modules.enhance.chineseTitle, true);
  assert.equal(
    fs.existsSync(path.join(isolatedStateDir, 'backups', 'context-unlock', 'enhance', 'language_server.exe.orig.bak')),
    true
  );
  assert.equal(fs.readFileSync(path.join(sentinelGlobalDir, 'modules.json'), 'utf8'), globalModulesBefore);
  assert.equal(fs.existsSync(path.join(sentinelGlobalDir, 'backups')), false);

  fs.copyFileSync(upgradedCleanAsar, activeAsar);
  fs.writeFileSync(pePath, buildMockEnhancePe64());
  enhance.invalidateBinaryCache();
  clearHostRecoveryCacheForTest();

  const recRes = await recoverHostInstallation({
    asarPath: activeAsar,
    stateDir: isolatedStateDir,
    noHotInject: true,
    skipGuardRefresh: true,
    enhanceTargets,
    _platform: 'win32',
    _arch: 'x64'
  });
  assert.equal(recRes.ok, true);
  assert.equal(recRes.action, 'recovered');
  assert.equal(recRes.enhanceRecovery.ok, true);
  assert.equal(loadModulesConfig({ stateDir: isolatedStateDir }).modules.enhance.promptTier, 1);
  assert.equal(loadModulesConfig({ stateDir: isolatedStateDir }).modules.enhance.chineseTitle, true);
  assert.equal(fs.readFileSync(path.join(sentinelGlobalDir, 'modules.json'), 'utf8'), globalModulesBefore);
  assert.equal(fs.existsSync(path.join(sentinelGlobalDir, 'backups')), false);
});

test('R21-03-2: backupHostAsarByVersion 在文件锁内重读最新 installation.json 并字段级增量合并，绝不抹除并发 host-guard 字段', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r21-03-backup-lock-'));
  t.after(() => {
    clearHostRecoveryCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const asarPath = await createHostAsarFixture(hostDir, '2.43.1');
  const targetKey = computeAsarTargetKey(asarPath);
  const manifestPath = path.join(stateDir, 'installation.json');
  fs.mkdirSync(stateDir, { recursive: true });

  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: asarPath,
    version: '2.43.0',
    backupsByVersion: {
      '2.43.0': { backup: path.join(stateDir, 'backups', 'old-2430.asar'), sha256: 'a'.repeat(64) }
    },
    targets: {
      [targetKey]: {
        targetKey,
        installed: asarPath,
        backupsByVersion: {
          '2.43.0': { backup: path.join(stateDir, 'backups', 'old-2430.asar'), sha256: 'a'.repeat(64) }
        }
      }
    }
  }, null, 2), 'utf8');

  const holder = await spawnManifestLockHolder(manifestPath, 240, {
    top: {
      guardHeartbeatAt: '2026-12-25T08:00:00.000Z',
      guardRuntimeStatus: 'healthy_concurrent'
    },
    backupsByVersion: {
      '2.42.9': { backup: path.join(stateDir, 'backups', 'concurrent-2429.asar'), sha256: 'b'.repeat(64) }
    },
    targetPatch: {
      [targetKey]: {
        guardTickCount: 42,
        guardNote: 'written_while_locked'
      },
      other_target_key: {
        targetKey: 'other_target_key',
        installed: path.join(root, 'Other', 'resources', 'app.asar'),
        guardStatus: 'active'
      }
    }
  });

  const t0 = Date.now();
  const res = backupHostAsarByVersion({
    stateDir,
    asarPath,
    hostVersion: '2.43.1'
  });
  const elapsedMs = Date.now() - t0;
  await holder.donePromise;

  assert.equal(res.ok, true);
  assert.ok(elapsedMs >= 150, `应阻塞等待 installation.json.lock 释放 (actual=${elapsedMs}ms)`);
  assert.equal(fs.existsSync(`${manifestPath}.lock`), false);

  const finalManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(finalManifest.guardHeartbeatAt, '2026-12-25T08:00:00.000Z');
  assert.equal(finalManifest.guardRuntimeStatus, 'healthy_concurrent');
  assert.equal(finalManifest.backupsByVersion['2.43.0']?.sha256, 'a'.repeat(64));
  assert.equal(finalManifest.backupsByVersion['2.42.9']?.sha256, 'b'.repeat(64));
  assert.equal(finalManifest.backupsByVersion['2.43.1']?.backup, res.backupPath);
  assert.equal(finalManifest.targets[targetKey].guardTickCount, 42);
  assert.equal(finalManifest.targets[targetKey].guardNote, 'written_while_locked');
  assert.equal(finalManifest.targets[targetKey].backupsByVersion['2.43.0']?.sha256, 'a'.repeat(64));
  assert.equal(finalManifest.targets[targetKey].backupsByVersion['2.43.1']?.backup, res.backupPath);
  assert.equal(finalManifest.targets.other_target_key?.guardStatus, 'active');
});

test('R21-03-3: recoverHostInstallation 收尾更新 installation.json 走文件锁与字段级增量合并，保留并发写入字段', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r21-03-recover-lock-'));
  t.after(() => {
    clearHostRecoveryCacheForTest();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.43.0');
  const clean2431 = await createHostAsarFixture(root, '2.43.1', 'clean-2431.asar');
  const targetKey = computeAsarTargetKey(activeAsar);
  const manifestPath = path.join(stateDir, 'installation.json');

  await install({
    path: activeAsar,
    stateDir,
    noHotInject: true,
    pureMeterOnly: true,
    skipGuardRefresh: true
  });

  fs.copyFileSync(clean2431, activeAsar);
  clearHostRecoveryCacheForTest();

  let concurrentInjected = false;
  const wrappedJsonFs = Object.create(fs);
  wrappedJsonFs.readFileSync = (filePath, encoding) => {
    if (
      !concurrentInjected
      && path.resolve(String(filePath)) === path.resolve(manifestPath)
      && fs.existsSync(`${manifestPath}.lock`)
    ) {
      const cur = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (cur.version === '2.43.1') {
        concurrentInjected = true;
        cur.concurrentGuardMarker = 'guard_state_preserved';
        if (cur.targets && cur.targets[targetKey]) {
          cur.targets[targetKey].concurrentGuardPid = 77889;
        }
        cur.targets = {
          ...(cur.targets || {}),
          parallel_client: { targetKey: 'parallel_client', guardStatus: 'watching' }
        };
        return JSON.stringify(cur);
      }
    }
    return fs.readFileSync(filePath, encoding);
  };

  const recRes = await recoverHostInstallation({
    asarPath: activeAsar,
    stateDir,
    noHotInject: true,
    skipGuardRefresh: true,
    _jsonFs: wrappedJsonFs
  });

  assert.equal(recRes.ok, true);
  assert.equal(recRes.action, 'recovered');
  assert.equal(concurrentInjected, true);
  assert.equal(fs.existsSync(`${manifestPath}.lock`), false);

  const finalManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(finalManifest.concurrentGuardMarker, 'guard_state_preserved');
  assert.equal(finalManifest.targets[targetKey].concurrentGuardPid, 77889);
  assert.equal(finalManifest.targets.parallel_client?.guardStatus, 'watching');
  assert.ok(finalManifest.lastRecoveredAt);
  assert.equal(finalManifest.lastRecoveryFromState, 'overwritten_by_host_update');
  assert.equal(finalManifest.targets[targetKey].lastRecoveryFromState, 'overwritten_by_host_update');
});

test('R21-04-1: macOS 语言服务同步与异步重启补齐祖先 PID 链保护，严禁杀死自身或祖先宿主会话语言服务', async () => {
  const targetRoot = '/Users/dev/Apps/Antigravity-Target.app';
  const lsArm64 = `${targetRoot}/Contents/Resources/app/extensions/antigravity/bin/language_server_macos_arm64`;
  const lsX64 = `${targetRoot}/Contents/Resources/app/extensions/antigravity/bin/language_server_macos_x64`;
  const psTreeOutput = [
    '  9100     1',
    '  9200  9100',
    '  9300  9200',
    '  9400  9300',
    '  9500  9400',
    '  9201  9100',
    '  9202  9100'
  ].join('\n');

  const execStub = (bin, args) => {
    assert.equal(bin, 'ps');
    assert.deepEqual(args, ['-axo', 'pid=,ppid=']);
    return psTreeOutput;
  };

  const ancestors = enhance._collectAncestorPidsForTest('darwin', {
    selfPid: 9500,
    _execFileSync: execStub
  });
  assert.equal(ancestors.has(9400), true);
  assert.equal(ancestors.has(9300), true);
  assert.equal(ancestors.has(9200), true);
  assert.equal(ancestors.has(9100), true);
  assert.equal(ancestors.has(9201), false);

  const mockProcs = [
    { pid: 9200, startTimeMs: Date.now() - 8000, path: lsArm64 },
    { pid: 9201, startTimeMs: Date.now() - 7000, path: lsArm64 },
    { pid: 9202, startTimeMs: Date.now() - 6000, path: lsX64 },
    { pid: 9500, startTimeMs: Date.now() - 1000, path: lsArm64 }
  ];

  const syncKilled = [];
  const syncRes = enhance.restartLanguageServers({
    platform: 'darwin',
    hostDir: targetRoot,
    includeCli: false,
    selfPid: 9500,
    targetPids: [9200, 9201, 9202, 9500],
    _execFileSync: execStub,
    _listMacProcessesSync: () => mockProcs,
    _kill: (pid, sig) => syncKilled.push({ pid, sig })
  });
  assert.equal(syncRes.ok, true);
  assert.deepEqual(syncKilled, [
    { pid: 9201, sig: 'SIGTERM' },
    { pid: 9202, sig: 'SIGTERM' }
  ]);
  assert.deepEqual(syncRes.killed, [
    'language_server_macos_arm64#9201',
    'language_server_macos_x64#9202'
  ]);
  assert.ok(syncRes.skippedSelfTree >= 4);

  const asyncKilled = [];
  const asyncRes = await enhance.restartLanguageServersAsync({
    platform: 'darwin',
    hostDir: targetRoot,
    includeCli: false,
    selfPid: 9500,
    targetPids: [9200, 9201, 9202, 9500],
    _execFileSync: execStub,
    _listMacProcessesAsync: async () => mockProcs,
    _kill: (pid, sig) => asyncKilled.push({ pid, sig })
  });
  assert.equal(asyncRes.ok, true);
  assert.deepEqual(asyncKilled, [
    { pid: 9201, sig: 'SIGTERM' },
    { pid: 9202, sig: 'SIGTERM' }
  ]);
  assert.deepEqual(asyncRes.killed, [
    'language_server_macos_arm64#9201',
    'language_server_macos_x64#9202'
  ]);
});

test('R21-04-2: macOS 严格按目标安装根目录路径与 includeCli 过滤 language_server_macos*，绝不误杀并行客户端', async () => {
  const targetBundle = '/Users/dev/TestApps/Antigravity-Beta.app';
  const parallelBundle = '/Applications/Antigravity.app';
  const similarPrefixBundle = '/Users/dev/TestApps/Antigravity-Beta.app.bak';

  const targetLsMacos = `${targetBundle}/Contents/Resources/app/extensions/antigravity/bin/language_server_macos_arm64`;
  const targetLsBin = `${targetBundle}/Contents/Resources/bin/language_server`;
  const parallelLsMacos = `${parallelBundle}/Contents/Resources/app/extensions/antigravity/bin/language_server_macos_arm64`;
  const parallelLsBin = `${parallelBundle}/Contents/Resources/bin/language_server`;
  const similarPrefixLs = `${similarPrefixBundle}/Contents/Resources/app/extensions/antigravity/bin/language_server_macos_arm64`;
  const homeAgy = '/Users/dev/.local/bin/agy';
  const brewAgy = '/opt/homebrew/bin/agy';

  const mockProcs = [
    { pid: 8101, startTimeMs: Date.now() - 9000, path: targetLsMacos },
    { pid: 8102, startTimeMs: Date.now() - 8000, path: targetLsBin },
    { pid: 8201, startTimeMs: Date.now() - 7000, path: parallelLsMacos },
    { pid: 8202, startTimeMs: Date.now() - 6000, path: parallelLsBin },
    { pid: 8203, startTimeMs: Date.now() - 5000, path: similarPrefixLs },
    { pid: 8301, startTimeMs: Date.now() - 4000, path: homeAgy },
    { pid: 8302, startTimeMs: Date.now() - 3000, path: brewAgy }
  ];

  const noCliSyncKilled = [];
  const noCliSyncRes = enhance.restartLanguageServers({
    platform: 'darwin',
    asarPath: `${targetBundle}/Contents/Resources/app.asar`,
    homeDir: '/Users/dev',
    includeCli: false,
    selfPid: 9901,
    selfPpid: 9900,
    _getParentPid: () => 0,
    _listMacProcessesSync: () => mockProcs,
    _kill: (pid, sig) => noCliSyncKilled.push({ pid, sig })
  });
  assert.equal(noCliSyncRes.ok, true);
  assert.deepEqual(noCliSyncKilled, [
    { pid: 8101, sig: 'SIGTERM' },
    { pid: 8102, sig: 'SIGTERM' }
  ]);

  const noCliAsyncKilled = [];
  const noCliAsyncRes = await enhance.restartLanguageServersAsync({
    platform: 'darwin',
    targets: [
      { id: 'desktop', path: targetLsBin },
      { id: 'cli', path: homeAgy }
    ],
    includeCli: false,
    selfPid: 9901,
    selfPpid: 9900,
    _getParentPid: () => 0,
    _listMacProcessesAsync: async () => mockProcs,
    _kill: (pid, sig) => noCliAsyncKilled.push({ pid, sig })
  });
  assert.equal(noCliAsyncRes.ok, true);
  assert.deepEqual(noCliAsyncKilled, [
    { pid: 8101, sig: 'SIGTERM' },
    { pid: 8102, sig: 'SIGTERM' }
  ]);

  const withCliAsyncKilled = [];
  const withCliAsyncRes = await enhance.restartLanguageServersAsync({
    platform: 'darwin',
    hostDir: targetBundle,
    homeDir: '/Users/dev',
    includeCli: true,
    selfPid: 9901,
    selfPpid: 9900,
    _getParentPid: () => 0,
    _listMacProcessesAsync: async () => mockProcs,
    _kill: (pid, sig) => withCliAsyncKilled.push({ pid, sig })
  });
  assert.equal(withCliAsyncRes.ok, true);
  assert.deepEqual(withCliAsyncKilled, [
    { pid: 8101, sig: 'SIGTERM' },
    { pid: 8102, sig: 'SIGTERM' },
    { pid: 8301, sig: 'SIGTERM' }
  ]);

  const cliAncestorKilled = [];
  const cliAncestorRes = await enhance.restartLanguageServersAsync({
    platform: 'darwin',
    hostDir: targetBundle,
    homeDir: '/Users/dev',
    includeCli: true,
    selfPid: 9901,
    selfPpid: 8301,
    _getParentPid: () => 0,
    _listMacProcessesAsync: async () => mockProcs,
    _kill: (pid, sig) => cliAncestorKilled.push({ pid, sig })
  });
  assert.equal(cliAncestorRes.ok, true);
  assert.deepEqual(cliAncestorKilled, [
    { pid: 8101, sig: 'SIGTERM' },
    { pid: 8102, sig: 'SIGTERM' }
  ]);
});

test('R21-04-3: 二进制探测缓存键仅在 win32/darwin 转小写，Linux 严格保留原始大小写防路径碰撞', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r21-04-cache-case-'));
  t.after(() => {
    enhance.invalidateBinaryCache();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const upperPath = path.join(root, 'OptA', 'LanguageServer');
  const lowerPath = path.join(root, 'opta', 'languageserver');

  assert.equal(
    enhance._normalizeBinaryCacheKeyForTest(upperPath, 'win32'),
    enhance._normalizeBinaryCacheKeyForTest(lowerPath, 'win32')
  );
  assert.equal(
    enhance._normalizeBinaryCacheKeyForTest(upperPath, 'darwin'),
    enhance._normalizeBinaryCacheKeyForTest(lowerPath, 'darwin')
  );
  assert.notEqual(
    enhance._normalizeBinaryCacheKeyForTest(upperPath, 'linux'),
    enhance._normalizeBinaryCacheKeyForTest(lowerPath, 'linux')
  );
  assert.equal(
    enhance._normalizeBinaryCacheKeyForTest(upperPath, 'linux'),
    path.resolve(upperPath)
  );
  assert.equal(
    enhance._normalizeBinaryCacheKeyForTest(lowerPath, 'linux'),
    path.resolve(lowerPath)
  );

  assert.equal(
    enhance._buildLsProcCacheKeyForTest([{ path: upperPath }], { platform: 'win32' }),
    enhance._buildLsProcCacheKeyForTest([{ path: lowerPath }], { platform: 'win32' })
  );
  assert.equal(
    enhance._buildLsProcCacheKeyForTest([{ path: upperPath }], { platform: 'darwin' }),
    enhance._buildLsProcCacheKeyForTest([{ path: lowerPath }], { platform: 'darwin' })
  );
  assert.notEqual(
    enhance._buildLsProcCacheKeyForTest([{ path: upperPath }], { platform: 'linux' }),
    enhance._buildLsProcCacheKeyForTest([{ path: lowerPath }], { platform: 'linux' })
  );

  const realBin = path.join(root, 'CaseCheck', 'language_server.exe');
  fs.mkdirSync(path.dirname(realBin), { recursive: true });
  fs.writeFileSync(realBin, buildMockEnhancePe64());
  const altCaseBin = path.join(root, 'casecheck', 'LANGUAGE_SERVER.EXE');
  const backupDir = path.join(root, 'bak');
  const stateDir = path.join(root, 'state');

  enhance.invalidateBinaryCache();
  const linuxFirst = enhance.getEnhanceStatus({
    platform: 'linux',
    arch: 'x64',
    stateDir,
    backupDir,
    skipProcessCheck: true,
    targets: [{ id: 'desktop', label: 'Linux Case A', path: realBin }]
  });
  assert.equal(linuxFirst.ok, true);
  assert.equal(linuxFirst.binaries[0].exists, true);

  const linuxMissByAltCase = enhance.getEnhanceStatus({
    platform: 'linux',
    arch: 'x64',
    stateDir,
    backupDir,
    skipProcessCheck: true,
    cachedOnly: true,
    targets: [{ id: 'desktop', label: 'Linux Case B', path: altCaseBin }]
  });
  assert.equal(linuxMissByAltCase, null);

  enhance.invalidateBinaryCache(altCaseBin, { platform: 'linux' });
  const linuxStillCached = enhance.getEnhanceStatus({
    platform: 'linux',
    arch: 'x64',
    stateDir,
    backupDir,
    skipProcessCheck: true,
    cachedOnly: true,
    targets: [{ id: 'desktop', label: 'Linux Case A', path: realBin }]
  });
  assert.ok(linuxStillCached && linuxStillCached.binaries[0].exists === true);

  enhance.invalidateBinaryCache();
  const darwinFirst = enhance.getEnhanceStatus({
    platform: 'darwin',
    arch: 'arm64',
    stateDir,
    backupDir,
    skipProcessCheck: true,
    targets: [{ id: 'desktop', label: 'Darwin Case A', path: realBin }]
  });
  assert.equal(darwinFirst.ok, true);
  const darwinHitByAltCase = enhance.getEnhanceStatus({
    platform: 'darwin',
    arch: 'arm64',
    stateDir,
    backupDir,
    skipProcessCheck: true,
    cachedOnly: true,
    targets: [{ id: 'desktop', label: 'Darwin Case B', path: altCaseBin }]
  });
  assert.ok(darwinHitByAltCase && darwinHitByAltCase.binaries[0].exists === true);
});
