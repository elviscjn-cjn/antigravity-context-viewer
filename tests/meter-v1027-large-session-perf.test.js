'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { performance } = require('node:perf_hooks');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));

test('切片 3-1: >500 轮 / >50MB 超大 transcript 流式增量读取、免双重 JSON.parse、内存削峰与零数据漂移', { timeout: 60000 }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-big50mb-'));
  try {
    const cid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const childCid = '12345678-1234-4321-8765-abcdefabcdef';
    const txPath = path.join(tmpDir, `${cid}.jsonl`);

    // 构造 520 轮、总计 >52MB 的合成 JSONL transcript（每轮含 ~100KB TOOL_RESULT）
    const TURNS = 520;
    const bigPayload = 'X'.repeat(102 * 1024);
    const fd = fs.openSync(txPath, 'w');
    try {
      for (let i = 0; i < TURNS; i++) {
        const tsIso = new Date(Date.UTC(2026, 11, 14, 1, 0, i)).toISOString();
        const userLine = JSON.stringify({
          type: 'USER_INPUT',
          step_index: i * 3,
          content: `Turn ${i + 1}: analyze huge module and optimize incremental parsing`,
          created_at: tsIso
        });
        const toolContent = i === 10
          ? `${bigPayload}\n{"conversationId":"${childCid}","status":"done"}`
          : bigPayload;
        const toolLine = JSON.stringify({
          type: 'TOOL_RESULT',
          step_index: i * 3 + 1,
          content: toolContent,
          created_at: tsIso
        });
        const respLine = JSON.stringify({
          type: 'PLANNER_RESPONSE',
          step_index: i * 3 + 2,
          model: 'gemini-4-neon',
          input_tokens: 1000 + i,
          cache_read_tokens: 5000,
          output_tokens: 300,
          response: `Reply for turn ${i + 1}`,
          created_at: tsIso
        });
        fs.writeSync(fd, `${userLine}\n${toolLine}\n${respLine}\n`);
      }
    } finally {
      fs.closeSync(fd);
    }

    const stInitial = fs.statSync(txPath);
    assert.ok(stInitial.size >= 50 * 1024 * 1024, `合成 transcript 必须 >=50MB (实际: ${(stInitial.size / (1024 * 1024)).toFixed(2)}MB)`);

    collector.clearIncrementalReadCachesForTest();
    const t0 = performance.now();
    const fullRes = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    const fullMs = performance.now() - t0;

    assert.equal(fullRes.turns.length, TURNS);
    assert.equal(fullRes.calls.length, TURNS);
    assert.equal(fullRes.subagentLinks.some(l => l.childCid === childCid), true, '巨型 TOOL_RESULT 裁剪前必须无损保留深处子代理 conversationId');

    const statsAfterFull = collector.getIncrementalReadStatsForTest();
    assert.equal(statsAfterFull.transcriptFullReads, 1);
    assert.ok(statsAfterFull.transcriptCompactedEvents >= TURNS, `应裁剪至少 ${TURNS} 条巨型事件削峰内存 (实际: ${statsAfterFull.transcriptCompactedEvents})`);

    // 连续 10 次尾部高频流式追加（含无换行完整尾行），验证每次只读增量字节、零全量回退且避免双重 JSON.parse
    const incDurations = [];
    for (let k = 0; k < 10; k++) {
      const stepBase = (TURNS + k) * 3;
      const tsIso = new Date(Date.UTC(2026, 11, 14, 2, 0, k)).toISOString();
      const tailUser = JSON.stringify({
        type: 'USER_INPUT',
        step_index: stepBase,
        content: `Streaming turn ${k + 1}`,
        created_at: tsIso
      });
      const tailResp = JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: stepBase + 1,
        model: 'gemini-4-neon',
        input_tokens: 2000 + k,
        cache_read_tokens: 8000,
        output_tokens: 450,
        response: `Streaming reply ${k + 1}`,
        created_at: tsIso
      });
      // 故意不加末尾换行以验证无换行完整 JSON 免双重 parse 路径，下一轮补换行
      const prefixNl = k > 0 ? '\n' : '';
      fs.appendFileSync(txPath, `${prefixNl}${tailUser}\n${tailResp}`, 'utf8');

      const ti0 = performance.now();
      const incRes = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
      const tiMs = performance.now() - ti0;
      incDurations.push(tiMs);

      assert.equal(incRes.turns.length, TURNS + k + 1);
      assert.equal(incRes.calls.length, TURNS + k + 1);
      const stInc = collector.getIncrementalReadStatsForTest();
      assert.equal(stInc.transcriptFullReads, 1, '尾部增量期间绝不能回退全量重读');
      assert.ok(stInc.transcriptLastBytesRead > 0 && stInc.transcriptLastBytesRead < 4096, `单次增量读字节应 <4KB (实际: ${stInc.transcriptLastBytesRead})`);
    }
    // 最后补一个换行结束文件
    fs.appendFileSync(txPath, '\n', 'utf8');
    const finalInc = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    const finalStats = collector.getIncrementalReadStatsForTest();
    assert.ok(finalStats.transcriptDoubleParseAvoided >= 10, `应避免至少 10 次尾行双重 JSON.parse (实际: ${finalStats.transcriptDoubleParseAvoided})`);

    const avgIncMs = incDurations.reduce((a, b) => a + b, 0) / incDurations.length;
    assert.ok(avgIncMs < fullMs * 0.25 || avgIncMs < 25, `增量解析应远快于首次 52MB 全量读 (avgInc=${avgIncMs.toFixed(2)}ms vs full=${fullMs.toFixed(2)}ms)`);

    // 冷启动全量重读基线对比：断言 100% 零数据漂移
    collector.clearIncrementalReadCachesForTest();
    const coldRef = collector.parseTranscriptForSessionTimeline(txPath, cid, null, 'desktop');
    assert.equal(finalInc.turns.length, coldRef.turns.length);
    assert.equal(finalInc.calls.length, coldRef.calls.length);
    const sumTok = (list) => list.reduce((acc, c) => acc + (Number(c.totalTokens) || 0), 0);
    assert.equal(sumTok(finalInc.calls), sumTok(coldRef.calls), '增量累积总 Token 必须与冷启动全量解析零差异');
    assert.equal(finalInc.subagentLinks.length, coldRef.subagentLinks.length);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片 3-2: loadIncrementalTranscriptRecords 写时复制 overlay 避免 O(N) StepState 深拷贝且零漂移', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cow-'));
  try {
    const txPath = path.join(tmpDir, 'cow-session.jsonl');
    const cid = 'cow-session';
    const initLines = [];
    for (let i = 0; i < 600; i++) {
      initLines.push(JSON.stringify({
        cascadeId: cid,
        step_index: i,
        model: 'gemini-4-neon',
        input_tokens: 100 + i,
        cache_read_tokens: 500,
        output_tokens: 50,
        created_at: new Date(Date.UTC(2026, 11, 14, 3, 0, i)).toISOString()
      }));
    }
    fs.writeFileSync(txPath, initLines.join('\n') + '\n', 'utf8');

    collector.clearIncrementalReadCachesForTest();
    const cacheMap = new Map();
    const first = collector.loadIncrementalTranscriptRecords(txPath, fs.statSync(txPath), cacheMap);
    assert.equal(first.mode, 'full');
    assert.equal(first.records.length, 600);

    // 连续追加 10 次（含未提交无换行尾行），验证全部走 overlay 零 O(N) 克隆
    for (let k = 0; k < 10; k++) {
      const recLine = JSON.stringify({
        cascadeId: cid,
        step_index: 600 + k,
        model: 'gemini-4-neon',
        input_tokens: 200 + k,
        cache_read_tokens: 1000,
        output_tokens: 80,
        created_at: new Date(Date.UTC(2026, 11, 14, 4, 0, k)).toISOString()
      });
      fs.appendFileSync(txPath, (k > 0 ? '\n' : '') + recLine, 'utf8');
      const inc = collector.loadIncrementalTranscriptRecords(txPath, fs.statSync(txPath), cacheMap);
      assert.equal(inc.mode, 'incremental');
      assert.equal(inc.records.length, 600 + k + 1);
    }

    const st = collector.getIncrementalReadStatsForTest();
    assert.ok(st.transcriptOverlayStepClonesAvoided >= 10, `应命中写时复制 overlay >=10 次 (实际: ${st.transcriptOverlayStepClonesAvoided})`);

    // 与全新冷读对比：每条记录 eventId 与 tot 完全一致
    const cold = collector.loadIncrementalTranscriptRecords(txPath, fs.statSync(txPath), new Map());
    const latestInc = collector.loadIncrementalTranscriptRecords(txPath, fs.statSync(txPath), cacheMap);
    assert.equal(latestInc.records.length, cold.records.length);
    for (let i = 0; i < cold.records.length; i++) {
      assert.equal(latestInc.records[i].eventId, cold.records[i].eventId);
      assert.equal(latestInc.records[i].tot, cold.records[i].tot);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片 3-3: collect() 在 520 步超大会话流式输出期间走 O(1) 末步增量合并，零全量回退且统计精确一致', async () => {
  const cid = '22222222-3333-4444-5555-666666666666';
  const TOTAL_STEPS = 520;
  const steps = [];
  for (let i = 0; i < TOTAL_STEPS - 1; i++) {
    if (i % 2 === 0) {
      steps.push({ userInput: { userResponse: `Question ${i}` }, metadata: { createdAt: '2026-12-14T05:00:00.000Z' } });
    } else {
      steps.push({ plannerResponse: { response: `Answer ${i} `.repeat(20) }, metadata: { createdAt: '2026-12-14T05:00:01.000Z' } });
    }
  }
  // 第 520 步正在流式输出
  steps.push({
    status: 'CORTEX_STEP_STATUS_RUNNING',
    plannerResponse: { response: 'Streaming chunk 0' },
    metadata: { createdAt: '2026-12-14T05:10:00.000Z' }
  });

  const gmRows = [
    {
      stepIndices: [TOTAL_STEPS - 1],
      chatModel: {
        model: 'gemini-4-neon',
        usage: { inputTokens: 80000, cacheReadTokens: 40000, outputTokens: 1200 }
      }
    }
  ];

  let fullStepRequests = 0;
  let lastStepOnlyRequests = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const payload = body ? JSON.parse(body) : {};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.endsWith('/GetAllCascadeTrajectories')) {
        res.end(JSON.stringify({
          trajectorySummaries: {
            [cid]: {
              stepCount: steps.length,
              status: 'CASCADE_RUN_STATUS_RUNNING',
              title: 'Huge 520-step session',
              lastModifiedTime: '2026-12-14T05:10:00.000Z'
            }
          }
        }));
        return;
      }
      if (req.url.endsWith('/GetCascadeTrajectorySteps')) {
        const off = Number(payload.stepOffset || 0);
        if (off === 0) fullStepRequests += 1;
        if (off === steps.length - 1) lastStepOnlyRequests += 1;
        res.end(JSON.stringify({ steps: steps.slice(off, off + 200) }));
        return;
      }
      if (req.url.endsWith('/GetCascadeTrajectoryGeneratorMetadata')) {
        const off = Number(payload.generatorMetadataOffset || 0);
        res.end(JSON.stringify({ generatorMetadata: gmRows.slice(off) }));
        return;
      }
      if (req.url.endsWith('/GetUserStatus')) {
        res.end(JSON.stringify({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }));
        return;
      }
      res.end(JSON.stringify({}));
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    collector.clearIncrementalReadCachesForTest();
    const first = await collector.collect(origin, cid, { csrfToken: 'test-csrf', force: true });
    assert.equal(first.session.steps, TOTAL_STEPS);
    assert.equal(fullStepRequests, 1);

    // 连续 4 次流式吐字更新最后一步内容（步数保持 520 不变）
    for (let s = 1; s <= 4; s++) {
      steps[TOTAL_STEPS - 1] = {
        status: 'CORTEX_STEP_STATUS_RUNNING',
        plannerResponse: { response: `Streaming chunk ${s} ` + 'token '.repeat(s * 100) },
        metadata: { createdAt: '2026-12-14T05:10:00.000Z' }
      };
      // 模拟超过缓存 TTL 或 force=false 走探针 -> 末步变化触发分支 2B
      const resInc = await collector.collect(origin, cid, { csrfToken: 'test-csrf', force: true });
      assert.equal(resInc.session.steps, TOTAL_STEPS);
    }

    const st = collector.getIncrementalReadStatsForTest();
    assert.equal(st.collectFullRuns, 1, '流式吐字期间绝不能回退全量重拉 520 步');
    assert.equal(st.collectStreamingTailRuns, 4, '4 次流式末步更新应全部命中 O(1) 末步增量路径');
    assert.equal(fullStepRequests, 1, 'stepOffset=0 全量分页请求应仅发生首次 1 次');
    assert.ok(lastStepOnlyRequests >= 4);

    // 与冷启动全量重扫做精确数值比对：零漂移
    const latestStreaming = await collector.collect(origin, cid, { csrfToken: 'test-csrf', force: true });
    const coldFull = await collector.collect(origin, cid, { csrfToken: 'test-csrf', force: true, fullRescan: true });
    assert.equal(latestStreaming.session.steps, coldFull.session.steps);
    assert.equal(latestStreaming.session.total.chars, coldFull.session.total.chars);
    assert.equal(latestStreaming.session.total.bytes, coldFull.session.total.bytes);
    assert.equal(latestStreaming.session.groups.assistant.chars, coldFull.session.groups.assistant.chars);
    assert.ok(latestStreaming.sessionApiValue && latestStreaming.sessionApiValue.equivalentApiSpendUsd > 0, 'collect 应输出会话级 sessionApiValue');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('切片 3-4: sanitizeTurnPreviewText 对 2MB 大文本快速截断无卡顿，且保留系统元信息剥离能力', () => {
  const hugePlain = 'Hello Antigravity ' + 'A'.repeat(2 * 1024 * 1024);
  const t0 = performance.now();
  const outPlain = core.sanitizeTurnPreviewText(hugePlain, 80);
  const elapsedMs = performance.now() - t0;
  assert.equal(outPlain.length, 80);
  assert.ok(outPlain.startsWith('Hello Antigravity AAA'));
  assert.ok(elapsedMs < 30, `2MB 纯文本预览清洗耗时应 <30ms (实际: ${elapsedMs.toFixed(2)}ms)`);

  const tagged = '<ADDITIONAL_METADATA>secret meta</ADDITIONAL_METADATA><USER_REQUEST>Fix quota math</USER_REQUEST> ' + 'B'.repeat(200000);
  const outTagged = core.sanitizeTurnPreviewText(tagged, 40);
  assert.ok(outTagged.startsWith('Fix quota math'));
  assert.equal(outTagged.includes('secret meta'), false);
});
