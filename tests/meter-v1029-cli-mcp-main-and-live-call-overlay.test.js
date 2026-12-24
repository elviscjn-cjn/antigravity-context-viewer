'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const cliMonitor = require('../lib/meter-cli-monitor');
const mcpMod = require('../lib/meter-mcp');

const ROOT = path.resolve(__dirname, '..');
const MAIN_RENDERER_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
const METER_MAIN_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');

function extractSliceBetween(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.ok(s >= 0, `未找到起始标记: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  assert.ok(e > s, `未找到结束标记: ${endMarker}`);
  return src.slice(s, e);
}

test('切片20-1: meter-cli-monitor 时区防空串/布尔退回、状态行速度防伪造与 transcript 损坏耗时清洗', async () => {
  const fakeHistory = {
    dailyMap: {
      '2026-12-14': { input: 1000, cache: 500, output: 200, total: 1700, steps: 1 },
      '2026-12-15': { input: 2000, cache: 1000, output: 300, total: 3300, steps: 2 }
    },
    dailyMapBySource: {
      desktop: {
        '2026-12-14': { input: 1000, cache: 500, output: 200, total: 1700, steps: 1 },
        '2026-12-15': { input: 2000, cache: 1000, output: 300, total: 3300, steps: 2 }
      },
      cli: {},
      legacyUnallocated: {}
    },
    dailyModelMapBySource: { all: {} },
    modelMetaByKey: {}
  };
  const sampleNow = new Date('2026-12-14T20:30:00Z');
  const baseRes = await cliMonitor.queryCliUsage({ period: 'today', now: sampleNow, _history: fakeHistory });
  for (const badTz of ['', '   ', false, true]) {
    const r = await cliMonitor.queryCliUsage({ period: 'today', now: sampleNow, tzOffsetMinutes: badTz, _history: fakeHistory });
    assert.equal(r.totals.totalTokens, baseRes.totals.totalTokens, `tzOffsetMinutes=${String(badTz)} 不应误切 UTC+0`);
  }
  const utcPlus8 = await cliMonitor.queryCliUsage({ period: 'today', now: sampleNow, tzOffsetMinutes: 480, _history: fakeHistory });
  assert.equal(utcPlus8.totals.totalTokens, 3300);

  for (const badSpeed of ['', '   ', false, true, null, undefined]) {
    const line = cliMonitor.formatCliStatusLine({
      contextUsedTokens: 10000,
      contextBudgetTokens: 100000,
      speedTokPerSec: badSpeed,
      cacheHitRate: 50,
      sessionTotalTokens: 15000,
      turnCount: 1,
      stepCount: 2
    }, { columns: 200 });
    assert.ok(line.includes('— tok/s'), `speedTokPerSec=${String(badSpeed)} 应渲染为 — tok/s，实得: ${line}`);
  }
  const goodLine = cliMonitor.formatCliStatusLine({
    contextUsedTokens: 10000,
    contextBudgetTokens: 100000,
    speedTokPerSec: 42.5,
    cacheHitRate: 50,
    sessionTotalTokens: 15000,
    turnCount: 1,
    stepCount: 2
  }, { columns: 200 });
  assert.ok(goodLine.includes('42.5 tok/s'));

  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-v1029-s20-cli-'));
  try {
    const cliDir = path.join(sandboxDir, 'cli');
    const agDir = path.join(sandboxDir, 'ag');
    const sessDir = path.join(cliDir, 'brain', 'sess-bad-timing-001', '.system_generated', 'logs');
    fs.mkdirSync(sessDir, { recursive: true });
    fs.mkdirSync(agDir, { recursive: true });
    fs.writeFileSync(
      path.join(sessDir, 'transcript.jsonl'),
      JSON.stringify({
        type: 'model_response',
        step_index: 1,
        model: 'gemini-3.8-flash',
        input_tokens: 1000,
        cache_read_tokens: 2000,
        output_tokens: 300,
        ttftSec: '',
        streamingSec: true,
        durationSec: false,
        created_at: '2026-12-15T01:00:00.000Z'
      }) + '\n',
      'utf8'
    );
    const scanned = cliMonitor.scanCliSessions({ homeDir: sandboxDir, agCliDir: cliDir, agDir, stateDir: sandboxDir });
    const found = (scanned.sessions || []).find((s) => s.sessionId === 'sess-bad-timing-001');
    assert.ok(found, '应扫描到沙箱 CLI 会话');
    assert.equal(found.latestCallMetrics?.ttftSec ?? null, null);
    assert.equal(found.latestCallMetrics?.streamingSec ?? null, null);
    assert.equal(found.latestCallMetrics?.durationSec ?? null, null);
  } finally {
    fs.rmSync(sandboxDir, { recursive: true, force: true });
  }
});

test('切片20-2: meter-mcp.renderRemoteAccountsMcpAppHtml 拒绝空串/布尔配额伪造 0%/1% 进度条', () => {
  const html = mcpMod.renderRemoteAccountsMcpAppHtml({
    accounts: [
      {
        index: 1,
        maskedEmail: 'a***@example.com',
        isActive: true,
        planTier: 'Pro',
        quotas: {
          gemini5hPct: '',
          gemini7dPct: false,
          claude5hPct: true,
          claude7dPct: 68,
          claude7dResetAt: '2026-12-15T12:00:00.000Z'
        }
      }
    ]
  });

  const unknownMatches = html.match(/aria-valuetext="unknown"/g) || [];
  assert.equal(unknownMatches.length, 3, '空串/false/true 配额均应渲染为 unknown');
  assert.ok(html.includes('68%'));
  assert.doesNotMatch(html, /class="pct danger">0%</, '空串或 false 不得伪造 0% 红色告警条');
  assert.doesNotMatch(html, /class="pct danger">1%</, 'true 不得伪造 1% 红色告警条');
});

test('切片20-3: meter-main 重启延迟与 Hub 端口轮询间隔防 null/空串/布尔变 0ms', () => {
  assert.match(
    METER_MAIN_SRC,
    /const rawDelay = options\?\.delayMs;[\s\S]{0,260}typeof rawDelay !== 'boolean'[\s\S]{0,240}: 80;/,
    'relaunchAndQuitHost 必须拒绝 boolean/空串 delayMs 退回 80ms'
  );
  assert.match(
    METER_MAIN_SRC,
    /const timeoutMs = parseMainPosNum\(options\.waitTimeoutMs, 12000, 0\);\s*const pollIntervalMs = parseMainPosNum\(options\.pollIntervalMs, 200, 10\);/,
    'waitForActiveHubUrl 必须对 waitTimeoutMs / pollIntervalMs 施加严格数值边界与 >=10ms 轮询下限'
  );
});

test('切片20-4: src/renderer/main.js 实时请求覆盖层写缓存全链路/空费重算/大写源归一化与配额时间防 1970', () => {
  const ageSrc = extractSliceBetween(MAIN_RENDERER_SRC, 'function formatQuotaAgeLabel(', 'let pendingAutoQuotaPersistPromise');
  const reqFmtSrc = extractSliceBetween(MAIN_RENDERER_SRC, 'function parseReqStrictNum(', 'function resolveReqSpeedDisplayInfo(');
  const overlaySrc = extractSliceBetween(MAIN_RENDERER_SRC, 'function buildLiveCallOverlayRecord(', 'function collectMergedRawRequestRecords(');

  const ctx = {
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    state: { route: 'sess-overlay-1', cascadeModelConfigs: [], scan: null },
    t: (k, vars = {}) => `${k}:${JSON.stringify(vars)}`,
    formatReqLocalYmd: (d) => d.toISOString().slice(0, 10),
    calculateRequestApiCost: core.calculateRequestApiCost,
    normalizeModelId: core.normalizeModelId,
    formatUsdMetricTooltip: (u) => `$${u.toFixed(4)}`
  };
  vm.createContext(ctx);
  vm.runInContext(`${ageSrc}\n${reqFmtSrc}\n${overlaySrc}`, ctx, { filename: 'main-live-overlay-slice.js' });

  const realNow = Date.now();
  const twoHoursAgo = realNow - 2 * 3600 * 1000;
  for (const badNow of [null, '', '   ', false, true]) {
    const lbl = ctx.formatQuotaAgeLabel(twoHoursAgo, badNow);
    assert.ok(lbl.includes('quota.age.hourAgo'), `nowMs=${String(badNow)} 不应误报 justNow，实得: ${lbl}`);
  }
  const secFetched = Math.floor((realNow - 5 * 60 * 1000) / 1000);
  const secNow = Math.floor(realNow / 1000);
  assert.ok(ctx.formatQuotaAgeLabel(secFetched, secNow).includes('"n":5'));

  const rec = ctx.buildLiveCallOverlayRecord({
    callId: 'c-cw-1',
    source: 'CLI',
    model: 'claude-opus-5-5',
    timestamp: Math.floor(Date.parse('2026-12-15T04:00:00Z') / 1000),
    inputTokens: 20000,
    cache_creation_tokens: 80000,
    cacheReadTokens: 100000,
    outputTokens: 5000,
    isPriced: true,
    costUSD: null
  }, 'acct_0123456789abcdef');

  assert.equal(rec.source, 'cli');
  assert.equal(rec.timestamp, Date.parse('2026-12-15T04:00:00Z'));
  assert.equal(rec.cacheCreationInputTokens, 80000);
  assert.equal(rec.totalTokens, 205000);
  assert.equal(rec.cacheReadPct, 50);
  assert.equal(rec.isPriced, true);
  assert.ok(rec.costUSD > 0.5, `isPriced:true 且 costUSD:null 必须触发含写缓存的真实重算，实得 ${rec.costUSD}`);

  const recIde = ctx.buildLiveCallOverlayRecord({
    source: 'IDE',
    model: 'gemini-3.8-flash',
    inputTokens: 1000,
    outputTokens: 500
  });
  assert.equal(recIde.source, 'ide');

  assert.equal(ctx.formatReqCompactTokens(''), '—');
  assert.equal(ctx.formatReqCompactTokens(false), '—');
  assert.equal(ctx.formatReqCompactTokens(true), '—');
  assert.equal(ctx.formatReqDurationSec(''), '—');
  assert.equal(ctx.formatReqDurationSec(true), '—');
  assert.equal(ctx.getReqDurationToneClass(true), '');

  assert.equal(
    ctx.formatReqCacheHit({
      inputTokens: 20000,
      cacheCreationInputTokens: 80000,
      cacheReadTokens: 100000,
      cacheReadPct: 83.3
    }),
    '50%'
  );
  assert.equal(
    ctx.formatReqCacheHit({
      inputTokens: 50000,
      cacheReadTokens: 50000,
      cacheReadPct: ''
    }),
    '50%'
  );

  const costRes = ctx.formatReqCost({
    model: 'claude-opus-5-5',
    inputTokens: 100000,
    cacheReadTokens: 0,
    outputTokens: 10000,
    isPriced: true,
    costUSD: false
  });
  assert.equal(costRes.unpriced, false);
  assert.notEqual(costRes.text, '$0.000');
});
