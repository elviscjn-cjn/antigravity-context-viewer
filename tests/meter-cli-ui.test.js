'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const vm = require('vm');
const {
  startCliUiServer,
  getCliUiLockFilePath,
  getCliSessionTimeline,
  renderDashboardHtml,
  getCliUiMessages,
  normalizeCliUiLanguage
} = require('../lib/meter-cli-ui');
const { scanCliSessions, formatCliStatusLine, getSessionDetail, queryCliUsage, computeCacheHitRate } = require('../lib/meter-cli-monitor');
const { collectSessionTimelineAsync } = require('../lib/meter-collector');

function makeTempDir(prefix = 'acm-cli-ui-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('CLI session detail matches agy totals and keeps cache reads separate from usage totals', async (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agDir = path.join(root, 'desktop');
  const agCliDir = path.join(root, 'cli');
  const stateDir = path.join(root, 'state');
  const cliId = '11111111-1111-4111-8111-111111111111';
  const desktopId = '22222222-2222-4222-8222-222222222222';
  const createdAt = '2026-11-01T08:00:00.000Z';
  const call = { type: 'PLANNER_RESPONSE', model: 'gemini-4-neon', created_at: createdAt };
  const writeTranscript = (dir, id, rows) => {
    const logs = path.join(dir, 'brain', id, '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  };
  writeTranscript(agCliDir, cliId, [
    { ...call, step_index: 1, input_tokens: 15356, output_tokens: 268 },
    { ...call, step_index: 2, input_tokens: 2464, output_tokens: 162, cache_read_tokens: 13299 }
  ]);
  writeTranscript(agDir, desktopId, [{ ...call, step_index: 1, input_tokens: 100, output_tokens: 20, cache_read_tokens: 500 }]);

  const dirs = { agDir, agCliDir, stateDir, wslRoots: [] };
  const expected = { inputTokens: 17820, outputTokens: 430, cacheReadTokens: 13299, totalTokens: 18250 };
  const detail = getSessionDetail({ ...dirs, sessionId: cliId, source: 'cli' });
  const standalone = getCliSessionTimeline({ ...dirs, sessionId: cliId, source: 'cli' });
  const desktopTimeline = await collectSessionTimelineAsync(cliId, dirs);
  for (const timeline of [detail.timeline, standalone, desktopTimeline]) {
    assert.deepEqual(timeline.cliReportedUsage, expected);
    assert.equal(timeline.sessionTokenTotals.totalTokens, 31549);
  }
  assert.deepEqual(detail.cliReportedUsage, expected);
  assert.equal(detail.contextUsedTokens, 15925);
  const desktopDetail = getSessionDetail({ ...dirs, sessionId: desktopId, source: 'desktop' });
  assert.equal(desktopDetail.cliReportedUsage, undefined);
  assert.equal(desktopDetail.sessionTotalTokens, 620);
  assert.equal(getCliSessionTimeline({ ...dirs, sessionId: desktopId, source: 'cli' }).cliReportedUsage, undefined);

  const global = await queryCliUsage({ ...dirs, period: 'all' });
  assert.equal(global.sourceBreakdown.cli, 31549);
  assert.equal(global.sourceBreakdown.desktop, 620);
  assert.equal(global.totals.totalTokens, 32169);
});

test('CLI 独立看板: 仅监听 127.0.0.1, 正常返回 /api/status, /api/sessions 与单例复用', { timeout: 10000 }, async () => {
  const stateDir = makeTempDir('acm-ui-st-');
  const agCliDir = makeTempDir('acm-ui-cli-');
  const agDir = makeTempDir('acm-ui-ag-');

  const sid = 'test-session-uuid-1234-5678';
  const presenceDir = path.join(agCliDir, 'presence');
  fs.mkdirSync(presenceDir, { recursive: true });
  fs.writeFileSync(path.join(presenceDir, `${sid}.lock`), '1', 'utf8');

  const brainDir = path.join(agCliDir, 'brain', sid, '.system_generated', 'logs');
  fs.mkdirSync(brainDir, { recursive: true });
  const transcriptPath = path.join(brainDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, [
    JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: new Date(Date.now() - 5000).toISOString() }),
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-3.8-flash',
      created_at: new Date(Date.now() - 1000).toISOString(),
      usage: { inputTokens: 4000, cacheTokens: 10000, outputTokens: 800 }
    })
  ].join('\n') + '\n', 'utf8');

  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({
    version: 1,
    calls: {
      call_1: {
        callId: 'call_1',
        cascadeId: sid,
        source: 'cli',
        model: 'gemini-3.8-flash',
        modelLabel: 'Gemini 3.8 Flash',
        inputTokens: 4000,
        cacheReadTokens: 10000,
        outputTokens: 800,
        totalTokens: 14800,
        stepIndex: 2,
        durationMs: 1000,
        timestamp: Date.now() - 1000
      }
    }
  }), 'utf8');

  let srv = null;
  let secondSrv = null;
  try {
    srv = await startCliUiServer({
      port: 57890,
      noOpen: true,
      stateDir,
      agCliDir,
      agDir
    });

    assert.equal(srv.ok, true);
    assert.equal(srv.reused, false);
    assert.equal(typeof srv.port, 'number');

    const statusRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${srv.port}/api/status`, { agent: false }, (res) => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve(JSON.parse(raw)));
      }).on('error', reject);
    });
    assert.equal(statusRes.ok, true);
    assert.equal(statusRes.port, srv.port);

    const sessionsRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${srv.port}/api/sessions`, { agent: false }, (res) => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve(JSON.parse(raw)));
      }).on('error', reject);
    });
    assert.equal(sessionsRes.ok, true);
    assert.equal(sessionsRes.sessionCount >= 1, true);
    const targetSession = sessionsRes.sessions.find(s => s.sessionId === sid);
    assert.ok(targetSession, '必须包含创建的 mock 会话');
    assert.equal(targetSession.shortId, 'test-ses');
    assert.equal(targetSession.contextUsedTokens, 14800);
    assert.equal(targetSession.sessionTotalTokens, 14800);
    assert.equal(targetSession.cacheHitRate, 71.4);
    assert.equal(targetSession.turnCount, 1);
    assert.equal(targetSession.stepCount, 2);
    assert.equal(targetSession.speedTokPerSec, 800);

    const line = formatCliStatusLine(targetSession, { columns: 120 });
    assert.match(line, /◔ 上下文/);
    assert.match(line, /缓存命中 71\.4%/);
    assert.match(line, /1 轮 2 步/);

    const setRes = await new Promise((resolve, reject) => {
      const req = http.request(`http://127.0.0.1:${srv.port}/api/context-set`, {
        method: 'POST',
        agent: false,
        headers: { 'Content-Type': 'application/json' }
      }, (res) => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve(JSON.parse(raw)));
      });
      req.on('error', reject);
      req.write(JSON.stringify({
        model: 'gemini-3.8-flash',
        mode: 'fixed',
        limitTokens: 256000,
        syncCliSettings: true
      }));
      req.end();
    });
    assert.equal(setRes.ok, true);
    assert.equal(setRes.limitTokens, 256000);

    secondSrv = await startCliUiServer({
      port: 57890,
      noOpen: true,
      stateDir,
      agCliDir,
      agDir
    });
    assert.equal(secondSrv.ok, true);
    assert.equal(secondSrv.reused, true);
    assert.equal(secondSrv.port, srv.port);

  } finally {
    if (srv && typeof srv.close === 'function') srv.close();
    if (secondSrv && typeof secondSrv.close === 'function') secondSrv.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(agCliDir, { recursive: true, force: true });
    fs.rmSync(agDir, { recursive: true, force: true });
  }
});

test('Step 7.2: CORS 收窄仅放行本机环回 Origin，同目录双 CLI 并发会话及 /api/session-timeline 严格隔离', { timeout: 10000 }, async () => {
  const stateDir = makeTempDir('acm-ui72-st-');
  const agCliDir = makeTempDir('acm-ui72-cli-');
  const agDir = makeTempDir('acm-ui72-ag-');
  const sharedCwd = 'D:\\work\\shared-workspace';
  const sidA = 'cli-sess-aaaa-1111-2222';
  const sidB = 'cli-sess-bbbb-3333-4444';

  const reqJson = (port, urlPath, headers = {}) => new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}${urlPath}`, { agent: false, headers }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(raw) }));
    }).on('error', reject);
  });

  let srv = null;
  try {
    fs.mkdirSync(path.join(agCliDir, 'presence'), { recursive: true });
    fs.writeFileSync(path.join(agCliDir, 'presence', `${sidA}.lock`), '1');
    fs.writeFileSync(path.join(agCliDir, 'presence', `${sidB}.lock`), '1');

    const now = Date.now();
    for (const [sid, model, txt] of [
      [sidA, 'gemini-4-hydrogen', 'hello session A'],
      [sidB, 'gemini-3.8-flash', 'hello session B']
    ]) {
      const logDir = path.join(agCliDir, 'brain', sid, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', userInput: txt, created_at: new Date(now - 6000).toISOString(), workspace: sharedCwd }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', model, created_at: new Date(now - 2000).toISOString(), usage: { inputTokens: 1000, cacheTokens: 2000, outputTokens: 300 } })
      ].join('\n') + '\n', 'utf8');
    }

    fs.writeFileSync(path.join(agDir, 'pricing_ledger_v1.json'), JSON.stringify({
      version: 1,
      calls: {
        cA: { callId: 'cA', cascadeId: sidA, source: 'cli', model: 'gemini-4-hydrogen', modelLabel: 'Gemini 4 Hydrogen', inputTokens: 2000, cacheReadTokens: 8000, outputTokens: 500, totalTokens: 10500, stepIndex: 2, streamingSec: 5, timestamp: now - 2000 },
        cB: { callId: 'cB', cascadeId: sidB, source: 'cli', model: 'gemini-3.8-flash', modelLabel: 'Gemini 3.8 Flash', inputTokens: 500, cacheReadTokens: 500, outputTokens: 200, totalTokens: 1200, stepIndex: 2, streamingSec: 2, timestamp: now - 1500 }
      }
    }), 'utf8');

    srv = await startCliUiServer({ port: 57895, noOpen: true, stateDir, agCliDir, agDir });

    const evilRes = await reqJson(srv.port, '/api/status', { Origin: 'https://evil.example' });
    assert.equal(evilRes.headers['access-control-allow-origin'], undefined, '非本机 Origin 不得返回 CORS 放行头');

    const localOrigin = `http://127.0.0.1:${srv.port}`;
    const localRes = await reqJson(srv.port, '/api/status', { Origin: localOrigin });
    assert.equal(localRes.headers['access-control-allow-origin'], localOrigin);
    assert.match(String(localRes.headers.vary || ''), /Origin/i);

    const sessionsRes = await reqJson(srv.port, '/api/sessions');
    const sessA = sessionsRes.body.sessions.find(s => s.sessionId === sidA);
    const sessB = sessionsRes.body.sessions.find(s => s.sessionId === sidB);
    assert.ok(sessA && sessB, '两个并发 CLI 会话均应存在');
    assert.equal(sessA.model, 'gemini-4-hydrogen');
    assert.equal(sessB.model, 'gemini-3.8-flash');
    assert.equal(sessA.cacheHitRate, 80);
    assert.equal(sessB.cacheHitRate, 50);

    const tlA = await reqJson(srv.port, `/api/session-timeline?sessionId=${encodeURIComponent(sidA)}`);
    const tlB = await reqJson(srv.port, `/api/session-timeline?sessionId=${encodeURIComponent(sidB)}`);
    assert.equal(tlA.body.ok, true);
    assert.equal(tlB.body.ok, true);
    assert.equal(tlA.body.calls.length, 1);
    assert.equal(tlA.body.calls[0].callId, 'cA');
    assert.equal(tlB.body.calls[0].callId, 'cB');
    assert.match(tlA.body.turns[0].preview, /hello session A/);
    assert.match(tlB.body.turns[0].preview, /hello session B/);
  } finally {
    if (srv && typeof srv.close === 'function') srv.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(agCliDir, { recursive: true, force: true });
    fs.rmSync(agDir, { recursive: true, force: true });
  }
});

test('会话深度剖析: CLI UI 返回文件/命令/阶段耗时/Agent家族且严格脱敏并支持 BOM settings.json', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ui-ext-state-'));
  const agCliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ui-ext-cli-'));
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ui-ext-ag-'));
  const sid = 'session-ext-insights-001';
  let srv = null;

  const fetchJsonLocal = (url) => new Promise((resolve, reject) => {
    http.get(url, { agent: false }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, raw, body });
      });
    }).on('error', reject);
  });

  try {
    fs.writeFileSync(path.join(agCliDir, 'settings.json'), '\uFEFF' + JSON.stringify({ contextWindow: '500K' }), 'utf8');
    const logsDir = path.join(agCliDir, 'brain', sid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-11-22T01:00:00Z', content: 'run tests and inspect code' }),
      JSON.stringify({
        step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-11-22T01:00:02Z',
        model: 'gemini-4-carbon', input_tokens: 12000, cache_read_tokens: 0, output_tokens: 200,
        tool_calls: [
          { name: 'read_file', args: { Path: '"D:/repo/src/app.js"' } },
          { name: 'edit_file', args: { Path: '"D:/repo/src/app.js"', Target: '"oldLine"', Replacement: '"newLine1\\nnewLine2"' } },
          { name: 'run_command', args: { CommandLine: '"node test.js --token ghp_secret1234567890abc"', IsDaemon: false, WaitMsBeforeAsync: 5000 }, durationSec: 6.4, status: 'ERROR', error: 'exit 1' }
        ]
      }),
      JSON.stringify({ step_index: 2, type: 'USER_INPUT', created_at: '2026-11-22T01:00:15Z', content: 'retry ok' }),
      JSON.stringify({
        step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-11-22T01:00:17Z',
        model: 'gemini-4-carbon', input_tokens: 4000, cache_read_tokens: 14000, output_tokens: 150
      })
    ].join('\n'), 'utf8');

    const { resolveCliModelContextBudget } = require('../lib/meter-cli-monitor');
    const bomBudget = resolveCliModelContextBudget('unknown-model', { stateDir, agCliDir });
    assert.equal(bomBudget.limitTokens, 500000, 'UTF-8 BOM settings.json 应正常解析为 500K');

    srv = await startCliUiServer({ port: 0, noOpen: true, stateDir, agCliDir, agDir });
    const htmlRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.raw, /filter-session-query/);
    assert.match(htmlRes.raw, /sort-session-by/);
    assert.match(htmlRes.raw, /timeline-modal-tabs/);

    const tlRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/api/session-timeline?sessionId=${sid}`);
    assert.equal(tlRes.status, 200);
    assert.equal(tlRes.body.ok, true);
    assert.equal(tlRes.body.fileActivities.length, 1);
    assert.equal(tlRes.body.fileActivities[0].readCount, 1);
    assert.equal(tlRes.body.fileActivities[0].writeCount, 1);
    assert.equal(tlRes.body.fileActivities[0].addedLines, 2);
    assert.equal(tlRes.body.fileActivities[0].removedLines, 1);
    assert.equal(tlRes.body.commandExecutions.length, 1);
    assert.equal(tlRes.body.commandExecutions[0].status, 'failed');
    assert.equal(tlRes.body.commandExecutions[0].isSlow, true);
    assert.equal(tlRes.body.commandExecutions[0].program, 'node');
    assert.equal(tlRes.body.commandExecutions[0].command.includes('ghp_secret1234567890abc'), false, '命令行密钥必须脱敏');
    assert.equal(tlRes.body.contextDeltaSummary.netDeltaTokens, 6000);
    assert.ok(tlRes.body.timingSummary.totalToolExecSec >= 6.4);
    assert.equal(tlRes.body.agentFleetSummary.dedupVerified, true);
  } finally {
    if (srv && typeof srv.close === 'function') srv.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(agCliDir, { recursive: true, force: true });
    fs.rmSync(agDir, { recursive: true, force: true });
  }
});

test('活跃 CLI 计数严格排除 stale 会话且 /api/session-detail 精确打开桌面会话详情、缺省不误选', { timeout: 10000 }, async () => {
  const stateDir = makeTempDir('acm-ui-exact-st-');
  const agCliDir = makeTempDir('acm-ui-exact-cli-');
  const agDir = makeTempDir('acm-ui-exact-ag-');

  const fetchJsonLocal = (url) => new Promise((resolve, reject) => {
    http.get(url, { agent: false }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, raw, body });
      });
    }).on('error', reject);
  });

  const activeCliId = '11111111-1111-4111-8111-111111111111';
  const staleCliId = '22222222-2222-4222-8222-222222222222';
  const presenceDir = path.join(agCliDir, 'presence');
  fs.mkdirSync(presenceDir, { recursive: true });
  fs.writeFileSync(path.join(presenceDir, `${activeCliId}.lock`), '1', 'utf8');
  fs.writeFileSync(path.join(presenceDir, `${staleCliId}.lock`), '1', 'utf8');

  const oldTs = new Date(Date.now() - 5 * 86400 * 1000).toISOString();
  const staleBrainDir = path.join(agCliDir, 'brain', staleCliId, '.system_generated', 'logs');
  fs.mkdirSync(staleBrainDir, { recursive: true });
  fs.writeFileSync(path.join(staleBrainDir, 'transcript.jsonl'), [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: oldTs, content: 'stale cli' }),
    JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: oldTs, model: 'gemini-3.8-flash', usage: { inputTokens: 1000, outputTokens: 100 } })
  ].join('\n') + '\n', 'utf8');
  const stalePast = new Date(Date.now() - 5 * 86400 * 1000);
  fs.utimesSync(path.join(presenceDir, `${staleCliId}.lock`), stalePast, stalePast);
  fs.utimesSync(path.join(staleBrainDir, 'transcript.jsonl'), stalePast, stalePast);

  const activeBrainDir = path.join(agCliDir, 'brain', activeCliId, '.system_generated', 'logs');
  fs.mkdirSync(activeBrainDir, { recursive: true });
  const nowTs = new Date(Date.now() - 5000).toISOString();
  fs.writeFileSync(path.join(activeBrainDir, 'transcript.jsonl'), [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: nowTs, content: 'active cli' }),
    JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: nowTs, model: 'gemini-3.8-flash', usage: { inputTokens: 2000, outputTokens: 200 } })
  ].join('\n') + '\n', 'utf8');

  fs.mkdirSync(agDir, { recursive: true });
  fs.writeFileSync(path.join(agDir, 'custom_plan_v1.json'), JSON.stringify({
    version: '1.1.0',
    contextPreferences: {
      'product:google:gemini-3.8-flash': {
        modelId: 'product:google:gemini-3.8-flash',
        label: 'Gemini 3.8 Flash',
        mode: 'fixed',
        limitTokens: 512000,
        scope: 'product',
        productKey: 'product:google:gemini-3.8-flash'
      }
    }
  }, null, 2), 'utf8');

  const desktopId = '78799486-61aa-422e-b0dc-dc61314d4c1d';
  const deskBrainDir = path.join(agDir, 'brain', desktopId, '.system_generated', 'logs');
  fs.mkdirSync(deskBrainDir, { recursive: true });
  fs.writeFileSync(path.join(deskBrainDir, 'transcript.jsonl'), [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: nowTs, content: '<USER_REQUEST>\n只回复ok\n</USER_REQUEST>' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: nowTs,
      model: 'gemini-3.8-flash-high',
      usage: { inputTokens: 3200, cacheTokens: 9600, outputTokens: 4 },
      tool_calls: [{ name: 'manage_task', args: { Action: 'status' }, stepIndex: 1 }]
    })
  ].join('\n') + '\n', 'utf8');

  let srv = null;
  try {
    srv = await startCliUiServer({
      port: 57910,
      noOpen: true,
      stateDir,
      agCliDir,
      agDir,
      sessionId: desktopId,
      source: 'desktop'
    });
    assert.ok(srv.url.includes(`sessionId=${encodeURIComponent(desktopId)}`));
    assert.ok(srv.url.includes('source=desktop'));

    const sessionsRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/api/sessions`);
    assert.equal(sessionsRes.status, 200);
    assert.equal(sessionsRes.body.sessionCount, 2, 'CLI 列表保留 2 条 CLI 会话');
    assert.equal(sessionsRes.body.activeSessionCount, 1, '残留 presence lock 的 stale 会话绝不计入活跃');
    assert.equal(sessionsRes.body.staleSessionCount, 1);

    const htmlRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${srv.port}/`, { agent: false }, res => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve(raw));
      }).on('error', reject);
    });
    assert.doesNotMatch(htmlRes, /s\.hasPresenceLock/, '活跃 CLI 数统计不能把残留 lock 算作活跃');
    assert.match(htmlRes, /\/api\/session-detail/);

    const detailRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/api/session-detail?sessionId=${desktopId}&source=desktop`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.ok, true);
    assert.equal(detailRes.body.source, 'desktop');
    assert.equal(detailRes.body.sessionId, desktopId);
    assert.match(detailRes.body.titlePreview, /只回复ok/);
    assert.equal(detailRes.body.contextUsedTokens, 12804);
    assert.equal(detailRes.body.contextLimitTokens, 512000);
    assert.match(String(detailRes.body.contextLimitSource || ''), /^per_model_pref:/);
    assert.equal(detailRes.body.timeline.agentFleetSummary.taskEvents.length, 1);
    assert.equal(detailRes.body.timeline.agentFleetSummary.hasTaskDependencyDag, false);

    const missingRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/api/session-detail?sessionId=99999999-9999-4999-8999-999999999999&source=desktop`);
    assert.equal(missingRes.status, 404);
    assert.equal(missingRes.body.ok, false);
    assert.equal(missingRes.body.code, 'SESSION_NOT_FOUND');

    const badRes = await fetchJsonLocal(`http://127.0.0.1:${srv.port}/api/session-detail?sessionId=../etc/passwd`);
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.ok, false);
  } finally {
    if (srv && typeof srv.close === 'function') srv.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(agCliDir, { recursive: true, force: true });
    fs.rmSync(agDir, { recursive: true, force: true });
  }
});

test('openUrlInDefaultBrowser blocks real spawn in test mode and survives a missing launcher binary with mock spawn', async () => {
  const { EventEmitter } = require('node:events');
  const cp = require('node:child_process');
  const { openUrlInDefaultBrowser } = require('../lib/meter-cli-ui');
  const origSpawn = cp.spawn;
  let realSpawnCount = 0;
  cp.spawn = (...args) => {
    realSpawnCount += 1;
    throw new Error(`Unexpected real spawn in openUrlInDefaultBrowser test: ${String(args[0])}`);
  };
  try {
    const blocked = openUrlInDefaultBrowser('http://127.0.0.1:1/', {
      env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' }
    });
    assert.equal(blocked, false);
    assert.equal(realSpawnCount, 0);

    const mockCalls = [];
    const opened = openUrlInDefaultBrowser('http://127.0.0.1:1/', {
      platform: 'linux',
      env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' },
      spawn: (cmd, args) => {
        mockCalls.push({ cmd, args });
        const fakeChild = new EventEmitter();
        fakeChild.unref = () => {};
        setImmediate(() => {
          const err = new Error('spawn xdg-open ENOENT');
          err.code = 'ENOENT';
          fakeChild.emit('error', err);
        });
        return fakeChild;
      }
    });
    assert.equal(opened, true);
    assert.equal(mockCalls.length, 1);
    assert.equal(mockCalls[0].cmd, 'xdg-open');
    assert.deepEqual(mockCalls[0].args, ['http://127.0.0.1:1/']);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(realSpawnCount, 0);
  } finally {
    cp.spawn = origSpawn;
  }
});

function createDashboardSandbox(html, fetchImpl) {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch && scriptMatch[1], 'dashboard HTML must include inline script');

  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;

  const makeEl = (id, tagName = 'DIV') => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      id,
      tagName,
      value: '',
      innerHTML: '',
      innerText: '',
      textContent: '',
      hidden: false,
      disabled: false,
      style: {},
      dataset: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) {
            classes.add(c);
          } else {
            classes.delete(c);
          }
        }
      },
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'data-tab') el.dataset.tab = String(v);
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent: (type, eventObj = {}) => {
        const list = listeners.get(type) || [];
        for (const fn of list) fn(eventObj);
      },
      focus: () => {
        activeElement = el;
      },
      closest: () => null
    };
    return el;
  };

  const tabNames = ['turns', 'timing', 'files', 'commands', 'fleet'];
  const tabBtns = tabNames.map((name, idx) => {
    const btn = makeEl(`timeline-tab-${name}`, 'BUTTON');
    btn.setAttribute('data-tab', name);
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
    btn.setAttribute('tabindex', idx === 0 ? '0' : '-1');
    if (idx === 0) btn.classList.add('active');
    return btn;
  });

  const ids = [
    'auto-refresh-indicator', 'auto-refresh-label', 'lang-select',
    'btn-refresh', 'btn-toggle-theme',
    'kpi-active-sessions', 'kpi-total-sessions', 'kpi-card-usage',
    'kpi-today-tokens', 'kpi-month-tokens', 'kpi-usage-error',
    'kpi-cache-rate', 'kpi-cache-tokens', 'kpi-source-ratio',
    'targeted-session-host', 'filter-session-query', 'filter-session-status',
    'sort-session-by', 'cross-session-stats', 'filter-session-count',
    'session-sync-banner', 'session-sync-banner-msg', 'btn-sync-retry',
    'session-container',
    'context-modal', 'context-modal-card', 'modal-model-title', 'modal-model-id',
    'modal-error-alert', 'modal-mode-select', 'modal-preset-select', 'modal-limit-input',
    'modal-btn-clear', 'modal-btn-cancel', 'modal-btn-save',
    'timeline-modal', 'timeline-modal-card', 'timeline-modal-title', 'timeline-modal-meta',
    'timeline-modal-tabs', 'timeline-modal-body', 'timeline-btn-close',
    'toast-region'
  ];
  for (const id of ids) {
    elements.set(id, makeEl(id));
  }
  elements.get('filter-session-status').value = 'all';
  elements.get('sort-session-by').value = 'recent';
  elements.get('modal-mode-select').value = 'fixed';
  elements.get('modal-limit-input').value = '128000';
  elements.get('session-sync-banner').hidden = true;
  elements.get('kpi-usage-error').hidden = true;
  elements.get('modal-error-alert').hidden = true;

  const docEl = {
    lang: 'en',
    dir: 'ltr',
    _attrs: new Map(),
    setAttribute: (k, v) => docEl._attrs.set(k, String(v)),
    getAttribute: (k) => docEl._attrs.get(k) || null
  };

  let alertCalls = 0;
  const timers = [];
  const ctx = {
    URL,
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    isNaN,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    alert: () => { alertCalls += 1; },
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    localStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); }
    },
    location: { href: 'http://127.0.0.1:19836/', search: '', origin: 'http://127.0.0.1:19836', pathname: '/' },
    history: { replaceState: () => {} },
    navigator: { clipboard: { writeText: async () => {} } },
    window: {
      location: { href: 'http://127.0.0.1:19836/', search: '', origin: 'http://127.0.0.1:19836', pathname: '/' },
      addEventListener: (type, fn) => {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      alert: () => { alertCalls += 1; }
    },
    document: {
      visibilityState: 'visible',
      title: '',
      documentElement: docEl,
      get activeElement() { return activeElement; },
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => {
        if (sel === 'meta[name="cli-ui-csrf-token"]') {
          const m = html.match(/<meta name="cli-ui-csrf-token" content="([^"]+)">/);
          return { getAttribute: () => (m ? m[1] : '') };
        }
        if (sel === '#timeline-modal-tabs .modal-tab-btn[data-tab="turns"]') return tabBtns[0];
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === '#timeline-modal-tabs .modal-tab-btn') return tabBtns;
        return [];
      },
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      createElement: () => makeEl('dynamic'),
      body: { appendChild: () => {}, removeChild: () => {} },
      execCommand: () => true
    },
    fetch: fetchImpl
  };

  vm.runInNewContext(scriptMatch[1], ctx);
  return {
    ctx,
    elements,
    tabBtns,
    docEl,
    docListeners,
    winListeners,
    getAlertCalls: () => alertCalls,
    getActiveElement: () => activeElement,
    flushMicrotasks: async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setImmediate(r));
      }
    }
  };
}

test('CLI dashboard preserves prior sessions on /api/sessions failure, updates sync badge states, and recovers on retry', async () => {
  let sessionMode = 'ok';
  const sampleSession = {
    sessionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    shortId: 'aaaaaaaa',
    workspaceName: 'alpha-workspace',
    cwd: '/tmp/alpha-workspace',
    status: 'active',
    modelId: 'gemini-2.5-pro',
    modelLabel: 'Gemini 2.5 Pro',
    contextPercent: 42.5,
    contextUsedTokens: 54400,
    contextLimitTokens: 128000,
    totalTokens: 61000,
    cacheReadTokens: 12000,
    callCount: 4,
    lastActivityMs: Date.now() - 5000
  };

  const fetchMock = async (url) => {
    if (String(url).startsWith('/api/sessions')) {
      if (sessionMode === 'ok') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            activeCount: 1,
            totalCount: 1,
            sessions: [sampleSession]
          })
        };
      }
      if (sessionMode === 'http500') {
        return {
          ok: false,
          status: 500,
          json: async () => ({ ok: false, error: 'Database locked' })
        };
      }
      if (sessionMode === 'network') {
        throw new Error('ECONNREFUSED');
      }
      if (sessionMode === 'empty') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            activeCount: 0,
            totalCount: 0,
            sessions: []
          })
        };
      }
    }
    if (String(url).includes('/api/usage?period=today')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          totals: { totalTokens: 12000, cacheReadTokens: 3000, cacheHitRate: 25.0 },
          bySource: { cli: { totalTokens: 9000 }, desktop: { totalTokens: 3000 } }
        })
      };
    }
    if (String(url).includes('/api/usage?period=month')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          totals: { totalTokens: 480000, cacheReadTokens: 120000, cacheHitRate: 25.0 }
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const html = renderDashboardHtml({ csrfToken: 'csrf-sync-test', lang: 'en' });
  const sb = createDashboardSandbox(html, fetchMock);
  await sb.flushMicrotasks();

  assert.equal(sb.elements.get('auto-refresh-indicator').getAttribute('data-sync-state'), 'live');
  assert.equal(sb.elements.get('kpi-active-sessions').innerText, '1');
  assert.equal(sb.elements.get('session-sync-banner').hidden, true);
  assert.match(sb.elements.get('session-container').innerHTML, /alpha-workspace/);
  assert.doesNotMatch(sb.elements.get('session-container').innerHTML, /data-stale="true"/);

  // Simulate HTTP 500 on /api/sessions
  sessionMode = 'http500';
  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();

  assert.equal(sb.elements.get('auto-refresh-indicator').getAttribute('data-sync-state'), 'reconnecting');
  assert.equal(sb.elements.get('session-sync-banner').hidden, false);
  assert.match(sb.elements.get('session-sync-banner-msg').innerText, /HTTP 500/);
  assert.equal(sb.elements.get('kpi-active-sessions').innerText, '1', 'prior active KPI count must be preserved');
  assert.match(sb.elements.get('session-container').innerHTML, /alpha-workspace/, 'prior session cards must be preserved');
  assert.match(sb.elements.get('session-container').innerHTML, /data-stale="true"/, 'preserved cards must be marked stale');

  // Two more network errors escalate to offline
  sessionMode = 'network';
  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();
  assert.equal(sb.elements.get('auto-refresh-indicator').getAttribute('data-sync-state'), 'reconnecting');

  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();
  assert.equal(sb.elements.get('auto-refresh-indicator').getAttribute('data-sync-state'), 'offline');
  assert.match(sb.elements.get('session-container').innerHTML, /alpha-workspace/);

  // Recovery to genuine empty session list clears banner and renders empty state
  sessionMode = 'empty';
  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();
  assert.equal(sb.elements.get('auto-refresh-indicator').getAttribute('data-sync-state'), 'live');
  assert.equal(sb.elements.get('session-sync-banner').hidden, true);
  assert.equal(sb.elements.get('kpi-active-sessions').innerText, '0');
  assert.match(sb.elements.get('session-container').innerHTML, /No active or historical CLI sessions found/);
});

test('CLI dashboard fetches distinct today and month usage periods and flags usage API errors', async () => {
  const requestedUrls = [];
  let monthShouldFail = false;

  const fetchMock = async (url) => {
    requestedUrls.push(String(url));
    if (String(url).startsWith('/api/sessions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, activeCount: 0, totalCount: 0, sessions: [] }) };
    }
    if (String(url).includes('/api/usage?period=today')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          totals: { totalTokens: 15500, cacheReadTokens: 4000, cacheHitRate: 25.8 },
          bySource: { cli: { totalTokens: 10000 }, desktop: { totalTokens: 5500 } }
        })
      };
    }
    if (String(url).includes('/api/usage?period=month')) {
      if (monthShouldFail) {
        return { ok: false, status: 500, json: async () => ({ ok: false, error: 'Month query failed' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          totals: { totalTokens: 1250000, cacheReadTokens: 300000, cacheHitRate: 24.0 }
        })
      };
    }
    if (String(url) === '/api/usage') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, totals: { totalTokens: 3250000, cacheReadTokens: 600000 } })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const html = renderDashboardHtml({ csrfToken: 'csrf-kpi-test', lang: 'en' });
  const sb = createDashboardSandbox(html, fetchMock);
  await sb.flushMicrotasks();

  assert.ok(requestedUrls.some((u) => u.includes('/api/usage?period=today')));
  assert.ok(requestedUrls.some((u) => u.includes('/api/usage?period=month')));
  assert.equal(sb.elements.get('kpi-today-tokens').innerText, '15.5K');
  assert.ok(requestedUrls.includes('/api/usage'));
  assert.equal(sb.elements.get('kpi-month-tokens').innerText, 'This Month: 1.25M · All time: 3.25M');
  assert.equal(sb.elements.get('kpi-usage-error').hidden, true);
  assert.equal(sb.elements.get('kpi-card-usage').getAttribute('data-usage-error'), 'false');

  // Month usage failure is flagged clearly
  monthShouldFail = true;
  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();

  assert.equal(sb.elements.get('kpi-today-tokens').innerText, '15.5K');
  assert.equal(sb.elements.get('kpi-card-usage').getAttribute('data-usage-error'), 'true');
  assert.equal(sb.elements.get('kpi-usage-error').hidden, false);
  assert.match(sb.elements.get('kpi-usage-error').innerText, /HTTP 500/);
});

test('CLI dashboard modal handles validation, HTTP errors, network failures inline and uses non-blocking toast without alert()', async () => {
  const html = renderDashboardHtml({ csrfToken: 'csrf-modal-test', lang: 'en' });
  assert.equal(/\balert\s*\(/.test(html), false, 'must not call window.alert() anywhere in dashboard HTML/script');

  let mutationMode = 'http403';
  let postCount = 0;
  let pendingCheckDuringFetch = false;

  const fetchMock = async (url) => {
    if (String(url).startsWith('/api/sessions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, activeCount: 0, totalCount: 0, sessions: [] }) };
    }
    if (String(url).startsWith('/api/usage')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, summary: { totalTokens: 0, cacheReadTokens: 0, cacheRate: 0 }, bySource: { cli: { totalTokens: 0 }, desktop: { totalTokens: 0 } } }) };
    }
    if (String(url) === '/api/context-set') {
      postCount += 1;
      pendingCheckDuringFetch = sb.elements.get('modal-btn-save').disabled === true &&
        sb.elements.get('modal-btn-clear').disabled === true;
      if (mutationMode === 'http403') {
        return { ok: false, status: 403, json: async () => ({ ok: false, error: 'Invalid CSRF token' }) };
      }
      if (mutationMode === 'network') {
        throw new Error('Failed to fetch');
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, effectiveTiming: { explanation: 'Applied immediately' } })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const sb = createDashboardSandbox(html, fetchMock);
  await sb.flushMicrotasks();

  // Open modal and test invalid limit validation
  sb.ctx.openContextModal('gemini-2.5-pro', 'Gemini 2.5 Pro', 128000);
  sb.elements.get('modal-limit-input').value = '0';
  await sb.elements.get('modal-btn-save').onclick();
  assert.equal(postCount, 0);
  assert.equal(sb.elements.get('modal-error-alert').hidden, false);
  assert.equal(sb.elements.get('context-modal').classList.contains('open'), true);

  // Test HTTP 403 error inline + pending disabled state
  sb.elements.get('modal-limit-input').value = '256000';
  mutationMode = 'http403';
  await sb.elements.get('modal-btn-save').onclick();
  assert.equal(postCount, 1);
  assert.equal(pendingCheckDuringFetch, true, 'buttons must be disabled while pending');
  assert.equal(sb.elements.get('modal-btn-save').disabled, false, 'buttons must re-enable in finally');
  assert.equal(sb.elements.get('modal-error-alert').hidden, false);
  assert.match(sb.elements.get('modal-error-alert').innerText, /Invalid CSRF token/);
  assert.equal(sb.elements.get('context-modal').classList.contains('open'), true);

  // Test network failure on clear
  mutationMode = 'network';
  await sb.elements.get('modal-btn-clear').onclick();
  assert.equal(sb.elements.get('modal-btn-clear').disabled, false);
  assert.equal(sb.elements.get('modal-error-alert').hidden, false);
  assert.match(sb.elements.get('modal-error-alert').innerText, /Failed to fetch/);

  // Test successful save closes modal and renders toast
  mutationMode = 'ok';
  await sb.elements.get('modal-btn-save').onclick();
  await sb.flushMicrotasks();
  assert.equal(sb.elements.get('context-modal').classList.contains('open'), false);
  assert.match(sb.elements.get('toast-region').innerHTML, /saved/i);
  assert.match(sb.elements.get('toast-region').innerHTML, /256\.0K/);
  assert.equal(sb.getAlertCalls(), 0);
});

test('CLI dashboard i18n supports modules.json locale, ?lang= override, /api/i18n, RTL, English fallback, and zero hardcoded Chinese in English mode', async () => {
  const enHtml = renderDashboardHtml({ csrfToken: 'csrf-i18n', lang: 'en' });
  assert.match(enHtml, /<html lang="en" dir="ltr">/);
  // Strip native language selector options (e.g. 简体中文 / 繁體中文 / 日本語) before checking for stray CJK strings
  const enWithoutLangSelect = enHtml.replace(/<select id="lang-select"[\s\S]*?<\/select>/, '');
  assert.equal(/[\u4e00-\u9fff]/.test(enWithoutLangSelect), false, 'English mode must not contain hardcoded Chinese UI strings');

  const arBundle = getCliUiMessages('ar');
  assert.equal(arBundle.lang, 'ar');
  assert.equal(arBundle.dir, 'rtl');
  assert.ok(typeof arBundle.messages.brandTitle === 'string' && arBundle.messages.brandTitle.length > 0);

  const fallbackBundle = getCliUiMessages('zz-NONEXISTENT');
  assert.equal(fallbackBundle.lang, 'en');
  assert.equal(normalizeCliUiLanguage('zh-Hans'), 'zh-CN');

  const stateDir = makeTempDir('acm-cli-i18n-state-');
  const agCliDir = makeTempDir('acm-cli-i18n-cli-');
  const agDir = makeTempDir('acm-cli-i18n-ag-');
  let srv = null;
  try {
    fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
      schemaVersion: '0.8.8',
      modules: {
        chinese: {
          enabled: true,
          language: 'zh-CN'
        }
      }
    }), 'utf8');

    srv = await startCliUiServer({
      port: 29891,
      open: false,
      stateDir,
      agCliDir,
      agDir
    });

    const fetchText = (url) => new Promise((resolve, reject) => {
      http.get(url, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, text: data }));
      }).on('error', reject);
    });

    const fetchJson = async (url) => {
      const r = await fetchText(url);
      return { status: r.status, body: JSON.parse(r.text) };
    };

    const zhRes = await fetchText(`http://127.0.0.1:${srv.port}/`);
    assert.equal(zhRes.status, 200);
    assert.match(zhRes.text, /<html lang="zh-CN" dir="ltr">/);
    assert.match(zhRes.text, /实时看板/);

    const enRes = await fetchText(`http://127.0.0.1:${srv.port}/?lang=en`);
    assert.equal(enRes.status, 200);
    assert.match(enRes.text, /<html lang="en" dir="ltr">/);
    assert.match(enRes.text, /Active CLI Sessions/);

    const arRes = await fetchText(`http://127.0.0.1:${srv.port}/?lang=ar`);
    assert.equal(arRes.status, 200);
    assert.match(arRes.text, /<html lang="ar" dir="rtl">/);

    const apiZh = await fetchJson(`http://127.0.0.1:${srv.port}/api/i18n?lang=zh-CN`);
    assert.equal(apiZh.status, 200);
    assert.equal(apiZh.body.ok, true);
    assert.equal(apiZh.body.lang, 'zh-CN');
    assert.equal(apiZh.body.messages.refresh, '刷新');

    const apiFallback = await fetchJson(`http://127.0.0.1:${srv.port}/api/i18n?lang=invalid-xx`);
    assert.equal(apiFallback.status, 200);
    assert.equal(apiFallback.body.lang, 'en');
    assert.equal(apiFallback.body.messages.refresh, 'Refresh');
  } finally {
    if (srv && typeof srv.close === 'function') srv.close();
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(agCliDir, { recursive: true, force: true });
    fs.rmSync(agDir, { recursive: true, force: true });
  }
});

test('CLI dashboard modals, tabs, toast, and CSS satisfy ARIA, keyboard focus, and reduced-motion requirements', async () => {
  const html = renderDashboardHtml({ csrfToken: 'csrf-a11y', lang: 'en' });
  assert.match(html, /id="context-modal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="modal-model-title"/);
  assert.match(html, /id="timeline-modal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="timeline-modal-title"/);
  assert.match(html, /id="timeline-modal-tabs"[^>]*role="tablist"/);
  assert.match(html, /role="tab"[^>]*aria-selected="true"/);
  assert.match(html, /id="toast-region"[^>]*aria-live="polite"/);
  assert.match(html, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  const fetchMock = async (url) => {
    if (String(url).startsWith('/api/sessions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, activeCount: 0, totalCount: 0, sessions: [] }) };
    }
    if (String(url).startsWith('/api/usage')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, summary: { totalTokens: 0, cacheReadTokens: 0, cacheRate: 0 }, bySource: { cli: { totalTokens: 0 }, desktop: { totalTokens: 0 } } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, turns: [], calls: [] }) };
  };

  const sb = createDashboardSandbox(html, fetchMock);
  await sb.flushMicrotasks();

  // Opening context modal from trigger button and pressing Escape returns focus
  const triggerBtn = { id: 'trigger-btn', focused: false, focus() { this.focused = true; } };
  sb.ctx.openContextModal('gemini-2.5-pro', 'Gemini 2.5 Pro', 128000, triggerBtn);
  assert.equal(sb.elements.get('context-modal').classList.contains('open'), true);
  assert.equal(sb.elements.get('context-modal').getAttribute('aria-hidden'), 'false');

  const keydownHandlers = sb.docListeners.get('keydown') || [];
  assert.ok(keydownHandlers.length > 0);
  keydownHandlers.forEach((fn) => fn({ key: 'Escape' }));
  assert.equal(sb.elements.get('context-modal').classList.contains('open'), false);
  assert.equal(sb.elements.get('context-modal').getAttribute('aria-hidden'), 'true');
  assert.equal(triggerBtn.focused, true, 'focus must return to trigger element on Escape');

  // ArrowRight navigation on timeline tabs updates aria-selected and moves focus
  let prevented = false;
  sb.tabBtns[0].dispatchEvent('keydown', { key: 'ArrowRight', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(sb.tabBtns[0].getAttribute('aria-selected'), 'false');
  assert.equal(sb.tabBtns[1].getAttribute('aria-selected'), 'true');
  assert.equal(sb.getActiveElement(), sb.tabBtns[1]);
});

test('CLI dashboard copy-share awaits clipboard result and shows localized failure feedback for both failure branches', async () => {
  const fetchMock = async (url) => {
    if (String(url).startsWith('/api/sessions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, activeCount: 0, totalCount: 0, sessions: [] }) };
    }
    if (String(url).startsWith('/api/usage')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, totals: { totalTokens: 0, inputTokens: 0, cacheCreationTokens: 0, cacheTokens: 0 } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const makeShareClickEvent = (url = 'http://127.0.0.1:19836/?sessionId=abc') => ({
    target: {
      closest: (sel) => (sel === '[data-action]' ? { dataset: { action: 'copy-share', shareUrl: url } } : null)
    }
  });

  // 1) English mode: verify deferred clipboard.writeText does not show success toast before settling,
  //    and shows localized error toast when clipboard.writeText rejects.
  const enHtml = renderDashboardHtml({ csrfToken: 'csrf-copy-en', lang: 'en' });
  const sbEn = createDashboardSandbox(enHtml, fetchMock);
  await sbEn.flushMicrotasks();

  let rejectClipboard = null;
  sbEn.ctx.navigator.clipboard = {
    writeText: () => new Promise((_, reject) => { rejectClipboard = reject; })
  };

  const pendingCopyPromise = sbEn.ctx.handleDelegatedActionClick(makeShareClickEvent());
  assert.equal(sbEn.elements.get('toast-region').innerHTML, '', 'must not show toast before clipboard promise settles');

  rejectClipboard(new Error('Clipboard permission denied'));
  const rejectedResult = await pendingCopyPromise;
  assert.equal(rejectedResult, false);
  assert.match(sbEn.elements.get('toast-region').innerHTML, /data-toast-tone="error"/);
  assert.match(sbEn.elements.get('toast-region').innerHTML, /Failed to copy session link to clipboard\./);
  assert.doesNotMatch(sbEn.elements.get('toast-region').innerHTML, /Session link copied to clipboard\./);

  // When clipboard.writeText resolves, success toast is displayed
  sbEn.ctx.navigator.clipboard = {
    writeText: async () => {}
  };
  const resolvedResult = await sbEn.ctx.handleDelegatedActionClick(makeShareClickEvent());
  assert.equal(resolvedResult, true);
  assert.match(sbEn.elements.get('toast-region').innerHTML, /data-toast-tone="success"/);
  assert.match(sbEn.elements.get('toast-region').innerHTML, /Session link copied to clipboard\./);

  // 2) Fallback execCommand('copy') returning false shows localized error toast (also tested in zh-CN)
  const zhHtml = renderDashboardHtml({ csrfToken: 'csrf-copy-zh', lang: 'zh-CN' });
  const sbZh = createDashboardSandbox(zhHtml, fetchMock);
  await sbZh.flushMicrotasks();

  sbZh.ctx.navigator.clipboard = null;
  sbZh.ctx.document.execCommand = () => false;
  const execFalseResult = await sbZh.ctx.handleDelegatedActionClick(makeShareClickEvent());
  assert.equal(execFalseResult, false);
  assert.match(sbZh.elements.get('toast-region').innerHTML, /data-toast-tone="error"/);
  assert.match(sbZh.elements.get('toast-region').innerHTML, /复制会话定位链接失败/);
  assert.doesNotMatch(sbZh.elements.get('toast-region').innerHTML, /已复制会话定位链接/);

  // Fallback execCommand('copy') returning true shows localized success toast
  sbZh.ctx.document.execCommand = () => true;
  const execTrueResult = await sbZh.ctx.handleDelegatedActionClick(makeShareClickEvent());
  assert.equal(execTrueResult, true);
  assert.match(sbZh.elements.get('toast-region').innerHTML, /data-toast-tone="success"/);
  assert.match(sbZh.elements.get('toast-region').innerHTML, /已复制会话定位链接/);
});

test('CLI dashboard cache hit rate reuses monitor definition (includes cacheCreationTokens) for mixed and zero usage', async () => {
  let usageTotals = {
    totalTokens: 300,
    inputTokens: 100,
    cacheCreationTokens: 100,
    cacheTokens: 100
  };

  assert.equal(computeCacheHitRate(usageTotals), 33.3);
  assert.equal(computeCacheHitRate({ inputTokens: 0, cacheCreationTokens: 0, cacheTokens: 0 }), 0);

  const fetchMock = async (url) => {
    if (String(url).startsWith('/api/sessions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, activeCount: 0, totalCount: 0, sessions: [] }) };
    }
    if (String(url).startsWith('/api/usage')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          totals: usageTotals
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const html = renderDashboardHtml({ csrfToken: 'csrf-cache-rate', lang: 'en' });
  const sb = createDashboardSandbox(html, fetchMock);
  await sb.flushMicrotasks();

  // Mixed usage: 100 input + 100 cache creation + 100 cache read => 33.3% (not 50%)
  assert.equal(sb.elements.get('kpi-cache-rate').innerText, '33.3%');
  assert.match(sb.elements.get('kpi-cache-tokens').innerText, /100/);

  // Zero usage: 0 input + 0 cache creation + 0 cache read => 0%
  usageTotals = {
    totalTokens: 0,
    inputTokens: 0,
    cacheCreationTokens: 0,
    cacheTokens: 0
  };
  await sb.ctx.runLoadCycle();
  await sb.flushMicrotasks();

  assert.equal(sb.elements.get('kpi-cache-rate').innerText, '0%');
});

test('dashboard sync and recovery controls retain their locale and placeholders in all 21 languages', () => {
  const { CLI_UI_LANGUAGES } = require('../lib/meter-cli-ui');
  assert.equal(CLI_UI_LANGUAGES.length, 21);
  for (const { code } of CLI_UI_LANGUAGES) {
    const { messages } = getCliUiMessages(code);
    assert.match(messages.syncLive, /\{time\}/);
    assert.match(messages.sessionsErrorWithStale, /\{ago\}/);
    assert.match(messages.sessionsErrorWithStale, /\{detail\}/);
    assert.match(messages.kpiUsageError, /\{detail\}/);
    if (code !== 'en') assert.notEqual(messages.syncReconnecting, 'Reconnecting · Retry', code);
  }
  const fr = getCliUiMessages('fr').messages;
  assert.equal(fr.refresh, 'Actualiser');
  assert.equal(fr.modalBtnCancel, 'Annuler');
});
