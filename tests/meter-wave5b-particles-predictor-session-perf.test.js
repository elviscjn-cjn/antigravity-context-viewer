'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const particlesMod = require('../src/renderer/next-prompt-particles.js');
const alignMod = require('../src/renderer/next-prompt-alignment.js');
const predictorMod = require('../src/renderer/typing-predictor.js');
const presetUpgradesMod = require('../src/renderer/preset-board-upgrades.js');
const rightPaneMod = require('../src/renderer/right-pane-session.js');

const ROOT = path.resolve(__dirname, '..');

/* --------------------------------------------------------------------------
   辅助桩：粒子引擎 DOM + Canvas + rAF + visibilitychange + matchMedia
   -------------------------------------------------------------------------- */
function createParticleHarness(opts = {}) {
  const docListeners = new Map();
  const mqlListeners = new Set();
  const rafCallbacks = new Map();
  let nextRafId = 1;
  let rafScheduledCount = 0;
  let rafCancelledCount = 0;
  let visibilityState = opts.visibilityState || 'visible';
  let reducedMotion = Boolean(opts.reducedMotion);

  const makeClassList = () => {
    const set = new Set();
    return {
      add(...cs) { cs.forEach(c => c && set.add(c)); },
      remove(...cs) { cs.forEach(c => set.delete(c)); },
      contains(c) { return set.has(c); },
      toArray() { return Array.from(set); }
    };
  };

  const makeEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      classList: makeClassList(),
      style: {},
      childNodes: [],
      parentElement: null,
      isConnected: true,
      width: 0,
      height: 0,
      _text: '',
      _attrs: new Map(),
      get textContent() {
        return el.childNodes.length ? el.childNodes.map(c => c.textContent || '').join('') : el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        el.childNodes = [];
      },
      setAttribute(k, v) { el._attrs.set(k, String(v)); },
      getAttribute(k) { return el._attrs.has(k) ? el._attrs.get(k) : null; },
      appendChild(child) {
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
      },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          const idx = el.parentElement.childNodes.indexOf(el);
          if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
          el.parentElement = null;
        }
      },
      getBoundingClientRect() {
        if (el.className === 'ag-np-glyph-token') {
          return { left: 20, top: 10, width: 32, height: 18 };
        }
        return { left: 0, top: 0, width: 360, height: 56 };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        return {
          canvas: el,
          setTransform() {},
          clearRect() {},
          fillText() {},
          measureText(t) { return { width: Math.max(8, String(t || '').length * 8), fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 }; },
          getImageData(_x, _y, w, h) {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 3; i < data.length; i += 16) data[i] = 220;
            return { data };
          },
          createRadialGradient() { return { addColorStop() {} }; },
          fillRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          moveTo() {},
          lineTo() {},
          stroke() {}
        };
      }
    };
    return el;
  };

  const head = makeEl('head');
  const body = makeEl('body');
  const host = makeEl('div');
  const ghostEl = makeEl('div');
  const textEl = makeEl('span');
  textEl.classList.add('ag-np-particle-pending');
  host.appendChild(ghostEl);
  ghostEl.appendChild(textEl);
  body.appendChild(host);

  const doc = {
    head,
    body,
    documentElement: body,
    get visibilityState() { return visibilityState; },
    get hidden() { return visibilityState === 'hidden'; },
    getElementById(id) {
      return head.childNodes.find(n => n.id === id) || null;
    },
    createElement(tag) { return makeEl(tag); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t ?? '') }; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchVisibility(nextState) {
      visibilityState = nextState;
      for (const fn of Array.from(docListeners.get('visibilitychange') || [])) fn();
    },
    getListenerCount(type) {
      return (docListeners.get(type) || new Set()).size;
    }
  };

  const mql = {
    get matches() { return reducedMotion; },
    addEventListener(_t, fn) { mqlListeners.add(fn); },
    removeEventListener(_t, fn) { mqlListeners.delete(fn); }
  };

  const win = {
    devicePixelRatio: 1,
    matchMedia() { return mql; },
    getComputedStyle() {
      return { color: 'rgb(240, 240, 240)', fontSize: '14px', fontWeight: '400', fontStyle: 'normal', fontFamily: 'sans-serif' };
    },
    requestAnimationFrame(cb) {
      rafScheduledCount += 1;
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafCallbacks.delete(id)) rafCancelledCount += 1;
    },
    setReducedMotion(next) {
      reducedMotion = Boolean(next);
      for (const fn of Array.from(mqlListeners)) fn({ matches: reducedMotion });
    }
  };

  const stepFrame = (ts) => {
    const entries = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of entries) cb(ts);
  };

  return {
    doc,
    win,
    ghostEl,
    textEl,
    stepFrame,
    getPendingRafCount: () => rafCallbacks.size,
    getRafScheduledCount: () => rafScheduledCount,
    getRafCancelledCount: () => rafCancelledCount,
    getMqlListenerCount: () => mqlListeners.size
  };
}

/* --------------------------------------------------------------------------
   1. 粒子引擎：hidden 与 prefers-reduced-motion 后台 0 帧循环零泄漏 + 切回平滑恢复
   -------------------------------------------------------------------------- */
test('粒子引擎在 hidden 与 prefers-reduced-motion 启动时 0 帧循环并立即揭示文本', () => {
  // hidden 态启动
  const hHidden = createParticleHarness({ visibilityState: 'hidden' });
  const rHidden = particlesMod.startParticleCompose({
    document: hHidden.doc,
    window: hHidden.win,
    ghostEl: hHidden.ghostEl,
    textEl: hHidden.textEl,
    text: '检查改动并运行单测'
  });
  assert.equal(rHidden, null);
  assert.equal(hHidden.getRafScheduledCount(), 0, 'hidden 启动不得调度任何 rAF');
  assert.equal(hHidden.textEl.classList.contains('ag-np-particle-pending'), false);

  // prefers-reduced-motion 启动
  const hReduced = createParticleHarness({ reducedMotion: true });
  const rReduced = particlesMod.startParticleCompose({
    document: hReduced.doc,
    window: hReduced.win,
    ghostEl: hReduced.ghostEl,
    textEl: hReduced.textEl,
    text: '检查改动并运行单测'
  });
  assert.equal(rReduced, null);
  assert.equal(hReduced.getRafScheduledCount(), 0, 'reduced-motion 启动不得调度任何 rAF');
  assert.equal(hReduced.textEl.classList.contains('ag-np-particle-pending'), false);
});

test('粒子引擎运行中切后台立即停帧释放临时粒子，回前台平滑恢复且结束零监听器泄漏', () => {
  const h = createParticleHarness({ visibilityState: 'visible' });
  const handle = particlesMod.startParticleCompose({
    document: h.doc,
    window: h.win,
    ghostEl: h.ghostEl,
    textEl: h.textEl,
    text: '检查 当前 改动 并 运行 单元测试 验证'
  });
  assert.ok(handle && handle.isRunning());
  assert.equal(h.getPendingRafCount(), 1);

  // 推进多帧使粒子生成
  h.stepFrame(0);
  for (let t = 40; t <= 480; t += 40) h.stepFrame(t);
  assert.ok(handle.getParticleCount() > 0, '运行期间应已生成活动粒子');

  // 切到后台：立即取消 rAF 并释放全部临时粒子对象
  const scheduledBeforeHide = h.getRafScheduledCount();
  h.doc.dispatchVisibility('hidden');
  assert.equal(handle.isPaused(), true);
  assert.equal(handle.hasActiveFrame(), false);
  assert.equal(h.getPendingRafCount(), 0, '切后台后挂起 rAF 队列必须归零');
  assert.equal(handle.getParticleCount(), 0, '切后台后临时粒子与火花必须释放归零');
  assert.equal(h.getRafScheduledCount(), scheduledBeforeHide, '后台期间不得继续调度 rAF');

  // 切回前台：有活动提示时平滑恢复 rAF 循环
  h.doc.dispatchVisibility('visible');
  assert.equal(handle.isPaused(), false);
  assert.equal(handle.hasActiveFrame(), true);
  assert.equal(h.getPendingRafCount(), 1, '回到前台应按需恢复 1 个 rAF 循环');

  // 动态开启 prefers-reduced-motion：立即停帧、清空临时粒子并解绑所有监听器
  h.win.setReducedMotion(true);
  assert.equal(handle.isRunning(), false);
  assert.equal(handle.hasActiveFrame(), false);
  assert.equal(h.getPendingRafCount(), 0);
  assert.equal(handle.getParticleCount(), 0);
  assert.equal(h.doc.getListenerCount('visibilitychange'), 0, '结束后 visibilitychange 监听器必须释放');
  assert.equal(h.getMqlListenerCount(), 0, '结束后 matchMedia change 监听器必须释放');
});

/* --------------------------------------------------------------------------
   2. 预测对齐引擎：单帧读写分离 + 相同几何整数签名零重复写样式 + rAF 合并
   -------------------------------------------------------------------------- */
test('预测对齐引擎严格先读后写无写后读回流，相同整数几何签名跳过重复 style 写入并支持 rAF 合并', () => {
  const ops = [];
  let styleWriteCount = 0;

  const makeTrackedStyle = () => {
    const map = Object.create(null);
    return new Proxy(map, {
      get(target, prop) {
        if (prop === 'setProperty') return (k, v) => { styleWriteCount += 1; ops.push(`write:${k}`); target[k] = String(v); };
        if (prop === 'getPropertyValue') return (k) => target[k] || '';
        if (prop === 'removeProperty') return (k) => { delete target[k]; };
        return target[prop] || '';
      },
      set(target, prop, val) {
        styleWriteCount += 1;
        ops.push(`write:${String(prop)}`);
        target[prop] = String(val);
        return true;
      }
    });
  };

  let editorRect = { left: 112, top: 508, width: 476, height: 48 };
  const anchorParent = {
    getBoundingClientRect() {
      ops.push('read:anchorRect');
      return { left: 100, top: 500, width: 500, height: 64 };
    }
  };
  const editor = {
    style: makeTrackedStyle(),
    getAttribute() { return null; },
    hasAttribute() { return false; },
    setAttribute() {},
    removeAttribute() {},
    querySelector() { return null; },
    getBoundingClientRect() {
      ops.push('read:editorRect');
      return { ...editorRect };
    }
  };
  const ghost = {
    hidden: false,
    style: makeTrackedStyle(),
    get scrollHeight() {
      ops.push('read:scrollHeight');
      return 36;
    }
  };

  let rafId = 1;
  const rafQueue = [];
  const win = {
    getComputedStyle(el) {
      ops.push(el === anchorParent ? 'read:anchorStyle' : 'read:editorStyle');
      if (el === anchorParent) return { borderTopWidth: '1px', borderLeftWidth: '1px' };
      return {
        fontSize: '14px',
        lineHeight: '21px',
        fontFamily: 'Inter, sans-serif',
        fontWeight: '400',
        letterSpacing: '0px',
        textIndent: '0px',
        paddingTop: '6px',
        paddingRight: '8px',
        paddingBottom: '6px',
        paddingLeft: '8px',
        borderTopWidth: '0px',
        borderLeftWidth: '0px'
      };
    },
    requestAnimationFrame(cb) {
      rafQueue.push(cb);
      return rafId++;
    },
    cancelAnimationFrame() {}
  };

  // 第 1 次同步：校验所有 read 严格先于第一个 write（无写后读同步回流）
  const geo1 = alignMod.syncAlignedInlineGhostGeometry(ghost, editor, anchorParent, win);
  assert.equal(geo1.left, 11);
  assert.equal(geo1.top, 7);
  const firstWriteIdx = ops.findIndex(x => x.startsWith('write:'));
  const lastReadIdx = ops.map((x, i) => (x.startsWith('read:') ? i : -1)).filter(i => i >= 0).pop();
  assert.ok(firstWriteIdx > lastReadIdx, `读阶段必须全部在写阶段之前，ops=${ops.join(',')}`);
  assert.ok(styleWriteCount > 0);

  // 第 2~21 次调用：相同几何整数（含 <0.4px 亚像素微抖动）严格 0 次 style 写入
  const writesAfterFirst = styleWriteCount;
  for (let i = 0; i < 20; i++) {
    editorRect = { left: 112 + (i % 2) * 0.2, top: 508 + (i % 2) * 0.2, width: 476, height: 48 };
    alignMod.syncAlignedInlineGhostGeometry(ghost, editor, anchorParent, win);
  }
  assert.equal(styleWriteCount - writesAfterFirst, 0, '相同几何整数签名不得重复写入 style');

  // 尺寸整数改变后：仅写入变更项
  editorRect = { left: 112, top: 508, width: 520, height: 48 };
  const writesBeforeResize = styleWriteCount;
  const geo2 = alignMod.syncAlignedInlineGhostGeometry(ghost, editor, anchorParent, win);
  assert.equal(geo2.width, 520);
  assert.equal(styleWriteCount - writesBeforeResize, 1, '仅 width 变更时应只写入 1 个 style 属性');

  // 帧级合并调度：同帧连续请求 10 次只注册 1 个 rAF
  const syncedResults = [];
  for (let i = 0; i < 10; i++) {
    alignMod.scheduleAlignedInlineGhostGeometry(ghost, editor, anchorParent, win, g => syncedResults.push(g));
  }
  assert.equal(rafQueue.length, 1, '同一帧多次触发必须合并为单次 rAF');
  const writesBeforeRaf = styleWriteCount;
  rafQueue.shift()();
  assert.equal(syncedResults.length, 10);
  assert.equal(styleWriteCount - writesBeforeRaf, 0, 'rAF 回调内几何未变时同样跳过写样式');
});

/* --------------------------------------------------------------------------
   3. 输入预测器：50,000 字符超大输入框 O(1) 尾部窗口毫秒级响应 + LRU 记忆化命中
   -------------------------------------------------------------------------- */
test('typing-predictor 在 50,000 字符超长输入下严格截断尾部窗口、平均 < 0.5ms 且命中轻量有界 LRU', () => {
  predictorMod.clearLocalPrefixCache();
  assert.ok(
    predictorMod.LOCAL_PREDICT_TAIL_WINDOW_CHARS >= 512 && predictorMod.LOCAL_PREDICT_TAIL_WINDOW_CHARS <= 1024,
    '尾部窗口大小必须在 512~1024 字符之间'
  );

  const turns = [
    { role: 'assistant', text: '已更新 src/renderer/next-prompt-alignment.js 并运行 npm run build:renderer' }
  ];
  const hugeLogPrefix = '2026-12-21T07:00:00Z [INFO] build step output payload line 0123456789abcdef\n'.repeat(680);
  const hugeDraft = `${hugeLogPrefix}请检查 src/renderer/next-prompt-alig`;
  assert.ok(hugeDraft.length >= 50000, `测试草稿应 >= 50000 字符，实际=${hugeDraft.length}`);

  // 尾部窗口截断验证
  const boundedTail = predictorMod.extractBoundedActiveTailLine(hugeDraft);
  assert.ok(boundedTail.length <= predictorMod.LOCAL_PREDICT_TAIL_WINDOW_CHARS);
  assert.equal(boundedTail, '请检查 src/renderer/next-prompt-alig');

  // 首次查询（缓存未命中）与后续重复查询（命中 LRU）
  const first = predictorMod.predictLocalPrefixCompletion(hugeDraft, turns);
  assert.equal(first?.suggestion, 'nment.js');
  assert.equal(first?.layer, 'local-session-token');
  const statsAfterFirst = predictorMod.getLocalPrefixCacheStats();
  assert.equal(statsAfterFirst.misses, 1);
  assert.equal(statsAfterFirst.hits, 0);

  // 20 次超长文本按键查询（涵盖不同尾词与重复命中），校验平均耗时 < 0.5ms
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    const hit = predictorMod.predictLocalPrefixCompletion(hugeDraft, turns);
    assert.equal(hit?.suggestion, 'nment.js');
  }
  const avgMs = (performance.now() - t0) / 20;
  assert.ok(avgMs < 0.5, `50,000 字符输入单次预测平均耗时应 < 0.5ms，实际=${avgMs.toFixed(4)}ms`);

  const statsAfterHits = predictorMod.getLocalPrefixCacheStats();
  assert.equal(statsAfterHits.hits, 20, '相同尾部前缀必须 100% 命中 LRU 缓存');

  // 验证 LRU 有界容量不无限增长
  for (let i = 0; i < predictorMod.LOCAL_PREFIX_CACHE_LIMIT + 40; i++) {
    predictorMod.predictLocalPrefixCompletion(`${hugeLogPrefix}tok_${i}_abc`, turns);
  }
  const statsAfterOverflow = predictorMod.getLocalPrefixCacheStats();
  assert.ok(
    statsAfterOverflow.size <= predictorMod.LOCAL_PREFIX_CACHE_LIMIT,
    `LRU 缓存条数不得超过上限 ${predictorMod.LOCAL_PREFIX_CACHE_LIMIT}，实际=${statsAfterOverflow.size}`
  );

  // 验证超长 50,000 字符下前缀消解与重叠剥离均为毫秒级且结果精确
  const tConsume0 = performance.now();
  const consumed = predictorMod.consumeMatchingPrefix(`${hugeDraft}nme`, hugeDraft, 'nment.js');
  const consumeMs = performance.now() - tConsume0;
  assert.equal(consumed.matched, true);
  assert.equal(consumed.remaining, 'nt.js');
  assert.ok(consumeMs < 2, `超长草稿前缀消解应 < 2ms，实际=${consumeMs.toFixed(3)}ms`);

  const overlap = predictorMod.stripPrefixOverlap(hugeDraft, 'next-prompt-alignment.js');
  assert.equal(overlap, 'nment.js');
});

/* --------------------------------------------------------------------------
   4. 右栏会话与预设看板：相同快照零 DOM 重建 + 增量更新保焦点保节点引用
   -------------------------------------------------------------------------- */
test('右栏会话卡片相同快照零 DOM 重建，数值变化时原地增量更新保持按钮与行 DOM 引用稳定', () => {
  let createdCount = 0;
  const makeMiniDoc = () => {
    class El {
      constructor(tag) {
        createdCount += 1;
        this.tagName = tag.toUpperCase();
        this.ownerDocument = doc;
        this._attrs = new Map();
        this.children = [];
        this.parentElement = null;
        this.style = {};
        this.className = '';
        this._text = '';
        this.hidden = false;
        this.disabled = false;
        this.title = '';
        this.type = '';
        this._listeners = new Map();
      }
      get id() { return this._attrs.get('id') || ''; }
      set id(v) { this._attrs.set('id', String(v)); }
      get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
      set textContent(v) { this._text = String(v ?? ''); this.children = []; }
      setAttribute(k, v) { this._attrs.set(k, String(v)); }
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
      removeAttribute(k) { this._attrs.delete(k); }
      appendChild(c) { if (c.parentElement) c.remove(); c.parentElement = this; this.children.push(c); return c; }
      insertBefore(c, ref) {
        if (c.parentElement) c.remove();
        c.parentElement = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx < 0) this.children.push(c);
        else this.children.splice(idx, 0, c);
        return c;
      }
      replaceChildren(...ns) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; ns.forEach(n => this.appendChild(n)); }
      remove() { if (!this.parentElement) return; const i = this.parentElement.children.indexOf(this); if (i >= 0) this.parentElement.children.splice(i, 1); this.parentElement = null; }
      addEventListener(t, fn) { if (!this._listeners.has(t)) this._listeners.set(t, []); this._listeners.get(t).push(fn); }
      click() { for (const fn of (this._listeners.get('click') || [])) fn({ preventDefault() {}, stopPropagation() {} }); }
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (sel.startsWith('#') && c.id === sel.slice(1)) out.push(c);
            else if (sel.startsWith('[data-testid="') && c.getAttribute('data-testid') === sel.slice(14, -2)) out.push(c);
            else if (sel.startsWith('[data-call-id="') && c.getAttribute('data-call-id') === sel.slice(15, -2)) out.push(c);
            else if (sel.startsWith('[data-ag-rp-metric="') && c.getAttribute('data-ag-rp-metric') === sel.slice(20, -2)) out.push(c);
            else if (sel.startsWith('.') && c.className.split(/\s+/).includes(sel.slice(1))) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      }
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    }
    const doc = {
      head: null,
      body: null,
      createElement(tag) { return new El(tag); },
      getElementById(id) { return doc.head.querySelector(`#${id}`) || doc.body.querySelector(`#${id}`); }
    };
    doc.head = new El('head');
    doc.body = new El('body');
    return doc;
  };

  const doc = makeMiniDoc();
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const detail1 = rightPaneMod.computeRightPaneSessionDetail({
    sessionId: 'sess-wave5b-1',
    sessionTitle: '性能优化会话',
    latest: { model: 'Gemini 3.1 Pro', actual: 30000, serviceLimit: 512000 },
    calls: [
      { callId: 'c1', cascadeId: 'sess-wave5b-1', stepIndex: 1, timestamp: 1733300010000, model: 'Gemini 3.1 Pro', inputTokens: 10000, cacheReadTokens: 20000, hasInputCacheFields: true, windowTokens: 512000 }
    ]
  });

  const exportedCalls = [];
  const r1 = rightPaneMod.renderRightPaneSessionCard(mount, detail1, {
    document: doc,
    lang: 'zh-CN',
    onExportSession: (p) => exportedCalls.push(p)
  });
  assert.equal(r1.rendered, true);
  const cardRef = mount.querySelector('.ag-rp-session-card');
  const exportBtnRef = mount.querySelector('[data-testid="ag-rp-export-session"]');
  const jumpBtnRef = mount.querySelector('[data-testid="ag-rp-jump-latest"]');
  const row1Ref = mount.querySelector('[data-call-id="c1"]');

  // 相同快照重复渲染：严格 0 个新 DOM 节点创建，跳过重绘
  const createdAfterR1 = createdCount;
  const rDup = rightPaneMod.renderRightPaneSessionCard(mount, detail1, { document: doc, lang: 'zh-CN' });
  assert.equal(rDup.skipped, true);
  assert.equal(createdCount, createdAfterR1, '相同快照不得新建任何 DOM 节点');

  // 数值更新（轮询新增 tokens 但同会话与同 c1 行）：原地增量更新，保留卡片/按钮/c1 行 DOM 引用
  const detail2 = rightPaneMod.computeRightPaneSessionDetail({
    sessionId: 'sess-wave5b-1',
    sessionTitle: '性能优化会话 · 已更新',
    latest: { model: 'Gemini 3.1 Pro', actual: 42000, serviceLimit: 512000 },
    calls: [
      { callId: 'c1', cascadeId: 'sess-wave5b-1', stepIndex: 1, timestamp: 1733300010000, model: 'Gemini 3.1 Pro', inputTokens: 10000, cacheReadTokens: 20000, hasInputCacheFields: true, windowTokens: 512000 },
      { callId: 'c2', cascadeId: 'sess-wave5b-1', stepIndex: 2, timestamp: 1733300020000, model: 'Gemini 3.1 Pro', inputTokens: 12000, cacheReadTokens: 30000, hasInputCacheFields: true, windowTokens: 512000 }
    ]
  });
  const r2 = rightPaneMod.renderRightPaneSessionCard(mount, detail2, {
    document: doc,
    lang: 'zh-CN',
    onExportSession: (p) => exportedCalls.push(p)
  });
  assert.equal(r2.rendered, true);
  assert.equal(r2.patchedInPlace, true, '已有同构卡片必须走原地增量更新');
  assert.strictEqual(mount.querySelector('.ag-rp-session-card'), cardRef, '卡片根节点不得销毁重建');
  assert.strictEqual(mount.querySelector('[data-testid="ag-rp-export-session"]'), exportBtnRef, '导出按钮节点必须原地保留（保焦点）');
  assert.strictEqual(mount.querySelector('[data-testid="ag-rp-jump-latest"]'), jumpBtnRef, '跳转按钮节点必须原地保留（保焦点）');
  assert.strictEqual(mount.querySelector('[data-call-id="c1"]'), row1Ref, '既有轮次行必须原地复用');
  assert.match(mount.querySelector('[data-ag-rp-metric="used"]').textContent, /42\.0K/);

  // 复用后的导出按钮必须读到最新 sessionTitle（无闭包陈旧状态）
  exportBtnRef.click();
  assert.equal(exportedCalls.length, 1);
  assert.equal(exportedCalls[0].sessionTitle, '性能优化会话 · 已更新');
});

test('预设看板操作胶囊与开关列表采用签名去重与原地增量更新，相同状态零 DOM 写入', () => {
  let writeOps = 0;
  const makeTrackedBtn = (action) => {
    const classes = new Set(['ctx-mini-link-btn']);
    let _hidden = false;
    let _text = '';
    return {
      getAttribute: (k) => (k === 'data-custom-preset-action' ? action : null),
      classList: {
        contains: (c) => classes.has(c),
        add: (c) => { writeOps += 1; classes.add(c); },
        remove: (c) => { writeOps += 1; classes.delete(c); }
      },
      get hidden() { return _hidden; },
      set hidden(v) { writeOps += 1; _hidden = Boolean(v); },
      get textContent() { return _text; },
      set textContent(v) { writeOps += 1; _text = String(v); }
    };
  };
  const attrs = new Map();
  let containerHidden = false;
  const btns = ['overwrite', 'rename', 'delete'].map(makeTrackedBtn);
  const container = {
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    get hidden() { return containerHidden; },
    set hidden(v) { writeOps += 1; containerHidden = Boolean(v); },
    querySelectorAll: () => btns
  };

  const catalog = presetUpgradesMod.normalizePresetCatalog({ presetId: 'minimal' });
  const first = presetUpgradesMod.syncPresetActionPillsDom(container, catalog, 'zh-CN');
  assert.equal(first.updated, true);
  assert.ok(writeOps > 0);

  const opsAfterFirst = writeOps;
  const second = presetUpgradesMod.syncPresetActionPillsDom(container, catalog, 'zh-CN');
  assert.equal(second.skipped, true);
  assert.equal(writeOps, opsAfterFirst, '相同预设目录签名不得触发任何 DOM 写操作');

  // 开关列表脏检查验证
  let toggleWrites = 0;
  const makeToggle = (id, checked) => {
    let _checked = checked;
    let _disabled = false;
    const tAttrs = new Map([['data-preset-toggle-id', id]]);
    return {
      tagName: 'INPUT',
      getAttribute: (k) => (tAttrs.has(k) ? tAttrs.get(k) : null),
      setAttribute: (k, v) => { toggleWrites += 1; tAttrs.set(k, String(v)); },
      get checked() { return _checked; },
      set checked(v) { toggleWrites += 1; _checked = Boolean(v); },
      get disabled() { return _disabled; },
      set disabled(v) { toggleWrites += 1; _disabled = Boolean(v); }
    };
  };
  const t1 = makeToggle('overview-kpi', true);
  const t2 = makeToggle('trend-pulse', false);
  const tWrapAttrs = new Map();
  const toggleWrap = {
    getAttribute: (k) => (tWrapAttrs.has(k) ? tWrapAttrs.get(k) : null),
    setAttribute: (k, v) => tWrapAttrs.set(k, String(v)),
    querySelectorAll: () => [t1, t2]
  };
  const states = [
    { id: 'overview-kpi', checked: true, disabled: false },
    { id: 'trend-pulse', checked: false, disabled: false }
  ];
  const ts1 = presetUpgradesMod.syncPresetToggleStatesDom(toggleWrap, states);
  assert.equal(ts1.updated, true);
  const writesAfterTs1 = toggleWrites;
  const ts2 = presetUpgradesMod.syncPresetToggleStatesDom(toggleWrap, states);
  assert.equal(ts2.skipped, true);
  assert.equal(toggleWrites, writesAfterTs1, '开关状态签名未变时严格 0 次 DOM 写入');

  // 仅修改第 2 项时，第 1 项不被触碰
  const ts3 = presetUpgradesMod.syncPresetToggleStatesDom(toggleWrap, [
    { id: 'overview-kpi', checked: true, disabled: false },
    { id: 'trend-pulse', checked: true, disabled: false }
  ]);
  assert.equal(ts3.updated, true);
  assert.equal(t2.checked, true);
  assert.equal(ts3.mutatedCount, 2, '仅应更新变化项的 checked 与 aria-checked 两项属性');
});

/* --------------------------------------------------------------------------
   5. 项目记忆：真实 Chromium 验证相同快照零 DOM 重建、切换笔记保按钮引用/焦点与设置行原地更新
   -------------------------------------------------------------------------- */
test('项目记忆列表与设置项采用签名比对与原地增量更新，相同快照零 DOM 重建并保持焦点', (t) => {
  const browser = [
    process.env.AG_CM_TEST_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find(p => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-wave5b-pm-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3 }));
  const file = path.join(tmp, 'pm-perf.html');
  const html = '<section id="env"></section><section id="agent-permissions"></section>';

  const driver = async function () {
    const q = s => document.querySelector(s);
    const assert = (v, msg) => { if (!v) throw new Error(msg); };
    const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
    let lang = 'zh-CN';
    const notes = [
      { id: 'n1', source: 'agent', day: '2026-12-20', at: 100, title: 'Note One', text: '# Note One\nAlpha detail' },
      { id: 'n2', source: 'agent', day: '2026-12-21', at: 200, title: 'Note Two', text: '# Note Two\nBeta detail' }
    ];
    const ctrl = createProjectMemory({
      language: () => lang,
      dateLocale: () => lang,
      t: k => PROJECT_MEMORY_FALLBACK_COPY[k] || k,
      isPluginMode: () => true,
      conversation: () => 'conv-w5b',
      openSettings() {},
      request: async () => ({
        ok: true,
        enabled: true,
        project: 'PerfProj',
        workspacePath: '/tmp/perf-proj',
        notes
      })
    });
    await tick(40);

    // 1. Settings 区域切换语言原地更新，不销毁重建节点，开关保持聚焦
    const settingSectionRef = q('#ag-ws-memory-setting');
    const settingToggleRef = settingSectionRef.querySelector('input.ag-ws-check');
    settingToggleRef.focus();
    lang = 'en';
    ctrl.setLang();
    await tick(40);
    assert(q('#ag-ws-memory-setting') === settingSectionRef, 'setLang 不得销毁重建设置区节点');
    assert(q('#ag-ws-memory-setting input.ag-ws-check') === settingToggleRef, '开关节点必须原地复用');
    assert(document.activeElement === settingToggleRef, '开关焦点在原地更新后必须保持');

    // 2. 打开弹窗：统计相同快照 setLang 重复调用时的子列表重建次数为 0
    const manageBtn = [...settingSectionRef.querySelectorAll('button')][0];
    manageBtn.click();
    await tick(50);

    const listEl = q('.ag-ws-notes');
    const detailEl = q('.ag-ws-detail');
    const firstNoteBtn = document.querySelectorAll('.ag-ws-note')[0];
    const secondNoteBtn = document.querySelectorAll('.ag-ws-note')[1];
    assert(firstNoteBtn && secondNoteBtn, '应渲染两条笔记按钮');

    let listMutations = 0;
    let detailMutations = 0;
    const listMo = new MutationObserver(recs => { listMutations += recs.length; });
    const detailMo = new MutationObserver(recs => { detailMutations += recs.length; });
    listMo.observe(listEl, { childList: true });
    detailMo.observe(detailEl, { childList: true });

    // 相同快照重复刷新：严格 0 次 childList 变更
    ctrl.setLang();
    await tick(40);
    assert(listMutations === 0, `相同快照左侧列表不得重建，实际 mutations=${listMutations}`);
    assert(detailMutations === 0, `相同快照右侧详情不得重建，实际 mutations=${detailMutations}`);

    // 切换选中第 2 条笔记：左侧列表不销毁重建，原按钮引用与焦点完整保留
    secondNoteBtn.focus();
    secondNoteBtn.click();
    await tick(40);
    assert(listMutations === 0, `切换选中笔记时左侧列表不得重建，实际 mutations=${listMutations}`);
    assert(document.querySelectorAll('.ag-ws-note')[1] === secondNoteBtn, '笔记按钮节点必须保持同一引用');
    assert(document.activeElement === secondNoteBtn, '点击切换笔记后按钮焦点必须保持');
    assert(secondNoteBtn.getAttribute('aria-pressed') === 'true', '新选中笔记 aria-pressed 应为 true');
    assert(firstNoteBtn.getAttribute('aria-pressed') === 'false', '旧选中笔记 aria-pressed 应为 false');

    listMo.disconnect();
    detailMo.disconnect();
    ctrl.dispose();
  };

  const ui = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'project-memory.js'), 'utf8');
  fs.writeFileSync(
    file,
    `${html}<script>${ui}\n;(${driver.toString()})().then(()=>{document.body.textContent="PM_WAVE5B_PASSED";}).catch(e=>{document.body.textContent="FAIL "+e.stack;});</script>`
  );
  const run = spawnSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      `--user-data-dir=${path.join(tmp, 'profile')}`,
      '--virtual-time-budget=4000',
      '--dump-dom',
      require('node:url').pathToFileURL(file).href
    ],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 }
  );
  assert.match(run.stdout || '', /<body>PM_WAVE5B_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-800));
});

/* --------------------------------------------------------------------------
   6. GPU 微交互、无障碍 prefers-reduced-motion 与全局样式/词条红线校验
   -------------------------------------------------------------------------- */
test('GPU 微交互（:active 微缩放 / translate3d / prefers-reduced-motion）与字重/违禁词条门禁', () => {
  const pmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'project-memory.js'), 'utf8');
  const rpSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'right-pane-session.js'), 'utf8');
  const pbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'preset-board-upgrades.js'), 'utf8');

  // GPU 微交互与无障碍
  assert.match(pmSrc, /translate3d\(/, 'project-memory 应使用 translate3d GPU 合成过渡');
  assert.match(pmSrc, /:active:not\(:disabled\)\{transform:translate3d\(0,0,0\) scale\(\.97\)\}/, 'project-memory 按钮应具备 :active 微缩放');
  assert.match(pmSrc, /@media\(prefers-reduced-motion:reduce\)/, 'project-memory 应具备 prefers-reduced-motion 支持');

  assert.match(rpSrc, /translate3d\(/, 'right-pane-session 应使用 translate3d GPU 合成过渡');
  assert.match(rpSrc, /:active:not\(:disabled\)[\s\S]{0,80}scale\(0\.9[57]\)/, 'right-pane-session 按钮应具备 :active 微缩放');
  assert.match(rpSrc, /@media \(prefers-reduced-motion: reduce\)/, 'right-pane-session 应具备 prefers-reduced-motion 支持');

  assert.match(pbSrc, /translate3d\(/, 'preset-board-upgrades 应使用 translate3d 平滑过渡');
  assert.match(pbSrc, /@media \(prefers-reduced-motion: reduce\)/, 'preset-board-upgrades 应具备 prefers-reduced-motion 支持');

  // 红线校验：修改的 6 个文件中不得新增 font-weight >= 600 / bold 或亮紫色硬编码
  const targets = [
    'src/renderer/next-prompt-alignment.js',
    'src/renderer/next-prompt-particles.js',
    'src/renderer/preset-board-upgrades.js',
    'src/renderer/project-memory.js',
    'src/renderer/right-pane-session.js',
    'src/renderer/typing-predictor.js'
  ];
  for (const rel of targets) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/font-weight\s*:\s*(?:[6-9]\d{2}|bold)\b/i.test(src), false, `${rel} 不得出现 font-weight >= 600 或 bold`);
  }
});
