'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');
const contextSettingsUi = require('../src/renderer/context-settings-ui');
const RENDERER_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

function createSpeedUiHarness(opts = {}) {
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();

  function makeEl() {
    const attrs = new Map();
    const props = new Map();
    const node = {
      style: {
        display: '',
        opacity: '',
        color: '',
        borderColor: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      scrollTop: 0,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), node); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(c) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c);
          attrs.set('class', cur.join(' '));
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(node)) listeners.set(node, new Map());
        listeners.get(node).set(type, fn);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), node);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      remove() { },
      appendChild(x) {
        if (x) {
          x.parentElement = node;
          node.children.push(x);
          const xId = x.id || x.getAttribute?.('id');
          if (xId) docElements.set(xId, x);
        }
      },
      prepend(x) {
        if (x) {
          x.parentElement = node;
          node.children.unshift(x);
          const xId = x.id || x.getAttribute?.('id');
          if (xId) docElements.set(xId, x);
        }
      },
      contains(target) {
        if (target === node) return true;
        return node.children.some(c => c.contains?.(target));
      },
      matches() { return false; },
      replaceChildren(...items) {
        node.children = [];
        for (const it of items) node.appendChild(it);
      },
      querySelector(sel) {
        if (sel === '.ag-cm-turn-footer') {
          return node.children.find(c => (c.className || '').split(/\s+/).includes('ag-cm-turn-footer')) || null;
        }
        return null;
      },
      querySelectorAll() { return []; },
      get firstElementChild() { return node.children[0] || null; },
      click() { listeners.get(node)?.get('click')?.(); },
      getBoundingClientRect() { return { left: 100, top: 100, width: 120, height: 24, right: 220, bottom: 124 }; },
      trigger(type, ev = {}) { listeners.get(node)?.get(type)?.(ev); }
    };
    return node;
  }

  const host = makeEl();
  host.attachShadow = () => ({
    set innerHTML(_v) { },
    getElementById(id) {
      if (!elements.has(id)) {
        const elNode = makeEl();
        elNode.id = id;
        elements.set(id, elNode);
      }
      return elements.get(id);
    },
    querySelectorAll() { return []; }
  });

  const tbMain = opts.withTurnToolbar ? (() => {
    const tb = makeEl();
    const row = makeEl();
    row.clientWidth = 600;
    tb.clientWidth = 600;
    tb.setAttribute('data-testid', 'cascade-system-message-toolbar');
    tb.appendChild(row);
    return { tb, row };
  })() : null;
  const lStore = opts.localStorageMap || new Map();

  let first = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
    localStorage: {
      getItem: k => (lStore.has(k) ? lStore.get(k) : null),
      setItem: (k, v) => { lStore.set(k, String(v)); },
      removeItem: k => { lStore.delete(k); }
    },
    document: {
      createElement: () => { if (first) { first = false; return host; } return makeEl(); },
      getElementById: id => docElements.get(id) || null,
      querySelectorAll: sel => {
        if (tbMain && sel && sel.includes('cascade-system-message-toolbar')) return [tbMain.tb];
        if (tbMain && sel && sel.includes('.ag-cm-turn-footer')) {
          return tbMain.row.children.filter(c => (c.className || '').split(/\s+/).includes('ag-cm-turn-footer'));
        }
        return [];
      },
      documentElement: { appendChild() { } },
      addEventListener() { },
      removeEventListener() { },
      hidden: false
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test-csrf' },
      contextMeterAPI: {
        scan: async () => { opts.onScan?.(); return { ok: true, data: { session: null, scannedAt: Date.now() } }; },
        getTokenHistory: async () => { opts.onGetTokenHistory?.(); return { ok: true, dailyMap: {} }; },
        ...(opts.getSettings ? { getSettings: opts.getSettings } : {}),
        ...(opts.saveSettings ? { saveSettings: opts.saveSettings } : {})
      }
    },
    matchMedia: () => ({ matches: false }),
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() { },
    setInterval: (fn, ms) => (opts.onSetInterval ? opts.onSetInterval(fn, ms) : 1),
    clearInterval() { },
    fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
  };
  vm.createContext(sandbox);
  vm.runInContext(RENDERER_SOURCE, sandbox);

  return {
    sandbox,
    elements,
    tbMain,
    lStore,
    api: sandbox.__AGContextMeter
  };
}

test('1: 原截图长等待案例独立复算与木桶规则回归（TTFT 138.65s / 总耗时 141.99s / 输出 433 / 流速 129.6）', () => {
  const res = core.evaluateGenerationExperience({
    phase: 'final',
    ttftSec: 138.65,
    totalDurationSec: 141.99,
    streamingSec: 3.34,
    streamSpeed: 129.6,
    overallTps: 3.0,
    outputTokens: 433
  }, 'zh-CN');

  assert.equal(res.efficiency.available, true);
  assert.equal(res.efficiency.score, 11.6);
  assert.equal(res.efficiency.grade, 'F');
  assert.equal(res.ttftRatioPct, 97.6);
  assert.equal(res.ttftFormatted, '2 分 19 秒');
  assert.equal(res.speedColor, '#EF4444');
  assert.equal(res.badge.color, '#DC2626');
  assert.equal(res.speedShortTitle, '漫长煎熬 · 后续极快');
  assert.match(res.comment, /等得花都谢了/);
  assert.match(res.comment, /2 分 19 秒/);
  assert.match(res.comment, /97\.6%/);
  assert.match(res.comment, /129\.6 tok\/s/);
  assert.equal(res.stability.isStable, false);
  assert.doesNotMatch(res.subLabel, /输出平稳/);

  const streamingRes = core.evaluateGenerationExperience({
    phase: 'streaming',
    ttftSec: 138.65,
    totalDurationSec: 141.99,
    streamingSec: 3.34,
    streamSpeed: 129.6,
    outputTokens: 433
  }, 'zh-CN');
  assert.equal(streamingRes.badge.color, '#EF4444');
  assert.equal(streamingRes.badge.text, '漫长煎熬 · 后续极快');
});

test('2: 四维分档精确边界（1/10/30/80/180/300 tok/s, TTFT 600s, 总时长 3600s, E 小数边界）', () => {
  assert.equal(core.classifyStreamSpeedTier(0.6).title, '基本停滞');
  assert.equal(core.classifyStreamSpeedTier(0.6).color, '#DC2626');
  assert.match(core.classifyStreamSpeedTier(0.6).comment, /Claude.*Codex.*豆包/);
  assert.doesNotMatch(core.classifyStreamSpeedTier(0.6).comment, /OpenAI/);
  assert.match(core.classifyTtftTier(360, 'zh-CN').comment, /Claude.*Codex.*豆包/);
  assert.match(core.classifyTtftTier(700, 'en').comment, /Claude.*Codex.*Doubao/);
  assert.match(core.classifyEfficiencyGrade(10, 'zh-TW').comment, /Claude.*Codex.*豆包/);
  assert.equal(core.classifyStreamSpeedTier(1.0).title, '濒临卡死');
  assert.match(core.classifyStreamSpeedTier(5.0).comment, /慢得批爆/);
  assert.equal(core.classifyStreamSpeedTier(10.0).title, '慢于阅读');
  assert.equal(core.classifyStreamSpeedTier(30.0).title, '流畅跟读');
  assert.equal(core.classifyStreamSpeedTier(80.0).title, '高速输出');
  assert.equal(core.classifyStreamSpeedTier(180.0).title, '疾速刷屏');
  assert.equal(core.classifyStreamSpeedTier(300.0).title, '瞬时爆发');
  assert.equal(core.classifyStreamSpeedTier(315.2).color, '#8B5CF6');

  assert.equal(core.classifyTtftTier(0.9).title, '秒回响应');
  assert.equal(core.classifyTtftTier(1.0).title, '正常等待');
  assert.equal(core.classifyTtftTier(10.0).title, '思考较久');
  assert.equal(core.classifyTtftTier(30.0).title, '明显迟缓');
  assert.equal(core.classifyTtftTier(60.0).title, '漫长煎熬');
  assert.equal(core.classifyTtftTier(300.0).title, '极度漫长');
  assert.equal(core.classifyTtftTier(600.0).title, '世纪等待');
  assert.equal(core.classifyTtftTier(600.0).color, '#DC2626');

  assert.equal(core.classifyDurationTier(4.9).title, '瞬时完成');
  assert.equal(core.classifyDurationTier(5.0).title, '常规耗时');
  assert.equal(core.classifyDurationTier(30.0).title, '深度处理');
  assert.equal(core.classifyDurationTier(120.0).title, '长程运行');
  assert.equal(core.classifyDurationTier(600.0).title, '重度攻坚');
  assert.equal(core.classifyDurationTier(1800.0).title, '超长耐久');
  assert.equal(core.classifyDurationTier(3600.0).title, '跨时鏖战');

  assert.equal(core.classifyEfficiencyGrade(90.0).grade, 'S');
  assert.equal(core.classifyEfficiencyGrade(89.9).grade, 'A');
  assert.equal(core.classifyEfficiencyGrade(75.0).grade, 'A');
  assert.equal(core.classifyEfficiencyGrade(74.9).grade, 'B');
  assert.equal(core.classifyEfficiencyGrade(60.0).grade, 'B');
  assert.equal(core.classifyEfficiencyGrade(59.9).grade, 'C');
  assert.equal(core.classifyEfficiencyGrade(40.0).grade, 'C');
  assert.equal(core.classifyEfficiencyGrade(39.9).grade, 'D');
  assert.equal(core.classifyEfficiencyGrade(20.0).grade, 'D');
  assert.equal(core.classifyEfficiencyGrade(19.9).grade, 'F');
});

test('3: 人性化分秒舍入进位、真实体量调节核对与典型五场景', () => {
  assert.equal(core.formatHumanDuration(59.6, 'zh-CN'), '59.6s');
  assert.equal(core.formatHumanDuration(59.96, 'zh-CN'), '1 分 0 秒');
  assert.equal(core.formatHumanDuration(138.65, 'zh-CN'), '2 分 19 秒');
  assert.equal(core.formatHumanDuration(3599.6, 'zh-CN'), '1 小时 0 分');
  assert.equal(core.formatHumanDuration(4200, 'zh-CN'), '1 小时 10 分');
  assert.equal(core.formatHumanDuration(4200, 'en'), '1h 10m');

  const wait360 = core.evaluateGenerationExperience({ phase: 'waiting', elapsedSec: 360 }, 'zh-CN');
  assert.equal(wait360.badge.color, '#DC2626');
  assert.equal(wait360.shortTitle, '极度漫长');
  assert.match(wait360.comment, /6 分 0 秒/);
  assert.doesNotMatch(wait360.comment, /快十分钟/);
  assert.equal(wait360.subLabel, '首字未达 · 计时中');

  const wait4 = core.evaluateGenerationExperience({ phase: 'waiting', elapsedSec: 4.2 }, 'zh-CN');
  assert.equal(wait4.badge.color, '#9CA3AF');
  assert.equal(wait4.shortTitle, '等待首字');

  const slowStream = core.evaluateGenerationExperience({ phase: 'streaming', ttftSec: 0.8, streamingSec: 12, streamSpeed: 5.0, outputTokens: 60 }, 'zh-CN');
  assert.equal(slowStream.badge.color, '#EF4444');
  assert.equal(slowStream.shortTitle, '濒临卡死');
  assert.match(slowStream.comment, /慢得批爆/);

  const smoothEven = core.evaluateGenerationExperience({
    phase: 'streaming',
    ttftSec: 0.9,
    streamingSec: 5.0,
    streamSpeed: 80.0,
    outputTokens: 400,
    chunkCount: 16,
    chunkIntervalsMs: Array(15).fill(310)
  }, 'zh-CN');
  assert.equal(smoothEven.badge.color, '#3B82F6');
  assert.equal(smoothEven.shortTitle, '高速输出');
  assert.equal(smoothEven.stability.isStable, true);
  assert.match(smoothEven.subLabel, /输出平稳/);

  const noVarianceEvidence = core.computeStreamStability({ chunkCount: 25, streamingSec: 5.0 });
  assert.equal(noVarianceEvidence.isStable, false);
  assert.equal(noVarianceEvidence.reason, 'missing_interval_evidence');

  const jitteryStream = core.computeStreamStability({
    chunkCount: 16,
    streamingSec: 5.0,
    chunkIntervalsMs: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 2500]
  });
  assert.equal(jitteryStream.isStable, false);
  assert.equal(jitteryStream.reason, 'high_variance');

  const heavyScoreNoIn = core.calculateExperienceScore({ outputTokens: 50000, ttftSec: 10, streamSpeed: 45, totalDurationSec: 3600 });
  const heavyScoreWithIn = core.calculateExperienceScore({ outputTokens: 50000, totalInputTokens: 60000, ttftSec: 10, streamSpeed: 45, totalDurationSec: 3600 });
  assert.equal(heavyScoreNoIn.score, 59);
  assert.ok(heavyScoreWithIn.score > heavyScoreNoIn.score, '输入体量参与 N_work 应进一步提高大型重构耗时宽容度');
});

test('4: 防造假护栏（极小分母不造速度、缺指标不补造 E 分、样本少分开且英文不混中文）', () => {
  const zeroStreamDur = core.evaluateGenerationExperience({
    phase: 'final',
    ttftSec: 25.0,
    totalDurationSec: 25.0,
    outputTokens: 300
  }, 'zh-CN');
  assert.equal(zeroStreamDur.streamSpeed, null);
  assert.equal(zeroStreamDur.efficiency.available, false);
  assert.equal(zeroStreamDur.efficiency.skippedReason, 'missing_metrics');

  const sparseTokensOnly = core.evaluateGenerationExperience({
    phase: 'final',
    ttftSec: 0.5,
    streamingSec: 3.0,
    totalDurationSec: 3.5,
    streamSpeed: 2.7,
    outputTokens: 8
  }, 'zh-CN');
  assert.equal(sparseTokensOnly.speedShortTitle, '样本过少');
  assert.match(sparseTokensOnly.comment, /仅输出 8 tokens/);
  assert.doesNotMatch(sparseTokensOnly.comment, /耗时极短/);

  const sparseScore = core.calculateExperienceScore({
    outputTokens: 10,
    ttftSec: 0.4,
    streamingSec: 1.0,
    totalDurationSec: 1.4,
    streamSpeed: 10
  });
  assert.equal(sparseScore.available, false);
  assert.equal(sparseScore.skippedReason, 'insufficient_sample');

  const canc = core.evaluateGenerationExperience({ phase: 'canceled', ttftSec: 4.5 }, 'en');
  assert.equal(canc.efficiency.available, false);
  assert.doesNotMatch(canc.shortTitle + canc.comment + canc.subLabel, /[\u4e00-\u9fa5]/, '英文模式绝不得夹带中文');

  for (const input of [
    { phase: 'waiting', elapsedSec: 360 },
    { phase: 'streaming', ttftSec: 138.65, streamingSec: 3.34, totalDurationSec: 141.99, streamSpeed: 129.6, outputTokens: 433 },
    { phase: 'final', ttftSec: 0.8, streamingSec: 4.0, totalDurationSec: 4.8, streamSpeed: 180, outputTokens: 720 }
  ]) {
    const outEn = core.evaluateGenerationExperience(input, 'en');
    const combined = `${outEn.badge.text}|${outEn.shortTitle}|${outEn.comment}|${outEn.subLabel}`;
    assert.doesNotMatch(combined, /[\u4e00-\u9fa5]/, 'ELV-91 英文输出绝不得夹带中文字符');
  }
});

test('5: UI 面板三阶段展示、闪电颜色联动、最新卡片/时间线 E 评分及规则版本号接入', async () => {
  const h = createSpeedUiHarness();
  try {
    h.api.setSpeedEvaluationForTest({ phase: 'waiting', elapsedSec: 360 });
    let sp = h.api.getSpeedPanelStateForTest();
    assert.equal(sp.badgeColor, '#DC2626');
    assert.equal(sp.boltColor, '#DC2626');
    assert.equal(sp.summaryBoltColor, '#DC2626');
    assert.match(sp.badgeText, /极度漫长/);
    assert.match(sp.subLabel, /首字未达/);

    h.api.setSpeedEvaluationForTest({
      phase: 'final',
      ttftSec: 138.65,
      streamingSec: 3.34,
      totalDurationSec: 141.99,
      streamSpeed: 129.6,
      overallTps: 3.0,
      outputTokens: 433
    }, { openBreakdown: true });
    sp = h.api.getSpeedPanelStateForTest();
    assert.match(sp.badgeText, /11\.6 分 · F/);
    assert.equal(sp.badgeColor, '#DC2626');
    assert.equal(sp.boltColor, '#DC2626');
    assert.equal(sp.speedVal, '129.6 tok/s');
    assert.equal(sp.ttftVal, '2 分 19 秒');
    assert.equal(sp.durationVal, '2 分 22 秒');
    assert.match(sp.takeaway, /整体均速 3 tok\/s/);
    const gridChildren = h.elements.get('speed-breakdown-grid').children;
    assert.ok(gridChildren.some(c => /综合效率评分/.test(c.children[0].textContent)));
    assert.ok(gridChildren.every(c => !/elv91-v1|ELV-91/i.test(c.children[0].textContent)), '用户可见面板不得暴露内部规则编号或 Linear 编号');

    h.api.setSpeedEvaluationForTest(null, { openBreakdown: false });
    h.api.setSessionCallsForTest([{
      callId: 'elv91-call-1',
      model: 'gemini-4-carbon',
      modelLabel: 'Orchestrator (Carbon)',
      inputTokens: 1000,
      cacheReadTokens: 0,
      outputTokens: 433,
      ttftSec: 138.65,
      streamingSec: 3.34,
      durationSec: 141.99,
      status: 'final',
      timestamp: 1700000000000
    }], { replace: true });

    const cardScore = h.elements.get('latest-call-score-inline');
    assert.equal(cardScore.hidden, false);
    assert.match(cardScore.textContent, /13\.4分 · F/);

    await h.api.setPanelLanguage('en', { persist: false });
    assert.match(h.elements.get('latest-call-score-inline').textContent, /13\.4 pts · F/);
  } finally {
    h.api.dispose();
  }
});

test('6: 等待期定时轻量刷新与会话切换不触发全量历史扫描', async () => {
  let scanCount = 0;
  let historyScanCount = 0;
  const intervalFns = [];
  const h = createSpeedUiHarness({
    onScan: () => { scanCount += 1; },
    onGetTokenHistory: () => { historyScanCount += 1; },
    onSetInterval: (fn) => { intervalFns.push(fn); return intervalFns.length; }
  });
  try {
    await Promise.resolve();
    await Promise.resolve();
    const initialScans = scanCount;
    const initialHistoryScans = historyScanCount;

    for (const elapsedSec of [2.0, 12.3, 35.0, 70.0, 320.0]) {
      h.api.setSpeedEvaluationForTest({ phase: 'waiting', elapsedSec });
    }
    h.api.setSpeedEvaluationForTest(null);

    h.sandbox.location.pathname = '/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    h.api.setSessionCallsForTest([{
      callId: 'c-switch-1',
      model: 'gemini-3-1-pro',
      inputTokens: 100,
      outputTokens: 120,
      ttftSec: 0.9,
      streamingSec: 1.5,
      durationSec: 2.4,
      status: 'final',
      timestamp: Date.now()
    }], { replace: true });

    assert.equal(scanCount, initialScans, '等待期更新与切会话展示不应触发多余 IPC scan');
    assert.equal(historyScanCount, initialHistoryScans, '等待期更新与切会话展示严禁重跑全量 getTokenHistory');
  } finally {
    h.api.dispose();
  }
});

test('7: 短窗口样本统一显示短样本（349 tok / 4.19s / 3.89s / 0.30s -> ~1150 tok/s）、不报错说字太少且保留短窗口对照', async () => {
  const shortCase = core.evaluateGenerationExperience({
    phase: 'final',
    outputTokens: 349,
    ttftSec: 3.89,
    streamingSec: 0.30,
    totalDurationSec: 4.19,
    streamSpeed: 1150.2,
    overallTps: 83.3
  }, 'zh-CN');

  assert.equal(shortCase.isSampleSparse, true);
  assert.equal(shortCase.lowStreamTokens, false);
  assert.equal(shortCase.shortStreamTime, true);
  assert.equal(shortCase.isReliableSpeed, false);
  assert.equal(shortCase.shortWindowEstimateSpeed, 1150.2);
  assert.equal(shortCase.efficiency.available, false);
  assert.equal(shortCase.efficiency.skippedReason, 'insufficient_sample');
  assert.match(shortCase.comment, /流式持续时间过短/);
  assert.doesNotMatch(shortCase.comment, /字太少/);

  const h = createSpeedUiHarness();
  try {
    h.api.setSpeedEvaluationForTest({
      phase: 'final',
      outputTokens: 349,
      ttftSec: 3.89,
      streamingSec: 0.30,
      totalDurationSec: 4.19,
      streamSpeed: 1150.2,
      overallTps: 83.3
    }, { openBreakdown: true });

    const sp = h.api.getSpeedPanelStateForTest();
    assert.equal(h.elements.get('speed-amount').textContent, '短样本');
    assert.equal(h.elements.get('overflow-speed-val').textContent, '短样本');
    assert.equal(sp.speedVal, '短样本');
    assert.match(sp.badgeText, /流式过短/);
    assert.doesNotMatch(sp.badgeText, /瞬时爆发|极快/);
    const cells = h.elements.get('speed-breakdown-grid').children.map(c => `${c.children[0].textContent}=>${c.children[1].textContent}`);
    assert.ok(cells.some(s => /短窗口估算/.test(s) && /1150\.2 tok\/s/.test(s)));
    assert.ok(cells.some(s => /整体平均速率/.test(s) && /83\.3 tok\/s/.test(s)));

    await h.api.setPanelLanguage('en', { persist: false });
    h.api.setSpeedEvaluationForTest({
      phase: 'final',
      outputTokens: 349,
      ttftSec: 3.89,
      streamingSec: 0.30,
      totalDurationSec: 4.19,
      streamSpeed: 1150.2,
      overallTps: 83.3
    }, { openBreakdown: true });
    assert.equal(h.elements.get('speed-amount').textContent, 'Short sample');
    assert.equal(h.api.getSpeedPanelStateForTest().speedVal, 'Short sample');
  } finally {
    h.api.dispose();
  }
});

test('8: 模型重复档位去重、MODEL_PLACEHOLDER_M525 映射与未映射未知处理、假轮询平稳拒绝及 5h/7d 确定性主窗口选择', () => {
  const splitRes = core.splitModelDisplayAndEffort('Gemini 4 Hydrogen (High) (High)', 'High');
  assert.equal(splitRes.baseLabel, 'Gemini 4 Hydrogen');
  assert.equal(splitRes.effort, 'High');

  const cfgList = [
    { modelOrAlias: { model: 'MODEL_PLACEHOLDER_M525' }, modelId: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' }
  ];
  const recMapped = core.normalizeSessionCallRecord({
    callId: 'call-m525-mapped',
    model: 'MODEL_PLACEHOLDER_M525',
    modelLabel: 'Gemini 4 Hydrogen (High)',
    effort: 'High',
    inputTokens: 1000,
    cacheReadTokens: 2000,
    outputTokens: 300,
    durationSec: 4.0,
    status: 'final'
  }, { cascadeModelConfigs: cfgList });
  assert.equal(recMapped.modelLabel, 'Gemini 4 Hydrogen');
  assert.equal(recMapped.effort, 'High');
  assert.equal(recMapped.rawPlaceholderId, 'MODEL_PLACEHOLDER_M525');
  assert.equal(recMapped.stableModelId, 'gemini-4-hydrogen-high');
  assert.equal(recMapped.isRoutedModelVerified, true);

  const recUnmapped = core.normalizeSessionCallRecord({
    callId: 'call-m525-unmapped',
    model: 'MODEL_PLACEHOLDER_M525',
    inputTokens: 500,
    outputTokens: 100,
    status: 'final'
  }, { cascadeModelConfigs: [] });
  assert.equal(recUnmapped.rawPlaceholderId, 'MODEL_PLACEHOLDER_M525');
  assert.equal(recUnmapped.isPlaceholderOnly, true);
  assert.equal(recUnmapped.isRoutedModelVerified, false);
  assert.equal(recUnmapped.modelLabel, null);

  const synthPoll = core.computeStreamStability({
    chunkCount: 20,
    streamingSec: 5.0,
    chunkIntervalsMs: Array(19).fill(1000),
    sampleSource: 'poll',
    isSyntheticPoll: true
  });
  assert.equal(synthPoll.isStable, false);
  assert.equal(synthPoll.reason, 'synthetic_poll_unsupported');

  const tieSel = core.selectPrimaryQuotaBucket([
    { bucketId: 'b7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.8 },
    { bucketId: 'b5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.8 }
  ]);
  assert.equal(tieSel.primaryBucket.windowShort, '5h');
  assert.equal(tieSel.selectionReason, 'tie_window');

  const tighterSel = core.selectPrimaryQuotaBucket([
    { bucketId: 'b5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.8 },
    { bucketId: 'b7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.45 }
  ]);
  assert.equal(tighterSel.primaryBucket.windowShort, '7d');
  assert.equal(tighterSel.selectionReason, 'tighter_window');
});

test('9 (PR #63): 当前会话平均生成速度聚合、顶栏均速显示及卡片双指标并行展示', async () => {
  const mixedSummary = core.summarizeSessionSpeed([
    { callId: 'c1', status: 'final', outputTokens: 200, streamingSec: 2.0, streamingTps: 100, durationSec: 3.0 },
    { callId: 'c2', status: 'final', outputTokens: 600, streamingSec: 4.0, streamingTps: 150, durationSec: 5.0 },
    { callId: 'c3-streaming', status: 'streaming', outputTokens: 999, streamingSec: 0.5, durationSec: 1.0 },
    { callId: 'c4-est', status: 'final', isEstimated: true, outputTokens: 500, streamingSec: 1.0, durationSec: 1.0 }
  ]);
  assert.equal(mixedSummary.count, 2);
  assert.equal(mixedSummary.streamCount, 2);
  assert.equal(mixedSummary.totalOutputTokens, 800);
  assert.equal(mixedSummary.avgStreamTps, 133.3);
  assert.equal(mixedSummary.avgOverallTps, 100);
  assert.equal(mixedSummary.avgTps, 133.3);
  assert.equal(mixedSummary.isFallback, false);

  const overallOnly = core.summarizeSessionSpeed([
    { callId: 'o1', status: 'final', outputTokens: 100, durationSec: 2.0 },
    { callId: 'o2', status: 'final', outputTokens: 300, durationSec: 2.0 }
  ]);
  assert.equal(overallOnly.avgStreamTps, null);
  assert.equal(overallOnly.avgOverallTps, 100);
  assert.equal(overallOnly.avgTps, 100);

  assert.equal(core.summarizeSessionSpeed([], { isSampleSparse: true, streamSpeed: 999 }), null);

  const h = createSpeedUiHarness();
  try {
    h.api.setSessionCallsForTest([
      {
        callId: 'sess-avg-1',
        model: 'gemini-3.8-flash',
        inputTokens: 1000,
        outputTokens: 200,
        ttftSec: 1.0,
        streamingSec: 2.0,
        durationSec: 3.0,
        status: 'final',
        timestamp: 1700000001000
      },
      {
        callId: 'sess-avg-2',
        model: 'gemini-3.8-flash',
        inputTokens: 1200,
        outputTokens: 600,
        ttftSec: 1.0,
        streamingSec: 4.0,
        durationSec: 5.0,
        status: 'final',
        timestamp: 1700000002000
      }
    ], { replace: true });

    h.api.setContextLatestForTest({
      actual: 1800,
      speed: {
        tps: 120.0,
        streamingTps: 150.0,
        streamingSec: '4.00',
        duration: '5.0',
        ttft: '1.0',
        outputTokens: 600,
        phase: 'final',
        status: 'final'
      }
    });
    h.elements.get('btn-ctx-timing-diag-toggle').click();

    const sp = h.api.getSpeedPanelStateForTest();
    assert.equal(h.elements.get('speed-amount').textContent, '133.3 tok/s');
    assert.equal(h.elements.get('overflow-speed-val').textContent, '133.3 tok/s');
    assert.equal(sp.speedAvgVal, '133.3 tok/s');
    assert.equal(sp.speedVal, '150 tok/s');
    assert.match(h.elements.get('badge-speed').title, /133\.3 tok\/s/);
    assert.match(sp.takeaway, /133\.3 tok\/s/);
    const breakdownRows = h.elements.get('speed-breakdown-grid').children.map(c => `${c.children[0].textContent}=>${c.children[1].textContent}`);
    assert.ok(breakdownRows.some(r => /当前会话平均速度=>133\.3 tok\/s/.test(r)));

    await h.api.setPanelLanguage('en', { persist: false });
    assert.doesNotMatch(h.elements.get('badge-speed').title, /[\u4e00-\u9fff]/);
    assert.doesNotMatch(h.elements.get('speed-avg-val').title, /[\u4e00-\u9fff]/);
  } finally {
    h.api.dispose();
  }
});

test('Issue #56 & 短样本: 远程对话明确提示无法测速并停转圈，短窗口样本不误算高速', async () => {
  const remoteZh = core.evaluateGenerationExperience({ isRemote: true }, 'zh-CN');
  assert.equal(remoteZh.phase, 'remote_unavailable');
  assert.equal(remoteZh.shortTitle, '远程对话无法测速');
  assert.match(remoteZh.comment, /远程\/云端对话.*无法获取/);
  const remoteEn = core.evaluateGenerationExperience({ isRemote: true }, 'en');
  assert.equal(remoteEn.phase, 'remote_unavailable');
  assert.match(remoteEn.comment, /Remote\/cloud conversation/);

  const h = createSpeedUiHarness();
  try {
    h.api.setContextLatestForTest({
      status: 'remote_unavailable',
      isRemote: true
    });
    assert.equal(h.elements.get('badge-speed').getAttribute('data-speed-phase'), 'remote_unavailable');
    assert.equal(h.elements.get('badge-speed-wait-svg').hidden, true);
    assert.equal(h.elements.get('speed-val').textContent, '远程对话无法测速');
    assert.match(h.elements.get('badge-speed').title, /远程\/云端对话/);
  } finally {
    h.api.dispose();
  }

  const sparse = core.evaluateGenerationExperience({
    status: 'final',
    ttftSec: 1.0,
    streamingSec: 0.2,
    totalDurationSec: 1.2,
    outputTokens: 60
  }, 'zh-CN');
  assert.equal(sparse.isSampleSparse, true);
});

test('Phase 3 (图 5): 移除拆解冗余按钮、保留诊断评分、requestedModel/占位符/回退差异与 <0.2s 小数速率统一、排队 TTFT 状态机', async () => {
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/template.html'), 'utf8');
  assert.doesNotMatch(tpl, /id="btn-speed-breakdown-toggle"/, '冗余拆解按钮 #btn-speed-breakdown-toggle 必须移除');
  assert.match(tpl, /id="fsp-root"/, '完整面板根容器 #fsp-root 必须存在');
  const fspSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/full-session-panel.js'), 'utf8');
  assert.match(fspSrc, /timing-speed/, '完整面板必须承载耗时与速度卡片 timing-speed');

  const cfgList = [
    { modelOrAlias: { model: 'MODEL_PLACEHOLDER_M525' }, modelId: 'gemini-4-hydrogen-tiered-high', label: 'Gemini 4 Hydrogen (High)' },
    { modelOrAlias: { model: 'MODEL_PLACEHOLDER_M667' }, modelId: 'gemini-4-carbon', label: 'Orchestrator (Carbon)' }
  ];
  const fallbackCall = core.parseGeneratorCall({
    stepIndices: [7],
    created_at: '2026-11-24T12:00:00Z',
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M667',
      responseModel: 'gemini-4-argon',
      modelDisplayName: 'Gemini 4 Argon',
      usage: { inputTokens: 2000, cacheReadTokens: 8000, outputTokens: 19 },
      timeToFirstToken: '1.2345s',
      streamingDuration: '0.15s'
    }
  }, 'cid-fallback-1', 'desktop', { cascadeModelConfigs: cfgList });
  assert.equal(fallbackCall.requestedModel, 'Orchestrator (Carbon)');
  assert.equal(fallbackCall.requestedModelRaw, 'MODEL_PLACEHOLDER_M667');
  assert.equal(fallbackCall.model, 'Gemini 4 Argon');
  assert.equal(fallbackCall.streamingSec, 0.15);
  assert.equal(fallbackCall.streamingTps, 126.7, '解除 <0.2s 截断并保留 0.1 tok/s 精度 (19 / 0.15 = 126.7)');

  const shortRow = core.resolveRequestRowSpeed({ outputTokens: 19, streamingSec: 0.15, durationSec: 1.3845, status: 'final' });
  assert.equal(shortRow.calculable, true);
  assert.equal(shortRow.speed, 126.7);
  assert.equal(shortRow.isShortStream, true);

  const nonStreamRow = core.resolveRequestRowSpeed({ outputTokens: 120, ttftSec: 2.5, streamingSec: 0, durationSec: 2.5, status: 'final' });
  assert.equal(nonStreamRow.calculable, false);
  assert.equal(nonStreamRow.reasonCode, 'non_streaming_final');

  const noOutRow = core.resolveRequestRowSpeed({ outputTokens: 0, streamingSec: 0.5, durationSec: 1.5, status: 'final' });
  assert.equal(noOutRow.calculable, false);
  assert.equal(noOutRow.reasonCode, 'no_output_tokens');

  const missingDurRow = core.resolveRequestRowSpeed({ outputTokens: 50, streamingSec: null, durationSec: null, status: 'final' });
  assert.equal(missingDurRow.calculable, false);
  assert.equal(missingDurRow.reasonCode, 'missing_duration');

  const h = createSpeedUiHarness();
  try {
    const routeCid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const qState = h.api.startPendingRequestForTest(routeCid, { queued: true, nowMs: 100000 });
    assert.equal(qState.stage, 'queued');
    assert.equal(qState.startedAtMs, null, '排队期间不得开始计算首字延迟');
    assert.equal(h.api.getSpeedPanelStateForTest().lastEval.phase, 'queued');
    assert.equal(h.elements.get('speed-ttft').textContent, '—');

    assert.equal(h.api.cancelOrEditQueuedRequestForTest('user_edit'), true);
    assert.equal(h.api.getPendingRequestStateForTest(), null);
    assert.equal(h.api.getSpeedPanelStateForTest().lastEval.phase, 'idle');

    h.api.startPendingRequestForTest(routeCid, { queued: true, nowMs: 200000 });
    assert.equal(h.api.promoteQueuedRequestForTest(routeCid, 205000), true);
    const dispState = h.api.getPendingRequestStateForTest();
    assert.equal(dispState.stage, 'dispatched');
    assert.equal(dispState.dispatchedAtMs, 205000);
    assert.equal(h.api.getSpeedPanelStateForTest().lastEval.phase, 'waiting');

    const shortSpdUi = h.api.resolveReqSpeedDisplayForTest({ outputTokens: 19, streamingSec: 0.15, durationSec: 1.3845, status: 'final' });
    assert.equal(shortSpdUi.text, '126.7 token/秒');
    assert.match(shortSpdUi.tooltip, /短流式窗口 0\.15 秒/);
    const noOutUi = h.api.resolveReqSpeedDisplayForTest({ outputTokens: 0, durationSec: 1.2, status: 'final' });
    assert.equal(noOutUi.text, '—');
    assert.match(noOutUi.tooltip, /无有效输出/);
  } finally {
    h.api.dispose();
  }
});

test('PR #130 & #114: 纯流式 vs 端到端统计口径对齐 (totalStreamTokens 同样本分子分母、stream/streaming 兼容、请求表默认端到端)', () => {
  const mixedSummary = core.summarizeSessionSpeed([
    { callId: 's1', status: 'final', outputTokens: 200, streamingSec: 2.0, streamingTps: 100, durationSec: 4.0 },
    { callId: 's2', status: 'final', outputTokens: 600, durationSec: 6.0 }
  ]);
  assert.equal(mixedSummary.count, 2);
  assert.equal(mixedSummary.streamCount, 1);
  assert.equal(mixedSummary.totalOutputTokens, 800);
  assert.equal(mixedSummary.totalStreamTokens, 200, 'totalStreamTokens 必须与 totalStreamingSec 使用同一批流式样本');
  assert.equal(mixedSummary.totalStreamingSec, 2);
  assert.equal(mixedSummary.avgStreamTps, 100);
  assert.equal(mixedSummary.avgOverallTps, 80);

  const fbSummary = core.summarizeSessionSpeed([], { outputTokens: 300, streamingSec: 3.0, streamSpeed: 100, overallTps: 60, durationSec: 5.0 });
  assert.equal(fbSummary.totalStreamTokens, 300);
  assert.equal(fbSummary.avgStreamTps, 100);
  assert.equal(fbSummary.avgOverallTps, 60);

  assert.equal(core.normalizeSpeedDisplayMode('stream'), 'stream');
  assert.equal(core.normalizeSpeedDisplayMode('streaming'), 'stream');
  assert.equal(core.normalizeSpeedDisplayMode('e2e'), 'e2e');
  assert.equal(core.normalizeSpeedDisplayMode('unknown'), 'stream');

  const evalMock = { streamSpeed: 150, overallTps: 120 };
  const streamMetrics = core.resolveSpeedDisplayMetrics(mixedSummary, evalMock, 'streaming');
  assert.equal(streamMetrics.mode, 'stream');
  assert.equal(streamMetrics.sessionPrimaryTps, 100);
  assert.equal(streamMetrics.sessionSecondaryTps, 80);
  assert.equal(streamMetrics.stepPrimaryTps, 150);
  assert.equal(streamMetrics.stepSecondaryTps, 120);

  const e2eMetrics = core.resolveSpeedDisplayMetrics(mixedSummary, evalMock, 'e2e');
  assert.equal(e2eMetrics.mode, 'e2e');
  assert.equal(e2eMetrics.sessionPrimaryTps, 80);
  assert.equal(e2eMetrics.sessionSecondaryTps, 100);
  assert.equal(e2eMetrics.stepPrimaryTps, 120);
  assert.equal(e2eMetrics.stepSecondaryTps, 150);

  const sampleCall = { tps: 120, streamingTps: 150 };
  assert.equal(core.pickCallDisplayTps(sampleCall, 'stream'), 150);
  assert.equal(core.pickCallDisplayTps(sampleCall, 'streaming'), 150);
  assert.equal(core.pickCallDisplayTps(sampleCall, 'e2e'), 120);

  const rowSpd = core.resolveRequestRowSpeed({ outputTokens: 200, streamingSec: 2.0, durationSec: 4.0, status: 'final' }, { mode: 'e2e' });
  assert.equal(rowSpd.source, 'e2e');
  assert.equal(rowSpd.endToEndTps, 50);
  assert.equal(rowSpd.streamingDetail.speed, 100);
});

test('Issue #114: 速度显示口径切换 (纯流式 vs 端到端含首字)、分子分母对齐、持久化与原生设置集成', async () => {
  const mixedSummary = core.summarizeSessionSpeed([
    { callId: 's1', status: 'final', outputTokens: 200, streamingSec: 2.0, streamingTps: 100, durationSec: 3.0 },
    { callId: 's2', status: 'final', outputTokens: 600, streamingSec: 4.0, streamingTps: 150, durationSec: 5.0 },
    { callId: 's3', status: 'final', outputTokens: 400, durationSec: 4.0 }
  ]);
  assert.equal(mixedSummary.count, 3);
  assert.equal(mixedSummary.streamCount, 2);
  assert.equal(mixedSummary.totalOutputTokens, 1200);
  assert.equal(mixedSummary.totalStreamTokens, 800);
  assert.equal(mixedSummary.totalStreamingSec, 6);
  assert.equal(mixedSummary.totalDurationSec, 12);
  assert.equal(mixedSummary.avgStreamTps, 133.3);
  assert.equal(mixedSummary.avgOverallTps, 100);

  const evalSample = { streamSpeed: 150, overallTps: 120 };
  const streamMetrics = core.resolveSpeedDisplayMetrics(mixedSummary, evalSample, 'stream');
  assert.equal(streamMetrics.mode, 'stream');
  assert.equal(streamMetrics.sessionPrimaryTps, 133.3);
  assert.equal(streamMetrics.sessionSecondaryTps, 100);
  assert.equal(streamMetrics.stepPrimaryTps, 150);
  assert.equal(streamMetrics.stepSecondaryTps, 120);

  const e2eMetrics = core.resolveSpeedDisplayMetrics(mixedSummary, evalSample, 'e2e');
  assert.equal(e2eMetrics.mode, 'e2e');
  assert.equal(e2eMetrics.sessionPrimaryTps, 100);
  assert.equal(e2eMetrics.sessionSecondaryTps, 133.3);
  assert.equal(e2eMetrics.stepPrimaryTps, 120);
  assert.equal(e2eMetrics.stepSecondaryTps, 150);

  assert.equal(core.normalizeSpeedDisplayMode('e2e'), 'e2e');
  assert.equal(core.normalizeSpeedDisplayMode('unknown'), 'stream');
  assert.equal(core.pickCallDisplayTps({ streamingTps: 150, tps: 120 }, 'stream'), 150);
  assert.equal(core.pickCallDisplayTps({ streamingTps: 150, tps: 120 }, 'e2e'), 120);
  assert.equal(core.pickCallDisplayTps({ tps: 95 }, 'stream'), 95);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-speed-mode-'));
  try {
    const defSettings = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(defSettings.speedDisplayMode, 'streaming');

    const saveRes = collector.savePluginSettings({ speedDisplayMode: 'e2e' }, { targetDir: tmpDir });
    assert.equal(saveRes.ok, true);
    assert.equal(collector.getPluginSettings({ targetDir: tmpDir }).speedDisplayMode, 'e2e');

    collector.savePluginSettings({ speedDisplayMode: 'invalid_mode' }, { targetDir: tmpDir });
    assert.equal(collector.getPluginSettings({ targetDir: tmpDir }).speedDisplayMode, 'e2e');

    collector.savePluginSettings({ speedDisplayMode: 'streaming' }, { targetDir: tmpDir });
    assert.equal(collector.getPluginSettings({ targetDir: tmpDir }).speedDisplayMode, 'streaming');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

});

test('Issue #114 渲染端口径联动（PR #130）', async () => {
  const savedPayloads = [];
  const h = createSpeedUiHarness({
    withTurnToolbar: true,
    localStorageMap: new Map([['ag_show_turn_footer_stats', 'true']]),
    saveSettings: async (payload) => {
      savedPayloads.push(payload);
      return { ok: true };
    }
  });
  try {
    h.api.setSessionCallsForTest([
      {
        callId: 'm1',
        attributedModelLabel: 'Gemini 4 Neon',
        inputTokens: 1000,
        outputTokens: 200,
        ttftSec: 1.0,
        streamingSec: 2.0,
        durationSec: 3.0,
        tps: 66.7,
        streamingTps: 100.0,
        status: 'final',
        timestamp: 1700000001000
      },
      {
        callId: 'm2',
        attributedModelLabel: 'Gemini 4 Neon',
        inputTokens: 1200,
        outputTokens: 600,
        ttftSec: 1.0,
        streamingSec: 4.0,
        durationSec: 5.0,
        tps: 120.0,
        streamingTps: 150.0,
        status: 'final',
        timestamp: 1700000002000
      }
    ], { replace: true });
    h.api.setContextLatestForTest({
      actual: 1800,
      speed: {
        tps: 120.0,
        streamingTps: 150.0,
        streamingSec: '4.00',
        duration: '5.0',
        ttft: '1.0',
        outputTokens: 600,
        phase: 'final',
        status: 'final'
      }
    });

    assert.equal(h.api.getSpeedDisplayMode(), 'stream');
    assert.equal(h.elements.get('overflow-speed-val').textContent, '133.3 tok/s');
    assert.equal(h.elements.get('speed-avg-val').textContent, '133.3 tok/s');
    assert.equal(h.elements.get('speed-val').textContent, '150 tok/s');
    assert.equal(h.elements.get('speed-avg-label').textContent, '会话纯流式均速');
    assert.equal(h.elements.get('speed-val-label').textContent, '本步纯流式');
    assert.match(h.tbMain.row.children[0].textContent, /150 tok\/s/);

    h.api.setSpeedDisplayMode('e2e', { persist: true });
    assert.equal(h.api.getSpeedDisplayMode(), 'e2e');
    assert.equal(h.lStore.get('ag_speed_display_mode'), 'e2e');
    assert.ok(savedPayloads.some(p => p && p.speedDisplayMode === 'e2e'));

    assert.equal(h.elements.get('overflow-speed-val').textContent, '100 tok/s');
    assert.equal(h.elements.get('speed-avg-val').textContent, '100 tok/s');
    assert.equal(h.elements.get('speed-val').textContent, '120 tok/s');
    assert.equal(h.elements.get('speed-avg-label').textContent, '会话端到端均速');
    assert.equal(h.elements.get('speed-val-label').textContent, '本步端到端');
    assert.match(h.elements.get('speed-takeaway').textContent, /端到端均速 100 tok\/s（共 2 步）/);
    assert.match(h.elements.get('speed-avg-val').title, /100 tok\/s.*纯流式 133\.3 tok\/s.*共 2 步.*累计 800 tokens \/ 8s/);
    assert.match(h.tbMain.row.children[0].textContent, /120 tok\/s/);
    assert.match(h.elements.get('csb-speed-text').textContent, /120 tok\/s/);

    await h.api.setPanelLanguage('en', { persist: false });
    assert.equal(h.elements.get('speed-avg-label').textContent, 'Session E2E Avg');
    assert.equal(h.elements.get('speed-val-label').textContent, 'Step E2E');
    assert.doesNotMatch(h.elements.get('speed-avg-val').title, /[\u4e00-\u9fff]/);
  } finally {
    h.api.dispose();
  }

  const hCold = createSpeedUiHarness({
    getSettings: async () => ({ ok: true, speedDisplayMode: 'e2e', uiPreferences: { speedDisplayMode: 'e2e' } })
  });
  try {
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    assert.equal(hCold.api.getSpeedDisplayMode(), 'e2e');
  } finally {
    hCold.api.dispose();
  }

  const nsHtml = contextSettingsUi.buildNativeSettingsPageHtml();
  assert.match(nsHtml, /data-ag-ns-seg="speedDisplayMode"/);
  assert.match(nsHtml, /data-val="stream"/);
  assert.match(nsHtml, /data-val="e2e"/);

  const nsMkBtn = (val) => {
    const cls = new Set(['ag-ns-seg-btn']);
    const attrs = new Map([['data-val', val]]);
    return {
      disabled: false,
      classList: {
        toggle(c, on) { if (on) cls.add(c); else cls.delete(c); },
        contains(c) { return cls.has(c); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      closest(sel) { return sel === '.ag-ns-seg-btn' ? this : null; }
    };
  };
  const btnStream = nsMkBtn('stream');
  const btnE2e = nsMkBtn('e2e');
  let segClickHandler = null;
  const nsSegGroup = {
    getAttribute(k) { return k === 'data-ag-ns-seg' ? 'speedDisplayMode' : null; },
    addEventListener(ev, fn) { if (ev === 'click') segClickHandler = fn; },
    contains(b) { return b === btnStream || b === btnE2e; },
    querySelectorAll(sel) { return sel === '.ag-ns-seg-btn' ? [btnStream, btnE2e] : []; }
  };
  const nsContainer = {
    dataset: {},
    querySelectorAll(sel) { return sel === '[data-ag-ns-seg]' ? [nsSegGroup] : []; },
    querySelector() { return null; },
    addEventListener() { }
  };
  const nsRoot = { getElementById(id) { return id === 'ag-ns-root' ? nsContainer : null; } };
  const nsChanges = [];
  contextSettingsUi.initContextSettingsUI(nsRoot, {
    onChange: (k, v) => nsChanges.push([k, v])
  });
  contextSettingsUi.renderContextSettingsUI(nsRoot, { settings: { speedDisplayMode: 'e2e' } });
  assert.equal(btnE2e.classList.contains('is-active'), true);
  assert.equal(btnE2e.getAttribute('aria-checked'), 'true');
  assert.equal(btnStream.classList.contains('is-active'), false);
  segClickHandler({ target: btnStream });
  assert.deepEqual(nsChanges, [['speedDisplayMode', 'stream']]);

  const tplHtml = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/template.html'), 'utf8');
  assert.match(tplHtml, /id="row-speed-display-mode"/);
  assert.match(tplHtml, /id="speed-mode-segmented"/);
  assert.match(tplHtml, /data-speed-display-mode="e2e"/);
});

test('(Issue #166): 统一速度计算函数、短流式自动降级端到端、>1500 tok/s 异常拦截与日志、历史均值与对比页剔除异常样本', () => {
  core.resetSpeedAnomalyLogsForTest();
  assert.equal(core.MIN_SETTLED_STREAM_SEC, 0.45);
  assert.equal(core.MAX_REASONABLE_TPS, 1500);
  assert.equal(core.SPEED_ANOMALY_HOVER_HINT, '耗时过短，速度不可靠');

  const anom = core.computeUnifiedDisplaySpeed({
    callId: 't7MO-issue166-lsQg',
    outputTokens: 1682,
    ttftSec: null,
    streamingSec: 0.07,
    durationSec: 0.07,
    streamingTps: 24028.6,
    tps: 24028.6
  }, { mode: 'streaming', source: 'unit_test_issue166', emitConsole: false });
  assert.equal(anom.valid, false);
  assert.equal(anom.isAnomaly, true);
  assert.equal(anom.tps, null);
  assert.equal(anom.displayText, '—');
  assert.equal(anom.hoverHint, '耗时过短，速度不可靠');

  const logs = core.getSpeedAnomalyLogs();
  assert.equal(logs.length, 1, '异常速度必须写入 1 条日志');
  assert.equal(logs[0].outputTokens, 1682);
  assert.equal(logs[0].ttftSec, null);
  assert.equal(logs[0].streamingSec, 0.07);
  assert.equal(logs[0].durationSec, 0.07);

  const degraded166 = core.computeUnifiedDisplaySpeed({
    callId: 't7MO-issue166-e2e-lsQg',
    outputTokens: 1682,
    ttftSec: 2.5,
    streamingSec: 0.07,
    durationSec: 2.57,
    streamingTps: 24028.6
  }, { mode: 'streaming', source: 'unit_test_issue166_e2e', emitConsole: false });
  assert.equal(degraded166.valid, true);
  assert.equal(degraded166.isAnomaly, false);
  assert.equal(degraded166.degradedToE2e, true);
  assert.equal(degraded166.actualKind, 'e2e');
  assert.equal(degraded166.kindLabel, '端到端');
  assert.ok(degraded166.tps > 600 && degraded166.tps <= 1500);

  const shortDegrade = core.computeUnifiedDisplaySpeed({
    outputTokens: 200,
    ttftSec: 1.0,
    streamingSec: 0.2,
    durationSec: 1.2
  }, { mode: 'streaming', decimals: 0, emitConsole: false });
  assert.equal(shortDegrade.valid, true);
  assert.equal(shortDegrade.degradedToE2e, true);
  assert.equal(shortDegrade.actualKind, 'e2e');
  assert.equal(shortDegrade.kindLabel, '端到端');
  assert.equal(shortDegrade.tps, 167);
  assert.equal(shortDegrade.displayText, '167 tok/s');

  const uncalc = core.computeUnifiedDisplaySpeed({
    outputTokens: 0,
    ttftSec: null,
    streamingSec: 0.1,
    durationSec: null
  }, { mode: 'streaming', emitConsole: false });
  assert.equal(uncalc.valid, false);
  assert.equal(uncalc.isAnomaly, false);
  assert.equal(uncalc.displayText, '—');

  const normal = core.computeUnifiedDisplaySpeed({
    outputTokens: 160,
    ttftSec: 1.0,
    streamingSec: 2.0,
    durationSec: 3.0,
    streamingTps: 80.0,
    tps: 53.3
  }, { mode: 'streaming', decimals: 1, emitConsole: false });
  assert.equal(normal.valid, true);
  assert.equal(normal.actualKind, 'streaming');
  assert.equal(normal.degradedToE2e, false);
  assert.equal(normal.tps, 80);
  assert.equal(normal.displayText, '80 tok/s');

  const nowTs = Date.now();
  const baseCalls = [
    { callId: 'ok-1', status: 'final', model: 'Gemini 4 Neon', modelExactId: 'gemini-4-neon', outputTokens: 200, ttftSec: 1.0, streamingSec: 2.0, durationSec: 3.0, streamingTps: 100, tps: 66.7, timestamp: nowTs - 60000 },
    { callId: 'ok-2', status: 'final', model: 'Gemini 4 Neon', modelExactId: 'gemini-4-neon', outputTokens: 600, ttftSec: 1.0, streamingSec: 4.0, durationSec: 5.0, streamingTps: 150, tps: 120.0, timestamp: nowTs - 30000 }
  ];
  const anomalyCall = {
    callId: 't7MO-anom-lsQg',
    status: 'final',
    model: 'Gemini 4 Neon',
    modelExactId: 'gemini-4-neon',
    outputTokens: 1682,
    ttftSec: 0,
    streamingSec: 0.07,
    durationSec: 0.07,
    streamingTps: 24028.6,
    tps: 24028.6,
    timestamp: nowTs - 10000
  };
  const avgClean = core.summarizeSessionSpeed(baseCalls);
  const avgMixed = core.summarizeSessionSpeed([...baseCalls, anomalyCall]);
  assert.equal(avgMixed.count, avgClean.count, '异常样本必须被历史均速排除');
  assert.equal(avgMixed.avgStreamTps, avgClean.avgStreamTps, '混入异常样本后流式均速必须不变');
  assert.equal(avgMixed.avgOverallTps, avgClean.avgOverallTps, '混入异常样本后端到端均速必须不变');

  const cmpClean = core.summarizeSpeedByModel(baseCalls, { nowMs: nowTs });
  const cmpMixed = core.summarizeSpeedByModel([...baseCalls, anomalyCall], { nowMs: nowTs });
  assert.equal(cmpMixed[0].count, cmpClean[0].count, '速度对比页必须排除异常样本');
  assert.equal(cmpMixed[0].medianTps, cmpClean[0].medianTps);
  assert.equal(cmpMixed[0].medianStreamingTps, cmpClean[0].medianStreamingTps);

  const evalAnom = core.evaluateGenerationExperience({
    phase: 'final',
    outputTokens: 1682,
    ttftSec: 0,
    streamingSec: 0.07,
    totalDurationSec: 0.07,
    streamSpeed: 24179,
    overallTps: 24179
  }, 'zh-CN');
  assert.equal(evalAnom.streamSpeed, null);
  assert.equal(evalAnom.overallTps, null);
  assert.equal(evalAnom.isSpeedAnomaly, true);
  assert.equal(evalAnom.speedAnomalyHint, '耗时过短，速度不可靠');

  const h = createSpeedUiHarness();
  try {
    h.api.setSessionCallsForTest([anomalyCall]);
    h.api.setSpeedEvaluationForTest({
      phase: 'final',
      outputTokens: 1682,
      ttftSec: 0,
      streamingSec: 0.07,
      totalDurationSec: 0.07,
      streamSpeed: 24179,
      overallTps: 24179
    }, { openBreakdown: true });
    const spValText = h.elements.get('speed-val')?.textContent || '';
    const spAmtText = h.elements.get('speed-amount')?.textContent || '';
    const breakdownText = (h.elements.get('speed-breakdown-grid')?.children || [])
      .map(c => `${c.children[0]?.textContent || ''}:${c.children[1]?.textContent || ''}`).join(' | ');
    assert.doesNotMatch(spValText, /24179|24028/, '速度卡片绝不能显示 >1500 异常数字');
    assert.doesNotMatch(spAmtText, /24179|24028/, '顶栏速度徽章绝不能显示 >1500 异常数字');
    assert.doesNotMatch(breakdownText, /24179|24028/, '拆解卡片绝不能显示 >1500 异常数字');
    assert.equal(spValText, '—');
    assert.equal(h.elements.get('speed-val')?.title, '耗时过短，速度不可靠');
  } finally {
    h.api.dispose();
  }
});
