'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const predMod = require('../src/renderer/typing-predictor.js');
const { buildRenderer } = require('../scripts/build-renderer.js');

function matchSingleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel || !el || el.nodeType !== 1) return false;
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList?.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\*?=)"([^"]*)")?\]/);
      if (!m) return false;
      const actual = el.getAttribute(m[1]);
      if (!m[2]) {
        if (actual === null) return false;
      } else if (m[2] === '=') {
        if (actual !== m[3]) return false;
      } else if (m[2] === '*=') {
        if (actual === null || !String(actual).includes(m[3])) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchCompoundSelector(el, rawSel) {
  const tokens = String(rawSel || '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  if (!matchSingleSelector(el, tokens[tokens.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = tokens.length - 2; i >= 0; i -= 1) {
    let found = false;
    while (cur && cur.nodeType === 1) {
      if (matchSingleSelector(cur, tokens[i])) {
        found = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function matchSelector(el, sel) {
  return String(sel || '').split(',').some((part) => matchCompoundSelector(el, part));
}

function createSplitPaneDomEnv(initialLoc = {}) {
  let now = 20000;
  let timerSeq = 1;
  const timers = new Map();
  let rafSeq = 1;
  const rafQueue = [];
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();

  const locationObj = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: initialLoc.pathname || '/',
    search: initialLoc.search || '',
    href: initialLoc.href || ''
  };

  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.observed = [];
      observers.push(this);
    }
    observe(target, opts) {
      this.observed.push({ target, opts });
    }
    disconnect() {
      this.observed = [];
    }
    trigger(records) {
      this._cb(records, this);
    }
  }

  function makeText(val) {
    return {
      nodeType: 3,
      nodeValue: String(val ?? ''),
      ownerDocument: doc,
      parentElement: null,
      get parentNode() { return this.parentElement; },
      get textContent() { return this.nodeValue; },
      set textContent(v) { this.nodeValue = String(v ?? ''); },
      remove() {
        if (!this.parentElement) return;
        const idx = this.parentElement.childNodes.indexOf(this);
        if (idx >= 0) this.parentElement.childNodes.splice(idx, 1);
        this.parentElement = null;
      }
    };
  }

  function makeEl(tagName) {
    const attrs = new Map();
    const classes = new Set();
    const styleMap = new Map();
    const elListeners = new Map();

    const styleProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'setProperty') return (k, v) => styleMap.set(String(k), String(v));
        if (prop === 'getPropertyValue') return (k) => styleMap.get(String(k)) || '';
        if (prop === 'removeProperty') return (k) => styleMap.delete(String(k));
        return styleMap.get(String(prop)) || '';
      },
      set(_t, prop, v) {
        styleMap.set(String(prop), String(v));
        return true;
      }
    });

    const el = {
      nodeType: 1,
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      parentElement: null,
      get parentNode() { return this.parentElement; },
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      style: styleProxy,
      _rect: { left: 100, top: 100, width: 420, height: 40, right: 520, bottom: 140 },
      _clientRectCalls: 0,
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
      get childElementCount() { return el.children.length; },
      get firstElementChild() { return el.children[0] || null; },
      get firstChild() { return el.childNodes[0] || null; },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); }
      },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get textContent() {
        return el.childNodes.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el.childNodes = [];
        const s = String(v ?? '');
        if (s.length > 0) {
          const tn = makeText(s);
          tn.parentElement = el;
          el.childNodes.push(tn);
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        if (k === 'class') return el.className || null;
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        if (k === 'class') return classes.size > 0;
        return attrs.has(String(k));
      },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove?.();
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') el.appendChild(makeText(n));
          else if (n) el.appendChild(n);
        }
      },
      prepend(...nodes) {
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
          const n = nodes[i];
          if (!n) continue;
          if (n.parentElement) n.remove?.();
          n.parentElement = el;
          el.childNodes.unshift(n);
        }
      },
      after(...nodes) {
        if (!el.parentElement) return;
        const siblings = el.parentElement.childNodes;
        const idx = siblings.indexOf(el);
        if (idx < 0) return;
        let offset = 1;
        for (const n of nodes) {
          if (!n) continue;
          if (n.parentElement) n.remove?.();
          n.parentElement = el.parentElement;
          siblings.splice(idx + offset, 0, n);
          offset += 1;
        }
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.childNodes.indexOf(el);
        if (idx >= 0) el.parentElement.childNodes.splice(idx, 1);
        el.parentElement = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getBoundingClientRect() { return { ...el._rect }; },
      getClientRects() {
        el._clientRectCalls += 1;
        return [el.getBoundingClientRect()];
      },
      matches(sel) { return matchSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = el;
        const set = elListeners.get(e.type);
        if (set) {
          for (const fn of Array.from(set)) fn(e);
        }
        return true;
      },
      focus() { doc.activeElement = el; },
      scrollIntoView() {}
    };
    return el;
  }

  const doc = {
    nodeType: 9,
    hidden: false,
    activeElement: null,
    defaultView: null,
    createElement: (t) => makeEl(t),
    createElementNS: (_ns, t) => makeEl(t),
    createTextNode: (v) => makeText(v),
    getElementById: (id) => doc.documentElement.querySelector(`#${id}`),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => docListeners.get(type)?.delete(fn),
    dispatchEvent: (ev) => {
      const set = docListeners.get(ev?.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
      return true;
    }
  };

  const win = {
    document: doc,
    location: locationObj,
    MutationObserver: FakeMutationObserver,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'relative' }),
    getSelection: () => ({ rangeCount: 0, isCollapsed: true, removeAllRanges() {}, addRange() {} }),
    setTimeout: (fn, ms) => {
      const id = timerSeq++;
      timers.set(id, { fn, at: now + (Number(ms) || 0) });
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    requestAnimationFrame: (fn) => {
      const id = rafSeq++;
      rafQueue.push({ id, fn });
      return id;
    },
    cancelAnimationFrame: (id) => {
      const idx = rafQueue.findIndex((r) => r.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => winListeners.get(type)?.delete(fn)
  };

  doc.defaultView = win;
  doc.documentElement = makeEl('HTML');
  doc.head = makeEl('HEAD');
  doc.body = makeEl('BODY');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  function buildDeepChain(root, depth) {
    let cur = root;
    for (let i = 0; i < depth; i += 1) {
      const d = makeEl('DIV');
      d.className = `nested-lvl-${i + 1}`;
      cur.appendChild(d);
      cur = d;
    }
    return cur;
  }

  function appendBareConversationPane({ userText = '', assistantText = '', projectName = '', locationLabel = 'Local' } = {}) {
    const pane = makeEl('DIV');
    pane.setAttribute('data-testid', 'conversation-view');
    if (projectName) {
      const projBtn = makeEl('BUTTON');
      projBtn.setAttribute('data-testid', 'project-selector-trigger');
      const trunc = makeEl('SPAN');
      trunc.className = 'truncate';
      trunc.textContent = projectName;
      projBtn.appendChild(trunc);
      pane.appendChild(projBtn);

      const locBtn = makeEl('BUTTON');
      locBtn.setAttribute('data-testid', 'location-selector-trigger');
      locBtn.textContent = locationLabel;
      pane.appendChild(locBtn);
    }
    if (userText) {
      const u = makeEl('DIV');
      u.setAttribute('data-bubble-side', 'right');
      u.textContent = userText;
      pane.appendChild(u);
    }
    if (assistantText) {
      const a = makeEl('DIV');
      a.setAttribute('data-bubble-side', 'left');
      a.textContent = assistantText;
      pane.appendChild(a);
    }
    const composer = makeEl('DIV');
    composer.className = 'surface-composer';
    const editor = makeEl('DIV');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    composer.appendChild(editor);
    pane.appendChild(composer);
    doc.body.appendChild(pane);
    return {
      pane,
      composer,
      editor,
      projectTrigger: pane.querySelector('[data-testid="project-selector-trigger"]')
    };
  }

  return {
    doc,
    win,
    location: locationObj,
    observers,
    rafQueue,
    FakeMutationObserver,
    makeEl,
    buildDeepChain,
    appendBareConversationPane,
    getNow: () => now,
    advanceNow: (ms) => { now += ms; },
    flushRaf: () => {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.fn(now);
      return batch.length;
    }
  };
}

function createNextPromptHarness(env, { stateOverrides = {}, predictImpl = null } = {}) {
  const npSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'next-prompt.js'), 'utf8');
  const state = {
    route: null,
    projectKey: 'D:/WorkspaceA',
    sessionTimeline: null,
    timelineData: null,
    latest: null,
    sessionCalls: [],
    count: 0,
    disposed: false,
    ...stateOverrides
  };
  env.win.contextMeterAPI = {
    predictNextPrompt: predictImpl || (async (payload) => ({
      ok: true,
      cascadeId: payload.cascadeId,
      suggestion: `Next for ${payload.cascadeId}`,
      model: 'MODEL_TEST'
    }))
  };
  const sandbox = {
    window: env.win,
    document: env.doc,
    location: env.location,
    MutationObserver: env.FakeMutationObserver,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    state,
    localStorage: { getItem: () => null, setItem: () => {} },
    activeDisposers: new Set(),
    sameRouteId: (a, b) => Boolean(a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase()),
    hasLiveHttpBridge: () => false,
    hasHostTransport: () => false,
    console,
    Set, Map, Array, Object, String, Number, Boolean, Date, Math, RegExp, Promise,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout
  };
  vm.runInNewContext(
    `${npSrc}\n;globalThis.__np = { nextPromptState, setEnabled: (v) => { nextPromptEnabled = Boolean(v); }, findActiveVisibleComposer, resolveComposerSessionScope, extractTurnsFromVisibleConversationDom, extractRecentTurnsFromActiveSession, maybeRequestNextPromptPrediction, isNextPromptChatTargetOutsideEditorFast, cachedNextPromptConvViews, refreshCachedNextPromptConvViews, watchNextPromptDraft, disposeNextPrompt };`,
    sandbox
  );
  return { state, np: sandbox.__np };
}

test('R17-09 next-prompt: 2.43.1 split-pane slot binding without data-cascade-id, unfocused right-pane targeting, 32-level observer cache, and 256-entry bounds', async () => {
  const leftId = '11111111-1111-4111-8111-111111111111';
  const rightId = '22222222-2222-4222-8222-222222222222';
  const env = createSplitPaneDomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });

  const left = env.appendBareConversationPane({
    userText: 'Left pane ask about billing_left.ts',
    assistantText: 'Left pane finished billing_left.ts checks.'
  });
  const right = env.appendBareConversationPane({
    userText: 'Right pane ask about router_right.ts',
    assistantText: 'Right pane finished router_right.ts checks.'
  });

  const capturedPayloads = [];
  const { np } = createNextPromptHarness(env, {
    stateOverrides: { route: `${leftId}+${rightId}` },
    predictImpl: async (payload) => {
      capturedPayloads.push(payload);
      return {
        ok: true,
        cascadeId: payload.cascadeId,
        suggestion: payload.cascadeId === rightId ? 'Run router_right.ts integration tests' : 'Check billing_left.ts',
        model: 'MODEL_FLASH'
      };
    }
  });
  np.setEnabled(true);

  const leftScope = np.resolveComposerSessionScope(left.editor, null);
  const rightScope = np.resolveComposerSessionScope(right.editor, null);
  assert.equal(leftScope.routeId, leftId);
  assert.equal(rightScope.routeId, rightId);
  assert.notEqual(leftScope.scopeKey, rightScope.scopeKey);

  env.doc.activeElement = env.doc.body;
  assert.equal(np.findActiveVisibleComposer(null), right.composer);
  assert.equal(np.findActiveVisibleComposer(`${leftId}+${rightId}`), right.composer);
  assert.equal(np.findActiveVisibleComposer(leftId), left.composer);

  const predRes = await np.maybeRequestNextPromptPrediction({ source: 'manual-test', bypassCache: true });
  assert.equal(predRes.ok, true);
  assert.equal(capturedPayloads.length, 1);
  assert.equal(capturedPayloads[0].cascadeId, rightId);
  const sentText = capturedPayloads[0].turns.map((t) => t.text).join('\n');
  assert.ok(sentText.includes('router_right.ts'));
  assert.equal(sentText.includes('billing_left.ts'), false);
  assert.equal(np.nextPromptState.composerEl, right.composer);
  assert.equal(right.composer.querySelector('[data-ag-next-prompt-ghost="true"]') !== null, true);
  assert.equal(left.composer.querySelector('[data-ag-next-prompt-ghost="true"]'), null);

  env.location.search = `?focused=${leftId}`;
  assert.equal(np.findActiveVisibleComposer(null), left.composer);

  env.location.search = '';
  assert.equal(np.findActiveVisibleComposer(null), null);

  env.location.search = `?focused=${rightId}`;
  const deepRightNode = env.buildDeepChain(right.pane, 26);
  np.cachedNextPromptConvViews.clear();
  assert.equal(np.isNextPromptChatTargetOutsideEditorFast(deepRightNode, left.editor, left.composer), true);
  assert.equal(np.cachedNextPromptConvViews.has(right.pane), true);
  np.refreshCachedNextPromptConvViews(true);
  assert.equal(np.cachedNextPromptConvViews.has(left.pane), true);
  assert.equal(np.cachedNextPromptConvViews.has(right.pane), true);

  let transientFail = false;
  const { np: boundedNp } = createNextPromptHarness(env, {
    stateOverrides: { route: rightId },
    predictImpl: async (payload) => {
      if (transientFail) return { ok: false, reason: 'missing_assistant_reply' };
      return { ok: true, cascadeId: payload.cascadeId, suggestion: `Sug ${payload.turnId}`, model: 'MODEL_FLASH' };
    }
  });
  boundedNp.setEnabled(true);
  for (let i = 0; i < 300; i += 1) {
    await boundedNp.maybeRequestNextPromptPrediction({
      composer: right.composer,
      routeId: rightId,
      turnKey: `turn-ok-${i}`,
      bypassCache: true,
      turns: [
        { role: 'user', text: `User turn ${i}` },
        { role: 'assistant', text: `Assistant reply ${i}` }
      ]
    });
  }
  assert.equal(boundedNp.nextPromptState.attemptedTurnKeys.size, 256);
  assert.equal(boundedNp.nextPromptState.attemptedTurnKeys.has('turn-ok-0'), false);
  assert.equal(boundedNp.nextPromptState.attemptedTurnKeys.has('turn-ok-299'), true);

  transientFail = true;
  for (let i = 0; i < 280; i += 1) {
    await boundedNp.maybeRequestNextPromptPrediction({
      composer: right.composer,
      routeId: rightId,
      turnKey: `turn-retry-${i}`,
      bypassCache: true,
      turns: [
        { role: 'user', text: `Retry user ${i}` },
        { role: 'assistant', text: `Retry reply ${i}` }
      ]
    });
  }
  assert.equal(boundedNp.nextPromptState._retriedTurnKeys.size, 256);
  assert.equal(boundedNp.nextPromptState._retriedTurnKeys.has('turn-retry-0'), false);
  assert.equal(boundedNp.nextPromptState._retriedTurnKeys.has('turn-retry-279'), true);

  np.disposeNextPrompt();
  boundedNp.disposeNextPrompt();
  assert.equal(np.cachedNextPromptConvViews.size, 0);
});

test('R17-09 typing-predictor: 2.43.1 split-pane isolation, unfocused focused-slot targeting, 32-level right-pane stream short-circuit, and bounded lastTurnHintByRoute', async () => {
  const leftId = '33333333-3333-4333-8333-333333333333';
  const rightId = '44444444-4444-4444-8444-444444444444';
  const env = createSplitPaneDomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });

  const left = env.appendBareConversationPane({
    userText: 'Left question',
    assistantText: 'Left answer'
  });
  const right = env.appendBareConversationPane({
    userText: 'Right question',
    assistantText: 'Right answer'
  });

  const payloads = [];
  const overlayEvents = [];
  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    debounceMs: 40,
    now: () => env.getNow(),
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout,
    getRouteId: () => `${leftId}+${rightId}`,
    getProjectKey: () => 'D:/SplitRepo',
    getRecentTurns: (ed) => {
      if (left.pane.contains(ed)) {
        return [{ role: 'user', text: 'Left question' }, { role: 'assistant', text: 'Left answer' }];
      }
      return [{ role: 'user', text: 'Right question' }, { role: 'assistant', text: 'Right answer' }];
    },
    requestPrediction: async (payload) => {
      payloads.push(payload);
      return {
        ok: true,
        cascadeId: payload.cascadeId,
        suggestion: payload.cascadeId === rightId ? 'Right followup suggestion' : 'Left followup suggestion',
        model: 'MODEL_FLASH'
      };
    },
    onPredictionChange: (ev) => overlayEvents.push(ev)
  });
  predictor.start();

  env.doc.activeElement = env.doc.body;
  const unfocusedRightRes = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: `${leftId}+${rightId}`,
    turnHint: 'hint-right-1'
  });
  assert.equal(unfocusedRightRes.ok, true);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].cascadeId, rightId);
  assert.equal(predictor.getActiveSuggestion(right.editor), 'Right followup suggestion');
  assert.equal(predictor.getActiveSuggestion(left.editor), '');

  env.doc.activeElement = left.editor;
  const leftRes = await predictor.requestImmediateForTest(left.editor, 'followup', 'test-left');
  assert.equal(leftRes.ok, true);
  assert.equal(payloads.length, 2);
  assert.equal(payloads[1].cascadeId, leftId);
  assert.equal(predictor.getActiveSuggestion(left.editor), 'Left followup suggestion');

  const deepRightStream = env.buildDeepChain(right.pane, 26);
  const activeObserver = env.observers.find((obs) => obs.observed.length > 0);
  assert.ok(activeObserver);
  let draftReadsDuringStream = 0;
  const origDesc = Object.getOwnPropertyDescriptor(left.editor, 'textContent');
  Object.defineProperty(left.editor, 'textContent', {
    configurable: true,
    get() {
      draftReadsDuringStream += 1;
      return origDesc.get.call(this);
    },
    set(v) {
      return origDesc.set.call(this, v);
    }
  });
  for (let f = 0; f < 60; f += 1) {
    activeObserver.trigger([{ type: 'childList', target: deepRightStream, addedNodes: [env.makeEl('SPAN')], removedNodes: [] }]);
  }
  assert.equal(draftReadsDuringStream, 0);
  assert.equal(predictor.getActiveSuggestion(left.editor), 'Left followup suggestion');
  Object.defineProperty(left.editor, 'textContent', origDesc);

  env.doc.activeElement = env.doc.body;
  env.location.search = '';
  const noFocusRes = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true
  });
  assert.equal(noFocusRes.skipped, true);
  assert.equal(noFocusRes.reason, 'no_editor');

  env.location.pathname = `/c/${leftId}+_new`;
  env.location.search = '?focused=_new';
  const blankRightRes = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: `${leftId}+_new`
  });
  assert.equal(blankRightRes.ok, true);
  assert.equal(payloads[payloads.length - 1].cascadeId, undefined);
  assert.equal(predictor.getActiveSuggestion(right.editor), 'Left followup suggestion');
  assert.equal(predictor.getActiveSuggestion(left.editor), '');

  const blankRightDirectRes = await predictor.notifyTurnCompleted({
    editorEl: right.editor,
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: leftId
  });
  assert.equal(blankRightDirectRes.ok, true);
  assert.equal(payloads[payloads.length - 1].cascadeId, undefined);

  predictor.dispose();

  const hintEnv = createSplitPaneDomEnv({ pathname: '/c/hint-route-0', search: '' });
  const single = hintEnv.appendBareConversationPane({});
  let currentHintRoute = 'hint-route-0';
  let hintReqCount = 0;
  const hintPredictor = predMod.createTypingPredictorController({
    document: hintEnv.doc,
    window: hintEnv.win,
    debounceMs: 20,
    cacheLimit: 512,
    now: () => hintEnv.getNow(),
    setTimeout: hintEnv.win.setTimeout,
    clearTimeout: hintEnv.win.clearTimeout,
    getRouteId: () => currentHintRoute,
    getProjectKey: () => 'D:/HintRepo',
    getRecentTurns: () => [],
    requestPrediction: async (payload) => {
      hintReqCount += 1;
      return { ok: true, cascadeId: payload.cascadeId, suggestion: `S-${hintReqCount}`, model: 'MODEL_FLASH' };
    }
  });
  hintPredictor.start();
  hintEnv.doc.activeElement = single.editor;

  for (let i = 0; i < 270; i += 1) {
    currentHintRoute = `hint-route-${i}`;
    hintEnv.location.pathname = `/c/${currentHintRoute}`;
    await hintPredictor.notifyTurnCompleted({
      source: 'poll-final',
      routeId: currentHintRoute,
      hasCompletedSessionActivity: true,
      turnHint: `th-${i}`
    });
  }
  assert.equal(hintReqCount, 270);

  hintPredictor.dismiss('reset-active');
  currentHintRoute = 'hint-route-269';
  hintEnv.location.pathname = '/c/hint-route-269';
  const newestHit = await hintPredictor.notifyTurnCompleted({
    source: 'focus-empty',
    routeId: currentHintRoute,
    hasCompletedSessionActivity: true
  });
  assert.equal(newestHit.cached, true);
  assert.equal(hintReqCount, 270);

  currentHintRoute = 'hint-route-0';
  hintEnv.location.pathname = '/c/hint-route-0';
  const evictedMiss = await hintPredictor.notifyTurnCompleted({
    source: 'focus-empty',
    routeId: currentHintRoute,
    hasCompletedSessionActivity: true
  });
  assert.equal(evictedMiss.cached, undefined);
  assert.equal(hintReqCount, 271);
  hintPredictor.dispose();
});

test('R17-10 project-memory: split-pane 120Hz right-pane stream causes zero getClientRects reflows while watchModalOrRow is active, and pickFocusedProjectTrigger maps /c/left+right?focused= slots', async () => {
  const leftId = '55555555-5555-4555-8555-555555555555';
  const rightId = '66666666-6666-4666-8666-666666666666';
  const env = createSplitPaneDomEnv({
    pathname: `/c/${leftId}+${rightId}`,
    search: `?focused=${rightId}`
  });

  const perms = env.makeEl('SECTION');
  perms.id = 'agent-permissions';
  env.doc.body.appendChild(perms);

  const left = env.appendBareConversationPane({ projectName: 'LeftProj' });
  const right = env.appendBareConversationPane({ projectName: 'RightProj' });
  const deepLeft = env.buildDeepChain(left.pane, 26);
  const deepRight = env.buildDeepChain(right.pane, 26);
  const unrelatedAside = env.makeEl('ASIDE');
  env.doc.body.appendChild(unrelatedAside);

  const pmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'project-memory.js'), 'utf8');
  const requests = [];
  const sandbox = {
    document: env.doc,
    window: env.win,
    location: env.location,
    MutationObserver: env.FakeMutationObserver,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    performance: { now: () => env.getNow() },
    URLSearchParams,
    CustomEvent: function CustomEvent(type, init) { return { type, detail: init?.detail }; },
    console, Set, Map, Array, Object, String, Number, Boolean, Date, Math, RegExp, Promise, JSON,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout
  };
  vm.runInNewContext(`${pmSrc}\n;globalThis.__createPM = createProjectMemory;`, sandbox);

  const ctrl = sandbox.__createPM({
    language: () => 'en',
    dateLocale: () => 'en-US',
    t: (k) => k,
    isPluginMode: () => true,
    conversation: () => '',
    openSettings() {},
    request: async (payload) => {
      requests.push(payload);
      return { ok: true, enabled: true, project: payload?.draft?.name || 'None', notes: [] };
    }
  });

  assert.ok(env.doc.getElementById('ag-ws-memory-setting'));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].draft?.name, 'RightProj');

  env.location.search = `?focused=${leftId}`;
  ctrl.sync();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].draft?.name, 'LeftProj');

  env.location.search = '';
  ctrl.sync();
  assert.equal(requests.length, 3);
  assert.equal(requests[2].draft, null);

  env.location.search = `?focused=${rightId}`;
  ctrl.sync();
  assert.equal(requests.length, 4);
  assert.equal(requests[3].draft?.name, 'RightProj');

  left.projectTrigger._clientRectCalls = 0;
  right.projectTrigger._clientRectCalls = 0;
  env.rafQueue.length = 0;

  const pmObserver = env.observers[env.observers.length - 1];
  assert.ok(pmObserver);

  for (let frame = 0; frame < 120; frame += 1) {
    env.advanceNow(8);
    pmObserver.trigger([
      { type: 'childList', target: deepRight, addedNodes: [env.makeEl('SPAN')], removedNodes: [] },
      { type: 'childList', target: deepLeft, addedNodes: [env.makeEl('SPAN')], removedNodes: [] },
      { type: 'childList', target: unrelatedAside, addedNodes: [env.makeEl('DIV')], removedNodes: [] }
    ]);
  }
  assert.equal(env.rafQueue.length, 0);
  assert.equal(left.projectTrigger._clientRectCalls, 0);
  assert.equal(right.projectTrigger._clientRectCalls, 0);

  pmObserver.trigger([
    { type: 'attributes', attributeName: 'aria-label', target: right.projectTrigger }
  ]);
  assert.equal(env.rafQueue.length, 1);
  env.flushRaf();

  pmObserver.trigger([
    { type: 'childList', target: perms, addedNodes: [env.makeEl('DIV')], removedNodes: [] }
  ]);
  assert.equal(env.rafQueue.length, 1);
  env.flushRaf();

  ctrl.dispose();
});

test('dual-target renderer build succeeds to temporary AG_RENDERER_OUT paths without mutating repo artifacts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w17-pro5-build-'));
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.js');
    const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');
    const desktopRes = buildRenderer({ targetFile: desktopOut });
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(desktopRes.bytes > 10000);
    assert.ok(ideRes.bytes > 1000);
    const desktopBundle = fs.readFileSync(desktopOut, 'utf8');
    assert.ok(desktopBundle.includes('NEXT_PROMPT_TURN_KEY_MAX'));
    assert.ok(desktopBundle.includes('LAST_TURN_HINT_LIMIT'));
    assert.ok(desktopBundle.includes('CONV_VIEW_ANCESTOR_MAX_DEPTH'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
