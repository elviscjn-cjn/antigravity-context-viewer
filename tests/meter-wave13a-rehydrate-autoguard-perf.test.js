'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const rehydrate = require('../lib/meter-rehydrate');
const autoguard = require('../lib/meter-autoguard');

const ROOT = path.resolve(__dirname, '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

test('W13-A-1: meter-rehydrate 小型 JSON/检查点缓存命中、深拷贝防外部污染与改写即时失效', (t) => {
  const tmpDir = makeTempDir('w13a-rehydrate-json-');
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  const checkpointPath = path.join(tmpDir, 'CheckpointIndex.json');
  const initialPayload = {
    schema: 1,
    checkpointId: 'cp-001',
    nested: { active: true, anchors: ['a1', 'a2'] }
  };
  fs.writeFileSync(checkpointPath, JSON.stringify(initialPayload, null, 2), 'utf8');

  const first = rehydrate.readRehydrateJsonCached(checkpointPath);
  assert.deepEqual(first, initialPayload);

  // 外部篡改返回对象与嵌套数组，绝不能污染内部 LRU 缓存
  first.checkpointId = 'mutated-id';
  first.nested.active = false;
  first.nested.anchors.push('polluted');

  const second = rehydrate.readRehydrateJsonCached(checkpointPath);
  assert.deepEqual(second, initialPayload, '缓存命中必须返回深拷贝隔离外部修改');

  // Windows 下大小写与分隔符不同的规范化路径应命中同一缓存条目
  if (process.platform === 'win32') {
    const variantPath = checkpointPath.toUpperCase().replace(/\\/g, '/');
    const third = rehydrate.readRehydrateJsonCached(variantPath, { platform: 'win32' });
    assert.deepEqual(third, initialPayload);
  }

  const statsAfterHit = rehydrate.getRehydrateCacheStats();
  assert.equal(statsAfterHit.maxEntries, 64);
  assert.equal(statsAfterHit.jsonFiles.maxEntries, 64);
  assert.equal(statsAfterHit.jsonFiles.parses, 1, '文件未变更时仅应读盘解析 1 次');
  assert.ok(statsAfterHit.jsonFiles.hits >= 1);

  // 改写文件（size/mtime 变更）后应自动失效并重新解析
  const updatedPayload = {
    schema: 2,
    checkpointId: 'cp-002',
    nested: { active: false, anchors: ['a1', 'a2', 'a3'] },
    note: 'updated-checkpoint-meta'
  };
  fs.writeFileSync(checkpointPath, JSON.stringify(updatedPayload, null, 2), 'utf8');

  const afterWrite = rehydrate.readRehydrateJsonCached(checkpointPath);
  assert.deepEqual(afterWrite, updatedPayload);
  const statsAfterWrite = rehydrate.getRehydrateCacheStats();
  assert.equal(statsAfterWrite.jsonFiles.parses, 2, '文件改写后应重新解析');
  assert.ok(statsAfterWrite.jsonFiles.invalidations >= 1);

  // 显式失效与删除文件后清理缓存
  assert.equal(rehydrate.invalidateRehydrateCachePath(checkpointPath), 1);
  assert.deepEqual(rehydrate.readRehydrateJsonCached(checkpointPath), updatedPayload);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.parses, 3);

  fs.unlinkSync(checkpointPath);
  assert.equal(rehydrate.readRehydrateJsonCached(checkpointPath), null);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.size, 0);
});

test('W13-A-2: meter-rehydrate 元数据 LRU 缓存严格受限于容量 64 且正确淘汰冷键', (t) => {
  const tmpDir = makeTempDir('w13a-rehydrate-lru-');
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  assert.equal(rehydrate.REHYDRATE_METADATA_CACHE_MAX_ENTRIES, 64);

  const hotPath = path.join(tmpDir, 'cp-0.json');
  const coldPath = path.join(tmpDir, 'cp-1.json');

  for (let i = 0; i < 74; i++) {
    const filePath = path.join(tmpDir, `cp-${i}.json`);
    fs.writeFileSync(filePath, JSON.stringify({ idx: i, tag: `entry-${i}` }), 'utf8');
    const data = rehydrate.readRehydrateJsonCached(filePath);
    assert.equal(data.idx, i);

    // 定期访问 hotPath，使其留在 LRU 热端不被淘汰
    if (i > 0 && i % 20 === 0) {
      assert.equal(rehydrate.readRehydrateJsonCached(hotPath).idx, 0);
    }
  }

  const stats = rehydrate.getRehydrateCacheStats();
  assert.equal(stats.jsonFiles.size, 64, 'JSON 缓存容量必须严格受限于 64');
  assert.equal(stats.jsonFiles.maxEntries, 64);
  assert.ok(stats.jsonFiles.evictions >= 10, '超出 64 项后应触发 LRU 淘汰');

  const parsesBeforeHot = stats.jsonFiles.parses;
  assert.equal(rehydrate.readRehydrateJsonCached(hotPath).idx, 0);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.parses, parsesBeforeHot, '热键应命中缓存不重读');

  assert.equal(rehydrate.readRehydrateJsonCached(coldPath).idx, 1);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.parses, parsesBeforeHot + 1, '被淘汰的冷键应重新解析');

  // clearRehydrateCacheForTest 必须彻底归零
  rehydrate.clearRehydrateCacheForTest();
  const cleared = rehydrate.getRehydrateCacheStats();
  assert.equal(cleared.totalSize, 0);
  assert.equal(cleared.totalHits, 0);
  assert.equal(cleared.totalMisses, 0);
  assert.equal(cleared.jsonFiles.evictions, 0);
});

test('W13-A-3: meter-rehydrate hooks.json 与 JSONL 会话摘要缓存命中、深拷贝隔离与更新失效', (t) => {
  const tmpDir = makeTempDir('w13a-rehydrate-summary-');
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  // 1. readHooksJsonSafe 缓存命中与深拷贝隔离
  const configDir = path.join(tmpDir, 'gemini-config');
  fs.mkdirSync(configDir, { recursive: true });
  const hooksJsonPath = path.join(configDir, 'hooks.json');
  const hooksPayload = {
    'sibling-hook': { enabled: true, PreInvocation: [{ type: 'command', command: 'echo ok' }] }
  };
  fs.writeFileSync(hooksJsonPath, JSON.stringify(hooksPayload, null, 2), 'utf8');

  const paths = rehydrate.createHookPaths(configDir, rehydrate.SCRIPT_FILENAME);
  const h1 = rehydrate.readHooksJsonSafe(paths.hooksJsonPath, [paths.hooksDir, paths.deployedScriptPath], paths.rootCheck);
  assert.equal(h1.valid, true);
  assert.deepEqual(h1.data, hooksPayload);
  // 篡改返回对象不应污染内部缓存
  h1.data['sibling-hook'].enabled = false;
  h1.data.injected = true;

  const h2 = rehydrate.readHooksJsonSafe(paths.hooksJsonPath, [paths.hooksDir, paths.deployedScriptPath], paths.rootCheck);
  assert.equal(h2.valid, true);
  assert.deepEqual(h2.data, hooksPayload, 'readHooksJsonSafe 命中缓存必须返回隔离深拷贝');
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.parses, 1);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.hits, 1);

  // 通过 paths.write 改写 hooks.json 后自动失效并读到最新内容
  const nextHooks = { ...hooksPayload, extra: { enabled: false } };
  paths.write(paths.hooksJsonPath, JSON.stringify(nextHooks, null, 2) + '\n');
  const h3 = rehydrate.readHooksJsonSafe(paths.hooksJsonPath, [paths.hooksDir, paths.deployedScriptPath], paths.rootCheck);
  assert.deepEqual(h3.data, nextHooks);
  assert.equal(rehydrate.getRehydrateCacheStats().jsonFiles.parses, 2);

  // 2. extractRehydrateContextFromJsonl 摘要缓存命中、深拷贝隔离与文件追加失效
  const transcriptPath = path.join(tmpDir, 'session.jsonl');
  const lines = [
    JSON.stringify({ conversationId: 'conv-w13a', role: 'user', content: '检查缓存命中' }),
    JSON.stringify({ conversationId: 'conv-w13a', role: 'checkpoint', summary: '初始检查点摘要' })
  ];
  fs.writeFileSync(transcriptPath, lines.join('\n') + '\n', 'utf8');

  const c1 = rehydrate.extractRehydrateContextFromJsonl(transcriptPath);
  assert.equal(c1.ok, true);
  assert.equal(c1.conversationId, 'conv-w13a');
  assert.deepEqual(c1.recentCheckpoints, ['初始检查点摘要']);

  // 外部篡改返回的摘要数组不应污染缓存
  c1.recentCheckpoints.push('tampered-cp');
  c1.recentUserPrompts.length = 0;

  const c2 = rehydrate.extractRehydrateContextFromJsonl(transcriptPath);
  assert.deepEqual(c2.recentCheckpoints, ['初始检查点摘要']);
  assert.deepEqual(c2.recentUserPrompts, ['检查缓存命中']);
  const sumStats1 = rehydrate.getRehydrateCacheStats().summaries;
  assert.equal(sumStats1.scans, 1, 'JSONL 未变更时二次提取不应重复扫描磁盘');
  assert.equal(sumStats1.hits, 1);

  // 追加新检查点后缓存立即失效并重扫
  fs.appendFileSync(
    transcriptPath,
    JSON.stringify({ conversationId: 'conv-w13a', role: 'checkpoint', summary: '第二轮检查点摘要' }) + '\n',
    'utf8'
  );
  const c3 = rehydrate.extractRehydrateContextFromJsonl(transcriptPath);
  assert.deepEqual(c3.recentCheckpoints, ['初始检查点摘要', '第二轮检查点摘要']);
  assert.equal(rehydrate.getRehydrateCacheStats().summaries.scans, 2);
});

test('W13-A-4: meter-rehydrate 状态落盘优先复用 safeWriteJsonIfChangedSync 免重写，缺失时安全回退 safeWriteJsonSync', (t) => {
  const tmpDir = makeTempDir('w13a-rehydrate-write-');
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  // 1. 直接验证 writeRehydrateStateJsonSync 优先使用 safeWriteJsonIfChangedSync 并在同内容时跳过写盘
  const stateFile = path.join(tmpDir, 'rehydrate-state.json');
  const payload = { version: 1, checkpoint: 'cp-100', active: true };

  const w1 = rehydrate.writeRehydrateStateJsonSync(stateFile, payload);
  assert.equal(w1.ok, true);
  assert.notEqual(w1.skippedUnchanged, true);

  const renameSpy = t.mock.method(fs, 'renameSync');
  const w2 = rehydrate.writeRehydrateStateJsonSync(stateFile, payload);
  assert.equal(w2.ok, true);
  assert.equal(w2.skippedUnchanged, true, '相同内容二次写入必须命中 safeWriteJsonIfChangedSync 跳过重写');
  assert.equal(renameSpy.mock.callCount(), 0, '免无变重写不得触发 renameSync');
  renameSpy.mock.restore();

  // 2. 注入不含 safeWriteJsonIfChangedSync 的 storage 对象，验证安全回退 safeWriteJsonSync
  let fallbackCalls = 0;
  const fallbackStorage = {
    safeWriteJsonSync(targetPath, data) {
      fallbackCalls += 1;
      fs.writeFileSync(targetPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
      return { ok: true, path: targetPath };
    }
  };
  const w3 = rehydrate.writeRehydrateStateJsonSync(stateFile, { ...payload, version: 2 }, { storage: fallbackStorage });
  assert.equal(w3.ok, true);
  assert.equal(fallbackCalls, 1, '缺失 safeWriteJsonIfChangedSync 时应回退 safeWriteJsonSync');
  assert.equal(rehydrate.getRehydrateCacheStats().writes.fallbacks, 1);

  // 3. 端到端验证幂等 applyRehydrate 第二次调用不重写 modules.json
  const stateDir = path.join(tmpDir, 'state');
  const configDir = path.join(tmpDir, 'gemini-config');
  const opts = {
    stateDir,
    configDir,
    _pythonProbe: () => ({ ok: true, command: 'python3', executable: '/usr/bin/python3', version: '3.12' }),
    _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
  };
  const firstApply = rehydrate.applyRehydrate(opts);
  assert.equal(firstApply.ok, true);
  assert.equal(firstApply.status.status, 'enabled');

  const modulesPath = path.join(stateDir, 'modules.json');
  const beforeRaw = fs.readFileSync(modulesPath, 'utf8');
  const beforeSkips = rehydrate.getRehydrateCacheStats().writes.skippedUnchanged;

  const renameSpy2 = t.mock.method(fs, 'renameSync');
  const secondApply = rehydrate.applyRehydrate(opts);
  assert.equal(secondApply.ok, true);
  assert.equal(secondApply.changed, false);
  assert.equal(renameSpy2.mock.callCount(), 0, '幂等重复 applyRehydrate 不应对 modules.json/hooks.json 执行无谓重写');
  renameSpy2.mock.restore();

  assert.equal(fs.readFileSync(modulesPath, 'utf8'), beforeRaw, '无变更时 modules.json 原文及 lastUpdated 应保持稳定');
  assert.ok(rehydrate.getRehydrateCacheStats().writes.skippedUnchanged > beforeSkips);
});

test('W13-A-5: meter-autoguard 守卫配置快照缓存命中、深拷贝隔离、容量 32 LRU 淘汰与写后立即失效', (t) => {
  const tmpDir = makeTempDir('w13a-autoguard-cache-');
  autoguard.clearAutoGuardCachesForTest();
  t.after(() => {
    autoguard.clearAutoGuardCachesForTest();
    cleanupDir(tmpDir);
  });

  assert.equal(autoguard.CONFIG_SNAPSHOT_CACHE_MAX, 32);

  // 1. 单个守卫配置文件快照命中、深拷贝防污染与改写即时失效
  const cfgFile = path.join(tmpDir, 'guard-policy.json');
  const policyV1 = { mode: 'smart', rules: [{ tool: 'run_command', action: 'ask' }] };
  fs.writeFileSync(cfgFile, JSON.stringify(policyV1, null, 2), 'utf8');

  const p1 = autoguard.readAutoGuardConfigSnapshotCached(cfgFile);
  assert.deepEqual(p1, policyV1);
  p1.mode = 'polluted';
  p1.rules.push({ tool: 'evil', action: 'allow' });

  const p2 = autoguard.readAutoGuardConfigSnapshotCached(cfgFile);
  assert.deepEqual(p2, policyV1, '守卫配置快照缓存必须返回深拷贝');
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.parses, 1);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.hits, 1);

  // 经 writeAutoGuardStateJsonSync 更新后必须立即失效缓存
  const policyV2 = { mode: 'strict_auto', rules: [{ tool: 'write_file', action: 'deny' }] };
  const wr = autoguard.writeAutoGuardStateJsonSync(cfgFile, policyV2);
  assert.equal(wr.ok, true);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.size, 0, '写盘后必须立即失效对应快照缓存');

  const p3 = autoguard.readAutoGuardConfigSnapshotCached(cfgFile);
  assert.deepEqual(p3, policyV2);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.parses, 2);

  // 2. 写入 40 个不同配置文件验证容量 32 上限与 LRU 淘汰
  autoguard.clearAutoGuardCachesForTest();
  const hotCfg = path.join(tmpDir, 'guard-0.json');
  const coldCfg = path.join(tmpDir, 'guard-1.json');
  for (let i = 0; i < 40; i++) {
    const fp = path.join(tmpDir, `guard-${i}.json`);
    fs.writeFileSync(fp, JSON.stringify({ idx: i, mode: 'smart' }), 'utf8');
    assert.equal(autoguard.readAutoGuardConfigSnapshotCached(fp).idx, i);
    if (i > 0 && i % 10 === 0) {
      assert.equal(autoguard.readAutoGuardConfigSnapshotCached(hotCfg).idx, 0);
    }
  }

  const stats = autoguard.getAutoGuardCacheStats().configSnapshots;
  assert.equal(stats.maxEntries, 32);
  assert.equal(stats.size, 32, '守卫配置快照缓存容量必须严格受限于 32');
  assert.ok(stats.evictions >= 8, '超过 32 个文件应触发 LRU 淘汰');

  const parsesBeforeHot = stats.parses;
  assert.equal(autoguard.readAutoGuardConfigSnapshotCached(hotCfg).idx, 0);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.parses, parsesBeforeHot);

  assert.equal(autoguard.readAutoGuardConfigSnapshotCached(coldCfg).idx, 1);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.parses, parsesBeforeHot + 1);
});

test('W13-A-6: meter-autoguard 相同状态负载免无变重写，变更参数与显式强制写入正常原子落盘', (t) => {
  const tmpDir = makeTempDir('w13a-autoguard-nowrite-');
  autoguard.clearAutoGuardCachesForTest();
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    autoguard.clearAutoGuardCachesForTest();
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  const stateDir = path.join(tmpDir, 'state');
  const configDir = path.join(tmpDir, 'gemini-config');
  const modulesPath = path.join(stateDir, 'modules.json');
  const opts = {
    stateDir,
    configDir,
    _nodeProbe: () => ({ ok: true, command: 'node', version: process.version })
  };

  // 1. 首次启用正常原子落盘
  const applied1 = autoguard.applyAutoGuard({ ...opts, mode: 'smart', protectOutsideWorkspace: true });
  assert.equal(applied1.ok, true);
  assert.equal(applied1.status.status, 'enabled');
  assert.equal(applied1.status.mode, 'smart');

  const rawAfterFirst = fs.readFileSync(modulesPath, 'utf8');
  const parsedFirst = JSON.parse(rawAfterFirst);
  const skipsBefore = autoguard.getAutoGuardCacheStats().configSnapshots.writeSkips;

  // 2. 相同负载重复 applyAutoGuard：不得触发任何 renameSync 写盘
  const renameSpy = t.mock.method(fs, 'renameSync');
  const applied2 = autoguard.applyAutoGuard({ ...opts, mode: 'smart', protectOutsideWorkspace: true });
  assert.equal(applied2.ok, true);
  assert.equal(applied2.changed, false);
  assert.equal(renameSpy.mock.callCount(), 0, '相同守卫状态负载二次 apply 不应触发 renameSync 写盘');
  renameSpy.mock.restore();

  assert.equal(fs.readFileSync(modulesPath, 'utf8'), rawAfterFirst, '免重写后 modules.json 内容与 lastUpdated 保持不变');
  assert.ok(autoguard.getAutoGuardCacheStats().configSnapshots.writeSkips > skipsBefore);

  // 3. 显式强制写入（forceWrite: true）：即使负载相同也必须执行原子落盘
  const forceRenameSpy = t.mock.method(fs, 'renameSync');
  const appliedForce = autoguard.applyAutoGuard({
    ...opts,
    mode: 'smart',
    protectOutsideWorkspace: true,
    forceWrite: true
  });
  assert.equal(appliedForce.ok, true);
  assert.ok(forceRenameSpy.mock.callCount() >= 1, '显式 forceWrite: true 必须保留强制原子落盘路径');
  forceRenameSpy.mock.restore();

  // 4. 实质状态变更（切换 mode 与 protectOutsideWorkspace）：必须正常原子落盘并刷新读取状态
  const appliedChanged = autoguard.applyAutoGuard({
    ...opts,
    mode: 'strict_auto',
    protectOutsideWorkspace: false
  });
  assert.equal(appliedChanged.ok, true);
  assert.equal(appliedChanged.changed, true);
  assert.equal(appliedChanged.status.mode, 'strict_auto');
  assert.equal(appliedChanged.status.protectOutsideWorkspace, false);

  const parsedAfterChange = JSON.parse(fs.readFileSync(modulesPath, 'utf8'));
  assert.equal(parsedAfterChange.modules.autoguard.mode, 'strict_auto');
  assert.equal(parsedAfterChange.modules.autoguard.protectOutsideWorkspace, false);
  assert.notEqual(parsedAfterChange.modules.autoguard.mode, parsedFirst.modules.autoguard.mode);

  // 5. 连续两次 disableAutoGuard：第二次相同关闭状态应免重写
  assert.equal(autoguard.disableAutoGuard(opts).ok, true);
  const disableRenameSpy = t.mock.method(fs, 'renameSync');
  const disabledAgain = autoguard.disableAutoGuard(opts);
  assert.equal(disabledAgain.ok, true);
  assert.equal(disabledAgain.changed, false);
  assert.equal(disableRenameSpy.mock.callCount(), 0, '连续重复 disableAutoGuard 不应触发无谓写盘');
  disableRenameSpy.mock.restore();
});

test('W13-A-7: meter-autoguard 状态轮询命中快照缓存，且 writeAutoGuardStateJsonSync 支持强制直写与回退', (t) => {
  const tmpDir = makeTempDir('w13a-autoguard-poll-');
  autoguard.clearAutoGuardCachesForTest();
  rehydrate.clearRehydrateCacheForTest();
  t.after(() => {
    autoguard.clearAutoGuardCachesForTest();
    rehydrate.clearRehydrateCacheForTest();
    cleanupDir(tmpDir);
  });

  const stateDir = path.join(tmpDir, 'state');
  const configDir = path.join(tmpDir, 'gemini-config');
  const opts = {
    stateDir,
    configDir,
    _nodeProbe: () => ({ ok: true, command: 'node', version: process.version })
  };

  assert.equal(autoguard.applyAutoGuard(opts).ok, true);

  // 连续轮询 getAutoGuardStatus 应命中 autoguard 配置快照缓存与 rehydrate hooks.json 缓存
  const s1 = autoguard.getAutoGuardStatus(opts);
  const hitsAfterFirst = autoguard.getAutoGuardCacheStats().configSnapshots.hits;
  const s2 = autoguard.getAutoGuardStatus(opts);
  const s3 = autoguard.getAutoGuardStatus(opts);

  assert.equal(s1.status, 'enabled');
  assert.equal(s2.status, 'enabled');
  assert.equal(s3.status, 'enabled');
  assert.ok(
    autoguard.getAutoGuardCacheStats().configSnapshots.hits >= hitsAfterFirst + 2,
    '连续状态轮询应命中守卫配置快照缓存'
  );

  // writeAutoGuardStateJsonSync 显式 forceWrite 与 fallback 验证
  const customFile = path.join(tmpDir, 'custom-guard-state.json');
  const basePayload = { enabled: true, mode: 'guard_only' };
  assert.equal(autoguard.writeAutoGuardStateJsonSync(customFile, basePayload).ok, true);

  const skipRes = autoguard.writeAutoGuardStateJsonSync(customFile, basePayload);
  assert.equal(skipRes.ok, true);
  assert.equal(skipRes.skippedUnchanged, true);

  const forceRes = autoguard.writeAutoGuardStateJsonSync(customFile, basePayload, { forceWrite: true });
  assert.equal(forceRes.ok, true);
  assert.notEqual(forceRes.skippedUnchanged, true, 'forceWrite: true 必须执行实际写入');

  let fallbackUsed = 0;
  const fallbackStorage = {
    safeWriteJsonSync(targetPath, data) {
      fallbackUsed += 1;
      fs.writeFileSync(targetPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
      return { ok: true, path: targetPath };
    }
  };
  const fbRes = autoguard.writeAutoGuardStateJsonSync(customFile, { enabled: false, mode: 'smart' }, { storage: fallbackStorage });
  assert.equal(fbRes.ok, true);
  assert.equal(fallbackUsed, 1);
  assert.equal(autoguard.getAutoGuardCacheStats().configSnapshots.fallbacks, 1);
});

test('W13-A-8: 零永久禁用词静态守卫检查', () => {
  const forbiddenPatterns = [
    new RegExp('\u9a7e\u9a76\u8231', 'i'),
    new RegExp('cock' + 'pit', 'i'),
    new RegExp('\u5723\u8bde', 'i')
  ];
  const filesToAudit = [
    path.join(ROOT, 'lib', 'meter-rehydrate.js'),
    path.join(ROOT, 'lib', 'meter-autoguard.js'),
    __filename
  ];

  for (const filePath of filesToAudit) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `文件 ${path.relative(ROOT, filePath)} 命中永久禁用词模式: ${pattern}`
      );
    }
  }
});
