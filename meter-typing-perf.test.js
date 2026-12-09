'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('i18n runtime observer skips active contenteditable characterData mutations without scheduling rAF or reconnecting html observer', () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, 'i18n', 'i18n-runtime.js'), 'utf8');
  let capturedCallback = null;
  let observeCalls = 0;
  let disconnectCalls = 0;
  let rafCalls = 0;

  const editorEl = {
    nodeType: 1,
    tagName: 'DIV',
    isContentEditable: true,
    getAttribute: (k) => (k === 'contenteditable' ? 'true' : null),
    hasAttribute: (k) => k === 'contenteditable',
    contains: (node) => node === editorEl || node === textNode || node === spanEl,
    closest: (sel) => (sel && sel.includes('contenteditable') ? editorEl : null)
  };
  const spanEl = {
    nodeType: 1,
    tagName: 'SPAN',
    isContentEditable: true,
    parentElement: editorEl,
    parentNode: editorEl,
    getAttribute: () => null,
    hasAttribute: () => false,
    closest: (sel) => (sel && sel.includes('contenteditable') ? editorEl : null)
  };
  const textNode = {
    nodeType: 3,
    nodeValue: 'hello',
    parentElement: spanEl,
    parentNode: spanEl,
    isConnected: true
  };

  class FakeMutationObserver {
    constructor(cb) { capturedCallback = cb; }
    observe() { observeCalls += 1; }
    disconnect() { disconnectCalls += 1; }
  }

  const fakeDoc = {
    documentElement: { nodeType: 1, tagName: 'HTML', childNodes: [], querySelectorAll: () => [] },
    body: { nodeType: 1, tagName: 'BODY', childNodes: [], querySelectorAll: () => [] },
    activeElement: editorEl,
    title: 'Antigravity',
    readyState: 'complete',
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
    createTreeWalker: () => ({ nextNode: () => null })
  };

  const sandbox = {
    window: null,
    document: fakeDoc,
    MutationObserver: FakeMutationObserver,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 },
    Set,
    Map,
    WeakSet,
    WeakMap,
    Date,
    performance: { now: () => 100 },
    setTimeout: () => 1,
    clearTimeout: () => {},
    requestAnimationFrame: () => { rafCalls += 1; return 1; },
    cancelAnimationFrame: () => {},
    console: { log: () => {}, warn: () => {}, error: () => {} },
    __AGY_I18N_CONFIG__: { enabled: true, language: 'zh-CN' },
    __AGY_I18N_DICT__: { 'Send': '发送' }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(i18nSrc, sandbox);

  assert.equal(typeof capturedCallback, 'function', 'i18n runtime must register MutationObserver');
  const observeBefore = observeCalls;
  const disconnectBefore = disconnectCalls;
  const rafBefore = rafCalls;

  for (let i = 0; i < 200; i++) {
    textNode.nodeValue = 'typed_' + i;
    capturedCallback([{ type: 'characterData', target: textNode }]);
  }

  assert.equal(rafCalls - rafBefore, 0, 'characterData inside active contenteditable must not schedule rAF flush');
  assert.equal(disconnectCalls - disconnectBefore, 0, 'characterData inside active contenteditable must not disconnect observer');
  assert.equal(observeCalls - observeBefore, 0, 'characterData inside active contenteditable must not re-observe documentElement');
});

test('composer-glow and typing-prediction-fx do not attach per-keystroke characterData MutationObservers', () => {
  const glowSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'composer-glow.js'), 'utf8');
  const fxSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
  const predSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'typing-predictor.js'), 'utf8');

  assert.equal(
    /editorMutationObserver\.observe\([^)]*characterData\s*:\s*true/.test(glowSrc),
    false,
    'composer-glow must not observe characterData:true on every keystroke'
  );
  assert.equal(
    /editorObserver\.observe\([^)]*characterData\s*:\s*true/.test(predSrc),
    false,
    'typing-predictor must not observe characterData:true on every keystroke'
  );
  assert.equal(
    /mutationObserver\.observe\([^)]*characterData\s*:\s*true/.test(fxSrc),
    false,
    'typing-prediction-fx must not observe characterData:true on every keystroke'
  );
});

test('typing-predictor debounces rapid 200-char typing without per-keystroke observer churn and detaches when disabled', () => {
  const predictorMod = require('./src/renderer/typing-predictor');
  let now = 1000;
  const timers = new Map();
  let nextTimerId = 1;
  let observerObserveCount = 0;
  let observerDisconnectCount = 0;
  let predictionRequests = 0;

  class TrackingMO {
    constructor(cb) { this.cb = cb; }
    observe() { observerObserveCount += 1; }
    disconnect() { observerDisconnectCount += 1; }
  }

  const listeners = new Map();
  const fakeDoc = {
    activeElement: null,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: () => {},
    querySelectorAll: () => []
  };
  const fakeWin = {
    MutationObserver: TrackingMO,
    getSelection: () => null
  };
  const editor = {
    nodeType: 1,
    tagName: 'DIV',
    isContentEditable: true,
    isConnected: true,
    textContent: '',
    innerText: '',
    getAttribute: (k) => (k === 'contenteditable' ? 'true' : (k === 'data-lexical-editor' ? 'true' : null)),
    hasAttribute: (k) => k === 'contenteditable' || k === 'data-lexical-editor',
    closest: (sel) => {
      if (sel && (sel.includes('data-lexical-editor') || sel.includes('contenteditable'))) return editor;
      return null;
    },
    contains: (n) => n === editor,
    getBoundingClientRect: () => ({ left: 100, top: 600, width: 500, height: 40 })
  };
  fakeDoc.activeElement = editor;

  const ctrl = predictorMod.createTypingPredictorController({
    document: fakeDoc,
    window: fakeWin,
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    requestPrediction: async () => {
      predictionRequests += 1;
      return { ok: true, suggestion: 'next step' };
    },
    getRecentTurns: () => [{ role: 'user', text: 'prev' }],
    getRouteId: () => 'conv-1',
    isGenerating: () => false
  });

  ctrl.start();
  ctrl.setEnabled(true);
  const inputHandlers = listeners.get('input') || [];
  const beforeInputHandlers = listeners.get('beforeinput') || [];

  // Simulate 200 rapid keystrokes spaced 15ms apart
  for (let i = 0; i < 200; i++) {
    now += 15;
    editor.textContent += 'a';
    editor.innerText = editor.textContent;
    for (const h of beforeInputHandlers) h({ target: editor, isComposing: false });
    for (const h of inputHandlers) h({ target: editor, isComposing: false });
    // Fire any due timers
    for (const [id, t] of Array.from(timers.entries())) {
      if (t.at <= now) {
        timers.delete(id);
        t.fn();
      }
    }
  }

  assert.equal(predictionRequests, 0, 'rapid continuous typing must debounce prediction requests to 0 until pause');
  assert.equal(observerObserveCount, 0, 'typing-predictor should not attach heavy per-keystroke editor MutationObserver');

  ctrl.setEnabled(false);
  ctrl.dispose();
});

test('typing-prediction-fx coalesces input + selectionchange + keyup into single rAF layout read per keystroke', () => {
  const fxSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
  assert.match(
    fxSrc,
    /scheduleCaretSync\s*\(/,
    'typing-prediction-fx must coalesce input/selectionchange/keyup caret measurements via scheduleCaretSync rAF'
  );
});

test('main hostDomObserver, conversation-details, and project-memory short-circuit active editor typing mutations', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'main.js'), 'utf8');
  const detailsSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'conversation-details.js'), 'utf8');
  const memSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'project-memory.js'), 'utf8');

  assert.match(
    mainSrc,
    /isActiveEditableMutationBatch/,
    'main.js hostDomObserver must short-circuit active editor mutations before compaction/DOM scans'
  );
  assert.match(
    mainSrc,
    /__AG_METER_LAST_TYPING_AT__/,
    'main.js must record typing activity timestamp to defer non-urgent background scans while typing'
  );
  assert.match(
    detailsSrc,
    /__AG_METER_LAST_TYPING_AT__|isTypingActive/,
    'conversation-details must avoid redundant recomputation during active typing bursts'
  );
  assert.match(
    memSrc,
    /__AG_METER_LAST_TYPING_AT__|isTypingActive/,
    'project-memory must avoid redundant recomputation during active typing bursts'
  );
});

test('composer-glow stepAndRender avoids per-frame syncGeometry layout/style thrashing when geometry is clean', () => {
  const glowMod = require('./src/renderer/composer-glow');
  let bcrCalls = 0;
  let computedStyleCalls = 0;
  let rafQueue = [];

  const makeEl = (tag) => {
    const attrs = new Map();
    const styleObj = {
      setProperty: () => {},
      removeProperty: () => {}
    };
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      isConnected: true,
      className: '',
      style: styleObj,
      children: [],
      parentElement: null,
      parentNode: null,
      width: 0,
      height: 0,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      appendChild(child) {
        child.parentElement = this;
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      getContext: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      contains(n) { return n === this || this.children.includes(n); },
      getBoundingClientRect() {
        bcrCalls += 1;
        return { left: 100, top: 600, width: 620, height: 84 };
      }
    };
  };

  const body = makeEl('body');
  const html = makeEl('html');
  html.appendChild(body);
  const shell = makeEl('div');
  const editor = makeEl('div');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = 'typing test';
  shell.appendChild(editor);
  body.appendChild(shell);
  shell.querySelector = (sel) => (sel && sel.includes('contenteditable') ? editor : null);
  shell.querySelectorAll = (sel) => (sel && sel.includes('contenteditable') ? [editor] : []);
  body.querySelectorAll = (sel) => {
    if (sel && (sel.includes('data-lexical-editor') || sel.includes('contenteditable'))) return [editor];
    return [];
  };
  editor.closest = () => shell;

  let now = 1000;
  const fakeDoc = {
    documentElement: html,
    body,
    head: makeEl('head'),
    activeElement: editor,
    hidden: false,
    createElement: (tag) => makeEl(tag),
    getElementById: () => null,
    querySelector: (sel) => (sel && sel.includes('contenteditable') ? editor : null),
    querySelectorAll: (sel) => (sel && (sel.includes('data-lexical-editor') || sel.includes('contenteditable')) ? [editor] : []),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const fakeWin = {
    document: fakeDoc,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: () => now },
    getComputedStyle: () => {
      computedStyleCalls += 1;
      return {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        borderRadius: '16px',
        borderTopLeftRadius: '16px',
        transform: 'none',
        filter: 'none',
        backdropFilter: 'none',
        perspective: 'none',
        contain: 'none',
        willChange: 'auto',
        position: 'static',
        zIndex: 'auto'
      };
    },
    requestAnimationFrame: (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
  };

  const mgr = glowMod.createComposerGlowController({
    document: fakeDoc,
    window: fakeWin,
    watchDocumentMutations: false,
    getExtraComposers: () => [shell],
    initialConfig: {
      enabled: true,
      trigger: 'always',
      style: 'prism',
      lineWidth: 1.5,
      glowIntensity: 0.7,
      periodSec: 4,
      arcRatio: 0.5,
      typingPulse: true,
      disableHalo: false,
      weights: { blue: 1, green: 1, yellow: 1, red: 1 }
    },
    getIsLightTheme: () => false
  });
  mgr.start();
  mgr.syncTargets();

  // Warmup initial sync
  const bcrAfterMount = bcrCalls;
  const styleAfterMount = computedStyleCalls;

  // Drive 30 consecutive animation frames (at 16ms intervals = 480ms total) with clean geometry
  for (let i = 0; i < 30; i++) {
    now += 16;
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const cb of batch) cb(now);
  }

  const bcrDuringFrames = bcrCalls - bcrAfterMount;
  const styleDuringFrames = computedStyleCalls - styleAfterMount;
  mgr.dispose();

  assert.ok(
    bcrDuringFrames <= 6,
    `expected <= 6 getBoundingClientRect calls across 30 clean animation frames, got ${bcrDuringFrames}`
  );
  assert.ok(
    styleDuringFrames <= 12,
    `expected <= 12 getComputedStyle calls across 30 clean animation frames, got ${styleDuringFrames}`
  );
});

test('typing-predictor caches extractSessionTokensFromTurns for unchanged conversation turns', () => {
  const predictorMod = require('./src/renderer/typing-predictor');
  const bigTurns = [
    { role: 'user', text: 'check src/renderer/composer-glow.js and run npm test && git status' },
    { role: 'assistant', text: 'updated extractSessionTokensFromTurns in src/renderer/typing-predictor.js '.repeat(30) }
  ];
  const first = predictorMod.extractSessionTokensFromTurns(bigTurns);
  const second = predictorMod.extractSessionTokensFromTurns(bigTurns);
  assert.equal(first, second, 'extractSessionTokensFromTurns must return cached array reference for identical turns');
});

test('typing-prediction-fx caches readEditorTypography and skips unchanged layerEl style writes', () => {
  const fxSrc = fs.readFileSync(path.join(__dirname, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
  assert.match(
    fxSrc,
    /typographyCache|cachedTypography|readEditorTypographyCache/i,
    'typing-prediction-fx must cache readEditorTypography results to avoid per-keystroke getComputedStyle'
  );
  assert.match(
    fxSrc,
    /lastLayerLeft|lastLayerStyleKey/,
    'typing-prediction-fx syncLayerGeometry must skip redundant layerEl.style writes when geometry is unchanged'
  );
});
