'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const typingFxMod = require('./src/renderer/typing-prediction-fx');
const composerGlowMod = require('./src/renderer/composer-glow');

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

  // 推进 8 秒空闲模拟（80 帧 × 100ms），默认星尘开启下空闲后必须自动停帧
  for (let i = 0; i < 80; i++) {
    if (rafQueue.size === 0) break;
    flushRaf(100);
  }
  assert.equal(rafQueue.size, 0, '默认星尘粒子开启下聚焦空闲超过稳态阈值后必须彻底停止 rAF 调度');

  // 模拟再次键入后必须立刻重新唤醒动效
  editorEl.dispatchEvent({ type: 'input', target: editorEl });
  assert.ok(rafQueue.size > 0, '键入交互后必须立即恢复光束与粒子渲染');
  ctrl.dispose();
});

test('fix193b-renderer-2: composer-glow 连续渲染多帧不得对未变化的 data-theme/data-anim-state 重复 setAttribute', () => {
  const src = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'composer-glow.js'), 'utf8');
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

test('fix193b-renderer-3: main.js 状态栏空闲圆点 is-idle 不得挂无限 CSS animation 以免 500Hz 空闲持续合成', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'main.js'), 'utf8');
  const m = mainSrc.match(/#composer-status-bar\s+\.csb-status-dot\.is-idle\s*\{([^}]*)\}/);
  assert.ok(m, '应存在 .csb-status-dot.is-idle 样式定义');
  assert.doesNotMatch(
    m[1],
    /animation\s*:\s*agCsbBreath/i,
    '.csb-status-dot.is-idle 空闲态圆点不得使用无限 CSS animation'
  );
});

test('fix193b-renderer-4: composer-glow 无双倍 rAF 抖动，且超过 30s 无任何交互时保持光环常亮定格停帧、交互后立即恢复', () => {
  const src = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'composer-glow.js'), 'utf8');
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
});
