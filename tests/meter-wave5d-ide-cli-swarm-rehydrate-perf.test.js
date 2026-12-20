'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const wslUtils = require('../lib/wsl-bridge-utils');
const ideBridge = require('../lib/ide-bridge');
const cliAdapter = require('../lib/meter-cli-adapter');
const cliCompanion = require('../lib/meter-cli-companion');
const swarmBridge = require('../lib/swarm-native-bridge');
const rehydrate = require('../lib/meter-rehydrate');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createTrackedFs(realFs = fs, { failOnRead = false } = {}) {
  const openFds = new Set();
  let openCount = 0;
  let closeCount = 0;
  return {
    openSync(...args) {
      const fd = realFs.openSync(...args);
      openCount += 1;
      openFds.add(fd);
      return fd;
    },
    fstatSync(fd) {
      return realFs.fstatSync(fd);
    },
    readSync(...args) {
      if (failOnRead) throw new Error('simulated_eio_read_failure');
      return realFs.readSync(...args);
    },
    closeSync(fd) {
      closeCount += 1;
      openFds.delete(fd);
      return realFs.closeSync(fd);
    },
    statSync(...args) {
      return realFs.statSync(...args);
    },
    getMetrics() {
      return {
        openCount,
        closeCount,
        leakedFds: openFds.size
      };
    }
  };
}

test('W5-D WSL: UNC 大小写/斜杠边界兼容与双向路径有界 LRU 缓存命中', () => {
  wslUtils.clearWslPathCaches();

  // UNC 大小写混合、双斜杠、反斜杠混排与长路径前缀
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\WSL.LOCALHOST\\Ubuntu-24.04\\home\\dev\\repo\\'),
    '/home/dev/repo'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\WSL$\\Debian/etc//hosts/'),
    '/etc/hosts'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('//wsl.localhost//Ubuntu///var\\log//app/'),
    '/var/log/app'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\?\\UNC\\WSL.LOCALHOST\\Ubuntu\\tmp\\demo'),
    '/tmp/demo'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('//?/C:/Users//Alice\\AppData//Local/'),
    '/mnt/c/Users/Alice/AppData/Local'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\Ubuntu\\'),
    '/'
  );
  assert.equal(
    wslUtils.windowsPathToWslPath('\\\\wsl.localhost\\'),
    null
  );

  // 反向转换边界：多余斜杠、挂载盘符与 legacy wsl$
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/home//dev/repo/', 'Ubuntu-24.04'),
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\repo'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/', 'Ubuntu-24.04'),
    '\\\\wsl.localhost\\Ubuntu-24.04'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/home/dev/', 'Debian', { legacyWslDollar: true }),
    '\\\\wsl$\\Debian\\home\\dev'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/mnt/d//Projects/App/', 'Ubuntu-24.04'),
    'D:\\Projects\\App'
  );
  assert.equal(
    wslUtils.wslPathToWindowsUncPath('/mnt/c/', 'Ubuntu-24.04'),
    'C:\\'
  );

  // 验证 LRU 缓存命中
  const beforeHits = wslUtils.getWslCacheStats();
  for (let i = 0; i < 20; i++) {
    assert.equal(
      wslUtils.windowsPathToWslPath('\\\\WSL.LOCALHOST\\Ubuntu-24.04\\home\\dev\\repo\\'),
      '/home/dev/repo'
    );
    assert.equal(
      wslUtils.wslPathToWindowsUncPath('/home//dev/repo/', 'Ubuntu-24.04'),
      '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\repo'
    );
  }
  const afterHits = wslUtils.getWslCacheStats();
  assert.equal(afterHits.winToWsl.hits - beforeHits.winToWsl.hits, 20);
  assert.equal(afterHits.wslToWin.hits - beforeHits.wslToWin.hits, 20);

  // 验证有界容量淘汰（不超过上限 512）
  for (let i = 0; i < 620; i++) {
    wslUtils.windowsPathToWslPath(`C:\\Work\\Proj\\file-${i}.js`);
  }
  const boundedStats = wslUtils.getWslCacheStats();
  assert.ok(boundedStats.winToWsl.size <= boundedStats.winToWsl.maxSize);
  assert.ok(boundedStats.winToWsl.evictions > 0, '超出容量后应触发 LRU 淘汰');

  // 验证 probeWindowsHostPathsFromWsl 探测缓存命中与目录变更自动刷新
  const tmpDir = makeTempDir('w5d-wsl-probe-');
  try {
    const usersRoot = path.join(tmpDir, 'mnt', 'c', 'Users');
    const wslHome = path.join(tmpDir, 'home', 'dev');
    fs.mkdirSync(path.join(usersRoot, 'DevWin', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    fs.mkdirSync(wslHome, { recursive: true });

    const opts = {
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/10_interop' },
      procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
      homeDir: wslHome,
      winUsersRoot: usersRoot
    };
    const r1 = wslUtils.probeWindowsHostPathsFromWsl(opts);
    const s1 = wslUtils.getWslCacheStats().hostProbe.hits;
    const r2 = wslUtils.probeWindowsHostPathsFromWsl(opts);
    const s2 = wslUtils.getWslCacheStats().hostProbe.hits;
    assert.equal(r1.discoverySource, 'mnt_users_scored');
    assert.equal(r2.winUserProfileWsl, r1.winUserProfileWsl);
    assert.equal(s2, s1 + 1, '相同参数且目录未变时应命中宿主探测缓存');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    wslUtils.clearWslPathCaches();
  }
});

test('W5-D CLI 适配器与伴生监控: 大文件尾部定长块读取、fd 零泄漏、UTF-8 截断与半行 JSON 容错', () => {
  const tmpDir = makeTempDir('w5d-cli-tail-');
  cliCompanion.clearCompanionCaches();
  try {
    const logPath = path.join(tmpDir, 'large-session.jsonl');
    const lines = [];
    // 构造超过 400KB 且包含多字节 UTF-8 中文内容的超大 JSONL
    const cnPadding = '中文上下文测试片段'.repeat(18);
    for (let i = 0; i < 900; i++) {
      lines.push(JSON.stringify({
        seq: i,
        sessionId: 'cli-sess-w5d',
        model: 'gemini-3.5-pro',
        cwd: tmpDir,
        usedTokens: 10000 + i * 25,
        limitTokens: 1000000,
        note: `${cnPadding}-${i}`,
        timestampMs: 1730000000000 + i * 1000
      }));
    }
    // 注入损坏 JSON 行、非对象 JSON 行，以及尾部未闭合的写入中半行 JSON
    lines.push('{corrupt_json_line_missing_quotes');
    lines.push('["non-object-array-line"]');
    lines.push(JSON.stringify({
      seq: 901,
      sessionId: 'cli-sess-w5d',
      model: 'gemini-3.5-pro',
      cwd: tmpDir,
      usedTokens: 88888,
      limitTokens: 1000000,
      note: '最新有效记录-中文校验',
      timestampMs: 1730009999000
    }));
    const rawBody = lines.join('\n') + '\n{"seq":902,"partial":"正在写入的半行';
    fs.writeFileSync(logPath, rawBody, 'utf8');

    // 1. 正常定长尾部读取，校验只读取有界字节、无 UTF-8 乱码、句柄完全闭合
    const trackedFs = createTrackedFs(fs);
    const tailRes = cliAdapter.readTailJsonlRecordsSync(logPath, {
      maxBytes: 16384,
      maxRecords: 50,
      fs: trackedFs
    });
    const m1 = trackedFs.getMetrics();
    assert.equal(m1.openCount, 1);
    assert.equal(m1.closeCount, 1);
    assert.equal(m1.leakedFds, 0, '正常路径下必须关闭文件描述符');
    assert.equal(tailRes.ok, true);
    assert.equal(tailRes.stats.truncated, true);
    assert.ok(tailRes.stats.bytesRead <= 16384);
    assert.equal(tailRes.stats.droppedPartialHead, true);
    assert.equal(tailRes.stats.droppedPartialTail, true);
    assert.ok(tailRes.stats.corruptLines >= 3, '应隔离统计损坏行、非对象行与末尾半行');
    assert.equal(tailRes.latest?.seq, 901);
    assert.equal(tailRes.latest?.usedTokens, 88888);
    assert.equal(tailRes.latest?.note, '最新有效记录-中文校验');
    assert.equal(tailRes.records.some(r => String(r.note || '').includes('\uFFFD')), false, 'UTF-8 边界对齐后不应产生替换字符乱码');

    // 2. 模拟 readSync 抛出异常时，finally 仍必须 100% 关闭 fd
    const failingFs = createTrackedFs(fs, { failOnRead: true });
    assert.throws(() => {
      cliAdapter.readFileTailChunkSync(logPath, { maxBytes: 4096, fs: failingFs });
    }, /simulated_eio_read_failure/);
    const m2 = failingFs.getMetrics();
    assert.equal(m2.openCount, 1);
    assert.equal(m2.closeCount, 1);
    assert.equal(m2.leakedFds, 0, '异常路径下 finally 必须关闭文件描述符');

    // 3. 验证 companion 尾部摘要缓存复用与文件更新后自动失效
    const sum1 = cliCompanion.collectCliSessionTailSummary(logPath, { maxBytes: 16384 });
    assert.equal(sum1.ok, true);
    assert.equal(sum1.fromCache, false);
    assert.equal(sum1.sessionId, 'cli-sess-w5d');
    assert.equal(sum1.usedTokens, 88888);

    const sum2 = cliCompanion.collectCliSessionTailSummary(logPath, { maxBytes: 16384 });
    assert.equal(sum2.ok, true);
    assert.equal(sum2.fromCache, true, '文件 (mtimeMs, size) 未变时应直接复用摘要缓存');
    assert.equal(sum2.usedTokens, 88888);

    // 追加新行后自动刷新
    fs.appendFileSync(logPath, '\n' + JSON.stringify({
      seq: 903,
      sessionId: 'cli-sess-w5d',
      model: 'gemini-3.5-pro',
      cwd: tmpDir,
      usedTokens: 91234,
      limitTokens: 1000000,
      timestampMs: 1730010005000
    }) + '\n', 'utf8');
    const sum3 = cliCompanion.collectCliSessionTailSummary(logPath, { maxBytes: 16384 });
    assert.equal(sum3.ok, true);
    assert.equal(sum3.fromCache, false);
    assert.equal(sum3.usedTokens, 91234);
  } finally {
    cliCompanion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W5-D Swarm: 150+ 节点 O(N) 线性拓扑构建、环路安全防护与磁盘 Map 预索引反查', () => {
  const N = 155;
  const coordinatorId = 'conv-coord-root';
  const members = [
    { name: 'coordinator', role: 'coordinator', conversation_id: coordinatorId, status: 'active', model: 'gemini-4-neon' }
  ];
  const sessions = [];
  const messages = [];

  for (let i = 1; i <= N; i++) {
    const cid = `conv-worker-${String(i).padStart(3, '0')}`;
    const parentId = i <= 15
      ? coordinatorId
      : `conv-worker-${String(((i - 1) % 15) + 1).padStart(3, '0')}`;
    members.push({
      name: `worker-${i}`,
      role: i <= 15 ? 'lead' : 'worker',
      conversation_id: cid,
      parentConversationId: parentId,
      status: i % 5 === 0 ? 'completed' : 'working',
      model: 'gemini-4-neon'
    });
    sessions.push({
      conversationId: cid,
      totalTokens: 1000 + i * 50,
      updatedAtMs: 1730000000000 + i * 100
    });
    messages.push({
      sender: 'coordinator',
      recipient: `worker-${i}`,
      ts: 1730000000000 + i * 10
    });
    messages.push({
      sender: `worker-${i}`,
      to: parentId,
      mentions: ['coordinator'],
      ts: 1730000010000 + i * 10
    });
  }

  // 注入一对互相指向的环路节点，验证 BFS 环路防死循环
  members.push(
    { name: 'cycle-a', conversation_id: 'conv-cycle-a', parentConversationId: 'conv-cycle-b' },
    { name: 'cycle-b', conversation_id: 'conv-cycle-b', parentConversationId: 'conv-cycle-a' }
  );

  const t0 = performance.now();
  const topo = swarmBridge.buildSwarmTopology({
    swarmId: 'swarm-scale-150',
    title: 'Scale 150 Test',
    coordinatorId,
    members,
    sessions,
    messages
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(topo.nodeCount, N + 3);
  assert.equal(topo.coordinatorId, coordinatorId);
  assert.equal(topo.maxDepth, 2);
  assert.ok(topo.edgeCount >= N, '应聚合生成完整通信边');
  assert.equal(topo.linkedMessageCount, messages.length);
  assert.ok(elapsedMs < 200, `150+ 节点 O(N) 拓扑构建应在毫秒级完成，实际耗时 ${elapsedMs.toFixed(2)}ms`);

  const coordNode = topo.nodes.find(n => n.id === coordinatorId);
  assert.equal(coordNode.sentCount, N);
  assert.equal(coordNode.receivedCount, N);
  assert.equal(coordNode.childIds.length, 15);

  // 磁盘 Map 预索引：150 个 worker 反查均通过单次目录扫描 + O(1) Map 命中
  const tmpAppData = makeTempDir('w5d-swarm-disk-');
  swarmBridge.clearSwarmDiskCacheForTest();
  try {
    const swarmDir = path.join(tmpAppData, 'brain', coordinatorId, '.system_generated', 'swarm');
    fs.mkdirSync(swarmDir, { recursive: true });
    fs.writeFileSync(path.join(swarmDir, 'swarm.json'), JSON.stringify({ title: 'Scale Disk Swarm' }), 'utf8');
    fs.writeFileSync(path.join(swarmDir, 'members.json'), JSON.stringify({ members }), 'utf8');
    fs.writeFileSync(
      path.join(swarmDir, 'board.jsonl'),
      messages.map(m => JSON.stringify(m)).join('\n') + '\n',
      'utf8'
    );

    const d0 = performance.now();
    for (let i = 1; i <= N; i++) {
      const cid = `conv-worker-${String(i).padStart(3, '0')}`;
      const st = swarmBridge.inspectConversationSwarmDiskState({
        conversationId: cid,
        appDataDir: tmpAppData
      });
      assert.equal(st.hasSwarm, true);
      assert.equal(st.swarmId, coordinatorId);
      assert.equal(st.member, `worker-${i}`);
    }
    const diskElapsedMs = performance.now() - d0;
    assert.ok(diskElapsedMs < 1500, `150 次磁盘反查耗时过长: ${diskElapsedMs.toFixed(2)}ms`);

    const loaded = swarmBridge.loadSwarmTopologyFromDisk(swarmDir, { coordinatorId });
    assert.equal(loaded.nodeCount, N + 3);
    assert.equal(loaded.messageCount, messages.length);
  } finally {
    swarmBridge.clearSwarmDiskCacheForTest();
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }
});

test('W5-D 压缩回水: JSONL 截断行/坏行单行隔离自愈与大文件流式有界扫描', () => {
  const tmpDir = makeTempDir('w5d-rehydrate-');
  try {
    // 1. 内存文本单行隔离测试
    const mixed = [
      JSON.stringify({ role: 'user', content: '第一步需求说明' }),
      '{"role":"user","content":"被截断的一半',
      'not json at all',
      '12345',
      JSON.stringify({ role: 'checkpoint', summary: '压缩前检查点摘要' })
    ].join('\n');
    const parsed = rehydrate.parseJsonlLinesTolerant(mixed);
    assert.equal(parsed.records.length, 2);
    assert.equal(parsed.stats.validLines, 2);
    assert.equal(parsed.stats.corruptLines, 3);

    // 2. 构造 > 512KB 大文件（含多字节 UTF-8、超长脏行、损坏行、末尾半行）
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
    const chunks = [];
    for (let i = 0; i < 800; i++) {
      chunks.push(JSON.stringify({
        conversationId: 'conv-rehydrate-01',
        forkFrom: 'conv-origin-00',
        role: i % 10 === 0 ? 'user' : 'assistant',
        content: `第 ${i} 条历史轨迹记录-中文多字节测试-${'数据'.repeat(60)}`
      }));
    }
    // 插入一条超长异常行（超过 maxLineBytes 阈值，应被流式丢弃而非 OOM）
    chunks.push(`{"role":"assistant","blob":"${'x'.repeat(30000)}"}`);
    chunks.push('{broken-middle-line');
    chunks.push(JSON.stringify({
      conversationId: 'conv-rehydrate-01',
      forkFrom: 'conv-origin-00',
      role: 'user',
      content: '请继续完成 W5-D 验收'
    }));
    chunks.push(JSON.stringify({
      conversationId: 'conv-rehydrate-01',
      role: 'checkpoint',
      summary: '已完成核心模块改造并进入单测阶段'
    }));
    fs.writeFileSync(transcriptPath, chunks.join('\n') + '\n{"role":"assistant","content":"尾部截断', 'utf8');

    const trackedFs = createTrackedFs(fs);
    const tailCtx = rehydrate.extractRehydrateContextFromJsonl(transcriptPath, {
      mode: 'tail',
      maxBytes: 65536,
      chunkBytes: 8192,
      maxLineBytes: 16384,
      maxRecords: 100,
      fs: trackedFs
    });
    const fm = trackedFs.getMetrics();
    assert.equal(fm.openCount, 1);
    assert.equal(fm.closeCount, 1);
    assert.equal(fm.leakedFds, 0, '流式扫描必须关闭 fd');
    assert.equal(tailCtx.ok, true);
    assert.equal(tailCtx.recovered, true);
    assert.equal(tailCtx.truncated, true);
    assert.ok(tailCtx.scannedBytes <= 65536, '流式有界扫描不得超过 maxBytes');
    assert.equal(tailCtx.conversationId, 'conv-rehydrate-01');
    assert.equal(tailCtx.forkFrom, 'conv-origin-00');
    assert.ok(tailCtx.recentUserPrompts.includes('请继续完成 W5-D 验收'));
    assert.ok(tailCtx.recentCheckpoints.includes('已完成核心模块改造并进入单测阶段'));
    assert.ok(tailCtx.stats.corruptLines >= 2, '应跳过中间坏行与末尾截断行');
    assert.equal(tailCtx.stats.skippedOversizedLines, 1, '应隔离跳过超过 maxLineBytes 的异常巨行');
    assert.equal(tailCtx.stats.droppedPartialTail, true);

    // 3. head 模式有界扫描校验
    const headScan = rehydrate.scanTranscriptJsonlBounded(transcriptPath, {
      mode: 'head',
      maxBytes: 4096,
      chunkBytes: 1024,
      maxRecords: 5
    });
    assert.equal(headScan.ok, true);
    assert.equal(headScan.truncated, true);
    assert.ok(headScan.scannedBytes <= 4096);
    assert.ok(headScan.records.length > 0 && headScan.records.length <= 5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W5-D IDE 桥接: 文件 (mtimeMs, size) 元数据快照复用、写入失效与 daemon 目录签名缓存', async () => {
  const tmpDir = makeTempDir('w5d-ide-cache-');
  ideBridge.clearIdeBridgeSnapshotCache();
  try {
    // 1. readJsonFileSnapshotCached 文件元数据缓存命中与失效
    const stateFile = path.join(tmpDir, 'bridge-state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ rev: 1, status: 'idle' }), 'utf8');

    const d1 = ideBridge.readJsonFileSnapshotCached(stateFile);
    const d2 = ideBridge.readJsonFileSnapshotCached(stateFile);
    const d3 = ideBridge.readJsonFileSnapshotCached(stateFile);
    assert.deepEqual(d1, { rev: 1, status: 'idle' });
    assert.deepEqual(d2, d1);
    assert.deepEqual(d3, d1);
    const st1 = ideBridge.getIdeBridgeSnapshotCacheStats().jsonFiles;
    assert.equal(st1.parses, 1, '文件未变化时应仅解析一次 JSON');
    assert.equal(st1.hits, 2, '后续两次读取应直接命中元数据缓存');

    // 修改文件内容（size 变化），应立即重新解析
    fs.writeFileSync(stateFile, JSON.stringify({ rev: 2, status: 'active', tokens: 42000 }), 'utf8');
    const d4 = ideBridge.readJsonFileSnapshotCached(stateFile);
    assert.equal(d4.rev, 2);
    assert.equal(d4.tokens, 42000);
    const st2 = ideBridge.getIdeBridgeSnapshotCacheStats().jsonFiles;
    assert.equal(st2.parses, 2, '文件变更后应重新解析 JSON');

    // 2. createIdeBridge /ide-status-summary 在 snapshotFiles (mtimeMs, size) 未变时复用轻量快照
    let collectCalls = 0;
    let quotaCalls = 0;
    const sessId = '11111111-2222-3333-4444-555555555555';
    const mockHub = {
      origin: 'https://127.0.0.1:59111',
      httpsOrigin: 'https://127.0.0.1:59111',
      httpOrigin: 'http://127.0.0.1:59112',
      httpsPort: 59111,
      httpPort: 59112,
      pid: process.pid,
      mtimeMs: Date.now()
    };
    const bridge = ideBridge.createIdeBridge({
      workspacePath: tmpDir,
      snapshotFiles: [stateFile],
      discoverLiveDaemonHubs: () => [mockHub],
      inspectProcessCommandLines: async () => new Map([[process.pid, `agy.exe --hub --add-dir=${tmpDir}`]]),
      connect: async () => ({
        call: async () => ({
          trajectorySummaries: {
            [sessId]: {
              summary: 'Idle Cache Session',
              workspacePath: tmpDir,
              lastModifiedTime: Date.now()
            }
          }
        })
      }),
      collect: async () => {
        collectCalls += 1;
        return {
          workspacePath: tmpDir,
          latest: { actual: 12000 + collectCalls * 100, budget: 100000, model: 'gemini-4-neon' }
        };
      },
      fetchQuotaSnapshotFromHost: async () => {
        quotaCalls += 1;
        return { snapshot: { badgeText: '85%', pools: [] } };
      },
      getPluginSettings: () => ({}),
      savePluginSettings: () => ({ ok: true })
    });

    try {
      const s1 = await bridge.dispatch('/ide-status-summary', {});
      const s2 = await bridge.dispatch('/ide-status-summary', {});
      assert.equal(s1.ok, true);
      assert.equal(s2.ok, true);
      assert.equal(collectCalls, 1, '监控文件未变时二次状态轮询应复用快照不重复 collect');
      assert.equal(quotaCalls, 1, '监控文件未变时二次状态轮询应复用快照不重复拉取 quota');
      assert.equal(bridge.getSnapshotCacheStats().hits, 1);

      // 监控文件变更后立即失效重新采集
      fs.writeFileSync(stateFile, JSON.stringify({ rev: 3, status: 'updated', extra: 'changed-size' }), 'utf8');
      const s3 = await bridge.dispatch('/ide-status-summary', {});
      assert.equal(s3.ok, true);
      assert.equal(collectCalls, 2, '监控文件 (mtimeMs, size) 变化后应刷新快照');

      // 显式 force: true 或 /save-settings 写操作均应失效缓存
      await bridge.dispatch('/save-settings', { panelLanguage: 'zh-CN' });
      await bridge.dispatch('/ide-status-summary', {});
      assert.equal(collectCalls, 3, '保存设置后应立即清空桥接状态快照缓存');
    } finally {
      bridge.dispose();
    }

    // 3. discoverIdeHubs 目录元数据签名缓存命中测试（使用隔离空 daemonDir）
    const daemonDir = path.join(tmpDir, 'daemon');
    fs.mkdirSync(daemonDir, { recursive: true });
    const h1 = await ideBridge.discoverIdeHubs({ daemonDir, skipProcessInspection: true });
    const h2 = await ideBridge.discoverIdeHubs({ daemonDir, skipProcessInspection: true });
    assert.deepEqual(h1, []);
    assert.deepEqual(h2, []);
    assert.ok(ideBridge.getIdeBridgeSnapshotCacheStats().hubDiscovery.hits >= 1, 'daemonDir 未变化时 discoverIdeHubs 应命中目录元数据缓存');
  } finally {
    ideBridge.clearIdeBridgeSnapshotCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
