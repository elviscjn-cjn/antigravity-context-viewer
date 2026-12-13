'use strict';
/**
 * 任务 11 单元测试：验证长会话按偏移量增量读取与解析
 * 覆盖：
 * 1. parseTranscriptForSessionTimeline 首次全量 -> 无变化 0 字节命中 -> 追加行仅按字节偏移增量读取 -> 截断回退全量
 * 2. collect() 首次 verbosity:3 -> 二次无变化仅 verbosity:0 探针 -> 新增步数仅按 stepOffset 增量拉取且统计与全量一致 -> 新增 checkpoint 安全回退全量
 * 3. collectSessionTimelineCoreAsync 输入未变命中签名缓存
 * 4. renderTurnFooterStats 幂等签名门控接线（不再对静止会话每 2 秒无限 force:true 重拉）
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');

const {
  collect,
  mergeAnalyzedStepDelta,
  parseTranscriptForSessionTimeline,
  collectSessionTimelineCoreAsync,
  clearIncrementalReadCachesForTest,
  getIncrementalReadStatsForTest
} = collector;

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('parseTranscriptForSessionTimeline: 按字节偏移增量读取，未变时 0 字节命中，追加时仅读新增字节，截断时安全回退全量', () => {
  clearIncrementalReadCachesForTest();
  const dir = makeTempDir('ag-inc-tr-');
  const cid = '11111111-2222-3333-4444-555555555555';
  const trPath = path.join(dir, 'transcript.jsonl');
  try {
    const line1 = JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      source: 'USER_EXPLICIT',
      created_at: '2026-12-01T10:00:00Z',
      content: '你好，帮我查一下长会话性能问题'
    });
    const line2 = JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-01T10:00:05Z',
      model: 'gemini-4-neon',
      input_tokens: 1200,
      cache_read_tokens: 900,
      output_tokens: 300,
      content: '第一轮分析完成'
    });
    const initialContent = `${line1}\n${line2}\n`;
    fs.writeFileSync(trPath, initialContent, 'utf8');

    // 第 1 次读取：全量读取
    const res1 = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    const st1 = getIncrementalReadStatsForTest();
    assert.equal(st1.transcriptFullReads, 1);
    assert.equal(st1.transcriptIncrementalReads, 0);
    assert.equal(st1.transcriptCacheHits, 0);
    assert.equal(st1.transcriptLastBytesRead, Buffer.byteLength(initialContent, 'utf8'));
    assert.equal(res1.turns.length, 1);
    assert.equal(res1.calls.length, 1);
    assert.equal(res1.calls[0].outputTokens, 300);

    // 第 2 次读取（文件未变化）：0 字节读取直接命中缓存
    const res2 = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    const st2 = getIncrementalReadStatsForTest();
    assert.equal(st2.transcriptCacheHits, 1);
    assert.equal(st2.transcriptLastBytesRead, 0);
    assert.equal(res2.turns.length, 1);
    assert.equal(res2.calls.length, 1);

    // 第 3 次读取（仅尾部追加 2 行新事件）：只从上次字节偏移读取新增字节并只解析新增行
    const line3 = JSON.stringify({
      step_index: 2,
      type: 'USER_INPUT',
      source: 'USER_EXPLICIT',
      created_at: '2026-12-01T10:01:00Z',
      content: '第二轮追问'
    });
    const line4 = JSON.stringify({
      step_index: 3,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-01T10:01:08Z',
      model: 'gemini-4-neon',
      input_tokens: 1800,
      cache_read_tokens: 1500,
      output_tokens: 450,
      content: '第二轮回复完成'
    });
    const appendChunk = `${line3}\n${line4}\n`;
    fs.appendFileSync(trPath, appendChunk, 'utf8');

    const res3 = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    const st3 = getIncrementalReadStatsForTest();
    assert.equal(st3.transcriptFullReads, 1, '尾部追加不应触发全量重读');
    assert.equal(st3.transcriptIncrementalReads, 1);
    assert.equal(st3.transcriptLastBytesRead, Buffer.byteLength(appendChunk, 'utf8'), '本次只应读取新增字节数');
    assert.equal(res3.turns.length, 2);
    assert.equal(res3.calls.length, 2);
    assert.equal(res3.calls[1].outputTokens, 450);

    // 第 4 次读取（文件被截断重写为更小内容）：自动安全回退全量读取
    const rewritten = `${line1}\n`;
    fs.writeFileSync(trPath, rewritten, 'utf8');
    const res4 = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    const st4 = getIncrementalReadStatsForTest();
    assert.equal(st4.transcriptFullReads, 2, '文件截断后应回退全量重读');
    assert.equal(res4.turns.length, 1);
    assert.equal(res4.calls.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('collect(): 无变化时仅走 verbosity:0 探针不拉全量；尾部新增步骤时按 stepOffset 增量拉取且统计与全量精确一致', async () => {
  clearIncrementalReadCachesForTest();
  const origin = 'https://127.0.0.1:49999';
  const cid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const rpcLog = [];

  const allSteps = [
    { status: 'DONE', userInput: { userResponse: '第一个问题：请分析内存曲线' } },
    { status: 'DONE', plannerResponse: { response: '收到，开始采样分析。', thinking: '先检查主进程 RSS 分布' } },
    { status: 'DONE', runCommand: { commandLine: 'node bench.js', output: 'rss=210MB' } }
  ];
  const allGm = [
    {
      stepIndices: [1],
      chatModel: {
        model: 'MODEL_GEMINI_4_NEON',
        modelDisplayName: 'Gemini 4 Neon',
        usage: { inputTokens: 1000, cacheReadTokens: 800, outputTokens: 200 }
      }
    }
  ];
  let cascadeStatus = 'CASCADE_RUN_STATUS_IDLE';

  const makeSessionFetch = () => async (url, init) => {
    const method = String(url).split('/').pop();
    const body = init?.body ? JSON.parse(init.body) : {};
    rpcLog.push({ method, body });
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
            status: cascadeStatus,
            stepCount: allSteps.length,
            lastModifiedTime: `t-${allSteps.length}-${allGm.length}`
          }
        }
      });
    }
    if (method === 'GetCascadeTrajectory') {
      if (body.trajectoryVerbosity === 0) {
        return okJson({
          status: cascadeStatus,
          numTotalSteps: allSteps.length,
          numTotalGeneratorMetadata: allGm.length,
          trajectory: { metadata: {} }
        });
      }
      return okJson({
        status: cascadeStatus,
        numTotalSteps: allSteps.length,
        numTotalGeneratorMetadata: allGm.length,
        trajectory: { steps: allSteps.slice(), metadata: {} }
      });
    }
    if (method === 'GetCascadeTrajectorySteps') {
      const off = Number(body.stepOffset || 0);
      return okJson({ steps: allSteps.slice(off) });
    }
    if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
      const off = Number(body.generatorMetadataOffset || 0);
      return okJson({ generatorMetadata: allGm.slice(off) });
    }
    return okJson({});
  };

  // 第 1 次冷扫描：走全量 verbosity:3
  const r1 = await collect(origin, cid, { csrfToken: 'test-csrf', sessionFetch: makeSessionFetch() });
  assert.equal(r1.session.steps, 3);
  assert.equal(getIncrementalReadStatsForTest().collectFullRuns, 1);

  // 模拟 12 秒 TTL 过期，但不改变会话任何数据：应只发 verbosity:0 探针，零 verbosity:3 全量拉取
  rpcLog.length = 0;
  const origNow = Date.now;
  Date.now = () => origNow() + 30000;
  try {
    const r2 = await collect(origin, cid, { csrfToken: 'test-csrf', sessionFetch: makeSessionFetch() });
    assert.equal(r2.session.steps, 3);
    assert.equal(getIncrementalReadStatsForTest().collectProbeHits, 1);
    assert.equal(getIncrementalReadStatsForTest().collectFullRuns, 1, '静止会话不应再次全量拉取');
    assert.ok(rpcLog.some(x => x.method === 'GetAllCascadeTrajectories'), '二次轮询应走轻量 GetAllCascadeTrajectories 探针');
    assert.ok(!rpcLog.some(x => x.method === 'GetCascadeTrajectory'), '绝不能再次调用会返回数十 MB 的 GetCascadeTrajectory');
  } finally {
    Date.now = origNow;
  }

  // 会话尾部新增 2 步：应先发 verbosity:0 探针，再仅以 stepOffset=3 增量拉取新增 2 步
  rpcLog.length = 0;
  allSteps.push(
    { status: 'DONE', userInput: { userResponse: '第二轮追问：增量读取如何验证？' } },
    { status: 'DONE', plannerResponse: { response: '增量结果与全量 analyzeSteps 逐项比对一致。', thinking: '比对 groups 与 total' } }
  );
  allGm.push({
    stepIndices: [4],
    chatModel: {
      model: 'MODEL_GEMINI_4_NEON',
      modelDisplayName: 'Gemini 4 Neon',
      usage: { inputTokens: 1500, cacheReadTokens: 1200, outputTokens: 260 }
    }
  });
  Date.now = () => origNow() + 60000;
  try {
    const r3 = await collect(origin, cid, { csrfToken: 'test-csrf', sessionFetch: makeSessionFetch() });
    assert.equal(r3.session.steps, 5);
    assert.equal(r3.session.userMessages, 2);
    assert.equal(r3.session.assistantMessages, 2);
    assert.equal(getIncrementalReadStatsForTest().collectFullRuns, 1, '尾部普通追加不应触发全量拉取');
    assert.equal(getIncrementalReadStatsForTest().collectIncrementalRuns, 1);
    const stepReq = rpcLog.find(x => x.method === 'GetCascadeTrajectorySteps');
    assert.ok(stepReq, '应调用 GetCascadeTrajectorySteps 增量拉取');
    assert.equal(stepReq.body.stepOffset, 3, 'stepOffset 必须从上次已读步数 3 开始');
    assert.ok(!rpcLog.some(x => x.method === 'GetCascadeTrajectory' && x.body.trajectoryVerbosity === 3), '不应发 verbosity:3 全量拉取');

    // 验证增量合并的文本分组统计与一次性全量 analyzeSteps(allSteps) 完全相等
    const fullExpected = core.analyzeSteps(allSteps);
    assert.equal(r3.session.groups.user.chars, fullExpected.groups.user.chars);
    assert.equal(r3.session.groups.assistant.chars, fullExpected.groups.assistant.chars);
    assert.equal(r3.session.groups.thinking.chars, fullExpected.groups.thinking.chars);
    assert.equal(r3.session.groups.tools.chars, fullExpected.groups.tools.chars);
  } finally {
    Date.now = origNow;
  }

  // 新增 checkpoint 压缩节点时：必须安全回退全量扫描以精确重算压缩后上下文
  rpcLog.length = 0;
  allSteps.push({
    status: 'DONE',
    checkpoint: { summary: '上下文已压缩摘要内容', status: 'DONE' }
  });
  Date.now = () => origNow() + 90000;
  try {
    const r4 = await collect(origin, cid, { csrfToken: 'test-csrf', sessionFetch: makeSessionFetch() });
    assert.equal(r4.session.steps, 6);
    assert.equal(getIncrementalReadStatsForTest().collectFullRuns, 2, '遇到新 checkpoint 必须安全回退全量重算');
    assert.equal(r4.session.checkpointCount, 1);
  } finally {
    Date.now = origNow;
  }
});

test('collectSessionTimelineCoreAsync: 磁盘文件与 liveCalls 未变时命中结果缓存', async () => {
  clearIncrementalReadCachesForTest();
  const root = makeTempDir('ag-inc-tl-');
  const cid = '22222222-3333-4444-5555-666666666666';
  const trDir = path.join(root, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(trDir, { recursive: true });
  const trPath = path.join(trDir, 'transcript.jsonl');
  try {
    fs.writeFileSync(trPath, [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', source: 'USER_EXPLICIT', created_at: '2026-12-01T11:00:00Z', content: '测试缓存命中' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-01T11:00:04Z', model: 'gemini-4-neon', input_tokens: 500, cache_read_tokens: 400, output_tokens: 100, content: '已收到' })
    ].join('\n') + '\n', 'utf8');

    const tl1 = await collectSessionTimelineCoreAsync(cid, { agDir: root, agCliDir: path.join(root, '_cli'), skipWsl: true });
    assert.equal(tl1.turns.length, 1);
    assert.equal(getIncrementalReadStatsForTest().timelineCacheHits, 0);

    // 二次调用输入签名完全相同：直接命中缓存，不重跑完整时间线组装
    const tl2 = await collectSessionTimelineCoreAsync(cid, { agDir: root, agCliDir: path.join(root, '_cli'), skipWsl: true });
    assert.equal(tl2.turns.length, 1);
    assert.equal(getIncrementalReadStatsForTest().timelineCacheHits, 1);
    assert.ok(tl1 === tl2, '命中签名缓存时应直接复用对象');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('collectTokenHistoryAsync: 超过 15s TTL 但磁盘账本与会话目录无变化时命中快速磁盘指纹缓存，跳过全盘重扫', async () => {
  clearIncrementalReadCachesForTest();
  const root = makeTempDir('ag-inc-hist-');
  const cliRoot = path.join(root, '_cli');
  const cid = '33333333-4444-5555-6666-777777777777';
  const trDir = path.join(root, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(trDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'conversations'), { recursive: true });
  fs.mkdirSync(cliRoot, { recursive: true });
  fs.writeFileSync(path.join(trDir, 'transcript.jsonl'), JSON.stringify({
    step_index: 0,
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: '2026-12-01T12:00:00Z',
    model: 'gemini-4-neon',
    input_tokens: 600,
    cache_read_tokens: 400,
    output_tokens: 120
  }) + '\n', 'utf8');
  const origNow = Date.now;
  try {
    const h1 = await collector.collectTokenHistoryAsync({ agDir: root, agCliDir: cliRoot, skipWsl: true, disableWorker: true, allowHostOriginFallback: false, allowDaemonFallback: false });
    assert.ok(h1 && h1.summary);
    assert.equal(getIncrementalReadStatsForTest().tokenHistoryDiskSigHits, 0);

    // 模拟 60 秒后后台例行同步且磁盘无任何修改
    Date.now = () => origNow() + 65000;
    const h2 = await collector.collectTokenHistoryAsync({ agDir: root, agCliDir: cliRoot, skipWsl: true, disableWorker: true, allowHostOriginFallback: false, allowDaemonFallback: false });
    assert.equal(getIncrementalReadStatsForTest().tokenHistoryDiskSigHits, 1);
    assert.ok(h1 === h2, '磁盘指纹未变时应直接复用缓存历史结果');
  } finally {
    Date.now = origNow;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function runTurnFooterPollingWithFakeClock(rendererSource) {
  let nowMs = 1_770_000_000_000;
  let timerIdSeq = 0;
  const timers = new Map();
  const docElements = new Map();
  const rootElements = new Map();
  const store = new Map([['ag_show_turn_footer_stats', 'true']]);

  const makeEl = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [],
      hidden: false,
      textContent: '',
      title: '',
      tabIndex: 0,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) {
          const arr = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!arr.includes(c)) arr.push(c);
          attrs.set('class', arr.join(' '));
        },
        remove(c) {
          const arr = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c);
          attrs.set('class', arr.join(' '));
        },
        toggle(c, on) {
          const flag = on === undefined ? !this.contains(c) : Boolean(on);
          if (flag) this.add(c); else this.remove(c);
        },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      addEventListener() {},
      removeEventListener() {},
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), el);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      remove() {
        if (this.parentElement && Array.isArray(this.parentElement.children)) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
      },
      appendChild(child) {
        if (child) { child.parentElement = el; el.children.push(child); }
        return child;
      },
      prepend(child) {
        if (child) { child.parentElement = el; el.children.unshift(child); }
        return child;
      },
      replaceChildren(...nodes) {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      },
      querySelector(sel) {
        if (sel === '.ag-cm-turn-footer') return el.children.find(c => String(c.className || '').includes('ag-cm-turn-footer')) || null;
        return null;
      },
      querySelectorAll() { return []; },
      closest() { return null; },
      contains() { return false; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 24, right: 600, bottom: 24 })
    };
    return el;
  };

  const makeToolbar = () => {
    const row = makeEl();
    row.clientWidth = 600;
    return {
      row,
      get firstElementChild() { return row; },
      getAttribute: () => null,
      querySelector: (sel) => row.querySelector(sel),
      closest: () => null,
      clientWidth: 600
    };
  };

  const toolbars = [makeToolbar(), makeToolbar()];
  const shadowRoot = {
    getElementById(id) {
      if (!rootElements.has(id)) {
        const node = makeEl();
        node.id = id;
        rootElements.set(id, node);
      }
      return rootElements.get(id);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild() {},
    addEventListener() {},
    removeEventListener() {}
  };
  let firstCreate = true;
  const hostEl = makeEl();
  hostEl.attachShadow = () => shadowRoot;

  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
  };

  const fakeSetTimeout = (fn, delay = 0) => {
    const id = ++timerIdSeq;
    timers.set(id, { fn, at: nowMs + Math.max(0, Number(delay) || 0), interval: 0 });
    return id;
  };
  const fakeClearTimeout = (id) => { timers.delete(id); };
  const fakeSetInterval = (fn, delay = 1000) => {
    const id = ++timerIdSeq;
    timers.set(id, { fn, at: nowMs + Math.max(10, Number(delay) || 1000), interval: Math.max(10, Number(delay) || 1000) });
    return id;
  };
  const fakeClearInterval = (id) => { timers.delete(id); };

  const timelineCalls = [];
  let timelineRevision = 1;
  const makeTimelinePayload = (rev) => ({
    ok: true,
    data: {
      cascadeId: '11111111-1111-1111-1111-111111111111',
      revision: rev,
      turns: rev === 1
        ? [{ turnKey: 'turn-rev-1', preview: '第一轮', calls: [{ callId: 'c1', status: 'completed', inputTokens: 1200, outputTokens: 200 }] }]
        : [
            { turnKey: 'turn-rev-1', preview: '第一轮', calls: [{ callId: 'c1', status: 'completed', inputTokens: 1200, outputTokens: 200 }] },
            { turnKey: 'turn-rev-2', preview: '第二轮', calls: [{ callId: 'c2', status: 'completed', inputTokens: 2400, outputTokens: 350 }] },
            { turnKey: 'turn-rev-3', preview: '最新第三轮', calls: [{ callId: 'c3', status: 'completed', inputTokens: 3600, outputTokens: 480 }] }
          ]
    }
  });

  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); }
  };

  const sandbox = {
    Date: FakeDate,
    AbortController,
    URL,
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111', search: '' },
    localStorage,
    window: {
      Date: FakeDate,
      AbortController,
      URL,
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111', search: '' },
      localStorage,
      addEventListener() {},
      removeEventListener() {},
      contextMeterAPI: {
        saveSettings: async () => ({ ok: true }),
        getSettings: async () => ({ ok: true, uiPreferences: {} }),
        getSessionTimeline: async (id, opts = {}) => {
          timelineCalls.push({ id, force: Boolean(opts.force), atMs: nowMs, rev: timelineRevision });
          return makeTimelinePayload(timelineRevision);
        }
      }
    },
    document: {
      body: makeEl(),
      head: makeEl(),
      documentElement: makeEl(),
      createElement() {
        if (firstCreate) { firstCreate = false; return hostEl; }
        return makeEl();
      },
      getElementById: id => docElements.get(id) || null,
      querySelectorAll: sel => {
        if (sel && sel.includes('cascade-system-message-toolbar')) return toolbars.slice();
        if (sel && sel.includes('.ag-cm-turn-footer')) return toolbars.map(t => t.row.children[0]).filter(Boolean);
        return [];
      },
      querySelector: sel => {
        if (sel && sel.includes('.ag-cm-turn-footer')) return toolbars[0]?.row.children[0] || null;
        return null;
      },
      addEventListener() {},
      removeEventListener() {}
    },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    __AGContextMeterCore: core,
    console
  };

  vm.createContext(sandbox);
  vm.runInContext(rendererSource, sandbox);

  const flushMicrotasks = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };

  const advanceClockAndFlush = async (deltaMs) => {
    nowMs += deltaMs;
    const due = [];
    for (const [id, t] of timers.entries()) {
      if (t.at <= nowMs) {
        due.push({ id, t });
      }
    }
    due.sort((a, b) => a.t.at - b.t.at);
    for (const { id, t } of due) {
      if (!timers.has(id)) continue;
      if (t.interval > 0) {
        t.at = nowMs + t.interval;
      } else {
        timers.delete(id);
      }
      try { t.fn(); } catch { }
      await flushMicrotasks();
    }
  };

  return (async () => {
    const api = sandbox.__AGContextMeter;
    try {
      // 预置 1 条已完成调用，使 renderTurnFooterStats 进入真实工具栏对齐与时间线刷新调度
      api.seedSessionSnapshotForTest(
        '11111111-1111-1111-1111-111111111111',
        { sessionCalls: [{ callId: 'c1', status: 'completed', inputTokens: 1200, outputTokens: 200, durationMs: 800, ttftMs: 120 }] },
        { applyToActiveState: true }
      );
      await flushMicrotasks();

      // 首次渲染：2 条工具栏 > 1 条 turns，应发起 1 次时间线请求
      api.renderTurnFooterStatsForTest();
      await flushMicrotasks();
      const countAfterInitial = timelineCalls.length;

      // 静止会话跨越 5 个轮询周期（每周期推进 3000ms > minGapMs=2000ms）
      const idleCycles = 5;
      for (let cycle = 0; cycle < idleCycles; cycle++) {
        await advanceClockAndFlush(3000);
        api.renderTurnFooterStatsForTest();
        await flushMicrotasks();
      }
      const countAfterIdlePolls = timelineCalls.length;
      const idleDelta = countAfterIdlePolls - countAfterInitial;
      const boundTurnKeysBeforeRefresh = toolbars.map(tb => tb.row.querySelector('.ag-cm-turn-footer')?.getAttribute('data-turn-key') || null);

      // 触发有效刷新：会话新增第 3 条工具栏（改变 attemptSig）且后端产出修订版 2 时间线
      timelineRevision = 2;
      toolbars.push(makeToolbar());
      await advanceClockAndFlush(3000);
      api.renderTurnFooterStatsForTest();
      await flushMicrotasks();
      api.renderTurnFooterStatsForTest();
      await flushMicrotasks();
      const countAfterValidRefresh = timelineCalls.length;
      const boundTurnKeysAfterRefresh = toolbars.map(tb => tb.row.querySelector('.ag-cm-turn-footer')?.getAttribute('data-turn-key') || null);

      return {
        countAfterInitial,
        idleCycles,
        countAfterIdlePolls,
        idleDelta,
        countAfterValidRefresh,
        refreshDelta: countAfterValidRefresh - countAfterIdlePolls,
        lastCallRev: timelineCalls[timelineCalls.length - 1]?.rev || null,
        boundTurnKeysBeforeRefresh,
        boundTurnKeysAfterRefresh
      };
    } finally {
      try { api?.dispose?.(); } catch { }
      timers.clear();
    }
  })();
}

test('renderTurnFooterStats: 静止会话跨多轮询周期重复请求增量为 0，有效刷新可取新时间线，且移除去重可检出回归', async () => {
  const prodSource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

  // 1) 生产构建：静止 5 个轮询周期重复请求增量必须为 0，有效刷新后成功取得新时间线
  const normal = await runTurnFooterPollingWithFakeClock(prodSource);
  assert.equal(normal.countAfterInitial, 1, `首次应发起 1 次时间线请求，实际=${normal.countAfterInitial}`);
  assert.equal(normal.idleDelta, 0, `静止会话跨越 ${normal.idleCycles} 个轮询周期后重复请求增量必须为 0，实际=${normal.idleDelta}`);
  assert.equal(normal.refreshDelta, 1, `触发有效刷新后应新增 1 次时间线请求，实际=${normal.refreshDelta}`);
  assert.equal(normal.lastCallRev, 2, '有效刷新必须拉取到修订版 2 的最新时间线');
  assert.deepEqual(normal.boundTurnKeysBeforeRefresh, ['turn-0', null], '刷新前仅 1 条轮次命中');
  assert.deepEqual(normal.boundTurnKeysAfterRefresh, ['turn-0', 'turn-1', 'turn-2'], '有效刷新后 3 条工具栏全部绑定到最新时间线轮次');

  // 2) 临时副本移除去重门控：验证测试能稳定抓住回归
  const dedupStmt = 'if (attemptSig && state.lastTurnFooterTimelineAttemptSig === attemptSig) return;';
  assert.ok(prodSource.includes(dedupStmt), '生产构建中应存在签名去重门控语句');
  const tmpDir = makeTempDir('ag-inc-nodedup-');
  try {
    const tmpCopyPath = path.join(tmpDir, 'meter-renderer-no-dedup.js');
    const mutatedSource = prodSource.replace(dedupStmt, '/* dedup removed for regression check */');
    fs.writeFileSync(tmpCopyPath, mutatedSource, 'utf8');
    const noDedup = await runTurnFooterPollingWithFakeClock(fs.readFileSync(tmpCopyPath, 'utf8'));
    assert.ok(
      noDedup.idleDelta >= normal.idleCycles,
      `移除去重后静止 ${normal.idleCycles} 个轮询周期应产生重复请求回归（预期 >=${normal.idleCycles}，实际=${noDedup.idleDelta}）`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('1MB 滑动块流式扫描：跨块边界行、CRLF 混排与被截断多字节 UTF-8 尾部续写精确解析', async () => {
  clearIncrementalReadCachesForTest();
  const dir = makeTempDir('ag-stream-1mb-');
  const cid = '22222222-3333-4444-5555-666666666666';
  const sessionLogDir = path.join(dir, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(sessionLogDir, { recursive: true });
  const trPath = path.join(sessionLogDir, 'transcript.jsonl');
  try {
    // 构造超过 1.35MB 的多行 transcript，确保跨 1MB 块边界并混排 LF 与 CRLF
    const longPad = '上下文流式块边界校准文本🚀'.repeat(180);
    const chunks = [];
    let expectedTotalOutput = 0;
    let expectedGrandTotal = 0;
    const lineCount = 320;
    for (let i = 0; i < lineCount; i++) {
      const inpTok = 2000 + i;
      const capTok = 1500;
      const outTok = 100 + (i % 17);
      expectedTotalOutput += outTok;
      expectedGrandTotal += inpTok + capTok + outTok;
      const lineObj = {
        step_index: i + 1,
        callId: `call_stream_${i}`,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(Date.UTC(2026, 11, 10, 8, 0, i)).toISOString(),
        model: 'gemini-4-neon',
        input_tokens: inpTok,
        cache_read_tokens: capTok,
        output_tokens: outTok,
        content: `第${i}行:${longPad}`
      };
      const eol = i % 3 === 0 ? '\r\n' : '\n';
      chunks.push(JSON.stringify(lineObj) + eol);
    }
    const basePayload = Buffer.from(chunks.join(''), 'utf8');
    assert.ok(basePayload.length > 1300 * 1024, `测试文件应大于 1.3MB 以跨越 1MB 块边界，实际 ${basePayload.length}`);
    fs.writeFileSync(trPath, basePayload);

    const tl1 = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    assert.equal(tl1.calls.length, lineCount);
    assert.equal(tl1.calls.reduce((s, c) => s + c.outputTokens, 0), expectedTotalOutput);

    // 模拟宿主正在流式写入最后一行，且恰好把一个 3 字节 UTF-8 汉字切断只写进前 2 个字节
    const tailLineStr = JSON.stringify({
      step_index: lineCount + 1,
      callId: 'call_stream_split_utf8',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: new Date(Date.UTC(2026, 11, 10, 9, 0, 0)).toISOString(),
      model: 'gemini-4-neon',
      input_tokens: 3000,
      cache_read_tokens: 2000,
      output_tokens: 777,
      content: '跨字节汉字完整性校验'
    }) + '\n';
    const tailBuf = Buffer.from(tailLineStr, 'utf8');
    const hanIdx = tailLineStr.indexOf('汉');
    const byteSplitPos = Buffer.byteLength(tailLineStr.slice(0, hanIdx), 'utf8') + 2; // 切断 3 字节 UTF-8 字符
    fs.appendFileSync(trPath, tailBuf.subarray(0, byteSplitPos));

    const tlMid = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    assert.equal(tlMid.calls.length, lineCount, '未闭合的半截行不应产出脏调用');

    // 补齐剩余字节与换行符，验证多字节 UTF-8 拼接无 U+FFFD 损坏且增量解析成功
    fs.appendFileSync(trPath, tailBuf.subarray(byteSplitPos));
    const tlFinal = parseTranscriptForSessionTimeline(trPath, cid, null, 'desktop');
    assert.equal(tlFinal.calls.length, lineCount + 1);
    assert.equal(tlFinal.calls[lineCount].outputTokens, 777);
    const lastPlannerStep = tlFinal.rawSteps[tlFinal.rawSteps.length - 1];
    assert.equal(lastPlannerStep?.plannerResponse?.response, '跨字节汉字完整性校验');

    // 同时验证全局账本扫描 collectTokenHistoryAsync 在跨 1MB 流式块下统计一致
    const cliDir = path.join(dir, '_cli');
    fs.mkdirSync(cliDir, { recursive: true });
    const hist = await collector.collectTokenHistoryAsync({
      agDir: dir,
      agCliDir: cliDir,
      skipWsl: true,
      disableWorker: true,
      allowHostOriginFallback: false,
      allowDaemonFallback: false,
      force: true
    });
    assert.equal(hist.summary?.grandTotalTokens, expectedGrandTotal + 3000 + 2000 + 777);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
