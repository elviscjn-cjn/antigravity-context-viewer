'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const composerGlowMod = require('../src/renderer/composer-glow.js');
const insightsMod = require('../src/renderer/insights-and-views.js');

function createDomEnv(options = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const activeMutationObservers = new Set();
  const activeResizeObservers = new Set();
  const rafQueue = new Map();
  let nextRafId = 1;
  let rafScheduleCount = 0;
  let docQsaCount = 0;
  let docQsCount = 0;
  let perfNow = 1000;

  function addListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    if (!store.has(key)) store.set(key, new Set());
    store.get(key).add(fn);
  }

  function removeListener(store, type, fn, capture) {
    const key = `${type}:${Boolean(capture)}`;
    const set = store.get(key);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) store.delete(key);
  }

  function matchSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s || el.nodeType !== 1) return false;
    if (s === '*') return true;
    if (s.includes(' ')) {
      const parts = s.split(/\s+/).filter(Boolean);
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        let matched = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            matched = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!matched) return false;
      }
      return true;
    }
    const tokens = s.match(/(?:#[\w-]+|\.[@/\w-]+|\[[^\]]+\]|^[a-zA-Z][\w-]*)/g);
    if (!tokens || !tokens.length) return false;
    for (const tok of tokens) {
      if (tok.startsWith('#')) {
        if (el.id !== tok.slice(1)) return false;
      } else if (tok.startsWith('.')) {
        if (!el.classList.contains(tok.slice(1))) return false;
      } else if (tok.startsWith('[')) {
        const inner = tok.slice(1, -1).trim();
        const m = inner.match(/^([^=~*^$|]+?)(?:([*^$]?=)\s*["']?([^"'\]]*?)["']?(?:\s+([iI]))?)?$/);
        if (!m) return false;
        const attrName = m[1].trim();
        const op = m[2];
        const expected = m[3] ?? '';
        const ci = Boolean(m[4]);
        const actual = el.getAttribute(attrName);
        if (!op) {
          if (actual === null) return false;
        } else {
          if (actual === null) return false;
          const a = ci ? actual.toLowerCase() : actual;
          const b = ci ? expected.toLowerCase() : expected;
          if (op === '=' && a !== b) return false;
          if (op === '*=' && !a.includes(b)) return false;
          if (op === '^=' && !a.startsWith(b)) return false;
          if (op === '$=' && !a.endsWith(b)) return false;
        }
      } else {
        if (el.tagName.toLowerCase() !== tok.toLowerCase()) return false;
      }
    }
    return true;
  }

  function matchSelector(el, selector) {
    const parts = String(selector || '').split(',').map((p) => p.trim()).filter(Boolean);
    for (const p of parts) {
      if (matchSingleSelector(el, p)) return true;
    }
    return false;
  }

  function makeStyle() {
    const map = new Map();
    return new Proxy({}, {
      set(target, prop, value) {
        const k = String(prop);
        const v = String(value);
        target[k] = v;
        map.set(k, v);
        return true;
      },
      get(target, prop) {
        if (prop === 'setProperty') {
          return (k, v) => {
            const key = String(k);
            const val = String(v);
            target[key] = val;
            map.set(key, val);
          };
        }
        if (prop === 'removeProperty') {
          return (k) => {
            const key = String(k);
            delete target[key];
            map.delete(key);
          };
        }
        if (prop === 'getPropertyValue') {
          return (k) => map.get(String(k)) || target[String(k)] || '';
        }
        return target[prop] || '';
      }
    });
  }

  function mkEl(tag, docRef) {
    const attrs = new Map();
    const listeners = new Map();
    let _text = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      ownerDocument: docRef,
      hidden: false,
      disabled: false,
      value: '',
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 200,
      clientHeight: 200,
      width: 0,
      height: 0,
      dataset: {},
      style: makeStyle(),
      _rect: { left: 100, top: 600, width: 520, height: 96, right: 620, bottom: 696 },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === docRef.documentElement || cur === docRef.body) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      get parentNode() {
        return el.parentElement;
      },
      get childElementCount() {
        return el.children.length;
      },
      get childNodes() {
        return el.children;
      },
      get firstChild() {
        return el.children[0] || null;
      },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get id() {
        return attrs.get('id') || '';
      },
      set id(v) {
        const s = String(v || '');
        if (s) attrs.set('id', s);
        else attrs.delete('id');
      },
      get className() {
        return attrs.get('class') || '';
      },
      set className(v) {
        attrs.set('class', String(v || ''));
      },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) {
        el.children.length = 0;
        _text = String(v ?? '');
      },
      classList: {
        add(...cs) {
          const set = new Set(String(attrs.get('class') || '').split(/\s+/).filter(Boolean));
          for (const c of cs) if (c) set.add(c);
          attrs.set('class', Array.from(set).join(' '));
        },
        remove(...cs) {
          const set = new Set(String(attrs.get('class') || '').split(/\s+/).filter(Boolean));
          for (const c of cs) set.delete(c);
          attrs.set('class', Array.from(set).join(' '));
        },
        contains(c) {
          return String(attrs.get('class') || '').split(/\s+/).filter(Boolean).includes(c);
        }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
      },
      getAttribute(k) {
        return attrs.has(String(k)) ? attrs.get(String(k)) : null;
      },
      hasAttribute(k) {
        return attrs.has(String(k));
      },
      removeAttribute(k) {
        attrs.delete(String(k));
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.parentElement.removeChild(child);
        const idx = ref ? el.children.indexOf(ref) : -1;
        child.parentElement = el;
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          child.parentElement = null;
        }
        return child;
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      matches(sel) {
        return matchSelector(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchSelector(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (matchSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      getBoundingClientRect() {
        return { ...el._rect };
      },
      getContext() {
        return null;
      },
      addEventListener(type, fn, cap) {
        addListener(listeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
      },
      removeEventListener(type, fn, cap) {
        removeListener(listeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
      },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, preventDefault() { }, stopPropagation() { }, ...ev };
        for (const cap of [true, false]) {
          const set = listeners.get(`${e.type}:${cap}`);
          if (!set) continue;
          for (const fn of Array.from(set)) fn(e);
        }
        return true;
      },
      focus() {
        docRef.activeElement = el;
      },
      click() {
        el.dispatchEvent({ type: 'click', button: 0 });
      }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
      this.observations = [];
      this._target = null;
      this._opts = null;
      this.triggerCount = 0;
    }
    observe(target, opts) {
      this._target = target;
      this._opts = { ...(opts || {}) };
      this.observations.push({ target, opts: { ...(opts || {}) } });
      this._active = true;
      activeMutationObservers.add(this);
    }
    disconnect() {
      this._active = false;
      this.observations.length = 0;
      activeMutationObservers.delete(this);
    }
    trigger(records) {
      if (!this._active) return;
      this.triggerCount += 1;
      this._cb(records || []);
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.targets = new Set();
      this._active = false;
    }
    observe(node) {
      this.targets.add(node);
      this._active = true;
      activeResizeObservers.add(this);
    }
    unobserve(node) {
      this.targets.delete(node);
    }
    disconnect() {
      this.targets.clear();
      this._active = false;
      activeResizeObservers.delete(this);
    }
    notifyTarget(node) {
      if (this._active && this.targets.has(node)) {
        this._cb([{ target: node }]);
      }
    }
  }

  const doc = {
    hidden: Boolean(options.hidden),
    visibilityState: options.hidden ? 'hidden' : 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) {
      return mkEl(tag, doc);
    },
    createElementNS(_ns, tag) {
      return mkEl(tag, doc);
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      docQsCount += 1;
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      docQsaCount += 1;
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn, cap) {
      addListener(docListeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
    },
    removeEventListener(type, fn, cap) {
      removeListener(docListeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
    },
    dispatchEvent(ev) {
      const e = { preventDefault() { }, stopPropagation() { }, ...ev };
      for (const cap of [true, false]) {
        const set = docListeners.get(`${e.type}:${cap}`);
        if (!set) continue;
        for (const fn of Array.from(set)) fn(e);
      }
      return true;
    }
  };

  doc.documentElement = mkEl('html', doc);
  doc.head = mkEl('head', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    screenLeft: 0,
    screenTop: 0,
    performance: { now: () => perfNow },
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafScheduleCount += 1;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(fn, ms) {
      const id = setTimeout(fn, ms);
      if (typeof id?.unref === 'function') id.unref();
      return id;
    },
    clearTimeout(id) {
      clearTimeout(id);
    },
    getComputedStyle(node) {
      return {
        display: node?.style?.display || 'block',
        visibility: node?.style?.visibility || 'visible',
        opacity: node?.style?.opacity || '1',
        borderRadius: node?.style?.borderRadius || '20px',
        backgroundColor: node?.style?.backgroundColor || 'rgb(30, 30, 32)',
        color: node?.style?.color || 'rgb(220, 220, 225)',
        fontSize: '13px',
        fontWeight: '400',
        height: '32px',
        paddingLeft: '8px',
        paddingRight: '8px',
        gap: '8px',
        zIndex: 'auto',
        position: node?.style?.position || 'static',
        transform: 'none',
        getPropertyValue: (k) => node?.style?.getPropertyValue?.(k) || ''
      };
    },
    matchMedia() {
      return { matches: Boolean(options.reducedMotion), addEventListener() { }, removeEventListener() { } };
    },
    addEventListener(type, fn, cap) {
      addListener(winListeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
    },
    removeEventListener(type, fn, cap) {
      removeListener(winListeners, type, fn, typeof cap === 'object' ? cap?.capture : cap);
    },
    dispatchEvent(ev) {
      const e = { preventDefault() { }, stopPropagation() { }, ...ev };
      for (const cap of [true, false]) {
        const set = winListeners.get(`${e.type}:${cap}`);
        if (!set) continue;
        for (const fn of Array.from(set)) fn(e);
      }
      return true;
    }
  };

  function stepFrames(count = 1, dtMs = 16) {
    for (let i = 0; i < count; i += 1) {
      perfNow += dtMs;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(perfNow);
    }
  }

  function makeMockGl() {
    return {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      TRIANGLES: 8,
      COLOR_BUFFER_BIT: 16,
      createShader: () => ({}),
      shaderSource() { },
      compileShader() { },
      getShaderParameter: () => true,
      createProgram: () => ({}),
      attachShader() { },
      linkProgram() { },
      getProgramParameter: () => true,
      useProgram() { },
      getAttribLocation: () => 0,
      getUniformLocation: (_p, name) => ({ name }),
      createBuffer: () => ({}),
      bindBuffer() { },
      bufferData() { },
      enableVertexAttribArray() { },
      vertexAttribPointer() { },
      viewport() { },
      clearColor() { },
      clear() { },
      uniform1f() { },
      uniform2f() { },
      uniform4f() { },
      drawArrays() { },
      deleteBuffer() { },
      deleteProgram() { },
      deleteShader() { },
      getExtension: () => null
    };
  }

  return {
    doc,
    win,
    activeMutationObservers,
    activeResizeObservers,
    rafQueue,
    stepFrames,
    makeMockGl,
    getCounts: () => ({ docQsaCount, docQsCount, rafScheduleCount, pendingRafCount: rafQueue.size }),
    resetCounts: () => {
      docQsaCount = 0;
      docQsCount = 0;
      rafScheduleCount = 0;
    }
  };
}

function buildComposerShell(doc, id, text = 'hello') {
  const shell = doc.createElement('div');
  shell.id = id;
  shell.className = 'surface-composer';
  shell.style.borderRadius = '20px';
  shell.style.backgroundColor = 'rgb(30, 30, 32)';
  shell._rect = { left: 100, top: 600, width: 520, height: 96, right: 620, bottom: 696 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.setAttribute('data-lexical-editor', 'true');
  editor.textContent = text;
  shell.appendChild(editor);
  return { shell, editor };
}

test('R27-09: composer-glow docObserver skips 36-level deep code stream inside conversation-view/autoscroll-viewport/markdown-body/prose with zero discoverComposerShells and zero layout pulse', async () => {
  const env = createDomEnv({ reducedMotion: true });
  const prevMO = globalThis.MutationObserver;
  const prevRO = globalThis.ResizeObserver;
  globalThis.MutationObserver = env.win.MutationObserver;
  globalThis.ResizeObserver = env.win.ResizeObserver;

  try {
    const convView = env.doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    const viewport = env.doc.createElement('div');
    viewport.setAttribute('data-testid', 'autoscroll-viewport');
    const markdownBody = env.doc.createElement('div');
    markdownBody.className = 'markdown-body prose prose-invert';
    viewport.appendChild(markdownBody);

    let deepParent = markdownBody;
    for (let depth = 0; depth < 34; depth += 1) {
      const layer = env.doc.createElement('div');
      layer.className = `code-depth-${depth}`;
      deepParent.appendChild(layer);
      deepParent = layer;
    }
    const codeNode = env.doc.createElement('code');
    deepParent.appendChild(codeNode);

    const { shell } = buildComposerShell(env.doc, 'antigravity.agentSidePanelInputBox', 'active text');
    convView.appendChild(viewport);
    convView.appendChild(shell);
    env.doc.body.appendChild(convView);

    const ctrl = composerGlowMod.createComposerGlowController({
      document: env.doc,
      window: env.win,
      canvasContextFactory: () => env.makeMockGl(),
      watchDocumentMutations: true,
      initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' }
    });
    ctrl.start();
    env.stepFrames(60, 25);
    assert.equal(env.getCounts().pendingRafCount, 0);

    const docMo = Array.from(env.activeMutationObservers).find((mo) => mo._target === env.doc.body);
    assert.ok(docMo, 'docObserver must be attached to document.body');

    env.resetCounts();
    let chunkQsCalls = 0;
    const records = [];
    for (let i = 0; i < 120; i += 1) {
      const lineWrap = env.doc.createElement('div');
      const tokenSpan = env.doc.createElement('span');
      tokenSpan.textContent = `tok_${i}`;
      lineWrap.appendChild(tokenSpan);
      const origQs = lineWrap.querySelector.bind(lineWrap);
      lineWrap.querySelector = (sel) => {
        chunkQsCalls += 1;
        return origQs(sel);
      };
      codeNode.appendChild(lineWrap);
      records.push({ type: 'childList', target: codeNode, addedNodes: [lineWrap], removedNodes: [] });
    }

    docMo.trigger(records);
    await new Promise((r) => queueMicrotask(r));

    const afterStream = env.getCounts();
    assert.equal(afterStream.docQsaCount, 0);
    assert.equal(chunkQsCalls, 0);
    assert.equal(ctrl.getMetrics().layoutPulseActive, false);
    assert.equal(afterStream.pendingRafCount, 0);

    env.resetCounts();
    const plainConvMsg = env.doc.createElement('div');
    plainConvMsg.textContent = 'turn-meta';
    convView.appendChild(plainConvMsg);
    docMo.trigger([{ type: 'childList', target: convView, addedNodes: [plainConvMsg], removedNodes: [] }]);
    await new Promise((r) => queueMicrotask(r));
    assert.equal(env.getCounts().docQsaCount, 0);
    assert.equal(ctrl.getMetrics().layoutPulseActive, false);

    const { shell: secondShell } = buildComposerShell(env.doc, 'composer-pane-2', 'pane two');
    secondShell._rect = { left: 700, top: 600, width: 520, height: 96, right: 1220, bottom: 696 };
    convView.appendChild(secondShell);
    docMo.trigger([{ type: 'childList', target: convView, addedNodes: [secondShell], removedNodes: [] }]);
    await new Promise((r) => queueMicrotask(r));
    assert.equal(ctrl.getInstancesForTest().length, 2);

    ctrl.dispose();
  } finally {
    globalThis.MutationObserver = prevMO;
    globalThis.ResizeObserver = prevRO;
  }
});

test('R27-09: composer-glow docObserver and ResizeObserver short-circuit under standalone fullpage overlay and Windows minimized offscreen coordinates', async () => {
  const env = createDomEnv({ reducedMotion: true });
  const prevMO = globalThis.MutationObserver;
  const prevRO = globalThis.ResizeObserver;
  globalThis.MutationObserver = env.win.MutationObserver;
  globalThis.ResizeObserver = env.win.ResizeObserver;

  try {
    const workbench = env.doc.createElement('div');
    workbench.className = 'monaco-workbench';
    const rightPane = env.doc.createElement('div');
    rightPane.className = 'split-view-view part';
    const { shell } = buildComposerShell(env.doc, 'antigravity.agentSidePanelInputBox', 'hello');
    workbench.appendChild(shell);
    workbench.appendChild(rightPane);
    env.doc.body.appendChild(workbench);

    const ctrl = composerGlowMod.createComposerGlowController({
      document: env.doc,
      window: env.win,
      canvasContextFactory: () => env.makeMockGl(),
      watchDocumentMutations: true,
      initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' }
    });
    ctrl.start();
    env.stepFrames(60, 25);
    assert.equal(env.getCounts().pendingRafCount, 0);

    const docMo = Array.from(env.activeMutationObservers).find((mo) => mo._target === env.doc.body);
    assert.ok(docMo);

    const standalonePage = env.doc.createElement('div');
    standalonePage.id = 'ag-context-insights-page';
    standalonePage.hidden = false;
    env.doc.body.appendChild(standalonePage);

    env.resetCounts();
    const extNode1 = env.doc.createElement('div');
    workbench.appendChild(extNode1);
    docMo.trigger([{ type: 'childList', target: workbench, addedNodes: [extNode1], removedNodes: [] }]);
    for (const ro of env.activeResizeObservers) ro.notifyTarget(rightPane);
    await new Promise((r) => queueMicrotask(r));

    assert.equal(env.getCounts().docQsaCount, 0);
    assert.equal(env.getCounts().pendingRafCount, 0);
    assert.equal(ctrl.getMetrics().layoutPulseActive, false);

    standalonePage.hidden = true;
    env.win.screenX = -32000;
    env.win.screenY = -32000;

    env.resetCounts();
    const extNode2 = env.doc.createElement('div');
    workbench.appendChild(extNode2);
    docMo.trigger([{ type: 'childList', target: workbench, addedNodes: [extNode2], removedNodes: [] }]);
    for (const ro of env.activeResizeObservers) ro.notifyTarget(rightPane);
    await new Promise((r) => queueMicrotask(r));

    assert.equal(env.getCounts().docQsaCount, 0);
    assert.equal(env.getCounts().pendingRafCount, 0);
    assert.equal(ctrl.getMetrics().layoutPulseActive, false);

    ctrl.dispose();
  } finally {
    globalThis.MutationObserver = prevMO;
    globalThis.ResizeObserver = prevRO;
  }
});

test('R27-09: runCoalescedResizeSync skips 24 global landmark queries while inactive or disabled and excludes sibling chat scroll viewports from ResizeObserver', () => {
  const env = createDomEnv({ reducedMotion: true });
  const prevMO = globalThis.MutationObserver;
  const prevRO = globalThis.ResizeObserver;
  globalThis.MutationObserver = env.win.MutationObserver;
  globalThis.ResizeObserver = env.win.ResizeObserver;

  try {
    const workbench = env.doc.createElement('div');
    workbench.className = 'monaco-workbench';
    const splitRow = env.doc.createElement('div');
    splitRow.className = 'split-view-container';
    const chatPane = env.doc.createElement('div');
    chatPane.className = 'split-view-view chat-pane';
    const rightPane = env.doc.createElement('div');
    rightPane.className = 'split-view-view part editor-right-pane';

    const convView = env.doc.createElement('div');
    convView.setAttribute('data-testid', 'conversation-view');
    const siblingScrollWrap = env.doc.createElement('div');
    siblingScrollWrap.className = 'messages-column-wrap';
    const autoScrollViewport = env.doc.createElement('div');
    autoScrollViewport.setAttribute('data-testid', 'autoscroll-viewport');
    siblingScrollWrap.appendChild(autoScrollViewport);
    const directChatViewport = env.doc.createElement('div');
    directChatViewport.setAttribute('data-testid', 'chat-scroll-viewport');

    const { shell, editor } = buildComposerShell(env.doc, 'antigravity.agentSidePanelInputBox', '');
    convView.appendChild(siblingScrollWrap);
    convView.appendChild(directChatViewport);
    convView.appendChild(shell);
    chatPane.appendChild(convView);
    splitRow.appendChild(chatPane);
    splitRow.appendChild(rightPane);
    workbench.appendChild(splitRow);
    env.doc.body.appendChild(workbench);

    let landmarkQsaCount = 0;
    const origDocQsa = env.doc.querySelectorAll.bind(env.doc);
    env.doc.querySelectorAll = (sel) => {
      if (String(sel || '').includes('[data-testid="sidebar"]') && String(sel || '').includes('.monaco-workbench')) {
        landmarkQsaCount += 1;
      }
      return origDocQsa(sel);
    };

    const ctrl = composerGlowMod.createComposerGlowController({
      document: env.doc,
      window: env.win,
      canvasContextFactory: () => env.makeMockGl(),
      watchDocumentMutations: false,
      initialConfig: { enabled: true, trigger: 'has-text', style: 'comet' }
    });
    ctrl.start();

    assert.equal(landmarkQsaCount, 0);

    editor.textContent = 'activate glow';
    shell.dispatchEvent({ type: 'input', target: editor });
    env.stepFrames(4, 25);

    assert.ok(landmarkQsaCount >= 1);
    const allObserved = new Set();
    for (const ro of env.activeResizeObservers) {
      for (const t of ro.targets) allObserved.add(t);
    }
    assert.equal(allObserved.has(rightPane), true);
    assert.equal(allObserved.has(autoScrollViewport), false);
    assert.equal(allObserved.has(directChatViewport), false);
    assert.equal(allObserved.has(siblingScrollWrap), false);

    editor.textContent = '';
    shell.dispatchEvent({ type: 'input', target: editor });
    env.stepFrames(80, 25);

    landmarkQsaCount = 0;
    env.resetCounts();
    for (const ro of env.activeResizeObservers) {
      ro.notifyTarget(rightPane);
      ro.notifyTarget(shell);
    }
    assert.equal(landmarkQsaCount, 0);
    assert.equal(env.getCounts().pendingRafCount, 0);

    ctrl.setConfig({ enabled: false, trigger: 'has-text', style: 'comet' });
    landmarkQsaCount = 0;
    for (const ro of env.activeResizeObservers) {
      ro.notifyTarget(rightPane);
    }
    assert.equal(landmarkQsaCount, 0);

    ctrl.dispose();
  } finally {
    globalThis.MutationObserver = prevMO;
    globalThis.ResizeObserver = prevRO;
  }
});

test('R27-10: installSessionTopbarTabOrderObserver caches multi-pane conversation views without ping-pong, skips hidden/minimized and [data-ag-ws-owned] nodes in O(1)', async () => {
  const env = createDomEnv();
  const paneLeft = env.doc.createElement('div');
  paneLeft.setAttribute('data-testid', 'conversation-view');
  const vpLeft = env.doc.createElement('div');
  vpLeft.setAttribute('data-testid', 'autoscroll-viewport');
  const proseLeft = env.doc.createElement('div');
  proseLeft.className = 'prose';
  vpLeft.appendChild(proseLeft);
  paneLeft.appendChild(vpLeft);

  const paneRight = env.doc.createElement('div');
  paneRight.setAttribute('data-testid', 'conversation-view');
  const vpRight = env.doc.createElement('div');
  vpRight.setAttribute('data-testid', 'autoscroll-viewport');
  const proseRight = env.doc.createElement('div');
  proseRight.className = 'prose';
  vpRight.appendChild(proseRight);
  paneRight.appendChild(vpRight);

  env.doc.body.appendChild(paneLeft);
  env.doc.body.appendChild(paneRight);

  const guard = insightsMod.installSessionTopbarTabOrderObserver(env.doc, env.win);
  assert.equal(env.activeMutationObservers.size, 1);
  const [mo] = Array.from(env.activeMutationObservers);

  const warmLeft = env.doc.createElement('span');
  proseLeft.appendChild(warmLeft);
  const warmRight = env.doc.createElement('span');
  proseRight.appendChild(warmRight);
  mo.trigger([
    { type: 'childList', target: proseLeft, addedNodes: [warmLeft] },
    { type: 'childList', target: proseRight, addedNodes: [warmRight] }
  ]);

  let testIdLookupCount = 0;
  let queryCalls = 0;
  const wrapGetAttrCount = (node) => {
    const orig = node.getAttribute.bind(node);
    node.getAttribute = (k) => {
      if (k === 'data-testid') testIdLookupCount += 1;
      return orig(k);
    };
  };

  const leftLeaf = env.doc.createElement('div');
  proseLeft.appendChild(leftLeaf);
  const rightLeaf = env.doc.createElement('div');
  proseRight.appendChild(rightLeaf);

  wrapGetAttrCount(proseLeft);
  wrapGetAttrCount(vpLeft);
  wrapGetAttrCount(paneLeft);
  wrapGetAttrCount(proseRight);
  wrapGetAttrCount(vpRight);
  wrapGetAttrCount(paneRight);

  const dualPaneRecords = [];
  for (let i = 0; i < 60; i += 1) {
    const isLeft = i % 2 === 0;
    const hostTarget = isLeft ? leftLeaf : rightLeaf;
    const chunk = env.doc.createElement('div');
    const inner = env.doc.createElement('span');
    chunk.appendChild(inner);
    const origQs = chunk.querySelector.bind(chunk);
    chunk.querySelector = (sel) => {
      queryCalls += 1;
      return origQs(sel);
    };
    hostTarget.appendChild(chunk);
    dualPaneRecords.push({ type: 'childList', target: hostTarget, addedNodes: [chunk] });
  }

  testIdLookupCount = 0;
  mo.trigger(dualPaneRecords);
  assert.equal(queryCalls, 0);
  assert.equal(testIdLookupCount, 0);

  const wsOwnedHost = env.doc.createElement('div');
  wsOwnedHost.setAttribute('data-ag-ws-owned', 'true');
  env.doc.body.appendChild(wsOwnedHost);
  const wsChild = env.doc.createElement('div');
  wsChild.setAttribute('data-ag-ws-owned', 'true');
  const wsGrand = env.doc.createElement('span');
  wsChild.appendChild(wsGrand);
  wsChild.querySelector = () => {
    queryCalls += 1;
    return null;
  };
  wsOwnedHost.appendChild(wsChild);
  mo.trigger([
    { type: 'childList', target: wsOwnedHost, addedNodes: [wsChild] },
    { type: 'childList', target: env.doc.body, addedNodes: [wsChild] }
  ]);
  assert.equal(queryCalls, 0);

  const topbarHost = env.doc.createElement('header');
  env.doc.body.appendChild(topbarHost);
  const tablist = env.doc.createElement('div');
  tablist.className = 'om-st-tablist';
  const btnStudio = env.doc.createElement('button');
  btnStudio.className = 'om-st-tab';
  btnStudio.setAttribute('data-om-tab', 'studio');
  const btnChat = env.doc.createElement('button');
  btnChat.className = 'om-st-tab';
  btnChat.setAttribute('data-om-tab', 'chat');
  tablist.appendChild(btnStudio);
  tablist.appendChild(btnChat);
  topbarHost.appendChild(tablist);

  env.doc.visibilityState = 'hidden';
  env.doc.hidden = true;
  mo.trigger([{ type: 'childList', target: topbarHost, addedNodes: [tablist] }]);
  await new Promise((r) => queueMicrotask(r));
  assert.equal(tablist.children[0].getAttribute('data-om-tab'), 'studio');

  env.doc.visibilityState = 'visible';
  env.doc.hidden = false;
  env.win.screenX = -32000;
  env.win.screenY = -32000;
  mo.trigger([{ type: 'childList', target: topbarHost, addedNodes: [tablist] }]);
  await new Promise((r) => queueMicrotask(r));
  assert.equal(tablist.children[0].getAttribute('data-om-tab'), 'studio');

  env.win.screenX = 0;
  env.win.screenY = 0;
  mo.trigger([{ type: 'childList', target: topbarHost, addedNodes: [tablist] }]);
  await new Promise((r) => queueMicrotask(r));
  assert.equal(tablist.children[0].getAttribute('data-om-tab'), 'chat');

  guard.disconnect();
  assert.equal(env.activeMutationObservers.size, 0);
});

test('R27-10: ensureSidebarBootOrDetachObserver disconnects body subtree observer once sidebar entry mounts stably and reopens on parent detach', () => {
  const env = createDomEnv();
  const appShell = env.doc.createElement('div');
  appShell.className = 'app-shell';
  const sidebarSlot = env.doc.createElement('div');
  sidebarSlot.className = 'sidebar-slot';
  appShell.appendChild(sidebarSlot);
  env.doc.body.appendChild(appShell);

  const countBodySubtreeObservers = () => Array.from(env.activeMutationObservers).filter((mo) => (
    mo.observations.some((obs) => (obs.target === env.doc.body || obs.target === env.doc.documentElement) && obs.opts.subtree === true)
  )).length;

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: env.doc,
    window: env.win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], dailyMap: {} })
  });

  const baselineBodySubtreeCount = countBodySubtreeObservers();

  assert.equal(ctrl.syncMount('zh-CN'), false);
  assert.equal(countBodySubtreeObservers(), baselineBodySubtreeCount + 1);

  const createHostSidebar = () => {
    const sidebar = env.doc.createElement('aside');
    sidebar.setAttribute('data-testid', 'left-sidebar');
    const navGroup = env.doc.createElement('div');
    navGroup.className = 'flex flex-col gap-1';
    const pluginsBtn = env.doc.createElement('button');
    pluginsBtn.setAttribute('data-testid', 'plugins-button');
    pluginsBtn.textContent = 'Customizations';
    navGroup.appendChild(pluginsBtn);
    sidebar.appendChild(navGroup);
    return { sidebar, navGroup, pluginsBtn };
  };

  const first = createHostSidebar();
  sidebarSlot.appendChild(first.sidebar);

  for (const mo of Array.from(env.activeMutationObservers)) {
    if (mo.observations.some((obs) => obs.target === env.doc.body && obs.opts.subtree === true)) {
      mo.trigger([{ type: 'childList', target: sidebarSlot, addedNodes: [first.sidebar] }]);
    }
  }
  env.stepFrames(2, 16);

  assert.equal(ctrl.getState().buttonMounted, true);
  assert.equal(countBodySubtreeObservers(), baselineBodySubtreeCount);

  const findDetachObs = () => Array.from(env.activeMutationObservers).find((mo) => (
    mo.observations.some((obs) => obs.target === sidebarSlot && obs.opts.childList === true && obs.opts.subtree === false)
  ));
  const findSidebarHostObs = () => Array.from(env.activeMutationObservers).find((mo) => (
    mo.observations.some((obs) => (obs.target === first.sidebar || obs.target === first.navGroup) && obs.opts.subtree === true)
  ));
  const detachObs = findDetachObs();
  assert.ok(detachObs);

  const sidebarHostObs = findSidebarHostObs();
  assert.ok(sidebarHostObs);

  const mountedBtn = ctrl.getButtonEl();
  mountedBtn.remove();
  sidebarHostObs.trigger([{ type: 'childList', target: first.navGroup, removedNodes: [mountedBtn] }]);
  env.stepFrames(2, 16);

  assert.equal(ctrl.getState().buttonMounted, true);
  assert.equal(countBodySubtreeObservers(), baselineBodySubtreeCount);
  assert.equal(findDetachObs(), detachObs);

  first.sidebar.remove();
  detachObs.trigger([{ type: 'childList', target: sidebarSlot, removedNodes: [first.sidebar] }]);
  assert.equal(countBodySubtreeObservers(), baselineBodySubtreeCount + 1);

  const second = createHostSidebar();
  sidebarSlot.appendChild(second.sidebar);
  for (const mo of Array.from(env.activeMutationObservers)) {
    if (mo.observations.some((obs) => obs.target === env.doc.body && obs.opts.subtree === true)) {
      mo.trigger([{ type: 'childList', target: sidebarSlot, addedNodes: [second.sidebar] }]);
    }
  }
  env.stepFrames(2, 16);

  assert.equal(ctrl.getState().buttonMounted, true);
  assert.equal(countBodySubtreeObservers(), baselineBodySubtreeCount);

  ctrl.destroy();
  assert.equal(env.activeMutationObservers.size, 0);
  assert.equal(env.activeResizeObservers.size, 0);
});

test('R27-09 & R27-10: source invariants and zero prohibited labels', () => {
  const glowSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/composer-glow.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/insights-and-views.js'), 'utf8');
  const testSrc = fs.readFileSync(__filename, 'utf8');

  assert.equal(insightsSrc.includes('cachedConvView'), false);
  assert.equal(insightsSrc.includes('cachedChatContainers'), true);
  assert.equal(glowSrc.includes('guard < 48'), true);

  const prohibited = new RegExp(`Pro${' '}Max`, 'i');
  assert.equal(prohibited.test(glowSrc), false);
  assert.equal(prohibited.test(insightsSrc), false);
  assert.equal(prohibited.test(testSrc), false);
});
