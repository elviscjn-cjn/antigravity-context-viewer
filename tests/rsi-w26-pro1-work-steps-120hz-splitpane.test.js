'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AG_METER_TEST_MODE = '1';

const workStepsMod = require('../src/renderer/work-steps-translator.js');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createSplitPaneDomHarness(initialHref) {
  const observers = [];
  const docListeners = new Map();
  let treeWalkerCalls = 0;

  class MockNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = String(nodeValue ?? '');
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.attrs = new Map();
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
      this.ownerDocument = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
      if (k === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    hasAttribute(k) {
      return this.attrs.has(k);
    }

    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
      if (k === 'contenteditable') this.isContentEditable = false;
    }

    appendChild(child) {
      child.ownerDocument = this.ownerDocument;
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : this.parentElement;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }

    matches(sel) {
      return String(sel || '').split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s.startsWith('#')) return this.id === s.slice(1);
        if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
        const containsAm = s.match(/^\[([^=*^~$\]]+)\*="([^"]*)"(?:\s+i)?\]$/);
        if (containsAm) {
          const val = this.getAttribute(containsAm[1]);
          return val !== null && val.toLowerCase().includes(containsAm[2].toLowerCase());
        }
        const prefixAm = s.match(/^\[([^=*^~$\]]+)\^="([^"]*)"(?:\s+i)?\]$/);
        if (prefixAm) {
          const val = this.getAttribute(prefixAm[1]);
          return val !== null && val.toLowerCase().startsWith(prefixAm[2].toLowerCase());
        }
        const am = s.match(/^\[([^=*^~$\]]+?)(?:="([^"]*)")?(?:\s+i)?\]$/);
        if (am) {
          const val = this.getAttribute(am[1]);
          if (val === null) return false;
          if (am[2] === undefined) return true;
          return val.toLowerCase() === am[2].toLowerCase();
        }
        return this.tagName === s.toUpperCase();
      });
    }

    closest(sel) {
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const body = new MockNode(1, 'BODY');
  const doc = {
    body,
    documentElement: body,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      const el = new MockNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new MockNode(3, null, txt);
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow) {
      treeWalkerCalls += 1;
      const list = [];
      (function walk(node) {
        if (!node) return;
        if (whatToShow === 4 && node.nodeType === 3) list.push(node);
        for (const ch of node.childNodes || []) walk(ch);
      })(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return idx < list.length ? list[idx] : null;
        }
      };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  body.ownerDocument = doc;

  const win = {
    location: { href: initialHref || 'https://antigravity.local/c/11111111-1111-1111-1111-111111111111' },
    __AGY_I18N_STATE__: { enabled: true },
    addEventListener() {},
    removeEventListener() {}
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
  }

  function emitMutations(records) {
    for (const obs of observers) {
      if (obs.active) obs.cb(records);
    }
  }

  return {
    doc,
    body,
    win,
    MockMutationObserver,
    emitMutations,
    getTreeWalkerCalls: () => treeWalkerCalls,
    resetTreeWalkerCalls: () => { treeWalkerCalls = 0; }
  };
}

test('R26-01-A: same-microtask route switch and first-frame work-step mount are never dropped', async () => {
  const h = createSplitPaneDomHarness('https://antigravity.local/c/aaaa1111-1111-1111-1111-111111111111');
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const oldPane = h.doc.createElement('div');
    oldPane.setAttribute('data-cascade-id', 'aaaa1111-1111-1111-1111-111111111111');
    const oldScope = h.doc.createElement('div');
    oldScope.setAttribute('data-testid', 'agent-response');
    const oldRow = h.doc.createElement('div');
    const oldText = h.doc.createTextNode('Running inspect old session payload');
    oldRow.appendChild(oldText);
    oldScope.appendChild(oldRow);
    oldPane.appendChild(oldScope);
    h.body.appendChild(oldPane);

    const pendingRequests = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 20,
      translateBatch: ({ texts }) => new Promise((resolve) => {
        pendingRequests.push({ texts, resolve });
      })
    });

    ctrl.start();
    await sleep(25);
    assert.equal(pendingRequests.length, 1);
    assert.equal(ctrl.getStats().inFlightCount, 1);

    h.win.location.href = 'https://antigravity.local/c/bbbb2222-2222-2222-2222-222222222222';
    h.body.removeChild(oldPane);

    const newPane = h.doc.createElement('div');
    newPane.setAttribute('data-cascade-id', 'bbbb2222-2222-2222-2222-222222222222');
    const newScope = h.doc.createElement('div');
    newScope.setAttribute('data-testid', 'agent-response');
    const thoughtRow = h.doc.createElement('div');
    const thoughtText = h.doc.createTextNode('Thought for 18s ›');
    thoughtRow.appendChild(thoughtText);
    const runRow = h.doc.createElement('div');
    const runText = h.doc.createTextNode('Running inspect first frame after pushState');
    runRow.appendChild(runText);
    newScope.appendChild(thoughtRow);
    newScope.appendChild(runRow);
    newPane.appendChild(newScope);
    h.body.appendChild(newPane);

    h.emitMutations([
      { type: 'childList', target: h.body, addedNodes: [newPane], removedNodes: [oldPane] }
    ]);

    assert.equal(ctrl.getStats().inFlightCount, 0);
    assert.ok(ctrl.getStats().pendingScanRootCount >= 1);

    pendingRequests[0].resolve({
      translations: {
        'inspect old session payload': '旧会话过时译文'
      }
    });
    await sleep(75);

    assert.equal(oldText.nodeValue, '正在运行 inspect old session payload');
    assert.equal(thoughtText.nodeValue, '已思考 18 秒 ›');
    assert.equal(pendingRequests.length, 2);

    pendingRequests[1].resolve({
      translations: {
        'inspect first frame after pushState': '检查路由切换后的首帧内容'
      }
    });
    await sleep(25);

    assert.equal(runText.nodeValue, '正在运行 检查路由切换后的首帧内容');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R26-01-B: route switch with non-childList mutation batch still schedules first-frame scan', async () => {
  const h = createSplitPaneDomHarness('https://antigravity.local/c/cccc1111-1111-1111-1111-111111111111');
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const row = h.doc.createElement('div');
    const textNode = h.doc.createTextNode('Thought for 9s ›');
    row.appendChild(textNode);
    scope.appendChild(row);
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 20
    });

    ctrl.start();
    assert.equal(textNode.nodeValue, '已思考 9 秒 ›');

    h.win.location.href = 'https://antigravity.local/c/dddd2222-2222-2222-2222-222222222222';
    const reusedRow = h.doc.createElement('div');
    const reusedText = h.doc.createTextNode('Worked for 1m 5s ›');
    reusedRow.appendChild(reusedText);
    scope.appendChild(reusedRow);

    const dummySpan = h.doc.createElement('span');
    h.body.appendChild(dummySpan);
    h.emitMutations([{ type: 'childList', target: dummySpan, addedNodes: [], removedNodes: [] }]);

    await sleep(70);
    assert.equal(reusedText.nodeValue, '已工作 1 分 5 秒 ›');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R26-01-C: 2.43.1 split-pane open (/c/uuidA -> /c/uuidA+_new -> /c/uuidA+uuidB) preserves left-pane in-flight translation', async () => {
  const uuidA = '11111111-aaaa-1111-1111-111111111111';
  const uuidB = '22222222-bbbb-2222-2222-222222222222';

  assert.deepEqual(workStepsMod.extractRouteSessionIds(`/c/${uuidA}`), [uuidA]);
  assert.deepEqual(workStepsMod.extractRouteSessionIds(`/c/${uuidA}+_new`), [uuidA, '_new']);
  assert.deepEqual(workStepsMod.extractRouteSessionIds(`/c/${uuidA}+${uuidB}`), [uuidA, uuidB]);
  assert.deepEqual(workStepsMod.extractRouteSessionIds(`/#/c/${uuidA}+${uuidB}?focused=${uuidB}`), [uuidA, uuidB]);

  const h = createSplitPaneDomHarness(`https://antigravity.local/c/${uuidA}`);
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const leftPane = h.doc.createElement('div');
    leftPane.setAttribute('data-testid', 'agent-response');
    const leftRow = h.doc.createElement('div');
    const leftText = h.doc.createTextNode('Running audit left pane work steps');
    leftRow.appendChild(leftText);
    leftPane.appendChild(leftRow);
    h.body.appendChild(leftPane);

    const pendingRequests = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 20,
      translateBatch: ({ texts }) => new Promise((resolve) => {
        pendingRequests.push({ texts, resolve });
      })
    });

    ctrl.start();
    await sleep(25);
    assert.equal(pendingRequests.length, 1);
    assert.equal(ctrl.getStats().inFlightCount, 1);
    const epochBeforeSplit = ctrl.getStats().translationEpoch;
    const sessionEpochBeforeSplit = ctrl.getStats().sessionEpoch;

    h.win.location.href = `https://antigravity.local/c/${uuidA}+_new?focused=_new`;
    const newBlankPane = h.doc.createElement('div');
    newBlankPane.setAttribute('data-pane-id', '_new');
    h.body.appendChild(newBlankPane);
    h.emitMutations([{ type: 'childList', target: h.body, addedNodes: [newBlankPane], removedNodes: [] }]);

    assert.equal(ctrl.getStats().inFlightCount, 1);
    assert.equal(ctrl.getStats().translationEpoch, epochBeforeSplit);
    assert.equal(ctrl.getStats().sessionEpoch, sessionEpochBeforeSplit);

    h.win.location.href = `https://antigravity.local/c/${uuidA}+${uuidB}?focused=${uuidB}`;
    const rightPane = h.doc.createElement('div');
    rightPane.setAttribute('data-cascade-id', uuidB);
    const rightScope = h.doc.createElement('div');
    rightScope.setAttribute('data-testid', 'agent-response');
    const rightRow = h.doc.createElement('div');
    const rightText = h.doc.createTextNode('Running inspect right split pane step');
    rightRow.appendChild(rightText);
    rightScope.appendChild(rightRow);
    rightPane.appendChild(rightScope);
    h.body.appendChild(rightPane);
    h.emitMutations([{ type: 'childList', target: h.body, addedNodes: [rightPane], removedNodes: [newBlankPane] }]);

    assert.equal(ctrl.getStats().inFlightCount, 1);
    assert.equal(ctrl.getStats().translationEpoch, epochBeforeSplit);

    await sleep(75);
    assert.equal(pendingRequests.length, 2);
    assert.equal(ctrl.getStats().inFlightCount, 2);

    pendingRequests[0].resolve({
      translations: {
        'audit left pane work steps': '审查左栏工作步骤'
      }
    });
    pendingRequests[1].resolve({
      translations: {
        'inspect right split pane step': '检查右分屏步骤'
      }
    });
    await sleep(25);

    assert.equal(leftText.nodeValue, '正在运行 审查左栏工作步骤');
    assert.equal(rightText.nodeValue, '正在运行 检查右分屏步骤');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R26-01-D: 2.43.1 split-pane replacement (/c/uuidA+uuidB -> /c/uuidA+uuidC) cancels only departed uuidB while protecting visible uuidA', async () => {
  const uuidA = '33333333-aaaa-3333-3333-333333333333';
  const uuidB = '44444444-bbbb-4444-4444-444444444444';
  const uuidC = '55555555-cccc-5555-5555-555555555555';

  const h = createSplitPaneDomHarness(`https://antigravity.local/c/${uuidA}+${uuidB}?focused=${uuidB}`);
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const leftPane = h.doc.createElement('div');
    leftPane.setAttribute('data-cascade-id', uuidA);
    const leftScope = h.doc.createElement('div');
    leftScope.setAttribute('data-testid', 'agent-response');
    const leftRow1 = h.doc.createElement('div');
    const leftText1 = h.doc.createTextNode('Running verify left pane persistence');
    leftRow1.appendChild(leftText1);
    const leftSharedRow = h.doc.createElement('div');
    const leftSharedText = h.doc.createTextNode('Running shared step phrase across panes');
    leftSharedRow.appendChild(leftSharedText);
    leftScope.appendChild(leftRow1);
    leftScope.appendChild(leftSharedRow);
    leftPane.appendChild(leftScope);

    const rightPaneB = h.doc.createElement('div');
    rightPaneB.setAttribute('data-cascade-id', uuidB);
    const rightScopeB = h.doc.createElement('div');
    rightScopeB.setAttribute('data-testid', 'agent-response');
    const rightRowB = h.doc.createElement('div');
    const rightTextB = h.doc.createTextNode('Running inspect departing right pane');
    rightRowB.appendChild(rightTextB);
    const rightSharedRowB = h.doc.createElement('div');
    const rightSharedTextB = h.doc.createTextNode('Running shared step phrase across panes');
    rightSharedRowB.appendChild(rightSharedTextB);
    rightScopeB.appendChild(rightRowB);
    rightScopeB.appendChild(rightSharedRowB);
    rightPaneB.appendChild(rightScopeB);

    h.body.appendChild(leftPane);
    h.body.appendChild(rightPaneB);

    const pendingRequests = [];
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 20,
      translateBatch: ({ texts }) => new Promise((resolve) => {
        pendingRequests.push({ texts, resolve });
      })
    });

    ctrl.start();
    await sleep(25);
    assert.equal(pendingRequests.length, 1);
    assert.equal(ctrl.getStats().inFlightCount, 3);

    h.win.location.href = `https://antigravity.local/c/${uuidA}+${uuidC}?focused=${uuidC}`;
    const rightPaneC = h.doc.createElement('div');
    rightPaneC.setAttribute('data-cascade-id', uuidC);
    const rightScopeC = h.doc.createElement('div');
    rightScopeC.setAttribute('data-testid', 'agent-response');
    const rightRowC = h.doc.createElement('div');
    const rightTextC = h.doc.createTextNode('Thought for 7s ›');
    rightRowC.appendChild(rightTextC);
    rightScopeC.appendChild(rightRowC);
    rightPaneC.appendChild(rightScopeC);
    h.body.appendChild(rightPaneC);

    h.emitMutations([{ type: 'childList', target: h.body, addedNodes: [rightPaneC], removedNodes: [] }]);

    assert.equal(ctrl.getStats().inFlightCount, 2);

    pendingRequests[0].resolve({
      translations: {
        'verify left pane persistence': '验证左栏持久保活',
        'shared step phrase across panes': '双栏共享步骤短语',
        'inspect departing right pane': '已离开右栏不应落盘'
      }
    });
    await sleep(75);

    assert.equal(leftText1.nodeValue, '正在运行 验证左栏持久保活');
    assert.equal(leftSharedText.nodeValue, '正在运行 双栏共享步骤短语');
    assert.equal(rightTextB.nodeValue, '正在运行 inspect departing right pane');
    assert.equal(rightSharedTextB.nodeValue, '正在运行 shared step phrase across panes');
    assert.equal(rightTextC.nodeValue, '已思考 7 秒 ›');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R26-02-A: 120Hz 500x characterData bursts inside .markdown-body and .surface-composer cause 0 timer churn', async () => {
  const h = createSplitPaneDomHarness('https://antigravity.local/c/66666666-1111-1111-1111-111111111111');
  const prevMO = global.MutationObserver;
  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  global.MutationObserver = h.MockMutationObserver;

  let setTimeoutCalls = 0;
  let clearTimeoutCalls = 0;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');

    const mdRoot = h.doc.createElement('div');
    mdRoot.className = 'markdown-body';
    const mdPara = h.doc.createElement('p');
    const mdText = h.doc.createTextNode('Streaming response chunk 0');
    mdPara.appendChild(mdText);
    mdRoot.appendChild(mdPara);

    const composer = h.doc.createElement('div');
    composer.className = 'surface-composer';
    const editable = h.doc.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const composerText = h.doc.createTextNode('Typing draft 0');
    editable.appendChild(composerText);
    composer.appendChild(editable);

    const thoughtBody = h.doc.createElement('div');
    thoughtBody.setAttribute('data-testid', 'thought-content');
    const thoughtPara = h.doc.createElement('p');
    const thoughtText = h.doc.createTextNode('Initial thought line');
    thoughtPara.appendChild(thoughtText);
    thoughtBody.appendChild(thoughtPara);

    scope.appendChild(thoughtBody);
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 30,
      translateBatch: async ({ texts }) => {
        const translations = {};
        for (const t of texts) translations[t] = `译文:${t}`;
        return { ok: true, translations };
      }
    });

    ctrl.start();
    await sleep(30);
    assert.equal(thoughtText.nodeValue, '译文:Initial thought line');

    scope.appendChild(mdRoot);
    h.body.appendChild(composer);

    global.setTimeout = (...args) => {
      setTimeoutCalls += 1;
      return origSetTimeout(...args);
    };
    global.clearTimeout = (...args) => {
      clearTimeoutCalls += 1;
      return origClearTimeout(...args);
    };

    const evalsBefore = ctrl.getStats().forbiddenEvalCount;
    for (let i = 1; i <= 500; i++) {
      mdText.nodeValue = `Streaming response chunk ${i}`;
      composerText.nodeValue = `Typing draft ${i}`;
      h.emitMutations([
        { type: 'characterData', target: mdText },
        { type: 'characterData', target: composerText }
      ]);
    }
    const evalsAfter = ctrl.getStats().forbiddenEvalCount;

    assert.equal(setTimeoutCalls, 0);
    assert.equal(clearTimeoutCalls, 0);
    assert.equal(evalsAfter - evalsBefore, 2);
    assert.equal(mdText.nodeValue, 'Streaming response chunk 500');
    assert.equal(composerText.nodeValue, 'Typing draft 500');

    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;

    thoughtText.nodeValue = 'Refining architecture plan after checking logs';
    h.emitMutations([{ type: 'characterData', target: thoughtText }]);
    await sleep(65);
    assert.equal(thoughtText.nodeValue, '译文:Refining architecture plan after checking logs');

    ctrl.dispose();
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
    global.MutationObserver = prevMO;
  }
});

test('R26-02-B: childList additions inside forbidden subtrees are blocked before pendingScanRoots and trigger 0 TreeWalker scans', async () => {
  const h = createSplitPaneDomHarness('https://antigravity.local/c/77777777-1111-1111-1111-111111111111');
  const prevMO = global.MutationObserver;
  const origSetTimeout = global.setTimeout;
  global.MutationObserver = h.MockMutationObserver;

  let setTimeoutCalls = 0;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const mdRoot = h.doc.createElement('div');
    mdRoot.className = 'markdown-body';
    const composer = h.doc.createElement('div');
    composer.className = 'surface-composer';
    const userMsg = h.doc.createElement('div');
    userMsg.setAttribute('data-testid', 'user-message');

    scope.appendChild(mdRoot);
    h.body.appendChild(scope);
    h.body.appendChild(composer);
    h.body.appendChild(userMsg);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      streamDebounceMs: 25
    });

    ctrl.start();
    h.resetTreeWalkerCalls();

    global.setTimeout = (...args) => {
      setTimeoutCalls += 1;
      return origSetTimeout(...args);
    };

    for (let i = 0; i < 200; i++) {
      const span = h.doc.createElement('span');
      const txt = h.doc.createTextNode(`Token ${i}`);
      span.appendChild(txt);
      mdRoot.appendChild(span);

      const rawText = h.doc.createTextNode(`Composer char ${i}`);
      composer.appendChild(rawText);

      const userSpan = h.doc.createElement('span');
      userSpan.appendChild(h.doc.createTextNode(`User note ${i}`));
      userMsg.appendChild(userSpan);

      h.emitMutations([
        { type: 'childList', target: mdRoot, addedNodes: [span], removedNodes: [] },
        { type: 'childList', target: composer, addedNodes: [rawText], removedNodes: [] },
        { type: 'childList', target: userMsg, addedNodes: [userSpan], removedNodes: [] }
      ]);
    }

    assert.equal(ctrl.getStats().pendingScanRootCount, 0);
    assert.equal(setTimeoutCalls, 0);
    assert.equal(h.getTreeWalkerCalls(), 0);

    global.setTimeout = origSetTimeout;

    const validStep = h.doc.createElement('div');
    const validText = h.doc.createTextNode('Thought for 11s ›');
    validStep.appendChild(validText);
    scope.appendChild(validStep);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [validStep], removedNodes: [] }]);

    assert.equal(ctrl.getStats().pendingScanRootCount, 1);
    await sleep(70);
    assert.equal(validText.nodeValue, '已思考 11 秒 ›');
    assert.ok(h.getTreeWalkerCalls() >= 1);

    ctrl.dispose();
  } finally {
    global.setTimeout = origSetTimeout;
    global.MutationObserver = prevMO;
  }
});
