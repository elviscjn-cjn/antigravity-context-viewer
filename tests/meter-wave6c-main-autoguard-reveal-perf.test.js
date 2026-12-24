'use strict';
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const {
  parseLocalFileTarget,
  revealLocalFileInManager
} = require('../lib/meter-file-reveal');
const {
  presets,
  derive,
  inferDefaultThinkingLevels,
  getPresetById,
  getKnownModelById,
  getProviderIdForModel,
  catalogIndex
} = require('../lib/provider-catalog');
const {
  ROLE_KEYS,
  installRolePicker,
  normalizeRoleSnapshot,
  createRoleFamilyIndex
} = require('../lib/role-picker');
const {
  TOOL_MATCHER_LIST,
  TOOL_MATCHER_RE,
  isWatchedAutoGuardTool,
  resolveBundledAutoGuardScript,
  buildAutoGuardHookCommand,
  getAutoGuardStatus,
  applyAutoGuard,
  restoreAutoGuard,
  clearAutoGuardCachesForTest
} = require('../lib/meter-autoguard');
const {
  installContextMeter,
  detachWindowMeter,
  registerMeterIpcHandlers,
  unregisterMeterIpcHandlers,
  disposeMeterMain,
  readChineseConfigBridgeThrottled,
  readCustomModelsBridgeThrottled,
  invalidateReadOnlyBridgeCache,
  getMeterMainLifecycleStatsForTest
} = require('../lib/meter-main');

test('1. meter-file-reveal 拦截空字节、控制字符、危险协议与远程 UNC 伪装，且 Windows explorer.exe 显式携带 windowsHide: false 展示可见窗口', () => {
  const maliciousInputs = [
    'D:\\demo\\a\0b.txt',
    'file:///D:/demo/a%00b.txt',
    'D:\\demo\\line\tbreak.txt',
    'D:\\demo\\esc\x1bfile.txt',
    'file:///D:/demo/bad%0d%0acalc.exe',
    'file:///D:/demo/del%7f.txt',
    'D:\\demo\\spoof\u202etxt.exe',
    'javascript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'ms-msdt:/id PCWDiagnostic',
    'ms-appinstaller:?source=https://example.invalid/a.appinstaller',
    'ms-officecmd:ofe|u|https://example.invalid/a.docx',
    'search-ms:query=test',
    'shell:startup',
    'cmd:/c calc',
    'powershell:calc',
    'file-exec:D:\\demo\\a.exe',
    'file:D:\\demo\\a.txt',
    '\\\\evil-host\\share\\payload.exe',
    '//evil-host/share/payload.exe',
    'file://evil-host/share/payload.exe',
    'file://10.0.0.1/c$/calc.exe',
    'file:////evil-host/share/payload.exe',
    'file:///%5c%5cevil-host%5cshare%5cpayload.exe',
    '\\\\?\\C:\\Windows\\System32\\calc.exe',
    '\\\\.\\pipe\\demo',
    '/root,calc.exe',
    '/e,C:\\Windows',
    'D:\\demo\\notes.txt:hiddenstream',
    'D:\\demo\\bad<pipe>.txt'
  ];

  for (const input of maliciousInputs) {
    const parsed = parseLocalFileTarget(input, { platform: 'win32' });
    assert.equal(parsed.ok, false, `必须拦截危险输入: ${JSON.stringify(input)}`);
  }

  const okLocalhost = parseLocalFileTarget('file://localhost/D:/demo/%E6%96%87%E6%A1%A3/readme.md#L12', { platform: 'win32' });
  assert.equal(okLocalhost.ok, true);
  assert.equal(okLocalhost.localPath, 'D:\\demo\\文档\\readme.md');
  assert.equal(okLocalhost.anchor, '#L12');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave6c-reveal-'));
  try {
    const targetFile = path.join(tmpDir, 'safe file.txt');
    fs.writeFileSync(targetFile, 'ok', 'utf8');

    const calls = [];
    const spySpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    };

    const resFile = revealLocalFileInManager(targetFile, { platform: 'win32', spawnProcess: spySpawn });
    assert.equal(resFile.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'explorer.exe');
    assert.equal(calls[0].opts.shell, false);
    assert.equal(calls[0].opts.windowsHide, false);
    assert.equal(calls[0].args[0], `/select,"${targetFile}"`);

    const resDir = revealLocalFileInManager(tmpDir, { platform: 'win32', spawnProcess: spySpawn });
    assert.equal(resDir.ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].cmd, 'explorer.exe');
    assert.equal(calls[1].opts.shell, false);
    assert.equal(calls[1].opts.windowsHide, false);
    assert.deepEqual(calls[1].args, [tmpDir]);

    const blocked = revealLocalFileInManager('ms-msdt:/id PCWDiagnostic', { platform: 'win32', spawnProcess: spySpawn });
    assert.equal(blocked.ok, false);
    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. provider-catalog O(1) 查表索引与线性目录 100% 一致且受不可变深度冻结保护', () => {
  assert.equal(Object.isFrozen(presets), true);
  assert.equal(Object.isFrozen(catalogIndex), true);
  assert.equal(catalogIndex.presetCount, presets.length);

  assert.throws(() => { presets.push({ preset: 'evil', models: [] }); }, TypeError);
  assert.throws(() => { presets[0].name = 'Tampered'; }, TypeError);
  assert.throws(() => { presets[0].models[0].levels.push('tampered'); }, TypeError);

  let totalModels = 0;
  for (const preset of presets) {
    assert.equal(Object.isFrozen(preset), true);
    assert.equal(Object.isFrozen(preset.models), true);
    assert.equal(getPresetById(preset.preset), preset);
    assert.equal(getPresetById(preset.preset.toUpperCase()), preset);
    assert.equal(catalogIndex.hasPreset(preset.preset), true);

    for (const m of preset.models) {
      totalModels++;
      assert.equal(Object.isFrozen(m), true);
      assert.equal(Object.isFrozen(m.levels), true);
      assert.equal(getKnownModelById(m.id), m);
      assert.equal(getProviderIdForModel(m.id), preset.preset);
      assert.equal(catalogIndex.hasModel(m.id), true);

      const derived = derive(m.id);
      assert.equal(derived.known, true);
      assert.equal(derived.model.id, m.id);
      assert.deepEqual(derived.model.levels, [...m.levels]);
      derived.model.levels.push('mutated-copy');
      assert.equal(m.levels.includes('mutated-copy'), false);
    }
  }
  assert.equal(catalogIndex.modelCount, totalModels);
  assert.equal(getPresetById('nonexistent'), null);
  assert.equal(getKnownModelById('nonexistent'), null);
  assert.equal(getProviderIdForModel('nonexistent'), null);

  assert.deepEqual(inferDefaultThinkingLevels('deepseek-v4-custom')?.levels, ['none', 'low', 'high', 'max']);
  assert.deepEqual(inferDefaultThinkingLevels('claude-sonnet-5-custom')?.levels, ['none', 'low', 'medium', 'high', 'max']);
  assert.equal(inferDefaultThinkingLevels('text-embedding-3-large'), null);
});

test('3. role-picker 自包含防污染快照与原生角色/思考档位族 O(1) 索引稳定性', () => {
  assert.deepEqual([...ROLE_KEYS], ['orchestrators', 'executors']);

  const rolesInput = { orchestrators: ['cv-orch-1', 'cv-orch-1'], executors: ['cv-exec-1'] };
  const ctx = vm.createContext({ roles: rolesInput });
  const retVal = vm.runInContext('(' + installRolePicker.toString() + ')(roles)', ctx);
  assert.equal(retVal, undefined, 'installRolePicker 不得返回不可结构化克隆对象');

  rolesInput.orchestrators.push('poison-orch');
  rolesInput.executors.length = 0;

  const parse = vm.runInContext('JSON.parse', ctx);
  const parsed = parse(JSON.stringify({ orchestrators: ['native-orch'], executors: ['native-exec'] }));
  assert.deepEqual([...parsed.orchestrators], ['native-orch', 'cv-orch-1']);
  assert.deepEqual([...parsed.executors], ['native-exec', 'cv-exec-1']);

  vm.runInContext('(' + installRolePicker.toString() + ')({ orchestrators: ["cv-orch-2"], executors: [] })', ctx);
  const parse2 = vm.runInContext('JSON.parse', ctx);
  const parsed2 = parse2(JSON.stringify({ orchestrators: ['native-orch'], executors: ['native-exec'] }));
  assert.deepEqual([...parsed2.orchestrators], ['native-orch', 'cv-orch-2']);
  assert.deepEqual([...parsed2.executors], ['native-exec']);

  const snap = normalizeRoleSnapshot({ orchestrators: ['a', 'a', '', 123, 'b'], executors: ['x'] });
  assert.equal(Object.isFrozen(snap), true);
  assert.deepEqual([...snap.orchestrators], ['a', 'b']);
  assert.deepEqual([...snap.executors], ['x']);
  assert.throws(() => { snap.orchestrators.push('z'); }, TypeError);

  const index = createRoleFamilyIndex([
    {
      family: 'cv-family-gpt',
      slot: 1610,
      defaultEffort: 'high',
      levels: ['low', 'medium', 'high'],
      roles: ['orchestrators', 'executors'],
      variants: [
        { id: 'cv-family-gpt-low', effort: 'low', slot: 1610 },
        { id: 'cv-family-gpt-medium', effort: 'medium', slot: 1611 },
        { id: 'cv-family-gpt-high', effort: 'high', slot: 1612 }
      ]
    }
  ], { orchestrators: ['native-orch'], executors: ['native-exec'] });

  assert.equal(index.size, 1);
  assert.equal(Object.isFrozen(index), true);
  assert.equal(index.getFamily('cv-family-gpt').slot, 1610);
  assert.equal(index.getByVariantId('cv-family-gpt-medium').slot, 1611);
  assert.equal(index.getBySlot(1612).effort, 'high');
  assert.equal(index.resolveEffortVariant('cv-family-gpt', 'low').id, 'cv-family-gpt-low');
  assert.equal(index.resolveEffortVariant('cv-family-gpt', 'nonexistent').id, 'cv-family-gpt-high');
  assert.equal(index.hasRoleId('orchestrators', 'native-orch'), true);
  assert.equal(index.hasRoleId('orchestrators', 'cv-family-gpt'), true);
  assert.deepEqual([...index.getRoleIds('orchestrators')], ['native-orch', 'cv-family-gpt']);
  assert.throws(() => { index.getFamily('cv-family-gpt').levels.push('bad'); }, TypeError);
});

test('4. meter-autoguard 文件元数据哈希缓存避免重复读盘，且预编译工具匹配与命令生成一致', () => {
  clearAutoGuardCachesForTest();
  for (const tool of TOOL_MATCHER_LIST) {
    assert.equal(isWatchedAutoGuardTool(tool), true);
    assert.equal(TOOL_MATCHER_RE.test(tool), true);
  }
  assert.equal(isWatchedAutoGuardTool('read_file'), false);
  assert.equal(TOOL_MATCHER_RE.test('read_file'), false);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave6c-autoguard-'));
  try {
    const customBundled = path.join(tmpRoot, 'auto_guard_hook.js');
    fs.writeFileSync(customBundled, '// v1\nmodule.exports = { runCliHook() {} };\n', 'utf8');

    const origReadFileSync = fs.readFileSync;
    let bundledReads = 0;
    fs.readFileSync = function patchedRead(target, ...rest) {
      if (typeof target === 'string' && path.resolve(target) === path.resolve(customBundled)) {
        bundledReads++;
      }
      return origReadFileSync.call(this, target, ...rest);
    };

    try {
      const r1 = resolveBundledAutoGuardScript({ bundledScriptPath: customBundled });
      const r2 = resolveBundledAutoGuardScript({ bundledScriptPath: customBundled });
      const r3 = resolveBundledAutoGuardScript({ bundledScriptPath: customBundled });
      assert.equal(r1.sha256, r2.sha256);
      assert.equal(r2.sha256, r3.sha256);
      assert.equal(bundledReads, 1, '未变动的随包脚本仅应读盘 1 次');

      fs.writeFileSync(customBundled, '// v2-updated-content\nmodule.exports = { runCliHook() {} };\n', 'utf8');
      const r4 = resolveBundledAutoGuardScript({ bundledScriptPath: customBundled });
      assert.notEqual(r4.sha256, r1.sha256);
      assert.equal(bundledReads, 2);
    } finally {
      fs.readFileSync = origReadFileSync;
    }

    const stateDir = path.join(tmpRoot, 'state');
    const configDir = path.join(tmpRoot, 'gemini-config');
    const opts = {
      stateDir,
      configDir,
      bundledScriptPath: customBundled,
      _nodeProbe: () => ({ ok: true, command: 'node', version: process.version })
    };
    const applied = applyAutoGuard(opts);
    assert.equal(applied.ok, true);
    assert.equal(applied.status.status, 'enabled');
    assert.equal(applied.status.scriptMatchesBundled, true);

    const deployedPath = path.resolve(applied.status.deployedScriptPath);
    let deployedReads = 0;
    const origRead2 = fs.readFileSync;
    fs.readFileSync = function patchedDeployedRead(target, ...rest) {
      if (typeof target === 'string' && path.resolve(target) === deployedPath) {
        deployedReads++;
      }
      return origRead2.call(this, target, ...rest);
    };
    try {
      const st1 = getAutoGuardStatus(opts);
      const st2 = getAutoGuardStatus(opts);
      const st3 = getAutoGuardStatus(opts);
      assert.equal(st1.scriptMatchesBundled, true);
      assert.equal(st2.scriptMatchesBundled, true);
      assert.equal(st3.scriptMatchesBundled, true);
      assert.equal(deployedReads, 0, '连续状态检查应命中已部署脚本元数据 SHA-256 缓存');
    } finally {
      fs.readFileSync = origRead2;
    }

    const restored = restoreAutoGuard({ ...opts, force: true });
    assert.equal(restored.ok, true);
    assert.equal(getAutoGuardStatus(opts).status, 'not_installed');

    const cmdWin = buildAutoGuardHookCommand('C:\\Program Files\\nodejs\\node.exe', 'D:\\my dir\\auto_guard_hook.js', 'win32');
    assert.ok(cmdWin.includes('set PATH=') && cmdWin.includes('Buffer.from('));
    const cmdPosix = buildAutoGuardHookCommand('/usr/local/bin/node', "/tmp/a'b/auto_guard_hook.js", 'darwin');
    assert.equal(cmdPosix, "/usr/local/bin/node '/tmp/a'\\''b/auto_guard_hook.js'");
  } finally {
    clearAutoGuardCachesForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('5. meter-main 窗口关闭/热重载卸载零残留且只读同步桥接按短 TTL 节流防高频读盘', async () => {
  const mockWc = new EventEmitter();
  mockWc.id = 9001;
  mockWc.isDestroyed = () => false;
  mockWc.getURL = () => 'http://127.0.0.1:41234/';
  mockWc.executeJavaScript = async () => true;

  const mockWin = new EventEmitter();
  mockWin.id = 7001;
  let winDestroyed = false;
  mockWin.isDestroyed = () => winDestroyed;
  mockWin.webContents = mockWc;

  installContextMeter(mockWin);
  assert.ok(mockWin.listenerCount('show') >= 1);
  assert.ok(mockWin.listenerCount('close') >= 1);
  assert.ok(mockWc.listenerCount('did-finish-load') >= 1);
  assert.ok(mockWc.listenerCount('dom-ready') >= 1);
  assert.ok(getMeterMainLifecycleStatsForTest().activeBoundWindows >= 1);

  winDestroyed = true;
  mockWin.emit('closed');
  for (const ev of ['show', 'restore', 'focus', 'unmaximize', 'close', 'closed']) {
    assert.equal(mockWin.listenerCount(ev), 0, `窗口关闭后 ${ev} 监听器必须归零`);
  }
  for (const ev of ['did-finish-load', 'dom-ready', 'did-navigate', 'did-navigate-in-page', 'zoom-changed', 'console-message', 'destroyed']) {
    assert.equal(mockWc.listenerCount(ev), 0, `窗口关闭后 webContents.${ev} 监听器必须归零`);
  }
  assert.equal(detachWindowMeter(mockWin), false, '重复 detach 必须幂等');

  const mockPendingWin = new EventEmitter();
  mockPendingWin.id = 7002;
  mockPendingWin.isDestroyed = () => false;
  mockPendingWin.webContents = null;
  installContextMeter(mockPendingWin);
  mockPendingWin.emit('closed');
  assert.equal(mockPendingWin.listenerCount('show'), 0);

  const fakeIpc = new EventEmitter();
  fakeIpc._invokeHandlers = new Map();
  fakeIpc.handle = function (ch, fn) { this._invokeHandlers.set(ch, fn); };
  fakeIpc.removeHandler = function (ch) { this._invokeHandlers.delete(ch); };

  const origHostCtxHandler = async () => 'native-item';
  fakeIpc.handle('window:show-context-menu', origHostCtxHandler);

  registerMeterIpcHandlers(fakeIpc);
  const statsActive = getMeterMainLifecycleStatsForTest(fakeIpc);
  assert.ok(statsActive.registeredIpcHandles > 20);
  assert.ok(statsActive.registeredIpcListeners >= 4);
  assert.ok(fakeIpc.listenerCount('context-meter:stage-native-context-menu') === 1);

  disposeMeterMain({ ipcMain: fakeIpc, unbindApp: false });
  const statsAfter = getMeterMainLifecycleStatsForTest(fakeIpc);
  assert.equal(statsAfter.activeBoundWindows, 0);
  assert.equal(statsAfter.registeredIpcHandles, 0);
  assert.equal(statsAfter.registeredIpcListeners, 0);
  assert.equal(statsAfter.stagedNativeContextMenus, 0);
  assert.equal(fakeIpc.listenerCount('context-meter:stage-native-context-menu'), 0);
  assert.equal(fakeIpc.listenerCount('context-meter:get-chinese-config-sync'), 0);
  assert.equal(fakeIpc.listenerCount('context-meter:custom-model-labels-sync'), 0);
  assert.equal(fakeIpc.listenerCount('context-meter:custom-role-ids-sync'), 0);
  assert.equal(fakeIpc._invokeHandlers.get('window:show-context-menu'), origHostCtxHandler);
  assert.equal(fakeIpc._invokeHandlers.has('context-meter:scan'), false);
  assert.equal(unregisterMeterIpcHandlers(fakeIpc), false, '重复卸载必须安全幂等');

  invalidateReadOnlyBridgeCache('all');
  let zhLoadCount = 0;
  let clockMs = 10000;
  const fakeLoader = () => {
    zhLoadCount++;
    return { modules: { chinese: { enabled: true, language: 'zh-CN', brandTitle: 'english' } } };
  };
  for (let i = 0; i < 15; i++) {
    const res = readChineseConfigBridgeThrottled({ loadModulesConfig: fakeLoader, now: () => clockMs, ttlMs: 350 });
    assert.equal(res.enabled, true);
    res.language = 'tampered';
  }
  assert.equal(zhLoadCount, 1, 'TTL 内连续 15 次只读同步桥接仅应读盘 1 次');
  assert.equal(readChineseConfigBridgeThrottled({ loadModulesConfig: fakeLoader, now: () => clockMs, ttlMs: 350 }).language, 'zh-CN');

  invalidateReadOnlyBridgeCache('chinese');
  readChineseConfigBridgeThrottled({ loadModulesConfig: fakeLoader, now: () => clockMs, ttlMs: 350 });
  assert.equal(zhLoadCount, 2);

  clockMs += 500;
  readChineseConfigBridgeThrottled({ loadModulesConfig: fakeLoader, now: () => clockMs, ttlMs: 350 });
  assert.equal(zhLoadCount, 3);

  let cmReadCount = 0;
  const fakeCmMod = {
    resolveCustomModelsConfigPath: () => '/virtual/custom-models.json',
    readConfig: () => { cmReadCount++; return { enabled: true }; },
    extractCustomModelBrandMeta: () => [{ id: 'm1', label: 'M1' }],
    extractCustomRoleIds: () => ({ orchestrators: ['o1'], executors: ['e1'] })
  };
  for (let i = 0; i < 10; i++) {
    const snap = readCustomModelsBridgeThrottled({ customModelsMod: fakeCmMod, now: () => clockMs, ttlMs: 350 });
    assert.equal(snap.brandMeta[0].id, 'm1');
    assert.deepEqual(snap.roleIds.orchestrators, ['o1']);
    snap.roleIds.orchestrators.push('mutated');
  }
  assert.equal(cmReadCount, 1, 'TTL 内连续 10 次外部模型只读同步桥接仅应读盘 1 次');
  const cleanSnap = readCustomModelsBridgeThrottled({ customModelsMod: fakeCmMod, now: () => clockMs, ttlMs: 350 });
  assert.deepEqual(cleanSnap.roleIds.orchestrators, ['o1']);
  invalidateReadOnlyBridgeCache('all');
});
