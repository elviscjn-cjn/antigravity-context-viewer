'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const collector = require('../lib/meter-collector');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeAnnotationsDir(agDir, count) {
  const annDir = path.join(agDir, 'annotations');
  fs.mkdirSync(annDir, { recursive: true });
  for (let i = 0; i < count; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const archived = i % 2 === 0 ? 'true' : 'false';
    fs.writeFileSync(path.join(annDir, `${id}.pbtxt`), `title:"Session ${i}" archived:${archived}\n`, 'utf8');
  }
  return annDir;
}

function createSummariesDb(agDir, rows) {
  const dbPath = path.join(agDir, 'conversation_summaries.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER);');
    const stmt = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const r of rows) {
      stmt.run(
        r.id,
        r.title || '',
        r.preview || '',
        r.workspaceUris || '',
        r.projectId || '',
        r.stepCount || 0,
        r.status || 'idle',
        r.killed ? 1 : 0
      );
    }
  } finally {
    db.close();
  }
  return dbPath;
}

function makeCollectSessionFetch(cid) {
  const steps = [
    {
      type: 'CORTEX_STEP_TYPE_USER_INPUT',
      userInput: { userResponse: '检查历史会话切换热路径性能', items: [{ text: '检查历史会话切换热路径性能' }] },
      metadata: { createdAt: '2026-12-25T05:00:00.000Z' }
    },
    {
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      plannerResponse: { response: '已完成快速切换链路校验。' },
      metadata: { createdAt: '2026-12-25T05:00:02.000Z', completedAt: '2026-12-25T05:00:03.000Z' }
    }
  ];
  const gm = [
    {
      stepIndices: [1],
      chatModel: {
        model: 'MODEL_GEMINI_4_NEON',
        modelDisplayName: 'Gemini 4 Neon',
        usage: { inputTokens: 1200, cacheReadTokens: 600, outputTokens: 180 }
      }
    }
  ];
  return async (url, init) => {
    const method = String(url).split('/').pop();
    const body = init?.body ? JSON.parse(init.body) : {};
    const okJson = (obj) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(obj),
      json: async () => obj
    });
    if (method === 'GetAllCascadeTrajectories') {
      return okJson({
        trajectorySummaries: {
          [cid]: {
            status: 'CASCADE_RUN_STATUS_IDLE',
            stepCount: steps.length,
            lastModifiedTime: '2026-12-25T05:00:03.000Z'
          }
        }
      });
    }
    if (method === 'GetCascadeTrajectory') {
      return okJson({
        status: 'CASCADE_RUN_STATUS_IDLE',
        numTotalSteps: steps.length,
        numTotalGeneratorMetadata: gm.length,
        trajectory: { cascadeId: cid, steps: steps.slice(), generatorMetadata: gm.slice(), metadata: {} }
      });
    }
    if (method === 'GetCascadeTrajectorySteps') {
      const off = Number(body.stepOffset || 0);
      return okJson({ steps: steps.slice(off) });
    }
    if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
      const off = Number(body.generatorMetadataOffset || 0);
      return okJson({ generatorMetadata: gm.slice(off) });
    }
    return okJson({});
  };
}

function createFakeSpawnChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdout.destroy = () => {
    child.stdoutDestroyed = true;
  };
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    return true;
  };
  return child;
}

test('R15-05: collect 切换未缓存历史会话时跳过 1000 个 .pbtxt 全扫且单轮复用 knownProbeIds', async () => {
  collector.clearIncrementalReadCachesForTest();
  const root = makeTempDir('ag-r15-05-collect-');
  const agDir = path.join(root, 'antigravity');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const cidSqlite = '11111111-1111-4111-8111-111111111111';
  const cidSpy = '22222222-2222-4222-8222-222222222222';
  const origin = 'https://127.0.0.1:49815';

  try {
    const annDir = createFakeAnnotationsDir(agDir, 1000);
    createSummariesDb(agDir, [
      { id: cidSqlite, title: 'SQLite Fast Title A', workspaceUris: '["file:///D:/work/demo-a"]', stepCount: 2, status: 'idle', killed: 0 },
      { id: cidSpy, title: 'SQLite Fast Title B', workspaceUris: '["file:///D:/work/demo-b"]', stepCount: 2, status: 'idle', killed: 0 }
    ]);
    const probeStateFile = path.join(stateDir, 'quota-autostart-state.json');
    fs.writeFileSync(probeStateFile, JSON.stringify({ knownProbeConversationIds: [] }), 'utf8');

    const idxNoArchived = collector.loadConversationSummariesIndex([agDir], { includeArchived: false });
    assert.equal(idxNoArchived.get(cidSqlite)?.title, 'SQLite Fast Title A');
    assert.equal(idxNoArchived._annArchivedMap, undefined);

    const directResult = await collector.collect(origin, cidSqlite, {
      agDir,
      stateDir,
      csrfToken: 'test-csrf',
      sessionFetch: makeCollectSessionFetch(cidSqlite),
      allowDaemonFallback: false,
      allowHostOriginFallback: false
    });
    assert.equal(directResult.session.explicitTitle, 'SQLite Fast Title A');

    collector.clearIncrementalReadCachesForTest();
    let pbtxtStatSyncCount = 0;
    let annDirReaddirCount = 0;
    let probeStateExistsOrReadCount = 0;
    const origStatSync = fs.statSync;
    const origReaddirSync = fs.readdirSync;
    const origExistsSync = fs.existsSync;
    const normAnnDir = path.resolve(annDir).toLowerCase();
    const normProbeState = path.resolve(probeStateFile).toLowerCase();

    fs.statSync = function patchedStatSync(p, ...rest) {
      const s = String(p || '');
      if (s.toLowerCase().endsWith('.pbtxt')) pbtxtStatSyncCount += 1;
      return origStatSync.call(fs, p, ...rest);
    };
    fs.readdirSync = function patchedReaddirSync(p, ...rest) {
      const resolved = path.resolve(String(p || '')).toLowerCase();
      if (resolved === normAnnDir) annDirReaddirCount += 1;
      return origReaddirSync.call(fs, p, ...rest);
    };
    fs.existsSync = function patchedExistsSync(p) {
      const resolved = path.resolve(String(p || '')).toLowerCase();
      if (resolved === normProbeState) probeStateExistsOrReadCount += 1;
      return origExistsSync.call(fs, p);
    };

    try {
      const spyResult = await collector.collect(origin, cidSpy, {
        agDir,
        stateDir,
        csrfToken: 'test-csrf',
        sessionFetch: makeCollectSessionFetch(cidSpy),
        allowDaemonFallback: false,
        allowHostOriginFallback: false
      });
      assert.equal(spyResult.conversation, cidSpy);
      assert.equal(spyResult.session.steps, 2);
      assert.equal(pbtxtStatSyncCount, 0, 'collect 切未缓存历史会话时 .pbtxt statSync 次数必须严格为 0');
      assert.equal(annDirReaddirCount, 0, 'collect 切未缓存历史会话时不得扫描 annotations 目录');
      assert.ok(
        probeStateExistsOrReadCount <= 1,
        `单次 collect 周期内 quota-autostart-state.json 同步文件校验必须 <= 1 次，实际=${probeStateExistsOrReadCount}`
      );
    } finally {
      fs.statSync = origStatSync;
      fs.readdirSync = origReaddirSync;
      fs.existsSync = origExistsSync;
    }
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('R15-05: loadAnnotationsArchivedIndex 基于目录 mtimeMs 与 5 秒 TTL 增量缓存命中时 .pbtxt statSync 为 0', () => {
  collector.clearIncrementalReadCachesForTest();
  const root = makeTempDir('ag-r15-05-ann-cache-');
  const agDir = path.join(root, 'antigravity');
  fs.mkdirSync(agDir, { recursive: true });

  try {
    const annDir = createFakeAnnotationsDir(agDir, 1000);
    const normAnnDir = path.resolve(annDir).toLowerCase();
    let pbtxtStatSyncCount = 0;
    let annDirReaddirCount = 0;
    const origStatSync = fs.statSync;
    const origReaddirSync = fs.readdirSync;
    const origNow = Date.now;

    let fakeNow = origNow();
    Date.now = () => fakeNow;
    fs.statSync = function patchedStatSync(p, ...rest) {
      if (String(p || '').toLowerCase().endsWith('.pbtxt')) pbtxtStatSyncCount += 1;
      return origStatSync.call(fs, p, ...rest);
    };
    fs.readdirSync = function patchedReaddirSync(p, ...rest) {
      if (path.resolve(String(p || '')).toLowerCase() === normAnnDir) annDirReaddirCount += 1;
      return origReaddirSync.call(fs, p, ...rest);
    };

    try {
      const first = collector.loadAnnotationsArchivedIndex([agDir]);
      assert.equal(first.size, 1000);
      assert.equal(pbtxtStatSyncCount, 1000);
      assert.equal(annDirReaddirCount, 1);

      first.set('mutated-by-caller', true);
      pbtxtStatSyncCount = 0;
      annDirReaddirCount = 0;

      fakeNow += 1000;
      const second = collector.loadAnnotationsArchivedIndex([agDir]);
      assert.equal(second.size, 1000);
      assert.equal(second.has('mutated-by-caller'), false);
      assert.equal(pbtxtStatSyncCount, 0, '目录 mtimeMs 未变且在 5 秒 TTL 内必须 0 次 .pbtxt statSync');
      assert.equal(annDirReaddirCount, 0, '目录缓存命中时不得重复 readdirSync');

      const newCid = '99999999-9999-4999-8999-999999999999';
      fs.writeFileSync(path.join(annDir, `${newCid}.pbtxt`), 'archived: true\n', 'utf8');
      const curDirStat = origStatSync.call(fs, annDir);
      const nextMtimeSec = (curDirStat.mtimeMs + 2000) / 1000;
      fs.utimesSync(annDir, nextMtimeSec, nextMtimeSec);

      const third = collector.loadAnnotationsArchivedIndex([agDir]);
      assert.equal(third.get(newCid), true, '目录 mtimeMs 变化后必须立即失效并读出新归档');
      assert.equal(annDirReaddirCount, 1);

      const targetCid = '00000000-0000-4000-8000-000000000001';
      assert.equal(third.get(targetCid), false);
      const savedDirStat = origStatSync.call(fs, annDir);
      fs.writeFileSync(path.join(annDir, `${targetCid}.pbtxt`), 'title:"Updated" archived:true\n', 'utf8');
      fs.utimesSync(annDir, savedDirStat.atimeMs / 1000, savedDirStat.mtimeMs / 1000);

      pbtxtStatSyncCount = 0;
      const beforeTtl = collector.loadAnnotationsArchivedIndex([agDir]);
      assert.equal(beforeTtl.get(targetCid), false);
      assert.equal(pbtxtStatSyncCount, 0);

      fakeNow += collector.ANNOTATIONS_DIR_INDEX_CACHE_TTL_MS + 100;
      const afterTtl = collector.loadAnnotationsArchivedIndex([agDir]);
      assert.equal(afterTtl.get(targetCid), true, '超过 5 秒 TTL 后必须刷新缓存并捕获已有文件变更');
      assert.equal(pbtxtStatSyncCount, 1001);
    } finally {
      Date.now = origNow;
      fs.statSync = origStatSync;
      fs.readdirSync = origReaddirSync;
    }
  } finally {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('R15-06: listRunningWslDistrosAsync 与 discoverWslGeminiDirsAsync 全程 0 次 spawnSync，支持单飞、UTF-16LE/UTF-8、超时销毁与 ENOENT 10 分钟负缓存', async () => {
  collector.clearIncrementalReadCachesForTest();
  const collectorSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
  const discoverStart = collectorSrc.indexOf('async function discoverWslGeminiDirsAsync(');
  const discoverEnd = collectorSrc.indexOf('function resolvePrimaryGeminiDirs(', discoverStart);
  assert.ok(discoverStart > 0 && discoverEnd > discoverStart);
  const discoverBody = collectorSrc.slice(discoverStart, discoverEnd);
  assert.match(discoverBody, /await\s+listRunningWslDistrosAsync\s*\(/);
  assert.doesNotMatch(discoverBody, /\blistRunningWslDistros\s*\(/);
  assert.doesNotMatch(discoverBody, /\bspawnSync\s*\(/);

  let nativeSpawnSyncCalls = 0;
  const origSpawnSync = childProcess.spawnSync;
  const origNow = Date.now;
  let fakeNow = origNow();
  childProcess.spawnSync = function forbiddenSpawnSync(...args) {
    nativeSpawnSyncCalls += 1;
    return origSpawnSync.apply(childProcess, args);
  };
  Date.now = () => fakeNow;

  try {
    let spawnCount = 0;
    const inflightChildren = [];
    const mockSpawnUtf16 = (cmd, args) => {
      spawnCount += 1;
      assert.equal(cmd, 'wsl.exe');
      assert.deepEqual(args, ['--list', '--running', '--quiet']);
      const child = createFakeSpawnChild();
      inflightChildren.push(child);
      setTimeout(() => {
        const payload = Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from('Ubuntu-24.04\r\ndocker-desktop\r\nDebian\r\n', 'utf16le')
        ]);
        child.stdout.emit('data', payload.subarray(0, 12));
        child.stdout.emit('data', payload.subarray(12));
        child.emit('close', 0);
      }, 15);
      return child;
    };

    const [singleA, singleB, singleC] = await Promise.all([
      collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: mockSpawnUtf16 }),
      collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: mockSpawnUtf16 }),
      collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: mockSpawnUtf16 })
    ]);
    assert.equal(spawnCount, 1, '并发调用必须走单飞，只启动 1 次异步子进程');
    assert.deepEqual(singleA.map(d => d.name), ['Ubuntu-24.04', 'Debian']);
    assert.deepEqual(singleB.map(d => d.name), ['Ubuntu-24.04', 'Debian']);
    assert.deepEqual(singleC.map(d => d.name), ['Ubuntu-24.04', 'Debian']);

    let probed = [];
    const discovered = await collector.discoverWslGeminiDirsAsync({
      platform: 'win32',
      includeWsl: true,
      execFile: (_cmd, _args, _opts, cb) => {
        setTimeout(() => cb(null, Buffer.from('Arch\nUbuntu\n', 'utf8')), 5);
        return { kill() {} };
      },
      wslProbeFn: async (d) => {
        probed.push(d.name);
        return null;
      }
    });
    assert.deepEqual(discovered.distros, ['Arch', 'Ubuntu']);
    assert.deepEqual(probed, ['Arch', 'Ubuntu']);

    let nonZeroCalls = 0;
    const nonZeroRes = await collector.listRunningWslDistrosAsync({
      platform: 'win32',
      spawn: () => {
        nonZeroCalls += 1;
        const child = createFakeSpawnChild();
        setTimeout(() => {
          child.stdout.emit('data', Buffer.from('Ubuntu\n', 'utf8'));
          child.emit('close', 1);
        }, 5);
        return child;
      }
    });
    assert.equal(nonZeroCalls, 1);
    assert.deepEqual(nonZeroRes, []);

    let timedOutChild = null;
    const timeoutRes = await collector.listRunningWslDistrosAsync({
      platform: 'win32',
      wslListTimeoutMs: 25,
      spawn: () => {
        timedOutChild = createFakeSpawnChild();
        return timedOutChild;
      }
    });
    assert.deepEqual(timeoutRes, []);
    assert.equal(timedOutChild.killed, true, '超时后必须销毁挂起子进程');
    assert.equal(timedOutChild.stdoutDestroyed, true, '超时后必须销毁 stdout 流');

    let enoentCalls = 0;
    const enoentSpawn = () => {
      enoentCalls += 1;
      const child = createFakeSpawnChild();
      setTimeout(() => {
        const err = new Error('spawn wsl.exe ENOENT');
        err.code = 'ENOENT';
        child.emit('error', err);
      }, 5);
      return child;
    };
    const enoent1 = await collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: enoentSpawn });
    assert.deepEqual(enoent1, []);
    assert.equal(enoentCalls, 1);

    fakeNow += 5 * 60 * 1000;
    const enoent2 = await collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: enoentSpawn });
    assert.deepEqual(enoent2, []);
    assert.equal(enoentCalls, 1, 'ENOENT 后 10 分钟负缓存窗口内不得重复 spawn');

    fakeNow += collector.WSL_ENOENT_NEGATIVE_CACHE_TTL_MS;
    const enoent3 = await collector.listRunningWslDistrosAsync({ platform: 'win32', spawn: enoentSpawn });
    assert.deepEqual(enoent3, []);
    assert.equal(enoentCalls, 2, '超过 10 分钟负缓存窗口后应允许重新探测');

    const syncCompat = collector.listRunningWslDistros({
      platform: 'win32',
      spawnSync: () => ({ status: 0, stdout: Buffer.from('Ubuntu-Sync\n', 'utf8') })
    });
    assert.deepEqual(syncCompat.map(d => d.name), ['Ubuntu-Sync']);
    assert.equal(nativeSpawnSyncCalls, 0, 'discoverWslGeminiDirsAsync 与异步探测全程原生 spawnSync 次数必须严格为 0');
  } finally {
    Date.now = origNow;
    childProcess.spawnSync = origSpawnSync;
    collector.clearIncrementalReadCachesForTest();
  }
});
