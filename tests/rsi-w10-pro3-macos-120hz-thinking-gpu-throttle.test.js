'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const statusPillMod = require('../src/renderer/status-pill.js');
const orbPositioningMod = require('../src/renderer/orb-positioning.js');

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createHighRefreshMockEnv(opts = {}) {
  let nowMs = Number(opts.startMs ?? 1000);
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const mutationObservers = [];

  const counters = {
    getBoundingClientRectCalls: 0,
    getComputedStyleCalls: 0,
    innerHtmlWrites: 0,
    textContentWrites: 0,
    offsetWidthReads: 0,
    glDrawCalls: 0,
    rafScheduled: 0,
    rafCancelled: 0
  };

  function makeClassList(el) {
    const getSet = () => new Set(String(el._className || '').split(/\s+/).filter(Boolean));
    const save = (s) => { el._className = Array.from(s).join(' '); };
    return {
      add(...cls) { const s = getSet(); for (const c of cls) if (c) s.add(c); save(s); },
      remove(...cls) { const s = getSet(); for (const c of cls) s.delete(c); save(s); },
      toggle(c, force) {
        const s = getSet();
        const on = typeof force === 'boolean' ? force : !s.has(c);
        if (on) s.add(c);
        else s.delete(c);
        save(s);
        return on;
      },
      contains(c) { return getSet().has(c); }
    };
  }

  function makeStyle() {
    const props = new Map();
    return new Proxy({}, {
      get(_target, prop) {
        if (prop === 'setProperty') return (k, v) => props.set(String(k), String(v));
        if (prop === 'getPropertyValue') return (k) => props.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => props.delete(String(k));
        if (prop === 'cssText') return props.get('cssText') || '';
        return props.get(String(prop)) || '';
      },
      set(_target, prop, value) {
        props.set(String(prop), value == null ? '' : String(value));
        return true;
      }
    });
  }

  function makeMockWebGL() {
    return {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      ARRAY_BUFFER: 34962,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      COLOR_BUFFER_BIT: 16384,
      isContextLost: () => false,
      getExtension: () => ({ loseContext() { } }),
      createShader: () => ({}),
      shaderSource() { },
      compileShader() { },
      getShaderParameter: () => true,
      deleteShader() { },
      createProgram: () => ({}),
      attachShader() { },
      linkProgram() { },
      getProgramParameter: () => true,
      useProgram() { },
      deleteProgram() { },
      createBuffer: () => ({}),
      bindBuffer() { },
      bufferData() { },
      deleteBuffer() { },
      getAttribLocation: () => 0,
      enableVertexAttribArray() { },
      vertexAttribPointer() { },
      getUniformLocation: (_p, name) => ({ name }),
      viewport() { },
      clearColor() { },
      clear() { },
      uniform1f() { },
      uniform1i() { },
      uniform2f() { },
      uniform3f() { },
      uniform4f() { },
      drawArrays() { counters.glDrawCalls += 1; }
    };
  }

  function matchesSimpleSelector(node, rawSel) {
    if (!node || node.nodeType !== 1) return false;
    const sel = String(rawSel || '').trim();
    if (!sel) return false;
    if (sel.includes(',')) {
      return sel.split(',').some((part) => matchesSimpleSelector(node, part));
    }
    if (sel.includes(' ')) {
      const parts = sel.split(/\s+/).filter(Boolean);
      const last = parts[parts.length - 1];
      if (!matchesSimpleSelector(node, last)) return false;
      let cur = node.parentNode;
      for (let idx = parts.length - 2; idx >= 0; idx -= 1) {
        while (cur && !matchesSimpleSelector(cur, parts[idx])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    const idMatch = sel.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch && node.id !== idMatch[1]) return false;
    const classMatches = Array.from(sel.matchAll(/\.([a-zA-Z0-9_-]+)/g));
    for (const cm of classMatches) {
      if (!node.classList.contains(cm[1])) return false;
    }
    const attrMatches = Array.from(sel.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g));
    for (const am of attrMatches) {
      const attrName = am[1].trim();
      const expected = am[2];
      const actual = node.getAttribute(attrName);
      if (expected === undefined) {
        if (actual === null) return false;
      } else if (actual !== expected) {
        return false;
      }
    }
    const tagMatch = sel.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch && node.tagName !== tagMatch[1].toUpperCase()) return false;
    return true;
  }

  function createNode(tagName, ownerDoc) {
    const attrs = new Map();
    const listeners = new Map();
    let innerHtmlVal = '';
    let textContentVal = '';
    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; },
      children: [],
      get childNodes() { return this.children; },
      get childElementCount() { return this.children.length; },
      hidden: false,
      disabled: false,
      width: 0,
      height: 0,
      _className: '',
      _rect: { left: 120, top: 620, width: 520, height: 84, right: 640, bottom: 704 },
      style: makeStyle(),
      dataset: {},
      shadowRoot: null,
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
          cur = cur.parentNode || cur.host;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return this._className; },
      set className(v) { this._className = String(v || ''); },
      get innerHTML() { return innerHtmlVal; },
      set innerHTML(v) {
        counters.innerHtmlWrites += 1;
        innerHtmlVal = String(v ?? '');
        if (innerHtmlVal === '') this.children = [];
      },
      get textContent() { return textContentVal; },
      set textContent(v) {
        counters.textContentWrites += 1;
        textContentVal = String(v ?? '');
      },
      get offsetWidth() {
        counters.offsetWidthReads += 1;
        return this._rect.width;
      },
      get offsetHeight() { return this._rect.height; },
      setAttribute(name, val) {
        const key = String(name);
        const nextVal = String(val);
        attrs.set(key, nextVal);
        if (key === 'class') this._className = nextVal;
        if (key === 'hidden') this.hidden = true;
        for (const mo of mutationObservers) mo._notifyAttr(this, key);
      },
      getAttribute(name) {
        const key = String(name);
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(name) { return attrs.has(String(name)); },
      removeAttribute(name) {
        const key = String(name);
        attrs.delete(key);
        if (key === 'hidden') this.hidden = false;
        for (const mo of mutationObservers) mo._notifyAttr(this, key);
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          const idx = child.parentNode.children.indexOf(child);
          if (idx >= 0) child.parentNode.children.splice(idx, 1);
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      remove() {
        if (this.parentNode && this.parentNode.children) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
        }
        this.parentNode = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      matches(sel) { return matchesSimpleSelector(this, sel); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (root) => {
          for (const ch of root.children || []) {
            if (matchesSimpleSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      attachShadow() {
        const sr = createNode('SHADOW-ROOT', ownerDoc);
        sr.host = this;
        this.shadowRoot = sr;
        return sr;
      },
      addEventListener(type, fn) {
        const key = String(type);
        if (!listeners.has(key)) listeners.set(key, new Set());
        listeners.get(key).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(String(type))?.delete(fn);
      },
      dispatchEvent(ev) {
        const key = String(ev?.type || '');
        const set = listeners.get(key);
        if (set) for (const fn of Array.from(set)) fn(ev);
        return true;
      },
      getBoundingClientRect() {
        counters.getBoundingClientRectCalls += 1;
        return { ...this._rect };
      },
      getContext(kind) {
        if (kind === 'webgl' || kind === 'webgl2') return makeMockWebGL();
        return null;
      }
    };
    el.classList = makeClassList(el);
    return el;
  }

  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) { return createNode(tag, doc); },
    getElementById(id) {
      const target = String(id || '');
      const findIn = (root) => {
        if (!root) return null;
        if (root.id === target) return root;
        for (const ch of root.children || []) {
          const hit = findIn(ch);
          if (hit) return hit;
        }
        return null;
      };
      return findIn(doc.documentElement);
    },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    addEventListener(type, fn) {
      const key = String(type);
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(String(type))?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(String(ev?.type || ''));
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    }
  };

  doc.documentElement = createNode('HTML', doc);
  doc.head = createNode('HEAD', doc);
  doc.body = createNode('BODY', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._target = null;
      this._opts = null;
      mutationObservers.push(this);
    }
    observe(target, observerOpts) {
      this._target = target;
      this._opts = observerOpts || {};
    }
    disconnect() {
      this._target = null;
      this._opts = null;
    }
    _notifyAttr(node, attrName) {
      if (!this._target || !this._opts?.attributes) return;
      if (node !== this._target && !(this._opts.subtree && this._target.contains(node))) return;
      if (Array.isArray(this._opts.attributeFilter) && !this._opts.attributeFilter.includes(attrName)) return;
      this._cb([{ type: 'attributes', target: node, attributeName: attrName }]);
    }
  }

  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 2,
    screenX: 0,
    screenY: 0,
    MutationObserver: MockMutationObserver,
    performance: { now: () => nowMs },
    matchMedia: () => ({ matches: false, addEventListener() { }, removeEventListener() { } }),
    getComputedStyle(el) {
      counters.getComputedStyleCalls += 1;
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        opacity: el?.style?.opacity || '1',
        borderRadius: el?.style?.borderRadius || '18px',
        backgroundColor: el?.style?.backgroundColor || 'rgb(28, 28, 32)',
        backdropFilter: el?.style?.backdropFilter || 'none',
        transform: 'none',
        filter: 'none',
        perspective: 'none',
        contain: 'none',
        willChange: 'auto',
        zIndex: 'auto',
        position: 'static'
      };
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      counters.rafScheduled += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) counters.rafCancelled += 1;
    },
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timerQueue.set(id, { fn, due: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    addEventListener(type, fn) {
      const key = String(type);
      if (!winListeners.has(key)) winListeners.set(key, new Set());
      winListeners.get(key).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(String(type))?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(String(ev?.type || ''));
      if (set) for (const fn of Array.from(set)) fn(ev);
      return true;
    }
  };
  doc.defaultView = win;

  function flushDueTimers() {
    for (let guard = 0; guard < 128; guard += 1) {
      const dueList = Array.from(timerQueue.entries())
        .filter(([, item]) => item.due <= nowMs)
        .sort((a, b) => a[1].due - b[1].due);
      if (dueList.length === 0) break;
      const [id, item] = dueList[0];
      timerQueue.delete(id);
      item.fn();
    }
  }

  function stepRefreshFrames(count, frameIntervalMs) {
    for (let i = 0; i < count; i += 1) {
      nowMs += frameIntervalMs;
      flushDueTimers();
      const batch = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of batch) cb(nowMs);
    }
  }

  function advanceTimers(ms) {
    nowMs += ms;
    flushDueTimers();
  }

  return {
    doc,
    win,
    counters,
    rafQueue,
    timerQueue,
    makeMockWebGL,
    stepRefreshFrames,
    advanceTimers,
    getNow: () => nowMs
  };
}

test('静态门禁：styles.css、status-pill.js 与 dynamic-bg.js 均具备思考态毛玻璃降载规则且排除模态框与零空闲 infinite 动画', () => {
  const stylesCss = readUtf8('src/renderer/styles.css');
  const statusPillJs = readUtf8('src/renderer/status-pill.js');
  const dynamicBgJs = readUtf8('src/renderer/dynamic-bg.js');

  assert.match(
    stylesCss,
    /html\[data-ag-thinking-active="true"\]\s+\.ctx-radial-orb:not\(\[role="dialog"\]\):not\(\[aria-modal="true"\]\)[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/,
    '悬浮球在思考活跃态必须关闭 backdrop-filter 并补足实色背景'
  );
  assert.match(
    stylesCss,
    /html\[data-ag-thinking-active="true"\]\s+\.ag-mini-float-card:not\(\[role="dialog"\]\):not\(\[aria-modal="true"\]\)[\s\S]*?backdrop-filter:\s*none\s*!important;/,
    '底部紧凑栏浮卡在思考活跃态必须关闭 backdrop-filter 并排除模态对话框'
  );
  assert.match(
    stylesCss,
    /html\[data-ag-thinking-active="true"\]\s+\.composer-status-bar:not\(\[role="dialog"\]\):not\(\[aria-modal="true"\]\)/,
    '底部紧凑栏主容器在思考活跃态必须受稳帧规则覆盖'
  );
  assert.match(
    stylesCss,
    /html\[data-ag-thinking-active="true"\]\s+\.ag-status-pill-shell:not\(\[role="dialog"\]\):not\(\[aria-modal="true"\]\)/,
    '状态胶囊在思考活跃态必须受稳帧规则覆盖'
  );
  assert.match(
    statusPillJs,
    /html\[data-ag-thinking-active="true"\]\s+\.ag-status-pill-shell[\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important;/,
    'status-pill.js 内联样式在思考活跃态必须关闭毛玻璃并补足微不透明实色背景'
  );
  assert.match(
    dynamicBgJs,
    /html\[data-ag-thinking-active="true"\]\s+\[data-ag-dynbg-glass="chip"\]:not\(\[role="dialog"\]\):not\(\[aria-modal="true"\]\)[\s\S]*?backdrop-filter:\s*none\s*!important;/,
    'dynamic-bg.js 运行时样式在思考活跃态必须对浮层芯片关闭毛玻璃'
  );
});

test('思考活跃属性 data-ag-thinking-active 生命周期：多源协同激活、结束清除、12s 空闲超时清除与 dispose 零残留', () => {
  const env = createHighRefreshMockEnv({ startMs: 1000 });
  const shell = env.doc.createElement('div');
  shell.setAttribute('data-testid', 'composer');
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  shell.appendChild(editor);
  env.doc.body.appendChild(shell);

  const glowCtrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: false },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => env.makeMockWebGL(),
    watchDocumentMutations: false
  });
  const pillCtrl = statusPillMod.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark'
  });
  env.doc.body.appendChild(pillCtrl.host);
  glowCtrl.start();

  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);

  glowCtrl.updateHostSignal({ phase: 'thinking', isGenerating: true });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');

  pillCtrl.sync({ sessionId: 's1', status: 'in_progress', streaming: true });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');

  glowCtrl.updateHostSignal({ phase: 'idle', isGenerating: false });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');

  pillCtrl.sync({ sessionId: 's1', status: 'completed', streaming: false });
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);

  glowCtrl.updateHostSignal({ phase: 'streaming', isGenerating: true });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  env.advanceTimers(11900);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  env.advanceTimers(200);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);

  pillCtrl.sync({ sessionId: 's2', status: 'in_progress', generating: true });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  env.advanceTimers(12100);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);

  glowCtrl.setThinkingActive(true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  glowCtrl.dispose();
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);

  pillCtrl.setThinkingActive(true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  pillCtrl.dispose();
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);
});

test('composer-glow.js 在 120Hz / 500Hz 高刷屏严守 30fps 硬门限、帧循环零布局读取、隐藏及独立页立即 0fps', () => {
  const env = createHighRefreshMockEnv({ startMs: 1000 });
  const shell = env.doc.createElement('div');
  shell.className = 'surface-composer';
  shell.setAttribute('data-testid', 'composer');
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = 'streaming prompt';
  shell.appendChild(editor);
  env.doc.body.appendChild(shell);

  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: true, trigger: 'always', style: 'comet' },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => env.makeMockWebGL(),
    watchDocumentMutations: false
  });
  ctrl.start();
  ctrl.updateHostSignal({ phase: 'thinking', isGenerating: true });
  ctrl.triggerSendBurstForTest();

  env.stepRefreshFrames(1, 8.333);
  ctrl.resetMetrics();
  const rectBeforeLoop = env.counters.getBoundingClientRectCalls;
  const csBeforeLoop = env.counters.getComputedStyleCalls;

  env.stepRefreshFrames(120, 8.333);
  const metrics120 = ctrl.getMetrics();
  assert.ok(metrics120.drawCount <= 31, `120Hz 1 秒内绘制次数必须 <= 31 (30fps)，实际为 ${metrics120.drawCount}`);
  assert.ok(metrics120.drawCount >= 18, `120Hz 1 秒内应保持正常可见动画帧，实际为 ${metrics120.drawCount}`);
  assert.ok(120 - metrics120.drawCount >= 89, `120Hz 应至少削减 74% 以上重绘帧，实际削减 ${120 - metrics120.drawCount}`);
  assert.equal(env.counters.getBoundingClientRectCalls, rectBeforeLoop, 'rAF 帧循环内严禁调用 getBoundingClientRect');
  assert.equal(env.counters.getComputedStyleCalls, csBeforeLoop, 'rAF 帧循环内严禁调用 getComputedStyle');

  ctrl.resetMetrics();
  env.stepRefreshFrames(500, 2);
  const metrics500 = ctrl.getMetrics();
  assert.ok(metrics500.drawCount <= 31, `500Hz 1 秒内绘制次数必须 <= 31 (30fps)，实际为 ${metrics500.drawCount}`);
  assert.equal(env.counters.getBoundingClientRectCalls, rectBeforeLoop, '500Hz rAF 帧循环内严禁调用 getBoundingClientRect');
  assert.equal(env.counters.getComputedStyleCalls, csBeforeLoop, '500Hz rAF 帧循环内严禁调用 getComputedStyle');

  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafRunning, false);
  assert.equal(env.rafQueue.size, 0);
  ctrl.resetMetrics();
  env.stepRefreshFrames(60, 8.333);
  assert.equal(ctrl.getMetrics().drawCount, 0);

  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafRunning, true);

  const standalonePage = env.doc.createElement('div');
  standalonePage.id = 'ag-context-insights-page';
  env.doc.body.appendChild(standalonePage);
  ctrl.stepAndSyncCheck = ctrl.syncTargets();
  assert.equal(ctrl.getMetrics().standalonePageActive, true);
  assert.equal(ctrl.getMetrics().rafRunning, false);
  assert.equal(env.rafQueue.size, 0);
  ctrl.resetMetrics();
  env.stepRefreshFrames(60, 8.333);
  assert.equal(ctrl.getMetrics().drawCount, 0);

  standalonePage.remove();
  ctrl.dispose();
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);
});

test('dynamic-bg.js 在思考流活跃期与 data-ag-thinking-active 期间限频 <= 20fps，隐藏时严格 0 rAF', () => {
  const env = createHighRefreshMockEnv({ startMs: 1000 });
  const stage = env.doc.createElement('main');
  stage.setAttribute('data-testid', 'conversation-view');
  const userMsg = env.doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  stage.appendChild(userMsg);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgThinkingMode: 'every',
      dynamicBgThinkingDurationMode: 'until_answer_end'
    },
    getMainStageEl: () => stage,
    nowMs: env.getNow
  });
  ctrl.start();
  ctrl.updateHostSignal({ route: 'conv-120hz', phase: 'waiting', isGenerating: true, streamingTps: 0 });
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().thinkingThrottled, true);

  env.stepRefreshFrames(1, 8.333);
  ctrl.resetMetrics();
  env.stepRefreshFrames(120, 8.333);
  const thinkingMetrics = ctrl.getMetrics();
  assert.ok(thinkingMetrics.frameCount <= 20, `120Hz 思考态 1 秒渲染帧数必须 <= 20fps，实际为 ${thinkingMetrics.frameCount}`);
  assert.ok(thinkingMetrics.frameCount >= 12, `120Hz 思考态应维持平滑低功耗动画，实际为 ${thinkingMetrics.frameCount}`);
  assert.ok(thinkingMetrics.throttledSkippedFrames >= 95, `120Hz 思考态应跳过绝大多数冗余帧，实际跳过 ${thinkingMetrics.throttledSkippedFrames}`);

  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, false);
  assert.equal(env.rafQueue.size, 0);
  ctrl.resetMetrics();
  env.stepRefreshFrames(60, 8.333);
  assert.equal(ctrl.getMetrics().frameCount, 0);

  ctrl.dispose();
});

test('status-pill.js 与 orb-positioning.js 思考计时器零写放大、零布局读取，且悬浮球内联毛玻璃按思考态自动切换与恢复', () => {
  const env = createHighRefreshMockEnv({ startMs: 1000 });
  const pillCtrl = statusPillMod.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark'
  });
  env.doc.body.appendChild(pillCtrl.host);

  const orbEl = env.doc.createElement('button');
  orbEl.className = 'ctx-radial-orb';
  orbEl.style.backdropFilter = 'blur(14px) saturate(1.26)';
  orbEl.style.webkitBackdropFilter = 'blur(14px) saturate(1.26)';
  orbEl.style.backgroundColor = 'rgba(24, 24, 28, 0.42)';
  const timerLeaf = env.doc.createElement('span');
  timerLeaf.className = 'ctx-orb-timer';
  timerLeaf.setAttribute('data-orb-timer-leaf', 'true');
  timerLeaf.textContent = '0s';
  orbEl.appendChild(timerLeaf);
  env.doc.body.appendChild(orbEl);

  const orbCtrl = orbPositioningMod.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 1280, y: 520 }
  });
  orbCtrl.attach(orbEl);
  assert.equal(env.rafQueue.size, 0);

  pillCtrl.sync({ sessionId: 'sess-timer', status: 'in_progress', thinking: true, customLabel: '思考中 1s' });
  assert.equal(env.doc.documentElement.getAttribute('data-ag-thinking-active'), 'true');
  assert.equal(orbEl.style.backdropFilter, 'none');
  assert.equal(orbEl.style.webkitBackdropFilter, 'none');
  assert.equal(orbEl.getAttribute('data-ag-thinking-calm'), 'true');

  const rectBeforeTicks = env.counters.getBoundingClientRectCalls;
  const innerBeforeTicks = env.counters.innerHtmlWrites;
  const offsetBeforeTicks = env.counters.offsetWidthReads;
  const pillLabelWritesBefore = pillCtrl.getPerfStats().labelWriteCount;

  for (let i = 0; i < 60; i += 1) {
    pillCtrl.updateThinkingTimerText('思考中 2s');
    orbCtrl.updateThinkingTimerText('2s');
  }
  for (let i = 0; i < 60; i += 1) {
    pillCtrl.sync({ sessionId: 'sess-timer', status: 'in_progress', thinking: true, customLabel: '思考中 3s', animate: true });
    orbCtrl.updateThinkingTimerText('3s');
  }

  assert.equal(env.counters.innerHtmlWrites, innerBeforeTicks, '计时器高频 tick 严禁重建 innerHTML');
  assert.equal(env.counters.getBoundingClientRectCalls, rectBeforeTicks, '计时器高频 tick 严禁调用 getBoundingClientRect');
  assert.equal(env.counters.offsetWidthReads, offsetBeforeTicks, '计时器高频 tick 严禁触发 offsetWidth 同步回流');
  assert.equal(pillCtrl.getPerfStats().labelWriteCount - pillLabelWritesBefore, 2, 'status-pill 仅在显示文本实际变化时写入叶节点');
  assert.equal(orbCtrl.getState().metrics.timerTextWrites, 2, 'orb-positioning 仅在显示文本实际变化时写入叶节点');
  assert.equal(orbCtrl.getState().metrics.timerSkippedTicks, 118, 'orb-positioning 未变化的重复 tick 必须全部跳过');

  pillCtrl.sync({ sessionId: 'sess-timer', status: 'completed', thinking: false });
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-thinking-active'), false);
  assert.equal(orbEl.style.backdropFilter, 'blur(14px) saturate(1.26)');
  assert.equal(orbEl.style.webkitBackdropFilter, 'blur(14px) saturate(1.26)');
  assert.equal(orbEl.style.backgroundColor, 'rgba(24, 24, 28, 0.42)');
  assert.equal(orbEl.hasAttribute('data-ag-thinking-calm'), false);

  orbCtrl.destroy();
  pillCtrl.destroy();
});
