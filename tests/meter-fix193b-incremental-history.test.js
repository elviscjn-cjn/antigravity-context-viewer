'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const collector = require('../lib/meter-collector');

function createBigSyntheticEnv(rootDir, callCount = 3500) {
  const agDir = path.join(rootDir, '.gemini', 'antigravity');
  const agCliDir = path.join(rootDir, '.gemini', 'antigravity-cli');
  const stateDir = path.join(rootDir, 'state');
  const convDir = path.join(agDir, 'conversations');
  const brainDir = path.join(agDir, 'brain');
  const cliBrainDir = path.join(agCliDir, 'brain');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(brainDir, { recursive: true });
  fs.mkdirSync(cliBrainDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  // 构造 > 2.5 MB 的合成大账本（跨多模型、多日期）
  const calls = {};
  const models = [
    { name: 'Gemini 4 Neon (High)', key: 'gemini-4-neon', exact: 'MODEL_PLACEHOLDER_M532' },
    { name: 'Gemini 3.8 Flash', key: 'gemini-3.8-flash', exact: 'MODEL_PLACEHOLDER_M501' },
    { name: 'Claude Opus 5.5 (High)', key: 'claude-opus-5-5', exact: 'MODEL_PLACEHOLDER_M402' }
  ];
  const baseTs = Date.UTC(2026, 10, 1, 8, 0, 0);
  for (let i = 0; i < callCount; i++) {
    const m = models[i % models.length];
    const dayOffset = i % 14;
    const ts = baseTs + dayOffset * 86400000 + (i % 600) * 1000;
    const d = new Date(ts);
    const dateStr = d.toISOString().slice(0, 10);
    const id = `synth_call_${String(i).padStart(6, '0')}`;
    const cid = `11111111-1111-4111-8111-${String(i % 20).padStart(12, '0')}`;
    calls[id] = {
      callId: id,
      responseId: `resp_${i}`,
      cascadeId: cid,
      stepIndex: (i % 40) + 1,
      source: i % 5 === 0 ? 'cli' : 'desktop',
      model: m.name,
      modelKey: m.key,
      modelExactId: m.exact,
      modelLabel: m.name,
      inputTokens: 12000 + (i % 500),
      cacheReadTokens: 80000 + (i % 1000),
      cacheTokens: 80000 + (i % 1000),
      outputTokens: 600 + (i % 200),
      thinkingTokens: 120,
      totalTokens: 92600 + (i % 1700),
      ttftSec: 1.25,
      streamingSec: 4.5,
      durationSec: 5.75,
      tps: 110.5,
      status: 'final',
      isPriced: true,
      costUSD: 0.0425,
      date: dateStr,
      created_at: d.toISOString(),
      timestamp: ts
    };
  }
  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({ version: '1.0.0', calls }), 'utf8');

  // 构造一个已存在的老会话 transcript（缺少 ttftSec/modelExactId，且其对应 .db 不含这些字段）
  const oldCid = '22222222-2222-4222-8222-000000000001';
  const oldLogDir = path.join(brainDir, oldCid, '.system_generated', 'logs');
  fs.mkdirSync(oldLogDir, { recursive: true });
  const oldLines = [];
  for (let s = 1; s <= 12; s++) {
    oldLines.push(JSON.stringify({
      type: 'MODEL_RESPONSE',
      created_at: new Date(baseTs + s * 60000).toISOString(),
      responseId: `old_resp_${s}`,
      stepIndex: s,
      chatModel: {
        model: 'MODEL_PLACEHOLDER_M26',
        usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0 }
      },
      content: 'x'.repeat(200)
    }));
  }
  fs.writeFileSync(path.join(oldLogDir, 'transcript.jsonl'), oldLines.join('\n') + '\n', 'utf8');

  // 创建一个真实但无对应元数据的 SQLite .db 文件（模拟旧客户端 DB）
  const { DatabaseSync } = require('node:sqlite');
  const dbPath = path.join(convDir, `${oldCid}.db`);
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS gen_metadata (id INTEGER PRIMARY KEY, data BLOB);');
  db.exec("INSERT INTO gen_metadata (data) VALUES (X'0801120474657374');");
  db.close();

  return { agDir, agCliDir, stateDir, convDir, brainDir, cliBrainDir, ledgerPath, dbPath, oldCid };
}

test('fix193b-1: 30s CLI 会话追加非用量日志时走增量快路径，0 重读大账本且统计一致', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix193b-fastpath-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = createBigSyntheticEnv(root, 3500);
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.resetTokenHistoryMemoryCacheForTest?.();
  });
  collector.resetTokenHistoryMemoryCacheForTest?.();

  // 首次采集建好基线缓存
  const baseOut = await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir: env.stateDir });
  assert.ok(baseOut.summary.grandTotalTokens > 0);
  const ledgerSize = fs.statSync(env.ledgerPath).size;
  assert.ok(ledgerSize > 2 * 1024 * 1024, `合成大账本应 >2MB，实际 ${ledgerSize}`);

  // 模拟外部 CLI 会话追加一行普通事件，并强制超过 15s 内存 TTL（测试快签名增量路径）
  const cliSessDir = path.join(env.cliBrainDir, '33333333-3333-4333-8333-000000000001', '.system_generated', 'logs');
  fs.mkdirSync(cliSessDir, { recursive: true });
  const cliTranscript = path.join(cliSessDir, 'transcript.jsonl');
  fs.writeFileSync(cliTranscript, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), content: 'cli-ping-1' }) + '\n', 'utf8');

  // 统计本次刷新期间对 pricing_ledger_v1.json 的物理读盘次数（仅统计无新 token 写入的第二轮增量）
  collector.expireTokenHistoryTtlForTest?.();
  const afterFirstCli = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir: env.stateDir });
  assert.equal(afterFirstCli.summary.grandTotalTokens, baseOut.summary.grandTotalTokens);

  const statsBefore = collector.getIncrementalReadStats();
  fs.appendFileSync(cliTranscript, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), content: 'cli-ping-2' }) + '\n', 'utf8');
  collector.expireTokenHistoryTtlForTest?.();

  const afterSecondCli = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir: env.stateDir });
  const statsAfter = collector.getIncrementalReadStats();

  assert.equal(afterSecondCli.summary.grandTotalTokens, baseOut.summary.grandTotalTokens, '总 Token 必须完全一致');
  assert.equal(afterSecondCli.costEstimate.pricedCostUSD, baseOut.costEstimate.pricedCostUSD, '总费用必须完全一致');
  assert.ok(
    (statsAfter.transcriptNoopFastPathHits || 0) > (statsBefore.transcriptNoopFastPathHits || 0),
    `CLI 无新用量追加应命中增量快路径而不是全量重读账本 (before=${statsBefore.transcriptNoopFastPathHits}, after=${statsAfter.transcriptNoopFastPathHits})`
  );
  assert.equal(
    statsAfter.ledgerFullReads || 0,
    statsBefore.ledgerFullReads || 0,
    '命中增量快路径时不得再次全量读取大账本'
  );

  // 追加一条真实 MODEL_RESPONSE 新用量时必须立即穿透快路径并准确计入新 Token
  fs.appendFileSync(cliTranscript, JSON.stringify({
    type: 'MODEL_RESPONSE',
    responseId: 'cli_real_usage_001',
    created_at: new Date().toISOString(),
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M532',
      usage: { inputTokens: 500, outputTokens: 100, cacheReadTokens: 400 }
    }
  }) + '\n', 'utf8');
  collector.expireTokenHistoryTtlForTest?.();
  const afterRealUsage = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir: env.stateDir });
  assert.equal(afterRealUsage.summary.grandTotalTokens, baseOut.summary.grandTotalTokens + 1000, '真实新用量必须穿透快路径并准确计入');
});

test('fix193b-2: 旧会话 hasPendingDbMeta=true 但 .db 未变时经 checkedDbSig 跳过重复开库扫表', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix193b-dbsig-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = createBigSyntheticEnv(root, 300);
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.resetTokenHistoryMemoryCacheForTest?.();
  });
  collector.resetTokenHistoryMemoryCacheForTest?.();

  // 第 1 次全量扫描生成 transcript_scan_cache_v1.json（记录 checkedDbSig）
  await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir: env.stateDir });
  const cachePath = path.join(env.agDir, 'transcript_scan_cache_v1.json');
  assert.ok(fs.existsSync(cachePath), '应生成 transcript_scan_cache_v1.json');
  const cacheData = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  const oldKey = Object.keys(cacheData.files || {}).find(k => k.includes(env.oldCid));
  assert.ok(oldKey, '应缓存老会话条目');
  assert.ok(
    typeof cacheData.files[oldKey].checkedDbSig === 'string' && cacheData.files[oldKey].checkedDbSig.length > 0,
    '缓存条目必须记录 checkedDbSig 以避免重复打开未变动的 .db'
  );

  // 清空内存缓存模拟冷重启后再次全量重算，统计是否跳过重复开旧 .db
  collector.resetTokenHistoryMemoryCacheForTest?.();
  collector.transcriptFileCache?.clear?.();
  const statsBefore = collector.getIncrementalReadStats();
  await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir: env.stateDir });
  const statsAfter = collector.getIncrementalReadStats();
  assert.ok(
    (statsAfter.dbBackfillSigSkips || 0) > (statsBefore.dbBackfillSigSkips || 0),
    `未变动 .db 应命中 checkedDbSig 跳过回填 (before=${statsBefore.dbBackfillSigSkips}, after=${statsAfter.dbBackfillSigSkips})`
  );
});

test('fix193b-3: 独立子进程历史重算与直接执行结果完全一致（总 Token/总费用/按模型/按日 0 差异）', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix193b-subproc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = createBigSyntheticEnv(root, 1200);
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.resetTokenHistoryMemoryCacheForTest?.();
  });
  collector.resetTokenHistoryMemoryCacheForTest?.();

  assert.equal(typeof collector.runHistorySubprocessTask, 'function', '应导出独立子进程历史重算入口 runHistorySubprocessTask');

  const directOut = await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir: env.stateDir });
  collector.resetTokenHistoryMemoryCacheForTest?.();
  const subResp = await collector.runHistorySubprocessTask({
    options: { force: true, stateDir: env.stateDir },
    livePlanStatus: null,
    prevAccountEmail: null,
    prevArchiveSig: null
  }, 'collectTokenHistory', { workerTimeoutMs: 30000 });

  assert.ok(subResp && subResp._workerHandled === true && subResp.result && subResp.result.out, '独立子进程应成功返回历史结果');
  const subOut = subResp.result.out;
  assert.equal(subOut.summary.grandTotalTokens, directOut.summary.grandTotalTokens);
  assert.equal(subOut.costEstimate.pricedCostUSD, directOut.costEstimate.pricedCostUSD);
  assert.deepEqual(subOut.dailyMapBySource, directOut.dailyMapBySource);
  assert.deepEqual(subOut.dailyModelMapBySource, directOut.dailyModelMapBySource);
  assert.equal(subOut.speedRecords.length, directOut.speedRecords.length);
});

test('fix193b-4: 标准版 app.asar 子进程优先 ELECTRON_RUN_AS_NODE 且不禁用 asar，冷启动快照保存 baseSig 支持新增无用量 CLI 会话零重读账本', async (t) => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-collector.js'), 'utf8');
  assert.match(
    src,
    /\.toLowerCase\(\)\.includes\(['"]\.asar['"]\)/,
    'resolveHistorySubprocessNodeExec 必须检测 .asar 路径并优先 ELECTRON_RUN_AS_NODE 以免系统 node 加载失败退回主进程'
  );
  assert.match(
    src,
    /resolved\?\.runtime/,
    'resolveHistorySubprocessNodeExec 必须读取 resolveNodeRuntime() 返回的 runtime 字段'
  );
  assert.doesNotMatch(
    src,
    /if\s*\(process\.env\.AG_COLLECTOR_HISTORY_SUBPROC\s*===\s*'1'[^\n]*\)\s*\{\s*process\.noAsar\s*=\s*true;/,
    'AG_COLLECTOR_HISTORY_SUBPROC 子进程入口不得无条件设置 process.noAsar = true，否则 app.asar 内延迟 require 会失败'
  );

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix193b-coldsnap-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = createBigSyntheticEnv(root, 400);
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.resetTokenHistoryMemoryCacheForTest?.();
  });
  collector.resetTokenHistoryMemoryCacheForTest?.();

  // 先建立持久化磁盘快照
  const baseOut = await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir: env.stateDir });
  // 模拟重启清空内存缓存，同时外部 CLI 创建了一个新的 0-token 临时会话目录
  collector.resetTokenHistoryMemoryCacheForTest?.();
  const simDir = path.join(env.agCliDir, 'brain', 'sim-cli-new-001', '.system_generated', 'logs');
  fs.mkdirSync(simDir, { recursive: true });
  fs.writeFileSync(path.join(simDir, 'transcript.jsonl'), JSON.stringify({
    type: 'user',
    timestamp: new Date().toISOString(),
    content: 'cli-sim-tick-1'
  }) + '\n', 'utf8');

  const statsBefore = collector.getIncrementalReadStats();
  const coldOut = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir: env.stateDir });
  const statsAfter = collector.getIncrementalReadStats();

  assert.equal(coldOut.summary.grandTotalTokens, baseOut.summary.grandTotalTokens);
  assert.equal(statsAfter.ledgerFullReads || 0, statsBefore.ledgerFullReads || 0, '冷启动命中持久化快照 baseSig 且新增会话无实质用量时不得全量重读大账本');
});
