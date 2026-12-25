'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AG_METER_TEST_MODE = '1';

const workStepsMod = require('../src/renderer/work-steps-translator.js');

const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;
const FILTER_SKIP = 3;
const SHOW_ELEMENT = 1;
const SHOW_TEXT = 4;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createSpecTreeWalkerDomHarness(options = {}) {
  const filterCallStyle = options.filterCallStyle || 'function';
  const initialHref = options.href || 'https://antigravity.local/c/aaaa1111-1111-1111-1111-111111111111';
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const walkerTelemetry = {
    createCalls: 0,
    whatToShowHistory: [],
    filterDescriptors: [],
    filterNodeVisits: 0,
    elementFilterVisits: 0,
    textFilterVisits: 0,
    rejectedSubtrees: 0,
    trackedSubtreeTextVisits: new Map(),
    trackedSubtreeElementVisits: new Map()
  };

  class SpecNode {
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
      this._trackingTag = null;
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
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null;
    }

    hasAttribute(k) {
      return this.attrs.has(String(k));
    }

    removeAttribute(k) {
      const key = String(k);
      this.attrs.delete(key);
      if (key === 'id') this.id = '';
      if (key === 'class') this.className = '';
      if (key === 'contenteditable') this.isContentEditable = false;
    }

    appendChild(child) {
      child.ownerDocument = this.ownerDocument;
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : this.parentElement;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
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

  function invokeNodeFilter(filter, node) {
    if (!filter) return FILTER_ACCEPT;
    if (filterCallStyle === 'object') {
      assert.equal(typeof filter.acceptNode, 'function');
      return filter.acceptNode(node);
    }
    if (typeof filter === 'function') return filter(node);
    if (typeof filter.acceptNode === 'function') return filter.acceptNode(node);
    return FILTER_ACCEPT;
  }

  function matchesWhatToShow(node, whatToShow) {
    const bit = 1 << (node.nodeType - 1);
    return (whatToShow & bit) !== 0;
  }

  function recordNodeVisit(node) {
    if (node._trackingTag) {
      const map = node.nodeType === 3
        ? walkerTelemetry.trackedSubtreeTextVisits
        : walkerTelemetry.trackedSubtreeElementVisits;
      map.set(node._trackingTag, (map.get(node._trackingTag) || 0) + 1);
    }
  }

  const body = new SpecNode(1, 'BODY');
  const doc = {
    body,
    documentElement: body,
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) {
      const el = new SpecNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(txt) {
      const t = new SpecNode(3, null, txt);
      t.ownerDocument = doc;
      return t;
    },
    createTreeWalker(root, whatToShow = 0xFFFFFFFF, filter = null) {
      walkerTelemetry.createCalls += 1;
      walkerTelemetry.whatToShowHistory.push(whatToShow);
      walkerTelemetry.filterDescriptors.push({
        isFunction: typeof filter === 'function',
        hasAcceptNode: Boolean(filter && typeof filter.acceptNode === 'function')
      });

      const stack = [];
      const rootKids = root && root.childNodes ? root.childNodes : [];
      for (let i = rootKids.length - 1; i >= 0; i -= 1) {
        stack.push(rootKids[i]);
      }

      return {
        nextNode() {
          while (stack.length > 0) {
            const cur = stack.pop();
            if (!cur) continue;
            let verdict = FILTER_SKIP;
            if (matchesWhatToShow(cur, whatToShow)) {
              walkerTelemetry.filterNodeVisits += 1;
              if (cur.nodeType === 1) walkerTelemetry.elementFilterVisits += 1;
              if (cur.nodeType === 3) walkerTelemetry.textFilterVisits += 1;
              recordNodeVisit(cur);
              verdict = invokeNodeFilter(filter, cur);
            }
            if (verdict === FILTER_REJECT) {
              walkerTelemetry.rejectedSubtrees += 1;
              continue;
            }
            const kids = cur.childNodes || [];
            for (let i = kids.length - 1; i >= 0; i -= 1) {
              stack.push(kids[i]);
            }
            if (verdict === FILTER_ACCEPT) {
              return cur;
            }
          }
          return null;
        }
      };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of Array.from(docListeners.get(type) || [])) {
        fn({ type, ...ev });
      }
    }
  };
  body.ownerDocument = doc;

  const win = {
    location: { href: initialHref },
    __AGY_I18N_STATE__: { enabled: true },
    screenX: 120,
    screenY: 80,
    outerWidth: 1440,
    outerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of Array.from(winListeners.get(type) || [])) {
        fn({ type, ...ev });
      }
    }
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

  function resetTelemetry() {
    walkerTelemetry.createCalls = 0;
    walkerTelemetry.whatToShowHistory = [];
    walkerTelemetry.filterDescriptors = [];
    walkerTelemetry.filterNodeVisits = 0;
    walkerTelemetry.elementFilterVisits = 0;
    walkerTelemetry.textFilterVisits = 0;
    walkerTelemetry.rejectedSubtrees = 0;
    walkerTelemetry.trackedSubtreeTextVisits.clear();
    walkerTelemetry.trackedSubtreeElementVisits.clear();
  }

  return {
    doc,
    body,
    win,
    MockMutationObserver,
    emitMutations,
    walkerTelemetry,
    resetTelemetry,
    docListeners,
    winListeners
  };
}

function buildMixedSessionDom(h) {
  const activeSessionId = 'aaaa1111-1111-1111-1111-111111111111';
  const inactiveSessionId = 'bbbb2222-2222-2222-2222-222222222222';

  const activePane = h.doc.createElement('div');
  activePane.setAttribute('data-cascade-id', activeSessionId);

  const pre = h.doc.createElement('pre');
  const code = h.doc.createElement('code');
  code.setAttribute('class', 'language-ts');
  code._trackingTag = 'pre-code-inner';
  for (let i = 0; i < 2000; i += 1) {
    const tokSpan = h.doc.createElement('span');
    tokSpan.setAttribute('class', 'tok');
    tokSpan._trackingTag = 'pre-code-inner';
    const tokText = h.doc.createTextNode(`const token_${i} = "Thought for ${i}s";`);
    tokText._trackingTag = 'pre-code-inner';
    tokSpan.appendChild(tokText);
    code.appendChild(tokSpan);
  }
  pre.appendChild(code);
  activePane.appendChild(pre);

  const mdRoot = h.doc.createElement('div');
  mdRoot.setAttribute('class', 'markdown-body');
  mdRoot.setAttribute('data-markdown-root', 'true');
  for (let i = 0; i < 120; i += 1) {
    const p = h.doc.createElement('p');
    p._trackingTag = 'markdown-inner';
    const t = h.doc.createTextNode(`Thought for ${i + 1}s in assistant markdown`);
    t._trackingTag = 'markdown-inner';
    p.appendChild(t);
    mdRoot.appendChild(p);
  }
  activePane.appendChild(mdRoot);

  const pluginPanel = h.doc.createElement('div');
  pluginPanel.setAttribute('id', 'ag-meter-root');
  pluginPanel.setAttribute('data-ag-meter-ui', 'true');
  const pluginSpan = h.doc.createElement('span');
  pluginSpan._trackingTag = 'plugin-inner';
  const pluginText = h.doc.createTextNode('Thought for 99s');
  pluginText._trackingTag = 'plugin-inner';
  pluginSpan.appendChild(pluginText);
  pluginPanel.appendChild(pluginSpan);
  activePane.appendChild(pluginPanel);

  const editorBox = h.doc.createElement('div');
  editorBox.setAttribute('contenteditable', 'true');
  const editorText = h.doc.createTextNode('Thought for 55s');
  editorText._trackingTag = 'editor-inner';
  editorBox.appendChild(editorText);
  activePane.appendChild(editorBox);

  const svgEl = h.doc.createElement('svg');
  const svgTextEl = h.doc.createElement('text');
  svgTextEl._trackingTag = 'svg-inner';
  const svgText = h.doc.createTextNode('Thought for 44s');
  svgText._trackingTag = 'svg-inner';
  svgTextEl.appendChild(svgText);
  svgEl.appendChild(svgTextEl);
  activePane.appendChild(svgEl);

  const stepScope = h.doc.createElement('div');
  stepScope.setAttribute('data-testid', 'agent-response');
  const thoughtRow = h.doc.createElement('div');
  const thoughtText = h.doc.createTextNode('Thought for 12s ›');
  thoughtRow.appendChild(thoughtText);
  const actionRow = h.doc.createElement('div');
  const actionText = h.doc.createTextNode('Running verify build pipeline');
  actionRow.appendChild(actionText);
  stepScope.appendChild(thoughtRow);
  stepScope.appendChild(actionRow);
  activePane.appendChild(stepScope);
  h.body.appendChild(activePane);

  const otherPane = h.doc.createElement('div');
  otherPane.setAttribute('data-cascade-id', inactiveSessionId);
  const otherScope = h.doc.createElement('div');
  otherScope.setAttribute('data-testid', 'agent-response');
  otherScope._trackingTag = 'other-session-inner';
  const otherText = h.doc.createTextNode('Thought for 77s ›');
  otherText._trackingTag = 'other-session-inner';
  otherScope.appendChild(otherText);
  otherPane.appendChild(otherScope);
  h.body.appendChild(otherPane);

  return {
    thoughtText,
    actionText,
    otherText,
    pluginText,
    editorText,
    svgText
  };
}

test('R32-06-A: TreeWalker uses SHOW_ELEMENT | SHOW_TEXT + FILTER_REJECT to prune 2000-span code block with 0 inner visits (function filter)', async () => {
  const h = createSpecTreeWalkerDomHarness({ filterCallStyle: 'function' });
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const refs = buildMixedSessionDom(h);
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5,
      translateBatch: async ({ texts }) => {
        const translations = {};
        for (const t of texts) translations[t] = `\u9a8c\u8bc1\u6784\u5efa:${t}`;
        return { translations };
      }
    });

    ctrl.start();
    await sleep(30);

    assert.ok(h.walkerTelemetry.createCalls >= 1);
    assert.equal(h.walkerTelemetry.whatToShowHistory[0], SHOW_ELEMENT | SHOW_TEXT);
    assert.equal(h.walkerTelemetry.filterDescriptors[0].isFunction, true);
    assert.equal(h.walkerTelemetry.filterDescriptors[0].hasAcceptNode, true);

    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('pre-code-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeElementVisits.get('pre-code-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('markdown-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('plugin-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('editor-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('svg-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('other-session-inner') || 0, 0);
    assert.ok(h.walkerTelemetry.rejectedSubtrees >= 6);

    assert.equal(refs.thoughtText.nodeValue, '\u5df2\u601d\u8003 12 \u79d2 \u203a');
    assert.ok(refs.actionText.nodeValue.includes('\u6b63\u5728\u8fd0\u884c'));
    assert.equal(refs.otherText.nodeValue, 'Thought for 77s ›');
    assert.equal(refs.pluginText.nodeValue, 'Thought for 99s');
    assert.equal(refs.editorText.nodeValue, 'Thought for 55s');
    assert.equal(refs.svgText.nodeValue, 'Thought for 44s');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R32-06-B: TreeWalker NodeFilter supports { acceptNode } object protocol with 0 inner visits in 2000-span code block', async () => {
  const h = createSpecTreeWalkerDomHarness({ filterCallStyle: 'object' });
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const refs = buildMixedSessionDom(h);
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 5
    });

    ctrl.start();
    assert.equal(h.walkerTelemetry.whatToShowHistory[0], SHOW_ELEMENT | SHOW_TEXT);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('pre-code-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeElementVisits.get('pre-code-inner') || 0, 0);
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('markdown-inner') || 0, 0);
    assert.equal(refs.thoughtText.nodeValue, '\u5df2\u601d\u8003 12 \u79d2 \u203a');
    assert.equal(refs.otherText.nodeValue, 'Thought for 77s ›');

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R32-06-C: Windows -30000 offscreen minimization triggers 0 scans during agent bursts and single merged rescan on focus', async () => {
  const h = createSpecTreeWalkerDomHarness({ filterCallStyle: 'function' });
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const pane = h.doc.createElement('div');
    pane.setAttribute('data-cascade-id', 'aaaa1111-1111-1111-1111-111111111111');
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const initRow = h.doc.createElement('div');
    const initText = h.doc.createTextNode('Thought for 5s ›');
    initRow.appendChild(initText);
    scope.appendChild(initRow);
    pane.appendChild(scope);
    h.body.appendChild(pane);

    let batchCalls = 0;
    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true,
      microBatchDelayMs: 10,
      streamDebounceMs: 25,
      translateBatch: async ({ texts }) => {
        batchCalls += 1;
        const translations = {};
        for (const t of texts) translations[t] = `\u7ffb\u8bd1:${t}`;
        return { translations };
      }
    });

    ctrl.start();
    assert.equal(initText.nodeValue, '\u5df2\u601d\u8003 5 \u79d2 \u203a');
    assert.equal(ctrl.getStats().pausedByVisibility, false);
    assert.equal(ctrl.getStats().windowVisibilityListenersAttached, true);

    h.resetTelemetry();
    batchCalls = 0;

    h.win.screenX = -32000;
    h.win.screenY = -32000;
    h.win.dispatchEvent('blur');
    h.win.dispatchEvent('resize');
    assert.equal(ctrl.getStats().pausedByVisibility, true);

    const addedTexts = [];
    for (let i = 0; i < 40; i += 1) {
      const row = h.doc.createElement('div');
      const txt = h.doc.createTextNode(`Thought for ${i + 10}s ›`);
      row.appendChild(txt);
      scope.appendChild(row);
      addedTexts.push(txt);
      h.emitMutations([{ type: 'childList', target: scope, addedNodes: [row] }]);
    }

    const streamRow = h.doc.createElement('div');
    const streamText = h.doc.createTextNode('Running inspect minimized burst');
    streamRow.appendChild(streamText);
    scope.appendChild(streamRow);
    h.emitMutations([{ type: 'characterData', target: streamText }]);

    await sleep(90);

    assert.equal(h.walkerTelemetry.createCalls, 0);
    assert.equal(batchCalls, 0);
    assert.equal(ctrl.getStats().pendingRescanOnVisible, true);
    assert.equal(addedTexts[0].nodeValue, 'Thought for 10s ›');
    assert.equal(addedTexts[39].nodeValue, 'Thought for 49s ›');
    assert.equal(streamText.nodeValue, 'Running inspect minimized burst');

    h.win.screenX = 120;
    h.win.screenY = 80;
    h.win.dispatchEvent('focus');
    h.win.dispatchEvent('resize');
    h.doc.dispatchEvent('visibilitychange');

    await sleep(40);

    assert.equal(ctrl.getStats().pausedByVisibility, false);
    assert.equal(ctrl.getStats().pendingRescanOnVisible, false);
    assert.equal(h.walkerTelemetry.createCalls, 1);
    assert.equal(addedTexts[0].nodeValue, '\u5df2\u601d\u8003 10 \u79d2 \u203a');
    assert.equal(addedTexts[39].nodeValue, '\u5df2\u601d\u8003 49 \u79d2 \u203a');
    assert.ok(streamText.nodeValue.includes('\u6b63\u5728\u8fd0\u884c'));
    assert.equal(batchCalls, 1);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R32-06-D: outerWidth/outerHeight zero minimization, multi-monitor negative screenX safety, and listener cleanup on dispose', async () => {
  const h = createSpecTreeWalkerDomHarness({ filterCallStyle: 'function' });
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    h.win.screenX = -1920;
    h.win.screenY = 0;

    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const row1 = h.doc.createElement('div');
    const txt1 = h.doc.createTextNode('Thought for 8s ›');
    row1.appendChild(txt1);
    scope.appendChild(row1);
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true
    });

    ctrl.start();
    assert.equal(ctrl.getStats().pausedByVisibility, false);
    assert.equal(txt1.nodeValue, '\u5df2\u601d\u8003 8 \u79d2 \u203a');

    h.resetTelemetry();
    h.win.outerWidth = 0;
    h.win.outerHeight = 0;
    h.win.dispatchEvent('resize');
    assert.equal(ctrl.getStats().pausedByVisibility, true);

    const row2 = h.doc.createElement('div');
    const txt2 = h.doc.createTextNode('Thought for 22s ›');
    row2.appendChild(txt2);
    scope.appendChild(row2);
    h.emitMutations([{ type: 'childList', target: scope, addedNodes: [row2] }]);
    await sleep(60);

    assert.equal(h.walkerTelemetry.createCalls, 0);
    assert.equal(txt2.nodeValue, 'Thought for 22s ›');

    h.win.outerWidth = 1440;
    h.win.outerHeight = 900;
    h.win.dispatchEvent('resize');

    assert.equal(ctrl.getStats().pausedByVisibility, false);
    assert.equal(h.walkerTelemetry.createCalls, 1);
    assert.equal(txt2.nodeValue, '\u5df2\u601d\u8003 22 \u79d2 \u203a');

    ctrl.dispose();
    assert.equal((h.docListeners.get('visibilitychange') || new Set()).size, 0);
    assert.equal((h.winListeners.get('focus') || new Set()).size, 0);
    assert.equal((h.winListeners.get('blur') || new Set()).size, 0);
    assert.equal((h.winListeners.get('resize') || new Set()).size, 0);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('R32-06-E: findFollowingTextNodesInRow prunes inline code/svg subtrees inside a step row', async () => {
  const h = createSpecTreeWalkerDomHarness({ filterCallStyle: 'function' });
  const prevMO = global.MutationObserver;
  global.MutationObserver = h.MockMutationObserver;

  try {
    const scope = h.doc.createElement('div');
    scope.setAttribute('data-testid', 'agent-response');
    const row = h.doc.createElement('div');
    const verbSpan = h.doc.createElement('span');
    const verbText = h.doc.createTextNode('Running');
    verbSpan.appendChild(verbText);

    const inlineCode = h.doc.createElement('code');
    const codeInner = h.doc.createTextNode('npm test --watch');
    codeInner._trackingTag = 'row-code-inner';
    inlineCode.appendChild(codeInner);

    const durSpan = h.doc.createElement('span');
    const durText = h.doc.createTextNode('12s');
    durSpan.appendChild(durText);

    row.appendChild(verbSpan);
    row.appendChild(inlineCode);
    row.appendChild(durSpan);
    scope.appendChild(row);
    h.body.appendChild(scope);

    const ctrl = workStepsMod.createWorkStepsTranslatorController({
      document: h.doc,
      window: h.win,
      enabled: true,
      forceActiveForTest: true
    });

    ctrl.start();
    assert.equal(verbText.nodeValue, '\u6b63\u5728\u8fd0\u884c');
    assert.equal(durText.nodeValue, '12 \u79d2');
    assert.equal(codeInner.nodeValue, 'npm test --watch');
    assert.equal(h.walkerTelemetry.trackedSubtreeTextVisits.get('row-code-inner') || 0, 0);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});
