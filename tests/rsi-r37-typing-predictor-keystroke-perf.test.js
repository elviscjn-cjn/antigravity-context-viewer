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

function createPerfHarness() {
  let now = 100000;
  let timerSeq = 1;
  const timers = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let selectionState = { rangeCount: 0, range: null };

  const counters = {
    getComputedStyle: 0,
    getBoundingClientRect: 0,
    querySelectorAll: 0
  };

  function resetCounters() {
    counters.getComputedStyle = 0;
    counters.getBoundingClientRect = 0;
    counters.querySelectorAll = 0;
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
      childNodes: [],
      hidden: false,
      disabled: false,
      readOnly: false,
      style: styleProxy,
      _rect: { left: 20, top: 20, width: 640, height: 120, right: 660, bottom: 140 },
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
      getBoundingClientRect() {
        counters.getBoundingClientRect += 1;
        return { ...el._rect };
      },
      focus() { doc.activeElement = el; },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = normalizeEvent(ev, el);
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
          if (e.stopped) return !e.defaultPrevented;
        }
        const localSet = elListeners.get(e.type);
        if (localSet) {
          for (const fn of Array.from(localSet)) {
            fn(e);
            if (e.stoppedImmediate) return !e.defaultPrevented;
          }
        }
        return !e.defaultPrevented;
      }
    };
    return el;
  }

  function normalizeEvent(ev, fallbackTarget) {
    const e = ev || { type: '' };
    if (!e.target && fallbackTarget) e.target = fallbackTarget;
    if (typeof e.preventDefault !== 'function') {
      e.defaultPrevented = false;
      e.preventDefault = function () { this.defaultPrevented = true; };
    }
    if (typeof e.stopPropagation !== 'function') {
      e.stopped = false;
      e.stopPropagation = function () { this.stopped = true; };
    }
    if (typeof e.stopImmediatePropagation !== 'function') {
      e.stoppedImmediate = false;
      e.stopImmediatePropagation = function () { this.stopped = true; this.stoppedImmediate = true; };
    }
    return e;
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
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
      counters.querySelectorAll += 1;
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
    dispatchEvent(ev) {
      const e = normalizeEvent(ev, doc);
      const winSet = winListeners.get(e.type);
      if (winSet) {
        for (const fn of Array.from(winSet)) {
          fn(e);
          if (e.stoppedImmediate) return !e.defaultPrevented;
        }
        if (e.stopped) return !e.defaultPrevented;
      }
      const set = docListeners.get(e.type);
      if (set) {
        for (const fn of Array.from(set)) {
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

  const location = {
    protocol: 'https:',
    hostname: '127.0.0.1',
    pathname: '/c/conv-r37-1',
    search: '',
    href: 'https://127.0.0.1/c/conv-r37-1'
  };

  const win = {
    screenX: 100,
    screenY: 80,
    innerWidth: 1440,
    innerHeight: 900,
    location,
    performance: { now: () => now },
    getComputedStyle(el) {
      counters.getComputedStyle += 1;
      return el?._computedStyle || {};
    },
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
    dispatchEvent(ev) {
      const e = normalizeEvent(ev, win);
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

  function mountConversationComposer(initialText = '') {
    const convView = doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'conv-r37-1');
    convView.setAttribute('data-workspace-path', 'D:/RepoR37');
    for (let i = 0; i < 12; i += 1) {
      const msg = doc.createElement('div');
      msg.setAttribute('data-testid', i % 2 === 0 ? 'user-message' : 'assistant-message');
      msg.textContent = `Message turn #${i} discussing src/renderer/typing-predictor.js and keystroke latency`;
      convView.appendChild(msg);
    }
    const composer = doc.createElement('div');
    composer.className = 'surface-composer';
    composer.setAttribute('data-testid', 'agent-input-box');
    const editor = doc.createElement('div');
    editor.setAttribute('data-lexical-editor', 'true');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('role', 'combobox');
    const p = doc.createElement('p');
    const txt = doc.createTextNode(initialText);
    p.appendChild(txt);
    editor.appendChild(p);
    composer.appendChild(editor);
    convView.appendChild(composer);
    doc.body.appendChild(convView);

    const hiddenSettingsModal = doc.createElement('div');
    hiddenSettingsModal.className = 'settings-modal-container';
    hiddenSettingsModal._computedStyle = { display: 'none', visibility: 'visible', opacity: '1' };
    doc.body.appendChild(hiddenSettingsModal);

    const zeroRectDialog = doc.createElement('div');
    zeroRectDialog.setAttribute('role', 'dialog');
    zeroRectDialog.setAttribute('aria-modal', 'true');
    zeroRectDialog._rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    doc.body.appendChild(zeroRectDialog);

    doc.activeElement = editor;
    syncCaretToEnd(txt);
    return { convView, composer, editor, p, txt, hiddenSettingsModal, zeroRectDialog };
  }

  function syncCaretToEnd(txtNode) {
    const r = doc.createRange();
    const len = String(txtNode.nodeValue || '').length;
    r.setStart(txtNode, len);
    r.setEnd(txtNode, len);
    selectionState = { rangeCount: 1, range: r };
  }

  function simulateTypingChar(editor, txtNode, ch) {
    editor.dispatchEvent({
      type: 'keydown',
      key: ch,
      target: editor,
      repeat: false,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      isComposing: false,
      keyCode: ch.toUpperCase().charCodeAt(0)
    });
    editor.dispatchEvent({
      type: 'beforeinput',
      data: ch,
      inputType: 'insertText',
      target: editor,
      isComposing: false
    });
    txtNode.nodeValue = String(txtNode.nodeValue || '') + ch;
    syncCaretToEnd(txtNode);
    editor.dispatchEvent({
      type: 'input',
      data: ch,
      inputType: 'insertText',
      target: editor,
      isComposing: false
    });
  }

  return {
    doc,
    win,
    location,
    counters,
    resetCounters,
    getNow: () => now,
    getPendingTimerCount: () => timers.size,
    advanceTime,
    mountConversationComposer,
    syncCaretToEnd,
    simulateTypingChar
  };
}

test('R37-01A: host busy typing 20 letter keys performs O(1) short-circuit with zero getComputedStyle and zero getBoundingClientRect calls', async () => {
  const env = createPerfHarness();
  const dom = env.mountConversationComposer('');
  let hostBusy = false;
  let recentTurnsScans = 0;
  let aiRequests = 0;

  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    debounceMs: 120,
    isHostBusy: () => hostBusy,
    getRouteId: () => 'conv-r37-1',
    getProjectKey: () => 'D:/RepoR37',
    getRecentTurns: () => {
      recentTurnsScans += 1;
      return [
        { role: 'user', text: 'Analyze keystroke reflow bottleneck' },
        { role: 'assistant', text: 'Updated src/renderer/typing-predictor.js to short-circuit busy typing.' }
      ];
    },
    requestPrediction: async () => {
      aiRequests += 1;
      return { ok: true, suggestion: 'Run unit tests to confirm zero reflows', model: 'MODEL_FLASH' };
    }
  });
  predictor.start();

  hostBusy = true;
  env.resetCounters();
  recentTurnsScans = 0;

  const twentyLetters = 'abcdefghijklmnopqrst';
  for (let i = 0; i < twentyLetters.length; i += 1) {
    env.advanceTime(25);
    env.simulateTypingChar(dom.editor, dom.txt, twentyLetters[i]);
  }

  assert.equal(env.counters.getComputedStyle, 0, 'isHostBusy() === true typing 20 keys must cause 0 getComputedStyle calls');
  assert.equal(env.counters.getBoundingClientRect, 0, 'isHostBusy() === true typing 20 keys must cause 0 getBoundingClientRect calls');
  assert.equal(env.counters.querySelectorAll, 0, 'isHostBusy() === true typing 20 keys must cause 0 full-document querySelectorAll scans');
  assert.equal(recentTurnsScans, 0, 'isHostBusy() === true typing 20 keys must cause 0 getRecentTurns scans');
  assert.equal(env.getPendingTimerCount(), 0, 'isHostBusy() === true typing must not leave pending beforeinput or debounce timers');
  assert.equal(aiRequests, 0);

  hostBusy = false;
  dom.txt.nodeValue = '';
  env.syncCaretToEnd(dom.txt);
  const primeRes = await predictor.notifyTurnCompleted({
    editorEl: dom.editor,
    routeId: 'conv-r37-1',
    source: 'poll-final'
  });
  assert.equal(primeRes.ok, true);
  assert.equal(predictor.getActiveSuggestion(dom.editor), 'Run unit tests to confirm zero reflows');

  hostBusy = true;
  const escEv = {
    type: 'keydown',
    key: 'Escape',
    target: dom.editor,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }
  };
  dom.editor.dispatchEvent(escEv);
  assert.equal(escEv.defaultPrevented, true, 'active suggestion must still respond to Escape dismissal even when host enters busy state');
  assert.equal(predictor.getActiveSuggestion(dom.editor), '');

  predictor.dispose();
});

test('R37-01B: hasVisibleBlockingModalOverlay enforces TP_BLOCKING_DOC_ATTRS O(1) short-circuit and 80ms frame cache with instant DOM mutation invalidation', () => {
  const env = createPerfHarness();
  env.mountConversationComposer('');

  env.doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
  env.resetCounters();
  assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), true);
  assert.equal(env.counters.querySelectorAll, 0);
  assert.equal(env.counters.getComputedStyle, 0);
  assert.equal(env.counters.getBoundingClientRect, 0);
  env.doc.documentElement.removeAttribute('data-om-fullpage-active');

  env.resetCounters();
  assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), false);
  const firstPassComputed = env.counters.getComputedStyle;
  const firstPassRects = env.counters.getBoundingClientRect;
  assert.ok(firstPassComputed >= 1);
  assert.ok(firstPassRects >= 1);

  env.resetCounters();
  for (let i = 0; i < 15; i += 1) {
    env.advanceTime(4);
    assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), false);
  }
  assert.equal(env.counters.querySelectorAll, 0, '80ms TTL hit must reuse cached boolean with 0 querySelectorAll scans');
  assert.equal(env.counters.getComputedStyle, 0, '80ms TTL hit must reuse cached boolean with 0 getComputedStyle calls');
  assert.equal(env.counters.getBoundingClientRect, 0, '80ms TTL hit must reuse cached boolean with 0 getBoundingClientRect calls');

  const liveModal = env.doc.createElement('div');
  liveModal.id = 'ag-storage-cleanup-modal';
  liveModal._rect = { left: 100, top: 100, width: 480, height: 320, right: 580, bottom: 420 };
  env.doc.body.appendChild(liveModal);
  assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), true, 'newly mounted visible modal within 80ms must immediately invalidate cache');

  liveModal.style.display = 'none';
  assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), false, 'hiding modal via inline style within 80ms must immediately invalidate cache');
  liveModal.remove();

  env.advanceTime(90);
  env.resetCounters();
  assert.equal(predMod.hasVisibleBlockingModalOverlay(env.doc, env.win), false);
  assert.equal(env.counters.querySelectorAll, 1, 'cache must refresh after 80ms TTL expires');
});

test('R37-01C: non-busy continuous 10-key typing in the same turn executes resolveEditorScope and getRecentTurns underlying scan only once, with immediate invalidation on route/turn/clearCache', async () => {
  const env = createPerfHarness();
  const dom = env.mountConversationComposer('');
  let currentRoute = 'conv-r37-1';
  let currentProject = 'D:/RepoR37';
  let turnVersion = 1;
  let routeScans = 0;
  let projectScans = 0;
  let recentTurnsScans = 0;

  dom.convView.removeAttribute('data-cascade-id');
  dom.convView.removeAttribute('data-workspace-path');
  env.location.pathname = '/';
  env.location.href = 'https://127.0.0.1/';

  const predictor = predMod.createTypingPredictorController({
    document: env.doc,
    window: env.win,
    now: () => env.getNow(),
    setTimeout: (fn, ms) => env.win.setTimeout(fn, ms),
    clearTimeout: (id) => env.win.clearTimeout(id),
    debounceMs: 350,
    isHostBusy: () => false,
    getRouteId: () => {
      routeScans += 1;
      return currentRoute;
    },
    getProjectKey: () => {
      projectScans += 1;
      return currentProject;
    },
    getRecentTurns: () => {
      recentTurnsScans += 1;
      return [
        { role: 'user', text: `Turn ${turnVersion} request about custom_token_${turnVersion}_alpha` },
        { role: 'assistant', text: `Turn ${turnVersion} response referencing src/renderer/typing-predictor.js` }
      ];
    },
    requestPrediction: async (payload) => ({
      ok: true,
      cascadeId: payload.cascadeId,
      suggestion: ` continuation_v${turnVersion}`,
      model: 'MODEL_FLASH'
    })
  });
  predictor.start();

  const tenChars = 'inspecting';
  for (let i = 0; i < tenChars.length; i += 1) {
    env.advanceTime(35);
    env.simulateTypingChar(dom.editor, dom.txt, tenChars[i]);
  }

  assert.equal(recentTurnsScans, 1, 'non-busy continuous 10-key typing in same turn must scan getRecentTurns exactly 1 time');
  assert.equal(routeScans, 1, 'non-busy continuous 10-key typing in same turn must scan resolveEditorScope/getRouteId exactly 1 time');
  assert.equal(projectScans, 1, 'non-busy continuous 10-key typing in same turn must scan getProjectKey exactly 1 time');

  env.advanceTime(360);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(recentTurnsScans, 1, 'debounced inline AI request within 1500ms TTL must reuse cached scope and turns');
  assert.equal(predictor.getActiveSuggestion(dom.editor), ' continuation_v1');

  turnVersion = 2;
  dom.txt.nodeValue = '';
  env.syncCaretToEnd(dom.txt);
  await predictor.notifyTurnCompleted({
    editorEl: dom.editor,
    routeId: currentRoute,
    source: 'poll-final'
  });
  assert.equal(recentTurnsScans, 2, 'notifyTurnCompleted must immediately invalidate cached turns');

  predictor.dismiss('prepare-next-typing');
  env.simulateTypingChar(dom.editor, dom.txt, 'k');
  env.simulateTypingChar(dom.editor, dom.txt, 'e');
  assert.equal(recentTurnsScans, 2, 'typing within 1500ms after notifyTurnCompleted reuses freshly populated turn cache');

  const routeScansBeforeClear = routeScans;
  predictor.clearCache();
  env.simulateTypingChar(dom.editor, dom.txt, 'y');
  assert.equal(recentTurnsScans, 3, 'clearCache must immediately invalidate cached scope and turns');
  assert.equal(routeScans - routeScansBeforeClear, 1, 'clearCache must force fresh resolveEditorScope scan');

  const routeScansBeforeRouteChange = routeScans;
  currentRoute = 'conv-r37-2';
  currentProject = 'D:/RepoR37Next';
  turnVersion = 3;
  predictor.notifyRouteChanged();
  env.simulateTypingChar(dom.editor, dom.txt, 's');
  assert.equal(recentTurnsScans, 4, 'notifyRouteChanged must immediately invalidate cached scope and turns');
  assert.equal(routeScans - routeScansBeforeRouteChange, 1, 'notifyRouteChanged must force fresh resolveEditorScope scan');

  const routeScansBeforeExpire = routeScans;
  env.advanceTime(1600);
  turnVersion = 4;
  env.simulateTypingChar(dom.editor, dom.txt, 't');
  assert.equal(recentTurnsScans, 5, 'cache must expire and refresh after 1500ms TTL');
  assert.equal(routeScans - routeScansBeforeExpire, 1, 'resolveEditorScope cache must refresh after 1500ms TTL');

  predictor.dispose();
});
