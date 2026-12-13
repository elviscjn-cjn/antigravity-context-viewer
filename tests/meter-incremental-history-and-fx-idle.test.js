'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const collector = require('../lib/meter-collector');
const typingFxMod = require('../src/renderer/typing-prediction-fx');
const composerGlowMod = require('../src/renderer/composer-glow');

test('持久化 transcript 单文件增量缓存：Worker 重启后仅变动 1 个会话时不重读其余 99 个 transcript.jsonl', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tr-disk-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const agDir = path.join(root, '.gemini', 'antigravity');
  const brainDir = path.join(agDir, 'brain');
  fs.mkdirSync(brainDir, { recursive: true });
  const baseTs = Date.UTC(2026, 11, 2, 10, 0, 0);

  for (let i = 0; i < 100; i++) {
    const cid = `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`;
    const logDir = path.join(brainDir, cid, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), JSON.stringify({
      type: 'MODEL_RESPONSE',
      responseId: `tr_call_${i}`,
      created_at: new Date(baseTs + i * 1000).toISOString(),
      chatModel: {
        model: 'MODEL_PLACEHOLDER_M26',
        usage: { inputTokens: 300, cacheReadTokens: 600, outputTokens: 100 }
      }
    }) + '\n', 'utf8');
  }

  collector.resetTokenHistoryMemoryCacheForTest();
  const prevState = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = agDir;
  t.after(() => {
    if (prevState === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevState;
    collector.resetTokenHistoryMemoryCacheForTest();
  });

  // 首次冷扫描建立磁盘单文件增量缓存
  const first = await collector.collectTokenHistoryAsync({ agDir, force: true, hostFetcher: async () => null });
  assert.equal(first.summary.grandTotalTokens, 100 * 1000);

  // 仅修改第 0 个会话，然后清空全部内存缓存模拟 Worker 重启
  const targetTr = path.join(brainDir, '44444444-4444-4444-8444-000000000000', '.system_generated', 'logs', 'transcript.jsonl');
  fs.appendFileSync(targetTr, JSON.stringify({
    type: 'MODEL_RESPONSE',
    responseId: 'tr_call_new_extra',
    created_at: new Date(baseTs + 200000).toISOString(),
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M26',
      usage: { inputTokens: 400, cacheReadTokens: 0, outputTokens: 100 }
    }
  }) + '\n', 'utf8');

  collector.resetTokenHistoryMemoryCacheForTest();
  if (collector.transcriptFileCache && typeof collector.transcriptFileCache.clear === 'function') {
    collector.transcriptFileCache.clear();
  }

  assert.equal(typeof collector.getIncrementalReadStats, 'function', '应导出 getIncrementalReadStats');
  const statsBefore = collector.getIncrementalReadStats();
  const second = await collector.collectTokenHistoryAsync({ agDir, force: false, hostFetcher: async () => null });
  const statsAfter = collector.getIncrementalReadStats();

  assert.equal(second.summary.grandTotalTokens, 100 * 1000 + 500, '新增调用应被精确统计');
  const fullReads = (statsAfter.fullReads || 0) - (statsBefore.fullReads || 0);
  const diskCacheHits = (statsAfter.transcriptDiskCacheHits || 0) - (statsBefore.transcriptDiskCacheHits || 0);
  assert.ok(
    diskCacheHits >= 99 && fullReads <= 1,
    `仅 1 个会话变化且清空内存缓存后，其余 99 个应命中磁盘单文件缓存，实际 diskCacheHits=${diskCacheHits}, fullReads=${fullReads}`
  );
});

test('typing-prediction-fx: 稳态停帧后重复收到同坐标 selectionchange/DOM 变动不反复唤醒重画', () => {
  let now = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx2d = {
    save: noop, restore: noop, clearRect: noop, setTransform: noop,
    translate: noop, scale: noop, rotate: noop, rect: noop, ellipse: noop, clip: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, arc: noop, roundRect: noop, fill: noop, stroke: noop, fillRect: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad
  };

  function mkEl(tag, doc) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc,
      parentElement: null, parentNode: null, children, hidden: false, isConnected: true,
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      classList: { add: noop, remove: noop, contains: () => false },
      getAttribute: k => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: k => attrs.delete(k),
      hasAttribute: k => attrs.has(k),
      appendChild(c) { c.parentElement = el; c.parentNode = el; children.push(c); return c; },
      remove() { el.isConnected = false; },
      addEventListener(e, fn) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e).add(fn); },
      removeEventListener(e, fn) { listeners.get(e)?.delete(fn); },
      dispatchEvent(ev) { const s = listeners.get(ev.type); if (s) for (const fn of Array.from(s)) fn(ev); },
      querySelector: () => null, querySelectorAll: () => [], closest: () => null,
      contains: n => n === el || children.includes(n),
      getBoundingClientRect: () => ({ left: 100, top: 600, width: 640, height: 120, right: 740, bottom: 720 }),
      getContext: () => mockCtx2d
    };
    return el;
  }

  const doc = {
    hidden: false, visibilityState: 'visible', listeners: new Map(),
    createElement(t) { return mkEl(t, doc); },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: (sel) => (String(sel || '').includes('contenteditable') ? [editorEl] : []),
    addEventListener(e, fn) { if (!this.listeners.has(e)) this.listeners.set(e, new Set()); this.listeners.get(e).add(fn); },
    removeEventListener(e, fn) { this.listeners.get(e)?.delete(fn); },
    dispatchEvent(ev) { const s = this.listeners.get(ev.type); if (s) for (const fn of Array.from(s)) fn(ev); }
  };
  doc.head = mkEl('head', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement = mkEl('html', doc);
  const hostParent = mkEl('div', doc);
  const editorEl = mkEl('div', doc);
  editorEl.setAttribute('contenteditable', 'true');
  editorEl.isContentEditable = true;
  hostParent.appendChild(editorEl);
  doc.body.appendChild(hostParent);
  doc.activeElement = editorEl;

  const win = {
    document: doc, devicePixelRatio: 1, innerWidth: 1920, innerHeight: 1080, screenX: 0, screenY: 0,
    performance: { now: () => now },
    getComputedStyle: () => ({ position: 'relative', display: 'block', visibility: 'visible', opacity: '1', fontSize: '14px', lineHeight: '21px' }),
    getSelection: () => ({
      rangeCount: 1, isCollapsed: true, anchorNode: editorEl, focusNode: editorEl,
      getRangeAt: () => ({
        collapsed: true, startContainer: editorEl, startOffset: 0,
        cloneRange: () => ({
          getClientRects: () => [{ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 }],
          getBoundingClientRect: () => ({ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 })
        }),
        getClientRects: () => [{ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 }],
        getBoundingClientRect: () => ({ left: 140, top: 620, width: 2, height: 21, right: 142, bottom: 641 })
      })
    }),
    requestAnimationFrame(cb) { const id = nextRafId++; rafQueue.set(id, cb); return id; },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout, clearTimeout, addEventListener: noop, removeEventListener: noop
  };
  doc.defaultView = win;

  const ctrl = typingFxMod.createTypingPredictionFxController({
    document: doc, window: win,
    initialConfig: { enabled: true, triggerMode: 'always', particleDensity: 0 },
    watchDocumentMutations: false
  });
  ctrl.start();
  editorEl.dispatchEvent({ type: 'focus' });

  for (let i = 0; i < 60; i++) {
    now += 16;
    const p = Array.from(rafQueue.entries()); rafQueue.clear();
    for (const [, cb] of p) cb(now);
  }
  const settled = ctrl.getMetrics();
  const instBefore = settled.instances?.[0] || {};
  assert.equal(settled.activeRafCount, 0);
  const framesAtRest = instBefore.framesRendered || 0;

  // 连续触发 10 次同坐标 syncTargets / 编辑器 focus 复检（光标与预测完全未变）
  for (let i = 0; i < 10; i++) {
    editorEl.dispatchEvent({ type: 'focus' });
    now += 32;
    const p = Array.from(rafQueue.entries()); rafQueue.clear();
    for (const [, cb] of p) cb(now);
  }
  const afterNoopEvents = ctrl.getMetrics();
  const instAfter = afterNoopEvents.instances?.[0] || {};
  assert.equal(afterNoopEvents.activeRafCount, 0, '同坐标 refresh 不应唤醒 rAF 循环');
  assert.equal(
    instAfter.framesRendered || 0,
    framesAtRest,
    `稳态同坐标事件不应触发额外重绘，实际多了 ${(instAfter.framesRendered || 0) - framesAtRest} 帧`
  );
  ctrl.dispose();
});

test('composer-glow 稳态强制用低频 timer 杜绝 500Hz 空转 rAF，且 main.js 对 speedRecords 独立缓存', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /cachedSpeedModelTriples/, 'getKnownModelProducts 应对 speedRecords 做独立去重缓存');

  const glowSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'composer-glow.js'), 'utf8');
  assert.match(glowSrc, /COMPOSER_GLOW_IDLE_INTERVAL_MS/, 'composer-glow 应支持空闲稳态深度降频间隔');
  assert.match(glowSrc, /useSteadyThrottleTimer/, 'composer-glow 应在真实浏览器稳态下主动走 setTimeout 避免高刷空转 rAF');
});
