'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const mc = require('../lib/meter-collector');
const { findBrowserExecutable, CdpClient, createHostFixtureHtml, waitForPageReady } = require('./host-settings-browser-fixture');

const createBilling = new Function(
  fs.readFileSync(path.join(__dirname, '../src/renderer/usage-billing-center.js'), 'utf8') + '; return createUsageBillingCenter'
)();

const HOUR = 3600000;
const DAY = 24 * HOUR;

function makeTempWorkspace(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const agDir = path.join(root, 'antigravity');
  const cliDir = path.join(root, 'antigravity-cli');
  fs.mkdirSync(path.join(agDir, 'brain'), { recursive: true });
  fs.mkdirSync(path.join(agDir, 'conversations'), { recursive: true });
  fs.mkdirSync(path.join(cliDir, 'brain'), { recursive: true });
  return { root, agDir, cliDir };
}

test('问题 A：rateFor(w) 四级真实消耗率回退链与离群范围保护精确生效', () => {
  const api = createBilling({});
  const now = new Date(2026, 11, 20, 10, 0).getTime();
  const winWeek = {
    pool: 'shared_gemini_main:week',
    key: 'shared_gemini_main',
    label: 'Gemini',
    kind: 'week',
    remaining: 80,
    start: now - 2 * DAY,
    end: now + 5 * DAY,
    valid: true
  };
  const winWeekIdle = { ...winWeek, remaining: 100 };
  const winFiveIdle = {
    pool: 'shared_gemini_main:five',
    key: 'shared_gemini_main',
    label: 'Gemini',
    kind: 'five',
    remaining: 100,
    start: now - 2 * HOUR,
    end: now + 3 * HOUR,
    valid: true
  };

  // Level 1: 当前窗口真实消耗率（20% / 10,000,000 tok = 2e-6 pp/tok）
  const r1 = api.resolveWindowRate({
    rows: [{ pool: 'shared_gemini_main', ts: now - HOUR, tokens: 10_000_000 }],
    now,
    active: { accountScopeKey: 'acct_jpchen', tierName: 'Google AI Pro' },
    price: { tierName: 'Google AI Pro' }
  }, winWeek);
  assert.equal(r1.level, 1);
  assert.ok(Math.abs(r1.rate - 20 / 10_000_000) < 1e-12);

  // Level 1 范围保护：本机仅 50 tokens 却下降 20%（推算满额 250 tok < 50,000 下限）应跳过 Level 1 降级到 Level 2
  const r1Guard = api.resolveWindowRate({
    rows: [{ pool: 'shared_gemini_main', ts: now - HOUR, tokens: 50 }],
    now,
    active: { accountScopeKey: 'acct_jpchen', tierName: 'Google AI Pro' },
    price: { tierName: 'Google AI Pro' },
    intervals: [{
      accountScopeKey: 'acct_jpchen',
      poolKey: 'shared_gemini_main',
      totalTokens: 5_000_000,
      isReliableContinuous: true,
      bucketDeltas: { weekly: { startRemainingPct: 90, endRemainingPct: 80, deltaPp: -10 } }
    }]
  }, winWeek);
  assert.equal(r1Guard.level, 2);
  assert.ok(Math.abs(r1Guard.rate - 10 / 5_000_000) < 1e-12);

  // Level 2: 当前闲置 100%，用本账号历史 intervals 同池同窗口 sum(|deltaPp|)/sum(totalTokens)，跳过 resetDetected 与不可靠区间
  const r2 = api.resolveWindowRate({
    rows: [],
    now,
    active: { accountScopeKey: 'acct_jpchen', tierName: 'Google AI Pro' },
    price: { tierName: 'Google AI Pro' },
    intervals: [
      {
        accountScopeKey: 'acct_jpchen',
        poolKey: 'shared_gemini_main',
        totalTokens: 4_000_000,
        isReliableContinuous: true,
        bucketDeltas: { weekly: { startRemainingPct: 100, endRemainingPct: 92, deltaPp: -8 } }
      },
      {
        accountScopeKey: 'acct_jpchen',
        poolKey: 'shared_gemini_main',
        totalTokens: 6_000_000,
        isReliableContinuous: true,
        bucketDeltas: { weekly: { startRemainingPct: 92, endRemainingPct: 80, deltaPp: -12 } }
      },
      {
        accountScopeKey: 'acct_jpchen',
        poolKey: 'shared_gemini_main',
        totalTokens: 9_000_000,
        isReliableContinuous: true,
        bucketDeltas: { weekly: { startRemainingPct: 10, endRemainingPct: 100, deltaPp: 90, resetDetected: true } }
      },
      {
        accountScopeKey: 'acct_jpchen',
        poolKey: 'shared_gemini_main',
        totalTokens: 8_000_000,
        isReliableContinuous: false,
        bucketDeltas: { weekly: { startRemainingPct: 80, endRemainingPct: 30, deltaPp: -50 } }
      }
    ]
  }, winWeekIdle);
  assert.equal(r2.level, 2);
  assert.ok(Math.abs(r2.rate - 20 / 10_000_000) < 1e-12);

  // Level 3: 当前账号闲置 100% 且无自身 intervals，借用跨账号同档位（Pro）观测速率，忽略异档位（Ultra）
  const r3 = api.resolveWindowRate({
    rows: [],
    now,
    active: { accountScopeKey: 'acct_jpchen', email: 'jpchen0319@gmail.com', tierName: 'Google AI Pro' },
    price: { tierName: 'Google AI Pro' },
    accounts: [
      { accountScopeKey: 'acct_jpchen', email: 'jpchen0319@gmail.com', tierName: 'Google AI Pro' },
      { accountScopeKey: 'acct_peer_pro', email: 'peer-pro@gmail.com', tierName: 'Google AI Pro' },
      { accountScopeKey: 'acct_peer_ultra', email: 'peer-ultra@gmail.com', tierName: 'Google AI Ultra (20x)', multiplier: 20 }
    ],
    intervals: [
      {
        accountScopeKey: 'acct_peer_ultra',
        poolKey: 'shared_gemini_main',
        totalTokens: 100_000_000,
        isReliableContinuous: true,
        bucketDeltas: { weekly: { startRemainingPct: 100, endRemainingPct: 90, deltaPp: -10 } }
      },
      {
        accountScopeKey: 'acct_peer_pro',
        poolKey: 'shared_gemini_main',
        totalTokens: 12_000_000,
        isReliableContinuous: true,
        bucketDeltas: { weekly: { startRemainingPct: 90, endRemainingPct: 75, deltaPp: -15 } }
      }
    ]
  }, winWeekIdle);
  assert.equal(r3.level, 3);
  assert.ok(Math.abs(r3.rate - 15 / 12_000_000) < 1e-12);

  // Level 4: 无任何观测样本时，按套餐档位容量基准倒推（Pro 5H 15M / 7D 75M；Ultra 20x 放大；Free 5H 3M / 7D 15M）
  const r4Pro5 = api.resolveWindowRate({
    rows: [], now, active: { accountScopeKey: 'acct_jpchen', tierName: 'Google AI Pro' }, price: { tierName: 'Google AI Pro' }
  }, winFiveIdle);
  const r4Pro7 = api.resolveWindowRate({
    rows: [], now, active: { accountScopeKey: 'acct_jpchen', tierName: 'Google AI Pro' }, price: { tierName: 'Google AI Pro' }
  }, winWeekIdle);
  const r4Ultra5 = api.resolveWindowRate({
    rows: [], now, active: { accountScopeKey: 'acct_ultra', tierName: 'Google AI Ultra (20x)', multiplier: 20 }, price: { tierName: 'Google AI Ultra (20x)', multiplier: 20 }
  }, winFiveIdle);
  const r4Free7 = api.resolveWindowRate({
    rows: [], now, active: { accountScopeKey: 'acct_free', tierName: 'Free' }, price: { tierName: 'Free' }
  }, winWeekIdle);

  assert.equal(r4Pro5.level, 4);
  assert.ok(Math.abs(r4Pro5.rate - 100 / 15_000_000) < 1e-12);
  assert.equal(r4Pro7.level, 4);
  assert.ok(Math.abs(r4Pro7.rate - 100 / 75_000_000) < 1e-12);
  assert.equal(r4Ultra5.level, 4);
  assert.ok(Math.abs(r4Ultra5.rate - 100 / 300_000_000) < 1e-12);
  assert.equal(r4Free7.level, 4);
  assert.ok(Math.abs(r4Free7.rate - 100 / 15_000_000) < 1e-12);
});

test('问题 A+B+C：采集器完整补齐历史日聚合、多源标题字典 usageBilling.titles 与四类工具活动归集', async () => {
  const { root, agDir, cliDir } = makeTempWorkspace('agcv-v1063-truth-');
  try {
    mc.clearIncrementalReadCachesForTest();
    const today = new Date();
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const d0 = fmt(today);
    const dOld1 = fmt(new Date(today.getTime() - 14 * DAY));
    const dOld2 = fmt(new Date(today.getTime() - 21 * DAY));

    const cidTraj = '11111111-1111-4111-8111-111111111111';
    const cidDb = '22222222-2222-4222-8222-222222222222';
    const cidCall = '33333333-3333-4333-8333-333333333333';
    const cidBrainOnly = '44444444-4444-4444-8444-444444444444';
    const cidTools = '55555555-5555-4555-8555-555555555555';

    // 1) 在 conversation_summaries.db 写入短标题（如 "mac"），验证短命名被完整保留
    const db = new DatabaseSync(path.join(agDir, 'conversation_summaries.db'));
    db.exec(`CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY, title TEXT, preview TEXT,
      workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER
    )`);
    db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      cidDb, 'mac', '接替 Mac 真机验收任务', '', '', 8, 'DONE', 0
    );
    db.close();

    // 2) 在独立 CLI profile brain 目录下放置仅含 <USER_REQUEST> 的 transcript（测试按需缓存读取 + 48 字清洗截取）
    const extraBrainRoot = path.join(root, 'extra-brain');
    const brainOnlyLogDir = path.join(extraBrainRoot, cidBrainOnly, '.system_generated', 'logs');
    fs.mkdirSync(brainOnlyLogDir, { recursive: true });
    const longPrompt = '这是一条用于验证多源会话标题解析器从本地脑区日志提取首条用户请求并精准截断至四十八个字符上限的真实长提示词测试句子';
    fs.writeFileSync(
      path.join(brainOnlyLogDir, 'transcript.jsonl'),
      JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        source: 'USER',
        created_at: new Date(today.getTime() - 2 * HOUR).toISOString(),
        content: `<USER_REQUEST>\n@[plugin:agy-fast] ${longPrompt}\n第二行不应该出现在标题里\n</USER_REQUEST>`
      }) + '\n',
      'utf8'
    );

    // 3) 在主 brain 目录写入带工具、终端命令、浏览器、MCP 与技能加载的真实 transcript（对应持久化账本里无 toolNames 的场景）
    const toolLogDir = path.join(agDir, 'brain', cidTools, '.system_generated', 'logs');
    fs.mkdirSync(toolLogDir, { recursive: true });
    const toolTsIso = new Date(today.getTime() - HOUR).toISOString();
    const toolLines = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        source: 'USER',
        created_at: toolTsIso,
        content: '帮我跑一下单元测试并检查浏览器截图，请先读 baseline-ui/SKILL.md'
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        created_at: toolTsIso,
        tool_calls: [
          { name: 'read_file', args: { Path: 'D:/repo/src/index.js' } },
          { name: 'edit_file', args: { Path: 'D:/repo/src/index.js' } },
          { name: 'run_command', args: { CommandLine: 'node --test tests/demo.test.js' } },
          { name: 'navigate_page', args: { url: 'http://127.0.0.1:3000' } },
          { name: 'mcp_linear_list_issues', args: {} }
        ]
      }
    ];
    fs.writeFileSync(path.join(toolLogDir, 'transcript.jsonl'), toolLines.map(x => JSON.stringify(x)).join('\n') + '\n', 'utf8');

    const scopeJp = 'acct_eebc57e5ba44aed8';
    const scopeEc = 'acct_826bbe871d37cf1c';

    // 4) 写入持久化账本 pricing_ledger_v1.json（注意：故意不含 toolNames，且包含一条无 timestamp 仅含 date 的历史 jpchen 记录）
    const ledger = {
      version: '1.0.0',
      updatedAt: toolTsIso,
      calls: {
        'call-traj': {
          callId: 'call-traj',
          cascadeId: cidTraj,
          source: 'desktop',
          accountScopeKey: scopeJp,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 120000,
          cacheTokens: 800000,
          outputTokens: 30000,
          totalTokens: 950000,
          date: dOld1,
          timestamp: today.getTime() - 14 * DAY,
          isPriced: true,
          costUSD: 0.42
        },
        'call-db-no-ts': {
          callId: 'call-db-no-ts',
          cascadeId: cidDb,
          source: 'desktop',
          accountScopeKey: scopeJp,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 200000,
          cacheTokens: 600000,
          outputTokens: 50000,
          totalTokens: 850000,
          date: dOld1,
          isPriced: true,
          costUSD: 0.35
        },
        'call-session-title': {
          callId: 'call-session-title',
          cascadeId: cidCall,
          sessionTitle: '来自请求记录的会话标题',
          source: 'cli',
          accountScopeKey: scopeJp,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 100000,
          cacheTokens: 400000,
          outputTokens: 20000,
          totalTokens: 520000,
          date: dOld1,
          timestamp: today.getTime() - 14 * DAY + 300000,
          isPriced: true,
          costUSD: 0.21
        },
        'call-brain-only': {
          callId: 'call-brain-only',
          cascadeId: cidBrainOnly,
          source: 'desktop',
          accountScopeKey: scopeJp,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 150000,
          cacheTokens: 350000,
          outputTokens: 25000,
          totalTokens: 525000,
          date: d0,
          timestamp: today.getTime() - 2 * HOUR,
          isPriced: true,
          costUSD: 0.22
        },
        'call-tools-1': {
          callId: 'call-tools-1',
          cascadeId: cidTools,
          source: 'desktop',
          accountScopeKey: scopeEc,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 300000,
          cacheTokens: 700000,
          outputTokens: 60000,
          totalTokens: 1060000,
          date: d0,
          timestamp: today.getTime() - HOUR,
          isPriced: true,
          costUSD: 0.51
        },
        'call-tools-2': {
          callId: 'call-tools-2',
          cascadeId: cidTools,
          source: 'desktop',
          accountScopeKey: scopeEc,
          model: 'gemini-3-pro',
          modelLabel: 'Gemini Pro',
          inputTokens: 250000,
          cacheTokens: 550000,
          outputTokens: 40000,
          totalTokens: 840000,
          date: d0,
          timestamp: today.getTime() - HOUR + 60000,
          isPriced: true,
          costUSD: 0.39
        }
      }
    };
    fs.writeFileSync(path.join(agDir, 'pricing_ledger_v1.json'), JSON.stringify(ledger, null, 2), 'utf8');

    const hist = await mc.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      includeWsl: false,
      readOnly: true,
      force: true,
      disableSqlite: true,
      brainDirs: [extraBrainRoot],
      trajectorySummaries: {
        [cidTraj]: { summary: '来自 TrajectorySummaries 的真实标题' }
      },
      // 模拟持久化账本里更早某天只有日汇总、不在 finalCallsEntries 的历史日数据
      dailyByAccountFallback: {
        [scopeJp]: {
          [dOld2]: { total: 4_500_000, input: 1_000_000, cacheWrite: 0, cache: 3_200_000, output: 300_000, costUSD: 1.85 }
        }
      }
    });

    const ub = hist.usageBilling;
    assert.ok(ub && Array.isArray(ub.calls) && ub.titles && typeof ub.titles === 'object');

    // 验证问题 A 根因 2：无 timestamp 记录（dOld1）和仅日汇总记录（dOld2）100% 进入 usageBilling.calls
    const jpRows = createBilling({}).ledger({ usageBilling: ub }, { accountScopeKey: scopeJp });
    const jpTokensByDay = new Map();
    for (const r of jpRows) {
      const dk = fmt(new Date(r.ts));
      jpTokensByDay.set(dk, (jpTokensByDay.get(dk) || 0) + r.tokens);
    }
    assert.equal(jpTokensByDay.get(dOld1), 950000 + 850000 + 520000, '缺少 timestamp 的账本记录也必须按 date 正午进入 usageBilling.calls');
    assert.equal(jpTokensByDay.get(dOld2), 4_500_000, '只有日汇总的历史天必须合成补齐进入 usageBilling.calls');

    // 验证问题 B：全部 5 种多源标题 100% 命中 usageBilling.titles，且前端 ledger() 在无 sessionArchives 时依然正确带出标题
    assert.equal(ub.titles[cidTraj], '来自 TrajectorySummaries 的真实标题');
    assert.equal(ub.titles[cidDb], 'mac');
    assert.equal(ub.titles[cidCall], '来自请求记录的会话标题');
    assert.ok(ub.titles[cidBrainOnly] && ub.titles[cidBrainOnly].startsWith('这是一条用于验证多源会话标题解析器'));
    assert.ok(Array.from(ub.titles[cidBrainOnly]).length <= 48, 'transcript 首行标题必须截取 <= 48 字');
    assert.ok(!ub.titles[cidBrainOnly].includes('第二行'));
    assert.ok(ub.titles[cidTools] && ub.titles[cidTools].includes('帮我跑一下单元测试'));

    const rowById = new Map(jpRows.map(r => [r.id, r]));
    assert.equal(rowById.get(cidTraj)?.title, '来自 TrajectorySummaries 的真实标题');
    assert.equal(rowById.get(cidDb)?.title, 'mac');
    assert.equal(rowById.get(cidCall)?.title, '来自请求记录的会话标题');
    assert.equal(rowById.get(cidBrainOnly)?.title, ub.titles[cidBrainOnly]);

    // 验证问题 C：sessionMetaHints 里的四类工具精确归集到 scopeEc（file=2, terminal=1不重复计数, browser=1, mcp+skill=2）
    const ecRows = createBilling({}).ledger({ usageBilling: ub }, { accountScopeKey: scopeEc });
    const ecToolSum = [0, 0, 0, 0];
    for (const r of ecRows) {
      if (Array.isArray(r.tools)) for (let i = 0; i < 4; i++) ecToolSum[i] += r.tools[i];
    }
    assert.deepEqual(ecToolSum, [2, 1, 1, 2], '四类工具活动必须严格守恒（文件2/终端1/浏览器1/MCP+技能2）');

    // 账号严格隔离：acct_jpchen 不得沾染 acct_echenge 的工具计数
    const jpToolSum = [0, 0, 0, 0];
    for (const r of jpRows) {
      if (Array.isArray(r.tools)) for (let i = 0; i < 4; i++) jpToolSum[i] += r.tools[i];
    }
    assert.deepEqual(jpToolSum, [0, 0, 0, 0], '工具活动归集必须严格按会话/账号隔离');
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('端到端真浏览器验收：闲置 100% 账号历史曲线阶梯下降、聊天排行零未命名、工具活动非零折线', { timeout: 60000 }, async t => {
  const browserProbe = findBrowserExecutable();
  if (!browserProbe.path) {
    t.skip('未检测到本机 Chrome/Edge，跳过真浏览器验证');
    return;
  }

  const corePath = path.join(__dirname, '..', 'lib', 'meter-core.js');
  const rendererPath = path.join(__dirname, '..', 'lib', 'meter-renderer.js');
  const htmlContent = createHostFixtureHtml()
    .replace("themeMode: 'auto'", "profileHomeEnabled:true,themeMode: 'auto'")
    .replace('</style>', '.settings-modal-container { width:1160px;height:calc(100vh - 92px) } </style>');

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(corePath));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererPath));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcv-v1063-e2e-'));
  const chromeProc = spawn(browserProbe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,960',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 8000);
      const onData = chunk => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(tm); resolve(m[1]); }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });
    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 960, deviceScaleFactor: 1, mobile: false });
    await waitForPageReady(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page'))`);

    await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      const now = Date.now();
      const HOUR = 3600000, DAY = 24 * HOUR;
      const jpSnap = {
        fetchedAtMs: now - 30 * 60000,
        syncState: 'fresh',
        pools: [
          {
            poolKey: 'shared_gemini_main',
            remainingFraction: 1,
            buckets: [
              { windowKey: '5h', remainingFraction: 1, resetAtMs: now + 4 * HOUR },
              { windowKey: 'weekly', remainingFraction: 1, resetAtMs: now + 3 * DAY }
            ]
          }
        ]
      };
      const jpScope = 'acct_1122334455667788';
      const labels = [
        jpScope,
        'sess-a1', 'sess-a2', 'sess-a3', 'sess-a4',
        'Gemini Pro', 'High', 'shared_gemini_main', 'chat'
      ];
      const titles = {
        'sess-a1': '修复 AntigravityContextViewer 历史套餐用量曲线',
        'sess-a2': '经典顶栏还原与热力图五档色阶修复',
        'sess-a3': '输入框流光集成与原生设置页开发',
        'sess-a4': '实现分支到新聊天与 PR 审查工作流'
      };
      const calls = [];
      // 过去第 2 周和第 3 周有大量消耗，最近 3 天闲置在 100%
      for (const daysAgo of [24, 23, 22, 17, 16, 15, 10, 9, 8]) {
        for (let k = 0; k < 6; k++) {
          const ts = now - daysAgo * DAY - k * 2 * HOUR;
          const sidIdx = 1 + (daysAgo + k) % 4;
          calls.push([ts, 0, sidIdx, 5, 6, 7, 1, 2_200_000, 600_000, 200_000, 1.45, 0, 5, [4, 2, 1, 1], 112.5, 8]);
        }
      }
      // 最近 7 天里加上一天真实工具活跃点（不在当前周也可，放在 4 天前同样归入上周；这里放在 5 天前确保 7 天工具图非零）
      for (let k = 0; k < 4; k++) {
        calls.push([now - 5 * DAY + k * HOUR, 0, 1 + k, 5, 6, 7, 1, 1_500_000, 400_000, 120_000, 0.95, 0, 5, [6, 3, 1, 2], 125, 8]);
      }
      const weekEnd = now + 3 * DAY;
      const weekStart = weekEnd - 7 * DAY;
      const jpQuotaLedger = {
        ok: true,
        accountScopeKey: jpScope,
        windowKey: 'weekly',
        pools: ['shared_gemini_main'],
        byPool: { shared_gemini_main: { dailyMap: {}, recentSnapshots: [] } },
        rawTimelineByWindow: {
          weekly: {
            shared_gemini_main: {
              firstObservedAtMs: weekStart - 21 * DAY,
              lastObservedAtMs: jpSnap.fetchedAtMs,
              snapshots: [
                { ts: weekStart - 21 * DAY, pct: 95, resetAtMs: weekStart - 14 * DAY },
                { ts: weekStart - 19 * DAY, pct: 72, resetAtMs: weekStart - 14 * DAY },
                { ts: weekStart - 16 * DAY, pct: 48, resetAtMs: weekStart - 14 * DAY },
                { ts: weekStart - 14 * DAY + 60000, pct: 100, resetAtMs: weekStart - 7 * DAY },
                { ts: weekStart - 12 * DAY, pct: 68, resetAtMs: weekStart - 7 * DAY },
                { ts: weekStart - 9 * DAY, pct: 42, resetAtMs: weekStart - 7 * DAY },
                { ts: weekStart - 7 * DAY + 60000, pct: 100, resetAtMs: weekStart },
                { ts: weekStart - 4 * DAY, pct: 64, resetAtMs: weekStart },
                { ts: weekStart - 1 * DAY, pct: 55, resetAtMs: weekStart },
                { ts: weekStart + 60000, pct: 100, resetAtMs: weekEnd },
                { ts: jpSnap.fetchedAtMs, pct: 100, resetAtMs: weekEnd }
              ],
              verifiedResets: [
                { resetAtMs: weekStart - 14 * DAY, prevPct: 48, nextPct: 100, nextResetAtMs: weekStart - 7 * DAY },
                { resetAtMs: weekStart - 7 * DAY, prevPct: 42, nextPct: 100, nextResetAtMs: weekStart },
                { resetAtMs: weekStart, prevPct: 55, nextPct: 100, nextResetAtMs: weekEnd }
              ]
            }
          },
          '5h': {}
        }
      };
      const payload = {
        usageBilling: { labels, calls, titles },
        summary: { grandTotalTokens: 200_000_000 },
        accountScopeKey: jpScope,
        quotaLedger: jpQuotaLedger,
        planStatus: { status: 'identified', tierName: 'Google AI Pro', tierKey: 'pro', officialPriceMonthly: 19.99, email: 'jpchen0319@gmail.com' },
        // 故意留空 sessionArchives，验证 raw.titles 独立生效
        crossSessionInsights: { sessionArchives: [] }
      };
      const overviewResp = {
        ok: true,
        activeAccountEmail: 'jpchen0319@gmail.com',
        accounts: [
          { email: 'jpchen0319@gmail.com', isActive: true, accountScopeKey: jpScope, tierName: 'Google AI Pro', quotaSnapshot: jpSnap, lastQuotaUpdatedAtMs: jpSnap.fetchedAtMs }
        ],
        quotaIntervals: []
      };
      contextMeterAPI.getAccountsOverview = async () => overviewResp;
      contextMeterAPI.getQuotaLedger = async () => jpQuotaLedger;
      contextMeterAPI.accountsAction = async () => ({ ok: true, overview: overviewResp });
      contextMeterAPI.getTokenHistory = async () => ({ ok: true, data: payload });
      contextMeterAPI.getQuota = async () => ({ ok: true, data: { snapshot: jpSnap } });
      api.setTokenHistoryForTest(payload);
      api.setPlanStatusForTest(payload.planStatus);
      api.setQuotaSnapshotForTest({ snapshot: jpSnap, accountScopeKey: jpScope });
      document.getElementById('ag-cm-host-settings-usage-billing-nav').click();
      window.pg = document.getElementById('ag-cm-host-usage-billing-page');
      window.q = sel => pg.shadowRoot.querySelector(sel);
      window.qa = sel => Array.from(pg.shadowRoot.querySelectorAll(sel));
    })()`);

    await waitForPageReady(cdp, 'pg && pg.clientWidth && q(".bh-canvas")');
    await waitForPageReady(cdp, 'q("[data-dd-toggle=account] .dd-text")?.textContent?.includes("jpchen0319")');
    await cdp.evaluate(`q('[data-action="period:week"]').click()`);
    await new Promise(r => setTimeout(r, 200));

    // 1) 验证闲置 100% 账号在「每周（30 天）」柱图中真实呈现历史消耗下降，而非 64 根全是 100% 死直线
    const bhStats = await cdp.evaluate(`(() => {
      const c = q('.bh-canvas');
      const pcts = c.pg.bars.map(b => b.pct).filter(p => p != null);
      const below100 = pcts.filter(p => p < 99.5);
      const minPct = Math.min(...pcts);
      const maxPct = Math.max(...pcts);
      return { total: pcts.length, below100Count: below100.length, minPct, maxPct, resets: c.pg.resets.length };
    })()`);
    assert.ok(bhStats.below100Count >= 10, '闲置 100% 账号过去 30 天内真正用过的周期必须真实呈现低于 100% 的阶梯下降: ' + JSON.stringify(bhStats));
    assert.ok(bhStats.minPct < 75, '历史消耗周期最低剩余百分比必须显著下降: ' + JSON.stringify(bhStats));
    assert.equal(bhStats.maxPct, 100, '重置回满与当前闲置周期必须呈现 100%');
    assert.ok(bhStats.resets >= 3, '过去 30 天周视图应包含多条周重置虚线');

    // 2) 切到分析页：验证聊天排行零「未命名会话」+ 工具活动总数严格非零
    await cdp.evaluate(`q('[data-action="tab:analytics"]').click()`);
    await new Promise(r => setTimeout(r, 200));
    const analyticsAudit = await cdp.evaluate(`(() => {
      const chatNames = qa('.chat-row .chat-name span').map(el => el.textContent.trim());
      const toolTotalText = q('[data-lc="tools"] .lc-total').textContent.trim();
      const toolTotalNum = Number(toolTotalText.replace(/[^0-9.]/g, ''));
      const toolChips = Array.from(q('[data-lc="tools"]').querySelectorAll('.chip')).map(el => el.textContent.trim());
      return { chatNames, toolTotalText, toolTotalNum, toolChips };
    })()`);
    assert.equal(analyticsAudit.chatNames.length, 4);
    assert.ok(analyticsAudit.chatNames.every(n => n && !/未命名|Untitled/i.test(n)), '聊天排行所有有标题会话都必须显示真实名称: ' + JSON.stringify(analyticsAudit.chatNames));
    assert.ok(analyticsAudit.toolTotalNum > 0, '工具活动总数必须严格非零: ' + JSON.stringify(analyticsAudit));
    assert.equal(analyticsAudit.toolChips.length, 4, '工具活动四类图例胶囊必须全部渲染');
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill();
    server.close();
    await new Promise(r => setTimeout(r, 200));
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
});
