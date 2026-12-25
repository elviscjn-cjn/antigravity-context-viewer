'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const typingFxMod = require('../src/renderer/typing-prediction-fx');
const composerGlowMod = require('../src/renderer/composer-glow');

test('fix193b-renderer-1: typing-prediction-fx 默认星尘粒子开启下聚焦空闲应自动收敛停帧，键入后立即恢复', () => {
  let now = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx2d = {
    save: noop, restore: noop, clearRect: noop, setTransform: noop,
    translate: noop, scale: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fill: noop, stroke: noop, fillRect: noop, roundRect: noop,
    createRadialGradient: () => grad,
    createLinearGradient: () => grad
  };

  function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      style: { setProperty: noop, removeProperty: noop },
      className: '',
      classList: { add: noop, remove: noop, contains: () => false },
      children: [],
      hidden: false,
      isConnected: true,
      parentElement: null,
      textContent: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { this.isConnected = false; },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) { listeners.get(ev)?.delete(fn); },
      dispatchEvent(ev) {
        for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      getBoundingClientRect: () => ({ left: 40, top: 100, right: 640, bottom: 200, width: 600, height: 100 }),
      getContext: (type) => (type === '2d' ? mockCtx2d : null),
      contains: (n) => n === this
    };
  }

  const hostParent = makeEl('div');
  const editorEl = makeEl('div');
  editorEl.isContentEditable = true;
  editorEl.setAttribute('data-lexical-editor', 'true');
  hostParent.appendChild(editorEl);

  const docListeners = new Map();
  const mockDoc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: editorEl,
    body: hostParent,
    head: makeEl('head'),
    documentElement: hostParent,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => (sel.includes('data-lexical-editor') ? [editorEl] : []),
    querySelector: () => null,
    getElementById: () => null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    getSelection: () => ({
      rangeCount: 1,
      isCollapsed: true,
      anchorNode: editorEl,
      getRangeAt: () => ({
        collapsed: true,
        startContainer: editorEl,
        startOffset: 0,
        getClientRects: () => [{ left: 80, top: 120, right: 80, bottom: 140, width: 0, height: 20 }],
        getBoundingClientRect: () => ({ left: 80, top: 120, right: 80, bottom: 140, width: 0, height: 20 })
      })
    })
  };

  const mockWin = {
    devicePixelRatio: 1,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    performance: { now: () => now },
    requestAnimationFrame: (fn) => {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    setTimeout: (fn) => {
      const id = nextRafId++;
      rafQueue.set(id, () => fn());
      return id;
    },
    clearTimeout: (id) => { rafQueue.delete(id); },
    getComputedStyle: () => ({ fontSize: '14px', lineHeight: '21px', fontFamily: 'sans-serif', paddingLeft: '8px', paddingTop: '8px', position: 'relative' }),
    addEventListener: noop,
    removeEventListener: noop
  };

  const ctrl = typingFxMod.createTypingPredictionFxController({
    document: mockDoc,
    window: mockWin,
    initialConfig: {
      enabled: true,
      triggerMode: 'focus',
      particleDensity: 1.0,
      predictEnabled: false
    },
    getThemeDark: () => true,
    watchDocumentMutations: false
  });
  ctrl.start();

  const flushRaf = (stepMs = 100) => {
    now += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, fn] of batch) fn(now);
  };

  for (let i = 0; i < 80; i++) {
    if (rafQueue.size === 0) break;
    flushRaf(100);
  }
  assert.equal(rafQueue.size, 0, '默认星尘粒子开启下聚焦空闲超过稳态阈值后必须彻底停止 rAF 调度');

  editorEl.dispatchEvent({ type: 'input', target: editorEl });
  assert.ok(rafQueue.size > 0, '键入交互后必须立即恢复光束与粒子渲染');
  ctrl.dispose();
});

test('fix193b-renderer-2: composer-glow 连续渲染多帧不得对未变化的 data-theme/data-anim-state 重复 setAttribute', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'composer-glow.js'), 'utf8');
  assert.match(
    src,
    /getAttribute(?:\?\.)?\(['"]data-theme['"]\)\s*!==|lastThemeAttr/,
    'syncThemeAttr 应先比较当前主题属性，未变化时不重复 setAttribute 触发 MutationObserver'
  );
  assert.match(
    src,
    /getAttribute(?:\?\.)?\(['"]data-anim-state['"]\)\s*!==|lastFallbackAnimState/,
    'WebGL 渲染路径应先检查 data-anim-state，未变化时不每帧重复 setAttribute'
  );
  assert.equal(typeof composerGlowMod.createComposerGlowController, 'function');
});

test('fix193b-renderer-3: main.js 空闲圆点仅悬停时轻呼吸，休眠与页面隐藏时保持满亮静止', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const m = mainSrc.match(/#composer-status-bar\s+\.csb-status-dot\.is-idle\s*\{([^}]*)\}/);
  assert.ok(m, '应存在 .csb-status-dot.is-idle 样式定义');
  assert.match(m[1], /animation\s*:\s*none\s*!important/, '空闲时不运行持续动画');
  assert.match(m[1], /will-change\s*:\s*auto\s*!important/);
  const hover = mainSrc.match(/#composer-status-bar:hover\s+\.csb-status-dot\.is-idle\s*\{([^}]*)\}/);
  assert.ok(hover, '悬停时应提供状态反馈');
  assert.match(
    hover[1],
    /animation\s*:\s*agCsbBreath\s+2\.6s\s+ease-in-out\s+infinite\s*!important/i,
    '状态栏悬停时应启用 2.6s 呼吸动画'
  );
  assert.match(
    mainSrc,
    /@keyframes\s+agCsbBreath\s*\{\s*0%,\s*100%\s*\{\s*opacity:\s*1;\s*\}\s*50%\s*\{\s*opacity:\s*0\.45;\s*\}\s*\}/,
    'agCsbBreath 仅应改动 opacity，不触发布局重排'
  );
  const sleepRule = mainSrc.match(/html\[data-ag-idle-sleep="true"\]\s+#composer-status-bar\s+\.csb-status-dot\.is-idle([^{]*)\{([^}]*)\}/);
  assert.ok(sleepRule && sleepRule.index > hover.index, '休眠样式必须覆盖悬停样式');
  assert.match(sleepRule[1], /html\[data-ag-page-hidden="true"\]\s+#composer-status-bar\s+\.csb-status-dot\.is-idle/);
  assert.match(sleepRule[1], /#composer-status-bar\[data-page-hidden="true"\]\s+\.csb-status-dot\.is-idle/);
  assert.match(sleepRule[2], /animation:\s*none\s*!important;/);
  assert.match(sleepRule[2], /opacity:\s*1\s*!important;/);
  assert.match(sleepRule[2], /will-change:\s*auto\s*!important;/);
});

test('fix193b-renderer-4: composer-glow 无双倍 rAF 抖动，且与状态栏空闲圆点共用同一套 30s 休眠、交互即时恢复与窗口隐藏暂停', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'composer-glow.js'), 'utf8');
  assert.doesNotMatch(
    src,
    /COMPOSER_GLOW_IDLE_INTERVAL_MS\s*:\s*COMPOSER_GLOW_STEADY_INTERVAL_MS\)\s*-\s*6/,
    'steady/idle 节流定时器不得提前 6ms 唤醒导致每次绘制触发双倍 rAF'
  );
  assert.match(
    src,
    /COMPOSER_GLOW_DEEP_SLEEP_MS/,
    'composer-glow 应支持长时间无任何用户交互后的静态保帧休眠，避免挂机时持续占满 GPU 合成'
  );

  let now = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const rootAttrs = new Map();
  const noop = () => {};

  const docEl = {
    tagName: 'HTML',
    setAttribute(k, v) { rootAttrs.set(k, String(v)); },
    getAttribute(k) { return rootAttrs.has(k) ? rootAttrs.get(k) : null; },
    removeAttribute(k) { rootAttrs.delete(k); }
  };

  const mockDoc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: docEl,
    head: { querySelector: () => null, appendChild: noop },
    body: { appendChild: noop },
    getElementById: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => ({
      id: '',
      textContent: '',
      style: {},
      setAttribute: noop,
      getAttribute: () => null,
      remove: noop
    }),
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); }
  };

  const mockWin = {
    screenX: 0,
    screenY: 0,
    innerWidth: 1440,
    innerHeight: 900,
    performance: { now: () => now },
    requestAnimationFrame(fn) {
      const id = nextTimerId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.set(id, { fn, runAt: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); }
  };

  const emitDoc = (type, ev = {}) => {
    for (const fn of Array.from(docListeners.get(type) || [])) fn({ type, ...ev });
  };
  const advanceTimers = (deltaMs) => {
    now += deltaMs;
    for (const [id, item] of Array.from(timers.entries())) {
      if (item.runAt <= now) {
        timers.delete(id);
        item.fn();
      }
    }
  };

  const ctrl = composerGlowMod.createComposerGlowController({
    document: mockDoc,
    window: mockWin,
    initialConfig: { enabled: true, trigger: 'always' },
    watchDocumentMutations: false
  });
  ctrl.start();

  assert.ok(
    docEl.getAttribute('data-ag-idle-sleep') === null
      || docEl.getAttribute('data-ag-idle-sleep') === 'false',
    '未启用的控制器可以省略休眠标记，启用后的初始交互态必须显式为 false'
  );
  assert.equal(ctrl.getMetrics().idleSleeping, false);
  assert.equal(timers.size, 1, '仅应挂起单个共享 30 秒空闲计时器');

  advanceTimers(29000);
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'false', '未满 30 秒时不应进入休眠');
  assert.equal(ctrl.getMetrics().idleSleeping, false);

  advanceTimers(1100);
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'true', '30 秒无操作后必须同步进入休眠停止空闲圆点呼吸');
  assert.equal(ctrl.getMetrics().idleSleeping, true);
  assert.equal(rafQueue.size, 0, '休眠后 rAF 队列必须为 0');

  emitDoc('keydown', { key: 'a' });
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'false', '键盘操作后必须立即恢复呼吸');
  assert.equal(ctrl.getMetrics().idleSleeping, false);
  assert.equal(timers.size, 1, '恢复后应只重挂单个 30 秒计时器');

  advanceTimers(30100);
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'true');
  emitDoc('pointerdown', {});
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'false', '鼠标操作后必须立即恢复呼吸');

  advanceTimers(30100);
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'true');
  emitDoc('focusin', {});
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'false', '聚焦操作后必须立即恢复呼吸');

  mockDoc.hidden = true;
  mockDoc.visibilityState = 'hidden';
  emitDoc('visibilitychange');
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'true', '窗口隐藏时必须立即停止呼吸');
  assert.equal(ctrl.getMetrics().idleSleeping, true);
  assert.equal(timers.size, 0, '窗口隐藏时应清理空闲计时器');

  mockDoc.hidden = false;
  mockDoc.visibilityState = 'visible';
  emitDoc('visibilitychange');
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), 'false', '窗口重新可见时应恢复呼吸并重新计时');
  assert.equal(ctrl.getMetrics().idleSleeping, false);

  ctrl.dispose();
  assert.equal(docEl.getAttribute('data-ag-idle-sleep'), null, 'dispose 时必须清理 data-ag-idle-sleep 属性');
  assert.equal(timers.size, 0, 'dispose 时必须清理全部计时器');
});
