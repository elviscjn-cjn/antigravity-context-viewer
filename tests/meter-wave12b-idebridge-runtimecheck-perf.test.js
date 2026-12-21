'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ideBridge = require('../lib/ide-bridge');
const runtimeCheck = require('../lib/runtime-check');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('W12-B-1: ide-bridge JSON 快照有界 LRU 缓存命中、深拷贝防外部污染与改写即时失效', (t) => {
  const tmpDir = makeTempDir('w12b-ide-json-');
  ideBridge.clearIdeBridgeCacheForTest();
  t.after(() => {
    ideBridge.clearIdeBridgeCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const filePath = path.join(tmpDir, 'SnapshotMeta.json');
  const initialPayload = {
    rev: 1,
    nested: { active: true, tags: ['a', 'b'] }
  };
  fs.writeFileSync(filePath, JSON.stringify(initialPayload), 'utf8');

  const first = ideBridge.readJsonFileSnapshotCached(filePath);
  assert.deepEqual(first, initialPayload);

  // 外部篡改返回对象与嵌套数组，不应污染内部缓存
  first.rev = 999;
  first.nested.active = false;
  first.nested.tags.push('polluted');

  const second = ideBridge.readJsonFileSnapshotCached(filePath);
  assert.deepEqual(second, initialPayload, '缓存命中必须返回深拷贝，避免外部修改污染');

  // Windows 下不同大小写路径归一为同一个缓存键
  if (process.platform === 'win32') {
    const upperVariant = filePath.toUpperCase();
    const third = ideBridge.readJsonFileSnapshotCached(upperVariant, { platform: 'win32' });
    assert.deepEqual(third, initialPayload);
  }

  const statsAfterHits = ideBridge.getIdeBridgeCacheStats();
  assert.equal(statsAfterHits.maxEntries, 64);
  assert.equal(statsAfterHits.jsonFiles.maxEntries, 64);
  assert.equal(statsAfterHits.jsonFiles.parses, 1, '文件未变更时仅应解析一次');
  assert.ok(statsAfterHits.jsonFiles.hits >= 1);

  // 文件内容改写（size 改变）时应即时失效并重读
  const updatedPayload = {
    rev: 2,
    nested: { active: false, tags: ['a', 'b', 'c'] },
    extra: 'changed-content'
  };
  fs.writeFileSync(filePath, JSON.stringify(updatedPayload), 'utf8');

  const afterWrite = ideBridge.readJsonFileSnapshotCached(filePath);
  assert.deepEqual(afterWrite, updatedPayload);
  const statsAfterWrite = ideBridge.getIdeBridgeCacheStats();
  assert.equal(statsAfterWrite.jsonFiles.parses, 2, '文件改写后应重新解析');
  assert.ok(statsAfterWrite.jsonFiles.invalidations >= 1);

  // 显式按路径失效后应重新解析
  const invalidatedCount = ideBridge.invalidateIdeBridgeFileCache(filePath);
  assert.equal(invalidatedCount, 1);
  const afterManualInvalidate = ideBridge.readJsonFileSnapshotCached(filePath);
  assert.deepEqual(afterManualInvalidate, updatedPayload);
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.parses, 3);

  // 删除文件后应返回 null 并自动清理缓存条目
  fs.unlinkSync(filePath);
  assert.equal(ideBridge.readJsonFileSnapshotCached(filePath), null);
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.size, 0);

  // clearIdeBridgeCacheForTest 归零重置
  ideBridge.clearIdeBridgeCacheForTest();
  const cleared = ideBridge.getIdeBridgeCacheStats();
  assert.equal(cleared.totalSize, 0);
  assert.equal(cleared.totalHits, 0);
  assert.equal(cleared.totalMisses, 0);
});

test('W12-B-2: ide-bridge 文本快照缓存命中与 JSON/文本双缓存容量 64 LRU 淘汰守卫', (t) => {
  const tmpDir = makeTempDir('w12b-ide-lru-');
  ideBridge.clearIdeBridgeCacheForTest();
  t.after(() => {
    ideBridge.clearIdeBridgeCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. 文本文件缓存命中与改写失效
  const noteFile = path.join(tmpDir, 'session-note.txt');
  fs.writeFileSync(noteFile, 'line-1\nline-2', 'utf8');

  assert.equal(ideBridge.readTextFileSnapshotCached(noteFile), 'line-1\nline-2');
  assert.equal(ideBridge.readTextFileSnapshotCached(noteFile), 'line-1\nline-2');
  assert.equal(ideBridge.getIdeBridgeCacheStats().textFiles.reads, 1);
  assert.equal(ideBridge.getIdeBridgeCacheStats().textFiles.hits, 1);

  fs.writeFileSync(noteFile, 'line-1\nline-2\nline-3-updated', 'utf8');
  assert.equal(ideBridge.readTextFileSnapshotCached(noteFile), 'line-1\nline-2\nline-3-updated');
  assert.equal(ideBridge.getIdeBridgeCacheStats().textFiles.reads, 2);

  // 2. 构造 76 个 JSON 与文本文件验证有界容量 64 与 LRU 淘汰
  ideBridge.clearIdeBridgeCacheForTest();
  const hotJsonPath = path.join(tmpDir, 'item-0.json');
  const coldJsonPath = path.join(tmpDir, 'item-1.json');

  for (let i = 0; i < 76; i++) {
    const jp = path.join(tmpDir, `item-${i}.json`);
    const tp = path.join(tmpDir, `item-${i}.txt`);
    fs.writeFileSync(jp, JSON.stringify({ idx: i }), 'utf8');
    fs.writeFileSync(tp, `text-body-${i}`, 'utf8');

    const jVal = ideBridge.readJsonFileSnapshotCached(jp);
    const tVal = ideBridge.readTextFileSnapshotCached(tp);
    assert.equal(jVal.idx, i);
    assert.equal(tVal, `text-body-${i}`);

    // 每轮触发一次 hotJsonPath 命中，使其保持在 LRU 队列头部不被淘汰
    if (i > 0 && i % 20 === 0) {
      assert.equal(ideBridge.readJsonFileSnapshotCached(hotJsonPath).idx, 0);
    }
  }

  const stats = ideBridge.getIdeBridgeCacheStats();
  assert.equal(stats.jsonFiles.maxEntries, 64);
  assert.equal(stats.jsonFiles.size, 64, 'JSON 缓存容量必须严格受限于 64');
  assert.ok(stats.jsonFiles.evictions >= 12, '超过 64 个不同文件后必须触发 LRU 淘汰');
  assert.equal(stats.textFiles.maxEntries, 64);
  assert.equal(stats.textFiles.size, 64, '文本缓存容量必须严格受限于 64');
  assert.ok(stats.textFiles.evictions >= 12, '文本缓存超过 64 个不同文件后必须触发 LRU 淘汰');

  // hotJsonPath 仍在缓存中（命中不增加 parses），coldJsonPath 已被淘汰（重读会增加 parses）
  const parsesBeforeHot = ideBridge.getIdeBridgeCacheStats().jsonFiles.parses;
  assert.equal(ideBridge.readJsonFileSnapshotCached(hotJsonPath).idx, 0);
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.parses, parsesBeforeHot, '热键应留在 LRU 中不被误淘汰');

  assert.equal(ideBridge.readJsonFileSnapshotCached(coldJsonPath).idx, 1);
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.parses, parsesBeforeHot + 1, '冷键被淘汰后重读应触发重新解析');
});

test('W12-B-3: ide-bridge /ide-status-summary 嵌套对象深拷贝防污染与写操作联动失效', async (t) => {
  const tmpDir = makeTempDir('w12b-ide-summary-');
  ideBridge.clearIdeBridgeCacheForTest();
  t.after(() => {
    ideBridge.clearIdeBridgeCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const snapFile = path.join(tmpDir, 'settings-snap.json');
  fs.writeFileSync(snapFile, JSON.stringify({ theme: 'dark', rev: 1 }), 'utf8');
  assert.deepEqual(ideBridge.readJsonFileSnapshotCached(snapFile), { theme: 'dark', rev: 1 });
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.size, 1);

  let collectCount = 0;
  const sessId = 'aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb';
  const mockHub = {
    origin: 'https://127.0.0.1:59221',
    httpsOrigin: 'https://127.0.0.1:59221',
    httpOrigin: 'http://127.0.0.1:59222',
    httpsPort: 59221,
    httpPort: 59222,
    pid: process.pid,
    mtimeMs: Date.now()
  };

  const bridge = ideBridge.createIdeBridge({
    workspacePath: tmpDir,
    snapshotFiles: [snapFile],
    discoverLiveDaemonHubs: () => [mockHub],
    inspectProcessCommandLines: async () => new Map([[process.pid, `agy.exe --hub --add-dir=${tmpDir}`]]),
    connect: async () => ({
      call: async () => ({
        trajectorySummaries: {
          [sessId]: {
            summary: 'W12B Session',
            workspacePath: tmpDir,
            lastModifiedTime: Date.now()
          }
        }
      })
    }),
    collect: async () => {
      collectCount += 1;
      return {
        workspacePath: tmpDir,
        latest: { actual: 10000 + collectCount * 500, budget: 200000, model: 'gemini-4-neon' }
      };
    },
    fetchQuotaSnapshotFromHost: async () => ({
      snapshot: {
        badgeText: '90%',
        pools: [{
          poolKey: 'main',
          title: 'Main Pool',
          percentText: '90%',
          remainingFraction: 0.9,
          status: 'ok',
          buckets: [{ windowKey: '5h', windowShort: '5h', percentText: '90%', remainingFraction: 0.9 }]
        }]
      }
    }),
    getPluginSettings: () => ({}),
    savePluginSettings: () => ({ ok: true })
  });
  t.after(() => bridge.dispose());

  const s1 = await bridge.dispatch('/ide-status-summary', {});
  assert.equal(s1.ok, true);
  assert.equal(collectCount, 1);

  // 外部篡改深层嵌套的 buckets 字段
  s1.pools[0].buckets[0].percentText = '0%-MUTATED';

  const s2 = await bridge.dispatch('/ide-status-summary', {});
  assert.equal(s2.ok, true);
  assert.equal(collectCount, 1, '文件元数据未变化时应命中状态快照缓存');
  assert.equal(s2.pools[0].buckets[0].percentText, '90%', '嵌套 buckets 字段不应受外部篡改污染');

  // 触发写入路由 /save-settings，应同步失效状态缓存与关联快照文件缓存
  await bridge.dispatch('/save-settings', { panelLanguage: 'zh-CN' });
  assert.equal(ideBridge.getIdeBridgeCacheStats().jsonFiles.size, 0, '写路由应联动失效已配置的快照文件缓存');

  const s3 = await bridge.dispatch('/ide-status-summary', {});
  assert.equal(s3.ok, true);
  assert.equal(collectCount, 2, '写路由失效后应重新采集最新状态');
});

test('W12-B-4: runtime-check 短 TTL (30000ms) 记忆化命中、过期刷新与返回深拷贝防护', (t) => {
  runtimeCheck.clearRuntimeCheckCacheForTest();
  t.after(() => runtimeCheck.clearRuntimeCheckCacheForTest());

  assert.equal(runtimeCheck.DEFAULT_RUNTIME_CACHE_TTL_MS, 30000);
  assert.equal(runtimeCheck.MAX_RUNTIME_PROBE_CACHE_ENTRIES, 64);

  let fakeNow = 1000000;
  let pyVersionText = 'Python 3.12.1\n';
  let nodeVersionText = 'v22.12.0\n';
  let spawnCalls = 0;

  const mockSpawnSync = (cmd, args, opts) => {
    spawnCalls += 1;
    assert.equal(opts.windowsHide, true, 'spawnSync 必须显式携带 windowsHide: true');
    assert.ok(opts.timeout >= 300 && opts.timeout <= 15000, 'spawnSync 必须携带安全 timeout');
    if (cmd.includes('python') || cmd === 'py') {
      return { status: 0, stdout: pyVersionText, stderr: '' };
    }
    return { status: 0, stdout: nodeVersionText, stderr: '' };
  };

  const baseOpts = {
    platform: 'win32',
    _isElectron: true,
    _spawnSync: mockSpawnSync,
    now: () => fakeNow,
    env: { PATH: 'C:\\Tools\\Py312;C:\\Tools\\Node22' }
  };

  // T = 0ms：首次探测，拉起 Node 与 Python 各一次
  const r1 = runtimeCheck.inspectSystemRuntimes(baseOpts);
  assert.equal(r1.node.ok, true);
  assert.equal(r1.node.version, '22.12.0');
  assert.equal(r1.node.cached, false);
  assert.equal(r1.python.ok, true);
  assert.equal(r1.python.version, '3.12.1');
  assert.equal(r1.python.cached, false);
  assert.equal(spawnCalls, 2);

  // 篡改返回对象中的嵌套字段，不应污染缓存
  r1.python.parsed.major = 99;
  r1.python.args.push('--tampered');

  // T = +15000ms（TTL 内）：直接命中缓存，零新增子进程
  fakeNow += 15000;
  const r2 = runtimeCheck.inspectSystemRuntimes(baseOpts);
  assert.equal(r2.node.cached, true);
  assert.equal(r2.python.cached, true);
  assert.equal(r2.python.parsed.major, 3, '返回对象必须深拷贝，防止外部污染缓存');
  assert.deepEqual(r2.python.args, ['--version']);
  assert.equal(spawnCalls, 2, 'TTL 窗口内不得重复拉起外部解释器');

  // T = +30001ms（超出默认 30000ms TTL）：缓存自动过期，探测到新版本
  pyVersionText = 'Python 3.13.2\n';
  nodeVersionText = 'v22.14.0\n';
  fakeNow += 15001;
  const r3 = runtimeCheck.inspectSystemRuntimes(baseOpts);
  assert.equal(r3.node.cached, false);
  assert.equal(r3.node.version, '22.14.0');
  assert.equal(r3.python.cached, false);
  assert.equal(r3.python.version, '3.13.2');
  assert.equal(spawnCalls, 4, '超过 30000ms TTL 后必须自动过期并重新探测');

  const stats = runtimeCheck.getRuntimeCheckCacheStats();
  assert.ok(stats.expirations >= 2, '应记录 TTL 过期次数');
  assert.equal(stats.defaultTtlMs, 30000);
});

test('W12-B-5: runtime-check bypassCache 穿透、clearRuntimeCheckCacheForTest 清空与环境签名隔离', (t) => {
  runtimeCheck.clearRuntimeCheckCacheForTest();
  t.after(() => runtimeCheck.clearRuntimeCheckCacheForTest());

  let count = 0;
  const mockSpawn = (cmd) => {
    count += 1;
    return { status: 0, stdout: `Python 3.12.${count}\n`, stderr: '' };
  };

  const envA = { PATH: 'C:\\PyA', VIRTUAL_ENV: 'C:\\venvA' };
  const envB = { PATH: 'C:\\PyA', VIRTUAL_ENV: 'C:\\venvB' };

  const a1 = runtimeCheck.detectPythonRuntimeVersion({ platform: 'win32', env: envA, _spawnSync: mockSpawn });
  assert.equal(a1.version, '3.12.1');
  assert.equal(a1.cached, false);

  const a2 = runtimeCheck.detectPythonRuntimeVersion({ platform: 'win32', env: envA, _spawnSync: mockSpawn });
  assert.equal(a2.version, '3.12.1');
  assert.equal(a2.cached, true);
  assert.equal(count, 1);

  // 1. options.bypassCache === true 穿透缓存，强制重跑子进程
  const aBypass = runtimeCheck.detectPythonRuntimeVersion({
    platform: 'win32',
    env: envA,
    bypassCache: true,
    _spawnSync: mockSpawn
  });
  assert.equal(aBypass.version, '3.12.2');
  assert.equal(aBypass.cached, false);
  assert.equal(count, 2);

  // 2. 环境签名变化（如 VIRTUAL_ENV 切换）生成不同缓存键，避免误命中旧解释器
  const b1 = runtimeCheck.detectPythonRuntimeVersion({ platform: 'win32', env: envB, _spawnSync: mockSpawn });
  assert.equal(b1.version, '3.12.3');
  assert.equal(b1.cached, false);
  assert.equal(count, 3);

  // 3. clearRuntimeCheckCacheForTest() 立即清空缓存并重置统计
  runtimeCheck.clearRuntimeCheckCacheForTest();
  const clearedStats = runtimeCheck.getRuntimeCheckCacheStats();
  assert.equal(clearedStats.size, 0);
  assert.equal(clearedStats.hits, 0);
  assert.equal(clearedStats.misses, 0);

  const a3 = runtimeCheck.detectPythonRuntimeVersion({ platform: 'win32', env: envA, _spawnSync: mockSpawn });
  assert.equal(a3.version, '3.12.4');
  assert.equal(a3.cached, false);
  assert.equal(count, 4);
});

test('W12-B-6: runtime-check 缓存容量 64 有界 LRU 淘汰与瞬态超时不粘滞守卫', (t) => {
  runtimeCheck.clearRuntimeCheckCacheForTest();
  t.after(() => runtimeCheck.clearRuntimeCheckCacheForTest());

  const okSpawn = () => ({ status: 0, stdout: 'v22.14.0\n', stderr: '' });
  for (let i = 0; i < 80; i++) {
    const res = runtimeCheck.probeRuntimeCommandVersion(`node-tool-${i}`, ['-v'], { _spawnSync: okSpawn });
    assert.equal(res.ok, true);
  }

  const stats = runtimeCheck.getRuntimeCheckCacheStats();
  assert.equal(stats.maxEntries, 64);
  assert.equal(stats.size, 64, 'runtime-check 缓存容量必须严格不超过 64');
  assert.ok(stats.evictions >= 16, '写入 80 条不同探测键后应触发 LRU 淘汰');

  // 模拟同步抛出 ETIMEDOUT，确认记录 timeout 且绝不粘滞缓存
  let attempts = 0;
  const throwTimeoutThenOk = () => {
    attempts += 1;
    if (attempts === 1) {
      const err = new Error('spawnSync ETIMEDOUT');
      err.code = 'ETIMEDOUT';
      throw err;
    }
    return { status: 0, stdout: 'Python 3.12.9\n', stderr: '' };
  };
  const t1 = runtimeCheck.probeRuntimeCommandVersion('py-throw-timeout', ['--version'], {
    _spawnSync: throwTimeoutThenOk
  });
  assert.equal(t1.ok, false);
  assert.equal(t1.timedOut, true);
  const t2 = runtimeCheck.probeRuntimeCommandVersion('py-throw-timeout', ['--version'], {
    _spawnSync: throwTimeoutThenOk
  });
  assert.equal(t2.ok, true);
  assert.equal(t2.version, '3.12.9');
  assert.equal(attempts, 2);
});

test('W12-B-7: 静态与动态 windowsHide: true 及安全 timeout 守卫', (t) => {
  runtimeCheck.clearRuntimeCheckCacheForTest();
  t.after(() => runtimeCheck.clearRuntimeCheckCacheForTest());

  // 1. 静态检查 lib/runtime-check.js 与 lib/ide-bridge.js 中所有子进程调用均携带 windowsHide: true 与 timeout
  const runtimeSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'runtime-check.js'), 'utf8');
  const ideBridgeSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'ide-bridge.js'), 'utf8');

  const runtimeSpawnCalls = runtimeSrc.match(/spawnSyncFn?\s*\([\s\S]{0,260}?\}\s*\)/g) || [];
  assert.ok(runtimeSpawnCalls.length >= 1, 'lib/runtime-check.js 应存在受控 spawnSync 调用');
  for (const snippet of runtimeSpawnCalls) {
    assert.match(snippet, /windowsHide\s*:\s*true/, 'runtime-check 子进程调用必须显式设置 windowsHide: true');
    assert.match(snippet, /timeout\s*:/, 'runtime-check 子进程调用必须显式设置 timeout');
  }
  assert.equal(/\bexecFileSync\s*\(/.test(runtimeSrc), false, 'runtime-check 不应存在未受控的 execFileSync 调用');

  const bridgeExecCalls = ideBridgeSrc.match(/execFile\s*\([\s\S]{0,360}?\}/g) || [];
  assert.ok(bridgeExecCalls.length >= 2, 'lib/ide-bridge.js 应覆盖 win32 与 POSIX 进程检查');
  for (const snippet of bridgeExecCalls) {
    assert.match(snippet, /windowsHide\s*:\s*true/, 'ide-bridge 子进程调用必须显式设置 windowsHide: true');
    assert.match(snippet, /timeout\s*:/, 'ide-bridge 子进程调用必须显式设置 timeout');
  }

  // 2. 动态检查极端 timeout 参数均被夹紧到安全范围 [300, 15000]
  const observedOpts = [];
  const captureSpawn = (_cmd, _args, opts) => {
    observedOpts.push(opts);
    return { status: 0, stdout: 'v22.14.0\n', stderr: '' };
  };

  runtimeCheck.probeRuntimeCommandVersion('node-t-low', ['-v'], { timeoutMs: 10, bypassCache: true, _spawnSync: captureSpawn });
  runtimeCheck.probeRuntimeCommandVersion('node-t-high', ['-v'], { timeoutMs: 999999, bypassCache: true, _spawnSync: captureSpawn });
  runtimeCheck.probeRuntimeCommandVersion('node-t-nan', ['-v'], { timeoutMs: NaN, bypassCache: true, _spawnSync: captureSpawn });

  assert.equal(observedOpts.length, 3);
  assert.equal(observedOpts[0].windowsHide, true);
  assert.equal(observedOpts[0].timeout, 300);
  assert.equal(observedOpts[1].windowsHide, true);
  assert.equal(observedOpts[1].timeout, 15000);
  assert.equal(observedOpts[2].windowsHide, true);
  assert.equal(observedOpts[2].timeout, 3000);
});

test('W12-B-8: 零永久禁用词守卫（ide-bridge.js、runtime-check.js 与 W12-B 单测）', () => {
  const forbiddenTerms = [
    '\u9a7e\u9a76\u8231',
    'cock' + 'pit',
    '\u5723\u8bde'
  ];
  const filesToScan = [
    path.join(__dirname, '..', 'lib', 'ide-bridge.js'),
    path.join(__dirname, '..', 'lib', 'runtime-check.js'),
    __filename
  ];

  for (const file of filesToScan) {
    const content = fs.readFileSync(file, 'utf8');
    const lower = content.toLowerCase();
    for (const term of forbiddenTerms) {
      assert.equal(
        lower.includes(term.toLowerCase()),
        false,
        `${path.basename(file)} 严禁出现永久禁用词`
      );
    }
  }
});
