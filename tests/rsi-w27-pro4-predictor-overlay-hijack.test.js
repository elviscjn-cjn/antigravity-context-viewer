'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const predMod = require('../src/renderer/typing-predictor.js');

function matchSingleSelector(el, rawSel) {
  const sel = String(rawSel || '').trim();
  if (!sel || !el || el.nodeType !== 1) return false;
  if (sel === '*') return true;
  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (String(el.tagName || '').toUpperCase() !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const attrRe = /\[([^\]=^$*~|]+)(?:([*^$|~]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
  let m;
  while ((m = attrRe.exec(rest)) !== null) {
    const attrName = m[1].trim();
    const op = m[2] || '';
    const expected = m[3] ?? m[4] ?? m[5];
    const actual = el.getAttribute(attrName);
    if (!op) {
      if (actual === null) return false;
    } else if (op === '=') {
      if (actual !== expected) return false;
    } else if (op === '^=') {
      if (actual === null || !String(actual).startsWith(expected)) return false;
    } else if (op === '$=') {
      if (actual === null || !String(actual).endsWith(expected)) return false;
    } else if (op === '*=') {
      if (actual === null || !String(actual).includes(expected)) return false;
    }
  }
  rest = rest.replace(attrRe, '');
  const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) || [];
  for (const idTok of idMatches) {
    if (el.id !== idTok.slice(1)) return false;
  }
  rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
  const clsMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
  for (const clsTok of clsMatches) {
    if (!el.classList?.contains(clsTok.slice(1))) return false;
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

function createPredictorTestEnv(opts = {}) {
  let now = 50000;
  let timerSeq = 1;
  const timers = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let selectionState = { rangeCount: 0, range: null };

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
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      focusCount: 0,
      style: styleProxy,
      _rect: { left: 0, top: 0, width: 960, height: 640, right: 960, bottom: 640 },
      _computedStyle: { display: 'block', visibility: 'visible', opacity: '1' },
      get parentNode() { return this.parentElement; },
      get children() { return el.childNodes.filter((n) => n.nodeType === 1); },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => { if (c) classes.add(c); }); },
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
        if (s) el.appendChild(makeText(s));
      },
      getAttribute(k) {
        if (k === 'id') return attrs.has('id') ? attrs.get('id') : null;
        if (k === 'class') return classes.size ? Array.from(classes).join(' ') : null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        if (k === 'class') { el.className = v; return; }
        attrs.set(String(k), String(v));
      },
      removeAttribute(k) {
        if (k === 'class') { classes.clear(); return; }
        attrs.delete(String(k));
      },
      getAttributeNames() { return Array.from(attrs.keys()); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove?.();
        child.parentElement = el;
        el.childNodes.push(child);
        return child;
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
        const walk = (node) => {
          for (const ch of (node.children || [])) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() { return { ...el._rect }; },
      focus() {
        el.focusCount += 1;
        doc.activeElement = el;
      },
      dispatchEvent() { return true; }
    };
    return el;
  }

  const doc = {
    hidden: Boolean(opts.hidden),
    visibilityState: opts.visibilityState || (opts.hidden ? 'hidden' : 'visible'),
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    defaultView: null,
    createElement: (tag) => makeEl(tag),
    createTextNode: (val) => makeText(val),
    createRange() {
      return {
        startContainer: null,
        startOffset: 0,
        endContainer: null,
        endOffset: 0,
        collapsed: true,
        setStart(n, o) {
          this.startContainer = n;
          this.startOffset = o;
          if (!this.endContainer) { this.endContainer = n; this.endOffset = o; }
          this.collapsed = this.startContainer === this.endContainer && this.startOffset === this.endOffset;
        },
        setEnd(n, o) {
          this.endContainer = n;
          this.endOffset = o;
          this.collapsed = this.startContainer === this.endContainer && this.startOffset === this.endOffset;
        },
        collapse(toStart) {
          if (toStart) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; }
          else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; }
          this.collapsed = true;
        },
        selectNodeContents(n) {
          this.startContainer = n;
          this.startOffset = 0;
          this.endContainer = n;
          this.endOffset = (n.childNodes || []).length;
          this.collapsed = false;
        },
        toString() {
          if (this.startContainer === this.endContainer && this.startContainer?.nodeType === 3) {
            return String(this.startContainer.nodeValue || '').slice(this.startOffset, this.endOffset);
          }
          return '';
        }
      };
    },
    execCommand(cmd, _ui, val) {
      if (cmd === 'insertText' && doc.activeElement && doc.activeElement.getAttribute?.('contenteditable') === 'true') {
        doc.activeElement.textContent += String(val || '');
        return true;
      }
      return false;
    },
    querySelectorAll(sel) {
      const out = [];
      if (matchSelector(doc.documentElement, sel)) out.push(doc.documentElement);
      return out.concat(doc.documentElement.querySelectorAll(sel));
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    getListenerCount() {
      let n = 0;
      for (const s of docListeners.values()) n += s.size;
      return n;
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (typeof e.preventDefault !== 'function') {
        e.defaultPrevented = false;
        e.preventDefault = () => { e.defaultPrevented = true; };
      }
      if (typeof e.stopPropagation !== 'function') {
        e.stopped = false;
        e.stopPropagation = () => { e.stopped = true; };
      }
      if (typeof e.stopImmediatePropagation !== 'function') {
        e.stoppedImmediate = false;
        e.stopImmediatePropagation = () => { e.stopped = true; e.stoppedImmediate = true; };
      }
      const winSet = winListeners.get(e.type);
      if (winSet) {
        for (const fn of Array.from(winSet)) {
          fn(e);
          if (e.stoppedImmediate) return !e.defaultPrevented;
        }
        if (e.stopped) return !e.defaultPrevented;
      }
      const docSet = docListeners.get(e.type);
      if (docSet) {
        for (const fn of Array.from(docSet)) {
          fn(e);
          if (e.stoppedImmediate) return !e.defaultPrevented;
        }
      }
      return !e.defaultPrevented;
    }
  };

  doc.documentElement = makeEl('html');
  doc.head = makeEl('head');
  doc.body = makeEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const win = {
    screenX: opts.screenX ?? 120,
    screenY: opts.screenY ?? 80,
    innerWidth: 1440,
    innerHeight: 900,
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/conv-w27-1', search: '', href: 'https://127.0.0.1/c/conv-w27-1' },
    getComputedStyle: (el) => el?._computedStyle || {},
    getSelection: () => ({
      get rangeCount() { return selectionState.rangeCount; },
      get isCollapsed() { return Boolean(selectionState.range?.collapsed); },
      get anchorNode() { return selectionState.range?.startContainer || null; },
      getRangeAt: () => selectionState.range,
      removeAllRanges() { selectionState = { rangeCount: 0, range: null }; },
      addRange(r) { selectionState = { rangeCount: 1, range: r }; }
    }),
    setTimeout(fn, ms) {
      const id = timerSeq++;
      timers.set(id, { fn, due: now + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    getListenerCount() {
      let n = 0;
      for (const s of winListeners.values()) n += s.size;
      return n;
    },
    dispatchEvent(ev) {
      const e = ev || { type: '' };
      if (typeof e.preventDefault !== 'function') {
        e.defaultPrevented = false;
        e.preventDefault = () => { e.defaultPrevented = true; };
      }
      if (typeof e.stopPropagation !== 'function') {
        e.stopped = false;
        e.stopPropagation = () => { e.stopped = true; };
      }
      if (typeof e.stopImmediatePropagation !== 'function') {
        e.stoppedImmediate = false;
        e.stopImmediatePropagation = () => { e.stopped = true; e.stoppedImmediate = true; };
      }
      const set = winListeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) {
          fn(e);
          if (e.stoppedImmediate) break;
        }
      }
      return !e.defaultPrevented;
    }
  };
  doc.defaultView = win;

  function buildChatComposer(initialText = '') {
    const convView = doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'conv-w27-1');
    const msg = doc.createElement('div');
    msg.setAttribute('data-testid', 'assistant-message');
    msg.textContent = 'Finished refactoring the standalone views.';
    const composer = doc.createElement('div');
    composer.className = 'surface-composer';
    composer.setAttribute('data-testid', 'agent-input-box');
    const editor = doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = initialText;
    composer.appendChild(editor);
    convView.appendChild(msg);
    convView.appendChild(composer);
    doc.body.appendChild(convView);
    return { convView, msg, composer, editor };
  }

  function advanceTime(ms) {
    now += ms;
    const dueIds = [];
    for (const [id, item] of timers.entries()) {
      if (item.due <= now) dueIds.push(id);
    }
    for (const id of dueIds) {
      const item = timers.get(id);
      if (!item) continue;
      timers.delete(id);
      item.fn();
    }
  }

  function makeKeyEvent(key, target, extra = {}) {
    return {
      type: 'keydown',
      key,
      target,
      repeat: false,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      isComposing: false,
      keyCode: 0,
      defaultPrevented: false,
      stopped: false,
      stoppedImmediate: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.stopped = true; this.stoppedImmediate = true; },
      ...extra
    };
  }

  return {
    doc,
    win,
    getNow: () => now,
    getPendingTimerCount: () => timers.size,
    advanceTime,
    buildChatComposer,
    makeKeyEvent
  };
}

test('R27-06A: detects all standalone fullpages, docked fullpage meter, session views stage, and ignores hidden or aux dock', () => {
  const env = createPredictorTestEnv();
  const { doc, win } = env;

  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);

  const auxMeter = doc.createElement('div');
  auxMeter.id = 'ag-context-meter';
  auxMeter.setAttribute('data-dock', 'aux');
  doc.body.appendChild(auxMeter);
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);

  auxMeter.setAttribute('data-dock', 'page');
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), true);
  auxMeter.hidden = true;
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);
  auxMeter.remove();

  const overlayCases = [
    () => {
      const el = doc.createElement('section');
      el.id = 'ag-profile-home-page';
      doc.body.appendChild(el);
      return el;
    },
    () => {
      const el = doc.createElement('section');
      el.id = 'ag-context-insights-page';
      doc.body.appendChild(el);
      return el;
    },
    () => {
      const el = doc.createElement('section');
      el.id = 'ag-community-lounge-page';
      doc.body.appendChild(el);
      return el;
    },
    () => {
      const el = doc.createElement('div');
      el.setAttribute('data-ag-community-fullpage', 'true');
      doc.body.appendChild(el);
      return el;
    },
    () => {
      const stage = doc.createElement('div');
      stage.id = 'ag-om-session-views-stage';
      stage.setAttribute('data-om-session-views-stage', 'true');
      const tracePane = doc.createElement('div');
      tracePane.id = 'ag-om-session-view-trace';
      tracePane.setAttribute('data-om-session-view', 'trace');
      stage.appendChild(tracePane);
      doc.body.appendChild(stage);
      return stage;
    },
    () => {
      const stage = doc.createElement('div');
      stage.id = 'ag-om-session-views-stage';
      stage.setAttribute('data-om-session-views-stage', 'true');
      const collabPane = doc.createElement('div');
      collabPane.id = 'ag-om-session-view-collab';
      collabPane.setAttribute('data-om-session-view', 'collab');
      stage.appendChild(collabPane);
      doc.body.appendChild(stage);
      return stage;
    },
    () => {
      const meter = doc.createElement('div');
      meter.id = 'ag-context-meter';
      meter.setAttribute('data-studio-stage-overlay', 'true');
      doc.body.appendChild(meter);
      return meter;
    },
    () => {
      const el = doc.createElement('section');
      el.id = 'ag-cm-host-accounts-page';
      doc.body.appendChild(el);
      return el;
    },
    () => {
      const el = doc.createElement('section');
      el.id = 'ag-cm-host-models-page';
      doc.body.appendChild(el);
      return el;
    }
  ];

  for (const mountOverlay of overlayCases) {
    const el = mountOverlay();
    const innerBtn = doc.createElement('button');
    el.appendChild(innerBtn);
    assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), true);
    assert.equal(predMod.isInsideBlockingOverlayEl(innerBtn), true);

    el.hidden = true;
    assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);

    el.hidden = false;
    el.style.display = 'none';
    assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);
    el.remove();
  }

  doc.documentElement.setAttribute('data-ag-community-fullpage', 'true');
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), true);
  doc.documentElement.removeAttribute('data-ag-community-fullpage');
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);

  doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), true);
  doc.documentElement.setAttribute('data-om-fullpage-active', 'false');
  assert.equal(predMod.hasVisibleBlockingModalOverlay(doc, win), false);
});

test('R27-06B: blocks notifyTurnCompleted and inline scheduling on standalone fullpages and clears pending predictions with zero key hijacking', async () => {
  const env = createPredictorTestEnv();
  const { doc, win } = env;
  const dom = env.buildChatComposer('');
  let aiReqCount = 0;

  const predictor = predMod.createTypingPredictorController({
    document: doc,
    window: win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (id) => win.clearTimeout(id),
    debounceMs: 80,
    getRouteId: () => 'conv-w27-1',
    getRecentTurns: () => [
      { role: 'user', text: 'check standalone fullpage key handling' },
      { role: 'assistant', text: 'ready to verify next step' }
    ],
    requestPrediction: async () => {
      aiReqCount += 1;
      return { ok: true, suggestion: 'Run the regression suite now', model: 'MODEL_FLASH' };
    }
  });
  predictor.start();

  const overlaySpecs = [
    {
      name: 'community-lounge',
      open: () => {
        const el = doc.createElement('div');
        el.id = 'ag-community-lounge-page';
        doc.documentElement.setAttribute('data-ag-community-fullpage', 'true');
        doc.body.appendChild(el);
        return {
          el,
          close: () => {
            el.remove();
            doc.documentElement.removeAttribute('data-ag-community-fullpage');
          }
        };
      }
    },
    {
      name: 'context-insights',
      open: () => {
        const el = doc.createElement('div');
        el.id = 'ag-context-insights-page';
        doc.body.appendChild(el);
        return { el, close: () => el.remove() };
      }
    },
    {
      name: 'profile-home',
      open: () => {
        const el = doc.createElement('div');
        el.id = 'ag-profile-home-page';
        doc.body.appendChild(el);
        return { el, close: () => el.remove() };
      }
    },
    {
      name: 'page-docked-full-panel',
      open: () => {
        const el = doc.createElement('div');
        el.id = 'ag-context-meter';
        el.setAttribute('data-dock', 'page');
        doc.body.appendChild(el);
        return { el, close: () => el.remove() };
      }
    },
    {
      name: 'session-swarm-view',
      open: () => {
        const stage = doc.createElement('div');
        stage.id = 'ag-om-session-views-stage';
        stage.setAttribute('data-om-session-views-stage', 'true');
        const collab = doc.createElement('div');
        collab.setAttribute('data-om-session-view', 'collab');
        stage.appendChild(collab);
        doc.body.appendChild(stage);
        return { el: stage, close: () => stage.remove() };
      }
    }
  ];

  for (const spec of overlaySpecs) {
    doc.activeElement = dom.editor;
    predictor.clearCache();
    const primeRes = await predictor.notifyTurnCompleted({
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true,
      routeId: 'conv-w27-1'
    });
    assert.equal(primeRes.ok, true, `${spec.name}: prime suggestion should succeed`);
    assert.equal(predictor.getActiveSuggestion(dom.editor), 'Run the regression suite now');

    const countBeforeOverlay = aiReqCount;
    const focusBeforeOverlay = dom.editor.focusCount;
    const opened = spec.open();
    const pageInner = doc.createElement('div');
    opened.el.appendChild(pageInner);

    for (const key of ['Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      const ev = env.makeKeyEvent(key, pageInner);
      win.dispatchEvent(ev);
      assert.equal(ev.defaultPrevented, false, `${spec.name}: ${key} must not preventDefault`);
      assert.equal(ev.stopped, false, `${spec.name}: ${key} must not stopPropagation`);
      assert.equal(ev.stoppedImmediate, false, `${spec.name}: ${key} must not stopImmediatePropagation`);
      assert.equal(dom.editor.focusCount, focusBeforeOverlay, `${spec.name}: ${key} must not steal focus`);
      assert.equal(dom.editor.textContent, '', `${spec.name}: ${key} must not inject text into hidden editor`);
      assert.equal(predictor.getActiveSuggestion(dom.editor), '', `${spec.name}: pending suggestion must be cleared`);
    }

    const blockedTurn = await predictor.notifyTurnCompleted({
      source: 'poll-final',
      requireFocus: false,
      forceShowWhenUnfocused: true,
      routeId: 'conv-w27-1'
    });
    assert.equal(blockedTurn.skipped, true, `${spec.name}: notifyTurnCompleted must short-circuit`);
    assert.equal(blockedTurn.reason, 'blocking_overlay');
    assert.equal(aiReqCount, countBeforeOverlay);

    predictor.triggerInlineForEditor(dom.editor, 'typing');
    env.advanceTime(300);
    assert.equal(aiReqCount, countBeforeOverlay);
    assert.equal(env.getPendingTimerCount(), 0);

    opened.close();
  }

  doc.activeElement = dom.editor;
  predictor.clearCache();
  const afterCloseRes = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: 'conv-w27-1'
  });
  assert.equal(afterCloseRes.ok, true);
  const tabAcceptEv = env.makeKeyEvent('Tab', dom.editor);
  win.dispatchEvent(tabAcceptEv);
  assert.equal(tabAcceptEv.defaultPrevented, true);
  assert.equal(dom.editor.textContent, 'Run the regression suite now');

  predictor.dispose();
  assert.equal(doc.getListenerCount(), 0);
  assert.equal(win.getListenerCount(), 0);
});

test('R27-06C: guards Escape, Tab, and Arrow keys during IME composition via isComposing and keyCode 229', async () => {
  const env = createPredictorTestEnv();
  const { doc, win } = env;
  const dom = env.buildChatComposer('');
  doc.activeElement = dom.editor;

  const predictor = predMod.createTypingPredictorController({
    document: doc,
    window: win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (id) => win.clearTimeout(id),
    debounceMs: 80,
    getRouteId: () => 'conv-w27-1',
    getRecentTurns: () => [
      { role: 'user', text: 'test ime guards' },
      { role: 'assistant', text: 'ready' }
    ],
    requestPrediction: async () => ({ ok: true, suggestion: 'Verify IME behavior', model: 'MODEL_FLASH' })
  });
  predictor.start();

  const res = await predictor.notifyTurnCompleted({ routeId: 'conv-w27-1' });
  assert.equal(res.ok, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), 'Verify IME behavior');

  for (const key of ['Escape', 'Tab', 'ArrowDown']) {
    const composingEv = env.makeKeyEvent(key, dom.editor, { isComposing: true });
    win.dispatchEvent(composingEv);
    assert.equal(composingEv.defaultPrevented, false);
    assert.equal(composingEv.stopped, false);
    assert.equal(dom.editor.textContent, '');

    const key229Ev = env.makeKeyEvent(key, dom.editor, { keyCode: 229 });
    win.dispatchEvent(key229Ev);
    assert.equal(key229Ev.defaultPrevented, false);
    assert.equal(key229Ev.stopped, false);
    assert.equal(dom.editor.textContent, '');
  }

  const normalEsc = env.makeKeyEvent('Escape', dom.editor);
  win.dispatchEvent(normalEsc);
  assert.equal(normalEsc.defaultPrevented, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');

  predictor.dispose();
  assert.equal(doc.getListenerCount(), 0);
  assert.equal(win.getListenerCount(), 0);
});

test('R27-06D: enforces zero inference and clears timers when visibilityState is hidden or Windows minimized offscreen', async () => {
  const env = createPredictorTestEnv();
  const { doc, win } = env;
  const dom = env.buildChatComposer('');
  doc.activeElement = dom.editor;
  let aiReqCount = 0;

  const predictor = predMod.createTypingPredictorController({
    document: doc,
    window: win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (id) => win.clearTimeout(id),
    debounceMs: 100,
    getRouteId: () => 'conv-w27-1',
    getRecentTurns: () => [
      { role: 'user', text: 'check background silence' },
      { role: 'assistant', text: 'completed turn' }
    ],
    requestPrediction: async () => {
      aiReqCount += 1;
      return { ok: true, suggestion: 'Continue with deployment checks', model: 'MODEL_FLASH' };
    }
  });
  predictor.start();

  doc.hidden = false;
  doc.visibilityState = 'hidden';
  assert.equal(predMod.isWindowHiddenOrMinimized(doc, win), true);

  const hiddenTurn = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: 'conv-w27-1'
  });
  assert.equal(hiddenTurn.skipped, true);
  assert.equal(hiddenTurn.reason, 'busy_or_hidden');
  assert.equal(aiReqCount, 0);

  predictor.triggerInlineForEditor(dom.editor, 'typing');
  assert.equal(env.getPendingTimerCount(), 0);
  env.advanceTime(300);
  assert.equal(aiReqCount, 0);

  doc.visibilityState = 'visible';
  win.screenX = -32000;
  win.screenY = 100;
  assert.equal(predMod.isWindowHiddenOrMinimized(doc, win), true);

  const minXTurn = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: 'conv-w27-1'
  });
  assert.equal(minXTurn.skipped, true);
  assert.equal(minXTurn.reason, 'busy_or_hidden');
  assert.equal(aiReqCount, 0);

  win.screenX = 120;
  win.screenY = -32000;
  assert.equal(predMod.isWindowHiddenOrMinimized(doc, win), true);
  predictor.triggerInlineForEditor(dom.editor, 'typing');
  assert.equal(env.getPendingTimerCount(), 0);
  env.advanceTime(300);
  assert.equal(aiReqCount, 0);

  win.screenX = 120;
  win.screenY = 80;
  assert.equal(predMod.isWindowHiddenOrMinimized(doc, win), false);

  dom.editor.textContent = 'Check build';
  predictor.triggerInlineForEditor(dom.editor, 'input');
  assert.equal(env.getPendingTimerCount(), 1);

  win.screenX = -32000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(env.getPendingTimerCount(), 0);
  env.advanceTime(300);
  assert.equal(aiReqCount, 0);

  win.screenX = 120;
  win.screenY = 80;
  dom.editor.textContent = '';
  const resumedRes = await predictor.notifyTurnCompleted({
    source: 'poll-final',
    requireFocus: false,
    forceShowWhenUnfocused: true,
    routeId: 'conv-w27-1'
  });
  assert.equal(resumedRes.ok, true);
  assert.equal(aiReqCount, 1);
  assert.equal(predictor.getActiveSuggestion(dom.editor), 'Continue with deployment checks');

  win.screenY = -30000;
  const tabWhileMin = env.makeKeyEvent('Tab', dom.editor);
  win.dispatchEvent(tabWhileMin);
  assert.equal(tabWhileMin.defaultPrevented, false);
  assert.equal(dom.editor.textContent, '');
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');

  predictor.dispose();
  assert.equal(doc.getListenerCount(), 0);
  assert.equal(win.getListenerCount(), 0);
});

test('R27-06E: discards in-flight prediction if standalone fullpage opens or window minimizes before response settles', async () => {
  const env = createPredictorTestEnv();
  const { doc, win } = env;
  const dom = env.buildChatComposer('');
  doc.activeElement = dom.editor;

  let resolvePending;
  const predictor = predMod.createTypingPredictorController({
    document: doc,
    window: win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (id) => win.clearTimeout(id),
    debounceMs: 80,
    getRouteId: () => 'conv-w27-1',
    getRecentTurns: () => [
      { role: 'user', text: 'verify in-flight race' },
      { role: 'assistant', text: 'done' }
    ],
    requestPrediction: () => new Promise((resolve) => { resolvePending = resolve; })
  });
  predictor.start();

  const reqPromise = predictor.notifyTurnCompleted({ routeId: 'conv-w27-1' });
  const insightsPage = doc.createElement('div');
  insightsPage.id = 'ag-context-insights-page';
  doc.body.appendChild(insightsPage);

  resolvePending({ ok: true, suggestion: 'Should be discarded', model: 'MODEL_FLASH' });
  const settled = await reqPromise;
  assert.equal(settled.ok, false);
  assert.equal(settled.stale, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');

  insightsPage.remove();
  predictor.dispose();
  assert.equal(doc.getListenerCount(), 0);
  assert.equal(win.getListenerCount(), 0);
});
