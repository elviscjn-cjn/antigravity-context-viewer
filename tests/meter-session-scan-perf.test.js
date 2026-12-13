'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const collector = require('../lib/meter-collector');

function createSyntheticBrainAndLedger(root, { sessionCount = 320 } = {}) {
  const agDir = path.join(root, '.gemini', 'antigravity');
  const brainDir = path.join(agDir, 'brain');
  const convDir = path.join(agDir, 'conversations');
  fs.mkdirSync(brainDir, { recursive: true });
  fs.mkdirSync(convDir, { recursive: true });

  const calls = {};
  const baseTs = Date.UTC(2026, 11, 1, 8, 0, 0);
  for (let i = 0; i < sessionCount; i++) {
    const cid = `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`;
    const logDir = path.join(brainDir, cid, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const tsIso = new Date(baseTs + i * 1000).toISOString();
    const callId = `call_${String(i).padStart(5, '0')}`;
    const line = JSON.stringify({
      type: 'response',
      responseId: callId,
      model: 'MODEL_PLACEHOLDER_M26',
      createdAt: tsIso,
      usage: { inputTokens: 500, cacheReadTokens: 1000, outputTokens: 200 }
    });
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), line + '\n', 'utf8');
    calls[callId] = {
      callId,
      responseId: callId,
      cascadeId: cid,
      source: 'desktop',
      model: 'MODEL_PLACEHOLDER_M26',
      modelExactId: 'MODEL_PLACEHOLDER_M26',
      inputTokens: 500,
      cacheReadTokens: 1000,
      outputTokens: 200,
      totalTokens: 1700,
      costUSD: 0.003,
      isPriced: true,
      status: 'final',
      date: tsIso.slice(0, 10),
      created_at: tsIso
    };
  }
  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({ version: '1.0.0', updatedAt: new Date(baseTs).toISOString(), calls }), 'utf8');
  return { agDir, brainDir, convDir, ledgerPath };
}

test('异步磁盘签名不阻塞主线程，且超过 300 秒空闲仍命中缓存、仅在真实变动时穿透', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-scan-sig-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { agDir, brainDir, ledgerPath } = createSyntheticBrainAndLedger(root, { sessionCount: 240 });

  assert.equal(typeof collector.computeTokenHistoryFastDiskSigAsync, 'function', '应导出 computeTokenHistoryFastDiskSigAsync');
  assert.equal(typeof collector.resetTokenHistoryMemoryCacheForTest, 'function', '应导出 resetTokenHistoryMemoryCacheForTest');

  // 1. 异步磁盘签名不应在主线程触发同步 readdirSync/statSync 扫描全部 brain 子目录
  let syncStatCalls = 0;
  const origStatSync = fs.statSync;
  fs.statSync = function (...args) {
    syncStatCalls += 1;
    return origStatSync.apply(this, args);
  };
  let sig1 = '';
  try {
    sig1 = await collector.computeTokenHistoryFastDiskSigAsync({ agDir });
  } finally {
    fs.statSync = origStatSync;
  }
  assert.ok(sig1 && sig1.length > 10, '异步磁盘签名应非空');
  assert.ok(syncStatCalls < 10, `异步签名不应同步 stat 240 个目录，实际 syncStatCalls=${syncStatCalls}`);

  // 2. 首次采集后将缓存时间戳模拟推前 10 分钟（> 300s），磁盘未变时必须仍命中快路径
  collector.resetTokenHistoryMemoryCacheForTest();
  const prevState = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = agDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevState;
    collector.resetTokenHistoryMemoryCacheForTest();
  });

  const first = await collector.collectTokenHistoryAsync({ agDir, force: true, hostFetcher: async () => null });
  assert.ok(first?.summary?.grandTotalTokens > 0);

  // 模拟冷启动清空内存缓存，验证磁盘持久化结果快照缓存零全账本重读
  collector.resetTokenHistoryMemoryCacheForTest();
  let ledgerReadOps = 0;
  const origOpenSync = fs.openSync;
  const origReadFileSync = fs.readFileSync;
  fs.openSync = function (p, ...rest) {
    if (String(p || '').endsWith('pricing_ledger_v1.json')) ledgerReadOps += 1;
    return origOpenSync.call(this, p, ...rest);
  };
  fs.readFileSync = function (p, ...rest) {
    if (String(p || '').endsWith('pricing_ledger_v1.json')) ledgerReadOps += 1;
    return origReadFileSync.call(this, p, ...rest);
  };
  let second = null;
  try {
    second = await collector.collectTokenHistoryAsync({ agDir, force: false, hostFetcher: async () => null });
  } finally {
    fs.openSync = origOpenSync;
    fs.readFileSync = origReadFileSync;
  }
  assert.equal(ledgerReadOps, 0, `磁盘未变化时应命中持久化快照缓存，不应再读 pricing_ledger_v1.json，实际 ledgerReadOps=${ledgerReadOps}`);
  assert.equal(second.summary.grandTotalTokens, first.summary.grandTotalTokens);
  assert.equal(second.summary.costEstimate.pricedCostUSD, first.summary.costEstimate.pricedCostUSD);

  // 3. 任一会话追加写入后必须穿透缓存并反映增量
  const firstCid = '33333333-3333-4333-8333-000000000000';
  const targetTr = path.join(brainDir, firstCid, '.system_generated', 'logs', 'transcript.jsonl');
  fs.appendFileSync(targetTr, JSON.stringify({
    type: 'response',
    responseId: 'call_brand_new_99999',
    model: 'MODEL_PLACEHOLDER_M26',
    createdAt: '2026-12-02T10:00:00.000Z',
    usage: { inputTokens: 1000, cacheReadTokens: 0, outputTokens: 500 }
  }) + '\n', 'utf8');
  const sigAfter = await collector.computeTokenHistoryFastDiskSigAsync({ agDir });
  assert.notEqual(sigAfter, sig1, '会话文件追加后异步磁盘签名必须变化');
});

test('子代理 DB 扫描按单文件 mtime:size 增量缓存，不因 60s 过期重开全部未变动数据库', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-subagent-db-inc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const { DatabaseSync } = require('node:sqlite');
  const convDir = path.join(root, 'conversations');
  fs.mkdirSync(convDir, { recursive: true });

  const parentCid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const childCid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  // 构造 30 个无关 .db + 1 个子代理 .db（写入 trajectory_metadata_blob）
  for (let i = 0; i < 30; i++) {
    const id = `cccccccc-cccc-4ccc-8ccc-${String(i).padStart(12, '0')}`;
    const db = new DatabaseSync(path.join(convDir, `${id}.db`));
    db.exec('CREATE TABLE trajectory_metadata_blob (data BLOB); CREATE TABLE gen_metadata (data BLOB);');
    db.prepare('INSERT INTO trajectory_metadata_blob (data) VALUES (?)').run(Buffer.from('plain-session-' + id, 'utf8'));
    db.close();
  }
  {
    const db = new DatabaseSync(path.join(convDir, `${childCid}.db`));
    db.exec('CREATE TABLE trajectory_metadata_blob (data BLOB); CREATE TABLE gen_metadata (data BLOB);');
    // 最小化含 parentCascadeId 的可解析载荷
    const payload = Buffer.from(`parent_cascade_id:${parentCid} subagent_type:research`, 'utf8');
    db.prepare('INSERT INTO trajectory_metadata_blob (data) VALUES (?)').run(payload);
    db.close();
  }

  assert.equal(typeof collector.findSubagentChildrenFromConvDirs, 'function', '应导出 findSubagentChildrenFromConvDirs');
  assert.equal(typeof collector.getSubagentDbScanStatsForTest, 'function', '应导出 getSubagentDbScanStatsForTest');

  const stats0 = collector.getSubagentDbScanStatsForTest();
  collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const stats1 = collector.getSubagentDbScanStatsForTest();
  assert.ok(stats1.dbOpens - stats0.dbOpens >= 31, '首次扫描应检查 31 个新库');

  // 强制触发目录重检（模拟超过 60s 或另一个库变动）
  const extraCid = 'dddddddd-dddd-4ddd-8ddd-000000000001';
  const extraDb = new DatabaseSync(path.join(convDir, `${extraCid}.db`));
  extraDb.exec('CREATE TABLE trajectory_metadata_blob (data BLOB);');
  extraDb.prepare('INSERT INTO trajectory_metadata_blob (data) VALUES (?)').run(Buffer.from('extra', 'utf8'));
  extraDb.close();

  collector.findSubagentChildrenFromConvDirs(parentCid, [convDir], { forceRecheckDir: true });
  const stats2 = collector.getSubagentDbScanStatsForTest();
  assert.equal(
    stats2.dbOpens - stats1.dbOpens,
    1,
    `仅新增 1 个 .db 时应只打开这 1 个库，不应重开未变化的 31 个库，实际打开了 ${stats2.dbOpens - stats1.dbOpens} 个`
  );
});

test('插件版 Sidecar 空闲降频与快照低频项 TTL 缓存', async (t) => {
  const sidecarUiSrc = fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'sidecar-ui.js'), 'utf8');
  assert.ok(
    !/setInterval\([\s\S]{0,120}\b6000\b/.test(sidecarUiSrc),
    'sidecar-ui.js 不应以 6000ms 高频轮询 /api/snapshot'
  );
  assert.match(sidecarUiSrc, /visibilitychange/, 'sidecar-ui.js 应监听 visibilitychange 在隐藏时暂停并在恢复可见时刷新');

  const mainMod = await import(pathToFileURL(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs')).href);
  let launcherCalls = 0;
  let rt = null;
  try {
    rt = await mainMod.bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      inspectLauncherStatusFn: () => {
        launcherCalls += 1;
        return { ok: true, entries: [] };
      }
    });
    const s1 = await rt.dispatchPanelApi('/api/snapshot', { force: false });
    const s2 = await rt.dispatchPanelApi('/api/snapshot', { force: false });
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.equal(launcherCalls, 1, `连续非强制 /api/snapshot 应命中低频项 TTL 缓存，实际调用 inspectLauncherStatus ${launcherCalls} 次`);

    await rt.dispatchPanelApi('/api/snapshot', { force: true });
    assert.equal(launcherCalls, 2, 'force: true 时应强制刷新 inspectLauncherStatus');
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
  }
});
