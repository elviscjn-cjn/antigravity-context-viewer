'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const ledger = require('../lib/meter-quota-ledger');
const taskQuota = require('../lib/meter-task-quota');
const nextPrompt = require('../lib/meter-next-prompt');
const core = require('../lib/meter-core');

function linearFilterSamples(samples, { startMs = -Infinity, endMs = Infinity, accountScopeKey = null, poolKey = null, windowKey = null }) {
  const scope = accountScopeKey ? String(accountScopeKey).toLowerCase() : null;
  const win = windowKey ? String(windowKey).toLowerCase() : null;
  const matched = [];
  let total = 0;
  const byAccount = {};
  const byPool = {};
  for (const s of samples) {
    const ts = Number(s.sampledAtMs ?? s.ts);
    if (!Number.isFinite(ts) || ts < startMs || ts > endMs) continue;
    const acct = String(s.accountScopeKey || '').toLowerCase();
    if (scope && acct !== scope) continue;
    if (poolKey && s.poolKey !== poolKey) continue;
    if (win && String(s.windowKey || '').toLowerCase() !== win) continue;
    matched.push(s);
    const pp = Number(s.deltaPp || 0);
    total = Number((total + pp).toFixed(10));
    byAccount[acct] = byAccount[acct] || { count: 0, totalConsumedPp: 0 };
    byAccount[acct].count += 1;
    byAccount[acct].totalConsumedPp = Number((byAccount[acct].totalConsumedPp + pp).toFixed(10));
    byPool[s.poolKey] = byPool[s.poolKey] || { count: 0, totalConsumedPp: 0 };
    byPool[s.poolKey].count += 1;
    byPool[s.poolKey].totalConsumedPp = Number((byPool[s.poolKey].totalConsumedPp + pp).toFixed(10));
  }
  return { matched, total, byAccount, byPool };
}

test('W3-D-1: 万条账本样本窗口查询（5H/7D/30D/分账号/分池）二分下界加速与线性全表扫描 100% 精确等价', () => {
  const TOTAL = 20000;
  const endMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const spanMs = 60 * 86400000; // 60 天跨度
  const stepMs = Math.floor(spanMs / TOTAL);
  const startBase = endMs - stepMs * (TOTAL - 1);
  const accounts = ['acct_alpha_001', 'acct_beta_002'];
  const pools = ['shared_gemini_main', 'shared_3p_pool', 'shared_gemini_carbon'];
  const windows = ['5h', 'weekly'];

  const samples = new Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) {
    samples[i] = {
      id: i,
      sampledAtMs: startBase + i * stepMs,
      accountScopeKey: accounts[i % accounts.length],
      poolKey: pools[i % pools.length],
      windowKey: windows[i % windows.length],
      deltaPp: Number((((i % 7) + 1) * 0.15).toFixed(4))
    };
  }

  // 1) 5H 窗口 + 分账号 + 分池查询：跳过绝大多数陈旧样本
  const q5h = ledger.queryQuotaWindowSamples(samples, {
    windowRange: '5h',
    nowMs: endMs,
    accountScopeKey: 'ACCT_ALPHA_001',
    poolKey: 'shared_gemini_main',
    windowKey: '5h'
  });
  const ref5h = linearFilterSamples(samples, {
    startMs: endMs - 5 * 3600000,
    endMs,
    accountScopeKey: 'acct_alpha_001',
    poolKey: 'shared_gemini_main',
    windowKey: '5h'
  });
  assert.equal(q5h.stats.strategy, 'binary_search', '有序数组必须走二分查找下界');
  assert.ok(q5h.stats.skippedHeadCount > 19800, `5H 查询应跳过超过 19800 条陈旧样本，实际跳过 ${q5h.stats.skippedHeadCount}`);
  assert.ok(q5h.stats.scannedCount < 200, `5H 查询仅应扫描窗口内少量样本，实际扫描 ${q5h.stats.scannedCount}`);
  assert.equal(q5h.matchedCount, ref5h.matched.length);
  assert.equal(q5h.totalConsumedPp, ref5h.total);
  assert.deepEqual(q5h.samples.map(s => s.id), ref5h.matched.map(s => s.id));

  // 2) 7D / 30D 重复高频轮询命中单调性 WeakMap 缓存，直接二分并精确等价
  for (const [rangeKey, durMs] of [['7d', 7 * 86400000], ['30d', 30 * 86400000]]) {
    const q = ledger.queryQuotaWindowSamples(samples, { windowRange: rangeKey, nowMs: endMs });
    const ref = linearFilterSamples(samples, { startMs: endMs - durMs, endMs });
    assert.equal(q.stats.strategy, 'binary_search');
    assert.ok(q.stats.skippedHeadCount > 9000, `${rangeKey} 查询必须跳过前半段历史记录`);
    assert.equal(q.matchedCount, ref.matched.length);
    assert.equal(q.totalConsumedPp, ref.total);
    assert.deepEqual(q.byAccount, ref.byAccount);
    assert.deepEqual(q.byPool, ref.byPool);
  }

  // 3) 乱序样本安全回退线性扫描，不漏任何数据
  const shuffled = samples.slice();
  [shuffled[10], shuffled[19990]] = [shuffled[19990], shuffled[10]];
  const qShuffled = ledger.queryQuotaWindowSamples(shuffled, { windowRange: '7d', nowMs: endMs });
  const ref7d = linearFilterSamples(samples, { startMs: endMs - 7 * 86400000, endMs });
  assert.equal(qShuffled.stats.strategy, 'linear_scan');
  assert.equal(qShuffled.matchedCount, ref7d.matched.length);
  assert.equal(qShuffled.totalConsumedPp, ref7d.total);

  // 4) computeSnapshotTransition 面对大量有序 callWeightsBySlot 时二分过滤结果精确
  const weights = [];
  for (let d = 1; d <= 20; d++) {
    const dayYmd = `2026-12-${String(d).padStart(2, '0')}`;
    for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
      weights.push({ dayYmd, slotIdx, weight: (d * 10) + slotIdx + 1 });
    }
  }
  const prevCursor = {
    accountScopeKey: 'acct_alpha_001',
    poolKey: 'shared_gemini_main',
    windowKey: 'weekly',
    ts: Date.UTC(2026, 11, 19, 20, 0),
    frac: 0.9,
    resetAtMs: Date.UTC(2026, 11, 25, 0, 0),
    precisionDecimals: 2
  };
  const tr = ledger.computeSnapshotTransition({
    prevCursor,
    nextSample: {
      source: 'host_quota_summary',
      accountScopeKey: 'acct_alpha_001',
      poolKey: 'shared_gemini_main',
      windowKey: 'weekly',
      sampledAtMs: Date.UTC(2026, 11, 20, 8, 0),
      remainingFraction: 0.8,
      resetAtMs: Date.UTC(2026, 11, 25, 0, 0),
      precisionDecimals: 2
    },
    callWeightsBySlot: weights,
    tzOffsetMinutes: 0
  });
  assert.equal(tr.slotDeltas.length, 3, '跨 2026-12-19 slot3 -> 2026-12-20 slot1 应精确匹配 3 个槽位');
  assert.equal(Number(tr.slotDeltas.reduce((s, d) => s + d.deltaPp, 0).toFixed(6)), 10);
});

test('W3-D-2: 任务配额状态落盘前有效字段比对抑制冗余写盘，仅实质数值/状态变化才触发 I/O', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w3d-tq-guard-'));
  const filePath = path.join(tmpDir, taskQuota.TASK_QUOTA_HISTORY_FILE);
  try {
    const guard = taskQuota.createTaskQuotaHistoryPersistenceGuard();
    const makeEntry = (deltaPp, updatedAtMs) => ({
      schemaVersion: 1,
      taskId: 'sess-1::turn-1',
      sessionId: 'sess-1',
      accountScopeKey: 'acct_guard_01',
      accountMasked: 'de***mo@example.com',
      poolKey: 'shared_gemini_main',
      modelIds: ['gemini-4-neon-high'],
      taskStatus: 'completed',
      accountSwitched: false,
      updatedAtMs,
      windows: {
        '5h': {
          windowKey: '5h',
          windowDisplay: '5H',
          status: 'observed',
          deltaPp,
          settled: true,
          before: { remainingFraction: 0.9, remainingPct: 90, sampledAtMs: 1795679000000, source: 'host_quota_summary' },
          after: { remainingFraction: 0.9 - deltaPp / 100, remainingPct: 90 - deltaPp, sampledAtMs: 1795679020000, source: 'host_quota_summary' }
        }
      }
    });

    const history = new Map([['sess-1', new Map([['sess-1::turn-1', makeEntry(2.5, 1000)]])]]);
    const first = guard.persistIfChanged(filePath, history, { nowMs: 1795679100000 });
    assert.equal(first.ok, true);
    assert.equal(first.skipped, false);
    assert.equal(first.writesPerformed, 1);
    assert.equal(fs.existsSync(filePath), true);

    // 连续 20 次高频轮询：savedAtMs 和 updatedAtMs 不断变化，但有效额度状态未变 -> 全部跳过落盘
    for (let i = 1; i <= 20; i++) {
      const sameHist = new Map([['sess-1', new Map([['sess-1::turn-1', makeEntry(2.5, 1000 + i * 5000)]])]]);
      assert.equal(taskQuota.hasTaskQuotaHistoryChanged(history, sameHist), false);
      const res = guard.persistIfChanged(filePath, sameHist, { nowMs: 1795679100000 + i * 5000 });
      assert.equal(res.ok, true);
      assert.equal(res.skipped, true);
      assert.equal(res.reason, 'unchanged');
    }
    assert.deepEqual(guard.getStats(), { writesPerformed: 1, writesSkipped: 20 });

    // 实质数值变更（deltaPp 2.5 -> 3.0）-> 立即落盘
    const changedHist = new Map([['sess-1', new Map([['sess-1::turn-1', makeEntry(3.0, 200000)]])]]);
    assert.equal(taskQuota.hasTaskQuotaHistoryChanged(history, changedHist), true);
    const second = guard.persistIfChanged(filePath, changedHist, { nowMs: 1795679999000 });
    assert.equal(second.ok, true);
    assert.equal(second.skipped, false);
    assert.equal(second.writesPerformed, 2);

    // 模拟重启后从磁盘文件 seed 基线 -> 相同状态首次轮询 0 次多余写盘
    const restartedGuard = taskQuota.createTaskQuotaHistoryPersistenceGuard();
    assert.equal(restartedGuard.seedFromFile(filePath), true);
    const afterRestart = restartedGuard.persistIfChanged(filePath, changedHist, { nowMs: 1795680000000 });
    assert.equal(afterRestart.skipped, true);
    assert.equal(afterRestart.reason, 'unchanged');
    assert.equal(restartedGuard.getStats().writesPerformed, 0);

    // 写入失败不污染基线指纹，下一次可正常重试落盘
    let failOnce = true;
    const retryGuard = taskQuota.createTaskQuotaHistoryPersistenceGuard();
    const failed = retryGuard.persistIfChanged(filePath, changedHist, {
      writeFn: () => (failOnce ? (failOnce = false, { ok: false, reason: 'disk_busy' }) : { ok: true })
    });
    assert.equal(failed.ok, false);
    const retried = retryGuard.persistIfChanged(filePath, changedHist, {
      writeFn: () => ({ ok: true })
    });
    assert.equal(retried.ok, true);
    assert.equal(retried.skipped, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W3-D-3: 后端下一句预测并发相同上下文 Single-Flight 仅发 1 次底层请求 + 有界 LRU 命中 0 请求秒返', async () => {
  nextPrompt.resetNextPromptCacheForTest();
  let underlyingCalls = 0;
  let releaseGate = null;

  const generateFn = async () => {
    underlyingCalls += 1;
    await new Promise(resolve => { releaseGate = resolve; });
    return {
      ok: true,
      transport: 'mock_backend',
      model: 'gemini-3-flash',
      rawText: '把回归测试结果和提交哈希整理汇报一下',
      latencyMs: 38
    };
  };

  const baseInput = {
    cascadeId: 'conv-w3d-sf-1',
    turnId: 'turn-1',
    turns: [
      { role: 'user', sourceType: 'user', text: '帮我加速大时间窗查询并加上去重缓存', status: 'completed' },
      { role: 'assistant', sourceType: 'assistant', text: '已完成全部代码优化并通过本地构建验证。', status: 'completed' }
    ]
  };

  // 1) 5 个并发请求携带完全相同上下文 + model + lang -> Single-Flight 合并，底层严格仅发 1 次
  const concurrentPromises = [
    nextPrompt.predictNextPromptAsync({ ...baseInput, turnId: 'turn-a' }, { model: 'gemini-3-flash', generateFn }),
    nextPrompt.predictNextPromptAsync({ ...baseInput, turnId: 'turn-b' }, { model: 'gemini-3-flash', generateFn }),
    nextPrompt.predictNextPromptAsync({ ...baseInput, turnId: 'turn-c' }, { model: 'gemini-3-flash', generateFn }),
    nextPrompt.predictNextPromptAsync({ ...baseInput, turnId: 'turn-d' }, { model: 'gemini-3-flash', generateFn }),
    nextPrompt.predictNextPromptAsync({ ...baseInput, turnId: 'turn-e' }, { model: 'gemini-3-flash', generateFn })
  ];

  // 等待进入 generateFn
  await new Promise(r => setTimeout(r, 10));
  assert.equal(underlyingCalls, 1, '并发 5 个相同签名请求底层必须只发 1 次');
  releaseGate();

  const results = await Promise.all(concurrentPromises);
  assert.equal(underlyingCalls, 1);
  for (const r of results) {
    assert.equal(r.ok, true);
    assert.equal(r.suggestion, '把回归测试结果和提交哈希整理汇报一下');
  }
  assert.equal(results[0].requestCount, 1);
  for (let i = 1; i < results.length; i++) {
    assert.equal(results[i].singleFlightHit, true);
    assert.equal(results[i].requestCount, 0);
  }

  // 2) 后续再次请求相同上下文 -> 命中 LRU，0 请求、0ms 秒返
  const lruRes = await nextPrompt.predictNextPromptAsync(
    { ...baseInput, turnId: 'turn-after' },
    {
      model: 'gemini-3-flash',
      generateFn: () => { throw new Error('命中 LRU 时绝不能发起底层请求'); }
    }
  );
  assert.equal(lruRes.ok, true);
  assert.equal(lruRes.cacheHit, true);
  assert.equal(lruRes.requestCount, 0);
  assert.equal(lruRes.latencyMs, 0);
  assert.equal(lruRes.suggestion, '把回归测试结果和提交哈希整理汇报一下');

  // 3) 切换 model 维度 -> 签名不同，不串缓存
  let diffModelCalls = 0;
  const otherModelRes = await nextPrompt.predictNextPromptAsync(baseInput, {
    model: 'gemini-4-neon',
    generateFn: async () => {
      diffModelCalls += 1;
      return { ok: true, transport: 'mock_backend', model: 'gemini-4-neon', rawText: '顺便跑一下 i18n 严格校验', latencyMs: 12 };
    }
  });
  assert.equal(diffModelCalls, 1);
  assert.equal(otherModelRes.suggestion, '顺便跑一下 i18n 严格校验');

  // 4) LRU 有界容量淘汰验证（上限 2 条，写入第 3 条后第 1 条被淘汰）
  nextPrompt.resetNextPromptCacheForTest();
  let seqCalls = 0;
  const fastGen = async (_p, _c, o) => {
    seqCalls += 1;
    return { ok: true, transport: 'mock', model: o.model || 'gemini-3-flash', rawText: `检查第 ${seqCalls} 项验证结果`, latencyMs: 5 };
  };
  for (let i = 1; i <= 3; i++) {
    await nextPrompt.predictNextPromptAsync({
      cascadeId: `c-${i}`,
      turns: [
        { role: 'user', sourceType: 'user', text: `问题 ${i}`, status: 'completed' },
        { role: 'assistant', sourceType: 'assistant', text: `已完成回答 ${i}`, status: 'completed' }
      ]
    }, { cacheMaxEntries: 2, generateFn: fastGen });
  }
  assert.equal(nextPrompt.getNextPromptCacheStats().size, 2, 'LRU 容量必须严格封顶');
  nextPrompt.resetNextPromptCacheForTest();
});

test('W3-D-4: 渲染端 Single-Flight + LRU 秒返、GPU 合成层微入场、prefers-reduced-motion 与用户输入首字 0ms 瞬时消隐零残留', async () => {
  const rendererSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');
  const nextPromptSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js'), 'utf8');

  // 静态护栏：无亮紫色硬编码、无 font-weight >= 600、无禁用词、仅 GPU 合成层属性
  assert.doesNotMatch(nextPromptSrc, /#(?:a855f7|c084fc|9333ea|d946ef|bf00ff|ff00ff)/i);
  assert.doesNotMatch(nextPromptSrc, /font-weight\s*:\s*(?:[6-9]\d\d|bold)/i);
  assert.doesNotMatch(nextPromptSrc, /\u9a7e\u9a76\u8231|\u5168\u666f\u9a7e\u9a76\u8231|cock\x70it|\u5723\u8bde/i);
  assert.match(nextPromptSrc, /prefers-reduced-motion:\s*reduce/);
  assert.match(nextPromptSrc, /translate3d\(0,\s*3px,\s*0\)/);
  assert.match(nextPromptSrc, /\.ag-np-dismissed/);

  function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      children: [],
      childNodes: [],
      hidden: false,
      disabled: false,
      isConnected: true,
      textContent: '',
      value: undefined,
      parentElement: null,
      style: { display: '', opacity: '', visibility: '', setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        contains: c => classes.has(c)
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = el; el.children.push(c); el.childNodes.push(c); return c; },
      replaceChildren(...items) { el.children = []; el.childNodes = []; items.forEach(x => el.appendChild(x)); },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getBoundingClientRect() { return { left: 100, top: 100, width: 320, height: 32, right: 420, bottom: 132 }; },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter(x => x !== el);
          el.parentElement.childNodes = el.parentElement.childNodes.filter(x => x !== el);
        }
        el.parentElement = null;
      },
      closest(sel) {
        if (sel.includes('.surface-composer') && classes.has('surface-composer')) return el;
        if (sel.includes('[data-cascade-id]') && attrs.has('data-cascade-id')) return el;
        return el.parentElement?.closest?.(sel) || null;
      },
      querySelectorAll(sel) {
        const out = [];
        for (const ch of el.children) {
          if (sel.includes('.surface-composer') && ch.classList?.contains?.('surface-composer')) out.push(ch);
          if (sel.includes('[data-lexical-editor="true"]') && ch.getAttribute?.('data-lexical-editor') === 'true') out.push(ch);
          if (sel.includes('[data-ag-next-prompt-ghost]') && ch.getAttribute?.('data-ag-next-prompt-ghost') === 'true') out.push(ch);
          out.push(...ch.querySelectorAll(sel));
        }
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) { for (const fn of (listeners.get(ev.type) || [])) fn(ev); },
      focus() {}
    };
    return el;
  }

  const head = makeEl('HEAD');
  const body = makeEl('BODY');
  const doc = makeEl('HTML');
  doc.appendChild(head);
  doc.appendChild(body);
  const conv = makeEl('DIV');
  conv.setAttribute('data-cascade-id', 'dddddddd-dddd-dddd-dddd-dddddddddddd');
  const comp = makeEl('DIV');
  comp.classList.add('surface-composer');
  const editor = makeEl('DIV');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  comp.appendChild(editor);
  conv.appendChild(comp);
  body.appendChild(conv);

  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let reducedMotion = false;
  let rafQueue = [];
  let predictRpcCount = 0;
  let resolveRpc = null;

  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/dddddddd-dddd-dddd-dddd-dddddddddddd' },
    document: {
      head,
      body,
      documentElement: doc,
      hidden: false,
      activeElement: editor,
      createElement: t => makeEl(t),
      getElementById: id => head.children.find(c => c.id === id) || doc.children.find(c => c.id === id) || null,
      querySelector: sel => {
        if (sel.includes('stop-button') || sel.includes('approval') || sel.includes('alertdialog')) return null;
        if (sel.includes('.surface-composer')) return comp;
        return null;
      },
      querySelectorAll: sel => (sel.includes('.surface-composer') ? [comp] : []),
      addEventListener: (t, fn) => { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
      removeEventListener: (t, fn) => docListeners.get(t)?.delete(fn),
      dispatchEvent: ev => { for (const fn of (docListeners.get(ev.type) || [])) fn(ev); }
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test' },
      matchMedia: () => ({ matches: reducedMotion }),
      addEventListener: (t, fn) => { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
      removeEventListener: (t, fn) => winListeners.get(t)?.delete(fn),
      dispatchEvent: ev => { for (const fn of (winListeners.get(ev.type) || [])) fn(ev); },
      contextMeterAPI: {
        scan: () => new Promise(() => {}),
        predictNextPrompt: () => new Promise(resolve => {
          predictRpcCount += 1;
          resolveRpc = resolve;
        })
      }
    },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: id => { if (rafQueue[id - 1]) rafQueue[id - 1] = null; },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: () => new Promise(() => {})
  };
  let first = true;
  sandbox.document.createElement = (t) => {
    if (first) {
      first = false;
      const host = makeEl('DIV');
      host.attachShadow = () => ({
        innerHTML: '',
        getElementById: id => {
          if (!elements.has(id)) {
            const d = makeEl('DIV');
            d.id = id;
            elements.set(id, d);
          }
          return elements.get(id);
        }
      });
      return host;
    }
    return makeEl(t);
  };

  vm.createContext(sandbox);
  vm.runInContext(rendererSrc, sandbox);
  const api = sandbox.__AGContextMeter;
  try {
    api.setNextPromptEnabledForTest(true);
    const sameTurns = [
      { role: 'user', text: '把这几个模块性能优化并写完单测' },
      { role: 'assistant', text: '全部优化与测试已完成。' }
    ];

    // 1) 前端并发 2 次相同上下文预测（模拟焦点抖动）-> Single-Flight 仅发 1 次底层 IPC
    const p1 = api.maybeRequestNextPromptForTest({
      routeId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      composer: comp,
      turnKey: 'sf-turn-1',
      turns: sameTurns
    });
    const p2 = api.maybeRequestNextPromptForTest({
      routeId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      composer: comp,
      turnKey: 'sf-turn-2',
      turns: sameTurns
    });
    assert.equal(predictRpcCount, 1, '前端并发相同上下文必须合并为 1 次底层请求');
    resolveRpc({ ok: true, suggestion: '帮我提交到当前分支并贴出 commit hash', model: 'gemini-3-flash' });
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.stale, true);
    assert.equal(r2.ok, true);
    assert.equal(r2.singleFlightHit, true);
    assert.equal(r2.suggestion, '帮我提交到当前分支并贴出 commit hash');

    const ghost = comp.querySelector('[data-ag-next-prompt-ghost]');
    assert.ok(ghost, '必须挂载幽灵节点');
    // 入场初始处于 ag-np-entering，下一帧 rAF 切为 ag-np-visible（GPU 合成层平滑过渡）
    assert.equal(ghost.classList.contains('ag-np-entering'), true);
    assert.equal(ghost.classList.contains('ag-np-visible'), false);
    const pendingRaf = rafQueue.splice(0);
    for (const fn of pendingRaf) fn?.();
    assert.equal(ghost.classList.contains('ag-np-entering'), false);
    assert.equal(ghost.classList.contains('ag-np-visible'), true);

    // 2) 用户输入首字（keydown 可打印字符）0ms 瞬时消隐零残留
    sandbox.window.dispatchEvent({ type: 'keydown', key: 'a', target: editor, ctrlKey: false, metaKey: false, altKey: false });
    assert.equal(ghost.hidden, true, '用户输入首字时幽灵字必须 0ms 立即隐藏');
    assert.equal(ghost.classList.contains('ag-np-dismissed'), true, '必须进入无过渡瞬时消隐态 ag-np-dismissed');
    assert.equal(ghost.classList.contains('ag-np-visible'), false);
    assert.equal(api.getNextPromptStateForTest().suggestion, '', '建议正文必须立即清空零残留');

    // 3) 再次触发相同上下文 -> 命中前端 LRU 缓存，0ms 0 请求秒返；同时测试 prefers-reduced-motion 直达 visible
    reducedMotion = true;
    const lruHit = await api.maybeRequestNextPromptForTest({
      routeId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      composer: comp,
      turnKey: 'sf-turn-3',
      turns: sameTurns
    });
    assert.equal(predictRpcCount, 1, '命中前端 LRU 后底层请求数仍应保持 1');
    assert.equal(lruHit.cacheHit, true);
    assert.equal(lruHit.requestCount, 0);
    assert.equal(ghost.hidden, false);
    assert.equal(ghost.classList.contains('ag-np-entering'), false, 'reduced-motion 模式下不走 entering 过渡帧');
    assert.equal(ghost.classList.contains('ag-np-visible'), true);

    // 4) beforeinput 插入首字（兼容语音听写/粘贴首字）0ms 瞬时消隐零残留
    sandbox.document.dispatchEvent({ type: 'beforeinput', inputType: 'insertText', data: '你', target: editor });
    assert.equal(ghost.hidden, true, 'beforeinput 首字出现时必须 0ms 瞬时消隐');
    assert.equal(ghost.classList.contains('ag-np-dismissed'), true);
    assert.equal(api.getNextPromptStateForTest().suggestion, '');
  } finally {
    api.dispose();
  }
});
