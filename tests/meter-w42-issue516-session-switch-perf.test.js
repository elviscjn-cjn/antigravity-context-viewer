'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT_DIR = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector.js'));
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core.js'));
const cmdkMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav.js'));
const MAIN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'main.js'), 'utf8');

function extractMainFunctionSource(source, funcName) {
  const sig = `function ${funcName}(`;
  const start = source.indexOf(sig);
  assert.notEqual(start, -1, `Expected ${sig} in main.js`);
  const paramOpen = source.indexOf('(', start);
  let paramDepth = 0;
  let paramClose = -1;
  for (let i = paramOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') paramDepth += 1;
    else if (ch === ')') {
      paramDepth -= 1;
      if (paramDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  const bodyStart = source.indexOf('{', paramClose);
  let depth = 0;
  let inStr = null;
  let inRegex = false;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (inRegex) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '/') inRegex = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function ${funcName}`);
}

function writeTranscriptFixture(agDir, cid, stepCount) {
  const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
  const convDir = path.join(agDir, 'conversations');
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(convDir, { recursive: true });
  const trPath = path.join(logDir, 'transcript.jsonl');
  const pbPath = path.join(convDir, `${cid}.pb`);
  const baseMs = Date.UTC(2026, 11, 22, 9, 0, 0);
  const lines = [];
  for (let s = 0; s < stepCount; s += 1) {
    const tsIso = new Date(baseMs + s * 1000).toISOString();
    if (s % 2 === 0) {
      lines.push(JSON.stringify({
        step_index: s,
        type: 'USER_INPUT',
        source: 'USER_EXPLICIT',
        created_at: tsIso,
        content: `Session ${cid.slice(0, 8)} user prompt #${s}`
      }));
    } else {
      lines.push(JSON.stringify({
        step_index: s,
        callId: `${cid}-tr-call-${s}`,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: tsIso,
        model: 'gemini-4-neon',
        input_tokens: 2400 + s * 10,
        cache_read_tokens: 18000 + s * 20,
        output_tokens: 300,
        content: `Assistant response step ${s}`
      }));
    }
  }
  fs.writeFileSync(trPath, `${lines.join('\n')}\n`, 'utf8');
  fs.writeFileSync(pbPath, Buffer.from(`PB-${cid}-${stepCount}`, 'utf8'));
  return { trPath, pbPath, baseMs };
}

function referenceAlignTurnFootersWithTurns(toolbarMetaList = [], turnsList = [], options = {}) {
  const metas = Array.isArray(toolbarMetaList) ? toolbarMetaList : [];
  const turns = Array.isArray(turnsList) ? turnsList : [];
  const M = metas.length;
  const T = turns.length;
  const result = new Array(M).fill(null);
  if (M === 0 || T === 0) return result;
  const boundTurnKeys = new Set();
  if (M <= T) {
    const offset = T - M;
    for (let i = 0; i < M; i += 1) {
      const tr = turns[offset + i];
      const k = tr?.turnKey ? String(tr.turnKey) : '';
      if (!tr || (k && boundTurnKeys.has(k))) continue;
      if (k) boundTurnKeys.add(k);
      result[i] = tr;
    }
    return result;
  }
  const targetSid = String(options.sessionId || '').trim();
  const turnsByKey = new Map();
  for (const tr of turns) {
    const k = tr?.turnKey ? String(tr.turnKey) : '';
    if (k && !turnsByKey.has(k)) turnsByKey.set(k, tr);
  }
  let preservedCount = 0;
  for (let i = 0; i < M; i += 1) {
    const meta = metas[i];
    if (!meta || typeof meta !== 'object') continue;
    const existingKey = String(meta.existingTurnKey || '').trim();
    const existingSid = String(meta.existingSessionId || '').trim();
    if (!existingKey) continue;
    if (targetSid && existingSid && existingSid !== targetSid) continue;
    const matched = turnsByKey.get(existingKey);
    if (!matched || boundTurnKeys.has(existingKey)) continue;
    boundTurnKeys.add(existingKey);
    result[i] = matched;
    preservedCount += 1;
  }
  if (options.turnsSource === 'fallback' && preservedCount === 0 && !options.hasUnmappedLaterCalls) {
    const startIdx = M - T;
    for (let i = startIdx; i < M; i += 1) {
      const tr = turns[i - startIdx];
      const k = tr?.turnKey ? String(tr.turnKey) : '';
      if (!tr || (k && boundTurnKeys.has(k))) continue;
      if (k) boundTurnKeys.add(k);
      result[i] = tr;
    }
    return result;
  }
  const firstTurnIdx = Number(turns[0]?.turnIndex);
  const startsFromHead = !Number.isFinite(firstTurnIdx) || firstTurnIdx <= 1;
  if (startsFromHead) {
    let nextTurnCursor = 0;
    for (let i = 0; i < M && nextTurnCursor < T; i += 1) {
      if (result[i]) {
        const boundIdx = turns.indexOf(result[i]);
        if (boundIdx >= nextTurnCursor) nextTurnCursor = boundIdx + 1;
        continue;
      }
      while (nextTurnCursor < T) {
        const cand = turns[nextTurnCursor];
        const k = cand?.turnKey ? String(cand.turnKey) : '';
        nextTurnCursor += 1;
        if (!cand || (k && boundTurnKeys.has(k))) continue;
        if (k) boundTurnKeys.add(k);
        result[i] = cand;
        break;
      }
    }
  } else if (preservedCount === 0) {
    return result;
  }
  return result;
}

test('Issue #516 (1): 静置 >30s cv.at 刷新且其他会话入账时 Timeline 热缓存 100% 命中，本会话入账与清空账本正确失效，容量 >= 64', async (t) => {
  collector.clearIncrementalReadCachesForTest();
  collector.clearSessionSummaryCacheForTest();

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w42-516-tl-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const agDir = path.join(root, 'ag');
  const agCliDir = path.join(root, 'ag-cli');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  assert.ok(collector.MAX_SESSION_TIMELINE_RESULT_CACHE_ENTRIES >= 64);
  assert.ok(collector.getSessionSummaryHotCacheStats().timelineCapacity >= 64);

  const cidHistory = '11111111-aaaa-4aaa-8aaa-111111111111';
  const cidActiveOther = '22222222-bbbb-4bbb-8bbb-222222222222';
  const fixHist = writeTranscriptFixture(agDir, cidHistory, 80);
  const fixOther = writeTranscriptFixture(agDir, cidActiveOther, 20);

  const opts = { agDir, agCliDir, stateDir, skipWsl: true, useWorker: false };
  const baseConvEntry = {
    result: {
      conversation: cidHistory,
      generatorCount: 40,
      cascadeStatus: 'CASCADE_RUN_STATUS_IDLE',
      session: { steps: 80, lastCheckpointIndex: 1, total: { high: 96000 } },
      latest: { actual: 48000, used: 48000 }
    },
    incMeta: {
      numTotalSteps: 80,
      generatorCount: 40,
      cascadeStatus: 'CASCADE_RUN_STATUS_IDLE',
      lastModifiedTime: '2026-12-22T09:02:00.000Z',
      lastStepSig: 'DONE|24|0|0|0|0'
    },
    stepCount: 80,
    ContextUsed: 48000,
    totalTrajectoryTokens: 96000,
    checkpointIndex: 1,
    at: 1766394000000
  };
  collector.setConversationCacheEntryForTest(`http://127.0.0.1:42000/${cidHistory}`, baseConvEntry);

  const tlInitial = await collector.collectSessionTimelineAsync(cidHistory, opts);
  assert.equal(tlInitial.cascadeId, cidHistory);
  const initialCallCount = tlInitial.totalCalls;
  assert.ok(initialCallCount >= 40);

  collector.setConversationCacheEntryForTest(`http://127.0.0.1:42000/${cidHistory}`, {
    ...baseConvEntry,
    at: baseConvEntry.at + 65000
  });

  const recOther = collector.recordModelCalls([{
    callId: `${cidActiveOther}-live-call-999`,
    cascadeId: cidActiveOther,
    stepIndex: 25,
    model: 'gemini-4-neon',
    inputTokens: 3200,
    cacheReadTokens: 15000,
    outputTokens: 410,
    totalTokens: 18610,
    timestamp: fixOther.baseMs + 30000,
    date: '2026-12-22'
  }], { agDir });
  assert.equal(recOther.ok, true);
  assert.equal(recOther.changed, true);

  const statsBeforeWarm = collector.getSessionSummaryHotCacheStats();
  const tWarm0 = performance.now();
  const tlWarmHit = await collector.collectSessionTimelineAsync(cidHistory, opts);
  const warmElapsedMs = performance.now() - tWarm0;
  const statsAfterWarm = collector.getSessionSummaryHotCacheStats();

  assert.equal(tlWarmHit, tlInitial);
  assert.equal(statsAfterWarm.timelineMainThreadCacheHits, statsBeforeWarm.timelineMainThreadCacheHits + 1);
  assert.ok(warmElapsedMs < 25, `Expected hot timeline hit < 25ms, got ${warmElapsedMs.toFixed(2)}ms`);

  const recSelf = collector.recordModelCalls([{
    callId: `${cidHistory}-self-ledger-call-81`,
    cascadeId: cidHistory,
    stepIndex: 81,
    model: 'gemini-4-neon',
    inputTokens: 5000,
    cacheReadTokens: 44000,
    outputTokens: 620,
    totalTokens: 49620,
    timestamp: fixHist.baseMs + 95000,
    date: '2026-12-22'
  }], { agDir });
  assert.equal(recSelf.ok, true);
  assert.equal(recSelf.changed, true);

  const tlAfterSelfWrite = await collector.collectSessionTimelineAsync(cidHistory, opts);
  assert.notEqual(tlAfterSelfWrite, tlInitial);
  assert.equal(tlAfterSelfWrite.totalCalls, initialCallCount + 1);

  const epochBeforeReset = collector.getSessionSummaryHotCacheStats().ledgerGlobalResetEpoch;
  const clearRes = collector.savePricingLedger({
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    calls: {}
  }, agDir);
  assert.equal(clearRes.ok, true);
  const epochAfterReset = collector.getSessionSummaryHotCacheStats().ledgerGlobalResetEpoch;
  assert.ok(epochAfterReset > epochBeforeReset);

  const tlAfterClear = await collector.collectSessionTimelineAsync(cidHistory, opts);
  assert.notEqual(tlAfterClear, tlAfterSelfWrite);
  assert.equal(tlAfterClear.totalCalls, initialCallCount);
});

test('Issue #516 (2): HISTORY_WORKER_IDLE_MS >= 600000 且 findSubagentChildrenFromConvDirs 按单文件签名增量复用并清理删除项', (t) => {
  assert.ok(
    Number(collector.HISTORY_WORKER_IDLE_MS) >= 600000,
    `Expected HISTORY_WORKER_IDLE_MS >= 600000, got ${collector.HISTORY_WORKER_IDLE_MS}`
  );

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w42-516-subagent-inc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const { DatabaseSync } = require('node:sqlite');
  const convDir = path.join(root, 'conversations');
  fs.mkdirSync(convDir, { recursive: true });

  const parentCid = '99999999-1111-4111-8111-999999999999';
  const childCid1 = '88888888-2222-4222-8222-888888888881';
  const childCid2 = '88888888-2222-4222-8222-888888888882';

  const encodePbLenField = (fieldNo, strVal) => {
    const body = Buffer.from(String(strVal || ''), 'utf8');
    return Buffer.concat([Buffer.from([(fieldNo << 3) | 2, body.length]), body]);
  };
  const buildSubagentMetaBlob = (pCid, subType) => {
    const subInfo = encodePbLenField(1, subType);
    return Buffer.concat([
      Buffer.from([(4 << 3) | 2, subInfo.length]),
      subInfo,
      encodePbLenField(5, pCid)
    ]);
  };
  const makeSessionDb = (cid, blobBuf) => {
    const dbFile = path.join(convDir, `${cid}.db`);
    const db = new DatabaseSync(dbFile);
    db.exec('CREATE TABLE trajectory_metadata_blob (data BLOB); CREATE TABLE gen_metadata (data BLOB);');
    db.prepare('INSERT INTO trajectory_metadata_blob (data) VALUES (?)').run(blobBuf);
    db.close();
    return dbFile;
  };

  for (let i = 0; i < 24; i += 1) {
    const id = `77777777-3333-4333-8333-${String(i).padStart(12, '0')}`;
    makeSessionDb(id, encodePbLenField(1, `standalone-${i}`));
  }
  makeSessionDb(childCid1, buildSubagentMetaBlob(parentCid, 'research'));

  const s0 = collector.getSubagentDbScanStatsForTest();
  const list1 = collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const s1 = collector.getSubagentDbScanStatsForTest();
  assert.equal(list1.length, 1);
  assert.equal(list1[0].childCid, childCid1);
  assert.equal(list1[0].subagentType, 'research');
  assert.equal(s1.dbOpens - s0.dbOpens, 25);

  const mtimeBeforeWal = fs.statSync(convDir).mtimeMs;
  let walRound = 0;
  let walFile = '';
  while (fs.statSync(convDir).mtimeMs === mtimeBeforeWal && walRound < 20) {
    walRound += 1;
    walFile = path.join(convDir, `77777777-3333-4333-8333-000000000000.db-wal`);
    if (fs.existsSync(walFile)) fs.unlinkSync(walFile);
    fs.writeFileSync(walFile, Buffer.from(`simulated-active-wal-activity-${walRound}`, 'utf8'));
  }

  const listAfterWal = collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const s2 = collector.getSubagentDbScanStatsForTest();
  assert.equal(listAfterWal.length, 1);
  assert.equal(s2.dbOpens - s1.dbOpens, 0);

  const addedDbPath = makeSessionDb(childCid2, buildSubagentMetaBlob(parentCid, 'self'));

  const listAfterAdd = collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const s3 = collector.getSubagentDbScanStatsForTest();
  assert.equal(listAfterAdd.length, 2);
  assert.equal(s3.dbOpens - s2.dbOpens, 1);

  const cachedBeforeDelete = s3.cachedDbCount;
  fs.unlinkSync(addedDbPath);

  const listAfterDelete = collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const s4 = collector.getSubagentDbScanStatsForTest();
  assert.equal(listAfterDelete.length, 1);
  assert.equal(s4.dbOpens - s3.dbOpens, 0);
  assert.equal(s4.cachedDbCount, cachedBeforeDelete - 1);
});

test('Issue #516 (3): SESSION_SNAPSHOT_MAX_ENTRIES >= 64、TTL >= 6h 且分屏后台同步支持增量 generatorMetadataOffset 与截断回退 0', async () => {
  const maxEntriesMatch = MAIN_SRC.match(/const\s+SESSION_SNAPSHOT_MAX_ENTRIES\s*=\s*([^;]+);/);
  const ttlMatch = MAIN_SRC.match(/const\s+SESSION_SNAPSHOT_TTL_MS\s*=\s*([^;]+);/);
  assert.ok(maxEntriesMatch, 'SESSION_SNAPSHOT_MAX_ENTRIES should be defined in main.js');
  assert.ok(ttlMatch, 'SESSION_SNAPSHOT_TTL_MS should be defined in main.js');

  const maxEntriesVal = Number(vm.runInNewContext(maxEntriesMatch[1]));
  const ttlMsVal = Number(vm.runInNewContext(ttlMatch[1]));
  assert.ok(maxEntriesVal >= 64, `Expected SESSION_SNAPSHOT_MAX_ENTRIES >= 64, got ${maxEntriesVal}`);
  assert.ok(ttlMsVal >= 6 * 3600 * 1000, `Expected SESSION_SNAPSHOT_TTL_MS >= 6h, got ${ttlMsVal}`);

  const saveFnSrc = extractMainFunctionSource(MAIN_SRC, 'saveSessionSnapshotToCache');
  const readFnSrc = extractMainFunctionSource(MAIN_SRC, 'readSessionSnapshotFromCache');
  const pruneBgFnSrc = extractMainFunctionSource(MAIN_SRC, 'pruneBgPaneSyncMaps');
  const syncBgFnSrc = extractMainFunctionSource(MAIN_SRC, 'syncBackgroundSplitPaneSessions');

  let fakeNow = 1766400000000;
  const fetchRequests = [];
  let fetchResponder = async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) });

  const sandbox = {
    SNAPSHOT_STATE_KEYS: ['count', 'latest', 'sessionCostTotal', 'scan', 'sessionTimeline'],
    SESSION_SNAPSHOT_TTL_MS: ttlMsVal,
    SESSION_SNAPSHOT_MAX_ENTRIES: maxEntriesVal,
    MAX_SESSION_SNAPSHOT_CACHE_ENTRIES: 24,
    MAX_BG_PANE_SYNC_ENTRIES: 64,
    BG_PANE_SYNC_TTL_MS: ttlMsVal,
    sessionSnapshotCache: new Map(),
    bgPaneSyncLastAt: new Map(),
    bgPaneSyncInFlight: new Set(),
    bgPaneSyncSeq: new Map(),
    quotaState: { accountScopeKey: 'acct-test' },
    state: {
      disposed: false,
      route: 'aaaaaaaa-0000-4000-8000-000000000000',
      layout: { panes: [], targets: [] },
      count: 0,
      latest: null,
      sessionCalls: [],
      sessionCallsMap: new Map()
    },
    Date: { now: () => fakeNow },
    sanitizeSnapshotSpeedEval: (x) => x,
    sameRouteId: (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase(),
    discoverVisibleSessionPanes: () => [],
    parseConversationLayout: () => sandbox.state.layout,
    getRendererCsrfToken: () => 'csrf-ok',
    hasLiveHttpBridge: () => false,
    callBackendWithPriority: async () => ({ result: { ok: false } }),
    isTargetStillPresentInWorkspace: () => true,
    renderComposerStatusBar: () => {},
    renderTurnFooterStats: () => {},
    parseGeneratorCall: (row) => ({
      callId: row.id,
      model: row.model || 'gemini-4-neon',
      totalInput: row.totalInput || 12000,
      outputTokens: row.outputTokens || 200
    }),
    fetch: async (url, init) => {
      const parsedBody = JSON.parse(init.body);
      fetchRequests.push({ url, body: parsedBody });
      return fetchResponder(parsedBody);
    },
    window: {},
    Math,
    Number,
    String,
    Boolean,
    Array,
    Map,
    Set
  };
  sandbox.sessionViewSnapshotCache = sandbox.sessionSnapshotCache;
  vm.createContext(sandbox);
  vm.runInContext(`${pruneBgFnSrc}\n${saveFnSrc}\n${readFnSrc}\n${syncBgFnSrc}`, sandbox);

  for (let i = 1; i <= 60; i += 1) {
    const sid = `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    sandbox.state.count = 10 + i;
    sandbox.state.latest = { actual: 1000 * i };
    sandbox.state.sessionCalls = [{ callId: `c-${i}`, generatorIndex: 9 + i }];
    sandbox.state.sessionCallsMap = new Map([[`c-${i}`, sandbox.state.sessionCalls[0]]]);
    sandbox.saveSessionSnapshotToCache(sid);
    fakeNow += 1000;
  }
  assert.equal(sandbox.sessionSnapshotCache.size, 60);

  fakeNow += 4 * 3600 * 1000;
  const firstSid = '10000000-0000-4000-8000-000000000001';
  const preservedFirst = sandbox.readSessionSnapshotFromCache(firstSid);
  assert.ok(preservedFirst, 'Snapshot within 6h TTL and <= 64 capacity must remain cached');
  assert.equal(preservedFirst.generatorMetaOffset, 11);

  const bgPaneId = '20000000-0000-4000-8000-000000000099';
  const activePaneId = 'aaaaaaaa-0000-4000-8000-000000000000';
  sandbox.state.route = activePaneId;
  sandbox.state.layout = {
    panes: [activePaneId, bgPaneId],
    targets: [{ id: activePaneId }, { id: bgPaneId }]
  };
  sandbox.state.count = 120;
  sandbox.state.latest = { actual: 54000, budget: 200000 };
  sandbox.state.sessionCalls = Array.from({ length: 120 }, (_, idx) => ({
    callId: `bg-call-${idx}`,
    generatorIndex: idx,
    totalInput: 10000 + idx
  }));
  sandbox.state.sessionCallsMap = new Map(sandbox.state.sessionCalls.map((c) => [c.callId, c]));
  sandbox.saveSessionSnapshotToCache(bgPaneId);

  fetchResponder = async (body) => {
    if (body.generatorMetadataOffset === 120) {
      return {
        ok: true,
        json: async () => ({
          totalCount: 122,
          generatorMetadata: [
            { id: 'bg-call-120', totalInput: 61000 },
            { id: 'bg-call-121', totalInput: 63000 }
          ]
        })
      };
    }
    return { ok: true, json: async () => ({ generatorMetadata: [] }) };
  };

  fakeNow += 20000;
  sandbox.syncBackgroundSplitPaneSessions(sandbox.state.layout);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(fetchRequests.length, 1);
  assert.equal(fetchRequests[0].body.generatorMetadataOffset, 120);
  const updatedBgSnap = sandbox.readSessionSnapshotFromCache(bgPaneId);
  assert.equal(updatedBgSnap.generatorMetaOffset, 122);
  assert.equal(updatedBgSnap.patch.sessionCalls.length, 122);
  assert.equal(updatedBgSnap.patch.latest.actual, 63000);

  fetchRequests.length = 0;
  fetchResponder = async (body) => {
    if (body.generatorMetadataOffset > 0) {
      return {
        ok: true,
        json: async () => ({
          totalCount: 2,
          generatorMetadata: []
        })
      };
    }
    return {
      ok: true,
      json: async () => ({
        totalCount: 2,
        generatorMetadata: [
          { id: 'bg-reset-0', totalInput: 4000 },
          { id: 'bg-reset-1', totalInput: 5200 }
        ]
      })
    };
  };

  fakeNow += 20000;
  sandbox.syncBackgroundSplitPaneSessions(sandbox.state.layout);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(fetchRequests.length, 2);
  assert.equal(fetchRequests[0].body.generatorMetadataOffset, 122);
  assert.equal(fetchRequests[1].body.generatorMetadataOffset, 0);
  const resetBgSnap = sandbox.readSessionSnapshotFromCache(bgPaneId);
  assert.equal(resetBgSnap.generatorMetaOffset, 2);
  assert.equal(resetBgSnap.patch.sessionCalls.length, 2);
  assert.equal(resetBgSnap.patch.latest.actual, 5200);
});

test('Issue #516 (4): 30,000 个 span/div 代码块节点的模拟聊天树下 checkHostDomCompactionSignals 不扫全量 span,div,p 且 < 10ms 识别压缩横幅', () => {
  const collectCandidatesSrc = extractMainFunctionSource(MAIN_SRC, 'collectCompactionSignalCandidates');
  const checkCompactionSrc = extractMainFunctionSource(MAIN_SRC, 'checkHostDomCompactionSignals');

  let broadSpanDivQueries = 0;
  class PerfNode {
    constructor(tag) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.className = '';
      this._text = '';
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
    }
    get childElementCount() {
      return this.children.length;
    }
    get firstElementChild() {
      return this.children[0] || null;
    }
    setAttribute(k, v) {
      this.attrs.set(String(k), String(v));
    }
    getAttribute(k) {
      return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(String(k));
    }
    appendChild(ch) {
      ch.parentElement = this;
      this.children.push(ch);
      return ch;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      let out = this._text;
      for (let i = 0; i < this.children.length; i += 1) out += this.children[i].textContent;
      return out;
    }
    set textContent(v) {
      this._text = String(v ?? '');
    }
  }

  const convRoot = new PerfNode('div');
  convRoot.setAttribute('data-testid', 'conversation-view');
  const viewport = new PerfNode('div');
  viewport.setAttribute('data-testid', 'autoscroll-viewport');
  const streamList = new PerfNode('div');
  viewport.appendChild(streamList);
  convRoot.appendChild(viewport);

  let createdCodeNodes = 0;
  const semanticIndex = [];
  for (let turn = 0; turn < 300; turn += 1) {
    const turnRow = new PerfNode('div');
    const mdRoot = new PerfNode('div');
    mdRoot.setAttribute('data-markdown-root', 'true');
    const pre = new PerfNode('pre');
    const code = new PerfNode('code');
    for (let tok = 0; tok < 100; tok += 1) {
      const sp = new PerfNode(tok % 2 === 0 ? 'span' : 'div');
      sp.textContent = `const token_${turn}_${tok} = ${tok};`;
      code.appendChild(sp);
      createdCodeNodes += 1;
    }
    pre.appendChild(code);
    mdRoot.appendChild(pre);
    turnRow.appendChild(mdRoot);
    streamList.appendChild(turnRow);
  }
  assert.ok(createdCodeNodes >= 30000);

  const banner1 = new PerfNode('div');
  const banner1Inner = new PerfNode('span');
  banner1Inner.textContent = 'Conversation was compacted';
  banner1.appendChild(banner1Inner);
  streamList.appendChild(banner1);

  const banner2 = new PerfNode('div');
  banner2.setAttribute('role', 'status');
  banner2.textContent = '上下文已压缩';
  streamList.appendChild(banner2);
  semanticIndex.push(banner2);

  convRoot.querySelector = (sel) => {
    if (sel === '[data-testid="autoscroll-viewport"]') return viewport;
    return null;
  };
  convRoot.querySelectorAll = (sel) => {
    if (/\bspan\b/i.test(sel) && /\bdiv\b/i.test(sel)) {
      broadSpanDivQueries += 1;
      throw new Error(`Forbidden broad selector scan: ${sel}`);
    }
    return semanticIndex;
  };

  let urgentTriggered = 0;
  const sandbox = {
    HOST_COMPACTING_TEXT_RE: /^(?:compacting(?:\s+(?:conversation|context))?(?:\.{1,3}|…)?|正在压缩(?:上下文|对话|会话)?(?:\.{1,3}|…)?)$/i,
    HOST_COMPACTED_DONE_TEXT_RE: /(?:the\s+)?conversation\s+was\s+compacted|context\s+(?:was\s+)?compacted|会话已被压缩|上下文已(?:自动)?压缩/i,
    COMPACTION_SEMANTIC_SELECTOR: '[data-testid*="compact"], [data-testid*="checkpoint"], [data-testid*="context"], [role="status"], [role="alert"]',
    COMPACTION_SKIP_SUBTREE_TAGS: new Set(['PRE', 'CODE', 'TABLE', 'SVG', 'CANVAS', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'BUTTON']),
    MAX_COMPACTION_INSPECT_NODES: 160,
    lastCompactionDomCheckAt: 0,
    lastCompactionCheckedRoute: null,
    host: new PerfNode('div'),
    state: {
      disposed: false,
      route: 'sess-30k-dom',
      lastDomCompactedBannerCount: -1,
      lastDomCompactingActive: false,
      compacting: null,
      scan: null
    },
    document: {
      querySelector: (sel) => (sel === '[data-testid="conversation-view"]' ? convRoot : null),
      querySelectorAll: (sel) => convRoot.querySelectorAll(sel)
    },
    Date,
    getCompactionProgressRecord: () => null,
    beginCompactingTransition: (cid) => { sandbox.state.compacting = { cascadeId: cid, domEndedAtMs: 0, postDomEndScans: 0 }; },
    updateCompactionProgress: () => {},
    reconcileCompactionCompletion: () => {},
    triggerImmediateCompactScan: () => { urgentTriggered += 1; },
    t: (k) => k,
    Set,
    Array,
    Number,
    String,
    Boolean,
    Math
  };
  vm.createContext(sandbox);
  vm.runInContext(`${collectCandidatesSrc}\n${checkCompactionSrc}`, sandbox);

  sandbox.checkHostDomCompactionSignals({ force: true });

  sandbox.state.lastDomCompactedBannerCount = -1;
  const t0 = performance.now();
  sandbox.checkHostDomCompactionSignals({ force: true });
  const elapsedMs = performance.now() - t0;

  assert.equal(broadSpanDivQueries, 0);
  assert.equal(sandbox.state.lastDomCompactedBannerCount, 2);
  assert.ok(elapsedMs < 10, `Expected checkHostDomCompactionSignals < 10ms on 30,000-node tree, got ${elapsedMs.toFixed(3)}ms`);

  const liveChip = new PerfNode('div');
  liveChip.textContent = 'Compacting...';
  streamList.appendChild(liveChip);
  sandbox.checkHostDomCompactionSignals({ force: true });
  assert.equal(sandbox.state.lastDomCompactingActive, true);
  assert.equal(sandbox.state.compacting?.cascadeId, 'sess-30k-dom');

  streamList.children.pop();
  const banner3 = new PerfNode('div');
  banner3.textContent = 'Context compacted';
  streamList.appendChild(banner3);
  sandbox.checkHostDomCompactionSignals({ force: true });
  assert.equal(sandbox.state.lastDomCompactingActive, false);
  assert.equal(sandbox.state.lastDomCompactedBannerCount, 3);
  assert.ok(urgentTriggered >= 1);
});

test('Issue #516 (5): syncSessionScope 走增量分片不阻塞主线程、WeakMap 缓存正整数 Fiber stepIndex、轻量计数 0 次 getBoundingClientRect', () => {
  const rafCallbacks = [];
  let rafIdSeq = 1;
  let rectReadCount = 0;
  let fiberPropAccessCount = 0;

  class MiniEl {
    constructor(tag, doc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.style = {};
      this._text = '';
      this._innerHTML = '';
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
    }
    get parentElement() { return this.parentNode; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this._text = String(v ?? ''); }
    setAttribute(k, v) {
      this.attrs.set(String(k), String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    removeAttribute(k) { this.attrs.delete(String(k)); }
    appendChild(ch) {
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        ch.parentNode = null;
      }
      return ch;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener() {}
    getBoundingClientRect() {
      rectReadCount += 1;
      return { left: 0, top: 20, right: 600, bottom: 60, width: 600, height: 40 };
    }
    matches(sel) {
      return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
        if (!part) return false;
        if (part.startsWith('.')) return String(this.className || '').split(/\s+/).includes(part.slice(1));
        if (part.startsWith('#')) return this.id === part.slice(1);
        const m = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const v = this.getAttribute(m[1]);
          return m[2] !== undefined ? v === m[2] : v !== null;
        }
        return this.tagName === part.toUpperCase();
      });
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.matches) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    createElement: (tag) => new MiniEl(tag, doc),
    getElementById: () => null,
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    querySelector: (sel) => doc.body.querySelector(sel),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  doc.documentElement = new MiniEl('html', doc);
  doc.head = new MiniEl('head', doc);
  doc.body = new MiniEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'sess-nav-perf');
  doc.body.appendChild(conv);

  for (let i = 1; i <= 120; i += 1) {
    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', 'user-message');
    msg.textContent = `User message item #${i}`;
    const fiberObj = {
      return: {
        memoizedProps: { stepIndex: i * 2 },
        return: null
      }
    };
    Object.defineProperty(msg, '__reactFiber$test', {
      enumerable: true,
      configurable: true,
      get() {
        fiberPropAccessCount += 1;
        return fiberObj;
      }
    });
    conv.appendChild(msg);
  }

  const collectBlockStart = MAIN_SRC.indexOf('let lastConfirmedConvDomSnapshot = {');
  const collectMatch = MAIN_SRC.match(/const collectNativeDomUserMessages = \(queryOpts = null\) => \{[\s\S]*?\n          \};/);
  assert.ok(collectBlockStart > 0 && collectMatch, 'collectNativeDomUserMessages with queryOpts should exist in main.js');
  const collectBlockEnd = collectMatch.index + collectMatch[0].length;
  const collectBlockSrc = MAIN_SRC.slice(collectBlockStart, collectBlockEnd);
  let activeSid = 'sess-initial';
  const collectFn = vm.runInNewContext(
    `(() => {\n${collectBlockSrc}\nreturn collectNativeDomUserMessages;\n})()`,
    {
      document: doc,
      getActiveConvRoot: () => conv,
      resolveCmdPaletteSessionId: () => activeSid,
      normalizeCmdPaletteSessionId: (v) => String(v || '').trim(),
      sameRouteId: (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase(),
      USER_MSG_SEL: '[data-testid="user-message"], [data-testid="user-input-step"]',
      Array,
      Number,
      String,
      Boolean,
      Math
    }
  );
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    observeChatDom: false,
    questionCountThrottleMs: 0,
    frameBudgetMs: 1,
    requestAnimationFrame: (cb) => {
      const id = rafIdSeq++;
      rafCallbacks.push(cb);
      return id;
    },
    cancelAnimationFrame: () => {},
    getCurrentSessionId: () => activeSid,
    getCurrentSessionMessages: (qOpts) => collectFn(qOpts)
  });
  ctrl.start();
  rafCallbacks.length = 0;
  ctrl.resetIncrementalWorkQueue();
  ctrl.clearMessageStars();

  rectReadCount = 0;
  fiberPropAccessCount = 0;
  activeSid = 'sess-nav-perf';
  ctrl.syncSessionScope('sess-nav-perf');

  assert.equal(rectReadCount, 0, 'Refreshing question count on session switch must invoke getBoundingClientRect 0 times');
  assert.equal(ctrl.getState().questionCount, 120);
  assert.equal(conv.querySelectorAll('.ag-msg-star').length, 0, 'syncSessionScope must defer star mounting via incremental slices instead of blocking synchronously');
  assert.ok(rafCallbacks.length > 0, 'Incremental rAF drain must be scheduled');

  ctrl.flushIncrementalQueue();
  assert.equal(conv.querySelectorAll('.ag-msg-star').length, 120);
  assert.equal(fiberPropAccessCount, 120);

  for (const star of conv.querySelectorAll('.ag-msg-star')) {
    star.parentNode.removeChild(star);
  }
  ctrl.enhanceMessageStars(conv);
  assert.equal(conv.querySelectorAll('.ag-msg-star').length, 120);
  assert.equal(fiberPropAccessCount, 120, 'WeakMap cache must reuse positive stepIndex without re-traversing React Fiber');

  ctrl.dispose();
});

test('Issue #516 (6): M=1500, T=1500 下 alignTurnFootersWithTurns 耗时 < 25ms 且与原算法一致，renderTurnFooterStats 抽样 <= 4 次 clientWidth', () => {
  const M = 1500;
  const T = 1500;
  const turns = Array.from({ length: T }, (_, idx) => ({
    turnIndex: idx + 1,
    turnKey: `turn-key-${idx + 1}`,
    calls: [{ callId: `call-${idx + 1}`, totalTokens: 1000 + idx }]
  }));
  const toolbarMetas = Array.from({ length: M + 40 }, (_, idx) => {
    if (idx < 1460 && idx % 3 !== 0) {
      return {
        existingTurnKey: `turn-key-${idx + 1}`,
        existingSessionId: 'sess-1500'
      };
    }
    return { existingTurnKey: '', existingSessionId: '' };
  });

  const expectedRef = referenceAlignTurnFootersWithTurns(toolbarMetas, turns, {
    sessionId: 'sess-1500',
    turnsSource: 'timeline',
    hasUnmappedLaterCalls: false
  });

  core.alignTurnFootersWithTurns(toolbarMetas.slice(0, 32), turns.slice(0, 30), { sessionId: 'sess-1500' });

  const t0 = performance.now();
  const actualAligned = core.alignTurnFootersWithTurns(toolbarMetas, turns, {
    sessionId: 'sess-1500',
    turnsSource: 'timeline',
    hasUnmappedLaterCalls: false
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(actualAligned.length, expectedRef.length);
  for (let i = 0; i < actualAligned.length; i += 1) {
    assert.equal(actualAligned[i], expectedRef[i], `Mismatch at toolbar index ${i}`);
  }
  assert.ok(elapsedMs < 25, `Expected alignTurnFootersWithTurns(1540, 1500) < 25ms, got ${elapsedMs.toFixed(3)}ms`);

  assert.ok(!MAIN_SRC.includes('const listIdx = effectiveTurns.indexOf(tObj);'));
  assert.ok(MAIN_SRC.includes('effectiveTurnIndexMap.get(tObj)'));

  const populateMatch = MAIN_SRC.match(/const toolbarWidths = new Map\(\);[\s\S]*?populateColumnToolbarWidths\(sideToolbars\);/);
  assert.ok(populateMatch, 'Expected sampled populateColumnToolbarWidths block in renderTurnFooterStats');

  let clientWidthReads = 0;
  const mockMainToolbars = Array.from({ length: 240 }, () => {
    const row = {};
    Object.defineProperty(row, 'clientWidth', {
      get() {
        clientWidthReads += 1;
        return 680;
      }
    });
    return { firstElementChild: row };
  });

  const widthSandbox = {
    isMultiPaneView: false,
    visiblePanes: [],
    mainToolbars: mockMainToolbars,
    sideToolbars: [],
    Map,
    Array,
    Number,
    Math
  };
  vm.createContext(widthSandbox);
  vm.runInContext(`${populateMatch[0]}; this.outWidths = toolbarWidths;`, widthSandbox);

  assert.ok(clientWidthReads <= 4, `Expected <= 4 clientWidth reads for 240 toolbars in one column, got ${clientWidthReads}`);
  assert.equal(widthSandbox.outWidths.size, 240);
  for (const tb of mockMainToolbars) {
    assert.equal(widthSandbox.outWidths.get(tb), 680);
  }
});
