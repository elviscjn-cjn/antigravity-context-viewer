'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const classSet = new Set();
  const styleProps = new Map();
  const styleWriteCounts = new Map();

  const styleProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'setProperty') {
        return (k, v) => {
          const key = String(k);
          styleProps.set(key, String(v));
          styleWriteCounts.set(key, (styleWriteCounts.get(key) || 0) + 1);
        };
      }
      if (prop === 'removeProperty') return (k) => styleProps.delete(String(k));
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_, prop, val) {
      styleProps.set(String(prop), String(val));
      return true;
    }
  });

  const el = {
    nodeType: 1,
    ownerDocument: ownerDoc,
    tagName: String(tagName || 'DIV').toUpperCase(),
    parentElement: null,
    children,
    style: styleProxy,
    styleProps,
    styleWriteCounts,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    width: 0,
    height: 0,
    __rect: { left: 240, top: 44, width: 1200, height: 800 },
    __webglSupported: true,
    __glOpts: null,
    __glCalls: [],
    __lostContextCount: 0,
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === ownerDoc.documentElement || cur === ownerDoc.body || cur === ownerDoc.head) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get id() { return attrs.get('id') || ''; },
    set id(v) { attrs.set('id', String(v)); },
    get className() { return Array.from(classSet).join(' '); },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    get previousElementSibling() {
      if (!this.parentElement || !Array.isArray(this.parentElement.children)) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c);
          return true;
        }
        if (force) classSet.add(c);
        else classSet.delete(c);
        return Boolean(force);
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const arr = this.parentElement.children;
      const idx = arr.indexOf(this);
      if (idx >= 0) arr.splice(idx, 1);
      this.parentElement = null;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      listeners.get(ev)?.delete(fn);
    },
    dispatchEvent(evObj) {
      const set = listeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getBoundingClientRect() { return { ...this.__rect }; },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return classSet.has(p.slice(1));
        const tagAndAttr = /^([a-zA-Z0-9-]+)\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(p);
        if (tagAndAttr) {
          if (this.tagName !== tagAndAttr[1].toUpperCase()) return false;
          if (tagAndAttr[3] !== undefined) return this.getAttribute(tagAndAttr[2]) === tagAndAttr[3];
          return this.hasAttribute(tagAndAttr[2]);
        }
        const attrPrefix = /^\[([^=\]^]+)\^="([^"]*)"\]$/.exec(p);
        if (attrPrefix) {
          const val = this.getAttribute(attrPrefix[1]);
          return typeof val === 'string' && val.startsWith(attrPrefix[2]);
        }
        const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(p);
        if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
        const attrOnly = /^\[([^=\]]+)\]$/.exec(p);
        if (attrOnly) return this.hasAttribute(attrOnly[1]);
        return this.tagName === p.toUpperCase();
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches && ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return this.querySelector(`#${id}`); },
    getContext(kind, opts) {
      if (kind === 'webgl') {
        this.__glOpts = opts || null;
        if (!this.__webglSupported) return null;
        return {
          VERTEX_SHADER: 35633,
          FRAGMENT_SHADER: 35632,
          COMPILE_STATUS: 35713,
          LINK_STATUS: 35714,
          ARRAY_BUFFER: 34962,
          STATIC_DRAW: 35044,
          FLOAT: 5126,
          TRIANGLE_STRIP: 5,
          isContextLost: () => false,
          getExtension: (extName) => (
            extName === 'WEBGL_lose_context'
              ? { loseContext: () => { this.__lostContextCount += 1; } }
              : null
          ),
          createShader: (t) => ({ t }),
          shaderSource: () => { },
          compileShader: () => { },
          getShaderParameter: () => true,
          deleteShader: () => { },
          createProgram: () => ({}),
          attachShader: () => { },
          linkProgram: () => { },
          getProgramParameter: () => true,
          deleteProgram: () => { },
          useProgram: () => { },
          createBuffer: () => ({}),
          bindBuffer: () => { },
          bufferData: () => { },
          deleteBuffer: () => { },
          getAttribLocation: () => 0,
          enableVertexAttribArray: () => { },
          vertexAttribPointer: () => { },
          getUniformLocation: (_, name) => name,
          viewport: (...args) => this.__glCalls.push(['viewport', ...args]),
          uniform1f: (loc, v) => this.__glCalls.push(['u1f', loc, v]),
          uniform2f: (loc, a, b) => this.__glCalls.push(['u2f', loc, a, b]),
          uniform3f: (loc, a, b, c) => this.__glCalls.push(['u3f', loc, a, b, c]),
          drawArrays: (...args) => this.__glCalls.push(['drawArrays', ...args])
        };
      }
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect: () => { },
          createRadialGradient: () => ({ addColorStop: () => { } }),
          createLinearGradient: () => ({ addColorStop: () => { } })
        };
      }
      return null;
    }
  };
  return el;
}

function createMockEnv(opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let nowMs = 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const observers = [];

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(evObj) {
      const set = docListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    querySelectorAll(sel) {
      const a = doc.head.querySelectorAll(sel);
      const b = doc.body.querySelectorAll(sel);
      return a.concat(b);
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };

  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) { this.targets.add(el); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
  }

  const flushDueTimers = () => {
    for (const [id, entry] of Array.from(timerQueue.entries())) {
      if (nowMs >= entry.dueAt) {
        timerQueue.delete(id);
        entry.cb();
      }
    }
  };

  const win = {
    innerWidth: Number.isFinite(Number(opts?.innerWidth)) ? Number(opts.innerWidth) : 1440,
    innerHeight: Number.isFinite(Number(opts?.innerHeight)) ? Number(opts.innerHeight) : 900,
    devicePixelRatio: Number.isFinite(Number(opts?.dpr)) ? Number(opts.dpr) : 2.0,
    performance: { now: () => nowMs },
    ResizeObserver: FakeResizeObserver,
    matchMedia: () => ({ matches: false }),
    setTimeout(cb, delayMs = 0) {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, dueAt: nowMs + Math.max(0, Number(delayMs) || 0) });
      return id;
    },
    clearTimeout(id) {
      timerQueue.delete(id);
    },
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); }
  };

  doc.defaultView = win;

  const advanceTime = (dtMs = 16) => {
    nowMs += dtMs;
    flushDueTimers();
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    flushDueTimers();
    return entries.length;
  };

  return {
    doc,
    win,
    rafQueue,
    timerQueue,
    observers,
    stepRaf: advanceTime,
    advanceTimersOnly: (dtMs) => {
      nowMs += dtMs;
      flushDueTimers();
    },
    getNow: () => nowMs
  };
}

function buildSettingsDomFromHtml(env) {
  const root = env.doc.createElement('div');
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-dynamic-bg';

  const mkSwitch = (key, on = true) => {
    const row = env.doc.createElement('div');
    row.id = `ag-dbg-row-${key}`;
    row.setAttribute('data-ag-dbg-switch-row', key);
    if (key !== 'dynamicBgEnabled' && key !== 'dynamicBgColorLogo') {
      row.setAttribute('data-ag-dbg-subcontrol-row', 'true');
    }
    const btn = env.doc.createElement('button');
    btn.id = `ag-dbg-sw-${key}`;
    btn.setAttribute('data-ag-dbg-switch', key);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    if (on) btn.classList.add('is-on');
    row.appendChild(btn);
    return row;
  };

  sec.appendChild(mkSwitch('dynamicBgEnabled', true));
  sec.appendChild(mkSwitch('dynamicBgColorLogo', true));

  const paramsBody = env.doc.createElement('div');
  paramsBody.id = 'ag-dbg-params-body';

  const perfRow = env.doc.createElement('div');
  perfRow.id = 'ag-dbg-row-perf-policy';
  perfRow.setAttribute('data-ag-dbg-subcontrol-row', 'true');
  const perfTitle = env.doc.createElement('div');
  perfTitle.id = 'ag-dbg-title-dynamicBgPerfPolicy';
  perfTitle.setAttribute('data-i18n', 'dynamicBg.perfPolicy.title');
  const perfDesc = env.doc.createElement('div');
  perfDesc.id = 'ag-dbg-desc-dynamicBgPerfPolicy';
  perfDesc.setAttribute('data-i18n', 'dynamicBg.perfPolicy.desc');
  const perfSeg = env.doc.createElement('div');
  perfSeg.setAttribute('data-ag-dbg-seg', 'dynamicBgPerfPolicy');
  for (const [val, i18nKey] of [
    ['balanced', 'dynamicBg.perfPolicy.balanced'],
    ['eco', 'dynamicBg.perfPolicy.eco'],
    ['ultra', 'dynamicBg.perfPolicy.ultra']
  ]) {
    const b = env.doc.createElement('button');
    b.id = `ag-dbg-perf-${val}`;
    b.setAttribute('data-val', val);
    b.setAttribute('data-i18n', i18nKey);
    perfSeg.appendChild(b);
  }
  perfRow.appendChild(perfTitle);
  perfRow.appendChild(perfDesc);
  perfRow.appendChild(perfSeg);
  paramsBody.appendChild(perfRow);

  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-dbg-advanced-body';
  advBody.hidden = false;
  const card = env.doc.createElement('div');
  card.id = 'ag-dbg-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-dbg-preview-stage';
  stage.__rect = { left: 0, top: 0, width: 440, height: 132 };
  const pvCanvas = env.doc.createElement('canvas');
  pvCanvas.id = 'ag-dbg-preview-canvas';
  stage.appendChild(pvCanvas);
  const pvReset = env.doc.createElement('button');
  pvReset.id = 'ag-dbg-preview-reset';
  card.appendChild(pvReset);
  card.appendChild(stage);
  advBody.appendChild(card);

  const resetRow = env.doc.createElement('div');
  resetRow.id = 'ag-dbg-row-reset';
  const resetBtn = env.doc.createElement('button');
  resetBtn.id = 'ag-dbg-btn-reset';
  resetRow.appendChild(resetBtn);
  advBody.appendChild(resetRow);

  paramsBody.appendChild(advBody);
  sec.appendChild(paramsBody);
  root.appendChild(sec);
  env.doc.body.appendChild(root);

  return { root, sec, advBody, perfSeg, pvCanvas, resetBtn, pvReset };
}

function runEndToEndPerfComparison() {
  const stageW = 1160;
  const stageH = 856;
  const dpr = 2.0;

  const runScenario = (perfPolicy, simulateTypingBurst) => {
    const env = createMockEnv({ innerWidth: 1440, innerHeight: 900, dpr });
    const stage = env.doc.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    stage.__rect = { left: 280, top: 44, width: stageW, height: stageH };
    const userMsg = env.doc.createElement('div');
    userMsg.setAttribute('data-testid', 'user-message');
    const composer = env.doc.createElement('div');
    composer.className = 'surface-composer';
    const editor = env.doc.createElement('textarea');
    composer.appendChild(editor);
    stage.appendChild(userMsg);
    stage.appendChild(composer);
    env.doc.body.appendChild(stage);

    const ctrl = dynamicBgMod.createDynamicBgController({
      document: env.doc,
      window: env.win,
      initialConfig: {
        dynamicBgEnabled: true,
        dynamicBgPerfPolicy: perfPolicy,
        dynamicBgThinkingMode: 'every',
        dynamicBgThinkingDurationMode: 'until_answer_end',
        dynamicBgAmbientTint: true
      },
      getIsLightTheme: () => false,
      getMainStageEl: () => stage
    });
    ctrl.start();
    ctrl.updateHostSignal({ route: `bench-${perfPolicy}`, phase: 'waiting', isGenerating: true, isThinking: true });
    for (let i = 0; i < 12; i++) env.stepRaf(56);

    const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
    const activeMetrics = ctrl.getMetrics();
    const thinkingCanvasWidth = canvas.width;
    const thinkingCanvasHeight = canvas.height;
    const thinkingPixelArea = activeMetrics.canvasPixelArea;

    ctrl.resetMetrics();
    env.doc.documentElement.styleWriteCounts.clear();

    const totalTypingEvents = 100;
    for (let step = 0; step < totalTypingEvents; step++) {
      if (simulateTypingBurst) {
        const ch = String.fromCharCode(97 + (step % 26));
        editor.value += ch;
        env.doc.dispatchEvent({ type: 'keydown', key: ch, target: editor });
        env.doc.dispatchEvent({ type: 'input', target: editor });
      }
      env.stepRaf(16);
      env.stepRaf(16);
      env.stepRaf(16);
    }

    const duringMetrics = ctrl.getMetrics();
    const auroraRgbRootWrites = env.doc.documentElement.styleWriteCounts.get('--ag-aurora-rgb') || 0;
    const renderedFrames = duringMetrics.frameCount;
    const skippedFrames = duringMetrics.throttledSkippedFrames;
    const burstFlagDuringTyping = duringMetrics.typingBurstActive;

    ctrl.updateHostSignal({ route: `bench-${perfPolicy}`, phase: 'idle', isGenerating: false, isThinking: false });
    for (let i = 0; i < 40 && ctrl.getMetrics().rafActive; i++) {
      env.stepRaf(50);
    }
    const doneMetrics = ctrl.getMetrics();
    const orphanCanvasWidthAfterDone = canvas.width;
    const orphanCanvasHeightAfterDone = canvas.height;

    ctrl.dispose();

    return {
      perfPolicy,
      thinkingCanvasWidth,
      thinkingCanvasHeight,
      thinkingPixelArea,
      renderedFrames,
      skippedFrames,
      ambientWriteCount: duringMetrics.ambientWriteCount,
      auroraRgbRootWrites,
      burstFlagDuringTyping,
      afterDoneCanvasPixelArea: doneMetrics.canvasPixelArea,
      afterDoneCanvasMounted: doneMetrics.canvasMounted,
      orphanCanvasWidthAfterDone,
      orphanCanvasHeightAfterDone
    };
  };

  const ultraBaseline = runScenario('ultra', false);
  const balancedWith100Keystrokes = runScenario('balanced', true);
  const ecoThinking = runScenario('eco', false);

  const pixelAreaReductionPct = Number((
    ((ultraBaseline.thinkingPixelArea - balancedWith100Keystrokes.thinkingPixelArea) / ultraBaseline.thinkingPixelArea) * 100
  ).toFixed(2));
  const ecoPixelAreaReductionPct = Number((
    ((ultraBaseline.thinkingPixelArea - ecoThinking.thinkingPixelArea) / ultraBaseline.thinkingPixelArea) * 100
  ).toFixed(2));
  const ambientWriteReductionPct = ultraBaseline.auroraRgbRootWrites > 0
    ? Number((((ultraBaseline.auroraRgbRootWrites - balancedWith100Keystrokes.auroraRgbRootWrites) / ultraBaseline.auroraRgbRootWrites) * 100).toFixed(2))
    : 100;

  return {
    viewport: { width: stageW, height: stageH, devicePixelRatio: dpr },
    simulatedKeystrokes: 100,
    ultraBaseline,
    balancedWith100Keystrokes,
    ecoThinking,
    pixelAreaReductionPct,
    ecoPixelAreaReductionPct,
    ambientWriteReductionPct
  };
}

test('W36-1: WebGL 零双缓冲显存参数、三档能效策略自适应分辨率无黑帧切换与设置页三档按钮联动还原', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 844, dpr: 2.0 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1200, height: 800 };
  const editor = env.doc.createElement('textarea');
  stage.appendChild(editor);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgThinkingMode: 'every',
      dynamicBgThinkingDurationMode: 'until_answer_end'
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  assert.equal(ctrl.getMetrics().perfPolicy, 'balanced');
  assert.equal(ctrl.getMetrics().activeState, 'entrance');

  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(canvas && canvas.__glOpts);
  assert.equal(canvas.__glOpts.preserveDrawingBuffer, false);
  assert.equal(canvas.__glOpts.powerPreference, 'low-power');

  assert.equal(canvas.width, 1500);
  assert.equal(canvas.height, 1000);
  assert.equal(ctrl.getMetrics().canvasPixelArea, 1500 * 1000);

  const userMsg = env.doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  stage.appendChild(userMsg);
  ctrl.updateHostSignal({ route: 'w36-policy-conv', phase: 'waiting', isGenerating: true, isThinking: true });
  for (let i = 0; i < 16; i++) env.stepRaf(56);

  assert.ok(ctrl.getMetrics().weights.entrance <= 0.02);
  assert.equal(canvas.width, 900);
  assert.equal(canvas.height, 600);
  assert.equal(canvas.style.width, '1200px');
  assert.equal(canvas.style.height, '800px');
  assert.equal(ctrl.getMetrics().canvasPixelArea, 900 * 600);
  assert.ok(canvas.__glCalls.some((c) => c[0] === 'viewport' && c[3] === 900 && c[4] === 600));

  ctrl.setConfig({ ...ctrl.getConfig(), dynamicBgPerfPolicy: 'ultra' });
  assert.equal(ctrl.getMetrics().perfPolicy, 'ultra');
  assert.equal(canvas.width, 1800);
  assert.equal(canvas.height, 1200);
  assert.equal(ctrl.getMetrics().canvasPixelArea, 1800 * 1200);
  assert.equal(ctrl.getMetrics().targetFrameIntervalMs, 56);

  ctrl.setConfig({ ...ctrl.getConfig(), dynamicBgPerfPolicy: 'eco' });
  assert.equal(ctrl.getMetrics().perfPolicy, 'eco');
  assert.equal(canvas.width, 540);
  assert.equal(canvas.height, 360);
  assert.equal(ctrl.getMetrics().canvasPixelArea, 540 * 360);
  assert.equal(ctrl.getMetrics().targetFrameIntervalMs, 84);

  ctrl.resetMetrics();
  env.stepRaf(30);
  assert.equal(ctrl.getMetrics().frameCount, 0);
  assert.equal(ctrl.getMetrics().throttledSkippedFrames, 1);
  env.stepRaf(60);
  assert.equal(ctrl.getMetrics().frameCount, 1);

  const settingsHtml = dynamicBgMod.buildDynamicBgSettingsHtml();
  assert.ok(settingsHtml.includes('id="ag-dbg-row-perf-policy"'));
  assert.ok(settingsHtml.includes('data-ag-dbg-seg="dynamicBgPerfPolicy"'));
  assert.ok(settingsHtml.includes('均衡省电'));
  assert.ok(settingsHtml.includes('超低功耗'));
  assert.ok(settingsHtml.includes('原生高刷'));

  const dom = buildSettingsDomFromHtml(env);
  let liveCfg = dynamicBgMod.normalizeDynamicBgConfig({ dynamicBgEnabled: true });
  dynamicBgMod.initDynamicBgSettings(dom.root, {
    document: env.doc,
    window: env.win,
    initialConfig: liveCfg,
    onPatch(patch) {
      liveCfg = dynamicBgMod.normalizeDynamicBgConfig({ ...liveCfg, ...patch });
      ctrl.setConfig(liveCfg);
      dynamicBgMod.renderDynamicBgSettings(dom.root, liveCfg, { lang: 'zh-CN' });
    },
    onReset() {
      liveCfg = dynamicBgMod.normalizeDynamicBgConfig({ ...dynamicBgMod.createDefaultDynamicBgConfig(), dynamicBgEnabled: true });
      ctrl.setConfig(liveCfg);
      dynamicBgMod.renderDynamicBgSettings(dom.root, liveCfg, { lang: 'zh-CN' });
    }
  });
  dynamicBgMod.renderDynamicBgSettings(dom.root, liveCfg, { lang: 'zh-CN' });

  const btnBalanced = dom.root.querySelector('#ag-dbg-perf-balanced');
  const btnEco = dom.root.querySelector('#ag-dbg-perf-eco');
  const btnUltra = dom.root.querySelector('#ag-dbg-perf-ultra');
  assert.equal(btnBalanced.textContent, '均衡省电');
  assert.equal(btnEco.textContent, '超低功耗');
  assert.equal(btnUltra.textContent, '原生高刷');
  assert.equal(btnBalanced.getAttribute('aria-checked'), 'true');

  btnEco.dispatchEvent({ type: 'click' });
  assert.equal(liveCfg.dynamicBgPerfPolicy, 'eco');
  assert.equal(ctrl.getMetrics().perfPolicy, 'eco');
  assert.equal(btnEco.getAttribute('aria-checked'), 'true');

  btnUltra.dispatchEvent({ type: 'click' });
  assert.equal(liveCfg.dynamicBgPerfPolicy, 'ultra');
  assert.equal(ctrl.getMetrics().perfPolicy, 'ultra');
  assert.equal(btnUltra.getAttribute('aria-checked'), 'true');

  dynamicBgMod.renderDynamicBgSettings(dom.root, liveCfg, { lang: 'en' });
  assert.equal(btnBalanced.textContent, 'Balanced');
  assert.equal(btnEco.textContent, 'Eco Power');
  assert.equal(btnUltra.textContent, 'Native High-Refresh');

  dom.resetBtn.dispatchEvent({ type: 'click' });
  assert.equal(liveCfg.dynamicBgPerfPolicy, 'balanced');
  assert.equal(ctrl.getMetrics().perfPolicy, 'balanced');
  assert.equal(btnBalanced.getAttribute('aria-checked'), 'true');

  dom.sec.__agDbgPreviewCtrl?.dispose?.();
  ctrl.dispose();
});

test('W36-2: 思考结束与隐藏/销毁设置预览时 Canvas 缓冲显式归零 + sessionStates > 24 有界自动淘汰', () => {
  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900, dpr: 2.0 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1200, height: 856 };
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
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  ctrl.updateHostSignal({ route: 'sess-active-pinned', phase: 'waiting', isGenerating: true, isThinking: true });
  for (let i = 0; i < 6; i++) env.stepRaf(56);
  const mountedCanvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.ok(mountedCanvas);
  assert.ok(mountedCanvas.width > 0 && mountedCanvas.height > 0);
  assert.ok(ctrl.getMetrics().canvasPixelArea > 0);

  ctrl.updateHostSignal({ route: 'sess-done-1', phase: 'idle', isGenerating: false, isThinking: false });
  assert.equal(ctrl.getMetrics().canvasMounted, false);
  assert.equal(ctrl.getMetrics().canvasPixelArea, 0);
  assert.equal(mountedCanvas.width, 0);
  assert.equal(mountedCanvas.height, 0);
  assert.equal(mountedCanvas.__lostContextCount, 1);

  for (let idx = 1; idx <= 36; idx++) {
    const rKey = `sess-hist-${idx}`;
    ctrl.updateHostSignal({ route: rKey, phase: 'waiting', isGenerating: true, isThinking: true });
    env.stepRaf(56);
    ctrl.updateHostSignal({ route: rKey, phase: 'idle', isGenerating: false, isThinking: false });
    for (let f = 0; f < 24 && ctrl.getMetrics().rafActive; f++) env.stepRaf(50);
  }
  assert.ok(ctrl.getMetrics().sessionStateCount <= 24);
  assert.equal(ctrl.getMetrics().canvasPixelArea, 0);

  const triggersBeforeReturn = ctrl.getMetrics().triggerCount;
  ctrl.updateHostSignal({ route: 'sess-active-pinned', phase: 'waiting', isGenerating: true, isThinking: true });
  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().triggerCount, triggersBeforeReturn);

  const dom = buildSettingsDomFromHtml(env);
  const pv = dynamicBgMod.createDynamicBgPreviewController(dom.root, {
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgPerfPolicy: 'balanced' }
  });
  assert.ok(pv);
  assert.ok(dom.pvCanvas.width > 0 && dom.pvCanvas.height > 0);
  assert.ok(pv.getMetrics().canvasPixelArea > 0);

  dom.advBody.hidden = true;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, false);
  assert.equal(dom.pvCanvas.width, 0);
  assert.equal(dom.pvCanvas.height, 0);
  assert.equal(pv.getMetrics().canvasPixelArea, 0);

  dom.advBody.hidden = false;
  pv.syncVisibility();
  assert.equal(pv.getMetrics().rafActive, true);
  assert.ok(dom.pvCanvas.width > 0 && dom.pvCanvas.height > 0);

  dom.sec.hidden = true;
  pv.syncVisibility();
  assert.equal(dom.pvCanvas.width, 0);
  assert.equal(dom.pvCanvas.height, 0);

  dom.sec.hidden = false;
  pv.syncVisibility();
  assert.ok(dom.pvCanvas.width > 0);

  pv.dispose();
  assert.equal(dom.pvCanvas.width, 0);
  assert.equal(dom.pvCanvas.height, 0);

  ctrl.dispose();
});

test('W36-3: 180ms 环境染色节流 + 思考/回答期键入与 IME 组合突发避让（0 次根变量写入 + 112ms 帧退让 + 480ms 自动恢复）', () => {
  assert.equal(dynamicBgMod.DYNAMIC_BG_AMBIENT_INTERVAL_MS, 180);
  assert.equal(dynamicBgMod.DYNAMIC_BG_TYPING_BURST_FRAME_INTERVAL_MS, 112);
  assert.equal(dynamicBgMod.DYNAMIC_BG_TYPING_BURST_DEBOUNCE_MS, 480);

  const env = createMockEnv({ innerWidth: 1440, innerHeight: 900, dpr: 2.0 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1200, height: 856 };
  const userMsg = env.doc.createElement('div');
  userMsg.setAttribute('data-testid', 'user-message');
  const composer = env.doc.createElement('div');
  composer.className = 'surface-composer';
  const lexicalEditor = env.doc.createElement('div');
  lexicalEditor.setAttribute('contenteditable', 'true');
  lexicalEditor.setAttribute('data-lexical-editor', 'true');
  composer.appendChild(lexicalEditor);
  stage.appendChild(userMsg);
  stage.appendChild(composer);
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgThinkingMode: 'every',
      dynamicBgThinkingDurationMode: 'until_answer_end',
      dynamicBgAmbientTint: true
    },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();

  ctrl.updateHostSignal({ route: 'w36-typing-conv', phase: 'waiting', isGenerating: true, isThinking: true });
  for (let i = 0; i < 6; i++) env.stepRaf(60);

  ctrl.resetMetrics();
  env.doc.documentElement.styleWriteCounts.clear();
  for (let i = 0; i < 15; i++) env.stepRaf(60);
  const idleThinkingWrites = env.doc.documentElement.styleWriteCounts.get('--ag-aurora-rgb') || 0;
  assert.ok(idleThinkingWrites >= 2 && idleThinkingWrites <= 6);
  assert.equal(ctrl.getMetrics().ambientWriteCount, idleThinkingWrites);

  for (const modKey of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape']) {
    env.doc.dispatchEvent({ type: 'keydown', key: modKey, target: lexicalEditor });
  }
  env.doc.dispatchEvent({ type: 'keydown', key: 'c', ctrlKey: true, target: lexicalEditor });
  assert.equal(ctrl.getMetrics().typingBurstActive, false);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-typing-burst'), false);

  ctrl.resetMetrics();
  env.doc.documentElement.styleWriteCounts.clear();

  env.doc.dispatchEvent({ type: 'keydown', key: 'Process', isComposing: true, target: lexicalEditor });
  env.doc.dispatchEvent({ type: 'compositionstart', target: lexicalEditor });
  assert.equal(ctrl.getMetrics().typingBurstActive, true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-typing-burst'), 'true');
  assert.equal(ctrl.getMetrics().targetFrameIntervalMs, 112);

  for (let i = 0; i < 10; i++) {
    env.doc.dispatchEvent({ type: 'compositionupdate', target: lexicalEditor });
    env.stepRaf(40);
  }
  env.doc.dispatchEvent({ type: 'compositionend', target: lexicalEditor });
  lexicalEditor.textContent = '继续优化渲染';
  env.doc.dispatchEvent({ type: 'input', target: lexicalEditor });

  assert.equal(ctrl.getMetrics().activeState, 'thinking');
  assert.equal(ctrl.getMetrics().typingBurstActive, true);
  assert.equal(ctrl.getMetrics().ambientWriteCount, 0);
  assert.equal(env.doc.documentElement.styleWriteCounts.get('--ag-aurora-rgb') || 0, 0);

  ctrl.updateHostSignal({ route: 'w36-typing-conv', phase: 'streaming', isGenerating: true, isThinking: false, streamingTps: 64 });
  assert.equal(ctrl.getMetrics().activeState, 'answering');
  env.doc.dispatchEvent({ type: 'keydown', key: 'a', target: lexicalEditor });
  assert.equal(ctrl.getMetrics().typingBurstActive, true);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-typing-burst'), 'true');

  ctrl.resetMetrics();
  env.stepRaf(40);
  env.stepRaf(40);
  assert.equal(ctrl.getMetrics().frameCount, 0);
  assert.ok(ctrl.getMetrics().throttledSkippedFrames >= 2);
  env.stepRaf(40);
  assert.equal(ctrl.getMetrics().frameCount, 1);
  assert.equal(ctrl.getMetrics().ambientWriteCount, 0);

  env.advanceTimersOnly(490);
  assert.equal(ctrl.getMetrics().typingBurstActive, false);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-typing-burst'), false);
  assert.equal(ctrl.getMetrics().targetFrameIntervalMs, 56);

  env.doc.dispatchEvent({ type: 'keydown', key: 'x', target: lexicalEditor });
  assert.equal(ctrl.getMetrics().typingBurstActive, true);
  assert.ok(env.timerQueue.size > 0);
  ctrl.dispose();
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-typing-burst'), false);
  assert.equal(env.timerQueue.size, 0);
});

test('W36-4: 毛玻璃合成隔离、思考期气泡模糊收紧与打字突发期零高斯模糊承接 CSS 契约校验', () => {
  const env = createMockEnv();
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  env.doc.body.appendChild(stage);

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.setStateForTest('thinking', { snapWeights: true });

  const styleEl = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_STYLE_TAG_ID);
  assert.ok(styleEl);
  const css = styleEl.textContent;

  assert.match(css, /html\.ag-dynbg-active \[data-ag-dynbg-chrome="composer"\]\s*\{[^}]*overflow:\s*visible\s*!important;[^}]*contain:\s*style;/);
  assert.match(css, /html\.ag-dynbg-active\.ag-dynbg-translucent-bubbles \[data-testid="user-message-bubble"\][\s\S]*?contain:\s*layout style;/);
  assert.match(css, /html\.ag-dynbg-active \[data-ag-dynbg-glass="bubble"\]\s*\{[^}]*contain:\s*layout style;/);
  assert.match(css, /html\.ag-dynbg-active\[data-ag-thinking-active="true"\] \[data-ag-dynbg-glass="bubble"\][\s\S]*?backdrop-filter:\s*blur\(9px\) saturate\(1\.18\)\s*!important;/);
  assert.match(css, /html\.ag-dynbg-active\[data-ag-typing-burst="true"\] \[data-ag-dynbg-glass="bubble"\][\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?background-color:\s*rgba\(24,\s*27,\s*36,\s*0\.86\)\s*!important;/);
  assert.match(css, /html\.ag-dynbg-active\.ag-dynbg-light\[data-ag-typing-burst="true"\] \[data-ag-dynbg-glass="bubble"\][\s\S]*?backdrop-filter:\s*none\s*!important;[\s\S]*?background-color:\s*rgba\(250,\s*252,\s*255,\s*0\.90\)\s*!important;/);
  assert.doesNotMatch(css, /transition:[^\n;]*backdrop-filter/);
  assert.doesNotMatch(css, /\binfinite\b/);

  ctrl.dispose();
});

test('W36-5: ultra vs 默认 balanced 思考态 + 连续 100 次打字事件量化性能基准对比（面积降幅 >= 70%、打字期根写入 = 0、结束显存 = 0）', () => {
  const perfComparison = runEndToEndPerfComparison();

  assert.ok(
    perfComparison.pixelAreaReductionPct >= 70,
    `balanced 相对 ultra 像素面积降幅必须 >= 70%，实测 ${perfComparison.pixelAreaReductionPct}%`
  );
  assert.ok(
    perfComparison.ecoPixelAreaReductionPct >= 88,
    `eco 相对 ultra 像素面积降幅必须 >= 88%，实测 ${perfComparison.ecoPixelAreaReductionPct}%`
  );
  assert.equal(
    perfComparison.balancedWith100Keystrokes.burstFlagDuringTyping,
    true
  );
  assert.equal(
    perfComparison.balancedWith100Keystrokes.auroraRgbRootWrites,
    0
  );
  assert.equal(
    perfComparison.balancedWith100Keystrokes.ambientWriteCount,
    0
  );
  assert.ok(
    perfComparison.ultraBaseline.auroraRgbRootWrites >= 5
  );
  assert.ok(
    perfComparison.balancedWith100Keystrokes.renderedFrames > 0
      && perfComparison.balancedWith100Keystrokes.renderedFrames < perfComparison.ultraBaseline.renderedFrames
  );
  assert.equal(perfComparison.balancedWith100Keystrokes.afterDoneCanvasPixelArea, 0);
  assert.equal(perfComparison.balancedWith100Keystrokes.afterDoneCanvasMounted, false);
  assert.equal(perfComparison.balancedWith100Keystrokes.orphanCanvasWidthAfterDone, 0);
  assert.equal(perfComparison.balancedWith100Keystrokes.orphanCanvasHeightAfterDone, 0);
});

module.exports = { runEndToEndPerfComparison };
